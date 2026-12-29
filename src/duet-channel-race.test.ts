// Races between the watch loop, refresh, open and close (report R1). The host is scripted: the test releases the
// watch timers with tick(), holds one terminal read or one terminal create, and reads what the channel stored.
import { assert, test } from 'orca/testing'
import { existsSync, rmSync } from 'node:fs'
import { createDuetChannel, type DuetHost } from './duet-channel'

const TRUST = 'Trust C:/x? [y/N]'
const READY = 'https://claude.ai/code/session_1'
const MISSING = "claude : The term 'claude' is not recognized"

function scripted(callTimeoutMs?: number) {
  const store = new Map<string, unknown>()
  const live = new Set<string>()
  const lines = new Map<string, string[]>()
  const reads: string[] = []
  const created: string[] = []
  const closed: string[] = []
  const removed: string[] = []
  const waits: Array<() => void> = []
  let next = 0
  let gateRead: Promise<void> | null = null
  let gateCreate: { gate: Promise<void>; opens: boolean } | null = null
  const host: DuetHost = {
    callTimeoutMs,
    call: async (method, params) => {
      const p = (params ?? {}) as { terminalId?: string }
      if (method === 'settings.get') return { settings: { duetWorkspace: 'duet' } }
      if (method === 'workspace.list') return { workspaces: [{ id: 'w1', name: 'duet' }] }
      if (method === 'terminal.create') {
        const id = 't' + ++next
        if (gateCreate) {
          // A held create either opens its terminal before it answers (opens) or never opens one.
          const { gate, opens } = gateCreate
          gateCreate = null
          if (opens) {
            live.add(id)
            created.push(id)
          }
          await gate
          return { terminalId: id }
        }
        live.add(id)
        created.push(id)
        return { terminalId: id }
      }
      if (method === 'terminal.read') {
        reads.push(p.terminalId ?? '')
        if (gateRead) {
          const g = gateRead
          gateRead = null
          await g
        }
        if (!live.has(p.terminalId ?? '')) throw new Error('terminal is gone')
        return { lines: lines.get(p.terminalId ?? '') ?? [TRUST] }
      }
      if (method === 'terminal.list') return { terminals: [...live].map((id) => ({ id })), truncated: false }
      if (method === 'terminal.close') {
        live.delete(p.terminalId ?? '')
        closed.push(p.terminalId ?? '')
        return { closed: true }
      }
      return {}
    },
    storageGet: async (key) => store.get(key) ?? null,
    storageSet: async (key, value) => void store.set(key, value),
    storageDelete: async (key) => void store.delete(key),
    post: () => undefined,
    log: () => undefined,
    text: (code) => code,
    orcaPath: () => 'C:/fake/orca.exe',
    removeDir: (dir) => {
      removed.push(dir)
      rmSync(dir, { recursive: true, force: true })
    },
    wait: () => new Promise<void>((resolve) => waits.push(resolve))
  }
  /** Releases every pending watch timer, then lets the released loops run. */
  async function flush() {
    for (let i = 0; i < 20; i++) await new Promise<void>((resolve) => setTimeout(resolve, 0))
  }
  async function tick() {
    for (const release of waits.splice(0)) release()
    await flush()
  }
  return {
    host,
    store,
    live,
    lines,
    reads,
    created,
    closed,
    removed,
    tick,
    flush,
    /** The next terminal read waits until the returned function is called. */
    holdNextRead(): () => void {
      let release: () => void = () => undefined
      gateRead = new Promise<void>((resolve) => {
        release = () => resolve()
      })
      return () => release()
    },
    /** The next terminal create waits until the returned function is called. With opens, the terminal is running
     *  while the create is still waiting, as when Orca is slow to answer. */
    holdNextCreate(opens = true): () => void {
      let release: () => void = () => undefined
      const gate = new Promise<void>((resolve) => {
        release = () => resolve()
      })
      gateCreate = { gate, opens }
      return () => release()
    }
  }
}

