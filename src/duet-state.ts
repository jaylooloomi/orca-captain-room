export const EXPLICIT_CREATE_FAILURE: ReadonlySet<string> = new Set([
  'invalid_request',
  'invalid_params',
  'unknown_method',
  'capability_denied',
  'consent_required',
  'not_permitted',
  'rate_limited'
])

export interface Entry {
  nonce: string
  ws: string
  dir: string
  id: string | null
  connected: boolean
  createPending: boolean
  closePending: boolean
  closeWanted: boolean
  lastCloseFailed: boolean
  dismissed: boolean
  createdAt: number
}

export function entry(nonce: string, ws: string, dir: string): Entry {
  return {
    nonce,
    ws,
    dir,
    id: null,
    connected: false,
    createPending: true,
    closePending: false,
    closeWanted: false,
    lastCloseFailed: false,
    dismissed: false,
    createdAt: Date.now()
  }
}

export function restore(raw: unknown) {
  const entries: Entry[] = []
  const trash: string[] = []
  let damaged = false,
    blocked = false
  try {
    const data = typeof raw === 'string' ? JSON.parse(raw) : raw
    blocked = data.damaged === true
    const legacy = Array.isArray(data.residues)
    const rows = Array.isArray(data.entries) ? data.entries : [data.rec, ...(legacy ? data.residues : [])]
    damaged = !Array.isArray(data.entries) && (!legacy || (!data.rec && data.phase !== 'off'))
    for (const row of rows) {
      if (!row || typeof row !== 'object') {
        if (!legacy || row !== null) damaged = true
        continue
      }
      const e = entry('', '', '')
      for (const k of Object.keys(e) as (keyof Entry)[]) {
        if (k === 'connected' && !('connected' in row)) continue
        if (k === 'id' ? row.id === null || (typeof row.id === 'string' && row.id) : typeof row[k] === typeof e[k])
          Object.assign(e, { [k]: row[k] })
        else if (!legacy || ['nonce', 'dir', 'ws', 'id'].includes(k)) damaged = true
      }
      if (legacy && (!e.dir || !e.ws || !e.nonce)) damaged = true
      if (!e.id && !e.nonce && !e.dir) continue
      e.createPending = e.closePending = false
      if (legacy && !Array.isArray(data.entries)) {
        e.dismissed = row !== data.rec
        e.lastCloseFailed = !!row.closeFailed || (!e.dismissed && data.phase === 'closeFailed')
        e.closeWanted ||= e.dismissed || e.lastCloseFailed || data.phase === 'closing'
      }
      entries.push(e)
    }
    if (Array.isArray(data.trash))
      for (const dir of data.trash) {
        if (typeof dir === 'string') trash.push(dir)
        else damaged = true
      }
  } catch {
    damaged = true
  }
  return { entries, trash, damaged, blocked }
}
