// The refresh logic, with every side effect injected so it can be tested without Orca.
// The worker wires the real CLI, storage and timers into `createRefresher`. Agent state comes from
// `orca agent list` only; the host API is used only when a worker is clicked (see worker.ts).
import type { BotFolder, FolderScan, GroupRead } from './io'
import { avatarKeyOf } from './io'
import {
  parseAgents,
  parseBotList,
  parseGroupRows,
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
/** Agent list while the panel is open: every 2 minutes. Events and opening the panel can bring a read forward. */
export const OPEN_AGENTS_MS = 2 * MINUTE
export const CLOSED_AGENTS_MS = 60 * MINUTE
export const OPEN_CLI_MS = 30 * MINUTE
export const CLOSED_CLI_MS = 60 * MINUTE
export const STRUCTURE_MS = 60 * MINUTE
/** After a failure the next try waits 5, 10, 20 minutes, then 30 at most (see `retryDelay`). */
export const RETRY_BASE_MS = 5 * MINUTE
export const RETRY_MAX_MS = 30 * MINUTE
export const EVENT_DEBOUNCE_MS = 5_000
/** Two agent-list reads start at least this far apart, whatever brought them forward. */
export const EVENT_MIN_GAP_MS = 60_000
export const GROUP_CACHE_KEY = 'groups.cache'

export const NOTICE_STRUCTURE_STALE = 'Bot 或工作區資料讀取失敗，顯示上次成功的內容'
export const NOTICE_AGENTS_STALE = 'worker 清單讀取失敗，顯示上次成功的內容'
export const NOTICE_AGENTS_UNKNOWN = 'worker 清單尚未讀到，「等你」數字不是實際值'
export const NOTICE_ITEMS_STALE = '部分 Bot 的信箱項目讀取失敗，顯示上次成功的內容'
export const NOTICE_ITEMS_UNKNOWN = '信箱項目尚未讀到，「等你」數字不是實際值'

export interface RefreshDeps {
  cli(args: string[]): Promise<Envelope>
  readGroups(): Promise<GroupRead>
  scanFolders(): FolderScan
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

const NEVER = Number.NEGATIVE_INFINITY

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'unknown'
}

/** Delay before the next try after the n-th failure in a row: 5, 10, 20, then 30 minutes. */
export function retryDelay(failures: number): number {
  return Math.min(RETRY_BASE_MS * 2 ** Math.max(0, failures - 1), RETRY_MAX_MS)
}

export function createRefresher(deps: RefreshDeps) {
  let snapshot: Snapshot | null = null
  let lastSignature = ''
  let bots: BotInfo[] = []
  let botByWorktree = new Map<string, string>()
  let folders: BotFolder[] = []
  let agents: WorkerRow[] = []
  /** Items per bot name. A bot whose read failed keeps its previous items. */
  let itemsByBot = new Map<string, MailItem[]>()
  let groupsRead: GroupRecord[] | null = null
  let cachedGroups: GroupRecord[] | null = null
  let groupFailure: string | null = null
  let groupsKey = ''
  /** The key of the group list last written to storage; a write happens only when it differs. */
  let storedKey: string | null = null
  let groupsFails = 0
  let groupsRetryAt = NEVER
  /** Group cache write failures: the retry time for the write, with backoff. */
  let storageFails = 0
  let storageRetryAt = NEVER
  let itemsAt: number | null = null
  let agentsAt: number | null = null
  /** When each pass last succeeded. A pending retry (`retryAt`) replaces the normal cadence until it runs. */
  const lastOk: Record<PassKey, number> = { structure: NEVER, agents: NEVER, items: NEVER }
  const retryAt: Record<PassKey, number> = { structure: NEVER, agents: NEVER, items: NEVER }
  const fails: Record<PassKey, number> = { structure: 0, agents: 0, items: 0 }
  const stale: Record<PassKey, boolean> = { structure: false, agents: false, items: false }
  /** When the last agent-list read started; two reads start at least EVENT_MIN_GAP_MS apart. */
  let agentStartedAt = NEVER
  let agentEventPending = false
  let openRequested = false
  let lastPanelSeen = 0
  let eventTimer: unknown = null
  let busy: Promise<void> | null = null
  let queued = false

  const isOpen = (now: number): boolean => now - lastPanelSeen < PANEL_IDLE_MS

  /**
   * When a pass is next due: its pending retry if it failed, else one normal cadence after its last
   * success. The cadence is read at each tick, so opening or closing the panel changes the normal
   * schedule at once, but never shortens a retry that was scheduled.
   */
  const dueAt = (key: PassKey, cadence: number): number => (retryAt[key] !== NEVER ? retryAt[key] : lastOk[key] + cadence)

  function markOk(key: PassKey, now: number): void {
    lastOk[key] = now
    retryAt[key] = NEVER
    fails[key] = 0
    stale[key] = false
  }

  function markFailed(key: PassKey, now: number): void {
    fails[key] = Math.min(fails[key] + 1, 10)
    retryAt[key] = now + retryDelay(fails[key])
    stale[key] = true
  }

  /**
   * The agent list is due at its retry time when a read failed (every entry waits for it). Otherwise it is
   * due one cadence after the last success, or early: when the panel was just opened or an event came, and
   * the previous read started at least EVENT_MIN_GAP_MS ago.
   */
  function agentListDue(now: number, open: boolean): boolean {
    if (retryAt.agents !== NEVER) return now >= retryAt.agents
    if (now >= lastOk.agents + (open ? OPEN_AGENTS_MS : CLOSED_AGENTS_MS)) return true
    return open && (agentEventPending || openRequested) && now - agentStartedAt >= EVENT_MIN_GAP_MS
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

  /** Reads the group database when the panel is open (every tick) or a pass is due, honouring its own backoff. */
  async function readGroupsIfWanted(now: number, wanted: boolean): Promise<boolean> {
    if (!wanted || now < groupsRetryAt) return false
    const before = groupsKey
    const rows = await deps.readGroups()
    if (rows.ok) {
      groupsRead = parseGroupRows(rows.rows)
      cachedGroups = groupsRead
      groupFailure = null
      groupsFails = 0
      groupsRetryAt = NEVER
      groupsKey = JSON.stringify(groupsRead)
      // Written only when the list changed, or when the last write failed (storedKey then differs),
      // and a write that keeps failing waits out its own backoff instead of running every minute.
      if (groupsKey !== storedKey && now >= storageRetryAt) {
        try {
          await deps.storageSet(GROUP_CACHE_KEY, JSON.stringify({ groups: groupsRead }))
          storedKey = groupsKey
          storageFails = 0
          storageRetryAt = NEVER
        } catch (error) {
          storageFails = Math.min(storageFails + 1, 10)
          storageRetryAt = now + retryDelay(storageFails)
          deps.log(`group cache write failed: ${errorText(error)}`)
        }
      }
    } else {
      groupsRead = null
      groupFailure = rows.reason
      groupsKey = `fail:${rows.reason}`
      groupsFails = Math.min(groupsFails + 1, 10)
      groupsRetryAt = now + retryDelay(groupsFails)
      await loadCachedGroups()
    }
    return groupsKey !== before
  }

  /**
   * One pass over whatever is due. The group database is read in-process (no `orca` process), so an
   * open panel re-reads it on every tick; a closed panel reads it only when a CLI pass is due.
   */
  async function cliPass(): Promise<boolean> {
    const now = deps.now()
    const open = isOpen(now)
    const structureDue = now >= dueAt('structure', STRUCTURE_MS)
    const itemsDue = now >= dueAt('items', open ? OPEN_CLI_MS : CLOSED_CLI_MS)
    const agentsDue = agentListDue(now, open)
    openRequested = false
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
      else markFailed('structure', deps.now())
    }
    if (agentsDue) {
      agentStartedAt = now
      agentEventPending = false
      const res = await deps.cli(['agent', 'list'])
      if (res.ok) {
        agents = parseAgents(res.result, botByWorktree)
        agentsAt = deps.now()
        markOk('agents', agentsAt)
      } else {
        markFailed('agents', deps.now())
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
        markFailed('items', deps.now())
      }
    }

    const groupsChanged = await readGroupsIfWanted(deps.now(), open || anyDue)
    return anyDue || groupsChanged
  }

  function notices(): string[] {
    const out: string[] = []
    if (stale.structure) out.push(NOTICE_STRUCTURE_STALE)
    if (stale.agents) out.push(agentsAt === null ? NOTICE_AGENTS_UNKNOWN : NOTICE_AGENTS_STALE)
    if (stale.items) out.push(itemsAt === null ? NOTICE_ITEMS_UNKNOWN : NOTICE_ITEMS_STALE)
    if (groupFailure) out.push(groupFailure)
    return out
  }

  /** The status bar's text: a number only when it can be trusted; unknown or old data is said so. */
  function statusText(snap: Snapshot): string {
    if (snap.countStatus === 'unknown') return '等你 ?（尚未讀到）'
    if (snap.countStatus === 'stale') return `等你 ${snap.waiting}（資料舊）`
    return `等你 ${snap.waiting}`
  }

  /**
   * Builds the snapshot and publishes it only when something visible changed (content, count status or
   * notices). The times are left out of the comparison, so a read that changed nothing does not repaint
   * the panel or touch the status bar.
   */
  async function publish(): Promise<void> {
    const avatarKeys = new Map<string, string>()
    for (const folder of folders) {
      const key = avatarKeyOf(folder)
      if (key) avatarKeys.set(folder.id, key)
    }
    const now = deps.now()
    const next = buildSnapshot({
      bots,
      avatarKeys,
      groups: groupsRead,
      cachedGroups,
      agents,
      items: [...itemsByBot.values()].flat(),
      notices: notices(),
      itemsAt,
      agentsAt,
      itemsStale: stale.items,
      agentsStale: stale.agents,
      now
    })
    snapshot = next
    // The read times change on every read, so they are left out: only what the panel shows is compared.
    const { generatedAt: _generated, itemsAt: _items, agentsAt: _agents, ...content } = next
    const signature = JSON.stringify(content)
    if (signature === lastSignature) return
    lastSignature = signature
    const waiting = next.waiting
    try {
      await deps.setStatus(statusText(next), next.countStatus === 'live' && waiting > 0 ? 'accent' : 'neutral')
    } catch (error) {
      // Desktop only; the panel still shows the count. Logged, not silent.
      deps.log(`status bar update failed: ${errorText(error)}`)
    }
    deps.post(waiting)
  }

  /** Runs one pass at a time. A request that arrives meanwhile causes at most one more pass, and that pass reads nothing that is not due. */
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

  /** An agent event brings the agent list forward while the panel is open; it never starts a read sooner than the minimum gap. */
  function onAgentEvent(): void {
    const now = deps.now()
    if (!isOpen(now)) return
    agentEventPending = true
    if (eventTimer !== null) return
    const wait = Math.max(EVENT_DEBOUNCE_MS, EVENT_MIN_GAP_MS - (now - agentStartedAt))
    eventTimer = deps.setTimeout(() => {
      eventTimer = null
      void runCli()
    }, wait)
  }

  /** The panel's heartbeat: moves the idle clock forward. Starts no process. */
  function heartbeat(): void {
    lastPanelSeen = deps.now()
  }

  /** A panel request: marks the panel open. Opening it asks for an agent read if the last one is old enough. */
  function touchPanel(): boolean {
    const wasOpen = isOpen(deps.now())
    heartbeat()
    if (!wasOpen) openRequested = true
    return wasOpen
  }

  return {
    runCli,
    onAgentEvent,
    heartbeat,
    touchPanel,
    isOpen: () => isOpen(deps.now()),
    snapshot: () => snapshot,
    /** Refreshes what is due and retries what failed; starts a process only for due passes. */
    tick: () => runCli()
  }
}
