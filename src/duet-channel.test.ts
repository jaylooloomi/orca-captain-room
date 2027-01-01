import { assert, test } from 'orca/testing'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  channelCommand,
  cleanArg,
  createDuetChannel,
  DuetError,
  guardFilesMatch,
  isGuardFolder,
  readDuetState,
  resolveOrca,
  writeGuardDir,
  type DuetHost
} from './duet-channel'
import { slash } from './duet-guard'
import { duetText } from './status-label'

const LOCALES = ['en', 'zh', 'zh-Hant', 'ko', 'ja', 'es', 'fr', 'pt', 'ru', 'tr', 'de']
const ALL_CODES = ['title', 'trust', 'consent', 'spawn', 'missing', 'old', 'noWorkspace', 'workspaceMissing', 'workspaceAmbiguous', 'openFailed', 'noBoss', 'badBoss', 'shown', 'starting', 'closed', 'closeFailed', 'createUnknown', 'pendingCreate', 'checkingCreate', 'closingWillOpen', 'closing', 'closeFailedStill', 'stillThere', 'cannotCheck', 'notFoundYet', 'createFailed', 'createNoId', 'closeUnknown', 'residueKept', 'residueCloseFailed', 'recordFailed', 'confirmDelete', 'confirmDeleteNote', 'confirmKeep', 'confirmKeepNote', 'openCancelled']
const NOTICES = ['noBoss', 'badBoss', 'shown', 'starting', 'closed', 'closeFailed', 'createUnknown', 'pendingCreate', 'checkingCreate', 'closingWillOpen', 'closing', 'closeFailedStill', 'stillThere', 'cannotCheck', 'notFoundYet', 'createFailed', 'createNoId', 'closeUnknown', 'residueKept', 'residueCloseFailed', 'recordFailed', 'confirmDelete', 'confirmDeleteNote', 'confirmKeep', 'confirmKeepNote']
const FAKE_ORCA = 'C:/fake/orca.exe'

/** The DuetError code thrown by fn, or 'ok' / 'other'. */
function outcome(fn: () => unknown): string {
  try {
    fn()
    return 'ok'
  } catch (error) {
    return error instanceof DuetError ? error.message : 'other'
  }
}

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

test('Duet 徽章狀態依終端機輸出判斷', () => {
  assert.equal(readDuetState(['Trust C:/x? [y/N]']), 'trust')
  assert.equal(readDuetState(['Enable Remote Control? (y/n)']), 'consent')
  assert.equal(readDuetState(['https://claude.ai/code/session_1']), 'ready')
  assert.equal(readDuetState(["claude : The term 'claude' is not recognized"]), 'missing')
  assert.equal(readDuetState(['']), 'starting')
})

test('Duet 徽章狀態看最新的提示：信任提示答完後出現網址就轉綠，缺少 claude 修好後也會轉綠（小修 2）', () => {
  assert.equal(readDuetState(['Trust C:/x? [y/N]', 'y', 'https://claude.ai/code/session_1']), 'ready')
  assert.equal(readDuetState(['https://claude.ai/code/session_1', 'Trust C:/x? [y/N]']), 'trust')
  assert.equal(readDuetState(["claude : The term 'claude' is not recognized", 'Enable Remote Control? (y/n)', 'https://claude.ai/code/s']), 'ready')
  assert.equal(readDuetState(["claude : The term 'claude' is not recognized", '', 'PS C:\\> ']), 'missing')
  assert.equal(readDuetState(['Trust C:/x? [y/N]', 'y', 'Enable Remote Control? (y/n)', 'y']), 'starting')
  assert.equal(readDuetState([]), 'starting')
})

