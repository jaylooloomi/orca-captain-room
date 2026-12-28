import { strictJson } from './strict-json.js'
// Worker wiring tests: the real `activate` runs against a fake Orca host and fake I/O.
// No `orca` process starts and no real Orca data is read.
import { assert, test } from 'orca/testing'
import type { OrcaWorkerApi } from 'orca/worker'
import { activate, COMMAND_OPEN, type WorkerIo } from './worker'
import type { AvatarRead, BotFolder } from './io'
import type { Envelope } from './parse'

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
const ok = (result: unknown): Envelope => ({ ok: true, result })

function fakeOrca() {
  const handlers = new Map<string, (arg?: unknown) => unknown>()
  const commands = new Map<string, () => unknown>()
  const hostCalls: { method: string; params: unknown }[] = []
  const posts: unknown[] = []
  const storage = new Map<string, unknown>()
  const orca = {
    panels: {
      handle: (name: string, fn: (arg?: unknown) => unknown) => handlers.set(name, async (arg) => strictJson(await fn(arg))),
      post: (name: string, payload: unknown) => posts.push({ name, payload: strictJson(payload) })
    },
    events: { on: () => undefined },
    host: {
      call: async (method: string, params: unknown) => {
        hostCalls.push({ method, params })
        return method === 'workspace.list' ? { workspaces: [] } : {}
      }
    },
    storage: {
      get: async (key: string) => storage.get(key) ?? null,
      set: async (key: string, value: unknown) => {
        storage.set(key, strictJson(value))
      }
    },
    commands: { register: (id: string, fn: () => unknown) => commands.set(id, fn) },
    log: () => undefined
  }
  const call = (name: string, arg?: unknown) => {
    const fn = handlers.get(name)
    if (!fn) throw new Error(`no handler ${name}`)
    return fn(arg)
  }
  return { orca: orca as unknown as OrcaWorkerApi, handlers, commands, hostCalls, posts, call }
}

function fakeIo(over: Partial<WorkerIo> & { cliAnswer?: (args: string[]) => Envelope } = {}) {
  const cliCalls: string[] = []
  const folder: BotFolder = { id: 'b1', dir: 'unused', avatar: 'upload:x', avatarRevision: '1' }
  const io: WorkerIo = {
    cli: async (args) => {
      const key = args.join(' ')
      cliCalls.push(key)
      if (over.cliAnswer) return over.cliAnswer(args)
      if (key === 'bot list') return ok({ bots: [{ id: 'b1', name: 'bot-01' }] })
      if (key === 'worktree ps') return ok({ worktrees: [] })
      if (key === 'agent list') return ok({ agents: [] })
      if (key.startsWith('bot item list')) return ok({ items: [] })
      return ok({})
    },
    readGroups: async () => ({ ok: true, rows: [], driver: 'node:sqlite' }),
    scanFolders: () => ({ ok: true, folders: [folder] }),
    readAvatar: () => ({ ok: false, reason: 'unavailable' }),
    ...over
  }
  return { io, cliCalls }
}

// ---- panel heartbeat ----------------------------------------------------------------------------
test('the panel heartbeat keeps the worker in open mode and starts no process', async () => {
  const f = fakeOrca()
  const { io, cliCalls } = fakeIo()
  const dispose = activate(f.orca, io, 0)
  await settle()
  const before = cliCalls.length
  const snapshot = await f.call('captain.snapshot') as {version:number}
  for (let i = 0; i < 5; i++) {
    const pulse = await f.call('captain.heartbeat') as {version:number}
    assert.equal(typeof pulse.version,'number')
    assert.equal(pulse.version,snapshot.version)
  }
  await settle()
  assert.equal(cliCalls.length, before, 'a heartbeat must not start any orca process')
  dispose()
})

// ---- snapshot ----------------------------------------------------------------------------------
test('captain.snapshot returns a snapshot the panel can draw, even before the first read', async () => {
  const f = fakeOrca()
  const { io } = fakeIo()
  const dispose = activate(f.orca, io, 0)
  const snap = (await f.call('captain.snapshot')) as { waiting: number; mail: unknown[]; itemsAt: unknown }
  assert.equal(typeof snap.waiting, 'number')
  assert.equal(Array.isArray(snap.mail), true)
  assert.equal(snap.itemsAt === null || typeof snap.itemsAt === 'number', true)
  dispose()
})

// ---- open ----------------------------------------------------------------------------------------
test('a mail row with no bot name is refused and starts no bot lookup', async () => {
  const f = fakeOrca()
  const { io, cliCalls } = fakeIo()
  const dispose = activate(f.orca, io, 0)
  await settle()
  const before = cliCalls.length
  const res = (await f.call('captain.open', { kind: 'bot', botName: '未標示 Bot' })) as { ok: boolean }
  assert.equal(res.ok, false)
  assert.equal(cliCalls.length, before, 'no `bot chats` call may be made for the label')
  dispose()
})

