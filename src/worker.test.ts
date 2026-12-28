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
      handle: (name: string, fn: (arg?: unknown) => unknown) =>
        handlers.set(name, async (arg) => strictJson(await fn(arg))),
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
  const snapshot = (await f.call('captain.snapshot')) as { version: number }
  for (let i = 0; i < 5; i++) {
    const pulse = (await f.call('captain.heartbeat')) as { version: number }
    assert.equal(typeof pulse.version, 'number')
    assert.equal(pulse.version, snapshot.version)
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
  const res = (await f.call('captain.open', { kind: 'bot', botName: '' })) as { ok: boolean }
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
  assert.equal(
    cliCalls.some((c) => c.includes('local.captain-room')),
    false
  )
  dispose()
})

test('when the plugin is not in `plugin list`, the command says so and opens nothing', async () => {
  const f = fakeOrca()
  const { io, cliCalls } = fakeIo({
    cliAnswer: (args) => (args[0] === 'plugin' && args[1] === 'list' ? ok({ plugins: [] }) : ok({}))
  })
  const dispose = activate(f.orca, io, 0)
  const message = await f.commands.get(COMMAND_OPEN)?.()
  assert.equal(typeof message === 'string' && message.startsWith('CaptainRoom · '), true)
  assert.equal(
    cliCalls.some((c) => c.startsWith('plugin open')),
    false
  )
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
  clock.t += 5000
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
    try {
      strictJson({ rows: [{ value }] })
    } catch {
      rejected = true
    }
    assert.equal(rejected, true)
  }
})

test('面板橋接接受合併、未合併、失敗及完成列，缺少專案與 agent 時也能傳送', async () => {
  const f = fakeOrca()
  const { io } = fakeIo({
    readGroups: async () => ({ ok: true, rows: [], driver: 'node:sqlite', dispatches: new Map([['d', 'w']]) }),
    cliAnswer(args) {
      if (args[0] === 'agent')
        return ok({
          agents: [
            { orcaSessionId: 'w', state: 'waiting' },
            { orcaSessionId: 'complete', state: 'done', updatedAt: Date.now() }
          ]
        })
      if (args[1] === 'item')
        return ok({
          items: [
            { uid: 'merged', status: 'in_progress', links: [{ kind: 'dispatch', ref: 'd' }] },
            { uid: 'plain', status: 'in_progress' },
            {
              uid: 'failure',
              status: 'planned',
              links: [{ kind: 'dispatch', ref: 'f', state: 'failed', settledAt: Date.now() }]
            }
          ]
        })
      if (args[0] === 'bot') return ok({ bots: [{ id: 'b1', name: 'Demo' }] })
      return ok({ worktrees: [] })
    }
  })
  const dispose = activate(f.orca, io, 0)
  try {
    await settle()
    const snap = (await f.call('captain.snapshot')) as { mail: { status: string }[] }
    assert.deepEqual(
      snap.mail.map((m) => m.status),
      ['needs-you', 'failed', 'in-progress', 'done']
    )
    assert.equal(f.posts.length > 0, true)
  } finally {
    dispose()
  }
})

test('面板錯誤只記白名單，重載重送 60 次只記一行，恢復後可再記', async () => {
  const f = fakeOrca()
  const lines: string[] = []
  const dispose = activate({ ...f.orca, log: (line: string) => lines.push(line) }, fakeIo().io, 0)
  try {
    const fault = (code: string, source = 'refresh') => f.call('captain.fault', { source, code })
    await settle()
    const start = lines.length
    await fault('private')
    await fault('timeout', 'private')
    assert.equal(lines.length, start)
    for (let i = 0; i < 60; i++) await fault('timeout')
    assert.equal(lines.length, start + 1)
    await fault('recovered')
    await fault('timeout')
    assert.equal(lines.length, start + 2)
    assert.equal(lines.at(-1)?.includes('timeout'), true)
    for (let i = 0; i < 30; i++) {
      await fault('recovered')
      await fault('timeout')
    }
    assert.equal(lines.length, start + 12)
  } finally {
    dispose()
  }
})

