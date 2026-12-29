import { assert, test } from 'orca/testing'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDuetChannel, DUET_SETTINGS, GUARD_PREFIX, writeGuardDir, type DuetHost, type DuetPanel } from './duet-channel'

// Flow tests: the channel runs against a fake Orca with live terminals, titles and scripted answers.
// The state rules themselves are in duet-state.test.ts; these check the actions, the saved model and the folders.

const KEY = 'duet.channel'
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
const settle = (ms = 20) => sleep(ms)

interface Terminal {
  id: string
  ws: string
  title: string
  command: string
}

type Answer<T> = (() => T | Promise<T>) | null

class World {
  store = new Map<string, unknown>()
  live = new Map<string, Terminal>()
  creates: string[] = []
  closes: string[] = []
  dirs: string[] = []
  panels: DuetPanel[] = []
  logs: string[] = []
  removed: string[] = []
  nextId = 0
  /** Set while confirmClosed runs, so the invariant can tell a person's confirm from a removal in the channel. */
  confirming = false
  failSaves = 0
  removeFails = 0
  /** Scripted answers. null uses the default. A function may return a promise to answer late. */
  onCreate: (params: { workspaceId: string; title: string; command: string }) => { terminalId: string } | Promise<{ terminalId: string }> = () => ({ terminalId: this.mk('w1', '') })
  onClose: (id: string) => { closed: true } | Promise<{ closed: true }> = (id) => {
    this.closes.push(id)
    if (!this.live.has(id)) throw Object.assign(new Error('not found'), { code: 'action_failed' })
    this.live.delete(id)
    return { closed: true as const }
  }
  listMode: 'ok' | 'throw' | 'truncated' = 'ok'
  readThrows = false
  callTimeoutMs = 30

  mk(ws: string, title: string): string {
    const id = 't' + ++this.nextId
    this.live.set(id, { id, ws, title, command: '' })
    return id
  }

  host(): DuetHost {
    return {
      callTimeoutMs: this.callTimeoutMs,
      wait: () => Promise.resolve(),
      call: async (method, params) => {
        const p = (params ?? {}) as Record<string, unknown>
        if (method === 'settings.get') return { settings: { [DUET_SETTINGS.workspace]: 'duet', [DUET_SETTINGS.bossBot]: 'Boss' } }
        if (method === 'workspace.list') return { workspaces: [{ id: 'w1', name: 'duet' }] }
        if (method === 'terminal.create') {
          const command = String(p.command ?? '')
          this.creates.push(command)
          const answer = await this.onCreate({ workspaceId: String(p.workspaceId), title: String(p.title), command })
          const terminal = this.live.get(answer.terminalId)
          if (terminal) terminal.command = command
          return answer
        }
        if (method === 'terminal.close') return this.onClose(String(p.terminalId))
        if (method === 'terminal.list') {
          if (this.listMode === 'throw') throw new Error('list failed')
          const terminals = [...this.live.values()].filter((t) => t.ws === p.workspaceId).map((t) => ({ id: t.id, title: t.title }))
          return { terminals, truncated: this.listMode === 'truncated' }
        }
        if (method === 'terminal.read') {
          if (this.readThrows || !this.live.has(String(p.terminalId))) throw new Error('gone')
          return { lines: ['https://claude.ai/code/session_1'] }
        }
        return {}
      },
      storageGet: async (key) => this.store.get(key) ?? null,
      storageSet: async (key, value) => {
        if (key === KEY && this.failSaves > 0) {
          this.failSaves--
          throw new Error('storage refused')
        }
        this.store.set(key, value)
      },
      storageDelete: async (key) => void this.store.delete(key),
      post: (panel) => void this.panels.push(panel),
      log: (message) => void this.logs.push(message),
      text: (code) => code,
      orcaPath: () => 'C:/fake/orca.exe',
      writeGuard: (boss, orca) => {
        const made = writeGuardDir(boss, orca)
        this.dirs.push(made.dir)
        return made
      },
      removeDir: (dir) => {
        if (this.removeFails > 0) {
          this.removeFails--
          throw new Error('busy')
        }
        this.removed.push(dir)
        rmSync(dir, { recursive: true, force: true })
      }
    }
  }

  /** The saved model, as the channel last wrote it. */
  saved(): { phase: string; rec: { id: string | null; dir: string; nonce: string } | null; residues: { dir: string }[]; trash: string[]; openWanted: boolean } | null {
    const raw = this.store.get(KEY)
    return typeof raw === 'string' ? JSON.parse(raw) : null
  }

