// The Duet channel's state table, with no I/O. step() takes the saved model and one event, and returns the new
// model and the actions to run. duet-channel.ts runs the actions and feeds the answers back as events.
// DUET-STATES.md has the full table; each cell has a test in duet-state.test.ts.

export type Phase = 'off' | 'opening' | 'open' | 'confirming' | 'unknown' | 'closing' | 'closeFailed'

/** The channel's own terminal and folder. `id` is null until the create answer gives it (or a title search finds it).
 *  `outstanding` is true while a create answer may still arrive. */
export interface Rec {
  nonce: string
  dir: string
  ws: string
  id: string | null
  outstanding: boolean
  closeWanted: boolean
}

/** An unresolved create kept after the person confirmed the channel closed. It never changes the channel. */
export interface Residue {
  nonce: string
  dir: string
  ws: string
  id: string | null
  outstanding: boolean
  since: number
  closeFailed: boolean
  /** The id this residue's terminal was already closed under, so a late answer for it only drops the residue. */
  closedId: string | null
}

export interface Model {
  phase: Phase
  rec: Rec | null
  /** The person asked to open while a close was running; the open runs when that close succeeds. */
  openWanted: boolean
  residues: Residue[]
  /** Guard folders waiting for removal. A folder that cannot be removed stays here. */
  trash: string[]
  /** An open whose guard folder is being written. */
  preparing: { nonce: string; ws: string } | null
}

/** `residue`: a residue listed after a restart (found: close it, gone: release it). `residueCheck`: a residue whose
 *  close failed (found: keep it, gone: release it). */
export type Purpose = 'open' | 'refresh' | 'recover' | 'closeCheck' | 'residue' | 'residueCheck'

export type Ev =
  | { t: 'open'; nonce: string; ws: string; stale?: boolean }
  | { t: 'close' }
  | { t: 'confirm'; key: string; found: 'yes' | 'no' | 'unknown' }
  | { t: 'guardOk'; nonce: string; dir: string }
  | { t: 'guardFail'; nonce: string }
  | { t: 'createOk'; nonce: string; id: string | null }
  | { t: 'createFail'; nonce: string; explicit: boolean }
  | { t: 'createTimeout'; nonce: string }
  | { t: 'closeOk'; id: string }
  | { t: 'closeFail'; id: string }
  | { t: 'closeTimeout'; id: string }
  | { t: 'listed'; target: 'main' | 'residue'; key: string; found: 'yes' | 'no' | 'unknown'; id?: string; purpose: Purpose; stale?: boolean }
  | { t: 'alive' }

export type Act =
  | { k: 'note'; code: string }
  | { k: 'post' }
  | { k: 'guard'; nonce: string; ws: string }
  | { k: 'create'; nonce: string; ws: string; dir: string }
  | { k: 'close'; id: string }
  | { k: 'list'; target: 'main' | 'residue'; key: string; ws: string; purpose: Purpose; id?: string; nonce?: string; stale?: boolean }
  | { k: 'watch'; id: string }
  | { k: 'focus'; id: string }
  | { k: 'remove'; dir: string }
  | { k: 'reopen' }
  | { k: 'closeResidues' }

export interface Step {
  model: Model
  acts: Act[]
}

/** Orca error codes that mean the terminal was definitely not created (refused before anything ran). Every other
 *  code, and every timeout, is unknown: the terminal may have opened. host-api.md lists the codes. */
export const EXPLICIT_CREATE_FAILURE: ReadonlySet<string> = new Set([
  'invalid_request',
  'invalid_params',
  'unknown_method',
  'capability_denied',
  'consent_required',
  'not_permitted',
  'rate_limited'
])

export const RESIDUE_TTL_MS = 24 * 60 * 60 * 1000

export function initialModel(): Model {
  return { phase: 'off', rec: null, openWanted: false, residues: [], trash: [], preparing: null }
}

/** The key a list or confirm answer must match: the terminal id once known, else the title nonce. */
export function keyOf(rec: Rec): string {
  return rec.id ?? rec.nonce
}

const clone = (m: Model): Model => JSON.parse(JSON.stringify(m)) as Model

