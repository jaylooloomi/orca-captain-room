const root = document.querySelector('main')
const hostLanguage = () => language(orca.locale || navigator.language || 'en')
const locale = hostLanguage()
const t = key => messages[key][languages.indexOf(locale)]
const traditional = locale === 'zh-Hant'
document.documentElement.lang = locale
const modes = [t('Departments'), t('Everyone'), t('Projects')]
const labels = {
  all: t('All'),
  'needs-you': t('Needsme'),
  failed: t('Failed'),
  'in-progress': t('Working'),
  done: t('Recent')
}
const crewName = t('Freecrew'),
  crewHint = t('AgentwithoutaresponsibleBot'),
  noProject = t('Noproject'),
  empty = t('Nothinghereyet'),
  create = t('CreateyourfirstgroupinOrca'),
  settings = t('Settings')
const pictures = new Map(),
  pending = new Set(),
  retries = new Map()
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
// Duet channel badge on the first mate's avatar, like a notification dot: off (grey), starting (accent),
// ready (green), waiting for an answer in the terminal (amber), failed (red).
// The avatar still opens the first mate; the badge opens the channel or shows its terminal.
let duetState = 'starting'
let duetCanClose = false
const duetLook = (s) =>
  s === 'ready' ? ['ready', 'DuetReady']
    : s === 'starting' ? ['starting', 'DuetStarting']
      : s === 'inspect' ? ['waiting', 'DuetInspect']
      : s === 'trustMenu' || s === 'trust' || s === 'consent' || s === 'spawn' ? ['waiting', 'DuetWaiting']
        : s === 'missing' || s === 'old' ? ['failed', 'DuetFailed']
          : ['off', 'DuetOff']
// The reason a click could not open the channel (for example, no workspace set). It is shown on its own row under
// the header, in a live region (.duetReason), and it is cleared when the badge changes or the next click succeeds.
// The row also shows a notice the worker sends (duetNotice) and, when the worker asks for it, a button that confirms
// the person closed the Duet terminal in Orca (duetConfirm: 'delete' | 'keep').
let duetFailure = ''
let duetNotice = null
let duetConfirm = null
const duetNoticeCodes = ['damaged','DuetFailed','loadFailed','closing','pendingCreate','cannotCheck','tracked','kept','saveWarning','residueKept', 'residueCloseFailed', 'closeFailed', 'createUnknown', 'closeUnknown']
// Texts for the reason row come from messages.js by code; a missing code shows nothing rather than a wrong text.
const duetMessage = (code) => (Object.hasOwn(messages, code) ? t(code) ?? '' : '')
function paintDuet(n) {
  const [look, key] = duetNotice === 'closeFailed' ? ['failed','closeFailed']
    : duetNotice && duetState === 'starting' && duetNotice !== 'tracked' ? ['starting',duetNotice]
      : duetLook(duetState)
  n.dataset.duet = look
  n.dataset.tip = t(key)
  n.setAttribute('aria-label', n.dataset.tip)
}
function paintReason(note) {
  const notice = duetNotice ? duetMessage(duetNotice) : ''
  const guide = { trustMenu: 'DuetMenu', trust: 'DuetType', consent: 'DuetType', spawn: 'DuetSpawn', inspect: 'DuetInspect' }[duetState]
  const hint = guide && !duetNotice ? t(guide) : ''
  const text = [...new Set([notice, duetFailure, hint].filter(Boolean))].join(' ')
  note.classList.toggle('alert', !!(notice || duetFailure) && duetNotice !== 'closing')
  if (!duetConfirm) {
    if (!text && duetCanClose && note.childElementCount === 1 && note.firstElementChild.matches('.duetClose')) return
    note.replaceChildren()
    if (text) el('span', note, '', text)
    if (duetCanClose) btn(note, t('Close'), () => duetRequest('close'), 'duetClose')
    return
  }
  if (!note.querySelector('.duetConfirm')) {
    note.replaceChildren()
    el('span', note, 'duetStatus')
    if (duetCanClose) btn(note, t('Close'), () => duetRequest('close'), 'duetClose')
    btn(note, duetMessage('confirmDelete'), () => duetRequest('confirmClosed'), 'duetConfirm')
    el('span', note, 'duetConfirmNote', duetMessage('confirmDeleteNote'))
  }
  note.querySelector('.duetStatus').textContent = text
}
function repaintDuet() {
  for (const n of document.querySelectorAll('.duetBadge')) paintDuet(n)
  for (const note of document.querySelectorAll('.duetReason')) paintReason(note)
}
let duetGeneration = 0
function setDuet(payload) {
  if (!payload || typeof payload.state !== 'string') return
  if (payload.state !== duetState || ('notice' in payload && payload.notice !== duetNotice) ||
      ('confirm' in payload && payload.confirm !== duetConfirm)) {
    duetFailure = ''
    duetGeneration++
  }
  duetState = payload.state
  if ('canClose' in payload) duetCanClose = payload.canClose
  else if (duetState === 'off') duetCanClose = false
  if ('confirm' in payload) duetConfirm = payload.confirm === 'delete' || payload.confirm === 'keep' ? payload.confirm : null
  if ('notice' in payload) duetNotice = duetNoticeCodes.includes(payload.notice) ? payload.notice : null
  repaintDuet()
}
let duetClick = 0
async function duetRequest(action, params) {
  const click = ++duetClick
  try {
    const r = await orca.plugin.request('captain.duet.' + action, params)
    if (click !== duetClick) return
    setDuet(r)
    duetFailure = r && r.ok === false && typeof r.text === 'string' ? r.text : ''
  } catch {
    if (click === duetClick) duetFailure = duetMessage('cannotCheck')
  }
  repaintDuet()
}
// The worker remembers the first mate, so the command palette can open the channel with the same boss bot.
let duetRememberedMate = ''
function rememberDuetMate(firstMate) {
  if (!firstMate || firstMate === duetRememberedMate) return
  duetRememberedMate = firstMate
  void orca.plugin.request('captain.duet.firstMate', { firstMate }).catch(() => {})
}
// The badge sits on the first mate's avatar. It is a sibling of the avatar button inside the same chip, so it never
// nests one button in another.
function duetBadge(chip, firstMate) {
  rememberDuetMate(firstMate)
  const n = btn(chip, '', () => duetRequest('open', { firstMate }), 'duetBadge')
  el('i', n, 'duetDot').append(glyph('claude'))
  paintDuet(n)
  return n
}
// 只解析隨外掛附帶的靜態 SVG，名稱與提示文字不插入標記。
const templates = new Map()
let gradientId = 0
function glyph(name) {
  if (!templates.has(name)) {
    const template = document.createElement('template')
    template.innerHTML = glyphs[name]
    templates.set(name, template.content.firstElementChild)
  }
  const svg = templates.get(name).cloneNode(true)
  svg.dataset.icon = name
  svg.setAttribute('aria-hidden', 'true')
  if (name === 'omp') {
    const id = 'omp' + ++gradientId
    svg.querySelector('linearGradient').id = id
    svg.querySelector('path').setAttribute('fill', 'url(#' + id + ')')
  }
  return svg
}

const agentNames = new Map(Object.entries({
  "aider": "Aider",
  "amp": "Amp",
  "ante": "Ante",
  "antigravity": "Antigravity",
  "aug": "Auggie",
  "autohand": "Autohand Code",
  "claude": "Claude",
  "claude-agent-teams": "Claude Agent Teams",
  "cline": "Cline",
  "codebuddy": "CodeBuddy",
  "codebuff": "Codebuff",
  "codex": "Codex",
  "command-code": "Command Code",
  "continue": "Continue",
  "copilot": "GitHub Copilot",
  "crush": "Charm",
  "cursor": "Cursor",
  "devin": "Devin",
  "droid": "Droid",
  "dsb": "DeepSeek Harness",
  "dsh": "DeepSeek Harness",
  "freebuff": "Freebuff",
  "gemini": "Gemini",
  "goose": "Goose",
  "grok": "Grok",
  "hermes": "Hermes",
  "jcode": "Jcode",
  "kilo": "Kilocode",
  "kimi": "Kimi",
  "kiro": "Kiro",
  "mimo-code": "MiMo Code",
  "minimax-code": "MiniMax Code",
  "mistral-vibe": "Mistral Vibe",
  "muse": "Muse",
  "omp": "OMP",
  "openclaude": "OpenClaude",
  "openclaw": "OpenClaw",
  "opencode": "OpenCode",
  "opencode2": "OpenCode 2",
  "pi": "Pi",
  "prime-agent": "Prime Agent",
  "qoder": "Qoder CLI",
  "qoder-cn": "Qoder CLI China",
  "qwen-code": "Qwen Code",
  "reasonix": "Reasonix",
  "rovo": "Rovo Dev",
  "trae": "Trae",
  "zcode": "ZCode"
}))
const aliases = new Map([['claude-agent-teams','claude'], ['opencode2','opencode'], ['dsb','dsh'], ['qoder-cn','qoder']])
const agentVectors = new Set(['claude','codex','pi','droid','omp','kilo','aider','copilot','grok','opencode'])
function agentBadge(parent, row) {
  const count = row.workerCount || 1
  const counts = new Map()
  for (let i = 0; i < count; i++) {
    const id = (row.agents?.[i] ?? (count === 1 ? row.agent : '') ?? '').toLowerCase()
    counts.set(id, (counts.get(id) || 0) + 1)
  }
  const groups = [...counts].sort(([a, n], [b, m]) => m - n || (a < b ? -1 : 1))
  const badge = el('span', parent, 'agent')
  const names = groups.map(([id, n]) => {
    const name = agentNames.get(id) || (id ? id.replace(/(^|-)(.)/g, (_, sep, ch) => (sep ? ' ' : '') + ch.toUpperCase()) : t('Unknownagent'))
    return count > 1 ? name + ' ' + n : name
  })
  const text = (count > 1 ? workerSummary(locale, count) : '') + names.join(['zh','zh-Hant','ja'].includes(locale) ? '、' : ', ')
  badge.dataset.tip = text
  badge.setAttribute('role', 'img')
  badge.setAttribute('aria-label', text)
  let remaining = count
  for (const [id, n] of groups.slice(0, 3)) {
    const pair = el('span', badge, 'pair')
    remaining -= n
    if (badge.childElementCount === 3) badge.dataset.rest = remaining + n
    const key = aliases.get(id) || id
    if (agentImages.has(key)) {
      const image = el('img', pair)
      image.alt = ''
      image.src = 'agents/' + key + '.png'
    } else pair.append(glyph(agentVectors.has(key) ? key : 'bot'))
    if (count > 1) el('span', pair, 'workerCount', 'x' + n)
  }
  if (groups.length >= 3) {
    const more = el('span', badge, 'more')
    more.dataset.remaining = remaining
  }
  return text
}

