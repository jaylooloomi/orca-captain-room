# 試驗版結果（prototype findings）

> **歷史文件。** 依時間記錄試驗版到 0.3.5 的查核，前面的結論可能已被後文取代：第 8 節前三項後來已由使用者實機確認（見「完整版補充」），提到的部分檔案（例如 `src/single-flight.ts`）也已移除。現況見 [plugin-details.md](plugin-details.md)。

日期：2026-12-28。對象：Orca 1.4.322，Windows 10。依據：`docs/plan.md` 第 8 節，以及 PR #1 的審查意見。

**結論先說：第 8 節的 7 項，目前都沒有在實機 Orca 上實測。** 離線檢查（validate、inspect、test、check、型別檢查）全部通過，證明的是外掛格式與邏輯正確，不證明點擊會打開正確的對話或工作區。本次沒有安裝、啟用、點擊或送出任何東西。

標示：**通過**＝有證據；**失敗**＝證據顯示不行；**待實測**＝還沒有實機證據。

上游原始碼：本機有一份 Orca 原始碼副本，但它的提交是 `3321bbd`，比 1.4.322 的標籤新，不是標籤本身。以下引用的上游程式碼是這份原始碼；與 1.4.322 不一致的地方尚未逐一核對。

## 第 8 節驗收條件

| # | 項目 | 結果 | 證據與缺口 |
|---|---|---|---|
| 1 | 點 Bot，左邊換成該 Bot 的對話 | **待實測** | 走 `orca bot chats --bot <名稱>` 取得 Home Chat（`home` 為真且未關閉），再執行 `bot chats open <id> --bot <名稱> --focus`。`bot list` 的 `chats.home` 是布林值，不是 id。 |
| 2 | 點群組，直接停在群組對話 | **待實測**（id 格式已修正） | `workspace.open` 的參數必須是 `folder:<id>`。上游 `plugin-host-workspace-method-bindings.ts` 對 `folder:` 開頭會呼叫 `openFolderWorkspace`；沒有前綴時會走 `worktree.activate`，所以原本的裸 id 一定失敗。現在加上前綴，單元測試已覆蓋。實際是否停在群組對話未測。 |
| 3 | 點終端機型與對話型 worker | 終端機型：**待實測**；對話型：**已知不符合** | 終端機型：點擊時用 `agents.list({ workspaceId })` 依 session id 找 `terminalId`，找到才 `terminal.focus`；找不到、查詢失敗或 `focused: false` 時打開工作區並說明原因（第七輪）。對話型（本機 81 個 agent 全是 `kind: chat`，`agent list` 沒有 `terminalId`）：改為 `workspace.open` 打開它的工作區（裸的 worktree id），結果訊息會說明「不是對話」。上游 `pluginWorkspaceSelector` 會把 id 加上 `id:` 前綴，所以 `worktree:` 前綴會被當成錯誤的選擇器，因此不用。對話型的預期是切到該 worker 的對話；目前做不到（上游沒有公開路由由 worker 找對話），只會打開工作區。**已知不符合，不是通過。** |
| 4 | 讀得到群組的現用名稱與成員，改名後也正確 | **待實測** | 唯讀讀取已在本機確認（3 組、成員 5/3/2，名稱取自 `record.name`）。改名後的正確性：有單元測試（新名稱覆蓋上次成功讀到的名稱），但沒有真的改名。 |
| 5 | 讀不到群組資料時，畫面不壞並有提示 | **待實測**（離線部分通過） | 離線測試通過：讀取失敗時用上次名單並提示；兩者都沒有時顯示空白部門區與提示。真實的資料庫鎖定路徑未測。 |
| 6 | 「等我回覆」與 Orca「活動 → 需要你」比對 | **待實測** | 項目欄位已對照實機輸出（`uid`、`chat.id`、`status`），解析程式已依此修正（見第四輪表）。本機 13 個 Bot 目前沒有 `needs-you` 項目，無法比對數量。「等我回覆」是否包含 `waiting`：Orca 另列 waiting，目前不計入，待擁有者決定。 |
| 7 | 量測面板開啟與關閉時的 CPU | **待實測** | 還沒量測。程序數見下方「更新頻率」；面板關閉時事件不觸發任何讀取。 |

## 第 8 節實測步驟與通過條件（待實測）

以下每一項都**尚未實測**，狀態保持「待實測」（對話型第 3 項已知不符合）。只在擁有者自己的 Orca 上操作；不改 Orca 設定，不安裝或核准外掛。每項開始前記下 Orca 版本與時間。

| # | 步驟 | 通過條件 | 未通過時 |
|---|---|---|---|
| 1 | 1. 確認 Home Chat：執行 `orca bot chats --bot <名稱> --json`，找出 `home` 為 true 且 `closed` 不為 true 的那一筆，記下它的 `id` 與 `title`。2. 在船長室點該 Bot 的名稱。 | Orca 左側切到的對話標題與該筆 `title` 相同；再執行一次 `bot chats`，對話 id 沒有變。 | 停在其他對話；或面板顯示「查不到這個 Bot 的 Home Chat」或「讀不到這個 Bot 的對話：…」。 |
| 2 | 1. 先在 Orca 切到另一個工作區分頁。2. 點一個有資料夾工作區的群組。3. 再點一個沒有資料夾工作區的群組。 | 有資料夾工作區的：Orca 切到該群組的工作區，且群組對話可見（不只是工作區被打開）。沒有的：面板顯示無法打開的訊息，Orca 不切換。 | 切到錯的工作區；只打開工作區而沒有顯示群組對話；沒有資料夾工作區時仍切換。 |
| 3 | 點一個有終端機的 worker；再點一個只有 worktree 的 worker（對話型）。 | 終端機型：Orca 切到該終端機。對話型：**已知不符合**，預期只打開工作區。不得記為通過。 | 點了沒有反應，或切到別的 worker 的終端機。 |
| 4 | 在 Orca 改一個群組的名稱，等最長 1 分鐘（面板開著時群組每分鐘讀一次）。 | 面板顯示新名稱；成員名單與改名前相同。 | 超過 1 分鐘仍顯示舊名稱；或名稱被工作區顯示名取代。 |
| 5 | 在獨立的測試環境做（另一個 Windows 測試帳號，或另一份 Orca 使用者資料夾），不動正式環境與 Orca 設定。用另一個程序持有群組資料庫的寫入鎖超過 2 秒，讓船長室的讀取逾時。 | 面板仍可操作，顯示「群組資料讀取失敗，顯示上次成功讀到的名單」；若從未讀到，顯示「群組資料讀取失敗，目前沒有可用的部門名單」。沒有白屏。解除鎖後一分鐘內恢復，提示消失。 | 面板空白、卡住，或提示文字與上述不同。 |
| 6 | 並排打開 Orca「活動 → 需要你」與船長室「等我回覆」。兩個時間都要記：Orca 項目的時間，以及面板顯示的更新時間。 | 項目與數量相同；有差異時逐項列出，並附兩個時間。注意：面板開著時信箱項目最長 30 分鐘才更新，比對前先等面板更新，或把最長 30 分鐘的延遲寫進結論。 | 有差異但沒有列出，或沒有說明時間差。 |
| 7 | 面板關閉與開啟各連續量測至少 1 小時。每段先暖機 5 分鐘（不計入），狀態切換後再留 5 分鐘緩衝（不計入）。量測 `orca` 程序啟動次數與外掛程序 CPU。 | 關閉：每小時程序數約 16；開啟：約 31；開啟超過 5 分鐘後事件仍會更新。CPU 門檻由擁有者定，先記錄基線。 | 開啟後 5 分鐘內變回關閉，或程序數明顯高於估計。 |

測試後把每一項的實際數字、截圖（不含個人資料）與結論填入上表的「證據」欄，並把狀態從「待實測」改為「通過」或「失敗」。

## QA 阻擋項的處理（第二輪靜態審查）

修正前的失敗：在 `400f8c9`（只加了測試，還沒有修正）執行 `orca plugin test`，7 項失敗。真正重現舊行為的只有下面三項；其他失敗是因為 `heartbeat` 方法還不存在（`TypeError`），**不能**當作舊行為的證據。

