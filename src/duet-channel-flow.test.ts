import { assert, test } from 'orca/testing'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  DuetError,
  channelCommand,
  createDuetChannel,
  DUET_SETTINGS,
  writeGuardDir,
  type DuetHost,
  type DuetPanel
} from './duet-channel'

// Flow tests: the channel runs against a fake Orca with live terminals, titles and scripted answers.
// The state rules themselves are in duet-state.test.ts; these check the actions, the saved model and the folders.

const KEY = 'duet.channel'
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
const settle = (ms = 20) => sleep(ms)

interface Terminal {
  id: string
  ws: string
  title: string
  command: string
}

class World {
  store = new Map<string, unknown>()
  live = new Map<string, Terminal>()
  creates: string[] = []
  closes: string[] = []
  dirs: string[] = []
  panels: DuetPanel[] = []
  logs: string[] = []
  removed: string[] = []
  nextId = 0
  failSaves = 0
  removeFails = 0
  onCreate: (params: {
    workspaceId: string
    title: string
    command: string
  }) => { terminalId: string } | Promise<{ terminalId: string }> = () => ({ terminalId: this.mk('w1', '') })
  onClose: (id: string) => { closed: true } | Promise<{ closed: true }> = (id) => {
    this.closes.push(id)
    if (!this.live.has(id)) throw Object.assign(new Error('not found'), { code: 'action_failed' })
    this.live.delete(id)
    return { closed: true as const }
  }
  listMode: 'ok' | 'throw' | 'truncated' = 'ok'
  readThrows = false
  callTimeoutMs = 30

  mk(ws: string, title: string): string {
    const id = 't' + ++this.nextId
    this.live.set(id, { id, ws, title, command: '' })
    return id
  }

  host(): DuetHost {
    return {
      callTimeoutMs: this.callTimeoutMs,
      wait: () => Promise.resolve(),
      call: async (method, params) => {
        const p = (params ?? {}) as Record<string, unknown>
        if (method === 'settings.get')
          return { settings: { [DUET_SETTINGS.workspace]: 'duet', [DUET_SETTINGS.bossBot]: 'Boss' } }
        if (method === 'workspace.list') return { workspaces: [{ id: 'w1', name: 'duet' }] }
        if (method === 'terminal.create') {
          const command = String(p.command ?? '')
          this.creates.push(command)
          const answer = await this.onCreate({ workspaceId: String(p.workspaceId), title: String(p.title), command })
          const terminal = this.live.get(answer.terminalId)
          if (terminal) terminal.command = command
          return answer
        }
        if (method === 'terminal.close') return this.onClose(String(p.terminalId))
        if (method === 'terminal.list') {
          if (this.listMode === 'throw') throw new Error('list failed')
          const terminals = [...this.live.values()]
            .filter((t) => t.ws === p.workspaceId)
            .map((t) => ({ id: t.id, title: t.title }))
          return { terminals, truncated: this.listMode === 'truncated' }
        }
        if (method === 'terminal.read') {
          if (this.readThrows || !this.live.has(String(p.terminalId))) throw new Error('gone')
          return { lines: ['https://claude.ai/code/session_1'] }
        }
        return {}
      },
      storageGet: async (key) => this.store.get(key) ?? null,
      storageSet: async (key, value) => {
        if (key === KEY && this.failSaves > 0) {
          this.failSaves--
          throw new Error('storage refused')
        }
        this.store.set(key, value)
      },
      storageDelete: async (key) => void this.store.delete(key),
      post: (panel) => void this.panels.push(panel),
      log: (message) => void this.logs.push(message),
      text: (code) => code,
      orcaPath: () => 'C:/fake/orca.exe',
      writeGuard: (boss, orca) => {
        const made = writeGuardDir(boss, orca)
        this.dirs.push(made.dir)
        return made
      },
      removeDir: (dir) => {
        if (this.removeFails > 0) {
          this.removeFails--
          throw new Error('busy')
        }
        this.removed.push(dir)
        rmSync(dir, { recursive: true, force: true })
      }
    }
  }

  entries() {
    return JSON.parse(String(this.store.get(KEY))).entries
  }
}

function gate<T>() {
  let resolve!: (value: T) => void, reject!: (err: unknown) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}
