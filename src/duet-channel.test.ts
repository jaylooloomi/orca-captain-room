import { assert, test } from 'orca/testing'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { channelCommand, cleanArg, createDuetChannel, guardFilesMatch, isGuardFolder, readDuetState, writeGuardDir, type DuetHost } from './duet-channel'
import { duetText } from './status-label'

const LOCALES = ['en', 'zh', 'zh-Hant', 'ko', 'ja', 'es', 'fr', 'pt', 'ru', 'tr', 'de']
const ALL_CODES = ['title', 'trust', 'consent', 'spawn', 'missing', 'old', 'noWorkspace', 'workspaceMissing', 'workspaceAmbiguous', 'openFailed', 'noBoss', 'badBoss', 'shown', 'starting', 'closed', 'closeFailed']
const NOTICES = ['noBoss', 'badBoss', 'shown', 'starting', 'closed', 'closeFailed']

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
    const codes = ALL_CODES.slice(0, 10)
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

test('Duet 每種語言的文字不混入其他文字系統的外文（韓文混進中文等）', () => {
  const hangul = /[\uAC00-\uD7AF]/
  const kana = /[\u3040-\u30FF]/
  const han = /[\u4E00-\u9FFF]/
  const cyrillic = /[\u0400-\u04FF]/
  const rules: Record<string, RegExp[]> = {
    en: [hangul, kana, han, cyrillic],
    zh: [hangul, kana, cyrillic],
    'zh-Hant': [hangul, kana, cyrillic],
    ko: [kana, han, cyrillic],
    ja: [hangul, cyrillic],
    es: [hangul, kana, han, cyrillic],
    fr: [hangul, kana, han, cyrillic],
    pt: [hangul, kana, han, cyrillic],
    ru: [hangul, kana, han],
    tr: [hangul, kana, han, cyrillic],
    de: [hangul, kana, han, cyrillic]
  }
  for (const locale of LOCALES) {
    for (const code of ALL_CODES) {
      const text = duetText(locale, code)
      for (const rule of rules[locale]) assert.ok(!rule.test(text), `${locale} ${code}: ${text}`)
    }
  }
  assert.ok(duetText('ko', 'noBoss').includes('보스 봇'))
  assert.ok(!duetText('ko', 'noBoss').includes('老闆'))
})