| # | 阻擋項 | 修正 | 測試（修正後通過） | 修正前的結果 |
|---|---|---|---|---|
| 1 | 面板 5 分鐘沒有心跳就視為關閉 | 面板每 60 秒送 `captain.heartbeat`，背景程式只更新「仍開著」的時間，不啟動程序；卸載時清除計時器 | 「stays open past five minutes」「heartbeat starts no CLI process」「open panel ... about 31 processes」「closed panel ... about 16」 | **已在 0f08567 的舊 worker 上重現**，見「阻擋項 1 重跑」。 |
| 2 | 「未標示 Bot」被當成 Bot 名稱傳給 `bot chats --bot` | 信箱列新增 `open` 目標；未標示的 worker 列指向 worker（`planWorker`），不指向 Bot；`planBot` 拒絕空名稱與未標示標籤 | 「a row with no bot name never becomes a bot click target」「a mail row with no bot name is refused and starts no bot lookup」 | **重現**：`planBot` 回傳 `bot-home`。 |
| 3a | `bot item list` 失敗時清空項目，等你數變 0 | 每個 Bot 各自保存上次成功的項目；失敗的 Bot 保留舊項目，快照帶 `itemsAt`，並顯示「顯示上次成功的內容」提示 | 「a failed bot item read keeps the previous items」 | **重現**：等你數 1 → 0。 |
| 3b | `agent list` 失敗後每分鐘重試，沒有退避 | 失敗後退避（5、10、20 分鐘，不超過一般週期）；快照帶 `agentsAt` 與提示 | 「a failing agent list is retried with backoff」（只用 `touchPanel`，不需要心跳） | **在 400f8c9 的舊 refresh 上重現**：`agent list called 10 times in 10 minutes`，上限為 2。 |
| 3c | `orca.storage` 失敗會中斷 `publish()` | 讀寫群組快取都包在 try 裡，失敗時記錄並繼續發布快照 | 「a failing storage write does not stop the snapshot from being published」 | **重現**：快照沒有發布。 |
| 4a | 面板 `refreshSnapshot` 沒有並發保護 | `src/single-flight.ts`：執行中的呼叫合併成一次後續執行 | `src/single-flight.test.ts` 兩項 | 模組原本不存在。 |
| 4b | 同一 Bot 在多個群組中重複請求頭像；單次失敗被快取為 null | 以鍵去重；失敗不快取，下次重試；worker 只快取成功或已知原因的結果 | `worker.test.ts`「a picture that failed to read is retried」 | 舊程式直接快取 null（以程式碼推論，未用測試重現）。 |
| 4c | 過大的頭像沒有提示 | worker 回傳 `reason: too-large`；面板顯示「有一張頭像檔案太大（上限約 760 KB），無法顯示」 | `worker.test.ts`「an oversized picture is reported with its reason」 | 沒有 `reason` 欄位。 |
| 4d | `scanBotFolders` 的 `readdirSync` 在 try 外面 | 回傳 `{ok, folders}` 或 `{ok:false, reason}`，不拋出 | `io.test.ts`「a bots root that cannot be listed is a reason」 | 舊程式會拋出。 |
| 其他 | 唯讀資料庫：busy_timeout、錯誤不靜默 | 設定 `PRAGMA busy_timeout = 2000`；失敗理由含錯誤代碼（不含路徑）；行轉為一般物件 | `io.test.ts`「a database locked by another writer waits ... SQLITE_BUSY」「a damaged database gives a reason」 | 新測試，沒有在舊程式上執行。 |
| 其他 | 不寫死外掛金鑰 | 指令先執行 `orca plugin list --json`，找出宣告 `captain-room.open` 的金鑰；找不到時回報 | `worker.test.ts`「finds this plugin key」「when the plugin is not in plugin list」 | 舊程式寫死 `local.captain-room`。 |
| 其他 | `terminal.focus` 是否需要終端機權限 | 不需要：上游 host API 參考說它需要 `workspace:write`（1.7 起），清單已有此權限。沒有新增任何權限 | 無（文件查證） | 無 |
| 其他 | 外掛描述與 PR 內容與實際行為不符 | 描述改為「背景程式會定時執行 orca 指令…並需要 workspace:write」；README 同步 | 無（文字，由 `inspect` 的雜湊涵蓋） | 無 |

面板心跳計時器有測試（`panel-review.test.tsx`）：掛載後跨 6 分鐘送出 6 次心跳，卸載後停止。注意：這裡替換了全域 `setInterval`／`clearInterval`，不是真的時間流逝；真實 CPU 與程序數仍需第 8 節第 7 項量測。
## 第三輪 QA 處理（90d3f80 之後）

| # | 問題 | 修正 | 測試 |
|---|---|---|---|
| 1 | 頭像 `unavailable` 被存成「沒有圖片」，之後永不重試 | 面板對 `unavailable` 不存入，並刪除請求記錄，下次刷新重試 | panel「a picture that is unavailable for a moment…」 |
| 2 | bot list 失敗時項目被當成空的成功，等你 0 會誤顯示 | 項目需要 bot list 成功才算成功；從未讀到時狀態列顯示「等你 ?（尚未讀到）」；資料舊時顯示「等你 N（資料舊）」 | refresh「a bot list that fails at startup…」「stale mail is marked in the status bar…」 |
| 3 | 群組改名最長要 30 分鐘才顯示 | 面板開著時每分鐘讀一次群組（在程序內讀取，不啟動程序），有變化才發布；面板關閉時只在到期的 CLI 通道讀取 | refresh「an open panel re-reads the group list every minute…」「reads the group database every minute with no extra process」「a closed panel does not read…」 |
| 4 | 阻擋項 1 與 3b 的測試沒有重現舊行為 | 3b 已在 400f8c9 的舊 refresh 上重現（見上表）；阻擋項 1 已在 0f08567 的舊 worker 上重現（見「阻擋項 1 重跑」） | 同上 |
| 5 | 同一 Bot 在兩個群組只請求一次頭像 | 無程式變更，補上測試 | panel「a bot that sits in two groups gets one picture request」 |
| 6 | 過大頭像的文字寫錯上限 | 改為「檔案太大（上限約 760 KB）」 | panel「an oversized picture says the file is too big…」 |
| 7 | `hostPass` 失敗時畫面沒有提示 | 失敗時保留上次即時狀態，並顯示「即時狀態讀取失敗，顯示上次成功的內容」 | refresh「a failed host pass leaves a notice…」 |

## 阻擋項 1 重跑（第四輪，0f08567）

審查者說：在 0f08567 的 worker 上，快照請求後閒置 301 秒，收到 `agent.status.changed` 排程 0 個計時器；快照請求後再送同一事件排程 1 個。
我在 0f08567 的 worker 副本（暫存目錄，不在 repo 內）重跑：

```
IDLE_301S scheduled=0 delays=[]
AFTER_REQUEST scheduled=1 delays=[60000]
```

測試條件：假的 `Date.now` 前進 301 秒，計數 `setTimeout`。事件 payload 依外掛參考 `references/events.md` 的 `agent.status.changed` 形狀（`workspaceId: null`、`paneKey`、`state`、`receivedAt`）；之前猜測的 payload 都被 Orca 的 schema 拒絕。結論：審查者的說法正確，原先「無法在舊程式上重現」是錯的，已更正。

舊程式的輸出：`orca plugin test` 在 400f8c9 的 refresh（只保留 `refresh.test.ts` 中的 agent 退避測試，並把 `scanFolders` 改回陣列）上執行。agent 退避測試失敗：`agent list called 10 times in 10 minutes`。

## PR #1 審查意見的處理

