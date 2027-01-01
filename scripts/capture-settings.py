# Re-capture the four settings pictures in docs/images/ from the real panel (src/dashboard.html) with sample data.
#
# Usage (from the repository root):
#   python scripts/capture-settings.py                 # writes docs/images/{zh,en}-settings-{light,dark}.png
#   python scripts/capture-settings.py --out shots-tmp   (preview; delete the folder after review)
#
# Needs Python with Playwright and an installed Microsoft Edge. Runs headless and reads no Orca data.
import argparse
import json
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
TEXT = {
    'zh': {'locale': 'zh-Hant', 'groups': ['產品部', '工程部'], 'copy': '更新新手引導文案', 'bug': '修正匯出錯誤',
           'parser': '重構解析器', 'scope': '確認 v2 的發布範圍', 'title': '選擇新橫幅的標題', 'large': '大檔案匯出失敗'},
    'en': {'locale': 'en', 'groups': ['Product', 'Engineering'], 'copy': 'Update onboarding copy', 'bug': 'Fix export bug',
           'parser': 'Refactor parser', 'scope': 'Confirm the release scope for v2', 'title': 'Choose a title for the new banner',
           'large': 'Export failed on large files'},
}
NAMES = {'Ada': 'A1', 'Dana': 'E1', 'Blaise': 'B1', 'Chen': 'D1', 'Frida': 'G1', 'Eli': 'F1', 'Grace': 'H1', 'Ivan': 'B1', 'Mina': 'G1'}

MOCK = """
(() => {
  const { text, names, theme } = INPUT
  new MutationObserver((_, watch) => {
    if (!document.documentElement) return
    watch.disconnect()
    document.documentElement.className = theme
  }).observe(document, { childList: true })
  const work = { Ada: ['copy', 'claude', 'Demo Web App'], Dana: ['bug', 'cursor', 'Data Pipeline'],
    Frida: ['bug', 'codex', 'Demo Web App'], Ivan: ['parser', 'gemini', 'Data Pipeline'] }
  const bots = Object.entries(names).map(([name, face]) => ({ id: name, name, reachable: true, avatarKey: 'mascot:' + face,
    workers: (work[name] ? [work[name]] : []).map(([title, agent, project]) => ({ state: 'working', agent, sessionId: name,
      worktreeId: null, botName: name, title: text[title], projectId: project, project })) }))
  const pick = (...list) => bots.filter(b => list.includes(b.name))
  const row = (botName, title, status, agent, project, minutes) => ({ key: botName + title, botName, text: text[title], status,
    agent, project, workerCount: 1, updatedAt: Date.now() - minutes * 60000, open: { kind: 'bot', botName } })
  const snapshot = { groupsFresh: true, botsReady: true, countStatus: 'live', version: 1,
    projects: ['Demo Web App', 'Data Pipeline'].map(name => ({ id: name, name, workspaceId: name })), bots,
    mail: [row('Ada', 'scope', 'needs-you', 'claude', 'Demo Web App', 5), row('Dana', 'title', 'needs-you', 'codex', 'Demo Web App', 40),
      row('Eli', 'large', 'failed', 'gemini', 'Data Pipeline', 120),
      ...Object.entries(work).map(([name, [title, agent, project]]) => row(name, title, 'in-progress', agent, project, 15))],
    groups: [{ id: 'g0', name: text.groups[0], folderWorkspaceId: null, members: pick('Ada', 'Dana', 'Blaise', 'Chen') },
      { id: 'g1', name: text.groups[1], folderWorkspaceId: null, members: pick('Frida', 'Eli', 'Grace', 'Ivan') }],
    unassigned: pick('Mina') }
  const db = { preferences: { lead: 'Ada', pins: ['Ada', 'Dana', 'Frida'], everyone: true, projects: true, done: true, split: SPLIT } }
  const values = { duetWorkspace: 'orca-duet-channel', duetBossBot: '', duetSessionName: 'Orca Boss Channel',
    duetAskBots: JSON.stringify([{ id: 'Dana', name: 'Dana' }]) }
  window.orca = { locale: text.locale,
    storage: { get: async k => db[k] ?? null, set: async (k, v) => { db[k] = v }, delete: async k => { delete db[k] } },
    plugin: { on() {}, request: async k => k === 'captain.snapshot' ? snapshot
      : k === 'captain.duet.setup' ? { values, invalidBots: false, ambiguousBots: [], ambiguousText: '',
          limits: { duetWorkspace: 4096, duetBossBot: 128, duetAskBots: 10000, duetSessionName: 512 }, workspaces: ['orca-duet-channel'], truncated: false, problem: '' }
      : k === 'captain.duet.state' ? { state: 'off' } : { ok: true, version: 1 } } }
})()
"""


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--out', default=str(ROOT / 'docs' / 'images'))
    parser.add_argument('--split', default='0.2')
    args = parser.parse_args()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='msedge')
        for lang, text in TEXT.items():
            for theme in ['light', 'dark']:
                # Same 32:35 shape as the other pictures in docs/images, tall enough for the whole Duet card.
                page = browser.new_page(locale=text['locale'], viewport={'width': 576, 'height': 630}, device_scale_factor=2)
                page.set_default_timeout(8000)
                page.on('pageerror', lambda e: print('page error', e, flush=True))
                data = json.dumps({'text': text, 'names': NAMES, 'theme': theme})
                page.add_init_script(MOCK.replace('INPUT', data).replace('SPLIT', args.split))
                page.goto((ROOT / 'src' / 'dashboard.html').as_uri())
                # Orca supplies these colours to the panel in its dark theme.
                page.add_style_tag(content=':root.dark{--orca-card:#171717;--orca-card-foreground:#f0f0f0}')
                page.locator('.settingsButton').click()
                page.wait_for_function("document.querySelector('[data-setting=duetAskBots]')?.innerText.includes('Dana')")
                page.locator('.duetSetup').evaluate('n => n.scrollIntoView({ block: "start" })')
                page.mouse.move(1, 1)
                page.evaluate('document.activeElement.blur()')
                # Let every colour transition end before pixels are taken.
                page.wait_for_timeout(600)
                page.evaluate('Promise.all(document.getAnimations().map(a => a.finished))')
                page.screenshot(path=out / f'{lang}-settings-{theme}.png')
                box = page.locator('.duetSetup').bounding_box()
                assert box['y'] + box['height'] < 630, 'the Duet card does not fit'
                print('done', lang, theme, flush=True)
                page.close()
        browser.close()


if __name__ == '__main__':
    main()
