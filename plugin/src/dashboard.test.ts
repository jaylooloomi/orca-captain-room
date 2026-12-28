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

test('已結案的項目仍顯示失敗派工，停止與完成不算失敗', () => {
  const links = ['stopped', 'completed', 'failed'].map((state) => ({
    kind: 'dispatch',
    ref: state,
    state,
    title: 'Job',
    agent: 'A',
    settledAt: 42
  }))
  const rows = parseItems({ items: [{ uid: 'demo', status: 'done', links, chat: { id: 'demo' } }] }, 'Demo')
  assert.equal(rows.length, 1)
  assert.equal(rows[0].status, 'failed')
  assert.equal(rows[0].agent, 'A')
  assert.equal(rows[0].updatedAt, 42)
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
