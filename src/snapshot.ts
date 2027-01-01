// Builds the panel's snapshot from what the last refreshes read. Pure: the worker supplies inputs.
import type { BotCard, CountStatus, GroupCard, MailItem, MailStatus, OpenTarget, Snapshot, WorkerRow } from './model'
import { sortMail, sortWorkers, type BotInfo, type GroupRecord } from './parse'

export interface SnapshotInput {
  dispatches?: Map<string, string>
  botsReady?: boolean
  projects?: import('./model').Project[]
  bots: BotInfo[]
  /** botId → picture identity, for bots with an uploaded picture. */
  avatarKeys: Map<string, string>
  /** Group records from the read-only DB, or null when that read failed. */
  groups: GroupRecord[] | null
  /** The last group list that read successfully, kept by the worker in storage. */
  cachedGroups: GroupRecord[] | null
  /** Every agent row from `orca agent list`: workers and bot-chat rows. */
  agents: WorkerRow[]
  /** Bot items from `bot item list` (including dispatch links). */
  items: MailItem[]
  notices: string[]
  itemsAt?: number | null
  agentsAt?: number | null
  /** The last item read failed (the items shown are older). */
  itemsStale?: boolean
  /** The last agent-list read failed (the agents shown are older). */
  agentsStale?: boolean
  now: number
}

export const NOTICE_GROUPS_UNAVAILABLE = 'groupsMissing'
export const NOTICE_GROUPS_STALE = 'groupsStale'


/**
 * Where a click on an agent row goes. A bot's own chat opens that bot's chat by its session id; anything
 * else opens the worker (terminal, or the workspace it sits in).
 */
export function openOfAgent(row: WorkerRow): OpenTarget {
  if (row.isBotChat && row.botName && row.sessionId) return { kind: 'bot', botName: row.botName, chatId: row.sessionId }
  return { kind: 'worker', sessionId: row.sessionId, worktreeId: row.worktreeId, botName: row.botName }
}

/** An agent that is blocked or waiting needs a reply; one that is working is in progress. */
export function agentMail(rows: WorkerRow[], now = Date.now()): MailItem[] {
  const out: MailItem[] = []
  for (const row of rows) {
    const status: MailStatus | null =
      row.state === 'blocked' || row.state === 'waiting'
        ? 'needs-you'
        : row.state === 'working'
          ? 'in-progress'
          : row.completedAt && now >= row.completedAt && now - row.completedAt < 86400000
            ? 'done'
            : null
    if (!status || (status === 'done' && (row.inBotHome || (row.isBotChat && row.botName)))) continue
    out.push({
      key: `agent:${row.key}`,
      // The label is display text only: a click goes to the worker itself, never to a bot named by it.
      botName: row.botName ?? '',
      text: row.title,
      status,
      updatedAt: row.updatedAt ?? row.completedAt ?? 0,
      ...(row.completedAt ? { doneAt: row.completedAt } : {}),
      ...(row.project ? { project: row.project } : {}),
      ...(row.agent ? { agent: row.agent } : {}),
      sessionId: row.sessionId,
      open: openOfAgent(row)
    })
  }
  return out
}

/**
 * One line per thing, with these rules:
 * - Items are merged only by their own key (the item uid). Two items in one conversation are two lines.
 * - An agent is left out only when an item of the same conversation has the same status, so the
 *   count never counts that thing twice. An item in another status never hides the agent: an
 *   in-progress item does not hide an agent that needs a reply.
 */
export function combineMail(items: MailItem[], fromAgents: MailItem[]): MailItem[] {
  const itemKeys = new Set<string>()
  const itemStatusBySession = new Set<string>()
  const out: MailItem[] = []
  for (const m of items) {
    if (itemKeys.has(m.key)) continue
    itemKeys.add(m.key)
    if (m.sessionId) itemStatusBySession.add(`${m.sessionId}|${m.status}`)
    out.push(m)
  }
  for (const m of fromAgents) {
    if (m.sessionId && itemStatusBySession.has(`${m.sessionId}|${m.status}`)) continue
    out.push(m)
  }
  return out
}

