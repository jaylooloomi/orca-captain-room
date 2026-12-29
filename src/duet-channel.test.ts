import { assert, test } from 'orca/testing'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { channelCommand, cleanArg, createDuetChannel, guardFilesMatch, readDuetState, writeGuardDir, type DuetHost } from './duet-channel'
import { duetText } from './status-label'

const LOCALES = ['en', 'zh', 'zh-Hant', 'ko', 'ja', 'es', 'fr', 'pt', 'ru', 'tr', 'de']
const NOTICES = ['noBoss', 'shown', 'starting', 'closed', 'closeFailed']

test('Duet 通道指令只留安全字元，--settings 可省略，且不再帶 --restricted 或 --tools', () => {
  assert.equal(cleanArg('a"b`c$d\\e'), 'abcde')
  assert.equal(
    channelCommand('Boss $x', 'C:\\T\\s.json'),
    'claude remote-control --name "Boss x" --spawn same-dir --settings "C:\\T\\s.json"'
  )
  assert.equal(channelCommand('', 'C:/s.json'), 'claude remote-control --name "Orca Boss Channel" --spawn same-dir --settings "C:/s.json"')
  assert.ok(!channelCommand('x', 'C:/s.json').includes('--restricted'))
  assert.ok(!channelCommand('x', 'C:/s.json').includes('--tools'))
})

test('Duet 燈號依終端機輸出判斷', () => {
  assert.equal(readDuetState(['Trust C:/x? [y/N]']), 'trust')
  assert.equal(readDuetState(['Enable Remote Control? (y/n)']), 'consent')
  assert.equal(readDuetState(['https://claude.ai/code/session_1']), 'ready')
  assert.equal(readDuetState(["claude : The term 'claude' is not recognized"]), 'missing')
  assert.equal(readDuetState(['']), 'starting')
})

test('Duet 文字 11 種語言都有，命令面板的通知不再顯示原始代碼（必修 1）', () => {
  for (const locale of LOCALES) {
    const codes = ['title', 'trust', 'consent', 'spawn', 'missing', 'old', 'noWorkspace', 'workspaceMissing', 'workspaceAmbiguous', 'openFailed']
    assert.equal(new Set(codes.map((code) => duetText(locale, code))).size, codes.length)
    assert.equal(duetText(locale, 'nope'), duetText(locale, 'openFailed'))
    const texts = NOTICES.map((code) => duetText(locale, code))
    assert.equal(new Set(texts).size, NOTICES.length, locale)
    for (let i = 0; i < NOTICES.length; i++) {
      assert.ok(texts[i].length > 0, locale + ' ' + NOTICES[i])
      assert.notEqual(texts[i], NOTICES[i], locale + ' shows a raw code')
      assert.notEqual(texts[i], duetText(locale, 'openFailed'), locale + ' ' + NOTICES[i])
    }
  }
})