let tip
function hideTip() {
  tip?.remove()
  tip = null
}
document.addEventListener('pointerover', (event) => {
  hideTip()
  const target =
    event.target.closest('.agent, .crewIcon') || event.target.closest('button[data-tip], time[data-tip]') || event.target.closest('[data-tip]')
  if (!target?.dataset.tip || target.closest('dialog') || dragging) return
  const clipped = [...target.querySelectorAll('span'), target].some((n) => n.scrollWidth > n.clientWidth)
  if (
    !clipped &&
    !target.disabled &&
    target.getAttribute('aria-disabled') !== 'true' &&
    !target.matches('time,.row,.plus') &&
    target.textContent.includes(target.dataset.tip)
  )
    return
  showTip(target.dataset.tip, event.clientX, event.clientY + 16)
})
function showTip(text, x, y) {
  hideTip()
  tip = el('div', document.body, 'tip', text)
  tip.setAttribute('role', 'tooltip')
  tip.style.left = Math.max(4, Math.min(x, innerWidth - tip.offsetWidth - 4)) + 'px'
  tip.style.top = Math.max(4, Math.min(y, innerHeight - tip.offsetHeight - 4)) + 'px'
}
document.addEventListener('focusin', ({ target }) => {
  if (!target.matches('[data-keyboard] button')) return
  const badge = target.querySelector('.agent')
  if (!badge) return
  const box = badge.getBoundingClientRect()
  showTip(badge.dataset.tip, box.left, box.bottom + 4)
})
document.addEventListener('focusout', hideTip)
for (const event of ['pointerout', 'pointerdown', 'keydown', 'scroll', 'blur'])
  window.addEventListener(event, hideTip, true)
function label(parent, text, cls = '') {
  const n = el('span', parent, cls, text)
  n.dataset.tip = text
  return n
}
function btn(parent, name, action, cls = '', selected) {
  const n = el('button', parent, cls)
  n.type = 'button'
  n.dataset.tip = name
  n.setAttribute('aria-label', name)
  if (selected !== undefined) n.setAttribute('aria-pressed', selected)
  if (action) n.onclick = action
  else n.disabled = true
  if (name) label(n, name)
  return n
}
// Keep one confirmed picture per bot. A pending upload never owns the previous picture.
function avatar(parent, b) {
  const saved = pictures.get(b?.id)
  const key = b?.avatarKey
  const builtin = key?.startsWith('mascot:')
  const src = builtin ? icons[key.slice(7)] : key && saved?.src
  const node = src ? el('img', parent) : el('span', parent, 'icon', '🤖')
  if (src) {
    node.alt = ''
    node.src = src
  }
  if (b?.id) {
    node.dataset.portrait = b.id
    node.dataset.picture = builtin ? key : saved?.key || ''
  }
  return node
}
function syncPortraits() {
  const current = new Map(bots.map((b) => [b.id, b]))
  for (const id of pictures.keys()) if (!current.get(id)?.avatarKey) pictures.delete(id)
  for (const b of bots) {
    const key = b.avatarKey
    if (key?.startsWith('mascot:')) pictures.set(b.id, { key, src: icons[key.slice(7)] })
  }
  for (const [key, retry] of retries) {
    if (current.get(retry.id)?.avatarKey === key) continue
    clearTimeout(retry.timer)
    retries.delete(key)
  }
  // Patch only the image, including open forms, the picker and the question dialog.
  for (const node of document.querySelectorAll('[data-portrait]')) {
    const b = current.get(node.dataset.portrait)
    if (b && node.dataset.picture !== (pictures.get(b.id)?.key || ''))
      node.replaceWith(avatar(document.createDocumentFragment(), b))
  }
}
function retryPhoto(b, reload) {
  const key = b.avatarKey
  const delay = Math.min(60000, (retries.get(key)?.delay || 2500) * 2)
  const timer = setTimeout(() => {
    const retry = retries.get(key)
    if (retry?.timer !== timer) return
    retry.timer = null
    return photos()
  }, delay)
  retries.set(key, { id: b.id, timer, delay, reload })
}
async function photos() {
  let attempted = false,
    failed = false
  for (const b of bots) {
    const key = b.avatarKey
    const current = () => !hidden && bots.some((bot) => bot.id === b.id && bot.avatarKey === key)
    if (
      !key ||
      key.startsWith('mascot:') ||
      pictures.get(b.id)?.key === key ||
      pending.has(key) ||
      retries.get(key)?.timer != null ||
      !current()
    ) continue
    attempted = true
    pending.add(key)
    let reload = retries.get(key)?.reload || false
    try {
      const r = await orca.plugin.request('captain.avatar', { botId: b.id, key, reload })
      if (!current()) continue
      if (!r.dataUrl) {
        if (r.reason !== 'too-large') retryPhoto(b, false)
        continue
      }
      const image = new Image()
      image.src = r.dataUrl
      reload = true
      await image.decode()
      if (!current()) continue
      retries.delete(key)
      pictures.set(b.id, { key, src: r.dataUrl })
      syncPortraits()
    } catch (error) {
      failed = true
      if (current()) retryPhoto(b, reload)
      logReadFailure('captain.avatar', error)
    } finally {
      pending.delete(key)
    }
  }
  if (attempted && !failed && !pending.size) recovered('captain.avatar')
}
function warn(message) {
  problem = message
  const a = root.querySelector('aside')
  if (a) a.textContent = message
}
const stamp = (m) => JSON.stringify([m.key, m.updatedAt])
let clickNumber = 0
let lastSuccess = 0
let pendingOpen = null
function selectPin(id) {
  active = bots.find(b => b.id === id)?.name ?? ''
  for (const button of root.querySelectorAll('.pins [data-order="pins"]')) {
    const pressed = String(button.dataset.key === id)
    if (button.getAttribute('aria-pressed') !== pressed) button.setAttribute('aria-pressed', pressed)
  }
}
function afterPaint() {
  return new Promise(resolve => {
    const channel = new MessageChannel()
    const frame = requestAnimationFrame(() => channel.port2.postMessage(null))
    const timer = setTimeout(finish, 50)
    function finish() {
      cancelAnimationFrame(frame)
      clearTimeout(timer)
      channel.port1.close()
      channel.port2.close()
      resolve()
    }
    channel.port1.onmessage = finish
  })
}
async function openTarget(target, m) {
  if (editing) return
  const token = ++clickNumber
  const view = {
    mode,
    filter,
    header: root.querySelector('header')?.scrollTop ?? 0,
    tree: root.querySelector('section')?.scrollTop ?? 0,
    list: root.querySelector('.list')?.scrollTop ?? 0,
    activeId: target.kind === 'bot' ? (bots.find((b) => b.name === target.botName)?.id ?? '') : ''
  }

  pendingOpen ??= { previous: bots.find(b => b.name === active)?.id ?? '' }
  selectPin(view.activeId)
  try {
    if (!document.hidden) await afterPaint()
    const r = await orca.plugin.request('captain.open', { ...target, view })
    // Keep the newest confirmed click even if a later request already failed.
    if (r.ok && token > lastSuccess) {
      lastSuccess = token
      if (pendingOpen) pendingOpen.previous = view.activeId
      else selectPin(view.activeId)
    }
    if (token !== clickNumber) return
    const previous = pendingOpen.previous
    pendingOpen = null
    if (!r.ok) {
      selectPin(previous)
      return warn(openMessage(r, target))
    }
    if (m?.status === 'done') {
      const recent = new Set(recentRows().map(stamp))
      seen = Object.fromEntries(Object.entries(seen).filter(([key]) => recent.has(key)))
      seen[stamp(m)] = true
      await orca.storage.set('seen', seen)
    }
    if (token !== clickNumber) return
    problem = r.fallback || r.code === 'workspace' ? openMessage(r, target) : ''
    if (m?.status === 'done') render()
    else root.querySelector('aside').textContent = problem || noticeText(snap?.notice)
  } catch {
    if (token !== clickNumber) return
    if (pendingOpen) selectPin(pendingOpen.previous)
    pendingOpen = null
    warn(t('Couldnotopenorsave'))
  }
}
function validIds(value) {
  return Array.isArray(value) ? [...new Set(value.filter(id => typeof id === 'string' && id))] : []
}
function ordered(rows, ids) {
  if (!Array.isArray(ids)) return rows
  const rank = new Map(ids.map((id, i) => [id, i]))
  return [...rows].sort((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity))
}

