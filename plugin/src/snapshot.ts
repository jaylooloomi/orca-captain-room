// Builds the panel's snapshot from what the last refreshes read. Pure: the worker supplies inputs.
import type { BotCard, GroupCard, MailItem, MailStatus, Snapshot, WorkerRow } from './model'
import { sortMail, sortWorkers, type BotInfo, type GroupRecord } from './parse'

export interface SnapshotInput {
  bots: BotInfo[]
  /** botId → `<botId>:<avatarRevision>`, for bots with an uploaded picture. */
  avatarKeys: Map<string, string>
  /** Group records from the read-only DB, or null when that read failed. */
  groups: GroupRecord[] | null
  /** The last group list that read successfully, kept by the worker in storage. */
  cachedGroups: GroupRecord[] | null
  /** Every agent row: workers, bot-chat rows, host and CLI rows merged. */
  agents: WorkerRow[]
  /** Bot items from `bot item list` (open items only). */
  items: MailItem[]
  notices: string[]
  itemsAt?: number | null
  agentsAt?: number | null
  now: number
}

export const NOTICE_GROUPS_UNAVAILABLE = '群組資料讀取失敗，目前沒有可用的部門名單'
export const NOTICE_GROUPS_STALE = '群組資料讀取失敗，顯示上次成功讀到的名單'
export const UNASSIGNED_LABEL = '未標示 Bot'

/** An agent that is blocked or waiting needs a reply; one that is working is in progress. */
export function agentMail(rows: WorkerRow[]): MailItem[] {
  const out: MailItem[] = []
  for (const row of rows) {
    const status: MailStatus | null =
      row.state === 'blocked' || row.state === 'waiting'
        ? 'needs-you'
        : row.state === 'working'
          ? 'in-progress'
          : null
    if (!status) continue
    out.push({
      key: `agent:${row.key}`,
      // The label is display text only: a click goes to the worker itself, never to a bot named by it.
      botName: row.botName ?? UNASSIGNED_LABEL,
      text: row.title,
      status,
      updatedAt: 0,
      sessionId: row.sessionId,
      open: { kind: 'worker', sessionId: row.sessionId, terminalId: row.terminalId, worktreeId: row.worktreeId, botName: row.botName }
    })
  }
  return out
}

/**
 * One list, one line per thing: an agent that also appears as an item (same session id) is
 * dropped in favour of the item, so the 「等你 N」 count never counts it twice.
 */
export function combineMail(items: MailItem[], fromAgents: MailItem[]): MailItem[] {
  const itemSessions = new Set(items.map((i) => i.sessionId).filter((s): s is string => s !== null))
  const seen = new Set<string>()
  const out: MailItem[] = []
  for (const m of [...items, ...fromAgents]) {
    if (m.sessionId && m.key.startsWith('agent:') && itemSessions.has(m.sessionId)) continue
    const id = m.sessionId ?? m.key
    if (seen.has(id)) continue
    seen.add(id)
    out.push(m)
  }
  return out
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
        return { id: botId, name: '（不在 Bot 清單的成員）', avatarKey: null, reachable: false, workers: [] }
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

  const mail = sortMail(combineMail(input.items, agentMail(input.agents)))
  return {
    groups,
    unassigned: sortWorkers(workerRows.filter((w) => w.botName === null)),
    mail,
    waiting: mail.filter((m) => m.status === 'needs-you').length,
    groupsStale: !groupsFresh && source !== null,
    notice: notices.length ? notices.join('；') : null,
    itemsAt: input.itemsAt ?? null,
    agentsAt: input.agentsAt ?? null,
    generatedAt: input.now
  }
}