test('Duet 黃燈後關閉再立刻重開：舊的監看不會清掉新通道，新通道有人監看、只開一個（R1）', async () => {
  const h = scripted()
  const duet = createDuetChannel(h.host)
  assert.equal((await duet.open('Boss')).message, 'starting')
  await h.tick()
  assert.equal(duet.state(), 'trust')
  assert.equal((await duet.close()).message, 'closed')
  const oldDir = h.removed.length
  assert.equal((await duet.open('Boss')).message, 'starting')
  const dir = h.store.get('duet.guardDir') as string
  const readsAfterReopen = h.reads.length
  await h.tick()
  const later = h.reads.slice(readsAfterReopen)
  assert.equal(h.store.get('duet.terminal'), 't2', 'the new channel is still recorded')
  assert.equal(existsSync(dir), true, 'the new channel folder is still there')
  assert.equal(h.removed.slice(oldDir).includes(dir), false, 'the new folder was not removed')
  assert.equal(later.includes('t1'), false, 'the old watch read nothing after the close')
  assert.ok(later.includes('t2'), 'the new terminal is watched')
  await h.tick()
  assert.ok(h.reads.slice(readsAfterReopen).filter((r) => r === 't2').length >= 2, 'the new watch keeps polling')
  assert.equal(duet.state(), 'trust')
  assert.deepEqual(h.created, ['t1', 't2'], 'only one terminal per open')
  await duet.close()
})

test('Duet 紅燈後 3 秒內重試：先關掉紅燈的終端機，只留下一個新的，新終端機有人監看（R1）', async () => {
  const h = scripted()
  h.lines.set('t1', [MISSING])
  const duet = createDuetChannel(h.host)
  assert.equal((await duet.open('Boss')).message, 'starting')
  await h.tick()
  assert.equal(duet.state(), 'missing')
  const oldDir = h.store.get('duet.guardDir') as string
  h.lines.set('t2', [READY])
  assert.equal((await duet.open('Boss')).message, 'starting', 'a retry right after the red light')
  assert.deepEqual(h.closed, ['t1'], 'the red terminal is closed first')
  assert.deepEqual(h.created, ['t1', 't2'])
  assert.equal(h.store.get('duet.terminal'), 't2')
  assert.equal(h.removed.includes(oldDir), true, 'the old folder is removed')
  await h.tick()
  assert.equal(duet.state(), 'ready', 'the new terminal is watched and turns green')
  await duet.close()
})

test('Duet refresh 讀舊終端機的途中，關閉後新通道開好：refresh 不清掉新通道（R1）', async () => {
  const h = scripted()
  const duet = createDuetChannel(h.host)
  assert.equal((await duet.open('Boss')).message, 'starting')
  const release = h.holdNextRead()
  const refreshing = duet.refresh()
  await h.flush() // the refresh has now made its read, which is held
  assert.equal((await duet.close()).message, 'closed')
  assert.equal((await duet.open('Boss')).message, 'starting')
  const dir = h.store.get('duet.guardDir') as string
  release()
  const light = await refreshing
  assert.equal(h.store.get('duet.terminal'), 't2', 'the new channel is still recorded')
  assert.equal(existsSync(dir), true, 'the new folder is still there')
  assert.notEqual(light, 'off', 'the light does not go off for the new channel')
  await duet.close()
})

test('Duet 開啟途中按關閉：關閉排在開啟之後，新開的終端機也會被關掉，不會漏關（R1）', async () => {
  const h = scripted()
  const duet = createDuetChannel(h.host)
  const release = h.holdNextCreate()
  const opening = duet.open('Boss')
  const closing = duet.close()
  release()
  const [opened, closedResult] = await Promise.all([opening, closing])
  assert.equal(opened.message, 'starting')
  assert.equal(closedResult.message, 'closed')
  assert.deepEqual(h.created, ['t1'])
  assert.deepEqual(h.closed, ['t1'], 'the terminal the open created is closed')
  assert.equal(h.live.size, 0, 'nothing is left running')
  assert.equal(h.store.get('duet.terminal'), undefined)
  assert.equal(h.store.get('duet.guardDir'), undefined)
  assert.equal(duet.state(), 'off')
})

