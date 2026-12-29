// The two layers that limit what the Duet channel's Claude can do. Both are written into a fresh private
// folder for each channel and passed through --settings (remote-control has no --restricted or --tools).
//
// Layer 1: the permission rules allow only the duet-orca wrapper, and deny every file tool, every
//   shell tool other than node-running-the-wrapper, PowerShell, MCP and agents. The wrapper runs orca with
//   a fixed argv array (no shell), a fixed boss bot, --type question and --environment local.
// Layer 2: a PreToolUse hook denies every tool call except a Bash call whose text is exactly the wrapper
//   with a well-formed argument list. The hook exits 2 on any error, so a missing node also denies.
//
// The wrapper and hook are plain Node scripts written as text here, so the tests can run the same bytes.
export const SUBCOMMANDS = ['ask', 'status', 'bot-list', 'worktree-ps', 'check'] as const

/** Longest boss bot name accepted. Names are passed as one argv element after `bot:`, never through a shell. */
export const BOSS_MAX = 128

/** A boss bot name exactly as Orca shows it. Any visible character is allowed (spaces, brackets, CJK, emoji,
 *  quotes, dollar signs). Empty, blank, too long, or containing a control character or line break is not.
 *  Empty when the name is not valid. The name is used unchanged; nothing is removed from it. */
export function validBoss(name: unknown): string {
  if (typeof name !== 'string') return ''
  if (name.length === 0 || name.length > BOSS_MAX) return ''
  if (name.trim() === '') return ''
  if (/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(name)) return ''
  return name
}

export function slash(path: string): string {
  return path.replace(/\\/g, '/')
}

export interface WrapperOptions {
  /** The orca program. Production uses 'orca' from PATH; tests pass a fake. */
  orca?: string
  /** Arguments put before the orca arguments (tests only). */
  pre?: string[]
}

/**
 * Projection for the read-only queries. Only the fields named here are printed; everything else in Orca's
 * answer (conversation snippets, paths, ids, handles, terminal text, pids) is dropped. An answer whose shape is
 * not recognised is an error, never a fallback to the raw text. Plain JavaScript: it runs inside the wrapper.
 */
