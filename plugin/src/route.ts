// Click routing: decides what a click does. Pure: the worker runs the plan it returns.
import type { OpenTarget } from './model'

export type Plan =
  /** Bot: the worker first looks up its Home Chat id, then runs `botChatOpenArgs`. */
  | { type: 'bot-home'; botName: string }
  /** Run `orca <args>` (the worker adds `--json` only for reads). */
  | { type: 'cli'; args: string[]; note: string }
  | { type: 'workspace'; workspaceId: string; note: string }
  | { type: 'terminal'; terminalId: string; note: string }
  | { type: 'none'; reason: string }

/** Bot → its Home Chat. The worker looks the chat id up first, then runs the open command. */
export function planBot(botName: string): Plan {
  return { type: 'bot-home', botName }
}

/** Builds the `bot chats open` call once the chat id is known. */
export function botChatOpenArgs(chatId: string, botName: string): string[] {
  return ['bot', 'chats', 'open', chatId, '--bot', botName, '--focus']
}

/** Group → its folder workspace. Needs the workspace id from the group record. */
export function planGroup(target: Extract<OpenTarget, { kind: 'group' }>): Plan {
  if (!target.folderWorkspaceId) return { type: 'none', reason: `「${target.name}」沒有資料夾工作區，無法打開` }
  return { type: 'workspace', workspaceId: target.folderWorkspaceId, note: '群組工作區' }
}

/**
 * Worker → its terminal when it has one (terminal.focus). A chat-type worker (every agent on the
 * first live machine) has no terminal id, so it opens through its bot's chat list with the
 * `chat:` prefix. That path is a candidate until a live test confirms it.
 */
export function planWorker(target: Extract<OpenTarget, { kind: 'worker' }>): Plan {
  if (target.terminalId) return { type: 'terminal', terminalId: target.terminalId, note: '終端機' }
  if (target.sessionId && target.botName) {
    return {
      type: 'cli',
      args: ['bot', 'chats', 'open', `chat:${target.sessionId}`, '--bot', target.botName, '--focus'],
      note: '對話（未實測）'
    }
  }
  if (!target.botName) return { type: 'none', reason: '這個 worker 未標示 Bot，無法打開' }
  return { type: 'none', reason: '查不到這個 worker 的對話 id' }
}

export function planOpen(target: OpenTarget): Plan {
  switch (target.kind) {
    case 'bot':
      return planBot(target.botName)
    case 'group':
      return planGroup(target)
    case 'worker':
      return planWorker(target)
  }
}
