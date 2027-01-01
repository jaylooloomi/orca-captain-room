// Pure parsers for `orca … --json` output, host API answers and group records. A shape that is
// not recognised is skipped, never guessed.
import type { AgentState, MailItem, MailStatus, WorkerRow } from './model'

export type Envelope = { ok: true; result: unknown } | { ok: false; code: string; message: string }

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null)

/** Reads the `{ id, ok, result | error, _meta }` envelope every `orca … --json` call prints. */
export function parseEnvelope(raw: string): Envelope {
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return { ok: false, code: 'bad_json', message: 'orca did not print JSON' }
  }
  if (!isObject(value)) return { ok: false, code: 'bad_json', message: 'unexpected output' }
  if (value.ok === true) return { ok: true, result: value.result }
  const error = isObject(value.error) ? value.error : {}
  return {
    ok: false,
    code: str(error.code) ?? 'action_failed',
    message: str(error.message) ?? 'orca reported a failure'
  }
}

/** Orca's agent states; anything else is treated as done so it never counts as waiting. */
export function normalizeState(raw: unknown): AgentState {
  return raw === 'working' || raw === 'blocked' || raw === 'waiting' ? raw : 'done'
}

/** A workspace key of a bot's own folder chat is `folder:<id>`; those are not workers. */
export const isFolderKey = (worktreeId: string | null): boolean =>
  worktreeId !== null && worktreeId.startsWith('folder:')

