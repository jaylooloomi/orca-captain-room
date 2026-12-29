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
import { existsSync, lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join } from 'node:path'
import { guardSettings, hookSource, slash, validBoss, wrapperSource } from './duet-guard'

export type DuetState = 'off' | 'starting' | 'ready' | 'trust' | 'consent' | 'spawn' | 'missing' | 'old'

export const DUET_KEY = 'duet.terminal'
const WORKSPACE_KEY = 'duet.workspace'
const DIR_KEY = 'duet.guardDir'
const PENDING_KEY = 'duet.pendingDirs'
/** The folder of a terminal.create that did not answer in time. Its terminal may still open, so the folder is kept
 *  until the late answer, or the person's close, decides what happens. It is never removed on restart. */
const CREATE_KEY = 'duet.pendingCreate'
const MATE_KEY = 'duet.firstMate'
/** Every guard folder starts with this, and is made directly inside the system temp folder. */
export const GUARD_PREFIX = 'orca-duet-'
export const DUET_SETTINGS = {
  workspace: 'duetWorkspace',
  bossBot: 'duetBossBot',
  sessionName: 'duetSessionName'
} as const
const DEFAULT_SESSION = 'Orca Boss Channel'
const WATCH_MS = 3000
const WATCH_TRIES = 40
/** How long one host call may take before the channel stops waiting for it. */
const CALL_MS = 15000

/** Keep only characters that PowerShell and bash read as plain text inside double quotes. Used for the
 *  session name only, because that name is typed into the terminal's command line. */
export function cleanArg(text: unknown): string {
  return String(text ?? '').replace(/["`$\\\r\n]/g, '').trim()
}

/** The command the terminal runs. The settings file is always given. */
export function channelCommand(sessionName: string, settingsPath: string): string {
  const name = cleanArg(sessionName) || DEFAULT_SESSION
  return ['claude', 'remote-control', '--name', `"${name}"`, '--spawn', 'same-dir', '--settings', `"${settingsPath.replace(/["`$]/g, '')}"`].join(' ')
}

const STATE_MARKS: ReadonlyArray<readonly [DuetState, RegExp]> = [
  ['trust', /Trust .*\[y\/N\]/i],
  ['consent', /Enable Remote Control\?/i],
  ['spawn', /Spawn mode for this project/i],
  ['missing', /not recognized|command not found|\u7121\u6cd5\u8fa8\u8b58/i],
  ['old', /unknown option/i],
  ['ready', /https:\/\/claude\.ai\/code\S*/]
]

/** What the terminal's output says about the channel. The newest matching line decides, so a trust prompt that
 *  was answered and followed by the session URL reads as ready. Lines are in order, oldest first. */
