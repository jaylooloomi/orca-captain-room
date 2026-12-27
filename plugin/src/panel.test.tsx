// Panel test over mocked worker answers: no `orca` process is started.
import { assert, mockHost, mount, test } from 'orca/testing'
import * as panel from './panel'
import { fixtureSnapshot } from './fixture'

test('draws groups, members, the mail badge, and sends a bot click to the worker', async () => {
  const opened: unknown[] = []
  const host = mockHost({
    requests: {
      'captain.snapshot': () => fixtureSnapshot(),
      'captain.open': (target: unknown) => {
        opened.push(target)
        return { ok: true, message: '已打開 Bot 對話' }
      }
    }
  })
  const view = await mount(panel, { host })
  assert.ok(view.find({ text: 'Demo Group' }))
  assert.ok(view.find({ text: 'bot-alpha' }))
  assert.ok(view.find({ text: '等我回覆' }))

  await view.press({ text: 'bot-alpha' })
  assert.deepEqual(opened[0], { kind: 'bot', botName: 'bot-alpha' })
  assert.deepEqual(view.errors, [])
  await view.unmount()
})
