// Duet channel: an Orca terminal running `claude remote-control`, so Claude Duet can reach Orca and
// the boss bot through that Claude Code session. The panel shows it as a badge on the first mate's avatar.
//
// Two layers limit what that Claude session can do (see duet-guard.ts): permission rules that allow only
// the duet-orca wrapper, and a PreToolUse hook that denies everything else. Both live in a fresh private
// folder per channel, passed by --settings. remote-control has no --restricted or --tools.
//
// Why terminal.create and not agent.launch: agent.launch takes only an agent name, with no room for
// the `remote-control` subcommand or `--settings`. Why not terminal.sendText with /remote-control:
// sendText refuses terminals outside the focused workspace.
// The terminal outlives the idle worker: Orca reaps an idle worker after 5 minutes but keeps the
// terminals a plugin opened until the plugin is disabled or removed (plugin-opened-terminals.ts).
//
import { randomBytes } from 'node:crypto'
import { existsSync, lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join } from 'node:path'
import { ASK_BOTS_MAX, type AskBot, BOSS_MAX, parseAskBots, guardSettings, hookSource, slash, validBoss, wrapperSource } from './duet-guard'
import { EXPLICIT_CREATE_FAILURE, entry, restore, type Entry } from './duet-state'

export type DuetState = 'off' | 'starting' | 'ready' | 'trustMenu' | 'inspect' | 'trust' | 'consent' | 'spawn' | 'missing' | 'old'

/** What the panel shows: the badge state, the confirm button (if any), and a standing notice (if any). */
export interface DuetPanel {
  state: DuetState
  confirm: 'delete' | 'keep' | null
  notice: string | null
  canClose: boolean
}

const MODEL_KEY = 'duet.channel'
const MATE_KEY = 'duet.firstMate'
/** Every guard folder starts with this, and is made directly inside the system temp folder. */
export const GUARD_PREFIX = 'orca-duet-'
const COMMAND_MAX = 4096

// mkdtemp appends six characters. Check the actual path again at launch.
export function sessionNameLimit() {
  const path = join(tmpdir(), GUARD_PREFIX + 'XXXXXX', 'settings.json')
  return Math.max(0, Math.min(512, COMMAND_MAX - channelCommand('x', path).length + 1))
}
export const DUET_SETTINGS = {
  workspace: 'duetWorkspace',
  bossBot: 'duetBossBot',
  askBots: 'duetAskBots',
  sessionName: 'duetSessionName'
} as const
const DEFAULT_SESSION = 'Orca Boss Channel'

/** Longest value of each setting. The panel gets these from `captain.duet.setup` and keeps no copy. */
export const duetLimits = () => ({
  duetWorkspace: 4096,
  duetBossBot: BOSS_MAX,
  duetAskBots: ASK_BOTS_MAX,
  duetSessionName: sessionNameLimit()
})

/** IDs of the bots whose name Orca could mistake for another bot. The wrapper refuses to ask them (`verifyBot` in
 *  duet-guard.ts, which stays the final check), so the settings and `open` refuse them first, by the same rule. */
export function ambiguousBots(roster: readonly AskBot[]): string[] {
  const fold = (name: string) => name.normalize('NFKC').replace(/\s+/gu, '').toLowerCase()
  return roster
    .filter((bot) => roster.some((b) => b !== bot && (fold(b.name) === fold(bot.name) || (b.id !== bot.id && fold(b.name) === fold(bot.id)))))
    .map((bot) => bot.id)
}

export function duetValues(settings: Record<string, unknown>) {
  return {
    duetWorkspace: String(settings.duetWorkspace ?? 'orca-duet-channel'),
    duetAskBots: settings.duetAskBots === undefined ? '[]' : typeof settings.duetAskBots === 'string' ? settings.duetAskBots : '',
    duetBossBot: String(settings.duetBossBot ?? ''),
    duetSessionName: String(settings.duetSessionName ?? DEFAULT_SESSION)
  }
}

