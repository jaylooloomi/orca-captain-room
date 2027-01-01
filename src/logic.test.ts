// Pure-logic tests: parsing, status sorting, mail counts, group fallback and click routing.
// Fixtures use invented names and ids only; nothing here is read from a real Orca install.
import { assert, test } from 'orca/testing'
import { folderWorkspaceKey } from './keys'
import { avatarKeyOf, type BotFolder } from './io'
import { botChatOpenArgs, planOpen, planWorker } from './route'
import { agentMail, buildSnapshot, combineMail, NOTICE_GROUPS_STALE, NOTICE_GROUPS_UNAVAILABLE } from './snapshot'
import {
  homeChatId,
  mailStatus,
  normalizeState,
  parseAgents,
  parseBotChats,
  parseBotList,
  parseEnvelope,
  parseGroupRows,
  terminalForSession,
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
  botName: null,
  worktreeId: null,
  isBotChat: false,
  ...over
})

const item = (over: Partial<MailItem>): MailItem => ({
  key: 'i',
  botName: 'bot-alpha',
  text: 'x',
  status: 'needs-you',
  updatedAt: 0,
  sessionId: null,
  open: null,
  ...over
})

// ---- envelope -----------------------------------------------------------------------------------
test('reads the ok envelope and the error envelope', () => {
  assert.deepEqual(parseEnvelope('{"id":"x","ok":true,"result":{"a":1},"_meta":{}}'), { ok: true, result: { a: 1 } })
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

// ---- agents -------------------------------------------------------------------------------------
test('CLI agent rows get their bot from the worktree; folder chats are marked as bot chats', () => {
  const bots = parseWorktreeBots({
    worktrees: [
      { worktreeId: 'wt-1', bot: 'bot-alpha' },
      { worktreeId: 'folder:fw-1', bot: 'bot-alpha' },
      { worktreeId: 'wt-2', bot: null }
    ]
  })
  const rows = parseAgents(
    {
      agents: [
        { orcaSessionId: 'orca_session_id:aaa', kind: 'chat', state: 'working', worktreeId: 'wt-1', title: 'Fix login' },
        { orcaSessionId: 'orca_session_id:bbb', kind: 'chat', state: 'blocked', worktreeId: 'wt-2', title: '' },
        { orcaSessionId: 'orca_session_id:ccc', kind: 'chat', state: 'waiting', worktreeId: 'folder:fw-1', title: 'Chat' },
        { orcaSessionId: 'orca_session_id:ddd', kind: 'chat', state: 'weird', worktreeId: 'wt-9', title: 'X' },
        'not-an-object'
      ]
    },
    bots
  )
  assert.equal(rows.length, 4)
  assert.deepEqual(rows[0], {
    key: 'orca_session_id:aaa',
    title: 'Fix login',
    state: 'working',
    kind: 'chat',
    sessionId: 'orca_session_id:aaa',
    botName: 'bot-alpha',
    worktreeId: 'wt-1',
    isBotChat: false
  })
  assert.equal(rows[1].botName, null)
  assert.equal(rows[1].title, '')
  assert.equal(rows[2].isBotChat, true)
  assert.equal(rows[2].botName, 'bot-alpha')
  assert.equal(rows[3].state, 'done')
  assert.equal(normalizeState('waiting'), 'waiting')
})

test('the terminal of a worker is found by its session id in the host answer', () => {
  const answer = { agents: [{ terminalId: 'term-7', sessionId: 'sess-7', title: 'Build', state: 'blocked' }, { sessionId: 'sess-8', terminalId: null }, { title: 'no id' }] }
  assert.equal(terminalForSession(answer, 'sess-7'), 'term-7')
  assert.equal(terminalForSession(answer, 'sess-8'), null, 'a row without a terminal gives none')
  assert.equal(terminalForSession(answer, 'sess-9'), null, 'an unknown session gives none')
  assert.equal(terminalForSession({ agents: 'bad' }, 'sess-7'), null)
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

// ---- mail items, counts and sorting -------------------------------------------------------------
test('only needs-you and in-progress items are kept; other statuses are dropped', () => {
  assert.equal(mailStatus('needs-you'), 'needs-you')
  assert.equal(mailStatus('in-progress'), 'in-progress')
  assert.equal(mailStatus('done'), null)
  const items = parseItems(
    {
      items: [
        { uid: 'u1', status: 'needs_you', title: 'Pick a version', updatedAt: 5, chat: { id: 'orca_session_id:aaa', kind: 'chat' } },
        { uid: 'u2', status: 'done', title: 'Old', updatedAt: 9, chat: { id: 'orca_session_id:bbb', kind: 'chat' } },
        { uid: 'u3', status: 'in_progress', updatedAt: 7, chat: { id: 'orca_session_id:ccc', kind: 'home' } },
        { uid: 'u4', status: 'needs_you', chat: { id: 'orca_session_id:ddd', kind: 'chat' } }
      ]
    },
    'bot-alpha'
  )
  assert.equal(items.length, 3)
  assert.equal(items[0].key, 'u1')
  assert.equal(items[0].sessionId, 'orca_session_id:aaa')
  assert.equal(items[1].key, 'u3')
  assert.equal(items[1].updatedAt, 7)
  assert.equal(items[2].text, '')
})

test('a blocked or waiting agent needs a reply; a working agent is in progress; done is neither', () => {
  const mail = agentMail([
    worker({ key: 'a', state: 'blocked', title: 'A', botName: 'bot-alpha' }),
    worker({ key: 'b', state: 'waiting', title: 'B', botName: null }),
    worker({ key: 'c', state: 'working', title: 'C', botName: 'bot-alpha' }),
    worker({ key: 'd', state: 'done', title: 'D', botName: 'bot-alpha' })
  ])
  assert.deepEqual(
    mail.map((m) => [m.text, m.status, m.botName]),
    [
      ['A', 'needs-you', 'bot-alpha'],
      ['B', 'needs-you', ''],
      ['C', 'in-progress', 'bot-alpha']
    ]
  )
})

test('an agent and an item for the same session are listed once, as the item', () => {
  const merged = combineMail(
    [item({ key: 'i1', text: 'Question', sessionId: 'orca_session_id:aaa' })],
    agentMail([worker({ key: 'orca_session_id:aaa', state: 'blocked', title: 'Agent', sessionId: 'orca_session_id:aaa' })])
  )
  assert.equal(merged.length, 1)
  assert.equal(merged[0].text, 'Question')
})

test('the 等你 count includes blocked agents but not double-counts one that has an item', () => {
  const snap = buildSnapshot({
    bots: [{ id: 'b1', name: 'bot-alpha' }],
    avatarKeys: new Map(),
    groups: [],
    cachedGroups: null,
    agents: [
      worker({ key: 's1', state: 'blocked', title: 'Blocked alone', sessionId: 's1', botName: 'bot-alpha' }),
      worker({ key: 's2', state: 'waiting', title: 'Same as item', sessionId: 's2', botName: 'bot-alpha' })
    ],
    items: [item({ key: 'i1', text: 'Item question', sessionId: 's2' })],
    notices: [],
    now: 1
  })
  assert.equal(snap.waiting, 2)
  assert.deepEqual(
    snap.mail.filter((m) => m.status === 'needs-you').map((m) => m.text).sort(),
    ['Blocked alone', 'Item question']
  )
})

test('merged inbox counts and agent icons include only workers matching the task status', () => {
  for (const state of ['done', 'working'] as const) {
    const { mail } = buildSnapshot({
      bots: [],
      avatarKeys: new Map(),
      groups: [],
      cachedGroups: null,
      dispatches: new Map([['first', 'a'], ['second', 'b']]),
      agents: [
        worker({ key: 'a', sessionId: 'a', agent: 'claude', state, ...(state === 'done' ? { completedAt: 90 } : {}) }),
        worker({ key: 'b', sessionId: 'b', agent: 'codex', state: 'working' })
      ],
      items: [
        item({ key: 'linked', status: 'in-progress', dispatchIds: ['first', 'second'] }),
        ...Array.from({ length: 5 }, (_, i) => item({ key: 'solo-' + i, status: 'in-progress' }))
      ],
      notices: [],
      now: 100
    })
    assert.equal(mail.length, 6)
    assert.ok(mail.every(row => row.status === 'in-progress'))
    const linked = mail.find(row => row.key === 'linked')!
    const icons = linked.agents ?? [linked.agent]
    assert.deepEqual(icons.slice().sort(), state === 'done' ? ['codex'] : ['claude', 'codex'])
    assert.equal(linked.workerCount, icons.length)
    assert.equal(mail.reduce((sum, row) => sum + (row.workerCount ?? 1), 0), state === 'done' ? 6 : 7)
  }
})

test('workers sort blocked, waiting, then working; done workers are left out', () => {
  const rows = sortWorkers([
    worker({ key: 'a', state: 'done', title: 'a' }),
    worker({ key: 'b', state: 'working', title: 'b' }),
    worker({ key: 'c', state: 'blocked', title: 'c' }),
    worker({ key: 'd', state: 'waiting', title: 'd' })
  ])
  assert.deepEqual(rows.map((r) => r.key), ['c', 'd', 'b'])
})

test('mail sorts needs-you first, then in progress, newest first inside each', () => {
  const sorted = sortMail([
    item({ key: 'p-old', status: 'in-progress', updatedAt: 1 }),
    item({ key: 'n-old', status: 'needs-you', updatedAt: 1 }),
    item({ key: 'p-new', status: 'in-progress', updatedAt: 9 }),
    item({ key: 'n-new', status: 'needs-you', updatedAt: 8 })
  ])
  assert.deepEqual(sorted.map((x) => x.key), ['n-new', 'n-old', 'p-new', 'p-old'])
})

test('a bot’s own folder chat is kept out of the worker tree but still counts in mail', () => {
  const snap = buildSnapshot({
    bots: [{ id: 'b1', name: 'bot-alpha' }],
    avatarKeys: new Map(),
    groups: [{ id: 'g1', name: 'Demo', folderWorkspaceId: 'fw-1', memberBotIds: ['b1'] }],
    cachedGroups: null,
    agents: [worker({ key: 'home', state: 'blocked', title: 'Home chat', botName: 'bot-alpha', isBotChat: true, worktreeId: 'folder:fw-1' })],
    items: [],
    notices: [],
    now: 1
  })
  assert.deepEqual(snap.groups[0].members[0].workers, [])
  assert.equal(snap.waiting, 1)
  assert.equal(snap.mail[0].text, 'Home chat')
})

// ---- group records, names and fallback ----------------------------------------------------------
test('group names come from the record; a workspace display name in a row never replaces them', () => {
  const groups = parseGroupRows([
    {
      id: 'g1',
      record: JSON.stringify({
        name: 'Demo Group',
        displayName: 'Old Workspace Name',
        folderWorkspaceId: 'fw-1',
        members: [{ botId: 'b1' }, { botId: 'b2' }, { botId: 'b1' }, { sessionId: 'x' }]
      })
    },
    { id: 'g2', record: '{broken' }
  ])
  assert.equal(groups.length, 1)
  assert.equal(groups[0].name, 'Demo Group')
  assert.deepEqual(groups[0].memberBotIds, ['b1', 'b2'])
  assert.equal(groups[0].folderWorkspaceId, 'fw-1')
})

test('a renamed group shows its new record name, not the name from the last good read', () => {
  const before = parseGroupRows([{ id: 'g1', record: JSON.stringify({ name: 'Old Name', folderWorkspaceId: 'fw-1', members: [] }) }])
  const after = parseGroupRows([{ id: 'g1', record: JSON.stringify({ name: 'New Name', folderWorkspaceId: 'fw-1', members: [] }) }])
  const snap = buildSnapshot({
    bots: [],
    avatarKeys: new Map(),
    groups: after,
    cachedGroups: before,
    agents: [],
    items: [],
    notices: [],
    now: 1
  })
  assert.equal(snap.groups[0].name, 'New Name')
  assert.equal(snap.groupsStale, false)
})

const demoGroups = [{ id: 'g1', name: 'Demo Group', folderWorkspaceId: 'fw-1', memberBotIds: ['b1', 'b9'] }]
const demoBots = [{ id: 'b1', name: 'bot-alpha' }]

test('a fresh group read shows members, marks a missing member unreachable, and files unassigned workers', () => {
  const snap = buildSnapshot({
    bots: demoBots,
    avatarKeys: new Map([['b1', 'b1:7']]),
    groups: demoGroups,
    cachedGroups: null,
    agents: [
      worker({ key: 'w1', botName: 'bot-alpha', state: 'waiting' }),
      worker({ key: 'w2', botName: null, state: 'working' })
    ],
    items: [],
    notices: [],
    now: 100
  })
  assert.equal(snap.groups[0].name, 'Demo Group')
  assert.equal(snap.groups[0].members[0].avatarKey, 'b1:7')
  assert.equal(snap.groups[0].members[0].workers[0].key, 'w1')
  assert.equal(snap.groups[0].members[1].reachable, false)
  assert.equal(snap.unassigned[0].key, 'w2')
  assert.equal(snap.groupsStale, false)
  assert.equal(snap.notice, null)
})

test('a failed group read falls back to the last good list with a notice', () => {
  const snap = buildSnapshot({
    bots: demoBots,
    avatarKeys: new Map(),
    groups: null,
    cachedGroups: demoGroups,
    agents: [],
    items: [],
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
    avatarKeys: new Map(),
    groups: null,
    cachedGroups: null,
    agents: [],
    items: [],
    notices: ['Bot 清單讀取失敗'],
    now: 100
  })
  assert.deepEqual(snap.groups, [])
  assert.equal(snap.groupsStale, false)
  assert.equal(snap.notice, `Bot 清單讀取失敗；${NOTICE_GROUPS_UNAVAILABLE}`)
})

// ---- pictures -----------------------------------------------------------------------------------
test('only an uploaded picture has a key; a mascot or no picture has none', () => {
  const folder = (avatar: string): BotFolder => ({ id: 'b1', dir: 'unused', avatar, avatarRevision: '7' })
  assert.ok(avatarKeyOf(folder('upload:x')) !== avatarKeyOf(folder('upload:y')))
  assert.equal(avatarKeyOf(folder('mascot:A1')), null)
  assert.equal(avatarKeyOf(folder('')), null)
})

// ---- click routing ------------------------------------------------------------------------------
test('a bot click resolves to its Home Chat through bot chats open with --focus', () => {
  assert.deepEqual(planOpen({ kind: 'bot', botName: 'bot-alpha' }), { type: 'bot-home', botName: 'bot-alpha' })
  assert.deepEqual(botChatOpenArgs('chat:42', 'bot-alpha'), ['bot', 'chats', 'open', 'chat:42', '--bot', 'bot-alpha', '--focus'])
})

test('a group click opens its folder workspace with the folder: key; without one it refuses', () => {
  assert.equal(folderWorkspaceKey('fw-1'), 'folder:fw-1')
  assert.deepEqual(planOpen({ kind: 'group', folderWorkspaceId: 'fw-1', name: 'Demo Group' }), {
    type: 'workspace',
    workspaceId: 'folder:fw-1',
    note: 'groupWorkspace'
  })
  assert.equal(planOpen({ kind: 'group', folderWorkspaceId: null, name: 'Demo Group' }).type, 'none')
})

test('a worker opens by its session and worktree; the terminal is looked up when clicked', () => {
  const plan = planWorker({ kind: 'worker', sessionId: 'orca_session_id:aaa', worktreeId: 'wt-1', botName: null })
  assert.deepEqual(plan, { type: 'worker', sessionId: 'orca_session_id:aaa', workspaceId: 'wt-1', note: 'worker' })
})

test('a worker with nothing to open refuses instead of guessing', () => {
  assert.equal(planWorker({ kind: 'worker', sessionId: 'orca_session_id:aaa', worktreeId: null, botName: 'bot-alpha' }).type, 'none')
  // A folder workspace with no bot is shown as a workspace (its key already carries `folder:`).
  assert.equal(planWorker({ kind: 'worker', sessionId: null, worktreeId: 'folder:fw-1', botName: 'bot-alpha' }).type, 'workspace')
  assert.equal(planWorker({ kind: 'worker', sessionId: null, worktreeId: null, botName: 'bot-alpha' }).type, 'none')
})

test('混合派工在全部只有一列，進行中一人，剛完成兩人且不重複', () => {
  const a = worker({ key:'a', sessionId:'a', agent:'claude', state:'done', completedAt:90 })
  const snap = buildSnapshot({
    bots: [], avatarKeys: new Map(), groups: [], cachedGroups: null, notices: [], now: 100,
    dispatches: new Map([['one','a'],['two','b'],['three','c']]),
    agents: [a, a, worker({ key:'b', sessionId:'b', agent:'codex', state:'done', completedAt:95 }),
      worker({ key:'c', sessionId:'c', agent:'gemini', state:'working' })],
    items: [item({ key:'mixed', status:'in-progress', dispatchIds:['one','two','three'] })]
  })
  assert.equal(snap.mail.length, 1)
  assert.equal(snap.mail[0].status, 'in-progress')
  assert.equal(snap.mail[0].workerCount, 1)
  assert.equal(snap.recent?.length, 1)
  assert.equal(snap.recent?.[0].workerCount, 2)
  assert.deepEqual(snap.recent?.[0].agents, ['codex','claude'])
  assert.equal(snap.recent?.[0].updatedAt, 95)
})

test('剛完成只計家目錄外的 Agent，無派工完成項目不進任何清單', () => {
  const a = worker({ key:'a', sessionId:'a', state:'done', completedAt:90 })
  const snap = buildSnapshot({
    bots: [], avatarKeys: new Map(), groups: [], cachedGroups: null, notices: [], now: 86400001,
    dispatches: new Map([['first','a'],['second','b']]),
    agents: [a, worker({ key:'b', sessionId:'b', state:'done', completedAt:95 }),
      worker({ key:'home', state:'done', inBotHome:true, completedAt:90 }),
      worker({ key:'old', state:'done', completedAt:1 })],
    items: [item({ key:'solo', status:'done', updatedAt:95 }),
      item({ key:'working', status:'in-progress' }),
      item({ key:'mixed', status:'in-progress', dispatchIds:['second'] }),
      item({ key:'linked', status:'done', updatedAt:95, dispatchIds:['first'] })]
  })
  assert.deepEqual(snap.recent?.map(m => m.key), ['mixed','linked'])
  assert.equal(snap.recent?.reduce((sum,m) => sum + (m.workerCount || 1), 0), 2)
  assert.deepEqual(snap.mail.map(m => m.key).sort(), ['linked','mixed','working'])
  assert.equal(snap.mail.find(m => m.key === 'working')?.workerCount, 1)
})

test('十七位完成 Agent 加六個無派工完成項目仍只計十七人', () => {
  const agents = Array.from({ length: 17 }, (_, i) =>
    worker({ key: 'agent'+i, sessionId: 'agent'+i, state:'done', completedAt: 90 }))
  const snap = buildSnapshot({
    bots: [], avatarKeys: new Map(), groups: [], cachedGroups: null, notices: [], now:100,
    agents, dispatches: new Map([['ref','agent0']]),
    items: [item({ key:'mixed', status:'in-progress', dispatchIds:['ref'] }),
      ...Array.from({length:6}, (_,i) => item({key:'solo'+i, status:'done', updatedAt:95}))]
  })
  assert.equal(snap.recent?.reduce((sum,m) => sum + (m.workerCount || 1), 0), 17)
  assert.equal(snap.mail.filter(m => m.status === 'done').length, 16)
  assert.equal(snap.mail.filter(m => m.status === 'in-progress').length, 1)
})

test('同一 worker 接過兩個項目的派工時，進行中與剛完成都獨立一列，不任選項目', () => {
  for (const keys of [['one','two'], ['two','one']]) {
    for (const state of ['working','done'] as const) {
      const snap = buildSnapshot({
        bots: [], avatarKeys: new Map(), groups: [], cachedGroups: null, notices: [], now: 100,
        dispatches: new Map([['d-one','a'],['d-two','a']]),
        agents: [worker({ key:'a', sessionId:'a', state, ...(state === 'done' ? { completedAt: 90 } : {}) })],
        items: keys.map(key => item({ key, status:'in-progress', dispatchIds:['d-' + key] }))
      })
      const rows = state === 'done' ? snap.recent ?? [] : snap.mail.filter(m => !keys.includes(m.key))
      assert.deepEqual(rows.map(m => m.key), ['agent:a'])
      assert.equal(snap.mail.filter(m => keys.includes(m.key)).length, 2)
    }
  }
})

test('同一項目的兩次派工由同一 worker 完成，仍合併到該項目', () => {
  const snap = buildSnapshot({
    bots: [], avatarKeys: new Map(), groups: [], cachedGroups: null, notices: [], now: 100,
    dispatches: new Map([['first','a'],['second','a']]),
    agents: [worker({ key:'a', sessionId:'a', state:'done', completedAt:90 })],
    items: [item({ key:'one', status:'in-progress', dispatchIds:['first','second'] })]
  })
  assert.deepEqual(snap.recent?.map(m => m.key), ['one'])
})
