import { assert, test } from 'orca/testing'
import { commandText, duetText, startupLanguage, statusAction, statusLabel } from './status-label'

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

test('通道提示每個語言都有，英文與繁中的 createUnknown 字句正確', () => {
  const locales = ['en','zh','zh-Hant','ko','ja','es','fr','pt','ru','tr','de']
  const codes = ['createUnknown','pendingCreate','checkingCreate','closingWillOpen','closing','closeFailedStill','stillThere','cannotCheck','notFoundYet','createFailed','createNoId','closeUnknown','residueKept','residueCloseFailed','recordFailed','confirmDelete','confirmDeleteNote','confirmKeep','confirmKeepNote', 'openCancelled']
  const fallback = duetText('en', 'openFailed')
  for (const locale of locales) {
    for (const code of codes) {
      const text = duetText(locale, code)
      assert.ok(text.length > 0, locale + ' ' + code)
      assert.notEqual(text, fallback, locale + ' ' + code + ' fell back to the open failure text')
    }
  }
  assert.equal(duetText('en', 'createUnknown'), 'The new terminal is not confirmed yet, so no second one is opened. Check the terminals in Orca and close any Duet terminal you do not need.')
  assert.equal(duetText('zh-Hant', 'createUnknown'), '新終端機還沒確認，所以不會再開第二個。請到 Orca 檢查終端機，關掉不需要的 Duet 終端機。')
})
