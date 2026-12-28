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
import { singleFlight } from './single-flight'
import { mergeAgentRows, type SourcedRow } from './merge-agents'
import type { MailItem, Snapshot, WorkerRow } from './model'

const MINUTE = 60_000
/** A panel that has not sent a heartbeat for this long counts as closed. The panel sends one every minute. */
export const PANEL_IDLE_MS = 5 * MINUTE
export const OPEN_CLI_MS = 30 * MINUTE
export const CLOSED_CLI_MS = 60 * MINUTE
export const STRUCTURE_MS = 60 * MINUTE
/** After a failure the next try waits 5, 10, 20 minutes, then 30 at most (see `retryDelay`). */
export const RETRY_BASE_MS = 5 * MINUTE
export const RETRY_MAX_MS = 30 * MINUTE
export const EVENT_DEBOUNCE_MS = 5_000
export const EVENT_MIN_GAP_MS = 60_000
export const HOST_MAX_WORKSPACES = 8
export const GROUP_CACHE_KEY = 'groups.cache'

export const NOTICE_STRUCTURE_STALE = 'Bot 或工作區資料讀取失敗，顯示上次成功的內容'
export const NOTICE_AGENTS_STALE = 'worker 清單讀取失敗，顯示上次成功的內容'
export const NOTICE_AGENTS_UNKNOWN = 'worker 清單尚未讀到，「等你」數字不是實際值'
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
  let bots: BotInfo[] = []
  let botByWorktree = new Map<string, string>()
  let folders: BotFolder[] = []
  let cliAgents: WorkerRow[] = []
  /** Host rows per busy workspace, with the read sequence of its last successful read. */
  const hostByWorkspace = new Map<string, { rows: WorkerRow[]; readSeq: number; stale: boolean }>()
  /** Read-start sequence numbers: a read that started later has the larger number. */
  let readSeq = 0
  let cliSeq = 0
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
  let hostFails = 0
  let hostRetryAt = NEVER
  let hostStale = false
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
  let lastPanelSeen = 0
  let lastHostAt = 0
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
   * open panel re-reads it on every tick and publishes only when it changed; a closed panel reads it
   * only when a CLI pass is due.
   */
  async function cliPass(): Promise<boolean> {
    const now = deps.now()
    const open = isOpen(now)
    const cadence = open ? OPEN_CLI_MS : CLOSED_CLI_MS
    const structureDue = now >= dueAt('structure', STRUCTURE_MS)
    const agentsDue = now >= dueAt('agents', cadence)
    const itemsDue = now >= dueAt('items', cadence)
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
      const seq = ++readSeq
      const res = await deps.cli(['agent', 'list'])
      if (res.ok) {
        cliAgents = parseAgents(res.result, botByWorktree)
        cliSeq = seq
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

  /** One host pass: the workspace list, then each busy workspace's agents. A failed read only ages its own rows. */
  async function hostPassOnce(): Promise<void> {
    lastHostAt = deps.now()
    let failed = false
    try {
      const list = await deps.hostCall('workspace.list', { includeStatus: true })
      const busy = busyWorkspaceIds(list).slice(0, HOST_MAX_WORKSPACES)
      for (const id of [...hostByWorkspace.keys()]) if (!busy.includes(id)) hostByWorkspace.delete(id)
      for (const id of busy) {
        const seq = ++readSeq
        try {
          const res = await deps.hostCall('agents.list', { workspaceId: id })
          hostByWorkspace.set(id, { rows: parseHostAgents(id, res, botByWorktree), readSeq: seq, stale: false })
        } catch (error) {
          failed = true
          // This workspace keeps its last good rows, marked old; the other workspaces are not affected.
          const prev = hostByWorkspace.get(id)
          hostByWorkspace.set(id, { rows: prev?.rows ?? [], readSeq: prev?.readSeq ?? seq, stale: true })
          deps.log(`host agents failed: ${errorText(error)}`)
        }
      }
    } catch (error) {
      failed = true
      for (const [id, v] of hostByWorkspace) hostByWorkspace.set(id, { ...v, stale: true })
      deps.log(`host pass failed: ${errorText(error)}`)
    }
    if (failed) {
      hostStale = true
      hostFails = Math.min(hostFails + 1, 10)
      hostRetryAt = deps.now() + retryDelay(hostFails)
    } else {
      hostStale = false
      hostFails = 0
      hostRetryAt = NEVER
    }
    await publish()
  }

  // Every entry (event, queued run, panel request, tick) goes through this gate, so one retry time governs them all.
  const hostPass: () => Promise<void> = singleFlight(async () => {
    if (hostRetryAt !== NEVER && deps.now() < hostRetryAt) return
    await hostPassOnce()
  })

  /**
   * Host rows and CLI rows merged one agent at a time (see `merge-agents.ts`). Host rows are used only
   * while the panel is open. `hostShownStale` says a shown host row comes from a read that has since failed.
   */
  function mergeAgents(now: number): { agents: WorkerRow[]; hostShownStale: boolean } {
    if (!isOpen(now)) return { agents: cliAgents, hostShownStale: false }
    const hostRows: SourcedRow[] = []
    for (const v of hostByWorkspace.values()) for (const row of v.rows) hostRows.push({ row, readSeq: v.readSeq, stale: v.stale })
    const cliRows: SourcedRow[] = cliAgents.map((row) => ({ row, readSeq: cliSeq, stale: stale.agents }))
    const merged = mergeAgentRows(hostRows, cliRows)
    return { agents: merged.map((m) => m.row), hostShownStale: merged.some((m) => m.source === 'host' && m.stale) }
  }

  function notices(): string[] {
    const out: string[] = []
    if (stale.structure) out.push(NOTICE_STRUCTURE_STALE)
    if (stale.agents) out.push(agentsAt === null ? NOTICE_AGENTS_UNKNOWN : NOTICE_AGENTS_STALE)
    if (stale.items) out.push(itemsAt === null ? NOTICE_ITEMS_UNKNOWN : NOTICE_ITEMS_STALE)
    if (hostStale) out.push(NOTICE_HOST_STALE)
    if (groupFailure) out.push(groupFailure)
    return out
  }

  /** The status bar's text: a number only when it can be trusted; unknown or old data is said so. */
  function statusText(snap: Snapshot): string {
    if (snap.countStatus === 'unknown') return '等你 ?（尚未讀到）'
    if (snap.countStatus === 'stale') return `等你 ${snap.waiting}（資料舊）`
    return `等你 ${snap.waiting}`
  }

  async function publish(): Promise<void> {
    const now = deps.now()
    const { agents, hostShownStale } = mergeAgents(now)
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
      itemsStale: stale.items,
      agentsStale: stale.agents || hostShownStale,
      now
    })
    const waiting = snapshot.waiting
    try {
      await deps.setStatus(statusText(snapshot), snapshot.countStatus === 'live' && waiting > 0 ? 'accent' : 'neutral')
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

  /** An open panel retries a failed host pass when its backoff has run out; a closed panel waits. */
  function maybeHostRetry(now: number): void {
    if (hostRetryAt !== NEVER && now >= hostRetryAt && isOpen(now)) void hostPass()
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
    /** Refreshes what is due and retries what failed; starts a process only for due passes. */
    tick: () => {
      maybeHostRetry(deps.now())
      return runCli()
    }
  }
}
