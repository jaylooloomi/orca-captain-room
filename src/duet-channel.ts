// Duet channel: an Orca terminal running `claude remote-control`, so Claude Duet can reach Orca and
// the boss bot through that Claude Code session. The panel shows it as a badge on the first mate's avatar.
//
// Two layers limit what that Claude session can do (see duet-guard.ts): permission rules that allow only
// the duet-orca wrapper, and a PreToolUse hook that denies everything else. Both live in a fresh private
// folder per channel, passed by --settings. remote-control has no --restricted or --tools.
//
// Why terminal.create and not agent.launch: agent.launch takes only an agent name, with no room for
// the `remote-control` subcommand or `--settings`. Why not terminal.sendText with /remote-control:
// sendText refuses terminals outside the focused workspace.
// The terminal outlives the idle worker: Orca reaps an idle worker after 5 minutes but keeps the
// terminals a plugin opened until the plugin is disabled or removed (plugin-opened-terminals.ts).
//
// The state rules are in duet-state.ts (pure, table-driven). This file only runs the actions that step()
// asks for, saves the model before any host call, and feeds each answer back as an event.
import { randomBytes } from 'node:crypto'
import { existsSync, lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join } from 'node:path'
import { guardSettings, hookSource, slash, validBoss, wrapperSource } from './duet-guard'
import { EXPLICIT_CREATE_FAILURE, initialModel, keyOf, mayRemoveFolder, restart, step, type Act, type Ev, type Model, type Phase } from './duet-state'

export type DuetState = 'off' | 'starting' | 'ready' | 'trust' | 'consent' | 'spawn' | 'missing' | 'old'

/** What the panel shows: the badge state, the confirm button (if any), and a standing notice (if any). */
export interface DuetPanel {
  state: DuetState
  confirm: 'delete' | 'keep' | null
  notice: string | null
}

const MODEL_KEY = 'duet.channel'
const MATE_KEY = 'duet.firstMate'
/** Every guard folder starts with this, and is made directly inside the system temp folder. */
export const GUARD_PREFIX = 'orca-duet-'
export const DUET_SETTINGS = {
  workspace: 'duetWorkspace',
  bossBot: 'duetBossBot',
  sessionName: 'duetSessionName'
} as const
const DEFAULT_SESSION = 'Orca Boss Channel'
const WATCH_MS = 3000
const WATCH_TRIES = 40
/** How long one host call may take before the channel stops waiting for it. */
const CALL_MS = 15000

/** Results the panel shows as a reason. Every other result code is an ok result. */
const WARN_CODES: ReadonlySet<string> = new Set([
  'pendingCreate',
  'closingWillOpen',
  'closing',
  'closeFailedStill',
  'stillThere',
  'cannotCheck',
  'notFoundYet',
  'createFailed',
  'createUnknown',
  'createNoId',
  'closeFailed',
  'closeUnknown',
  'residueKept',
  'openCancelled',
  'residueCloseFailed',
  'recordFailed',
  'openFailed',
  'noWorkspace',
  'workspaceMissing',
  'workspaceAmbiguous',
  'noBoss',
  'badBoss'
])

/** Keep only characters that PowerShell and bash read as plain text inside double quotes. Used for the
 *  session name only, because that name is typed into the terminal's command line. */
export function cleanArg(text: unknown): string {
  return String(text ?? '').replace(/["`$\\\r\n]/g, '').trim()
}

/** The command the terminal runs. The settings file is always given. */
export function channelCommand(sessionName: string, settingsPath: string): string {
  const name = cleanArg(sessionName) || DEFAULT_SESSION
  return ['claude', 'remote-control', '--name', `"${name}"`, '--spawn', 'same-dir', '--settings', `"${settingsPath.replace(/["`$]/g, '')}"`].join(' ')
}

