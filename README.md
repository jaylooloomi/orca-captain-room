<h1 align="center">CaptainRoom 船長室</h1>

<p align="center">
  <b>One person. One company.</b><br>
  Let the crew work. You only make the decisions.<br>
  An Orca plugin that puts your bots, their work, and the replies they are waiting on in one right-side panel.<br>
  <a href="https://jaylooloomi.github.io/orca-captain-room/?lang=en">Product page</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="license MIT"></a>
  <img src="https://img.shields.io/badge/version-0.3.10-informational" alt="version 0.3.10">
  <img src="https://img.shields.io/badge/platform-windows-lightgrey" alt="platform windows">
  <a href="README.zh-TW.md"><img src="https://img.shields.io/badge/lang-%E7%B9%81%E9%AB%94%E4%B8%AD%E6%96%87-green" alt="lang 繁體中文"></a>
</p>

<p align="center">
  <a href="https://jaylooloomi.github.io/orca-captain-room/?lang=en"><img src="docs/images/captainroom-promo.png" width="900" alt="CaptainRoom promo image. A laptop shows Orca with the CaptainRoom panel: the Product, Engineering, Marketing and Video departments with their bots, their work, and the items waiting for your reply. A phone shows someone asking a bot for the current status. Illustrated screens with sample data. Click to open the product page."></a>
</p>

<p align="center">
  <a href="docs/media/captain-en.mp4"><img src="docs/images/captain-en.webp" width="900" alt="Animated preview of CaptainRoom in Orca's right sidebar, using fake data in dark and light themes. It shows the Departments, Everyone and Projects views and the inbox filters. Click to watch the full video."></a>
</p>

## Core value: hand work to a department, not to one bot

Once your bots are sorted into departments, you hand one task to a whole department. Its bots split the work among themselves, get it done, and report back to you.

With a single bot you often have to spell out every detail and keep checking on it. With a department, the bots divide and hand off the work themselves, and you come back only when a decision is needed. That frees your attention.

Departments are Orca bot groups. Splitting work, @-mentioning each other to hand off, and reporting back happen in Orca's group room and depend on each bot's own instructions. CaptainRoom shows you, at a glance, who in each department is doing what and what is waiting for you.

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
- **Duet channel (preview).** The Claude badge on your first mate’s avatar starts `claude remote-control` in an Orca terminal. Claude can check Orca’s status, bots and workspaces, ask the bots you select (only the boss bot by default), and show who replied. Reopen the channel after changing the list. The channel only makes queries; permission rules and a hook limit its Claude to one wrapper command. Bots keep their own permissions, so the query-only reminder is not a guarantee. Tested on 2026-12-30 on Windows with Orca and the Claude desktop app: connecting, status, and one question to the boss bot and its reply. The phone app and Claude Duet are not confirmed yet. See [docs/duet-channel](docs/duet-channel/README.md).

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/en-departments-dark.png">
        <img src="docs/images/en-departments-light.png" width="96%" alt="Departments view: bots grouped into department cards, each with its current task, and an Ungrouped card beside them.">
      </picture>
    </td>
    <td width="50%" align="center" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/en-everyone-dark.png">
        <img src="docs/images/en-everyone-light.png" width="96%" alt="Everyone view: all bots in one list, busy bots first, each with its project and current task.">
      </picture>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/en-projects-dark.png">
        <img src="docs/images/en-projects-light.png" width="96%" alt="Projects view: bots grouped under their project names, with projects without active work listed below.">
      </picture>
    </td>
    <td width="50%" align="center" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/en-settings-dark.png">
        <img src="docs/images/en-settings-light.png" width="96%" alt="Settings view, edited in place: a department card with its toggle, and below it the Duet channel card with its workspace, boss bot, the bots you can ask (the boss bot Ada, and Dana) and the name shown in Duet.">
      </picture>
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

## Usage

1. Open the panel with the *Open CaptainRoom* command or the status bar item.
2. On first run, choose at least one first mate (大副), the departments to show, and the view to start with. Settings save immediately.
3. Click a bot, department or worker to switch to its conversation. Click a project name to open its main workspace.
4. Watch *Needs me*. Preview the question, then choose *Go to reply* to answer in Orca.

Reset clears only CaptainRoom's own settings and read marks. Orca's bots, groups and items are not changed.

## Permissions and privacy

The plugin asks for seven permissions (three more than the published version: `terminal:send`, `terminal:read`, `settings:own`):

| Permission | What it is used for |
|---|---|
| `storage:own` | Saves CaptainRoom settings, the items you have already seen, and the last group list it read successfully. |
| `agent:read` | Receives agent status change events. |
| `workspace:read` | Reads project and workspace names, and finds a worker's terminal when you click it. |
| `workspace:write` | Opens a workspace or terminal when you click a group, project or worker. |
| `terminal:send` | Opens and closes the Duet channel terminal (`terminal.create`, `terminal.close`). |
| `terminal:read` | Reads the Duet channel terminal's output to set its badge. |
| `settings:own` | Reads and writes the Duet workspace, boss bot, allowed bots and session name. |

The background program runs under your user account. It runs `orca` commands to read data. It reads Orca's group and item databases read-only, and it reads bot avatars. It has no network access. The Duet channel's Claude Code connects to Claude; the plugin itself does not. Besides the wrapper's output, Claude Code itself sends to claude.ai your CLAUDE.md files, auto memory, the conversation, and the temp-folder path of the channel's guard files, which contains your Windows user name; the wrapper cannot filter these. The wrapper's own output is a status line, bot names with their purpose, workspace and project names with agent state, and the matching question titles, recipient names and replies from `check`. The full list is in [docs/duet-channel](docs/duet-channel/README.md). The Duet channel needs `node` on the PATH, because its wrapper and hook are Node scripts; without it nothing is sent.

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
