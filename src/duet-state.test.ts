import { assert, test } from 'orca/testing'
import { initialModel, keyOf, restart, step, type Ev, type Model, type Phase, type Residue, RESIDUE_TTL_MS } from './duet-state'

// Every cell of DUET-STATES.md has one test below. Labels use the table's codes: S1 off, S2 opening, S3 open,
// S4 confirming, S5 unknown, S6 closing, S7 closeFailed; E1 open, E2 close, E3 confirm and so on.
// An impossible cell sends the event and checks that nothing changed and no call was made.

const NONCE = 'aaaaaaaa'
const OTHER = 'bbbbbbbb'
const DIR = 'D1'
const RESIDUE_DIR = 'D2'
const NOW = 5_000_000

const rec = (over: Partial<Model['rec'] & object> = {}) => ({ nonce: NONCE, dir: DIR, ws: 'w1', id: null, outstanding: true, closeWanted: false, ...over })

function model(phase: Phase, over: Partial<Model> & { rec?: ReturnType<typeof rec> | null } = {}): Model {
  return { ...initialModel(), phase, ...over } as Model
}

function residue(over: Partial<Residue> = {}): Residue {
  return { nonce: 'cccccccc', dir: RESIDUE_DIR, ws: 'w1', id: null, outstanding: true, since: NOW, closeFailed: false, closedId: null, ...over }
}

interface Want {
  phase?: Phase
  /** The last note of the step. */
  note?: string
  /** The non-note, non-post action kinds, in order. */
  kinds?: string[]
  /** The folder is queued for removal. */
  removed?: boolean
  /** The channel record is cleared (null) or still held. */
  recNull?: boolean
  residues?: number
  openWanted?: boolean
}

function check(label: string, before: Model, ev: Ev, want: Want) {
  test(label, () => {
    const r = step(before, ev, NOW)
    const notes = r.acts.filter((a) => a.k === 'note')
    const last = notes.length ? (notes[notes.length - 1] as { code: string }).code : undefined
    const kinds = r.acts.filter((x) => x.k !== 'note' && x.k !== 'post' && x.k !== 'remove').map((x) => x.k)
    if (want.phase !== undefined) assert.equal(r.model.phase, want.phase)
    if (want.note !== undefined) assert.equal(last, want.note)
    if (want.kinds !== undefined) assert.deepEqual(kinds, want.kinds)
    if (want.removed !== undefined) assert.equal(r.acts.some((a) => a.k === 'remove'), want.removed)
    if (want.recNull !== undefined) assert.equal(r.model.rec === null, want.recNull)
    if (want.residues !== undefined) assert.equal(r.model.residues.length, want.residues)
    if (want.openWanted !== undefined) assert.equal(r.model.openWanted, want.openWanted)
  })
}

/** An impossible cell: the event arrives, and nothing changes and no call is made. */
function impossible(label: string, before: Model, ev: Ev) {
  test(label, () => {
    const r = step(before, ev, NOW)
    assert.deepEqual(r.model, before)
    assert.deepEqual(r.acts.filter((a) => a.k !== 'note'), [])
    assert.equal(r.acts.some((a) => a.k === 'note' && a.code === 'ignored'), true)
  })
}

const openE: Ev = { t: 'open', nonce: OTHER, ws: 'w1' }
const closeE: Ev = { t: 'close' }
const confirmNo: Ev = { t: 'confirm', key: NONCE, found: 'no' }
const confirmYes: Ev = { t: 'confirm', key: NONCE, found: 'yes' }
/** The id-keyed confirms, for S4 and S7 (their key is the terminal id). */
const confirmNoId: Ev = { t: 'confirm', key: 't1', found: 'no' }
const confirmYesId: Ev = { t: 'confirm', key: 't1', found: 'yes' }

// ---- S1 off (no channel record) ----
check('S1-E1 按開：先寫防護資料夾（guard），還沒有建立', model('off'), openE, { phase: 'off', kinds: ['guard'], note: 'guarding' })
check('S1-E2 按關（沒有殘留）：沒有東西要關', model('off'), closeE, { phase: 'off', note: 'nothingToClose', kinds: [] })
check('S1-E2 按關（有殘留）：只處理殘留，不動新通道', model('off', { residues: [residue({ id: 't9', outstanding: false })] }), closeE, { phase: 'off', note: 'closed', kinds: ['closeResidues'] })
check('S1-E3 確認：沒有要確認的項目', model('off'), confirmNo, { phase: 'off', note: 'nothingToConfirm' })
check('S1-guardOk：防護資料夾寫好後才建立（create）', model('off', { preparing: { nonce: OTHER, ws: 'w1' } }), { t: 'guardOk', nonce: OTHER, dir: DIR }, { phase: 'opening', kinds: ['create'], recNull: false })
check('S1-guardFail：資料夾寫不出來，什麼都不建立', model('off', { preparing: { nonce: OTHER, ws: 'w1' } }), { t: 'guardFail', nonce: OTHER }, { phase: 'off', note: 'openFailed', kinds: [] })
impossible('S1-E4 create 成功（沒有等待中的建立）', model('off'), { t: 'createOk', nonce: NONCE, id: 't1' })
impossible('S1-E5 create 明確失敗（沒有等待中的建立）', model('off'), { t: 'createFail', nonce: NONCE, explicit: true })
impossible('S1-E6 create 逾時（沒有等待中的建立）', model('off'), { t: 'createTimeout', nonce: NONCE })
impossible('S1-E7 create 取消（沒有等待中的建立）', model('off'), { t: 'createFail', nonce: NONCE, explicit: false })
impossible('S1-E8 create 其他未知錯誤（沒有等待中的建立）', model('off'), { t: 'createFail', nonce: NONCE, explicit: false })
impossible('S1-E9 晚成功有 id（沒有殘留）', model('off'), { t: 'createOk', nonce: NONCE, id: 't1' })
impossible('S1-E10 晚成功無 id（沒有殘留）', model('off'), { t: 'createOk', nonce: NONCE, id: null })
impossible('S1-E11 晚失敗明確（沒有殘留）', model('off'), { t: 'createFail', nonce: NONCE, explicit: true })
impossible('S1-E12 晚失敗未知（沒有殘留）', model('off'), { t: 'createFail', nonce: NONCE, explicit: false })
impossible('S1-E13 close 成功（沒有 close 在跑）', model('off'), { t: 'closeOk', id: 't1' })
impossible('S1-E14 close 失敗（沒有 close 在跑）', model('off'), { t: 'closeFail', id: 't1' })
impossible('S1-E15 close 逾時（沒有 close 在跑）', model('off'), { t: 'closeTimeout', id: 't1' })
impossible('S1-E16 清單找到（沒有通道可比對）', model('off'), { t: 'listed', target: 'main', key: 't1', found: 'yes', purpose: 'open' })
impossible('S1-E17 清單沒有（沒有通道可比對）', model('off'), { t: 'listed', target: 'main', key: 't1', found: 'no', purpose: 'refresh' })
impossible('S1-E18 清單讀不到（沒有通道可比對）', model('off'), { t: 'listed', target: 'main', key: 't1', found: 'unknown', purpose: 'refresh' })
impossible('S1-E20 讀取確認存在（沒有 watch）', model('off'), { t: 'alive' })