function flow(name: string, run: (w: World, h: DuetHost, c: ReturnType<typeof createDuetChannel>) => Promise<void>) {
  test(name, async () => {
    const w = new World(),
      h = w.host()
    try {
      await run(w, h, createDuetChannel(h))
    } finally {
      for (const dir of w.dirs) rmSync(dir, { recursive: true, force: true })
    }
  })
}
flow('N4 N5 final close cancels even during save', async (w, h, c) => {
  await c.open()
  const g = gate<void>(),
    save = h.storageSet
  h.storageSet = async (k, v) => {
    await g.promise
    return save(k, v)
  }
  const a = c.close()
  await settle(3)
  const b = c.open(),
    d = c.close()
  assert.equal((await b).message, 'retry')
  g.resolve()
  await Promise.all([a, b, d])
  await settle()
  assert.equal(w.creates.length, 1)
  assert.equal(w.live.size, 0)
  assert.equal(w.entries().length, 0)
})
flow('N6 read failure blocks both commands and retries', async (w, h, c) => {
  await c.open()
  const raw = w.store.get(KEY),
    get = h.storageGet
  h.storageGet = async () => {
    throw Error()
  }
  const next = createDuetChannel(h)
  assert.equal((await next.open()).message, 'loadFailed')
  assert.equal((await next.close()).message, 'loadFailed')
  assert.equal(w.store.get(KEY), raw)
  h.storageGet = get
  await next.open()
  assert.equal(w.creates.length, 1)
})
flow('N1 G1 dismissed failed close never reports closed', async (w, h, c) => {
  const g = gate<{ terminalId: string }>()
  w.onCreate = () => g.promise
  w.onClose = () => {
    throw Error()
  }
  await c.open()
  await c.confirmClosed()
  g.resolve({ terminalId: w.mk('w1', 'changed') })
  await settle()
  assert.equal((await c.close()).ok, false)
  assert.equal(existsSync(w.dirs[0]), true)
})
flow('E N2t renamed dismissed terminal survives restart and age', async (w, h, c) => {
  const g = gate<{ terminalId: string }>()
  w.onCreate = () => g.promise
  await c.open()
  await c.confirmClosed()
  w.mk('w1', 'renamed')
  g.reject({ code: 'timeout' })
  await settle()
  await c.close()
  assert.equal(existsSync(w.dirs[0]), true)
  const next = createDuetChannel(h)
  await next.refresh()
  assert.equal(!!(await next.panelNow()).confirm, true)
})
flow('G late create during close leaves no stale notice', async (w, h, c) => {
  const g = gate<{ terminalId: string }>(),
    end = gate<{ closed: true }>()
  w.onCreate = (p) => {
    w.mk('w1', p.title)
    return g.promise
  }
  w.onClose = () => end.promise
  await c.open()
  const done = c.close()
  await settle(4)
  g.resolve({ terminalId: 't1' })
  await settle(4)
  w.live.clear()
  end.resolve({ closed: true })
  await done
  await settle()
  assert.equal((await c.panelNow()).notice, null)
  assert.equal(existsSync(w.dirs[0]), false)
})
flow('panel reports failed close even with unchanged badge', async (w, h, c) => {
  await c.open()
  w.onClose = () => {
    throw Error()
  }
  const r = await c.close()
  assert.equal(r.message, 'closeFailed')
  assert.equal((await c.panelNow()).notice, 'closeFailed')
})

for (const code of ['timeout', 'cancelled', 'action_failed', 'invalid_request']) {
  flow('G3 G3b early and late ' + code, async (w, h, c) => {
    for (const late of [false, true]) {
      const g = gate<{ terminalId: string }>()
      w.onCreate = () => g.promise
      const opened = c.open()
      if (late) await opened
      g.reject({ code })
      await opened
      await settle()
      const explicit = code === 'invalid_request'
      assert.equal(existsSync(w.dirs[w.dirs.length - 1]), !explicit)
      if (!explicit) {
        assert.equal((await c.close()).ok, false)
        await c.confirmClosed()
      }
    }
  })
}
flow('G2 G2b N7 exact title only, even after restart', async (w, h, c) => {
  let title = ''
  w.onCreate = (p) => {
    title = p.title
    w.mk('w1', title)
    return gate<{ terminalId: string }>().promise
  }
  await c.open()
  const second = w.mk('w1', title)
  await c.close()
  assert.equal(w.live.size, 2)
  w.live.delete(second)
  w.listMode = 'truncated'
  await c.close()
  assert.equal(w.live.size, 1)
  w.listMode = 'ok'
  const next = createDuetChannel(h)
  await next.refresh()
  assert.equal(w.live.size, 0)
  await next.close()
})
flow('B Bc stale list cannot reopen or remove replacement', async (w, h, c) => {
  await c.open()
  w.live.clear()
  const g = gate<void>(),
    call = h.call
  h.call = async (m, p) =>
    m === 'terminal.list' ? g.promise.then(() => ({ terminals: [], truncated: false })) : call(m, p)
  const old = c.open()
  await settle(2)
  await c.close()
  g.resolve()
  await old
  assert.equal(w.creates.length, 1)
  await c.refresh()
  await c.open()
  assert.equal(w.creates.length, 2)
})
flow('G1c G4 double click and close while creating', async (w, h, c) => {
  const g = gate<{ terminalId: string }>()
  w.onCreate = () => g.promise
  const a = c.open(),
    b = c.open()
  await settle(5)
  await c.close()
  await c.open()
  g.resolve({ terminalId: w.mk('w1', 'changed') })
  await Promise.all([a, b])
  await settle()
  assert.equal(w.creates.length, 1)
  assert.equal(w.live.size, 0)
})
flow('H failed first save never creates, failed id save keeps id', async (w, h, c) => {
  w.failSaves = 1
  await c.open()
  assert.equal(w.creates.length, 0)
  w.onCreate = () => {
    w.failSaves = 1
    return { terminalId: w.mk('w1', '') }
  }
  assert.equal((await c.open()).message, 'saveWarning')
  assert.ok((await c.panelNow()).confirm)
  await c.close()
  assert.equal(w.live.size, 0)
})
flow('N2 restart finds old title after a day, no expiry', async (w, h, c) => {
  let title = ''
  w.onCreate = (p) => {
    title = p.title
    return gate<{ terminalId: string }>().promise
  }
  await c.open()
  await c.confirmClosed()
  const entries = w.entries()
  entries[0].createdAt = 1
  w.store.set(KEY, JSON.stringify({ entries }))
  const next = createDuetChannel(h)
  await next.refresh()
  assert.ok(existsSync(w.dirs[0]))
  w.mk('w1', title)
  await next.refresh()
  assert.equal(w.live.size, 0)
  assert.ok(!existsSync(w.dirs[0]))
})
flow('N3 explicit confirmation is the exception before delayed appearance', async (w, h, c) => {
  w.onCreate = () => {
    throw { code: 'timeout' }
  }
  await c.open()
  await c.confirmClosed()
  assert.equal(existsSync(w.dirs[0]), false)
  w.mk('w1', 'changed')
  assert.equal(w.live.size, 1)
})
flow('known id survives unreadable confirmation and close false', async (w, h, c) => {
  await c.open()
  assert.equal((await c.confirmClosed()).message, 'stillThere')
  w.listMode = 'throw'
  const call = h.call
  h.call = async (m, p) => (m === 'terminal.close' ? { closed: false } : call(m, p))
  assert.equal((await c.confirmClosed()).message, 'keptUnreadable')
  assert.equal(w.entries()[0].id, 't1')
  await c.open()
  await c.close()
  assert.equal(w.live.size, 2)
  assert.equal(w.removed.length, 0)
  w.listMode = 'ok'
  w.live.clear()
  await c.refresh()
  assert.equal(w.removed.length, 2)
})
flow('partial folder failure is retried', async (w, h, c) => {
  const write = h.writeGuard!
  w.removeFails = 1
  h.writeGuard = (b, o) => {
    throw Object.assign(new DuetError('openFailed'), { dir: write(b, o).dir })
  }
  await c.open()
  assert.ok(existsSync(w.dirs[0]))
  await c.refresh()
  assert.ok(!existsSync(w.dirs[0]))
})
flow('exact workspace, boss precedence and remembered mate', async (w, h, c) => {
  const call = h.call,
    write = h.writeGuard!
  let boss = '',
    workspace = 'duet',
    used = ''
  h.call = async (m, p) =>
    m === 'settings.get' ? { settings: { duetBossBot: boss, duetWorkspace: workspace } } : call(m, p)
  h.writeGuard = (b, o) => {
    used = b
    return write(b, o)
  }
  assert.equal((await c.open()).message, 'noBoss')
  c.rememberFirstMate('First Mate')
  boss = 'bad\nname'
  assert.equal((await c.open()).message, 'badBoss')
  boss = 'Configured Boss'
  workspace = ' duet'
  assert.equal((await c.open()).message, 'workspaceMissing')
  workspace = 'duet'
  await c.open()
  assert.equal(used, boss)
  await c.close()
  boss = ''
  await createDuetChannel(h).open()
  assert.equal(used, 'First Mate')
})
for (const watched of [true, false])
  for (const failed of [true, false]) {
    flow('red retry watched=' + watched + ' failed=' + failed, async (w, h, c) => {
      if (!watched) h.wait = () => gate<void>().promise
      const call = h.call
      h.call = async (m, p) =>
        m === 'terminal.read' ? { lines: [watched ? 'command not found' : 'unknown option'] } : call(m, p)
      if (failed)
        w.onClose = () => {
          throw Error()
        }
      await c.open()
      assert.ok((await c.panelNow()).confirm || !watched)
      assert.equal((await c.open()).message, failed ? 'closeFailed' : 'previousClosed')
      assert.equal(w.creates.length, 1)
      assert.equal(w.live.size, failed ? 1 : 0)
      assert.equal((await c.panelNow()).notice, failed ? 'closeFailed' : null)
    })
  }