const STATE_MARKS: ReadonlyArray<readonly [DuetState, RegExp]> = [
  ['trust', /Trust .*\[y\/N\]/i],
  ['consent', /Enable Remote Control\?/i],
  ['spawn', /Spawn mode for this project/i],
  ['missing', /not recognized|command not found|\u7121\u6cd5\u8fa8\u8b58/i],
  ['old', /unknown option/i],
  ['ready', /https:\/\/claude\.ai\/code\S*/]
]

/** What the terminal's output says about the channel. The newest matching line decides, so a trust prompt that
 *  was answered and followed by the session URL reads as ready. Lines are in order, oldest first. */
export function readDuetState(lines: string[]): DuetState {
  let state: DuetState = 'starting'
  let at = -1
  lines.forEach((line, index) => {
    for (const [name, mark] of STATE_MARKS) {
      if (mark.test(line) && index >= at) {
        state = name
        at = index
      }
    }
  })
  return state
}

/** Finds the orca program by absolute path, never from the working folder. ORCA_CLI_COMMAND wins when it is an
 *  absolute path to an existing file; otherwise each PATH folder that is absolute is searched. */
export function resolveOrca(env: Record<string, string | undefined> = process.env, exists: (path: string) => boolean = existsSync): string {
  const names = process.platform === 'win32' ? ['orca.exe', 'orca'] : ['orca']
  const override = env.ORCA_CLI_COMMAND
  if (override && isAbsolute(override) && exists(override)) return slash(override)
  const delimiter = process.platform === 'win32' ? ';' : ':'
  for (const folder of String(env.PATH ?? env.Path ?? '').split(delimiter)) {
    if (!folder || !isAbsolute(folder)) continue
    for (const name of names) {
      const candidate = join(folder, name)
      if (exists(candidate)) return slash(candidate)
    }
  }
  throw new DuetError('openFailed')
}

/** The states that need the person at the terminal; status-label.ts has their text. */
export const DUET_ASKS: readonly DuetState[] = ['trust', 'consent', 'spawn', 'missing', 'old']

/** A failure the person can act on, as a code; status-label.ts has its text. `dir`, when set, is a guard folder
 *  that was created and must be removed later, so it is never left behind. */
export class DuetError extends Error {
  dir?: string
}

/** A host call that did not answer in time. The call may still finish later. */
export class CallTimeout extends Error {}

export interface DuetHost {
  call(method: string, params?: unknown): Promise<unknown>
  storageGet(key: string): Promise<unknown>
  storageSet(key: string, value: unknown): Promise<unknown>
  storageDelete(key: string): Promise<unknown>
  post(panel: DuetPanel): void
  log(message: string): void
  /** Localized text for a code (a DuetState that needs the person, or a message code). */
  text(code: string): string
  /** The absolute path of the orca program. The default searches ORCA_CLI_COMMAND, then PATH. */
  orcaPath?(): string
  /** Writes the private guard folder for a boss bot and the orca path it runs. The default writes to a fresh temp folder. */
  writeGuard?(boss: string, orca: string): { dir: string; settings: string }
  /** Removes a guard folder. Only called for folders isGuardFolder accepts. */
  removeDir?(dir: string): void
  wait?(ms: number): Promise<void>
  /** How long one host call may take. The default is CALL_MS. */
  callTimeoutMs?: number
}

const guardNames = ['settings.json', 'duet-orca.js', 'duet-guard.js'] as const

function expectedGuard(dir: string, boss: string, orca: string): Record<(typeof guardNames)[number], string> {
  const g = guardSettings(slash(dir), boss)
  return { 'settings.json': g.json, 'duet-orca.js': wrapperSource(boss, { orca }), 'duet-guard.js': hookSource(boss, g.wrapper) }
}

/** Creates a new private folder with the guard files, then reads them back. A mismatch is an error. When the
 *  folder was created here and writing fails, the folder is removed, or its path is carried on the error so the
 *  caller can queue it for removal. */
