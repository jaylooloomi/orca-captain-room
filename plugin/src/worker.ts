// CaptainRoom worker: keeps the snapshot, updates the status-bar count, and runs clicks.
// Cost rules (the PC is busy): refresh on events with a debounce and a minimum gap; otherwise
// refresh slowly. When the panel has not asked for a while, refresh only the 「等你 N」 count.
import type { OrcaWorkerApi } from 'orca/worker'
import { buildSnapshot, type SnapshotInput } from './snapshot'
import { botChatOpenArgs, planOpen } from './route'
import {
  parseAgents,
  parseBotChats,
  parseBotList,
  parseGroupRows,
  parseItems,
  parseWorktreeBots,
  homeChatId,
  type BotInfo,
  type GroupRecord
} from './parse'
import { readAvatarDataUrl, readGroupRows, runOrca, scanBotFolders } from './io'
import type { MailItem, OpenResult, OpenTarget, Snapshot, WorkerRow } from './model'

const EVENT_DEBOUNCE_MS = 3_000
const MIN_FULL_GAP_MS = 30_000
const VISIBLE_FULL_MS = 120_000 // full refresh while the panel is in use
const HIDDEN_ITEMS_MS = 900_000 // count-only refresh while it is not
const PANEL_IDLE_MS = 300_000 // no snapshot request for this long = panel closed
const TICK_MS = 30_000
const STATUS_ITEM = 'waiting'
const GROUP_CACHE_KEY = 'groups.cache'

export default function activate(orca: OrcaWorkerApi): void {
  // ---- state -------------------------------------------------------------------------------
  let snapshot: Snapshot | null = null
  let bots: BotInfo[] = []
  let workers: WorkerRow[] = []
  let botByWorktree = new Map<string, string>()
  let groupsFromRead: GroupRecord[] | null = null
  let cachedGroups: GroupRecord[] | null = null
  let avatars = new Map<string, string>()
  let notices: string[] = []
  let lastPanelSeen = 0
  let lastFullAt = 0
  let lastItemsAt = 0
  let debounce: ReturnType<typeof setTimeout> | null = null
  let inFlight: Promise<void> | null = null
  let again = false

  const panelVisible = (now: number): boolean => now - lastPanelSeen < PANEL_IDLE_MS

  // ---- refresh -----------------------------------------------------------------------------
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

  async function readStructure(): Promise<void> {
    notices = []
    const botRes = await runOrca(['bot', 'list'])
    if (botRes.ok) bots = parseBotList(botRes.result)
    else notices.push('Bot 清單讀取失敗')

    const wt = await runOrca(['worktree', 'ps'])
    if (wt.ok) botByWorktree = parseWorktreeBots(wt.result)
    else notices.push('工作區資料讀取失敗')

    const agents = await runOrca(['agent', 'list'])
    if (agents.ok) workers = parseAgents(agents.result, botByWorktree)
    else notices.push('worker 清單讀取失敗')

    const rows = await readGroupRows()
    if (rows.ok) {
      groupsFromRead = parseGroupRows(rows.rows)
      cachedGroups = groupsFromRead
      // Stored as a JSON string: storage values must be plain JSON, and this is a typed record.
      await orca.storage.set(GROUP_CACHE_KEY, JSON.stringify({ at: Date.now(), groups: groupsFromRead }))
    } else {
      groupsFromRead = null
      await loadCachedGroups()
    }

    avatars = new Map()
    for (const folder of scanBotFolders()) {
      const url = readAvatarDataUrl(folder)
      if (url) avatars.set(folder.id, url)
    }
  }

  async function readMail(): Promise<MailItem[]> {
    const mail: MailItem[] = []
    for (const bot of bots) {
      const res = await runOrca(['bot', 'item', 'list', '--bot', bot.name])
      if (!res.ok) continue
      mail.push(...parseItems(res.result, bot.name))
    }
    return mail
  }

  async function refresh(structure: boolean): Promise<void> {
    const now = Date.now()
    if (structure) {
      await readStructure()
      lastFullAt = now
    } else if (bots.length === 0) {
      // Items need the bot list; read it once when there is none yet.
      const botRes = await runOrca(['bot', 'list'])
      if (botRes.ok) bots = parseBotList(botRes.result)
    }
    const mail = await readMail()
    lastItemsAt = now
    const input: SnapshotInput = {
      bots,
      avatars,
      groups: groupsFromRead,
      cachedGroups,
      workers,
      mail,
      notices,
      now
    }
    snapshot = buildSnapshot(input)
    const waiting = snapshot.waiting
    await orca.host.call('statusBar.update', {
      id: STATUS_ITEM,
      text: `等你 ${waiting}`,
      tone: waiting > 0 ? 'accent' : 'neutral'
    })
    orca.panels.post('captain.changed', { waiting })
  }

  /** Runs one refresh at a time; a request that arrives meanwhile runs once more afterwards. */
  function run(structure: boolean): Promise<void> {
    if (inFlight) {
      again = again || structure
      return inFlight
    }
    inFlight = (async () => {
      try {
        await refresh(structure)
      } catch (error) {
        orca.log(`refresh failed: ${error instanceof Error ? error.message : 'unknown'}`)
      } finally {
        inFlight = null
        if (again) {
          again = false
          void run(true)
        }
      }
    })()
    return inFlight
  }

  /** Event-driven refresh: debounced, and never closer than MIN_FULL_GAP_MS to the last one. */
  function requestRefresh(): void {
    if (debounce) return
    const wait = Math.max(EVENT_DEBOUNCE_MS, MIN_FULL_GAP_MS - (Date.now() - lastFullAt))
    debounce = setTimeout(() => {
      debounce = null
      void run(true)
    }, wait)
  }

  // Slow tick: full refresh while the panel is in use, count-only while it is closed.
  setInterval(() => {
    const now = Date.now()
    if (panelVisible(now)) {
      if (now - lastFullAt >= VISIBLE_FULL_MS) void run(true)
    } else if (now - lastItemsAt >= HIDDEN_ITEMS_MS) {
      void run(false)
    }
  }, TICK_MS)

  orca.events.on('agent.status.changed', () => requestRefresh())
  orca.events.on('workspace.changed', () => requestRefresh())
  // The first read happens right away so the status bar shows 「等你 N」 before the panel opens.
  void run(true)

  // ---- panel requests ----------------------------------------------------------------------
  orca.panels.handle('captain.snapshot', async () => {
    lastPanelSeen = Date.now()
    if (!snapshot) await run(true)
    else if (Date.now() - lastFullAt >= VISIBLE_FULL_MS) void run(true)
    return snapshot ?? buildSnapshot({ bots, avatars, groups: null, cachedGroups, workers, mail: [], notices: ['尚未讀到資料'], now: Date.now() })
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
}
