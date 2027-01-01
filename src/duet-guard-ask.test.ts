// The ask title prefix and the ask timeout message (report items: [Duet] title, "not sure it was sent").
import { assert, test } from 'orca/testing'
import { spawnSync } from 'node:child_process'
import { rmSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ambiguousBots } from './duet-channel'
import { SUBJECT_MAX, TITLE_PREFIX, wrapperSource } from './duet-guard'

const folders:string[]=[]
function tempFolder(prefix:string){
  const dir=mkdtempSync(prefix)
  folders.push(dir)
  return dir
}
;(process as typeof process & {once(name:string,fn:()=>void):void}).once('exit',()=>{
  for(const dir of folders) rmSync(dir,{recursive:true,force:true})
})

const BOSS = '00-老闆'

function scriptFile(name: string, text: string): string {
  const dir = tempFolder(join(tmpdir(), 'duet-ask-test-'))
  const path = join(dir, name)
  writeFileSync(path, text)
  return path
}

/** Runs the wrapper with a fake orca that records its argv to ARGV_OUT. `argv` is empty when orca was never called. */
function recorded(args: string[]) {
  const out = join(tempFolder(join(tmpdir(), 'duet-title-')), 'argv.json')
  const fake = scriptFile('fake-orca.js', `if(process.argv[2]==='bot'){console.log(JSON.stringify({ok:true,result:{bots:[{id:'alpha',name:${JSON.stringify(BOSS)}}]}}));process.exit(0)};require('fs').writeFileSync(process.env.ARGV_OUT, JSON.stringify(process.argv.slice(2))); process.stdout.write('{"ok":true,"result":{}}')`)
  const wrapper = scriptFile('duet-orca.js', wrapperSource(BOSS, { recipients:[{id:'alpha',name:BOSS}], orca: process.execPath, pre: [fake] }))
  const result = spawnSync(process.execPath, [wrapper, ...args], { encoding: 'utf8', env: { ...process.env, ARGV_OUT: out } })
  const argv: string[] = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : []
  return { result, argv }
}

test('Duet ask 的標題前面固定加 [Duet]，連前綴一起不超過 200 字', () => {
  assert.equal(TITLE_PREFIX, '[Duet] ')
  assert.equal(SUBJECT_MAX, 200)
  const max = SUBJECT_MAX - TITLE_PREFIX.length
  const ok = recorded(['ask', 'x'.repeat(max), 'body'])
  assert.equal(ok.result.status, 0, ok.result.stderr)
  const subject = ok.argv[ok.argv.indexOf('--subject') + 1]
  assert.equal(subject, TITLE_PREFIX + 'x'.repeat(max))
  assert.equal(subject.length, SUBJECT_MAX)
  const long = recorded(['ask', 'x'.repeat(max + 1), 'body'])
  assert.equal(long.result.status, 2)
  assert.deepEqual(long.argv, [], 'orca is not called for a title that is too long')
})

test('Duet ask 逾時：只說不確定是否已寄出、先不要重寄，不說確定失敗，也不外露 orca 的輸出', () => {
  const secret = 'C:/Users/example/private/ID-SLOW'
  const slow = scriptFile('fake-orca.js', `if(process.argv[2]==='bot'){console.log(JSON.stringify({ok:true,result:{bots:[{id:'alpha',name:${JSON.stringify(BOSS)}}]}}));process.exit(0)};process.stdout.write(${JSON.stringify(secret)}); setTimeout(() => undefined, 5000)`)
  const wrapper = scriptFile('duet-orca.js', wrapperSource(BOSS, { recipients:[{id:'alpha',name:BOSS}], orca: process.execPath, pre: [slow], timeoutMs: 300 }))
  const out = spawnSync(process.execPath, [wrapper, 'ask', 'Hi', 'Hello'], { encoding: 'utf8', env: { ...process.env, ORCA_TERMINAL_HANDLE: 'terminal:example' } })
  assert.equal(out.status, 2)
  assert.equal(out.stderr, 'duet-orca: 不確定是否已寄出，先不要重寄\n')
  assert.equal(out.stdout, '')
  assert.equal(out.stderr.includes('the question was not sent'), false)
  assert.equal(out.stderr.includes('private'), false)
  const check = spawnSync(process.execPath, [wrapper, 'check'], { encoding: 'utf8', env: { ...process.env, ORCA_TERMINAL_HANDLE: 'terminal:example' } })
  assert.ok(check.stdout.includes('Check Orca') && !check.stdout.includes('private'))
})

test('設定與開通道前判斷的衝突名稱，和包裝程式拒絕寄出的完全一致', () => {
  const rosters = [
    ['Ada', 'Grace'], ['Ada', 'ada'], ['Ada', 'A da'], ['Ada', '\uff21da'], ['Ada', 'Ada'],
    ['Ada', 'ID0'], ['id0', 'Grace'], ['Ada', 'Adam'], ['Ada', 'Grace', 'GRACE']
  ].map(names => names.map((name, i) => ({ id: 'id' + i, name })))
  for (const roster of rosters) {
    const list = scriptFile('fake-orca.js', `console.log(JSON.stringify({ok:true,result:process.argv[2]==='bot'?{bots:${JSON.stringify(roster)}}:{messageId:'msg_1'}}))`)
    const wrapper = scriptFile('duet-orca.js', wrapperSource(roster[0].name, { recipients: roster, orca: process.execPath, pre: [list] }))
    const refused = roster.filter((_, i) => {
      const out = spawnSync(process.execPath, [wrapper, 'ask', 'bot' + i, 'Hi', 'Hello'], { encoding: 'utf8', env: { ...process.env, ORCA_TERMINAL_HANDLE: 'terminal:example' } })
      if (out.status !== 0) assert.ok(out.stderr.includes('Ambiguous bot name.'), out.stderr)
      return out.status !== 0
    })
    assert.deepEqual(ambiguousBots(roster), refused.map(b => b.id), JSON.stringify(roster))
  }
})
