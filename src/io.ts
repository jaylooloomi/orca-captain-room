// Worker-side I/O: the `orca` CLI (capped), the read-only group database, and bot pictures.
// Nothing here writes to Orca's data. No network. Every failure comes back as a value with a
// reason; nothing is swallowed silently.
import { execFile as realExecFile } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parseEnvelope, type Envelope } from './parse'

// ---- orca CLI -----------------------------------------------------------------------------------
// Every call starts a process. Cap how many run at once so the panel never floods a busy PC.
const MAX_CONCURRENT = 2
let running = 0
const waiting: (() => void)[] = []

function acquire(): Promise<void> {
  if (running < MAX_CONCURRENT) {
    running++
    return Promise.resolve()
  }
  return new Promise((resolve) => waiting.push(() => resolve()))
}

function release(): void {
  const next = waiting.shift()
  if (next) next()
  else running--
}

/** The part of `execFile` that `runOrca` uses. Tests pass a fake; the worker uses the real one. */
export type ExecLike = (
  file: string,
  args: string[],
  options: { env?: Record<string, string | undefined>; signal?: AbortSignal; windowsHide: boolean; timeout: number; maxBuffer: number },
  callback: (error: unknown, stdout: string | { toString(): string }) => void
) => unknown

/** Runs `orca <args> --json` and returns its JSON envelope. Never throws. */
export async function runOrca(
  args: string[],
  timeoutMs = 20000,
  exec: ExecLike = realExecFile as ExecLike,
  signal?: AbortSignal
): Promise<Envelope> {
  await acquire()
  try {
    if (signal?.aborted) return { ok: false, code: 'cancelled', message: '' }
    return await new Promise<Envelope>((resolve) => {
      exec(
        'orca',
        [...args, '--json'],
        { ...(signal ? { signal } : {}), windowsHide: true, timeout: timeoutMs, maxBuffer: 32 * 1024 * 1024 },
        (error, stdout) => {
          // A non-zero exit still prints the JSON envelope with the reason.
          const parsed = parseEnvelope(String(stdout ?? ''))
          if (parsed.ok) return resolve(parsed)
          const code = (error as { code?: string } | null)?.code
          if (code === 'ENOENT') return resolve({ ok: false, code: 'orca_not_found', message: 'cliMissing' })
          if ((error as { killed?: boolean } | null)?.killed) {
            return resolve({ ok: false, code: 'timeout', message: 'cliTimeout' })
          }
          resolve(parsed)
        }
      )
    })
  } finally {
    release()
  }
}

// ---- group database (read-only) -----------------------------------------------------------------
interface SqliteStatement {
  all(...params: unknown[]): { id: string; record: string }[]
}
interface SqliteDatabase {
  prepare(sql: string): SqliteStatement
  exec(sql: string): unknown
  close(): void
}

export type GroupRead =
  | {
      ok: true
      dispatches?: Map<string, string>
      rows: { id: string; record: string }[]
      driver: 'bun:sqlite' | 'node:sqlite'
    }
  | { ok: false; reason: string }

/** How long a read waits for Orca's own writer before giving up. */
export const BUSY_TIMEOUT_MS = 2000

/** Opens the database read-only with whichever SQLite the worker runtime has. */
async function openReadOnly(dbPath: string): Promise<{ db: SqliteDatabase; driver: 'bun:sqlite' | 'node:sqlite' }> {
  if ('bun' in process.versions) {
    // Bun's documented option is `readonly: true`; its node:sqlite support is not confirmed.
    const bunName = 'bun:sqlite'
    const bun = (await import(bunName)) as {
      Database: new (path: string, options: { readonly: boolean }) => SqliteDatabase
    }
    return { db: new bun.Database(dbPath, { readonly: true }), driver: 'bun:sqlite' }
  }
  const nodeName = 'node:sqlite'
  const node = (await import(nodeName)) as {
    DatabaseSync: new (path: string, options: { readOnly: boolean }) => SqliteDatabase
  }
  return { db: new node.DatabaseSync(dbPath, { readOnly: true }), driver: 'node:sqlite' }
}

/** Where Orca keeps its database on Windows, or a reason it cannot be found. */
export function orchestrationDbPath(): { ok: true; path: string } | { ok: false; reason: string } {
  const appData = process.env.APPDATA
  if (process.platform !== 'win32' || !appData) {
    return { ok: false, reason: 'windowsOnly' }
  }
  return { ok: true, path: join(appData, 'orca', 'orchestration.db') }
}

/**
 * Reads `bot_groups` from an Orca database file, read-only. The file is never copied, written or
 * locked by this code. A failure returns a reason that includes the error code (never the path),
 * so the panel can show it and fall back to the last good list.
 */