flow('old watch and refresh cannot touch new channel', async (w, h, c) => {
  const call = h.call,
    g = gate<void>(),
    list = gate<void>(),
    started = gate<void>()
  h.call = async (m, p) => {
    if (m === 'terminal.read' && (p as { terminalId: string }).terminalId === 't1') {
      started.resolve()
      await g.promise
      return { lines: ['unknown option'] }
    }
    if (m === 'terminal.list') {
      await list.promise
      return { terminals: [], truncated: false }
    }
    return call(m, p)
  }
  await c.open()
  await started.promise
  const refresh = c.refresh()
  await c.close()
  await c.open()
  const before = w.panels.length
  g.resolve()
  await settle(2)
  assert.ok(!w.panels.slice(before).some((p) => p.state === 'old'))
  assert.equal(c.state(), 'ready')
  list.resolve()
  await refresh
  await settle()
  assert.equal(c.state(), 'ready')
  assert.equal(w.entries()[0].id, 't2')
})

test('random fake-clock host checks four safety rules across 20 seeds', async () => {
  const counts = {
    closed: 0,
    single: 0,
    folder: 0,
    lastClose: 0,
    exceptions: 0,
    manualReleases: 0,
    listFailures: 0,
    closeFailures: 0,
    late: 0
  }
  for (let seed = 142; seed < 162; seed++) {
    const w = new World(),
      h = w.host()
    let channel = createDuetChannel(h)
    try {
      const set = globalThis.setTimeout,
        clear = globalThis.clearTimeout
      const timers = new Map<number, { due: number; run: () => void }>()
      let now = 0,
        serial = 0,
        state = seed
      const random = () => {
        state = (1664525 * state + 1013904223) >>> 0
        return state % 101
      }
      const tick = async () => {
        for (let i = 0; i < 100; i++) await Promise.resolve()
        now += 5
        for (const [key, t] of timers)
          if (t.due <= now) {
            timers.delete(key)
            t.run()
          }
      }

      const folders = new Map<string, string>()
      const exceptions = new Set<string>()
      const released = new Set<string>()
      let lastClose = false,
        createdAtClose = 0
      const save = h.storageSet
      // A refused write leaves disk behind the decision made during confirmation.
      let confirming = false
      const dismissedDuringConfirm = new Set<string>()
      h.storageSet = async (k, v) => {
        if (confirming && k === KEY) {
          for (const row of JSON.parse(String(v)).entries) {
            if (row.dismissed) dismissedDuringConfirm.add(row.dir)
          }
        }
        if (random() < 20) await sleep(10)
        if (random() < 6) throw Error('write')
        return save(k, v)
      }
      h.wait = () => gate<void>().promise
      const call = h.call,
        close = w.onClose
      h.call = async (m, p) => {
        if (m === 'terminal.list' && random() < 12) {
          counts.listFailures++
          throw Error('unavailable')
        }
        return call(m, p)
      }
      w.onClose = async (id) => {
        if (random() < 17) {
          counts.closeFailures++
          throw Error('busy')
        }
        if (random() < 25) {
          await sleep(45)
          counts.late++
        }
        return close(id)
      }
      w.onCreate = async (p) => {
        const id = w.mk('w1', random() < 40 ? 'changed' : p.title)
        folders.set(id, w.dirs[w.dirs.length - 1])
        if (random() < 30) {
          await sleep(45)
          counts.late++
        }
        return random() < 40 ? gate<{ terminalId: string }>().promise : { terminalId: id }
      }
      globalThis.setTimeout = ((run: () => void, ms = 0) => {
        timers.set(++serial, { due: now + ms, run })
        return serial
      }) as typeof setTimeout
      globalThis.clearTimeout = (id) => {
        if (id !== undefined) timers.delete(id)
      }
      try {
        for (let round = 0; round < 18; round++) {
          const pending: Promise<unknown>[] = []
          for (let i = 0; i < 1 + (random() % 4); i++) {
            const n = random()
            if (n < 45) {
              lastClose = false
              pending.push(channel.open())
            } else if (n < 85) {
              lastClose = true
              createdAtClose = w.creates.length
              pending.push(
                channel.close().then((r) => {
                  if (r.message === 'closed') {
                    if (!w.live.size) counts.closed++
                    for (const id of w.live.keys()) {
                      assert.ok(exceptions.has(id))
                      counts.exceptions++
                    }
                  }
                })
              )
            } else pending.push(channel.refresh())
            await tick()
          }
          for (let i = 0; i < 50; i++) await tick()
          await Promise.all(pending)
          if (random() < 20) {
            channel = createDuetChannel(h)
            const restart = channel.refresh()
            for (let i = 0; i < 25; i++) await tick()
            await restart
          }
          if (random() < 20 && w.live.size) {
            const before = new Set(w.removed)
            dismissedDuringConfirm.clear()
            confirming = true
            const confirmed = channel.confirmClosed()
            for (let i = 0; i < 25; i++) await tick()
            await confirmed
            confirming = false
            for (const id of w.live.keys()) {
              const e = w.entries().find((x: { dir: string }) => x.dir === folders.get(id))
              const dir = folders.get(id)!
              if (e?.dismissed || dismissedDuringConfirm.has(dir)) exceptions.add(id)
              if (!before.has(dir) && w.removed.includes(dir)) {
                // The last persisted snapshot can predate a failed save. Only a manual
                // confirmation with an unrecognizable title may release a live folder.
                assert.equal(w.live.get(id)?.title, 'changed')
                assert.ok(!e?.id)
                exceptions.add(id)
                released.add(id)
              }
            }
          }
          if (lastClose) {
            counts.lastClose++
            assert.equal(w.creates.length, createdAtClose)
          }
          if ([...w.live.keys()].some((id) => !exceptions.has(id))) {
            counts.single++
            assert.ok([...w.live.keys()].filter((id) => !exceptions.has(id)).length <= 1)
          }
          for (const id of w.live.keys()) {
            if (released.has(id)) continue
            counts.folder++
            assert.ok(existsSync(folders.get(id)!))
          }
        }
        counts.manualReleases += released.size
      } finally {
        globalThis.setTimeout = set
        globalThis.clearTimeout = clear
      }
    } finally {
      for (const dir of w.dirs) rmSync(dir, { recursive: true, force: true })
    }
  }
  console.log('Duet checks', JSON.stringify(counts))
  for (const key of ['closed', 'single', 'folder', 'lastClose', 'listFailures', 'closeFailures', 'late'] as const)
    assert.ok(counts[key] > 0, key)
})
flow('K damaged storage is backed up before salvage', async (w, h, c) => {
  const raw = JSON.stringify({ entries: [{ id: w.mk('w1', ''), ws: 'w1' }, null] })
  w.store.set(KEY, raw)
  await c.open()
  assert.ok([...w.store].some(([key, value]) => key.startsWith(KEY + '.backup.') && value === raw))
  assert.equal(w.creates.length, 0)
  assert.equal(w.entries()[0].id, 't1')
})
flow('M timeout before create never opens, later operations work', async (w, h, c) => {
  const save = h.storageSet
  h.storageSet = () => gate<void>().promise
  assert.equal((await c.open()).message, 'recordFailed')
  assert.equal(w.creates.length, 0)
  h.storageSet = save
  await c.open()
  assert.equal(w.live.size, 1)
})
flow('O late failure cannot interrupt a second close', async (w, h, c) => {
  const first = gate<{ closed: true }>(),
    second = gate<{ closed: true }>()
  await c.open()
  w.onClose = () => first.promise
  await c.close()
  w.onClose = () => second.promise
  const stop = c.close()
  await settle(3)
  first.reject(Error())
  await settle(3)
  assert.equal((await c.panelNow()).notice, 'closing')
  w.live.clear()
  second.resolve({ closed: true })
  assert.equal((await stop).message, 'closed')
})
flow('J no id after close automatically looks up the title', async (w, h, c) => {
  const g = gate<{ terminalId: string }>()
  let title = ''
  w.onCreate = (p) => {
    title = p.title
    return g.promise
  }
  await c.open()
  await c.close()
  w.mk('w1', title)
  g.reject({ code: 'timeout' })
  await settle()
  assert.equal(w.live.size, 0)
})
flow('late different id is closed without removing shared folder', async (w, h, c) => {
  const g = gate<{ terminalId: string }>()
  w.onCreate = (p) => {
    w.mk('w1', p.title)
    return g.promise
  }
  await c.open()
  await c.refresh()
  const id = w.mk('w1', 'other')
  g.resolve({ terminalId: id })
  await settle()
  assert.equal(w.live.has(id), false)
  assert.equal(w.live.has('t1'), true)
  assert.ok(existsSync(w.dirs[0]))
})
flow('read and list failure keep known id', async (w, h, c) => {
  w.readThrows = true
  w.listMode = 'throw'
  await c.open()
  await c.refresh()
  await c.open()
  assert.equal(w.creates.length, 1)
  assert.equal(w.entries()[0].id, 't1')
})
for (const step of ['settings', 'guard', 'save']) {
  flow('close during ' + step + ' cancels before create', async (w, h, c) => {
    const call = h.call,
      write = h.writeGuard!,
      save = h.storageSet
    let stop: Promise<unknown> | undefined
    h.call = async (m, p) => {
      if (step === 'settings' && m === 'settings.get') stop = c.close()
      return call(m, p)
    }
    h.writeGuard = (b, o) => {
      if (step === 'guard') stop = c.close()
      return write(b, o)
    }
    h.storageSet = async (k, v) => {
      if (step === 'save' && !stop) stop = c.close()
      return save(k, v)
    }
    assert.equal((await c.open()).message, 'openCancelled')
    await stop
    assert.equal(w.creates.length, 0)
  })
}
flow('missing id and duplicate on list never focus arbitrary terminal', async (w, h, c) => {
  const call = h.call
  h.call = async (m, p) => {
    if (m === 'terminal.create') {
      const title = (p as { title: string }).title
      w.mk('w1', title)
      w.mk('w1', title)
      return {}
    }
    return call(m, p)
  }
  await c.open()
  assert.equal((await c.confirmClosed()).message, 'stillThere')
  await c.close()
  assert.equal(w.live.size, 2)
})

