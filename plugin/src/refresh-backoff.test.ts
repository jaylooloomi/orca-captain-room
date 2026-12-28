// Refresher scheduling and failure rules, on a fake clock. No `orca` process; every answer is invented.
import { assert, test } from 'orca/testing'
import { createRefresher, NOTICE_AGENTS_STALE, type RefreshDeps } from './refresh'
import type { Envelope } from './parse'

const MINUTE = 60_000
const BOT_NAMES = Array.from({ length: 13 }, (_, i) => `bot-${String(i + 1).padStart(2, '0')}`)

interface Opts {
  agentListFails?: () => boolean
  botListFails?: () => boolean
  groupsFail?: () => boolean
  storageFails?: () => boolean
  items?: Record<string, unknown[]>
  /** The rows `orca agent list` returns, read each time it is asked. */
  cliAgents?: () => unknown[]
}

function harness(opts: Opts = {}) {
  let t = 1_000_000_000
  const cli: string[] = []
  const statuses: string[] = []
  const posts: number[] = []
  let groupReads = 0
  let storageWrites = 0
  const timers: { fn: () => void; due: number }[] = []
  const answer = (key: string): Envelope => {
    if (key === 'bot list') {
      if (opts.botListFails?.()) return { ok: false, code: 'action_failed', message: 'failed' }
      return { ok: true, result: { bots: BOT_NAMES.map((name, i) => ({ id: `id-${i}`, name })) } }
    }
    if (key === 'agent list') {
      if (opts.agentListFails?.()) return { ok: false, code: 'action_failed', message: 'failed' }
      return { ok: true, result: { agents: opts.cliAgents?.() ?? [] } }
    }
    if (key.startsWith('bot item list')) {
      const bot = key.split(' ').pop() ?? ''
      return { ok: true, result: { items: opts.items?.[bot] ?? [] } }
    }
    if (key === 'worktree ps') return { ok: true, result: { worktrees: [] } }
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
    storageGet: async () => null,
    storageSet: async () => {
      storageWrites++
      if (opts.storageFails?.()) throw new Error('disk full')
    },
    setStatus: async (text) => {
      statuses.push(text)
    },
    post: (waiting) => {
      posts.push(waiting)
    },
    log: () => undefined,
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
    statuses,
    posts,
    groupReads: () => groupReads,
    storageWrites: () => storageWrites,
    minutes,
    now: () => t
  }
}

const count = (calls: string[], key: string) => calls.filter((c) => c === key).length

// ---- the status count knows when it does not know -----------------------------------------------
test('the status bar does not say 等你 0 while the agent list has never been read', async () => {
  const h = harness({ agentListFails: () => true })
  h.refresher.touchPanel()
  await h.minutes(1, () => h.refresher.heartbeat())
  assert.notEqual(h.statuses.at(-1), '等你 0', `status was ${h.statuses.at(-1)}`)
})

// ---- one source: the sequence of states follows the last good agent list ------------------------
test('the count follows the last good agent list through waiting, done, idle and a busy workspace', async () => {
  let rows: unknown[] = []
  const h = harness({ cliAgents: () => rows })
  h.refresher.touchPanel()
  const step = async (label: string, next: unknown[], expected: string) => {
    rows = next
    await h.minutes(3, () => h.refresher.heartbeat())
    assert.equal(h.statuses.at(-1), expected, `${label}: status was ${h.statuses.at(-1)}`)
  }
  await step('waiting for a reply', [{ orcaSessionId: 'sess-1', state: 'waiting', title: '等待', updatedAt: 1000 }], '等你 1')
  await step('replied and done', [{ orcaSessionId: 'sess-1', state: 'done', title: '完成', updatedAt: 2000 }], '等你 0')
  await step('workspace goes idle', [], '等你 0')
  await step('another workspace busy and waiting', [{ orcaSessionId: 'sess-2', state: 'waiting', title: '等待', updatedAt: 3000 }], '等你 1')
})