// ---- S2 opening (create in flight, no id) ----
const opening = () => model('opening', { rec: rec() })
check('S2-E1 按開：不開第二個，並取消前面的關閉要求（最後一次是開）', model('opening', { rec: rec({ closeWanted: true }) }), openE, { phase: 'opening', note: 'opening', kinds: [] })
check('S2-E1 按開：closeWanted 清成 false', model('opening', { rec: rec({ closeWanted: true }) }), openE, { phase: 'opening', recNull: false })
check('S2-E2 按關：記住要關，建立完成後再關', opening(), closeE, { phase: 'opening', note: 'openingWillClose', kinds: [] })
check('S2-E3 確認：建立中不能確認', opening(), confirmNo, { phase: 'opening', note: 'ignored', kinds: [], removed: false })
check('S2-E4 create 成功有 id（沒有關閉要求）：開始監看', opening(), { t: 'createOk', nonce: NONCE, id: 't1' }, { phase: 'open', note: 'starting', kinds: ['watch'] })
check('S2-E4 create 成功有 id（已要求關閉）：直接關掉', model('opening', { rec: rec({ closeWanted: true }) }), { t: 'createOk', nonce: NONCE, id: 't1' }, { phase: 'closing', note: 'closing', kinds: ['close'] })
check('S2-E4b create 成功但沒有 id：不能監看，狀態待確認', opening(), { t: 'createOk', nonce: NONCE, id: null }, { phase: 'unknown', note: 'createNoId', kinds: [], recNull: false })
check('S2-E5 create 明確失敗：確定沒開，資料夾移除', opening(), { t: 'createFail', nonce: NONCE, explicit: true }, { phase: 'off', note: 'createFailed', removed: true, recNull: true })
check('S2-E7 create 取消（不明確）：不刪資料夾，進待確認', opening(), { t: 'createFail', nonce: NONCE, explicit: false }, { phase: 'unknown', note: 'createUnknown', removed: false, recNull: false })
check('S2-E8 create 其他未知錯誤（timeout、action_failed 等）：不刪資料夾', opening(), { t: 'createFail', nonce: NONCE, explicit: false }, { phase: 'unknown', removed: false })
check('S2-E6 create 逾時（本機）：不刪資料夾，進待確認', opening(), { t: 'createTimeout', nonce: NONCE }, { phase: 'unknown', note: 'createUnknown', removed: false, recNull: false })
impossible('S2-E9 晚成功有 id（建立還沒逾時，沒有晚回）', opening(), { t: 'createOk', nonce: OTHER, id: 't1' })
impossible('S2-E10 晚成功無 id（建立還沒逾時，沒有晚回）', opening(), { t: 'createOk', nonce: OTHER, id: null })
impossible('S2-E11 晚失敗明確（建立還沒逾時，沒有晚回）', opening(), { t: 'createFail', nonce: OTHER, explicit: true })
impossible('S2-E12 晚失敗未知（建立還沒逾時，沒有晚回）', opening(), { t: 'createFail', nonce: OTHER, explicit: false })
impossible('S2-E13 close 成功（沒有 close 在跑）', opening(), { t: 'closeOk', id: 't1' })
impossible('S2-E14 close 失敗（沒有 close 在跑）', opening(), { t: 'closeFail', id: 't1' })
impossible('S2-E15 close 逾時（沒有 close 在跑）', opening(), { t: 'closeTimeout', id: 't1' })
impossible('S2-E16 清單找到（建立還沒有編號，不查清單）', opening(), { t: 'listed', target: 'main', key: NONCE, found: 'yes', id: 't1', purpose: 'recover' })
impossible('S2-E17 清單沒有（不查清單）', opening(), { t: 'listed', target: 'main', key: NONCE, found: 'no', purpose: 'recover' })
impossible('S2-E18 清單讀不到（不查清單）', opening(), { t: 'listed', target: 'main', key: NONCE, found: 'unknown', purpose: 'recover' })
impossible('S2-E20 讀取確認存在（還沒有 id）', opening(), { t: 'alive' })

