// CaptainRoom worker: wires the real CLI, host API, storage and timers into the refresher
// (src/refresh.ts), and answers the panel's requests.
import type { OrcaWorkerApi } from 'orca/worker'
import { avatarKeyOf, readAvatarDataUrl, readGroupRows, runOrca, scanBotFolders } from './io'
import { createRefresher } from './refresh'
import { botChatOpenArgs, planOpen } from './route'
import { homeChatId, parseBotChats } from './parse'
import { buildSnapshot } from './snapshot'
import type { OpenResult, OpenTarget, Snapshot } from './model'

const TICK_MS = 60_000
const COMMAND_OPEN = 'captain-room.open'
const PLUGIN_KEY = 'local.captain-room'
const STATUS_ITEM = 'waiting'

const EMPTY_SNAPSHOT = (now: number): Snapshot =>
  buildSnapshot({ bots: [], avatarKeys: new Map(), groups: null, cachedGroups: null, agents: [], items: [], notices: ['尚未讀到資料'], now })

export default function activate(orca: OrcaWorkerApi): void {
  const refresher = createRefresher({
    cli: (args) => runOrca(args),
    readGroups: () => readGroupRows(),
    scanFolders: () => scanBotFolders(),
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

  setInterval(() => void refresher.tick(), TICK_MS)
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

  const avatarCache = new Map<string, string | null>()
  orca.panels.handle('captain.avatar', async ({ botId }: { botId: string }) => {
    const folder = scanBotFolders().find((f) => f.id === botId)
    const key = folder ? avatarKeyOf(folder) : null
    if (!folder || !key) return { dataUrl: null }
    if (!avatarCache.has(key)) {
      const read = readAvatarDataUrl(folder)
      avatarCache.set(key, read.ok ? read.dataUrl : null)
    }
    return { dataUrl: avatarCache.get(key) ?? null }
  })

  orca.panels.handle('captain.open', async (target: OpenTarget): Promise<OpenResult> => {
    refresher.touchPanel()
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

  orca.commands.register(COMMAND_OPEN, async () => {
    const res = await runOrca(['plugin', 'open', PLUGIN_KEY, '--panel', 'captain-room'])
    return res.ok ? '已打開船長室' : res.message
  })
}

