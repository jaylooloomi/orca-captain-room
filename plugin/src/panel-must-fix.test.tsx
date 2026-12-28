// Review fixes for the panel: a failed snapshot is shown and retried with backoff; the heartbeat carries the
// snapshot version (a different one means a fresh read) and re-asks for missing pictures; a picture notice
// clears when its key leaves the snapshot. Timers are captured, not waited for.
import { assert, mockHost, mount, test } from 'orca/testing'
import * as panel from './panel'
import { fixtureSnapshot } from './fixture'
import type { Snapshot } from './model'

type Captured = { fn: () => void; ms: number; id: object }

/** Captures the panel's one-minute heartbeat timer and its retry timeouts; real timers still run. */
function captureTimers() {
  const realSetInterval = globalThis.setInterval
  const realSetTimeout = globalThis.setTimeout
  const realClearInterval = globalThis.clearInterval
  const realClearTimeout = globalThis.clearTimeout
  const minutes: Captured[] = []
  const retries: Captured[] = []
  const cleared: unknown[] = []
  globalThis.setInterval = ((fn: () => void, ms: number) => {
    if (ms === 60_000) {
      const id = {}
      minutes.push({ fn, ms, id })
      return id as unknown as ReturnType<typeof setInterval>
    }
    return realSetInterval(fn, ms)
  }) as typeof setInterval
  globalThis.setTimeout = ((fn: () => void, ms: number) => {
    if (ms >= 5_000 && ms <= 60_000) {
      const id = {}
      retries.push({ fn, ms, id })
      return id as unknown as ReturnType<typeof setTimeout>
    }
    return realSetTimeout(fn, ms)
  }) as typeof setTimeout
  globalThis.clearInterval = ((id: unknown) => {
    if (minutes.some((t) => t.id === id)) cleared.push(id)
    else realClearInterval(id as ReturnType<typeof setInterval>)
  }) as typeof clearInterval
  globalThis.clearTimeout = ((id: unknown) => {
    if (retries.some((t) => t.id === id)) cleared.push(id)
    else realClearTimeout(id as ReturnType<typeof setTimeout>)
  }) as typeof clearTimeout
  return {
    minutes,
    retries,
    cleared,
    restore() {
      globalThis.setInterval = realSetInterval
      globalThis.setTimeout = realSetTimeout
      globalThis.clearInterval = realClearInterval
      globalThis.clearTimeout = realClearTimeout
    }
  }
}

function withPicture(key: string): Snapshot {
  const snap = fixtureSnapshot(1)
  for (const g of snap.groups) for (const m of g.members) if (m.id === 'b-alpha') m.avatarKey = key
  return snap
}

test('a snapshot that fails at first says so on the panel, and retries after 5 seconds until it works', async () => {
  const timers = captureTimers()
  try {
    let calls = 0
    const host = mockHost({
      requests: {
        'captain.snapshot': () => {
          calls++
          if (calls === 1) throw new Error('boom')
          return fixtureSnapshot(1)
        }
      }
    })
    const view = await mount(panel, { host })
    assert.ok(view.find({ text: '讀取失敗：boom（5 秒後再試）' }), 'the error must be visible while there is no data')
    assert.equal(view.find({ text: '讀取中…' }), null, 'the panel must not stay on loading')
    const retry = timers.retries.find((r) => r.ms === 5_000)
    assert.ok(retry, 'a retry is scheduled after five seconds')
    retry.fn()
    await view.settled()
    assert.equal(calls, 2, 'the retry asks the worker again')
    assert.equal(view.find({ text: '讀取失敗：boom（5 秒後再試）' }), null, 'a successful read clears the error')
    assert.equal(view.find({ text: '讀取中…' }), null)
    await view.unmount()
  } finally {
    timers.restore()
  }
})