flow('legacy keys restore a live terminal without opening another', async (w, h, c) => {
  w.store.set('duet.terminal', w.mk('w1', 'changed'))
  w.store.set('duet.workspace', 'w1')
  w.store.set('duet.guardDir', h.writeGuard!('Example', '/fake').dir)
  await c.open()
  assert.equal(w.creates.length, 0)
  assert.equal(w.entries()[0].id, 't1')
  await c.close()
  assert.equal(w.removed.length, 1)
})
flow('old close failure and saved open request cannot trigger a new create', async (w, h, c) => {
  w.store.set(
    KEY,
    JSON.stringify({
      phase: 'closeFailed',
      openWanted: true,
      residues: [],
      rec: { id: 'gone', ws: 'w1', nonce: 'old', dir: h.writeGuard!('Example', '/fake').dir }
    })
  )
  await c.refresh()
  assert.equal(w.creates.length, 0)
  assert.equal(w.entries().length, 0)
})
flow('G2b close by title while create never answers', async (w, h, c) => {
  w.onCreate = (p) => {
    w.mk('w1', p.title)
    return gate<{ terminalId: string }>().promise
  }
  await c.open()
  assert.equal((await c.confirmClosed()).message, 'stillThere')
  await c.close()
  assert.equal(w.live.size, 0)
})
flow('a late arrival after confirmation cannot touch a newer terminal', async (w, h, c) => {
  const g = gate<{ terminalId: string }>()
  const create = w.onCreate
  w.onCreate = () => g.promise
  await c.open()
  await c.confirmClosed()
  w.onCreate = create
  await c.open()
  g.resolve({ terminalId: w.mk('w1', 'late') })
  await settle()
  assert.equal(w.live.size, 1)
  assert.ok(w.live.has('t1'))
  assert.ok(existsSync(w.dirs[1]))
  assert.ok(!existsSync(w.dirs[0]))
})

