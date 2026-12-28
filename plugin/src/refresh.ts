// The refresh logic, with every side effect injected so it can be tested without Orca.
// The worker wires the real CLI, host API, storage and timers into `createRefresher`.
import type { BotFolder, FolderScan, GroupRead } from './io'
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
/** A panel that has not sent a heartbeat for this long counts as closed. The panel sends one every minute. */
export const PANEL_IDLE_MS = 5 * MINUTE
export const OPEN_CLI_MS = 30 * MINUTE
export const CLOSED_CLI_MS = 60 * MINUTE
export const STRUCTURE_MS = 60 * MINUTE
/** After a failed pass the next try waits 5, 10, 20 … minutes, never longer than the normal cadence. */
export const RETRY_BASE_MS = 5 * MINUTE
export const EVENT_DEBOUNCE_MS = 5_000
export const EVENT_MIN_GAP_MS = 60_000
export const HOST_MAX_WORKSPACES = 8
export const GROUP_CACHE_KEY = 'groups.cache'

export const NOTICE_STRUCTURE_STALE = 'Bot 或工作區資料讀取失敗，顯示上次成功的內容'
export const NOTICE_AGENTS_STALE = 'worker 清單讀取失敗，顯示上次成功的內容'
export const NOTICE_ITEMS_STALE = '部分 Bot 的信箱項目讀取失敗，顯示上次成功的內容'
export const NOTICE_ITEMS_UNKNOWN = '信箱項目尚未讀到，「等你」數字不是實際值'
export const NOTICE_HOST_STALE = '即時狀態讀取失敗，顯示上次成功的內容'

export interface RefreshDeps {
  cli(args: string[]): Promise<Envelope>
  readGroups(): Promise<GroupRead>
  scanFolders(): FolderScan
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

type PassKey = 'structure' | 'agents' | 'items'

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'unknown'
}

