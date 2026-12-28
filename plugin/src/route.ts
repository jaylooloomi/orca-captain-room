// Click routing: decides what a click does. Pure: the worker runs the plan it returns.
import { folderWorkspaceKey } from './keys'
import type { OpenTarget } from './model'
import { UNASSIGNED_LABEL } from './snapshot'

export type Plan =
  /** Bot: the worker first looks up its Home Chat id, then runs `botChatOpenArgs`. */
  | { type: 'bot-home'; botName: string }
  /** A specific chat of a bot (an item's own chat): no lookup, straight to `botChatOpenArgs`. */
  | { type: 'bot-chat'; botName: string; chatId: string }
  /** Run `orca <args>`; the worker adds `--json`. */
  | { type: 'cli'; args: string[]; note: string }
  /** Show a workspace in Orca: `workspace.open`. `workspaceId` is the key it expects. */
  | { type: 'workspace'; workspaceId: string; note: string }
  /** A worker: its terminal is looked up by session id when it is clicked; the workspace is the fallback. */
  | { type: 'worker'; sessionId: string | null; workspaceId: string; note: string }
  | { type: 'none'; reason: string }

/**
 * Bot → its Home Chat. The worker looks the chat id up first, then runs `botChatOpenArgs`.
 * The unassigned label is display text, not a bot, so it is refused here.
 */
export function planBot(botName: string): Plan {
  if (!botName.trim() || botName === UNASSIGNED_LABEL) {
    return { type: 'none', reason: '這一列沒有對應的 Bot，無法打開' }
  }
  return { type: 'bot-home', botName }
}

/** Builds the `bot chats open` call once the chat id is known. */
export function botChatOpenArgs(chatId: string, botName: string): string[] {
  return ['bot', 'chats', 'open', chatId, '--bot', botName, '--focus']
}

/**
 * Group → its folder workspace. `workspace.open` takes the scoped key `folder:<id>`; the bare id
 * in the group record is rejected by the scoped parser on the Orca side, so the prefix is added.
 */
export function planGroup(target: Extract<OpenTarget, { kind: 'group' }>): Plan {
  if (!target.folderWorkspaceId) {
    return { type: 'none', reason: `「${target.name}」沒有資料夾工作區，無法打開` }
  }
  return { type: 'workspace', workspaceId: folderWorkspaceKey(target.folderWorkspaceId), note: '群組工作區' }
}

/**
 * Worker → its workspace. The terminal is found when the worker is clicked (see the worker). A folder
 * workspace key already carries its `folder:` prefix and is opened as it is.
 */
export function planWorker(target: Extract<OpenTarget, { kind: 'worker' }>): Plan {
  if (target.worktreeId?.startsWith('folder:')) {
    return { type: 'workspace', workspaceId: target.worktreeId, note: '資料夾工作區（打開的是工作區，不是對話）' }
  }
  if (target.worktreeId) return { type: 'worker', sessionId: target.sessionId, workspaceId: target.worktreeId, note: '這個 worker' }
  return { type: 'none', reason: '這個 worker 查不到工作區，無法打開' }
}

export function planOpen(target: OpenTarget): Plan {
  switch (target.kind) {
    case 'bot': {
      if (target.chatId) {
        const named = planBot(target.botName)
        if (named.type === 'none') return named
        return { type: 'bot-chat', botName: target.botName, chatId: target.chatId }
      }
      return planBot(target.botName)
    }
    case 'group':
      return planGroup(target)
    case 'worker':
      return planWorker(target)
  }
}
