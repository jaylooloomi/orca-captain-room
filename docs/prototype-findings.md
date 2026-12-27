# 試驗版結果（prototype findings）

日期：2026-12-28。對象：Orca 1.4.322，Windows 10。依據：`docs/plan.md` 第 8 節，以及 PR #1 的審查意見。

**結論先說：第 8 節的 7 項，目前都沒有在實機 Orca 上實測。** 離線檢查（validate、inspect、test、check、型別檢查）全部通過，證明的是外掛格式與邏輯正確，不證明點擊會打開正確的對話或工作區。本次沒有安裝、啟用、點擊或送出任何東西。

標示：**通過**＝有證據；**失敗**＝證據顯示不行；**需實機測**＝還沒有實機證據。

上游原始碼：本機有一份 Orca 原始碼副本，但它的提交是 `3321bbd`，比 1.4.322 的標籤新，不是標籤本身。以下引用的上游程式碼是這份原始碼；與 1.4.322 不一致的地方尚未逐一核對。

## 第 8 節驗收條件

| # | 項目 | 結果 | 證據與缺口 |
|---|---|---|---|
| 1 | 點 Bot，左邊換成該 Bot 的對話 | **需實機測** | 走 `orca bot chats --bot <名稱>` 取得 Home Chat（`home` 為真且未關閉），再執行 `bot chats open <id> --bot <名稱> --focus`。`bot list` 的 `chats.home` 是布林值，不是 id。 |
| 2 | 點群組，直接停在群組對話 | **需實機測**（id 格式已修正） | `workspace.open` 的參數必須是 `folder:<id>`。上游 `plugin-host-workspace-method-bindings.ts` 對 `folder:` 開頭會呼叫 `openFolderWorkspace`；沒有前綴時會走 `worktree.activate`，所以原本的裸 id 一定失敗。現在加上前綴，單元測試已覆蓋。實際是否停在群組對話未測。 |
| 3 | 點終端機型與對話型 worker | **需實機測**（有改善） | 終端機型：`agents.list`（宿主 API）回傳 `terminalId`，點擊用 `terminal.focus`。對話型（本機 81 個 agent 全是 `kind: chat`，`agent list` 沒有 `terminalId`）：改為 `workspace.open` 打開它的工作區（裸的 worktree id），結果訊息會說明「不是對話」。上游 `pluginWorkspaceSelector` 會把 id 加上 `id:` 前綴，所以 `worktree:` 前綴會被當成錯誤的選擇器，因此不用。 |
| 4 | 讀得到群組的現用名稱與成員，改名後也正確 | **需實機測** | 唯讀讀取已在本機確認（3 組、成員 5/3/2，名稱取自 `record.name`）。改名後的正確性：有單元測試（新名稱覆蓋上次成功讀到的名稱），但沒有真的改名。 |
| 5 | 讀不到群組資料時，畫面不壞並有提示 | **需實機測**（離線部分通過） | 離線測試通過：讀取失敗時用上次名單並提示；兩者都沒有時顯示空白部門區與提示。真實的資料庫鎖定路徑未測。 |
| 6 | 「等我回覆」與 Orca「活動 → 需要你」比對 | **需實機測** | 本機 13 個 Bot 目前沒有 `needs-you` 項目，且沒有 blocked 或 waiting 的 agent，無法比對。項目欄位名稱未確認。 |
| 7 | 量測面板開啟與關閉時的 CPU | **需實機測** | 還沒量測。程序數見下方「更新頻率」；面板關閉時事件不觸發任何讀取。 |

## PR #1 審查意見的處理

