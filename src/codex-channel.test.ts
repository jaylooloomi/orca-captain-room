import { assert, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { CODEX_TITLE_PREFIX, CODEX_WRAPPER, codexChannelFiles } from './codex-channel'
import { ASK_PREFIX, TITLE_PREFIX, wrapperSource } from './duet-guard'

test('Codex 通道資料夾範本和產生器輸出一致（預設老闆 00-老闆）', () => {
  const files = codexChannelFiles('00-老闆')
  assert.equal(Object.keys(files).sort().join(), ".codex/config.toml,.codex/rules/codex-channel.rules,codex-orca.cjs")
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

test('Codex 通道拒絕無效的老闆名稱', () => {
  assert.throws(() => codexChannelFiles(''))
  assert.throws(() => codexChannelFiles('a\nb'))
})
