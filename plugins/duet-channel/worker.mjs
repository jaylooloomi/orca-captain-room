// Duet 通道：在 Orca 的終端機裡啟動 `claude remote-control`，讓 Claude Duet 能透過
// 這個 Claude Code 讀 Orca 的資訊、跟老闆 Bot 溝通。
//
// 為什麼用 terminal.create 而不是 agent.launch：agent.launch 只能指定 agent 名稱，
// 不能加 `remote-control` 子指令和 `--settings`；terminal.create 的 command 可以。
// 為什麼不用 terminal.sendText 打 /remote-control：sendText 只接受「目前聚焦工作區」的
// 終端機，切走就失敗；直接用啟動參數最穩。
//
// 終端機不會跟著 worker 被回收：Orca 閒置 5 分鐘會停掉 worker，但它開的終端機留著，
// 直到外掛被停用或移除（Orca 原始碼 plugin-opened-terminals.ts）。這裡有狀態列項目，
// 所以外掛啟用期間 worker 一直在跑，不會被回收。

import { mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const ITEM = 'channel'
const KEY = 'terminal'
const POLL_MS = 60_000
const WATCH_MS = 3_000
const WATCH_TRIES = 40

const DEFAULTS = {
  workspace: '',
  bossBot: '00-老闆',
  sessionName: 'Orca 老闆通道',
  permissions: 'boss-only',
}

// 寫進終端機指令的字串只留安全字元，避免 PowerShell / bash 把 $ ` " 當成語法。
const clean = (text) => String(text).replace(/["`$\\\r\n]/g, '').trim()

/** 只讀＋只跟老闆 Bot 收發訊息的 Claude Code 設定。dontAsk：沒列在 allow 的工具一律拒絕，
 *  不會卡在等人按允許（遠端 Duet 也看得到被拒的原因）。 */
export function bossOnlySettings(bossBot) {
  const boss = clean(bossBot)
  const send = `Bash(orca orchestration send --to bot:${boss} :*)`
  return {
    disableAutoMode: 'disable',
    permissions: {
      defaultMode: 'dontAsk',
      allow: [
        'Read',
        'Glob',
        'Grep',
        'Read(~/.orca/bots/**)',
        'Bash(orca bot list:*)',
        'Bash(orca bot chats:*)',
        'Bash(orca bot asks:*)',
        'Bash(orca bot item list:*)',
        'Bash(orca bot item show:*)',
        'Bash(orca worktree ps:*)',
        'Bash(orca status:*)',
        send,
        'Bash(orca orchestration check:*)',
      ],
      deny: ['Edit', 'Write', 'NotebookEdit', 'WebFetch', 'WebSearch'],
    },
  }
}

/** 組出終端機要跑的指令。settingsPath 為 null 時不加 --settings。 */
export function channelCommand({ sessionName, settingsPath }) {
  const parts = ['claude', 'remote-control', '--name', `"${clean(sessionName) || DEFAULTS.sessionName}"`, '--spawn', 'same-dir']
  if (settingsPath) parts.push('--settings', `"${settingsPath.replace(/["`$]/g, '')}"`)
  return parts.join(' ')
}

/** 從終端機輸出判斷狀態。 */
export function readState(lines) {
  const text = lines.join('\n')
  if (/Trust .*\[y\/N\]/i.test(text)) return 'trust'
  if (/Enable Remote Control\?/i.test(text)) return 'consent'
  if (/Spawn mode for this project/i.test(text)) return 'spawn'
  if (/not recognized|command not found|無法辨識/i.test(text)) return 'missing'
  if (/unknown option.*--settings|error: unknown option/i.test(text)) return 'old'
  if (/https:\/\/claude\.ai\/code\S*/.test(text)) return 'ready'
  return 'starting'
}

const LABEL = {
  off: ['Duet 未開', 'neutral'],
  starting: ['Duet 啟動中', 'accent'],
  ready: ['Duet 已連線', 'success'],
  trust: ['Duet 等你回答', 'warning'],
  consent: ['Duet 等你回答', 'warning'],
  spawn: ['Duet 等你回答', 'warning'],
  missing: ['Duet 找不到 claude', 'danger'],
  old: ['Duet 要更新 Claude Code', 'danger'],
}

const ASK = {
  trust: '終端機在問要不要信任這個資料夾，請輸入 y 按 Enter。',
  consent: '終端機在問要不要開啟 Remote Control，請輸入 y 按 Enter（只會問一次）。',
  spawn: '終端機在問 spawn mode，請輸入 1（same-dir）按 Enter。',
  missing: '找不到 claude 指令。請先安裝 Claude Code，並確定終端機裡打 claude 能執行。',
  old: '這版 Claude Code 不支援 remote-control --settings，請更新到 v2.1.321 以上。',
}

export default async function activate(orca) {
  const call = (method, params = {}) => orca.host.call(method, params)
  let state = 'off'
  let watching = false

  async function show(next) {
    state = next
    const [text, tone] = LABEL[next] ?? LABEL.starting
    await call('statusBar.update', { id: ITEM, text, tone }).catch(() => undefined)
  }

  async function notify(body) {
    await call('notifications.show', { title: 'Duet 通道', body }).catch(() => undefined)
  }

  async function config() {
    const { settings } = await call('settings.get')
    return { ...DEFAULTS, ...settings }
  }

  async function workspaceId(name) {
    if (name) {
      const { workspaces } = await call('workspace.list')
      const hits = workspaces.filter((w) => w.name === name)
      if (hits.length === 1) return hits[0].id
      throw new Error(hits.length ? `有 ${hits.length} 個工作區叫「${name}」，請改個名字` : `找不到工作區「${name}」`)
    }
    const context = await call('workspace.readContext')
    if (!context?.workspaceId) throw new Error('沒有聚焦的工作區。請先點開一個工作區，或在外掛設定填工作區名稱。')
    return context.workspaceId
  }

  function writeSettings(bossBot) {
    const dir = join(tmpdir(), 'orca-duet-channel')
    mkdirSync(dir, { recursive: true })
    const path = join(dir, 'settings.json')
    writeFileSync(path, JSON.stringify(bossOnlySettings(bossBot), null, 2))
    return path
  }

  async function savedTerminal() {
    const { value } = await call('storage.get', { key: KEY })
    if (typeof value !== 'string') return null
    try {
      const { lines } = await call('terminal.read', { terminalId: value, maxLines: 200 })
      return { terminalId: value, lines }
    } catch {
      await call('storage.delete', { key: KEY }).catch(() => undefined)
      return null
    }
  }

  // 剛啟動時看終端機輸出：要回答問題就提醒，看到 claude.ai/code 網址就算連上。
  async function watch(terminalId) {
    if (watching) return
    watching = true
    let asked = ''
    try {
      for (let i = 0; i < WATCH_TRIES; i++) {
        await new Promise((r) => setTimeout(r, WATCH_MS))
        let lines
        try {
          ;({ lines } = await call('terminal.read', { terminalId, maxLines: 200 }))
        } catch {
          await show('off')
          return
        }
        const next = readState(lines)
        await show(next)
        if (ASK[next] && asked !== next) {
          asked = next
          await notify(ASK[next])
          await call('terminal.focus', { terminalId }).catch(() => undefined)
        }
        if (next === 'ready' || next === 'missing' || next === 'old') return
      }
    } finally {
      watching = false
    }
  }

  async function open() {
    const running = await savedTerminal()
    if (running) {
      await show(readState(running.lines))
      await call('terminal.focus', { terminalId: running.terminalId }).catch(() => undefined)
      return '通道已經開著了'
    }
    const cfg = await config()
    const target = await workspaceId(clean(cfg.workspace))
    const settingsPath = cfg.permissions === 'claude-default' ? null : writeSettings(cfg.bossBot)
    const command = channelCommand({ sessionName: cfg.sessionName, settingsPath })
    const { terminalId } = await call('terminal.create', { workspaceId: target, title: 'Duet 通道', command })
    await call('storage.set', { key: KEY, value: terminalId })
    await show('starting')
    await call('terminal.focus', { terminalId }).catch(() => undefined)
    void watch(terminalId)
    return '通道啟動中'
  }

  async function showTerminal() {
    const running = await savedTerminal()
    if (!running) {
      await show('off')
      return '通道沒有開'
    }
    await call('terminal.focus', { terminalId: running.terminalId })
    return '已顯示通道終端機'
  }

  async function close() {
    const running = await savedTerminal()
    if (running) await call('terminal.close', { terminalId: running.terminalId }).catch(() => undefined)
    await call('storage.delete', { key: KEY }).catch(() => undefined)
    await show('off')
    return '通道已關閉'
  }

  const guard = (fn) => async () => {
    try {
      return await fn()
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      orca.log(`duet-channel: ${message}`)
      await notify(message)
      return message
    }
  }

  orca.commands.register('duet-channel.open', guard(open))
  orca.commands.register('duet-channel.show', guard(showTerminal))
  orca.commands.register('duet-channel.close', guard(close))

  // 啟動時與之後每分鐘確認終端機還在，狀態列才不會說謊。
  const refresh = async () => {
    if (watching) return
    const running = await savedTerminal().catch(() => null)
    await show(running ? readState(running.lines) : 'off')
  }
  await refresh()
  setInterval(() => void refresh(), POLL_MS)
}
