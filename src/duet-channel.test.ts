import { assert, test } from 'orca/testing'
import { bossOnlySettings, channelCommand, cleanArg, createDuetChannel, readDuetState, type DuetHost } from './duet-channel'
import { duetText } from './status-label'

test('Duet 通道指令只留安全字元，--settings 可省略', () => {
  assert.equal(cleanArg('a"b`c$d\\e'), 'abcde')
  assert.equal(
    channelCommand('Boss $x', 'C:\\T\\s.json'),
    'claude remote-control --name "Boss x" --spawn same-dir --settings "C:\\T\\s.json"'
  )
  assert.equal(channelCommand('', null), 'claude remote-control --name "Orca Boss Channel" --spawn same-dir')
})

test('Duet 權限只准寄信給老闆 Bot，且拒絕寫檔', () => {
  const s = bossOnlySettings('00-老闆')
  assert.equal(s.permissions.defaultMode, 'dontAsk')
  assert.ok(s.permissions.allow.includes('Bash(orca orchestration send --to bot:00-老闆 :*)'))
  assert.ok(s.permissions.deny.includes('Write'))
  assert.ok(!bossOnlySettings('').permissions.allow.some((rule) => rule.includes('orchestration send')))
})

test('Duet 燈號依終端機輸出判斷', () => {
  assert.equal(readDuetState(['Trust C:/x? [y/N]']), 'trust')
  assert.equal(readDuetState(['Enable Remote Control? (y/n)']), 'consent')
  assert.equal(readDuetState(['https://claude.ai/code/session_1']), 'ready')
  assert.equal(readDuetState(["claude : The term 'claude' is not recognized"]), 'missing')
  assert.equal(readDuetState(['']), 'starting')
})

test('Duet 文字 11 種語言都有，未知代碼回到啟動失敗', () => {
  for (const locale of ['en','zh','zh-Hant','ko','ja','es','fr','pt','ru','tr','de']) {
    const codes = ['title','trust','consent','spawn','missing','old','noWorkspace','workspaceMissing','workspaceAmbiguous','openFailed']
    assert.equal(new Set(codes.map((code) => duetText(locale, code))).size, codes.length)
    assert.equal(duetText(locale, 'nope'), duetText(locale, 'openFailed'))
  }
})

test('Duet 通道開啟、已開時切到終端機、終端機不見時燈熄滅', async () => {
  const store = new Map<string, unknown>()
  const calls: string[] = []
  let gone = false
  const host: DuetHost = {
    call: async (method) => {
      calls.push(method)
      if (method === 'settings.get') return { settings: { duetWorkspace: 'duet' } }
      if (method === 'workspace.list') return { workspaces: [{ id: 'w1', name: 'duet' }] }
      if (method === 'terminal.create') return { terminalId: 't1' }
      if (method === 'terminal.read') {
        if (gone) throw new Error('gone')
        return { lines: ['https://claude.ai/code/session_1'] }
      }
      return {}
    },
    storageGet: async (key) => store.get(key) ?? null,
    storageSet: async (key, value) => void store.set(key, value),
    storageDelete: async (key) => void store.delete(key),
    post: () => undefined,
    log: () => undefined,
    text: (code) => code,
    writeSettings: () => 'settings.json',
    wait: async () => undefined
  }
  const duet = createDuetChannel(host)
  assert.equal((await duet.open('Boss')).message, 'duetStarting')
  assert.equal((await duet.open()).message, 'duetShown')
  assert.equal(calls.filter((m) => m === 'terminal.create').length, 1)
  gone = true
  assert.equal(await duet.refresh(), 'off')
})
