// Refresher behaviour with a fake clock, fake timers, and fake CLI calls.
// No `orca` process and no real data: every answer below is invented.
import { assert, test } from 'orca/testing'
import { createRefresher, type RefreshDeps } from './refresh'
import type { Envelope } from './parse'

const MINUTE = 60_000
const BOT_NAMES = Array.from({ length: 13 }, (_, i) => `bot-${String(i + 1).padStart(2, '0')}`)

interface Overrides {
  agents?: unknown[]
  dispatches?: Map<string, string>
  nextCursor?: string
  cliFails?: (key: string) => boolean
  storageSetFails?: boolean
  items?: Record<string, unknown[]>
  /** The group rows the database read returns; read on every call, so a test can change them. */
  groupRows?: () => { id: string; record: string }[]
}

function harness(overrides: Overrides = {}) {
  let t = 1_000_000_000
  const cliCalls: string[] = []
  const posts: number[] = []
  const statuses: string[] = []
  let groupReads = 0
  const timers: { fn: () => void; due: number }[] = []
  const ok = (result: unknown): Envelope => ({ ok: true, result })
  const answer = (key: string): Envelope => {
    if (overrides.cliFails?.(key)) return { ok: false, code: 'action_failed', message: 'failed' }
    if (key === 'bot list') return ok({ bots: BOT_NAMES.map((name, i) => ({ id: `id-${i}`, name })) })
    if (key === 'worktree ps') return ok({ worktrees: [] })
    if (key === 'agent list') return ok({ agents: overrides.agents ?? [] })
    if (key.startsWith('bot item list')) {
      const bot = key.split(' ').pop() ?? ''
      return ok({ nextCursor: overrides.nextCursor, items: overrides.items?.[bot] ?? [] })
    }
    return ok({})
  }
  const deps: RefreshDeps = {
    cli: async (args) => {
      const key = args.join(' ')
      cliCalls.push(key)
      return answer(key)
    },
    readGroups: async () => {
      groupReads++
      return { ok: true, dispatches: overrides.dispatches, rows: overrides.groupRows?.() ?? [], driver: 'node:sqlite' }
    },
    scanFolders: () => ({ ok: true, folders: [] }),
    storageGet: async () => null,
    storageSet: async () => {
      if (overrides.storageSetFails) throw new Error('storage down')
    },
    setStatus: async (text) => {
      statuses.push(text)
    },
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
  return {
    refresher,
    cliCalls,
    posts,
    statuses,
    groupReads: () => groupReads,
    minutes,
    clock: () => t,
    advance: (ms: number) => (t += ms)
  }
}

/** A group record as Orca stores it: a name and member bot ids. */
const group = (id: string, name: string, botIds: string[]) => ({
  id,
  record: JSON.stringify({ name, members: botIds.map((botId) => ({ botId })) })
})

// ---- the 5-minute idle rule ----------------------------------------------------------------------
test('a panel that sends heartbeats stays open past five minutes, so events still bring a read forward', async () => {
  const h = harness()
  h.refresher.touchPanel()
  await h.minutes(10, () => h.refresher.heartbeat())
  assert.equal(h.refresher.isOpen(), true)
  const before = h.cliCalls.filter((c) => c === 'agent list').length
  h.refresher.onAgentEvent()
  await h.minutes(2, () => h.refresher.heartbeat())
  assert.ok(
    h.cliCalls.filter((c) => c === 'agent list').length > before,
    'an event after the idle period must bring a read'
  )
})

test('a heartbeat starts no CLI process', async () => {
  const h = harness()
  h.refresher.touchPanel()
  await h.refresher.tick()
  const before = h.cliCalls.length
  for (let i = 0; i < 20; i++) h.refresher.heartbeat()
  assert.equal(h.cliCalls.length, before)
})

test('an open panel with heartbeats starts about 59 processes per hour (13 bots)', async () => {
  const h = harness()
  h.refresher.touchPanel()
  await h.minutes(60, () => h.refresher.heartbeat()) // warm-up hour
  const start = h.cliCalls.length
  await h.minutes(60, () => h.refresher.heartbeat())
  // agent list every 2 minutes (30), bot list twice (items every 30 minutes), worktree ps once,
  // and 26 bot item lists (13 bots, twice).
  assert.equal(h.cliCalls.length - start, 59)
})

test('a closed panel starts about 16 processes per hour (13 bots)', async () => {
  const h = harness()
  await h.minutes(60) // warm-up hour, panel never opened
  const start = h.cliCalls.length
  await h.minutes(60)
  assert.equal(h.cliCalls.length - start, 16)
})

// ---- groups: re-read while open, only when due while closed --------------------------------------
test('an open panel re-reads the group list every minute, so a rename shows within a minute', async () => {
  let rows = [group('g1', '甲組', ['id-0'])]
  const h = harness({ groupRows: () => rows })
  h.refresher.touchPanel()
  await h.minutes(2, () => h.refresher.heartbeat())
  assert.equal(h.refresher.snapshot()?.groups[0]?.name, '甲組')
  rows = [group('g1', '乙組', ['id-0'])]
  await h.minutes(1, () => h.refresher.heartbeat())
  assert.equal(h.refresher.snapshot()?.groups[0]?.name, '乙組')
})

test('an open panel reads the group database every minute with no extra process', async () => {
  const h = harness()
  h.refresher.touchPanel()
  await h.minutes(60, () => h.refresher.heartbeat()) // warm-up hour
  const reads = h.groupReads()
  const cli = h.cliCalls.length
  await h.minutes(60, () => h.refresher.heartbeat())
  assert.equal(h.groupReads() - reads, 60)
  assert.equal(h.cliCalls.length - cli, 59, 'the process count per hour is unchanged')
})

test('a closed panel does not read the group database between passes', async () => {
  const h = harness()
  await h.minutes(60) // warm-up hour
  const reads = h.groupReads()
  await h.minutes(60)
  assert.ok(h.groupReads() - reads <= 2, `group database read ${h.groupReads() - reads} times in a closed hour`)
})

// ---- failures keep the last good data, say so, and back off ---------------------------------------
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

test('a bot list that fails at startup is not an empty success, and the retry brings the items back', async () => {
  let failBots = true
  const h = harness({
    items: { 'bot-01': [{ id: 'q1', status: 'needs-you', title: 'Q', updatedAt: 1 }] },
    cliFails: (key) => failBots && key === 'bot list'
  })
  h.refresher.touchPanel()
  await h.minutes(1, () => h.refresher.heartbeat())
  assert.equal(h.statuses.at(-1), '等你 ?（資料不完整）', 'the status bar must not say 等你 0 when nothing was read')
  failBots = false
  await h.minutes(6, () => h.refresher.heartbeat()) // structure and items retry after five minutes
  assert.equal(h.refresher.snapshot()?.waiting, 1)
  assert.equal(h.statuses.at(-1), '等你 1')
})

test('stale mail is marked in the status bar, not shown as a live count', async () => {
  let failItems = false
  const h = harness({
    items: { 'bot-01': [{ id: 'q1', status: 'needs-you', title: 'Q', updatedAt: 1 }] },
    cliFails: (key) => failItems && key.startsWith('bot item list')
  })
  h.refresher.touchPanel()
  await h.minutes(1, () => h.refresher.heartbeat())
  failItems = true
  await h.minutes(31, () => h.refresher.heartbeat())
  assert.equal(h.refresher.snapshot()?.countStatus, 'stale')
  assert.equal(h.statuses.at(-1), '等你 1（資料舊）')
})

// Uses only touchPanel (no heartbeat), so the same test also runs against the old refresher.
test('a failing agent list is retried with backoff, not on every minute tick', async () => {
  const h = harness({ cliFails: (key) => key === 'agent list' })
  h.refresher.touchPanel()
  await h.minutes(10)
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
test('未結案單頁上限與不完整提示', async () => {
  const h = harness({ nextCursor: 'more' })
  await h.refresher.runCli()
  assert.equal(
    h.cliCalls.some((k) => k.startsWith('bot item list --limit 100 --bot')),
    true
  )
  assert.equal(h.refresher.snapshot()?.notice?.includes('100'), true)
  assert.equal(h.refresher.snapshot()?.countStatus, 'unknown')
})
test('七天邊界後不必重查即移除失敗', async () => {
  const h = harness({
    items: { 'bot-01': [{ links: [{ kind: 'dispatch', state: 'failed', settledAt: 1000000000 - 604800000 }] }] }
  })
  await h.refresher.runCli()
  assert.equal(h.refresher.snapshot()?.mail.length, 1)
  const n = h.cliCalls.length
  await h.minutes(1)
  assert.equal(h.cliCalls.length, n)
  assert.equal(h.refresher.snapshot()?.mail.length, 0)
})

test('Bot 清單讀取失敗不代表大副被刪除', async () => {
  const h = harness({ cliFails: (k) => k === 'bot list' })
  await h.refresher.runCli()
  assert.equal(h.refresher.snapshot()?.botsReady, false)
  assert.equal(h.refresher.snapshot()?.countStatus, 'unknown')
})

async function linkedMail(status: string) {
  const h = harness({
    dispatches: new Map([
      ['d', 's'],
      ['e', 't'],
      ['f', 'v']
    ]),
    agents: ['s', 't', 'u', 'v'].map((orcaSessionId, index) => ({
      orcaSessionId,
      updatedAt: 12345 + index,
      state: orcaSessionId === 'v' ? 'working' : 'blocked',
      agent: 'Demo',
      title: 'Same'
    })),
    items: {
      'bot-01': [
        {
          uid: 'item',
          title: 'Same',
          status,
          chat: { id: 'home' },
          links: [
            { kind: 'dispatch', ref: 'old', latest: 'd', state: 'failed' },
            { kind: 'dispatch', ref: 'e' },
            { kind: 'dispatch', ref: 'f' }
          ]
        }
      ]
    }
  })
  await h.refresher.runCli()
  const snap = h.refresher.snapshot()!
  const row = snap.mail.find((m) => m.key === 'item')!
  return { snap, row, statusText: h.statuses.at(-1) }
}

test('只有 worker 等回覆時，開啟最近更新的待回覆 worker，略過更新的進行中 worker', async () => {
  const { row } = await linkedMail('in_progress')
  assert.equal(row.updatedAt, 12348)
  assert.equal(row.status, 'needs-you')
  assert.equal(row.workerCount, 3)
  assert.deepEqual(row.open, { kind: 'worker', sessionId: 't', worktreeId: null, botName: null })
})

test('項目與 worker 都等回覆時開項目對話，狀態列與信箱同時計入合併列及未配對列', async () => {
  const { snap, row, statusText } = await linkedMail('needs_you')
  assert.deepEqual(row.open, { kind: 'bot', botName: 'bot-01', chatId: 'home' })
  assert.equal(snap.mail.length, 2)
  assert.equal(snap.mail.filter((m) => m.status === 'needs-you').length, 2)
  assert.equal(snap.waiting, 2)
  assert.equal(statusText, '等你 2')
})