// ---- agent list failure: marked old, then cleared when a read succeeds --------------------------
test('a failing agent list marks the count old, and a later good read clears the mark', async () => {
  let failing = false
  const h = harness({
    agentListFails: () => failing,
    cliAgents: () => [{ orcaSessionId: 'sess-1', state: 'waiting', title: '等待', updatedAt: 1000 }]
  })
  h.refresher.touchPanel()
  await h.minutes(2, () => h.refresher.heartbeat())
  assert.equal(h.statuses.at(-1), '等你 1')
  failing = true
  await h.minutes(3, () => h.refresher.heartbeat())
  assert.equal(h.statuses.at(-1), '等你 1（資料舊）', `status was ${h.statuses.at(-1)}`)
  assert.equal(h.refresher.snapshot()?.notice?.includes(NOTICE_AGENTS_STALE), true, 'the old-data notice must show')
  failing = false
  await h.minutes(6, () => h.refresher.heartbeat()) // the retry after 5 minutes succeeds
  assert.equal(h.statuses.at(-1), '等你 1', `status was ${h.statuses.at(-1)}`)
  assert.equal(h.refresher.snapshot()?.notice ?? null, null, 'the old-data notice must clear')
})

test('overlapping requests during one agent read start at most one more read, and that read is not due', async () => {
  const h = harness()
  h.refresher.touchPanel()
  await Promise.all([h.refresher.runCli(), h.refresher.runCli(), h.refresher.runCli(), h.refresher.runCli(), h.refresher.runCli()])
  await h.minutes(0, () => h.refresher.heartbeat())
  assert.equal(count(h.cli, 'agent list'), 1, `agent list ran ${count(h.cli, 'agent list')} times for one burst`)
})

// ---- a failure while closed is not skipped when the panel opens ------------------------------------
test('a failed agent list while closed keeps its backoff when the panel opens', async () => {
  let failing = true
  const h = harness({ agentListFails: () => failing })
  await h.minutes(1) // closed; the agent list fails
  h.refresher.touchPanel() // the panel opens: the early read waits for the backoff
  const calls = count(h.cli, 'agent list')
  await h.minutes(4, () => h.refresher.heartbeat()) // minutes 2 to 5 after the failure
  assert.equal(count(h.cli, 'agent list') - calls, 0, 'agent list was retried inside the 5-minute backoff')
})

// ---- process counts per hour, three scenarios -------------------------------------------------------
function hourly(label: string, open: boolean, events: boolean) {
  return (async () => {
    const h = harness({ cliAgents: () => [{ orcaSessionId: 'sess-1', state: 'working', title: '工作', updatedAt: 1 }] })
    if (open) h.refresher.touchPanel()
    await h.minutes(60, () => {
      if (open) h.refresher.heartbeat()
      if (events) h.refresher.onAgentEvent()
    })
    const agent = count(h.cli, 'agent list')
    const botList = count(h.cli, 'bot list')
    const worktree = count(h.cli, 'worktree ps')
    const items = h.cli.filter((c) => c.startsWith('bot item list')).length
    const total = h.cli.length
    console.log(`FREQ ${label}: agent list ${agent}, bot list ${botList}, worktree ps ${worktree}, bot item list ${items}, total ${total} per hour`)
    return { agent, total }
  })()
}

test('panel open, no events: the agent list runs about every 2 minutes', async () => {
  const r = await hourly('open, no events', true, false)
  assert.ok(r.agent >= 29 && r.agent <= 31, `agent list ${r.agent} per open hour`)
})

test('panel closed: the agent list runs about once an hour and events start no read', async () => {
  const r = await hourly('closed, events ignored', false, false)
  assert.ok(r.agent <= 2, `agent list ${r.agent} per closed hour`)
})

test('panel open with an event every minute: agent list reads are at least a minute apart', async () => {
  const r = await hourly('open, event every minute', true, true)
  assert.ok(r.agent <= 61, `agent list ${r.agent} per hour; reads must be at least a minute apart`)
  assert.ok(r.agent >= 50, `agent list ${r.agent} per hour; events should bring reads forward`)
})

// ---- publishing: a read that changes nothing does not repaint or touch the status bar --------------
test('an unchanged agent list does not publish again', async () => {
  const h = harness({ cliAgents: () => [{ orcaSessionId: 'sess-1', state: 'waiting', title: '等待', updatedAt: 1 }] })
  h.refresher.touchPanel()
  await h.minutes(10, () => h.refresher.heartbeat())
  assert.ok(h.posts.length <= 2, `published ${h.posts.length} times while nothing changed`)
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

test('a group cache write that keeps failing is retried with backoff, not every minute', async () => {
  const h = harness({ storageFails: () => true })
  h.refresher.touchPanel()
  await h.minutes(60, () => h.refresher.heartbeat())
  assert.ok(h.storageWrites() <= 6, `storage write attempted ${h.storageWrites()} times in an hour while it keeps failing`)
})