// ---- S3 open (id known, watched) ----
const openedRec = () => rec({ id: 't1', outstanding: false })
check('S3-E1 按開（沒過期）：先查清單，確認還在才切過去', model('open', { rec: openedRec() }), openE, { phase: 'open', note: 'checking', kinds: ['list'] })
check('S3-E1 按開（終端機顯示 claude 缺失或太舊）：先關掉舊的，之後再開', model('open', { rec: openedRec() }), { t: 'open', nonce: '', ws: 'w1', stale: true }, { phase: 'closing', note: 'closingWillOpen', kinds: ['close'], openWanted: true })
check('S3-E2 按關：關閉中', model('open', { rec: openedRec() }), closeE, { phase: 'closing', kinds: ['close'] })
check('S3-E3 確認：不需要（仍在運作）', model('open', { rec: openedRec() }), confirmNo, { phase: 'open', note: 'notNeeded', removed: false })
impossible('S3-E4 create 成功（沒有建立在跑）', model('open', { rec: openedRec() }), { t: 'createOk', nonce: NONCE, id: 't2' })
impossible('S3-E5 create 明確失敗（沒有建立在跑）', model('open', { rec: openedRec() }), { t: 'createFail', nonce: NONCE, explicit: true })
impossible('S3-E6 create 逾時（沒有建立在跑）', model('open', { rec: openedRec() }), { t: 'createTimeout', nonce: NONCE })
impossible('S3-E7 create 取消（沒有建立在跑）', model('open', { rec: openedRec() }), { t: 'createFail', nonce: NONCE, explicit: false })
impossible('S3-E8 create 其他未知錯誤（沒有建立在跑）', model('open', { rec: openedRec() }), { t: 'createFail', nonce: NONCE, explicit: false })
impossible('S3-E9 晚成功有 id（建立已經完成）', model('open', { rec: openedRec() }), { t: 'createOk', nonce: NONCE, id: 't2' })
impossible('S3-E10 晚成功無 id（建立已經完成）', model('open', { rec: openedRec() }), { t: 'createOk', nonce: NONCE, id: null })
impossible('S3-E11 晚失敗明確（建立已經完成）', model('open', { rec: openedRec() }), { t: 'createFail', nonce: NONCE, explicit: true })
impossible('S3-E12 晚失敗未知（建立已經完成）', model('open', { rec: openedRec() }), { t: 'createFail', nonce: NONCE, explicit: false })
impossible('S3-E13 close 成功（沒有 close 在跑）', model('open', { rec: openedRec() }), { t: 'closeOk', id: 't1' })
impossible('S3-E14 close 失敗（沒有 close 在跑）', model('open', { rec: openedRec() }), { t: 'closeFail', id: 't1' })
impossible('S3-E15 close 逾時（沒有 close 在跑）', model('open', { rec: openedRec() }), { t: 'closeTimeout', id: 't1' })
check('S3-E16 清單有：不變', model('open', { rec: openedRec() }), { t: 'listed', target: 'main', key: 't1', found: 'yes', purpose: 'refresh', id: 't1' }, { phase: 'open', note: 'ignored', removed: false })
check('S3-E17 清單沒有（成功、未截斷）：終端機已不在，釋放資料夾', model('open', { rec: openedRec() }), { t: 'listed', target: 'main', key: 't1', found: 'no', purpose: 'refresh' }, { phase: 'off', note: 'gone', removed: true, recNull: true })
check('S3-E18 清單讀不到：不變', model('open', { rec: openedRec() }), { t: 'listed', target: 'main', key: 't1', found: 'unknown', purpose: 'refresh' }, { phase: 'open', note: 'ignored', removed: false })
check('S3-E20 讀取成功：不變', model('open', { rec: openedRec() }), { t: 'alive' }, { phase: 'open', note: 'ignored' })
check('S3-E1 清單確認還在：切過去（focus）', model('open', { rec: openedRec() }), { t: 'listed', target: 'main', key: 't1', found: 'yes', purpose: 'open', id: 't1' }, { phase: 'open', note: 'shown', kinds: ['focus'] })
check('S3-E1 清單確認不在：釋放資料夾，並開新的', model('open', { rec: openedRec() }), { t: 'listed', target: 'main', key: 't1', found: 'no', purpose: 'open', id: 't1' }, { phase: 'off', note: 'gone', removed: true, kinds: ['reopen'] })
check('S3-E1 清單讀不到：留在 S3，說明無法確認', model('open', { rec: openedRec() }), { t: 'listed', target: 'main', key: 't1', found: 'unknown', purpose: 'open', id: 't1' }, { phase: 'open', note: 'cannotCheck', removed: false })

