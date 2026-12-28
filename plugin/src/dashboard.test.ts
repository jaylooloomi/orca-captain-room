import { assert, test } from 'orca/testing'
import { parseAgents, parseItems, projectMap } from './parse'
import { agentMail } from './snapshot'

test('剛完成只接受明確 done，滿 24 小時即移除', () => {
  const agents = parseAgents(
    {
      agents: [
        { state: 'done', updatedAt: 1 },
        { state: 'done', updatedAt: 2 },
        { state: 'other', updatedAt: 3 },
        { state: 'done' },
        { state: 'done', updatedAt: 86400002 }
      ]
    },
    new Map()
  )
  assert.deepEqual(
    agentMail(agents, 86400001).map((m) => m.updatedAt),
    [2]
  )
})

test('未結案的項目顯示失敗派工，停止與完成不算失敗', () => {
  const links = ['stopped', 'completed', 'failed'].map((state) => ({
    kind: 'dispatch',
    ref: state,
    state,
    title: 'Job',
    agent: 'A',
    settledAt: 42
  }))
  const rows = parseItems({ items: [{ uid: 'demo', status: 'planned', links, chat: { id: 'demo' } }] }, 'Demo')
  assert.equal(rows.length, 1)
  assert.equal(rows[0].status, 'failed')
  assert.equal(rows[0].agent, 'A')
  assert.equal(rows[0].settledAt, 42)
  assert.equal(rows[0].updatedAt, 0)
  assert.deepEqual(rows[0].open, { kind: 'bot', botName: 'Demo', chatId: 'demo' })
})

test('專案由工作樹取得，略過資料夾', () => {
  const result = projectMap({
    worktrees: [
      { worktreeId: 'w', repo: 'Demo' },
      { worktreeId: 'folder:x', repo: 'Other' }
    ]
  })
  assert.deepEqual([...result], [['w', 'Demo']])
})
test('已結案及已重做不顯示，無結案時間的失敗仍保留', () => {
  const failed = { kind: 'dispatch', state: 'failed', startedAt: 2 }
  const count = (fields: object) => parseItems({ items: [{ links: [failed], ...fields }] }, 'Demo').length
  assert.deepEqual(
    [
      { status: 'done' },
      { status: 'canceled' },
      { closedAt: 1 },
      { links: [{ kind: 'dispatch', startedAt: 3 }, failed] },
      {}
    ].map(count),
    [0, 0, 0, 0, 1]
  )
})
