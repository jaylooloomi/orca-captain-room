import { assert, test } from 'orca/testing'
import { statusAction, statusLabel } from './status-label'

test('狀態列與提示跟隨面板語言，沒有資料時不顯示零', () => {
  for (const locale of ['en','zh','zh-Hant','ko','ja','es','fr','pt','ru','tr','de']) {
    assert.ok(statusLabel(locale, 'unknown', 0).includes('?'))
    assert.ok(statusLabel(locale, 'live', 2).endsWith(' 2'))
    assert.ok(statusLabel(locale, 'stale', 2).length > statusLabel(locale, 'live', 2).length)
    assert.ok(statusAction(locale).length > 0)
    assert.notEqual(statusAction(locale, true), statusAction(locale, false))
  }
})
