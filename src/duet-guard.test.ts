import { assert, test } from 'orca/testing'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { guardSettings, hookSource, validBoss, wrapperSource } from './duet-guard'

const BOSS = '00-老闆'

/** Writes a generated script into a fresh folder and returns its path (tests run the same bytes as production). */
function scriptFile(name: string, text: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'duet-guard-test-'))
  const path = join(dir, name)
  writeFileSync(path, text)
  return path
}

function runHook(hook: string, mode: 'pre' | 'session', input: string) {
  return spawnSync(process.execPath, [hook, mode], { input, encoding: 'utf8', timeout: 20000 })
}

test('Duet 老闆名稱原樣接受一般可見字元，只拒絕空值、控制字元、換行與過長', () => {
  const names = ['Boss Bot', '老闆 (Boss)', '老闆', '🚀 Captain 🚀', 'say "hi"', "it's", 'cost $5', 'a\\b', '-leading', '00-老闆', 'x'.repeat(128)]
  for (const name of names) assert.equal(validBoss(name), name, name)
  for (const bad of ['', '   ', 'a\nb', 'a\rb', 'a\tb', 'a\u0000b', 'a\u2028b', 'x'.repeat(129), undefined, 42]) {
    assert.equal(validBoss(bad as unknown), '', String(bad))
  }
})

test('Duet 老闆名稱原樣進入包裝程式，寫進設定與腳本後不會變成程式碼', () => {
  const tricky = 'Boss "x" $(touch PWNED) `id` \\ 老闆 (Boss) 🚀 \'q\' ; && | > <'
  const fake = scriptFile('fake-orca.js', "process.stdout.write(JSON.stringify(process.argv.slice(2)));")
  const wrapper = scriptFile('duet-orca.js', wrapperSource(tricky, { orca: process.execPath, pre: [fake] }))
  const out = spawnSync(process.execPath, [wrapper, 'ask', 'Hi', 'Hello'], { encoding: 'utf8' })
  assert.equal(out.status, 0, out.stderr)
  const argv = JSON.parse(out.stdout) as string[]
  assert.equal(argv[argv.indexOf('--to') + 1], 'bot:' + tricky)
  assert.equal(argv[argv.indexOf('--type') + 1], 'question')
  // The generated scripts parse, and the name never ran: no marker file is written in the test folder.
  const hook = scriptFile('duet-guard.js', hookSource(tricky, 'C:/T/duet-x/duet-orca.js'))
  assert.equal(spawnSync(process.execPath, ['--check', hook], { encoding: 'utf8' }).status, 0)
  assert.equal(spawnSync(process.execPath, ['--check', wrapper], { encoding: 'utf8' }).status, 0)
  assert.equal(guardSettings('C:/T/duet-x', tricky).json.includes('PWNED'), false)
  assert.equal(existsSync(join(process.cwd(), 'PWNED')), false)
})

test('Duet 權限只允許包裝程式，拒絕讀寫、MCP、代理人與直接的 orca 指令', () => {
  const dir = 'C:/T/duet-x'
  const g = guardSettings(dir, BOSS)
  const s = JSON.parse(g.json)
  assert.equal(s.permissions.defaultMode, 'dontAsk')
  assert.equal(s.disableAllHooks, false)
  assert.equal(s.disableBypassPermissionsMode, 'disable')
  assert.equal(s.disableAutoMode, 'disable')
  for (const rule of s.permissions.allow) assert.ok(rule.startsWith('Bash(node "' + g.wrapper + '" '), rule)
  for (const tool of ['Read', 'Glob', 'Grep', 'Edit', 'Write', 'PowerShell', 'Agent', 'Task', 'mcp__*', 'Bash(orca:*)', 'Bash(cat:*)', 'Bash(node -e:*)']) {
    assert.ok(s.permissions.deny.includes(tool), tool)
  }
  assert.ok(s.hooks.PreToolUse[0].hooks[0].command.endsWith(' pre || exit 2'))
  assert.ok(s.hooks.SessionStart[0].hooks[0].command.endsWith(' session || exit 2'))
})