flow('a title snapshot cannot override an id learned during lookup', async (w, h, c) => {
  const create = gate<{ terminalId: string }>()
  const listed = gate<void>()
  const requested = gate<void>()
  const call = h.call
  w.onCreate = () => create.promise
  await c.open()
  h.call = async (method, params) => {
    if (method !== 'terminal.list') return call(method, params)
    requested.resolve()
    await listed.promise
    return { terminals: [], truncated: false }
  }
  const confirmation = c.confirmClosed()
  await requested.promise
  create.resolve({ terminalId: w.mk('w1', 'renamed') })
  await settle()
  listed.resolve()
  assert.equal((await confirmation).message, 'retry')
  assert.equal(w.entries()[0].id, 't1')
  assert.equal(w.entries()[0].dismissed, false)
  assert.ok(existsSync(w.dirs[0]))
})

flow('Y1 normal startup, prompts and connection have no warning', async (w, h, c) => {
  const call = h.call
  let line = ''
  h.call = async (m, p) => (m === 'terminal.read' ? { lines: [line] } : call(m, p))
  await c.open()
  for (const [text, state] of [
    ['', 'starting'],
    ['Trust project? [y/N]', 'trust'],
    ['Enable Remote Control?', 'consent'],
    ['Spawn mode for this project', 'spawn'],
    ['https://claude.ai/code/live', 'ready']
  ]) {
    line = text
    assert.equal(await c.refresh(), state)
    const panel = await c.panelNow()
    assert.equal(panel.notice, null)
    assert.equal(panel.confirm, null)
  }
  assert.ok(w.panels.every((panel) => panel.notice === null && panel.confirm === null))
  w.listMode = 'throw'
  await c.refresh()
  assert.ok((await c.panelNow()).confirm)
  w.listMode = 'ok'
  await c.refresh()
  assert.equal((await c.panelNow()).notice, null)
})
flow('S1 refresh reads after 40 waits and after ready', async (w, h, c) => {
  const call = h.call
  let line = 'Trust project? [y/N]',
    reads = 0
  h.call = async (m, p) => {
    if (m === 'terminal.read') {
      reads++
      return { lines: [line] }
    }
    return call(m, p)
  }
  await c.open()
  await settle()
  assert.equal(reads, 40)
  assert.equal(c.state(), 'trust')
  line = 'https://claude.ai/code/live'
  assert.equal(await c.refresh(), 'ready')
  line = 'Enable Remote Control?'
  assert.equal(await c.refresh(), 'ready')
})