test('切換成功才重開船長室，快取 key、保留檢視，顯示失敗不影響對話', async () => {
  const f = fakeOrca()
  let fail = ''
  const lines: string[] = []
  const { io, cliCalls } = fakeIo({
    cliAnswer(args) {
      if (fail && args.join(' ').startsWith(fail)) return { ok: false, code: 'action_failed', message: 'private' }
      if (args.join(' ') === 'plugin list')
        return ok({ plugins: [{ pluginKey: 'demo', commands: [{ id: COMMAND_OPEN }] }] })
      return ok({})
    }
  })
  const dispose = activate({ ...f.orca, log: (line: string) => lines.push(line) }, io, 0)
  await settle()
  const view = { mode: 2, filter: 'needs-you', header: 6, tree: 17, list: 19, activeId: 'b' }
  const open = (chatId: string) =>
    f.call('captain.open', { kind: 'bot', botName: 'Demo', chatId, view }) as Promise<{ ok: boolean }>
  fail = 'bot chats open'
  assert.equal((await open('bad')).ok, false)
  assert.equal(cliCalls.includes('plugin list'), false)
  fail = ''
  await open('first')
  assert.deepEqual(cliCalls.slice(-3), [
    'bot chats open first --bot Demo --focus',
    'plugin list',
    'plugin open demo --panel captain-room'
  ])
  assert.deepEqual(((await f.call('captain.snapshot')) as { view: unknown }).view, view)
  const before = cliCalls.length
  await Promise.all([open('second'), open('last')])
  assert.equal(cliCalls.slice(before).filter((c) => c.startsWith('plugin open')).length, 1)
  assert.equal(cliCalls.at(-2), 'bot chats open last --bot Demo --focus')
  assert.equal(cliCalls.filter((c) => c === 'plugin list').length, 1)
  fail = 'plugin open'
  assert.equal((await open('failure')).ok, true)
  assert.equal(lines.filter((l) => l.includes('panel.open')).length, 1)
  dispose()
})

for (const cold of [true, false]) {
  test(cold ? '首次 CLI 卡住時立即回讀取中快照，完成後通知' : '改名重讀卡住時立即回舊快照，完成後通知新名', async () => {
    const f = fakeOrca()
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    let name = cold ? 'After' : 'Before'
    let blocked = false
    const { io } = fakeIo({
      scanFolders: () => ({ ok: true, folders: [{ id: 'b1', name, dir: 'demo', avatar: '', avatarRevision: '' }] }),
      cli: async (args) => {
        if (args[1] === 'list' && args[0] === 'bot') return ok({ bots: [{ id: 'b1', name }] })
        if (args[1] === 'item' && name === 'After') {
          blocked = true
          await gate
        }
        return ok({ items: [], agents: [], worktrees: [] })
      }
    })
    const dispose = activate(f.orca, io, 0)
    try {
      await settle()
      const before = f.posts.length
      name = 'After'
      type Reply = { loading?: boolean; bots: { name: string }[]; countStatus: string; notice: string; version: number }
      const request = () => f.call('captain.snapshot') as Promise<Reply>
      const first = await Promise.race([request(), settle().then(() => null)])
      assert.equal(blocked, true)
      if (!first) throw new Error('快照仍在等待 CLI')
      if (cold) {
        assert.equal(first.loading, true)
        assert.equal(first.countStatus, 'unknown')
        assert.ok(first.notice.includes('Loading'))
        assert.deepEqual(first.bots, [])
      } else assert.equal(first.bots[0].name, 'Before')
      release()
      await settle()
      assert.deepEqual(f.posts.slice(before), [{ name: 'captain.changed', payload: { waiting: 0 } }])
      const next = await request()
      assert.ok(next.version > first.version)
      assert.equal(next.bots[0].name, 'After')
    } finally {
      release()
      dispose()
    }
  })
}

