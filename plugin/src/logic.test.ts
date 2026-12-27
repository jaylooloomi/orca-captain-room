// Pure-logic tests: parsing, status sorting, group fallback and click routing.
// Fixtures use invented names and ids only; nothing here is read from a real Orca install.
import { assert, test } from 'orca/testing'
import { botChatOpenArgs, planOpen, planWorker } from './route'
import { buildSnapshot, NOTICE_GROUPS_STALE, NOTICE_GROUPS_UNAVAILABLE } from './snapshot'
import {
  homeChatId,
  mailStatus,
  normalizeState,
  parseAgents,
  parseBotChats,
  parseBotList,
  parseEnvelope,
  parseGroupRows,
  parseItems,
  parseWorktreeBots,
  sortMail,
  sortWorkers
} from './parse'
import type { MailItem, WorkerRow } from './model'

const worker = (over: Partial<WorkerRow>): WorkerRow => ({
  key: 'k',
  title: 't',
  state: 'working',
  kind: 'chat',
  sessionId: null,
  terminalId: null,
  botName: null,
  worktreeId: null,
  ...over
})

// ---- envelope -----------------------------------------------------------------------------------
test('reads the ok envelope and the error envelope', () => {
  assert.deepEqual(parseEnvelope('{"id":"x","ok":true,"result":{"a":1},"_meta":{}}'), {
    ok: true,
    result: { a: 1 }
  })
  assert.deepEqual(
    parseEnvelope('{"id":"x","ok":false,"error":{"code":"invalid_argument","message":"need bot"}}'),
    { ok: false, code: 'invalid_argument', message: 'need bot' }
  )
})

test('a non-JSON reply is a bad_json failure, not a throw', () => {
  const env = parseEnvelope('not json at all')
  assert.equal(env.ok, false)
  if (!env.ok) assert.equal(env.code, 'bad_json')
})

// ---- agents, worktrees, bots, chats -------------------------------------------------------------
test('agent rows get the bot from their worktree, and unknown states count as done', () => {
  const bots = parseWorktreeBots({ worktrees: [{ worktreeId: 'wt-1', bot: 'bot-alpha' }, { worktreeId: 'wt-2', bot: null }] })
  const rows = parseAgents(
    {
      agents: [
        { orcaSessionId: 'orca_session_id:aaa', kind: 'chat', state: 'working', worktreeId: 'wt-1', title: 'Fix login' },
        { orcaSessionId: 'orca_session_id:bbb', kind: 'chat', state: 'blocked', worktreeId: 'wt-2', title: '' },
        { orcaSessionId: 'orca_session_id:ccc', kind: 'chat', state: 'weird', worktreeId: 'wt-9', title: 'X' },
        'not-an-object'
      ]
    },
    bots
  )
  assert.equal(rows.length, 3)
  assert.deepEqual(rows[0], {
    key: 'orca_session_id:aaa',
    title: 'Fix login',
    state: 'working',
    kind: 'chat',
    sessionId: 'orca_session_id:aaa',
    terminalId: null,
    botName: 'bot-alpha',
    worktreeId: 'wt-1'
  })
  assert.equal(rows[1].botName, null)
  assert.equal(rows[1].title, '（無標題）')
  assert.equal(rows[2].state, 'done')
  assert.equal(normalizeState('waiting'), 'waiting')
})

test('an agent row without a session id still gets a stable key', () => {
  const rows = parseAgents({ agents: [{ kind: 'terminal', state: 'working', worktreeId: null, title: 'T' }] }, new Map())
  assert.equal(rows[0].key, 'row:0')
  assert.equal(rows[0].kind, 'terminal')
})

test('bot list skips entries without an id or name', () => {
  assert.deepEqual(parseBotList({ bots: [{ id: 'b1', name: 'bot-alpha' }, { id: 'b2' }, null] }), [
    { id: 'b1', name: 'bot-alpha' }
  ])
})