/** Whether the numbers can be trusted: never read → unknown; a failed read since → stale; else live. */
export function countStatusOf(input: {
  itemsAt: number | null
  agentsAt: number | null
  itemsStale?: boolean
  agentsStale?: boolean
}): CountStatus {
  if (input.itemsAt === null || input.agentsAt === null) return 'unknown'
  if (input.itemsStale || input.agentsStale) return 'stale'
  return 'live'
}

export function buildSnapshot(input: SnapshotInput): Snapshot {
  const notices = [...input.notices]
  const groupsFresh = input.groups !== null
  const source = input.groups ?? input.cachedGroups
  if (!source) notices.push(NOTICE_GROUPS_UNAVAILABLE)
  else if (!groupsFresh) notices.push(NOTICE_GROUPS_STALE)

  // Bot-chat rows are not workers, so they stay out of the tree (they still count in mail).
  const workerRows = input.agents.filter((a) => !a.isBotChat)
  const botsById = new Map(input.bots.map((b) => [b.id, b]))
  const groups: GroupCard[] = (source ?? []).map((g) => ({
    id: g.id,
    name: g.name,
    folderWorkspaceId: g.folderWorkspaceId,
    members: g.memberBotIds.map((botId): BotCard => {
      const bot = botsById.get(botId)
      if (!bot) {
        return { id: botId, name: '', avatarKey: null, reachable: false, workers: [] }
      }
      return {
        id: bot.id,
        name: bot.name,
        avatarKey: input.avatarKeys.get(bot.id) ?? null,
        reachable: true,
        workers: sortWorkers(workerRows.filter((w) => w.botName === bot.name))
      }
    })
  }))

  const sessions = new Map(input.agents.filter((a) => a.sessionId).map((a) => [a.sessionId, a]))
  const agentRows = agentMail(input.agents, input.now)
  const original = sortMail(
    combineMail(
      input.items
        .filter((m) => !m.linkedOnly && m.status !== 'done')
        .map((m) => {
          const a = sessions.get(m.sessionId)
          return a ? { ...m, project: a.project ?? '', agent: m.agent || a.agent || '' } : m
        }),
      agentRows
    )
  )
  const mail = mergeDispatches(input, original)
  return {
    projects: input.projects ?? [],
    botsReady: input.botsReady ?? false,
    bots: input.bots.map((b) => ({
      id: b.id,
      name: b.name,
      reachable: true,
      avatarKey: input.avatarKeys.get(b.id) ?? null,
      workers: sortWorkers(workerRows.filter((w) => w.botName === b.name))
    })),
    groups,
    unassigned: sortWorkers(workerRows.filter((w) => !input.bots.some((b) => b.name === w.botName))),
    mail,
    recent: recentMail(input, agentRows),
    waiting: mail.filter((m) => m.status === 'needs-you').length,
    countStatus: countStatusOf({
      itemsAt: input.itemsAt ?? null,
      agentsAt: input.agentsAt ?? null,
      itemsStale: input.itemsStale,
      agentsStale: input.agentsStale
    }),
    groupsFresh,
    groupsStale: !groupsFresh && source !== null,
    notice: notices.length ? notices.join('；') : null,
    itemsAt: input.itemsAt ?? null,
    agentsAt: input.agentsAt ?? null,
    generatedAt: input.now
  }
}

/** Which items the dispatches of each agent session belong to. An agent joins an item only when there is exactly one. */
function itemsBySession(input: SnapshotInput): Map<string, Set<string>> {
  const owners = new Map<string, Set<string>>()
  for (const m of input.items)
    for (const ref of m.dispatchIds ?? []) {
      const session = input.dispatches?.get(ref)
      if (!session) continue
      if (!owners.has(session)) owners.set(session, new Set())
      owners.get(session)!.add(m.itemId ?? m.key)
    }
  return owners
}

