// I/O tests: the CLI runner, the read-only group database, bot folders and pictures.
// Everything runs on temporary files and a fake `orca` executable. No real Orca data is read.
import { assert, test } from 'orca/testing'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import {
  sendItemLink,
  questionReaderFor,
  readQuestions,
  avatarKeyOf,
  readAvatarDataUrl,
  readGroupRowsFrom,
  runOrca,
  scanBotFolders,
  type ExecLike
} from './io'

const scratch = () => mkdtempSync(join(tmpdir(), 'captain-room-test-'))

/** A fake `execFile` that answers with the given stdout and error, and records the call. */
function fakeExec(stdout: string, error: unknown = null) {
  const calls: { file: string; args: string[] }[] = []
  const exec: ExecLike = (file, args, _options, callback) => {
    calls.push({ file, args })
    callback(error, stdout)
    return undefined
  }
  return { exec, calls }
}

// ---- orca CLI -----------------------------------------------------------------------------------
test('runOrca runs `orca <args> --json` and returns the envelope', async () => {
  const { exec, calls } = fakeExec('{"id":"1","ok":true,"result":{"bots":[]}}')
  const res = await runOrca(['bot', 'list'], 1000, exec)
  assert.equal(res.ok, true)
  assert.deepEqual(calls[0], { file: 'orca', args: ['bot', 'list', '--json'] })
})

test('a failed exit still returns the envelope reason, not a thrown error', async () => {
  const body = '{"id":"1","ok":false,"error":{"code":"invalid_argument","message":"needs --bot"}}'
  const { exec } = fakeExec(body, { code: 1 })
  const res = await runOrca(['bot', 'item', 'list'], 1000, exec)
  assert.equal(res.ok, false)
})

test('a missing orca executable is reported as orca_not_found', async () => {
  const { exec } = fakeExec('', { code: 'ENOENT' })
  const res = await runOrca(['bot', 'list'], 1000, exec)
  assert.equal(res.ok, false)
  assert.equal(res.code, 'orca_not_found')
})

test('a process killed by the timeout is reported as timeout', async () => {
  const { exec } = fakeExec('', { killed: true })
  const res = await runOrca(['worktree', 'ps'], 1000, exec)
  assert.equal(res.ok, false)
  assert.equal(res.code, 'timeout')
})

// ---- group database -----------------------------------------------------------------------------
function makeGroupDb(dir: string, rows: [string, string][]): string {
  const path = join(dir, 'orchestration.db')
  const db = new DatabaseSync(path)
  db.exec("create table dispatch_contexts (id text,assignee_orca_session_id text); insert into dispatch_contexts values ('demo','worker')")
  db.exec('create table bot_groups (id text primary key, record text)')
  for (const [id, record] of rows) {
    db.prepare('insert into bot_groups (id, record) values (?, ?)').run(id, record)
  }
  db.close()
  return path
}

test('reads bot_groups rows from a database file, read-only', async () => {
  const dir = scratch()
  const path = makeGroupDb(dir, [['g1', '{"name":"甲組"}']])
  const res = await readGroupRowsFrom(path)
  assert.equal(res.ok, true)
  if(res.ok)assert.equal(res.dispatches?.get('demo'),'worker')
  if (res.ok) assert.deepEqual(res.rows, [{ id: 'g1', record: '{"name":"甲組"}' }])
  rmSync(dir, { recursive: true, force: true })
})

test('a missing database is a reason, not an error', async () => {
  const res = await readGroupRowsFrom(join(scratch(), 'nope.db'))
  assert.equal(res.ok, false)
  if (!res.ok) assert.equal(res.reason.includes('找不到'), true)
})

test('a damaged database gives a reason with the error code, and never the file path', async () => {
  const dir = scratch()
  const path = join(dir, 'orchestration.db')
  writeFileSync(path, 'this is not a sqlite file at all, padding padding padding padding')
  const res = await readGroupRowsFrom(path)
  assert.equal(res.ok, false)
  if (!res.ok) {
    assert.equal(res.reason.length > 0, true)
    assert.equal(res.reason.includes(dir), false, 'the reason must not contain the local path')
  }
  rmSync(dir, { recursive: true, force: true })
})