// 手勢期間保留名單，隱藏的部門維持原位。
function sortable(node, scope, id, ids, commit) {
  node.dataset.order = scope
  node.dataset.key = id
  node.ondragstart = () => false
  node.setAttribute('aria-description', t('DragoruseAltarrowstoreorder'))
  const peers = () => [...root.querySelectorAll('[data-order]')].filter((n) => n.dataset.order === scope)
  async function move(target) {
    if (!target || target === node || saving) return
    const visible = peers().map((n) => n.dataset.key)
    const slots = new Set(visible)
    const to = visible.indexOf(target.dataset.key)
    visible.splice(visible.indexOf(id), 1)
    visible.splice(to, 0, id)
    let i = 0
    await commit(ids.map((key) => (slots.has(key) ? visible[i++] : key)))
    peers()
      .find((n) => n.dataset.key === id)
      ?.focus()
  }
  node.onkeydown = (e) => {
    if (!e.altKey || dragging || !/^Arrow(Left|Right|Up|Down)$/.test(e.key)) return
    e.preventDefault()
    const list = peers()
    void move(list[list.indexOf(node) + (/Left|Up/.test(e.key) ? -1 : 1)])
  }
  node.onpointerdown = (e) => {
    if (e.button || !e.isPrimary || saving || dragging || e.pointerType === 'touch') return
    node.setPointerCapture(e.pointerId)
    let moved = false,
      target
    const line = el('div', document.body, 'dropLine')
    line.hidden = true
    const area = node.closest('header,section')
    let pointer, frame
    function scrollEdge() {
      frame = null
      if (!pointer || !area) return
      const { clientX: x, clientY: y } = pointer
      const box = area.getBoundingClientRect()
      if (x < box.left || x > box.right || y < box.top || y > box.bottom) return
      const step = y < box.top + 24 ? -6 : y > box.bottom - 24 ? 6 : 0
      if (!step) return
      const before = area.scrollTop
      area.scrollTop += step
      if (before !== area.scrollTop) {
        place(pointer)
        frame = requestAnimationFrame(scrollEdge)
      }
    }
    const onScroll = () => { if (pointer) place(pointer) }
    document.addEventListener('scroll', onScroll, true)
    node.onpointermove = (event) => {
      if (event.pointerId !== e.pointerId) return
      if (!moved && Math.hypot(event.clientX - e.clientX, event.clientY - e.clientY) < 5) return
      moved = true
      hideTip()
      node.classList.add('moving')
      pointer = event
      place(event)
      if (frame == null) frame = requestAnimationFrame(scrollEdge)
    }
    function place(event) {
      const hit = document.elementFromPoint(event.clientX, event.clientY)
      const list = peers()
      // The duet badge sits beside its pin's avatar, not inside the pin's button; a drop over it lands on that pin.
      const badge = hit?.closest('.duetBadge')
      target =
        scope === 'groups'
          ? hit?.closest('article')?.querySelector('.heading')
          : badge
            ? badge.parentElement.querySelector(':scope > [data-order]')
            : hit?.closest('[data-order]')
      line.hidden = !list.includes(target) || target === node
      if (line.hidden) {
        target = null
        return
      }
      const box = (scope === 'groups' ? target.closest('article') : target).getBoundingClientRect()
      const after = list.indexOf(target) > list.indexOf(node)
      const pin = scope === 'pins'
      Object.assign(line.style, {
        left: (pin && after ? box.right : box.left) + 'px',
        top: (!pin && after ? box.bottom : box.top) + 'px',
        width: pin ? '2px' : box.width + 'px',
        height: pin ? box.height + 'px' : '2px'
      })
    }
    dragging = (event) => {
      if (moved && event?.type === 'pointerup') place(event)
      document.removeEventListener('scroll', onScroll, true)
      if (frame != null) cancelAnimationFrame(frame)
      node.onpointermove = node.onpointerup = node.onpointercancel = node.onlostpointercapture = null
      dragging = null
      line.remove()
      node.classList.remove('moving')
      if (moved) {
        // A release over the duet badge must not also click it, so the guard covers the whole chip, not only the pin.
        const guard = node.closest('.chip') || node
        const block = (click) => {
          click.preventDefault()
          click.stopImmediatePropagation()
        }
        guard.addEventListener('click', block, true)
        requestAnimationFrame(() => guard.removeEventListener('click', block, true))
      }
      if (event?.type === 'pointerup' && target) void move(target)
      else if (deferredRender) requestAnimationFrame(render)
      deferredRender = false
    }
    node.onpointerup = node.onpointercancel = node.onlostpointercapture = dragging
  }
}
function crewIcon(parent) {
  const icon = el('img', parent, 'crewIcon')
  icon.src = './crests/free-crew.svg'
  icon.alt = crewHint
  icon.dataset.tip = crewHint
  parent.setAttribute('aria-description', crewHint)
  return icon
}
function person(parent, b, pin = false) {
  if (b.freeCrew) {
    const crew = el('h3', parent, 'person')
    crew.dataset.tip = crewHint
    crewIcon(crew)
    el('span', crew, '', crewName)
    return crew
  }
  const n = btn(
    parent,
    b.reachable === false ? t('Unavailablemember') : b.name,
    b.reachable ? () => openTarget({ kind: 'bot', botName: b.name }) : null,
    pin ? '' : 'flat person',
    pin ? active === b.name : undefined
  )
  n.prepend(avatar(n, b))
  return n
}
function tasks(parent, rows) {
  for (const w of rows) {
    const task = btn(
      parent,
      w.title || missing('untitled'),
      () =>
        openTarget({
          kind: 'worker',
          sessionId: w.sessionId,
          worktreeId: w.worktreeId,
          botName: w.botName
        }),
      'flat task ' + (w.state === 'working' ? '' : 'needs-you')
    )
    task.prepend(glyph(w.state === 'working' ? 'circle-dashed' : 'circle'))
    const agent = agentBadge(task, w)
    task.dataset.tip = [labels[w.state === 'working' ? 'in-progress' : 'needs-you'], w.title || missing('untitled'), agent].join(' · ')
    task.setAttribute('aria-label', task.dataset.tip)
  }
}
function departmentCrest(parent, name) {
  const kind = crestKind(name)
  const badge = el('img', parent, 'crest')
  badge.dataset.crest = kind
  badge.alt = ''
  badge.setAttribute('aria-hidden', 'true')
  badge.src = './crests/crest-' + kind + '.svg'
  parent.prepend(badge)
}
function card(parent, name, fn) {
  const a = el('article', parent)
  if (fn) btn(a, name, fn, 'flat heading')
  else if (name) label(el('h3', a), name)
  return a
}
function memberList(parent, rows, groupId = null) {
  const loose = groupId === null
  const order = loose ? prefs.ungroupedOrder : prefs.memberOrder?.[groupId]
  const manual = Array.isArray(order) && order.length
  const members = manual ? ordered(rows, order) :
    [...rows].sort((a, b) => Number(!a.workers.length) - Number(!b.workers.length))
  function commit(ids) {
    if (loose) return save({ ...prefs, ungroupedOrder: ids })
    const memberOrder = { ...prefs.memberOrder, [groupId]: ids }
    if (!ids.length) delete memberOrder[groupId]
    return save({ ...prefs, memberOrder })
  }
  if (manual) btn(parent, t('Restoreautomaticorder'), () => commit([]), 'flat autoOrder')
  const ids = members.map(b => b.id)
  for (const b of members) {
    sortable(person(parent, b), loose ? 'ungrouped' : 'members:' + groupId, b.id, ids, commit)
    tasks(parent, b.workers)
  }
}
function orderEveryone(people, locale) {
  return people.sort((a, b) => {
    if (a.workers.length || b.workers.length) return Number(!a.workers.length) - Number(!b.workers.length)
    return a.name.localeCompare(b.name, locale, { numeric: true }) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  })
}
function tree(parent) {
  const columns = el('div', parent, 'columns')
  const people = [...bots]
  if (snap.unassigned.length) people.push({ freeCrew: true, name: crewName, workers: snap.unassigned })
  if (mode === 0) {
    columns.classList.add('grouped')
    const departments = el('div', columns)
    const allOff = !prefs.showLoose && !prefs.showCrew
    if (!snap.groups.length && (!allOff || editing)) el('p', departments, '', create)
    const groups = ordered(snap.groups, prefs.groupOrder)
    const visible = editing ? groups : groups.filter((g) => !prefs.hiddenGroups.includes(g.id))
    if (!editing && (snap.groups.length || allOff) && !visible.length) {
      const info = el('article', departments)
      el(
        'p',
        info,
        '',
        t(allOff ? 'cardsHidden' : 'AlldepartmentsarehiddenShowt')
      )
      btn(info, t('Gotosettings'), showSettings)
    }
    for (const g of visible) {
      const a = card(departments, g.name, () =>
        openTarget({
          kind: 'group',
          name: g.name,
          folderWorkspaceId: g.folderWorkspaceId
        })
      )
      departmentCrest(a.querySelector('.heading'), g.name)
      sortable(
        a.querySelector('.heading'),
        'groups',
        g.id,
        groups.map((x) => x.id),
        (groupOrder) => save({ ...prefs, groupOrder })
      )
      if (editing) {
        const hidden = prefs.hiddenGroups
        a.classList.toggle('dim', hidden.includes(g.id))
        const l = choice(a, '', !hidden.includes(g.id), on => save({ ...prefs,
          hiddenGroups: on ? hidden.filter(id => id !== g.id) : [...hidden, g.id] }))
        l.querySelector('input').setAttribute('aria-label', g.name)
      }
      memberList(a, g.members, g.id)
    }
    const assigned = new Set(groups.flatMap(g => g.members.map(b => b.id)))
    const loose = snap.groupsFresh && snap.botsReady ? bots.filter(b => !assigned.has(b.id)) : []
    const cards = [
      { key: 'showLoose', name: t('Ungrouped'), rows: loose },
      { key: 'showCrew', name: crewName, rows: snap.unassigned }
    ]
    // Only cards visible outside settings establish the second column.
    const shown = ({ key, rows }) => prefs[key] && rows.length
    const side = cards.some(shown) ? el('div', columns) : departments
    for (const { key, name, rows } of [...cards.filter(shown), ...cards.filter(c => editing && !shown(c))]) {
      const a = key === 'showLoose' ? card(side, name) : el('article', side)
      if (key === 'showLoose') {
        a.classList.add('ungrouped')
        const title = a.querySelector('h3')
        title.classList.add('extraHeading')
        const hint = t('Botsnotyetassignedtoagroup')
        title.dataset.tip = title.querySelector('span').dataset.tip = hint
        title.setAttribute('aria-description', hint)
        departmentCrest(title, '')
        if (rows.length) memberList(a, rows)
      } else {
        person(a, { freeCrew: true, name }).classList.add('extraHeading')
        tasks(a, rows)
      }
      if (!rows.length) el('p', a, 'muted', t('noneYet'))
      if (editing) {
        a.classList.toggle('dim', !prefs[key])
        const toggle = choice(a, '', prefs[key], on => save({ ...prefs, [key]: on }))
        toggle.querySelector('input').setAttribute('aria-label', name)
      }
    }
  } else if (mode === 1) {
    for (const b of orderEveryone(people, locale)) {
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
    const projects = new Map((snap.projects || []).map((p) => [p.id, { ...p, workers: new Map() }]))
    for (const b of people)
      for (const w of b.workers) {
        const id = w.projectId || ''
        if (!projects.has(id)) projects.set(id, { name: w.project || noProject, workers: new Map() })
        const map = projects.get(id).workers
        if (!map.has(b)) map.set(b, [])
        map.get(b).push(w)
      }
    function link(parent, p, cls) {
      const action = p.workspaceId ? () => openTarget({ kind: 'project', workspaceId: p.workspaceId }) : null
      const button = btn(parent, p.name, action, 'flat projectLink ' + cls)
      if (!action) {
        button.dataset.tip += t('Noavailablemainworkspace')
        button.setAttribute('aria-label', button.dataset.tip)
        button.firstChild.dataset.tip = button.dataset.tip
      }
    }
    for (const p of projects.values())
      if (p.workers.size) {
        const a = el('article', columns)
        link(a, p, 'heading')
        for (const [b, rows] of p.workers) {
          person(a, b)
          tasks(a, rows)
        }
      }
    for (const p of projects.values()) if (!p.workers.size) link(columns, p, 'muted')
  }
  if (!columns.childElementCount) el('p', columns, '', empty)
}
const pendingItem = (m) => m.status === 'needs-you' && m.itemId && m.open?.kind === 'bot'
let checkDetail
async function showDetail(m, bot) {
  const dialog = el('dialog', document.body)
  dialog.setAttribute('aria-label', labels['needs-you'])
  const head = el('div', dialog, 'detailHead')
  avatar(head, bot)
  el('strong', head, '', m.botName)
  const content = el('div', dialog, 'detailBody')
  const status = el('strong', content, 'alert')
  status.setAttribute('role', 'status')
  const title = el('h3', content, '', m.text)
  const time = el('small', content)
  const message = el('p', content, '', t('Loading'))
  const actions = el('div', dialog, 'actions')
  const token = crypto.getRandomValues(new Uint32Array(4)).join('-')
  let loading = true,
    ended = false
  function close() {
    if (!dialog.isConnected) return
    checkDetail = null
    dialog.close()
    dialog.remove()
    if (loading) void orca.plugin.request('captain.cancel', { token }).catch(() => {})
    const row = [...root.querySelectorAll('.row')].find((r) => r.dataset.key === m.key)
    const focus = row || root.querySelector('footer button')
    focus?.focus({ preventScroll: true })
  }
  btn(actions, t('Close'), close)
  const reply = btn(
    actions,
    t('Gotoreply'),
    () => {
      close()
      void openTarget({ ...m.open, replyId: m.itemId }, m)
    },
    'primary'
  )
  dialog.oncancel = (e) => {
    e.preventDefault()
    close()
  }
  dialog.onclick = (e) => {
    if (e.target === dialog) close()
  }
  function finish(missing) {
    ended = true
    status.textContent = missing
      ? t('Itemdeletedormissing')
      : t('Alreadyansweredornolongerwai')
    message.textContent = ''
    reply.disabled = true
  }
  checkDetail = () => {
    if (!ended && snap.countStatus === 'live' && !snap.mail.some((r) => r.key === m.key && pendingItem(r)))
      finish(false)
  }
  status.textContent = labels['needs-you']
  dialog.showModal()
  let data
  try {
    data = await orca.plugin.request('captain.detail', { id: m.itemId, token })
  } catch {
    data = { state: 'error' }
  }
  loading = false
  if (!dialog.isConnected || ended) return
  if (data.state === 'answered' || data.state === 'missing') {
    finish(data.state === 'missing')
    viewKey = null
    snap.mail = snap.mail.filter((row) => row.itemId !== m.itemId || !pendingItem(row))
    backgroundRender()
    return
  }
  const updated = data.updatedAt || m.updatedAt
  time.textContent = t('Updated') + (updated ? new Date(updated).toLocaleString(locale) : '—')
  if (data.state === 'unavailable') {
    message.textContent = t('ContentunavailableSelectGoto')
    return
  }
  if (data.state !== 'waiting') {
    message.textContent = t('CouldnotloaddetailsYoucansti')
    return
  }
  title.textContent = data.title || m.text
  message.textContent = data.text
  for (const q of data.questions) {
    el('strong', message, '', q.question)
    if (!q.options.length) continue
    const list = el('ul', message)
    for (const option of q.options) el('li', list, '', option)
  }
  const n = data.attachments
  if (n)
    el(
      'div',
      message,
      '',
      t('Attachments') + ' ×' + n + ' · ' + t('Gotoreply')
    )
  el('div', message, '', t('Gotoreplyopenstheitempageori'))
}

let dragging,
  deferredRender = false
function splitter() {
  const bar = el('div', root, 'split')
  bar.tabIndex = 0
  bar.setAttribute('role', 'separator')
  bar.setAttribute('aria-label', t('Resizeinbox'))
  const tree = bar.previousElementSibling
  let ratio = prefs.split ?? 0.6
  function layout(value = ratio) {
    const space = Math.max(1, root.clientHeight - tree.offsetTop - bar.offsetHeight)
    const min = space >= 264 ? 120 : (space * 120) / 264
    const max = Math.max(min, space - 144)
    const height = Math.max(min, Math.min(max, value * space))
    tree.style.flex = 'none'
    tree.style.height = height + 'px'
    for (const [key, px] of Object.entries({ min, max, now: height }))
      bar.setAttribute('aria-value' + key, Math.round((100 * px) / space))
    return height / space
  }
  function commit(value) {
    ratio = value
    prefs = { ...prefs, split: value }
    void save(prefs, false, true)
  }
  bar.onkeydown = (e) => {
    const current = layout()
    const value = { ArrowUp: current - 0.04, ArrowDown: current + 0.04, Home: 0, End: 1 }[e.key]
    if (value === undefined) return
    e.preventDefault()
    if (!saving) commit(layout(value))
  }
  bar.ondblclick = () => {
    if (!saving) commit(0.6)
  }
  bar.onpointerdown = (e) => {
    if (e.button || saving || dragging) return
    bar.setPointerCapture(e.pointerId)
    bar.classList.add('moving')
    const initial = ratio
    const start = e.clientY,
      height = tree.offsetHeight
    let moved = false
    bar.onpointermove = (event) => {
      if (event.pointerId !== e.pointerId || (!moved && event.clientY === start)) return
      moved = true
      ratio = layout(
        (height + event.clientY - start) / Math.max(1, root.clientHeight - tree.offsetTop - bar.offsetHeight)
      )
    }
    dragging = (event) => {
      bar.onpointermove = bar.onlostpointercapture = bar.onpointerup = bar.onpointercancel = null
      if (bar.hasPointerCapture(e.pointerId)) bar.releasePointerCapture(e.pointerId)
      bar.classList.remove('moving')
      dragging = null
      if (moved && event?.type === 'pointerup') commit(ratio)
      else {
        ratio = initial
        layout()
        if (deferredRender) render()
      }
      deferredRender = false
    }
    bar.onlostpointercapture = bar.onpointerup = bar.onpointercancel = dragging
  }
  bar.resize = () => layout()
  layout()
}
// Esc 可能比放開滑鼠早很多，攔下這次手勢的合成點擊，下一次按下即解除。
window.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || !dragging) return
  event.preventDefault()
  event.stopImmediatePropagation()
  const cleanup = () => {
    window.removeEventListener('click', block, true)
    window.removeEventListener('pointerdown', cleanup, true)
  }
  function block(click) {
    if (!click.detail) return
    click.preventDefault()
    click.stopImmediatePropagation()
    cleanup()
  }
  window.addEventListener('click', block, true)
  window.addEventListener('pointerdown', cleanup, true)
  dragging()
}, true)
window.addEventListener('blur', () => dragging?.())
window.addEventListener('resize', () => root.querySelector('.split')?.resize())
for (const event of ['pointerdown', 'pointermove'])
  document.addEventListener(event, () => document.documentElement.removeAttribute('data-keyboard'), true)
