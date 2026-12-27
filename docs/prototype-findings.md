# 試驗版結果（prototype findings）

日期：2026-12-28。對象：Orca 1.4.322，Windows 10。依據：`docs/plan.md` 第 8 節。

**結論先說：第 8 節的 7 項，目前都沒有在實機 Orca 上實測。** 離線檢查（validate、inspect、test、check、型別檢查）全部通過，但那些只證明外掛格式與邏輯正確，不證明點擊會打開正確的對話或工作區。本次沒有點任何東西、沒有安裝或啟用外掛、沒有送出任何訊息。

標示：**通過**＝有證據；**失敗**＝證據顯示不行；**需實機測**＝還沒有實機證據。

## 第 8 節驗收條件

| # | 項目 | 結果 | 證據與缺口 |
|---|---|---|---|
| 1 | 點 Bot，左邊換成該 Bot 的對話 | **需實機測** | 程式走 `orca bot chats --bot <名稱>` 找 Home Chat（`home` 為 true 且未關閉），再執行 `orca bot chats open <id> --bot <名稱> --focus`。`bot list --json` 的 `chats.home` 是布林值，不是 id，所以必須再查一次。沒有實際點擊。 |
| 2 | 點群組，直接停在群組對話 | **需實機測** | 程式呼叫 `workspace.open({ workspaceId })`，用群組紀錄的 `folderWorkspaceId`。這個方法有文件（host API 1.3，需要 `workspace:write`）。「停在群組對話」這點沒有實測，也沒有確認每個群組都有 `folderWorkspaceId`。 |
| 3 | 點終端機型與對話型 worker | **需實機測，且有缺口** | 本機 81 個 agent 全部是 `kind: "chat"`，0 個終端機型。`orca agent list --json` 的欄位裡沒有 `terminalId`，所以 `terminal.focus` 目前沒有 id 來源，終端機路徑不能用。對話型走 `orca bot chats open chat:<orcaSessionId> --bot …`，這是猜測，未實測。 |
| 4 | 讀得到群組的現用名稱與成員，改名後也正確 | **需實機測** | 讀取已實測：唯讀開啟 `orchestration.db`，`bot_groups` 有 3 組，成員數 5、3、2，名稱取自紀錄的 `record.name`。「改名後正確」沒有測（沒有改名，也不能改）。外掛執行環境的 Node 是否有 `node:sqlite` 也還沒確認；沒有的話會落到備援名單。 |
| 5 | 讀不到群組資料時，畫面不壞並有提示 | **需實機測**（離線部分通過） | 離線測試通過：讀取失敗且有上次名單時，用上次名單並顯示提示；兩者都沒有時，顯示「沒有部門」和提示，不會崩。真實的資料庫鎖定或讀取失敗路徑沒有測。 |
| 6 | 「等我回覆」與 Orca「活動 → 需要你」比對，列出差異 | **需實機測** | 本機 13 個 Bot 目前沒有任何 `needs-you` 項目，無法比對。項目的欄位名稱也還沒確認（沒有樣本）。`bot item list` 要求 `--bot`，不指定會回傳 `invalid_argument`。 |
| 7 | 量測面板開啟與關閉時的 CPU | **需實機測** | 還沒量測。估計每次完整更新約 `bot list` + `worktree ps` + `agent list` + `readGroupRows` + 每個 Bot 一次 `bot item list`，本機約 16 個程序（1 + 1 + 1 + 每個 Bot 一次，目前 13 個），併發上限 2。面板關閉時只跑慢速計數（每 15 分鐘一次，只更新「等你 N」）。 |

## 離線檢查（已完成）

| 檢查 | 結果 |
|---|---|
| `orca plugin validate plugin --json` | 通過，0 個錯誤、0 個警告（`engines.orca` 已提高到 `>=1.4.259`，因為 `terminal.focus` 需要此版本） |
| `orca plugin inspect plugin --json` | 通過，列出權限與貢獻（見下方核准清單） |
| `orca plugin test plugin --json` | 18 項全部通過，約 1.3 秒，不需要分批 |
| `orca plugin check plugin --json` | 通過，面板離線渲染：標題、「部門」、信箱清單 1 項 |
| TypeScript 嚴格型別檢查（`tsc --noEmit`，使用 Orca 的型別） | 通過。Node 型別只宣告用到的部分（`src/node-env.d.ts`），沒有加入 @types/node |

測試涵蓋：信封解析、agent 狀態正規化、Bot 歸屬、Home Chat 選擇、項目狀態篩選、信箱與 worker 排序、群組名稱取自紀錄、損壞紀錄略過、群組備援、點擊路由（Bot、群組、終端機、對話、無法打開的情況）、面板渲染與點擊送出。

