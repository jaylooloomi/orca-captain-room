// Panel behaviour the review asked for: an unknown count is not drawn as a number, a missing picture
// is asked for again, a transient picture error says so, and the heartbeat timer starts and stops.
import { assert, mockHost, mount, test } from 'orca/testing'
import * as panel from './panel'
import { fixtureSnapshot } from './fixture'
import type { Snapshot } from './model'

function withPicture(key: string): Snapshot {
  const snap = fixtureSnapshot(1)
  for (const g of snap.groups) for (const m of g.members) if (m.id === 'b-alpha') m.avatarKey = key
  return snap
}

test('an unknown count is not drawn as a red number', async () => {
  const snap = fixtureSnapshot(2) as Snapshot & { countStatus?: string }
  snap.countStatus = 'unknown'
  const host = mockHost({ requests: { 'captain.snapshot': () => snap } })
  const view = await mount(panel, { host })
  assert.equal(view.find({ text: '2' }), null, 'a count of 2 must not be shown while the items were never read')
  await view.unmount()
})

test('a picture that is missing is asked for again on the next refresh', async () => {
  let calls = 0
  const host = mockHost({
    requests: {
      'captain.snapshot': () => withPicture('missing-bot:1'),
      'captain.avatar': () => {
        calls++
        return { dataUrl: null, reason: 'missing' }
      }
    }
  })
  const view = await mount(panel, { host })
  await view.post('captain.changed', { waiting: 1 })
  assert.equal(calls, 2, 'a missing picture must not be stored as final')
  await view.unmount()
})

test('a picture whose file is missing shows a notice that it will be tried again', async () => {
  const host = mockHost({
    requests: {
      'captain.snapshot': () => withPicture('gone-bot:1'),
      'captain.avatar': () => ({ dataUrl: null, reason: 'missing' })
    }
  })
  const view = await mount(panel, { host })
  assert.ok(view.find({ text: '頭像檔案找不到，稍後會再試' }), 'a missing picture must be visible on the panel')
  await view.unmount()
})

test('a picture that cannot be read for a moment shows a notice that it will be tried again', async () => {
  const host = mockHost({
    requests: {
      'captain.snapshot': () => withPicture('flaky-bot:1'),
      'captain.avatar': () => ({ dataUrl: null, reason: 'unavailable' })
    }
  })
  const view = await mount(panel, { host })
  assert.ok(view.find({ text: '頭像暫時讀不到，稍後會再試' }), 'a temporary failure must be visible on the panel')
  await view.unmount()
})

test('the heartbeat timer sends one heartbeat a minute while mounted, and stops on unmount', async () => {
  const realSetInterval = globalThis.setInterval
  const realClearInterval = globalThis.clearInterval
  const minuteTimers: { fn: () => void; id: object }[] = []
  const cleared: unknown[] = []
  globalThis.setInterval = ((fn: () => void, ms: number) => {
    if (ms === 60_000) {
      const id = {}
      minuteTimers.push({ fn, id })
      return id as unknown as ReturnType<typeof setInterval>
    }
    return realSetInterval(fn, ms)
  }) as typeof setInterval
  globalThis.clearInterval = ((id: unknown) => {
    if (minuteTimers.some((t) => t.id === id)) cleared.push(id)
    else realClearInterval(id as ReturnType<typeof setInterval>)
  }) as typeof clearInterval
  try {
    let heartbeats = 0
    const host = mockHost({
      requests: {
        'captain.snapshot': () => fixtureSnapshot(0),
        'captain.heartbeat': () => {
          heartbeats++
          return { ok: true }
        }
      }
    })
    const view = await mount(panel, { host })
    assert.equal(minuteTimers.length, 1, 'the panel starts one minute timer')
    for (let minute = 0; minute < 6; minute++) minuteTimers[0].fn()
    await view.settled()
    assert.equal(heartbeats, 6, 'one heartbeat per minute for six minutes')
    await view.unmount()
    assert.equal(cleared.length, 1, 'unmount clears the timer')
    assert.equal(cleared[0], minuteTimers[0].id)
  } finally {
    globalThis.setInterval = realSetInterval
    globalThis.clearInterval = realClearInterval
  }
})