| # | 意見 | 處理 |
|---|---|---|
| 1 | 群組點擊必定失敗（缺 `folder:` 前綴） | **已修正**。`planGroup` 加上 `folder:` 前綴，`src/keys.ts` 與測試覆蓋。 |
| 2 | 頭像不顯示（390–440 KB 超過 256 KB 上限） | **已修正，但有上限**。上限改為 Orca 的 2 MB；頭像改為獨立請求 `captain.avatar`，以 `<botId>:<avatarRevision>` 為鍵快取，快照只帶鍵。**注意**：插件請求的回應最多 1 MiB（`orca skills get orca-plugin-authoring --reference references/recipes.md`），base64 約是檔案的 4/3，所以實際上限約 760 KB 原檔；超過的頭像會顯示占位字。這兩個本機頭像（390–440 KB）在上限內。 |
| 2b | 吉祥物（`mascot:<id>`）圖能否讀取 | **未能讀取，維持占位**。吉祥物圖是渲染程序的 Vite 資源（`bot-mascot-cutouts/*.webp`、`shared/bot-mascots/*.svg?url`），建置後檔名帶雜湊，沒有穩定路徑，也沒有宿主 API 回傳它。另一外掛「能讀取」的說法在本機與上游都沒有找到對應做法，未查到。沒有打包 Orca 的圖。 |
| 3 | CPU：事件每 30 秒全面更新、面板關閉時也一樣 | **已修正**。面板關閉：事件不觸發讀取，只有每小時的慢速計數。面板打開：事件只觸發宿主 API 讀取（`workspace.list` + `agents.list`，不啟動程序），事件之間至少 60 秒。CLI 的項目與 agent 清單每 30 分鐘（打開時）或每 60 分鐘（關閉時）讀一次。 |
| 4 | Worker 大多沒有 Bot，點擊是死路 | **已修正（退而求其次）**。上游沒有提供「由 worker 找對話」的公開路由（`bot chats open` 只列 Bot 自己的對話），所以改為 `workspace.open` 打開 worker 所在的工作區，結果訊息說明「不是對話」。有終端機 id 時改用 `terminal.focus`。 |
| 5 | 「等我回覆」只算項目；「進行中」沒有列工作中的 agent | **已修正**。「等我回覆」＝項目（needs-you）＋ blocked／waiting 的 agent；「進行中」＝項目（in-progress）＋ working 的 agent。同一個 session 只列一次（以項目為準）。 |
| 6 | Bot 自己的對話（`folder:` 工作區）被畫成 worker | **已修正**。這類 agent 不列入 worker 樹，但仍用於 Bot 的等待計數與信箱。 |
| 7 | 紅色數字為 0 時仍顯示 | **已修正**。為 0 時不顯示。 |
| 8 | 狀態列按下沒有反應 | **已實作，未實測**。狀態列項目指定 `command: captain-room.open`，指令以 worker 執行 `orca plugin open local.captain-room --panel captain-room`（外掛文件列出的用法）。外掛金鑰若不是 `local.captain-room`（例如從目錄安裝），會失效。 |
| 9 | 執行環境（Node 或 Bun）與 `node:sqlite` | **已查到，但未能確認**。上游 `plugin-host-process.ts` 優先以 `resolvePluginHostAotLaunch` 啟動 **Bun AOT** 執行環境（`orca-runtime.exe`），找不到時才用 Electron 以 Node 模式 `fork`（`ELECTRON_RUN_AS_NODE=1`，Electron 45.6.1）。Orca 本身的主程序用 `node:sqlite`。Bun 文件中 `node:sqlite` 的 `DatabaseSync` 同時出現「未實作」與「支援 readOnly」兩種說法，無法判定。因此讀取程式在 Bun 下改用 `bun:sqlite`（`readonly: true`），其他情況用 `node:sqlite`；兩者都失敗時使用上次名單。**兩條路都未在實機測過。** |
| 10 | 改名測試 | **已加測試**。`a renamed group shows its new record name` 與 `group names come from the record; a workspace display name in a row never replaces them`。注意：這只測試邏輯，沒有真的改名。 |

## 離線檢查（已完成，最後一次）

| 檢查 | 結果 |
|---|---|
| `orca plugin validate plugin --json` | 通過，0 個錯誤、0 個警告 |
| `orca plugin inspect plugin --json` | 通過，列出權限與貢獻（見下方核准清單） |
| `orca plugin test plugin --json` | 27 項全部通過（1.3 秒左右，不需要分批） |
| `orca plugin check plugin --json` | 通過，兩個情境（有等待、無等待）都渲染成功 |
| TypeScript 嚴格型別檢查（`tsc --noEmit`，Orca 的型別，使用另一份已安裝的 TypeScript 編譯器） | 通過 |

測試涵蓋：信封解析、agent 狀態、Bot 歸屬與 Bot 自己的對話、宿主 agent 的終端機 id、工作中工作區的選擇、Home Chat 選擇、項目與 agent 的計數與去重、排序、群組名稱與改名、群組備援、頭像鍵、點擊路由（Bot、群組加前綴、終端機、工作區備援、無法打開的情況）、面板渲染、點擊送出、頭像獨立請求、為 0 時隱藏紅色數字。

未測：worker 本身的更新迴圈與 I/O（會啟動真的 `orca` 程序讀取真實資料，所以沒有放進測試）。

## 更新頻率（估計，未量測 CPU）

| 狀態 | 程序數 / 小時 | 說明 |
|---|---|---|
| 面板關閉 | 約 16 | 每 60 分鐘：`bot list`、`agent list`、13 次 `bot item list`，加上 `worktree ps` |
| 面板打開 | 約 31 | 每 30 分鐘：`agent list`、13 次 `bot item list`；每 60 分鐘另加 `bot list`、`worktree ps` |
| 面板打開時的 agent 事件 | 0 個程序 | 只有宿主 API（`workspace.list` 與最多 8 次 `agents.list`），事件之間至少間隔 60 秒 |