// Waiting counts use merged rows. Agent badges describe workers in the winning status.
function mergeDispatches(input: SnapshotInput, original: MailItem[]) {
  const items = new Map<string, MailItem[]>()
  const owners = itemsBySession(input)
  for (const m of input.items) {
    const id = m.itemId ?? m.key
    if (!items.has(id)) items.set(id, [])
    items.get(id)!.push(m)
  }
  const originals = new Map(original.map((m) => [m.key, m]))
  const linked = new Map<string, MailItem[]>()
  const result: MailItem[] = []
  for (const m of original) {
    if (m.itemId || items.has(m.key)) continue
    const ids = m.sessionId ? owners.get(m.sessionId) : undefined
    if (ids?.size !== 1 || m.open?.kind !== 'worker') {
      result.push(m)
      continue
    }
    const [id] = ids
    if (!linked.has(id)) linked.set(id, [])
    linked.get(id)!.push(m)
  }
  for (const [id, rows] of items) {
    const workers = linked.get(id) ?? []
    // A completed item supplies context only. Its agents supply all completion counts.
    const candidates = [...rows.filter(r => !r.linkedOnly && r.status !== 'done'), ...workers]
    if (!candidates.length) continue
    const best = sortMail(candidates)[0]
    const base = rows.find((m) => m.key === id) ?? rows[0]
    const first = workers[0] ?? originals.get(base.key)
    const matching = workers.filter(w => w.status === best.status)
    const agent = matching.length ? matching[0].agent : first?.agent || base.agent
    // Orca rejects the entire reply if an optional field is present with value undefined.
    const { settledAt, doneAt, project, agent: itemAgent, ...item } = base
    result.push({
      ...item,
      open: best.status === 'needs-you' && base.status !== 'needs-you' ? best.open : base.open,
      key: id,
      status: best.status,
      ...(best.settledAt !== undefined ? { settledAt: best.settledAt } : {}),
      ...(best.doneAt !== undefined ? { doneAt: best.doneAt } : {}),
      updatedAt: Math.max(base.updatedAt, ...workers.map((w) => w.updatedAt)),
      workerCount: matching.length || 1,
      ...(matching.length > 1 ? { agents: matching.map(w => w.agent || '') } : {}),
      ...(first?.project ? { project: first.project } : {}),
      ...(agent ? { agent } : {})
    })
  }
  return sortMail(result)
}

// Recent is independent of the status that wins in All. Keep individual times
// so an open panel can age out workers separately without another CLI read.
function recentMail(input: SnapshotInput, agents: MailItem[]): MailItem[] {
  const items = new Map<string, MailItem>()
  const owners = itemsBySession(input)
  for (const m of input.items) {
    const id = m.itemId ?? m.key
    if (!items.has(id) || m.key === id) items.set(id, m)
  }
  const groups = new Map<string, MailItem[]>()
  const seen = new Set<string>()
  const result: MailItem[] = []
  for (const m of sortMail(agents.filter(a => a.status === 'done'))) {
    const key = m.sessionId || m.key
    if (seen.has(key)) continue
    seen.add(key)
    const ids = m.sessionId ? owners.get(m.sessionId) : undefined
    const id = ids?.size === 1 ? [...ids][0] : undefined
    if (!id) result.push({ ...m, updatedAt: m.doneAt! })
    else {
      if (!groups.has(id)) groups.set(id, [])
      groups.get(id)!.push(m)
    }
  }
  for (const [id, m] of items) {
    const rows = groups.get(id)
    if (!rows) continue
    const completions = rows.map(r => ({ at: r.doneAt!, agent: r.agent ?? '' })).sort((a,b) => b.at - a.at)
    const at = completions[0].at
    const project = rows.find(r => r.project)?.project
    result.push({ ...m, key: id, status: 'done', updatedAt: at, doneAt: at, completions,
      ...(project ? { project } : {}),
      workerCount: rows.length, agents: completions.map(c => c.agent), agent: completions[0].agent })
  }
  return sortMail(result)
}