test('Duet 文字 11 種語言都有，命令面板的通知不再顯示原始代碼（必修 1）', () => {
  for (const locale of LOCALES) {
    const codes = ALL_CODES.slice(0, 10)
    assert.equal(new Set(codes.map((code) => duetText(locale, code))).size, codes.length)
    assert.equal(duetText(locale, 'nope'), duetText(locale, 'openFailed'))
    for(const key of ['retry','tracked','kept','keptUnreadable','saveWarning','loadFailed']) {
      assert.ok(duetText(locale,key).length>0)
      assert.notEqual(duetText(locale,key),duetText(locale,'openFailed'))
    }
    for (const code of ['damaged', 'focusFailed', 'previousClosed']) {
      assert.notEqual(duetText(locale, code), duetText(locale, 'openFailed'), locale + code)
    }
    for (const code of ['closeFailedStill', 'createNoId']) {
      assert.ok(duetText(locale, code).includes(duetText(locale, 'confirmDelete')), locale + code)
    }
    const texts = NOTICES.map((code) => duetText(locale, code))
    assert.equal(new Set(texts).size, NOTICES.length, locale)
    for (let i = 0; i < NOTICES.length; i++) {
      assert.ok(texts[i].length > 0, locale + ' ' + NOTICES[i])
      assert.notEqual(texts[i], NOTICES[i], locale + ' shows a raw code')
      assert.notEqual(texts[i], duetText(locale, 'openFailed'), locale + ' ' + NOTICES[i])
    }
  }
})