  cleanup() {
    for (const dir of this.dirs) rmSync(dir, { recursive: true, force: true })
  }
}

/** Runs a scenario against a fresh world and always removes the folders it made. */
async function scenario(fn: (w: World) => Promise<void>, configure?: (w: World) => void) {
  const w = new World()
  configure?.(w)
  try {
    await fn(w)
  } finally {
    w.cleanup()
  }
}

const phaseOf = (w: World) => w.saved()?.phase ?? 'off'

test('流程 G1：建立逾時後，關閉會找回終端機（標題 Duet+nonce）、關失敗就留在關閉失敗並保留編號', async () => {
  await scenario(
    async (w) => {
      const duet = createDuetChannel(w.host())
      await duet.open('Boss')
      await settle(80)
      assert.equal(phaseOf(w), 'unknown')
      assert.equal(w.live.size, 1)
      const first = [...w.live.values()][0]
      w.onClose = (id) => {
        w.closes.push(id)
        throw Object.assign(new Error('busy'), { code: 'action_failed' })
      }
      await duet.close()
      await settle(80)
      assert.equal(phaseOf(w), 'closeFailed')
      assert.equal(w.saved()?.rec?.id, first.id)
      assert.equal(w.live.has(first.id), true)
      w.onClose = (id) => {
        w.closes.push(id)
        w.live.delete(id)
        return { closed: true as const }
      }
      await duet.close()
      await settle(40)
      assert.equal(phaseOf(w), 'off')
      assert.equal(w.live.size, 0)
    },
    (w) => {
      w.onCreate = ({ title }) => {
        const id = w.mk('w1', title)
        return new Promise((resolve) => setTimeout(() => resolve({ terminalId: id }), 150))
      }
    }
  )
})

test('流程 G1c：建立逾時後關閉成功，資料夾移除、回到未開', async () => {
  await scenario(
    async (w) => {
      const duet = createDuetChannel(w.host())
      await duet.open('Boss')
      await settle(80)
      assert.equal((await duet.close()).message, 'checkingCreate')
      await settle(20)
      assert.equal(phaseOf(w), 'off')
      // The late create answer still arrives after the close: the folder waits for it, then goes.
      await settle(120)
      assert.equal(phaseOf(w), 'off')
      assert.equal(w.live.size, 0)
      assert.equal(existsSync(w.dirs[0]), false)
    },
    (w) => {
      w.onCreate = ({ title }) => {
        const id = w.mk('w1', title)
        return new Promise((resolve) => setTimeout(() => resolve({ terminalId: id }), 150))
      }
    }
  )
})

test('流程 G2：建立沒有回應、程式重啟後，關閉用標題找回終端機並關掉（新程序不會因重啟刪資料夾）', async () => {
  await scenario(async (w) => {
    w.onCreate = ({ title }) => {
      w.mk('w1', title)
      return new Promise(() => undefined)
    }
    const duet = createDuetChannel(w.host())
    await duet.open('Boss')
    await settle(80)
    assert.equal(phaseOf(w), 'unknown')
    const restarted = createDuetChannel(w.host())
    await restarted.refresh()
    await settle(20)
    assert.equal(phaseOf(w), 'unknown')
    assert.equal(existsSync(w.dirs[0]), true)
    w.onClose = (id) => {
      w.closes.push(id)
      w.live.delete(id)
      return { closed: true as const }
    }
    await restarted.close()
    await settle(40)
    assert.equal(w.closes.length, 1)
    assert.equal(w.live.size, 0)
    assert.equal(existsSync(w.dirs[0]), false)
  })
})

test('流程 G2b：建立一直沒有回應，關閉找到標題也能關掉', async () => {
  await scenario(async (w) => {
    w.onCreate = ({ title }) => {
      w.mk('w1', title)
      return new Promise(() => undefined)
    }
    const duet = createDuetChannel(w.host())
    await duet.open('Boss')
    await settle(80)
    await duet.close()
    await settle(40)
    assert.equal(w.live.size, 0)
    assert.equal(phaseOf(w), 'off')
  })
})

