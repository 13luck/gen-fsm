export type GenFSM = { dispatch: (event: unknown) => Promise<void> }
export type StateContext<T extends object = {}> = T & { schedule: (delay?: number, event?: unknown) => symbol, enterEvent?: unknown }
export type StateGenerator<T extends object = {}, Event = unknown> = AsyncGenerator<unknown, State<T> | void, Event>
type State<T extends object = {}> = (context: StateContext<T>) => StateGenerator<T>

/**
 * Initializes and runs a Finite State Machine (FSM) based on async generators.
 *
 * The FSM follows these semantics within a `StateGenerator`:
 * - `yield`: Pauses execution and waits for an external event or a scheduled timer.
 * - `return NextState`: Transitions the FSM to the next state.
 * - `return undefined`: Terminates the FSM.
 * - `throw error`: Propagates a programmer error (breach of contract) and triggers the `finally` block for cleanup.
 *
 * @param initial - The starting state function.
 * @param userContext - Initial data, shallow-copied once per machine.
 * @returns An object containing a `dispatch` method to send events to the machine.
 *
 * @example
 * const fsm = genFSM(async function* StateA({ schedule }) {
 *   const timeout = schedule(1000)
 *   const event = yield
 *   if (event === 'go' || event === timeout) return StateB
 * })
 * await fsm.dispatch('go')
 */

export function genFSM<T extends object = {}>(
  initial: State<T>,
  userContext?: T,
): GenFSM {
  let queue: unknown[] = []
  let dispatching = false
  let stopped = false

  const schedules = new Map<symbol, ReturnType<typeof setTimeout>>()

  const context: StateContext<T> = {
    ...(userContext ?? ({} as T)),
    schedule(delay, event) {
      const key = Symbol('schedule')

      const timer = setTimeout(() => {
        schedules.delete(key)
        void dispatch(event ?? key).catch(console.error)
      }, delay ?? 0)

      schedules.set(key, timer)
      return key
    }
  }

  let state = initial(context)
  const ready = step()

  function clearSchedules() {
    for (const timer of schedules.values()) clearTimeout(timer)
    schedules.clear()
  }

  async function step(event?: unknown) {
    try {
      let result = await state.next(event)

      while (result.done) {
        clearSchedules()
        const next = result.value
        if (!next) {
          stopped = true
          return
        }

        state = next(context)
        result = await state.next()
      }
    } catch (error) {
      stopped = true
      clearSchedules()
      throw error
    }
  }

  async function dispatch(event: unknown) {
    if (stopped) throw new Error('FSM stopped')
    if (dispatching) {
      queue.push(event)
      return
    }

    dispatching = true
    try {
      await ready
      if (!stopped) await step(event)

      // Events arriving during a batch go into the next one
      while (queue.length && !stopped) {
        const batch = queue
        queue = []
        for (const pending of batch) {
          await step(pending)
          if (stopped) break
        }
      }
    } finally {
      queue.length = 0
      dispatching = false
    }
  }

  return { dispatch }
}