document.addEventListener('keydown', () => document.documentElement.setAttribute('data-keyboard', ''), true)
let renderedRecent = 0
function recentRows() {
  const now = Date.now()
  return (snap.recent ?? snap.mail).flatMap(m => {
    if (m.status !== 'done' || now - (m.doneAt ?? m.updatedAt) >= 86400000) return []
    if (!m.completions) return [m]
    const agents = m.completions.filter(c => now - c.at < 86400000).map(c => c.agent)
    return agents.length ? [{ ...m, agents, agent: agents[0], workerCount: agents.length }] : []
  })
}
function inbox() {
  const foot = el('footer', root),
    nav = el('nav', foot),
    list = el('div', foot, 'list')
  renderedRecent = recentRows().reduce((sum, m) => sum + (m.workerCount || 1), 0)
  const mail = snap.mail.filter((m) => {
    if (m.status === 'failed') return m.settledAt == null || Date.now() - m.settledAt <= 604800000
    return m.status !== 'done' || (prefs.done && Date.now() - (m.doneAt ?? m.updatedAt) < 86400000)
  })
  if (filter === 'failed' && !mail.some((m) => m.status === 'failed')) filter = 'all'
  for (const [k, title] of Object.entries(labels)) {
    const rows = k === 'done' ? recentRows() : mail.filter((m) => m.status === k)
    const count = k === 'needs-you' ? rows.length : rows.reduce((sum, m) => sum + (m.workerCount || 1), 0)
    if ((k === 'failed' && !count)) continue
    const n = btn(
      nav,
      title,
      () => {
        filter = k
        list.scrollTop = 0
        render()
      },
      'flat',
      !editing && filter === k
    )
    if (!editing && k === 'done' && !prefs.done) n.style.visibility = 'hidden'
    if (editing && k === 'done') mark(n, 'done')
    else if (editing) n.onclick = null
    if (k === 'needs-you' && snap.countStatus !== 'live') {
      const value = snap.countStatus === 'stale' ? count + t('old') : '?'
      el('span', n, '', value)
      n.setAttribute('aria-description', value)
    } else if (count) {
      el(k === 'needs-you' ? 'b' : 'span', n, '', count)
      if (k !== 'needs-you') {
        n.dataset.tip = workerSummary(locale, count, rows.length)
        n.setAttribute('aria-description', n.dataset.tip)
      }
    }
  }
  if (editing) {
    duetControls(list)
    return resetControls(list)
  }
  for (const m of filter === 'done' ? recentRows() : mail) {
    if (filter !== 'all' && filter !== m.status) continue
    const b = bots.find((b) => b.name === m.botName),
      name = m.botName || crewName
    const row = btn(
      list,
      '',
      pendingItem(m) ? () => showDetail(m, b) : m.open ? () => openTarget(m.open, m) : null,
      'flat row ' +
        m.status +
        (m.status === 'needs-you' && snap.countStatus === 'live' ? ' live' : '') +
        (m.status === 'done' && seen[stamp(m)] ? ' muted' : '')
    )
    row.dataset.key = m.key
    el('i', row).append(glyph({ 'needs-you': 'circle', failed: 'x', 'in-progress': 'circle-dashed', done: 'check' }[m.status]))
    if (m.botName) avatar(row, b)
    else crewIcon(row)
    const subject = label(row, name + '：' + m.text)
    label(row, m.project || '—', 'meta repo')
    const agent = agentBadge(row, m)
    const title = [labels[m.status], name, m.text, m.project, agent].filter(Boolean).join(' · ')
    subject.dataset.tip = title
    row.dataset.title = title
    el('time', row).dataset.key = m.key
  }
  sizeAgents(list)
  updateTimes()
  if (!list.childElementCount)
    el('p', list, '', snap.countStatus === 'unknown' ? t('Incompletedata') : empty)
}
function sizeAgents(list) {
  const compact = innerWidth <= 360
  const badges = [...list.querySelectorAll('.agent')]
  for (const badge of badges) {
    const more = badge.querySelector('.more')
    if (!more) continue
    more.previousElementSibling.style.display = compact ? 'none' : ''
    const n = Number(compact ? badge.dataset.rest : more.dataset.remaining)
    more.textContent = n ? '+' + n : ''
    more.style.display = n ? '' : 'none'
  }
  list.style.setProperty('--agents', Math.max(14, ...badges.map(n => n.offsetWidth)) + 'px')
}
window.addEventListener('resize', () => {
  const list = root.querySelector('.list')
  if (list) sizeAgents(list)
})
let popup,
  confirming = false,
  saving = false,
  viewKey = ''