test('流程 G3：Orca 早回 timeout 不是確定沒開：進待確認、不顯示 openFailed，之後關閉找到並關掉', async () => {
  await scenario(async (w) => {
    w.onCreate = async ({ title }) => {
      w.mk('w1', title)
      await sleep(50)
      throw Object.assign(new Error('timed out'), { code: 'timeout' })
    }
    const duet = createDuetChannel(w.host())
    await duet.open('Boss')
    await settle(120)
    assert.equal(phaseOf(w), 'unknown')
    assert.equal(w.logs.some((l) => l.includes('openFailed')), false)
    assert.equal(existsSync(w.dirs[0]), true)
    assert.equal((await duet.close()).message, 'checkingCreate')
    await settle(40)
    assert.equal(w.live.size, 0)
    assert.equal(phaseOf(w), 'off')
  })
})

test('流程 G3b：Orca 晚回 timeout 錯誤：仍待確認，資料夾保留，不因晚到錯誤而刪', async () => {
  await scenario(async (w) => {
    w.onCreate = async ({ title }) => {
      w.mk('w1', title)
      await sleep(120)
      throw Object.assign(new Error('timed out'), { code: 'timeout' })
    }
    const duet = createDuetChannel(w.host())
    await duet.open('Boss')
    await settle(60)
    assert.equal(phaseOf(w), 'unknown')
    await settle(120)
    assert.equal(phaseOf(w), 'unknown')
    assert.equal(existsSync(w.dirs[0]), true)
    await duet.close()
    await settle(40)
    assert.equal(w.live.size, 0)
    assert.equal(phaseOf(w), 'off')
  })
})

test('流程 G4 與項目 1：先按關再按開（建立還沒回）：最後一次是開，晚成功的終端機留著用，不關', async () => {
  await scenario(
    async (w) => {
      const duet = createDuetChannel(w.host())
      await duet.open('Boss')
      await settle(60)
      await duet.close()
      assert.equal((await duet.open('Boss')).message, 'pendingCreate')
      await settle(200)
      assert.equal(w.closes.length, 0)
      assert.equal(w.live.size, 1)
      assert.equal(['confirming', 'open'].includes(phaseOf(w)), true)
    },
    (w) => {
      w.onCreate = () =>
        new Promise((resolve) => setTimeout(() => resolve({ terminalId: w.mk('w1', 'late') }), 120))
    }
  )
})

test('項目 2：關閉進行中按開：不叫使用者再按，關完自動開新的', async () => {
  await scenario(
    async (w) => {
      const duet = createDuetChannel(w.host())
      await duet.open('Boss')
      await settle(20)
      const closing = duet.close()
      assert.equal((await duet.open('Boss')).message, 'closingWillOpen')
      await closing
      await settle(150)
      assert.equal(w.creates.length, 2)
      assert.equal(w.live.size, 1)
      assert.equal(['confirming', 'open'].includes(phaseOf(w)), true)
    },
    (w) => {
      w.callTimeoutMs = 200
      w.onClose = (id) =>
        new Promise((resolve) =>
          setTimeout(() => {
            w.live.delete(id)
            w.closes.push(id)
            resolve({ closed: true as const })
          }, 80)
        )
    }
  )
})

test('項目 2：關閉失敗時，要求的開啟被清掉，不會自動開', async () => {
  await scenario(
    async (w) => {
      const duet = createDuetChannel(w.host())
      await duet.open('Boss')
      await settle(20)
      const closing = duet.close()
      await duet.open('Boss')
      await closing
      await settle(60)
      assert.equal(w.creates.length, 1)
      assert.equal(phaseOf(w), 'closeFailed')
      assert.equal(w.saved()?.openWanted, false)
    },
    (w) => {
      w.callTimeoutMs = 200
      w.onClose = (id) => {
        w.closes.push(id)
        throw Object.assign(new Error('busy'), { code: 'action_failed' })
      }
    }
  )
})

test('項目 3：程式重啟後原本的終端機還在：按開先查清單，在就切過去、不開第二個', async () => {
  await scenario(async (w) => {
    const duet = createDuetChannel(w.host())
    await duet.open('Boss')
    await settle(20)
    const restarted = createDuetChannel(w.host())
    await restarted.refresh()
    await settle(20)
    assert.equal((await restarted.open('Boss')).message, 'shown')
    await settle(20)
    assert.equal(w.creates.length, 1)
    assert.equal(phaseOf(w), 'open')
  })
})

test('項目 3：程式重啟後終端機已經不在：按開清掉資料夾並開新的', async () => {
  await scenario(async (w) => {
    const duet = createDuetChannel(w.host())
    await duet.open('Boss')
    await settle(20)
    w.live.clear()
    const restarted = createDuetChannel(w.host())
    await restarted.open('Boss')
    await settle(40)
    assert.equal(w.creates.length, 2)
    assert.equal(w.removed.length, 1)
  })
})