test('repeated failures back off 5, 10, 20, 40, then 60 seconds, and unmount clears the pending retry', async () => {
  const timers = captureTimers()
  try {
    const host = mockHost({
      requests: {
        'captain.snapshot': () => {
          throw new Error('still down')
        }
      }
    })
    const view = await mount(panel, { host })
    for (let i = 0; i < 5; i++) {
      const pending = timers.retries[timers.retries.length - 1]
      assert.ok(pending, `retry ${i + 1} is scheduled`)
      pending.fn()
      await view.settled()
    }
    const delays = timers.retries.map((r) => r.ms / 1000)
    assert.deepEqual(delays.slice(0, 6), [5, 10, 20, 40, 60, 60], 'the delays grow, then stop at 60 seconds')
    await view.unmount()
    assert.ok(timers.cleared.includes(timers.retries[timers.retries.length - 1].id), 'unmount clears the pending retry')
  } finally {
    timers.restore()
  }
})

test('a heartbeat that reports a newer snapshot version makes the panel read the snapshot again', async () => {
  const timers = captureTimers()
  try {
    let snapshotCalls = 0
    const host = mockHost({
      requests: {
        'captain.snapshot': () => {
          snapshotCalls++
          return { ...fixtureSnapshot(1), version: 1 }
        },
        'captain.heartbeat': () => ({ ok: true, version: 2 })
      }
    })
    const view = await mount(panel, { host })
    assert.equal(snapshotCalls, 1)
    timers.minutes[0].fn()
    await view.settled()
    assert.equal(snapshotCalls, 2, 'a missed change notification is recovered by the heartbeat')
    await view.unmount()
  } finally {
    timers.restore()
  }
})

test('a heartbeat with the same version reads nothing new', async () => {
  const timers = captureTimers()
  try {
    let snapshotCalls = 0
    const host = mockHost({
      requests: {
        'captain.snapshot': () => {
          snapshotCalls++
          return { ...fixtureSnapshot(1), version: 1 }
        },
        'captain.heartbeat': () => ({ ok: true, version: 1 })
      }
    })
    const view = await mount(panel, { host })
    timers.minutes[0].fn()
    await view.settled()
    assert.equal(snapshotCalls, 1, 'an unchanged version costs nothing')
    await view.unmount()
  } finally {
    timers.restore()
  }
})

test('a heartbeat asks again for a missing picture, without a new snapshot', async () => {
  const timers = captureTimers()
  try {
    let avatarCalls = 0
    const host = mockHost({
      requests: {
        'captain.snapshot': () => withPicture('missing-bot:1'),
        'captain.avatar': () => {
          avatarCalls++
          return { dataUrl: null, reason: 'missing' }
        },
        'captain.heartbeat': () => ({ ok: true })
      }
    })
    const view = await mount(panel, { host })
    assert.equal(avatarCalls, 1)
    timers.minutes[0].fn()
    await view.settled()
    assert.equal(avatarCalls, 2, 'the heartbeat is a reason to ask again; the worker still answers from its backoff')
    await view.unmount()
  } finally {
    timers.restore()
  }
})

test('a picture notice clears when its avatar key leaves the snapshot', async () => {
  const timers = captureTimers()
  try {
    let current: Snapshot & { version: number } = { ...withPicture('flaky-bot:1'), version: 1 }
    const host = mockHost({
      requests: {
        'captain.snapshot': () => current,
        'captain.avatar': () => ({ dataUrl: null, reason: 'unavailable' }),
        'captain.heartbeat': () => ({ ok: true, version: current.version })
      }
    })
    const view = await mount(panel, { host })
    assert.ok(view.find({ text: '頭像暫時讀不到，稍後會再試' }))
    // The bot's picture key is gone from the new snapshot (no member has a key any more).
    const without = fixtureSnapshot(1)
    for (const g of without.groups) for (const m of g.members) m.avatarKey = null
    current = { ...without, version: 2 }
    timers.minutes[0].fn()
    await view.settled()
    assert.equal(view.find({ text: '頭像暫時讀不到，稍後會再試' }), null, 'a notice for a key that is gone must clear')
    await view.unmount()
  } finally {
    timers.restore()
  }
})