test('the home chat is the open chat flagged home, else any chat flagged home', () => {
  const chats = parseBotChats({
    chats: [
      { id: 'chat:1', home: false, closed: false },
      { id: 'chat:2', home: true, closed: true },
      { id: 'chat:3', home: true, closed: false }
    ]
  })
  assert.equal(homeChatId(chats), 'chat:3')
  assert.equal(homeChatId(parseBotChats({ chats: [{ id: 'chat:9', home: true, closed: true }] })), 'chat:9')
  assert.equal(homeChatId(parseBotChats({ chats: [{ id: 'chat:1', home: false }] })), null)
})

// ---- mail items and sorting ---------------------------------------------------------------------
test('only needs-you and in-progress items are kept; other statuses are dropped', () => {
  assert.equal(mailStatus('needs-you'), 'needs-you')
  assert.equal(mailStatus('in-progress'), 'in-progress')
  assert.equal(mailStatus('done'), null)
  const items = parseItems(
    {
      items: [
        { id: 'i1', status: 'needs-you', title: 'Pick a version', updatedAt: 5 },
        { id: 'i2', status: 'done', title: 'Old', updatedAt: 9 },
        { id: 'i3', status: 'in-progress', subject: 'Fix login', lastActivityAt: 7 },
        { id: 'i4', status: 'needs-you' }
      ]
    },
    'bot-alpha'
  )
  assert.equal(items.length, 3)
  assert.equal(items[1].text, 'Fix login')
  assert.equal(items[1].updatedAt, 7)
  assert.equal(items[2].text, '（無內容）')
  assert.equal(items[0].botName, 'bot-alpha')
})

test('mail sorts needs-you first, then in progress, newest first inside each', () => {
  const m = (key: string, status: MailItem['status'], updatedAt: number): MailItem => ({
    key,
    botName: 'b',
    text: key,
    status,
    updatedAt
  })
  const sorted = sortMail([m('p-old', 'in-progress', 1), m('n-old', 'needs-you', 1), m('p-new', 'in-progress', 9), m('n-new', 'needs-you', 8)])
  assert.deepEqual(
    sorted.map((x) => x.key),
    ['n-new', 'n-old', 'p-new', 'p-old']
  )
})

test('workers sort blocked, waiting, then working, and done workers are left out', () => {
  const rows = sortWorkers([
    worker({ key: 'a', state: 'done', title: 'a' }),
    worker({ key: 'b', state: 'working', title: 'b' }),
    worker({ key: 'c', state: 'blocked', title: 'c' }),
    worker({ key: 'd', state: 'waiting', title: 'd' })
  ])
  assert.deepEqual(
    rows.map((r) => r.key),
    ['c', 'd', 'b']
  )
})

// ---- group records and fallback -----------------------------------------------------------------
test('group names come from the record, and bad or duplicate member rows are handled', () => {
  const groups = parseGroupRows([
    {
      id: 'g1',
      record: JSON.stringify({
        name: 'Demo Group',
        folderWorkspaceId: 'ws-1',
        members: [{ botId: 'b1' }, { botId: 'b2' }, { botId: 'b1' }, { sessionId: 'x' }]
      })
    },
    { id: 'g2', record: '{broken' }
  ])
  assert.equal(groups.length, 1)
  assert.equal(groups[0].name, 'Demo Group')
  assert.deepEqual(groups[0].memberBotIds, ['b1', 'b2'])
  assert.equal(groups[0].folderWorkspaceId, 'ws-1')
})

const demoGroups = [{ id: 'g1', name: 'Demo Group', folderWorkspaceId: 'ws-1', memberBotIds: ['b1', 'b9'] }]
const demoBots = [{ id: 'b1', name: 'bot-alpha' }]

