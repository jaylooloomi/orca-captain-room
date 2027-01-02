<h1 align="center">CaptainRoom 船長室</h1>

<p align="center">
  <b>One person. One company.</b><br>
  一個人，就是一間公司。<br>
  船員去忙，你只做決定。<br>
  Orca 的外掛，把 Bot、它們的工作，以及正在等你回覆的事項，集中在右側面板。<br>
  <a href="https://jaylooloomi.github.io/orca-captain-room/?lang=zh-Hant">介紹網頁</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="license MIT"></a>
  <img src="https://img.shields.io/badge/version-0.3.10-informational" alt="version 0.3.10">
  <img src="https://img.shields.io/badge/platform-windows-lightgrey" alt="platform windows">
  <a href="README.md"><img src="https://img.shields.io/badge/lang-English-green" alt="lang English"></a>
</p>

<p align="center">
  <a href="https://jaylooloomi.github.io/orca-captain-room/?lang=zh-Hant"><img src="docs/images/captainroom-promo.png" width="900" alt="船長室推廣圖：筆電上是 Orca 和船長室面板，顯示 Product、Engineering、Marketing、Video 四個部門和各自的 Bot、工作與等你回覆的事；手機上詢問 Bot 目前狀況。示意畫面，使用示範資料。點擊可開啟介紹網頁。"></a>
</p>

<p align="center">
  <a href="docs/media/captain-zh-TW.mp4"><img src="docs/images/captain-zh-TW.webp" width="900" alt="船長室在 Orca 右側欄的動態預覽，使用假資料，深色與淺色主題都有。內容包含部門群組、全員集合、專案總覽三種檢視與信箱篩選。點擊可觀看完整影片。"></a>
</p>

## 核心價值：交給部門，不是交給一個 Bot

把 Bot 分好部門之後，你只要把一件工作丟給整個部門。部門裡的 Bot 會自己分工、把事情做完，再回報給你。

只丟給一個 Bot，你往往要交代一大堆細節，還要一路盯著。丟給部門，分工和接手由他們自己處理，你只在需要做決定時回來。好處是把你的專注力釋放出來。

部門就是 Orca 的 Bot 群組。在群組裡分工、互相 @ 接手和回報，靠的是 Orca 群組本身和各 Bot 的指令；船長室負責讓你一眼看到每個部門誰在做什麼、哪件事在等你。

## 解決什麼問題

同時有好幾個 Bot 在工作時，難的是看出哪一位在等你、哪一位失敗了、哪一位還在跑。船長室把這些放在同一個面板，就在對話旁邊，你只需要在有事時才回來做決定。

## 功能

- **三種檢視。** *部門群組* 把 Bot 依部門分卡片。*全員集合* 列出所有 Bot，有任務的排前面，其餘依名稱排序。*專案總覽* 依專案整理工作。
- **固定的 Bot。** 最上面一列放常用的 Bot，點一下就切換到它的對話。
- **信箱。** 篩選有全部、等我回覆、失敗、進行中與剛完成。剛完成列出 24 小時內完成的項目。在項目上點「等我回覆」，會以唯讀方式預覽問題。
- **去回覆。** 打開 Orca 內建的項目頁，在那裡回答（Windows）。打不開時，面板會改為切換到對話。
- **一眼看數量。** Orca 狀態列右下角顯示等你回覆的數量，信箱的「等我回覆」也顯示同一個數字。
- **原地編輯。** 按齒輪即可調整部門、固定的 Bot 與信箱篩選。Bot 與部門都能拖動排序。
- **11 種語言。** 英文、簡體中文、繁體中文、韓文、日文、西班牙文、法文、葡萄牙文、俄文、土耳其文與德文。
- **跟隨 Orca 的主題。** 深色與淺色模式都跟 Orca 一致。
- **Duet 通道（預覽）。** 按大副頭像右下角的 Claude 徽章，就在 Orca 終端機啟動 `claude remote-control`。Claude 可以查狀態、Bot 和工作區，也能問你勾選的 Bot（預設只有老闆），並標明誰回的。勾選後重開通道生效。通道只做查詢，權限規則和 hook 讓 Claude 只能跑一個包裝指令。收件 Bot 有自己的權限，附上的提醒不是保證。2026-12-30 已在 Windows 的真 Orca 和電腦版 Claude app 測過連線、查狀態、問老闆並收到回覆；手機 app 和 Claude Duet 尚未確認。說明見 [docs/duet-channel](docs/duet-channel/README.md)。

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/zh-departments-dark.png">
        <img src="docs/images/zh-departments-light.png" width="96%" alt="部門群組檢視：Bot 依部門分成卡片，每張卡片列出目前的工作，旁邊是未分組卡片。">
      </picture>
    </td>
    <td width="50%" align="center" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/zh-everyone-dark.png">
        <img src="docs/images/zh-everyone-light.png" width="96%" alt="全員集合檢視：所有 Bot 列在同一份清單，有任務的排前面，每位都顯示專案與目前的工作。">
      </picture>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/zh-projects-dark.png">
        <img src="docs/images/zh-projects-light.png" width="96%" alt="專案總覽檢視：Bot 依專案名稱分組，沒有進行中工作的專案列在下方。">
      </picture>
    </td>
    <td width="50%" align="center" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/zh-settings-dark.png">
        <img src="docs/images/zh-settings-light.png" width="96%" alt="設定檢視，原地編輯：上方是有開關的部門卡片，下方是 Duet 通道卡片，可設定工作區、老闆 Bot、可以問的 Bot（老闆 Ada 和 Dana）與 Duet 裡看到的名稱。">
      </picture>
    </td>
  </tr>