// The setting stores a name. A partial list cannot establish uniqueness.
export function workspaceProblem(name: string, names: string[], truncated = false) {
  if (!name.trim()) return 'noWorkspace'
  if (truncated) return 'setupUnavailable'
  const count = names.filter((candidate) => candidate === name).length
  return count === 1 ? '' : count ? 'workspaceAmbiguous' : 'workspaceMissing'
}
const WATCH_MS = 3000
const WATCH_TRIES = 40
/** How long one host call may take before the channel stops waiting for it. */
const CALL_MS = 15000

/** Keep only characters that PowerShell and bash read as plain text inside double quotes. Used for the
 *  session name only, because that name is typed into the terminal's command line. */
export function cleanArg(text: unknown): string {
  return String(text ?? '')
    .replace(/["`$\\\r\n]/g, '')
    .trim()
}

/** The command the terminal runs. The settings file is always given. */
export function channelCommand(sessionName: string, settingsPath: string): string {
  const name = cleanArg(sessionName) || DEFAULT_SESSION
  return [
    'claude',
    'remote-control',
    '--name',
    `"${name}"`,
    '--spawn',
    'same-dir',
    '--settings',
    `"${settingsPath.replace(/["`$]/g, '')}"`
  ].join(' ')
}

const STATE_MARKS: ReadonlyArray<readonly [DuetState, RegExp]> = [
  ['trustMenu', /Trust this folder\?\s*$/i],
  ['trust', /Trust .*\[y\/N\]\s*$/i],
  ['consent', /Enable Remote Control\?\s*(?:\(y\/n\))?\s*$/i],
  ['spawn', /Spawn mode for this project[?:]?\s*$/i],
  ['starting', /(?:Trust this folder\?|Trust .*\[y\/N\]|Enable Remote Control\?\s*(?:\(y\/n\))?)\s*(?:yes|no|y|n)\s*$/i],
  ['missing', /not recognized|command not found|\u7121\u6cd5\u8fa8\u8b58/i],
  ['old', /unknown option/i],
  ['ready', /https:\/\/claude\.ai\/code\/[a-zA-Z0-9_-]+/]
]

/** What the terminal's output says about the channel. The newest matching line decides, so a trust prompt that
 *  was answered and followed by the session URL reads as ready. Lines are in order, oldest first. */
export function readDuetState(lines: string[]): DuetState {
  let state: DuetState = 'starting'
  let connected = false
  let at = -1
  lines.forEach((line, index) => {
    // Terminal decorations can include spinners and Unicode presentation selectors.
    if (/^[^\p{L}\p{N}]*Connected\s*·/iu.test(line)) connected = true
    if (connected) {
      const url = /https:\/\/claude\.ai\/code\?environment=(\S*)\s*$/.exec(line)
      if (url) {
        // Join only an incomplete environment prefix and a single wrapped token.
        const tail = url[1]
        const continuation = lines[index + 1]?.trim() ?? ''
        const id = 'env_'.startsWith(tail) && /^[\w-]+$/.test(continuation) ? tail + continuation : tail
        if (/^env_[\w-]+$/.test(id)) state = 'ready'
      }
    }
    if (/^\s*[yn]\s*$/i.test(line) && (state === 'trust' || state === 'consent')) state = 'starting'
    for (const [name, mark] of STATE_MARKS) {
      if (mark.test(line) && index >= at) {
        state = name
        at = index
      }
    }
  })
  return state
}

/** Finds the orca program by absolute path, never from the working folder. ORCA_CLI_COMMAND wins when it is an
 *  absolute path to an existing file; otherwise each PATH folder that is absolute is searched. */
