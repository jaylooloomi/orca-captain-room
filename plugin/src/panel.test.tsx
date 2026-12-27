// Panel test over mocked worker answers: no `orca` process is started.
import { assert, mockHost, mount, test } from 'orca/testing'
import * as panel from './panel'
import { fixtureSnapshot } from './fixture'

test('draws groups and members, sends a bot click, and asks for a picture by its own request', async () => {
  const opened: unknown[] = []
  const pictures: unknown[] = []
  const host = mockHost({
    requests: {
      'captain.snapshot': () => fixtureSnapshot(1),
      'captain.avatar': (input: unknown) => {
        pictures.push(input)
        return { dataUrl: 'data:image/png;base64,AAAA' }
      },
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
  assert.deepEqual(pictures, [{ botId: 'b-alpha' }])

  await view.press({ text: 'bot-alpha' })
  assert.deepEqual(opened[0], { kind: 'bot', botName: 'bot-alpha' })
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('the red count is hidden when nothing needs a reply', async () => {
  const host = mockHost({ requests: { 'captain.snapshot': () => fixtureSnapshot(0) } })
  const view = await mount(panel, { host })
  assert.equal(view.find({ text: '0' }), null)
  assert.deepEqual(view.errors, [])
  await view.unmount()
})
