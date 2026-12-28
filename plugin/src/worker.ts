// CaptainRoom worker: wires the real CLI, host API, storage and timers into the refresher
// (src/refresh.ts), and answers the panel's requests. `activate` takes its I/O as a parameter so
// tests can run it with fakes; the defaults are the real CLI, database and folders.
import type { OrcaWorkerApi } from 'orca/worker'
import {
  avatarKeyOf,
  readAvatarDataUrl,
  readGroupRows,
  runOrca,
  scanBotFolders,
  type AvatarRead,
  type BotFolder,
  type FolderScan,
  type GroupRead
} from './io'
import { createRefresher } from './refresh'
import { botChatOpenArgs, planOpen } from './route'
import { findPluginKey, homeChatId, parseBotChats, terminalForSession, type Envelope } from './parse'
import { buildSnapshot } from './snapshot'
import type { AvatarResult, OpenResult, OpenTarget, Snapshot } from './model'
import type { Plan } from './route'

const TICK_MS = 60_000
export const COMMAND_OPEN = 'captain-room.open'
export const PANEL_ID = 'captain-room'

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback
}
const STATUS_ITEM = 'waiting'
const MINUTE = 60_000
/** A picture that is missing or cannot be read is tried again after 5, 10, 20 … minutes, at most 60. */
export const AVATAR_RETRY_BASE_MS = 5 * MINUTE
export const AVATAR_RETRY_MAX_MS = 60 * MINUTE

/** The side effects the worker needs from outside. The defaults are the real ones. */
export interface WorkerIo {
  cli(args: string[]): Promise<Envelope>
  readGroups(): Promise<GroupRead>
  scanFolders(): FolderScan
  readAvatar(folder: BotFolder): AvatarRead
  /** The clock for picture retries; the default is `Date.now`. */
  now?(): number
}

export const defaultIo: WorkerIo = {
  cli: (args) => runOrca(args),
  readGroups: () => readGroupRows(),
  scanFolders: () => scanBotFolders(),
  readAvatar: (folder) => readAvatarDataUrl(folder)
}

const EMPTY_SNAPSHOT = (now: number): Snapshot =>
  buildSnapshot({ bots: [], avatarKeys: new Map(), groups: null, cachedGroups: null, agents: [], items: [], notices: ['尚未讀到資料'], now })

interface AvatarEntry {
  read: AvatarRead
  /** Last time the picture was read (for the retry delay). */
  retryAt: number
  failures: number
}

/** A picture that is final (read, a mascot, or too big) is kept; a failure is kept only until its retry time. */
const FINAL_AVATAR = new Set(['mascot', 'too-large'])