export function writeGuardDir(boss: string, orca: string, dir?: string): { dir: string; settings: string } {
  const made = dir === undefined
  const folder = dir ?? mkdtempSync(join(tmpdir(), GUARD_PREFIX))
  try {
    const expected = expectedGuard(folder, boss, orca)
    for (const name of guardNames) writeFileSync(join(folder, name), expected[name], { mode: 0o600 })
    if (!guardFilesMatch(folder, boss, orca)) throw new DuetError('openFailed')
  } catch (error) {
    if (made) {
      const failure = new DuetError('openFailed')
      failure.dir = slash(folder)
      throw failure
    }
    throw error
  }
  return { dir: slash(folder), settings: slash(join(folder, 'settings.json')) }
}

/** True when the guard folder still holds exactly the files this boss bot and orca path need. */
export function guardFilesMatch(dir: string, boss: string, orca: string): boolean {
  const expected = expectedGuard(dir, boss, orca)
  return guardNames.every((name) => {
    try {
      return readFileSync(join(dir, name), 'utf8') === expected[name]
    } catch {
      return false
    }
  })
}

const sameText = (a: string, b: string) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b)

/** True only for a real folder (not a symbolic link or junction), directly inside the system temp folder,
 *  whose name starts with GUARD_PREFIX, after every `..` and link has been resolved. Anything else is refused. */
export function isGuardFolder(path: unknown): boolean {
  if (typeof path !== 'string' || !isAbsolute(path)) return false
  try {
    const entry = lstatSync(path)
    if (entry.isSymbolicLink() || !entry.isDirectory()) return false
    const real = realpathSync(path)
    return sameText(dirname(real), realpathSync(tmpdir())) && basename(real).startsWith(GUARD_PREFIX)
  } catch {
    return false
  }
}

/** Waits at most `ms` for `answer`. The answer itself is not cancelled: it may still arrive later. */
function withTimeout<T>(answer: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new CallTimeout('the host did not answer in time')), ms)
  })
  return Promise.race([answer, late]).finally(() => clearTimeout(timer))
}

const codeOf = (error: unknown): string => {
  const code = (error as { code?: unknown } | null)?.code
  return typeof code === 'string' ? code : ''
}

export interface DuetResult {
  ok: boolean
  message: string
  state: DuetState
}

interface Prepared {
  ws: string
  boss: string
  orca: string
  sessionName: string
  command: string | null
}

function parseModel(raw: unknown): Model {
  if (typeof raw !== 'string') return initialModel()
  try {
    const value = JSON.parse(raw) as Partial<Model>
    const phases: Phase[] = ['off', 'opening', 'open', 'confirming', 'unknown', 'closing', 'closeFailed']
    if (!value || !phases.includes(value.phase as Phase)) return initialModel()
    return {
      phase: value.phase as Phase,
      rec: value.rec ?? null,
      openWanted: value.openWanted === true,
      residues: Array.isArray(value.residues) ? value.residues : [],
      trash: Array.isArray(value.trash) ? value.trash.filter((d): d is string => typeof d === 'string') : [],
      preparing: null
    }
  } catch {
    return initialModel()
  }
}

