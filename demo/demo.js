const $ = (s) => document.querySelector(s),
  tag = new URLSearchParams(location.search).get('lang'),
  lang = Object.hasOwn(strings, tag) ? tag : 'zh-Hant'
document.documentElement.lang = lang
document.documentElement.className =
  new URLSearchParams(location.search).get('theme') === 'light' ? 'light' : 'dark'
const [
  names,
  jobs,
  project,
  search,
  title,
  ,
  wait,
  busy,
  ask,
  answer,
  q1,
  q2,
  placeholder,
  back,
  yes,
  no,
  ready,
] = strings[lang].split('|')
const [tools, waiting, mainChat, logs, auto] = chromeText[lang].split('|')
const tasks = jobs.split(' '),
  departments = names.split(' '),
  questions = { 1: q2, 3: q1 }
const icon = (n) => '<i style="--icon:url(svg/' + n + '.svg)"></i>'
const bots = departments.map((role, i) => ({
  id: 'b' + i,
  name: i ? ['', 'Mira', 'Sol', 'Luna', 'Rio'][i] : role,
  reachable: true,
  avatarKey: 'mascot:' + 'ABEGH'[i] + '1',
  workers: [],
}))
const mail = bots
  .slice(1)
  .map(({ name }, j) => {
    const i = j + 1,
      text = tasks[j],
      pending = i in questions
    if (!pending)
      bots[i].workers.push({
        state: 'working',
        agent: 'codex',
        sessionId: 's' + i,
        worktreeId: null,
        botName: name,
        title: text,
        projectId: 'p',
        project,
      })
    return {
      key: 'k' + i,
      itemId: String(i),
      botName: name,
      text,
      agent: 'codex',
      project,
      status: pending ? 'needs-you' : 'in-progress',
      workerCount: +!pending,
      updatedAt: Date.now() - i * 60000,
      open: { kind: 'bot', botName: name },
    }
  })
  .sort((a, b) => Number(b.status === 'needs-you') - Number(a.status === 'needs-you'))
const snapshot = {
  groupsFresh: true,
  botsReady: true,
  countStatus: 'live',
  version: 1,
  projects: [{ id: 'p', name: project, workspaceId: 'w' }],
  bots,
  mail,
  groups: bots
    .slice(1)
    .map((b, j) => ({ id: 'g' + j, name: departments[j + 1], folderWorkspaceId: null, members: [b] })),
  unassigned: [],
}
const db = {
  preferences: {
    lead: 'b0',
    pins: ['b0'],
    everyone: true,
    projects: true,
    split: 0.58,
    showLoose: false,
    showCrew: false,
  },
}
window.mock = {
  locale: lang,
  storage: {
    get: async (k) => db[k] ?? null,
    set: async (k, v) => (db[k] = v),
    delete: async (k) => delete db[k],
  },
  plugin: {
    on() {},
    request: async (k, v) => {
      if (k === 'captain.snapshot') return snapshot
      if (k === 'captain.detail')
        return {
          state: 'waiting',
          title: tasks[v.id - 1],
          updatedAt: Date.now(),
          text: project,
          questions: [{ question: questions[v.id], options: [yes, no] }],
        }
      if (k === 'captain.open')
        chat(
          Number(v.replyId) ||
            Math.max(
              0,
              bots.findIndex(
                (b) =>
                  departments[bots.indexOf(b)] === v.name ||
                  b.name === v.botName ||
                  (v.sessionId && b.workers[0]?.sessionId === v.sessionId),
              ),
            ),
          !!v.replyId,
        )
      return { ok: true, version: 1 }
    },
  },
}
const avatar = (i) => '<img alt="" src="' + icons[bots[i].avatarKey.slice(7)] + '">'
$('aside').innerHTML =
  '<div>' +
  ['layers', 'inbox', 'list', 'calendar', 'folders', 'git-pull-request', 'message-circle', 'settings']
    .map(icon)
    .join('') +
  '</div><header>' +
  icon('panel-left') +
  '<em></em>' +
  icon('arrow-left') +
  icon('arrow-right') +
  '</header><label>' +
  icon('search') +
  '<input placeholder="' +
  search +
  '"></label><h4>Bots<em></em>' +
  icon('search') +
  icon('plus') +
  '</h4>' +
  bots
    .map(
      ({ name }, i) =>
        '<button>' +
        avatar(i) +
        '<span>' +
        name +
        '<small>' +
        icon('folder') +
        (i ? tasks[i - 1] : mainChat) +
        '</small></span><b>' +
        '09:4' +
        (8 - i) +
        '<small>' +
        (questions[i] ? wait : '') +
        '</small>' +
        '</b></button>',
    )
    .join('') +
  '<h4>' +
  icon('folders') +
  project +
  '</h4><h4>' +
  icon('folder') +
  'Atlas</h4><h4>' +
  icon('folder') +
  'Polaris</h4>'