export function resolveOrca(
  env: Record<string, string | undefined> = process.env,
  exists: (path: string) => boolean = existsSync
): string {
  const names = process.platform === 'win32' ? ['orca.exe', 'orca'] : ['orca']
  const override = env.ORCA_CLI_COMMAND
  if (override && isAbsolute(override) && exists(override)) return slash(override)
  const delimiter = process.platform === 'win32' ? ';' : ':'
  for (const folder of String(env.PATH ?? env.Path ?? '').split(delimiter)) {
    if (!folder || !isAbsolute(folder)) continue
    for (const name of names) {
      const candidate = join(folder, name)
      if (exists(candidate)) return slash(candidate)
    }
  }
  throw new DuetError('openFailed')
}

/** The states that need the person at the terminal; status-label.ts has their text. */
export const DUET_ASKS: readonly DuetState[] = ['trustMenu', 'inspect', 'trust', 'consent', 'spawn', 'missing', 'old']

/** A failure the person can act on, as a code; status-label.ts has its text. `dir`, when set, is a guard folder
 *  that was created and must be removed later, so it is never left behind. */
export class DuetError extends Error {
  dir?: string
}

/** A host call that did not answer in time. The call may still finish later. */
export class CallTimeout extends Error {}

export interface DuetHost {
  call(method: string, params?: unknown): Promise<unknown>
  storageGet(key: string): Promise<unknown>
  storageSet(key: string, value: unknown): Promise<unknown>
  storageDelete(key: string): Promise<unknown>
  post(panel: DuetPanel): void
  log(message: string): void
  /** Localized text for a code (a DuetState that needs the person, or a message code). */
  text(code: string): string
  /** The absolute path of the orca program. The default searches ORCA_CLI_COMMAND, then PATH. */
  orcaPath?(): string
  /** Writes the private guard folder for a boss bot and the orca path it runs. The default writes to a fresh temp folder. */
  listBots?(): Promise<AskBot[]>
  writeGuard?(boss: string, orca: string, recipients?: AskBot[]): { dir: string; settings: string }
  /** Removes a guard folder. Only called for folders isGuardFolder accepts. */
  removeDir?(dir: string): void
  wait?(ms: number): Promise<void>
  /** How long one host call may take. The default is CALL_MS. */
  callTimeoutMs?: number
}

const guardNames = ['settings.json', 'duet-orca.js', 'duet-guard.js'] as const

function expectedGuard(dir: string, boss: string, orca: string, recipients: AskBot[]): Record<(typeof guardNames)[number], string> {
  const g = guardSettings(slash(dir), boss)
  return {
    'settings.json': g.json,
    'duet-orca.js': wrapperSource(boss, { orca, recipients }),
    'duet-guard.js': hookSource(boss, g.wrapper, recipients)
  }
}

/** Creates a new private folder with the guard files, then reads them back. A mismatch is an error. When the
 *  folder was created here and writing fails, the folder is removed, or its path is carried on the error so the
 *  caller can queue it for removal. */
export function writeGuardDir(boss: string, orca: string, dir?: string, recipients: AskBot[] = []): { dir: string; settings: string } {
  const made = dir === undefined
  const folder = dir ?? mkdtempSync(join(tmpdir(), GUARD_PREFIX))
  try {
    const expected = expectedGuard(folder, boss, orca, recipients)
    for (const name of guardNames) writeFileSync(join(folder, name), expected[name], { mode: 0o600 })
    if (!guardFilesMatch(folder, boss, orca, recipients)) throw new DuetError('openFailed')
  } catch (error) {
    if (made) {
      const failure = new DuetError('openFailed')
      failure.dir = slash(folder)
      throw failure
    }
    throw error
  }
  return { dir: slash(folder), settings: slash(join(folder, 'settings.json')) }
}

/** True when the guard folder still holds exactly the files this boss bot and orca path need. */
export function guardFilesMatch(dir: string, boss: string, orca: string, recipients: AskBot[] = []): boolean {
  const expected = expectedGuard(dir, boss, orca, recipients)
  return guardNames.every((name) => {
    try {
      return readFileSync(join(dir, name), 'utf8') === expected[name]
    } catch {
      return false
    }
  })
}

const sameText = (a: string, b: string) =>
  process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b