export function createDuetChannel(host: DuetHost) {
  let model: Model = initialModel()
  let badge: DuetState = 'off'
  let lastPhase: Phase = 'off'
  let lastFirstMate = ''
  let loaded: Promise<void> | null = null
  /** Runs one step at a time. A host call is never awaited inside a step: its answer comes back as an event. */
  let queue: Promise<unknown> = Promise.resolve()
  const prepared = new Map<string, Prepared>()
  /** The outcome an open waits for: its guard folder, then its create answer (or timeout), or its list answer. */
  let pendingOpenList: Promise<DuetResult> | null = null
  /** The first answer of the create that the guard step started, so the guard step can wait for it. */
  let createOutcome: Promise<DuetResult> | null = null
  let activeWatch = 0
  /** Counts every close request. An open that started before a close does not open after its precheck. */
  let intent = 0
  const wait = host.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  const removeFolder = host.removeDir ?? ((dir: string) => rmSync(dir, { recursive: true, force: true }))
  const callMs = host.callTimeoutMs ?? CALL_MS

  function enqueue<T>(run: () => Promise<T>): Promise<T> {
    const result = queue.then(run)
    queue = result.catch(() => undefined)
    return result
  }

  /** Every host call waits at most callMs. A call that does not answer in time rejects with CallTimeout. */
  function call(method: string, params?: unknown): Promise<unknown> {
    return withTimeout(Promise.resolve().then(() => host.call(method, params)), callMs)
  }

  /** The confirm button and the standing notice, from the saved model only. */
  function panelFields(): Omit<DuetPanel, 'state'> {
    const rec = model.rec
    const confirm: DuetPanel['confirm'] =
      model.phase === 'unknown' && rec?.outstanding ? 'keep'
      : model.phase === 'unknown' || model.phase === 'confirming' || model.phase === 'closeFailed' ? 'delete'
      : null
    const notice =
      model.residues.some((r) => r.closeFailed) ? 'residueCloseFailed'
      : model.residues.some((r) => r.outstanding) ? 'residueKept'
      : model.phase === 'closeFailed' ? 'closeFailed'
      : model.phase === 'unknown' ? 'createUnknown'
      : null
    return { confirm, notice }
  }

  function publish() {
    if (model.phase === 'off') badge = 'off'
    else if (model.phase === 'open') {
      if (badge === 'off') badge = 'starting'
    } else if (lastPhase !== model.phase) badge = 'starting'
    lastPhase = model.phase
    host.post({ state: badge, ...panelFields() })
  }

  function result(code: string): DuetResult {
    return { ok: !WARN_CODES.has(code), message: code, state: badge }
  }

  async function save(value: Model) {
    await host.storageSet(MODEL_KEY, JSON.stringify(value))
  }

  /** Removes the queued guard folders that are not in use. A folder that fails stays queued for the next step. */
  async function sweepTrash() {
    if (!model.trash.length) return
    const keep: string[] = []
    for (const dir of model.trash) {
      if (!mayRemoveFolder(model, dir)) continue
      if (!isGuardFolder(dir)) {
        host.log('duet: refused to remove a folder that is not a Duet guard folder')
        continue
      }
      try {
        removeFolder(dir)
      } catch (error) {
        host.log('duet: could not remove a guard folder, will retry: ' + (error instanceof Error ? error.message : String(error)))
        keep.push(dir)
      }
    }
    if (keep.length !== model.trash.length) {
      model = { ...model, trash: keep }
      await save(model).catch(() => undefined)
    }
  }

  /** Saves the next model, then runs its actions. A create runs only when its record is saved; if saving fails
   *  the step is undone and its folder is queued for removal. */
  async function commit(prev: Model, next: Model, acts: Act[]): Promise<DuetResult> {
    const notes = acts.filter((a): a is Extract<Act, { k: 'note' }> => a.k === 'note')
    const code = notes.length ? notes[notes.length - 1].code : 'ignored'
    const creating = acts.find((a): a is Extract<Act, { k: 'create' }> => a.k === 'create')
    let recordFailed = false
    try {
      await save(next)
    } catch (error) {
      host.log('duet: could not save the channel record: ' + (error instanceof Error ? error.message : String(error)))
      if (creating) {
        prepared.delete(creating.nonce)
        model = { ...prev, preparing: null, trash: [...prev.trash, creating.dir] }
        await sweepTrash()
        publish()
        return result('recordFailed')
      }
      recordFailed = true
    }
    model = next
    for (const a of acts) execute(a)
    await sweepTrash()
    publish()
    const out = result(recordFailed ? 'recordFailed' : code)
    // A warning is logged too, so an open that a later step undoes (a reopen, say) still has its reason on record.
    if (!out.ok) host.log('duet: ' + out.message)
    return out
  }

  function dispatch(ev: Ev): Promise<DuetResult> {
    return enqueue(async () => {
      const prev = model
      const next = step(model, ev, Date.now())
      return commit(prev, next.model, next.acts)
    })
  }

  function execute(a: Act) {
    switch (a.k) {
      case 'note':
      case 'post':
      case 'remove':
        return
      case 'guard':
        pendingOpenList = writeGuardFor(a.nonce)
        return
      case 'create':
        startCreate(a.nonce, a.ws)
        return
      case 'close':
        startClose(a.id)
        return
      case 'list': {
        const answer = lookup(a.ws, a.id, a.nonce).then((hit) =>
          dispatch({ t: 'listed', target: a.target, key: a.key, purpose: a.purpose, found: hit.found, id: hit.id, stale: a.stale })
        )
        if (a.purpose === 'open') pendingOpenList = answer
        void answer
        return
      }
      case 'watch':
        void watchLoop(a.id, ++activeWatch)
        return
      case 'focus':
        void call('terminal.focus', { terminalId: a.id }).catch(() => undefined)
        return
      case 'reopen':
        void open(lastFirstMate)
        return
      case 'closeResidues':
        // Every residue is checked in the list first, as after a restart: a terminal closed by hand is released, not closed.
        for (const r of model.residues) {
          void lookup(r.ws, r.id ?? undefined, r.nonce).then((hit) =>
            dispatch({ t: 'listed', target: 'residue', key: r.nonce, purpose: 'residue', found: hit.found, id: hit.id ?? r.id ?? undefined })
          )
        }
        return
    }
  }

  /** Finds a terminal in a workspace: by id, or by the exact title `Duet <nonce>`. A truncated or failed list is unknown. */
  async function lookup(ws: string, id?: string, nonce?: string): Promise<{ found: 'yes' | 'no' | 'unknown'; id?: string }> {
    try {
      const answer = (await call('terminal.list', { workspaceId: ws })) as { terminals?: { id: string; title?: string }[]; truncated?: boolean }
      if (!Array.isArray(answer?.terminals) || answer.truncated !== false) return { found: 'unknown' }
      if (id !== undefined) return { found: answer.terminals.some((t) => t.id === id) ? 'yes' : 'no', id }
      const hits = answer.terminals.filter((t) => t.title === `Duet ${nonce}`)
      if (hits.length === 1) return { found: 'yes', id: hits[0].id }
      return { found: hits.length ? 'unknown' : 'no' }
    } catch {
      return { found: 'unknown' }
    }
  }

  /** Writes the guard folder, then starts the create. Resolves with the create's first answer, or with the failure. */
  async function writeGuardFor(nonce: string): Promise<DuetResult> {
    const p = prepared.get(nonce)
    createOutcome = null
    if (!p) return dispatch({ t: 'guardFail', nonce })
    try {
      const guard = host.writeGuard ? host.writeGuard(p.boss, p.orca) : writeGuardDir(p.boss, p.orca)
      p.command = channelCommand(p.sessionName, guard.settings)
      const reply = await dispatch({ t: 'guardOk', nonce, dir: guard.dir })
      return reply.message === 'opening' && createOutcome ? createOutcome : reply
    } catch (error) {
      prepared.delete(nonce)
      if (error instanceof DuetError && error.dir) {
        const dir = error.dir
        void enqueue(async () => {
          model = { ...model, trash: [...model.trash, dir] }
          await save(model).catch(() => undefined)
          await sweepTrash()
        })
      }
      return dispatch({ t: 'guardFail', nonce })
    }
  }

  /** The create's first outcome: its answer, or the timeout. A late answer is still applied, but the open has already returned. */
  function startCreate(nonce: string, ws: string) {
    const p = prepared.get(nonce)
    prepared.delete(nonce)
    const raw = Promise.resolve().then(() =>
      host.call('terminal.create', { workspaceId: ws, title: `Duet ${nonce}`, command: p?.command ?? '' })
    )
    createOutcome = new Promise<DuetResult>((resolve) => {
      raw.then(
        (answer) => {
          const id = (answer as { terminalId?: unknown } | null)?.terminalId
          resolve(dispatch({ t: 'createOk', nonce, id: typeof id === 'string' && id !== '' ? id : null }))
        },
        (error) => resolve(dispatch({ t: 'createFail', nonce, explicit: EXPLICIT_CREATE_FAILURE.has(codeOf(error)) }))
      )
      withTimeout(raw, callMs).catch((error) => {
        if (error instanceof CallTimeout) resolve(dispatch({ t: 'createTimeout', nonce }))
      })
    })
  }

  function startClose(id: string) {
    const raw = Promise.resolve().then(() => host.call('terminal.close', { terminalId: id })).then((answer) => {
      if ((answer as { closed?: unknown } | null)?.closed === true) return
      throw new Error('terminal.close did not confirm the close')
    })
    raw.then(
      () => void dispatch({ t: 'closeOk', id }),
      () => void dispatch({ t: 'closeFail', id })
    )
    withTimeout(raw, callMs).catch((error) => {
      if (error instanceof CallTimeout) void dispatch({ t: 'closeTimeout', id })
    })
  }

  /** Watches the channel's terminal until its state is final. Every step checks that this watch is still the
   *  newest, so a stale loop never changes the badge. */
  async function watchLoop(id: string, token: number) {
    let asked: DuetState | '' = ''
    for (let i = 0; i < WATCH_TRIES; i++) {
      await wait(WATCH_MS)
      if (token !== activeWatch || !isWatched(id)) return
      let lines: string[]
      try {
        ;({ lines } = (await call('terminal.read', { terminalId: id, maxLines: 200 })) as { lines: string[] })
      } catch {
        if (token !== activeWatch) return
        const hit = await lookup(model.rec?.ws ?? '', id)
        if (hit.found === 'no') await dispatch({ t: 'listed', target: 'main', key: id, purpose: 'refresh', found: 'no' })
        continue
      }
      if (token !== activeWatch || !isWatched(id)) return
      const next = readDuetState(lines)
      if (next !== badge) {
        badge = next
        publish()
      }
      if (DUET_ASKS.includes(next) && asked !== next) {
        asked = next
        await call('terminal.focus', { terminalId: id }).catch(() => undefined)
      }
      if (model.phase === 'confirming') await dispatch({ t: 'alive' })
      if (next === 'ready' || next === 'missing' || next === 'old') return
    }
  }

  function isWatched(id: string): boolean {
    return model.rec?.id === id && (model.phase === 'open' || model.phase === 'confirming')
  }

  /** Runs the load once: the saved model is read and the restart rules are applied. */
  function ready(): Promise<void> {
    if (!loaded) {
      loaded = enqueue(async () => {
        const raw = await host.storageGet(MODEL_KEY).catch(() => null)
        model = parseModel(raw)
        const next = restart(model, Date.now())
        await commit(model, next.model, next.acts)
      })
    }
    return loaded
  }

  /** Settings, workspace, boss and orca path, checked before an open starts. */
  async function precheck(): Promise<Prepared | DuetError> {
    try {
      const answer = (await call('settings.get').catch(() => null)) as { settings?: Record<string, unknown> } | null
      const cfg = answer?.settings ?? {}
      const target = await workspaceIdFor(String(cfg[DUET_SETTINGS.workspace] ?? ''))
      const configured = String(cfg[DUET_SETTINGS.bossBot] ?? '')
      let boss = ''
      if (configured.trim() !== '') {
        boss = validBoss(configured)
        if (!boss) throw new DuetError('badBoss')
      } else {
        boss = validBoss(lastFirstMate) || validBoss(await host.storageGet(MATE_KEY))
      }
      if (!boss) throw new DuetError('noBoss')
      const orca = host.orcaPath ? host.orcaPath() : resolveOrca()
      return { ws: target, boss, orca, sessionName: String(cfg[DUET_SETTINGS.sessionName] ?? ''), command: null }
    } catch (error) {
      if (error instanceof DuetError) return error
      host.log('duet: ' + (error instanceof Error ? error.message : String(error)))
      return new DuetError('openFailed')
    }
  }

  /** The workspace named exactly `name`. Required: an empty name is an error, never the focused workspace, so the
   *  channel cannot open inside a project the person did not choose. Names are compared as they are. */
  async function workspaceIdFor(name: string): Promise<string> {
    if (name.trim() === '') throw new DuetError('noWorkspace')
    const { workspaces } = (await call('workspace.list')) as { workspaces: { id: string; name: string }[] }
    const hits = workspaces.filter((w) => w.name === name)
    if (hits.length === 1) return hits[0].id
    throw new DuetError(hits.length ? 'workspaceAmbiguous' : 'workspaceMissing')
  }

  /** Opens the channel, or shows its terminal when it is already open. The boss bot is the setting, else
   *  `firstMate`, else the first mate remembered by the panel. */
  async function open(firstMate = ''): Promise<DuetResult> {
    const mine = intent
    await ready()
    if (firstMate) lastFirstMate = firstMate
    if (model.phase === 'off' && !model.preparing) {
      const pre = await precheck()
      if (pre instanceof DuetError) {
        host.log('duet: ' + pre.message)
        return result(pre.message)
      }
      if (intent !== mine) {
        host.log('duet: open cancelled by a close during its settings check')
        return result('openCancelled')
      }
      const nonce = randomBytes(4).toString('hex')
      prepared.set(nonce, pre)
      pendingOpenList = null
      const out = await dispatch({ t: 'open', nonce, ws: pre.ws })
      if (out.message !== 'guarding') prepared.delete(nonce)
      if (out.message === 'guarding' && pendingOpenList) return pendingOpenList
      return out
    }
    const stale = badge === 'missing' || badge === 'old'
    pendingOpenList = null
    const out = await dispatch({ t: 'open', nonce: '', ws: model.rec?.ws ?? '', stale })
    if ((out.message === 'checking' || out.message === 'guarding') && pendingOpenList) return pendingOpenList
    return out
  }

  /** Closes the channel's terminal. A close asked during an open is applied when that open's answer arrives. Dispatched
   *  at once when the model is loaded, so it queues ahead of any guard answer that is still on its way. */
  function close(): Promise<DuetResult> {
    intent++
    if (loaded) return dispatch({ t: 'close' })
    return ready().then(() => dispatch({ t: 'close' }))
  }

  /** The person confirms, in Orca, that the channel's terminal is closed. The list is read first: a terminal that
   *  is still listed is never confirmed. The folder is kept while a create answer may still come. */
  async function confirmClosed(): Promise<DuetResult> {
    await ready()
    const rec = model.rec
    if (!rec) return dispatch({ t: 'confirm', key: '', found: 'no' })
    const hit = await lookup(rec.ws, rec.id ?? undefined, rec.id ? undefined : rec.nonce)
    return dispatch({ t: 'confirm', key: keyOf(rec), found: hit.found })
  }

  /** The panel tells the worker which pinned bot is the first mate, so the command palette can use it. */
  function rememberFirstMate(name: string) {
    const boss = validBoss(name)
    if (boss) {
      lastFirstMate = boss
      void host.storageSet(MATE_KEY, boss)
    }
  }

  /** The confirm button and notice for the panel's current snapshot. */
  async function panelNow(): Promise<Omit<DuetPanel, 'state'>> {
    await ready()
    return panelFields()
  }

  /** Checks the channel's terminal once, so the badge and the list do not lie. */
  async function refresh(): Promise<DuetState> {
    await ready()
    const rec = model.rec
    if (rec?.id && ['open', 'confirming', 'closing', 'closeFailed'].includes(model.phase)) {
      const id = rec.id
      void lookup(rec.ws, id).then((hit) => dispatch({ t: 'listed', target: 'main', key: id, purpose: 'refresh', found: hit.found, id }))
    }
    return badge
  }

  return { open, close, refresh, confirmClosed, panelNow, state: () => badge, rememberFirstMate }
}