flow('one failed primary read leaves other keys alone and retries', async (w, h, c) => {
  await c.open()
  const next = createDuetChannel(h),
    get = h.storageGet,
    raw = w.store.get(KEY)
  let once = true
  h.storageGet = async (k) => {
    if (k === KEY && once) {
      once = false
      throw Error('busy')
    }
    return get(k)
  }
  assert.equal((await next.open()).message, 'loadFailed')
  assert.equal(w.store.get(KEY), raw)
  assert.equal((await next.open()).message, 'shown')
  assert.equal(w.creates.length, 1)
})
flow('tampered trash cannot remove an unrelated directory', async (w, h, c) => {
  const dir = mkdtempSync(join(tmpdir(), 'unrelated-'))
  w.dirs.push(dir)
  w.store.set(KEY, JSON.stringify({ entries: [], trash: [dir] }))
  await c.refresh()
  assert.ok(existsSync(dir))
  assert.equal(w.removed.length, 0)
})
flow('P1 damaged record blocks opening across restart until manual confirmation', async (w, h, c) => {
  w.store.set(KEY, '{')
  assert.equal((await c.open()).message, 'damaged')
  assert.ok([...w.store].some(([k, v]) => k.startsWith(KEY + '.backup.') && v === '{'))
  const next = createDuetChannel(h)
  assert.equal((await next.panelNow()).notice, 'damaged')
  assert.ok((await next.panelNow()).confirm)
  assert.equal((await next.open()).message, 'damaged')
  assert.equal((await next.close()).message, 'damaged')
  assert.equal(w.creates.length, 0)
  await next.confirmClosed()
  await createDuetChannel(h).open()
  assert.equal(w.creates.length, 1)
})
flow('P2 failed backup never overwrites damaged value', async (w, h, c) => {
  w.store.set(KEY, 'broken')
  const save = h.storageSet
  h.storageSet = async (k, v) => {
    if (k.startsWith(KEY + '.backup.')) throw Error('busy')
    return save(k, v)
  }
  assert.equal((await c.open()).message, 'loadFailed')
  assert.equal(w.store.get(KEY), 'broken')
  assert.equal(w.creates.length, 0)
  h.storageSet = save
  assert.equal((await c.open()).message, 'damaged')
})
flow('P9 slow obsolete write is repaired with latest id', async (w, h, c) => {
  const late = gate<void>(),
    save = h.storageSet
  let first = true
  h.storageSet = async (k, v) => {
    if (first) {
      first = false
      await late.promise
    }
    return save(k, v)
  }
  assert.equal((await c.open()).message, 'recordFailed')
  await c.open()
  late.resolve()
  await settle()
  assert.equal(w.entries()[0].id, 't1')
})
flow('P8 P13 duplicate close and late success', async (w, h, c) => {
  await c.open()
  const g = gate<{ closed: true }>()
  let calls = 0
  w.onClose = () => {
    calls++
    return g.promise
  }
  const first = c.close()
  await settle(3)
  assert.equal((await c.close()).message, 'closing')
  assert.equal((await first).message, 'closeFailed')
  assert.equal(calls, 1)
  assert.ok((await c.panelNow()).confirm)
  w.live.clear()
  g.resolve({ closed: true })
  await settle()
  assert.equal(c.state(), 'off')
  assert.equal(w.removed.length, 1)
})
flow('Q1 Q2 after external close use list and explain retry', async (w, h, c) => {
  await c.open()
  w.live.clear()
  assert.equal((await c.close()).message, 'closed')
  await c.open()
  w.live.clear()
  assert.equal((await c.open()).message, 'previousClosed')
  assert.equal(w.creates.length, 2)
})
flow('U1 focus failure does not claim launch failure', async (w, h, c) => {
  const call = h.call
  h.call = async (m, p) => {
    if (m === 'terminal.focus') throw Error('busy')
    return call(m, p)
  }
  await c.open()
  assert.equal((await c.open()).message, 'focusFailed')
  assert.equal(w.live.size, 1)
})
flow('T1 focus by exact title before create returns', async (w, h, c) => {
  w.onCreate = (p) => {
    w.mk('w1', p.title)
    return gate<{ terminalId: string }>().promise
  }
  await c.open()
  assert.ok((await c.panelNow()).confirm)
  await c.refresh()
  assert.equal((await c.open()).message, 'shown')
  assert.equal(w.creates.length, 1)
  assert.equal((await c.panelNow()).notice, null)
})
flow('warnings for retained entries survive a healthy replacement', async (w, h, c) => {
  await c.open()
  w.listMode = 'throw'
  await c.confirmClosed()
  await c.open()
  assert.equal((await c.panelNow()).notice, 'kept')
  assert.ok((await c.panelNow()).confirm)
})
flow('P10 save failure before create has no conflicting warning', async (w, h, c) => {
  w.failSaves = 4
  assert.equal((await c.open()).message, 'recordFailed')
  assert.equal((await c.panelNow()).notice, null)
  assert.equal(w.live.size, 0)
})

