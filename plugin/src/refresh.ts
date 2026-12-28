// The refresh logic, with every side effect injected so it can be tested without Orca.
// The worker wires the real CLI, host API, storage and timers into `createRefresher`.
import type { BotFolder } from './io'
import type { GroupRead } from './io'
import { avatarKeyOf } from './io'
import {
  busyWorkspaceIds,
  parseAgents,
  parseBotList,
  parseGroupRows,
  parseHostAgents,
  parseItems,
  parseWorktreeBots,
  type BotInfo,
  type Envelope,
  type GroupRecord
} from './parse'
import { buildSnapshot } from './snapshot'
import type { MailItem, Snapshot, WorkerRow } from './model'

const MINUTE = 60_000
export const PANEL_IDLE_MS = 5 * MINUTE
export const OPEN_CLI_MS = 30 * MINUTE
export const CLOSED_CLI_MS = 60 * MINUTE
export const STRUCTURE_MS = 60 * MINUTE
export const EVENT_DEBOUNCE_MS = 5_000
export const EVENT_MIN_GAP_MS = 60_000
export const HOST_MAX_WORKSPACES = 8
export const GROUP_CACHE_KEY = 'groups.cache'

export interface RefreshDeps {
  cli(args: string[]): Promise<Envelope>
  readGroups(): Promise<GroupRead>
  scanFolders(): BotFolder[]
  hostCall(method: string, params: Record<string, unknown>): Promise<unknown>
  storageGet(key: string): Promise<unknown>
  storageSet(key: string, value: string): Promise<void>
  setStatus(text: string, tone: 'accent' | 'neutral'): Promise<void>
  post(waiting: number): void
  log(message: string): void
  now(): number
  setTimeout(fn: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
}

export function createRefresher(deps: RefreshDeps) {
  let snapshot: Snapshot | null = null
  let bots: BotInfo[] = []
  let botByWorktree = new Map<string, string>()
  let folders: BotFolder[] = []
  let cliAgents: WorkerRow[] = []
  let hostAgents: WorkerRow[] = []
  let items: MailItem[] = []
  let groupsRead: GroupRecord[] | null = null
  let cachedGroups: GroupRecord[] | null = null
  let notices: string[] = []
  const stamps = { structure: 0, agents: 0, items: 0 }
  let lastPanelSeen = 0
  let lastHostAt = 0
  let eventTimer: unknown = null
  let busy: Promise<void> | null = null
  let queued = false

  const isOpen = (now: number): boolean => now - lastPanelSeen < PANEL_IDLE_MS

  async function loadCachedGroups(): Promise<void> {
    if (cachedGroups) return
    const value = await deps.storageGet(GROUP_CACHE_KEY)
    if (typeof value !== 'string') return
    try {
      const parsed = JSON.parse(value) as { groups?: unknown }
      if (Array.isArray(parsed.groups)) cachedGroups = parsed.groups as GroupRecord[]
    } catch {
      // A damaged cache is ignored; the next good read replaces it.
    }
  }

  async function cliPass(): Promise<boolean> {
    const now = deps.now()
    const open = isOpen(now)
    const cliEvery = open ? OPEN_CLI_MS : CLOSED_CLI_MS
    const structureDue = now - stamps.structure >= STRUCTURE_MS
    const agentsDue = now - stamps.agents >= cliEvery
    const itemsDue = now - stamps.items >= cliEvery
    if (!structureDue && !agentsDue && !itemsDue) return false

    notices = []
    if (structureDue || itemsDue || bots.length === 0) {
      const res = await deps.cli(['bot', 'list'])
      if (res.ok) bots = parseBotList(res.result)
      else notices.push('Bot 清單讀取失敗')
    }
    if (structureDue) {
      const wt = await deps.cli(['worktree', 'ps'])
      if (wt.ok) botByWorktree = parseWorktreeBots(wt.result)
      else notices.push('工作區資料讀取失敗')
      folders = deps.scanFolders()
      stamps.structure = deps.now()
    }
    if (agentsDue) {
      const res = await deps.cli(['agent', 'list'])
      if (res.ok) {
        cliAgents = parseAgents(res.result, botByWorktree)
        stamps.agents = deps.now()
      } else notices.push('worker 清單讀取失敗')
    }
    if (itemsDue) {
      const mail: MailItem[] = []
      for (const bot of bots) {
        const res = await deps.cli(['bot', 'item', 'list', '--bot', bot.name])
        if (res.ok) mail.push(...parseItems(res.result, bot.name))
      }
      items = mail
      stamps.items = deps.now()
    }

    const rows = await deps.readGroups()
    if (rows.ok) {
      groupsRead = parseGroupRows(rows.rows)
      cachedGroups = groupsRead
      await deps.storageSet(GROUP_CACHE_KEY, JSON.stringify({ at: deps.now(), groups: groupsRead }))
    } else {
      groupsRead = null
      await loadCachedGroups()
      notices.push(rows.reason)
    }
    return true
  }

  async function hostPass(): Promise<void> {
    lastHostAt = deps.now()
    try {
      const list = await deps.hostCall('workspace.list', { includeStatus: true })
      const rows: WorkerRow[] = []
      for (const id of busyWorkspaceIds(list).slice(0, HOST_MAX_WORKSPACES)) {
        const res = await deps.hostCall('agents.list', { workspaceId: id })
        rows.push(...parseHostAgents(id, res, botByWorktree))
      }
      hostAgents = rows
    } catch (error) {
      deps.log(`host pass failed: ${error instanceof Error ? error.message : 'unknown'}`)
    }
    await publish()
  }

  async function publish(): Promise<void> {
    const now = deps.now()
    const liveHost = isOpen(now) ? hostAgents : []
    const hostSessions = new Set(liveHost.map((h) => h.sessionId).filter((s): s is string => s !== null))
    const agents = [...liveHost, ...cliAgents.filter((c) => !(c.sessionId && hostSessions.has(c.sessionId)))]
    const avatarKeys = new Map<string, string>()
    for (const folder of folders) {
      const key = avatarKeyOf(folder)
      if (key) avatarKeys.set(folder.id, key)
    }
    snapshot = buildSnapshot({ bots, avatarKeys, groups: groupsRead, cachedGroups, agents, items, notices, now })
    const waiting = snapshot.waiting
    try {
      await deps.setStatus(`等你 ${waiting}`, waiting > 0 ? 'accent' : 'neutral')
    } catch {
      // Desktop only; the panel still shows the count.
    }
    deps.post(waiting)
  }

  function runCli(): Promise<void> {
    if (busy) {
      queued = true
      return busy
    }
    busy = (async () => {
      try {
        const changed = await cliPass()
        if (changed || !snapshot) await publish()
      } catch (error) {
        deps.log(`cli pass failed: ${error instanceof Error ? error.message : 'unknown'}`)
      } finally {
        busy = null
        if (queued) {
          queued = false
          void runCli()
        }
      }
    })()
    return busy
  }

  function onAgentEvent(): void {
    const now = deps.now()
    if (!isOpen(now) || eventTimer !== null) return
    const wait = Math.max(EVENT_DEBOUNCE_MS, EVENT_MIN_GAP_MS - (now - lastHostAt))
    eventTimer = deps.setTimeout(() => {
      eventTimer = null
      void hostPass()
    }, wait)
  }

  /** A panel request: marks the panel open. Returns whether it was open before this call. */
  function touchPanel(): boolean {
    const now = deps.now()
    const wasOpen = isOpen(now)
    lastPanelSeen = now
    return wasOpen
  }

  return {
    runCli,
    hostPass,
    onAgentEvent,
    touchPanel,
    isOpen: () => isOpen(deps.now()),
    snapshot: () => snapshot,
    /** Refreshes what is due; starts a process only for due passes. */
    tick: () => runCli()
  }
}
