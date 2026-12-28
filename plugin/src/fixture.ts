// Invented data for panel tests and `orca plugin check`. No real names, ids or paths.
import type { Snapshot } from './model'

export function fixtureSnapshot(waiting = 1): Snapshot {
  return {
    groups: [
      {
        id: 'g-demo',
        name: 'Demo Group',
        folderWorkspaceId: 'fw-demo',
        members: [
          {
            id: 'b-alpha',
            name: 'bot-alpha',
            avatarKey: 'b-alpha:1',
            reachable: true,
            workers: [
              {
                key: 'orca_session_id:demo-1',
                title: 'Fix login',
                state: 'waiting',
                kind: 'chat',
                source: 'cli',
                sessionId: 'orca_session_id:demo-1',
                terminalId: null,
                botName: 'bot-alpha',
                worktreeId: 'wt-demo-1',
                isBotChat: false
              }
            ]
          },
          { id: 'b-missing', name: '（不在 Bot 清單的成員）', avatarKey: null, reachable: false, workers: [] }
        ]
      }
    ],
    unassigned: [],
    mail: [
      { key: 'm1', botName: 'bot-alpha', text: 'Pick a version', status: 'needs-you', updatedAt: 2, sessionId: null, open: { kind: 'bot', botName: 'bot-alpha' } },
      { key: 'm2', botName: 'bot-alpha', text: 'Draft review', status: 'in-progress', updatedAt: 1, sessionId: null, open: { kind: 'bot', botName: 'bot-alpha' } }
    ],
    waiting,
    countStatus: 'live',
    groupsStale: false,
    notice: null,
    itemsAt: null,
    agentsAt: null,
    generatedAt: 0
  }
}
