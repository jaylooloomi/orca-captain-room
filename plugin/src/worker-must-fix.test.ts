import { strictJson } from './strict-json.js'
// Worker dispose: a pending agent-event timer must be cleared when the worker is disposed. Fake I/O and a
// fake orca; the timers are captured, so no real 60-second wait happens and no `orca` process starts.
import { assert, test } from 'orca/testing'
import type { OrcaWorkerApi } from 'orca/worker'
import { activate, type WorkerIo } from './worker'
import type { Envelope } from './parse'

const ok = (result: unknown): Envelope => ({ ok: true, result })

test('dispose clears a pending agent-event timer', async () => {
  const realSetTimeout = globalThis.setTimeout
  const realClearTimeout = globalThis.clearTimeout
  const scheduled: { id: object; ms: number }[] = []
  const cleared: unknown[] = []
  globalThis.setTimeout = ((_fn: () => void, ms: number) => {
    const id = {}
    scheduled.push({ id, ms })
    return id as unknown as ReturnType<typeof setTimeout>
  }) as typeof setTimeout
  globalThis.clearTimeout = ((id: unknown) => {
    cleared.push(id)
  }) as typeof clearTimeout
  try {
    const handlers = new Map<string, (arg?: unknown) => unknown>()
    const eventHandlers = new Map<string, () => void>()
    const orca = {
      panels: { handle: (name: string, fn: (arg?: unknown) => unknown) => handlers.set(name, async (arg) => strictJson(await fn(arg))), post: (_name: string, payload: unknown) => strictJson(payload) },
      events: { on: (name: string, fn: () => void) => eventHandlers.set(name, fn) },
      host: { call: async () => ({}) },
      storage: { get: async () => null, set: async (_key: string, value: unknown) => strictJson(value) },
      commands: { register: () => undefined },
      log: () => undefined
    }
    const io: WorkerIo = {
      cli: async () => ok({ bots: [], agents: [] }),
      readGroups: async () => ({ ok: true, rows: [], driver: 'node:sqlite' }),
      scanFolders: () => ({ ok: true, folders: [] }),
      readAvatar: () => ({ ok: false, reason: 'missing' })
    }
    const dispose = activate(orca as unknown as OrcaWorkerApi, io, 0)
    // Opening the panel marks it open; an agent event then arms the event timer.
    await (handlers.get('captain.snapshot') as () => Promise<unknown>)()
    eventHandlers.get('agent.status.changed')?.()
    const eventTimer = scheduled.find((s) => s.ms >= 5_000)
    assert.ok(eventTimer, 'an agent event schedules a timer')
    dispose()
    assert.ok(cleared.includes(eventTimer.id), 'dispose clears the pending event timer')
  } finally {
    globalThis.setTimeout = realSetTimeout
    globalThis.clearTimeout = realClearTimeout
  }
})
