// Per-row merge of host and CLI agent rows (src/merge-agents.ts): exhaustive over states, times,
// read order, terminal and worktree, with three invariants. Every value is invented.
import { assert, test } from 'orca/testing'
import { mergeAgentRows, type SourcedRow } from './merge-agents'
import type { WorkerRow } from './model'

type State = WorkerRow['state']
const STATES: State[] = ['working', 'waiting', 'blocked', 'done']
const TIMES: (number | null)[] = [null, 1000, 2000]
const needsReply = (s: State) => s === 'waiting' || s === 'blocked'

function row(over: Partial<WorkerRow>): WorkerRow {
  return {
    key: 'sess',
    title: '列',
    state: 'working',
    kind: 'chat',
    source: 'cli',
    sessionId: 'sess',
    terminalId: null,
    botName: null,
    worktreeId: 'ws-host',
    isBotChat: false,
    stateAt: null,
    ...over
  }
}

test('every combination of states, times, read order, terminal and worktree keeps the invariants', () => {
  let checked = 0
  for (const hs of STATES)
    for (const cs of STATES)
      for (const ht of TIMES)
        for (const ct of TIMES)
          for (const hSeq of [1, 2])
            for (const cSeq of [1, 2])
              for (const hostStale of [false, true])
                for (const hasTerm of [false, true])
                  for (const sameWs of [true, false]) {
                    const label = JSON.stringify({ hs, cs, ht, ct, hSeq, cSeq, hostStale, hasTerm, sameWs })
                    const hostRow = row({ source: 'host', state: hs, stateAt: ht, terminalId: hasTerm ? 'term-1' : null, worktreeId: 'ws-host' })
                    const cliRow = row({ source: 'cli', state: cs, stateAt: ct, terminalId: null, worktreeId: sameWs ? 'ws-host' : 'ws-cli' })
                    const host: SourcedRow = { row: hostRow, readSeq: hSeq, stale: hostStale }
                    const cli: SourcedRow = { row: cliRow, readSeq: cSeq, stale: false }
                    const out = mergeAgentRows([host], [cli])
                    assert.equal(out.length, 1, 'one session gives one row: ' + label)
                    const m = out[0]

                    // The winner: the later state time when both are known and differ; else the later read.
                    let winner: 'host' | 'cli' | null = null
                    if (ht !== null && ct !== null && ht !== ct) winner = ht > ct ? 'host' : 'cli'
                    else if (hSeq !== cSeq) winner = hSeq > cSeq ? 'host' : 'cli'

                    if (winner) {
                      // Invariant 1: the newer row's state is adopted.
                      assert.equal(m.row.state, winner === 'host' ? hs : cs, 'newer state must win: ' + label)
                      assert.equal(m.source, winner, 'source must be the winner: ' + label)
                      // Invariant 2: a newer state that needs a reply is counted.
                      if (needsReply(winner === 'host' ? hs : cs)) assert.ok(needsReply(m.row.state), 'needs-reply must be counted: ' + label)
                      assert.equal(m.stale, winner === 'host' ? hostStale : false, 'stale follows the adopted row: ' + label)
                    } else if (needsReply(hs) !== needsReply(cs)) {
                      // Undecidable: the row that needs a reply is shown, so nothing needing a reply is hidden.
                      assert.ok(needsReply(m.row.state), 'undecidable: a needs-reply row must be shown: ' + label)
                    }

                    // Invariant 3: session and worktree match, so the host terminal is kept whatever state wins.
                    if (hasTerm && sameWs) assert.equal(m.row.terminalId, 'term-1', 'terminal lost on a matching row: ' + label)
                    if (!sameWs && hasTerm) assert.equal(m.row.terminalId, m.source === 'host' ? 'term-1' : null, 'terminal kept across a worktree mismatch: ' + label)
                    checked++
                  }
  assert.equal(checked, 4 * 4 * 3 * 3 * 2 * 2 * 2 * 2 * 2)
})

test('rows of different sessions are not paired, and rows without a session are kept apart', () => {
  const out = mergeAgentRows(
    [
      { row: row({ source: 'host', sessionId: 'a', state: 'waiting' }), readSeq: 1, stale: false },
      { row: row({ source: 'host', sessionId: null, key: 'h-null', state: 'blocked' }), readSeq: 1, stale: false }
    ],
    [
      { row: row({ source: 'cli', sessionId: 'b', state: 'working' }), readSeq: 2, stale: false },
      { row: row({ source: 'cli', sessionId: null, key: 'c-null', state: 'waiting' }), readSeq: 2, stale: false }
    ]
  )
  assert.equal(out.length, 4, 'nothing paired: four rows')
})