export async function readGroupRowsFrom(dbPath: string): Promise<GroupRead> {
  if (!existsSync(dbPath)) return { ok: false, reason: 'groupsNotFound' }
  let opened: { db: SqliteDatabase; driver: 'bun:sqlite' | 'node:sqlite' } | null = null
  try {
    opened = await openReadOnly(dbPath)
    opened.db.exec(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`)
    // Plain objects: the SQLite drivers return null-prototype rows.
    const rows = opened.db
      .prepare('select id, record from bot_groups')
      .all()
      .map((r) => ({ id: r.id, record: r.record }))
    // Identity only. Older databases may not have this table.
    const dispatches = new Map<string, string>()
    try {
      for (const r of opened.db
        .prepare(
          'SELECT id, assignee_orca_session_id AS record FROM dispatch_contexts WHERE assignee_orca_session_id IS NOT NULL'
        )
        .all())
        if (r.id && r.record) dispatches.set(r.id, r.record)
    } catch {
      /* Without an exact match leave the rows separate. */
    }
    return { ok: true, rows, dispatches, driver: opened.driver }
  } catch (error) {
    const code = errorCode(error)
    return { ok: false, reason: 'groupsBusy:' + code }
  } finally {
    opened?.db.close()
  }
}

export async function readGroupRows(): Promise<GroupRead> {
  const located = orchestrationDbPath()
  if (!located.ok) return { ok: false, reason: located.reason }
  return readGroupRowsFrom(located.path)
}

function errorCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code
  if (typeof code === 'string' && code) return code
  return error instanceof Error ? error.name : 'unknown error'
}

// ---- bot folders and pictures -------------------------------------------------------------------
export interface BotFolder {
  name?: string
  id: string
  dir: string
  avatar: string
  avatarRevision: string
}

export type FolderScan = { ok: true; folders: BotFolder[]; unreadable?: string[] } | { ok: false; reason: string }

const MAX_BOT_JSON = 64 * 1024
/** Orca accepts pictures up to 2 MB; this is the same ceiling. */
const MAX_AVATAR_BYTES = 2 * 1024 * 1024
/**
 * A plugin request answer may be 1 MiB of JSON. A base64 data URL is about 4/3 of the file, so
 * a picture above this many characters cannot be sent and is left out (a notice says so).
 */
export const MAX_AVATAR_DATA_URL_CHARS = 1024 * 1024 - 4096

export function botsRoot(): string {
  return join(homedir(), '.orca', 'bots')
}

/**
 * Scans each folder under the bots root for its bot.json; reads only the fields the panel needs.
 * A failure to list the root is returned as a reason, not thrown. A single unreadable bot.json
 * skips that bot only.
 */
export function scanBotFolders(root: string = botsRoot()): FolderScan {
  if (!existsSync(root)) return { ok: true, folders: [] }
  let entries: { name: string; isDirectory(): boolean }[]
  try {
    entries = readdirSync(root, { withFileTypes: true })
  } catch (error) {
    return { ok: false, reason: 'botFolder:' + errorCode(error) }
  }
  const folders: BotFolder[] = []
  const unreadable: string[] = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const dir = join(root, entry.name)
    const file = join(dir, 'bot.json')
    try {
      if (statSync(file).size > MAX_BOT_JSON) {
        unreadable.push(dir)
        continue
      }
      const data = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
      if (typeof data.id !== 'string') {
        unreadable.push(dir)
        continue
      }
      folders.push({
        id: data.id,
        ...(typeof data.name === 'string' && data.name ? { name: data.name } : {}),
        dir,
        avatar: typeof data.avatar === 'string' ? data.avatar : '',
        avatarRevision: String(data.avatarRevision ?? '')
      })
    } catch {
      unreadable.push(dir)
    }
  }
  return { ok: true, folders, ...(unreadable.length ? { unreadable } : {}) }
}

/** Identity of an uploaded picture including its revision; null for a mascot or no picture. */
export function avatarKeyOf(folder: BotFolder): string | null {
  if (!folder.avatar.startsWith('upload:')) return null
  return JSON.stringify([folder.id, folder.avatar, folder.avatarRevision])
}

export type AvatarRead =
  { ok: true; dataUrl: string } | { ok: false; reason: 'mascot' | 'missing' | 'too-large' | 'unavailable' }

/**
 * Reads an uploaded picture (`upload:` with `avatar.png`) as a data URL. Mascot pictures need
 * Orca's built-in art, which no API exposes (see docs/prototype-findings.md), so they return
 * `mascot`.
 */
export function readAvatarDataUrl(folder: BotFolder): AvatarRead {
  if (!folder.avatar.startsWith('upload:')) return { ok: false, reason: 'mascot' }
  const file = join(folder.dir, 'avatar.png')
  try {
    if (!existsSync(file)) return { ok: false, reason: 'missing' }
    if (statSync(file).size > MAX_AVATAR_BYTES) return { ok: false, reason: 'too-large' }
    const dataUrl = `data:image/png;base64,${readFileSync(file).toString('base64')}`
    if (dataUrl.length > MAX_AVATAR_DATA_URL_CHARS) return { ok: false, reason: 'too-large' }
    return { ok: true, dataUrl }
  } catch {
    return { ok: false, reason: 'unavailable' }
  }
}

// 固定指令只讀環境變數，連結從不插入程式碼。由 Windows 檢查通訊協定關聯。
export async function sendItemLink(
  url: string,
  platform = process.platform,
  exec: ExecLike = realExecFile as ExecLike,
  systemRoot = process.env.SystemRoot
) {
  if (platform !== 'win32' || !/^orca:\/\/bot\/[A-Za-z0-9_-]{1,128}\?botItem=[1-9][0-9]{0,9}$/.test(url)) return false
  if (!systemRoot) return false
  const file = join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const command = "try { Start-Process -FilePath $env:CAPTAIN_ITEM_URI -ErrorAction Stop } catch { exit 1 }"
  const options = { windowsHide: true, timeout: 2500, maxBuffer: 4096, env: { ...process.env, CAPTAIN_ITEM_URI: url } }
  return new Promise<boolean | 'timeout'>(resolve => {
    exec(file, ['-NoProfile', '-NonInteractive', '-Command', command], options, error => {
      resolve((error as { killed?: boolean } | null)?.killed ? 'timeout' : !error)
    })
  }).catch(() => false)
}

export type QuestionRow = {
  number?: number
  status: 'needs_you' | 'working' | 'in_progress' | 'done'
  uid: string
  owner: string
  chat: string
  title: string
  updatedAt: number
  dispatchIds?: string[]
}

export function questionReaderFor(platform: string) {
  return platform === 'win32' ? readQuestions : undefined
}

export async function readQuestions(path?: string): Promise<QuestionRow[] | null> {
  if (!path) {
    if (process.platform !== 'win32' || !process.env.APPDATA) return null
    path = join(process.env.APPDATA, 'orca', 'bot-items.sqlite')
  }
  try {
    const { db } = await openReadOnly(path)
    try {
      db.exec(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`)
      const cutoff = Date.now() - 86400000
      const select = `SELECT uid, number, owner_bot_id AS owner, chat_id AS chat, title,
        updated_at AS updatedAt, status FROM items`
      // Closed items only provide labels for dispatched agents. No standalone completions.
      let rows: unknown[]
      try {
        rows = db.prepare(`${select} WHERE (closed_at IS NULL AND status <> 'done')
          OR (status = 'done' AND COALESCE(closed_at, updated_at) > ? AND EXISTS (
            SELECT 1 FROM item_links WHERE item_uid = items.uid AND kind = 'dispatch'
          ))`).all(cutoff)
      } catch {
        rows = db.prepare(`${select} WHERE closed_at IS NULL AND status <> 'done'`).all()
      }
      const refs = new Map<string, string[]>()
      try {
        for (const { id, record } of db.prepare(
          `SELECT item_uid AS id, ref AS record FROM item_links
           JOIN items ON uid = item_uid WHERE (closed_at IS NULL OR (items.status = 'done' AND closed_at > ?)) AND kind = 'dispatch'`
        ).all(cutoff)) {
          if (typeof id !== 'string' || typeof record !== 'string' || !record) continue
          if (!refs.has(id)) refs.set(id, [])
          refs.get(id)!.push(record)
        }
      } catch {
        // 舊版沒有連結欄位時只使用 CLI 已確認的派工對應。
      }
      const result: QuestionRow[] = []
      for (const raw of rows) {
        const { uid, number, owner, chat, title, updatedAt, status } = raw as unknown as Record<string, unknown>
        if (typeof status !== 'string' || !['planned', 'waiting', 'working', 'in_progress', 'needs_you', 'done'].includes(status))
          return null
        if (status !== 'needs_you' && status !== 'working' && status !== 'in_progress' && status !== 'done') continue
        if (
          typeof uid !== 'string' ||
          !uid ||
          typeof owner !== 'string' ||
          !owner ||
          typeof chat !== 'string' ||
          !chat ||
          typeof title !== 'string' ||
          typeof updatedAt !== 'number' ||
          !Number.isSafeInteger(updatedAt)
        )
          return null
        const dispatchIds = refs.get(uid)
        result.push({ status, uid, ...(typeof number === 'number' ? { number } : {}), owner, chat, title: title.trim(), updatedAt, ...(dispatchIds ? { dispatchIds } : {}) })
      }
      return result
    } finally {
      db.close()
    }
  } catch {
    return null
  }
}