| # | 意見 | 處理 |
|---|---|---|
| 1 | 群組點擊必定失敗（缺 `folder:` 前綴） | **已修正**。`planGroup` 加上 `folder:` 前綴，`src/keys.ts` 與測試覆蓋。 |
| 2 | 頭像不顯示（390–440 KB 超過 256 KB 上限） | **已修正，但有上限**。上限改為 Orca 的 2 MB；頭像改為獨立請求 `captain.avatar`，以 `<botId>:<avatarRevision>` 為鍵快取，快照只帶鍵。**注意**：插件請求的回應最多 1 MiB（`orca skills get orca-plugin-authoring --reference references/recipes.md`），base64 約是檔案的 4/3，所以實際上限約 760 KB 原檔；超過的頭像會顯示占位字。這兩個本機頭像（390–440 KB）在上限內。 |
| 2b | 吉祥物（`mascot:<id>`）圖能否讀取 | **未能讀取，維持占位**。吉祥物圖是渲染程序的 Vite 資源（`bot-mascot-cutouts/*.webp`、`shared/bot-mascots/*.svg?url`），建置後檔名帶雜湊，沒有穩定路徑，也沒有宿主 API 回傳它。另一外掛「能讀取」的說法在本機與上游都沒有找到對應做法，未查到。沒有打包 Orca 的圖。 |
| 3 | CPU：事件每 30 秒全面更新、面板關閉時也一樣 | **已修正**。面板關閉：事件不觸發讀取，只有每小時的慢速計數。面板打開：事件只觸發宿主 API 讀取（`workspace.list` + `agents.list`，不啟動程序），事件之間至少 60 秒。CLI 的項目與 agent 清單每 30 分鐘（打開時）或每 60 分鐘（關閉時）讀一次。 |
| 4 | Worker 大多沒有 Bot，點擊是死路 | **已修正（退而求其次）**。上游沒有提供「由 worker 找對話」的公開路由（`bot chats open` 只列 Bot 自己的對話），所以改為 `workspace.open` 打開 worker 所在的工作區，結果訊息說明「不是對話」。有終端機 id 時改用 `terminal.focus`。 |
| 5 | 「等我回覆」只算項目；「進行中」沒有列工作中的 agent | **已修正**。「等我回覆」＝項目（needs-you）＋ blocked／waiting 的 agent；「進行中」＝項目（in-progress）＋ working 的 agent。項目依 uid 去重；agent 只在同一對話且同一狀態有項目時省略（以項目為準），不同狀態的項目不會遮住 agent。 |
| 6 | Bot 自己的對話（`folder:` 工作區）被畫成 worker | **已修正**。這類 agent 不列入 worker 樹，但仍用於 Bot 的等待計數與信箱。 |
| 7 | 紅色數字為 0 時仍顯示 | **已修正**。為 0 時不顯示。 |
| 8 | 狀態列按下沒有反應 | **已實作，未實測**。狀態列項目指定 `command: captain-room.open`，指令以 worker 執行 `orca plugin open local.captain-room --panel captain-room`（外掛文件列出的用法）。不再寫死金鑰：先以 `orca plugin list --json` 找出宣告 `captain-room.open` 的外掛金鑰。找不到時回報「查不到船長室外掛」。 |
| 9 | 執行環境（Node 或 Bun）與 `node:sqlite` | **已查到，但未能確認**。上游 `plugin-host-process.ts` 優先以 `resolvePluginHostAotLaunch` 啟動 **Bun AOT** 執行環境（`orca-runtime.exe`），找不到時才用 Electron 以 Node 模式 `fork`（`ELECTRON_RUN_AS_NODE=1`，Electron 45.6.1）。Orca 本身的主程序用 `node:sqlite`。Bun 文件中 `node:sqlite` 的 `DatabaseSync` 同時出現「未實作」與「支援 readOnly」兩種說法，無法判定。因此讀取程式在 Bun 下改用 `bun:sqlite`（`readonly: true`），其他情況用 `node:sqlite`；兩者都失敗時使用上次名單。**兩條路都未在實機測過。** |
| 10 | 改名測試 | **已加測試**。`a renamed group shows its new record name` 與 `group names come from the record; a workspace display name in a row never replaces them`。注意：這只測試邏輯，沒有真的改名。 |

## 第四輪審查處理（e1a132e）

修正前的結果是在 `b2a20f7` 上跑測試（88 項中 16 項失敗，輸出存於執行紀錄）。

| # | 問題 | 修正 | 測試 | 修正前的結果 |
|---|---|---|---|---|
| 1 | 「等你 N」只看項目；agent 清單失敗時仍顯示「等你 0」 | 計數合併項目與 agent：任一來源從未讀到 → 未知（狀態列「等你 ?（尚未讀到）」，面板不畫紅數字）；任一來源過期 → 「等你 N（資料舊）」。外掛預設狀態列文字改為「等你 ?」 | refresh-backoff「the status bar does not say 等你 0 while the agent list has never been read」；panel-review「an unknown count is not drawn as a red number」 | 狀態列「等你 0」；面板畫出紅色 2 |
| 2 | `terminal.focus` 回傳 `focused: false` 仍報已打開 | 回傳 ok:false，訊息「沒有切換成功：Orca 沒有把焦點切到這個終端機」 | worker-review「terminal.focus that reports focused: false is not reported as opened」 | ok 為真，報「已打開終端機」 |
| 3 | 頭像 `missing` 永久快取；暫時失敗無提示 | missing／unavailable 依退避重試（5 分鐘起，加倍，上限 60 分鐘）；面板 unavailable 顯示「頭像暫時讀不到，稍後會再試」 | worker-review「a picture that is missing is read again after a backoff, not cached for good」；panel-review「a picture that is missing is asked for again on the next refresh」「a picture that cannot be read for a moment shows a notice that it will be tried again」 | 只讀 1 次（應為 2）；無提示 |
| 4a | 退避以「當時的關閉週期」回推，關閉時失敗後開啟立即重試 | 每個來源記錄下次重試時間（retryAt），面板開關不改寫它 | refresh-backoff「a failed agent list while closed keeps its backoff when the panel opens」 | agent list 重試次數 1 ≠ 0 |
| 4b | 群組沒變仍每分鐘寫儲存；群組讀取失敗無退避 | 只在內容改變或上次寫入失敗時寫；讀取失敗依退避重試 | refresh-backoff「an unchanged group list is not written to storage every minute」「a failing group read backs off instead of running every minute」 | 寫入 60 次；群組讀取 10 次 |
| 4c | hostPass 失敗後不重試；舊的慢請求可覆蓋新結果 | 失敗後依退避重試（面板開著時）；hostPass 單次執行（single-flight） | refresh-backoff「a failed host pass is retried while the panel is open, and the notice clears on success」「a slow older host pass cannot overwrite a newer result」 | 提示未清除；舊結果覆蓋新結果 |
| 5 | `parseItems` 與實機形狀不符 | key = `uid`；sessionId = `chat.id`；點擊 `bot chats open <chat.id> --bot <名稱> --focus`；沒有 chat 才回 Home Chat；項目依 uid 去重；agent 只在同一對話且同一狀態時省略 | mail-identity.test.ts（9 項，實機形狀的假值） | sessionId 為 null；同一對話兩項被合併；進行中項目遮住等待中的 agent |
| 10 | 外掛描述未寫明背景程式與直接讀取 | 描述加入「背景程式以使用者帳號執行」與「直接唯讀讀取 Orca 的群組資料庫和 Bot 頭像」 | inspect 雜湊涵蓋（文字） | 未寫明 |

其他實機形狀的檢查：agent list、worktree ps、bot list、bot chats、plugin list 的欄位都已與實機輸出比對（只記欄位名稱，不記真實名稱或 id）。item 的 `status` 實機觀察到 `waiting`、`in_progress`、`planned`，未觀察到 `needs_you`／`needs-you`。

## 第五輪審查處理（98366c7）

先在 `a7a2245` 上加入新測試並執行（測試 commit `9dfcd6e`）：96 項中 7 項失敗、89 項通過。失敗輸出：

| 測試 | 失敗訊息（a7a2245） |
|---|---|
| a CLI row newer than the last good host pass is shown when the host pass fails | `'等你 0' !== '等你 1'` |
| a host row still shown after its pass failed makes the count stale | 狀態為「等你 1」，應為「等你 1（資料舊）」 |
| a failed host pass is not retried by an event or an explicit call before its retry time | `host pass ran 2 times inside its backoff` |
| a group cache write that keeps failing is retried with backoff | `storage write attempted 60 times in an hour` |
| a picture whose file is missing shows a notice | 找不到提示文字 |
| a bot chat that is waiting, with no item, opens that bot's own chat | `'none' !== 'bot-chat'` |
| a folder workspace with no bot opens that workspace | `'none' !== 'workspace'` |

