import { assert, test } from 'orca/testing'
import { restore, entry } from './duet-state'

test('restart recovers incomplete rows without keeping pending requests', () => {
  const data = restore({ entries: [null, { id: 'x' }, entry('n', 'w', 'd')] })
  assert.equal(data.damaged, true)
  assert.equal(data.entries[0].id, 'x')
  assert.equal(data.entries[1].createPending, false)
})
