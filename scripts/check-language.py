# Check that site/ is English by default, in the raw HTML and for every browser language,
# and that only a language the visitor picked (or one in the URL) changes that.
#
# Usage (from the repository root):
#   python scripts/check-language.py --out shots-tmp   (delete the folder after review)
#
# Needs Python with Playwright and an installed Microsoft Edge. Serves site/ on 127.0.0.1.
# Exits with 1 when anything is wrong.
import argparse
import asyncio
import functools
import http.server
import re
import sys
import threading
from pathlib import Path

from playwright.async_api import async_playwright

SITE = Path(__file__).resolve().parents[1] / 'site'
LANGS = 'en zh zh-Hant ko ja es fr pt ru tr de'.split()
CJK = re.compile(r'[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]')
STATE = """() => ({
  lang: document.documentElement.lang, picker: document.querySelector('header select').value,
  label: document.querySelector('header select').selectedOptions[0].text,
  options: document.querySelector('header select').options.length,
  text: [...document.querySelectorAll('[data-i]')].map(e => e.textContent),
  hidden: [...document.querySelectorAll('[data-i]')].filter(e => getComputedStyle(e).visibility === 'hidden').length,
  demo: document.querySelector('#demo').getAttribute('src'),
  crops: [...document.querySelectorAll('.features article > img')].map(i => i.dataset.url || i.getAttribute('src')),
  sideways: document.documentElement.scrollWidth > innerWidth,
})"""


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


class Server(http.server.ThreadingHTTPServer):
    request_queue_size = 128

    def handle_error(self, *args):
        pass  # A tab that closes or reloads drops its open requests.


async def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--out', required=True)
    out = Path(parser.parse_args().out)
    out.mkdir(parents=True, exist_ok=True)
    server = Server(('127.0.0.1', 0), functools.partial(Quiet, directory=str(SITE)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f'http://127.0.0.1:{server.server_port}/'
    results, errors = [], []

    def check(name, ok, detail=''):
        results.append(bool(ok))
        print('ok  ' if ok else 'FAIL', name, '' if ok else detail, flush=True)

    raw = (SITE / 'index.html').read_text(encoding='utf-8-sig')
    check('raw HTML is marked English', '<html lang="en">' in raw)
    check('raw HTML has no Chinese, Japanese or Korean text', not CJK.search(raw), CJK.findall(raw))
    check('raw HTML has a description', re.search(r'<meta name="description" content="[^"]+"', raw))

    async with async_playwright() as pw:
        browser = await pw.chromium.launch(channel='msedge')

        async def visit(locale, query='', stored=None, width=1440, js=True):
            values = [{'name': k, 'value': v} for k, v in (stored or {}).items()]
            context = await browser.new_context(
                storage_state={'origins': [{'origin': url[:-1], 'localStorage': values}]},
                locale=locale, viewport={'width': width, 'height': 900 if width > 500 else 844},
                reduced_motion='reduce', java_script_enabled=js)
            page = await context.new_page()
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
            page.on('response', lambda r: errors.append(f'{r.status} {r.url}') if r.status >= 400 else None)
            await page.goto(url + query)
            return page

        # What each language should show, read from copy.js.
        page = await visit('en')
        words = await page.evaluate("Object.fromEntries(Object.entries(translations).map(([l, t]) => [l, t.split('|')]))")
        keys = await page.evaluate("[...document.querySelectorAll('[data-i]')].map(e => +e.dataset.i)")
        await page.context.close()

        async def expect(name, page, lang):
            s = await page.evaluate(STATE)
            ok = (s['lang'] == s['picker'] == lang and s['options'] == len(LANGS) and not s['hidden']
                  and s['text'] == [words[lang][k] for k in keys] and f'lang={lang}&' in s['demo']
                  and all(c.startswith(f'details/{lang}-') for c in s['crops']) and not s['sideways'])
            check(name, ok, {k: v for k, v in s.items() if k != 'text'})

        async def first_visit(locale, width):
            page = await visit(locale, width=width)
            await expect(f'first visit, browser {locale}, width {width}: English', page, 'en')
            await page.wait_for_load_state('networkidle')
            demo = page.frame_locator('#demo')
            panel = await demo.locator('body').inner_text() + await demo.frame_locator('iframe').locator('body').inner_text()
            check(f'demo, browser {locale}, width {width}: English', panel.strip() and not CJK.search(panel), panel[:200])
            if locale == 'zh-TW':
                await page.screenshot(path=out / f'first-screen-zh-TW-{width}.png')
            await page.context.close()

        async def old_visitor(value):
            page = await visit('zh-TW', stored={'captain-lang': value})
            await expect(f'old automatic value {value} is ignored', page, 'en')
            await page.context.close()

        async def chosen(lang):
            page = await visit('en')
            await page.select_option('header select', lang)
            await expect(f'picked {lang}', page, lang)
            await page.reload()
            await expect(f'picked {lang}, reloaded', page, lang)
            await page.goto(url)
            await expect(f'picked {lang}, opened again without ?lang', page, lang)
            await page.context.close()

        async def links():
            page = await visit('zh-TW', '?lang=ja')
            await expect('?lang=ja works', page, 'ja')
            await page.goto(url)
            await expect('?lang=ja is not stored as a choice', page, 'en')
            await page.context.close()
            page = await visit('en', '?lang=ja', {'captain-language': 'zh-Hant'})
            await expect('?lang=ja wins over the stored choice', page, 'ja')
            await page.context.close()
            page = await visit('zh-TW', '?lang=xx')
            await expect('?lang=xx falls back to English', page, 'en')
            await page.context.close()

        async def slow(name, stored, hidden):
            # Look at the page while copy.js is still on its way: this is what a visitor sees first.
            page = await visit('zh-TW', stored=stored)
            release = asyncio.Event()

            async def hold(route):
                await release.wait()
                await route.continue_()
            await page.route('**/copy.js', hold)
            await page.reload(wait_until='commit')
            await page.wait_for_selector('footer a:last-child', state='attached')
            s = await page.evaluate(STATE)
            check(name, s['hidden'] == (len(keys) if hidden else 0) and s['text'] == [words['en'][k] for k in keys], s)
            release.set()
            await page.wait_for_load_state('load')
            await expect(name + ', then settled', page, (stored or {}).get('captain-language', 'en'))
            await page.context.close()

        async def no_script(width):
            page = await visit('zh-TW', width=width, js=False)
            text = await page.locator('body').inner_text()
            for part in (words['en'][k] for k in set(keys)):
                if part not in text:
                    check(f'without JavaScript, width {width}: has "{part}"', False)
            check(f'without JavaScript, width {width}: English', not CJK.search(text) and words['en'][0] in text, text[:200])
            await page.screenshot(path=out / f'no-js-{width}.png')
            await page.context.close()

        await asyncio.gather(
            *(first_visit(l, w) for l in ['zh-TW', 'ja', 'en'] for w in [1440, 390]),
            *(old_visitor(v) for v in ['zh-Hant', 'ja']),
            *(chosen(l) for l in LANGS), links(),
            slow('before the scripts arrive: English, never Chinese', None, False),
            slow('before the scripts arrive, zh-Hant picked: no flash of English', {'captain-language': 'zh-Hant'}, True),
            *(no_script(w) for w in [1440, 390]))
        await browser.close()
    server.shutdown()
    for line in errors:
        print('FAIL', line)
    print(f'{sum(results)} of {len(results)} checks passed, {len(errors)} console or network errors')
    sys.exit(not all(results) or bool(errors))


if __name__ == '__main__':
    asyncio.run(main())