test('Duet 紅燈還沒被監看讀到就重試：舊終端機仍會被關掉，舊監看之後不碰新終端機（R1 小修 4）', async () => {
  const h = scripted()
  h.lines.set('t1', [MISSING])
  const duet = createDuetChannel(h.host)
  assert.equal((await duet.open('Boss')).message, 'starting')
  const oldDir = h.store.get('duet.guardDir') as string
  h.lines.set('t2', [READY])
  assert.equal((await duet.open('Boss')).message, 'starting', 'a retry before the watch has read the red light')
  assert.deepEqual(h.closed, ['t1'], 'the red terminal is closed first')
  assert.deepEqual(h.created, ['t1', 't2'])
  assert.equal(h.store.get('duet.terminal'), 't2')
  assert.equal(h.removed.includes(oldDir), true, 'the old folder is removed')
  const before = h.reads.length
  await h.tick()
  assert.equal(h.reads.slice(before).every((r) => r === 't2'), true, 'the old watch reads nothing after the retry')
  assert.equal(duet.state(), 'ready', 'the new terminal is watched and turns green')
  await duet.close()
})

test('Duet 開、關、再開連按：最後一次按的開啟生效，不共用前面排隊中的開啟（R1 小修 2）', async () => {
  const h = scripted()
  const duet = createDuetChannel(h.host)
  const [first, closing, last] = await Promise.all([duet.open('Boss'), duet.close(), duet.open('Boss')])
  assert.equal(first.message, 'starting')
  assert.equal(closing.message, 'closed')
  assert.equal(last.message, 'starting', 'the last open is not lost to the close')
  assert.deepEqual(h.created, ['t1', 't2'])
  assert.equal(h.store.get('duet.terminal'), 't2')
  assert.equal(duet.state(), 'starting', 'the light shows the channel that is open')
  await duet.close()
})

test('Duet 連點兩次開啟仍只開一個終端機（R1 小修 2）', async () => {
  const h = scripted()
  const duet = createDuetChannel(h.host)
  const [a, b] = await Promise.all([duet.open('Boss'), duet.open('Boss')])
  assert.equal(a.message, 'starting')
  assert.equal(b.message, 'starting')
  assert.deepEqual(h.created, ['t1'], 'only one terminal')
  await duet.close()
})

test('Duet terminal.create 不回應，但終端機其實已開：找回這個終端機並追蹤，之後仍可關閉（小修 3）', async () => {
  const h = scripted(20)
  const duet = createDuetChannel(h.host)
  h.holdNextCreate(true)
  const opened = await duet.open('Boss')
  assert.equal(opened.message, 'starting', 'the open recovers the terminal that opened')
  assert.equal(h.store.get('duet.terminal'), 't1', 'the recovered terminal is tracked')
  assert.equal(h.live.has('t1'), true)
  assert.equal((await duet.close()).message, 'closed', 'a later close still works')
  assert.deepEqual(h.closed, ['t1'])
  assert.equal(h.live.size, 0)
})

test('Duet terminal.create 不回應且終端機沒開：逾時後不卡住，之後的關閉仍會執行，資料夾被移除（小修 3）', async () => {
  const h = scripted(20)
  const duet = createDuetChannel(h.host)
  const release = h.holdNextCreate(false)
  const opened = await duet.open('Boss')
  assert.equal(opened.ok, false, 'the open fails with a message, it does not hang')
  assert.equal(opened.message, 'openFailed')
  assert.equal(h.removed.length, 1, 'the folder of the create that never opened is removed')
  assert.equal((await duet.close()).message, 'closed', 'the close after the stuck create still runs')
  release()
})
