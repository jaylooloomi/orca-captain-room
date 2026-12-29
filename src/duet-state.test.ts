import { assert, test } from 'orca/testing'
import { restore, entry } from './duet-state'

test('restart recovers incomplete rows without keeping pending requests', () => {
  const data = restore({ entries: [null, { id: 'x' }, entry('n', 'w', 'd')] })
  assert.equal(data.damaged, true)
  assert.equal(data.entries[0].id, 'x')
  assert.equal(data.entries[1].createPending, false)
})

test('records from before connected load without damage', () => {
  const old: Record<string, unknown> = { ...entry('n', 'w', 'd') }
  delete old.connected
  const data = restore({ entries: [old] })
  assert.equal(data.damaged, false)
  assert.equal(data.entries[0].connected, false)
})