「較新的 host 列不被較舊的 CLI 列取代」一項在修正前就通過（作為回歸測試保留）。

| # | 問題 | 修正 | 測試（修正後通過） |
|---|---|---|---|
| 1a | host 先回 working，之後 `workspace.list` 失敗；CLI 回 waiting，但舊 host 列蓋掉它，狀態列仍顯示「等你 0」 | 同一 session 的 host 列與 CLI 列，取讀取時間較新的一筆；畫面採用失敗前讀到的 host 列時，計數為過期（「等你 N（資料舊）」）。較新的 host 列不被較舊的 CLI 列取代 | refresh-backoff「a CLI row newer than…」「a host row still shown after its pass failed…」「a host row newer than the last CLI read…」 |
| 1b | hostPass 失敗後，事件與補跑繞過 `hostRetryAt` | 退避閘門放在 singleFlight 內部的執行處，事件、補跑、面板請求、tick 都經過同一個閘門 | refresh-backoff「a failed host pass is not retried by an event or an explicit call before its retry time」 |
| 2 | Bot 自己的對話在等回覆、但沒有項目時，點了得到「這個 worker 查不到工作區」 | agent 列若是 Bot 對話且有 botName 與 sessionId，點擊走 `bot chats open <sessionId>`；沒有 botName 的資料夾工作區（例如群組）打開該工作區，id 保留原本的 `folder:<id>`，訊息說明打開的是工作區 | mail-identity「a bot chat that is waiting, with no item…」「a folder workspace with no bot…」；logic「a worker with nothing to open refuses…」已改為：資料夾工作區打開工作區，沒有任何 id 仍拒絕 |
| 3 | 本文件仍寫「同一 session 只列一次」，與依 uid 與狀態合併的規則矛盾；parse 註解仍稱未核對實機 | 已改正（本文件上方與 `parse.ts` 註解） | 文字 |
| 4 | 群組快取寫入持續失敗時，每分鐘重寫一次 | 寫入失敗後依退避重試（5 分鐘起，加倍，上限 30 分鐘）；成功後重設 | refresh-backoff「a group cache write that keeps failing is retried with backoff…」（一小時內最多 6 次） |
| 5 | 頭像 `missing` 無提示 | 面板顯示「頭像檔案找不到，稍後會再試」 | panel-review「a picture whose file is missing shows a notice…」 |

注意：logic.test.ts 中「資料夾工作區打開的是 worker 自己」的舊斷言（回傳 `none`）是第二項刻意改變的行為，已更新。

## 第六輪審查處理（09122e4）

先在 `6f5433d` 上加入新測試並執行（測試 commit `ee0e663`）：失敗 5 項（另有 merge-agents 測試檔因模組不存在而無法載入）。失敗輸出：

| 測試 | 失敗訊息（6f5433d） |
|---|---|
| a stuck or empty workspace does not make an old host row newer than a CLI row | `'等你 0' !== '等你 1'` |
| a host terminal survives when the CLI row for the same session is newer | `null !== 'term-t'` |
| a workspace whose read fails makes only its own rows old | `'等你 1（資料舊）'`，應為「等你 2（資料舊）」 |
| a picture that comes back clears the earlier missing-picture notice | 提示未清除 |
| merge-agents.test.ts | 模組不存在（無法載入） |

「a picture that succeeds does not clear a different notice」在修正前就通過（作為回歸測試保留）。

| # | 問題 | 修正 | 測試 |
|---|---|---|---|
| 1 | 所有 host 列共用 `hostOkAt`（最後一個工作區完成的時間），舊列被當成較新 | 每個工作區各自保存列、讀取序號與是否過期；逐列比較，不再用工作區完成時間 | refresh-backoff「a stuck or empty workspace…」 |
| 2 | CLI 較新時整列丟掉 host 列，連 terminalId 遺失 | 逐欄位合併（`src/merge-agents.ts`）：狀態、時間、標題取較新的一列；session 與 worktreeId 都相符時保留 host 的 terminalId，不論採用哪一邊的狀態 | refresh-backoff「a host terminal survives…」；merge-agents「every combination…」 |
| 3 | 工作區讀取失敗影響其他工作區的列 | 只有失敗工作區的列標示過期；採用過期 host 列時計數為「資料舊」 | refresh-backoff「a workspace whose read fails…」 |
| 4 | 頭像恢復後舊的缺檔／讀不到提示仍在 | 只清除這兩種提示，其他訊息保留 | panel-review「a picture that comes back clears…」；「a picture that succeeds does not clear a different notice」 |

### 新的合併規則

- 狀態新舊：兩邊都有時間且不同時，取時間較大的一列。CLI 的時間是 `orca agent list --json` 每列的 `updatedAt`（毫秒，已用唯讀指令確認數量級與目前時間相同）。host 的時間是 `agents.list` 每列的 `stateStartedAt`（毫秒，宿主 API 參考寫為 `number`，單位未明寫；與 `RelativeTime` 的 `at` 一致推定為毫秒，未在實機 host 上驗證）。
- 時間缺少或相同：以讀取開始的序號比較（每次讀取遞增）。
- 仍分不出時：採用需要回覆的狀態（blocked、waiting）。
- 定位資訊：session 相符且 worktreeId 相符時保留 host 的 terminalId。
- **未能驗證的假設**：(a) CLI `updatedAt` 是否只在狀態改變時更新。CLI 說明沒有定義此欄位；若它也會因標題或訊息更新而變動，它會高估 CLI 列的新舊。(b) host 列的 `worktreeId` 是工作區 id（`workspace.list` 給的），與 CLI 的 `worktreeId` 是否同一格式未在實機確認；若不同，terminalId 不會被保留（即第二項的問題仍在）。兩者都需要實機確認。

### 窮舉測試

`merge-agents.test.ts` 對 4×4 狀態、3×3 時間（含缺少與相同）、2×2 讀取序號、過期與否、terminalId 有無、工作區相符與否（2304 組）檢查三個不變條件：採用較新的狀態；較新的狀態是等待或阻塞時一定計入；session 與工作區相符時 terminalId 不遺失。另有 session 不相符時不配對的測試。

## 第七輪審查處理（host 狀態來源已移除）

**設計變更**：agent 狀態只用 `orca agent list`。第四至六輪中所有關於 host 列的修正（hostPass、hostByWorkspace、hostRetryAt 與其閘門、`hostOkAt`、`merge-agents.ts` 逐列合併、`NOTICE_HOST_STALE`、`parseHostAgents` 的狀態用途、`busyWorkspaceIds`）都已隨設計移除，相關測試也已刪除或改寫。下表與上面各輪的 host 條目保留作為歷史紀錄，不再適用。

| 移除的項目 | 原因 |
|---|---|
| `src/merge-agents.ts` 與 `merge-agents.test.ts` | 不再有兩個來源要合併 |
| refresh-backoff：host 失敗、慢的舊 host 請求、事件繞過重試時間、三個逐列合併情境 | 同上 |
| refresh.test：「failed host pass leaves a notice」 | 同上（過期提示由 agent 清單的提示涵蓋） |
| logic.test：`parseHostAgents`、`busyWorkspaceIds` 測試 | 同上（改為 `terminalForSession` 測試） |
| worker.test「focused by terminal id」、worker-review「focused: false」 | 點擊邏輯改為 `worker-click.test.ts`（四種情況加上無對話 id） |
| `WorkerRow.source`、`WorkerRow.terminalId`、`WorkerRow.stateAt`、`OpenTarget` 的 worker `terminalId` | 列裡不再有終端機；點擊時才查 |