/** Starts the worker. Returns a dispose function that stops the timers (used by tests). */
export function activate(orca: OrcaWorkerApi, io: WorkerIo = defaultIo, tickMs = TICK_MS): () => void {
  const clock = (): number => (io.now ? io.now() : Date.now())
  const refresher = createRefresher({
    cli: (args) => io.cli(args),
    readGroups: () => io.readGroups(),
    scanFolders: () => io.scanFolders(),
    storageGet: (key) => orca.storage.get(key),
    storageSet: (key, value) => orca.storage.set(key, value),
    locale: Intl.DateTimeFormat().resolvedOptions().locale,
    setStatus: async (text, tone) => {
      await orca.host.call('statusBar.update', { id: STATUS_ITEM, text, tone })
    },
    post: (waiting) => orca.panels.post('captain.changed', { waiting }),
    log: (message) => orca.log(message),
    now: () => Date.now(),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>)
  })

  // tickMs of 0 starts no interval (tests); the real worker always passes the minute.
  const timer = tickMs > 0 ? setInterval(() => void refresher.tick(), tickMs) : null
  orca.events.on('agent.status.changed', () => refresher.onAgentEvent())
  orca.events.on('workspace.changed', () => refresher.onAgentEvent())
  void refresher.tick()

  orca.panels.handle('captain.snapshot', async () => {
    refresher.touchPanel()
    if (!refresher.snapshot()) await refresher.runCli()
    else void refresher.runCli()
    const snap = refresher.snapshot() ?? EMPTY_SNAPSHOT(Date.now())
    return { ...snap, version: refresher.version() }
  })

  // The heartbeat starts no process. Its answer carries the snapshot version: a panel whose copy is older
  // reads the snapshot again, which recovers a change notification that was missed.
  orca.panels.handle('captain.heartbeat', () => {
    refresher.heartbeat()
    return { ok: true as const, version: refresher.version() }
  })

  // A picture is read again after its retry time when it failed (missing or unavailable), and kept for
  // good when it was read or is a mascot or too big. Between retries the cached answer is returned.
  const avatarCache = new Map<string, AvatarEntry>()
  orca.panels.handle('captain.avatar', async ({ botId }: { botId: string }): Promise<AvatarResult> => {
    const scan = io.scanFolders()
    if (!scan.ok) return { dataUrl: null, reason: 'unavailable' }
    const folder = scan.folders.find((f) => f.id === botId)
    if (!folder) return { dataUrl: null, reason: 'missing' }
    const key = avatarKeyOf(folder)
    if (!key) return { dataUrl: null, reason: 'mascot' }
    const now = clock()
    const entry = avatarCache.get(key)
    let read: AvatarRead
    if (entry && (entry.retryAt === Infinity || now < entry.retryAt)) {
      read = entry.read
    } else {
      read = io.readAvatar(folder)
      const failures = (entry?.failures ?? 0) + 1
      if (read.ok || FINAL_AVATAR.has(read.reason)) {
        avatarCache.set(key, { read, retryAt: Infinity, failures: 0 })
      } else {
        const delay = Math.min(AVATAR_RETRY_BASE_MS * 2 ** (failures - 1), AVATAR_RETRY_MAX_MS)
        avatarCache.set(key, { read, retryAt: now + delay, failures })
      }
    }
    return read.ok ? { dataUrl: read.dataUrl } : { dataUrl: null, reason: read.reason }
  })

  orca.panels.handle('captain.open', async (target: OpenTarget): Promise<OpenResult> => {
    refresher.touchPanel()
    const plan = planOpen(target)
    if (plan.type === 'none') return { ok: false, message: plan.reason }
    if (plan.type === 'bot-chat') {
      const res = await io.cli(botChatOpenArgs(plan.chatId, plan.botName))
      return res.ok ? { ok: true, message: '已打開這個對話' } : { ok: false, message: res.message }
    }
    if (plan.type === 'bot-home') {
      const chats = await io.cli(['bot', 'chats', '--bot', plan.botName])
      if (!chats.ok) return { ok: false, message: `讀不到這個 Bot 的對話：${chats.message}` }
      const chatId = homeChatId(parseBotChats(chats.result))
      if (!chatId) return { ok: false, message: '查不到這個 Bot 的 Home Chat' }
      const res = await io.cli(botChatOpenArgs(chatId, plan.botName))
      return res.ok ? { ok: true, message: '已打開 Bot 對話' } : { ok: false, message: res.message }
    }
    if (plan.type === 'worker') return openWorker(plan)
    try {
      await orca.host.call('workspace.open', { workspaceId: plan.workspaceId })
      return { ok: true, message: `已打開${plan.note}` }
    } catch (error) {
      return { ok: false, message: errorText(error, '打開失敗') }
    }
  })

  /** Opens the workspace of a worker and says so: it is not the conversation. */
  async function openWorkspaceOnly(workspaceId: string, reason: string): Promise<OpenResult> {
    try {
      await orca.host.call('workspace.open', { workspaceId })
      return { ok: true, message: `只打開了工作區（${reason}），不是這個 worker 的對話` }
    } catch (error) {
      return { ok: false, message: errorText(error, '打開工作區失敗') }
    }
  }

  /**
   * A worker: find its terminal in its workspace's host agent list (by session id) and focus it. When no
   * terminal is found, the query fails, or the host does not switch, the workspace is opened instead.
   */
  async function openWorker(plan: Extract<Plan, { type: 'worker' }>): Promise<OpenResult> {
    if (!plan.sessionId) return openWorkspaceOnly(plan.workspaceId, '這個 worker 沒有對話 id')
    let list: unknown
    try {
      list = await orca.host.call('agents.list', { workspaceId: plan.workspaceId })
    } catch (error) {
      return openWorkspaceOnly(plan.workspaceId, `查詢終端機失敗：${errorText(error, '未知錯誤')}`)
    }
    const terminalId = terminalForSession(list, plan.sessionId)
    if (!terminalId) return openWorkspaceOnly(plan.workspaceId, '工作區中找不到這個 worker 的終端機')
    try {
      // `focused: false` means the host did not switch: the focus request was superseded or the window stayed put.
      const focus = (await orca.host.call('terminal.focus', { terminalId })) as { focused?: unknown } | null
      if (focus && focus.focused === false) return openWorkspaceOnly(plan.workspaceId, 'Orca 沒有把焦點切到這個終端機')
      return { ok: true, message: '已切到這個 worker 的終端機' }
    } catch (error) {
      return openWorkspaceOnly(plan.workspaceId, `切換終端機失敗：${errorText(error, '未知錯誤')}`)
    }
  }

  // The plugin key is looked up from `plugin list`, not hardcoded: Orca assigns it.
  orca.commands.register(COMMAND_OPEN, async () => {
    const list = await io.cli(['plugin', 'list'])
    if (!list.ok) return `查不到外掛清單：${list.message}`
    const key = findPluginKey(list.result, COMMAND_OPEN)
    if (!key) return '查不到船長室外掛，請確認外掛已安裝並啟用'
    const res = await io.cli(['plugin', 'open', key, '--panel', PANEL_ID])
    return res.ok ? '已打開船長室' : res.message
  })

  return () => {
    if (timer !== null) clearInterval(timer)
    refresher.dispose()
  }
}

export default function activateDefault(orca: OrcaWorkerApi): void {
  activate(orca)
}
