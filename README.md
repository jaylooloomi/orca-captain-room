<h1 align="center">CaptainRoom 船長室</h1>

<p align="center">
  <b>Let the crew work. You only make the decisions.</b><br>
  An Orca plugin that puts your bots, their work, and the replies they are waiting on in one right-side panel. Less is more.
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="license MIT"></a>
  <img src="https://img.shields.io/badge/version-0.3.9-informational" alt="version 0.3.9">
  <img src="https://img.shields.io/badge/platform-windows-lightgrey" alt="platform windows">
  <a href="README.zh-TW.md"><img src="https://img.shields.io/badge/lang-%E7%B9%81%E9%AB%94%E4%B8%AD%E6%96%87-green" alt="lang 繁體中文"></a>
</p>

<p align="center">
  <a href="docs/media/captain-en.mp4"><img src="docs/images/captain-en.webp" width="900" alt="Animated preview of CaptainRoom in Orca's right sidebar, using fake data in dark and light themes. It shows the Departments, Everyone and Projects views and the inbox filters. Click to watch the full video."></a>
</p>

## What it solves

When several bots work in parallel, the hard part is knowing which one needs you, which one failed, and which one is still running. CaptainRoom shows that in one panel next to your chat, so you check in only when something needs a decision.

## Features

- **Three views.** *Departments* groups bots into cards. *Everyone* lists every bot, with busy bots first and the rest sorted by name. *Projects* groups the work by project.
- **Pinned bots.** The top row keeps your frequent bots. Click one to switch to its conversation.
- **Inbox.** Filters for All, Needs me, Failed, Working and Recent. Recent shows items finished in the last 24 hours. Select *Needs me* on an item to read its question in a read-only preview.
- **Go to reply.** Opens Orca's built-in item page to answer there (Windows). If that page cannot be opened, the panel switches to the conversation instead.
- **Count at a glance.** The Orca status bar, bottom right, shows how many items are waiting for you. The Needs me filter shows the same number.
- **Edit in place.** Use the gear to change departments, pins and filters. Drag bots and departments to reorder them.
- **11 languages.** English, Simplified and Traditional Chinese, Korean, Japanese, Spanish, French, Portuguese, Russian, Turkish and German.
- **Follows Orca's theme.** Light and dark modes match Orca.

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="docs/images/en-departments-dark.png#gh-dark-mode-only" width="96%" alt="Departments view: bots grouped into department cards, each with its current task, and an Ungrouped card beside them.">
        <img src="docs/images/en-departments-light.png#gh-light-mode-only" width="96%" alt="Departments view: bots grouped into department cards, each with its current task, and an Ungrouped card beside them.">
    </td>
    <td width="50%" align="center" valign="top">
      <img src="docs/images/en-everyone-dark.png#gh-dark-mode-only" width="96%" alt="Everyone view: all bots in one list, busy bots first, each with its project and current task.">
        <img src="docs/images/en-everyone-light.png#gh-light-mode-only" width="96%" alt="Everyone view: all bots in one list, busy bots first, each with its project and current task.">
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="docs/images/en-projects-dark.png#gh-dark-mode-only" width="96%" alt="Projects view: bots grouped under their project names, with projects without active work listed below.">
        <img src="docs/images/en-projects-light.png#gh-light-mode-only" width="96%" alt="Projects view: bots grouped under their project names, with projects without active work listed below.">
    </td>
    <td width="50%" align="center" valign="top">
      <img src="docs/images/en-settings-dark.png#gh-dark-mode-only" width="96%" alt="Settings view, edited in place: each department card has a toggle, the Free crew card sits beside Ungrouped, and a Reset section at the bottom clears only CaptainRoom's own choices.">
        <img src="docs/images/en-settings-light.png#gh-light-mode-only" width="96%" alt="Settings view, edited in place: each department card has a toggle, the Free crew card sits beside Ungrouped, and a Reset section at the bottom clears only CaptainRoom's own choices.">
    </td>
  </tr>
</table>

## Requirements

- Windows 10
- Orca 1.4.322. This is the only version tested. The plugin manifest declares `orca >= 1.4.259`, which is not verified.
- Git on the Orca host, so Orca can fetch the repository

macOS and Linux are not verified, so this plugin does not claim support for them.

## Install

```sh
orca plugin install jaylooloomi/orca-captain-room
```

If Orca asks for approval, it prints a fingerprint and the exact command to re-run with `--approve <fingerprint>`. Review what the plugin asks for (see [Permissions and privacy](#permissions-and-privacy)), then approve.

This command has not yet been run end to end on a clean Orca. `orca plugin install` accepts `owner/repo` sources from GitHub, according to its help text.

## Usage

1. Open the panel with the *Open CaptainRoom* command or the status bar item.
2. On first run, choose at least one first mate (大副), the departments to show, and the view to start with. Settings save immediately.
3. Click a bot, department or worker to switch to its conversation. Click a project name to open its main workspace.
4. Watch *Needs me*. Preview the question, then choose *Go to reply* to answer in Orca.

Reset clears only CaptainRoom's own settings and read marks. Orca's bots, groups and items are not changed.

## Permissions and privacy

The plugin asks for four permissions:

| Permission | What it is used for |
|---|---|
| `storage:own` | Saves CaptainRoom settings, the items you have already seen, and the last group list it read successfully. |
| `agent:read` | Receives agent status change events. |
| `workspace:read` | Reads project and workspace names, and finds a worker's terminal when you click it. |
| `workspace:write` | Opens a workspace or terminal when you click a group, project or worker. |

The background program runs under your user account. It runs `orca` commands to read data. It reads Orca's group and item databases read-only, and it reads bot avatars. It has no network access.

## Limitations

- Tested only on Windows 10 with Orca 1.4.322.
- Translations into the other nine languages have not been proofread by native speakers.
- The plugin reads Orca's local data files directly, so an Orca update can change them.
- It reads only the first page of open items for each bot, up to 100 items. When there is more, the panel shows that the data is incomplete.
- Changes can take about a minute to appear, depending on the data source.

## License

MIT. You can use, modify and sell it, commercial use included, as long as copies keep the copyright and license notice. See [LICENSE](LICENSE).

## More

- Technical details, refresh rates, permissions and the regression test: [docs/plugin-details.md](docs/plugin-details.md)
- Icon licenses: [ICON-LICENSES.md](ICON-LICENSES.md). Mascot sources: [MASCOTS.md](MASCOTS.md)
