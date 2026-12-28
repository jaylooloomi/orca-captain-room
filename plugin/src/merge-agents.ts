// Merges host rows and CLI rows, one row per agent. Pure: the refresher supplies the rows.
import type { WorkerRow } from './model'

/** A row with where it came from: the read-start sequence number of its pass, and whether that read failed since. */
export interface SourcedRow {
  row: WorkerRow
  /** Increases with each read's start; a later-started read is newer when times cannot decide. */
  readSeq: number
  /** True when the last read of this row's source failed, so the row is the last good answer. */
  stale: boolean
}

export interface MergedRow {
  row: WorkerRow
  /** The source whose state was adopted. */
  source: 'host' | 'cli'
  /** True when the adopted row is from a failed read. */
  stale: boolean
}

export function needsReply(state: WorkerRow['state']): boolean {
  return state === 'waiting' || state === 'blocked'
}

/**
 * Which of two rows for one session has the newer state:
 * 1. both times known and different → the later time (Orca's ms timestamps);
 * 2. otherwise → the later read start;
 * 3. otherwise → the row that needs a reply, so nothing that needs a reply is hidden.
 */
export function newerSide(host: SourcedRow, cli: SourcedRow): 'host' | 'cli' {
  const ht = host.row.stateAt ?? null
  const ct = cli.row.stateAt ?? null
  if (ht !== null && ct !== null && ht !== ct) return ht > ct ? 'host' : 'cli'
  if (host.readSeq !== cli.readSeq) return host.readSeq > cli.readSeq ? 'host' : 'cli'
  if (needsReply(host.row.state) !== needsReply(cli.row.state)) return needsReply(host.row.state) ? 'host' : 'cli'
  return 'host'
}

/**
 * Field by field: the state, time and title come from the newer side. The terminal id comes from
 * the host whenever the session and the worktree match, whichever side's state is adopted.
 */
function mergePair(host: SourcedRow, cli: SourcedRow): MergedRow {
  const side = newerSide(host, cli)
  const base = side === 'host' ? host : cli
  const sameWorktree = host.row.worktreeId !== null && host.row.worktreeId === cli.row.worktreeId
  const keepTerminal = sameWorktree && host.row.terminalId !== null
  return {
    row: { ...base.row, terminalId: keepTerminal ? host.row.terminalId : base.row.terminalId },
    source: side,
    stale: base.stale
  }
}

/** Pairs rows with the same session id (first unused CLI row for each host row); the rest pass through. */
export function mergeAgentRows(host: SourcedRow[], cli: SourcedRow[]): MergedRow[] {
  const used = new Set<SourcedRow>()
  const out: MergedRow[] = []
  for (const h of host) {
    const sessionId = h.row.sessionId
    const partner = sessionId === null ? undefined : cli.find((c) => !used.has(c) && c.row.sessionId === sessionId)
    if (partner) {
      used.add(partner)
      out.push(mergePair(h, partner))
    } else {
      out.push({ row: h.row, source: 'host', stale: h.stale })
    }
  }
  for (const c of cli) if (!used.has(c)) out.push({ row: c.row, source: 'cli', stale: c.stale })
  return out
}