export function createRefresher(deps: RefreshDeps) {
  let snapshot: Snapshot | null = null
  let bots: BotInfo[] = []
  let botByWorktree = new Map<string, string>()
  let folders: BotFolder[] = []
  let cliAgents: WorkerRow[] = []
  let hostAgents: WorkerRow[] = []
  /** Items per bot name. A bot whose read failed keeps its previous items. */
  let itemsByBot = new Map<string, MailItem[]>()
  let groupsRead: GroupRecord[] | null = null
  let cachedGroups: GroupRecord[] | null = null
  let groupFailure: string | null = null
  let groupsKey = ''
  let hostStale = false
  let itemsAt: number | null = null
  let agentsAt: number | null = null
  const stamps: Record<PassKey, number> = { structure: 0, agents: 0, items: 0 }
  const fails: Record<PassKey, number> = { structure: 0, agents: 0, items: 0 }
  const stale: Record<PassKey, boolean> = { structure: false, agents: false, items: false }
  let lastPanelSeen = 0
  let lastHostAt = 0
  let eventTimer: unknown = null
  let busy: Promise<void> | null = null
  let queued = false

  const isOpen = (now: number): boolean => now - lastPanelSeen < PANEL_IDLE_MS

  /** A pass is due once `cadence` has passed since its stamp; a failure moves the stamp forward (see markFailed). */
  const isDue = (key: PassKey, cadence: number, now: number): boolean => now - stamps[key] >= cadence

  function markOk(key: PassKey, now: number): void {
    stamps[key] = now
    fails[key] = 0
    stale[key] = false
  }

  function markFailed(key: PassKey, cadence: number, now: number): void {
    fails[key] = Math.min(fails[key] + 1, 10)
    const delay = Math.min(cadence, RETRY_BASE_MS * 2 ** (fails[key] - 1))
    // Makes `now - stamp >= cadence` first true after `delay` ms, so the retry waits `delay`.
    stamps[key] = now - cadence + delay
    stale[key] = true
  }

  async function loadCachedGroups(): Promise<void> {
    if (cachedGroups) return
    let value: unknown
    try {
      value = await deps.storageGet(GROUP_CACHE_KEY)
    } catch (error) {
      deps.log(`group cache read failed: ${errorText(error)}`)
      return
    }
    if (typeof value !== 'string') return
    try {
      const parsed = JSON.parse(value) as { groups?: unknown }
      if (Array.isArray(parsed.groups)) cachedGroups = parsed.groups as GroupRecord[]
    } catch {
      deps.log('group cache is damaged; the next good read replaces it')
    }
  }

  /**
   * One pass over whatever is due. The group database is read in-process (no `orca` process), so an
   * open panel re-reads it on every tick and publishes only when it changed; a closed panel reads it
   * only when a CLI pass is due.
   */
  async function cliPass(): Promise<boolean> {
    const now = deps.now()
    const open = isOpen(now)
    const cadence = open ? OPEN_CLI_MS : CLOSED_CLI_MS
    const structureDue = isDue('structure', STRUCTURE_MS, now)
    const agentsDue = isDue('agents', cadence, now)
    const itemsDue = isDue('items', cadence, now)
    const anyDue = structureDue || agentsDue || itemsDue
    if (!anyDue && !open) return false

    let botsOk = true
    if (structureDue || itemsDue) {
      const res = await deps.cli(['bot', 'list'])
      if (res.ok) {
        bots = parseBotList(res.result)
        const names = new Set(bots.map((b) => b.name))
        for (const name of itemsByBot.keys()) if (!names.has(name)) itemsByBot.delete(name)
      } else {
        botsOk = false
      }
    }
    if (structureDue) {
      const wt = await deps.cli(['worktree', 'ps'])
      if (wt.ok) botByWorktree = parseWorktreeBots(wt.result)
      const scan = deps.scanFolders()
      if (scan.ok) folders = scan.folders
      const ok = botsOk && wt.ok && scan.ok
      if (ok) markOk('structure', deps.now())
      else markFailed('structure', STRUCTURE_MS, deps.now())
    }
    if (agentsDue) {
      const res = await deps.cli(['agent', 'list'])
      if (res.ok) {
        cliAgents = parseAgents(res.result, botByWorktree)
        agentsAt = deps.now()
        markOk('agents', agentsAt)
      } else {
        markFailed('agents', cadence, deps.now())
      }
    }
    if (itemsDue) {
      // Without a bot list the items cannot be read, so the pass counts as failed (not as an empty success).
      let allOk = botsOk
      for (const bot of bots) {
        const res = await deps.cli(['bot', 'item', 'list', '--bot', bot.name])
        if (res.ok) itemsByBot.set(bot.name, parseItems(res.result, bot.name))
        else allOk = false
      }
      if (allOk) {
        itemsAt = deps.now()
        markOk('items', itemsAt)
      } else {
        markFailed('items', cadence, deps.now())
      }
    }

    const before = groupsKey
    const rows = await deps.readGroups()
    if (rows.ok) {
      groupsRead = parseGroupRows(rows.rows)
      cachedGroups = groupsRead
      groupFailure = null
      groupsKey = JSON.stringify(groupsRead)
      try {
        await deps.storageSet(GROUP_CACHE_KEY, JSON.stringify({ at: deps.now(), groups: groupsRead }))
      } catch (error) {
        deps.log(`group cache write failed: ${errorText(error)}`)
      }
    } else {
      groupsRead = null
      groupFailure = rows.reason
      groupsKey = `fail:${rows.reason}`
      await loadCachedGroups()
    }
    return anyDue || groupsKey !== before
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
      hostStale = false
    } catch (error) {
      // The last good host rows stay; the panel says they are old.
      hostStale = true
      deps.log(`host pass failed: ${errorText(error)}`)
    }
    await publish()
  }

  function notices(): string[] {
    const out: string[] = []
    if (stale.structure) out.push(NOTICE_STRUCTURE_STALE)
    if (stale.agents) out.push(NOTICE_AGENTS_STALE)
    if (stale.items) out.push(itemsAt === null ? NOTICE_ITEMS_UNKNOWN : NOTICE_ITEMS_STALE)
    if (hostStale) out.push(NOTICE_HOST_STALE)
    if (groupFailure) out.push(groupFailure)
    return out
  }

  /** What the status bar says: unknown until the mail was read once, and marked when the data is old. */
  function statusText(waiting: number): string {
    if (itemsAt === null) return '等你 ?（尚未讀到）'
    if (stale.items) return `等你 ${waiting}（資料舊）`
    return `等你 ${waiting}`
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
    snapshot = buildSnapshot({
      bots,
      avatarKeys,
      groups: groupsRead,
      cachedGroups,
      agents,
      items: [...itemsByBot.values()].flat(),
      notices: notices(),
      itemsAt,
      agentsAt,
      now
    })
    const waiting = snapshot.waiting
    try {
      await deps.setStatus(statusText(waiting), waiting > 0 && itemsAt !== null ? 'accent' : 'neutral')
    } catch (error) {
      // Desktop only; the panel still shows the count. Logged, not silent.
      deps.log(`status bar update failed: ${errorText(error)}`)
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
        deps.log(`cli pass failed: ${errorText(error)}`)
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

  /** The panel's heartbeat: moves the idle clock forward. Starts no process. */
  function heartbeat(): void {
    lastPanelSeen = deps.now()
  }

  /** A panel request: marks the panel open. Returns whether it was open before this call. */
  function touchPanel(): boolean {
    const wasOpen = isOpen(deps.now())
    heartbeat()
    return wasOpen
  }

  return {
    runCli,
    hostPass,
    onAgentEvent,
    heartbeat,
    touchPanel,
    isOpen: () => isOpen(deps.now()),
    snapshot: () => snapshot,
    /** Refreshes what is due; starts a process only for due passes. */
    tick: () => runCli()
  }
}
