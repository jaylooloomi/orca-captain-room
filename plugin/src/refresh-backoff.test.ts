// Refresher scheduling and failure rules, on a fake clock. No `orca` process; every answer is invented.
import { assert, test } from 'orca/testing'
import { createRefresher, type RefreshDeps } from './refresh'
import type { Envelope } from './parse'

const MINUTE = 60_000
const BOT_NAMES = Array.from({ length: 13 }, (_, i) => `bot-${String(i + 1).padStart(2, '0')}`)

interface Opts {
  agentListFails?: () => boolean
  botListFails?: () => boolean
  groupsFail?: () => boolean
  hostFails?: () => boolean
  /** Host call for one workspace's agents; lets a test hold or change the answer. */
  agentsList?: (call: number, workspaceId: string) => Promise<unknown> | unknown
  items?: Record<string, unknown[]>
  /** When true, workspace.list reports one working workspace, so agents.list is called. */
  busyWorkspace?: boolean
  /** Busy workspaces by id; overrides `busyWorkspace`. */
  busyWorkspaces?: string[]
  /** The rows `orca agent list` returns. */
  cliAgents?: () => unknown[]
  /** When true, the group cache write throws. */
  storageFails?: () => boolean
}

function harness(opts: Opts = {}) {
  let t = 1_000_000_000
  const cli: string[] = []
  const host: string[] = []
  const statuses: string[] = []
  let groupReads = 0
  let storageWrites = 0
  let agentsCalls = 0
  const timers: { fn: () => void; due: number }[] = []
  const answer = (key: string): Envelope => {
    if (key === 'bot list') {
      if (opts.botListFails?.()) return { ok: false, code: 'action_failed', message: 'failed' }
      return { ok: true, result: { bots: BOT_NAMES.map((name, i) => ({ id: `id-${i}`, name })) } }
    }
    if (key === 'agent list' && opts.agentListFails?.()) return { ok: false, code: 'action_failed', message: 'failed' }
    if (key.startsWith('bot item list')) {
      const bot = key.split(' ').pop() ?? ''
      return { ok: true, result: { items: opts.items?.[bot] ?? [] } }
    }
    if (key === 'worktree ps') return { ok: true, result: { worktrees: [] } }
    if (key === 'agent list') return { ok: true, result: { agents: opts.cliAgents?.() ?? [] } }
    return { ok: true, result: { agents: [] } }
  }
  const deps: RefreshDeps = {
    cli: async (args) => {
      const key = args.join(' ')
      cli.push(key)
      return answer(key)
    },
    readGroups: async () => {
      groupReads++
      if (opts.groupsFail?.()) return { ok: false, reason: '群組資料暫時讀不到（TEST）' }
      return { ok: true, rows: [], driver: 'node:sqlite' }
    },
    scanFolders: () => ({ ok: true, folders: [] }),
    hostCall: async (method, params) => {
      host.push(method)
      if (method === 'workspace.list') {
        if (opts.hostFails?.()) throw new Error('host down')
        const ids = opts.busyWorkspaces ?? (opts.busyWorkspace ? ['ws-1'] : [])
        return { workspaces: ids.map((id) => ({ id, status: { state: 'working' } })) }
      }
      if (method === 'agents.list') {
        agentsCalls++
        const ws = (params as { workspaceId?: string } | undefined)?.workspaceId ?? ''
        return opts.agentsList ? opts.agentsList(agentsCalls, ws) : { agents: [] }
      }
      void params
      return {}
    },
    storageGet: async () => null,
    storageSet: async () => {
      storageWrites++
      if (opts.storageFails?.()) throw new Error('disk full')
    },
    setStatus: async (text) => {
      statuses.push(text)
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
  async function minutes(n: number, perMinute?: () => void): Promise<void> {
    for (let m = 0; m < n; m++) {
      t += MINUTE
      for (const timer of timers.filter((x) => x.due <= t)) {
        timers.splice(timers.indexOf(timer), 1)
        timer.fn()
      }
      perMinute?.()
      await refresher.tick()
    }
  }
  return {
    refresher,
    cli,
    host,
    statuses,
    groupReads: () => groupReads,
    storageWrites: () => storageWrites,
    agentsCalls: () => agentsCalls,
    minutes,
    now: () => t
  }
}

// ---- the status count knows when it does not know -----------------------------------------------
test('the status bar does not say 等你 0 while the agent list has never been read', async () => {
  const h = harness({ agentListFails: () => true })
  h.refresher.touchPanel()
  await h.minutes(1, () => h.refresher.heartbeat())
  assert.notEqual(h.statuses.at(-1), '等你 0', `status was ${h.statuses.at(-1)}`)
})

// ---- a failure while closed is not skipped when the panel opens ------------------------------------
test('a failed agent list while closed keeps its backoff when the panel opens', async () => {
  let failing = true
  const h = harness({ agentListFails: () => failing })
  await h.minutes(1) // closed; the agent list fails
  failing = true
  h.refresher.touchPanel() // the panel opens: the normal open cadence is shorter
  const calls = h.cli.filter((c) => c === 'agent list').length
  await h.minutes(4, () => h.refresher.heartbeat()) // minutes 2 to 5 after the failure
  assert.equal(
    h.cli.filter((c) => c === 'agent list').length - calls,
    0,
    'agent list was retried inside the 5-minute backoff'
  )
})

// ---- storage and group reads ---------------------------------------------------------------------
test('an unchanged group list is not written to storage every minute', async () => {
  const h = harness()
  h.refresher.touchPanel()
  await h.minutes(60, () => h.refresher.heartbeat())
  assert.ok(h.storageWrites() <= 2, `storage written ${h.storageWrites()} times in an open hour with no change`)
})

test('a failing group read backs off instead of running every minute', async () => {
  const h = harness({ groupsFail: () => true })
  h.refresher.touchPanel()
  await h.minutes(10, () => h.refresher.heartbeat())
  assert.ok(h.groupReads() <= 2, `group database read ${h.groupReads()} times in 10 open minutes`)
})

// ---- host pass: retry while open, and no overwrite by a slow old pass -----------------------------
test('a failed host pass is retried while the panel is open, and the notice clears on success', async () => {
  let down = true
  const h = harness({ hostFails: () => down })
  h.refresher.touchPanel()
  await h.minutes(1, () => h.refresher.heartbeat())
  h.refresher.onAgentEvent()
  await h.minutes(1, () => h.refresher.heartbeat())
  assert.ok(h.refresher.snapshot()?.notice?.includes('即時狀態'), 'the failure must show a notice')
  down = false
  await h.minutes(6, () => h.refresher.heartbeat()) // no new event: the retry must come from the panel's own timing
  assert.equal(h.refresher.snapshot()?.notice ?? null, null, 'the notice must clear after a successful retry')
})

test('a slow older host pass cannot overwrite a newer result', async () => {
  let resolveFirst: (v: unknown) => void = () => undefined
  const h = harness({
    busyWorkspace: true,
    agentsList: (call) =>
      call === 1
        ? new Promise((resolve) => {
            resolveFirst = resolve
          })
        : { agents: [{ orcaSessionId: 'host-s1', state: 'done', title: '完成', terminalId: 'term-1' }] }
  })
  // workspace.list reports one busy workspace; the first agents.list is held open.
  h.refresher.touchPanel()
  await h.minutes(1, () => h.refresher.heartbeat())
  const first = h.refresher.hostPass()
  const second = h.refresher.hostPass()
  await new Promise((r) => setTimeout(r, 0))
  resolveFirst({ agents: [{ orcaSessionId: 'host-s1', state: 'blocked', title: '等待', terminalId: 'term-1' }] })
  await Promise.all([first, second])
  assert.equal(h.refresher.snapshot()?.waiting, 0, 'the newer pass (done) must win over the older one (blocked)')
})

// ---- host rows and CLI rows: the newer successful read wins; a shown host row that failed is stale --
test('a CLI row newer than the last good host pass is shown when the host pass fails', async () => {
  let cli: unknown[] = []
  let hostDown = false
  const h = harness({
    busyWorkspace: true,
    cliAgents: () => cli,
    hostFails: () => hostDown,
    agentsList: () => ({ agents: [{ sessionId: 'sess-1', state: 'working', title: '工作', terminalId: 'term-1' }] })
  })
  h.refresher.touchPanel()
  await h.refresher.hostPass() // the host says working
  cli = [{ orcaSessionId: 'sess-1', state: 'waiting', title: '等待' }]
  await h.minutes(1, () => h.refresher.heartbeat()) // the CLI read is newer and says waiting
  hostDown = true
  await h.refresher.hostPass() // the host pass now fails
  assert.equal(h.statuses.at(-1), '等你 1', 'the newer CLI row must not be hidden by the older host row')
})

test('a host row still shown after its pass failed makes the count stale', async () => {
  let hostDown = false
  const h = harness({
    busyWorkspace: true,
    hostFails: () => hostDown,
    agentsList: () => ({ agents: [{ sessionId: 'sess-2', state: 'blocked', title: '等待', terminalId: 'term-2' }] })
  })
  h.refresher.touchPanel()
  await h.minutes(1, () => h.refresher.heartbeat()) // the CLI list is read (empty), so the count is known
  await h.refresher.hostPass() // the host says blocked
  hostDown = true
  await h.refresher.hostPass()
  assert.equal(h.statuses.at(-1), '等你 1（資料舊）', `status was ${h.statuses.at(-1)}`)
})

test('a host row newer than the last CLI read is not replaced by the older CLI row', async () => {
  const h = harness({
    busyWorkspace: true,
    cliAgents: () => [{ orcaSessionId: 'sess-3', state: 'waiting', title: '等待' }],
    agentsList: () => ({ agents: [{ sessionId: 'sess-3', state: 'done', title: '完成', terminalId: 'term-3' }] })
  })
  h.refresher.touchPanel()
  await h.minutes(1, () => h.refresher.heartbeat()) // CLI read: waiting
  await h.refresher.hostPass() // host read later: done
  assert.equal(h.statuses.at(-1), '等你 0', `status was ${h.statuses.at(-1)}`)
})

// ---- every entry point honours the host retry time -----------------------------------------------
test('a failed host pass is not retried by an event or an explicit call before its retry time', async () => {
  const h = harness({ busyWorkspace: true, hostFails: () => true })
  h.refresher.touchPanel()
  await h.minutes(1, () => h.refresher.heartbeat())
  await h.refresher.hostPass() // fails; the next try is due 5 minutes later
  const before = h.host.filter((m) => m === 'workspace.list').length
  h.refresher.onAgentEvent() // an event: debounced, then a host pass
  await h.refresher.hostPass() // an explicit call, such as the panel asking for a snapshot
  await h.minutes(2, () => h.refresher.heartbeat()) // still inside the backoff
  const after = h.host.filter((m) => m === 'workspace.list').length
  assert.equal(after - before, 0, `host pass ran ${after - before} times inside its backoff`)
})

// ---- a group cache write that keeps failing is retried with backoff ------------------------------
test('a group cache write that keeps failing is retried with backoff, not every minute', async () => {
  const h = harness({ storageFails: () => true })
  h.refresher.touchPanel()
  await h.minutes(60, () => h.refresher.heartbeat())
  assert.ok(h.storageWrites() <= 6, `storage write attempted ${h.storageWrites()} times in an hour while it keeps failing`)
})

// ---- per-row merge: the newer row wins by its own time; a host terminal survives a newer CLI row -----
test('a stuck or empty workspace does not make an old host row newer than a CLI row', async () => {
  const h = harness({
    busyWorkspaces: ['ws-a', 'ws-b'],
    cliAgents: () => [{ orcaSessionId: 'sess-r', state: 'waiting', title: '等待', updatedAt: 2000, worktreeId: null }],
    agentsList: (_call, ws) =>
      ws === 'ws-a'
        ? { agents: [{ sessionId: 'sess-r', state: 'working', title: '工作', terminalId: 'term-r', stateStartedAt: 1000 }] }
        : { agents: [] }
  })
  h.refresher.touchPanel()
  await h.refresher.hostPass() // ws-a: working since 1000; ws-b: empty
  await h.minutes(1, () => h.refresher.heartbeat()) // CLI: waiting, updated at 2000
  assert.equal(h.statuses.at(-1), '等你 1', `status was ${h.statuses.at(-1)}`)
  await h.refresher.hostPass() // a later pass: ws-a unchanged, ws-b empty again
  assert.equal(h.statuses.at(-1), '等你 1', 'an empty workspace must not make the old working row newer')
})

test('a host terminal survives when the CLI row for the same session is newer', async () => {
  const h = harness({
    busyWorkspaces: ['ws-t'],
    cliAgents: () => [{ orcaSessionId: 'sess-t', state: 'waiting', title: '等待', updatedAt: 2000, worktreeId: 'ws-t' }],
    agentsList: () => ({ agents: [{ sessionId: 'sess-t', state: 'working', title: '工作', terminalId: 'term-t', stateStartedAt: 1000 }] })
  })
  h.refresher.touchPanel()
  await h.refresher.hostPass()
  await h.minutes(1, () => h.refresher.heartbeat())
  const item = h.refresher.snapshot()?.mail.find((m) => m.sessionId === 'sess-t')
  assert.equal(item?.status, 'needs-you', 'the CLI row is newer and needs a reply')
  assert.equal(item?.open?.kind === 'worker' ? item.open.terminalId : null, 'term-t', 'the host terminal must survive the newer CLI row')
})

test('a workspace whose read fails makes only its own rows old; the other workspace stays fresh', async () => {
  let aState = 'working'
  let aStart = 1000
  let bDown = false
  const h = harness({
    busyWorkspaces: ['ws-a', 'ws-b'],
    agentsList: (_call, ws) => {
      if (ws === 'ws-a') return { agents: [{ sessionId: 'sess-a', state: aState, title: '甲', terminalId: 'term-a', stateStartedAt: aStart }] }
      if (bDown) throw new Error('ws-b is down')
      return { agents: [{ sessionId: 'sess-b', state: 'blocked', title: '乙', terminalId: 'term-b', stateStartedAt: 1000 }] }
    }
  })
  h.refresher.touchPanel()
  await h.minutes(1, () => h.refresher.heartbeat()) // the CLI list is read (empty), so the count is known
  await h.refresher.hostPass() // a: working, b: blocked
  aState = 'waiting'
  aStart = 2000
  bDown = true
  await h.refresher.hostPass() // a is fresh (waiting); b's read fails and keeps its old blocked row
  assert.equal(h.statuses.at(-1), '等你 2（資料舊）', `status was ${h.statuses.at(-1)}`)
})