// ---- S4 confirming (id known, not yet confirmed alive) ----
const confirmingRec = () => rec({ id: 't1', outstanding: false })
check('S4-E1 按開：先查清單，不能沒確認就說已開', model('confirming', { rec: confirmingRec() }), openE, { phase: 'confirming', note: 'checking', kinds: ['list'] })
check('S4-E1 按開（終端機顯示 claude 缺失或太舊）：先關掉舊的', model('confirming', { rec: confirmingRec() }), { t: 'open', nonce: '', ws: 'w1', stale: true }, { phase: 'closing', kinds: ['close'], openWanted: true })
check('S4-E2 按關：關閉中', model('confirming', { rec: confirmingRec() }), closeE, { phase: 'closing', kinds: ['close'] })
check('S4-E3 確認（清單還看得到）：拒絕，不刪任何東西', model('confirming', { rec: confirmingRec() }), confirmYesId, { phase: 'confirming', note: 'stillThere', removed: false, recNull: false })
check('S4-E3 確認（清單看不到或讀不到）：刪資料夾，回到未開', model('confirming', { rec: confirmingRec() }), confirmNoId, { phase: 'off', note: 'confirmed', removed: true, recNull: true })
impossible('S4-E4 create 成功（建立已經完成）', model('confirming', { rec: confirmingRec() }), { t: 'createOk', nonce: NONCE, id: 't2' })
impossible('S4-E5 create 明確失敗（建立已經完成）', model('confirming', { rec: confirmingRec() }), { t: 'createFail', nonce: NONCE, explicit: true })
impossible('S4-E6 create 逾時（建立已經完成）', model('confirming', { rec: confirmingRec() }), { t: 'createTimeout', nonce: NONCE })
impossible('S4-E7 create 取消（建立已經完成）', model('confirming', { rec: confirmingRec() }), { t: 'createFail', nonce: NONCE, explicit: false })
impossible('S4-E8 create 其他未知錯誤（建立已經完成）', model('confirming', { rec: confirmingRec() }), { t: 'createFail', nonce: NONCE, explicit: false })
impossible('S4-E9 晚成功有 id（沒有等待中的建立）', model('confirming', { rec: confirmingRec() }), { t: 'createOk', nonce: NONCE, id: 't2' })
impossible('S4-E10 晚成功無 id（沒有等待中的建立）', model('confirming', { rec: confirmingRec() }), { t: 'createOk', nonce: NONCE, id: null })
impossible('S4-E11 晚失敗明確（沒有等待中的建立）', model('confirming', { rec: confirmingRec() }), { t: 'createFail', nonce: NONCE, explicit: true })
impossible('S4-E12 晚失敗未知（沒有等待中的建立）', model('confirming', { rec: confirmingRec() }), { t: 'createFail', nonce: NONCE, explicit: false })
impossible('S4-E13 close 成功（沒有 close 在跑）', model('confirming', { rec: confirmingRec() }), { t: 'closeOk', id: 't1' })
impossible('S4-E14 close 失敗（沒有 close 在跑）', model('confirming', { rec: confirmingRec() }), { t: 'closeFail', id: 't1' })
impossible('S4-E15 close 逾時（沒有 close 在跑）', model('confirming', { rec: confirmingRec() }), { t: 'closeTimeout', id: 't1' })
check('S4-E16 清單有：不變，等讀取確認', model('confirming', { rec: confirmingRec() }), { t: 'listed', target: 'main', key: 't1', found: 'yes', purpose: 'refresh', id: 't1' }, { phase: 'confirming', note: 'ignored' })
check('S4-E17 清單沒有（成功、未截斷）：釋放資料夾，回到未開', model('confirming', { rec: confirmingRec() }), { t: 'listed', target: 'main', key: 't1', found: 'no', purpose: 'refresh' }, { phase: 'off', note: 'gone', removed: true, recNull: true })
check('S4-E18 清單讀不到：留在 S4，不改', model('confirming', { rec: confirmingRec() }), { t: 'listed', target: 'main', key: 't1', found: 'unknown', purpose: 'refresh' }, { phase: 'confirming', note: 'ignored', removed: false })
check('S4-E20 讀取成功：切到已開', model('confirming', { rec: confirmingRec() }), { t: 'alive' }, { phase: 'open', removed: false })
check('S4-E1 清單確認還在：切過去', model('confirming', { rec: confirmingRec() }), { t: 'listed', target: 'main', key: 't1', found: 'yes', purpose: 'open', id: 't1' }, { phase: 'open', note: 'shown', kinds: ['focus'] })
check('S4-E1 清單確認不在：釋放資料夾，並開新的', model('confirming', { rec: confirmingRec() }), { t: 'listed', target: 'main', key: 't1', found: 'no', purpose: 'open', id: 't1' }, { phase: 'off', removed: true, kinds: ['reopen'] })
check('S4-E1 清單讀不到：留在 S4，說明', model('confirming', { rec: confirmingRec() }), { t: 'listed', target: 'main', key: 't1', found: 'unknown', purpose: 'open', id: 't1' }, { phase: 'confirming', note: 'cannotCheck', removed: false })

// ---- S5 unknown (create not confirmed, no id) ----
const unknownRec = (over: Partial<ReturnType<typeof rec>> = {}) => rec({ outstanding: true, ...over })
check('S5-E1 按開：不開第二個；取消前面的關閉要求（最後一次是開）', model('unknown', { rec: unknownRec({ closeWanted: true }) }), openE, { phase: 'unknown', note: 'pendingCreate', recNull: false })
check('S5-E1 按開：closeWanted 清成 false，晚成功的終端機留著用', model('unknown', { rec: unknownRec({ closeWanted: true }) }), openE, { phase: 'unknown', recNull: false })
check('S5-E2 按關：記住要關，並用標題 Duet 加 nonce 查清單', model('unknown', { rec: unknownRec() }), closeE, { phase: 'unknown', note: 'checkingCreate', kinds: ['list'] })
check('S5-E3 確認（清單看得到 nonce）：拒絕，不刪任何東西', model('unknown', { rec: unknownRec() }), confirmYes, { phase: 'unknown', note: 'stillThere', removed: false, recNull: false })
check('S5-E3 確認（清單看不到，建立還沒回）：資料夾保留，轉成殘留', model('unknown', { rec: unknownRec() }), confirmNo, { phase: 'off', note: 'confirmedKept', removed: false, recNull: true, residues: 1 })
check('S5-E3 確認（建立已確定沒有回應）：直接刪資料夾', model('unknown', { rec: unknownRec({ outstanding: false }) }), confirmNo, { phase: 'off', note: 'confirmed', removed: true, recNull: true, residues: 0 })
check('S5-E4 create 成功有 id（沒要求關閉）：進入待確認有編號', model('unknown', { rec: unknownRec() }), { t: 'createOk', nonce: NONCE, id: 't1' }, { phase: 'confirming', note: 'starting', kinds: ['watch'] })
check('S5-E9 晚成功有 id（沒要求關閉）：進入待確認有編號', model('unknown', { rec: unknownRec() }), { t: 'createOk', nonce: NONCE, id: 't1' }, { phase: 'confirming', kinds: ['watch'] })
check('S5-E9 晚成功有 id（已要求關閉）：直接關掉', model('unknown', { rec: unknownRec({ closeWanted: true }) }), { t: 'createOk', nonce: NONCE, id: 't1' }, { phase: 'closing', note: 'closing', kinds: ['close'] })
check('S5-E10 晚成功無 id：留在待確認，保留 nonce', model('unknown', { rec: unknownRec() }), { t: 'createOk', nonce: NONCE, id: null }, { phase: 'unknown', note: 'createNoId', recNull: false, removed: false })
check('S5-E11 晚失敗明確：確定沒開，資料夾移除', model('unknown', { rec: unknownRec() }), { t: 'createFail', nonce: NONCE, explicit: true }, { phase: 'off', note: 'createFailed', removed: true, recNull: true })
check('S5-E12 晚失敗未知：仍待確認，不刪資料夾', model('unknown', { rec: unknownRec() }), { t: 'createFail', nonce: NONCE, explicit: false }, { phase: 'unknown', note: 'createUnknown', removed: false, recNull: false })
impossible('S5-E6 create 逾時（已經逾時，之後的回應都算晚回）', model('unknown', { rec: unknownRec() }), { t: 'createTimeout', nonce: NONCE })
impossible('S5-E4b create 成功（已經逾時，沒有準時的回應）', model('unknown', { rec: unknownRec() }), { t: 'createOk', nonce: OTHER, id: 't1' })
impossible('S5-E13 close 成功（沒有 id，沒有 close 在跑）', model('unknown', { rec: unknownRec() }), { t: 'closeOk', id: 't1' })
impossible('S5-E14 close 失敗（沒有 id，沒有 close 在跑）', model('unknown', { rec: unknownRec() }), { t: 'closeFail', id: 't1' })
impossible('S5-E15 close 逾時（沒有 id，沒有 close 在跑）', model('unknown', { rec: unknownRec() }), { t: 'closeTimeout', id: 't1' })
check('S5-E16 清單找到 nonce（唯一）：有 id，依要求關掉或進待確認有編號', model('unknown', { rec: unknownRec() }), { t: 'listed', target: 'main', key: NONCE, found: 'yes', id: 't1', purpose: 'recover' }, { phase: 'confirming', kinds: ['watch'], recNull: false })
check('S5-E16 清單找到 nonce 且已要求關閉：直接關掉', model('unknown', { rec: unknownRec({ closeWanted: true }) }), { t: 'listed', target: 'main', key: NONCE, found: 'yes', id: 't1', purpose: 'recover' }, { phase: 'closing', kinds: ['close'] })
check('S5-E17 清單沒有：不能確定沒開（建立還可能回來），留在待確認', model('unknown', { rec: unknownRec() }), { t: 'listed', target: 'main', key: NONCE, found: 'no', purpose: 'recover' }, { phase: 'unknown', note: 'notFoundYet', removed: false })
check('S5-E18 清單讀不到：留在待確認', model('unknown', { rec: unknownRec() }), { t: 'listed', target: 'main', key: NONCE, found: 'unknown', purpose: 'recover' }, { phase: 'unknown', note: 'notFoundYet', removed: false })
impossible('S5-E20 讀取成功（沒有 id，沒有 watch）', model('unknown', { rec: unknownRec() }), { t: 'alive' })

