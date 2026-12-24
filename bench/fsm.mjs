import assert from 'node:assert/strict'
import { genFSM } from '../lib/index.js'

const total = 50_000
let processed

async function* stay() {
  while (true) processed += yield
}

async function* transition() {
  processed += yield
  return transition
}

async function measure(state, batch) {
  processed = 0

  const fsm = genFSM(state)
  const start = performance.now()

  for (let i = 0; i < total; i += batch) {
    const drain = fsm.dispatch(1)
    for (let j = 1; j < batch; j++) void fsm.dispatch(1)
    await drain
  }

  const elapsed = performance.now() - start
  assert.equal(processed, total)
  return elapsed * 1e6 / total
}

console.log(`Node ${process.version} (${process.arch}), ${total} events, median of 7 runs`)

for (const [state, batch] of [[stay, 1], [transition, 1], [stay, 1000], [stay, total]]) {
  await measure(state, batch)
  const samples = []
  for (let i = 0; i < 7; i++) samples.push(await measure(state, batch))
  const median = samples.sort((a, b) => a - b)[3]
  console.log(`${state.name}, batch ${batch}: ${median.toFixed(1)} ns/event`)
}