// Block the first operation explicitly so the next click really arrives during the first.
for (const [scenario, pauseAt, outcomes, expected, restored] of [
  ['成功後失敗', 'A', [true, false], ['A', 'B', 'panel'], 'A'],
  ['失敗後成功', 'A', [false, true], ['A', 'B', 'panel'], 'B'],
  ['兩次成功', 'A', [true, true], ['A', 'B', 'panel'], 'B'],
  ['兩次失敗', 'A', [false, false], ['A', 'B'], null],
  ['三連點略過中間目標', 'A', [true, null, true], ['A', 'C', 'panel'], 'C'],
  ['查詢金鑰途中再點失敗', 'lookup', [true, false], ['A', 'B', 'panel'], 'A'],
  ['重新顯示途中再點成功', 'panel', [true, true], ['A', 'panel', 'B', 'panel'], 'B'],
  ['重新顯示途中再點失敗', 'panel', [true, false], ['A', 'panel', 'B'], 'A']
] as const) {
  test('連點：' + scenario, async () => {
    const f = fakeOrca()
    const trace: string[] = []
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    let paused = false
    let lookups = 0
    const ids = ['A', 'B', 'C']
    const { io } = fakeIo({
      cli: async (args) => {
        const op =
          args[0] === 'plugin' ? (args[1] === 'list' ? 'lookup' : 'panel') : args[2] === 'open' ? args[3] : null
        if (!op) return ok({})
        if (op === 'lookup') lookups++
        else trace.push(op)
        if (op === pauseAt) {
          paused = true
          await gate
        }
        if (op === 'lookup') return ok({ plugins: [{ pluginKey: 'demo', commands: [{ id: COMMAND_OPEN }] }] })
        if (op === 'panel' || outcomes[ids.indexOf(op)]) return ok({})
        return { ok: false, code: 'action_failed', message: 'failed ' + op }
      }
    })
    const dispose = activate(f.orca, io, 0)
    const viewFor = (activeId: string) => ({
      activeId,
      mode: 1,
      filter: 'all',
      header: 0,
      list: ids.indexOf(activeId),
      tree: 3
    })
    const click = (chatId: string) =>
      f.call('captain.open', { kind: 'bot', botName: 'Demo', chatId, view: viewFor(chatId) })
    try {
      const first = click('A')
      await settle()
      assert.equal(paused, true)
      const rest = ids.slice(1, outcomes.length).map(click)
      release()
      const replies = await Promise.all([first, ...rest])
      assert.deepEqual(
        replies,
        outcomes.map((success, i) => ({
          ok: success === true,
          message: success === null ? 'superseded' : success ? 'conversationOpened' : 'chatFailed'
        }))
      )
      assert.deepEqual(trace, expected)
      assert.equal(lookups, restored ? 1 : 0)
      const snap = (await f.call('captain.snapshot')) as { view?: unknown }
      assert.deepEqual(snap.view, restored ? viewFor(restored) : undefined)
    } finally {
      release()
      dispose()
    }
  })
}

for (const [scenario, pause, late] of [
  ['重新顯示永不回傳', 'panel', false],
  ['切換永不回傳', 'switch', false],
  ['查詢金鑰逾時後才完成', 'lookup', true],
  ['切換逾時後成功且已有新點擊', 'switch', true],
  ['切換逾時後成功且沒有新點擊', 'alone', true],
  ['切換逾時後失敗', 'failed', true],
  ['停止後才成功', 'stopped', true],
  ['重新顯示逾時後才完成', 'panel', true],
  ['迴歸保護：慢三秒仍成功', 'slow', true],
  ['停止 worker 清除等待中的計時器', 'dispose', false]
] as const) {
  test('點擊時限：' + scenario, async () => {
    const realSet = globalThis.setTimeout
    const realClear = globalThis.clearTimeout
    const timers = new Map<number, { due: number; run: () => void }>()
    let now = 0
    let id = 0
    globalThis.setTimeout = ((run: () => void, ms: number) => {
      timers.set(++id, { run, due: now + ms })
      return id
    }) as typeof setTimeout
    globalThis.clearTimeout = ((key: number) => { timers.delete(key) }) as typeof clearTimeout
    const advance = async (ms: number) => {
      now += ms
      for (const [key, job] of timers) if (job.due <= now) {
        timers.delete(key)
        job.run()
      }
      await new Promise<void>(resolve => realSet(resolve, 0))
    }
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    const f = fakeOrca()
    const lines: string[] = []
    const trace: string[] = []
    const solo = ['alone', 'failed', 'stopped'].includes(pause)
    let blocked = false
    const { io } = fakeIo({
      cli: async args => {
        const op = args[0] === 'plugin' ? args[1] === 'list' ? 'lookup' : 'panel'
          : args[2] === 'open' ? 'switch' : null
        if (!op) return ok({})
        trace.push(op === 'switch' ? args[3] : op)
        if (!blocked && op === (solo ? 'switch' : pause === 'slow' || pause === 'dispose' ? 'panel' : pause)) {
          blocked = true
          await gate
          if (pause === 'failed') throw new Error('failed')
        }
        return ok({ plugins: [{ pluginKey: 'demo', commands: [{ id: COMMAND_OPEN }] }] })
      }
    })
    const dispose = activate({ ...f.orca, log: (line: string) => lines.push(line) }, io, 0)
    const replies: unknown[] = []
    const click = (chatId: string) => Promise.resolve(f.call('captain.open', {
      kind: 'bot', botName: 'Demo', chatId,
      view: { activeId: chatId, mode: 0, filter: 'all', header: 0, tree: 0, list: 0 }
    })).then(r => replies.push(r))
    try {
      void click('A')
      await advance(0)
      assert.ok(blocked)
      if (pause === 'dispose') {
        assert.equal(timers.size, 1)
        dispose()
        assert.equal(timers.size, 0)
        return
      }
      if (solo) {
        await advance(5000)
        assert.deepEqual(replies, [{ ok: null, message: 'delayed' }])
        if (pause === 'stopped') dispose()
        release()
        await advance(0)
        assert.deepEqual(trace, pause === 'alone' ? ['A', 'lookup', 'panel'] : ['A'])
        assert.equal(timers.size, 0)
        return
      }
      void click('B')
      await advance(pause === 'slow' ? 3000 : 4999)
      assert.equal(trace.includes('B'), false)
      if (pause === 'slow') release()
      await advance(pause === 'slow' ? 0 : 1)
      assert.ok(trace.includes('B'), '後續點擊不應等待舊指令')
      const success = { ok: true, message: 'conversationOpened' }
      assert.deepEqual(replies, [pause === 'switch' ? { ok: null, message: 'delayed' } : success, success])
      assert.equal(lines.filter(line => line.includes('panel.open timeout')).length,
        pause === 'panel' || pause === 'lookup' ? 1 : 0)
      assert.equal(timers.size, 0)
      const before = [...trace]
      const logs = [...lines]
      if (late) release()
      await advance(6000)
      assert.deepEqual(trace, late && pause === 'switch' ? [...before, 'panel'] : before)
      if (pause === 'switch') assert.equal(trace.filter(op => op === 'panel').length, late ? 2 : 1)
      assert.equal(timers.size, 0)
      assert.deepEqual(lines, logs)
      const snap = await f.call('captain.snapshot') as { view: { activeId: string } }
      assert.equal(snap.view.activeId, 'B')
    } finally {
      dispose()
      globalThis.setTimeout = realSet
      globalThis.clearTimeout = realClear
    }
  })
}

