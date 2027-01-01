import { parseAskBots } from './duet-guard'
import { commandText, duetText, statusAction, startupLanguage, supportedLanguage } from './status-label'
import { ambiguousBots, createDuetChannel, duetLimits, duetValues, DUET_SETTINGS, workspaceProblem } from './duet-channel'
import type { PanelView } from './protocol'
// CaptainRoom worker: wires the real CLI, host API, storage and timers into the refresher
// (src/refresh.ts), and answers the panel's requests. `activate` takes its I/O as a parameter so
// tests can run it with fakes; the defaults are the real CLI, database and folders.
import type { OrcaWorkerApi } from 'orca/worker'
import {
  sendItemLink,
  avatarKeyOf,
  readAvatarDataUrl,
  questionReaderFor,
  type readQuestions,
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
import { parseBotList, itemDetail, findPluginKey, homeChatId, parseBotChats, terminalForSession, type Envelope } from './parse'
import { buildSnapshot } from './snapshot'
import type { AvatarResult, OpenResult, OpenTarget, Snapshot } from './model'
import type { Plan } from './route'

const TICK_MS = 60_000
export const COMMAND_OPEN = 'captain-room.open'
export const COMMAND_DUET_OPEN = 'captain-room.duet.open'
export const COMMAND_DUET_CLOSE = 'captain-room.duet.close'
export const PANEL_ID = 'captain-room'

function cliFailure(code: string, fallback: string) {
  return code === 'orca_not_found' ? 'cliMissing' : code === 'timeout' ? 'cliTimeout' : fallback
}
function panelCommandFailure(code: string, fallback: string) {
  if (code === 'bad_json') return 'cliInvalid'
  if (code === 'cancelled') return 'cliCancelled'
  return cliFailure(code, fallback)
}

const STATUS_ITEM = 'waiting'
const MINUTE = 60_000
/** Retry a file still being written after a few seconds. */
export const AVATAR_RETRY_BASE_MS = 3000
export const AVATAR_RETRY_MAX_MS = MINUTE

/** The side effects the worker needs from outside. The defaults are the real ones. */
export interface WorkerIo {
  cli(args: string[], signal?: AbortSignal): Promise<Envelope>
  openItem?(url: string): Promise<boolean | 'timeout'>
  readQuestions?: typeof readQuestions
  readGroups(): Promise<GroupRead>
  scanFolders(): FolderScan
  readAvatar(folder: BotFolder): AvatarRead
  /** The clock for picture retries; the default is `Date.now`. */
  now?(): number
}

export const defaultIo: WorkerIo = {
  cli: (args, signal) => runOrca(args, 20000, undefined, signal),
  openItem: sendItemLink,
  readQuestions: questionReaderFor(process.platform),
  readGroups: () => readGroupRows(),
  scanFolders: () => scanBotFolders(),
  readAvatar: (folder) => readAvatarDataUrl(folder)
}

const EMPTY_SNAPSHOT = (now: number): Snapshot =>
  buildSnapshot({
    bots: [],
    avatarKeys: new Map(),
    groups: [],
    cachedGroups: null,
    agents: [],
    items: [],
    notices: ['Loading'],
    now
  })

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
  const avatarCache = new Map<string, AvatarEntry>()
  function scanFolders() {
    const scan = io.scanFolders()
    if (scan.ok && avatarCache.size) {
      const keys = new Set(scan.folders.map(avatarKeyOf))
      for (const key of avatarCache.keys()) if (!keys.has(key)) avatarCache.delete(key)
    }
    return scan
  }
  let stopped = false
  let panelLanguage = ''
  let savedLanguage = ''
  let pendingWrite = Promise.resolve()
  function rememberLanguage(locale: string) {
    if (savedLanguage === locale) return
    savedLanguage = locale
    pendingWrite = pendingWrite.then(async () => {
      try { await orca.storage.set('panelLanguage', locale) }
      catch { if (savedLanguage === locale) savedLanguage = '' }
    })
  }
  const refresher = createRefresher({
    cli: (args) => io.cli(args),
    readQuestions: io.readQuestions,
    readGroups: () => io.readGroups(),
    scanFolders,
    storageGet: (key) => orca.storage.get(key),
    storageSet: (key, value) => orca.storage.set(key, value),
    locale: 'en',
    setStatus: async (text, tone) => {
      await orca.host.call('statusBar.update', { id: STATUS_ITEM, text, tone, tooltip: text + ' · ' + statusAction(panelLanguage) })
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
  void (async () => {
    let saved: unknown
    try { saved = await orca.storage.get('panelLanguage') } catch { /* optional cache */ }
    if (stopped) return
    if (!panelLanguage) {
      panelLanguage = startupLanguage(saved)
      if (saved === panelLanguage) savedLanguage = panelLanguage
      refresher.language(panelLanguage)
    }
    await refresher.tick()
  })()

  const faults = new Map<string, Set<string>>()
  let windowStart = clock(),
    logged = 0
  function fault(source: string, code: string) {
    if (code === 'recovered') {
      faults.delete(source)
      return
    }
    const codes = faults.get(source) ?? new Set<string>()
    if (codes.has(code)) return
    codes.add(code)
    faults.set(source, codes)
    if (clock() - windowStart >= 60000) {
      windowStart = clock()
      logged = 0
    }
    if (logged++ < 12)
      orca.log(
        'CaptainRoom ' +
          source +
          ' ' +
          code +
          (code === 'invalid_result' || code === 'non_json' ? ' — invalid or non-JSON reply' : '')
      )
  }
  const allowedCodes = new Set([
    'unknown_method',
    'timeout',
    'unavailable',
    'invalid_result',
    'invalid_response',
    'invalid_params',
    'internal_error',
    'request_failed',
    'handler_error',
    'host_error',
    'permission_denied',
    'unknown',
    'non_json',
    'recovered'
  ])
  orca.panels.handle('captain.fault', (input: { source: string; code: string }) => {
    if (
      !input ||
      !['refresh', 'captain.avatar', 'captain.heartbeat'].includes(input.source) ||
      !allowedCodes.has(input.code) ||
      Object.keys(input).length !== 2
    )
      return { ok: false }
    fault(input.source, input.code)
    return { ok: true }
  })
  let view: PanelView | undefined
  let shownItem: { uid: string; number: unknown } | undefined
  const reads = new Map<string, AbortController>()
  orca.panels.handle('captain.cancel', ({ token }: { token: string }) => {
    reads.get(token)?.abort()
    return { ok: true }
  })
  orca.panels.handle('captain.detail', async ({ id, token }: { id: string; token: string }) => {
    if (typeof id !== 'string' || !/^[a-zA-Z0-9_][\w:.-]*$/.test(id) || typeof token !== 'string' || reads.has(token))
      return { state: 'error' }
    const controller = new AbortController()
    reads.set(token, controller)
    try {
      const response = await io.cli(['bot', 'item', 'show', id], controller.signal)
      const detail = itemDetail(response, id)
      const item = response.ok ? (response.result as { item?: { uid?: string; number?: unknown } } | null)?.item : null
      if (!controller.signal.aborted && item?.uid === id) shownItem = { uid: id, number: item.number }
      if (detail.state === 'answered' || detail.state === 'missing') await refresher.dismiss(id)
      return detail
    } catch {
      return { state: 'error' }
    } finally {
      reads.delete(token)
    }
  })

  orca.panels.handle('captain.snapshot', (input) => {
    if (supportedLanguage(input?.locale)) {
      panelLanguage = input.locale
      rememberLanguage(panelLanguage)
      refresher.language(panelLanguage)
    }
    refresher.touchPanel()
    // Even the first full pass can outlast the bridge deadline. Refreshes post captain.changed.
    void refresher.runCli()
    const snap = refresher.snapshot()
    if (!snap) return { ...EMPTY_SNAPSHOT(Date.now()), loading: true, version: refresher.version() }
    return { ...snap, version: refresher.version(), ...(view ? { view } : {}) }
  })

  // The heartbeat starts no process. Its answer carries the snapshot version: a panel whose copy is older
  // reads the snapshot again, which recovers a change notification that was missed.
  orca.panels.handle('captain.heartbeat', () => {
    refresher.heartbeat()
    return { ok: true as const, version: refresher.version() }
  })

  // A picture is read again after its retry time when it failed (missing or unavailable), and kept for
  // good when it was read or is a mascot or too big. Between retries the cached answer is returned.
  orca.panels.handle('captain.avatar', async ({ botId, key: expected, reload }): Promise<AvatarResult> => {
    const scan = scanFolders()
    if (!scan.ok) return { dataUrl: null, reason: 'unavailable' }
    const folder = scan.folders.find((f) => f.id === botId)
    if (!folder) return { dataUrl: null, reason: 'missing' }
    const key = avatarKeyOf(folder)
    if (!key) return { dataUrl: null, reason: 'mascot' }
    const now = clock()
    if (expected !== undefined && expected !== key) return { dataUrl: null, reason: 'unavailable' }
    // A file can be readable before it is complete. Let the panel reject undecodable bytes.
    if (reload && expected === key) avatarCache.delete(key)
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

  // Bound the navigation queue, not the lifetime of the underlying host or CLI call.
  const timeout = new Error('navigation timeout')
  const pendingTimers = new Set<ReturnType<typeof setTimeout>>()
  async function bounded<T>(start: (active: () => boolean) => Promise<T>): Promise<T> {
    if (stopped) throw timeout
    let active = true
    let handle!: ReturnType<typeof setTimeout>
    const limit = new Promise<never>((_, reject) => {
      handle = setTimeout(() => {
        active = false
        reject(timeout)
      }, 5000)
      pendingTimers.add(handle)
    })
    try {
      return await Promise.race([start(() => active && !stopped), limit])
    } finally {
      active = false
      clearTimeout(handle)
      pendingTimers.delete(handle)
    }
  }

  const delayed: OpenResult = { ok: null, message: 'delayed' }
  let latest = 0
  // A successful switch leaves one pending reveal until plugin open is actually issued.
  let revealPending = false
  let navigation = Promise.resolve()
  let repairQueued = false
  let itemPage = false
  function repairLateSwitch() {
    if (stopped || itemPage) return
    revealPending = true
    if (repairQueued) return
    repairQueued = true
    const token = latest
    navigation = navigation.then(async () => {
      repairQueued = false
      await revealIfNeeded(token)
    })
  }

  async function revealIfNeeded(token: number) {
    if (!stopped && revealPending && token === latest) {
      try {
        const shown = await showPanel(token)
        if (!stopped && token === latest) fault('panel.open', shown.ok ? 'recovered' : 'request_failed')
      } catch (error) {
        if (!stopped) fault('panel.open', error === timeout ? 'timeout' : 'request_failed')
      } finally {
        // A failed key lookup ends this burst unless another click arrived during lookup.
        if (token === latest && !repairQueued) revealPending = false
      }
    }
  }

  orca.panels.handle('captain.open', (target: OpenTarget & { view?: PanelView }) => {
    const token = ++latest
    const task = navigation.then(async (): Promise<OpenResult> => {
      if (stopped || token !== latest) return { ok: false, message: 'superseded' }
      const prior = view
      if (target.view) view = target.view
      let fallback = ''
      if (target.kind === 'bot' && target.replyId) {
        const id = target.replyId
        const snap = refresher.snapshot()
        const row = snap?.mail.find(m => m.itemId === id && m.status === 'needs-you' && m.botName === target.botName)
        const bot = row && snap?.bots?.find(b => b.name === row.botName)
        const number = bot && (refresher.questionNumber(id, bot.id) ?? (shownItem?.uid === id ? shownItem.number : null))
        if (bot && /^[A-Za-z0-9_-]{1,128}$/.test(bot.id) && typeof number === 'number' && /^[1-9][0-9]{0,9}$/.test(String(number))) {
          const url = `orca://bot/${bot.id}?botItem=${number}`
          const sent = await Promise.resolve().then(() => io.openItem?.(url)).catch(() => false)
          if (sent) {
            itemPage = true
            revealPending = false
            if (sent === 'timeout') return {
              ok: null,
              message: 'SentRetryifneeded'
            }
            return { ok: true, message: 'linkSent' }
          }
          fallback = 'linkFailed'
        } else fallback = 'missingNumber'
        if (token !== latest || stopped) return delayed
      }
      itemPage = false
      const result = await bounded(async active => {
        const switched = await switchTarget(target, active)
        if (!active() && switched.ok) repairLateSwitch()
        return switched
      }).catch(error =>
        error === timeout ? delayed : { ok: false, message: 'openFailed' }
      )
      if (stopped) return delayed
      if (result.ok) revealPending = true
      else view = prior
      await revealIfNeeded(token)
      if (fallback) return { ...result, fallback }
      return result
    })
    navigation = task.then(
      () => {},
      () => {}
    )
    return task
  })

  async function switchTarget(target: OpenTarget, active: () => boolean): Promise<OpenResult> {
    refresher.touchPanel()
    const plan = planOpen(target)
    if (plan.type === 'none') return { ok: false, message: plan.reason }
    if (plan.type === 'bot-chat') {
      const res = await io.cli(botChatOpenArgs(plan.chatId, plan.botName))
      return res.ok ? { ok: true, message: 'conversationOpened' } : { ok: false, message: cliFailure(res.code, 'chatFailed') }
    }
    if (plan.type === 'bot-home') {
      const chats = await io.cli(['bot', 'chats', '--bot', plan.botName])
      if (!active()) return delayed
      if (!chats.ok) return { ok: false, message: cliFailure(chats.code, 'chatsFailed') }
      const chatId = homeChatId(parseBotChats(chats.result))
      if (!chatId) return { ok: false, message: 'noHome' }
      const res = await io.cli(botChatOpenArgs(chatId, plan.botName))
      return res.ok ? { ok: true, message: 'botOpened' } : { ok: false, message: cliFailure(res.code, 'chatFailed') }
    }
    if (plan.type === 'worker') return openWorker(plan, active)
    try {
      await orca.host.call('workspace.open', { workspaceId: plan.workspaceId })
      return { ok: true, message: plan.note }
    } catch {
      return { ok: false, message: 'workspaceFailed' }
    }
  }

  /** Opens the workspace of a worker and says so: it is not the conversation. */
  async function openWorkspaceOnly(workspaceId: string, reason: string): Promise<OpenResult> {
    try {
      await orca.host.call('workspace.open', { workspaceId })
      return { ok: true, code: 'workspace', message: reason }
    } catch (error) {
      return { ok: false, message: 'workspaceFailed' }
    }
  }

  /**
   * A worker: find its terminal in its workspace's host agent list (by session id) and focus it. When no
   * terminal is found, the query fails, or the host does not switch, the workspace is opened instead.
   */
  async function openWorker(plan: Extract<Plan, { type: 'worker' }>, active: () => boolean): Promise<OpenResult> {
    if (!plan.sessionId) return openWorkspaceOnly(plan.workspaceId, 'noSession')
    let list: unknown
    try {
      list = await orca.host.call('agents.list', { workspaceId: plan.workspaceId })
    } catch (error) {
      if (!active()) return delayed
      return openWorkspaceOnly(plan.workspaceId, 'queryTerminal')
    }
    if (!active()) return delayed
    const terminalId = terminalForSession(list, plan.sessionId)
    if (!terminalId) return openWorkspaceOnly(plan.workspaceId, 'noTerminal')
    try {
      // `focused: false` means the host did not switch: the focus request was superseded or the window stayed put.
      const focus = (await orca.host.call('terminal.focus', { terminalId })) as { focused?: unknown } | null
      if (focus && focus.focused === false) {
        if (!active()) return delayed
        return openWorkspaceOnly(plan.workspaceId, 'focusDenied')
      }
      return { ok: true, message: 'terminalOpened' }
    } catch (error) {
      if (!active()) return delayed
      return openWorkspaceOnly(plan.workspaceId, 'focusFailed')
    }
  }

  let pluginKey: string | null = null
  async function showPanel(token?: number): Promise<OpenResult> {
    if (!pluginKey) {
      const lookup = () => io.cli(['plugin', 'list'])
      const list = await (token === undefined ? lookup() : bounded(lookup))
      if (!list.ok) return { ok: false, message: panelCommandFailure(list.code, 'pluginsMissing') }
      pluginKey = findPluginKey(list.result, COMMAND_OPEN)
      if (!pluginKey) return { ok: false, message: 'pluginMissing' }
    }
    if (stopped || (token !== undefined && token !== latest)) return { ok: false, message: 'superseded' }
    if (token !== undefined) revealPending = false
    const key = pluginKey
    const reveal = () => io.cli(['plugin', 'open', key, '--panel', PANEL_ID])
    const res = await (token === undefined ? reveal() : bounded(reveal))
    return res.ok ? { ok: true, message: 'panelOpened' } : { ok: false, message: panelCommandFailure(res.code, 'panelFailed') }
  }
  orca.commands.register(COMMAND_OPEN, async () => {
    const result = await showPanel()
    return 'CaptainRoom · ' + commandText(panelLanguage, result.message)
  })

  // Duet channel: a terminal running `claude remote-control`; the panel shows its light beside the
  // first mate. See src/duet-channel.ts.
  const duet = createDuetChannel({
    listBots: async () => {
      const reply = await io.cli(['bot', 'list'])
      return reply.ok ? parseBotList(reply.result) : []
    },
    call: (method, params) => orca.host.call(method as never, (params ?? {}) as never),
    storageGet: (key) => orca.storage.get(key),
    storageSet: (key, value) => orca.storage.set(key, value as never),
    storageDelete: (key) => orca.storage.delete(key),
    post: (panel) => orca.panels.post('captain.duet', panel),
    log: (message) => orca.log(message),
    text: (code) => duetText(panelLanguage, code)
  })
  orca.panels.handle('captain.duet.setup', async () => {
    const [{ settings }, list] = await Promise.all([
      orca.host.call('settings.get', {}),
      orca.host.call('workspace.list', {})
    ])
    const values = duetValues(settings)
    const workspaces = list.workspaces.map((w) => w.name)
    const code = workspaceProblem(values.duetWorkspace, workspaces, list.truncated)
    return { values, invalidBots: !parseAskBots(values.duetAskBots), workspaces, limits: duetLimits(), ambiguousBots: ambiguousBots(refresher.snapshot()?.bots ?? []), ambiguousText: duetText(panelLanguage, 'ambiguousBoss'), truncated: !!list.truncated, problem: code ? duetText(panelLanguage, code) : '' }
  })
  orca.panels.handle('captain.duet.set', async ({ key, value }: { key: string; value: unknown }) => {
    if (!Object.values(DUET_SETTINGS).some((allowed) => allowed === key) || typeof value !== 'string') {
      return { ok: false }
    }
    if (key === DUET_SETTINGS.askBots) {
      const selected = parseAskBots(value)
      if (!selected) return { ok: false }
      return orca.host.call('settings.set', { key, value: JSON.stringify(selected) })
    }
    if (value.length > duetLimits()[key as keyof ReturnType<typeof duetLimits>] || /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(value)) return { ok: false }
    return orca.host.call('settings.set', { key, value })
  })
  orca.panels.handle('captain.duet.state', async () => ({ state: await duet.refresh(), ...(await duet.panelNow()) }))
  orca.panels.handle('captain.duet.firstMate', ({ firstMate }: { firstMate?: string }) => {
    duet.rememberFirstMate(firstMate ?? '')
    return { ok: true }
  })
  orca.panels.handle('captain.duet.open', async ({ firstMate }: { firstMate?: string }) => {
    duet.rememberFirstMate(firstMate ?? '')
    const result = await duet.open(firstMate ?? '')
    // The panel shows the reason next to the light, in the panel's language.
    return { ...result, text: duetText(panelLanguage, result.message) }
  })
  orca.panels.handle('captain.duet.close', async () => {
    const result = await duet.close()
    return { ...result, text: duetText(panelLanguage, result.message) }
  })
  orca.panels.handle('captain.duet.confirmClosed', async () => {
    const result = await duet.confirmClosed()
    return { ...result, text: duetText(panelLanguage, result.message) }
  })
  orca.commands.register(COMMAND_DUET_OPEN, async () => {
    const result = await duet.open()
    return duetText(panelLanguage, 'title') + ' · ' + duetText(panelLanguage, result.message)
  })
  orca.commands.register(COMMAND_DUET_CLOSE, async () => {
    const result = await duet.close()
    return duetText(panelLanguage, 'title') + ' · ' + duetText(panelLanguage, result.message)
  })
  // tickMs of 0 starts no interval, as for the timer above (tests).
  const duetTimer = tickMs > 0 ? setInterval(() => void duet.refresh().catch(() => undefined), tickMs) : null

  return () => {
    stopped = true
    for (const read of reads.values()) read.abort()
    for (const handle of pendingTimers) clearTimeout(handle)
    pendingTimers.clear()
    if (timer !== null) clearInterval(timer)
    if (duetTimer !== null) clearInterval(duetTimer)
    refresher.dispose()
  }
}

export default function activateDefault(orca: OrcaWorkerApi): void {
  activate(orca)
}