export function step(input: Model, ev: Ev, now: number): Step {
  const m = clone(input)
  const acts: Act[] = []
  const note = (code: string) => acts.push({ k: 'note', code })
  const enter = (phase: Phase) => {
    if (m.phase === phase) return
    m.phase = phase
    acts.push({ k: 'post' })
  }
  const inUse = (dir: string) => m.rec?.dir === dir || m.residues.some((r) => r.dir === dir)
  /** Queues a folder for removal, unless a channel in use still needs it. */
  const drop = (dir: string) => {
    if (inUse(dir)) return
    m.trash.push(dir)
    acts.push({ k: 'remove', dir })
  }
  /** The channel's folder is no longer needed by the channel. If a create may still answer, the folder moves to a residue. */
  const retire = (closedId: string | null = null) => {
    const rec = m.rec!
    m.rec = null
    if (rec.outstanding) {
      m.residues.push({ nonce: rec.nonce, dir: rec.dir, ws: rec.ws, id: closedId ? null : rec.id, outstanding: true, since: now, closeFailed: false, closedId })
    } else {
      drop(rec.dir)
    }
  }
  const residueIndex = (nonce: string) => m.residues.findIndex((r) => r.nonce === nonce)
  const residueIdIndex = (id: string) => m.residues.findIndex((r) => r.id === id)

  // Events that belong to a residue (an unresolved create kept after a confirm) are routed first. They never change the channel.
  if ('nonce' in ev && ev.t !== 'open' && (!m.rec || m.rec.nonce !== ev.nonce) && residueIndex(ev.nonce) >= 0) {
    residueCreate(ev)
    return { model: m, acts }
  }
  if (ev.t === 'listed' && ev.target === 'residue') {
    const i = residueIndex(ev.key)
    const r = m.residues[i]
    if (i < 0) note('ignored')
    else if (ev.found === 'no' && !r.outstanding) {
      // Gone from the list (closed by hand, or never there): released, with its folder.
      m.residues.splice(i, 1)
      drop(r.dir)
      note('residueGone')
    } else if (ev.found === 'yes' && ev.id && ev.purpose === 'residueCheck') {
      // Still there after a failed close: kept, and not closed again on its own.
      r.id = ev.id
      note('residueCloseFailed')
    } else if (ev.found === 'yes' && ev.id) {
      r.id = ev.id
      acts.push({ k: 'close', id: ev.id })
      note('residueClosing')
    } else note('ignored')
    return { model: m, acts }
  }
  if ((ev.t === 'closeOk' || ev.t === 'closeFail' || ev.t === 'closeTimeout') && (!m.rec || m.rec.id !== ev.id)) {
    const i = residueIdIndex(ev.id)
    if (i >= 0) residueClose(i, ev.t === 'closeOk')
    else note('ignored')
    return { model: m, acts }
  }

  switch (m.phase) {
    case 'off':
      offPhase(ev)
      break
    case 'opening':
      openingPhase(ev)
      break
    case 'open':
      openedPhase(ev)
      break
    case 'confirming':
      confirmingPhase(ev)
      break
    case 'unknown':
      unknownPhase(ev)
      break
    case 'closing':
      closingPhase(ev)
      break
    case 'closeFailed':
      closeFailedPhase(ev)
      break
  }
  return { model: m, acts }

  // ---- residues ----

  function residueCreate(e: Ev) {
    const i = residueIndex((e as { nonce: string }).nonce)
    const r = m.residues[i]
    if (e.t === 'createOk') {
      r.outstanding = false
      if (e.id) {
        if (e.id === r.closedId) {
          m.residues.splice(i, 1)
          drop(r.dir)
          note('residueClosed')
          return
        }
        r.id = e.id
        acts.push({ k: 'close', id: e.id })
        note('residueClosing')
      } else note('residueKept')
    } else if (e.t === 'createFail') {
      r.outstanding = false
      if (e.explicit) {
        m.residues.splice(i, 1)
        drop(r.dir)
        note('createFailed')
      } else note('residueKept')
    } else {
      note('ignored')
    }
  }

  function residueClose(i: number, ok: boolean) {
    const r = m.residues[i]
    if (ok) {
      r.closedId = r.id
      m.residues.splice(i, 1)
      drop(r.dir)
      note('residueClosed')
    } else {
      // The close did not confirm: the list says whether the terminal is still there (or was closed by hand).
      r.closeFailed = true
      acts.push({ k: 'list', target: 'residue', key: r.nonce, ws: r.ws, purpose: 'residueCheck', id: r.id ?? undefined, nonce: r.nonce })
      note('residueCloseFailed')
    }
  }

  // ---- the channel's own phases ----

  function offPhase(e: Ev) {
    switch (e.t) {
      case 'open':
        if (m.preparing) return note('opening')
        m.preparing = { nonce: e.nonce, ws: e.ws }
        acts.push({ k: 'guard', nonce: e.nonce, ws: e.ws })
        return note('guarding')
      case 'close': {
        // A close cancels an open whose guard folder is not written yet: its answer is then dropped.
        m.openWanted = false
        const cancelled = m.preparing !== null
        m.preparing = null
        if (m.residues.length) acts.push({ k: 'closeResidues' })
        if (cancelled) return note('openCancelled')
        return note(m.residues.length ? 'closed' : 'nothingToClose')
      }
      case 'confirm':
        return note('nothingToConfirm')
      case 'guardOk': {
        if (!m.preparing || m.preparing.nonce !== e.nonce) {
          drop(e.dir)
          return note('openCancelled')
        }
        const { nonce, ws } = m.preparing
        m.preparing = null
        m.rec = { nonce, dir: e.dir, ws, id: null, outstanding: true, closeWanted: false }
        enter('opening')
        acts.push({ k: 'create', nonce, ws, dir: e.dir })
        return note('opening')
      }
      case 'guardFail':
        if (!m.preparing || m.preparing.nonce !== e.nonce) return note('ignored')
        m.preparing = null
        return note('openFailed')
      default:
        return note('ignored')
    }
  }

  function openingPhase(e: Ev) {
    const rec = m.rec!
    switch (e.t) {
      case 'open':
        rec.closeWanted = false
        return note('opening')
      case 'close':
        rec.closeWanted = true
        return note('openingWillClose')
      case 'confirm':
        return note('ignored')
      case 'createOk':
        if (e.nonce !== rec.nonce) return note('ignored')
        rec.outstanding = false
        if (e.id) {
          rec.id = e.id
          if (rec.closeWanted) {
            rec.closeWanted = false
            enter('closing')
            acts.push({ k: 'close', id: e.id })
            return note('closing')
          }
          enter('open')
          acts.push({ k: 'watch', id: e.id })
          return note('starting')
        }
        enter('unknown')
        return note('createNoId')
      case 'createFail':
        if (e.nonce !== rec.nonce) return note('ignored')
        rec.outstanding = false
        if (e.explicit) {
          retire()
          enter('off')
          return note('createFailed')
        }
        enter('unknown')
        return note('createUnknown')
      case 'createTimeout':
        if (e.nonce !== rec.nonce) return note('ignored')
        enter('unknown')
        return note('createUnknown')
      default:
        return note('ignored')
    }
  }

  function openedPhase(e: Ev) {
    const rec = m.rec!
    switch (e.t) {
      case 'open':
        if (e.stale) {
          m.openWanted = true
          rec.closeWanted = false
          enter('closing')
          acts.push({ k: 'close', id: rec.id! })
          return note('closingWillOpen')
        }
        acts.push({ k: 'list', target: 'main', key: keyOf(rec), ws: rec.ws, purpose: 'open', id: rec.id! })
        return note('checking')
      case 'close':
        m.openWanted = false
        rec.closeWanted = false
        enter('closing')
        acts.push({ k: 'close', id: rec.id! })
        return note('closing')
      case 'confirm':
        return note('notNeeded')
      case 'listed':
        return listedOn(e)
      case 'createOk':
      case 'createFail':
      case 'createTimeout':
        return lateStray(e)
      default:
        return note('ignored')
    }
  }

  function confirmingPhase(e: Ev) {
    const rec = m.rec!
    switch (e.t) {
      case 'open':
        if (e.stale) {
          m.openWanted = true
          rec.closeWanted = false
          enter('closing')
          acts.push({ k: 'close', id: rec.id! })
          return note('closingWillOpen')
        }
        acts.push({ k: 'list', target: 'main', key: keyOf(rec), ws: rec.ws, purpose: 'open', id: rec.id! })
        return note('checking')
      case 'close':
        m.openWanted = false
        rec.closeWanted = false
        enter('closing')
        acts.push({ k: 'close', id: rec.id! })
        return note('closing')
      case 'confirm':
        if (e.key !== keyOf(rec)) return note('ignored')
        if (e.found === 'yes') return note('stillThere')
        return confirmed()
      case 'alive':
        enter('open')
        return
      case 'listed':
        return listedOn(e)
      case 'createOk':
      case 'createFail':
      case 'createTimeout':
        return lateStray(e)
      default:
        return note('ignored')
    }
  }

  function unknownPhase(e: Ev) {
    const rec = m.rec!
    switch (e.t) {
      case 'open':
        rec.closeWanted = false
        return note('pendingCreate')
      case 'close':
        rec.closeWanted = true
        acts.push({ k: 'list', target: 'main', key: rec.nonce, ws: rec.ws, purpose: 'recover', nonce: rec.nonce })
        return note('checkingCreate')
      case 'confirm':
        if (e.key !== keyOf(rec)) return note('ignored')
        if (e.found === 'yes') return note('stillThere')
        return confirmed()
      case 'createOk':
        if (e.nonce !== rec.nonce) return note('ignored')
        rec.outstanding = false
        if (e.id) {
          rec.id = e.id
          if (rec.closeWanted) {
            rec.closeWanted = false
            enter('closing')
            acts.push({ k: 'close', id: e.id })
            return note('closing')
          }
          enter('confirming')
          acts.push({ k: 'watch', id: e.id })
          return note('starting')
        }
        return note('createNoId')
      case 'createFail':
        if (e.nonce !== rec.nonce) return note('ignored')
        rec.outstanding = false
        if (e.explicit) {
          retire()
          enter('off')
          return note('createFailed')
        }
        return note('createUnknown')
      case 'createTimeout':
        return note('ignored')
      case 'listed':
        if (e.key !== rec.nonce && e.key !== rec.id) return note('ignored')
        if (e.purpose !== 'recover') return note('ignored')
        if (e.found === 'yes' && e.id) {
          rec.id = e.id
          if (rec.closeWanted) {
            rec.closeWanted = false
            enter('closing')
            acts.push({ k: 'close', id: e.id })
            return note('closing')
          }
          enter('confirming')
          acts.push({ k: 'watch', id: e.id })
          return note('starting')
        }
        return note('notFoundYet')
      default:
        return note('ignored')
    }
  }

  function closingPhase(e: Ev) {
    const rec = m.rec!
    switch (e.t) {
      case 'open':
        m.openWanted = true
        return note('closingWillOpen')
      case 'close':
        m.openWanted = false
        return note('closing')
      case 'confirm':
        return note('closing')
      case 'closeOk':
        if (e.id !== rec.id) return note('ignored')
        return closedNow(e.id)
      case 'closeFail':
        if (e.id !== rec.id) return note('ignored')
        enter('closeFailed')
        m.openWanted = false
        acts.push({ k: 'list', target: 'main', key: rec.id!, ws: rec.ws, purpose: 'closeCheck', id: rec.id! })
        return note('closeFailed')
      case 'closeTimeout':
        if (e.id !== rec.id) return note('ignored')
        enter('closeFailed')
        m.openWanted = false
        acts.push({ k: 'list', target: 'main', key: rec.id!, ws: rec.ws, purpose: 'closeCheck', id: rec.id! })
        return note('closeUnknown')
      case 'listed':
        return listedOn(e)
      default:
        return note('ignored')
    }
  }

  function closeFailedPhase(e: Ev) {
    const rec = m.rec!
    switch (e.t) {
      case 'open':
        // The open is kept: if the list says the terminal is gone, the release reopens it once.
        m.openWanted = true
        acts.push({ k: 'list', target: 'main', key: keyOf(rec), ws: rec.ws, purpose: 'open', id: rec.id! })
        return note('checking')
      case 'close':
        m.openWanted = false
        rec.closeWanted = false
        enter('closing')
        acts.push({ k: 'close', id: rec.id! })
        return note('closing')
      case 'confirm':
        if (e.key !== keyOf(rec)) return note('ignored')
        if (e.found === 'yes') return note('stillThere')
        return confirmed()
      case 'closeOk':
        // A close that timed out answers late: the terminal is closed.
        if (e.id !== rec.id) return note('ignored')
        return closedNow(e.id)
      case 'closeFail':
      case 'closeTimeout':
        return note('ignored')
      case 'listed':
        return listedOn(e)
      default:
        return note('ignored')
    }
  }

  // ---- shared helpers for the channel's own phases ----

  /** The channel's terminal is gone (confirmed, closed or not in the list): the folder is released and the phase is off. */
  function closedNow(id: string) {
    const reopen = m.openWanted
    m.openWanted = false
    retire(id)
    enter('off')
    note('closed')
    if (reopen) acts.push({ k: 'reopen' })
  }

  /** The channel's terminal is not in the list: released, and a pending open of a closed channel still runs. */
  function goneNow() {
    const reopen = m.openWanted
    m.openWanted = false
    retire()
    enter('off')
    if (reopen) acts.push({ k: 'reopen' })
    return note('gone')
  }

  function confirmed() {
    const rec = m.rec!
    const kept = rec.outstanding
    retire()
    enter('off')
    m.openWanted = false
    note(kept ? 'confirmedKept' : 'confirmed')
  }

  /** A create answer that arrives for a channel that already moved on. An id that differs from the channel's is closed. */
  function lateStray(e: Ev) {
    const rec = m.rec!
    if (!('nonce' in e) || e.nonce !== rec.nonce || !rec.outstanding) return note('ignored')
    rec.outstanding = false
    if (e.t === 'createOk' && e.id && e.id !== rec.id) {
      acts.push({ k: 'close', id: e.id })
      return note('strayClosed')
    }
    return note('ignored')
  }

  /** A list answer for the channel's terminal. */
  function listedOn(e: Extract<Ev, { t: 'listed' }>) {
    const rec = m.rec
    if (!rec || e.key !== keyOf(rec)) return note('ignored')
    switch (e.purpose) {
      case 'open': {
        // A close is running: the close decides the outcome. Only "not in the list" matters, to release the folder.
        if (m.phase === 'closing') return e.found === 'no' ? goneNow() : note('ignored')
        if (e.found === 'unknown') {
          m.openWanted = false
          return note('cannotCheck')
        }
        if (e.found === 'yes') {
          if (m.phase === 'closeFailed') {
            m.openWanted = false
            return note('closeFailedStill')
          }
          enter('open')
          acts.push({ k: 'focus', id: rec.id! })
          return note('shown')
        }
        // Not in the list: the channel is gone, so the folder is released and a new channel opens (goneNow opens it once).
        m.openWanted = true
        return goneNow()
      }
      case 'refresh':
        if (e.found === 'no') return goneNow()
        return note('ignored')
      case 'closeCheck':
        if (e.found === 'no') return goneNow()
        return note(e.found === 'yes' ? 'closeFailed' : 'cannotCheck')
      default:
        return note('ignored')
    }
  }

}

