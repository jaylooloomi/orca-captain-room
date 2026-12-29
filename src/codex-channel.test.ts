import { assert, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { CODEX_TITLE_PREFIX, CODEX_WRAPPER, codexChannelFiles, codexRules } from './codex-channel'
import { ASK_PREFIX, TITLE_PREFIX, wrapperSource } from './duet-guard'

test('Codex 通道資料夾範本和產生器輸出一致（預設老闆 00-老闆）', () => {
  const files = codexChannelFiles('00-老闆')
  for (const [path, text] of Object.entries(files)) {
    assert.equal(readFileSync(join('docs', 'codex-channel', 'folder', path), 'utf8'), text, path)
  }
})

test('Codex 包裝程式用 Codex 前綴，Duet 預設前綴不變', () => {
  const codex = codexChannelFiles('00-老闆')[CODEX_WRAPPER]
  assert.ok(codex.includes(JSON.stringify(CODEX_TITLE_PREFIX)))
  assert.ok(!codex.includes(JSON.stringify(TITLE_PREFIX)))
  const duet = wrapperSource('00-老闆')
  assert.ok(duet.includes(JSON.stringify(TITLE_PREFIX)))
  assert.ok(duet.includes(JSON.stringify(ASK_PREFIX)))
})

test('Codex 規則只放行包裝程式，直接呼叫 orca 一律禁止', () => {
  const rules = codexRules()
  assert.ok(rules.includes('pattern = ["node", "' + CODEX_WRAPPER + '", ["ask", "status", "bot-list", "worktree-ps", "check"]]'))
  assert.ok(rules.includes('pattern = [["orca", "orca.cmd", "orca.exe"]]'))
  assert.ok(rules.includes('decision = "forbidden"'))
})

test('Codex 通道拒絕無效的老闆名稱', () => {
  assert.throws(() => codexChannelFiles(''))
  assert.throws(() => codexChannelFiles('a\nb'))
})
