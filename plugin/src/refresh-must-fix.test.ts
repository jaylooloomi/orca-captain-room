// Review fixes for the refresher: the status bar is retried until it shows the current value, and each
// pass is scheduled from when its own read started. Fake clock; the fake CLI takes time: 250 ms per call,
// and 12 s for the very first call (startup). Every number here is simulated, not measured on Orca.
import { assert, test } from 'orca/testing'
import { createRefresher, statusRetryDelay, type RefreshDeps } from './refresh'
import type { Envelope } from './parse'

const SECOND = 1000
const MINUTE = 60 * SECOND
const BOTS = Array.from({ length: 13 }, (_, i) => `bot-${String(i + 1).padStart(2, '0')}`)

interface Harness {
  /** Every CLI call, with the fake time it started. */
  cli: { key: string; at: number }[]
  /** Every status-bar attempt, with its outcome. */
  statusTries: { at: number; text: string; ok: boolean }[]
  /** Runs the fake clock forward to `end`, firing the refresher's own timers and one tick per minute. */
  runUntil(end: number, perTick?: () => void): Promise<void>
  tick(): Promise<void>
  now(): number
  refresher: ReturnType<typeof createRefresher>
}

function harness(opts: { statusFailures?: number } = {}): Harness {
  let t = 1_000_000_000
  const base = t
  let tickIndex = 0
  const cli: { key: string; at: number }[] = []
  const statusTries: { at: number; text: string; ok: boolean }[] = []
  let statusFailuresLeft = opts.statusFailures ?? 0
  const timers: { fn: () => void; due: number }[] = []
  const deps: RefreshDeps = {
    cli: async (args) => {
      const key = args.join(' ')
      cli.push({ key, at: t })
      t += cli.length === 1 ? 12 * SECOND : 250
      return answer(key)
    },
    readGroups: async () => ({ ok: true, rows: [], driver: 'node:sqlite' }),
    scanFolders: () => ({ ok: true, folders: [] }),
    storageGet: async () => null,
    storageSet: async () => undefined,
    setStatus: async (text) => {
      const ok = statusFailuresLeft <= 0
      if (!ok) statusFailuresLeft--
      statusTries.push({ at: t, text, ok })
      if (!ok) throw new Error('status bar is down')
    },
    post: () => undefined,
    log: () => undefined,
    now: () => t,
    setTimeout: (fn, ms) => {
      const timer = { fn, due: t + ms }
      timers.push(timer)
      return timer
    },
    clearTimeout: (handle) => {
      const i = timers.indexOf(handle as { fn: () => void; due: number })
      if (i >= 0) timers.splice(i, 1)
    }
  }
  const refresher = createRefresher(deps)

  async function runUntil(end: number, perTick?: () => void): Promise<void> {
    for (;;) {
      const nextTick = base + (tickIndex + 1) * MINUTE
      const timer = timers.reduce<{ fn: () => void; due: number } | null>((a, b) => (a === null || b.due < a.due ? b : a), null)
      if (timer !== null && timer.due <= nextTick && timer.due <= end) {
        timers.splice(timers.indexOf(timer), 1)
        t = Math.max(t, timer.due)
        timer.fn()
        await refresher.runCli()
      } else if (nextTick <= end) {
        tickIndex++
        t = Math.max(t, nextTick)
        perTick?.()
        await refresher.tick()
      } else {
        break
      }
    }
  }

  function answer(key: string): Envelope {
    if (key === 'bot list') return { ok: true, result: { bots: BOTS.map((name, i) => ({ id: `id-${i}`, name })) } }
    if (key === 'agent list') return { ok: true, result: { agents: [] } }
    if (key === 'worktree ps') return { ok: true, result: { worktrees: [] } }
    if (key.startsWith('bot item list')) return { ok: true, result: { items: [] } }
    return { ok: true, result: { agents: [] } }
  }

  return {
    cli,
    statusTries,
    runUntil,
    tick: () => refresher.tick().then(() => undefined),
    now: () => t,
    refresher
  }
}

const agentStarts = (h: Harness): number[] => h.cli.filter((c) => c.key === 'agent list').map((c) => c.at)

test('a failed status-bar update is sent again on a later tick, even though nothing else changed', async () => {
  const h = harness({ statusFailures: 1 })
  await h.tick()
  assert.equal(h.statusTries.length, 1, 'the first publish tries the status bar once')
  assert.equal(h.statusTries[0].ok, false)
  await h.runUntil(h.now() + 3 * MINUTE)
  assert.equal(h.statusTries.length, 2, 'a later tick sends the same value again')
  assert.equal(h.statusTries[1].ok, true)
  assert.equal(h.statusTries[1].text, h.statusTries[0].text)
})

test('status-bar retries wait 1, 2, 4 and then 5 minutes from each failure, and start no process', async () => {
  const h = harness({ statusFailures: 3 })
  await h.tick()
  const callsAfterFirstPass = h.cli.length
  await h.runUntil(h.now() + 10 * MINUTE)
  const tries = h.statusTries
  assert.equal(tries.length, 4, 'three failures, then a success')
  assert.deepEqual(
    tries.map((s) => s.ok),
    [false, false, false, true]
  )
  // Each wait is measured from the failure, and runs to the first tick after it (ticks are a minute apart).
  const waits = [1, 2, 4]
  for (let i = 0; i < waits.length; i++) {
    const gap = tries[i + 1].at - tries[i].at
    assert.ok(gap >= waits[i] * MINUTE, `wait ${i + 1} is at least ${waits[i]} minute(s), got ${gap / SECOND} s`)
    assert.ok(gap < (waits[i] + 1) * MINUTE, `wait ${i + 1} ends at the first tick after it`)
  }
  assert.equal(h.cli.length, callsAfterFirstPass, 'a status retry starts no orca process while the panel is closed')
})

test('with the panel open for one hour, the agent list is read about every two minutes, measured from each read', async () => {
  const h = harness()
  h.refresher.heartbeat()
  await h.tick()
  await h.runUntil(h.now() + 60 * MINUTE, () => h.refresher.heartbeat())
  const starts = agentStarts(h)
  assert.ok(starts.length >= 29 && starts.length <= 31, `about 30 agent-list reads in an hour, got ${starts.length} (simulated)`)
  for (let i = 1; i < starts.length; i++) {
    const gap = starts[i] - starts[i - 1]
    assert.ok(gap <= 2 * MINUTE + 30 * SECOND, `a two-minute cadence never stretches to ${Math.round(gap / SECOND)} s`)
  }
})

test('with an agent event every minute, any two agent-list reads start at least 60 seconds apart', async () => {
  const h = harness()
  h.refresher.heartbeat()
  await h.tick()
  await h.runUntil(h.now() + 30 * MINUTE, () => {
    h.refresher.heartbeat()
    h.refresher.onAgentEvent()
  })
  const starts = agentStarts(h)
  assert.ok(starts.length > 2, 'events must bring reads forward')
  for (let i = 1; i < starts.length; i++) {
    assert.ok(starts[i] - starts[i - 1] >= MINUTE, `reads at ${starts[i - 1]} and ${starts[i]} are too close`)
  }
})

test('the status-bar retry delays are 1, 2, 4, then 5 minutes, and stay at 5', () => {
  const minutesFor = [1, 2, 3, 4, 5, 6].map((n) => statusRetryDelay(n) / MINUTE)
  assert.deepEqual(minutesFor, [1, 2, 4, 5, 5, 5])
})