test('Duet 工作區必填：每種語言的 noWorkspace 都是明確的提示，不是原始代碼（小修 8）', () => {
  const seen = new Set<string>()
  for (const locale of LOCALES) {
    const text = duetText(locale, 'noWorkspace')
    assert.ok(text.length > 0, locale)
    assert.notEqual(text, 'noWorkspace', locale)
    assert.notEqual(text, duetText(locale, 'openFailed'), locale)
    seen.add(text)
  }
  assert.equal(seen.size, LOCALES.length)
  assert.ok(duetText('en', 'noWorkspace').includes('required'))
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

test('Duet 權限檔寫完會讀回比對，被改過就不一樣', () => {
  const dir = slash(mkdtempSync(join(tmpdir(), 'orca-duet-test-')))
  const written = writeGuardDir('00-老闆', FAKE_ORCA, dir)
  writeFileSync(join(written.dir, 'reply-example.json'), '{}')
  assert.ok(guardFilesMatch(written.dir, '00-老闆', FAKE_ORCA))
  assert.equal(guardFilesMatch(written.dir, '00-老闆', 'C:/other/orca.exe'), false, 'another orca path does not match')
  writeFileSync(join(written.dir, 'settings.json'), '{"permissions":{"defaultMode":"bypassPermissions"}}')
  assert.ok(!guardFilesMatch(written.dir, '00-老闆', FAKE_ORCA))
  assert.ok(readFileSync(join(written.dir, 'duet-guard.js'), 'utf8').includes('"00-老闆"'))
  rmSync(dir, { recursive: true, force: true })
})

test('Duet 找 orca 只用絕對路徑：ORCA_CLI_COMMAND 優先，其次 PATH 裡的絕對資料夾；不從目前資料夾找（小修 14）', () => {
  const delimiter = process.platform === 'win32' ? ';' : ':'
  const exe = process.platform === 'win32' ? 'orca.exe' : 'orca'
  const folder = join(tmpdir(), 'orca-path-bin')
  const override = join(tmpdir(), 'orca-override', exe)
  const exists = (p: string) => p === override || p === join(folder, exe)
  assert.equal(resolveOrca({ ORCA_CLI_COMMAND: override, PATH: '' }, exists), slash(override))
  assert.equal(resolveOrca({ ORCA_CLI_COMMAND: 'orca', PATH: ['relative-dir', folder].join(delimiter) }, exists), slash(join(folder, exe)))
  assert.equal(resolveOrca({ ORCA_CLI_COMMAND: join(tmpdir(), 'missing', exe), PATH: folder }, exists), slash(join(folder, exe)))
  assert.equal(outcome(() => resolveOrca({ PATH: '.' + delimiter + 'relative-dir' }, () => true)), 'openFailed')
  assert.equal(outcome(() => resolveOrca({ PATH: '' }, () => true)), 'openFailed')
  assert.equal(outcome(() => resolveOrca({ PATH: folder }, () => false)), 'openFailed')
})

function basename(path: string): string {
  return path.split(/[\\/]/).pop() ?? path
}

test('guard cleanup rejects junctions, traversal and nested lookalikes',()=>{
  const root=mkdtempSync(join(tmpdir(),'orca-duet-test-'))
  const link=root+'-link'
  try {
    const nested=join(root,'orca-duet-child')
    mkdirSync(nested)
    symlinkSync(root,link,process.platform==='win32'?'junction':'dir')
    assert.ok(isGuardFolder(root))
    assert.ok(!isGuardFolder(link))
    assert.ok(!isGuardFolder(nested))
    assert.ok(!isGuardFolder(nested+'/..'))
    assert.ok(!isGuardFolder(tmpdir()))
  } finally {
    if(process.platform==='win32') rmdirSync(link)
    else rmSync(link,{force:true})
    rmSync(root,{recursive:true,force:true})
  }
})

test('Duet 2.1.358 prompts and progressive connection output', () => {
  const lines = ['Quick safety check: is this a project you created or one you trust?', 'Folder: example']
  assert.equal(readDuetState(lines), 'starting')
  assert.equal(readDuetState([...lines, 'Trust this folder?', '❯ No, cancel', '  Yes, I trust this folder',
    'enter to confirm · esc to cancel']), 'trustMenu')
  lines.push('Trust this folder? Yes')
  assert.equal(readDuetState(lines), 'starting')
  assert.equal(readDuetState([...lines, 'Enable Remote Control? (y/n)']), 'consent')
  lines.push('Enable Remote Control? (y/n) y', 'visit claude.ai/code in a browser', 'visit https://claude.ai/code')
  assert.equal(readDuetState(lines), 'starting')
  const url = 'Continue coding in the Claude mobile app or https://claude.ai/code?environment=env_example'
  assert.equal(readDuetState([url]), 'starting')
  lines.push('·✔· Connected · example', 'Capacity: 1/32 · New sessions will be created in the current directory')
  assert.equal(readDuetState(lines), 'starting')
  assert.equal(readDuetState([...lines, url]), 'ready')
  assert.equal(readDuetState(['Spawn mode for this project: same-dir']), 'starting')
  assert.equal(readDuetState(['Trust example? [y/N] y']), 'starting')
})

test('Duet accepts decorated Connected headings and wrapped environment URLs only after a heading', () => {
  const url = 'Continue coding in the Claude mobile app or https://claude.ai/code?environment='
  const live = url + 'env_abc123'
  for (const prefix of ['\u00b7\u2714\ufe0e\u00b7 ', '✔\ufe0f ', '', '⠋ ◌ ', '🔄 ']) {
    const heading = prefix + 'Connected \u00b7 demo'
    assert.equal(readDuetState(['Enable Remote Control? (y/n) y', heading, live]), 'ready', prefix)
    assert.equal(readDuetState([heading, url, 'env_abc123']), 'ready')
    assert.equal(readDuetState([heading, url + 'env_', 'abc123']), 'ready')
    assert.equal(readDuetState([heading, url + 'env_']), 'starting')
  }
  for (const prefix of ['When Connected', 'Not Connected', '文字 Connected', '2 Connected', 'Disconnected']) {
    assert.equal(readDuetState([prefix + ' · demo', live]), 'starting')
  }
})

test('Duet guard integrity covers pinned IDs in the hook and wrapper', () => {
  const dir = slash(mkdtempSync(join(tmpdir(), 'duet-roster-test-')))
  const recipients = [{id:'alpha',name:'Example'},{id:'beta',name:'Other'}]
  try {
    writeGuardDir('Example', FAKE_ORCA, dir, recipients)
    assert.ok(guardFilesMatch(dir, 'Example', FAKE_ORCA, recipients))
    for (const name of ['duet-orca.js','duet-guard.js']) {
      const path = join(dir, name)
      const source = readFileSync(path,'utf8')
      writeFileSync(path, source.replace('"beta"', '"other"'))
      assert.ok(!guardFilesMatch(dir, 'Example', FAKE_ORCA, recipients))
      writeFileSync(path, source)
    }
  } finally { rmSync(dir, { recursive:true, force:true }) }
})