/** A host whose terminal calls are scripted; `state` is what the test changes between calls. */
function fakeHost(state: { read: 'ok' | 'throw'; listHas: boolean; listTruncated?: boolean; listThrows?: boolean; guardThrows?: boolean; ws?: boolean; bossBot?: string }) {
  const store = new Map<string, unknown>()
  const calls: string[] = []
  const created: string[] = []
  const guardBosses: string[] = []
  const removed: string[] = []
  let closeFails = false
  const host: DuetHost = {
    call: async (method, params) => {
      calls.push(method)
      if (method === 'settings.get') return { settings: { duetWorkspace: 'duet', duetBossBot: state.bossBot ?? '' } }
      if (method === 'workspace.list') return { workspaces: [{ id: 'w1', name: 'duet' }] }
      if (method === 'terminal.create') {
        created.push((params as { command: string }).command)
        return { terminalId: 't1' }
      }
      if (method === 'terminal.read') {
        if (state.read === 'throw') throw new Error('transient timeout')
        return { lines: ['https://claude.ai/code/session_1'] }
      }
      if (method === 'terminal.list') {
        if (state.listThrows) throw new Error('transient')
        return { terminals: state.listHas ? [{ id: 't1' }] : [], truncated: state.listTruncated ?? false }
      }
      if (method === 'terminal.close') {
        if (closeFails) throw new Error('transient close failure')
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
    writeGuard: (boss) => {
      if (state.guardThrows) throw new Error('disk full')
      guardBosses.push(boss)
      return { dir: 'C:/T/duet-x', settings: 'C:/T/duet-x/settings.json' }
    },
    removeDir: (dir) => void removed.push(dir),
    wait: async () => undefined
  }
  return {
    host,
    store,
    calls,
    created,
    guardBosses,
    removed,
    failClose: (value: boolean) => (closeFails = value)
  }
}

test('Duet 通道開啟、已開時切到終端機；終端機真的不見（清單確認）才熄燈並清掉資料夾', async () => {
  const state = { read: 'ok' as 'ok' | 'throw', listHas: true }
  const f = fakeHost(state)
  const duet = createDuetChannel(f.host)
  assert.equal((await duet.open('Boss')).message, 'starting')
  assert.equal((await duet.open()).message, 'shown')
  assert.equal(f.created.length, 1)
  state.read = 'throw'
  state.listHas = false
  assert.equal(await duet.refresh(), 'off')
  assert.equal(f.store.get('duet.terminal'), undefined)
  assert.deepEqual(f.removed, ['C:/T/duet-x'])
})

test('Duet 暫時讀取錯誤不會忘記終端機，之後仍能追蹤（必修 3）', async () => {
  const state = { read: 'ok' as 'ok' | 'throw', listHas: true, listThrows: false }
  const f = fakeHost(state)
  const duet = createDuetChannel(f.host)
  await duet.open('Boss')
  assert.equal(await duet.refresh(), 'ready')
  // A transient failure: read and the list both fail.
  state.read = 'throw'
  state.listThrows = true
  assert.equal(await duet.refresh(), 'ready')
  assert.equal(f.store.get('duet.terminal'), 't1')
  assert.deepEqual(f.removed, [])
  // The list answers but the terminal is still there; the read is what failed.
  state.listThrows = false
  assert.equal(await duet.refresh(), 'ready')
  assert.equal(f.store.get('duet.terminal'), 't1')
  // A truncated list cannot prove the terminal is gone, so it is kept too.
  state.listHas = false
  state.listTruncated = true
  assert.equal(await duet.refresh(), 'ready')
  assert.equal(f.store.get('duet.terminal'), 't1')
  // Later the read works again and the channel is still being tracked.
  state.read = 'ok'
  assert.equal(await duet.refresh(), 'ready')
  assert.equal(f.created.length, 1)
})

test('Duet 連點兩次只開一個終端機（必修 2）', async () => {
  const state = { read: 'ok' as 'ok' | 'throw', listHas: true }
  const f = fakeHost(state)
  const duet = createDuetChannel(f.host)
  const [a, b] = await Promise.all([duet.open('Boss'), duet.open('Boss')])
  assert.equal(f.created.length, 1)
  assert.equal(a.message, 'starting')
  assert.equal(b.message, 'starting')
})

test('Duet 命令面板開啟時也用上次固定的第一位大副當老闆 Bot（必修 4）', async () => {
  const state = { read: 'ok' as 'ok' | 'throw', listHas: true }
  const f = fakeHost(state)
  const duet = createDuetChannel(f.host)
  duet.rememberFirstMate('大副甲')
  await duet.open()
  assert.deepEqual(f.guardBosses, ['大副甲'])
})

test('Duet 老闆 Bot 的順序：設定優先，其次是開啟時的大副，都沒有就不開', async () => {
  const f = fakeHost({ read: 'ok', listHas: true, bossBot: '設定的老闆' })
  const duet = createDuetChannel(f.host)
  duet.rememberFirstMate('大副甲')
  await duet.open('大副乙')
  assert.deepEqual(f.guardBosses, ['設定的老闆'])

  const none = fakeHost({ read: 'ok', listHas: true })
  const empty = createDuetChannel(none.host)
  assert.equal((await empty.open()).message, 'noBoss')
  assert.equal(none.created.length, 0)
})

test('Duet 資料夾寫不出來時不開終端機', async () => {
  const f = fakeHost({ read: 'ok', listHas: true, guardThrows: true })
  const duet = createDuetChannel(f.host)
  assert.equal((await duet.open('Boss')).message, 'openFailed')
  assert.equal(f.created.length, 0)
})

test('Duet 關閉：終端機真的關了才清除；關不掉就保留追蹤', async () => {
  const f = fakeHost({ read: 'ok', listHas: true })
  const duet = createDuetChannel(f.host)
  await duet.open('Boss')
  f.failClose(true)
  assert.equal((await duet.close()).message, 'closeFailed')
  assert.equal(f.store.get('duet.terminal'), 't1')
  f.failClose(false)
  assert.equal((await duet.close()).message, 'closed')
  assert.equal(f.store.get('duet.terminal'), undefined)
  assert.deepEqual(f.removed, ['C:/T/duet-x'])
})

test('Duet 權限檔寫完會讀回比對，被改過就不一樣', () => {
  const dir = mkdtempSync(join(tmpdir(), 'orca-duet-test-'))
  const written = writeGuardDir('00-老闆', dir)
  assert.ok(guardFilesMatch(written.dir, '00-老闆'))
  writeFileSync(join(written.dir, 'settings.json'), '{"permissions":{"defaultMode":"bypassPermissions"}}')
  assert.ok(!guardFilesMatch(written.dir, '00-老闆'))
  assert.ok(readFileSync(join(written.dir, 'duet-guard.js'), 'utf8').includes('"00-老闆"'))
})