/** `orca worktree ps --json` → ids of the worktrees inside a bot's own folder. */
export function botHomes(result: unknown): Set<string> {
  const ids = new Set<string>()
  if (isObject(result) && Array.isArray(result.worktrees)) {
    for (const row of result.worktrees) {
      if (!isObject(row) || typeof row.worktreeId !== 'string') continue
      const path = str(row.path) ?? str(row.worktreePath)
      if (path && /(^|\/)\.orca\/bots\//i.test(path.replaceAll('\\', '/'))) ids.add(row.worktreeId)
    }
  }
  return ids
}

/** `orca agent list --json` → result.agents. Rows without a session id still get a key. */
export function parseAgents(result: unknown, botByWorktree: Map<string, string>): WorkerRow[] {
  const list = isObject(result) && Array.isArray(result.agents) ? result.agents : []
  const rows: WorkerRow[] = []
  list.forEach((raw, index) => {
    if (!isObject(raw)) return
    const sessionId = str(raw.orcaSessionId)
    const worktreeId = str(raw.worktreeId)
    rows.push({
      key: sessionId ?? `cli:${index}`,
      title: str(raw.title) ?? str(raw.workspace) ?? '',
      state: normalizeState(raw.state),
      ...(str(raw.agent) ? { agent: str(raw.agent)! } : {}),
      ...(typeof raw.updatedAt === 'number' ? { updatedAt: raw.updatedAt } : {}),
      ...(raw.state === 'done' && typeof raw.stateStartedAt === 'number' ? { completedAt: raw.stateStartedAt } :
        raw.state === 'done' && typeof raw.updatedAt === 'number' ? { completedAt: raw.updatedAt } : {}),
      kind: raw.kind === 'chat' ? 'chat' : raw.kind === 'terminal' ? 'terminal' : 'other',
      sessionId,
      botName: worktreeId ? (botByWorktree.get(worktreeId) ?? null) : null,
      worktreeId,
      isBotChat: isFolderKey(worktreeId)
    })
  })
  return rows
}

/**
 * `agents.list` host answer for one workspace → the terminal id of the row with this session id, or
 * null when no row has both. Used only when a worker is clicked.
 */
export function terminalForSession(result: unknown, sessionId: string): string | null {
  const list = isObject(result) && Array.isArray(result.agents) ? result.agents : []
  for (const raw of list) {
    if (!isObject(raw) || str(raw.sessionId) !== sessionId) continue
    const terminalId = str(raw.terminalId)
    if (terminalId) return terminalId
  }
  return null
}

/** `orca worktree ps --json` → worktreeId → bot name, for worktrees that have a bot. */
export function parseWorktreeBots(result: unknown): Map<string, string> {
  const map = new Map<string, string>()
  const list = isObject(result) && Array.isArray(result.worktrees) ? result.worktrees : []
  for (const raw of list) {
    if (!isObject(raw)) continue
    const id = str(raw.worktreeId)
    const bot = str(raw.bot)
    if (id && bot) map.set(id, bot)
  }
  return map
}

export function projectMap(result: unknown) {
  const projects = new Map<string, import('./model').Project>()
  const byRepo = new Map<string, import('./model').Project>()
  if (isObject(result) && Array.isArray(result.worktrees))
    for (const w of result.worktrees) {
      if (!isObject(w)) continue
      const id = str(w.worktreeId),
        repo = str(w.repo)
      if (!id || !repo || isFolderKey(id)) continue
      const repoId = str(w.repoId)
      const key = JSON.stringify([w.hostId ?? null, repoId, repoId ? null : id])
      const project = byRepo.get(key) ?? { id: key, name: repo, workspaceId: null }
      if (repoId && w.isMainWorktree === true && !w.isArchived) project.workspaceId = id
      byRepo.set(key, project)
      projects.set(id, project)
    }
  return projects
}

export interface BotInfo {
  id: string
  name: string
}

/** `orca bot list --json` → result.bots; `unreachable` entries are left out. */
export function parseBotList(result: unknown): BotInfo[] {
  const list = isObject(result) && Array.isArray(result.bots) ? result.bots : []
  const bots: BotInfo[] = []
  for (const raw of list) {
    if (!isObject(raw)) continue
    const id = str(raw.id)
    const name = str(raw.name)
    if (id && name) bots.push({ id, name })
  }
  return bots
}

export interface ChatInfo {
  id: string
  home: boolean
  closed: boolean
}

/** `orca bot chats --bot <name> --json` → result.chats. */
export function parseBotChats(result: unknown): ChatInfo[] {
  const list = isObject(result) && Array.isArray(result.chats) ? result.chats : []
  const chats: ChatInfo[] = []
  for (const raw of list) {
    if (!isObject(raw)) continue
    const id = str(raw.id)
    if (!id) continue
    chats.push({ id, home: raw.home === true, closed: raw.closed === true })
  }
  return chats
}

/** The Home Chat: the open chat flagged `home`; falls back to any chat flagged `home`. */
export function homeChatId(chats: ChatInfo[]): string | null {
  const open = chats.find((c) => c.home && !c.closed)
  if (open) return open.id
  return chats.find((c) => c.home)?.id ?? null
}

/** Maps Orca item statuses to the two lists this prototype shows; other statuses are dropped. */
export function mailStatus(raw: unknown): MailStatus | null {
  if (raw === 'needs-you' || raw === 'needs_you') return 'needs-you'
  if (raw === 'in-progress' || raw === 'in_progress' || raw === 'working') return 'in-progress'
  return null
}

/**
 * `orca bot item list --bot <name> --json` → result.items. Checked against the live CLI shape: `uid`
 * identifies the item, `chat.id` is its conversation (the same kind of id as an agent's
 * `orcaSessionId`), and `status` is one of Orca's statuses. The panel localizes empty titles.
 */
export function parseItems(result: unknown, botName: string): MailItem[] {
  const list = isObject(result) && Array.isArray(result.items) ? result.items : []
  const items: MailItem[] = []
  list.forEach((raw, index) => {
    if (!isObject(raw)) return
    const status = mailStatus(raw.status)
    const text = str(raw.title) ?? str(raw.subject) ?? str(raw.text) ?? str(raw.summary) ?? ''
    const updated = raw.updatedAt
    // Real shape (checked on the CLI): `uid` identifies the item; `chat.id` is the conversation,
    // the same kind of id as an agent's `orcaSessionId`.
    const chat = isObject(raw.chat) ? raw.chat : null
    const chatId = chat ? str(chat.id) : null
    const links = Array.isArray(raw.links) ? raw.links.filter((l) => isObject(l) && l.kind === 'dispatch') : []
    const itemId = str(raw.uid) ?? JSON.stringify([botName, index])
    const dispatchIds = links.flatMap((l) => [str(l.ref), str(l.latest)]).filter((v): v is string => !!v)
    const startIndex = items.length
    if (raw.status !== 'done' && raw.status !== 'canceled' && raw.closedAt == null)
      links.forEach((link, i) => {
        if (!isObject(link) || link.kind !== 'dispatch' || link.state !== 'failed') return
        const start = link.startedAt
        if (
          typeof start === 'number' &&
          links.some((other) => typeof other.startedAt === 'number' && other.startedAt > start)
        )
          return
        items.push({
          key: 'failure:' + (str(link.ref) ?? JSON.stringify([botName, raw.uid ?? index, i])),
          botName,
          itemId,
          dispatchIds,
          text,
          agent: str(link.agent) ?? '',
          status: 'failed',
          updatedAt: typeof updated === 'number' ? updated : 0,
          ...(typeof link.settledAt === 'number' ? { settledAt: link.settledAt } : {}),
          sessionId: chatId,
          open: { kind: 'bot', botName, chatId }
        })
      })
    if (
      !status &&
      (items.length !== startIndex ||
        !dispatchIds.length ||
        raw.closedAt != null ||
        raw.status === 'done' ||
        raw.status === 'canceled')
    )
      return
    items.push({
      key: str(raw.uid) ?? `${botName}:${index}`,
      botName,
      text,
      itemId,
      dispatchIds,
      status: status ?? 'in-progress',
      ...(!status ? { linkedOnly: true } : {}),
      updatedAt: typeof updated === 'number' ? updated : 0,
      sessionId: chatId,
      open: { kind: 'bot', botName, chatId }
    })
  })
  return items
}

/**
 * `orca plugin list --json` → the key of the installed plugin that declares `commandId`, or null.
 * Used instead of a hardcoded key, so the status-bar command works under whatever key Orca gave.
 */
export function findPluginKey(result: unknown, commandId: string): string | null {
  const list = isObject(result) && Array.isArray(result.plugins) ? result.plugins : []
  for (const entry of list) {
    if (!isObject(entry) || !Array.isArray(entry.commands)) continue
    const declares = entry.commands.some((c) => c === commandId || (isObject(c) && c.id === commandId))
    const key = str(entry.pluginKey)
    if (declares && key) return key
  }
  return null
}

/** Needs-you first, then in progress; newest first inside each group. Does not mutate input. */
export function sortMail(items: MailItem[]): MailItem[] {
  const rank: Record<MailStatus, number> = { 'needs-you': 0, failed: 1, 'in-progress': 2, done: 3 }
  return [...items].sort((a, b) => rank[a.status] - rank[b.status] || b.updatedAt - a.updatedAt)
}

/** Worker rows the panel shows: anything not done, needs-you states first. */
export function sortWorkers(rows: WorkerRow[]): WorkerRow[] {
  const rank: Record<AgentState, number> = { blocked: 0, waiting: 1, working: 2, done: 3 }
  return rows
    .filter((r) => r.state !== 'done')
    .sort((a, b) => rank[a.state] - rank[b.state] || a.title.localeCompare(b.title))
}

export interface GroupRecord {
  id: string
  name: string
  folderWorkspaceId: string | null
  memberBotIds: string[]
}

/**
 * `bot_groups` rows → group records. The name comes from `record.name`; the workspace display
 * name is never read, because it can be stale. A row whose JSON does not parse is skipped.
 */
type GroupRow = { id: string; record: string }
export function parseGroupRows(rows: GroupRow[]): GroupRecord[]
export function parseGroupRows(rows: GroupRow[], strict: true): GroupRecord[] | null
export function parseGroupRows(rows: GroupRow[], strict = false): GroupRecord[] | null {
  const groups: GroupRecord[] = []
  for (const row of rows) {
    let record: unknown
    try {
      record = JSON.parse(row.record)
    } catch {
      if (strict) return null
      continue
    }
    if (!isObject(record)) {
      if (strict) return null
      continue
    }
    if (strict && !Array.isArray(record.members)) return null
    const memberBotIds: string[] = []
    if (Array.isArray(record.members)) {
      for (const m of record.members) {
        const botId = isObject(m) ? str(m.botId) : null
        if (strict && !botId) return null
        if (botId && !memberBotIds.includes(botId)) memberBotIds.push(botId)
      }
    }
    groups.push({
      id: str(row.id) ?? str(record.id) ?? '',
      name: str(record.name) ?? str(row.id) ?? '',
      folderWorkspaceId: str(record.folderWorkspaceId),
      memberBotIds
    })
  }
  return groups
}

export function itemDetail(reply: Envelope, id: string) {
  if (!reply.ok) return { state: reply.code === 'not_found' ? 'missing' : 'error' }
  const data = reply.result
  if (!isObject(data) || !isObject(data.item) || data.item.uid !== id) return { state: 'error' }
  const item = data.item
  if (typeof item.status !== 'string') return { state: 'error' }
  if (mailStatus(item.status) !== 'needs-you' || item.closedAt != null) return { state: 'answered' }
  const q = isObject(item.question) ? item.question : null
  const list = (v: unknown): unknown[] => Array.isArray(v) ? v : []
  const events = list(data.events).filter(isObject)
  const last = events.at(-1)
  // Without a question pointer, only a verified latest event can still be current.
  const event = q
    ? events.find(e => e.id != null && e.id === q.eventId)
    : last?.id != null && last.id === item.lastEventId ? last : null
  const body = isObject(event?.data) ? event.data : {}
  const ask = isObject(body.ask) ? body.ask : null
  const questions = list(ask?.questions).filter(isObject).flatMap(entry => {
    const question = str(entry.prompt)
    if (!question?.trim()) return []
    const options = list(entry.options).filter(isObject).flatMap(option => {
      const label = str(option.label)
      const detail = str(option.detail)
      return label ? [detail ? label + '\n' + detail : label] : []
    })
    return [{ question, options }]
  })
  // The full comment already contains the prompts and options.
  const text = questions.length ? str(ask?.context) ?? '' : str(q?.text) ?? str(body.text) ?? ''
  if ((!q && !questions.length) || (!questions.length && !text.trim())) return { state: 'unavailable' }
  return {
    state: 'waiting',
    title: str(item.title) ?? '',
    updatedAt: typeof item.updatedAt === 'number' ? item.updatedAt : 0,
    text,
    attachments: list(q?.images ?? body.images).length + list(body.attachments).length,
    questions
  }
}