flow('missing id and unknown list keep both warning and confirmation', async (w, h, c) => {
  const call = h.call
  h.call = async (m, p) => (m === 'terminal.create' ? {} : call(m, p))
  await c.open()
  assert.equal((await c.panelNow()).notice, 'createUnknown')
  assert.ok((await c.panelNow()).confirm)
  w.listMode = 'truncated'
  await c.refresh()
  assert.equal((await c.panelNow()).notice, 'cannotCheck')
  assert.ok((await c.panelNow()).confirm)
})

for (const restart of [false, true]) {
  for (const symptom of ['command not found', 'unknown option', 'scrollback']) {
    flow('connected survives ' + symptom + ' restart=' + restart, async (w, h, c) => {
      const call = h.call
      let lines = ['https://claude.ai/code/live']
      const focus: string[] = []
      h.call = async (m, p) => {
        if (m === 'terminal.read') return { lines: lines.slice(-200) }
        if (m === 'terminal.focus') focus.push((p as { terminalId: string }).terminalId)
        return call(m, p)
      }
      await c.open()
      await settle()
      assert.equal(c.state(), 'ready')
      lines.push(...(symptom === 'scrollback' ? Array(201).fill('tool output') : [symptom]))
      const active = restart ? createDuetChannel(h) : c
      assert.equal(await active.refresh(), 'ready')
      assert.equal(focus.length, 0)
      assert.equal((await active.open()).message, 'shown')
      assert.equal(focus.join(','), 't1')
      assert.equal(w.closes.length, 0)
      assert.equal(w.entries()[0].connected, true)
      w.live.clear()
      assert.equal(await active.refresh(), 'off')
      assert.equal(w.entries().length, 0)
    })
  }
}
flow('connected write failure keeps green in memory until retry', async (w, h, c) => {
  const call = h.call
  let line = ''
  h.call = async (m, p) => (m === 'terminal.read' ? { lines: [line] } : call(m, p))
  await c.open()
  await settle()
  w.failSaves = 2
  line = 'https://claude.ai/code/live'
  assert.equal(await c.refresh(), 'ready')
  assert.equal((await c.panelNow()).notice, 'saveWarning')
  line = 'unknown option'
  assert.equal((await c.open()).message, 'shown')
  assert.equal(await c.refresh(), 'ready')
  assert.equal(w.entries()[0].connected, true)
})
flow('closing is informational until failure', async (w, h, c) => {
  await c.open()
  const gateClose = gate<{ closed: true }>()
  w.onClose = () => gateClose.promise
  const stop = c.close()
  await settle(3)
  const panel = await c.panelNow()
  assert.equal(panel.notice, 'closing')
  assert.equal(panel.confirm, null)
  gateClose.reject(Error())
  await stop
  assert.equal((await c.panelNow()).notice, 'closeFailed')
  assert.ok((await c.panelNow()).confirm)
})
flow('closing never hides another unresolved entry', async (w, h, c) => {
  const create = w.onCreate
  w.onCreate = () => gate<{ terminalId: string }>().promise
  await c.open()
  await c.confirmClosed()
  w.onCreate = create
  await c.open()
  const end = gate<{ closed: true }>()
  w.onClose = () => end.promise
  const stop = c.close()
  await settle(3)
  assert.equal((await c.panelNow()).notice, 'kept')
  assert.ok((await c.panelNow()).confirm)
  w.live.clear()
  end.resolve({ closed: true })
  await stop
})

flow('connected ignores a startup read returning after the URL', async (w, h, c) => {
  const call = h.call,
    first = gate<void>(),
    started = gate<void>()
  let reads = 0,
    focuses = 0
  h.call = async (m, p) => {
    if (m === 'terminal.read' && ++reads === 1) {
      started.resolve()
      await first.promise
      return { lines: ['unknown option'] }
    }
    if (m === 'terminal.focus') focuses++
    return call(m, p)
  }
  await c.open()
  await started.promise
  assert.equal(await c.refresh(), 'ready')
  first.resolve()
  await settle(3)
  assert.equal(c.state(), 'ready')
  assert.equal(focuses, 0)
})

flow('workspace default is exact and never falls back to a focused workspace', async (w, h, c) => {
  const call = h.call
  const settings: Record<string, string> = { duetBossBot: 'Example' }
  let truncated = false
  const workspaces = [{ id: 'other', name: 'Other', focused: true }]
  h.call = async (m, p) =>
    m === 'settings.get' ? { settings } : m === 'workspace.list' ? { workspaces, truncated } : call(m, p)
  assert.equal((await c.open()).message, 'workspaceMissing')
  workspaces.push({ id: 'w1', name: 'orca-duet-channel', focused: false })
  settings.duetWorkspace = ''
  assert.equal((await c.open()).message, 'noWorkspace')
  delete settings.duetWorkspace
  workspaces.push({ id: 'w2', name: 'orca-duet-channel', focused: false })
  assert.equal((await c.open()).message, 'workspaceAmbiguous')
  assert.equal(w.creates.length, 0)
  workspaces.pop()
  truncated = true
  assert.equal((await c.open()).message, 'setupUnavailable')
  assert.equal(w.creates.length, 0)
  truncated = false
  w.onCreate = (p) => ({ terminalId: w.mk(p.workspaceId, p.title) })
  await c.open()
  assert.equal(w.live.get('t1')?.ws, 'w1')
})