/** True only for a real folder (not a symbolic link or junction), directly inside the system temp folder,
 *  whose name starts with GUARD_PREFIX, after every `..` and link has been resolved. Anything else is refused. */
export function isGuardFolder(path: unknown): boolean {
  if (typeof path !== 'string' || !isAbsolute(path) || path.split(/[\\/]/).includes('..')) return false
  try {
    const entry = lstatSync(path)
    if (entry.isSymbolicLink() || !entry.isDirectory()) return false
    const real = realpathSync(path)
    return sameText(dirname(real), realpathSync(tmpdir())) && basename(real).startsWith(GUARD_PREFIX)
  } catch {
    return false
  }
}

/** Waits at most `ms` for `answer`. The answer itself is not cancelled: it may still arrive later. */
function withTimeout<T>(answer: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new CallTimeout('the host did not answer in time')), ms)
  })
  return Promise.race([answer, late]).finally(() => clearTimeout(timer))
}

const codeOf = (error: unknown): string => {
  const code = (error as { code?: unknown } | null)?.code
  return typeof code === 'string' ? code : ''
}

interface Prepared {
  ws: string
  boss: string
  recipients: AskBot[]
  orca: string
  sessionName: string
}

export function createDuetChannel(host: DuetHost) {
  const entries: Entry[] = []
  const unverified = new Set<Entry>()
  let damaged = false
  let launching: Entry | undefined
  const trash = new Set<string>()
  const callMs = host.callTimeoutMs ?? CALL_MS
  const wait = host.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  const get = (key: string) => withTimeout(host.storageGet(key), callMs)
  const call = (method: string, params?: unknown) => withTimeout(host.call(method, params), callMs)
  const current = () => entries.find((e) => !e.dismissed)
  let lastFirstMate = '',
    intent = 0,
    opening = false,
    closing = 0
  let loaded = false,
    loading: Promise<boolean> | undefined,
    unsaved = false
  let watching: Entry | undefined,
    output: DuetState = 'starting'
  let writes = Promise.resolve(true)

  function state(): DuetState {
    const e = current()
    if (!entries.length) return loaded && !damaged ? 'off' : 'starting'
    if (!e || e.closeWanted) return 'starting'
    if (e === watching) return output
    return e.connected ? 'ready' : 'starting'
  }

  function normal() {
    const e = current()
    // Waiting for the first create response is ordinary startup. Once that
    // wait expires, only a verified ID can suppress the unresolved notice.
    if (!e || (!e.id && !(e === launching && e.createPending))) return false
    return (
      loaded &&
      !damaged &&
      !unsaved &&
      entries.length === 1 &&
      !unverified.has(e) &&
      !e.closePending &&
      !e.lastCloseFailed &&
      !e.closeWanted &&
      state() !== 'missing' &&
      state() !== 'old'
    )
  }

  function notice() {
    if (normal()) return null
    if (damaged) return 'damaged'
    if (!loaded) return 'loadFailed'
    if (unsaved && entries.length) return 'saveWarning'
    if (entries.some((e) => e.lastCloseFailed)) return 'closeFailed'
    if (entries.some((e) => !e.closePending && e.dismissed)) return 'kept'
    if (entries.some((e) => !e.closePending && unverified.has(e))) return 'cannotCheck'
    if (state() === 'missing' || state() === 'old') return 'DuetFailed'
    if (entries.some((e) => !e.closePending && e.createPending)) return 'pendingCreate'
    if (entries.some((e) => !e.id)) return 'createUnknown'
    if (entries.some((e) => e.closePending)) return 'closing'
    return entries.length ? 'tracked' : null
  }

  function panelFields(): Omit<DuetPanel, 'state'> {
    const pending = entries.some((e) => e.createPending)
    const warning = notice()
    return {
      notice: warning,
      canClose: entries.length > 0,
      confirm:
        warning && warning !== 'closing' && (entries.length || damaged)
          ? pending || damaged
            ? 'keep'
            : 'delete'
          : null
    }
  }
  function publish() {
    host.post({ state: state(), ...panelFields() })
  }
  function result(message: string) {
    return { ok: ['shown', 'starting', 'closed'].includes(message), message, state: state(), ...panelFields() }
  }

  function sweep() {
    for (const dir of trash) {
      if (entries.some((e) => sameText(slash(e.dir), slash(dir)))) continue
      try {
        if (isGuardFolder(dir)) {
          if (host.removeDir) host.removeDir(dir)
          else rmSync(dir, { recursive: true, force: true })
        }
        trash.delete(dir)
      } catch {
        host.log('Duet guard cleanup deferred')
      }
    }
  }
  function save() {
    sweep()
    publish()
    const queued: Promise<boolean> = writes.then(async () => {
      try {
        const write = host.storageSet(MODEL_KEY, JSON.stringify({ entries, damaged, trash: [...trash] }))
        try {
          await withTimeout(write, callMs)
        } catch (error) {
          // A slow write can land after a newer one. Restore the latest snapshot.
          if (error instanceof CallTimeout)
            void write.then(
              () => {
                if (writes !== queued) void save()
              },
              () => {}
            )
          throw error
        }
        unsaved = false
      } catch {
        unsaved = true
      }
      publish()
      return !unsaved
    })
    writes = queued
    return queued
  }
  async function drop(e: Entry) {
    if (!entries.includes(e)) return
    unverified.delete(e)
    entries.splice(entries.indexOf(e), 1)
    if (e.dir) trash.add(e.dir)
    await save()
  }
  async function load() {
    try {
      const raw = await get(MODEL_KEY)
      const data = restore(raw ?? { entries: [] })
      if (data.damaged) await withTimeout(host.storageSet(MODEL_KEY + '.backup.' + Date.now(), raw), callMs)
      if (raw == null) {
        const [id, ws, dir, pending, cleanup] = await Promise.all(
          ['duet.terminal', 'duet.workspace', 'duet.guardDir', 'duet.pendingCreate', 'duet.pendingDirs'].map(get)
        )
        const workspace = typeof ws === 'string' ? ws : ''
        if (typeof id === 'string' && id)
          data.entries.push({ ...entry('', workspace, typeof dir === 'string' ? dir : ''), id, createPending: false })
        if (Array.isArray(cleanup))
          for (const path of cleanup)
            if (typeof path === 'string' && path !== pending && path !== dir) data.trash.push(path)
        if (typeof pending === 'string' && pending && (!id || pending !== dir))
          data.entries.push({ ...entry('', workspace, pending), createPending: false })
      }
      damaged = data.blocked || (data.damaged && !data.entries.length)
      entries.push(...data.entries)
      data.trash.forEach((d) => trash.add(d))
      loaded = true
      if (entries.length || data.damaged || trash.size) await save()
      await Promise.all(entries.map((e) => check(e)))
      publish()
      return true
    } catch {
      publish()
      return false
    }
  }
  function ready() {
    if (loading) return loading
    if (loaded) return Promise.resolve(true)
    return (loading = load().finally(() => {
      loading = undefined
    }))
  }

  async function precheck(): Promise<Prepared | DuetError> {
    try {
      const answer = (await call('settings.get').catch(() => null)) as { settings?: Record<string, unknown> }
      if (!answer?.settings) throw new DuetError('setupUnavailable')
      const cfg = duetValues(answer.settings)
      const target = await workspaceIdFor(cfg.duetWorkspace)
      const configured = cfg.duetBossBot
      let boss = ''
      if (configured.trim() !== '') {
        boss = validBoss(configured)
        if (!boss) throw new DuetError('badBoss')
      } else {
        boss = validBoss(lastFirstMate) || validBoss(await get(MATE_KEY))
      }
      if (!boss) throw new DuetError('noBoss')
      const orca = host.orcaPath ? host.orcaPath() : resolveOrca()
      const recipients: AskBot[] = []
      if (host.listBots) {
        const roster = await host.listBots()
        const matches = roster.filter(b => b.name === boss)
        if (!matches.length) throw new DuetError('badBoss')
        if (ambiguousBots(roster).includes(matches[0].id)) throw new DuetError('ambiguousBoss')
        recipients.push(matches[0], ...(parseAskBots(cfg.duetAskBots) ?? []).filter(b => b.id !== matches[0].id))
      }
      return { ws: target, boss, orca, recipients, sessionName: cfg.duetSessionName }
    } catch (error) {
      if (error instanceof DuetError) return error
      host.log('duet: ' + (error instanceof Error ? error.message : String(error)))
      return new DuetError('openFailed')
    }
  }

  /** The workspace named exactly `name`. Required: an empty name is an error, never the focused workspace, so the
   *  channel cannot open inside a project the person did not choose. Names are compared as they are. */
  async function workspaceIdFor(name: string): Promise<string> {
    if (name.trim() === '') throw new DuetError('noWorkspace')
    const list = (await call('workspace.list').catch(() => null)) as {
      workspaces: { id: string; name: string }[]
      truncated?: boolean
    }
    if (!Array.isArray(list?.workspaces)) throw new DuetError('setupUnavailable')
    const { workspaces, truncated } = list
    const problem = workspaceProblem(
      name,
      workspaces.map((w) => w.name),
      truncated
    )
    if (problem) throw new DuetError(problem)
    return workspaces.find((w) => w.name === name)!.id
  }

  async function lookup(
    ws: string,
    id?: string,
    nonce?: string
  ): Promise<{ found: 'yes' | 'no' | 'unknown' | 'many'; id?: string }> {
    try {
      const answer = (await call('terminal.list', { workspaceId: ws })) as {
        terminals?: { id: string; title?: string }[]
        truncated?: boolean
      }
      if (
        !Array.isArray(answer?.terminals) ||
        answer.truncated !== false ||
        answer.terminals.some((t) => typeof t.id !== 'string' || !t.id)
      )
        return { found: 'unknown' }
      if (id !== undefined) return { found: answer.terminals.some((t) => t.id === id) ? 'yes' : 'no', id }
      if (!nonce) return { found: 'unknown' }
      const hits = answer.terminals.filter((t) => t.title === `Duet ${nonce}`)
      if (hits.length === 1) return { found: 'yes', id: hits[0].id }
      return { found: hits.length ? 'many' : 'no' }
    } catch {
      return { found: 'unknown' }
    }
  }

  async function read(e: Entry) {
    // Tool output after connection can look like a startup error.
    if (e.connected) return
    try {
      const r = (await call('terminal.read', { terminalId: e.id, maxLines: 200 })) as { lines: string[] }
      if (current() !== e || e.closeWanted || watching !== e || e.connected) return
      const next = readDuetState(r.lines)
      if (next === output || (next === 'starting' && output === 'inspect')) return
      output = next
      if (next === 'ready') {
        e.connected = true
        await save()
        return
      }
      publish()
      if (DUET_ASKS.includes(next)) await call('terminal.focus', { terminalId: e.id }).catch(() => {})
    } catch {
      if (current() === e && !e.closeWanted) await check(e)
    }
  }
  async function watch(e: Entry) {
    if (watching === e || current() !== e || !e.id || e.closeWanted) return
    watching = e
    output = e.connected ? 'ready' : 'starting'
    if (e.connected) return
    let unknown = 0
    for (let i = 0; i < WATCH_TRIES; i++) {
      await wait(WATCH_MS)
      if (current() !== e || e.closeWanted) return
      await read(e)
      if (current() !== e || e.closeWanted || watching !== e) return
      unknown = state() === 'starting' ? unknown + 1 : 0
      if (unknown === 5) {
        output = 'inspect'
        publish()
        await call('terminal.focus', { terminalId: e.id }).catch(() => {})
      }
      if (['ready', 'missing', 'old'].includes(output)) return
    }
  }

  async function stop(e: Entry) {
    if (!e.id || e.closePending || !entries.includes(e)) return
    e.closePending = true
    e.lastCloseFailed = false
    void save()
    const answer = Promise.resolve()
      .then(() => (entries.includes(e) ? host.call('terminal.close', { terminalId: e.id }) : null))
      .then(
        (r) => (r as { closed?: unknown })?.closed === true,
        () => false
      )
    // Only success from a timed-out attempt can affect a subsequent attempt.
    const success = await withTimeout(answer, callMs).catch(() => {
      void answer.then((ok) => (ok ? drop(e) : undefined))
      return false
    })
    if (success) return drop(e)
    if (!entries.includes(e)) return
    e.closePending = false
    e.lastCloseFailed = true
    await save()
    if (entries.includes(e)) await check(e, 'afterClose')
  }

  async function check(
    e: Entry,
    action: 'refresh' | 'confirm' | 'close' | 'afterClose' | 'open' = 'refresh'
  ): Promise<string> {
    const id = e.id,
      pending = e.createPending
    const hit = await lookup(e.ws, id ?? undefined, e.nonce)
    if (!entries.includes(e) || id !== e.id) return 'changed'
    const wasUnverified = unverified.has(e)
    if (hit.found === 'unknown') unverified.add(e)
    else unverified.delete(e)
    if (wasUnverified !== unverified.has(e)) publish()
    if (hit.found === 'yes') {
      if (!id && hit.id) {
        e.id = hit.id
        await save()
      }
      if (action !== 'afterClose' && (action !== 'confirm' || !id) && (e.closeWanted || e.dismissed)) {
        if (action === 'close' || !e.lastCloseFailed || !id) await stop(e)
      } else void watch(e)
      return 'yes'
    }
    if (hit.found === 'many') return 'yes'
    if (hit.found === 'no' && (id || (action === 'confirm' && !pending && !e.createPending))) {
      await drop(e)
      return 'gone'
    }
    if (action === 'confirm') {
      e.dismissed = e.closeWanted = true
      await save()
    }
    return hit.found === 'unknown' ? 'cannotCheck' : 'createUnknown'
  }

  async function created(e: Entry, id: string | null, explicit = false) {
    e.createPending = false
    if (id && e.id && e.id !== id) {
      const stray = { ...e, id, dismissed: true, closeWanted: true, closePending: false }
      entries.push(stray)
      await save()
      await stop(stray)
    }
    if (!entries.includes(e)) return
    if (explicit && !e.id) return drop(e)
    if (id && !e.id) e.id = id
    await save()
    if (!e.id) await check(e)
    else if (e.closeWanted || e.dismissed) await stop(e)
    else void watch(e)
  }

  async function open(firstMate = '') {
    const ticket = intent
    if (opening || closing || entries.some((e) => e.closePending)) return result('retry')
    opening = true
    try {
      if (!(await ready())) return result('loadFailed')
      if (ticket !== intent) return result('openCancelled')
      if (damaged) return result('damaged')
      if (firstMate) lastFirstMate = firstMate
      const old = current()
      if (old) {
        if (old.closePending) return result('retry')
        const status = await check(old, 'open')
        if (ticket !== intent) return result('openCancelled')
        if (current() !== old) return result(status === 'gone' ? 'previousClosed' : 'retry')
        if (old.createPending && !old.id) return result('retry')
        if (status !== 'yes' || !old.id) return result(status === 'cannotCheck' ? status : 'createUnknown')
        if (old.closeWanted) return result('closeFailed')
        await read(old)
        if (ticket !== intent) return result('retry')
        if (current() !== old) return result(entries.includes(old) ? 'retry' : 'previousClosed')
        if (state() === 'missing' || state() === 'old') {
          const r = await close()
          return r.ok ? result('previousClosed') : r
        }
        try {
          await call('terminal.focus', { terminalId: old.id })
        } catch {
          return result('focusFailed')
        }
        return result('shown')
      }
      const pre = await precheck()
      if (ticket !== intent) return result('openCancelled')
      if (pre instanceof DuetError) return result(pre.message)
      const guard = host.writeGuard ? host.writeGuard(pre.boss, pre.orca, pre.recipients) : writeGuardDir(pre.boss, pre.orca, undefined, pre.recipients)
      const command = channelCommand(pre.sessionName, guard.settings)
      if (command.length > COMMAND_MAX) {
        trash.add(guard.dir)
        await save()
        return result('sessionTooLong')
      }
      const e = entry(randomBytes(8).toString('hex'), pre.ws, guard.dir)
      launching = e
      entries.push(e)
      if (
        ticket !== intent ||
        !(await save()) ||
        ticket !== intent ||
        e.dismissed ||
        e.closeWanted ||
        !entries.includes(e)
      ) {
        await drop(e)
        return result(ticket !== intent || e.dismissed ? 'openCancelled' : 'recordFailed')
      }
      let answer: Promise<unknown>
      try {
        answer = host.call('terminal.create', { workspaceId: e.ws, title: 'Duet ' + e.nonce, command })
      } catch (error) {
        answer = Promise.reject(error)
      }
      const outcome = answer.then(
        async (r) => {
          const id = (r as { terminalId?: unknown })?.terminalId
          await created(e, typeof id === 'string' && id ? id : null)
          return e.id ? 'starting' : 'createNoId'
        },
        async (error) => {
          const explicit = EXPLICIT_CREATE_FAILURE.has(codeOf(error))
          await created(e, null, explicit)
          return explicit ? 'createFailed' : 'createUnknown'
        }
      )
      const code = await withTimeout(outcome, callMs).catch(() => (e.createPending ? 'pendingCreate' : 'saveWarning'))
      launching = undefined
      if (e.createPending) publish()
      return result(unsaved ? 'saveWarning' : ticket !== intent ? 'retry' : code)
    } catch (error) {
      if (error instanceof DuetError && error.dir) {
        trash.add(error.dir)
        await save()
      }
      return result('openFailed')
    } finally {
      launching = undefined
      opening = false
    }
  }

  async function close() {
    intent++
    closing++
    try {
      if (!(await ready())) return result('loadFailed')
      if (damaged && !entries.length) return result('damaged')
      for (const e of entries) e.closeWanted = true
      if (entries.some((e) => !e.id)) void save()
      await Promise.all(entries.map((e) => (e.id ? stop(e) : check(e, 'close'))))
      if (!entries.length) return result('closed')
      if (entries.some((e) => e.lastCloseFailed)) return result('closeFailed')
      if (entries.some((e) => e.closePending)) return result('closing')
      return result('createUnknown')
    } finally {
      closing--
    }
  }
  async function confirmClosed() {
    if (!(await ready())) return result('loadFailed')
    if (damaged) {
      damaged = false
      if (!(await save())) {
        damaged = true
        publish()
        return result('damaged')
      }
    }
    const statuses = await Promise.all(entries.map((e) => check(e, 'confirm')))
    if (!entries.length) return result('closed')
    if (statuses.includes('yes')) return result('stillThere')
    if (statuses.includes('changed')) return result('retry')
    if (statuses.includes('cannotCheck')) return result('keptUnreadable')
    return result('kept')
  }
  async function refresh() {
    if (await ready()) {
      await Promise.all(entries.map((e) => check(e)))
      const active = current()
      if (active?.id && !active.closeWanted) await read(active)
      if (trash.size || unsaved) await save()
    }
    return state()
  }
  function rememberFirstMate(name: string) {
    const boss = validBoss(name)
    if (boss) {
      lastFirstMate = boss
      void host.storageSet(MATE_KEY, boss).catch(() => {})
    }
  }
  return {
    open,
    close,
    refresh,
    confirmClosed,
    state,
    rememberFirstMate,
    panelNow: async () => {
      await ready()
      return panelFields()
    }
  }
}
