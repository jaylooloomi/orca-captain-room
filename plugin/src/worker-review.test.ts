// Worker answers that the review found wrong: a focus that did not happen, and a picture that is
// missing for good. The worker runs with fake I/O and a fake host; no `orca` process is started.
import { assert, test } from 'orca/testing'
import type { OrcaWorkerApi } from 'orca/worker'
import { activate, type WorkerIo } from './worker'
import type { BotFolder, FolderScan, AvatarRead } from './io'
import type { Envelope } from './parse'

const ok = (result: unknown): Envelope => ({ ok: true, result })

function fakeOrca(focusResult: unknown = {}) {
  const handlers = new Map<string, (arg?: unknown) => unknown>()
  const hostCalls: { method: string; params: unknown }[] = []
  const orca = {
    panels: { handle: (name: string, fn: (arg?: unknown) => unknown) => handlers.set(name, fn), post: () => undefined },
    events: { on: () => undefined },
    host: {
      call: async (method: string, params: unknown) => {
        hostCalls.push({ method, params })
        if (method === 'terminal.focus') return focusResult
        return method === 'workspace.list' ? { workspaces: [] } : {}
      }
    },
    storage: { get: async () => null, set: async () => undefined },
    commands: { register: () => undefined },
    log: () => undefined
  }
  const call = async (name: string, arg?: unknown) => {
    const fn = handlers.get(name)
    if (!fn) throw new Error(`no handler ${name}`)
    return fn(arg)
  }
  return { orca: orca as unknown as OrcaWorkerApi, hostCalls, call }
}

const folder: BotFolder = { id: 'b1', dir: 'unused', avatar: 'upload:x', avatarRevision: '1' }

function fakeIo(readAvatar: () => AvatarRead, clock: { t: number }): WorkerIo & { now: () => number } {
  return {
    cli: async (args) => (args.join(' ') === 'bot list' ? ok({ bots: [] }) : ok({})),
    readGroups: async () => ({ ok: true, rows: [], driver: 'node:sqlite' }),
    scanFolders: (): FolderScan => ({ ok: true, folders: [folder] }),
    readAvatar,
    now: () => clock.t
  }
}

// ---- focus that did not switch -------------------------------------------------------------------
test('terminal.focus that reports focused: false is not reported as opened', async () => {
  const f = fakeOrca({ focused: false })
  const dispose = activate(
    f.orca,
    fakeIo(() => ({ ok: false, reason: 'missing' }), { t: 0 }),
    0
  )
  const res = (await f.call('captain.open', {
    kind: 'worker',
    sessionId: 's1',
    terminalId: 't-9',
    worktreeId: 'wt-1',
    botName: null
  })) as { ok: boolean; message: string }
  assert.equal(res.ok, false, `reported "${res.message}" although the host said focused: false`)
  dispose()
})

// ---- a missing picture is retried after a backoff ----------------------------------------------
test('a picture that is missing is read again after a backoff, not cached for good', async () => {
  const f = fakeOrca()
  const clock = { t: 1_000_000 }
  let reads = 0
  const dispose = activate(
    f.orca,
    fakeIo(() => {
      reads++
      return { ok: false, reason: 'missing' }
    }, clock),
    0
  )
  await f.call('captain.avatar', { botId: 'b1' })
  await f.call('captain.avatar', { botId: 'b1' })
  assert.equal(reads, 1, 'no disk read inside the backoff')
  clock.t += 11 * 60_000
  await f.call('captain.avatar', { botId: 'b1' })
  assert.equal(reads, 2, 'after the backoff the picture is read again (the file may have been added)')
  dispose()
})
