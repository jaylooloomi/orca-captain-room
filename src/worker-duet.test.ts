// Worker wiring for the Duet channel: the command and panel texts come from the panel language (not raw codes),
// and no timer is started when tickMs is 0. Fake I/O and a fake orca; no `orca` process starts.
import { strictJson } from './strict-json.js'
import { assert, test } from 'orca/testing'
import type { OrcaWorkerApi } from 'orca/worker'
import { activate, COMMAND_DUET_OPEN, type WorkerIo } from './worker'
import { duetText } from './status-label'
import type { Envelope } from './parse'

const LOCALES = ['en', 'zh', 'zh-Hant', 'ko', 'ja', 'es', 'fr', 'pt', 'ru', 'tr', 'de']
const ok = (result: unknown): Envelope => ({ ok: true, result })

const io: WorkerIo = {
  cli: async () => ok({ bots: [], agents: [] }),
  readGroups: async () => ({ ok: true, rows: [], driver: 'node:sqlite' }),
  scanFolders: () => ({ ok: true, folders: [] }),
  readAvatar: () => ({ ok: false, reason: 'missing' })
}

/** A fake orca that records its panel handlers and commands. The workspace was explicitly cleared. */
function fakeOrca() {
  const handlers = new Map<string, (arg?: unknown) => unknown>()
  const commands = new Map<string, () => unknown>()
  const orca = {
    panels: {
      handle: (name: string, fn: (arg?: unknown) => unknown) =>
        handlers.set(name, async (arg) => strictJson(await fn(arg))),
      post: (_name: string, payload: unknown) => strictJson(payload)
    },
    events: { on: () => undefined },
    host: {
      call: async (_method: string, _params?: unknown): Promise<unknown> => ({ settings: { duetWorkspace: '' } })
    },
    storage: {
      get: async () => null,
      set: async (_key: string, value: unknown) => strictJson(value),
      delete: async () => undefined
    },
    commands: { register: (name: string, fn: () => unknown) => commands.set(name, fn) },
    log: () => undefined
  }
  return { orca, handlers, commands }
}

test('Duet 命令在沒有工作區時回報用面板語言寫的提示，不是原始代碼（小修 4）', async () => {
  const { orca, commands } = fakeOrca()
  const dispose = activate(orca as unknown as OrcaWorkerApi, io, 0)
  const run = commands.get(COMMAND_DUET_OPEN)
  assert.ok(run, 'the open command is registered')
  const out = String(await run())
  const match = LOCALES.find((locale) => out === duetText(locale, 'title') + ' · ' + duetText(locale, 'noWorkspace'))
  assert.ok(match, out)
  assert.equal(out.includes('noWorkspace'), false)
  dispose()
})

test('Duet 面板的開啟按鈕回傳 text（面板語言的提示），沒有工作區時 ok 為 false（小修 1、4）', async () => {
  const { orca, handlers } = fakeOrca()
  const dispose = activate(orca as unknown as OrcaWorkerApi, io, 0)
  const handle = handlers.get('captain.duet.open')
  assert.ok(handle, 'the open handler is registered')
  const result = (await handle({ firstMate: '大副甲' })) as { ok: boolean; message: string; text: string }
  assert.equal(result.ok, false)
  assert.equal(result.message, 'noWorkspace')
  assert.ok(
    LOCALES.some((locale) => result.text === duetText(locale, 'noWorkspace')),
    result.text
  )
  dispose()
})

test('Duet 計時器：tickMs 為 0 時不啟動任何 setInterval（小修 6）', () => {
  const realSet = globalThis.setInterval
  const realClear = globalThis.clearInterval
  const intervals: number[] = []
  globalThis.setInterval = ((_fn: () => void, ms: number) => {
    intervals.push(ms)
    return {} as ReturnType<typeof setInterval>
  }) as typeof setInterval
  globalThis.clearInterval = (() => undefined) as typeof clearInterval
  try {
    const { orca } = fakeOrca()
    const dispose = activate(orca as unknown as OrcaWorkerApi, io, 0)
    assert.equal(intervals.length, 0, 'no interval for tickMs 0')
    dispose()
  } finally {
    globalThis.setInterval = realSet
    globalThis.clearInterval = realClear
  }
})