test('a database locked by another writer waits for busy_timeout, then reports SQLITE_BUSY', async () => {
  const dir = scratch()
  const path = makeGroupDb(dir, [['g1', '{"name":"甲組"}']])
  const writer = new DatabaseSync(path)
  writer.exec('begin exclusive')
  const started = Date.now()
  const res = await readGroupRowsFrom(path)
  const waited = Date.now() - started
  writer.exec('rollback')
  writer.close()
  assert.equal(res.ok, false)
  if (!res.ok) assert.equal(res.reason.includes('SQLITE_BUSY') || res.reason.includes('ERR_'), true, res.reason)
  assert.equal(waited >= 1500, true, `waited ${waited} ms; busy_timeout is 2000 ms`)
  rmSync(dir, { recursive: true, force: true })
})

// ---- bot folders --------------------------------------------------------------------------------
test('scans bot folders, skipping one whose bot.json is unreadable', () => {
  const root = scratch()
  mkdirSync(join(root, 'bot-a'))
  writeFileSync(join(root, 'bot-a', 'bot.json'), JSON.stringify({ id: 'b1', name: 'Bot A', avatar: 'upload:x', avatarRevision: 3 }))
  mkdirSync(join(root, 'bot-broken'))
  writeFileSync(join(root, 'bot-broken', 'bot.json'), '{not json')
  const scan = scanBotFolders(root)
  assert.equal(scan.ok, true)
  if (scan.ok) {
    assert.equal(scan.folders.length, 1)
    assert.equal(scan.folders[0].id, 'b1')
    assert.equal(scan.folders[0].name, 'Bot A')
  }
  rmSync(root, { recursive: true, force: true })
})

test('a bots root that cannot be listed is a reason, not a thrown error', () => {
  const file = join(scratch(), 'not-a-folder')
  writeFileSync(file, 'x')
  const scan = scanBotFolders(file)
  assert.equal(scan.ok, false)
})

test('a missing bots root is an empty list, not an error', () => {
  const scan = scanBotFolders(join(scratch(), 'missing'))
  assert.deepEqual(scan, { ok: true, folders: [] })
})

// ---- pictures -----------------------------------------------------------------------------------
test('an uploaded picture reads as a data URL; a mascot is reported as a mascot', () => {
  const dir = scratch()
  writeFileSync(join(dir, 'avatar.png'), new Uint8Array([137, 80, 78, 71]))
  const upload = { id: 'b1', dir, avatar: 'upload:x', avatarRevision: '2' }
  const read = readAvatarDataUrl(upload)
  assert.equal(read.ok, true)
  if (read.ok) assert.equal(read.dataUrl.startsWith('data:image/png;base64,'), true)
  assert.equal(avatarKeyOf(upload), JSON.stringify(['b1', 'upload:x', '2']))

  const mascot = { id: 'b2', dir, avatar: 'mascot:cat', avatarRevision: '' }
  assert.deepEqual(readAvatarDataUrl(mascot), { ok: false, reason: 'mascot' })
  assert.equal(avatarKeyOf(mascot), null)
  rmSync(dir, { recursive: true, force: true })
})

test('an uploaded picture with no file is missing, not an error', () => {
  const dir = scratch()
  assert.deepEqual(readAvatarDataUrl({ id: 'b3', dir, avatar: 'upload:x', avatarRevision: '1' }), {
    ok: false,
    reason: 'missing'
  })
  rmSync(dir, { recursive: true, force: true })
})

