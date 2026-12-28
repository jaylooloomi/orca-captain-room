<h1 align="center">CaptainRoom 船長室</h1>

<p align="center">
  <b>Let the crew work. You only make the decisions.</b><br>
  An Orca plugin that puts your bots, their work, and the replies they are waiting on in one right-side panel. Less is more.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/version-0.3.8-informational" alt="version 0.3.8">
  <img src="https://img.shields.io/badge/platform-windows-lightgrey" alt="platform windows">
  <a href="README.zh-TW.md"><img src="https://img.shields.io/badge/lang-%E7%B9%81%E9%AB%94%E4%B8%AD%E6%96%87-green" alt="lang 繁體中文"></a>
</p>

<!-- Promo video placeholder. Later, replace the picture below with an animated image
     at docs/images/hero-en.gif and link it to docs/media/demo-en.mp4 (the Chinese
     README uses docs/images/hero-zh.gif and docs/media/demo-zh.mp4). -->
<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/en-departments-dark.png">
    <img src="docs/images/en-departments-light.png" width="900" alt="CaptainRoom in Orca's right sidebar, Departments view. Pinned bots sit at the top. Department cards list each bot with its current task, and an Ungrouped card sits beside them. The inbox at the bottom has All, Needs me (2), Failed, Working and Recent filters, followed by rows for items that need a reply, failed, or are in progress.">
  </picture>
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
- **11 languages.** English, Simplified and Traditional Chinese, Korean, Japanese, Spanish, French, Portuguese, Russian, Turkish and German. Only Chinese and English have been proofread by native speakers.
- **Follows Orca's theme.** Light and dark modes match Orca.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/en-everyone-dark.png">
    <img src="docs/images/en-everyone-light.png" width="440" alt="Everyone view: all bots in one list, busy bots first, each with its project and current task.">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/en-projects-dark.png">
    <img src="docs/images/en-projects-light.png" width="440" alt="Projects view: bots grouped under their project names, with projects without active work listed below.">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/en-settings-dark.png">
    <img src="docs/images/en-settings-light.png" width="440" alt="Settings view, edited in place: each department card has a toggle, the Free crew card sits beside Ungrouped, and a Reset section at the bottom clears only CaptainRoom's own choices.">
  </picture>
</p>

## Requirements

- Windows 10
- Orca 1.4.322. This is the only version tested. The plugin manifest declares `orca >= 1.4.259`, which is not verified.
- Git, to clone this repository

macOS and Linux are not verified, so this plugin does not claim support for them.

## Install

The repository root is not a plugin. The plugin lives in the `plugin/` folder, and that folder has the `orca-plugin.json` manifest. So this does not work:

```sh
orca plugin install jaylooloomi/orca-captain-room   # fails: no orca-plugin.json at the repo root
```

Clone the repository, then install the `plugin` folder by its full path:

```sh
git clone https://github.com/jaylooloomi/orca-captain-room.git
orca plugin install <full path to the clone>\plugin
```

If Orca asks for approval, it prints a fingerprint and the exact command to re-run with `--approve <fingerprint>`. Review what the plugin asks for (see [Permissions and privacy](#permissions-and-privacy)), then approve.

The plugin's install steps have been checked against the `orca plugin install` help and `orca plugin validate`. They have not yet been run end to end on a clean Orca.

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
- Only Chinese and English are proofread. Other translations are machine-drafted and have not been checked by native speakers.
- The plugin reads Orca's local data files directly, so an Orca update can change them.
- It reads only the first page of open items for each bot, up to 100 items. When there is more, the panel shows that the data is incomplete.
- Changes can take about a minute to appear, depending on the data source.

## More

- Technical details, refresh rates, permissions and the regression test: [plugin/README.md](plugin/README.md)
- Icon licenses: [plugin/ICON-LICENSES.md](plugin/ICON-LICENSES.md). Mascot sources: [plugin/MASCOTS.md](plugin/MASCOTS.md)
