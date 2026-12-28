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

/** The fixture with bot-alpha's picture under a key unique to one test (the panel keeps state across tests). */
function withPicture(key: string) {
  const snap = fixtureSnapshot(1)
  for (const g of snap.groups) for (const m of g.members) if (m.id === 'b-alpha') m.avatarKey = key
  return snap
}

test('a picture that is unavailable for a moment is asked for again, and shown once it works', async () => {
  let calls = 0
  const host = mockHost({
    requests: {
      'captain.snapshot': () => withPicture('retry-bot:1'),
      'captain.avatar': () => {
        calls++
        return calls === 1 ? { dataUrl: null, reason: 'unavailable' } : { dataUrl: 'data:image/png;base64,CCCC' }
      }
    }
  })
  const view = await mount(panel, { host })
  assert.equal(JSON.stringify(view.tree()).includes('"name":"Image"'), false, 'no picture after the unavailable answer')
  await view.post('captain.changed', { waiting: 1 })
  assert.equal(calls, 2, 'the unavailable answer must not be stored as "no picture"')
  // The test renderer does not draw Image's src; an Image node in place of the placeholder shows a picture was chosen.
  assert.equal(JSON.stringify(view.tree()).includes('"name":"Image"'), true)
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('a bot that sits in two groups gets one picture request', async () => {
  const pictures: unknown[] = []
  const snap = withPicture('dedupe-bot:1')
  snap.groups.push({ ...snap.groups[0], id: 'g-second', name: '第二組' })
  const host = mockHost({
    requests: {
      'captain.snapshot': () => snap,
      'captain.avatar': (input: unknown) => {
        pictures.push(input)
        return { dataUrl: 'data:image/png;base64,DDDD' }
      }
    }
  })
  const view = await mount(panel, { host })
  assert.equal(pictures.length, 1, 'one request for the bot, however many groups show it')
  assert.equal(JSON.stringify(view.tree()).includes('"name":"Image"'), true)
  await view.unmount()
})

test('an oversized picture says the file is too big, with the real limit', async () => {
  const host = mockHost({
    requests: {
      'captain.snapshot': () => withPicture('big-bot:1'),
      'captain.avatar': () => ({ dataUrl: null, reason: 'too-large' })
    }
  })
  const view = await mount(panel, { host })
  assert.ok(view.find({ text: '有一張頭像檔案太大（上限約 760 KB），無法顯示' }))
  await view.unmount()
})

test('the red count is hidden when nothing needs a reply', async () => {
  const host = mockHost({ requests: { 'captain.snapshot': () => fixtureSnapshot(0) } })
  const view = await mount(panel, { host })
  assert.equal(view.find({ text: '0' }), null)
  assert.deepEqual(view.errors, [])
  await view.unmount()
})
