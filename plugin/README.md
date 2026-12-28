# CaptainRoom 船長室（試驗版）

Orca 外掛的試驗版：右側欄一個面板，列出部門（Orca 群組）→ 成員 Bot → 他們的 worker，
下方是信箱式清單（「等我回覆」與「進行中」），狀態列顯示「等你 N」。任一來源尚未讀到時顯示「等你 ?」；資料過期時顯示「等你 N（資料舊）」。

這不是第一版。目的是驗證 `docs/plan.md` 第 8 節的項目，結果見 `docs/prototype-findings.md`。

## 檔案

| 檔案 | 作用 |
|---|---|
| `orca-plugin.json` | 清單：`trusted-worker`、一個面板、一個指令、兩個事件、一個狀態列項目、四項權限 |
| `src/worker.ts` | 背景程式：分層更新資料、更新狀態列數字、執行點擊、回傳 Bot 頭像 |
| `src/panel.tsx` | 面板：只負責畫面；資料與動作都透過 worker |
| `src/parse.ts`、`src/snapshot.ts`、`src/route.ts`、`src/keys.ts`、`src/model.ts` | 純邏輯：解析、排序、計數與去重、群組備援、點擊路由 |
| `src/io.ts` | 對外的 I/O：`orca` 指令（同時最多 2 個）、群組資料庫（唯讀）、Bot 頭像 |
| `src/protocol.ts` | 面板與 worker 之間的型別契約 |
| `src/node-env.d.ts` | 只給 `tsc` 用的 Node 型別宣告（執行時不使用） |
| `src/*.test.ts(x)` | 測試，不啟動 `orca` 程序，全部使用假資料 |

## 更新頻率（每小時的程序數）

worker 每分鐘檢查一次時間戳，只有到期時才會啟動程序。

| 狀態 | 到期的讀取 | 每小時程序數 |
|---|---|---|
| 面板關閉 | 每 60 分鐘：`bot list`、`agent list`、每個 Bot 一次 `bot item list`；每 60 分鐘另加 `worktree ps` | 約 16（實測：16） |
| 面板打開 | 每 2 分鐘：`agent list`；每 30 分鐘：`bot list`、每個 Bot 一次 `bot item list`；每 60 分鐘另加 `worktree ps` | 約 59（實測：59） |
| 面板打開，每分鐘都有事件 | 同上，另外事件會提早讀 `agent list`，但兩次讀取至少相隔 60 秒 | 約 89（實測：89） |

agent 狀態只來自 `orca agent list`。事件文件寫明只涵蓋終端機的 agent，對話型不會觸發，所以不能只靠事件；事件只是提早讀取。點 worker 時才用宿主 API 查找它的終端機（`agents.list`，依 session id），找到才 `terminal.focus`，找不到時打開工作區。

面板打開時，面板每分鐘送一次心跳給背景程式（只更新「面板仍開著」的時間，不啟動 `orca` 程序）。超過 5 分鐘沒有心跳，才視為關閉。群組名單也每分鐘讀一次（在程序內讀取 Orca 的資料庫，不啟動程序），有變化才更新畫面。

讀取失敗後會退避重試：Bot、工作區、agent 清單與信箱項目從 5 分鐘起加倍，上限 30 分鐘；群組名單同樣退避；Bot 頭像從 5 分鐘起加倍，上限 60 分鐘。所有入口（定時、事件、打開面板）都遵守同一個重試時間。群組名單只在內容改變或上次寫入失敗時才寫入儲存；寫入持續失敗時依退避重試。畫面只在內容、等你數字或提示改變時才重畫。

面板關閉時，事件不觸發任何讀取。Bot 有 13 個時，上表的數字就是實際數字；Bot 增加時會按比例增加。

## 權限（需要使用者核准）

- `storage:own`：保存上次成功讀到的群組名單，群組資料讀不到時使用。
- `agent:read`、`workspace:read`：接收 agent 與工作區變更的事件；點 worker 時查找該工作區的終端機。
- `workspace:write`：點群組時打開它的工作區，點 worker 時打開它的工作區或終端機。

背景程式以使用者帳號執行。它會執行 `orca` 指令讀取資料，並直接以唯讀方式讀取 Orca 的群組資料庫和 Bot 頭像。沒有網路連線。
狀態列按下時，背景程式先執行 `orca plugin list --json`，找出宣告 `captain-room.open` 的外掛金鑰，再執行 `orca plugin open <金鑰> --panel captain-room`。找不到時會回報「查不到船長室外掛」，不會猜測金鑰。

## 指令

```sh
orca plugin validate plugin --json
orca plugin test plugin --json
orca plugin check plugin --json
orca plugin inspect plugin --json
```

`test` 與 `check` 在本機執行程式碼，未經沙箱（`orca plugin test` 的說明）。只對自己信任的程式碼執行。

## 尚未做的事

- 沒有授權條款（擁有者尚未選擇）。
- 只做群組模式；全員模式、專案模式、剛完成 24 小時、設定頁都不在試驗版內。
- 沒有首次引導。
- 主畫面的 Bot 頭像只支援上傳的圖片；內建吉祥物圖沒有可讀的途徑，會以文字占位。
