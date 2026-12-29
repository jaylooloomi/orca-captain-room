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
  assert.equal(run(['check', '--timeout-ms', '5000']).status, 0)
})

test('Duet 包裝程式自己也拒絕壞參數，且不呼叫 orca', () => {
  const marker = join(mkdtempSync(join(tmpdir(), 'duet-guard-mark-')), 'called.txt')
  const fake = scriptFile('fake-orca.js', `require('fs').writeFileSync(${JSON.stringify(marker)}, 'x'); process.stdout.write(JSON.stringify({ ok: true, result: {} }));`)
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

/** Runs the wrapper with a fake orca that prints the file FAKE_ANSWER points to, exactly as given. */
function runView(args: string[], body: string) {
  const dir = mkdtempSync(join(tmpdir(), 'duet-view-'))
  const data = join(dir, 'answer.txt')
  writeFileSync(data, body)
  const fake = scriptFile('fake-orca.js', "process.stdout.write(require('fs').readFileSync(process.env.FAKE_ANSWER));")
  const wrapper = scriptFile('duet-orca.js', wrapperSource(BOSS, { orca: process.execPath, pre: [fake] }))
  return spawnSync(process.execPath, [wrapper, ...args], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, FAKE_ANSWER: data }
  })
}

const answer = (result: unknown) => JSON.stringify({ id: 'answer-id-1', ok: true, result, _meta: { v: 1 } })

test('Duet worktree-ps 只輸出允許清單欄位：對話片段、路徑、id、handle、終端機內容與 pid 都不出現', () => {
  const secrets = ['SECRET-ASKED', 'SECRET-SAID', 'C:/Users/example/private', 'wt-id-123', 'term_abc123', 'handle-xyz', 'PID-4242', 'TERMINAL-OUTPUT-LINE', 'XYZ-UNKNOWN']
  const body = answer({
    worktrees: [
      {
        worktreeId: 'wt-id-123',
        displayName: '工作區 A',
        repo: '示範專案',
        branch: 'feat/x',
        path: 'C:/Users/example/private',
        isArchived: false,
        bot: '00-老闆',
        lastAsked: 'SECRET-ASKED',
        lastSaid: 'SECRET-SAID',
        XYZ_UNKNOWN: 'XYZ-UNKNOWN',
        agents: [{ agent: 'claude', kind: 'terminal', state: 'working', updatedAt: Date.now() - 5 * 60000, handle: 'handle-xyz', terminalId: 'term_abc123', pid: 4242, output: 'TERMINAL-OUTPUT-LINE' }]
      },
      { worktreeId: 'folder:abc', displayName: 'bot folder', repo: 'bots', path: 'C:/x' },
      { worktreeId: 'wt-2', displayName: '已封存', repo: '示範專案', isArchived: true }
    ]
  })
  const out = runView(['worktree-ps'], body)
  assert.equal(out.status, 0, out.stderr)
  for (const s of secrets) assert.equal(out.stdout.includes(s), false, s)
  const got = JSON.parse(out.stdout)
  const agent = got.result.worktrees[0].agents[0]
  assert.equal(got.result.worktrees.length, 1)
  assert.equal(got.result.worktrees[0].workspace, '工作區 A')
  assert.equal(got.result.worktrees[0].project, '示範專案')
  assert.equal(agent.agent, 'claude')
  assert.equal(agent.kind, 'terminal')
  assert.equal(agent.state, 'working')
  assert.ok(agent.activeMinutesAgo >= 4 && agent.activeMinutesAgo <= 6, String(agent.activeMinutesAgo))
  assert.deepEqual(Object.keys(agent).sort(), ['activeMinutesAgo', 'agent', 'kind', 'state'])
})

test('Duet status 只回報 Orca 是否執行，pid 與路徑都不輸出', () => {
  const out = runView(['status'], answer({ pid: 4242, path: 'C:/Users/example/orca.exe', version: '1.2.3' }))
  assert.equal(out.status, 0, out.stderr)
  assert.deepEqual(JSON.parse(out.stdout), { ok: true, result: { orca: 'running' } })
})

test('Duet bot-list 只留名稱與用途，未知欄位與不可達的 Bot 不輸出', () => {
  const out = runView(['bot-list'], answer({
    bots: [
      { id: 'bot-id-1', name: '老闆 (Boss)', purpose: '派工與回報', secret: 'SECRET-X' },
      { id: 'bot-id-2', name: 'Ops Bot', unreachable: true },
      { id: 'bot-id-3', name: 'Plain' }
    ]
  }))
  assert.equal(out.status, 0, out.stderr)
  assert.equal(out.stdout.includes('SECRET-X'), false)
  assert.equal(out.stdout.includes('bot-id-'), false)
  assert.deepEqual(JSON.parse(out.stdout), { ok: true, result: { bots: [{ name: '老闆 (Boss)', purpose: '派工與回報' }, { name: 'Plain' }] } })
})

test('Duet 查詢遇到壞 JSON、錯誤回應或形狀不對，直接報錯，不輸出原文', () => {
  const cases: Array<[string[], string]> = [
    [['status'], 'not json C:/Users/example/private'],
    [['bot-list'], answer({ bots: 'nope' })],
    [['worktree-ps'], answer({ other: 1 })],
    [['status'], JSON.stringify({ ok: false, error: { code: 'action_failed', message: 'failed at C:/Users/example/private' } })]
  ]
  for (const [args, body] of cases) {
    const out = runView(args, body)
    assert.equal(out.status, 2, body)
    assert.equal(out.stdout, '', body)
    assert.equal(out.stderr.includes('private'), false, body)
  }
})

test('Duet 查詢輸出很大時仍完整寫完；超過緩衝上限就報錯，不截斷', () => {
  const rows: unknown[] = []
  for (let i = 0; i < 30000; i++) {
    rows.push({ worktreeId: 'wt-' + i, displayName: 'ws-' + i + '-' + 'x'.repeat(60), repo: 'repo', agents: [{ agent: 'claude', kind: 'chat', state: 'done', updatedAt: 1, SECRET: 'x'.repeat(20) }] })
  }
  const out = runView(['worktree-ps'], answer({ worktrees: rows }))
  assert.equal(out.status, 0, out.stderr)
  assert.ok(out.stdout.length > 1024 * 1024, 'the answer is larger than the default 1 MB buffer')
  const got = JSON.parse(out.stdout)
  assert.equal(got.result.worktrees.length, 30000)
  assert.equal(got.result.worktrees[29999].workspace, 'ws-29999-' + 'x'.repeat(60))
  const huge = runView(['check'], 'y'.repeat(17 * 1024 * 1024))
  assert.equal(huge.status, 2)
  assert.equal(huge.stdout, '')
  assert.ok(huge.stderr.includes('too large'), huge.stderr)
})

test('Duet check 原樣輸出信件內容，因為收回信就是它的功能', () => {
  const mail = '{"messages":[{"subject":"回覆","body":"老闆說：好"}]}'
  const out = runView(['check'], mail)
  assert.equal(out.status, 0, out.stderr)
  assert.equal(out.stdout, mail)
})