**新的更新規則**：
- 面板打開：agent list 每 2 分鐘一次。事件（`agent.status.changed`、`workspace.changed`）與打開面板可以提早讀取，但兩次讀取至少相隔 60 秒。事件文件寫明只涵蓋終端機的 agent，對話型不會觸發，因此不能只靠事件。
- 面板關閉：agent list 每 60 分鐘一次，事件不觸發。
- 打開面板時，若上次讀取（開始時間）超過 60 秒，立即讀一次。
- agent list 失敗：5、10、20、30 分鐘退避；定時、事件、打開面板都遵守同一個重試時間。同時只跑一個讀取，重疊的請求最多多排一次，該次不會讀取未到期的項目。
- 只有內容、等你數字或提示改變時才發布（重畫面板、更新狀態列）；讀取時間不列入比較。
- 等你數字：只由 items 與 agents 決定，沿用現有規則（`countStatus`）。

**點擊 worker**：有 `worktreeId`（非 `folder:`）時，先用 `agents.list({ workspaceId })` 找 session id 相符且 `terminalId` 不為 null 的列；找到就 `terminal.focus`。找不到、查詢拋錯，或 `focused: false` 時，打開工作區，訊息如實寫明「只打開了工作區（原因），不是這個 worker 的對話」。沒有對話 id 時直接打開工作區。

**頭像提示**：依頭像鍵追蹤（`pictureProblems`）；一張恢復只清掉它自己的提示，另一張仍缺檔時提示保留。

**測試結果**（09122e4 之後的這一輪）：
- 「等待 → 回覆後完成 → 工作區閒置 → 另一個工作區變忙」序列測試：每一步的等你數字都等於最近一次成功的 agent list 加上 items（不倒退）。
- agent list 失敗標示舊資料，恢復後清除（`等你 1（資料舊）` → `等你 1`）。
- 三種情境的每小時程序數：見上方「更新頻率」（59、16、89）。
- 點擊 worker 的四種情況（找到、找不到、查詢拋錯、`focused: false`）與無對話 id 的情況：`worker-click.test.ts`。
- 前幾輪的重現案例：仍在測試中通過（見 `orca plugin test` 輸出）。

**未以紅燈先行驗證**：這一輪的設計測試是在實作的同時寫的，沒有像前幾輪那樣先在 1c01d6d 上確認失敗。序列測試與頻率測試在 1c01d6d 上是否失敗，未測。

## 第八輪審查處理（044da8f 之後，653740e）

獨立複審的三項必修與第 4 項清理。每項先在 044da8f 上寫會失敗的測試（b7c0bac，10 個紅燈，失敗原因都與審查所述一致），再修到通過（653740e）。

| 項目 | 044da8f 上的紅燈 | 修正 |
|---|---|---|
| 1. 狀態列更新失敗後不重試 | 第一次更新失敗後，同一內容不再送出，狀態列停在錯的數字 | 已送達的狀態文字與顏色另外記錄，不與面板簽章共用；每次 pass 比對，不同就重送；失敗後等 1、2、4、5 分鐘（上限 5）；面板關閉時也重送；重送不啟動程序 |
| 2a. 第一次讀取失敗，面板停在「讀取中…」 | 錯誤被無資料分支隱藏，沒有重試 | 無資料時顯示錯誤；自動重試 5、10、20、40、60 秒（上限 60）；成功即停止並清除錯誤；卸載時清除計時器 |
| 2b. 錯過一次變更通知後面板過期 | 心跳不回傳版本，面板無從得知 | 心跳與 `captain.snapshot` 回傳 `version`；面板的版本不同就重讀；心跳也會重新詢問缺少的頭像（worker 的退避照舊）；心跳不啟動程序 |
| 3. 排程由完成時間起算 | 2 分鐘週期變成約 3 分鐘；兩次 agent list 只相隔 47.75 秒 | 每個來源以它自己讀取開始的時間起算；`agentStartedAt` 在呼叫 agent list 前一刻記錄；到期檢查最多提前 30 秒，只用於一般週期；失敗重試與 60 秒最短間隔不給這個寬限 |
| 4. 清理 | — | 刪除 `route.ts` 的 `cli` 計畫與 `worker.ts` 對應分支；`dispose` 清除待執行的事件計時器；頭像鍵消失或改變時，清除它的提示 |

新增測試：`refresh-must-fix.test.ts`（狀態重試、退避秒數、排程、事件間隔）、`panel-must-fix.test.tsx`（錯誤顯示與退避、心跳版本、心跳重問頭像、提示隨鍵清除）、`worker-must-fix.test.ts`（dispose 清除事件計時器）。全部 112 個測試通過（14 個檔案）。

排程的模擬數字（假的 CLI：每次呼叫 250 ms，啟動第一次 12 s；假時鐘；非實機量測）：面板打開一小時，`agent list` 次數斷言在 29 至 31 之間，相鄰兩次讀取的間隔不超過 2 分 30 秒；每分鐘一次事件時，任兩次讀取的開始時間至少相隔 60 秒。既有的每小時程序數（59／16／89）未變。

未驗證：Orca 實機上每個 CLI 呼叫的延遲；狀態列在桌面上更新失敗的實際頻率；`agent list` 的 `updatedAt` 語意（仍未確認）。

教訓：
- 測試退避時要考慮 tick 的格線。退避從失敗時刻起算，所以重試落在失敗後第一個 tick，不一定剛好一分鐘後；斷言應檢查「間隔不短於退避、且不超過退避加一個 tick」，而不是寫死時刻。
- 假的 CLI 若對每個 key 都回同樣的錯誤，頭像測試會把合理的新提示當成殘留；測試要讓新快照的鍵真的消失。

## 離線檢查（已完成，最後一次）

| 檢查 | 結果 |
|---|---|
| `orca plugin validate . --json` | 通過，0 個錯誤、0 個警告（2026-12-28） |
| `orca plugin inspect . --json` | 通過，列出權限與貢獻（見下方核准清單） |
| `orca plugin test . --json` | 103 項全部通過，11 個測試檔（09122e4） |
| `orca plugin check . --json` | 通過，兩個情境（有等待、無等待）都渲染成功 |
| TypeScript 嚴格型別檢查（`tsc --noEmit`，Orca 的型別，使用另一份已安裝的 TypeScript 編譯器） | 通過 |

測試涵蓋：信封解析、agent 狀態、Bot 歸屬與 Bot 自己的對話、宿主 agent 的終端機 id、工作中工作區的選擇、Home Chat 選擇、項目與 agent 的計數與去重、排序、群組名稱與改名、群組備援、頭像鍵、點擊路由（Bot、群組加前綴、終端機、工作區備援、無法打開的情況）、面板渲染、點擊送出、頭像獨立請求、為 0 時隱藏紅色數字。

已測：worker 的接線（用假的 Orca 主機與假的 I/O 執行 `activate`：心跳、外掛金鑰查找、Home Chat 路由、頭像重試與原因）、`io.ts`（假的 `orca` 執行檔、暫存資料庫與資料夾，含 `SQLITE_BUSY` 等待 busy_timeout）。

未測：真的 `orca` 程序、Orca 的真實資料庫與頭像。這些只能在實機測（見第 8 節的步驟）。

## 更新頻率（估計，未量測 CPU）

| 狀態 | 程序數 / 小時 | 說明 |
|---|---|---|
| 面板關閉 | 16（模擬） | 每 60 分鐘：`bot list`、`agent list`、13 次 `bot item list`，加上 `worktree ps`；事件不觸發讀取 |
| 面板打開 | 59（模擬） | 每 2 分鐘：`agent list`（30 次）；每 30 分鐘：`bot list`、13 次 `bot item list`（共 2 次 `bot list`、26 次 `bot item list`）；每 60 分鐘另加 `worktree ps` |
| 面板打開，每分鐘都有事件 | 89（模擬） | 同上，但 `agent list` 提早到 60 次（事件讓讀取提早，兩次讀取至少相隔 60 秒） |

以上數字來自 `refresh-backoff.test.ts` 的三個情境（模擬一小時，每分鐘一次 tick；數字由測試輸出 `FREQ` 行取得）。全部是模擬數字，未在 Orca 實機上量測。

面板打開時每分鐘送一次心跳（只更新「仍開著」的時間，不啟動程序；超過 5 分鐘沒有心跳才視為關閉）。群組名單在面板打開時每分鐘讀一次（程序內讀取，不啟動程序）。面板打開時，工作中 agent 的狀態會因事件即時更新，但對話型 agent 的狀態只在 CLI 讀取時更新（最長 30 分鐘延遲）。

