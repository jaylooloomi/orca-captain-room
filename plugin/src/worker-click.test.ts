import { strictJson } from './strict-json.js'
// Clicking a worker: its terminal is found by session id in its workspace's host agent list and focused;
// otherwise the workspace is opened and the message says so. Fake host, fake I/O; no `orca` process.
import { assert, test } from 'orca/testing'
import type { OrcaWorkerApi } from 'orca/worker'
import { activate, type WorkerIo } from './worker'
import type { Envelope } from './parse'

const ok = (result: unknown): Envelope => ({ ok: true, result })

interface HostOpts {
  agents?: unknown
  agentsThrows?: boolean
  focus?: unknown
  focusThrows?: boolean
}

function fakeHost(opts: HostOpts = {}) {
  const calls: { method: string; params: unknown }[] = []
  const handlers = new Map<string, (arg?: unknown) => unknown>()
  const orca = {
    panels: {
      handle: (name: string, fn: (arg?: unknown) => unknown) =>
        handlers.set(name, async (arg) => strictJson(await fn(arg))),
      post: (_name: string, payload: unknown) => strictJson(payload)
    },
    events: { on: () => undefined },
    host: {
      call: async (method: string, params: unknown) => {
        calls.push({ method, params })
        if (method === 'agents.list') {
          if (opts.agentsThrows) throw new Error('agents list is down')
          return opts.agents ?? { agents: [] }
        }
        if (method === 'terminal.focus') {
          if (opts.focusThrows) throw new Error('focus is down')
          return opts.focus ?? { focused: true }
        }
        return method === 'workspace.list' ? { workspaces: [] } : {}
      }
    },
    storage: { get: async () => null, set: async (_key: string, value: unknown) => strictJson(value) },
    commands: { register: () => undefined },
    log: () => undefined
  }
  const click = (target: unknown) => {
    const fn = handlers.get('captain.open')
    if (!fn) throw new Error('no captain.open handler')
    return fn(target) as Promise<{ ok: boolean; message: string }>
  }
  return { orca: orca as unknown as OrcaWorkerApi, calls, click }
}

const io: WorkerIo = {
  cli: async () => ok({}),
  readGroups: async () => ({ ok: true, rows: [], driver: 'node:sqlite' }),
  scanFolders: () => ({ ok: true, folders: [] }),
  readAvatar: () => ({ ok: false, reason: 'unavailable' })
}

const worker = { kind: 'worker' as const, sessionId: 'orca_session_id:aaa', worktreeId: 'wt-1', botName: null }
const methods = (calls: { method: string }[]) => calls.map((c) => c.method)

test('a worker whose terminal is in its workspace is focused by that terminal', async () => {
  const h = fakeHost({ agents: { agents: [{ sessionId: 'orca_session_id:aaa', terminalId: 't-9' }] } })
  const dispose = activate(h.orca, io, 0)
  const res = await h.click(worker)
  assert.equal(res.ok, true)
  assert.equal(res.message, '已切到這個 worker 的終端機')
  assert.deepEqual(h.calls.find((c) => c.method === 'agents.list')?.params, { workspaceId: 'wt-1' })
  assert.deepEqual(h.calls.find((c) => c.method === 'terminal.focus')?.params, { terminalId: 't-9' })
  assert.equal(
    methods(h.calls).includes('workspace.open'),
    false,
    'no workspace is opened when the terminal was focused'
  )
  dispose()
})

test('a worker with no terminal in its workspace opens the workspace, and the message says it is not the chat', async () => {
  const h = fakeHost({ agents: { agents: [{ sessionId: 'orca_session_id:other', terminalId: 't-1' }] } })
  const dispose = activate(h.orca, io, 0)
  const res = await h.click(worker)
  assert.equal(res.ok, true)
  assert.ok(res.message.includes('只打開了工作區'), res.message)
  assert.ok(res.message.includes('找不到這個 worker 的終端機'), res.message)
  assert.ok(res.message.includes('不是這個 worker 的對話'), res.message)
  assert.deepEqual(h.calls.find((c) => c.method === 'workspace.open')?.params, { workspaceId: 'wt-1' })
  assert.equal(methods(h.calls).includes('terminal.focus'), false)
  dispose()
})

test('a failing agents list opens the workspace and says why', async () => {
  const h = fakeHost({ agentsThrows: true })
  const dispose = activate(h.orca, io, 0)
  const res = await h.click(worker)
  assert.equal(res.ok, true)
  assert.ok(res.message.includes('查詢終端機失敗'), res.message)
  assert.ok(res.message.includes('只打開了工作區'), res.message)
  assert.deepEqual(h.calls.find((c) => c.method === 'workspace.open')?.params, { workspaceId: 'wt-1' })
  dispose()
})

test('a terminal focus that reports focused: false opens the workspace and says the host did not switch', async () => {
  const h = fakeHost({
    agents: { agents: [{ sessionId: 'orca_session_id:aaa', terminalId: 't-9' }] },
    focus: { focused: false }
  })
  const dispose = activate(h.orca, io, 0)
  const res = await h.click(worker)
  assert.equal(res.ok, true)
  assert.ok(res.message.includes('Orca 沒有把焦點切到這個終端機'), res.message)
  assert.ok(res.message.includes('只打開了工作區'), res.message)
  assert.deepEqual(h.calls.find((c) => c.method === 'workspace.open')?.params, { workspaceId: 'wt-1' })
  dispose()
})

test('a worker without a session id opens its workspace without looking for a terminal', async () => {
  const h = fakeHost({ agents: { agents: [{ sessionId: 'orca_session_id:aaa', terminalId: 't-9' }] } })
  const dispose = activate(h.orca, io, 0)
  const res = await h.click({ ...worker, sessionId: null })
  assert.equal(res.ok, true)
  assert.ok(res.message.includes('沒有對話 id'), res.message)
  assert.equal(methods(h.calls).includes('agents.list'), false)
  dispose()
})

test('切換群組、終端機及備援工作區後都重開船長室', async () => {
  const h = fakeHost({ agents: { agents: [{ sessionId: worker.sessionId, terminalId: 't-9' }] } })
  const commands: string[] = []
  const dispose = activate(
    h.orca,
    {
      ...io,
      cli: async (args) => {
        if (args[0] === 'plugin') commands.push(args.join(' '))
        return ok({ plugins: [{ pluginKey: 'demo', commands: [{ id: 'captain-room.open' }] }] })
      }
    },
    0
  )
  await h.click({ kind: 'group', folderWorkspaceId: 'group', name: 'Team' })
  await h.click(worker)
  await h.click({ ...worker, sessionId: null })
  assert.equal(commands.filter((c) => c === 'plugin list').length, 1)
  assert.equal(commands.filter((c) => c === 'plugin open demo --panel captain-room').length, 3)
  dispose()
})
