// Invented data for panel tests and `orca plugin check`. No real names, ids or paths.
import type { Snapshot } from './model'

export function fixtureSnapshot(): Snapshot {
  return {
    groups: [
      {
        id: 'g-demo',
        name: 'Demo Group',
        folderWorkspaceId: 'ws-demo',
        members: [
          {
            id: 'b-alpha',
            name: 'bot-alpha',
            avatar: null,
            reachable: true,
            workers: [
              {
                key: 'orca_session_id:demo-1',
                title: 'Fix login',
                state: 'waiting',
                kind: 'chat',
                sessionId: 'orca_session_id:demo-1',
                terminalId: null,
                botName: 'bot-alpha',
                worktreeId: 'wt-demo-1'
              }
            ]
          },
          { id: 'b-missing', name: '（不在 Bot 清單的成員）', avatar: null, reachable: false, workers: [] }
        ]
      }
    ],
    unassigned: [],
    mail: [
      { key: 'm1', botName: 'bot-alpha', text: 'Pick a version', status: 'needs-you', updatedAt: 2 },
      { key: 'm2', botName: 'bot-alpha', text: 'Draft review', status: 'in-progress', updatedAt: 1 }
    ],
    waiting: 1,
    groupsStale: false,
    notice: null,
    generatedAt: 0
  }
}
