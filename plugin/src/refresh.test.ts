// Refresher behaviour with a fake clock, fake timers, and fake CLI and host calls.
// No `orca` process and no real data: every answer below is invented.
import { assert, test } from 'orca/testing'
import { createRefresher, type RefreshDeps } from './refresh'
import type { Envelope } from './parse'

const MINUTE = 60_000
const BOT_NAMES = Array.from({ length: 13 }, (_, i) => `bot-${String(i + 1).padStart(2, '0')}`)

function harness(overrides: { cliFails?: (key: string) => boolean; storageSetFails?: boolean; items?: Record<string, unknown[]> } = {}) {
  let t = 1_000_000_000
  const cliCalls: string[] = []
  const hostCalls: string[] = []
  const posts: number[] = []
  const timers: { fn: () => void; due: number }[] = []
  const ok = (result: unknown): Envelope => ({ ok: true, result })
  const answer = (key: string): Envelope => {
    if (overrides.cliFails?.(key)) return { ok: false, code: 'action_failed', message: 'failed' }
    if (key === 'bot list') return ok({ bots: BOT_NAMES.map((name, i) => ({ id: `id-${i}`, name })) })
    if (key === 'worktree ps') return ok({ worktrees: [] })
    if (key === 'agent list') return ok({ agents: [] })
    if (key.startsWith('bot item list')) {
      const bot = key.split(' ').pop() ?? ''
      return ok({ items: overrides.items?.[bot] ?? [] })
    }
    return ok({})
  }
  const deps: RefreshDeps = {
    cli: async (args) => {
      const key = args.join(' ')
      cliCalls.push(key)
      return answer(key)
    },
    readGroups: async () => ({ ok: true, rows: [], driver: 'node:sqlite' }),
    scanFolders: () => ({ ok: true, folders: [] }),
    hostCall: async (method) => {
      hostCalls.push(method)
      if (method === 'workspace.list') return { workspaces: [] }
      return {}
    },
    storageGet: async () => null,
    storageSet: async () => {
      if (overrides.storageSetFails) throw new Error('storage down')
    },
    setStatus: async () => {},
    post: (waiting) => posts.push(waiting),
    log: () => {},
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
  /** Advances the clock minute by minute, running due timers and the tick, like the worker does. */
  async function minutes(n: number, perMinute?: (m: number) => void): Promise<void> {
    for (let m = 0; m < n; m++) {
      t += MINUTE
      for (const timer of timers.filter((x) => x.due <= t)) {
        timers.splice(timers.indexOf(timer), 1)
        timer.fn()
      }
      perMinute?.(m)
      await refresher.tick()
    }
  }
  return { refresher, cliCalls, hostCalls, posts, minutes, clock: () => t, advance: (ms: number) => (t += ms) }
}

// ---- the 5-minute idle rule ----------------------------------------------------------------------
test('a panel that sends heartbeats stays open past five minutes, so events still refresh it', async () => {
  const h = harness()
  h.refresher.touchPanel()
  await h.minutes(10, () => h.refresher.heartbeat())
  assert.equal(h.refresher.isOpen(), true)
  h.refresher.onAgentEvent()
  await h.minutes(1, () => h.refresher.heartbeat())
  assert.equal(h.hostCalls.includes('workspace.list'), true)
})

test('a heartbeat starts no CLI process', async () => {
  const h = harness()
  h.refresher.touchPanel()
  await h.refresher.tick()
  const before = h.cliCalls.length
  for (let i = 0; i < 20; i++) h.refresher.heartbeat()
  assert.equal(h.cliCalls.length, before)
})

test('an open panel with heartbeats starts about 31 processes per hour (13 bots)', async () => {
  const h = harness()
  h.refresher.touchPanel()
  await h.minutes(60, () => h.refresher.heartbeat()) // warm-up hour
  const start = h.cliCalls.length
  await h.minutes(60, () => h.refresher.heartbeat())
  assert.equal(h.cliCalls.length - start, 31)
})

test('a closed panel starts about 16 processes per hour (13 bots)', async () => {
  const h = harness()
  await h.minutes(60) // warm-up hour, panel never opened
  const start = h.cliCalls.length
  await h.minutes(60)
  assert.equal(h.cliCalls.length - start, 16)
})

// ---- failures keep the last good data and back off ------------------------------------------------
test('a failed bot item read keeps the previous items, so the 等你 count does not drop to zero', async () => {
  let failItems = false
  const h = harness({
    items: { 'bot-01': [{ id: 'q1', status: 'needs-you', title: 'Q', updatedAt: 1 }] },
    cliFails: (key) => failItems && key.startsWith('bot item list')
  })
  h.refresher.touchPanel()
  await h.refresher.tick()
  assert.equal(h.refresher.snapshot()?.waiting, 1)
  failItems = true
  h.advance(31 * MINUTE)
  h.refresher.touchPanel()
  await h.refresher.tick()
  const snap = h.refresher.snapshot()
  assert.equal(snap?.waiting, 1)
  assert.ok(snap?.itemsAt !== null && snap?.itemsAt !== undefined, 'snapshot must say when items were last read')
})

test('a failing agent list is retried with backoff, not on every minute tick', async () => {
  const h = harness({ cliFails: (key) => key === 'agent list' })
  h.refresher.touchPanel()
  await h.minutes(10, () => h.refresher.heartbeat())
  const agentCalls = h.cliCalls.filter((c) => c === 'agent list').length
  assert.ok(agentCalls <= 2, `agent list called ${agentCalls} times in 10 minutes`)
})

test('a failing storage write does not stop the snapshot from being published', async () => {
  const h = harness({ storageSetFails: true })
  h.refresher.touchPanel()
  await h.refresher.tick()
  assert.ok(h.refresher.snapshot() !== null)
  assert.equal(h.posts.length > 0, true)
})

// ---- unassigned and worker rows -------------------------------------------------------------------
test('a row with no bot name never becomes a bot click target', async () => {
  const { planBot } = await import('./route')
  assert.equal(planBot('未標示 Bot').type, 'none')
})
