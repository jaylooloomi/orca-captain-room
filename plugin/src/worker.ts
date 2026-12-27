// CaptainRoom worker. Three refresh tiers, chosen to keep the process count low:
//  - Panel closed: a slow CLI pass (items and agent list about once an hour) feeds 「等你 N」.
//    Events are ignored. No host API calls.
//  - Panel open: the same CLI pass about every 30 min; agent events trigger a host-API read
//    (`workspace.list` + `agents.list`), which starts no process.
//  - The tick runs every minute, but does nothing unless a pass is due.
import type { OrcaWorkerApi } from 'orca/worker'
import { avatarKeyOf, readAvatarDataUrl, readGroupRows, runOrca, scanBotFolders, type BotFolder } from './io'
import {
  busyWorkspaceIds,
  homeChatId,
  parseAgents,
  parseBotChats,
  parseBotList,
  parseGroupRows,
  parseHostAgents,
  parseItems,
  parseWorktreeBots,
  type BotInfo,
  type GroupRecord
} from './parse'
import { botChatOpenArgs, planOpen } from './route'
import { buildSnapshot } from './snapshot'
import type { MailItem, OpenResult, OpenTarget, Snapshot, WorkerRow } from './model'

const MINUTE = 60_000
const PANEL_IDLE_MS = 5 * MINUTE
const OPEN_CLI_MS = 30 * MINUTE
const CLOSED_CLI_MS = 60 * MINUTE
const STRUCTURE_MS = 60 * MINUTE
const TICK_MS = MINUTE
const EVENT_DEBOUNCE_MS = 5_000
const EVENT_MIN_GAP_MS = 60_000
const HOST_MAX_WORKSPACES = 8
const STATUS_ITEM = 'waiting'
const COMMAND_OPEN = 'captain-room.open'
const PLUGIN_KEY = 'local.captain-room'
const GROUP_CACHE_KEY = 'groups.cache'

const EMPTY_SNAPSHOT = (now: number): Snapshot =>
  buildSnapshot({ bots: [], avatarKeys: new Map(), groups: null, cachedGroups: null, agents: [], items: [], notices: ['尚未讀到資料'], now })

