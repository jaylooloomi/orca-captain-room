// Mail identity: item parsing on the real `bot item list` shape, the merge rules between items and
// agents, and routing of a clicked item to its own chat. Every value is invented.
import { assert, test } from 'orca/testing'
import { parseItems } from './parse'
import type { WorkerRow } from './model'
import { buildSnapshot } from './snapshot'
import { planOpen } from './route'
import type { MailItem } from './model'

const emptyInput = (agents: WorkerRow[], items: MailItem[]) => ({
  bots: [],
  avatarKeys: new Map<string, string>(),
  groups: null,
  cachedGroups: null,
  agents,
  items,
  notices: [],
  now: 0
})

const agent = (over: Partial<WorkerRow>): WorkerRow => ({
  key: 'k',
  title: 'agent',
  state: 'blocked',
  kind: 'chat',
  source: 'cli',
  sessionId: 's1',
  terminalId: null,
  botName: 'bot-01',
  worktreeId: 'wt-1',
  isBotChat: false,
  ...over
})

const item = (over: Partial<MailItem>): MailItem => ({
  key: 'u-1',
  botName: 'bot-01',
  text: 'item',
  status: 'needs-you',
  updatedAt: 1,
  sessionId: 's1',
  open: { kind: 'bot', botName: 'bot-01' },
  ...over
})

// ---- parsing the real shape ---------------------------------------------------------------------
test('an item from `bot item list` keeps its uid as the key and its chat id as the session id', () => {
  // Shape as observed on the real CLI (values invented): result.items[] with uid, status, chat.{id,kind}.
  const [parsed] = parseItems(
    {
      items: [
        {
          uid: 'uid-1',
          number: 3,
          title: '示範項目',
          status: 'in_progress',
          chat: { id: 'chat-A', kind: 'chat', title: '示範對話' },
          updatedAt: 5
        }
      ]
    },
    'bot-01'
  )
  assert.equal(parsed.key, 'uid-1')
  assert.equal(parsed.sessionId, 'chat-A', 'the chat id is the same kind of id as an agent session id')
  assert.deepEqual(parsed.open, { kind: 'bot', botName: 'bot-01', chatId: 'chat-A' })
})

test('an item whose chat is the Home Chat is still opened by its chat id', () => {
  const [parsed] = parseItems(
    { items: [{ uid: 'uid-2', title: '首頁', status: 'needs_you', chat: { id: 'home-1', kind: 'home' }, updatedAt: 1 }] },
    'bot-01'
  )
  assert.deepEqual(parsed.open, { kind: 'bot', botName: 'bot-01', chatId: 'home-1' })
})

// ---- merge rules ---------------------------------------------------------------------------------
test('a waiting agent in the same conversation as an in-progress item is still counted', () => {
  const snap = buildSnapshot(
    emptyInput([agent({ state: 'blocked', sessionId: 's1' })], [item({ key: 'u-1', status: 'in-progress', sessionId: 's1' })])
  )
  assert.equal(snap.waiting, 1, 'the in-progress item must not hide the agent that needs a reply')
})

test('an agent and an item in the same conversation with the same status are counted once', () => {
  const snap = buildSnapshot(
    emptyInput([agent({ state: 'blocked', sessionId: 's1' })], [item({ key: 'u-1', status: 'needs-you', sessionId: 's1' })])
  )
  assert.equal(snap.waiting, 1)
})

test('two items in one conversation are both listed; only the same uid is merged', () => {
  const snap = buildSnapshot(
    emptyInput(
      [],
      [
        item({ key: 'uid-a', status: 'needs-you', sessionId: 's1' }),
        item({ key: 'uid-b', status: 'needs-you', sessionId: 's1', text: '第二項' })
      ]
    )
  )
  assert.equal(snap.mail.length, 2)
  assert.equal(snap.waiting, 2)
})

test('a waiting item (Orca’s Waiting group) is not listed as needs-you', () => {
  const [parsed] = parseItems({ items: [{ uid: 'uid-w', title: '等待中', status: 'waiting', chat: { id: 'c', kind: 'chat' } }] }, 'bot-01')
  assert.equal(parsed, undefined, 'waiting is not in either mail list (Orca lists it apart from Needs you)')
})

// ---- routing ------------------------------------------------------------------------------------
test('a click on an item opens its own chat, not the Home Chat', () => {
  const plan = planOpen({ kind: 'bot', botName: 'bot-01', chatId: 'chat-A' })
  assert.equal(plan.type, 'bot-chat')
  if (plan.type === 'bot-chat') {
    assert.equal(plan.chatId, 'chat-A')
    assert.equal(plan.botName, 'bot-01')
  }
})

test('a bot click without a chat still goes through the Home Chat lookup', () => {
  assert.equal(planOpen({ kind: 'bot', botName: 'bot-01' }).type, 'bot-home')
})
