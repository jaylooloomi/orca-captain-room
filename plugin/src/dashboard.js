const root = document.querySelector('main'),
  zh = navigator.language.startsWith('zh'),
  t = (a, b) => (zh ? a : b)
document.documentElement.lang = zh ? 'zh-Hant' : 'en'
const modes = [t('群組模式', 'Groups'), t('全員模式', 'Everyone'), t('專案模式', 'Projects')]
const labels = {
  all: t('全部', 'All'),
  'needs-you': t('等我回覆', 'Needs me'),
  failed: t('失敗', 'Failed'),
  'in-progress': t('進行中', 'Working'),
  done: t('剛完成', 'Recent')
}
const unknown = t('未標示 Bot', 'Unassigned bot'),
  noProject = t('未標示專案', 'No project'),
  empty = t('目前沒有項目', 'Nothing here yet'),
  create = t('請先在 Orca 建立第一個群組', 'Create your first group in Orca'),
  settings = t('設定', 'Settings')
const pictures = new Map(),
  pending = new Set()
let snap,
  bots = [],
  prefs,
  draft,
  step = 1,
  mode = 0,
  filter = 'all',
  active = '',
  seen = {},
  problem = '',
  retry = 0,
  timer,
  busy = false,
  again = false
let beat,
  hidden = false,
  pendingForm = false