## 核准清單（尚未核准，擁有者決定）

外掛 `local.captain-room` 版本 0.1.0，執行方式 `trusted-worker`（在獨立的程序裡以使用者帳號的權限執行）。

| 權限 | 用途 |
|---|---|
| `storage:own` | 保存上次成功讀到的群組名單 |
| `agent:read` | 接收 agent 狀態變更事件，並讀取 agent |
| `workspace:read` | 接收工作區變更事件，讀取工作區狀態 |
| `workspace:write` | 點群組時打開工作區；點 worker 時打開工作區或終端機 |

貢獻：面板「船長室」（組件）、指令「船長室：打開面板」、事件 `agent.status.changed`、`workspace.changed`、狀態列項目「等你 ?」（尚未讀到時；讀到後顯示「等你 N」）。

試驗版 `94d89bd` 乾淨匯出後，以 `orca plugin inspect` 取得的 content hash 為 `f1e4470bac4b7a5e5e1da5dd5b0f8cb14ddecd01deb25c012920ffdcaa35a6f4`。不再採用自訂算法。

以下指令保留原型階段的歷史路徑 `<repo>/captain-prototype/plugin`。自 0.3.9 起，外掛位於儲存庫根目錄。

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
- 第七輪：`agents.list({ workspaceId })` 的 `workspaceId` 是否就是 CLI 的 `worktreeId`（我把 CLI 的 `worktreeId` 直接當成 `workspaceId` 傳入）。宿主 API 文件只寫「the one `workspaceId` names（rejected when no workspace has it）」，沒有說明格式；若被拒絕，點擊會退回打開工作區（訊息會寫「查詢終端機失敗」），不會出錯，但終端機切換不會發生。實機未驗證。
- 第七輪：CLI 的 `updatedAt` 語意已不再需要（狀態只來自 CLI，時間不用於比較）；第六輪的假設 (a) 與 (b) 因 host 來源移除而不再適用。

- 第 8 節全部 7 項。
- 狀態列按下打開面板（指令路徑與外掛金鑰）。
- 執行環境的 SQLite：Bun 下的 `bun:sqlite` 與 Electron 下的 `node:sqlite`。
- 第六輪的兩個假設：CLI `updatedAt` 的語意，以及 host 與 CLI 的 `worktreeId` 格式是否相同（見上節）。
- 項目欄位名稱與「等我回覆」的實際數量。
- 對話型 agent 點擊：已知不符合（只打開工作區，見第 3 項）。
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

## 完整版補充（2026-12-28）

- 使用者已確認試驗版能切到指定 Bot、群組與對話型 worker。終端機型仍待實測。
- 初版調查（下方修正已取代此查詢）。逐 Bot 的預設 item 查詢只找到 20 筆 dispatch 連結，沒有 failed。加上 `--all --limit 1000` 後，已結案的項目也能讀到，觀察到 4 筆 failed。只取 `links[].kind=dispatch` 且 `state=failed`，用 ref 去重，保留 title、agent、settledAt，點開所屬項目的對話。stopped 不算失敗。唯讀資料庫 worker_dispatches 有 6 筆 failed，但缺少直接對應 Bot 項目對話的欄位，兩者涵蓋範圍不同。只使用 CLI 連結，不推測其他失敗。每個 Bot 只讀一頁，沒有連結或超出該頁的紀錄可能遺漏。
- agent 狀態仍只取 agent list。只有明確 done 且 updatedAt 距現在未滿 24 小時才進剛完成。專案顯示 worktree ps 的 repo，無法連回工作樹的信件不猜專案。
- 上游根目錄 LICENSE 為 MIT，20 款內建頭像對應 renderer 的 bot-mascots.ts 清單，使用 mobile/assets/bot-mascots 的透明 WebP 縮圖。未找到資產另訂條款。來源版本與原授權見 MASCOTS.md。

### PR #2 複查後的規則

- 唯讀比對 132 筆 latest 與 ref 不同的派工連結。逐一用 bot item show 與 bot item list 比對，state 全數相符。再用唯讀 worker_dispatches 核對，原派工 succeeded、後續 failed 的兩筆均顯示 failed，原派工 stopped、後續 succeeded 的一筆顯示 completed。故使用連結當下的 state，外掛不查 latest 或另讀派工表。
- bot item list --help 明載預設只列未結案，每頁最多 100 筆。改用 --limit 100，不加 --all。回傳 nextCursor 時提示不完整並將計數標為未知，不加開程序。原先指定 1000 超過上限，不能視為保證讀到 1000 筆。
- 排除結案、已重做與結算超過七天的失敗，無 settledAt 保留。背景每分鐘以快取檢查，面板心跳也獨立判斷。捲動區關閉瀏覽器自動捲動錨定，避免列高變動抵銷還原的位置。

### 已知限制

- 單次切換超過 5 秒，期間又點了別的目標時，無法取消的舊指令可能較晚完成並蓋過新目標。此時只補開船長室，不重送切換，以免畫面來回跳。

- 面板等待快照重試期間會略過變更通知，最長 60 秒後自行補抓。
- 離線 Bot 若未列在清單中，大副提示可能顯示「找不到大副」，此情況尚未驗證。

## 0.3.0 信箱與選擇

- 唯讀抽查 21 筆未結案 dispatch 連結。ref 全部對上 dispatch_contexts.id，13 筆 latest 可對上，透過 assignee_orca_session_id 與 agent list 的 orcaSessionId 比對，兩種欄位各有 9 筆可對到當下清單。兩者均採精確比對並以 session 去重。只在既有唯讀連線讀取這兩欄，不讀派工狀態。缺欄、無對應或同一 worker 對應多項目時不猜測，保留原有同對話去重。
- agent list 抽查 67 筆 done 和 6 筆 working 都有毫秒 updatedAt，代表 agent 紀錄更新，無法證明就是完成或進度改變的時刻。21 筆 Bot 項目也有毫秒 updatedAt，代表項目更新。失敗用項目更新時間，settledAt 只管七天期限。合併時取項目與相符 worker 最新的 updatedAt，缺值或零不拿讀取時間替代。時間單獨變動時更新時間欄，心跳沿用原排程。
- 舊 lead 與 pins 依序去重遷移，保留既有顯示設定。storage 沒有跨鍵交易，重設先把已讀記號備份在 preferences，刪除 seen 後才刪 preferences。若中途失敗則回復，寫入也失敗時下次載入可從備份恢復。群組快取不受影響。

### 面板橋接的嚴格 JSON 限制

Orca 會在傳送 plugin.request 回覆前檢查整棵物件。即使只有一個巢狀欄位是 undefined，也會拒絕整份快照並回報 answered with a non-JSON value。合併列原本直接指定缺值的 settledAt、doneAt、project 與 agent，造成狀態列能更新但面板讀取失敗。現在只附上有值的選用欄位。

原本的測試直接傳遞 JavaScript 物件，沒有模擬這道檢查。JSON.stringify 也會默默略過 undefined 或改寫非有限數字，不能用來驗證。worker 與無頭面板測試共用 strict-json.js，先檢查再傳遞。面板 API 無專用紀錄方法，讀取失敗時以 console.error 記錄來源、已知代碼和安全摘要，不輸出原始錯誤或資料。

### 0.3.1 更新與切換

- 唯讀查到 30 個可讀的 bot.json（另有 3 個不可讀目錄），bot list 回傳的 13 個 Bot 都能依 id 與 name 對到。比較前後兩次資料夾名單可避免封存資料夾與 CLI 結果不同而反覆重查。讀不到單一檔案時沿用該目錄前值，實際可用名單仍以 bot list 為準。若 bot list 連續失敗兩次，會先等 5 分鐘再等 10 分鐘，約 15 分鐘後才會再次查詢。信件快取依 id 保存，改名時同步改寫開啟目標。無 Bot 的列使用空名稱，顯示文字不參與路由。
- 依 `orca skills get orca-plugin-authoring --reference references/manifest.md` 的 whenHidden 說明，HTML 面板預設 close，隱藏時頁面關閉，重新顯示時重新載入。Orca 1.4.291 起可選 keep，但不保證頁面常駐。未查到工作區切換必然保留頁面的保證，故點擊時先在 worker 暫存檢視狀態，再切換目標，成功後以快取金鑰執行一次 plugin open。worker 重啟會遺失這份暫存。尚未在實機切換驗證。
- 面板 console.error 不會出現在 plugin logs。改用 captain.fault 傳白名單來源與代碼，由 worker 呼叫 orca.log。兩端各自去重，成功後才重設，worker 每分鐘最多 12 行，診斷傳送失敗不重試。

