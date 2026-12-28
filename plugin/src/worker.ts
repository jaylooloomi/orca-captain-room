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
import { findPluginKey, homeChatId, parseBotChats, type Envelope } from './parse'
import { buildSnapshot } from './snapshot'
import type { AvatarResult, OpenResult, OpenTarget, Snapshot } from './model'

const TICK_MS = 60_000
export const COMMAND_OPEN = 'captain-room.open'
export const PANEL_ID = 'captain-room'
const STATUS_ITEM = 'waiting'

/** The side effects the worker needs from outside. The defaults are the real ones. */
export interface WorkerIo {
  cli(args: string[]): Promise<Envelope>
  readGroups(): Promise<GroupRead>
  scanFolders(): FolderScan
  readAvatar(folder: BotFolder): AvatarRead
}

export const defaultIo: WorkerIo = {
  cli: (args) => runOrca(args),
  readGroups: () => readGroupRows(),
  scanFolders: () => scanBotFolders(),
  readAvatar: (folder) => readAvatarDataUrl(folder)
}

const EMPTY_SNAPSHOT = (now: number): Snapshot =>
  buildSnapshot({ bots: [], avatarKeys: new Map(), groups: null, cachedGroups: null, agents: [], items: [], notices: ['尚未讀到資料'], now })

/** Starts the worker. Returns a dispose function that stops the timers (used by tests). */
export function activate(orca: OrcaWorkerApi, io: WorkerIo = defaultIo, tickMs = TICK_MS): () => void {
  const refresher = createRefresher({
    cli: (args) => io.cli(args),
    readGroups: () => io.readGroups(),
    scanFolders: () => io.scanFolders(),
    hostCall: (method, params) => orca.host.call(method as 'workspace.list', params as { includeStatus: boolean }),
    storageGet: (key) => orca.storage.get(key),
    storageSet: (key, value) => orca.storage.set(key, value),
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
    const wasOpen = refresher.touchPanel()
    if (!refresher.snapshot()) await refresher.runCli()
    else void refresher.runCli()
    if (!wasOpen) void refresher.hostPass()
    return refresher.snapshot() ?? EMPTY_SNAPSHOT(Date.now())
  })

  orca.panels.handle('captain.heartbeat', () => {
    refresher.heartbeat()
    return { ok: true as const }
  })

  // Only pictures that were read successfully are cached. A transient failure is retried on the
  // next request, and a picture that was replaced gets a new key (its revision changed).
  const avatarCache = new Map<string, AvatarRead>()
  orca.panels.handle('captain.avatar', async ({ botId }: { botId: string }): Promise<AvatarResult> => {
    const scan = io.scanFolders()
    if (!scan.ok) return { dataUrl: null, reason: 'unavailable' }
    const folder = scan.folders.find((f) => f.id === botId)
    if (!folder) return { dataUrl: null, reason: 'missing' }
    const key = avatarKeyOf(folder)
    if (!key) return { dataUrl: null, reason: 'mascot' }
    let read = avatarCache.get(key)
    if (!read) {
      read = io.readAvatar(folder)
      if (read.ok || read.reason !== 'unavailable') avatarCache.set(key, read)
    }
    return read.ok ? { dataUrl: read.dataUrl } : { dataUrl: null, reason: read.reason }
  })

  orca.panels.handle('captain.open', async (target: OpenTarget): Promise<OpenResult> => {
    refresher.touchPanel()
    const plan = planOpen(target)
    if (plan.type === 'none') return { ok: false, message: plan.reason }
    if (plan.type === 'bot-home') {
      const chats = await io.cli(['bot', 'chats', '--bot', plan.botName])
      if (!chats.ok) return { ok: false, message: `讀不到這個 Bot 的對話：${chats.message}` }
      const chatId = homeChatId(parseBotChats(chats.result))
      if (!chatId) return { ok: false, message: '查不到這個 Bot 的 Home Chat' }
      const res = await io.cli(botChatOpenArgs(chatId, plan.botName))
      return res.ok ? { ok: true, message: '已打開 Bot 對話' } : { ok: false, message: res.message }
    }
    if (plan.type === 'cli') {
      const res = await io.cli(plan.args)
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
  }
}

export default function activateDefault(orca: OrcaWorkerApi): void {
  activate(orca)
}