/** Whether the channel's terminal and folder may be removed right now, judged from the model only. */
export function mayRemoveFolder(m: Model, dir: string): boolean {
  return m.rec?.dir !== dir && !m.residues.some((r) => r.dir === dir)
}

/** Applies the restart event: no create or close answer survives a restart, so an open create becomes unknown,
 *  an open channel is checked again, and a close in progress becomes unknown. Residues with no id past their
 *  time limit are released. The restart needs `now` for that limit. */
export function restart(input: Model, now: number): Step {
  const m = clone(input)
  const acts: Act[] = []
  if (m.rec) {
    const rec = m.rec
    if (m.phase === 'opening') {
      rec.outstanding = false
      m.phase = 'unknown'
      acts.push({ k: 'post' })
    } else if (m.phase === 'open') {
      m.phase = 'confirming'
      acts.push({ k: 'post' })
      if (rec.id) acts.push({ k: 'watch', id: rec.id })
    } else if (m.phase === 'closing') {
      m.phase = 'closeFailed'
      m.openWanted = false
      acts.push({ k: 'post' })
      if (rec.id) acts.push({ k: 'list', target: 'main', key: rec.id, ws: rec.ws, purpose: 'closeCheck', id: rec.id })
    } else if (m.phase === 'unknown') {
      rec.outstanding = false
    } else if (m.phase === 'confirming' && rec.id) {
      acts.push({ k: 'watch', id: rec.id })
    }
  }
  m.preparing = null
  for (const r of m.residues) {
    r.outstanding = false
    if (!r.id && now - r.since > RESIDUE_TTL_MS) {
      m.residues = m.residues.filter((x) => x !== r)
      if (mayRemoveFolder(m, r.dir)) {
        m.trash.push(r.dir)
        acts.push({ k: 'remove', dir: r.dir })
      }
    } else if (r.id) {
      // Not closed blindly: the list says whether it is still there (close it) or gone (release it).
      acts.push({ k: 'list', target: 'residue', key: r.nonce, ws: r.ws, purpose: 'residue', id: r.id, nonce: r.nonce })
    }
  }
  return { model: m, acts }
}
