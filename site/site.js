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
picker.replaceChildren()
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
// 'captain-language' holds only a language the visitor picked. The older 'captain-lang' was also
// written on every visit from the browser language, so it is not a choice and is ignored.
picker.value = [url.searchParams.get('lang'), read('language'), 'en'].find((l) => Object.hasOwn(names, l))
let light = read('theme') === 'light',
  copyTimer
// Wait until a crop approaches the viewport, including on a language change.
const crops = [...document.querySelectorAll('.features article > img')]
const nearby = new IntersectionObserver(
  (entries) => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue
      target.src = target.dataset.url
      nearby.unobserve(target)
    }
  },
  { rootMargin: '140px' },
)

function render() {
  const lang = picker.value,
    theme = light ? 'light' : 'dark',
    text = translations[lang].split('|')
  page.lang = lang
  page.className = theme
  save('theme', theme)
  $('#theme').setAttribute('aria-pressed', light)
  document.querySelectorAll('[data-i]').forEach((el) => (el.textContent = text[el.dataset.i]))
  document.querySelectorAll('[data-alt]').forEach((el) => (el.alt = text[el.dataset.alt]))
  $('#demo').src = 'demo/index.html?lang=' + lang + '&theme=' + theme
  crops.forEach((img, i) => {
    img.dataset.url = 'details/' + lang + '-' + theme + '-' + (i + 1) + '.webp'
    img.removeAttribute('src')
    nearby.unobserve(img)
    nearby.observe(img)
  })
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
  save('language', picker.value)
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

// Measure the translated blocks with their actual font and wrapping width.
// The temporary copies never participate in normal flow or accessibility.
const blocks = [...document.querySelectorAll('.content :is(:is(h2,p,dd)[data-i]:not([data-fit] *),[data-fit])')]
const catalog = Object.entries(translations).map(([lang, words]) => [lang, words.split('|')])
function fitLanguages() {
  const widths = blocks.map((el) => el.getBoundingClientRect().width)
  const probes = blocks.map((el, i) =>
    catalog.map(([lang, text]) => {
      const probe = el.cloneNode(true)
      probe.lang = lang
      for (const node of el.dataset.i ? [probe] : probe.querySelectorAll('[data-i]'))
        node.textContent = text[node.dataset.i]
      probe.style.cssText =
        'position:fixed;visibility:hidden;top:0;left:0;min-height:0;width:' + widths[i] + 'px'
      el.after(probe)
      return probe
    }),
  )
  const heights = probes.map((group) =>
    Math.ceil(Math.max(...group.map((el) => el.getBoundingClientRect().height))),
  )
  probes.flat().forEach((el) => el.remove())
  blocks.forEach((el, i) => (el.style.minHeight = heights[i] + 'px'))
}
document.fonts.ready.then(() => {
  fitLanguages()
  let width = document.documentElement.clientWidth
  new ResizeObserver(() => {
    if (width !== document.documentElement.clientWidth) {
      width = document.documentElement.clientWidth
      fitLanguages()
    }
  }).observe(document.documentElement)
})
