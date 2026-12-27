# CaptainRoom 船長室（試驗版）

Orca 外掛的試驗版：右側欄一個面板，列出部門（Orca 群組）→ 成員 Bot → 他們的 worker，
下方是信箱式清單（「等我回覆」與「進行中」），狀態列顯示「等你 N」。

這不是第一版。目的是驗證 `docs/plan.md` 第 8 節的項目，結果見 `docs/prototype-findings.md`。

## 檔案

| 檔案 | 作用 |
|---|---|
| `orca-plugin.json` | 清單：`trusted-worker`、一個面板、兩個事件、一個狀態列項目、四項權限 |
| `src/worker.ts` | 背景程式：更新資料、更新狀態列數字、執行點擊 |
| `src/panel.tsx` | 面板：只負責畫面，所有資料與動作都透過 worker |
| `src/parse.ts`、`src/snapshot.ts`、`src/route.ts`、`src/model.ts` | 純邏輯：解析、排序、群組備援、點擊路由 |
| `src/io.ts` | 對外的 I/O：`orca` 指令（同時最多 2 個）、群組資料庫（唯讀）、Bot 頭像 |
| `src/protocol.ts` | 面板與 worker 之間的型別契約 |
| `src/*.test.ts(x)` | 測試，不啟動 `orca` 程序，全部使用假資料 |

## 權限（需要使用者核准）

- `storage:own`：保存上次成功讀到的群組名單，群組資料讀不到時使用。
- `agent:read`、`workspace:read`：接收 agent 狀態與工作區變更的事件。
- `workspace:write`：點群組時打開它的工作區，點終端機型 worker 時切換過去。

worker 還會執行 `orca` 指令讀取資料，並以唯讀方式開啟 Orca 的群組資料庫。沒有網路連線。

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
- 狀態列項目按下時不會打開面板：Orca 的外掛 API 目前沒有「打開指定面板」的方法。
