// Worker-side I/O: the `orca` CLI (capped), the read-only group database, and bot pictures.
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

/** Runs `orca <args> --json` and returns its JSON envelope. Never throws. */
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

export type GroupRead =
  | { ok: true; rows: { id: string; record: string }[]; driver: 'bun:sqlite' | 'node:sqlite' }
  | { ok: false; reason: string }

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

/**
 * Reads `bot_groups` from Orca's own database, read-only. The file is never copied, written or
 * locked by this code. Failures return a reason, never a thrown error, so the panel can fall back
 * to the last good list.
 */
export async function readGroupRows(): Promise<GroupRead> {
  const appData = process.env.APPDATA
  if (process.platform !== 'win32' || !appData) {
    return { ok: false, reason: '目前只支援 Windows 上的群組讀取' }
  }
  const dbPath = join(appData, 'orca', 'orchestration.db')
  if (!existsSync(dbPath)) return { ok: false, reason: '找不到 Orca 的群組資料' }
  try {
    const { db, driver } = await openReadOnly(dbPath)
    try {
      return { ok: true, rows: db.prepare('select id, record from bot_groups').all(), driver }
    } finally {
      db.close()
    }
  } catch {
    return { ok: false, reason: '群組資料暫時讀不到（Orca 可能正在使用，或此執行環境沒有 SQLite）' }
  }
}

// ---- bot folders and pictures -------------------------------------------------------------------
export interface BotFolder {
  id: string
  dir: string
  avatar: string
  avatarRevision: string
}

const MAX_BOT_JSON = 64 * 1024
/** Orca accepts pictures up to 2 MB; this is the same ceiling. */
const MAX_AVATAR_BYTES = 2 * 1024 * 1024
/**
 * A plugin request answer may be 1 MiB of JSON. A base64 data URL is about 4/3 of the file, so
 * a picture above this many characters cannot be sent and is left out (a notice says so).
 */
export const MAX_AVATAR_DATA_URL_CHARS = 1024 * 1024 - 4096

/** Scans each folder under ~/.orca/bots for its bot.json; reads only the fields the panel needs. */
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

/** `<botId>:<avatarRevision>` for an uploaded picture; null for a mascot or no picture. */
export function avatarKeyOf(folder: BotFolder): string | null {
  if (!folder.avatar.startsWith('upload:')) return null
  return `${folder.id}:${folder.avatarRevision}`
}

export type AvatarRead =
  | { ok: true; dataUrl: string }
  | { ok: false; reason: 'mascot' | 'missing' | 'too-large' }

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
    return { ok: false, reason: 'missing' }
  }
}
