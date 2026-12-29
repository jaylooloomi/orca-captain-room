// Duet channel: an Orca terminal running `claude remote-control`, so Claude Duet can reach Orca and
// the boss bot through that Claude Code session. The panel shows its light beside the first mate.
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
import { lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join } from 'node:path'
import { guardSettings, hookSource, slash, validBoss, wrapperSource } from './duet-guard'

export type DuetState = 'off' | 'starting' | 'ready' | 'trust' | 'consent' | 'spawn' | 'missing' | 'old'

export const DUET_KEY = 'duet.terminal'
const WORKSPACE_KEY = 'duet.workspace'
const DIR_KEY = 'duet.guardDir'
const PENDING_KEY = 'duet.pendingDirs'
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

/** What the terminal's output says about the channel. */
export function readDuetState(lines: string[]): DuetState {
  const text = lines.join('\n')
  if (/Trust .*\[y\/N\]/i.test(text)) return 'trust'
  if (/Enable Remote Control\?/i.test(text)) return 'consent'
  if (/Spawn mode for this project/i.test(text)) return 'spawn'
  if (/not recognized|command not found|\u7121\u6cd5\u8fa8\u8b58/i.test(text)) return 'missing'
  if (/unknown option/i.test(text)) return 'old'
  if (/https:\/\/claude\.ai\/code\S*/.test(text)) return 'ready'
  return 'starting'
}

/** The states that need the person at the terminal; status-label.ts has their text. */
export const DUET_ASKS: readonly DuetState[] = ['trust', 'consent', 'spawn', 'missing', 'old']

/** A failure the person can act on, as a code; status-label.ts has its text. */
export class DuetError extends Error {}

export interface DuetHost {
  call(method: string, params?: unknown): Promise<unknown>
  storageGet(key: string): Promise<unknown>
  storageSet(key: string, value: unknown): Promise<unknown>
  storageDelete(key: string): Promise<unknown>
  post(state: DuetState): void
  log(message: string): void
  /** Localized text for a code (a DuetState that needs the person, or a message code). */
  text(code: string): string
  /** Writes the private guard folder for a boss bot. The default writes to a fresh temp folder. */
  writeGuard?(boss: string): { dir: string; settings: string }
  /** Removes a guard folder. Only called for folders isGuardFolder accepts. */
  removeDir?(dir: string): void
  wait?(ms: number): Promise<void>
}

const guardNames = ['settings.json', 'duet-orca.js', 'duet-guard.js'] as const

function expectedGuard(dir: string, boss: string): Record<(typeof guardNames)[number], string> {
  const g = guardSettings(slash(dir), boss)
  return { 'settings.json': g.json, 'duet-orca.js': wrapperSource(boss), 'duet-guard.js': hookSource(boss, g.wrapper) }
}

/** Creates a new private folder with the guard files, then reads them back. A mismatch is an error. */
export function writeGuardDir(boss: string, dir: string = mkdtempSync(join(tmpdir(), GUARD_PREFIX))): { dir: string; settings: string } {
  const expected = expectedGuard(dir, boss)
  for (const name of guardNames) writeFileSync(join(dir, name), expected[name], { mode: 0o600 })
  if (!guardFilesMatch(dir, boss)) throw new DuetError('openFailed')
  return { dir: slash(dir), settings: slash(join(dir, 'settings.json')) }
}