test('項目 4：確認按鈕：清單還看得到就拒絕、不刪；看不到才接受並刪資料夾', async () => {
  await scenario(async (w) => {
    const duet = createDuetChannel(w.host())
    await duet.open('Boss')
    await settle(20)
    // The terminal stays unread, so the restarted channel waits in "confirming" and does not move on to open.
    w.readThrows = true
    const restarted = createDuetChannel(w.host())
    await restarted.refresh()
    await settle(20)
    assert.equal((await restarted.confirmClosed()).message, 'stillThere')
    assert.equal(existsSync(w.dirs[0]), true)
    w.live.clear()
    assert.equal((await restarted.confirmClosed()).ok, true)
    assert.equal(existsSync(w.dirs[0]), false)
    assert.equal(phaseOf(w), 'off')
  })
})

test('項目 4：確認按鈕在建立還沒回（待確認無編號）：清單還看得到 nonce 就拒絕；看不到就保留資料夾轉成殘留', async () => {
  await scenario(
    async (w) => {
      const duet = createDuetChannel(w.host())
      await duet.open('Boss')
      await settle(80)
      assert.equal((await duet.confirmClosed()).message, 'stillThere')
      w.live.clear()
      assert.equal((await duet.confirmClosed()).message, 'confirmedKept')
      await settle(20)
      assert.equal(existsSync(w.dirs[0]), true)
      assert.equal(w.saved()?.residues.length, 1)
    },
    (w) => {
      w.onCreate = ({ title }) => {
        w.mk('w1', title)
        return new Promise(() => undefined)
      }
    }
  )
})

test('項目 5：關閉失敗（待確認）時按開：先查清單；還在就說明，不開', async () => {
  await scenario(async (w) => {
    const duet = createDuetChannel(w.host())
    await duet.open('Boss')
    await settle(20)
    w.onClose = (id) => {
      w.closes.push(id)
      throw Object.assign(new Error('busy'), { code: 'action_failed' })
    }
    await duet.close()
    await settle(20)
    assert.equal(phaseOf(w), 'closeFailed')
    assert.equal((await duet.open('Boss')).message, 'closeFailedStill')
    assert.equal(w.creates.length, 1)
    w.live.clear()
    assert.equal((await duet.open('Boss')).ok, true)
    await settle(40)
    assert.equal(w.creates.length, 2)
  })
})

test('項目 6：關閉逾時後晚到的關閉成功：回到未開並刪資料夾', async () => {
  await scenario(
    async (w) => {
      const duet = createDuetChannel(w.host())
      await duet.open('Boss')
      await settle(20)
      await duet.close()
      await settle(120)
      assert.equal(phaseOf(w), 'off')
      assert.equal(existsSync(w.dirs[0]), false)
    },
    (w) => {
      w.callTimeoutMs = 30
      w.onClose = (id) =>
        new Promise((resolve) =>
          setTimeout(() => {
            w.live.delete(id)
            resolve({ closed: true as const })
          }, 100)
        )
    }
  )
})

test('項目 6：建立前寫紀錄失敗：不呼叫 create，資料夾不留下', async () => {
  await scenario(
    async (w) => {
      // The first save is the open's own step, the second is the guard's record: that one must fail before any create.
      const duet = createDuetChannel(w.host())
      await duet.refresh()
      w.failSaves = 2
      assert.equal((await duet.open('Boss')).message, 'recordFailed')
      await settle(20)
      assert.equal(w.creates.length, 0)
      assert.equal(w.dirs.every((d) => !existsSync(d)), true)
    }
  )
})

test('項目 6：取得編號後寫紀錄失敗：編號留在記憶體，關閉仍能關掉它', async () => {
  await scenario(
    async (w) => {
      const duet = createDuetChannel(w.host())
      await duet.open('Boss')
      await settle(20)
      assert.equal(w.live.size, 1)
      await duet.close()
      await settle(20)
      assert.equal(w.live.size, 0)
    },
    (w) => {
      w.onCreate = ({ title }) => {
        w.failSaves = 1
        return { terminalId: w.mk('w1', title) }
      }
    }
  )
})

test('項目 6：刪資料夾失敗：狀態仍回到未開，資料夾記在待刪清單，下次開啟時刪掉', async () => {
  await scenario(async (w) => {
    const duet = createDuetChannel(w.host())
    await duet.open('Boss')
    await settle(20)
    w.removeFails = 1
    await duet.close()
    await settle(20)
    assert.equal(phaseOf(w), 'off')
    assert.equal(w.saved()?.trash.length, 1)
    assert.equal(existsSync(w.dirs[0]), true)
    await duet.open('Boss')
    await settle(20)
    assert.equal(existsSync(w.dirs[0]), false)
    assert.equal(w.saved()?.trash.length, 0)
  })
})