// ---- S6 closing (close in flight) ----
const closingRec = () => rec({ id: 't1', outstanding: false })
check('S6-E1 按開：記住要開，關完自動開新的（不叫使用者再按）', model('closing', { rec: closingRec() }), openE, { phase: 'closing', note: 'closingWillOpen', openWanted: true, recNull: false })
check('S6-E2 按關：不重做，清掉要開的旗標', model('closing', { rec: closingRec(), openWanted: true }), closeE, { phase: 'closing', note: 'closing', openWanted: false })
check('S6-E3 確認：關閉中不能確認', model('closing', { rec: closingRec() }), confirmNo, { phase: 'closing', note: 'closing', removed: false })
check('S6-E13 close 成功：釋放資料夾，回到未開', model('closing', { rec: closingRec() }), { t: 'closeOk', id: 't1' }, { phase: 'off', note: 'closed', removed: true, recNull: true })
check('S6-E13 close 成功且要求開啟：關完自動開新的', model('closing', { rec: closingRec(), openWanted: true }), { t: 'closeOk', id: 't1' }, { phase: 'off', note: 'closed', kinds: ['reopen'], removed: true })
check('S6-E14 close 失敗：關閉失敗，立刻查清單', model('closing', { rec: closingRec(), openWanted: true }), { t: 'closeFail', id: 't1' }, { phase: 'closeFailed', note: 'closeFailed', kinds: ['list'], openWanted: false, recNull: false })
check('S6-E15 close 逾時：關閉結果未知，立刻查清單', model('closing', { rec: closingRec() }), { t: 'closeTimeout', id: 't1' }, { phase: 'closeFailed', note: 'closeUnknown', kinds: ['list'], recNull: false })
check('S6-E16 清單有：仍在關閉中', model('closing', { rec: closingRec() }), { t: 'listed', target: 'main', key: 't1', found: 'yes', purpose: 'refresh', id: 't1' }, { phase: 'closing', note: 'ignored' })
check('S6-E17 清單沒有：終端機已不在，釋放資料夾；之後的 close 結果會被忽略', model('closing', { rec: closingRec() }), { t: 'listed', target: 'main', key: 't1', found: 'no', purpose: 'refresh' }, { phase: 'off', note: 'gone', removed: true, recNull: true })
check('S6-E17 清單沒有且要求開啟：釋放後自動開新的', model('closing', { rec: closingRec(), openWanted: true }), { t: 'listed', target: 'main', key: 't1', found: 'no', purpose: 'refresh' }, { phase: 'off', removed: true, kinds: ['reopen'] })
check('S6-E18 清單讀不到：仍在關閉中', model('closing', { rec: closingRec() }), { t: 'listed', target: 'main', key: 't1', found: 'unknown', purpose: 'refresh' }, { phase: 'closing', note: 'ignored', removed: false })
check('S6-E20 讀取成功：仍在關閉中', model('closing', { rec: closingRec() }), { t: 'alive' }, { phase: 'closing', note: 'ignored' })
impossible('S6-E4 create 成功（沒有建立在跑）', model('closing', { rec: closingRec() }), { t: 'createOk', nonce: NONCE, id: 't2' })
impossible('S6-E5 create 明確失敗（沒有建立在跑）', model('closing', { rec: closingRec() }), { t: 'createFail', nonce: NONCE, explicit: true })
impossible('S6-E6 create 逾時（沒有建立在跑）', model('closing', { rec: closingRec() }), { t: 'createTimeout', nonce: NONCE })
impossible('S6-E7 create 取消（沒有建立在跑）', model('closing', { rec: closingRec() }), { t: 'createFail', nonce: NONCE, explicit: false })
impossible('S6-E8 create 其他未知錯誤（沒有建立在跑）', model('closing', { rec: closingRec() }), { t: 'createFail', nonce: NONCE, explicit: false })
impossible('S6-E9 晚成功有 id（沒有建立在跑）', model('closing', { rec: closingRec() }), { t: 'createOk', nonce: NONCE, id: 't2' })
impossible('S6-E10 晚成功無 id（沒有建立在跑）', model('closing', { rec: closingRec() }), { t: 'createOk', nonce: NONCE, id: null })
impossible('S6-E11 晚失敗明確（沒有建立在跑）', model('closing', { rec: closingRec() }), { t: 'createFail', nonce: NONCE, explicit: true })
impossible('S6-E12 晚失敗未知（沒有建立在跑）', model('closing', { rec: closingRec() }), { t: 'createFail', nonce: NONCE, explicit: false })