點擊時，切換、查詢外掛金鑰和重新顯示各最多等待 5 秒。逾時只讓後續點擊繼續，不會取消底層指令；卡住的指令名額仍須等 20 秒 execFile 逾時並收到回呼才釋放。

補開只恢復右側船長室，中間畫面仍可能停在晚到的切換目標。

### 0.3.2 唯讀查核與離線驗收

- 唯讀指令與真實事件：用 `bot item list` 的 uid 查 `orca bot item show`。成功回覆為 result.item 和 result.events。項目帶 uid、title、status、updatedAt、closedAt、lastEventId。真實 commented 事件的 data.text 是完整留言，已含說明、題目和選項。data.ask 另有 context、questions[].prompt 與 options[].label。找不到時錯誤碼為 not_found。
- 依協調者對 Orca 1.4.322 程式的查核，needs-you 時 item.question 含 eventId、text、gist，可有 decisions、images。一般等待中項目可為 null，不能以手動改狀態的樣本推斷真實待答項目沒有 question。以 eventId 選取事件，結構化提問只顯示 ask.context 和 ask.questions。沒有 ask 時只顯示完整留言，不再附加 decisions。
- 未實測的情況：選項 detail、多題、無選項、附件計數與 needs-you 但 question 為 null 的異常組合均以假資料測試。後者僅在最後一筆事件的 id 與 item.lastEventId 相同且有可用的 ask 時顯示，否則提示到對話查看。未實測其他附件格式。測試以正式解析器產生面板資料，確認題目和選項各出現一次。
- 專案沿用 `worktree ps`。hostId 與 repoId 合併為索引，isMainWorktree 為真且未封存才取 worktreeId 交給 workspace.open。唯讀比對 `repo list` 的 hiddenAt，確認隱藏專案仍可能出現在工作樹清單，後者沒有 hiddenAt。沿用此範圍，不額外定時查詢。只有一台主機可供抽查。依 CLI 說明，同一執行環境可包含 SSH 目標，hostScope 未涵蓋的遠端不保證列出。未實測遠端開啟或隱藏專案開啟後的側欄行為。
- preferences.hiddenGroups 僅記群組識別碼，不依目前名單刪除。split 是上下可用高度中上區的比例，預設 0.6。預留上方 120、下方 144 像素，總空間不足時按兩者比例縮小。拖動期間延後畫面重建。
- 嚴格 JSON 測試涵蓋詳情、取消、專案與偏好。13 個模擬 Bot 每小時關閉 16、開啟 59、開啟且每分鐘有事件 89 個程序。詳情只在點擊時執行。沒有安裝、操作實機介面或傳送答案。

#### 外觀比對

以本機 renderer 的 switch、checkbox、tabs、card、separator、label 與共用樣式數值為參考。下表單位為 CSS 像素，主題變數由宿主提供。截圖由 Edge 假資料頁產生，停用 Playwright 預設隱藏捲軸的參數。

| 元件 | Orca 參考 | 船長室 |
|---|---|---|
| 按鈕與清單 | accent、accent-foreground、主題圓角 | 同色與圓角，150ms，無內框與色條 |
| 右側欄分頁 | Orca 1.4.322 renderer 的 RightSidebar，`h-7 rounded-md text-xs font-medium`、`bg-pill-active-bg text-tab-active-foreground` | 模式、信箱與固定列無框，最小高度 28，圓角為主題值加 2，正常字重。選取用主題前景混入背景 15%，依深色參考圖校準，保留 aria-pressed |
| 分頁互動 | RightSidebar 的 `text-tab-inactive-foreground hover:bg-pill-hover-bg` 與 `focus-visible:ring-1`，共用 CSS 的 `--pill-hover-mix` | 未選用次要文字，滑過改為前景色，底色淺色混合 5%、深色 6%。按下沿用滑過或選取色，鍵盤焦點線 1。高對比模式為選取加外框 |
| 卡片 | card、border 50%、xl、shadow-sm | card、邊線 50%、主題圓角加 4、小陰影 |
| 浮出清單 | popover、popover-foreground、浮層陰影 | 同色，陰影偏移 6、模糊 24 |
| 勾選框 | 16 × 16、圓角 4、input 邊線 | 16 × 16、圓角 4、input 邊線，自繪勾號 |
| 開關 | 36 × 20、邊線 1、內距 2、圓點 14、位移 16 | 相同尺寸，開為前景色、關為次要文字 30%、圓點為背景色，150ms |
| 輸入焦點 | ring 50%、3 | 開關與勾選框同值，只限鍵盤 |
| 分隔線 | border、水平線 1 | 線 1，拖動範圍 10，滑過線寬 3 |
| 標籤 | 小標籤 12、內距 6 × 2 | 成員標籤 12、內距 6 × 2 |
| 數字圓點 | 全圓角、警示色 | 全圓角、紅底白字、最小寬度 18 |
| 捲軸 | 寬高 12、透明邊框 3、最短 28、方角、28%／48%／36% | 同值，前兩者用次要文字色，按下用前景色 |
| 提示 | popover、圓角 md、12、小陰影 | 同色、主題圓角、12、小陰影，純文字 |

離線計算色（淺／深）：worker、信箱列與未選分頁的底為 #ffffff／#191a20，開關卡片約 #fbfbfb／#1d1e24，滑過均為 #eaeaea／#353535。已選分頁滑過為 #383b40／#d9d9dd。實際宿主色彩仍取決於主題。

#### 0.3.2 頭像自動更新

- 修正前先執行測試，重現五項失敗與引導頁圖示未更新。原先只比較識別碼和名稱，換圖未必發布。上傳圖的舊鍵也未區分同一修訂號的不同圖片。
- 面板開啟時沿用每分鐘的本機資料夾掃描，圖片或修訂號變動獨立觸發發布，不影響查詢 Bot 名單的條件。上傳圖改用 JSON 陣列字串 `[botId, avatar, avatarRevision]` 作鍵。worker 每次掃描清除失效鍵，請求鍵與磁碟不符時拒絕回傳另一張圖。只改頭像的三分鐘測試僅執行原本到期的一次 agent list。
- 面板每個 Bot 只保留一張已確認圖片。新圖解碼後再次核對鍵，才替換主畫面、設定、引導、已開啟清單與預覽內的頭像。換圖不重建表單或清單。更新前的圖片不會掛到新鍵，晚到的結果會丟棄。設定頁改名仍重畫並恢復捲動與焦點。
- 取代先前頭像五分鐘退避。worker 檔案讀取失敗從 3 秒開始退避，面板在 5、10、20、40 秒後重試，兩者上限均為 60 秒。檔案可讀但解碼失敗時重試會要求重新讀檔。切換圖片或隱藏面板時清除對應的重試計時器。
- 離線測試含同修訂換圖、上傳與內建互換、半寫入的圖片、改名、焦點、捲動、保留引導勾選、選擇清單與過時回覆。未在實機更改任何 Bot。

#### 0.3.2 審查補充

- S1 時序按面板開啟、排程準時、資料可讀計算。worker 每 60 秒掃描一次，剛錯過掃描需等近 60 秒。refresh.test.ts「只換頭像在下一分鐘發布」驗證每次換圖的下一個 tick 都發布一次。publish 先遞增版本，再透過 deps.post 發送 captain.changed。dashboard.js 直接訂閱並呼叫 refresh，不需等下一次心跳。因此正常通知約一分鐘內開始更新。若漏掉通知，下一次 60 秒心跳比對版本後補抓，最壞接近 120 秒。兩者另加掃描、佇列、傳遞、讀檔與解碼時間，主機延遲或持續失敗時沒有固定完成上限。
- S2 頭像重試限制的是間隔，沒有次數上限。面板的自動重試間隔加倍至 60 秒後，持續失敗時每分鐘一次。面板隱藏或關閉即清除計時器，worker 沒有獨立的圖片重試排程。
- S3 載入偏好時，hiddenGroups 非陣列視為空陣列，split 不是有限數字則回到 0.6。離線測試以物件和非數字字串重現並驗證設定頁仍可開啟。