test('殘留：確認時還可能晚到，資料夾保留；新通道照常開，殘留的晚回應自動關掉，新通道不動', async () => {
  await scenario(
    async (w) => {
      const duet = createDuetChannel(w.host())
      await duet.open('Boss')
      await settle(80)
      w.live.clear()
      assert.equal((await duet.confirmClosed()).message, 'confirmedKept')
      assert.equal((await duet.open('Boss')).ok, true)
      await settle(20)
      assert.equal(w.creates.length, 2)
      assert.equal(existsSync(w.dirs[0]), true)
      // The old create answers now, with an id: it is closed; the new channel and its folder stay.
      resolveOld?.({ terminalId: w.mk('w1', 'late-old') })
      await settle(40)
      assert.equal(w.closes.includes('t3'), true)
      assert.equal(existsSync(w.dirs[0]), false)
      assert.equal(existsSync(w.dirs[1]), true)
      assert.equal(['confirming', 'open'].includes(phaseOf(w)), true)
    },
    (w) => {
      w.callTimeoutMs = 30
      let n = 0
      w.onCreate = ({ title }) => {
        n++
        if (n === 1) {
          w.mk('w1', title)
          return new Promise((resolve) => (resolveOld = resolve))
        }
        return { terminalId: w.mk('w1', title) }
      }
    }
  )
})

let resolveOld: ((value: { terminalId: string }) => void) | undefined

test('同名終端機：標題重複時找不到唯一編號，關閉不會誤關任何終端機', async () => {
  await scenario(async (w) => {
    w.onCreate = ({ title }) => {
      w.mk('w1', title)
      return new Promise(() => undefined)
    }
    const duet = createDuetChannel(w.host())
    await duet.open('Boss')
    await settle(80)
    const dup = w.mk('w1', [...w.live.values()][0].title)
    assert.equal((await duet.close()).message, 'checkingCreate')
    await settle(20)
    assert.equal(w.closes.length, 0)
    assert.equal(w.live.has(dup), true)
  })
})

test('清單讀不到：不關、不刪，說明無法確認', async () => {
  await scenario(async (w) => {
    const duet = createDuetChannel(w.host())
    await duet.open('Boss')
    await settle(20)
    w.listMode = 'throw'
    assert.equal((await duet.open('Boss')).message, 'cannotCheck')
    w.listMode = 'truncated'
    assert.equal((await duet.open('Boss')).message, 'cannotCheck')
    assert.equal(w.creates.length, 1)
    assert.equal(existsSync(w.dirs[0]), true)
  })
})

test('隨機事件順序（固定種子 20260629，400 步）：每一步都守住三條不變式', async () => {
  let seed = 20260629
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 2 ** 32
  }
  const pick = <T>(xs: T[]) => xs[Math.floor(rand() * xs.length)]
  await scenario(async (w) => {
    let duet = createDuetChannel(w.host())
    const badRemovals: string[] = []
    const host = w.host()
    const base = host.removeDir!
    host.removeDir = (dir) => {
      // Invariant 1: a folder is removed only when its terminal is not live, or a person confirmed it.
      if (!w.confirming && [...w.live.values()].some((t) => dirOf(t) === dir)) badRemovals.push(dir)
      // Invariant 3: the persisted channel or residue folder is never removed.
      const saved = w.saved()
      if (saved?.rec?.dir === dir || saved?.residues.some((r) => r.dir === dir)) badRemovals.push('in-use:' + dir)
      base(dir)
    }
    duet = createDuetChannel(host)
    const actions = ['open', 'close', 'confirm', 'restart', 'mode-create', 'mode-close', 'mode-list', 'user-delete', 'wait']
    for (let step = 0; step < 400; step++) {
      const action = pick(actions)
      if (action === 'open') await duet.open('Boss')
      if (action === 'close') {
        const before = w.saved()?.rec?.id ?? null
        const message = (await duet.close()).message
        // Invariant 2: a close that reports closed means the channel's terminal is not live.
        if (message === 'closed' && before && w.live.has(before)) badRemovals.push('closed-but-live:' + before)
      }
      if (action === 'confirm') {
        w.confirming = true
        await duet.confirmClosed()
        w.confirming = false
      }
      if (action === 'restart') duet = createDuetChannel(host)
      if (action === 'mode-create') {
        const mode = Math.floor(rand() * 4)
        w.onCreate = ({ title }) => {
          if (mode === 0) return { terminalId: w.mk('w1', title) }
          if (mode === 1) return new Promise(() => undefined)
          if (mode === 2) throw Object.assign(new Error('refused'), { code: 'not_permitted' })
          return new Promise((resolve) => setTimeout(() => resolve({ terminalId: w.mk('w1', title) }), 40))
        }
      }
      if (action === 'mode-close') {
        const mode = Math.floor(rand() * 3)
        w.onClose = (id) => {
          w.closes.push(id)
          if (mode === 0) {
            w.live.delete(id)
            return { closed: true as const }
          }
          if (mode === 1) throw Object.assign(new Error('busy'), { code: 'action_failed' })
          return new Promise(() => undefined)
        }
      }
      if (action === 'mode-list') w.listMode = pick(['ok', 'ok', 'throw', 'truncated'] as const)
      if (action === 'user-delete' && w.live.size) w.live.delete(pick([...w.live.keys()]))
      await settle(rand() < 0.5 ? 0 : 35)
    }
    assert.deepEqual(badRemovals, [])
    // Invariant 4: never two live terminals with the same title.
    const titles = [...w.live.values()].map((t) => t.title)
    assert.equal(new Set(titles).size, titles.length)
  })
})

