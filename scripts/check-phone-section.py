# Measure the phone channel and permissions sections of site/ in every language, width and theme, and save its screenshots.
#
# Usage (from the repository root):
#   python scripts/check-phone-section.py --out shots-tmp   (delete the folder after review)
#
# Needs Python with Playwright and an installed Microsoft Edge. Runs headless, in parallel tabs,
# and serves site/ on 127.0.0.1. Exits with 1 when anything is wrong.
import argparse
import asyncio
import functools
import http.server
import json
import sys
import threading
import time
from pathlib import Path

from playwright.async_api import async_playwright

SITE = Path(__file__).resolve().parents[1] / 'site'
MANIFEST = json.loads((SITE.parent / 'orca-plugin.json').read_text(encoding='utf8'))
LANGS = 'en zh zh-Hant ko ja es fr pt ru tr de'.split()
WIDTHS = [360, 768, 1024, 1440]

MEASURE = r"""() => {
  const bad = [], box = el => el.getBoundingClientRect(), own = document.querySelector('#phone')
  const same = (a, b) => Math.abs(a - b) < 0.6
  if (document.documentElement.scrollWidth > innerWidth) bad.push('page scrolls sideways')
  const r = box(own)
  for (const other of document.querySelectorAll('.features article, #install, #permissions, footer')) {
    const o = box(other)
    if (!same(o.left, r.left) || !same(o.right, r.right)) bad.push('edges differ from ' + (other.id || other.tagName))
  }
  for (const el of document.querySelectorAll('#phone *, #permissions *')) {
    if (el.closest('svg')) continue
    const r = box(el.closest('#phone, #permissions'))
    const b = box(el), name = el.tagName + '.' + el.className + '[' + (el.dataset.i ?? '') + ']'
    if (b.left < r.left - 1 || b.right > r.right + 1 || b.top < r.top || b.bottom > r.bottom) bad.push('outside section ' + name)
    if (getComputedStyle(el).display !== 'inline' && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
        && !el.matches('.face, i')) bad.push('overflow ' + name)
    if (el.dataset.i && !el.textContent.trim()) bad.push('no text ' + name)
  }
  for (const holder of document.querySelectorAll('.phone, .mate, .chip, #phone li, .me, #permissions :is(p, dt, dd)')) {
    const range = document.createRange()
    range.selectNodeContents(holder)
    const h = box(holder)
    for (const t of range.getClientRects())
      if (t.left < h.left - 1 || t.right > h.right + 1 || t.bottom > h.bottom + 1) { bad.push('text leaves ' + holder.className); break }
  }
  const wanted = WANTED, shown = [...document.querySelectorAll('#permissions dt')].map(e => e.textContent)
  if (shown.join() !== wanted.join()) bad.push('permissions differ from the manifest: ' + shown)
  const parts = ['#phone', '#phone h2', '.phone', '.mate', '.chip', '#phone ol', '#phone figcaption', '#phone .body', '#install', '#permissions', '#permissions dt', '#permissions dd', 'footer']
  const layout = parts.flatMap(s => [...document.querySelectorAll(s)].map(e => Math.round(box(e).top + scrollY)))
  // The paragraphs flow inside one reserved block. Report how much of it the current language leaves empty.
  const spare = Math.round(box(document.querySelector('#phone .body')).bottom - box(document.querySelector('.guide')).bottom)
  return { bad, layout, spare, height: Math.round(r.height) }
}""".replace('WANTED', json.dumps([c['kind'] for c in MANIFEST['capabilities']]))


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


class Server(http.server.ThreadingHTTPServer):
    # Parallel tabs open many connections at once; the default queue of 5 refuses some.
    request_queue_size = 128


async def open_page(browser, url, width, theme, errors):
    context = await browser.new_context(
        viewport={'width': width, 'height': 1000}, device_scale_factor=2, reduced_motion='reduce')
    await context.add_init_script(f"localStorage.setItem('captain-theme', '{theme}')")
    page = await context.new_page()
    page.set_default_timeout(10000)
    page.on('pageerror', lambda e: errors.append(f'{width} {theme} {e}'))
    page.on('console', lambda m: errors.append(f'{width} {theme} {m.text}') if m.type == 'error' else None)
    page.on('response', lambda r: errors.append(f'{r.status} {r.url}') if r.status >= 400 else None)
    await page.goto(url)
    return page


async def measure(browser, url, width, theme, errors, problems):
    # Languages change through the picker, as a visitor does it, so movement between them shows up.
    page = await open_page(browser, url + '?lang=en', width, theme, errors)
    await page.evaluate('document.fonts.ready')
    await page.wait_for_timeout(300)
    first, spare = None, {}
    for lang in LANGS:
        await page.select_option('header select', lang)
        await page.wait_for_timeout(150)
        result = await page.evaluate(MEASURE)
        spare[lang] = result['spare']
        first = first or result['layout']
        if result['layout'] != first:
            result['bad'].append(f'moved from {first} to {result["layout"]}')
        problems += [f'{lang} {width} {theme}: {b}' for b in result['bad']]
    print(f'{width} {theme}: {len(LANGS)} languages, section height {result["height"]}, spare {spare}', flush=True)
    await page.context.close()


async def shoot(browser, url, lang, width, theme, out, errors, full=False, part='phone'):
    page = await open_page(browser, url + '?lang=' + lang, width, theme, errors)
    await page.evaluate('document.fonts.ready')
    for image in await page.locator('.features img').all():
        await image.scroll_into_view_if_needed()
        await page.wait_for_timeout(150)
    await page.wait_for_function("[...document.querySelectorAll('.features img')].every(i => i.complete && i.naturalWidth)")
    await page.wait_for_timeout(500)
    if full:
        await page.evaluate('scrollTo(0, 0)')
        await page.screenshot(path=out / f'page-{lang}-{width}-{theme}.png', full_page=True)
    else:
        box = await page.evaluate("""part => { const b = document.querySelector('#' + part).getBoundingClientRect()
          return { x: 0, y: b.top + scrollY - 24, width: innerWidth, height: b.height + 48 } }""", part)
        await page.screenshot(path=out / f'{part}-{lang}-{width}-{theme}.png', full_page=True, clip=box)
    await page.context.close()


async def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--out', required=True)
    out = Path(parser.parse_args().out)
    out.mkdir(parents=True, exist_ok=True)
    server = Server(('127.0.0.1', 0), functools.partial(Quiet, directory=str(SITE)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url, errors, problems, start = f'http://127.0.0.1:{server.server_port}/', [], [], time.time()
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(channel='msedge')
        slots = asyncio.Semaphore(4)

        async def run(job):
            async with slots:
                await job

        themes = ['dark', 'light']
        jobs = [measure(browser, url, w, t, errors, problems) for w in WIDTHS for t in themes]
        jobs += [shoot(browser, url, l, w, t, out, errors) for l in ['zh-Hant', 'en'] for w in [1440, 390] for t in themes]
        jobs.append(shoot(browser, url, 'zh-Hant', 1440, 'dark', out, errors, full=True))
        jobs += [shoot(browser, url, 'zh-Hant', w, 'dark', out, errors, part='permissions') for w in [1440, 390]]
        await asyncio.gather(*map(run, jobs))
        await browser.close()
    server.shutdown()
    for line in problems + errors:
        print('FAIL', line)
    print(f'{len(problems)} layout problems, {len(errors)} console or network errors, {time.time() - start:.0f}s')
    sys.exit(bool(problems or errors))


if __name__ == '__main__':
    asyncio.run(main())
