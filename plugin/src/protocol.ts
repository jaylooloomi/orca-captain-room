// The panel <-> worker contract, declared once: src/panel.tsx and src/worker.ts both read it.
import type { OpenResult, OpenTarget, Snapshot } from './model'
export {}

declare module 'orca' {
  interface PluginRequests {
    /** The whole panel state. Also marks the panel as open, so the worker refreshes faster. */
    'captain.snapshot': { output: Snapshot }
    /** Runs what a click means: open a bot's Home Chat, a group's workspace, or a worker. */
    'captain.open': { input: OpenTarget; output: OpenResult }
    /** One bot's picture as a data URL, or null for a mascot, no picture, or a picture too big to send. */
    'captain.avatar': { input: { botId: string }; output: { dataUrl: string | null } }
  }
  interface PluginPanelEvents {
    /** Posted after each refresh; the panel asks for a new snapshot. */
    'captain.changed': { waiting: number }
  }
}