function dirOf(t: { command: string }): string {
  const match = /--settings "([^"]+)"/.exec(t.command)
  return match ? match[1].replace(/\/settings\.json$/, '') : ''
}

test('每次寫入的面板資料只含 state、confirm、notice 三個欄位', async () => {
  await scenario(async (w) => {
    const duet = createDuetChannel(w.host())
    await duet.open('Boss')
    await settle(20)
    for (const panel of w.panels) {
      assert.deepEqual(Object.keys(panel).sort(), ['confirm', 'notice', 'state'])
    }
  })
})

test('資料夾寫不出來：不開終端機，回報 openFailed', async () => {
  await scenario(async (w) => {
    const host = w.host()
    host.writeGuard = () => {
      throw new Error('disk full')
    }
    const duet = createDuetChannel(host)
    assert.equal((await duet.open('Boss')).message, 'openFailed')
    assert.equal(w.creates.length, 0)
    assert.equal(phaseOf(w), 'off')
  })
})

test('被竄改的待刪清單：拒絕刪除不是守衛資料夾的路徑，也不刪真的資料夾', async () => {
  await scenario(async (w) => {
    // Not prefixed: a folder named like a guard folder, directly in the temp folder, would be one.
    const victim = join(tmpdir(), 'duet-victim-' + Math.random().toString(36).slice(2))
    mkdirSync(victim)
    writeFileSync(join(victim, 'keep.txt'), 'keep')
    try {
      w.store.set(KEY, JSON.stringify({ phase: 'off', rec: null, openWanted: false, residues: [], trash: [victim, join(tmpdir(), 'not-ours'), ''], preparing: null }))
      const duet = createDuetChannel(w.host())
      await duet.close()
      await settle(10)
      assert.equal(existsSync(join(victim, 'keep.txt')), true)
      assert.equal(w.removed.length, 0)
      assert.ok(w.logs.some((m) => m.includes('refused')))
    } finally {
      rmSync(victim, { recursive: true, force: true })
    }
  })
})

// ---- Round ten: the four timing issues, at the flow level ----

test('項目2：settings 讀取中按關閉：開啟取消，不建立終端機，回報 openCancelled', async () => {
  await scenario(async (w) => {
    w.callTimeoutMs = 5000
    const h = w.host()
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const base = h.call
    h.call = async (method, params) => {
      if (method === 'settings.get') await gate
      return base(method, params)
    }
    const duet = createDuetChannel(h)
    const opening = duet.open('Boss')
    await settle(10)
    const closed = await duet.close()
    release()
    const opened = await opening
    await settle(60)
    assert.equal(closed.message, 'nothingToClose')
    assert.equal(opened.message, 'openCancelled')
    assert.equal(opened.ok, false)
    assert.deepEqual(w.creates, [])
    assert.equal(w.live.size, 0)
    assert.equal(phaseOf(w), 'off')
  })
})