// ---- S7 closeFailed (id known, close not confirmed) ----
const failedRec = () => rec({ id: 't1', outstanding: false })
check('S7-E1 按開：先查清單，不在才開新的', model('closeFailed', { rec: failedRec() }), openE, { phase: 'closeFailed', note: 'checking', kinds: ['list'] })
check('S7-E2 按關：重試關閉', model('closeFailed', { rec: failedRec() }), closeE, { phase: 'closing', kinds: ['close'] })
check('S7-E3 確認（清單還看得到）：拒絕', model('closeFailed', { rec: failedRec() }), confirmYesId, { phase: 'closeFailed', note: 'stillThere', removed: false, recNull: false })
check('S7-E3 確認（清單看不到或讀不到）：刪資料夾，回到未開', model('closeFailed', { rec: failedRec() }), confirmNoId, { phase: 'off', note: 'confirmed', removed: true, recNull: true })
check('S7-E13 晚到的 close 成功：釋放資料夾，回到未開', model('closeFailed', { rec: failedRec() }), { t: 'closeOk', id: 't1' }, { phase: 'off', note: 'closed', removed: true, recNull: true })
impossible('S7-E14 close 失敗（沒有 close 在跑，已經是失敗）', model('closeFailed', { rec: failedRec() }), { t: 'closeFail', id: 't1' })
impossible('S7-E15 close 逾時（沒有 close 在跑）', model('closeFailed', { rec: failedRec() }), { t: 'closeTimeout', id: 't1' })
impossible('S7-E4 create 成功（沒有建立在跑）', model('closeFailed', { rec: failedRec() }), { t: 'createOk', nonce: NONCE, id: 't2' })
impossible('S7-E5 create 明確失敗（沒有建立在跑）', model('closeFailed', { rec: failedRec() }), { t: 'createFail', nonce: NONCE, explicit: true })
impossible('S7-E6 create 逾時（沒有建立在跑）', model('closeFailed', { rec: failedRec() }), { t: 'createTimeout', nonce: NONCE })
impossible('S7-E7 create 取消（沒有建立在跑）', model('closeFailed', { rec: failedRec() }), { t: 'createFail', nonce: NONCE, explicit: false })
impossible('S7-E8 create 其他未知錯誤（沒有建立在跑）', model('closeFailed', { rec: failedRec() }), { t: 'createFail', nonce: NONCE, explicit: false })
impossible('S7-E9 晚成功有 id（沒有建立在跑）', model('closeFailed', { rec: failedRec() }), { t: 'createOk', nonce: NONCE, id: 't2' })
impossible('S7-E10 晚成功無 id（沒有建立在跑）', model('closeFailed', { rec: failedRec() }), { t: 'createOk', nonce: NONCE, id: null })
impossible('S7-E11 晚失敗明確（沒有建立在跑）', model('closeFailed', { rec: failedRec() }), { t: 'createFail', nonce: NONCE, explicit: true })
impossible('S7-E12 晚失敗未知（沒有建立在跑）', model('closeFailed', { rec: failedRec() }), { t: 'createFail', nonce: NONCE, explicit: false })
check('S7-E16 清單有：仍是關閉失敗', model('closeFailed', { rec: failedRec() }), { t: 'listed', target: 'main', key: 't1', found: 'yes', purpose: 'refresh', id: 't1' }, { phase: 'closeFailed', note: 'ignored' })
check('S7-E17 清單沒有：釋放資料夾，回到未開', model('closeFailed', { rec: failedRec() }), { t: 'listed', target: 'main', key: 't1', found: 'no', purpose: 'closeCheck', id: 't1' }, { phase: 'off', note: 'gone', removed: true, recNull: true })
check('S7-E18 清單讀不到：仍是關閉失敗', model('closeFailed', { rec: failedRec() }), { t: 'listed', target: 'main', key: 't1', found: 'unknown', purpose: 'closeCheck', id: 't1' }, { phase: 'closeFailed', note: 'cannotCheck', removed: false })
check('S7-E20 讀取成功：終端機仍在運作，仍是關閉失敗', model('closeFailed', { rec: failedRec() }), { t: 'alive' }, { phase: 'closeFailed', note: 'ignored' })
check('S7-E1 清單還看得到：不開，說明', model('closeFailed', { rec: failedRec() }), { t: 'listed', target: 'main', key: 't1', found: 'yes', purpose: 'open', id: 't1' }, { phase: 'closeFailed', note: 'closeFailedStill', removed: false })
check('S7-E1 清單不在：釋放資料夾，並開新的', model('closeFailed', { rec: failedRec() }), { t: 'listed', target: 'main', key: 't1', found: 'no', purpose: 'open', id: 't1' }, { phase: 'off', removed: true, kinds: ['reopen'] })
check('S7-E1 清單讀不到：不開，說明', model('closeFailed', { rec: failedRec() }), { t: 'listed', target: 'main', key: 't1', found: 'unknown', purpose: 'open', id: 't1' }, { phase: 'closeFailed', note: 'cannotCheck', removed: false })