/** A host whose terminal calls are scripted; `state` is what the test changes between calls. */
function fakeHost(state: {
  read: 'ok' | 'throw'
  listHas: boolean
  listTruncated?: boolean
  listThrows?: boolean
  guardThrows?: boolean
  bossBot?: string
  workspace?: string
  removeFails?: number
}) {
  const store = new Map<string, unknown>()
  const calls: string[] = []
  const created: string[] = []
  const guardBosses: string[] = []
  const removed: string[] = []
  const logs: string[] = []
  const made: string[] = []
  let closeFails = false
  const host: DuetHost = {
    call: async (method, params) => {
      calls.push(method)
      if (method === 'settings.get') return { settings: { duetWorkspace: state.workspace ?? 'duet', duetBossBot: state.bossBot ?? '' } }
      if (method === 'workspace.list') return { workspaces: [{ id: 'w1', name: 'duet' }, { id: 'w2', name: ' 空白 工作區 ' }] }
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
    log: (message) => void logs.push(message),
    text: (code) => code,
    writeGuard: (boss) => {
      if (state.guardThrows) throw new Error('disk full')
      guardBosses.push(boss)
      const dir = mkdtempSync(join(tmpdir(), 'orca-duet-test-'))
      made.push(dir)
      return writeGuardDir(boss, dir)
    },
    removeDir: (dir) => {
      if ((state.removeFails ?? 0) > 0) {
        state.removeFails = (state.removeFails ?? 0) - 1
        throw new Error('busy')
      }
      removed.push(dir)
      rmSync(dir, { recursive: true, force: true })
    },
    wait: async () => undefined
  }
  return {
    host,
    store,
    calls,
    created,
    guardBosses,
    removed,
    logs,
    made,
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
  assert.deepEqual(f.removed, [f.made[0].replace(/\\/g, "/")])
  assert.equal(existsSync(f.made[0]), false)
})

test('Duet 暫時讀取錯誤不會忘記終端機，之後仍能追蹤（必修 3）', async () => {
  const state = { read: 'ok' as 'ok' | 'throw', listHas: true, listThrows: false }
  const f = fakeHost(state)
  const duet = createDuetChannel(f.host)
  await duet.open('Boss')
  assert.equal(await duet.refresh(), 'ready')
  state.read = 'throw'
  state.listThrows = true
  assert.equal(await duet.refresh(), 'ready')
  assert.equal(f.store.get('duet.terminal'), 't1')
  assert.deepEqual(f.removed, [])
  state.listThrows = false
  assert.equal(await duet.refresh(), 'ready')
  assert.equal(f.store.get('duet.terminal'), 't1')
  state.listHas = false
  state.listTruncated = true
  assert.equal(await duet.refresh(), 'ready')
  assert.equal(f.store.get('duet.terminal'), 't1')
  state.read = 'ok'
  assert.equal(await duet.refresh(), 'ready')
  assert.equal(f.created.length, 1)
})

test('Duet 連點兩次只開一個終端機（必修 2）', async () => {
  const f = fakeHost({ read: 'ok', listHas: true })
  const duet = createDuetChannel(f.host)
  const [a, b] = await Promise.all([duet.open('Boss'), duet.open('Boss')])
  assert.equal(f.created.length, 1)
  assert.equal(a.message, 'starting')
  assert.equal(b.message, 'starting')
})

test('Duet 命令面板開啟時也用上次固定的第一位大副當老闆 Bot（必修 4）', async () => {
  const f = fakeHost({ read: 'ok', listHas: true })
  const duet = createDuetChannel(f.host)
  duet.rememberFirstMate('大副甲')
  await duet.open()
  assert.deepEqual(f.guardBosses, ['大副甲'])
})

test('Duet 老闆 Bot 的順序：設定優先，其次是開啟時的大副，都沒有就不開；設定不合格就明確報錯', async () => {
  const f = fakeHost({ read: 'ok', listHas: true, bossBot: '設定的老闆' })
  const duet = createDuetChannel(f.host)
  duet.rememberFirstMate('大副甲')
  await duet.open('大副乙')
  assert.deepEqual(f.guardBosses, ['設定的老闆'])

  const none = fakeHost({ read: 'ok', listHas: true })
  assert.equal((await createDuetChannel(none.host).open()).message, 'noBoss')
  assert.equal(none.created.length, 0)

  const bad = fakeHost({ read: 'ok', listHas: true, bossBot: 'two\nlines' })
  assert.equal((await createDuetChannel(bad.host).open('大副甲')).message, 'badBoss')
  assert.equal(bad.created.length, 0)
})

test('Duet 老闆 Bot 名稱原樣使用：空白、括號、中文、emoji、引號與 $ 都不會被刪掉', async () => {
  for (const name of ['Boss Bot', '老闆 (Boss)', '🚀 Captain', 'say "hi" $x']) {
    const f = fakeHost({ read: 'ok', listHas: true, bossBot: name })
    await createDuetChannel(f.host).open()
    assert.deepEqual(f.guardBosses, [name])
  }
})

test('Duet 工作區名稱原樣比對，不會被 cleanArg 改成另一個名稱', async () => {
  const f = fakeHost({ read: 'ok', listHas: true, workspace: ' 空白 工作區 ' })
  assert.equal((await createDuetChannel(f.host).open('Boss')).message, 'starting')
  const g = fakeHost({ read: 'ok', listHas: true, workspace: '空白 工作區' })
  assert.equal((await createDuetChannel(g.host).open('Boss')).message, 'workspaceMissing')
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
  assert.deepEqual(f.removed, [f.made[0].replace(/\\/g, "/")])
})

test('Duet 刪除失敗會留在待刪清單，下次開啟或關閉再試（必修 3 之二）', async () => {
  const state = { read: 'ok' as 'ok' | 'throw', listHas: true, removeFails: 1 }
  const f = fakeHost(state)
  const duet = createDuetChannel(f.host)
  await duet.open('Boss')
  const dir = f.made[0]
  state.read = 'throw'
  state.listHas = false
  assert.equal(await duet.refresh(), 'off')
  assert.deepEqual(f.store.get('duet.pendingDirs'), [dir.replace(/\\/g, "/")], 'the failed folder is kept for retry')
  assert.equal(existsSync(dir), true)
  // The next open retries the queue first, then starts a new channel.
  assert.equal((await duet.open('Boss')).message, 'starting')
  assert.equal(existsSync(dir), false)
  assert.equal(f.store.get('duet.pendingDirs'), undefined)
})

test('Duet 只刪真正的 orca-duet- 資料夾：竄改成其他路徑、..、連結都刪不到東西', async () => {
  const root = mkdtempSync(join(tmpdir(), 'orca-duet-safety-'))
  const victim = join(root, 'victim')
  mkdirSync(victim)
  writeFileSync(join(victim, 'keep.txt'), 'keep')
  const real = join(tmpdir(), 'orca-duet-test-' + Math.random().toString(36).slice(2))
  mkdirSync(real)
  // Not a guard folder: wrong name, outside temp, relative, a `..` escape, and a symbolic link to the victim.
  const link = join(tmpdir(), 'orca-duet-link-' + Math.random().toString(36).slice(2))
  symlinkSync(victim, link, 'junction')
  const outside = join(real, '..', 'orca-duet-safety-' + basename(root), 'victim')
  for (const bad of [victim, join(tmpdir(), 'not-ours'), 'relative/orca-duet-x', 'C:/Windows', join(real, '..', basename(victim)), link, outside, '']) {
    assert.equal(isGuardFolder(bad), false, bad)
  }
  // A tampered storage value is refused, nothing is deleted, and the refusal is logged.
  const f = fakeHost({ read: 'ok', listHas: true })
  f.store.set('duet.guardDir', victim)
  f.store.set('duet.pendingDirs', [link, outside])
  await createDuetChannel(f.host).close()
  assert.equal(existsSync(join(victim, 'keep.txt')), true)
  assert.equal(f.removed.length, 0)
  assert.ok(f.logs.some((m) => m.includes('refused')))
  assert.equal(isGuardFolder(real), true)
  rmSync(real, { recursive: true, force: true })
  rmSync(root, { recursive: true, force: true })
  rmdirSync(link)
})

test('Duet 權限檔寫完會讀回比對，被改過就不一樣', () => {
  const dir = mkdtempSync(join(tmpdir(), 'orca-duet-test-'))
  const written = writeGuardDir('00-老闆', dir)
  assert.ok(guardFilesMatch(written.dir, '00-老闆'))
  writeFileSync(join(written.dir, 'settings.json'), '{"permissions":{"defaultMode":"bypassPermissions"}}')
  assert.ok(!guardFilesMatch(written.dir, '00-老闆'))
  assert.ok(readFileSync(join(written.dir, 'duet-guard.js'), 'utf8').includes('"00-老闆"'))
  rmSync(dir, { recursive: true, force: true })
})

function basename(path: string): string {
  return path.split(/[\\/]/).pop() ?? path
}
