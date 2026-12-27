// Plain data shapes shared by the worker, the panel and the tests. No Orca imports here, so the
// parsing and routing logic can be tested without an Orca host.

export type AgentState = 'working' | 'blocked' | 'waiting' | 'done'

/** One worker (agent) row as the panel draws it. */
export interface WorkerRow {
  /** Stable key: the agent's Orca session id, or a synthetic key when it has none. */
  key: string
  title: string
  state: AgentState
  /** `chat` (Home Chat style) or `terminal`; this decides how a click is routed. */
  kind: 'chat' | 'terminal' | 'other'
  /** Orca session id (`orca_session_id:…`) when Orca reports one. */
  sessionId: string | null
  /** Terminal id, only when an agent row names one. Not seen on the first live machine. */
  terminalId: string | null
  /** Name of the bot the worktree sits under, or null when Orca does not say. */
  botName: string | null
  worktreeId: string | null
}

export interface BotCard {
  id: string
  name: string
  /** `data:image/png;base64,…` for an uploaded avatar; null means draw the placeholder. */
  avatar: string | null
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

export type MailStatus = 'needs-you' | 'in-progress'

/** One line of the mail-style list. */
export interface MailItem {
  key: string
  botName: string
  text: string
  status: MailStatus
  updatedAt: number
}

export interface Snapshot {
  groups: GroupCard[]
  /** Workers whose worktree has no bot. Shown as 「未標示 Bot」; never guessed. */
  unassigned: WorkerRow[]
  mail: MailItem[]
  /** The 「等你 N」 count: items that need a reply. */
  waiting: number
  /** True when the group list comes from the last good read, not from this read. */
  groupsStale: boolean
  /** A short Traditional Chinese notice for the panel, or null. */
  notice: string | null
  generatedAt: number
}

export type OpenTarget =
  | { kind: 'bot'; botName: string }
  | { kind: 'group'; folderWorkspaceId: string | null; name: string }
  | { kind: 'worker'; sessionId: string | null; terminalId: string | null; botName: string | null }

export interface OpenResult {
  ok: boolean
  message: string
}