// ---- Residues (an unresolved create kept after a confirm; they never change the channel) ----
const withResidue = (r: Partial<Residue> = {}, over: Partial<Model> = {}) => model('off', { residues: [residue(r)], ...over })
check('R-create 晚成功有 id：自動關掉', withResidue(), { t: 'createOk', nonce: 'cccccccc', id: 't9' }, { phase: 'off', note: 'residueClosing', kinds: ['close'], residues: 1 })
check('R-create 晚成功無 id：保留殘留，資料夾不動', withResidue(), { t: 'createOk', nonce: 'cccccccc', id: null }, { note: 'residueKept', removed: false, residues: 1 })
check('R-create 晚成功，編號等於已關的編號：只刪殘留', withResidue({ closedId: 't9' }), { t: 'createOk', nonce: 'cccccccc', id: 't9' }, { note: 'residueClosed', removed: true, residues: 0 })
check('R-create 晚失敗明確：刪殘留與資料夾', withResidue(), { t: 'createFail', nonce: 'cccccccc', explicit: true }, { note: 'createFailed', removed: true, residues: 0 })
check('R-create 晚失敗未知：保留殘留', withResidue(), { t: 'createFail', nonce: 'cccccccc', explicit: false }, { note: 'residueKept', removed: false, residues: 1 })
check('R-close 殘留的終端機關掉：刪殘留與資料夾', withResidue({ id: 't9', outstanding: false }), { t: 'closeOk', id: 't9' }, { note: 'residueClosed', removed: true, residues: 0 })
check('R-close 殘留的終端機關失敗：保留，標記關閉失敗', withResidue({ id: 't9', outstanding: false }), { t: 'closeFail', id: 't9' }, { note: 'residueCloseFailed', removed: false, residues: 1 })
check('R-close 殘留的終端機逾時：保留，標記關閉失敗', withResidue({ id: 't9', outstanding: false }), { t: 'closeTimeout', id: 't9' }, { note: 'residueCloseFailed', removed: false, residues: 1 })
check('R-list 殘留的 nonce 找到 id：自動關掉', withResidue(), { t: 'listed', target: 'residue', key: 'cccccccc', found: 'yes', id: 't9', purpose: 'residue' }, { note: 'residueClosing', kinds: ['close'] })
check('R-list 殘留的 nonce 找不到：不動', withResidue(), { t: 'listed', target: 'residue', key: 'cccccccc', found: 'no', purpose: 'residue' }, { note: 'ignored', residues: 1, removed: false })
check('R-create 殘留與新通道並存：殘留的資料夾不屬於新通道', model('opening', { rec: rec({ nonce: OTHER, dir: 'D3' }), residues: [residue()] }), { t: 'createFail', nonce: 'cccccccc', explicit: true }, { phase: 'opening', removed: true, kinds: [] })
check('R-close 殘留關閉時，新通道的紀錄與資料夾不動', model('open', { rec: rec({ id: 't1', outstanding: false, dir: DIR }), residues: [residue({ id: 't9', outstanding: false })] }), { t: 'closeOk', id: 't9' }, { phase: 'open', removed: true, recNull: false })

// ---- Restart (no create or close answer survives a restart) ----
function restartCell(label: string, before: Model, want: Want & { now?: number; post?: boolean }) {
  test(label, () => {
    const r = restart(before, want.now ?? NOW)
    if (want.phase !== undefined) assert.equal(r.model.phase, want.phase)
    if (want.kinds !== undefined) assert.deepEqual(r.acts.filter((x) => x.k !== 'note' && x.k !== 'post' && x.k !== 'remove').map((x) => x.k), want.kinds)
    if (want.removed !== undefined) assert.equal(r.acts.some((a) => a.k === 'remove'), want.removed)
    if (want.residues !== undefined) assert.equal(r.model.residues.length, want.residues)
  })
}
restartCell('S2-restart 建立的回應已隨程序消失：變成待確認無編號', opening(), { phase: 'unknown', kinds: [] })
restartCell('S3-restart：重新確認終端機', model('open', { rec: openedRec() }), { phase: 'confirming', kinds: ['watch'] })
restartCell('S4-restart：仍是待確認有編號，重新監看', model('confirming', { rec: confirmingRec() }), { phase: 'confirming', kinds: ['watch'] })
restartCell('S5-restart：沒有回應會再來，不再等待', model('unknown', { rec: unknownRec() }), { phase: 'unknown', kinds: [] })
restartCell('S6-restart：關閉的結果已丟失，變成關閉失敗並查清單', model('closing', { rec: closingRec() }), { phase: 'closeFailed', kinds: ['list'] })
restartCell('S7-restart：保持關閉失敗', model('closeFailed', { rec: failedRec() }), { phase: 'closeFailed', kinds: [] })
restartCell('S1-restart：沒有通道，什麼都不做', initialModel(), { phase: 'off', kinds: [] })
restartCell('殘留（無編號、超過 24 小時）：重啟後清掉資料夾', withResidue(), { now: NOW + RESIDUE_TTL_MS + 1, residues: 0, removed: true })
restartCell('殘留（無編號、未超過 24 小時）：重啟後保留', withResidue(), { now: NOW + 1000, residues: 1, removed: false })
restartCell('殘留（有編號）：重啟後先查清單（不直接關），找到才關', withResidue({ id: 't9', outstanding: false }), { kinds: ['list'], residues: 1 })

test('restart 之後 S5 的殘留不會因 24 小時規則動到新通道的資料夾', () => {
  const before = model('unknown', { rec: unknownRec({ dir: DIR }), residues: [residue({ dir: RESIDUE_DIR })] })
  const r = restart(before, NOW + RESIDUE_TTL_MS + 1)
  assert.equal(r.model.rec?.dir, DIR)
})

test('keyOf：有 id 用 id，沒有 id 用 nonce', () => {
  assert.equal(keyOf(rec({ id: 't1' })), 't1')
  assert.equal(keyOf(rec()), NONCE)
})

test('同一個終端機的 close 結果只影響它自己的紀錄：編號不同時被忽略', () => {
  const r = step(model('closing', { rec: closingRec() }), { t: 'closeOk', id: 'other' }, NOW)
  assert.equal(r.model.phase, 'closing')
  assert.equal(r.acts.some((a) => a.k === 'remove'), false)
})

// ---- Round ten: the four timing issues from the coordinator ----