未測：worker 本身的更新迴圈（要真的呼叫 `orca`，會讀取真實資料，所以沒有放進測試）。

## 實機前的唯讀觀察（只記數字與欄位名）

- `orca --help`、`orca bot --help`、`orca orchestration --help` 與 host API 方法清單中，**沒有**列出群組的讀取方法。因此群組名單走唯讀資料庫。內部 RPC `bots.groups.list` 沒有查證，也沒有呼叫。
- `orca agent list --json`：81 個 agent，欄位含 `orcaSessionId`、`kind`、`agent`、`state`、`worktreeId`、`title`、`paneKey`，沒有 `terminalId`。狀態：done 64、working 17，沒有 blocked 或 waiting。
- `orca worktree ps --json`：83 個工作區，其中 39 個有 `bot`，回應約 377 KB。
- `orca bot list --json`：13 個 Bot，`result.bots[]` 含 `id`、`name`、`chats.home`（布林）。
- `orca bot chats --bot <名稱> --json`：`result.chats[]` 含 `id`、`home`、`closed`。
- `orca bot item list --bot <名稱> --status needs-you --json`：`result.items[]`，目前 0 筆，所以欄位名稱未確認。`--status` 接受 `needs-you` 與 `in-progress`。
- 群組紀錄 `bot_groups`：欄位 `id`、`record`（JSON，含 `name`、`folderWorkspaceId`、`members[].botId`）。
- Bot 資料夾 `~/.orca/bots/<dir>/bot.json`：含 `id`、`name`、`avatar`、`avatarRevision` 等欄位。頭像值為 `upload:` 或 `mascot:`；`upload:` 的圖在同資料夾的 `avatar.png`，`mascot:` 的圖需要 Orca 內建資源，本外掛無法取得，會以文字占位。

## 核准清單（尚未核准，擁有者決定）

外掛 `local.captain-room` 版本 0.1.0，執行方式 `trusted-worker`（在獨立的 Node 程序裡以使用者帳號的權限執行）。

| 權限 | 用途 |
|---|---|
| `storage:own` | 保存上次成功讀到的群組名單 |
| `agent:read` | 接收 agent 狀態變更事件 |
| `workspace:read` | 接收工作區變更事件，讀工作區與 Bot 對應 |
| `workspace:write` | 點群組時打開工作區；點終端機型 worker 時切換過去 |

貢獻：面板「船長室」（組件，`src/panel.tsx`）、事件 `agent.status.changed`、`workspace.changed`、狀態列項目「等你 N」。

內容雜湊（2026-12-28 檢查時）：`23483859d37c100e09d1e3913f50ca15e4721254011e79e0508413abb053eb4b`。之後若再改檔案，雜湊會變，以 `orca plugin inspect plugin --json` 的結果為準。

要載入（擁有者自行執行，我沒有執行）：

```sh
orca plugin install "<repo>/captain-prototype/plugin" --json
# Orca 會回傳 approval_required 與核准指紋；擁有者確認後再執行：
orca plugin install "<repo>/captain-prototype/plugin" --approve <指紋>
```

或開發載入：`orca plugin dev load "<repo>/captain-prototype/plugin" --approve <指紋>`。指紋只能用 Orca 給出的那個。

## 仍未驗證

- 第 8 節全部 7 項（見上表）。
- 狀態列按下時打開面板：沒有對應的外掛 API，目前狀態列項目沒有 `command`。
- 外掛執行環境能否使用 `node:sqlite`。
- 項目（`bot item list`）的欄位名稱，以及「等我回覆」的實際數量。
- 面板與 worker 的 CPU 用量。
- 點擊 `chat:` 前綴的對話 id 是否可以被 `bot chats open` 接受。

## 教訓

1. 計畫假設 `agent list` 會給終端機 id；實際上本機全部是對話型，計畫的終端機路徑沒有資料來源。
2. `orca bot chats` 與 `bot item list` 沒有 `--bot` 時都會失敗，錯誤訊息是「Name the bot with --bot」。所有呼叫都要帶 Bot 名稱。
3. `bot list` 的 `chats.home` 是布林值，要找 Home Chat 還得再查 `bot chats --bot`。
4. `terminal.focus` 需要 Orca 1.4.259；`plugin check` 會把這個版本差異警告出來，不要忽略。
5. 在 JSDoc 註解中寫 `*/`（例如 `bots/*/bot.json`）會提前結束註解，導致 Orca 的轉換器報錯，位置也會跑掉。
