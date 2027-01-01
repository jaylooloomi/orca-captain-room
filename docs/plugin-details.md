# CaptainRoom 船長室

第一次開啟先依序勾選一位以上的大副、選擇要顯示的部門，再選顯示模式。沒有群組時請先在 Orca 建立。預設只開部門群組，可分別開啟全員集合與專案總覽。剛完成預設開啟，既有選擇不變。

固定列和設定共用「＋」清單，按勾選順序排列。按 Esc、再按「＋」或點外面即可關閉。舊版的大副會排在原固定名單最前面。設定立即儲存，開關可分別調整模式和信箱。重新設定需再次確認，只清除外掛的 preferences 和 seen，不變更 Orca 資料。

同一項目與可唯一對應的派工 worker 合為一列，狀態優先順序為等我回覆、失敗、進行中、剛完成。多位 worker 顯示數量。只有 worker 等回覆時，點信件會開啟最近更新的待回覆 worker；項目本身在等回覆時先顯示預覽，其餘項目開啟對話。點上方 worker 仍可直接開啟。信箱紅圈和狀態列都計算合併後的待回覆列數。右側為最近更新時間，滑過可看完整時間，缺值顯示破折號。

點 Bot、群組或 worker 切換對話。找不到 worker 終端機時會嘗試開啟工作區。點專案名稱開啟主要工作區，找不到時停用並提示。信箱的進行中和失敗各自加總與列狀態相同的 worker 人數，沒有符合的 worker 時該列算一人。等我回覆以工作列計數，依來源更新，點開不會清掉。剛完成獨立計算未滿 24 小時、位於 Bot 家目錄外的已完成 Agent。沒有派工的已完成項目不列入剛完成或全部。仍在進行、等待回覆或失敗的項目在此只顯示已完成的人數與時間，全部仍維持一列。點過會變淡。Windows 透過既有唯讀資料庫取得已完成派工的項目名稱。每個 Bot 的 CLI 只讀未結案項目的第一頁，最多 100 筆。有下一頁時提示資料不完整，等我回覆顯示問號。失敗只列未結案、沒有較晚啟動派工的 failed 連結，結算超過七天即移除，無結算時間則保留。Agent 或專案不明時顯示破折號。

上傳圖片由背景程式讀取。內建頭像來源與 MIT 授權見 [MASCOTS.md](../MASCOTS.md)。操作圖示與 Agent 圖示隨外掛附帶，來源及授權見 [ICON-LICENSES.md](../ICON-LICENSES.md)。滑過 Agent 圖示或用鍵盤聚焦工作列可查看完整名稱。合併列依人數顯示前三種 Agent 與各自人數（窄面板前兩種），其餘以 +N 表示剩餘人數。找不到圖片時顯示中性圖示。

## 語言設定

面板跟隨 Orca 語言和主題，拿不到語言時依序使用瀏覽器語言、英文。支援繁中、簡中、英、韓、日、西、法、葡、俄、土、德文。除中文與英文外未經母語人士校對。

Orca 的外掛清單（manifest）不支援翻譯，因此面板名稱、指令、外掛說明與預設狀態列提示採中英並列。切換語言後，面板會在下次更新時套用，通常約 60 秒內生效。背景程式沒有直接讀取介面語言的 API，狀態列啟動時使用上次面板回報的語言，沒有紀錄時依序使用系統語言、英文。

## 0.3.10 操作

設定中的「重新設定」卡片與部門卡片左右對齊，捲軸出現或消失時也維持相同位置。

按齒輪原地編輯，按返回、齒輪或 Esc 離開。點部門群組可切回卡片，點其他工作分頁或剛完成切換顯示。模式、信箱分類和固定列以柔和底色標示選取。原有設定不變；權限比已發布版多三項（`terminal:send`、`terminal:read`、`settings:own`，見 README）。

部門群組從 620 像素起，左欄依指定順序列出部門，右欄依序列出未分組、自由船員。右欄空白時部門使用全寬。較窄時改為單欄，部門在前。拖曳標題或按 Alt 加上下方向鍵可調整部門順序。

全員集合先依原順序列出有任務的成員（含自由船員）。沒有任務的成員依介面語言按名稱排序，數字按大小排列，同名時依 ID 排序。改名後會自動重排。