test('Duet hook：只放行格式完全正確的包裝程式指令，其他一律以 2 拒絕', () => {
  const wrapper = 'C:/T/duet-x/duet-orca.js'
  const hook = scriptFile('duet-guard.js', hookSource(BOSS, wrapper))
  const bash = (command: string) => JSON.stringify({ tool_name: 'Bash', tool_input: { command } })
  const W = 'node "' + wrapper + '"'
  const allowed = [
    W + ' ask "Hi" "Hello boss"',
    W + ' ask "標題" "內容（含括號也可以）"',
    W + ' status',
    W + ' bot-list',
    W + ' worktree-ps',
    W + ' check',
    W + ' check --timeout-ms 5000'
  ]
  for (const command of allowed) assert.equal(runHook(hook, 'pre', bash(command)).status, 0, command)
  const denied = [
    W + ' ask "Hi" --body-file C:/x',
    W + ' ask "-x" "y"',
    W + ' ask "Hi" "@C:/x"',
    W + ' ask "Hi"',
    W + ' ask "Hi" "a" "b"',
    W + ' ask "Hi" "$(cat C:/x)"',
    W + ' ask "Hi" "`x`"',
    W + ' ask "Hi" "cost $5"',
    W + ' ask "Hi" "y"; echo leaked',
    W + ' ask "Hi" "y" > C:/x',
    W + ' ask "Hi" "y" | cat',
    W + ' ask "Hi" "y" && orca status',
    W + ' ask "Hi" "y"\norca status',
    W + ' status --environment prod',
    W + ' check --ack abc',
    W + ' check --timeout-ms abc',
    W + ' send',
    'node C:/T/other.js status',
    'node -e "console.log(1)"',
    'cat C:/x/fake-secret.txt',
    'orca orchestration send --to bot:' + BOSS + ' --type question --subject x --body y',
    '',
    'echo \\"x\\"'
  ]
  for (const command of denied) assert.equal(runHook(hook, 'pre', bash(command)).status, 2, command)
  for (const tool of ['Read', 'Glob', 'Grep', 'Write', 'Agent', 'PowerShell', 'mcp__x__y']) {
    assert.equal(runHook(hook, 'pre', JSON.stringify({ tool_name: tool, tool_input: { command: W + ' status' } })).status, 2, tool)
  }
  assert.equal(runHook(hook, 'pre', 'not json').status, 2)
  assert.equal(runHook(hook, 'pre', '').status, 2)
  assert.equal(runHook(hook, 'nope', bash(W + ' status')).status, 2)
})

test('Duet hook 的 session 模式把包裝程式路徑告訴通道裡的 Claude，並寫明範例', () => {
  const wrapper = 'C:/T/duet-x/duet-orca.js'
  const hook = scriptFile('duet-guard.js', hookSource(BOSS, wrapper))
  const out = runHook(hook, 'session', '')
  assert.equal(out.status, 0)
  const context = JSON.parse(out.stdout).hookSpecificOutput.additionalContext as string
  assert.ok(context.includes('node "' + wrapper + '" ask "<title>" "<body>"'))
  assert.ok(context.includes('Run nothing else'))
})

test('Duet 包裝程式固定老闆與 --type question、--environment local，並清掉連線環境變數', () => {
  const fake = scriptFile('fake-orca.js', "process.stdout.write(JSON.stringify({ argv: process.argv.slice(2), env: process.env.ORCA_ENVIRONMENT || null, pairing: process.env.ORCA_PAIRING_CODE || null }));")
  const wrapper = scriptFile('duet-orca.js', wrapperSource(BOSS, { orca: process.execPath, pre: [fake] }))
  const run = (args: string[]) =>
    spawnSync(process.execPath, [wrapper, ...args], {
      encoding: 'utf8',
      env: { ...process.env, ORCA_ENVIRONMENT: 'prod', ORCA_PAIRING_CODE: 'orca://pair?x' }
    })
  const ok = run(['ask', '標題', '內容'])
  assert.equal(ok.status, 0)
  const got = JSON.parse(ok.stdout)
  assert.deepEqual(got.argv, ['orchestration', 'send', '--to', 'bot:' + BOSS, '--type', 'question', '--subject', '標題', '--body', '內容', '--environment', 'local'])
  assert.equal(got.env, null)
  assert.equal(got.pairing, null)
  assert.equal(run(['status']).status, 0)
  assert.equal(run(['bot-list']).status, 0)
  assert.equal(run(['worktree-ps']).status, 0)
  assert.equal(run(['check', '--timeout-ms', '5000']).status, 0)
})

test('Duet 包裝程式自己也拒絕壞參數，且不呼叫 orca', () => {
  const marker = join(mkdtempSync(join(tmpdir(), 'duet-guard-mark-')), 'called.txt')
  const fake = scriptFile('fake-orca.js', `require('fs').writeFileSync(${JSON.stringify(marker)}, 'x');`)
  const wrapper = scriptFile('duet-orca.js', wrapperSource(BOSS, { orca: process.execPath, pre: [fake] }))
  const bad: string[][] = [
    ['ask', '--body-file', 'C:/x'],
    ['ask', 'Hi'],
    ['ask', 'Hi', '@C:/x'],
    ['ask', '-x', 'y'],
    ['ask', 'x'.repeat(201), 'y'],
    ['status', '--environment', 'prod'],
    ['bot-list', '--environment', 'prod'],
    ['check', '--ack', 'x'],
    ['check', '--timeout-ms', '999999999'],
    ['send', 'x'],
    []
  ]
  for (const args of bad) {
    assert.equal(spawnSync(process.execPath, [wrapper, ...args], { encoding: 'utf8' }).status, 2, args.join(' '))
  }
  assert.equal(spawnSync(process.execPath, [wrapper, 'status'], { encoding: 'utf8' }).status, 0)
  // The fake orca wrote its marker only for the one valid call above.
  assert.ok(existsSync(marker))
})

test('Duet 包裝程式與 hook 腳本的檔案可以被 node 解析', () => {
  const dir = mkdtempSync(join(tmpdir(), 'duet-guard-syntax-'))
  mkdirSync(dir, { recursive: true })
  for (const text of [wrapperSource(BOSS), hookSource(BOSS, 'C:/T/duet-orca.js')]) {
    const path = join(dir, 'x-' + Math.random().toString(36).slice(2) + '.js')
    writeFileSync(path, text)
    assert.equal(spawnSync(process.execPath, ['--check', path], { encoding: 'utf8' }).status, 0)
  }
})