面板打開時，工作中 agent 的狀態會因事件即時更新，但對話型 agent 的狀態只在 CLI 讀取時更新（最長 30 分鐘延遲）。

## 核准清單（尚未核准，擁有者決定）

外掛 `local.captain-room` 版本 0.1.0，執行方式 `trusted-worker`（在獨立的程序裡以使用者帳號的權限執行）。

| 權限 | 用途 |
|---|---|
| `storage:own` | 保存上次成功讀到的群組名單 |
| `agent:read` | 接收 agent 狀態變更事件，並讀取 agent |
| `workspace:read` | 接收工作區變更事件，讀取工作區狀態 |
| `workspace:write` | 點群組時打開工作區；點 worker 時打開工作區或終端機 |

貢獻：面板「船長室」（組件）、指令「船長室：打開面板」、事件 `agent.status.changed`、`workspace.changed`、狀態列項目「等你 N」。

內容雜湊（2026-12-28 最後一次 inspect）：`5c1aa8e041063a1f12b98850cfeb56dcc50d8efeb2e64a8615936073707581c6`。之後若再改 `plugin/` 下的任何檔案，雜湊會變，以 `orca plugin inspect plugin --json` 為準。

要載入（擁有者自行執行，我沒有執行）：

```sh
orca plugin install "<repo>/captain-prototype/plugin" --json
# Orca 會回傳 approval_required 與核准指紋；擁有者確認後再執行：
orca plugin install "<repo>/captain-prototype/plugin" --approve <指紋>
```

或開發載入：`orca plugin dev load "<repo>/captain-prototype/plugin" --approve <指紋>`。指紋只能用 Orca 給出的那個。

## 實機讀取的觀察（只記數字與欄位名）

- `orca agent list --json`：81 個 agent，全部 `kind: chat`；欄位含 `orcaSessionId`、`worktreeId`、`state`，沒有 `terminalId`。
- `orca worktree ps --json`：83 個工作區，39 個有 `bot`；回應約 377 KB。
- `orca bot list --json`：13 個 Bot，`result.bots[]` 含 `id`、`name`、`chats.home`（布林）。
- `orca bot chats --bot <名稱> --json`：`result.chats[]` 含 `id`、`home`、`closed`。
- `orca bot item list --bot <名稱> --status needs-you --json`：`result.items[]`，目前 0 筆。`--status` 接受 `needs-you` 與 `in-progress`。
- 沒有 `--bot` 時，`bot chats` 與 `bot item list` 都回傳 `invalid_argument`。
- `bot_groups`：3 組；欄位 `id`、`record`（JSON，含 `name`、`folderWorkspaceId`、`members[].botId`）。
- Bot 資料夾的 `bot.json`：含 `id`、`name`、`avatar`、`avatarRevision` 等欄位；`upload:` 的圖在同資料夾的 `avatar.png`。

## 仍未驗證

- 第 8 節全部 7 項。
- 狀態列按下打開面板（指令路徑與外掛金鑰）。
- 執行環境的 SQLite：Bun 下的 `bun:sqlite` 與 Electron 下的 `node:sqlite`。
- 項目欄位名稱與「等我回覆」的實際數量。
- 對話型 agent 的點擊結果（只能打開工作區）。
- 吉祥物圖的讀取途徑（未找到）。
- 面板與 worker 的 CPU 用量。
- Orca 1.4.322 與本機上游原始碼（`3321bbd`）的差異。

## 教訓

1. 計畫假設 `agent list` 會給終端機 id；實際上本機全部是對話型。終端機 id 要從宿主 API `agents.list` 取得。
2. `workspace.open` 的 id 格式：群組要 `folder:<id>`，worktree 要裸 id；加錯前綴會被當成錯誤的選擇器。
3. 外掛的回應上限是 1 MiB，不是圖片的 2 MB 上限；大圖要用獨立請求，而且仍會受到上限限制。
4. 上游的 `bot_groups` 讀取沒有公開路由；唯讀資料庫仍是唯一的來源，而且執行環境不一定有 `node:sqlite`。
5. 在 JSDoc 註解中寫 `*/`（例如 `bots/*/bot.json`）會提前結束註解，導致 Orca 的轉換器報錯，位置也會跑掉。
6. 面板關閉時不應該有任何讀取；把「事件」與「計數」分開，才能讓關閉時的成本接近零。