export function readDuetState(lines: string[]): DuetState {
  let state: DuetState = 'starting'
  let at = -1
  lines.forEach((line, index) => {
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
export function resolveOrca(env: Record<string, string | undefined> = process.env, exists: (path: string) => boolean = existsSync): string {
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
export const DUET_ASKS: readonly DuetState[] = ['trust', 'consent', 'spawn', 'missing', 'old']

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
  post(state: DuetState): void
  log(message: string): void
  /** Localized text for a code (a DuetState that needs the person, or a message code). */
  text(code: string): string
  /** The absolute path of the orca program. The default searches ORCA_CLI_COMMAND, then PATH. */
  orcaPath?(): string
  /** Writes the private guard folder for a boss bot and the orca path it runs. The default writes to a fresh temp folder. */
  writeGuard?(boss: string, orca: string): { dir: string; settings: string }
  /** Removes a guard folder. Only called for folders isGuardFolder accepts. */
  removeDir?(dir: string): void
  wait?(ms: number): Promise<void>
  /** How long one host call may take. The default is CALL_MS. */
  callTimeoutMs?: number
}

const guardNames = ['settings.json', 'duet-orca.js', 'duet-guard.js'] as const

function expectedGuard(dir: string, boss: string, orca: string): Record<(typeof guardNames)[number], string> {
  const g = guardSettings(slash(dir), boss)
  return { 'settings.json': g.json, 'duet-orca.js': wrapperSource(boss, { orca }), 'duet-guard.js': hookSource(boss, g.wrapper) }
}

/** Creates a new private folder with the guard files, then reads them back. A mismatch is an error. When the
 *  folder was created here and writing fails, the folder is removed, or its path is carried on the error so the
 *  caller can queue it for removal. */
export function writeGuardDir(boss: string, orca: string, dir?: string): { dir: string; settings: string } {
  const made = dir === undefined
  const folder = dir ?? mkdtempSync(join(tmpdir(), GUARD_PREFIX))
  try {
    const expected = expectedGuard(folder, boss, orca)
    for (const name of guardNames) writeFileSync(join(folder, name), expected[name], { mode: 0o600 })
    if (!guardFilesMatch(folder, boss, orca)) throw new DuetError('openFailed')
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
export function guardFilesMatch(dir: string, boss: string, orca: string): boolean {
  const expected = expectedGuard(dir, boss, orca)
  return guardNames.every((name) => {
    try {
      return readFileSync(join(dir, name), 'utf8') === expected[name]
    } catch {
      return false
    }
  })
}

const sameText = (a: string, b: string) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b)

/** True only for a real folder (not a symbolic link or junction), directly inside the system temp folder,
 *  whose name starts with GUARD_PREFIX, after every `..` and link has been resolved. Anything else is refused. */
export function isGuardFolder(path: unknown): boolean {
  if (typeof path !== 'string' || !isAbsolute(path)) return false
  try {
    const entry = lstatSync(path)
    if (entry.isSymbolicLink() || !entry.isDirectory()) return false
    const real = realpathSync(path)
    return sameText(dirname(real), realpathSync(tmpdir())) && basename(real).startsWith(GUARD_PREFIX)
  } catch {
    return false
  }
}

export function createDuetChannel(host: DuetHost) {
  let state: DuetState = 'off'
  let opening: Promise<Result> | null = null
  /** The newest watch. A watch loop stops at its next step once a newer watch or a close has replaced it. */
  let generation = 0
  /** Operations that change the saved channel run one at a time, in order. */
  let chain: Promise<unknown> = Promise.resolve()
  let inFlight = 0
  /** The create that timed out and has not answered yet, with whether the person has asked to close it meanwhile. */
  let pendingCreate: { dir: string; closeRequested: boolean } | null = null
  const wait = host.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  const removeFolder = host.removeDir ?? ((dir: string) => rmSync(dir, { recursive: true, force: true }))
  const callMs = host.callTimeoutMs ?? CALL_MS

  /** Waits at most `ms` for `answer`. The answer itself is not cancelled: it may still arrive later. */
  function withTimeout(answer: Promise<unknown>, ms: number): Promise<unknown> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new CallTimeout('the host did not answer in time')), ms)
    })
    return Promise.race([answer, late]).finally(() => clearTimeout(timer))
  }

  /** Every host call waits at most callMs. A call that does not answer in time rejects with CallTimeout. */
  function call(method: string, params?: unknown): Promise<unknown> {
    return withTimeout(host.call(method, params), callMs)
  }

  interface Result {
    ok: boolean
    message: string
    state: DuetState
  }

  function set(next: DuetState) {
    if (next === state) return
    state = next
    host.post(next)
  }

  /** Runs one operation at a time, in order. A call made while another runs waits for it, so a close that comes
   *  during an open is applied after that open. */
  function serial<T>(run: () => Promise<T>): Promise<T> {
    inFlight++
    const result = chain.then(run)
    // The count drops inside the callbacks of `result` itself, so it is already right when a caller that awaits
    // `result` continues.
    const settled = result.then(
      () => {
        inFlight--
      },
      () => {
        inFlight--
      }
    )
    chain = settled
    return result
  }

  async function settings(): Promise<Record<string, unknown>> {
    try {
      const answer = (await call('settings.get')) as { settings?: Record<string, unknown> } | null
      return answer?.settings ?? {}
    } catch {
      return {}
    }
  }

  /** The workspace named exactly `name`. Required: an empty name is an error, never the focused workspace, so the
   *  channel cannot open inside a project the person did not choose. Names are compared as they are. */
  async function workspaceId(name: string): Promise<string> {
    if (name.trim() === '') throw new DuetError('noWorkspace')
    const { workspaces } = (await call('workspace.list')) as { workspaces: { id: string; name: string }[] }
    const hits = workspaces.filter((w) => w.name === name)
    if (hits.length === 1) return hits[0].id
    throw new DuetError(hits.length ? 'workspaceAmbiguous' : 'workspaceMissing')
  }

  /** True only when the workspace's terminal list is complete and does not contain the terminal. */
  async function provenGone(terminalId: string): Promise<boolean> {
    const workspace = await host.storageGet(WORKSPACE_KEY)
    if (typeof workspace !== 'string') return false
    try {
      const { terminals, truncated } = (await call('terminal.list', { workspaceId: workspace })) as {
        terminals: { id: string }[]
        truncated: boolean
      }
      return !truncated && !terminals.some((t) => t.id === terminalId)
    } catch {
      return false
    }
  }

  async function pendingDirs(): Promise<string[]> {
    const value = await host.storageGet(PENDING_KEY)
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []
  }

  /** Tries to remove every folder waiting for removal. A folder that fails stays on the list, so the next
   *  open or close tries again. A folder that is not a guard folder is dropped and logged, never deleted. */
  async function sweep() {
    const list = await pendingDirs()
    if (!list.length) return
    const keep: string[] = []
    for (const dir of list) {
      if (!isGuardFolder(dir)) {
        host.log('duet: refused to remove a folder that is not a Duet guard folder')
        continue
      }
      try {
        removeFolder(dir)
      } catch (error) {
        host.log('duet: could not remove a guard folder, will retry: ' + (error instanceof Error ? error.message : String(error)))
        keep.push(dir)
      }
    }
    if (keep.length) await host.storageSet(PENDING_KEY, keep)
    else await host.storageDelete(PENDING_KEY).catch(() => undefined)
  }

  /** Clears the saved record and queues its folder for removal, but only when the saved terminal is `terminalId`
   *  (null means none is saved) and, when `dir` is given, the saved folder is `dir`. Anything else belongs to
   *  another channel and is left alone. Call only inside serial(), or from open and close, which already are. */
  async function forgetRecordNow(terminalId: string | null, dir?: string): Promise<boolean> {
    if (((await host.storageGet(DUET_KEY)) ?? null) !== terminalId) return false
    const savedDir = (await host.storageGet(DIR_KEY)) ?? null
    if (dir !== undefined && savedDir !== dir) return false
    const list = await pendingDirs()
    if (typeof savedDir === 'string' && !list.includes(savedDir)) list.push(savedDir)
    if (list.length) await host.storageSet(PENDING_KEY, list)
    await host.storageDelete(DIR_KEY).catch(() => undefined)
    await host.storageDelete(WORKSPACE_KEY).catch(() => undefined)
    await host.storageDelete(DUET_KEY).catch(() => undefined)
    await sweep()
    return true
  }

  /** The saved terminal and its newest output, or null when none is saved. A failed read is not proof the terminal
   *  is gone: lines is null and the channel stays tracked until the workspace list shows it is gone. Call only
   *  inside serial(). */
  async function saved(): Promise<{ terminalId: string; lines: string[] | null } | null> {
    const value = await host.storageGet(DUET_KEY)
    if (typeof value !== 'string') return null
    try {
      const { lines } = (await call('terminal.read', { terminalId: value, maxLines: 200 })) as { lines: string[] }
      return { terminalId: value, lines }
    } catch {
      if (await provenGone(value)) {
        await forgetRecordNow(value)
        return null
      }
      return { terminalId: value, lines: null }
    }
  }

  /** Watches a new terminal until it is ready, missing or old. Every step checks that this watch is still the newest,
   *  so a stale loop never changes the badge or clears a newer channel's record. */
  async function watch(terminalId: string, dir?: string) {
    const mine = ++generation
    const current = () => mine === generation
    let asked: DuetState | '' = ''
    for (let i = 0; i < WATCH_TRIES; i++) {
      await wait(WATCH_MS)
      if (!current()) return
      let lines: string[]
      try {
        ;({ lines } = (await call('terminal.read', { terminalId, maxLines: 200 })) as { lines: string[] })
      } catch {
        if (!current()) return
        if (await provenGone(terminalId)) {
          await serial(() => forgetRecordNow(terminalId, dir))
          if (current()) set('off')
          return
        }
        continue
      }
      if (!current()) return
      const next = readDuetState(lines)
      set(next)
      if (DUET_ASKS.includes(next) && asked !== next) {
        asked = next
        await call('terminal.focus', { terminalId }).catch(() => undefined)
      }
      if (!current()) return
      if (next === 'ready' || next === 'missing' || next === 'old') return
    }
  }

  /** Ends a pending create: its folder goes to the removal queue. Call only when the folder is no longer in use. */
  async function clearPending(dir: string) {
    pendingCreate = null
    await host.storageDelete(CREATE_KEY).catch(() => undefined)
    await host.storageSet(PENDING_KEY, [...(await pendingDirs()), dir]).catch(() => undefined)
    await sweep().catch(() => undefined)
  }

  /** The timed-out create answered after all. Only the terminal id that create returned is used. If the person has
   *  asked to close meanwhile, or another channel is recorded, that terminal is closed, and its folder is removed
   *  only after the close succeeds. Otherwise the terminal is adopted as this channel. */
  function lateCreated(terminalId: string, dir: string, workspace: string): Promise<unknown> {
    return serial(async () => {
      const closeAsked = pendingCreate !== null && pendingCreate.dir === dir && pendingCreate.closeRequested
      pendingCreate = null
      const newer = (await host.storageGet(DUET_KEY)) != null
      if (closeAsked || newer) {
        try {
          await call('terminal.close', { terminalId })
        } catch {
          // The terminal may still be running, so its folder and the pending record are kept. Closing again
          // (with the record kept) is the person's choice, after checking Orca.
          host.log('duet: a late terminal could not be closed; it may still be running')
          return
        }
        await clearPending(dir)
        return
      }
      await host.storageSet(DIR_KEY, dir)
      await host.storageSet(DUET_KEY, terminalId)
      await host.storageSet(WORKSPACE_KEY, workspace)
      await host.storageDelete(CREATE_KEY).catch(() => undefined)
      set('starting')
      void watch(terminalId, dir)
    }).catch((error) => {
      host.log('duet: a late terminal.create answer could not be handled: ' + String(error))
    })
  }

  /** The timed-out create failed after all, so nothing opened: its folder is removed. */
  function lateFailed(dir: string): Promise<unknown> {
    return serial(() => clearPending(dir))
  }

  async function openOnce(firstMate: string): Promise<Result> {
    try {
      // A create that is still unconfirmed blocks a second open: its terminal may still be opening.
      if (pendingCreate !== null || typeof (await host.storageGet(CREATE_KEY)) === 'string') {
        throw new DuetError('createUnknown')
      }
      const running = await saved()
      if (running) {
        const stale = running.lines ? readDuetState(running.lines) : null
        if (stale !== 'missing' && stale !== 'old') {
          if (running.lines) set(readDuetState(running.lines))
          await call('terminal.focus', { terminalId: running.terminalId }).catch(() => undefined)
          return { ok: true, message: 'shown', state }
        }
        // claude was missing or too old in that terminal. Close it before opening a new one, so a retry after
        // the fix does not leave two. If it cannot be closed, say so and open nothing.
        try {
          await call('terminal.close', { terminalId: running.terminalId })
        } catch {
          if (!(await provenGone(running.terminalId))) return { ok: false, message: 'closeFailed', state }
        }
        generation++
        await forgetRecordNow(running.terminalId)
      }
      const cfg = await settings()
      const target = await workspaceId(String(cfg[DUET_SETTINGS.workspace] ?? ''))
      const configured = String(cfg[DUET_SETTINGS.bossBot] ?? '')
      let boss = ''
      if (configured.trim() !== '') {
        boss = validBoss(configured)
        if (!boss) throw new DuetError('badBoss')
      } else {
        boss = validBoss(firstMate) || validBoss(await host.storageGet(MATE_KEY))
      }
      if (!boss) throw new DuetError('noBoss')
      // A folder left from an earlier channel, with no terminal saved, goes to the removal queue first.
      if (!running) await forgetRecordNow(null)
      await sweep()
      const orca = host.orcaPath ? host.orcaPath() : resolveOrca()
      let guard: { dir: string; settings: string }
      try {
        guard = host.writeGuard ? host.writeGuard(boss, orca) : writeGuardDir(boss, orca)
      } catch (error) {
        // A folder that was created but not written is queued, so it is not left behind.
        if (error instanceof DuetError && error.dir) {
          await host.storageSet(PENDING_KEY, [...(await pendingDirs()), error.dir]).catch(() => undefined)
          await sweep().catch(() => undefined)
        }
        throw error
      }
      let terminalId: string
      let raw: Promise<unknown> | null = null
      try {
        raw = host.call('terminal.create', {
          workspaceId: target,
          title: 'Duet',
          command: channelCommand(String(cfg[DUET_SETTINGS.sessionName] ?? ''), guard.settings)
        })
        ;({ terminalId } = (await withTimeout(raw, callMs)) as { terminalId: string })
      } catch (error) {
        if (!(error instanceof CallTimeout) || raw === null) {
          await host.storageSet(PENDING_KEY, [...(await pendingDirs()), guard.dir])
          await sweep()
          throw error
        }
        // No answer yet, so it is not known whether a terminal opened. The folder stays and the open is pending.
        // Only the late answer of this same create decides the next step (lateCreated, lateFailed). The list of
        // terminals is never used to claim a terminal, because another terminal may have been opened meanwhile.
        pendingCreate = { dir: guard.dir, closeRequested: false }
        await host.storageSet(CREATE_KEY, guard.dir).catch(() => undefined)
        raw.then(
          (answer) => {
            const id = (answer as { terminalId?: unknown } | null)?.terminalId
            // Without an id there is no terminal to act on, so the folder is kept and the record stays.
            if (typeof id !== 'string' || id === '') return host.log('duet: a late terminal.create answer had no terminal id')
            return lateCreated(id, guard.dir, target)
          },
          () => lateFailed(guard.dir)
        )
        throw new DuetError('createUnknown')
      }
      try {
        await host.storageSet(DIR_KEY, guard.dir)
        await host.storageSet(DUET_KEY, terminalId)
        await host.storageSet(WORKSPACE_KEY, target)
      } catch (error) {
        // The terminal runs but is not fully saved. If it closes, forget what was saved and queue its folder.
        // If it does not close, the saved keys stay, so the terminal is still tracked.
        try {
          await call('terminal.close', { terminalId })
          await host.storageDelete(DIR_KEY).catch(() => undefined)
          await host.storageDelete(DUET_KEY).catch(() => undefined)
          await host.storageDelete(WORKSPACE_KEY).catch(() => undefined)
          await host.storageSet(PENDING_KEY, [...(await pendingDirs()), guard.dir]).catch(() => undefined)
          await sweep().catch(() => undefined)
        } catch {
          host.log('duet: the new terminal could not be closed after a save failure; it stays tracked')
        }
        throw error
      }
      set('starting')
      await call('terminal.focus', { terminalId }).catch(() => undefined)
      void watch(terminalId, guard.dir)
      return { ok: true, message: 'starting', state }
    } catch (error) {
      const code = error instanceof DuetError ? error.message : 'openFailed'
      host.log('duet: ' + (error instanceof Error ? error.message : String(error)))
      return { ok: false, message: code, state }
    }
  }

  /** Opens the channel, or shows its terminal when it is already open. Calls that overlap share one open.
   *  The boss bot is the setting, else `firstMate`, else the first mate remembered by the panel. */
  function open(firstMate = ''): Promise<Result> {
    if (opening) return opening
    const op: Promise<Result> = serial(() => openOnce(firstMate)).finally(() => {
      if (opening === op) opening = null
    })
    opening = op
    return op
  }

  /** The panel tells the worker which pinned bot is the first mate, so the command palette can use it. */
  function rememberFirstMate(name: string) {
    const boss = validBoss(name)
    if (boss) void host.storageSet(MATE_KEY, boss)
  }

  /** Closes the saved terminal. It waits for an open that is still running, so the terminal that open creates is
   *  closed too. A watch of the closed terminal is stopped before its record is cleared. */
  function close(): Promise<Result> {
    // A close asked for now runs before any open asked later, so a later open does not share an earlier open's result.
    opening = null
    return serial(async (): Promise<Result> => {
      if (pendingCreate !== null) {
        // The create has not answered. Its terminal, if it opens, is closed when the answer comes (lateCreated).
        pendingCreate.closeRequested = true
        set('off')
        return { ok: true, message: 'closed', state }
      }
      const persisted = await host.storageGet(CREATE_KEY)
      if (typeof persisted === 'string') {
        // Left by an unconfirmed create before a restart. The person closes it after checking Orca, so its folder
        // is removed now. A terminal that did open is then not tracked and has to be closed in Orca.
        await clearPending(persisted)
        set('off')
        return { ok: true, message: 'closed', state }
      }
      const running = await saved()
      if (running) {
        try {
          await call('terminal.close', { terminalId: running.terminalId })
        } catch {
          if (!(await provenGone(running.terminalId))) return { ok: false, message: 'closeFailed', state }
        }
        generation++
        await forgetRecordNow(running.terminalId)
      } else {
        generation++
        await forgetRecordNow(null)
      }
      await sweep()
      set('off')
      return { ok: true, message: 'closed', state }
    })
  }

  /** Checks that the saved terminal is still there, so the badge does not lie. A failed read keeps the last badge
   *  instead of turning it off. It never clears a record that belongs to another channel: it reads the saved
   *  terminal first, and when the record has changed meanwhile it does nothing. */
  async function refresh(): Promise<DuetState> {
    if (inFlight > 0) return state
    const terminalId = await host.storageGet(DUET_KEY)
    if (typeof terminalId !== 'string') {
      if (inFlight === 0) set('off')
      return state
    }
    const dirValue = await host.storageGet(DIR_KEY)
    const dir = typeof dirValue === 'string' ? dirValue : undefined
    let lines: string[]
    try {
      ;({ lines } = (await call('terminal.read', { terminalId, maxLines: 200 })) as { lines: string[] })
    } catch {
      if (!(await provenGone(terminalId))) return state
      await serial(() => forgetRecordNow(terminalId, dir))
      if (inFlight === 0 && ((await host.storageGet(DUET_KEY)) ?? null) === null) set('off')
      return state
    }
    if (inFlight > 0 || (await host.storageGet(DUET_KEY)) !== terminalId) return state
    set(readDuetState(lines))
    return state
  }

  return { open, close, refresh, state: () => state, rememberFirstMate }
}