test('即時待答只讀未結案項目，欄位改變時退回 CLI', async () => {
  const dir = scratch()
  const path = join(dir, 'items.sqlite')
  const db = new DatabaseSync(path)
  try {
    // Orca 1.4.322 的欄位與約束，內容全部為測試資料。
    db.exec(`
CREATE TABLE "items" (
    uid TEXT PRIMARY KEY,
    number INTEGER NOT NULL UNIQUE,
    owner_bot_id TEXT NOT NULL,
    chat_id TEXT NOT NULL,
    source TEXT NOT NULL,
    made_by TEXT,
    title TEXT NOT NULL,
    description TEXT,
    done_means TEXT,
    status TEXT NOT NULL
      CHECK(status IN ('planned','working','waiting','needs_you','done','canceled')),
    question_event INTEGER,
    close_note TEXT,
    version INTEGER NOT NULL,
    last_event_id INTEGER NOT NULL,
    last_activity_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    closed_at INTEGER,
    others_last_event_id INTEGER NOT NULL DEFAULT 0,
    snoozed_until INTEGER,
    wait_event INTEGER,
    assignee_kind TEXT,
    reassign_event INTEGER,
    acts_for_accounts TEXT
  );
CREATE TABLE "item_links" (
    item_uid TEXT NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('dispatch','pr','url','file','automation')),
    ref TEXT NOT NULL,
    added_event INTEGER NOT NULL,
    PRIMARY KEY (item_uid, kind, ref)
  );
    INSERT INTO items(uid, number, owner_bot_id, chat_id, source, title, status,
      question_event, version, last_event_id, last_activity_at, created_at, updated_at)
    VALUES ('i',1,'b','c','demo','問題','needs_you',1,1,1,123,100,123);
    `)
    assert.deepEqual(await readQuestions(path), [
      { uid: 'i', number: 1, owner: 'b', chat: 'c', title: '問題', updatedAt: 123, status: 'needs_you' }
    ])
    db.exec("UPDATE items SET title=''")
    assert.equal((await readQuestions(path))?.[0].title, '（無內容）')
    db.exec("INSERT INTO item_links VALUES ('i','dispatch','d',1)")
    db.exec("UPDATE items SET status='working'")
    assert.deepEqual((await readQuestions(path))?.[0].dispatchIds, ['d'])
    assert.equal((await readQuestions(path))?.[0].status, 'working')
    db.exec("UPDATE items SET closed_at=124")
    assert.deepEqual(await readQuestions(path), [])
    db.exec("UPDATE items SET status='done'")
    assert.deepEqual(await readQuestions(path), [])
    db.exec(`UPDATE items SET closed_at=${Date.now()}`)
    assert.deepEqual((await readQuestions(path))?.[0].dispatchIds, ['d'])
    db.exec("DELETE FROM item_links")
    assert.equal((await readQuestions(path))?.[0].status, 'done')
    db.exec("UPDATE items SET closed_at=NULL,status='waiting'")
    assert.deepEqual(await readQuestions(path), [])
    db.exec('DROP TABLE items')
    assert.equal(await readQuestions(path), null)
  } finally {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('不支援的平台不提供資料庫讀取器，Windows 讀取失敗仍可辨識', () => {
  assert.equal(questionReaderFor('darwin'), undefined)
  assert.equal(questionReaderFor('linux'), undefined)
  assert.equal(questionReaderFor('win32'), readQuestions)
})

test('項目連結透過隱藏視窗送出，逾時保留送出狀態', async () => {
  const calls: { args: string[]; timeout: number; hidden: boolean; uri?: string }[] = []
  const url = 'orca://bot/demo?botItem=12'
  for (const link of [url, url + '&x', url.replace('demo', 'bad/id'), url.replace('12', '01')]) {
    const sent = await sendItemLink(link, 'win32', (_, args, options, done) => {
      calls.push({ args, timeout: options.timeout, hidden: options.windowsHide, uri: options.env?.CAPTAIN_ITEM_URI })
      done({ killed: true }, '')
    }, 'demo')
    assert.equal(sent, link === url ? 'timeout' : false)
  }
  assert.equal(calls.length, 1)
  assert.equal(calls[0].timeout, 2500)
  assert.equal(calls[0].hidden, true)
  assert.equal(calls[0].uri, url)
  assert.ok(!calls[0].args.join(' ').includes(url))
})