const defaults = () => ({ pins: [], hiddenGroups: [], showLoose: true, showCrew: true, everyone: false, projects: false, done: true })
const available = (ids) => ids.filter((id) => bots.some((b) => b.id === id))
const addTitle = t('Pinbots')
const lastReason = t('Keepatleastonefirstmate')
function pickerTrigger() {
  return root.querySelector(popup?.dataset.setting ? '[data-setting="' + popup.dataset.setting + '"]' : '.plus')
}
function closePicker(restoreFocus = true) {
  const trigger = pickerTrigger()
  popup?.remove()
  popup = null
  trigger?.setAttribute('aria-expanded', 'false')
  if (restoreFocus) trigger?.focus({ preventScroll: true })
}
function positionPicker() {
  if (!popup) return
  const trigger = pickerTrigger()
  if (!trigger) return closePicker()
  const box = trigger.getBoundingClientRect()
  if (popup.dataset.setting === 'duetAskBots') popup.style.width = Math.min(box.width, innerWidth - 12) + 'px'
  const below = innerHeight - box.bottom - 10,
    above = box.top - 10
  popup.style.maxHeight = Math.min(360, Math.max(below, above)) + 'px'
  popup.style.left = Math.max(6, Math.min(box.left, innerWidth - popup.offsetWidth - 6)) + 'px'
  popup.style.top = (below >= above ? box.bottom + 4 : box.top - popup.offsetHeight - 4) + 'px'
}
function syncPicker() {
  if (!popup) return
  if (!prefs) return closePicker()
  if (popup.dataset.setting) return syncSettingPicker()
  const key = JSON.stringify(bots.map((b) => [b.id, b.name]))
  if (popup.dataset.roster !== key) {
    const scroll = popup.scrollTop,
      focused = document.activeElement?.dataset.id
    popup.dataset.roster = key
    popup.querySelectorAll('button').forEach((n) => n.remove())
    for (const b of bots) {
      const n = btn(popup, b.name, () => toggleBot(b.id), 'flat')
      n.dataset.id = b.id
      n.setAttribute('role', 'checkbox')
      n.prepend(avatar(n, b))
      el('i', n)
    }

    if (focused)
      [...popup.querySelectorAll('button')]
        .find((n) => n.dataset.id === focused)
        ?.focus({ preventScroll: true })
    popup.scrollTop = scroll
  }
  const valid = available(prefs.pins)
  for (const n of popup.querySelectorAll('button')) {
    const on = prefs.pins.includes(n.dataset.id)
    n.setAttribute('aria-checked', on)
    n.querySelector('i').replaceChildren(...(on ? [glyph('check')] : []))
    n.setAttribute('aria-disabled', on && valid.length === 1)
    n.dataset.tip = on && valid.length === 1 ? lastReason : n.getAttribute('aria-label')
  }
  popup.querySelector('small').textContent = valid.length === 1 ? lastReason : ''
  positionPicker()
}
async function save(next, finish = false, keep = false) {
  if (saving) return
  saving = true
  try {
    await orca.storage.set('preferences', next)
    prefs = next
    if (finish) {
      draft = null
      active = bots.find((b) => b.id === next.pins[0])?.name || ''
    } else if (draft) draft = structuredClone(next)
    if (![true, next.everyone, next.projects][mode]) mode = 0
    if (!next.done && filter === 'done') filter = 'all'
    problem = ''
  } catch {
    problem = keep
      ? t('Couldnotsavedividerposition')
      : t('SavefailedChangesreverted')
  } finally {
    saving = false
    render()
    syncPicker()
  }
}
function toggleBot(id) {
  const pins = prefs.pins.includes(id) ? prefs.pins.filter((x) => x !== id) : [...prefs.pins, id]
  if (!available(pins).length) return warn(lastReason)
  return save({ ...prefs, pins })
}
function addButton(parent) {
  const plus = btn(
    parent,
    '',
    () => {
      if (popup && !popup.dataset.setting) return closePicker()
      if (popup) closePicker()
      popup = el('div', document.body, 'picker')
      popup.setAttribute('role', 'group')
      popup.setAttribute('aria-label', addTitle)
      plus.setAttribute('aria-expanded', 'true')
      el('small', popup)
      syncPicker()
      popup.querySelector('button')?.focus({ preventScroll: true })
    },
    'plus iconButton'
  )
  plus.append(glyph('plus'))
  plus.dataset.tip = addTitle
  plus.setAttribute('aria-label', addTitle)
  plus.setAttribute('aria-expanded', !!popup && !popup.dataset.setting)
}
document.addEventListener('keydown', (e) => {
  if (popup && e.key === 'Escape') {
    e.preventDefault()
    closePicker()
  } else if (editing && !dragging && e.key === 'Escape') showSettings()
})
document.addEventListener('click', (e) => {
  if (popup && !popup.contains(e.target) && !e.target.closest('.plus,[data-setting]')) closePicker(!popup.dataset.setting)
})
window.addEventListener('resize', positionPicker)
function choice(parent, name, on, change, b) {
  const l = el('label', parent, 'choice')
  if (b) avatar(l, b)
  el('div', l, '', name)
  const c = el('input', l)
  c.type = 'checkbox'
  c.checked = on
  if (!b) c.setAttribute('role', 'switch')
  c.onchange = () => {
    if (saving) {
      c.checked = on
      return
    }
    change(c.checked)
  }
  return l
}
async function resetRoom() {
  if (saving) return
  saving = true
  try {
    const old = await orca.storage.get('seen')
    // Keep a recovery copy in preferences until the final delete commits.
    if (old != null) await orca.storage.set('preferences', { ...prefs, recoverSeen: old })
    try {
      await orca.storage.delete('seen')
      await orca.storage.delete('preferences')
    } catch (error) {
      if (old != null) {
        await orca.storage.set('seen', old)
        await orca.storage.set('preferences', prefs)
      }
      throw error
    }
    prefs = null
    seen = {}
    editing = false
    clearTimeout(setupTimer)
    draft = defaults()
    step = 1
    mode = 0
    filter = 'all'
    active = ''
    confirming = false
    problem = ''
  } catch {
    problem = t('ResetfailedPrevioussettingsr')
  } finally {
    saving = false
    render()
  }
}
const departmentsTitle = t('Choosevisibledepartments')
function departmentChoices(parent, options, change) {
  parent.classList.add('departments')
  if (!snap.groups.length) el('p', parent, '', create)
  for (const g of ordered(snap.groups, options.groupOrder)) {
    const group = el('div', parent, 'department')
    const row = choice(group, g.name, !options.hiddenGroups.includes(g.id), (on) => {
      const current = step ? draft : options
      const hidden = current.hiddenGroups
      change({ ...current, hiddenGroups: on ? hidden.filter((id) => id !== g.id) : [...hidden, g.id] })
    })
    departmentCrest(row, g.name)
    const count = el('small', row, '', memberCount(locale, g.members.length))
    row.querySelector('input').before(count)
    const members = el('div', group, 'members')
    for (const member of g.members) {
      const chip = el('span', members)
      avatar(chip, member)
      el('span', chip, '', member.reachable === false ? t('Unavailablemember') : member.name)
    }
  }
  for (const [key, name] of [['showLoose', t('Ungrouped')], ['showCrew', crewName]]) {
    choice(el('div', parent, 'department'), name, options[key], on => change({ ...draft, [key]: on }))
  }
}
let editing = false, mailScroll = 0
function showSettings() {
  if (!editing) mailScroll = root.querySelector('.list').scrollTop
  if (popup) closePicker()
  editing = !editing
  if (editing) void readDuetSetup()
  else clearTimeout(setupTimer)
  confirming = false
  render()
  if (!editing) root.querySelector('.list').scrollTop = mailScroll
  root.querySelector('.settingsButton').focus({ preventScroll: true })
}
function mark(n, key) {
  n.classList.add('mark')
  n.setAttribute('aria-label', n.dataset.tip + ' · ' + t(prefs[key] ? 'visible' : 'hidden'))
  n.classList.toggle('current', n.getAttribute('aria-pressed') === 'true' && key !== 'done')
  const badge = el('i', n, 'corner')
  badge.setAttribute('aria-hidden', 'true')
  if (prefs[key]) badge.append(glyph('check'))
  n.setAttribute('aria-pressed', prefs[key])
  n.onclick = () => save({ ...prefs, [key]: !prefs[key] })
}
// Orca owns the settings. Refresh only while the settings view is visible.
let duetSetup, setupError = '', setupRevision = 0, setupTimer
const setupFailures = new Map()
let setupWrites = Promise.resolve(), sessionDraft
async function readDuetSetup() {
  clearTimeout(setupTimer)
  if (!editing || hidden) return
  const revision = ++setupRevision
  try {
    await setupWrites
    const data = await orca.plugin.request('captain.duet.setup')
    if (revision !== setupRevision || !editing) return
    if (!data?.values) throw Error()
    if (JSON.stringify(data) !== JSON.stringify(duetSetup) || setupError) {
      duetSetup = data
      setupError = ''
      paintDuetSetup()
    }
  } catch {
    if (revision !== setupRevision) return
    setupError = t('Readfailedretrying')
    paintDuetSetup()
  } finally {
    if (revision === setupRevision && editing && !hidden) setupTimer = setTimeout(readDuetSetup, 4000)
  }
}
window.addEventListener('focus', () => { if (editing) void readDuetSetup() })