</table>

## 需求

- Windows 10
- Orca 1.4.322。這是目前唯一測試過的版本。外掛清單宣告需要 `orca >= 1.4.259`，這個下限沒有驗證。
- Git，供 Orca 所在的電腦取得儲存庫

macOS 與 Linux 沒有驗證過，因此不宣稱支援。

## 安裝

```sh
orca plugin install jaylooloomi/orca-captain-room
```

Orca 若要求核准，會印出一組 fingerprint，以及要加上 `--approve <fingerprint>` 重跑的指令。請先看清楚外掛要求的權限（見[權限與隱私](#權限與隱私)），再核准。

## 使用

1. 用「船長室：打開面板」指令，或點狀態列的項目，打開面板。
2. 第一次開啟時，勾選至少一位大副、選擇要顯示的部門，並選擇起始檢視。設定會立即儲存。
3. 點 Bot、部門或工作者，切換到它的對話。點專案名稱，打開它的主要工作區。
4. 留意「等我回覆」。先預覽問題，再按「去回覆」，在 Orca 裡回答。

「重新設定」只會清除船長室自己的設定與已讀標記，不會改動 Orca 的 Bot、群組或項目。

## 權限與隱私

外掛要求七項權限（比已發布版多三項：`terminal:send`、`terminal:read`、`settings:own`）：

| 權限 | 用途 |
|---|---|
| `storage:own` | 保存船長室的設定、已看過的項目，以及上次成功讀到的群組名單。 |
| `agent:read` | 接收 agent 狀態變更的事件。 |
| `workspace:read` | 讀取專案與工作區名稱，並在點擊工作者時找到它的終端機。 |
| `workspace:write` | 點群組、專案或工作者時，打開對應的工作區或終端機。 |
| `terminal:send` | 開啟和關閉 Duet 通道的終端機（`terminal.create`、`terminal.close`）。 |
| `terminal:read` | 讀 Duet 通道終端機的輸出，決定徽章狀態。 |
| `settings:own` | 讀寫 Duet 通道的工作區、老闆 Bot、可以問的 Bot 和顯示名稱。 |

背景程式以你的使用者帳號執行，會執行 `orca` 指令讀取資料，並以唯讀方式讀取 Orca 的群組與項目資料庫，以及 Bot 的頭像。它不連外網。Duet 通道裡連網的是 Claude Code，不是外掛本身。Duet 通道送到 claude.ai 的，除了包裝程式的輸出，還有 Claude Code 自己送出的內容：使用者與工作區的 CLAUDE.md、自動記憶、對話內容，以及含 Windows 使用者名稱的暫存路徑（包裝程式無法過濾）。包裝程式的輸出是：Orca 是否執行、Bot 名稱與用途、工作區與專案名稱加上 agent 的狀態，以及 `check` 核對後的問題標題、收件 Bot 名稱與回覆。完整清單見 [docs/duet-channel](docs/duet-channel/README.md)。Duet 通道需要 PATH 上有 `node`，因為它的包裝程式和 hook 是 Node 腳本；沒有 `node` 時什麼都寄不出去。

## 限制

- 只在 Windows 10、Orca 1.4.322 上測試過。
- 其他九種語言的翻譯尚未經母語人士校對。
- 外掛直接讀取 Orca 的本機資料檔，Orca 更新後可能改變這些資料。
- 每位 Bot 只讀未結案項目的第一頁，最多 100 筆。資料超過時，面板會提示資料不完整。
- 變更通常約一分鐘內顯示，視資料來源而定。

## 授權

MIT 授權。可以自由使用、修改、商用，只要複製本中保留著作權與授權聲明即可。詳見 [LICENSE](LICENSE)。

## 更多

- 技術細節、更新頻率、權限說明與回歸測試：[docs/plugin-details.md](docs/plugin-details.md)
- 圖示授權：[ICON-LICENSES.md](ICON-LICENSES.md)。頭像來源：[MASCOTS.md](MASCOTS.md)
