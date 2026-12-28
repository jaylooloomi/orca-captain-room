import { statusLabel } from './status-label'
// The refresh logic, with every side effect injected so it can be tested without Orca.
// The worker wires the real CLI, storage and timers into `createRefresher`. Agent state comes from
// `orca agent list` only; the host API is used only when a worker is clicked (see worker.ts).
import type { BotFolder, FolderScan, GroupRead, QuestionRow } from './io'
import { avatarKeyOf } from './io'
import {
  parseAgents,
  parseBotList,
  parseGroupRows,
  parseItems,
  projectMap,
  parseWorktreeBots,
  botHomes,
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
/**
 * A normal (cadence) pass may start up to half a tick early, so a timer that fires a little early or late
 * does not skip a round. Retries and the minimum gap between agent reads take no such allowance.
 */
export const DUE_TOLERANCE_MS = 30_000
/** A failed status-bar update is tried again after 1, 2, 4, then 5 minutes. */
export const STATUS_RETRY_MAX_MS = 5 * MINUTE
export const GROUP_CACHE_KEY = 'groups.cache'

export const NOTICE_STRUCTURE_STALE = 'Bot 或工作區資料讀取失敗，顯示上次成功的內容'
export const NOTICE_AGENTS_STALE = 'worker 清單讀取失敗，顯示上次成功的內容'
export const NOTICE_AGENTS_UNKNOWN = 'worker 清單尚未讀到，「等你」數字不是實際值'
export const NOTICE_ITEMS_STALE = '部分 Bot 的信箱項目讀取失敗，顯示上次成功的內容'
export const NOTICE_ITEMS_UNKNOWN = '信箱項目尚未讀到，「等你」數字不是實際值'

export interface RefreshDeps {
  locale?: string
  cli(args: string[]): Promise<Envelope>
  readQuestions?(): Promise<QuestionRow[] | null>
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

/** Delay before the status bar is tried again after the n-th failure in a row: 1, 2, 4, then 5 minutes. */
export function statusRetryDelay(failures: number): number {
  return Math.min(MINUTE * 2 ** Math.max(0, failures - 1), STATUS_RETRY_MAX_MS)
}

export function createRefresher(deps: RefreshDeps) {
  let snapshot: Snapshot | null = null
  let lastSignature = ''
  /** Bumped each time the panel's content changes; the panel compares it with its own copy (see `heartbeat`). */
  let version = 0
  /** The status-bar value last delivered, and the value being tried with its failure count and retry time. */
  let deliveredStatus: string | null = null
  let attemptedStatus: string | null = null
  let statusFails = 0
  let statusRetryAt = NEVER
  let bots: BotInfo[] = []
  let dispatches = new Map<string, string>()
  let botsReady = false
  const incomplete = new Set<string>()
  const expired = (m: MailItem) =>
    m.status === 'failed' && m.settledAt !== undefined && deps.now() - m.settledAt > 7 * 86400000
  let projects = projectMap(null)
  let homes = new Set<string>()
  let botByWorktree = new Map<string, string>()
  // A worktree may keep reporting its original bot name after a rename.
  let treeOwners = new Map<string, { raw: string; id: string }>()
  let folders: BotFolder[] = []
  let agents: WorkerRow[] = []
  let acceptedFolders: string | null = null
  let renameRetryAt = NEVER
  let renameFailures = 0
  const changedIds = new Set<string>()
  /** Items per stable bot id. A bot whose read failed keeps its previous items. */
  let questions: QuestionRow[] | null = null
  // 詳情比同一版的待答清單新。只在項目離開待答或再次更新後解除。
  const dismissed = new Map<string, number>()
  let readSequence = 0
  const questionStale = () => !!deps.readQuestions && questions === null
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
  /**
   * When each pass last succeeded, as the time its own read started (so a slow read does not push the next
   * one back). A pending retry (`retryAt`) replaces the normal cadence until it runs.
   */
  const lastOk: Record<PassKey, number> = { structure: NEVER, agents: NEVER, items: NEVER }
  const retryAt: Record<PassKey, number> = { structure: NEVER, agents: NEVER, items: NEVER }
  const fails: Record<PassKey, number> = { structure: 0, agents: 0, items: 0 }
  const stale: Record<PassKey, boolean> = { structure: false, agents: false, items: false }
  /** When the last agent-list read started (recorded just before the command); two reads start at least EVENT_MIN_GAP_MS apart. */
  let agentStartedAt = NEVER
  let agentEventPending = false
  const answeredChats = new Map<string, { owner?: string; at: number }>()
  let answerPending = false
  let answerTimer: unknown = null
  let openRequested = false
  let lastPanelSeen = 0
  let eventTimer: unknown = null
  let busy: Promise<void> | null = null
  let queued = false

  const isOpen = (now: number): boolean => now - lastPanelSeen < PANEL_IDLE_MS

  /**
   * Whether a pass is due. A pending retry is due at its retry time, exactly (no tolerance). Otherwise the
   * pass is due one normal cadence after its last read started, up to DUE_TOLERANCE_MS early. The cadence
   * is read at each tick, so opening or closing the panel changes the normal schedule at once.
   */
  function cadenceDue(key: PassKey, cadence: number, now: number): boolean {
    if (retryAt[key] !== NEVER) return now >= retryAt[key]
    return now + DUE_TOLERANCE_MS >= lastOk[key] + cadence
  }

  /** A successful pass; `startedAt` is when its read started, the time the next cadence is measured from. */
  function markOk(key: PassKey, startedAt: number): void {
    lastOk[key] = startedAt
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
   * due one cadence after the last read started (see `cadenceDue`), or early: when the panel was just opened
   * or an event came, and the previous read started at least EVENT_MIN_GAP_MS ago (no tolerance here).
   */
  function agentListDue(now: number, open: boolean): boolean {
    if (retryAt.agents !== NEVER) return now >= retryAt.agents
    if (answerPending) return now - agentStartedAt >= EVENT_MIN_GAP_MS
    if (cadenceDue('agents', open ? OPEN_AGENTS_MS : CLOSED_AGENTS_MS, now)) return true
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
    const previous = dispatches
    const before = groupsKey
    const rows = await deps.readGroups()
    const parsed = rows.ok ? parseGroupRows(rows.rows, true) : null
    if (rows.ok && parsed) {
      dispatches = rows.dispatches ?? new Map()
      groupsRead = parsed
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
      groupFailure = rows.ok ? '群組紀錄格式不符' : rows.reason
      groupsKey = `fail:${groupFailure}`
      groupsFails = Math.min(groupsFails + 1, 10)
      groupsRetryAt = now + retryDelay(groupsFails)
      await loadCachedGroups()
    }
    return (
      groupsKey !== before ||
      previous.size !== dispatches.size ||
      [...dispatches].some(([id, s]) => previous.get(id) !== s)
    )
  }

  /**
   * One pass over whatever is due. The group database is read in-process (no `orca` process), so an
   * open panel re-reads it on every tick; a closed panel reads it only when a CLI pass is due.
   */
  async function cliPass(): Promise<boolean> {
    const now = deps.now()
    const open = isOpen(now)
    const structureDue = cadenceDue('structure', STRUCTURE_MS, now)
    const itemsDue = cadenceDue('items', open ? OPEN_CLI_MS : CLOSED_CLI_MS, now)
    const agentsDue = agentListDue(now, open)
    openRequested = false
    const anyDue = structureDue || agentsDue || itemsDue
    if (!anyDue && !open) return false

    // Compare disk with the last accepted disk view, never with the filtered CLI list.
    const scan = open || structureDue || itemsDue ? deps.scanFolders() : null
    let avatarsChanged = false
    let signature: string | null = null
    if (scan?.ok) {
      const previous = new Map(folders.map((f) => [f.dir, f]))
      folders = scan.folders.map((f) => (f.name ? f : (previous.get(f.dir) ?? f)))
      for (const dir of scan.unreadable ?? []) {
        const old = previous.get(dir)
        if (old) folders.push(old)
      }
      // Picture changes publish locally, independently of the roster and its CLI retry policy.
      avatarsChanged = folders.some(f => {
        const old = previous.get(f.dir)
        return !old || old.avatar !== f.avatar || old.avatarRevision !== f.avatarRevision
      }) || folders.length !== previous.size
      signature = JSON.stringify(folders.map((f) => [f.id, f.name ?? '']).sort(([a], [b]) => a.localeCompare(b)))
    }
    const diskChanged = signature !== null && signature !== acceptedFolders
    const canRetry = now >= renameRetryAt && now >= retryAt.items && now >= retryAt.structure
    const refreshNames = open && canRetry && (diskChanged || changedIds.size > 0 || renameFailures > 0)
    let botsOk = true
    const structureStart = deps.now()
    if (structureDue || itemsDue || refreshNames) {
      const res = await deps.cli(['bot', 'list'])
      if (res.ok) {
        const oldNames = new Map(bots.map((b) => [b.id, b.name]))
        bots = parseBotList(res.result)
        const current = new Map(bots.map((b) => [b.id, b.name]))

        for (const bot of bots) {
          const old = oldNames.get(bot.id)
          if (old !== bot.name) {
            changedIds.add(bot.id)
          }
        }
        for (const [wt, owner] of treeOwners) {
          const name = current.get(owner.id)
          if (name) botByWorktree.set(wt, name)
          else botByWorktree.delete(wt)
        }
        for (const cache of [incomplete, changedIds, itemsByBot]) {
          for (const id of cache.keys()) if (!current.has(id)) cache.delete(id)
        }
        botsReady = true
        if (signature !== null) acceptedFolders = signature
      } else {
        botsOk = false
      }
    }
    if (structureDue) {
      const wt = await deps.cli(['worktree', 'ps'])
      if (wt.ok) {
        const previous = treeOwners
        treeOwners = new Map()
        homes = botHomes(wt.result)
        botByWorktree = parseWorktreeBots(wt.result)
        const byName = new Map(bots.map((b) => [b.name, b.id]))
        const byId = new Map(bots.map((b) => [b.id, b.name]))
        for (const [tree, raw] of botByWorktree) {
          const prior = previous.get(tree)
          const id = prior?.raw === raw && byId.has(prior.id) ? prior.id : byName.get(raw)
          if (id) {
            treeOwners.set(tree, { raw, id })
            botByWorktree.set(tree, byId.get(id)!)
          } else if (prior?.raw === raw) botByWorktree.delete(tree)
        }
        projects = projectMap(wt.result)
      }
      const ok = botsOk && wt.ok && scan?.ok
      if (ok) markOk('structure', structureStart)
      else markFailed('structure', deps.now())
    }
    if (agentsDue) {
      agentEventPending = false
      // Recorded immediately before the command, so the minimum gap between two reads is measured from the read itself.
      const startedAt = deps.now()
      agentStartedAt = startedAt
      answerPending = false
      const beforeRead = new Map(answeredChats)
      if (answerTimer !== null) deps.clearTimeout(answerTimer)
      answerTimer = null
      const res = await deps.cli(['agent', 'list'])
      if (res.ok) {
        const fresh = parseAgents(res.result, botByWorktree)
        // 回覆前就啟動的查詢不能解除等待保護，即使查詢完成得比較晚。
        for (const [chat, record] of beforeRead) {
          if (answeredChats.get(chat) !== record) continue
          const waiting = fresh.find(a => matchesWait(a, chat, record.owner))
          if (!waiting || deps.now() - record.at >= 5 * MINUTE) answeredChats.delete(chat)
        }
        agents = fresh.filter(a => {
          const prior = a.sessionId && beforeRead.get(a.sessionId)
          return keepAgent(a) || (prior && prior === answeredChats.get(a.sessionId!) && (a.updatedAt ?? 0) > prior.at)
        })
        agentsAt = deps.now()
        markOk('agents', startedAt)
      } else {
        markFailed('agents', deps.now())
      }
    }
    if (itemsDue || refreshNames || (structureDue && changedIds.size && canRetry)) {
      // Without a bot list the items cannot be read, so the pass counts as failed (not as an empty success).
      const itemsStart = deps.now()
      let allOk = botsOk
      for (const bot of bots) {
        if (!itemsDue && (!botsOk || !changedIds.has(bot.id))) continue
        const res = await deps.cli(['bot', 'item', 'list', '--limit', '100', '--bot', bot.name])
        if (res.ok) {
          const page = res.result as { nextCursor?: unknown }
          if (page?.nextCursor) incomplete.add(bot.id)
          else incomplete.delete(bot.id)
          changedIds.delete(bot.id)
          itemsByBot.set(bot.id, parseItems(res.result, bot.name))
        } else allOk = false
      }
      if (itemsDue || allOk) {
        renameRetryAt = NEVER
        renameFailures = 0
      } else {
        renameRetryAt = deps.now() + retryDelay(++renameFailures)
      }
      if (itemsDue && allOk) {
        itemsAt = deps.now()
        markOk('items', itemsStart)
      } else if (itemsDue) {
        markFailed('items', deps.now())
      }
    }

    const groupsChanged = await readGroupsIfWanted(deps.now(), open || anyDue)
    return anyDue || refreshNames || groupsChanged || avatarsChanged
  }

  function notices(): string[] {
    const out: string[] = []
    if (incomplete.size) out.push('部分 Bot 超過 100 筆，只顯示第一頁，信箱與數量不完整')
    if (stale.structure) out.push(NOTICE_STRUCTURE_STALE)
    if (stale.agents) out.push(agentsAt === null ? NOTICE_AGENTS_UNKNOWN : NOTICE_AGENTS_STALE)
    if (questionStale()) out.push('待答與進行中項目讀取失敗，顯示命令列資料（可能已過期）')
    if (stale.items || renameFailures) out.push(itemsAt === null ? NOTICE_ITEMS_UNKNOWN : NOTICE_ITEMS_STALE)
    if (groupFailure) out.push(groupFailure)
    return out
  }

  /** The status bar's text: a number only when it can be trusted; unknown or old data is said so. */
  function statusText(snap: Snapshot): string {
    return statusLabel(deps.locale ?? 'zh-Hant', snap.countStatus, snap.waiting)
  }

  function matchesWait(a: WorkerRow, chat: string, expected?: string) {
    if (!a.isBotChat || a.sessionId !== chat || (a.state !== 'waiting' && a.state !== 'blocked')) return false
    const owner = a.worktreeId && treeOwners.get(a.worktreeId)?.id
    return !owner || !expected || owner === expected
  }

  function keepAgent(a: WorkerRow) {
    const record = a.sessionId && answeredChats.get(a.sessionId)
    return !record || !matchesWait(a, a.sessionId!, record.owner)
  }

  function clearCachedWait(chat: string | null | undefined, owner: string | undefined) {
    if (!chat) return
    answeredChats.set(chat, { owner, at: deps.now() })
    answerPending = true
    agents = agents.filter(keepAgent)
    if (answerTimer !== null) return
    const due = Math.max(agentStartedAt + EVENT_MIN_GAP_MS, retryAt.agents)
    answerTimer = deps.setTimeout(() => {
      answerTimer = null
      void runCli()
    }, Math.max(0, due - deps.now()))
  }

  /** 比對可見內容，忽略更新時間，避免輪詢時重畫或重送狀態列。 */
  async function publish(): Promise<void> {
    const avatarKeys = new Map<string, string>()
    for (const folder of folders) {
      const key = folder.avatar.startsWith('mascot:') ? folder.avatar : avatarKeyOf(folder)
      if (key) avatarKeys.set(folder.id, key)
    }
    const now = deps.now()
    const next = buildSnapshot({
      bots,
      botsReady,
      dispatches,
      avatarKeys,
      groups: groupsRead,
      cachedGroups,
      projects: [...new Set(projects.values())],
      agents: agents.map((a) =>
        a.worktreeId
          ? {
              ...a,
              inBotHome: homes.has(a.worktreeId),
              botName: botByWorktree.get(a.worktreeId) ?? null,
              project: projects.get(a.worktreeId)?.name ?? '',
              projectId: projects.get(a.worktreeId)?.id ?? ''
            }
          : a
      ),
      items: bots.flatMap(({ id, name }) => {
        const cached = itemsByBot.get(id) ?? []
        const live = (questions ?? []).filter((q) => q.owner === id && (q.status !== 'needs_you' || !dismissed.has(q.uid)))
        const pending: MailItem[] = live.flatMap((q): MailItem[] =>
          q.status === 'done' ? [{
            key: q.uid, itemId: q.uid, botName: name, text: q.title, sessionId: q.chat,
            status: 'done', updatedAt: q.updatedAt, doneAt: q.updatedAt,
            dispatchIds: q.dispatchIds ?? [], open: { kind: 'bot', botName: name, chatId: q.chat }
          }] :
          parseItems({ items: [{ ...q, chat: { id: q.chat } }] }, name).map((m) => ({
            ...m,
            dispatchIds: [...new Set([
              ...(q.dispatchIds ?? []),
              ...(cached.find((c) => c.itemId === q.uid)?.dispatchIds ?? [])
            ])]
          }))
        )
        return pending.concat(
          cached
            .filter(
              (m) =>
                !(m.status === 'needs-you' && m.updatedAt <= (dismissed.get(m.itemId ?? '') ?? NEVER)) &&
                (questions === null || m.status === 'failed' ||
                  (m.linkedOnly && !live.some((q) => q.uid === m.itemId)))
            )
            .filter((m) => !expired(m))
            .map((m) =>
              m.botName === name
                ? m
                : {
                    ...m,
                    botName: name,
                    open: m.open?.kind === 'bot' ? { ...m.open, botName: name } : m.open
                  }
            )
        )
      }),

      notices: notices(),
      itemsAt: incomplete.size ? null : itemsAt,
      agentsAt,
      itemsStale: questionStale() || stale.items || renameFailures > 0,
      agentsStale: stale.agents,
      now
    })
    snapshot = next
    // The read times change on every read, so they are left out: only what the panel shows is compared.
    const { generatedAt: _generated, itemsAt: _items, agentsAt: _agents, ...content } = next
    const signature = JSON.stringify(content)
    if (signature === lastSignature) return
    lastSignature = signature
    version++
    deps.post(next.waiting)
  }

  /**
   * Makes the status bar show what the snapshot says. The delivered value is tracked on its own, so a failed
   * update is tried again on a later pass even though the panel's content did not change. A new value is
   * sent at once; the same value that failed waits 1, 2, 4, then 5 minutes. Starts no process; runs with the panel open or closed.
   */
  async function syncStatus(): Promise<void> {
    if (!snapshot) return
    const text = statusText(snapshot)
    const tone = snapshot.countStatus === 'live' && snapshot.waiting > 0 ? 'accent' : 'neutral'
    const wanted = `${tone}\n${text}`
    if (wanted === deliveredStatus) return
    const now = deps.now()
    if (wanted === attemptedStatus) {
      if (now < statusRetryAt) return
    } else {
      attemptedStatus = wanted
      statusFails = 0
    }
    try {
      await deps.setStatus(text, tone)
      deliveredStatus = wanted
      statusFails = 0
      statusRetryAt = NEVER
    } catch (error) {
      statusFails = Math.min(statusFails + 1, 10)
      statusRetryAt = now + statusRetryDelay(statusFails)
      // Desktop only; the panel still shows the count. Logged, not silent.
      deps.log(`status bar update failed: ${errorText(error)}`)
    }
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
        if (changed || !snapshot || snapshot.mail.some(expired)) await publish()
        await syncStatus()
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
    language(locale: string) {
      if (locale !== deps.locale) {
        deps.locale = locale
        void syncStatus()
      }
    },
    heartbeat,
    touchPanel,
    isOpen: () => isOpen(deps.now()),
    snapshot: () => snapshot,
    questionNumber: (uid: string, owner: string) => questions?.find(q => q.uid === uid && q.owner === owner)?.number,
    /** The content version: changes whenever the snapshot the panel shows changes. */
    version: () => version,
    /** Clears a pending event timer, so a stopped worker starts no read afterwards. */
    dispose: () => {
      if (answerTimer !== null) deps.clearTimeout(answerTimer)
      answerTimer = null
      if (eventTimer !== null) deps.clearTimeout(eventTimer)
      eventTimer = null
    },
    async dismiss(id: string) {
      ++readSequence
      const row = questions?.find((q) => q.uid === id) ??
        [...itemsByBot.values()].flat().find((m) => m.itemId === id && m.status === 'needs-you')
      if (!row) return
      if ('chat' in row) clearCachedWait(row.chat, row.owner)
      else clearCachedWait(row.sessionId, bots.find(b => b.name === row.botName)?.id)
      dismissed.set(id, row.updatedAt)
      await publish()
      await syncStatus()
    },
    /** Refreshes what is due and retries what failed; starts a process only for due passes. */
    async tick() {
      for (const [chat, record] of answeredChats) {
        if (deps.now() - record.at >= 5 * MINUTE) answeredChats.delete(chat)
      }
      if (deps.readQuestions) {
        const sequence = ++readSequence
        const rows = await deps.readQuestions().catch(() => null)
        if (sequence === readSequence) {
          if (rows) {
            const waiting = new Set(rows.filter(q => q.status === 'needs_you').map(q => q.uid))
            for (const q of questions ?? []) {
              if (q.status === 'needs_you' && !waiting.has(q.uid) && !dismissed.has(q.uid))
                clearCachedWait(q.chat, q.owner)
            }
            for (const [uid, updatedAt] of dismissed) {
              const pending = rows.find((row) => row.uid === uid && row.status === 'needs_you')
              if (!pending || pending.updatedAt > updatedAt) dismissed.delete(uid)
            }
          }
          questions = rows
          if (snapshot) {
            await publish()
            await syncStatus()
          }
        }
      }
      await runCli()
    }
  }
}