function el(tag, parent, cls = '', text = '') {
  const n = document.createElement(tag)
  n.className = cls
  n.textContent = text
  parent.append(n)
  return n
}
function label(parent, text, cls = '') {
  const n = el('span', parent, cls, text)
  n.title = text
  return n
}
function btn(parent, name, action, cls = '', selected) {
  const n = el('button', parent, cls)
  n.type = 'button'
  n.title = name
  n.setAttribute('aria-label', name)
  if (selected !== undefined) n.setAttribute('aria-pressed', selected)
  if (action) n.onclick = action
  else n.disabled = true
  if (name) label(n, name)
  return n
}
function avatar(parent, b) {
  const k = b?.avatarKey,
    src = k?.startsWith('mascot:') ? icons[k.slice(7)] : pictures.get(k)
  if (typeof src === 'string') {
    const img = el('img', parent)
    img.alt = ''
    img.src = src
    return img
  }
  const icon = el('span', parent, 'icon', '🤖')
  if (k && !k.startsWith('mascot:')) icon.dataset.picture = k
  return icon
}
async function photos() {
  for (const b of bots) {
    const k = b.avatarKey
    if (!k || k.startsWith('mascot:') || pending.has(k) || pictures.has(k)) continue
    pending.add(k)
    try {
      const r = await orca.plugin.request('captain.avatar', { botId: b.id })
      if (r.dataUrl) {
        pictures.set(k, r.dataUrl)
        document.querySelectorAll('[data-picture]').forEach((n) => {
          if (n.dataset.picture === k) n.replaceWith(avatar(document.createDocumentFragment(), b))
        })
      }
    } catch {
    } finally {
      pending.delete(k)
    }
  }
}
function warn(message) {
  problem = message
  const a = root.querySelector('aside')
  if (a) a.textContent = message
}
const stamp = (m) => JSON.stringify([m.key, m.updatedAt])
async function openTarget(target, m) {
  try {
    const r = await orca.plugin.request('captain.open', target)
    if (!r.ok) return warn(t(r.message, 'Could not open conversation'))
    active = target.kind === 'bot' ? target.botName : ''
    if (m?.status === 'done') {
      const recent = new Set(snap.mail.filter((row) => row.status === 'done').map(stamp))
      seen = Object.fromEntries(Object.entries(seen).filter(([key]) => recent.has(key)))
      seen[stamp(m)] = true
      await orca.storage.set('seen', seen)
    }
    problem =
      r.message?.includes('工作區') && target.kind === 'worker'
        ? t(r.message, 'Only the workspace opened, not the worker conversation.')
        : ''
    render()
  } catch {
    warn(t('開啟或儲存失敗', 'Could not open or save'))
  }
}
function person(parent, b, pin = false) {
  const n = btn(
    parent,
    b.reachable === false ? t('不在 Bot 清單的成員', 'Unavailable member') : b.name,
    b.reachable ? () => openTarget({ kind: 'bot', botName: b.name }) : null,
    pin ? '' : 'flat person',
    pin ? active === b.name : undefined
  )
  n.prepend(avatar(n, b))
}
function tasks(parent, rows) {
  for (const w of rows)
    btn(
      parent,
      (w.state === 'working' ? '◐ ' : '● ') + w.title + (w.agent ? ' · ' + w.agent : ''),
      () =>
        openTarget({
          kind: 'worker',
          sessionId: w.sessionId,
          worktreeId: w.worktreeId,
          botName: w.botName
        }),
      'flat task ' + (w.state === 'working' ? '' : 'needs-you')
    )
}
function card(parent, name, fn) {
  const a = el('article', parent)
  if (fn) btn(a, name, fn, 'flat heading')
  else label(el('h3', a), name)
  return a
}
function tree(parent) {
  const columns = el('div', parent, 'columns')
  const people = [...bots]
  if (snap.unassigned.length) people.push({ name: unknown, workers: snap.unassigned })
  if (mode === 0) {
    if (!snap.groups.length) el('p', columns, '', create)
    for (const g of snap.groups) {
      const a = card(columns, g.name, () =>
        openTarget({
          kind: 'group',
          name: g.name,
          folderWorkspaceId: g.folderWorkspaceId
        })
      )
      for (const b of g.members) {
        person(a, b)
        tasks(a, b.workers)
      }
    }
    if (snap.unassigned.length) tasks(card(columns, unknown), snap.unassigned)
  } else if (mode === 1) {
    for (const b of people.sort((a, b) => Number(!a.workers.length) - Number(!b.workers.length))) {
      const a = el('article', columns, b.workers.length ? '' : 'muted')
      person(a, b)
      for (const p of new Set(b.workers.map((w) => w.project || noProject))) {
        label(el('div', a, 'project'), p)
        tasks(
          a,
          b.workers.filter((w) => (w.project || noProject) === p)
        )
      }
    }
  } else {
    const projects = new Map((snap.projects || []).map((p) => [p, new Map()]))
    for (const b of people)
      for (const w of b.workers) {
        const p = w.project || noProject
        if (!projects.has(p)) projects.set(p, new Map())
        const map = projects.get(p)
        if (!map.has(b)) map.set(b, [])
        map.get(b).push(w)
      }
    for (const [p, map] of projects)
      if (map.size) {
        const a = card(columns, p)
        for (const [b, rows] of map) {
          person(a, b)
          tasks(a, rows)
        }
      }
    for (const [p, map] of projects) if (!map.size) label(el('div', columns, 'muted'), p)
  }
  if (!columns.childElementCount) el('p', columns, '', empty)
}
function inbox() {
  const foot = el('footer', root),
    nav = el('nav', foot),
    list = el('div', foot, 'list')
  const mail = snap.mail.filter((m) => {
    if (m.status === 'failed') return m.settledAt == null || Date.now() - m.settledAt <= 604800000
    return m.status !== 'done' || (prefs.done && Date.now() - m.updatedAt < 86400000)
  })
  if (filter === 'failed' && !mail.some((m) => m.status === 'failed')) filter = 'all'
  for (const [k, title] of Object.entries(labels)) {
    const count = mail.filter((m) => m.status === k).length
    if ((k === 'failed' && !count) || (k === 'done' && !prefs.done)) continue
    const n = btn(
      nav,
      title,
      () => {
        filter = k
        list.scrollTop = 0
        render()
      },
      'flat',
      filter === k
    )
    if (k === 'needs-you' && snap.countStatus !== 'live') {
      const value = snap.countStatus === 'stale' ? count + t(' 舊', ' old') : '?'
      el('span', n, '', value)
      n.setAttribute('aria-description', value)
    } else if (count) el(k === 'needs-you' ? 'b' : 'span', n, '', count)
  }
  for (const m of mail) {
    if (filter !== 'all' && filter !== m.status) continue
    const b = bots.find((b) => b.name === m.botName),
      name = m.botName === '未標示 Bot' ? unknown : m.botName
    const title = [labels[m.status], name, m.text, m.project, m.agent].filter(Boolean).join(' · ')
    const row = btn(
      list,
      '',
      m.open ? () => openTarget(m.open, m) : null,
      'flat row ' + m.status +
        (m.status === 'needs-you' && snap.countStatus === 'live' ? ' live' : '') +
        (m.status === 'done' && seen[stamp(m)] ? ' muted' : '')
    )
    row.title = title
    row.setAttribute('aria-label', title)
    el('i', row, '', { 'needs-you': '●', failed: '×', 'in-progress': '◐', done: '✓' }[m.status])
    avatar(row, b)
    label(row, name + '：' + m.text).title = title
    label(row, m.project || '—', 'meta')
    label(row, m.agent || '—', 'meta')
  }
  if (!list.childElementCount)
    el('p', list, '', snap.countStatus === 'unknown' ? t('資料不完整', 'Incomplete data') : empty)
}
function setup() {
  pendingForm = false
  const f = el('form', root)
  f.onsubmit = (e) => e.preventDefault()
  const names = [
    settings,
    t('選大副', 'Choose first mate'),
    t('確認部門', 'Confirm groups'),
    t('進入船長室', 'Enter CaptainRoom')
  ]
  el('h2', f, '', (step ? step + ' / 3 · ' : '') + names[step])
  if (step <= 1) {
    const select = el('select', f)
    select.setAttribute('aria-label', names[1])
    select.add(new Option(names[1], ''))
    for (const b of bots) select.add(new Option(b.name, b.id))
    select.value = draft.lead
    select.onchange = () => {
      draft.lead = select.value
      render()
    }
    if (!bots.length) el('p', f, '', t('請先在 Orca 建立 Bot', 'Create a bot in Orca'))
  }
  if (!step || step === 2) {
    el('h3', f, '', t('Orca 群組', 'Orca groups'))
    if (!snap.groups.length) el('p', f, '', create)
    for (const g of snap.groups) el('p', f, '', g.name + ' · ' + g.members.map((b) => b.name).join(', '))
  }
  function check(name, value, change, b) {
    const l = el('label', f),
      c = el('input', l)
    c.type = 'checkbox'
    c.checked = value
    c.onchange = () => {
      change(c.checked)
      if (pendingForm) render()
    }
    if (b) avatar(l, b)
    label(l, name)
  }
  if (!step || step === 3) {
    btn(f, t('全部顯示', 'Show all'), () => {
      Object.assign(draft, { everyone: true, projects: true, done: true })
      render()
    })
    for (const [i, key] of ['everyone', 'projects', 'done'].entries())
      check([modes[1], modes[2], labels.done][i], draft[key], (v) => (draft[key] = v))
    if (!step) {
      el('h3', f, '', t('固定 Bot', 'Pin bots'))
      for (const b of bots)
        if (b.id !== draft.lead)
          check(
            b.name,
            draft.pins.includes(b.id),
            (v) => (draft.pins = v ? [...draft.pins, b.id] : draft.pins.filter((id) => id !== b.id)),
            b
          )
    }
  }
  if (step > 1)
    btn(f, t('上一步', 'Back'), () => {
      step--
      render()
    })
  if (!step)
    btn(f, t('取消', 'Cancel'), () => {
      draft = null
      render()
    })
  const next = btn(
    f,
    !step ? t('儲存', 'Save') : step === 3 ? names[3] : t('下一步', 'Next'),
    async () => {
      if (!bots.some((b) => b.id === draft.lead)) {
        if (step) step = 1
        render()
        return
      }
      if (step && step < 3) {
        step++
        render()
        return
      }
      try {
        await orca.storage.set('preferences', draft)
        if (!prefs || prefs.lead !== draft.lead) active = bots.find((b) => b.id === draft.lead)?.name || ''
        prefs = draft
        draft = null
        mode = 0
        filter = 'all'
        render()
      } catch {
        warn(t('設定儲存失敗', 'Could not save settings'))
      }
    },
    '',
    true
  )
  next.disabled = !bots.some((b) => b.id === draft.lead)
}
function render() {
  const old = [...root.querySelectorAll('section,.list,form,header')].map((n) => n.scrollTop)
  const index = [...root.querySelectorAll('button,select,input')].indexOf(document.activeElement)
  root.replaceChildren()
  el(
    'aside',
    root,
    'alert',
    problem || (snap?.notice ? t(snap.notice, 'Some data is unavailable or out of date') : '')
  ).setAttribute('role', 'status')
  if (!snap) {
    if (!problem) el('p', root, '', t('讀取中…', 'Loading…'))
    return
  }
  if (draft) setup()
  else {
    const h = el('header', root)
    el('small', h, '', t('固定在最上面（自己勾選）', 'Pinned bots'))
    const pins = el('div', h, 'pins')
    if (snap.botsReady && !bots.some((b) => b.id === prefs.lead)) {
      btn(pins, t('找不到大副，重新選擇', 'First mate missing. Choose again'), () => {
        draft = structuredClone(prefs)
        step = 0
        render()
      })
    }
    for (const id of new Set([prefs.lead, ...prefs.pins])) {
      const b = bots.find((b) => b.id === id)
      if (b) person(pins, b, true)
    }
    const s = btn(
      pins,
      '⚙',
      () => {
        draft = structuredClone(prefs)
        step = 0
        render()
      },
      'flat'
    )
    s.title = settings
    s.setAttribute('aria-label', settings)
    s.style.marginLeft = 'auto'
    const nav = el('nav', root)
    modes.forEach((name, i) => {
      if ([true, prefs.everyone, prefs.projects][i])
        btn(
          nav,
          name,
          () => {
            mode = i
            root.querySelector('section').scrollTop = 0
            render()
          },
          '',
          mode === i
        )
    })
    tree(el('section', root))
    inbox()
  }
  root.querySelectorAll('section,.list,form,header').forEach((n, i) => (n.scrollTop = old[i] || 0))
  root.querySelectorAll('button,select,input')[index]?.focus({ preventScroll: true })
}
function backgroundRender() {
  if (!draft || !root.querySelector('form')) return render()
  pendingForm = true
  root.querySelector('aside').textContent =
    problem || (snap?.notice ? t(snap.notice, 'Some data is unavailable or out of date') : '')
  // A failed first read can leave an empty selector. Let the user request fresh options.
  const form = root.querySelector('form')
  if (
    !form.querySelector('.reload') &&
    bots.some((b) => ![...form.querySelectorAll('option')].some((o) => o.value === b.id)) &&
    form.querySelector('select')
  )
    btn(form, t('更新名單', 'Update list'), render, 'reload')
}
async function refresh() {
  if (hidden || timer != null) return
  if (busy) {
    again = true
    return
  }
  busy = true
  try {
    if (!prefs && !draft) {
      prefs = await orca.storage.get('preferences')
      seen = (await orca.storage.get('seen')) || {}
      if (!prefs)
        draft = {
          lead: '',
          pins: [],
          everyone: false,
          projects: false,
          done: false
        }
    }
    snap = await orca.plugin.request('captain.snapshot')
    bots = snap.bots || []
    if (!active && prefs && retry === 0 && !root.querySelector('header'))
      active = bots.find((b) => b.id === prefs.lead)?.name || ''
    problem = ''
    retry = 0
    backgroundRender()
    void photos()
  } catch {
    problem = t('讀取失敗，稍後重試', 'Read failed, retrying')
    backgroundRender()
    if (!hidden)
      timer = setTimeout(
        () => {
          timer = null
          return refresh()
        },
        Math.min(60000, 5000 * 2 ** retry++)
      )
  } finally {
    busy = false
    if (again) {
      again = false
      void refresh()
    }
  }
}
orca.plugin.on('captain.changed', refresh)
async function heartbeat() {
  if (hidden) return
  if (!draft && snap?.mail.some((m) => m.status === 'done' || m.status === 'failed')) render()
  try {
    const r = await orca.plugin.request('captain.heartbeat')
    if (problem || !snap || snap.version !== r.version) return refresh()
    else {
      void photos()
    }
  } catch {
    warn(t('連線中斷，資料可能已過期', 'Disconnected, data may be stale'))
  }
}
function pause() {
  hidden = true
  clearInterval(beat)
  clearTimeout(timer)
  timer = null
}
function resume() {
  if (!hidden && beat) return
  hidden = false
  beat = setInterval(heartbeat, 60000)
  void refresh()
}
window.addEventListener('pagehide', pause)
window.addEventListener('pageshow', () => {
  if (!document.hidden) resume()
})
document.addEventListener('visibilitychange', () => (document.hidden ? pause() : resume()))
if (!document.hidden) resume()
