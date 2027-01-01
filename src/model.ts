// Plain data shapes shared by the worker, the panel and the tests. No Orca imports here, so the
// parsing and routing logic can be tested without an Orca host.

export type AgentState = 'working' | 'blocked' | 'waiting' | 'done'

/** One agent row. `isBotChat` rows belong to a bot's own folder chat: they are not workers. */
export interface WorkerRow {
  projectId?: string
  project?: string
  agent?: string
  updatedAt?: number
  completedAt?: number
  /** Stable key: the Orca session id or terminal id, or a synthetic key when neither exists. */
  key: string
  title: string
  state: AgentState
  kind: 'chat' | 'terminal' | 'other'
  sessionId: string | null
  /** Name of the bot the worktree sits under, or null when Orca does not say. */
  botName: string | null
  worktreeId: string | null
  inBotHome?: boolean
  isBotChat: boolean
}

export interface BotCard {
  id: string
  name: string
  /**
   * `[botId, avatar, avatarRevision]` for an uploaded picture. The picture itself is fetched
   * separately with `captain.avatar`, so snapshots stay small. Null draws the placeholder.
   */
  avatarKey: string | null
  /** False when the bot is in a group record but missing from `bot list` (not reachable). */
  reachable: boolean
  workers: WorkerRow[]
}

export interface GroupCard {
  id: string
  /** The group's own name from its record, never the workspace display name. */
  name: string
  folderWorkspaceId: string | null
  members: BotCard[]
}

export type MailStatus = 'needs-you' | 'in-progress' | 'failed' | 'done'

export type CountStatus = 'live' | 'stale' | 'unknown'

/** One line of the mail-style list. */
export interface MailItem {
  itemId?: string
  dispatchIds?: string[]
  linkedOnly?: boolean
  agents?: string[]
  workerCount?: number
  completions?: { at: number; agent: string }[]
  doneAt?: number
  settledAt?: number
  project?: string
  agent?: string
  key: string
  botName: string
  text: string
  status: MailStatus
  updatedAt: number
  /** Session id when the source names one; used to avoid listing the same thing twice. */
  sessionId: string | null
  /** What a click does. Null means the row has nothing to open, so it is not clickable. */
  open: OpenTarget | null
}

export interface Snapshot {
  botsReady?: boolean
  bots?: BotCard[]
  projects?: Project[]
  groups: GroupCard[]
  /** Workers whose worktree has no bot. The panel supplies the localized label. */
  unassigned: WorkerRow[]
  recent?: MailItem[]
  mail: MailItem[]
  /** The 「等你 N」 count: distinct needs-you entries (items plus blocked or waiting agents). */
  waiting: number
  /**
   * Whether `waiting` can be trusted. `unknown`: the mail items or the agent list was never read,
   * so no number is shown. `stale`: a read failed, and the numbers are the last good ones. `live`: both are fresh.
   */
  countStatus: CountStatus
  groupsFresh: boolean
  /** True when the group list comes from the last good read, not from this read. */
  groupsStale: boolean
  /** Notice codes joined with `；` (some carry `:detail`), or null. The panel turns them into text. */
  notice: string | null
  /** When the mail items were last read in full; null if never. */
  itemsAt: number | null
  /** When the worker list was last read; null if never. */
  agentsAt: number | null
  generatedAt: number
}

export interface Project {
  id: string
  name: string
  workspaceId: string | null
}

export type OpenTarget =
  | { kind: 'project'; workspaceId: string }
  /** `chatId` is the chat an item belongs to; without it the bot's Home Chat is opened. */
  | { kind: 'bot'; botName: string; chatId?: string | null; replyId?: string }
  | { kind: 'group'; folderWorkspaceId: string | null; name: string }
  | {
      kind: 'worker'
      sessionId: string | null
      worktreeId: string | null
      botName: string | null
    }

export interface OpenResult {
  code?: 'workspace'
  fallback?: string
  /** null means switching may still be in progress. */
  ok: boolean | null
  message: string
}

export type AvatarReason = 'mascot' | 'missing' | 'too-large' | 'unavailable'

export interface AvatarResult {
  dataUrl: string | null
  /** Why there is no picture, when there is none. */
  reason?: AvatarReason
}
