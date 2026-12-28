import { assert, test } from 'orca/testing'
import { commandText, startupLanguage, statusAction, statusLabel } from './status-label'

test('狀態列與提示跟隨面板語言，沒有資料時不顯示零', () => {
  for (const locale of ['en','zh','zh-Hant','ko','ja','es','fr','pt','ru','tr','de']) {
    assert.ok(statusLabel(locale, 'unknown', 0).includes('?'))
    assert.ok(statusLabel(locale, 'live', 2).endsWith(' 2'))
    assert.ok(statusLabel(locale, 'stale', 2).length > statusLabel(locale, 'live', 2).length)
    assert.ok(statusAction(locale).length > 0)
    const reasons = ['pluginsMissing','pluginMissing','cliMissing','cliTimeout','superseded','panelFailed','cliInvalid','cliCancelled']
    for (const reason of reasons) assert.notEqual(commandText(locale, reason), statusAction(locale, false))
    assert.equal(new Set(reasons.map(code => commandText(locale, code))).size, reasons.length)
    assert.notEqual(statusAction(locale, true), statusAction(locale, false))
  }
})

test('語言快取、系統語言、英文依序回退', () => {
  assert.equal(startupLanguage('de', () => 'ja'), 'de')
  assert.equal(startupLanguage(null, () => 'zh-TW'), 'zh-Hant')
  assert.equal(startupLanguage(null, () => 'zh-CN'), 'zh')
  assert.equal(startupLanguage(null, () => { throw Error() }), 'en')
})