test('a bot click opens its Home Chat through bot chats open with --focus', async () => {
  const f = fakeOrca()
  const { io, cliCalls } = fakeIo({
    cliAnswer: (args) => {
      if (args[0] === 'bot' && args[1] === 'chats' && args.length === 4) {
        return ok({ chats: [{ id: 'chat-home', home: true, closed: false }] })
      }
      return ok({})
    }
  })
  const dispose = activate(f.orca, io, 0)
  const res = (await f.call('captain.open', { kind: 'bot', botName: 'bot-01' })) as { ok: boolean }
  assert.equal(res.ok, true)
  assert.equal(cliCalls.includes('bot chats open chat-home --bot bot-01 --focus'), true)
  dispose()
})

// ---- plugin key lookup -----------------------------------------------------------------------------
test('the status-bar command finds this plugin key from `plugin list`, not from a hardcoded key', async () => {
  const f = fakeOrca()
  const { io, cliCalls } = fakeIo({
    cliAnswer: (args) => {
      if (args[0] === 'plugin' && args[1] === 'list') {
        return ok({
          plugins: [
            { pluginKey: 'other.plugin', commands: ['other.cmd'] },
            { pluginKey: 'vendor.captain-room-2', commands: [{ id: COMMAND_OPEN }] }
          ]
        })
      }
      return ok({})
    }
  })
  const dispose = activate(f.orca, io, 0)
  await f.commands.get(COMMAND_OPEN)?.()
  assert.equal(cliCalls.includes('plugin open vendor.captain-room-2 --panel captain-room'), true)
  assert.equal(cliCalls.some((c) => c.includes('local.captain-room')), false)
  dispose()
})

test('when the plugin is not in `plugin list`, the command says so and opens nothing', async () => {
  const f = fakeOrca()
  const { io, cliCalls } = fakeIo({
    cliAnswer: (args) => (args[0] === 'plugin' && args[1] === 'list' ? ok({ plugins: [] }) : ok({}))
  })
  const dispose = activate(f.orca, io, 0)
  const message = await f.commands.get(COMMAND_OPEN)?.()
  assert.equal(typeof message === 'string' && message.includes('查不到'), true)
  assert.equal(cliCalls.some((c) => c.startsWith('plugin open')), false)
  dispose()
})

// ---- pictures -----------------------------------------------------------------------------------
test('a picture that failed to read is retried, not cached as "no picture"', async () => {
  const f = fakeOrca()
  let attempt = 0
  const clock = { t: 1_000_000 }
  const { io } = fakeIo({
    now: () => clock.t,
    readAvatar: (): AvatarRead => {
      attempt++
      return attempt === 1 ? { ok: false, reason: 'unavailable' } : { ok: true, dataUrl: 'data:image/png;base64,AA==' }
    }
  })
  const dispose = activate(f.orca, io, 0)
  const first = (await f.call('captain.avatar', { botId: 'b1' })) as { dataUrl: string | null }
  clock.t += 6 * 60_000 // an unavailable picture is retried after its backoff (5 minutes first)
  const second = (await f.call('captain.avatar', { botId: 'b1' })) as { dataUrl: string | null }
  assert.equal(first.dataUrl, null)
  assert.equal(second.dataUrl, 'data:image/png;base64,AA==')
  dispose()
})

test('an oversized picture is reported with its reason, so the panel can say why it is missing', async () => {
  const f = fakeOrca()
  const { io } = fakeIo({ readAvatar: () => ({ ok: false, reason: 'too-large' }) })
  const dispose = activate(f.orca, io, 0)
  const res = (await f.call('captain.avatar', { botId: 'b1' })) as { dataUrl: unknown; reason: string }
  assert.equal(res.dataUrl, null)
  assert.equal(res.reason, 'too-large')
  dispose()
})

test('嚴格 JSON 檢查拒絕巢狀非 JSON 值', () => {
  for (const value of [undefined, NaN, Infinity, -Infinity, new Map(), new Set(), new Date(), () => 1]) {
    let rejected = false
    try { strictJson({ rows: [{ value }] }) } catch { rejected = true }
    assert.equal(rejected, true)
  }
})

test('面板橋接接受合併、未合併、失敗及完成列，缺少專案與 agent 時也能傳送', async () => {
  const f = fakeOrca()
  const { io } = fakeIo({
    readGroups: async () => ({ ok: true, rows: [], driver: 'node:sqlite', dispatches: new Map([['d', 'w']]) }),
    cliAnswer(args) {
      if (args[0] === 'agent') return ok({ agents: [
        { orcaSessionId: 'w', state: 'waiting' },
        { orcaSessionId: 'complete', state: 'done', updatedAt: Date.now() }
      ] })
      if (args[1] === 'item') return ok({ items: [
        { uid: 'merged', status: 'in_progress', links: [{ kind: 'dispatch', ref: 'd' }] },
        { uid: 'plain', status: 'in_progress' },
        { uid: 'failure', status: 'planned', links: [{ kind: 'dispatch', ref: 'f', state: 'failed', settledAt: Date.now() }] }
      ] })
      if (args[0] === 'bot') return ok({ bots: [{ id: 'b1', name: 'Demo' }] })
      return ok({ worktrees: [] })
    }
  })
  const dispose = activate(f.orca, io, 0)
  try {
    await settle()
    const snap = await f.call('captain.snapshot') as { mail: { status: string }[] }
    assert.deepEqual(snap.mail.map(m => m.status), ['needs-you', 'failed', 'in-progress', 'done'])
    assert.equal(f.posts.length > 0, true)
  } finally {
    dispose()
  }
})