flow('Duet checks the full command including the guard path for legacy session names', async (w, h, c) => {
  const call = h.call
  const write = h.writeGuard!
  const path = 'example/'.repeat(33) + 'settings.json'
  const max = 4096 - channelCommand('x', path).length + 1
  const settings = { duetWorkspace: 'duet', duetBossBot: 'Example', duetSessionName: '' }
  h.call = async (m, p) => m === 'settings.get' ? { settings } : call(m, p)
  h.writeGuard = (b, o) => ({ ...write(b, o), settings: path })
  for (const size of [4096, max + 1]) {
    settings.duetSessionName = 'x'.repeat(size)
    assert.equal((await c.open()).message, 'sessionTooLong')
    assert.equal(w.creates.length, 0)
    assert.ok(!existsSync(w.dirs[w.dirs.length - 1]))
  }
  settings.duetSessionName = 'x'.repeat(max)
  w.onCreate = (p) => ({ terminalId: w.mk(p.workspaceId, p.title) })
  await c.open()
  assert.equal(w.creates[0].length, 4096)
})

flow('unknown startup focuses once, then menu and consent focus before connecting', async (w, h, c) => {
  let line = 'Unrecognized startup'
  let focuses = 0
  const call = h.call
  h.call = async (m, p) => {
    if (m === 'terminal.read') return { lines: [line] }
    if (m === 'terminal.focus') focuses++
    return call(m, p)
  }
  await c.open()
  await settle()
  assert.equal(await c.refresh(), 'inspect')
  assert.equal(focuses, 1)
  for (const [text, state] of [['Trust this folder?', 'trustMenu'], ['Trust this folder? Yes', 'starting'],
    ['Enable Remote Control? (y/n)', 'consent'], ['https://claude.ai/code/session_example', 'ready']]) {
    line = text
    assert.equal(await c.refresh(), state)
  }
  assert.equal(focuses, 3)
  assert.equal(w.live.size, 1)
})

flow('text presentation check mark persists connected without a fallback focus', async (w, h, c) => {
  const call = h.call
  let focuses = 0
  h.call = async (m, p) => {
    if (m === 'terminal.read') return { lines: [
      'Enable Remote Control? (y/n) y',
      '\u00b7\u2714\ufe0e\u00b7 Connected \u00b7 demo',
      'Continue coding in the Claude mobile app or https://claude.ai/code?environment=env_abc123'
    ] }
    if (m === 'terminal.focus') focuses++
    return call(m, p)
  }
  await c.open()
  await settle()
  assert.equal(w.entries()[0].connected, true)
  assert.equal(c.state(), 'ready')
  assert.equal(focuses, 0)
  assert.equal(await createDuetChannel(h).refresh(), 'ready')
})

for (const raw of [undefined, 'bad', '[{"id":"beta","name":"Other"}]']) {
  flow('Duet freezes the boss plus valid choices at startup ' + raw, async (w,h,c) => {
    h.listBots = async () => [{id:'alpha',name:'Boss'},{id:'beta',name:'Other'}]
    const call = h.call
    h.call = async (m,p) => m === 'settings.get'
      ? {settings:{duetWorkspace:'duet',duetBossBot:'Boss',duetAskBots:raw}} : call(m,p)
    const write = h.writeGuard!
    let pinned = ''
    h.writeGuard = (boss,orca,bots) => {
      pinned = (bots ?? []).map(b => b.id).join(',')
      return write(boss,orca)
    }
    await c.open()
    assert.equal(pinned, raw?.startsWith('[') ? 'alpha,beta' : 'alpha')
    assert.equal(w.creates.length,1)
  })
}

// The wrapper refuses every question to a boss bot with one of these names, so the channel must not open.
for (const [name, other] of [
  ['letter case', { id: 'beta', name: 'BOSS' }],
  ['spaces', { id: 'beta', name: 'Bo ss' }],
  ['width', { id: 'beta', name: '\uff22oss' }],
  ['an exact copy', { id: 'beta', name: 'Boss' }],
  ['the other bot being named as its ID', { id: 'beta', name: 'Alpha' }]
] as const) {
  for (const configured of ['Boss', '']) {
    flow(`Duet stays closed when the boss name is ambiguous by ${name} (${configured || 'first mate'})`, async (w, h, c) => {
      h.listBots = async () => [{ id: 'alpha', name: 'Boss' }, other]
      const call = h.call
      h.call = async (m, p) => m === 'settings.get'
        ? { settings: { duetWorkspace: 'duet', duetBossBot: configured } } : call(m, p)
      c.rememberFirstMate('Boss')
      assert.equal((await c.open()).message, 'ambiguousBoss')
      assert.equal(w.creates.length, 0)
      assert.equal(w.dirs.length, 0)
      // Renaming the other bot is enough.
      h.listBots = async () => [{ id: 'alpha', name: 'Boss' }, { id: 'beta', name: 'Other' }]
      await c.open()
      assert.equal(w.creates.length, 1)
    })
  }
}