const VIEW_LINES = [
  'function asObject(v) { return typeof v === \'object\' && v !== null && !Array.isArray(v) ? v : null; }',
  'function text(v, max) { return typeof v === \'string\' && v.length > 0 && v.length <= max && v.split(\'\').every(function (c) { return c.charCodeAt(0) >= 32; }) ? v : null; }',
  'function minutesAgo(ms) { return typeof ms === \'number\' && isFinite(ms) && ms > 0 ? Math.max(0, Math.round((Date.now() - ms) / 60000)) : null; }',
  'function clip(v, max) {',
  "  if (typeof v !== 'string' || v.length === 0) return null;",
  "  if (!v.split('').every(function (c) { return c.charCodeAt(0) >= 32; })) return null;",
  "  return v.length > max ? v.slice(0, max - 1) + '\\u2026' : v;",
  '}',
  'function agentRow(a) {',
  '  const o = asObject(a);',
  '  if (!o) return null;',
  "  const state = o.state === 'working' || o.state === 'blocked' || o.state === 'waiting' || o.state === 'done' ? o.state : 'unknown';",
  "  return { agent: clip(o.agentType, 40) || 'unknown', state: state, activeMinutesAgo: minutesAgo(o.updatedAt) };",
  '}',
  'function viewStatus(result) {',
  '  const o = asObject(result);',
  '  const app = o ? asObject(o.app) : null;',
  '  const runtime = o ? asObject(o.runtime) : null;',
  "  if (!app || typeof app.running !== 'boolean' || !runtime || typeof runtime.reachable !== 'boolean') throw new Error('unexpected status output');",
  "  return { orca: app.running && runtime.reachable ? 'running' : 'not running' };",
  '}',
  'function viewBots(result) {',
  '  const o = asObject(result);',
  "  if (!o || !Array.isArray(o.bots)) throw new Error('unexpected bot list output');",
  '  const bots = [];',
  '  for (const b of o.bots) {',
  '    const r = asObject(b);',
  '    if (!r) continue;',
  '    const name = text(r.name, 128);',
  '    if (!name) continue;',
  '    const purpose = clip(r.specialty, 200);',
  '    bots.push(purpose ? { name: name, purpose: purpose } : { name: name });',
  '  }',
  '  return { bots: bots };',
  '}',
  'function viewWorktrees(result) {',
  '  const o = asObject(result);',
  "  if (!o || !Array.isArray(o.worktrees) || typeof o.truncated !== 'boolean') throw new Error('unexpected worktree output');",
  '  const worktrees = [];',
  '  for (const w of o.worktrees) {',
  '    const r = asObject(w);',
  "    if (!r || r.isArchived === true || r.workspaceKind === 'folder-workspace') continue;",
  "    const id = text(r.worktreeId, 200) || '';",
  "    if (id.indexOf('folder:') === 0) continue;",
  '    const workspace = clip(r.displayName, 200);',
  '    const project = clip(r.repo, 200);',
  '    if (!workspace && !project) continue;',
  '    const agents = Array.isArray(r.agents) ? r.agents : [];',
  '    worktrees.push({',
  '      workspace: workspace,',
  '      project: project,',
  '      agents: agents.map(agentRow).filter(function (x) { return x !== null; })',
  '    });',
  '  }',
  '  const view = { worktrees: worktrees, truncated: o.truncated };',
  "  if (typeof o.totalCount === 'number' && isFinite(o.totalCount)) view.totalCount = o.totalCount;",
  "  if (o.truncated) view.note = 'list is incomplete: Orca truncated it';",
  '  return view;',
  '}',
  'function project(sub, stdout) {',
  '  let env;',
  "  try { env = JSON.parse(stdout); } catch (e) { throw new Error('orca did not print JSON'); }",
  '  const o = asObject(env);',
  "  if (!o) throw new Error('unexpected orca output');",
  '  if (o.ok !== true) {',
  '    const err = asObject(o.error);',
  '    const code = err ? text(err.code, 40) : null;',
  "    throw new Error('orca reported ' + (code && /^[a-z_]+$/.test(code) ? code : 'a failure'));",
  '  }',
  "  const view = sub === 'status' ? viewStatus(o.result) : sub === 'bot-list' ? viewBots(o.result) : viewWorktrees(o.result);",
  '  return JSON.stringify({ ok: true, result: view });',
  '}'
]