test('項目3：防護資料夾寫入中按關閉：不建立終端機，資料夾移除', async () => {
  await scenario(async (w) => {
    const h = w.host()
    const base = h.writeGuard!
    let duet!: ReturnType<typeof createDuetChannel>
    let closing = null as Promise<unknown> | null
    h.writeGuard = (boss, orca) => {
      const made = base(boss, orca)
      closing = duet.close()
      return made
    }
    duet = createDuetChannel(h)
    await duet.open('Boss')
    await closing
    await settle(60)
    assert.deepEqual(w.creates, [])
    assert.equal(w.live.size, 0)
    assert.equal(phaseOf(w), 'off')
    assert.equal(w.dirs.every((dir) => !existsSync(dir)), true)
  })
})

test('項目4：殘留的關閉失敗、清單已沒有（在 Orca 手動關掉）：殘留與資料夾都移除', async () => {
  await scenario(async (w) => {
    w.onCreate = (p) => new Promise((resolve) => setTimeout(() => resolve({ terminalId: w.mk('w1', p.title) }), 60))
    w.onClose = (id) => {
      w.closes.push(id)
      w.live.delete(id)
      throw Object.assign(new Error('busy'), { code: 'action_failed' })
    }
    const duet = createDuetChannel(w.host())
    await duet.open('Boss')
    await settle(5)
    await duet.confirmClosed()
    assert.equal(w.saved()?.residues.length, 1)
    await settle(150)
    assert.equal(w.closes.length, 1)
    assert.equal(w.saved()?.residues.length, 0)
    assert.equal(w.dirs.every((dir) => !existsSync(dir)), true)
  })
})

test('項目4：重啟後殘留有編號但終端機已不在：先查清單，不在就清掉殘留與資料夾，不再關', async () => {
  await scenario(async (w) => {
    const made = writeGuardDir('Boss', 'C:/fake/orca.exe')
    w.dirs.push(made.dir)
    w.store.set(
      KEY,
      JSON.stringify({
        phase: 'off',
        rec: null,
        openWanted: false,
        residues: [{ nonce: 'cccccccc', dir: made.dir, ws: 'w1', id: 't9', outstanding: false, since: Date.now(), closeFailed: true, closedId: null }],
        trash: [],
        preparing: null
      })
    )
    const duet = createDuetChannel(w.host())
    await duet.close()
    await settle(60)
    assert.deepEqual(w.closes, [])
    assert.equal(w.saved()?.residues.length, 0)
    assert.equal(existsSync(made.dir), false)
  })
})

/** One random sequence: answers arrive late and out of order (jitter on settings, workspace, list and create), and
 *  after everything has answered, the last user action decides what the state must show. */
