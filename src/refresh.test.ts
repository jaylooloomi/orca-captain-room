// Refresher behaviour with a fake clock, fake timers, and fake CLI calls.
// No `orca` process and no real data: every answer below is invented.
import { assert, test } from 'orca/testing'
import { createRefresher, type RefreshDeps } from './refresh'
import type { Envelope } from './parse'

const MINUTE = 60_000
const BOT_NAMES = Array.from({ length: 13 }, (_, i) => `bot-${String(i + 1).padStart(2, '0')}`)

interface Overrides {
  readQuestions?: RefreshDeps['readQuestions']
  names?: string[]
  scan?: RefreshDeps['scanFolders']
  worktrees?: unknown[]
  agents?: unknown[]
  beforeAgents?: () => Promise<void>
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
    if (key === 'bot list')
      return ok({ bots: (overrides.names ?? BOT_NAMES).map((name, i) => ({ id: `id-${i}`, name })) })
    if (key === 'worktree ps') return ok({ worktrees: overrides.worktrees ?? [] })
    if (key === 'agent list') return ok({ agents: overrides.agents ?? [] })
    if (key.startsWith('bot item list')) {
      const bot = key.split(' ').pop() ?? ''
      return ok({ nextCursor: overrides.nextCursor, items: overrides.items?.[bot] ?? [] })
    }
    return ok({})
  }
  const deps: RefreshDeps = {
    readQuestions: overrides.readQuestions,
    cli: async (args) => {
      const key = args.join(' ')
      cliCalls.push(key)
      if (key === 'agent list' && overrides.beforeAgents) await overrides.beforeAgents()
      return answer(key)
    },
    readGroups: async () => {
      groupReads++
      return { ok: true, dispatches: overrides.dispatches, rows: overrides.groupRows?.() ?? [], driver: 'node:sqlite' }
    },
    scanFolders: overrides.scan ?? (() => ({ ok: true, folders: [] })),
    storageGet: async () => null,
    storageSet: async () => {
      if (overrides.storageSetFails) throw new Error('storage down')
    },
    setStatus: async (text) => {
      statuses.push(text)
    },
    post: (waiting) => posts.push(waiting),
    log: () => {},
    locale: 'zh-Hant',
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
    nextTimer: () => Math.min(...timers.map(timer => timer.due - t)),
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
  rows = [group('g1', '乙組', ['id-1', 'id-2'])]
  await h.minutes(1, () => h.refresher.heartbeat())
  assert.equal(h.refresher.snapshot()?.groups[0]?.name, '乙組')
  assert.deepEqual(
    h.refresher.snapshot()?.groups[0].members.map((b) => b.id),
    ['id-1', 'id-2']
  )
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
  assert.equal(planBot('').type, 'none')
  assert.equal(planBot('未標示 Bot').type, 'bot-home')
  assert.equal(planBot('自由船員').type, 'bot-home')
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

async function linkedMail(status: string, mixed = false) {
  const h = harness({
    dispatches: new Map([
      ['d', 's'],
      ['e', 't'],
      ['f', 'v']
    ]),
    agents: ['s', 't', 'u', 'v'].map((orcaSessionId, index) => ({
      orcaSessionId,
      updatedAt: (mixed ? 999_990_000 : 12345) + index,
      state: orcaSessionId === 'v' ? 'working' : mixed ? 'done' : 'blocked',
      agent: mixed && orcaSessionId === 'v' ? 'Active' : 'Demo',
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
            { kind: 'dispatch', ref: 'old', latest: 'd', state: mixed ? 'done' : 'failed' },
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
  assert.equal(row.workerCount, 2)
  assert.deepEqual(row.agents, ['Demo', 'Demo'])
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

test('進行中的合併列只計入仍在工作的 worker', async () => {
  const { row } = await linkedMail('in_progress', true)
  assert.equal(row.status, 'in-progress')
  assert.equal(row.workerCount, 1)
  assert.equal(row.agent, 'Active')
  assert.equal(row.agents, undefined)
})

function renameFixture() {
  const names = ['Before', 'Other']
  let broken = false
  let fail = ''
  const item = { uid: 'letter', status: 'needs_you', title: 'Question' }
  const h = harness({
    names,
    scan: () =>
      broken
        ? { ok: false, reason: 'read failed' }
        : {
            ok: true,
            folders: [...names, 'Archived'].map((name, i) => ({
              name,
              id: name === 'Archived' ? 'archive' : 'id-' + i,
              dir: name === 'Archived' ? 'archive' : String(i),
              avatar: '',
              avatarRevision: ''
            }))
          },
    cliFails: (k) => !!fail && k.startsWith(fail),
    groupRows: () => [group('g', 'Team', ['id-0'])],
    worktrees: [{ worktreeId: 'wt', bot: 'Before', repo: 'Project' }],
    agents: [{ orcaSessionId: 's', worktreeId: 'wt', state: 'working', updatedAt: 123 }],
    items: { Before: [item], After: [item] }
  })
  h.refresher.touchPanel()
  return { ...h, names, breakScan: (v: boolean) => (broken = v), fail: (v: string) => (fail = v) }
}

test('重開即偵測改名，封存資料夾不重複觸發，所有名稱與點擊同步', async () => {
  const h = renameFixture()
  await h.refresher.runCli()
  const start = h.cliCalls.length
  h.names[0] = 'After'
  h.breakScan(true)
  await h.refresher.runCli()
  assert.equal(h.refresher.snapshot()?.bots?.[0].name, 'Before')
  h.breakScan(false)
  h.refresher.touchPanel()
  await h.refresher.runCli()
  const s = h.refresher.snapshot()!
  assert.equal(s.groups[0].members[0].name, 'After')
  assert.equal(s.bots?.[0].workers[0].botName, 'After')
  assert.equal(s.mail.length, 2)
  assert.equal(JSON.stringify(s).includes('Before'), false)
  assert.deepEqual(s.mail.find((m) => m.key === 'letter')?.open, { kind: 'bot', botName: 'After', chatId: null })
  await h.refresher.tick()
  assert.deepEqual(h.cliCalls.slice(start), ['bot list', 'bot item list --limit 100 --bot After'])
})

for (const command of ['bot list', 'bot item list'])
  test('改名重讀失敗退避 ' + command, async () => {
    const h = renameFixture()
    await h.refresher.runCli()
    h.names[0] = 'After'
    h.fail(command)
    await h.minutes(1)
    const count = () => h.cliCalls.filter((k) => k.startsWith(command)).length
    assert.equal(count(), command === 'bot list' ? 2 : 3)
    assert.equal(h.refresher.snapshot()?.waiting, 1)
    h.fail('')
    await h.minutes(4, () => h.refresher.heartbeat())
    assert.equal(count(), command === 'bot list' ? 2 : 3)
    await h.minutes(1)
    assert.equal(h.refresher.snapshot()?.bots?.[0].name, 'After')
    assert.equal(count(), command === 'bot list' ? 3 : 4)
  })

test('改名後定期重讀仍能識別工作樹回傳的舊名', async () => {
  const h = renameFixture()
  await h.refresher.runCli()
  h.names[0] = 'After'
  await h.minutes(61, () => h.refresher.heartbeat())
  assert.equal(h.refresher.snapshot()?.bots?.[0].workers[0]?.botName, 'After')
})

test('新增只查新 Bot 的項目，移除後不查已移除的 Bot', async () => {
  const h = renameFixture()
  await h.refresher.runCli()
  const start = h.cliCalls.length
  h.names.push('Added')
  await h.refresher.tick()
  assert.equal(h.refresher.snapshot()?.bots?.length, 3)
  h.names.pop()
  await h.refresher.tick()
  assert.equal(h.refresher.snapshot()?.bots?.length, 2)
  assert.deepEqual(h.cliCalls.slice(start), ['bot list', 'bot item list --limit 100 --bot Added', 'bot list'])
})

test('面板開啟且每分鐘有事件時每小時 89 個程序', async () => {
  const h = harness()
  h.refresher.touchPanel()
  const event = () => {
    h.refresher.heartbeat()
    h.refresher.onAgentEvent()
  }
  await h.minutes(60, event)
  const start = h.cliCalls.length
  await h.minutes(60, event)
  assert.equal(h.cliCalls.length - start, 89)
})

test('只換頭像在下一分鐘發布，不額外執行指令', async () => {
  let avatar = 'mascot:A1'
  const h = harness({
    names: ['Demo'],
    scan: () => ({ ok: true, folders: [{ id: 'id-0', name: 'Demo', dir: 'demo', avatar, avatarRevision: '1' }] }),
    groupRows: () => [group('g', 'Team', ['id-0'])]
  })
  h.refresher.touchPanel()
  await h.refresher.runCli()
  const start = h.cliCalls.length
  for (const next of ['upload:a', 'upload:b', 'mascot:B1']) {
    avatar = next
    const posts = h.posts.length
    await h.minutes(1, () => h.refresher.heartbeat())
    assert.equal(h.posts.length, posts + 1)
    const key = avatar.startsWith('mascot:') ? avatar : JSON.stringify(['id-0', avatar, '1'])
    assert.equal(h.refresher.snapshot()?.groups[0].members[0].avatarKey, key)
  }
  assert.deepEqual(h.cliCalls.slice(start), ['agent list'])
})

test('關閉面板每分鐘更新待答，回覆後補查一次，讀取失敗退回舊清單', async () => {
  const q = { uid: 'i', owner: 'id-0', chat: 'c', title: '確認', updatedAt: 123, status: 'needs_you' as const }
  let rows: (typeof q)[] | null = []
  const h = harness({
    readQuestions: async () => rows,
    items: { 'bot-01': [{ uid: 'i', title: '舊問題', status: 'needs_you', chat: { id: 'c' } }] }
  })
  await h.refresher.tick()
  assert.equal(h.refresher.snapshot()?.waiting, 0)
  rows = [q]
  await h.minutes(1)
  assert.equal(h.statuses.at(-1), '等你 1')
  assert.equal(h.refresher.snapshot()?.mail[0].text, '確認')
  await h.refresher.dismiss('i')
  assert.equal(h.refresher.snapshot()?.waiting, 0)
  rows = []
  await h.minutes(1)
  rows = null
  await h.minutes(1)
  assert.equal(h.statuses.at(-1), '等你 1（資料舊）')
  assert.equal(h.cliCalls.length, 17)
  assert.equal(h.cliCalls.filter(key => key === 'agent list').length, 2)
})

test('未識別的擁有者不影響其他項目，回覆後改列進行中，結案移除', async () => {
  const q = { uid: 'i', owner: 'id-0', chat: 'c', title: '確認', updatedAt: 123 }
  const names = ['demo']
  let rows: Awaited<ReturnType<NonNullable<RefreshDeps['readQuestions']>>> = [
    { ...q, status: 'needs_you' }, { ...q, uid: 'next', owner: 'id-1', status: 'needs_you' }
  ]
  const h = harness({ names, readQuestions: async () => rows,
    items: { demo: [{ uid: 'i', title: '舊', status: 'working', chat: { id: 'c' } }] } })
  const mail = () => h.refresher.snapshot()?.mail.map(m => [m.itemId, m.status])
  await h.refresher.tick()
  assert.equal(h.refresher.snapshot()?.countStatus, 'live')
  assert.deepEqual(mail(), [['i','needs-you']])
  names.push('new')
  await h.minutes(60)
  assert.equal(h.refresher.snapshot()?.waiting, 2)
  rows = [{ ...q, status: 'working' }, { ...q, uid: 'new', status: 'working', updatedAt: 124 }]
  await h.minutes(1)
  assert.deepEqual(mail(), [['new','in-progress'],['i','in-progress']])
  rows = []
  await h.minutes(1)
  assert.deepEqual(mail(), [])
})

test('即時進行中項目使用精確派工對應合併新 worker', async () => {
  const h = harness({
    agents: [{ orcaSessionId: 's', state: 'working', title: '任務', updatedAt: 123 }],
    dispatches: new Map([['d', 's']]),
    readQuestions: async () => [{
      uid: 'i', owner: 'id-0', chat: 'home', title: '工作', updatedAt: 123,
      status: 'working', dispatchIds: ['d']
    }]
  })
  await h.refresher.tick()
  assert.equal(h.refresher.snapshot()?.mail.length, 1)
  assert.equal(h.refresher.snapshot()?.mail[0].workerCount, 1)
})

test('群組紀錄損壞或成員欄位不符時，不推算未分組', async () => {
  for (const record of ['{', '{}', '{"members":[{"id":"demo"}]}']) {
    const h = harness({ groupRows: () => [{ id: 'demo', record }] })
    await h.refresher.tick()
    assert.equal(h.refresher.snapshot()?.groupsFresh, false)
  }
})

const pendingQuestion = { uid: 'demo', owner: 'id-0', chat: 'home', title: '問題', status: 'needs_you' as const, updatedAt: 100 }

test('詳情已回覆後，舊待答不復活，同項目新提問仍出現', async () => {
  let rows = [pendingQuestion]
  const h = harness({ readQuestions: async () => rows })
  await h.refresher.tick()
  await h.refresher.dismiss('demo')
  await h.minutes(1)
  assert.equal(h.refresher.snapshot()?.waiting, 0)
  rows = [{ ...pendingQuestion, updatedAt: 101 }]
  await h.minutes(1)
  assert.equal(h.refresher.snapshot()?.waiting, 1)
  await h.refresher.dismiss('demo')
  rows = []
  await h.minutes(1)
  rows = [pendingQuestion]
  await h.minutes(1)
  assert.equal(h.refresher.snapshot()?.waiting, 1)
})

test('回覆後清除同對話的舊等待，保留獨立工作', async () => {
  let rows = [pendingQuestion]
  const h = harness({ readQuestions: async () => rows, agents: [
    { orcaSessionId: 'home', worktreeId: 'folder:demo', state: 'waiting', updatedAt: 101 },
    { orcaSessionId: 'other', state: 'waiting', updatedAt: 102 }
  ] })
  await h.refresher.tick()
  assert.equal(h.refresher.snapshot()?.waiting, 2)
  await h.refresher.dismiss('demo')
  assert.equal(h.refresher.snapshot()?.waiting, 1)
  rows = []
  await h.minutes(1)
  assert.equal(h.cliCalls.filter(key => key === 'agent list').length, 2)
  assert.equal(h.refresher.snapshot()?.waiting, 1)
})

test('補查只恢復回覆後的新等待，五分鐘後依下一份清單恢復', async () => {
  for (const delta of [-1, 0, 1, null]) {
    const agent = { orcaSessionId: 'home', worktreeId: 'folder:demo', state: 'blocked', updatedAt: 101 as number | undefined }
    const h = harness({ readQuestions: async () => [pendingQuestion], agents: [agent] })
    await h.refresher.tick()
    await h.refresher.dismiss('demo')
    agent.updatedAt = delta === null ? undefined : h.clock() + delta
    await h.minutes(1)
    assert.equal(h.refresher.snapshot()?.waiting, delta === 1 ? 1 : 0)
    h.advance(4 * MINUTE)
    h.refresher.touchPanel()
    await h.refresher.runCli()
    assert.equal(h.refresher.snapshot()?.waiting, 1)
  }
})

test('補查已恢復工作後再次等待立即顯示', async () => {
  const agent = { orcaSessionId: 'home', worktreeId: 'folder:demo', state: 'waiting', updatedAt: 101 }
  const h = harness({ readQuestions: async () => [pendingQuestion], agents: [agent] })
  await h.refresher.tick()
  await h.refresher.dismiss('demo')
  agent.state = 'working'
  await h.minutes(1)
  agent.state = 'waiting'
  h.advance(MINUTE)
  h.refresher.touchPanel()
  await h.refresher.runCli()
  assert.equal(h.refresher.snapshot()?.waiting, 1)
})

test('不開詳情也會在下次查詢移除舊等待，保留其他對話', async () => {
  for (const updatedAt of [99, 100, 101]) {
    let rows = [pendingQuestion]
    const h = harness({ readQuestions: async () => rows, agents: [
      { orcaSessionId: 'home', worktreeId: 'folder:demo', state: 'waiting', updatedAt },
      { orcaSessionId: 'other', worktreeId: 'folder:demo', state: 'waiting', updatedAt: 102 }
    ] })
    await h.refresher.tick()
    rows = []
    h.advance(59000)
    await h.refresher.tick()
    assert.equal(h.refresher.snapshot()?.waiting, 1)
    assert.equal(h.cliCalls.filter(key => key === 'agent list').length, 1)
    assert.equal(h.nextTimer(), 1000)
    assert.ok(h.refresher.snapshot()?.mail.some(m => m.sessionId === 'other'))
  }
})

test('其他 Bot 的同名對話不受回覆影響', async () => {
  const h = harness({
    readQuestions: async () => [pendingQuestion],
    worktrees: [{ worktreeId: 'folder:other', bot: 'bot-02' }],
    agents: [{ orcaSessionId: 'home', worktreeId: 'folder:other', state: 'waiting', updatedAt: 100 }]
  })
  await h.refresher.tick()
  await h.refresher.dismiss('demo')
  assert.equal(h.refresher.snapshot()?.waiting, 1)
})

test('回覆前已開始的清單不可恢復舊等待，新的問題仍會顯示', async () => {
  let release!: () => void
  let started!: () => void
  const reading = new Promise<void>(resolve => { started = resolve })
  let rows = [pendingQuestion]
  const h = harness({
    readQuestions: async () => rows,
    beforeAgents: () => new Promise<void>(resolve => { release = resolve; started() }),
    agents: [{ orcaSessionId: 'home', worktreeId: 'folder:demo', state: 'waiting', updatedAt: 101 }]
  })
  const pass = h.refresher.tick()
  await reading
  await h.refresher.dismiss('demo')
  release()
  await pass
  assert.equal(h.refresher.snapshot()?.waiting, 0)
  rows = [{ ...pendingQuestion, updatedAt: 102 }]
  await h.refresher.tick()
  assert.equal(h.refresher.snapshot()?.mail[0].itemId, 'demo')
})

test('較早的讀取失效仍會啟動 CLI', async () => {
  const h = harness({ readQuestions: async () => [pendingQuestion] })
  const first = h.refresher.tick()
  await h.refresher.dismiss('demo')
  await first
  assert.ok(h.cliCalls.includes('bot list'))
})

test('找不到的項目不預先隱藏', async () => {
  const item = { uid: 'q', title: '提問', status: 'needs-you', chat: { id: 'home' }, updatedAt: 0 }
  const h = harness({ names: ['demo'], items: { demo: [item] } })
  await h.refresher.dismiss('q')
  await h.refresher.tick()
  assert.equal(h.refresher.snapshot()?.waiting, 1)
})

test('較早開始的查詢不可跨過詳情確認或覆蓋較新的查詢', async () => {
  let resolveRead!: (rows: typeof pendingQuestion[]) => void
  const h = harness({ readQuestions: () => new Promise(resolve => { resolveRead = resolve }) })
  const first = h.refresher.tick()
  resolveRead([pendingQuestion])
  await first
  const beforeDismiss = h.refresher.tick()
  await h.refresher.dismiss('demo')
  resolveRead([{ ...pendingQuestion, updatedAt: 101 }])
  await beforeDismiss
  assert.equal(h.refresher.snapshot()?.waiting, 0)
  const slow = h.refresher.tick()
  const old = resolveRead
  const latest = h.refresher.tick()
  resolveRead([{ ...pendingQuestion, updatedAt: 102 }])
  await latest
  old([])
  await slow
  assert.equal(h.refresher.snapshot()?.waiting, 1)
})

test('只有 CLI 時不標舊，同一項目下一次提問可再出現', async () => {
  const item = { uid: 'q', title: '提問', status: 'needs-you', chat: { id: 'home' }, updatedAt: 100 }
  const h = harness({ names: ['demo'], items: { demo: [item] } })
  await h.refresher.tick()
  assert.equal(h.refresher.snapshot()?.countStatus, 'live')
  await h.refresher.dismiss('q')
  await h.minutes(60)
  assert.equal(h.refresher.snapshot()?.waiting, 0)
  item.updatedAt++
  await h.minutes(60)
  assert.equal(h.refresher.snapshot()?.waiting, 1)
  assert.equal(h.refresher.snapshot()?.countStatus, 'live')
})

test('完成時資料庫缺少派工連結，沿用命令列對應並保留專案', async () => {
  const h = harness({
    worktrees: [{worktreeId:'wt', repo:'Demo'}],
    agents: [{ orcaSessionId:'s', worktreeId:'wt', state:'done', updatedAt:999_999_000 }],
    dispatches: new Map([['d','s']]),
    items: { 'bot-01': [{ uid:'i', status:'working', links:[{kind:'dispatch',ref:'d'}] }] },
    readQuestions: async () => [{
      uid:'i', owner:'id-0', chat:'home', title:'Demo', updatedAt:999_999_500, status:'done'
    }]
  })
  await h.refresher.tick()
  const recent = h.refresher.snapshot()?.recent
  assert.equal(recent?.length, 1)
  assert.equal(recent?.[0].key, 'i')
  assert.equal(recent?.[0].project, 'Demo')
})