/** The wrapper: the only program the channel's Claude may run. It checks its own arguments again. */
export function wrapperSource(boss: string, options: WrapperOptions = {}): string {
  const config = JSON.stringify({ boss, orca: options.orca ?? 'orca', pre: options.pre ?? [] })
  return [
    "'use strict';",
    "const { spawnSync } = require('node:child_process');",
    'const CONFIG = ' + config + ';',
    "function fail(message) { process.stderr.write('duet-orca: ' + message + '\\n'); process.exit(2); }",
    "function bad(v) { return typeof v !== 'string' || v === '' || v[0] === '-' || v[0] === '@' || v.indexOf('\\u0000') >= 0; }",
    'const argv = process.argv.slice(2);',
    'const sub = argv[0];',
    'const rest = argv.slice(1);',
    'let orcaArgs = null;',
    "if (sub === 'ask') {",
    "  if (rest.length !== 2) fail('ask takes a title and a body');",
    '  const title = rest[0];',
    '  const body = rest[1];',
    "  if (bad(title) || title.length > 200) fail('title must be 1 to 200 characters and not start with - or @');",
    "  if (bad(body) || body.length > 8000) fail('body must be 1 to 8000 characters and not start with - or @');",
    "  orcaArgs = ['orchestration', 'send', '--to', 'bot:' + CONFIG.boss, '--type', 'question', '--subject', title, '--body', body, '--environment', 'local'];",
    "} else if (sub === 'status' && rest.length === 0) {",
    "  orcaArgs = ['status', '--environment', 'local', '--json'];",
    "} else if (sub === 'bot-list' && rest.length === 0) {",
    "  orcaArgs = ['bot', 'list', '--environment', 'local', '--json'];",
    "} else if (sub === 'worktree-ps' && rest.length === 0) {",
    "  orcaArgs = ['worktree', 'ps', '--environment', 'local', '--json'];",
    "} else if (sub === 'check') {",
    "  if (rest.length === 0) orcaArgs = ['orchestration', 'check', '--environment', 'local'];",
    "  else if (rest.length === 2 && rest[0] === '--timeout-ms' && /^[0-9]{1,6}$/.test(rest[1]) && Number(rest[1]) <= 600000)",
    "    orcaArgs = ['orchestration', 'check', '--wait', '--timeout-ms', rest[1], '--environment', 'local'];",
    "  else fail('check takes no options, or --timeout-ms with a number');",
    '} else {',
    "  fail('unknown duet-orca command');",
    '}',
    ...VIEW_LINES,
    'const env = Object.assign({}, process.env);',
    'delete env.ORCA_ENVIRONMENT;',
    'delete env.ORCA_PAIRING_CODE;',
    "const r = spawnSync(CONFIG.orca, CONFIG.pre.concat(orcaArgs), { env: env, encoding: 'utf8', shell: false, timeout: 120000, windowsHide: true, maxBuffer: 16 * 1024 * 1024 });",
    "const isView = sub === 'status' || sub === 'bot-list' || sub === 'worktree-ps';",
    '// Nothing below calls process.exit after a write: a large stdout must finish flushing first.',
    'if (r.error) {',
    "  process.stderr.write('duet-orca: ' + (r.error.code === 'ENOBUFS' ? 'orca output is too large; nothing was shown' : 'orca did not answer') + '\\n');",
    '  process.exitCode = 2;',
    '} else if (isView) {',
    '  let shown = null;',
    '  let problem = null;',
    "  try { shown = project(sub, r.stdout || ''); } catch (e) { problem = e.message; }",
    "  if (problem === null && r.status !== 0) problem = 'orca exited with status ' + r.status;",
    "  if (problem !== null) { process.stderr.write('duet-orca: ' + problem + '; nothing was shown\\n'); process.exitCode = 2; }",
    "  else { process.stdout.write(shown + '\\n'); process.exitCode = 0; }",
    "} else if (sub === 'check') {",
    // The inbox text is the point of check, so stdout passes through unchanged. Stderr may carry paths: not shown.
    "  if (r.status !== 0) { process.stderr.write('duet-orca: orca check failed\\n'); process.exitCode = 2; }",
    "  else { process.stdout.write(r.stdout || ''); process.exitCode = 0; }",
    '} else {',
    '  process.stdout.write(r.stdout || "");',
    '  process.stderr.write(r.stderr || "");',
    '  process.exitCode = r.status === null ? 2 : r.status;',
    '}',
    ''
  ].join('\n')
}

/** The hook. `pre` reads a PreToolUse event on stdin and exits 2 to deny; `session` prints the wrapper's path
 *  as context so the channel's Claude knows the one command it may use. */
