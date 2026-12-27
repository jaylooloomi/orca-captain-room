// Worker-side I/O: the `orca` CLI (capped), the read-only group database, and bot avatars.
// Nothing here writes to Orca's data. No network.
import { execFile } from 'node:child_process'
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

/** Runs `orca <args>` and returns its JSON envelope. Never throws: a failure is an envelope. */
export async function runOrca(args: string[], timeoutMs = 20000): Promise<Envelope> {
  await acquire()
  try {
    return await new Promise<Envelope>((resolve) => {
      execFile(
        'orca',
        [...args, '--json'],
        { windowsHide: true, timeout: timeoutMs, maxBuffer: 32 * 1024 * 1024 },
        (error, stdout) => {
          // A non-zero exit still prints the JSON envelope with the reason.
          const parsed = parseEnvelope(String(stdout ?? ''))
          if (parsed.ok) return resolve(parsed)
          const code = (error as { code?: string } | null)?.code
          if (code === 'ENOENT') return resolve({ ok: false, code: 'orca_not_found', message: '找不到 orca 指令' })
          if ((error as { killed?: boolean } | null)?.killed) {
            return resolve({ ok: false, code: 'timeout', message: 'orca 指令逾時' })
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
  all(): { id: string; record: string }[]
}
interface SqliteDatabase {
  prepare(sql: string): SqliteStatement
  close(): void
}
type SqliteConstructor = new (path: string, options: { readOnly: boolean }) => SqliteDatabase

export type GroupRead =
  | { ok: true; rows: { id: string; record: string }[] }
  | { ok: false; reason: string }

/**
 * Reads `bot_groups` from Orca's own database, read-only. The database is opened with
 * `readOnly: true`; the file is never copied, written or locked by this code. Failures return a
 * reason, never a thrown error, so the panel can fall back to the last good list.
 */
export async function readGroupRows(): Promise<GroupRead> {
  const appData = process.env.APPDATA
  if (process.platform !== 'win32' || !appData) {
    return { ok: false, reason: '目前只支援 Windows 上的群組讀取' }
  }
  const dbPath = join(appData, 'orca', 'orchestration.db')
  if (!existsSync(dbPath)) return { ok: false, reason: '找不到 Orca 的群組資料' }
  try {
    // A variable specifier keeps the type checker away from node:sqlite (experimental here).
    const sqliteModule = 'node:sqlite'
    const sqlite = (await import(sqliteModule)) as { DatabaseSync: SqliteConstructor }
    const db = new sqlite.DatabaseSync(dbPath, { readOnly: true })
    try {
      const rows = db.prepare('select id, record from bot_groups').all()
      return { ok: true, rows }
    } finally {
      db.close()
    }
  } catch {
    return { ok: false, reason: '群組資料暫時讀不到（Orca 可能正在使用）' }
  }
}

// ---- bot folders and avatars --------------------------------------------------------------------
export interface BotFolder {
  id: string
  dir: string
  avatar: string
  avatarRevision: string
}

const MAX_BOT_JSON = 64 * 1024
const MAX_AVATAR = 256 * 1024

// Scans each folder under ~/.orca/bots for its bot.json; reads only the fields the panel needs.
export function scanBotFolders(): BotFolder[] {
  const root = join(homedir(), '.orca', 'bots')
  if (!existsSync(root)) return []
  const folders: BotFolder[] = []
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const dir = join(root, entry.name)
    const file = join(dir, 'bot.json')
    try {
      if (statSync(file).size > MAX_BOT_JSON) continue
      const data = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
      if (typeof data.id !== 'string') continue
      folders.push({
        id: data.id,
        dir,
        avatar: typeof data.avatar === 'string' ? data.avatar : '',
        avatarRevision: String(data.avatarRevision ?? '')
      })
    } catch {
      // A bot folder without a readable bot.json is skipped.
    }
  }
  return folders
}

/**
 * Reads an uploaded avatar (`upload:` with `avatar.png`) as a data URL. Mascot avatars
 * (`mascot:<id>`) need Orca's built-in art, which no API exposes, so they return null.
 */
export function readAvatarDataUrl(folder: BotFolder): string | null {
  if (!folder.avatar.startsWith('upload:')) return null
  const file = join(folder.dir, 'avatar.png')
  try {
    if (!existsSync(file) || statSync(file).size > MAX_AVATAR) return null
    return `data:image/png;base64,${readFileSync(file).toString('base64')}`
  } catch {
    return null
  }
}