test('只在點擊時唯讀取得目前的問題', async () => {
  const f = fakeOrca()
  const text = '說明\n\n題目？\n   - 選項一\n   - 選項二'
  const ask = { context: '說明', questions: [
    { prompt: '題目？', options: [{ label: '選項一', detail: '補充' }, { label: '選項二' }] },
    { prompt: '還有什麼？' }
  ] }
  const event = { id: 'e', kind: 'commented', data: { text, ask, images: [{}] } }
  const question = { eventId: 'e', text, images: [{}], decisions: [{ question: '題目？', replies: [{ label: '選項一' }] }] }
  const item = { uid: 'demo', status: 'needs-you', lastEventId: 'e' }
  let result: unknown = { item: { ...item, question }, events: [event] }
  const { io, cliCalls } = fakeIo({ cliAnswer: () => ok(result) })
  const dispose = activate(f.orca, io, 0)
  try {
    const read = () => f.call('captain.detail', { id: 'demo', token: 'a' })
    const expected = {
      state: 'waiting', title: '', updatedAt: 0, text: '說明', attachments: 1,
      questions: [
        { question: '題目？', options: ['選項一\n補充', '選項二'] },
        { question: '還有什麼？', options: [] }
      ]
    }
    assert.deepEqual(await read(), expected)
    assert.deepEqual(cliCalls.filter(args => args.includes('item show')), ['bot item show demo'])
    result = { item: { ...item, question }, events: [{ id: 'e', data: { text } }] }
    assert.deepEqual(await read(), { ...expected, text, questions: [] })
    result = { item: { ...item, question: null }, events: [event] }
    assert.deepEqual(await read(), expected)
    result = { item: { ...item, question: null, lastEventId: 'later' }, events: [event] }
    assert.deepEqual(await read(), { state: 'unavailable' })
    result = { item: { ...item, question: null }, events: [] }
    assert.deepEqual(await read(), { state: 'unavailable' })
  } finally { dispose() }
})

test('取消讀取只中止該次查詢，拒絕選項形式的識別碼', async () => {
  const f = fakeOrca()
  let aborted = false
  const { io } = fakeIo({ cli: async (args, signal) => {
    if (args[2] !== 'show') return ok({})
    return new Promise<Envelope>(resolve => signal?.addEventListener('abort', () => {
      aborted = true
      resolve({ ok: false, code: 'cancelled', message: '' })
    }))
  } })
  const dispose = activate(f.orca, io, 0)
  try {
    assert.deepEqual(await f.call('captain.detail', { id: '--help', token: 'a' }), { state: 'error' })
    const read = f.call('captain.detail', { id: 'demo', token: 'a' })
    await f.call('captain.cancel', { token: 'b' })
    assert.equal(aborted, false)
    await f.call('captain.cancel', { token: 'a' })
    assert.equal(aborted, true)
    assert.deepEqual(await read, { state: 'error' })
  } finally { dispose() }
})