「自由船員」是沒有 Bot 負責的 Agent。三種模式和信箱以水手圖示標示。

- 「未分組」列出還沒加入任何群組的 Bot，包含已固定的 Bot。隱藏部門不會改變歸屬。資料過期或無法確認成員時暫不顯示這張卡。可在卡內拖曳、用鍵盤換順序或恢復自動排序。
- 在主畫面的固定列拖動 Bot。在部門群組拖部門標題調整部門順序，拖成員只能移到同部門。移動滿 5 像素才開始拖曳，放開就存。靠近上下邊緣會自動捲動。拖動卡片或分隔線時按 Esc 可取消。設定中的信箱區可恢復部門原本順序。鍵盤可聚焦後按 Alt 加方向鍵。手動排過的部門可按「恢復自動排序」，讓沒在工作的 Bot 排到後面。設定只存識別碼，沿用舊固定列，沒有自訂順序的清單沿用原排序。
- 設定時信箱清單改為重新設定與排序操作。「剛完成」列出 24 小時內做完的工作。
- 非 Windows 平台不直接讀取項目資料庫，使用 CLI 更新，面板開啟時每 30 分鐘、關閉時每 60 分鐘一次。平台限制本身不會讓信箱標記為資料舊。
- Windows 上面板開啟和關閉都每 60 秒在背景程序內唯讀查詢 bot-items.sqlite。待答與進行中項目以資料庫為準，結案後從這兩類移除。確認已回覆時，同一 Bot 對話的快取等待會一併移除，獨立工作不受影響。背景程式在最小間隔允許時補查一次 Agent 清單。回覆後五分鐘內，同對話的等待必須有晚於回覆的更新時間才顯示。若已恢復工作或有新提問則正常顯示。五分鐘後依下一次正常清單更新，不額外啟動程序。空白標題顯示「（無內容）」。新 Bot 要等 Bot 清單更新才會顯示，不影響其他 Bot。派工以精確識別碼合併，失敗資訊沿用 CLI，「剛完成」沿用 agent 清單。小視窗查到已回覆或不存在時立刻移除。相同或更舊的待答紀錄不會重新出現，直到項目離開待答或有更新時間較晚的提問。欄位不符或讀取失敗時顯示舊資料提示，改用原排程的 CLI 快取（開啟 30 分鐘，關閉 60 分鐘），每分鐘再試資料庫。獨立的 agent 狀態仍按下表更新。以 13 個 Bot 計，每小時程序數仍為 16／59／89，未計回覆後補查、手動開啟詳情、重試及名單變動。

## 0.3.2 操作

- 引導第二步和設定共用部門清單。只影響部門群組。預設全開，設定立即儲存，寫入失敗還原。全部關閉時可按「去設定」。
- 拖動信箱上方分隔線，放開後記住比例。也可聚焦後按上下鍵、Home 或 End。雙擊恢復六成。重新設定會一併清除比例與隱藏名單。
- 點項目本身的「等我回覆」才執行一次唯讀的 `orca bot item show`。只顯示目前問題與選項，附件僅顯示數量。按「關閉」、Esc 或點外面取消。按「去回覆」時，Windows 背景程式會透過作業系統打開 `orca://` 連結，讓 Orca 內建項目頁取代船長室，可在該頁選答案。缺少有效編號、系統無法送出連結或其他平台會提示原因並改開對話。若送出逾時，頁面可能已開啟，因此只提示重試，不切換對話。系統接收連結後，外掛無法確認頁面是否載入。外掛不送出答案。
- 專案列表依現有工作樹資料產生，可能包含側欄已隱藏的專案。未傳回主要工作區時無法開啟。

### English

Choose departments during setup or in Settings. This affects Departments only. Drag the divider or use the arrow keys, Home and End. Double-click to reset it. Select a project to open its main workspace. For an item marked Needs me, review the read-only preview and choose Go to reply to answer in the conversation. Worker requests still open directly. Recent excludes completed bot home chats. Avatar changes appear automatically within about a minute. The previous picture stays visible while the next one loads.

## 檔案