const rows = [...document.querySelectorAll('aside button')]
rows.forEach((r, i) => (r.onclick = () => chat(i)))
$('input').oninput = (e) =>
  rows.forEach(
    (r) =>
      (r.style.display = r.textContent.toLowerCase().includes(e.target.value.toLowerCase()) ? '' : 'none'),
  )
$('nav').innerHTML =
  ['Home', ...tools.split(' ')]
    .map(
      (t, i) =>
        '<span>' + icon(['house', 'plug', 'message-circle', 'users', 'files'][i]) + ' ' + t + '</span>',
    )
    .join('') +
  '<label class=active>' +
  icon('layers') +
  title +
  '</label><em></em>' +
  icon('panel-right')
$('footer').innerHTML =
  ready +
  icon('chart-no-axes-column') +
  '21%' +
  icon('clock') +
  '54%' +
  icon('battery') +
  '98%　US$ 0.00' +
  icon('rotate-ccw') +
  '<em></em>' +
  icon('coffee') +
  icon('panels-top-left') +
  ' 0 ' +
  icon('square-terminal') +
  logs +
  icon('bell') +
  waiting +
  ' 2 ' +
  icon('settings')
const notes = bots.map(() => [])
function chat(i, reply = false) {
  if ($('iframe').hasAttribute('src')) document.body.classList.add('chat')
  rows.forEach((r, j) => r.classList.toggle('active', i === j))
  $('section').innerHTML =
    '<header><button id=returnPanel>' +
    icon('arrow-left') +
    back +
    '</button><label>' +
    avatar(i) +
    bots[i].name +
    icon('x') +
    '</label>' +
    icon('plus') +
    '<em></em>' +
    icon('ellipsis') +
    '</header><summary>' +
    (i
      ? '<button id=back>' +
        icon('arrow-left') +
        back +
        '</button><p>' +
        departments[i] +
        ' · ' +
        bots[i].name +
        '</p><strong>' +
        tasks[i - 1] +
        '</strong><p>' +
        (questions[i] || busy + ' · ' + project) +
        '</p>' +
        (reply ? '<button>' + yes + '</button><button>' + no + '</button>' : '')
      : '<strong>' +
        project +
        '</strong><blockquote>' +
        ask +
        '</blockquote>' +
        answer +
        '<p><strong>' +
        busy +
        '</strong></p><ul>' +
        tasks
          .flatMap((t, j) => (questions[j + 1] ? [] : ['<li>' + bots[j + 1].name + ' · ' + t + '</li>']))
          .join('') +
        '</ul><strong>' +
        wait +
        '</strong><ul>' +
        Object.entries(questions)
          .map(([k, q]) => '<li>' + bots[k].name + ' · ' + q + '</li>')
          .join('') +
        '</ul><small>' +
        ['copy', 'thumbs-up', 'thumbs-down', 'rotate-ccw'].map(icon).join('　') +
        '　09:48</small>') +
    '</summary><form><textarea placeholder="' +
    placeholder +
    '"></textarea><div>' +
    icon('plus') +
    auto +
    '<em></em>' +
    icon('audio-lines') +
    icon('mic') +
    '<button aria-label="' + sendLabel[lang] + '">' +
    icon('arrow-up') +
    '</button></div></form><small class=workspace>' +
    icon('folder') +
    ' ' +
    project +
    '</small>'
  if (i)
    $('#back').onclick = () => {
      chat(0)
      document.body.classList.remove('chat')
      $('iframe').focus()
    }
  $('#returnPanel').onclick = () => {
    document.body.classList.remove('chat')
    $('iframe').focus()
  }
  document.querySelectorAll('summary button:not(#back)').forEach(
    (b) =>
      (b.onclick = () => {
        $('textarea').value = b.textContent
      }),
  )
  for (const text of notes[i])
    $('summary').appendChild(document.createElement('blockquote')).textContent = text
  $('form').onsubmit = (e) => {
    e.preventDefault()
    if ($('textarea').value) notes[i].push($('textarea').value)
    chat(i, reply)
    $('textarea').focus()
  }
  if (reply) $('#back').focus()
  else if (document.body.classList.contains('chat') && matchMedia('(max-width:910px)').matches)
    $('#returnPanel').focus()
}
chat(0)
document.body.classList.remove('chat')
$('iframe').src = 'panel/dashboard.html'
