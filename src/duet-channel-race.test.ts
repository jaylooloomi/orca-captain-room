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
  let gateCreate: { gate: Promise<void>; opens: boolean; fails: boolean } | null = null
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
          const { gate, opens, fails } = gateCreate
          gateCreate = null
          if (opens) {
            live.add(id)
            created.push(id)
          }
          await gate
          if (fails) throw new Error('create refused')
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
    /** The next terminal create waits until the returned function is called. By default the terminal is running
     *  while the create is still waiting (Orca is slow to answer). fails makes the late answer an error. */
    holdNextCreate(options: { opens?: boolean; fails?: boolean } = {}): () => void {
      let release: () => void = () => undefined
      const gate = new Promise<void>((resolve) => {
        release = () => resolve()
      })
      gateCreate = { gate, opens: options.opens ?? true, fails: options.fails ?? false }
      return () => release()
    }
  }
}

test('Duet 黃色徽章後關閉再立刻重開：舊的監看不會清掉新通道，新通道有人監看、只開一個（R1）', async () => {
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

test('Duet 紅色徽章後 3 秒內重試：先關掉紅色徽章的終端機，只留下一個新的，新終端機有人監看（R1）', async () => {
  const h = scripted()
  h.lines.set('t1', [MISSING])
  const duet = createDuetChannel(h.host)
  assert.equal((await duet.open('Boss')).message, 'starting')
  await h.tick()
  assert.equal(duet.state(), 'missing')
  const oldDir = h.store.get('duet.guardDir') as string
  h.lines.set('t2', [READY])
  assert.equal((await duet.open('Boss')).message, 'starting', 'a retry right after the red badge')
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
  const badge = await refreshing
  assert.equal(h.store.get('duet.terminal'), 't2', 'the new channel is still recorded')
  assert.equal(existsSync(dir), true, 'the new folder is still there')
  assert.notEqual(badge, 'off', 'the badge does not go off for the new channel')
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

test('Duet 紅色徽章還沒被監看讀到就重試：舊終端機仍會被關掉，舊監看之後不碰新終端機（R1 小修 4）', async () => {
  const h = scripted()
  h.lines.set('t1', [MISSING])
  const duet = createDuetChannel(h.host)
  assert.equal((await duet.open('Boss')).message, 'starting')
  const oldDir = h.store.get('duet.guardDir') as string
  h.lines.set('t2', [READY])
  assert.equal((await duet.open('Boss')).message, 'starting', 'a retry before the watch has read the red badge')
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
  assert.equal(duet.state(), 'starting', 'the badge shows the channel that is open')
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

test('Duet terminal.create 不回應：確認前保留資料夾、不再開第二個；晚到成功且沒有更新的通道時接手追蹤（小修 3，第二次修正）', async () => {
  const h = scripted(20)
  const duet = createDuetChannel(h.host)
  const release = h.holdNextCreate()
  assert.equal((await duet.open('Boss')).message, 'createUnknown', 'the timed-out open is reported, not failed')
  assert.equal(h.removed.length, 0, 'the folder is kept while the create is unconfirmed')
  const dir = h.store.get('duet.pendingCreate') as string
  assert.equal(existsSync(dir), true)
  assert.equal((await duet.open('Boss')).message, 'createUnknown', 'a second open waits for the first create')
  assert.deepEqual(h.created, ['t1'], 'only one terminal so far')
  release()
  await h.flush()
  assert.equal(h.store.get('duet.terminal'), 't1', 'the late terminal is adopted, using the id the create returned')
  assert.equal(h.store.get('duet.guardDir'), dir)
  assert.equal(h.store.get('duet.pendingCreate'), undefined)
  assert.deepEqual(h.closed, [], 'nothing is closed')
  assert.equal(duet.state(), 'starting')
  assert.equal((await duet.open('Boss')).message, 'shown')
  await duet.close()
})

test('Duet 待確認時按關閉，晚到成功就把晚到的終端機關掉，關成功後才清它的資料夾（小修 3，第二次修正）', async () => {
  const h = scripted(20)
  const duet = createDuetChannel(h.host)
  const release = h.holdNextCreate()
  assert.equal((await duet.open('Boss')).message, 'createUnknown')
  const dir = h.store.get('duet.pendingCreate') as string
  assert.equal((await duet.close()).message, 'closed')
  assert.equal(h.removed.includes(dir), false, 'the folder is still there before the late terminal is closed')
  release()
  await h.flush()
  assert.deepEqual(h.closed, ['t1'], 'the late terminal is closed')
  assert.equal(h.live.size, 0)
  assert.equal(h.removed.includes(dir), true, 'the folder is removed after the close succeeded')
  assert.equal(h.store.get('duet.terminal'), undefined)
  assert.equal(h.store.get('duet.pendingCreate'), undefined)
})

test('Duet 待確認時，晚到成功但已有更新的通道：晚到的終端機被關掉，更新的通道不動（小修 3，第二次修正）', async () => {
  const h = scripted(20)
  const duet = createDuetChannel(h.host)
  const release = h.holdNextCreate()
  assert.equal((await duet.open('Boss')).message, 'createUnknown')
  const dir = h.store.get('duet.pendingCreate') as string
  h.store.set('duet.terminal', 't9')
  release()
  await h.flush()
  assert.deepEqual(h.closed, ['t1'], 'the late terminal is closed')
  assert.equal(h.store.get('duet.terminal'), 't9', 'the newer channel is not touched')
  assert.equal(h.removed.includes(dir), true, 'the late folder is removed after its close succeeded')
  assert.equal(h.store.get('duet.pendingCreate'), undefined)
})

test('Duet 待確認時，晚到失敗：確定沒有開，資料夾才移除（小修 3，第二次修正）', async () => {
  const h = scripted(20)
  const duet = createDuetChannel(h.host)
  const release = h.holdNextCreate({ opens: false, fails: true })
  assert.equal((await duet.open('Boss')).message, 'createUnknown')
  const dir = h.store.get('duet.pendingCreate') as string
  release()
  await h.flush()
  assert.equal(h.removed.includes(dir), true, 'the folder is removed after an explicit failure')
  assert.equal(h.store.get('duet.pendingCreate'), undefined)
  assert.equal(h.store.get('duet.terminal'), undefined)
  assert.deepEqual(h.closed, [])
  assert.equal((await duet.open('Boss')).message, 'starting', 'a later open works again')
  await duet.close()
})

test('Duet 重啟後遇到待確認的資料夾：不自動刪、不再開第二個，資料夾仍在（小修 3，第二次修正）', async () => {
  const h = scripted(20)
  const first = createDuetChannel(h.host)
  h.holdNextCreate()
  assert.equal((await first.open('Boss')).message, 'createUnknown')
  const dir = h.store.get('duet.pendingCreate') as string
  // A new channel instance over the same saved state, as after a plugin restart.
  const restarted = createDuetChannel(h.host)
  assert.equal((await restarted.open('Boss')).message, 'createUnknown', 'the restarted open waits for the record')
  assert.equal(h.created.length, 1, 'no second terminal')
  assert.equal(existsSync(dir), true, 'the folder is not removed automatically')
  assert.equal(h.removed.length, 0)
  assert.equal(h.store.get('duet.pendingCreate'), dir, 'the record is kept')
})
