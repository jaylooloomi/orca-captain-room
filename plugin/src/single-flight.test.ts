// The panel's refresh guard: overlapping requests must not start overlapping fetches.
import { assert, test } from 'orca/testing'
import { singleFlight } from './single-flight'

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

test('overlapping refresh requests share one run, then one trailing run (not one per request)', async () => {
  const pending: (() => void)[] = []
  let calls = 0
  const fn = singleFlight(() => {
    calls++
    return new Promise<void>((resolve) => pending.push(resolve))
  })
  const all = [fn(), fn(), fn()]
  assert.equal(calls, 1, 'only the first request starts a run while one is in flight')
  pending.shift()?.()
  await settle()
  assert.equal(calls, 2, 'the requests made meanwhile collapse into exactly one trailing run')
  pending.shift()?.()
  await Promise.all(all)
  assert.equal(calls, 2)
})

test('a request after the previous run has finished starts a new run', async () => {
  let calls = 0
  const fn = singleFlight(async () => {
    calls++
  })
  await fn()
  await fn()
  assert.equal(calls, 2)
})