export function hookSource(boss: string, wrapperPath: string): string {
  const config = JSON.stringify({ boss, wrapper: slash(wrapperPath) })
  return [
    "'use strict';",
    'const CONFIG = ' + config + ';',
    'const mode = process.argv[2];',
    "function deny(reason) { process.stderr.write('Duet channel: ' + reason + '\\n'); process.exit(2); }",
    'function bad(v) { return v === \'\' || v[0] === \'-\' || v[0] === \'@\'; }',
    'function tokenize(cmd) {',
    '  const out = []; let cur = ""; let inq = false; let has = false;',
    '  for (let i = 0; i < cmd.length; i++) {',
    '    const c = cmd[i];',
    '    if (inq) {',
    '      if (c === \'"\') { inq = false; continue; }',
    '      if (c === "\\\\" || c === "$" || c === "`" || c === "\\n" || c === "\\r" || c === "\\u0000") deny("character not allowed in quotes");',
    '      cur += c; has = true; continue;',
    '    }',
    '    if (c === \'"\') { inq = true; has = true; continue; }',
    '    if (c === " ") { if (has) { out.push(cur); cur = ""; has = false; } continue; }',
    '    if (!/[A-Za-z0-9._\\/:=-]/.test(c)) deny("character not allowed outside quotes");',
    '    cur += c; has = true;',
    '  }',
    '  if (inq) deny("unterminated quote");',
    '  if (has) out.push(cur);',
    '  return out;',
    '}',
    'function decide(event) {',
    "  if (!event || event.tool_name !== 'Bash') deny('only the duet-orca wrapper is allowed');",
    "  const cmd = event.tool_input && event.tool_input.command;",
    "  if (typeof cmd !== 'string') deny('no command');",
    '  const t = tokenize(cmd);',
    "  if (t.length < 3 || t[0] !== 'node' || t[1] !== CONFIG.wrapper) deny('only the duet-orca wrapper is allowed');",
    '  const sub = t[2]; const rest = t.slice(3);',
    "  if (sub === 'ask') { if (rest.length !== 2 || bad(rest[0]) || bad(rest[1])) deny('ask takes a title and a body'); }",
    "  else if (sub === 'status' || sub === 'bot-list' || sub === 'worktree-ps') { if (rest.length) deny(sub + ' takes no options'); }",
    "  else if (sub === 'check') { if (rest.length && !(rest.length === 2 && rest[0] === '--timeout-ms' && /^[0-9]{1,6}$/.test(rest[1]))) deny('check takes no options, or --timeout-ms with a number'); }",
    "  else deny('unknown duet-orca command');",
    '}',
    "if (mode === 'session') {",
    '  const w = "node \\"" + CONFIG.wrapper + "\\"";',
    '  const text = "Duet channel: the only commands you may run are these, exactly. To send a question to the boss bot: " + w + " ask \\"<title>\\" \\"<body>\\" (two quoted arguments, no flags). Also: " + w + " status, " + w + " bot-list, " + w + " worktree-ps, " + w + " check, or " + w + " check --timeout-ms 5000. Never put $, backticks, semicolons, pipes, redirects or parentheses outside quotes. Run nothing else.";',
    "  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: text } }));",
    '  process.exit(0);',
    '}',
    "if (mode !== 'pre') deny('unknown hook mode');",
    "let input = ''; process.stdin.on('data', (d) => { input += d; });",
    "process.stdin.on('end', () => { let event = null; try { event = JSON.parse(input); } catch (e) { deny('bad event'); } decide(event); process.exit(0); });",
    ''
  ].join('\n')
}

export interface GuardFiles {
  settings: string
  wrapper: string
  hook: string
}

/** The settings file. Hooks run through `|| exit 2`, so a hook that cannot start also denies. */
export function guardSettings(dir: string, boss: string): { json: string; wrapper: string; hook: string } {
  const wrapper = slash(dir) + '/duet-orca.js'
  const hook = slash(dir) + '/duet-guard.js'
  const allow = [
    `Bash(node "${wrapper}" ask:*)`,
    `Bash(node "${wrapper}" status:*)`,
    `Bash(node "${wrapper}" bot-list:*)`,
    `Bash(node "${wrapper}" worktree-ps:*)`,
    `Bash(node "${wrapper}" check:*)`
  ]
  const deny = [
    'Read', 'Glob', 'Grep', 'Edit', 'Write', 'NotebookEdit', 'WebFetch', 'WebSearch', 'Agent', 'Task',
    'PowerShell', 'mcp__*',
    'Bash(node -e:*)', 'Bash(node --eval:*)', 'Bash(node -p:*)', 'Bash(node --print:*)',
    'Bash(orca:*)', 'Bash(cat:*)', 'Bash(head:*)', 'Bash(tail:*)', 'Bash(grep:*)', 'Bash(rg:*)', 'Bash(find:*)',
    'Bash(ls:*)', 'Bash(dir:*)', 'Bash(type:*)', 'Bash(sed:*)', 'Bash(awk:*)', 'Bash(curl:*)', 'Bash(wget:*)',
    'Bash(git:*)', 'Bash(pwsh:*)', 'Bash(powershell:*)', 'Bash(cmd:*)'
  ]
  const settings = {
    disableAutoMode: 'disable',
    disableBypassPermissionsMode: 'disable',
    disableAllHooks: false,
    permissions: { defaultMode: 'dontAsk', allow, deny },
    hooks: {
      PreToolUse: [{ hooks: [{ type: 'command', command: `node "${hook}" pre || exit 2`, timeout: 10 }] }],
      SessionStart: [{ hooks: [{ type: 'command', command: `node "${hook}" session || exit 2`, timeout: 10 }] }]
    }
  }
  return { json: JSON.stringify(settings, null, 2), wrapper, hook }
}