test('Duet setup shares the three Orca settings and returns every workspace name', async () => {
  const { orca, handlers } = fakeOrca()
  const settings: Record<string, string> = {}
  const workspaces = ['Example A', 'Example B', 'Example A'].map((name, i) => ({ name, id: String(i) }))
  orca.host.call = async (method, params) => {
    if (method === 'settings.get') return { settings }
    if (method === 'workspace.list') return { workspaces, truncated: false }
    assert.equal(method, 'settings.set')
    const { key, value } = params as { key: string; value: string }
    settings[key] = value
    return { ok: true }
  }
  const dispose = activate(orca as unknown as OrcaWorkerApi, io, 0)
  try {
    const read = async () =>
      (await handlers.get('captain.duet.setup')!()) as {
        values: Record<string, string>
        workspaces: string[]
        problem: string
      }
    const write = handlers.get('captain.duet.set')!
    const defaults = await read()
    assert.equal(defaults.values.duetAskBots, '[]')
    const choices = JSON.stringify([{id:'sample',name:'Example'}])
    await write({key:'duetAskBots',value:choices})
    assert.equal((await read()).values.duetAskBots,choices)
    assert.equal(((await write({key:'duetAskBots',value:'{}'})) as {ok:boolean}).ok,false)
    settings.duetAskBots = 'corrupt'
    assert.ok((await handlers.get('captain.duet.setup')!() as {invalidBots:boolean}).invalidBots)
    assert.equal(defaults.values.duetWorkspace, 'orca-duet-channel')
    assert.equal(defaults.values.duetSessionName, 'Orca Boss Channel')
    assert.equal(defaults.values.duetBossBot, '')
    assert.equal(defaults.workspaces.join('|'), 'Example A|Example B|Example A')
    assert.ok(defaults.problem)
    for (const [key, value] of Object.entries({
      duetWorkspace: 'Example B',
      duetBossBot: 'Example',
      duetSessionName: 'Test session'
    })) {
      await write({ key, value })
      assert.equal(settings[key], value)
    }
    assert.equal((await read()).problem, '')
    settings.duetWorkspace = 'Example A'
    assert.ok((await read()).problem)
    settings.duetWorkspace = ''
    assert.equal((await read()).values.duetWorkspace, '')
    assert.ok((await read()).problem)
    assert.equal(((await write({ key: 'unrelated', value: 'x' })) as { ok: boolean }).ok, false)
    assert.equal(settings.unrelated, undefined)
    for (const [key, limit] of Object.entries({ duetWorkspace: 4096, duetBossBot: 128, duetSessionName: 512 })) {
      await write({ key, value: 'x'.repeat(limit) })
      assert.equal(settings[key].length, limit)
      for (const value of ['x'.repeat(limit + 1), 'a\nb', 'a\u0080b', 'a\u2028b', 'a\0b']) {
        assert.equal(((await write({ key, value })) as { ok: boolean }).ok, false)
        assert.equal(settings[key], 'x'.repeat(limit))
      }
      await write({ key, value: '' })
      assert.equal(settings[key], '')
    }
  } finally {
    dispose()
  }
})

test('Duet setup 提供長度上限、衝突名稱與面板語言的原因', async () => {
  const { orca, handlers } = fakeOrca()
  orca.host.call = async (method) =>
    method === 'workspace.list' ? { workspaces: [], truncated: false } : { settings: {} }
  let bots = [{ id: 'one', name: 'Ada' }, { id: 'two', name: 'ada' }, { id: 'three', name: 'Grace' }]
  const dispose = activate(orca as unknown as OrcaWorkerApi, { ...io, cli: async () => ok({ bots, agents: [] }) }, 0)
  const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 20))
  try {
    for (const locale of LOCALES) {
      await handlers.get('captain.snapshot')!({ locale })
      await settle()
      const setup = (await handlers.get('captain.duet.setup')!()) as {
        limits: Record<string, number>; ambiguousBots: string[]; ambiguousText: string
      }
      assert.deepEqual(setup.ambiguousBots, ['one', 'two'])
      assert.equal(setup.ambiguousText, duetText(locale, 'ambiguousBoss'))
      assert.deepEqual(setup.limits, { duetWorkspace: 4096, duetBossBot: 128, duetAskBots: 10000, duetSessionName: 512 })
    }
  } finally {
    dispose()
  }
})