// Item 1: a list answer for an open never re-enters or re-opens while a close is running; the last action wins.
const openListNo: Ev = { t: 'listed', target: 'main', key: 't1', found: 'no', purpose: 'open', id: 't1' }
const openListYes: Ev = { t: 'listed', target: 'main', key: 't1', found: 'yes', purpose: 'open', id: 't1' }
const openListUnknown: Ev = { t: 'listed', target: 'main', key: 't1', found: 'unknown', purpose: 'open', id: 't1' }
check('項目1 closing 中，open 的清單說還在：忽略，不切回已開', model('closing', { rec: closingRec() }), openListYes, { phase: 'closing', note: 'ignored', kinds: [], removed: false })
check('項目1 closing 中，open 的清單讀不到：忽略，仍在關閉中', model('closing', { rec: closingRec() }), openListUnknown, { phase: 'closing', note: 'ignored', kinds: [], removed: false })
check('項目1 closing 中，open 的清單沒有、沒有要求開啟：釋放，不重開', model('closing', { rec: closingRec() }), openListNo, { phase: 'off', note: 'gone', kinds: [], removed: true, recNull: true })
check('項目1 closing 中，open 的清單沒有、有要求開啟：只重開一次', model('closing', { rec: closingRec(), openWanted: true }), openListNo, { phase: 'off', kinds: ['reopen'], removed: true })
test('項目1 closeFailed 按開、再按關、清單說不在：不重開（最後一次是關）', () => {
  const a = step(model('closeFailed', { rec: failedRec() }), openE, NOW)
  const b = step(a.model, closeE, NOW)
  const c = step(b.model, openListNo, NOW)
  assert.equal(c.model.phase, 'off')
  assert.deepEqual(c.acts.filter((x) => x.k === 'reopen'), [])
})
test('項目1 open 中按開、清單說不在：只重開一次（不重複）', () => {
  const r = step(model('open', { rec: openedRec() }), openE, NOW)
  const c = step(r.model, openListNo, NOW)
  assert.deepEqual(c.acts.filter((x) => x.k === 'reopen').length, 1)
})

// Item 3: a close cancels an open whose guard folder is not yet written; the guard answer must match the open's nonce.
test('項目3 關閉取消未完成的防護（preparing）：清掉 preparing，回報 openCancelled', () => {
  const r = step(model('off', { preparing: { nonce: OTHER, ws: 'w1' } }), closeE, NOW)
  assert.equal(r.model.preparing, null)
  assert.equal(r.acts.some((a) => a.k === 'note' && a.code === 'openCancelled'), true)
  assert.deepEqual(r.acts.filter((a) => a.k === 'create'), [])
})
check('項目3 guardOk 的 nonce 不符（舊的防護）：不建立，丟掉資料夾', model('off', { preparing: { nonce: OTHER, ws: 'w1' } }), { t: 'guardOk', nonce: NONCE, dir: DIR }, { phase: 'off', kinds: [], removed: true, recNull: true })
check('項目3 guardOk 在取消後到達（沒有 preparing）：不建立，丟掉資料夾', model('off'), { t: 'guardOk', nonce: OTHER, dir: DIR }, { phase: 'off', kinds: [], removed: true, recNull: true })
check('項目3 guardFail 的 nonce 不符：不改 preparing', model('off', { preparing: { nonce: OTHER, ws: 'w1' } }), { t: 'guardFail', nonce: NONCE }, { phase: 'off', note: 'ignored', kinds: [] })
test('項目3 guardFail 的 nonce 不符：preparing 保留', () => {
  const r = step(model('off', { preparing: { nonce: OTHER, ws: 'w1' } }), { t: 'guardFail', nonce: NONCE }, NOW)
  assert.deepEqual(r.model.preparing, { nonce: OTHER, ws: 'w1' })
})
test('項目3 取消後再按開：新的 open 用新的 nonce 寫防護', () => {
  const a = step(model('off', { preparing: { nonce: OTHER, ws: 'w1' } }), closeE, NOW)
  const b = step(a.model, { t: 'open', nonce: 'cccccccd', ws: 'w1' }, NOW)
  assert.deepEqual(b.acts.filter((x) => x.k === 'guard'), [{ k: 'guard', nonce: 'cccccccd', ws: 'w1' }])
})

// Item 4: a residue whose close failed or timed out is checked in the list; if it is gone (closed by hand), it is released.
check('項目4 殘留的關閉失敗：查清單（不再什麼都不做）', withResidue({ id: 't9', outstanding: false }), { t: 'closeFail', id: 't9' }, { note: 'residueCloseFailed', kinds: ['list'], removed: false, residues: 1 })
check('項目4 殘留的關閉逾時：查清單', withResidue({ id: 't9', outstanding: false }), { t: 'closeTimeout', id: 't9' }, { note: 'residueCloseFailed', kinds: ['list'], removed: false, residues: 1 })
check('項目4 殘留的清單沒有（已在 Orca 手動關掉）：刪殘留與資料夾', withResidue({ id: 't9', outstanding: false, closeFailed: true }), { t: 'listed', target: 'residue', key: 'cccccccc', found: 'no', purpose: 'residueCheck' }, { note: 'residueGone', removed: true, residues: 0 })
check('項目4 殘留的清單沒有（重啟後）：刪殘留與資料夾', withResidue({ id: 't9', outstanding: false }), { t: 'listed', target: 'residue', key: 'cccccccc', found: 'no', purpose: 'residue' }, { note: 'residueGone', removed: true, residues: 0 })
check('項目4 殘留的清單還有：保留、關閉失敗，不再自動重試', withResidue({ id: 't9', outstanding: false, closeFailed: true }), { t: 'listed', target: 'residue', key: 'cccccccc', found: 'yes', id: 't9', purpose: 'residueCheck' }, { note: 'residueCloseFailed', kinds: [], removed: false, residues: 1 })
check('項目4 殘留的清單讀不到：保留', withResidue({ id: 't9', outstanding: false, closeFailed: true }), { t: 'listed', target: 'residue', key: 'cccccccc', found: 'unknown', purpose: 'residueCheck' }, { note: 'ignored', kinds: [], removed: false, residues: 1 })
test('項目1 closeFailed 按開，之後關閉檢查說不在：開的請求保留，釋放後只重開一次', () => {
  const a = step(model('closeFailed', { rec: failedRec() }), openE, NOW)
  assert.equal(a.model.openWanted, true)
  const b = step(a.model, { t: 'listed', target: 'main', key: 't1', found: 'no', purpose: 'closeCheck', id: 't1' }, NOW)
  assert.equal(b.model.phase, 'off')
  assert.deepEqual(b.acts.filter((x) => x.k === 'reopen').length, 1)
})