test('a fresh group read shows members, marks a missing member unreachable, and files unassigned workers', () => {
  const snap = buildSnapshot({
    bots: demoBots,
    avatars: new Map([['b1', 'data:image/png;base64,AAAA']]),
    groups: demoGroups,
    cachedGroups: null,
    workers: [
      worker({ key: 'w1', botName: 'bot-alpha', state: 'waiting' }),
      worker({ key: 'w2', botName: null, state: 'working' })
    ],
    mail: [{ key: 'm1', botName: 'bot-alpha', text: 'Q', status: 'needs-you', updatedAt: 1 }],
    notices: [],
    now: 100
  })
  assert.equal(snap.groups[0].name, 'Demo Group')
  assert.equal(snap.groups[0].members[0].avatar, 'data:image/png;base64,AAAA')
  assert.equal(snap.groups[0].members[0].workers[0].key, 'w1')
  assert.equal(snap.groups[0].members[1].reachable, false)
  assert.equal(snap.unassigned[0].key, 'w2')
  assert.equal(snap.waiting, 1)
  assert.equal(snap.groupsStale, false)
  assert.equal(snap.notice, null)
})

test('a failed group read falls back to the last good list with a notice', () => {
  const snap = buildSnapshot({
    bots: demoBots,
    avatars: new Map(),
    groups: null,
    cachedGroups: demoGroups,
    workers: [],
    mail: [],
    notices: [],
    now: 100
  })
  assert.equal(snap.groups.length, 1)
  assert.equal(snap.groupsStale, true)
  assert.equal(snap.notice, NOTICE_GROUPS_STALE)
})

test('with no group read and no cache, the panel stays up with an empty list and a notice', () => {
  const snap = buildSnapshot({
    bots: [],
    avatars: new Map(),
    groups: null,
    cachedGroups: null,
    workers: [],
    mail: [],
    notices: ['Bot 清單讀取失敗'],
    now: 100
  })
  assert.deepEqual(snap.groups, [])
  assert.equal(snap.groupsStale, false)
  assert.equal(snap.notice, `Bot 清單讀取失敗；${NOTICE_GROUPS_UNAVAILABLE}`)
})

// ---- click routing ------------------------------------------------------------------------------
test('a bot click resolves to its Home Chat through bot chats open with --focus', () => {
  assert.deepEqual(planOpen({ kind: 'bot', botName: 'bot-alpha' }), { type: 'bot-home', botName: 'bot-alpha' })
  assert.deepEqual(botChatOpenArgs('chat:42', 'bot-alpha'), ['bot', 'chats', 'open', 'chat:42', '--bot', 'bot-alpha', '--focus'])
})

test('a group click opens its folder workspace; without one it refuses', () => {
  assert.deepEqual(planOpen({ kind: 'group', folderWorkspaceId: 'ws-1', name: 'Demo Group' }), {
    type: 'workspace',
    workspaceId: 'ws-1',
    note: '群組工作區'
  })
  const none = planOpen({ kind: 'group', folderWorkspaceId: null, name: 'Demo Group' })
  assert.equal(none.type, 'none')
})

test('a worker with a terminal is focused by terminal id; a chat worker goes through its bot', () => {
  assert.deepEqual(planWorker({ kind: 'worker', sessionId: null, terminalId: 'term-1', botName: null }), {
    type: 'terminal',
    terminalId: 'term-1',
    note: '終端機'
  })
  const chat = planWorker({ kind: 'worker', sessionId: 'orca_session_id:aaa', terminalId: null, botName: 'bot-alpha' })
  assert.equal(chat.type, 'cli')
  if (chat.type === 'cli') {
    assert.deepEqual(chat.args, ['bot', 'chats', 'open', 'chat:orca_session_id:aaa', '--bot', 'bot-alpha', '--focus'])
  }
})

test('a worker with no bot, or with nothing to open, refuses instead of guessing', () => {
  const noBot = planWorker({ kind: 'worker', sessionId: 'orca_session_id:aaa', terminalId: null, botName: null })
  assert.equal(noBot.type, 'none')
  const noId = planWorker({ kind: 'worker', sessionId: null, terminalId: null, botName: 'bot-alpha' })
  assert.equal(noId.type, 'none')
})