/** True when the guard folder still holds exactly the files this boss bot needs. */
export function guardFilesMatch(dir: string, boss: string): boolean {
  const expected = expectedGuard(dir, boss)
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
  let watching = false
  let opening: Promise<Result> | null = null
  const wait = host.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  const removeFolder = host.removeDir ?? ((dir: string) => rmSync(dir, { recursive: true, force: true }))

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

  async function settings(): Promise<Record<string, unknown>> {
    try {
      const answer = (await host.call('settings.get')) as { settings?: Record<string, unknown> } | null
      return answer?.settings ?? {}
    } catch {
      return {}
    }
  }

  /** The workspace named exactly `name`, or the focused one when `name` is empty. Names are compared as they are. */
  async function workspaceId(name: string): Promise<string> {
    if (name.trim() !== '') {
      const { workspaces } = (await host.call('workspace.list')) as { workspaces: { id: string; name: string }[] }
      const hits = workspaces.filter((w) => w.name === name)
      if (hits.length === 1) return hits[0].id
      throw new DuetError(hits.length ? 'workspaceAmbiguous' : 'workspaceMissing')
    }
    const context = (await host.call('workspace.readContext')) as { workspaceId?: string } | null
    if (!context?.workspaceId) throw new DuetError('noWorkspace')
    return context.workspaceId
  }

  /** True only when the workspace's terminal list is complete and does not contain the terminal. */
  async function provenGone(terminalId: string): Promise<boolean> {
    const workspace = await host.storageGet(WORKSPACE_KEY)
    if (typeof workspace !== 'string') return false
    try {
      const { terminals, truncated } = (await host.call('terminal.list', { workspaceId: workspace })) as {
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

  /** Forgets the saved terminal, queues its guard folder for removal, and tries the queue now. */
  async function forget() {
    const list = await pendingDirs()
    const dir = await host.storageGet(DIR_KEY)
    if (typeof dir === 'string' && !list.includes(dir)) list.push(dir)
    if (list.length) await host.storageSet(PENDING_KEY, list)
    await host.storageDelete(DIR_KEY).catch(() => undefined)
    await host.storageDelete(WORKSPACE_KEY).catch(() => undefined)
    await host.storageDelete(DUET_KEY).catch(() => undefined)
    await sweep()
  }

  /** The saved terminal and its newest output. A failed read is not proof the terminal is gone:
   *  lines is null and the channel stays tracked until the workspace list shows it is gone. */
  async function saved(): Promise<{ terminalId: string; lines: string[] | null } | null> {
    const value = await host.storageGet(DUET_KEY)
    if (typeof value !== 'string') return null
    try {
      const { lines } = (await host.call('terminal.read', { terminalId: value, maxLines: 200 })) as { lines: string[] }
      return { terminalId: value, lines }
    } catch {
      if (await provenGone(value)) {
        await forget()
        return null
      }
      return { terminalId: value, lines: null }
    }
  }

  async function watch(terminalId: string) {
    if (watching) return
    watching = true
    let asked: DuetState | '' = ''
    try {
      for (let i = 0; i < WATCH_TRIES; i++) {
        await wait(WATCH_MS)
        let lines: string[] | null = null
        try {
          ;({ lines } = (await host.call('terminal.read', { terminalId, maxLines: 200 })) as { lines: string[] })
        } catch {
          if (await provenGone(terminalId)) {
            await forget()
            set('off')
            return
          }
          continue
        }
        const next = readDuetState(lines)
        set(next)
        if (DUET_ASKS.includes(next) && asked !== next) {
          asked = next
          await host.call('terminal.focus', { terminalId }).catch(() => undefined)
        }
        if (next === 'ready' || next === 'missing' || next === 'old') return
      }
    } finally {
      watching = false
    }
  }

  async function openOnce(firstMate: string): Promise<Result> {
    try {
      const running = await saved()
      if (running) {
        if (running.lines) set(readDuetState(running.lines))
        await host.call('terminal.focus', { terminalId: running.terminalId }).catch(() => undefined)
        return { ok: true, message: 'shown', state }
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
      // A folder left from an earlier channel goes to the removal queue first, so it is not lost.
      if ((await host.storageGet(DIR_KEY)) !== null) await forget()
      else await sweep()
      const guard = (host.writeGuard ?? ((b: string) => writeGuardDir(b)))(boss)
      let terminalId: string
      try {
        ;({ terminalId } = (await host.call('terminal.create', {
          workspaceId: target,
          title: 'Duet',
          command: channelCommand(String(cfg[DUET_SETTINGS.sessionName] ?? ''), guard.settings)
        })) as { terminalId: string })
      } catch (error) {
        await host.storageSet(PENDING_KEY, [...(await pendingDirs()), guard.dir])
        await sweep()
        throw error
      }
      await host.storageSet(DUET_KEY, terminalId)
      await host.storageSet(WORKSPACE_KEY, target)
      await host.storageSet(DIR_KEY, guard.dir)
      set('starting')
      await host.call('terminal.focus', { terminalId }).catch(() => undefined)
      void watch(terminalId)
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
    opening = openOnce(firstMate).finally(() => {
      opening = null
    })
    return opening
  }

  /** The panel tells the worker which pinned bot is the first mate, so the command palette can use it. */
  function rememberFirstMate(name: string) {
    const boss = validBoss(name)
    if (boss) void host.storageSet(MATE_KEY, boss)
  }

  async function close(): Promise<Result> {
    const running = await saved()
    if (running) {
      try {
        await host.call('terminal.close', { terminalId: running.terminalId })
      } catch {
        if (!(await provenGone(running.terminalId))) return { ok: false, message: 'closeFailed', state }
      }
    }
    await forget()
    set('off')
    return { ok: true, message: 'closed', state }
  }

  /** Checks that the saved terminal is still there, so the light does not lie. A failed read keeps the
   *  last light instead of turning it off. */
  async function refresh(): Promise<DuetState> {
    if (watching) return state
    const running = await saved().catch(() => null)
    if (!running) set('off')
    else if (running.lines) set(readDuetState(running.lines))
    return state
  }

  return { open, close, refresh, state: () => state, rememberFirstMate }
}