function settingIssue(key, value) {
  const limit = key === 'duetAskBots' ? 10000 : key === 'duetBossBot' ? 128 : key === 'duetSessionName' ? (duetSetup?.sessionLimit ?? 512) : 4096
  if (key === 'duetSessionName' && value.length > limit) return t('DuetShorten') + ' ' + limit
  if (value.length > limit) return t('DuetLimit') + ' ' + limit
  return /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(value)
    ? t('DuetInvalid') : ''
}
function writeDuetSetting(key, value) {
  clearTimeout(setupTimer)
  const revision = ++setupRevision
  setupWrites = setupWrites.then(async () => {
    const issue = settingIssue(key, value)
    try {
      if (issue) throw Error()
      const result = await orca.plugin.request('captain.duet.set', { key, value })
      if (!result?.ok) throw Error()
      duetSetup.values[key] = value
      if (key === 'duetAskBots') duetSetup.invalidBots = false
      setupFailures.delete(key)
    } catch {
      setupFailures.set(key, issue || t('SavefailedChangesreverted'))
    }
    paintDuetSetup()
  })
  void setupWrites.then(() => {
    if (revision === setupRevision) void readDuetSetup()
  })
}
// Keep the latest selection while earlier writes are still awaiting acknowledgement.
let askDraft
function askChoices() {
  const boss = duetSetup.values.duetBossBot || bots.find(b => b.id === available(prefs.pins)[0])?.name
  const selected = askDraft ?? (duetSetup.invalidBots ? [] : JSON.parse(duetSetup.values.duetAskBots || '[]'))
  const fold = name => name.normalize('NFKC').replace(/\s+/gu, '').toLowerCase()
  const counts = new Map()
  for (const b of bots) counts.set(fold(b.name), (counts.get(fold(b.name)) || 0) + 1)
  const rows = bots.map(({id, name}) => {
    const locked = name === boss
    const checked = locked || selected.some(b => b.id === id && b.name === name)
    const reason = counts.get(fold(name)) > 1 ? t('DuetDuplicate') : settingIssue('duetBossBot', name)
    const label = locked ? t('duetBossBot') + ' · ' + name : name
    return [id, reason ? reason + ' · ' + label : label, locked || (!!reason && !checked), checked]
  })
  for (const b of selected) {
    if (!bots.some(other => other.id === b.id && other.name === b.name))
      rows.push(['stale:' + b.id, t('Missingbot') + ' · ' + b.name, false, true])
  }
  return rows
}
function toggleAskBot(value) {
  const selected = askDraft ?? (duetSetup.invalidBots ? [] : JSON.parse(duetSetup.values.duetAskBots || '[]'))
  const id = value.replace(/^stale:/, '')
  const next = selected.filter(b => b.id !== id)
  const bot = bots.find(b => b.id === value)
  if (bot && !selected.some(b => b.id === id && b.name === bot.name)) next.push({id, name: bot.name})
  askDraft = next
  writeDuetSetting('duetAskBots', JSON.stringify(next))
  paintDuetSetup()
  void setupWrites.then(() => {
    if (askDraft !== next) return
    askDraft = undefined
    paintDuetSetup()
  })
}
function settingChoices(key) {
  if (key === 'duetAskBots') return askChoices()
  const boss = key === 'duetBossBot'
  const firstId = available(prefs.pins)[0]
  const first = bots.find(b => b.id === firstId)
  const label = boss ? t('DuetFirst') + ' · ' + (first?.name || t('Missingbot')) : t('DuetClear')
  const names = boss ? bots.map(b => b.name) : duetSetup.workspaces
  const counts = new Map()
  for (const name of names) counts.set(name, (counts.get(name) || 0) + 1)
  return [['', label], ...names.map(name => {
    const reason = counts.get(name) > 1 ? t('DuetDuplicate') : settingIssue(key, name)
    return [name, reason ? reason + ' · ' + name.slice(0, 80) : name, !!reason || !name.trim() || (!boss && duetSetup.truncated)]
  })]
}
function openSettingPicker(trigger, key) {
  if (popup?.dataset.setting === key) return closePicker()
  if (popup) closePicker()
  popup = el('div', document.body, 'picker')
  popup.dataset.setting = key
  popup.setAttribute('role', 'listbox')
  if (key === 'duetAskBots') popup.setAttribute('aria-multiselectable', 'true')
  popup.setAttribute('aria-label', trigger.getAttribute('aria-label'))
  trigger.setAttribute('aria-expanded', 'true')
  syncSettingPicker()
}
function syncSettingPicker() {
  const key = popup.dataset.setting
  const choices = settingChoices(key)
  const version = JSON.stringify([choices, duetSetup.values[key]])
  if (popup.dataset.version === version) return positionPicker()
  const initial = !popup.dataset.version
  const scroll = popup.scrollTop
  const previous = document.activeElement
  const index = [...popup.querySelectorAll('button:enabled')].indexOf(previous)
  // A wheel scroll can leave keyboard focus outside the viewport.
  const oldBounds = popup.getBoundingClientRect()
  const oldRect = previous?.getBoundingClientRect()
  const wasVisible = index >= 0 && oldRect.bottom > oldBounds.top && oldRect.top < oldBounds.bottom
  popup.dataset.version = version
  popup.replaceChildren()
  const options = []
  for (const [value, text, disabled, checked] of choices) {
    const selected = checked ?? (!disabled && value === duetSetup.values[key])
    const option = btn(popup, text, event => {
      if (key === 'duetAskBots') {
        event.stopPropagation()
        return toggleAskBot(value)
      }
      closePicker()
      writeDuetSetting(key, value)
    }, 'flat')
    option.setAttribute('role', 'option')
    option.setAttribute('aria-selected', selected)
    option.disabled = !!disabled
    option.value = value
    option.tabIndex = -1
    if (selected) el('i', option).append(glyph('check'))
    if (!disabled) options.push(option)
  }
  popup.onkeydown = e => {
    const index = options.indexOf(document.activeElement)
    const next = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: options.length - 1 }[e.key]
    if (e.key === 'Tab') return closePicker()
    if (!options.length || typeof next !== 'number') return
    e.preventDefault()
    options[(next + options.length) % options.length].focus()
  }
  positionPicker()
  const selected = options.find(n => n.getAttribute('aria-selected') === 'true') || options[0]
  if (!options.length) {
    popup.tabIndex = -1
    popup.focus({ preventScroll: true })
    return
  }
  if (initial) return selected.focus()
  popup.scrollTop = scroll
  if (index < 0) return
  const next = options.find(n => n.value === previous.value) || options[Math.min(index, options.length - 1)]
  next.focus({ preventScroll: true })
  if (!wasVisible) return
  const rect = next.getBoundingClientRect()
  const bounds = popup.getBoundingClientRect()
  if (rect.bottom > bounds.bottom) popup.scrollTop += rect.bottom - bounds.bottom
  else if (rect.top < bounds.top) popup.scrollTop -= bounds.top - rect.top
}
function paintDuetSetup() {
  const box = root.querySelector('.duetSetup')
  if (!box) return
  box.querySelector('.setupStatus').textContent = setupError || duetSetup?.problem || ''
  for (const trigger of box.querySelectorAll('button[data-setting]')) {
    const key = trigger.dataset.setting
    const value = duetSetup?.values[key]
    const text = !duetSetup ? t('Loading') : key === 'duetAskBots'
      ? askChoices().filter(row => row[3]).map(row => row[1]).join(', ') || t('Missingbot')
      : value || settingChoices(key)[0][1]
    trigger.disabled = !duetSetup
    trigger.querySelector('span').textContent = text
    trigger.dataset.tip = text
    trigger.setAttribute('aria-label', t(key) + ' · ' + text)
  }
  box.querySelector('.askStatus').textContent = duetSetup?.invalidBots ? t('AskInvalid') : ''
  const boss = duetSetup?.values.duetBossBot
  const matches = bots.filter(b => b.name === boss).length
  box.querySelector('.bossStatus').textContent = boss && settingIssue('duetBossBot', boss) || (!boss || matches === 1 ? '' : t(matches ? 'DuetDuplicate' : 'Missingbot'))
  for (const status of box.querySelectorAll('[data-error]')) {
    const message = setupFailures.get(status.dataset.error)
    status.textContent = message || ''
    if (message) btn(status, t('Cancel'), () => {
      setupFailures.delete(status.dataset.error)
      paintDuetSetup()
    }, 'flat')
  }
  if (popup?.dataset.setting) syncSettingPicker()
  const input = box.querySelector('input')
  input.disabled = !duetSetup
  input.value = sessionDraft ?? duetSetup?.values.duetSessionName ?? ''
}
function duetControls(parent) {
  const box = card(parent, t('DuetSetup'))
  box.classList.add('duetSetup')
  for (const key of ['duetWorkspace', 'duetBossBot', 'duetAskBots']) {
    el('small', box, '', t(key))
    const trigger = btn(box, t('Loading'), () => openSettingPicker(trigger, key))
    trigger.dataset.setting = key
    trigger.setAttribute('aria-haspopup', 'listbox')
    trigger.setAttribute('aria-expanded', popup?.dataset.setting === key)
    trigger.append(glyph('chevron-left'))
    trigger.onkeydown = e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        openSettingPicker(trigger, key)
      }
    }
    el('div', box, 'alert').dataset.error = key
    if (key === 'duetAskBots') {
      el('div', box, 'askStatus alert').setAttribute('role', 'status')
      el('small', box, 'askHint', t('AskNote'))
    }
    if (key === 'duetBossBot') el('div', box, 'bossStatus alert').setAttribute('role', 'status')
    if (key === 'duetWorkspace') el('div', box, 'setupStatus alert').setAttribute('role', 'status')
  }
  const field = el('label', box)
  el('small', field, '', t('duetSessionName'))
  const input = el('input', field)
  input.type = 'text'
  input.oninput = () => { sessionDraft = input.value }
  input.onchange = () => {
    if (sessionDraft === undefined) return
    sessionDraft = undefined
    writeDuetSetting('duetSessionName', input.value)
  }
  el('div', box, 'alert').dataset.error = 'duetSessionName'
  input.onkeydown = e => {
    if (e.key === 'Enter') input.blur()
    if (e.key !== 'Escape') return
    e.stopPropagation()
    e.preventDefault()
    sessionDraft = undefined
    setupFailures.delete('duetSessionName')
    paintDuetSetup()
  }
  parent.onscroll = () => { if (popup?.dataset.setting) positionPicker() }
  paintDuetSetup()
}
function resetControls(f) {
    if (prefs.groupOrder?.length)
      btn(f, t('Restoreoriginaldepartmentord'),
        () => save({ ...prefs, groupOrder: [] }), 'flat')
    const reset = card(f, t('Reset'))
    el(
      'p',
      reset,
      '',
      t('OnlyCaptainRoomchoicesandrea')
    )
    const actions = el('div', reset, 'actions')
    if (confirming) {
      btn(actions, t('Cancel'), () => {
        confirming = false
        render()
      })
      btn(actions, t('Confirmreset'), resetRoom, 'alert')
    } else
      btn(actions, t('ResetCaptainRoom'), () => {
        confirming = true
        render()
      })
}
function setup() {
  pendingForm = false
  const f = el('form', root)
  f.onsubmit = (e) => e.preventDefault()
  const names = [
    settings,
    t('Choosefirstmates'),
    departmentsTitle,
    t('EnterCaptainRoom')
  ]
  const top = el('div', f, 'top')
  el('h2', top, '', step + ' / 3 · ' + names[step])
  const a = card(
    f,
    [
      null,
      t('PininselectionorderChooseatl'),
      null,
      t('Displaymodes')
    ][step]
  )
  if (step === 1) {
    const list = el('div', a, 'mates')
    if (!bots.length) el('p', list, '', t('CreateabotinOrca'))
    for (const b of bots)
      choice(
        list,
        b.name,
        draft.pins.includes(b.id),
        (v) => {
          draft.pins = v ? [...draft.pins, b.id] : draft.pins.filter((id) => id !== b.id)
          next.disabled = !available(draft.pins).length
          if (pendingForm) render()
        },
        b
      )
  } else if (step === 2) {
    departmentChoices(a, draft, (next) => {
      draft = next
    })
  } else {
    for (const [i, k] of ['everyone', 'projects'].entries())
      choice(a, modes[i + 1], draft[k], (v) => (draft[k] = v))
  }
  const actions = el('div', f, 'actions')
  if (step > 1)
    btn(actions, t('Back'), () => {
      step--
      render()
    })
  const next = btn(
    actions,
    step === 3 ? names[3] : t('Next'),
    () => {
      if (!available(draft.pins).length) {
        step = 1
        return render()
      }
      if (step < 3) {
        step++
        render()
      } else void save(draft, true)
    },
    'primary'
  )
  next.disabled = step === 1 && !available(draft.pins).length
}
function relative(ms) {
  if (!ms) return '—'
  const age = Math.max(0, Date.now() - ms),
    min = Math.floor(age / 60000),
    h = Math.floor(min / 60),
    d = Math.floor(h / 24)
  if (!min) return t('now')
  if (!h) return elapsed(locale, min, 'minute')
  if (!d) return elapsed(locale, h, 'hour')
  if (age <= 604800000) return d === 1 ? t('d') : elapsed(locale, d, 'day')
  return new Date(ms).toLocaleDateString(locale, {month:'numeric',day:'numeric'})
}
function updateTimes() {
  const currentMail = filter === 'done' ? recentRows() : snap.mail
  const list = root.querySelector('.list')
  if (list?.moveBefore) {
    const rows = new Map([...list.querySelectorAll('time')].map((n) => [n.dataset.key, n.parentNode]))
    let cursor = list.firstElementChild
    for (const m of currentMail) {
      const row = rows.get(m.key)
      if (!row) continue
      if (row !== cursor) list.moveBefore(row, cursor)
      cursor = row.nextElementSibling
    }
  }
  const byKey = new Map(currentMail.map((m) => [m.key, m.updatedAt]))
  for (const n of root.querySelectorAll('time')) {
    const ms = byKey.get(n.dataset.key),
      row = n.parentNode
    n.textContent = relative(ms)
    n.dataset.tip = ms ? new Date(ms).toLocaleString(locale) : t('Timeunknown')
    row.dataset.tip = row.dataset.title + ' · ' + n.dataset.tip
    row.setAttribute('aria-label', row.dataset.tip)
  }
}
function render() {
  if (dragging) {
    deferredRender = true
    return
  }
  const old = [...root.querySelectorAll('section,.list,form,header')].map((n) => n.scrollTop)
  const index = [...root.querySelectorAll('button,select,input,.split')].indexOf(document.activeElement)
  hideTip()
  root.replaceChildren()
  el(
    'aside',
    root,
    'alert',
    problem || noticeText(snap?.notice)
  ).setAttribute('role', 'status')
  if (!snap) {
    if (!problem) el('p', root, '', t('Loading'))
    return
  }
  if (draft) setup()
  else {
    const h = el('header', root)
    const top = el('div', h, 'top')
    if (!editing) el('small', top, '', t('Pinnedbots'))
    else {
      top.classList.add('breadcrumb')
      const back = showSettings
    const arrow = btn(top, '', back, 'flat back')
    arrow.dataset.tip = t('BackAlt')
    arrow.setAttribute('aria-label', arrow.dataset.tip)
    arrow.append(glyph('chevron-left'))
    btn(top, t('CaptainRoom'), back, 'flat')
    el('span', top, '', '/').setAttribute('aria-hidden', 'true')
    el('h2', top, '', settings)
  }
    const pins = el('div', h, 'pins')
    if (snap.botsReady && !available(prefs.pins).length) {
      btn(pins, t('FirstmatemissingChooseagain'), () => {
        showSettings()
      })
    }
    let duetPlaced = editing
    for (const id of prefs.pins) {
      const b = bots.find((b) => b.id === id)
      if (!b && !editing) continue
      const chip = el('div', pins, 'chip')
      if (b) sortable(person(chip, b, true), 'pins', id, prefs.pins, (pins) => save({ ...prefs, pins }))
      else label(chip, t('Missingbot'))
      if (b && !duetPlaced) {
        duetPlaced = true
        duetBadge(chip, b.name)
      }
      if (editing) {
      const remove = btn(chip, '', () => toggleBot(id), 'flat')
      el('i', remove, 'corner').append(glyph('x'))
      remove.dataset.tip =
        b && available(prefs.pins).length === 1 ? lastReason : t('Remove') + (b?.name || 'Bot')
      remove.setAttribute('aria-label', remove.dataset.tip)
      }
    }
    addButton(pins)
    if (snap.botsReady && available(prefs.pins).length && available(prefs.pins).length < prefs.pins.length)
      el('small', pins, '', t('Somefirstmatesareunavailable'))
    const s = btn(pins, '', showSettings, 'iconButton settingsButton')
    s.classList.toggle('selected', editing)
    s.append(glyph('settings'))
    s.dataset.tip = settings
    s.setAttribute('aria-label', settings)
    s.style.marginLeft = 'auto'
    // The reason for a failed click goes on its own row under the header. It is not inside the header, which clips
    // what overflows it. The row always exists, so role=status is in place; while empty it takes no height.
    const reason = el('div', root, 'duetReason alert')
    reason.setAttribute('role', 'status')
    paintReason(reason)
    const nav = el('nav', root)
    modes.forEach((name, i) => {
      {
        const tab = btn(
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
        if (!editing && ![true, prefs.everyone, prefs.projects][i]) tab.style.visibility = 'hidden'
        if (editing && i) mark(tab, i === 1 ? 'everyone' : 'projects')
      }
    })
    tree(el('section', root))
    splitter()
    inbox()
  }
  root.querySelectorAll('section,.list,form,header').forEach((n, i) => (n.scrollTop = old[i] || 0))
  root.querySelectorAll('button,select,input,.split')[index]?.focus({ preventScroll: true })
  if (popup) syncPicker()
}
function backgroundRender() {
  if (!draft || !root.querySelector('form')) return render()
  pendingForm = true
  root.querySelector('aside').textContent =
    problem || noticeText(snap?.notice)
  const form = root.querySelector('form')
  if (
    step === 1 &&
    !form.querySelector('.reload') &&
    form.querySelectorAll('.mates input').length !== bots.length
  )
    btn(form, t('Updatelist'), render, 'reload')
}
// No raw errors cross the bridge. Logging failures must not trigger another report.
const reported = new Map()
function sendFault(source, code) {
  try {
    void orca.plugin.request('captain.fault', { source, code }).catch(() => {})
  } catch {
    /* Diagnostics must never interrupt the panel. */
  }
}
function recovered(source) {
  if (reported.get(source)?.size === 0) return
  reported.set(source, new Set())
  sendFault(source, 'recovered')
}
function logReadFailure(source, error) {
  const known = [
    'unknown_method',
    'timeout',
    'unavailable',
    'invalid_result',
    'invalid_response',
    'invalid_params',
    'internal_error',
    'request_failed',
    'handler_error',
    'host_error',
    'permission_denied'
  ]
  const code = known.includes(error?.code)
    ? error.code
    : /non-JSON value/i.test(error?.message ?? '')
      ? 'non_json'
      : 'unknown'
  const codes = reported.get(source) ?? new Set()
  if (codes.has(code)) return
  codes.add(code)
  reported.set(source, codes)
  sendFault(source, code)
}
async function refresh() {
  if (locale !== hostLanguage()) return location.reload()
  if (hidden || timer != null) return
  if (busy) {
    again = true
    return
  }
  busy = true
  try {
    if (!prefs && !draft) {
      const old = await orca.storage.get('preferences')
      seen = (await orca.storage.get('seen')) ?? old?.recoverSeen ?? {}
      if (old) {
        const { lead, recoverSeen, ...options } = old
        const orders = old.memberOrder
        const entries = orders && typeof orders === 'object' && !Array.isArray(orders) ? Object.entries(orders) : []
        prefs = {
          ...defaults(), ...options,
          pins: validIds([lead, ...validIds(old.pins)]),
          groupOrder: validIds(old.groupOrder),
          ungroupedOrder: validIds(old.ungroupedOrder),
          memberOrder: Object.fromEntries(entries.map(([id, list]) => [id, validIds(list)]).filter(([, list]) => list.length))
        }
        if (!Array.isArray(prefs.hiddenGroups)) prefs.hiddenGroups = []
        if (!Number.isFinite(prefs.split)) prefs.split = 0.6
        if (lead || recoverSeen) {
          if (recoverSeen) await orca.storage.set('seen', seen)
          await orca.storage.set('preferences', prefs)
        }
      } else draft = defaults()
    }
    const previous = snap
    const reply = await orca.plugin.request('captain.snapshot', { locale })
    recovered('refresh')
    if (reply.loading) {
      problem = ''
      retry = 0
      if (!previous) render()
      return
    }
    snap = reply
    for (const group of snap.groups) group.name ||= missing('unnamed')
    for (const row of [...snap.mail, ...(snap.recent ?? [])]) {
      row.text ||= missing(row.key.startsWith('agent:') ? 'untitled' : 'noContent')
    }
    checkDetail?.()
    const key = JSON.stringify(
      [
        snap.bots,
        snap.groups,
        snap.groupsFresh,
        snap.unassigned,
        snap.projects,
        [...snap.mail].sort((a, b) => a.key.localeCompare(b.key)),
        snap.recent,
        snap.countStatus,
        snap.notice,
        snap.botsReady
      ],
      (k, v) => (k === 'updatedAt' ? undefined : v)
    )
    if (previous && !problem && key === viewKey) {
      updateTimes()
      void photos()
      retry = 0
      return
    }
    viewKey = key
    const previousId = bots.find((b) => b.name === active)?.id
    const nextBots = snap.bots || []
    const rosterChanged =
      JSON.stringify(bots.map((b) => [b.id, b.name])) !== JSON.stringify(nextBots.map((b) => [b.id, b.name]))
    bots = nextBots
    syncPortraits()
    if (previousId) active = bots.find((b) => b.id === previousId)?.name ?? ''
    const restore = !previous && prefs && !draft && snap.view
    if (!active && prefs && retry === 0 && !root.querySelector('header'))
      active = bots.find((b) => b.id === available(prefs.pins)[0])?.name || ''
    problem = ''
    retry = 0
    if (restore) {
      mode = [true, prefs.everyone, prefs.projects][restore.mode] ? restore.mode : 0
      filter = restore.filter === 'done' && !prefs.done ? 'all' : restore.filter
      active = bots.find((b) => b.id === restore.activeId)?.name ?? ''
    }
    if (rosterChanged && draft && !step) render()
    else backgroundRender()
    if (restore) {
      root.querySelector('header').scrollTop = restore.header
      root.querySelector('section').scrollTop = restore.tree
      root.querySelector('.list').scrollTop = restore.list
    }
    void photos()
  } catch (error) {
    logReadFailure('refresh', error)
    problem = t('Readfailedretrying')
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
orca.plugin.on('captain.duet', (e) => setDuet(e))
const initialDuetGeneration = duetGeneration
void orca.plugin.request('captain.duet.state').then((r) => initialDuetGeneration === duetGeneration && setDuet(r), () => {})
async function heartbeat() {
  if (locale !== hostLanguage()) return location.reload()
  if (hidden) return
  if (snap && !draft) {
    updateTimes()
    if (renderedRecent !== recentRows().reduce((sum, m) => sum + (m.workerCount || 1), 0)) render()
    const byId = new Map(snap.mail.map((m) => [m.key, m]))
    if (
      [...root.querySelectorAll('time')].some((n) => {
        const m = byId.get(n.dataset.key)
        return (
          m &&
          ((m.status === 'done' && Date.now() - (m.doneAt ?? m.updatedAt) >= 86400000) ||
            (m.status === 'failed' && m.settledAt != null && Date.now() - m.settledAt > 604800000))
        )
      })
    )
      render()
  }
  try {
    const r = await orca.plugin.request('captain.heartbeat')
    recovered('captain.heartbeat')
    if (problem || !snap || snap.version !== r.version) return refresh()
    else {
      void photos()
    }
  } catch (error) {
    logReadFailure('captain.heartbeat', error)
    warn(t('Disconnecteddatamaybestale'))
  }
}
function pause() {
  hidden = true
  clearTimeout(setupTimer)
  for (const retry of retries.values()) clearTimeout(retry.timer)
  retries.clear()
  clearInterval(beat)
  clearTimeout(timer)
  timer = null
}
function resume() {
  if (!hidden && beat) return
  hidden = false
  if (editing) void readDuetSetup()
  beat = setInterval(heartbeat, 60000)
  void refresh()
}
window.addEventListener('pagehide', pause)
window.addEventListener('pageshow', () => {
  if (!document.hidden) resume()
})
document.addEventListener('visibilitychange', () => (document.hidden ? pause() : resume()))
if (!document.hidden) resume()