### 0.3.3 待答來源與排序

唯讀檢查發現 orchestration.db 沒有 Bot 項目表。相同資料目錄的 bot-items.sqlite 有 items，讀取 uid、owner_bot_id、chat_id、title、status、updated_at、closed_at。抽查 22 筆未結案項目，擁有者都能用 bot list 的 id 比對，時間為整數，待答狀態是 needs_you。這是內部格式，版本變動時可能失效。

背景每 60 秒獨立讀取，不依賴面板心跳。待答優先採用資料庫，失敗沿用定時 CLI 並標記舊資料。小視窗查詢若確認已回覆或項目不存在，立即更新快照和狀態列。Bot 清單仍依原排程讀取，尚未識別的新 Bot 可能延後。獨立 worker 的等待狀態仍取自 agent list。

排序沿用 preferences.pins，新增 groupOrder 和按部門識別碼分開的 memberOrder。只記錄手動調整過的順序。拖曳期間暫緩重畫，放開後儲存；取消時保留原順序。觸控手勢保留捲動，滑鼠及鍵盤可以排序。

### 0.3.3 未分組與即時進行中

未分組使用完整群組成員識別碼的聯集，包含隱藏部門。群組快取與完全沒有資料時都不推算。實際群組紀錄的 members 是陣列，每個成員都有 botId；解析不完整時沿用舊名單並提示。卡內順序單獨存入 ungroupedOrder。載入時會排除損壞的順序值，保留其他設定。

同一輪讀取處理 needs_you、working、in_progress。查不到擁有者時只略過該筆，Bot 清單更新後再對應。未結案項目以 uid 合併，從 item_links 取 dispatch 的 ref，另保留 CLI 取得的派工識別碼。只有明確對應單一項目的 worker 才合併。結案後不再列為待答或進行中。項目結案和 Agent 完成是不同事件，因此「剛完成」維持原有來源。每小時 CLI 程序數不變。

### 0.3.3 審查修正

- 小視窗確認已回覆或不存在時，記下該項目的更新時間。重讀到相同或較舊的待答版本仍略過，直到成功查詢確認已不在待答清單或有較新的提問。每次查詢和確認都推進序號，忽略過早發出的查詢結果。
- 僅 Windows 使用項目資料庫。非 Windows 使用原有 CLI 排程；Windows 上讀取失敗仍提示資料舊。測試以 Orca 1.4.322 的 items 和 item_links 欄位與約束建立暫存表，內容是測試資料。
- 暫緩的項目（snoozed_until）目前仍照列，與 CLI 一致，未實測。
- 拖曳時以游標當前位置重算放置線和放開目標。Esc 取消排序與分隔線調整，不寫設定。部門排序可以從設定頁復原，保留成員的自訂順序。

### 0.3.4 面板與待答

- 設定與引導取消 560 像素上限，左右各留 10。工作檢視內以水平線和上下各 16 的間距分開模式與部門。部門群組使用兩個獨立容器，避免 CSS 多欄自動平衡打亂順序。620 像素以下或沒有右欄時只用一欄。
- 外觀比對見上表。HTML 面板以主題色近似宿主分頁，無法直接使用宿主內部的分頁類別。固定 Bot 保留 22 像素頭像，上下各留 4，高約 30。加號與設定均為 28 像素按鈕和 16 像素 Lucide 圖示。設定標題列高度 37，箭頭中心距左側 22，底線 1。依 Orca 外掛 host-api 定義，背景使用面板變數 `--orca-card`，缺少時回退到 `--orca-background`。窄版信箱為容納五類縮小間距與字級。線條加號、紅色數字、部門徽章及拖動線分別提示新增、待答、部門和放置位置。主要動作保留實色，開關不變。卡片、捲軸、清單、浮層和表單控制沿用上表規格。
- 較舊的查詢只捨棄資料庫結果，CLI 排程仍執行。找不到項目不建立移除紀錄。空白標題不會讓整批資料退回 CLI。
- 已重現回覆後同對話的舊等待取代項目的情形。詳情確認已回覆或下次成功讀取發現待答消失時，清除同一 Bot 同一對話的快取等待，不比較時間。Agent 通常在提問後才進入等待，時間較晚也可能是同一問題。保留獨立工作及其他對話。回覆前已開始的讀取也要排除這些等待。記錄確認回覆的時刻及移除列的更新時間，五分鐘內僅接受回覆後才開始查詢且更新時間晚於回覆的等待。若新清單已不再等待，立即解除保護。記錄僅在記憶體中保留，五分鐘後丟棄，重啟也不保留。到期不額外查詢，也不恢復舊快取。連續開啟時一般每兩分鐘更新，關閉時每小時更新，若一直關閉且補查時仍是舊資料，下次更新可能距回覆約 61 分鐘。若中途關閉，可能等到最後一次讀取後約 60 分鐘。故障或休眠另計。新提問照常顯示。補查遵守 60 秒最小間隔及失敗退避，面板關閉仍有效。無回覆時每小時程序數維持約 16／59／89。多筆回覆共用一次補查，若未與原排程重疊，每批最多多一次 Agent 查詢。資料庫正常時約一分鐘內更新，讀取失敗時無此保證。
- 「去回覆」先由目前待答列確認 Bot，按項目 uid 與擁有者查資料庫編號，或取相同 uid 的詳情編號。Windows 以 execFile 啟動隱藏、無設定檔、非互動的 PowerShell，用固定 Start-Process 指令呼叫系統通訊協定處理程式。連結只從子程序環境變數傳入，限定 `orca://bot/<botId>?botItem=<number>`，Bot 僅允許 1 至 128 個英數字、底線或連字號，編號限 1 至 10 位正整數且無前導零。逾時 2.5 秒終止啟動程序。未支援平台、無編號或系統明確回報失敗才退回對話並提示。逾時可能已送出，顯示「已送出，若沒有打開請再按一次」，不自動切換對話或重開面板。
- 成功送出後取消待執行的面板重開，忽略先前切換延遲完成的補開。系統接受連結不保證項目頁已載入，也無法判斷系統是否顯示選擇應用程式提示。測試以假的啟動函式驗證參數、逾時與導覽。未安裝、未實際送出連結，未驗證宿主的頁面開啟、答覆及回到面板流程。
- 信箱、部門群組、全員集合和專案總覽共用 Agent 圖示，依 Orca AgentIcon 的 14 像素規格顯示。信箱以最寬的圖示組對齊各列，保留專案和時間的欄寬。合併列依實際 worker 收集種類，0.3.5 起依人數遞減、同數依類型鍵排序，顯示前三種的圖示和人數。寬度不超過 360 像素時顯示前兩種。+N 為剩餘人數。授權及來源見外掛 ICON-LICENSES.md。
- Edge 假資料涵蓋深淺色與 320、360、459、460、619、620、700、960、1200 像素等面板寬度。測試以當下時間建立一分鐘前的資料，避免截圖耗時改變預期時間。

### 0.3.5

- 面板關閉時每 60 分鐘讀一次 Agent。回覆後仍在等待的列若在五分鐘保護期內被略過，正常排程下最長約 61 分鐘才會回來。讀取失敗或休眠可能更久。
- Orca 的[面板色彩清單](https://github.com/stablyai/orca/blob/8ddc75395ac14a294a42972c151221bba91fad1c/src/shared/plugins/frames/plugin-panel-design-tokens.ts)包含 `--card`。[面板 CSS 產生器](https://github.com/stablyai/orca/blob/8ddc75395ac14a294a42972c151221bba91fad1c/src/renderer/src/components/plugins/frames/plugin-panel-design-token-css.ts)讀取宿主計算值並加上前綴，產生 `--orca-card`。這證實變數來源，未比對實機側欄色值。
