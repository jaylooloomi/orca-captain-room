// Builds the panel's snapshot from what one refresh read. Pure: the worker supplies the inputs.
import type { BotCard, GroupCard, MailItem, Snapshot, WorkerRow } from './model'
import { sortMail, sortWorkers, type BotInfo, type GroupRecord } from './parse'

export interface SnapshotInput {
  bots: BotInfo[]
  /** botId → data URL, for bots whose avatar file was read. */
  avatars: Map<string, string>
  /** Group records from the read-only DB, or null when that read failed. */
  groups: GroupRecord[] | null
  /** The last group list that read successfully, kept by the worker in storage. */
  cachedGroups: GroupRecord[] | null
  workers: WorkerRow[]
  mail: MailItem[]
  /** Extra notices from this refresh (for example a failed bot list). */
  notices: string[]
  now: number
}

export const NOTICE_GROUPS_UNAVAILABLE = '群組資料讀取失敗，目前沒有可用的部門名單'
export const NOTICE_GROUPS_STALE = '群組資料讀取失敗，顯示上次成功讀到的名單'

export function buildSnapshot(input: SnapshotInput): Snapshot {
  const notices = [...input.notices]
  const groupsFresh = input.groups !== null
  const source = input.groups ?? input.cachedGroups
  if (!source) notices.push(NOTICE_GROUPS_UNAVAILABLE)
  else if (!groupsFresh) notices.push(NOTICE_GROUPS_STALE)

  const botsById = new Map(input.bots.map((b) => [b.id, b]))
  const groups: GroupCard[] = (source ?? []).map((g) => ({
    id: g.id,
    name: g.name,
    folderWorkspaceId: g.folderWorkspaceId,
    members: g.memberBotIds.map((botId): BotCard => {
      const bot = botsById.get(botId)
      if (!bot) {
        return { id: botId, name: '（不在 Bot 清單的成員）', avatar: null, reachable: false, workers: [] }
      }
      return {
        id: bot.id,
        name: bot.name,
        avatar: input.avatars.get(bot.id) ?? null,
        reachable: true,
        workers: sortWorkers(input.workers.filter((w) => w.botName === bot.name))
      }
    })
  }))

  return {
    groups,
    unassigned: sortWorkers(input.workers.filter((w) => w.botName === null)),
    mail: sortMail(input.mail),
    waiting: input.mail.filter((m) => m.status === 'needs-you').length,
    groupsStale: !groupsFresh && source !== null,
    notice: notices.length ? notices.join('；') : null,
    generatedAt: input.now
  }
}
