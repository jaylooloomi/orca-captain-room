// The panel <-> worker contract, declared once: src/dashboard.js and src/worker.ts both read it.
import type { AvatarResult, OpenResult, OpenTarget, Snapshot } from './model'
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
  }
  interface PluginPanelEvents {
    /** Posted after each refresh; the panel asks for a new snapshot. */
    'captain.changed': { waiting: number }
  }
}
