// Duet channel: an Orca terminal running `claude remote-control`, so Claude Duet can reach Orca and
// the boss bot through that Claude Code session. The panel shows it as a badge on the first mate's avatar.
//
// Why terminal.create and not agent.launch: agent.launch takes only an agent name, with no room for
// the `remote-control` subcommand or `--settings`. Why not terminal.sendText with /remote-control:
// sendText refuses terminals outside the focused workspace.
// The terminal outlives the idle worker: Orca reaps an idle worker after 5 minutes but keeps the
// terminals a plugin opened until the plugin is disabled or removed (plugin-opened-terminals.ts).
import { mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export type DuetState = 'off' | 'starting' | 'ready' | 'trust' | 'consent' | 'spawn' | 'missing' | 'old'

export const DUET_KEY = 'duet.terminal'
export const DUET_SETTINGS = {
  workspace: 'duetWorkspace',
  bossBot: 'duetBossBot',
  sessionName: 'duetSessionName',
  permissions: 'duetPermissions'
} as const
const DEFAULT_SESSION = 'Orca Boss Channel'
const WATCH_MS = 3000
const WATCH_TRIES = 40

/** Keep only characters that PowerShell and bash read as plain text inside double quotes. */
export function cleanArg(text: unknown): string {
  return String(text ?? '').replace(/["`$\\\r\n]/g, '').trim()
}

/** Read-only plus mail to the boss bot. `dontAsk` refuses every tool not allowed here instead of
 *  waiting for a person to press Allow, so a remote Duet thread never hangs on a prompt. */
export function bossOnlySettings(bossBot: string) {
  const boss = cleanArg(bossBot)
  return {
    disableAutoMode: 'disable',
    permissions: {
      defaultMode: 'dontAsk',
      allow: [
        'Read',
        'Glob',
        'Grep',
        'Read(~/.orca/bots/**)',
        'Bash(orca bot list:*)',
        'Bash(orca bot chats:*)',
        'Bash(orca bot asks:*)',
        'Bash(orca bot item list:*)',
        'Bash(orca bot item show:*)',
        'Bash(orca worktree ps:*)',
        'Bash(orca status:*)',
        ...(boss ? [`Bash(orca orchestration send --to bot:${boss} :*)`] : []),
        'Bash(orca orchestration check:*)'
      ],
      deny: ['Edit', 'Write', 'NotebookEdit', 'WebFetch', 'WebSearch']
    }
  }
}

/** The command the terminal runs. No `--settings` when settingsPath is null. */
export function channelCommand(sessionName: string, settingsPath: string | null): string {
  const name = cleanArg(sessionName) || DEFAULT_SESSION
  const parts = ['claude', 'remote-control', '--name', `"${name}"`, '--spawn', 'same-dir']
  if (settingsPath) parts.push('--settings', `"${settingsPath.replace(/["`$]/g, '')}"`)
  return parts.join(' ')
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
  /** Localized text for a code (a DuetState that needs the person, or a DuetError code). */
  text(code: string): string
  /** Writes the settings file and returns its path. The default writes to the temp folder. */
  writeSettings?(json: string): string
  wait?(ms: number): Promise<void>
}

export function writeTempSettings(json: string): string {
  const dir = join(tmpdir(), 'orca-captain-room-duet')
  mkdirSync(dir, { recursive: true })
  const path = join(dir, 'settings.json')
  writeFileSync(path, json)
  return path
}

export function createDuetChannel(host: DuetHost) {
  let state: DuetState = 'off'
  let watching = false
  const wait = host.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))

  function set(next: DuetState) {
    if (next === state) return
    state = next
    host.post(next)
  }
  const notify = (code: string) =>
    host.call('notifications.show', { title: host.text('title'), body: host.text(code) }).catch(() => undefined)

  async function settings(): Promise<Record<string, unknown>> {
    try {
      const answer = (await host.call('settings.get')) as { settings?: Record<string, unknown> } | null
      return answer?.settings ?? {}
    } catch {
      return {}
    }
  }

  async function workspaceId(name: string): Promise<string> {
    if (name) {
      const { workspaces } = (await host.call('workspace.list')) as { workspaces: { id: string; name: string }[] }
      const hits = workspaces.filter((w) => w.name === name)
      if (hits.length === 1) return hits[0].id
      throw new DuetError(hits.length ? 'workspaceAmbiguous' : 'workspaceMissing')
    }
    const context = (await host.call('workspace.readContext')) as { workspaceId?: string } | null
    if (!context?.workspaceId) throw new DuetError('noWorkspace')
    return context.workspaceId
  }

  /** The saved terminal and its newest output, or null when it is gone. */
  async function saved(): Promise<{ terminalId: string; lines: string[] } | null> {
    const value = await host.storageGet(DUET_KEY)
    if (typeof value !== 'string') return null
    try {
      const { lines } = (await host.call('terminal.read', { terminalId: value, maxLines: 200 })) as { lines: string[] }
      return { terminalId: value, lines }
    } catch {
      await host.storageDelete(DUET_KEY).catch(() => undefined)
      return null
    }
  }

  async function watch(terminalId: string) {
    if (watching) return
    watching = true
    let asked: DuetState | '' = ''
    try {
      for (let i = 0; i < WATCH_TRIES; i++) {
        await wait(WATCH_MS)
        let lines: string[]
        try {
          ;({ lines } = (await host.call('terminal.read', { terminalId, maxLines: 200 })) as { lines: string[] })
        } catch {
          set('off')
          return
        }
        const next = readDuetState(lines)
        set(next)
        if (DUET_ASKS.includes(next) && asked !== next) {
          asked = next
          await notify(next)
          await host.call('terminal.focus', { terminalId }).catch(() => undefined)
        }
        if (next === 'ready' || next === 'missing' || next === 'old') return
      }
    } finally {
      watching = false
    }
  }

  /** Opens the channel, or shows its terminal when it is already open. `firstMate` is the name of
   *  the panel's first pinned bot, used as the boss bot unless the setting names another. */
  async function open(firstMate = ''): Promise<{ ok: boolean; message: string; state: DuetState }> {
    try {
      const running = await saved()
      if (running) {
        set(readDuetState(running.lines))
        await host.call('terminal.focus', { terminalId: running.terminalId }).catch(() => undefined)
        return { ok: true, message: 'duetShown', state }
      }
      const cfg = await settings()
      const target = await workspaceId(cleanArg(cfg[DUET_SETTINGS.workspace]))
      const boss = cleanArg(cfg[DUET_SETTINGS.bossBot]) || cleanArg(firstMate)
      const settingsPath =
        cfg[DUET_SETTINGS.permissions] === 'claude-default'
          ? null
          : (host.writeSettings ?? writeTempSettings)(JSON.stringify(bossOnlySettings(boss), null, 2))
      const command = channelCommand(String(cfg[DUET_SETTINGS.sessionName] ?? ''), settingsPath)
      const { terminalId } = (await host.call('terminal.create', { workspaceId: target, title: 'Duet', command })) as {
        terminalId: string
      }
      await host.storageSet(DUET_KEY, terminalId)
      set('starting')
      await host.call('terminal.focus', { terminalId }).catch(() => undefined)
      void watch(terminalId)
      return { ok: true, message: 'duetStarting', state }
    } catch (error) {
      const code = error instanceof DuetError ? error.message : 'openFailed'
      host.log('duet: ' + (error instanceof Error ? error.message : String(error)))
      await notify(code)
      return { ok: false, message: code, state }
    }
  }

  async function close(): Promise<{ ok: boolean; message: string; state: DuetState }> {
    const running = await saved()
    if (running) await host.call('terminal.close', { terminalId: running.terminalId }).catch(() => undefined)
    await host.storageDelete(DUET_KEY).catch(() => undefined)
    set('off')
    return { ok: true, message: 'duetClosed', state }
  }

  /** Checks that the saved terminal is still there, so the light does not lie. */
  async function refresh(): Promise<DuetState> {
    if (watching) return state
    const running = await saved().catch(() => null)
    set(running ? readDuetState(running.lines) : 'off')
    return state
  }

  return { open, close, refresh, state: () => state }
}
