// The panel <-> worker contract, declared once: src/dashboard.js and src/worker.ts both read it.
import type { AvatarResult, OpenResult, OpenTarget, Snapshot } from './model'
import type { DuetState } from './duet-channel'
export {}

export interface PanelView {
  mode: number
  filter: string
  header: number
  tree: number
  list: number
  activeId: string
}
declare module 'orca' {
  interface PluginRequests {
    'captain.cancel': { input: { token: string }; output: { ok: boolean } }
    'captain.detail': {
      input: { token: string; id: string }
      output: ReturnType<typeof import('./parse').itemDetail>
    }
    /** The whole panel state. Also marks the panel as open, so the worker refreshes faster. */
    'captain.fault': { input: { source: string; code: string }; output: { ok: boolean } }
    'captain.snapshot': { input: { locale: string }; output: Snapshot & { version: number; loading?: boolean; view?: PanelView } }
    /**
     * Sent by the open panel about once a minute. Moves the idle clock only: it starts no process.
     * Without it, a panel open for five minutes would be treated as closed.
     */
    'captain.heartbeat': { output: { ok: true; version: number } }
    /** Runs what a click means: open a bot's Home Chat, a group's workspace, or a worker. */
    'captain.open': { input: OpenTarget & { view?: PanelView }; output: OpenResult }
    /** One bot's picture as a data URL, or null with the reason it cannot be shown. */
    'captain.avatar': { input: { botId: string; key?: string; reload?: boolean }; output: AvatarResult }
    /** The Duet channel's state, after checking that its terminal is still there. */
    'captain.duet.setup': {
      output: {
        invalidBots: boolean
        values: { duetAskBots: string; duetWorkspace: string; duetBossBot: string; duetSessionName: string }
        workspaces: string[]
        sessionLimit: number
        truncated: boolean
        problem: string
      }
    }
    'captain.duet.set': { input: { key: string; value: string }; output: { ok: boolean } }
    'captain.duet.state': { output: { state: DuetState; confirm: 'delete' | 'keep' | null; notice: string | null } }
    /** Opens the Duet channel, or shows its terminal. `firstMate` is the default boss bot. `text` is the reason
     *  in the panel's language, for the light's tooltip when it failed. */
    'captain.duet.open': { input: { firstMate?: string }; output: { ok: boolean; message: string; text: string; state: DuetState } }
    'captain.duet.close': { output: { ok: boolean; message: string; text: string; state: DuetState } }
    /** The person confirms, in Orca, that the Duet terminal is closed. Refused while Orca still lists it. */
    'captain.duet.confirmClosed': { output: { ok: boolean; message: string; text: string; state: DuetState } }
    /** Remembers the first mate the panel shows, so the command palette can use it. */
    'captain.duet.firstMate': { input: { firstMate: string }; output: { ok: boolean } }
  }
  interface PluginPanelEvents {
    /** Posted after each refresh; the panel asks for a new snapshot. */
    'captain.changed': { waiting: number }
    /** Posted when the Duet channel's light changes. */
    'captain.duet': { state: DuetState; confirm: 'delete' | 'keep' | null; notice: string | null }
  }
}
