const root = document.documentElement
const language = document.querySelector('#language')
const theme = document.querySelector('#theme')
const modes = [...document.querySelectorAll('.switch button')]
const shot = document.querySelector('img')
const narrow = matchMedia('(max-width: 600px)')
narrow.addEventListener('change', render)
let english = false
let dark = matchMedia('(prefers-color-scheme: dark)').matches
let current = 0

for (const node of document.querySelectorAll('[data-en]')) node.dataset.zh = node.textContent
function render() {
  root.lang = english ? 'en' : 'zh-Hant'
  root.classList.toggle('dark', dark)
  language.textContent = english ? '繁中' : 'EN'
  theme.setAttribute('aria-label', english ? theme.dataset.label : '深色模式')
  theme.setAttribute('aria-pressed', dark)
  const lang = english ? 'en' : 'zh'
  for (const node of document.querySelectorAll('[data-en]')) {
    node.textContent = node.dataset[lang].replace('|', '\n')
  }
  modes.forEach((button, i) => button.setAttribute('aria-pressed', current === i))
  shot.src = (narrow.matches ? 'mobile-' : '') + lang + '-' + current + (dark ? '-dark.png' : '-light.png')
  shot.parentElement.href = shot.src
  shot.parentElement.setAttribute('aria-label', (english ? 'View full size · ' : '查看原圖 · ') + modes[current].textContent)
  shot.alt = modes[current].textContent + (english ? ' · Two items need you' : ' · 兩項等我回覆')
  document.querySelector('figcaption').textContent = (english ? 'Sample data · ' : '示範資料 · ') + modes[current].textContent
}
language.onclick = () => { english = !english; render() }
theme.onclick = () => { dark = !dark; render() }
modes.forEach((button, i) => button.onclick = () => { current = i; render() })
render()

// Place optional local films beside this script as zh.mp4 and en.mp4.
function loadFilm() {
  const lang = english ? 'en' : 'zh'
  const previous = document.querySelector('video')
  if (previous) {
    previous.pause()
    previous.removeAttribute('src')
    previous.load()
    previous.parentElement.remove()
  }
  const section = document.createElement('section')
  section.hidden = true
  const video = document.createElement('video')
  video.controls = true
  video.playsInline = true
  video.preload = 'auto'
  video.setAttribute('aria-label', english ? 'CaptainRoom overview' : '船長室介紹')
  video.oncanplay = () => { section.hidden = false }
  video.onerror = () => { section.remove() }
  section.append(video)
  document.querySelector('.hero').after(section)
  video.src = lang + '.mp4'
}
loadFilm()
language.addEventListener('click', loadFilm)

const copy = document.querySelector('#copy')
const command = document.querySelector('#command')
copy.onclick = async () => {
  try {
    await navigator.clipboard.writeText(command.textContent)
    copy.textContent = english ? 'Copied' : '已複製'
  } catch {
    const range = document.createRange()
    range.selectNodeContents(command)
    const selection = window.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
    copy.textContent = english ? 'Copy manually' : '請手動複製'
  }
}