test('專案沿用開啟工作區與補開面板', async () => {
  const f = fakeOrca()
  const { io, cliCalls } = fakeIo({ cliAnswer: () =>
    ok({ plugins: [{ pluginKey: 'demo', commands: [{ id: COMMAND_OPEN }] }] })
  })
  const dispose = activate(f.orca, io, 0)
  try {
    await f.call('captain.open', { kind: 'project', workspaceId: 'main' })
    assert.deepEqual(f.hostCalls.filter(call => call.method === 'workspace.open'),
      [{ method: 'workspace.open', params: { workspaceId: 'main' } }])
    assert.ok(cliCalls.includes('plugin open demo --panel captain-room'))
  } finally { dispose() }
})

test('同修訂換圖淘汰舊快取，過時的要求不會取得另一張圖', async () => {
  let avatar = 'upload:a'
  let reads = 0
  const f = fakeOrca()
  const { io } = fakeIo({
    scanFolders: () => ({ ok: true, folders: [{ id: 'b1', dir: 'demo', avatar, avatarRevision: '1' }] }),
    readAvatar: () => ({ ok: true, dataUrl: String(++reads) })
  })
  const dispose = activate(f.orca, io, 0)
  const get = (key = avatar) => f.call('captain.avatar', { botId: 'b1', key: JSON.stringify(['b1', key, '1']) })
  try {
    assert.deepEqual(await get(), { dataUrl: '1' })
    avatar = 'upload:b'
    assert.deepEqual(await get('upload:a'), { dataUrl: null, reason: 'unavailable' })
    assert.deepEqual(await get(), { dataUrl: '2' })
    avatar = 'upload:a'
    assert.deepEqual(await get(), { dataUrl: '3' })
    assert.deepEqual(await get(), { dataUrl: '3' })
    const key = JSON.stringify(['b1', avatar, '1'])
    assert.deepEqual(await f.call('captain.avatar', { botId: 'b1', key, reload: true }), { dataUrl: '4' })
    assert.deepEqual(await get(), { dataUrl: '4' })
  } finally {
    dispose()
  }
})

test('重啟先用上次面板語言，讀寫失敗仍能切換', async () => {
  const f = fakeOrca()
  const { io } = fakeIo()
  const status = () => (f.hostCalls.filter(c => c.method === 'statusBar.update').at(-1)?.params as {text:string}).text
  let stop = activate(f.orca, io, 0)
  await f.call('captain.snapshot', {locale:'zh-Hant'})
  await settle()
  assert.equal(await f.orca.storage.get('panelLanguage'), 'zh-Hant')
  stop()
  f.hostCalls.length = 0
  stop = activate(f.orca, io, 0)
  await settle()
  assert.ok(status().startsWith('等你'))
  stop()
  const fail = () => { throw Error('storage unavailable') }
  Object.assign(f.orca.storage, { get: fail, set: fail })
  stop = activate(f.orca, io, 0)
  await settle()
  await f.call('captain.snapshot', {locale:'ja'})
  await settle()
  assert.ok(status().startsWith('要返信'))
  stop()
})

test('打開面板指令依命令失敗原因顯示不同德文訊息', async () => {
  const f = fakeOrca()
  let code = 'action_failed'
  const { io } = fakeIo({ cliAnswer: args => {
    if (args[0] !== 'plugin') return ok({})
    if (args[1] === 'list') return ok({plugins:[{ pluginKey:'demo', commands:[{id:COMMAND_OPEN}] }]})
    return { ok:false, code, message:'private' }
  } })
  const dispose = activate(f.orca, io, 0)
  try {
    await f.call('captain.snapshot', {locale:'de'})
    const open = f.commands.get(COMMAND_OPEN)!
    assert.equal(await open(), 'CaptainRoom · Orca konnte das CaptainRoom-Panel nicht öffnen')
    code = 'bad_json'
    assert.equal(await open(), 'CaptainRoom · Ungültige Antwort des Orca-Befehls')
    code = 'cancelled'
    assert.equal(await open(), 'CaptainRoom · Orca-Befehl abgebrochen')
  } finally {
    dispose()
  }
})