| 檔案 | 作用 |
|---|---|
| `orca-plugin.json` | 清單：`trusted-worker`、一個面板、三個指令（開啟面板、開啟與關閉 Duet 通道）、兩個事件、一個狀態列項目、七項權限 |
| `src/worker.ts` | 背景程式：分層更新資料、更新狀態列數字、執行點擊、回傳 Bot 頭像 |
| `src/dashboard.html`、`src/dashboard.js` | 面板：只負責畫面；資料與動作都透過 worker |
| `src/refresh.ts` | 更新排程：各項讀取何時到期、失敗退避、發布快照與狀態列 |
| `src/parse.ts`、`src/snapshot.ts`、`src/route.ts`、`src/keys.ts`、`src/model.ts` | 純邏輯：解析、排序、計數與去重、群組備援、點擊路由 |
| `src/io.ts` | 對外的 I/O：`orca` 指令（同時最多 2 個）、群組與項目資料庫（唯讀）、Bot 頭像 |
| `src/messages.js`、`src/status-label.ts` | 11 種語言的文字：前者給面板，後者給狀態列、指令與 Duet 通道 |
| `src/duet-channel.ts`、`src/duet-state.ts` | Duet 通道終端機的開啟、關閉、紀錄與還原，見 [DUET-STATES.md](duet-channel/DUET-STATES.md) |
| `src/duet-guard.ts` | Duet 通道的權限設定、包裝程式與 hook |
| `src/protocol.ts` | 面板與 worker 之間的型別契約 |
| `src/node-env.d.ts` | 只給 `tsc` 用的 Node 型別宣告（執行時不使用） |
| `src/*.test.ts` | 測試，不啟動 `orca` 程序，全部使用假資料 |

## 更新頻率（每小時的程序數）

worker 每分鐘檢查一次時間戳，只有到期時才會啟動程序。

| 狀態 | 到期的讀取 | 每小時程序數 |
|---|---|---|
| 面板關閉 | 每 60 分鐘：`bot list`、`agent list`、每個 Bot 一次 `bot item list`；每 60 分鐘另加 `worktree ps` | 約 16（模擬：16） |
| 面板打開 | 每 2 分鐘：`agent list`；每 30 分鐘：`bot list`、每個 Bot 一次 `bot item list`；每 60 分鐘另加 `worktree ps` | 約 59（模擬：59） |
| 面板打開，每分鐘都有事件 | 同上，另外事件會提早讀 `agent list`，但兩次讀取至少相隔 60 秒 | 約 89（模擬：89） |

agent 狀態只來自 `orca agent list`。事件文件寫明只涵蓋終端機的 agent，對話型不會觸發，所以不能只靠事件；事件只是提早讀取。點 worker 時才用宿主 API 查找它的終端機（`agents.list`，依 session id），找到才 `terminal.focus`，找不到時打開工作區。

面板打開時，面板每分鐘送一次心跳給背景程式（只更新「面板仍開著」的時間，不啟動 `orca` 程序）。超過 5 分鐘沒有心跳，才視為關閉。群組名單也每分鐘讀一次（在程序內讀取 Orca 的資料庫，不啟動程序），有變化才更新畫面。

讀取失敗後會退避重試：Bot、工作區、agent 清單與信箱項目從 5 分鐘起加倍，上限 30 分鐘；群組名單同樣退避；頭像讀取或解碼暫時失敗時，面板從 5 秒起加倍重試，間隔達 60 秒後每分鐘一次，不限次數，面板隱藏或關閉即停止。所有入口（定時、事件、打開面板）都遵守同一個重試時間。群組名單只在內容改變或上次寫入失敗時才寫入儲存；寫入持續失敗時依退避重試。

面板關閉時，事件不觸發任何讀取。Bot 有 13 個時，上表的數字就是實際數字；Bot 增加時會按比例增加。

## 權限（需要使用者核准）

- `storage:own`：保存設定、看過的完成項目與上次成功讀到的群組名單，群組資料讀不到時使用。
- `agent:read`、`workspace:read`：接收 agent 與工作區變更的事件；點 worker 時查找該工作區的終端機。
- `workspace:write`：點群組或專案時打開它的工作區，點 worker 時打開它的工作區或終端機。