export default function activate(orca: OrcaWorkerApi): void {
  // ---- state -------------------------------------------------------------------------------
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
  let eventTimer: ReturnType<typeof setTimeout> | null = null
  let busy: Promise<void> | null = null
  let queued = false
  const avatarCache = new Map<string, string | null>()

  const isOpen = (now: number): boolean => now - lastPanelSeen < PANEL_IDLE_MS

  // ---- data --------------------------------------------------------------------------------
  async function loadCachedGroups(): Promise<void> {
    if (cachedGroups) return
    const value = await orca.storage.get(GROUP_CACHE_KEY)
    if (typeof value !== 'string') return
    try {
      const parsed = JSON.parse(value) as { groups?: unknown }
      if (Array.isArray(parsed.groups)) cachedGroups = parsed.groups as GroupRecord[]
    } catch {
      // A damaged cache is ignored; the next good read replaces it.
    }
  }

  /** The CLI pass: runs only the parts that are due. Returns true when the data changed. */
  async function cliPass(): Promise<boolean> {
    const now = Date.now()
    const open = isOpen(now)
    const cliEvery = open ? OPEN_CLI_MS : CLOSED_CLI_MS
    const structureDue = now - stamps.structure >= STRUCTURE_MS
    const agentsDue = now - stamps.agents >= cliEvery
    const itemsDue = now - stamps.items >= cliEvery
    if (!structureDue && !agentsDue && !itemsDue) return false

    notices = []
    if (structureDue || itemsDue || bots.length === 0) {
      const res = await runOrca(['bot', 'list'])
      if (res.ok) bots = parseBotList(res.result)
      else notices.push('Bot 清單讀取失敗')
    }
    if (structureDue) {
      const wt = await runOrca(['worktree', 'ps'])
      if (wt.ok) botByWorktree = parseWorktreeBots(wt.result)
      else notices.push('工作區資料讀取失敗')
      folders = scanBotFolders()
      stamps.structure = Date.now()
    }
    if (agentsDue) {
      const res = await runOrca(['agent', 'list'])
      if (res.ok) {
        cliAgents = parseAgents(res.result, botByWorktree)
        stamps.agents = Date.now()
      } else notices.push('worker 清單讀取失敗')
    }
    if (itemsDue) {
      const mail: MailItem[] = []
      for (const bot of bots) {
        const res = await runOrca(['bot', 'item', 'list', '--bot', bot.name])
        if (res.ok) mail.push(...parseItems(res.result, bot.name))
      }
      items = mail
      stamps.items = Date.now()
    }

    const rows = await readGroupRows()
    if (rows.ok) {
      groupsRead = parseGroupRows(rows.rows)
      cachedGroups = groupsRead
      // Stored as a JSON string: storage values must be plain JSON.
      await orca.storage.set(GROUP_CACHE_KEY, JSON.stringify({ at: Date.now(), groups: groupsRead }))
    } else {
      groupsRead = null
      await loadCachedGroups()
      notices.push(rows.reason)
    }
    return true
  }

  /** The host-API pass (panel open, after an agent event). Starts no process. */
  async function hostPass(): Promise<void> {
    lastHostAt = Date.now()
    try {
      const list = await orca.host.call('workspace.list', { includeStatus: true })
      const rows: WorkerRow[] = []
      for (const id of busyWorkspaceIds(list).slice(0, HOST_MAX_WORKSPACES)) {
        const res = await orca.host.call('agents.list', { workspaceId: id })
        rows.push(...parseHostAgents(id, res, botByWorktree))
      }
      hostAgents = rows
    } catch (error) {
      orca.log(`host pass failed: ${error instanceof Error ? error.message : 'unknown'}`)
    }
    await publish()
  }

  /** Builds the snapshot and pushes the 「等你 N」 count to the status bar and open panels. */
  async function publish(): Promise<void> {
    // Host-API rows only count while the panel is open; they describe that moment.
    const liveHost = isOpen(Date.now()) ? hostAgents : []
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
      items,
      notices,
      now: Date.now()
    })
    const waiting = snapshot.waiting
    try {
      await orca.host.call('statusBar.update', {
        id: STATUS_ITEM,
        text: `等你 ${waiting}`,
        tone: waiting > 0 ? 'accent' : 'neutral'
      })
    } catch {
      // Desktop only; the panel still shows the count.
    }
    orca.panels.post('captain.changed', { waiting })
  }

  /** One CLI pass at a time; a request during a pass runs once more afterwards. */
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
        orca.log(`cli pass failed: ${error instanceof Error ? error.message : 'unknown'}`)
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

  /** Agent events: only while the panel is open; debounced and rate-limited. */
  function onAgentEvent(): void {
    if (!isOpen(Date.now()) || eventTimer) return
    const wait = Math.max(EVENT_DEBOUNCE_MS, EVENT_MIN_GAP_MS - (Date.now() - lastHostAt))
    eventTimer = setTimeout(() => {
      eventTimer = null
      void hostPass()
    }, wait)
  }

  // Tick: checks timestamps only; starts a process only when a pass is due.
  setInterval(() => void runCli(), TICK_MS)
  orca.events.on('agent.status.changed', onAgentEvent)
  orca.events.on('workspace.changed', onAgentEvent)
  void runCli()

  // ---- panel requests ----------------------------------------------------------------------
  orca.panels.handle('captain.snapshot', async () => {
    const wasOpen = isOpen(Date.now())
    lastPanelSeen = Date.now()
    if (!snapshot) await runCli()
    else void runCli()
    if (!wasOpen) void hostPass()
    return snapshot ?? EMPTY_SNAPSHOT(Date.now())
  })

  /** A bot's picture, sent on its own so each snapshot stays small. */
  orca.panels.handle('captain.avatar', async ({ botId }: { botId: string }) => {
    const folder = folders.find((f) => f.id === botId)
    const key = folder ? avatarKeyOf(folder) : null
    if (!folder || !key) return { dataUrl: null }
    if (!avatarCache.has(key)) {
      const read = readAvatarDataUrl(folder)
      avatarCache.set(key, read.ok ? read.dataUrl : null)
    }
    return { dataUrl: avatarCache.get(key) ?? null }
  })

  orca.panels.handle('captain.open', async (target: OpenTarget): Promise<OpenResult> => {
    lastPanelSeen = Date.now()
    const plan = planOpen(target)
    if (plan.type === 'none') return { ok: false, message: plan.reason }
    if (plan.type === 'bot-home') {
      const chats = await runOrca(['bot', 'chats', '--bot', plan.botName])
      if (!chats.ok) return { ok: false, message: `讀不到這個 Bot 的對話：${chats.message}` }
      const chatId = homeChatId(parseBotChats(chats.result))
      if (!chatId) return { ok: false, message: '查不到這個 Bot 的 Home Chat' }
      const res = await runOrca(botChatOpenArgs(chatId, plan.botName))
      return res.ok ? { ok: true, message: '已打開 Bot 對話' } : { ok: false, message: res.message }
    }
    if (plan.type === 'cli') {
      const res = await runOrca(plan.args)
      return res.ok ? { ok: true, message: `已打開${plan.note}` } : { ok: false, message: res.message }
    }
    try {
      if (plan.type === 'workspace') await orca.host.call('workspace.open', { workspaceId: plan.workspaceId })
      else await orca.host.call('terminal.focus', { terminalId: plan.terminalId })
      return { ok: true, message: `已打開${plan.note}` }
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : '打開失敗' }
    }
  })

  // The status bar item runs this command; it opens the panel through the Orca CLI.
  orca.commands.register(COMMAND_OPEN, async () => {
    const res = await runOrca(['plugin', 'open', PLUGIN_KEY, '--panel', 'captain-room'])
    return res.ok ? '已打開船長室' : res.message
  })
}
