const page = document.documentElement,
  $ = (s) => document.querySelector(s)
const names = {
  en: 'English',
  zh: '简体中文',
  'zh-Hant': '繁體中文',
  ko: '한국어',
  ja: '日本語',
  es: 'Español',
  fr: 'Français',
  pt: 'Português',
  ru: 'Русский',
  tr: 'Türkçe',
  de: 'Deutsch',
}
const picker = $('select')
for (const [tag, name] of Object.entries(names)) picker.add(new Option(name, tag))
const videos = { en: '', 'zh-Hant': '' }
const url = new URL(location.href)
function read(k) {
  try {
    return localStorage.getItem('captain-' + k)
  } catch {
    return null
  }
}
function save(k, v) {
  try {
    localStorage.setItem('captain-' + k, v)
  } catch {}
}
const preferred = /^zh-(TW|HK|MO|Hant)/i.test(navigator.language)
  ? 'zh-Hant'
  : navigator.language.split('-')[0]
picker.value = [url.searchParams.get('lang'), read('lang'), preferred, 'en'].find((l) =>
  Object.hasOwn(names, l),
)
let light = read('theme') === 'light',
  copyTimer
function render() {
  const lang = picker.value,
    theme = light ? 'light' : 'dark',
    text = translations[lang].split('|')
  page.lang = lang
  page.className = theme
  save('lang', lang)
  save('theme', theme)
  $('#theme').setAttribute('aria-pressed', light)
  document.querySelectorAll('[data-i]').forEach((el) => (el.textContent = text[el.dataset.i]))
  $('#demo').src = 'demo/index.html?lang=' + lang + '&theme=' + theme
  const video = $('video'),
    source = videos[lang === 'zh' ? 'zh-Hant' : lang]
  video.hidden = !source
  if (source) video.src = source
  else video.removeAttribute('src')
  $('#copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText($('code').textContent)
      $('#copy').textContent = text[14]
      clearTimeout(copyTimer)
      copyTimer = setTimeout(() => ($('#copy').textContent = translations[page.lang].split('|')[13]), 1500)
    } catch {
      window.getSelection().selectAllChildren($('code'))
    }
  }
}
picker.onchange = () => {
  const y = scrollY
  url.searchParams.set('lang', picker.value)
  url.hash = location.hash
  history.replaceState(null, '', url)
  render()
  scrollTo(0, y)
}
$('#theme').onclick = () => {
  light = !light
  render()
}
render()
