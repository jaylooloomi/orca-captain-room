# Re-capture the 66 detail stills in site/details/ from the synthetic demo.
#
# Usage (from the repository root):
#   python scripts/capture-details.py                 # all 11 languages, writes site/details/
#   python scripts/capture-details.py en ja --out shots-tmp   (preview; delete the folder after review)
#
# Needs Python with Playwright and an installed Microsoft Edge (channel "msedge").
# Serves site/ on 127.0.0.1 and reads only site/demo/ (synthetic data, fixed clock).
# This script lives outside site/, so the site publish does not include it.
import argparse
import functools
import http.server
import io
import threading
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / 'site'
LANGS = 'zh-Hant en ru de fr pt es tr ja ko zh'.split()
THEMES = ['dark', 'light']


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def settle(*frames):
    # Let CSS transitions and animations finish before pixels are taken.
    for frame in frames:
        frame.evaluate('Promise.all(document.getAnimations().map(a => a.finished))')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('langs', nargs='*', default=LANGS)
    parser.add_argument('--out', default=str(SITE / 'details'))
    args = parser.parse_args()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    server = http.server.ThreadingHTTPServer(
        ('127.0.0.1', 0), functools.partial(Quiet, directory=str(SITE)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f'http://127.0.0.1:{server.server_port}/'

    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='msedge')
        page = browser.new_page(viewport={'width': 450, 'height': 820}, device_scale_factor=2)
        page.set_default_timeout(10000)
        page.on('pageerror', lambda e: print('page error', e, flush=True))
        page.clock.set_fixed_time('2026-06-05T09:48:00+08:00')
        for lang in args.langs:
            for theme in THEMES:
                page.goto(url + 'demo/index.html?lang=' + lang + '&theme=' + theme)
                frame = page.frames[1]
                frame.wait_for_selector('.row')
                frame.evaluate('document.fonts.ready')

                def shot(key, y, h):
                    page.mouse.move(1, 1)
                    page.wait_for_timeout(650)
                    settle(page, frame)
                    raw = page.screenshot(clip=dict(x=0, y=32 + y, width=450, height=h))
                    Image.open(io.BytesIO(raw)).save(
                        out / f'{lang}-{theme}-{key}.webp', quality=92, method=5)

                shot(1, 74, 270)
                frame.locator('footer nav button').nth(1).click()
                frame.locator('.row').first.click()
                frame.wait_for_selector('dialog .detailBody strong')
                print(lang, theme, 'dialog', frame.locator('dialog').bounding_box(), flush=True)
                shot(2, 166, 456)
                page.keyboard.press('Escape')
                frame.locator('.plus').click()
                print(lang, theme, 'picker', frame.locator('.picker').bounding_box(), flush=True)
                shot(3, 0, 352)
                print('done', lang, theme, flush=True)
        browser.close()
    server.shutdown()


if __name__ == '__main__':
    main()