- `terminal:send` 用於建立與關閉 Duet 通道終端機。
- `terminal:read` 用於讀取通道輸出，更新徽章及提示。
- `settings:own` 讀寫工作區、老闆 Bot、可以問的 Bot 和顯示名稱。

Duet 通道只供查詢。預設只能問老闆 Bot，勾選其他 Bot 後須重開通道。名單以 ID 與名稱存成 JSON 字串，損壞時退回只有老闆。寄前核對名單，以 ID 寄出 question。唯讀查信時比對原問題、終端機及收件 Bot 的聊天身分。收件 Bot 仍有自己的權限，固定提醒無法防止它採取行動。

背景程式以使用者帳號執行。它會執行 `orca` 指令讀取資料，並直接以唯讀方式讀取 Orca 的群組資料庫（群組及派工對話識別碼）和 Bot 頭像。沒有網路連線。
面板開啟期間每分鐘及重開時會比對 bot.json 的識別碼、名稱、頭像與修訂號。只換頭像時沿用本機掃描，主畫面、引導、設定和選擇清單在新圖可用前保留舊圖。識別碼或名稱變動後才額外查詢 Bot 清單，再更新受影響的信件。沒有變動時不增加程序。若 bot list 連續失敗兩次，會先等 5 分鐘再等 10 分鐘，約 15 分鐘後才會再次查詢。

送出項目頁連結後不會自動回到船長室。其他點擊切換成功後會嘗試重新顯示船長室。模式、信箱篩選、捲動位置與選取的 Bot 只暫存在 worker 記憶體。首次開啟指令或點擊切換時，背景程式先執行 `orca plugin list --json`，找出宣告 `captain-room.open` 的外掛金鑰並快取，再執行 `orca plugin open <金鑰> --panel captain-room`。找不到時會回報「查不到船長室外掛」，不會猜測金鑰。

## 指令

```sh
orca plugin validate . --json
orca plugin test . --json
orca plugin check . --json
orca plugin inspect . --json
```

`test` 與 `check` 在本機執行程式碼，未經沙箱（`orca plugin test` 的說明）。只對自己信任的程式碼執行。

在儲存庫根目錄執行 `python dashboard_test.py` 可用 Node.js 24、Python Playwright 與無頭 Edge 檢查 HTML 互動並產生假資料截圖。Orca 的 check 不會操作 HTML 畫面。macOS 尚未測試。

## 面板回歸測試

在儲存庫根目錄執行 `orca plugin test . --json`，再用裝有 Playwright 的 Python 與 Edge 執行 `python dashboard_test.py`。後者只載入本機 HTML 和假資料，輸出目錄會印在第一行。HTML 的 DOM、捲動、瀏覽器事件及計時器需要瀏覽器，Orca 的元件測試工具無法掛載它。

| 行為 | Orca 測試 | 瀏覽器測試 |
|---|---|---|
| 未知與過期數字 | refresh.test.ts 檢查來源、分頁與 countStatus | 問號、舊數字、即時紅圈與空清單 |
| 讀取失敗退避 | refresh-backoff.test.ts 檢查背景退避 | 快照依序等待 5、10、20、40、60 秒，持續失敗維持 60 秒 |
| 心跳補抓 | worker.test.ts 比對版本與程序數 | 同版不補抓，異版補抓 |
| 同一頭像只讀一次、暫時失敗重試 | worker.test.ts 驗證頭像讀取與重試 | 多處引用同圖，首次失敗、再次成功、後續不重抓 |
| 隱藏與卸載 | worker.test.ts 檢查背景計時器清理 | visibilitychange、pagehide 清空心跳與重試 |
| 點擊目標 | worker-click.test.ts、logic.test.ts、dashboard.test.ts 驗證路由與信件 | 點 Bot、群組、worker，切換篩選及已讀 |

## 從本機版改裝 GitHub 版

本機版與 GitHub 版的發布者金鑰不同。改裝後設定是否會自動移轉尚未驗證。

## 授權

船長室原始碼採用 [MIT 授權](../LICENSE)。本專案的 MIT 授權不涵蓋商標、第三方圖示與頭像。這些圖示與頭像沿用各自的授權及著作權聲明，詳見[圖示授權](../ICON-LICENSES.md)與[頭像來源及授權](../MASCOTS.md)。