async function runSequence(seed: number, steps: number): Promise<{ seed: number; bad: string[] }> {
  let s = seed
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
  const pick = <T>(xs: T[]) => xs[Math.floor(rand() * xs.length)]
  const bad: string[] = []
  let last = null as { kind: 'open' | 'close'; ok: boolean; mark?: number } | null
  const trace: string[] = []
  const logs: string[] = []
  /** A confirm that dropped a record whose terminal was still live: the person's confirm is trusted (see the report). */
  let trusted = false
  await scenario(async (w) => {
    w.callTimeoutMs = 10
    const base = w.host()
    const baseRemove = base.removeDir!
    const checkedRemove = (dir: string) => {
      if (!w.confirming && [...w.live.values()].some((t) => dirOf(t) === dir)) bad.push('live-removed:' + dir)
      const saved = w.saved()
      if (saved?.rec?.dir === dir || saved?.residues.some((r) => r.dir === dir)) bad.push('in-use:' + dir)
      baseRemove(dir)
    }
    const baseCall = base.call
    const jitteredCall = async (method: string, params?: unknown) => {
      if (['settings.get', 'workspace.list', 'terminal.list', 'terminal.create'].includes(method)) await sleep(Math.floor(rand() * 4))
      return baseCall(method, params)
    }
    // A restart ends the old process: its host calls fail from then on, and its pending creates never reach Orca.
    let gen = 0
    const hostFor = (g: number): DuetHost => ({
      ...base,
      call: async (method, params) => {
        if (g !== gen) throw new Error('process ended')
        return jitteredCall(method, params)
      },
      storageSet: async (key, value) => {
        if (g !== gen) throw new Error('process ended')
        return base.storageSet(key, value)
      },
      post: (panel) => {
        if (g === gen) base.post(panel)
      },
      removeDir: (dir) => {
        if (g === gen) checkedRemove(dir)
      }
    })
    let duet = createDuetChannel(hostFor(gen))
    const actions = ['open', 'open', 'close', 'close', 'confirm', 'restart', 'mode-create', 'mode-close', 'mode-list', 'user-delete', 'wait']
    for (let step = 0; step < steps; step++) {
      const action = pick(actions)
      if (action === 'open') {
        const mark = w.logs.length
        const r = await duet.open('Boss')
        last = { kind: 'open', ok: r.ok, mark }
        trace.push(`${step} open=${r.message} phase=${w.saved()?.phase ?? 'off'}`)
      }
      if (action === 'close') {
        const before = w.saved()?.rec?.id ?? null
        const r = await duet.close()
        last = { kind: 'close', ok: r.ok }
        trace.push(`${step} close=${r.message} phase=${w.saved()?.phase ?? 'off'}`)
        if (r.message === 'closed' && before && w.live.has(before)) bad.push('closed-but-live:' + before)
      }
      if (action === 'confirm') {
        const before = w.saved()?.rec?.id ?? null
        w.confirming = true
        await duet.confirmClosed()
        w.confirming = false
        if (before && w.live.has(before) && w.saved()?.rec == null) trusted = true
        last = null
      }
      if (action === 'restart') {
        gen++
        duet = createDuetChannel(hostFor(gen))
        last = null
      }
      if (action === 'mode-create') {
        const mode = Math.floor(rand() * 4)
        w.onCreate = ({ title }) => {
          const g = gen
          if (mode === 0) return { terminalId: w.mk('w1', title) }
          if (mode === 1) return new Promise(() => undefined)
          if (mode === 2) throw Object.assign(new Error('refused'), { code: 'not_permitted' })
          return new Promise((resolve) => setTimeout(() => {
            if (g === gen) resolve({ terminalId: w.mk('w1', title) })
          }, 40))
        }
      }
      if (action === 'mode-close') {
        const mode = Math.floor(rand() * 3)
        w.onClose = (id) => {
          w.closes.push(id)
          if (mode === 0) {
            w.live.delete(id)
            return { closed: true as const }
          }
          if (mode === 1) throw Object.assign(new Error('busy'), { code: 'action_failed' })
          return new Promise(() => undefined)
        }
      }
      if (action === 'mode-list') w.listMode = pick(['ok', 'ok', 'throw', 'truncated'] as const)
      if (action === 'user-delete' && w.live.size) {
        w.live.delete(pick([...w.live.keys()]))
        if (last?.kind === 'open') last = null
      }
      trace.push(`${step} ${action} gen=${gen} rec=${w.saved()?.rec?.id ?? '-'} live=${[...w.live.keys()].join(',') || '-'}`)
      await settle(rand() * 8)
    }
    // Every answer comes back promptly from here on.
    w.onCreate = ({ title }) => ({ terminalId: w.mk('w1', title) })
    w.onClose = (id) => {
      w.closes.push(id)
      if (!w.live.has(id)) throw Object.assign(new Error('not found'), { code: 'action_failed' })
      w.live.delete(id)
      return { closed: true as const }
    }
    w.listMode = 'ok'
    await settle(80)
    logs.push(...w.logs)
    const saved = w.saved()
    const pending = saved !== null && ['closeFailed', 'unknown', 'confirming'].includes(saved.phase)
    const residueIds = new Set((saved?.residues ?? []).map((r) => (r as { id: string | null }).id).filter(Boolean))
    if (last?.kind === 'close' && !trusted) {
      const left = [...w.live.values()].filter((t) => !residueIds.has(t.id)).map((t) => t.id)
      if (left.length && !pending) bad.push('close-left-open:' + left.join(',') + ':' + (saved?.phase ?? 'off'))
    }
    // An open that is not shown must be explained: some warning was logged after the open started.
    if (last?.kind === 'open' && last.ok && (saved?.phase ?? 'off') !== 'open' && !(w.logs.length > (last.mark ?? 0))) bad.push('open-not-open:' + (saved?.phase ?? 'off'))
  })
  if (bad.length) bad.push('trace: ' + trace.join(' | '), 'logs: ' + logs.join(' ; '))
  return { seed, bad }
}

test('隨機事件順序 200 個固定種子：答案延遲與亂序，最後一次動作的結果必須成立', async () => {
  const failures: { seed: number; bad: string[] }[] = []
  for (let i = 0; i < 200; i++) {
    const result = await runSequence(1000 + i * 7919, 16)
    if (result.bad.length) failures.push(result)
  }
  assert.deepEqual(failures, [])
})
