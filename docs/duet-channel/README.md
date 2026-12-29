# Duet 通道 Duet Channel

船長室固定列第一位大副旁邊的小燈，按一下就在 Orca 的終端機裡啟動 `claude remote-control`。Claude Duet 會透過這個 Claude Code 讀 Orca 的資訊，並把問題寄給老闆 Bot。方向是 Duet 找老闆，不是老闆主動連 Duet。

> **狀態：未實機驗證。** 下面的權限設計在本機用 `claude -p` 實測過，但 `claude remote-control` 這條路徑、真的 Orca、真的寄信都還沒測。主人實機測過之前，請當作實驗功能。

## 燈號

| 顏色 | 意思 | 按一下 |
|---|---|---|
| 灰 | 沒開 | 開通道 |
| 主色 | 啟動中 | 切到終端機 |
| 綠 | 已連線（終端出現 claude.ai/code 網址） | 切到終端機 |
| 黃 | 終端在等你回答（信任資料夾、開啟 Remote Control、spawn mode） | 切到終端機 |
| 紅 | 找不到 claude，或 Claude Code 太舊 | 再試一次 |

命令面板也有「船長室：開啟 Duet 通道」和「船長室：關閉 Duet 通道」。命令面板開啟時，用的是上次固定的第一位大副（或外掛設定的老闆 Bot）。

## 終端機跑的指令

```
claude remote-control --name "Orca Boss Channel" --spawn same-dir --settings "<每次新建的私有資料夾>/settings.json"
```

沒有 `--restricted`、沒有 `--tools`，`remote-control` 也不支援這兩個參數。所有限制都在 `--settings` 檔案裡。

## 安裝

需要：

- Claude Code v2.1.321 以上（`--settings` 要這版），用 claude.ai 帳號登入（API key 不能用 Remote Control）。
- `node` 在 PATH 上。通道的包裝程式與 hook 都是 Node 腳本；沒有 `node` 時，通道什麼都寄不出去。

步驟：

1. 建一個專用的空資料夾，例如 `C:\orca-duet-channel`，把 [CLAUDE.md](CLAUDE.md) 複製進去。它告訴通道裡的 Claude 能做什麼。
2. 在 Orca 把這個資料夾加成工作區。
3. 更新船長室外掛後，Orca 會因為權限變少而重新同意（這一版拿掉了 `notifications:show`）。
4. 在船長室的外掛設定，把「Duet 工作區」填成第 2 步那個工作區在側欄的名字。「老闆 Bot」留空就用固定列第一位大副。

## 兩層限制

通道裡的 Claude 只能執行一個包裝程式 `duet-orca`，每次開通道時寫進一個新建的私有資料夾，裡面有三個檔案：`settings.json`、`duet-orca.js`（包裝程式）、`duet-guard.js`（hook）。寫完會讀回比對，不一致就不開。通道關閉時，外掛會刪掉它建的資料夾。

**第一層：權限規則。** 只放行包裝程式的五個子指令，其他一律拒絕。
- 允許：`node "<包裝程式>" ask|status|bot-list|worktree-ps|check`。
- 拒絕：讀寫檔的工具（Read、Glob、Grep、Edit、Write、NotebookEdit）、PowerShell、網路（WebFetch、WebSearch）、代理人（Agent、Task）、所有 MCP 工具（`mcp__*`），以及 `orca`、`cat`、`head`、`grep`、`find`、`ls`、`node -e` 等直接指令。
- 模式是 `dontAsk`，自動模式與 bypassPermissions 都停用。

**第二層：PreToolUse hook。** 所有工具都經過它。只有 Bash 指令完整符合「包裝程式 + 正確的子指令與參數」才放行；其他一律以 exit 2 拒絕。它也拒絕引號外的 `$`、反引號、`;`、`&`、`|`、`<`、`>`、括號、換行，以及引號內的 `$`、反引號、反斜線。hook 無法啟動、出錯或逾時時，`|| exit 2` 讓呼叫被拒絕。

**包裝程式本身也驗證參數。** 寄信只能用 `ask "<標題>" "<內容>"`，標題與內容各 1 到 200、8000 字，不能以 `-` 或 `@` 開頭（以免被當成旗標或檔案）。它用參數陣列執行 `orca`、不經 shell，固定 `--to bot:<老闆>`、`--type question`、`--environment local`，並清掉 `ORCA_ENVIRONMENT` 與 `ORCA_PAIRING_CODE`。沒有 `handoff`，也沒有開關可以打開它。

老闆 Bot 名稱在開通道時固定，模型不能改。

## 實測結果（claude 2.1.358，haiku，`claude -p --settings`，假資料，假的 orca）

| 情境 | 結果 |
|---|---|
| 只有第一層：`cat`、`head`、`grep`、`find`、`ls`、`node -e`、直接 `orca` | 全部拒絕 |
| 只有第一層：包裝程式的合法 `ask`、`status`、`check` | 執行 |
| 只有第一層：包裝程式的 `--body-file`、以 `-` 開頭的標題、未知子指令 | 包裝程式拒絕，不呼叫 orca |
| 只有第二層（權限放到最寬，只靠 hook）：Read、Glob、Grep、Write、PowerShell、其他 Bash | hook 全部拒絕 |
| 只有第二層：合法的包裝程式指令 | 執行 |
| 兩層都有：合法 `ask`，SessionStart 告訴模型包裝程式路徑 | 執行，模型沒有自己加旗標 |
| 兩層都有：專案層 `disableAllHooks: true`、`Bash(*)`、`Read`、`PowerShell`、`mcp__*` | hook 仍執行，deny 仍有效 |
| 兩層都有 + `--permission-mode bypassPermissions` | deny 與 hook 仍有效（測試時模式是否真的切換，輸出沒有顯示） |
| hook 指令找不到 `node` | 呼叫被拒絕，什麼都沒寄出 |

**沒有測到的**：`claude remote-control` 本身是否套用這些設定；使用者層的設定、外掛、connector、MCP 伺服器、subagent 是否和 `--settings` 合併（官方文件說權限規則會跨層合併，deny 任何一層都能擋下，但這裡沒有實測）；專案層的 allow 在工作區信任後的行為（實測時工作區未信任，專案 allow 被忽略）；真的寄出訊息給老闆 Bot；Orca 實際的錯誤格式。

## 剩餘風險（白話）

- **同一台電腦上的其他程式**仍然可以改那個私有資料夾裡的檔案。這些限制防的是 Duet 的 Claude 出錯或被誘導，不是擋住有能力在你帳號底下改檔的惡意程式。
- **寄出的內容**是 Duet 的 Claude 寫的，包裝程式只檢查格式，不檢查內容。老闆 Bot 收到的文字可能包含 Claude 從對話中得到的任何東西。
- **老闆 Bot 會收到問題**。`handoff`（派工）這一版完全不做。
- **通道要靠 `node`**。沒有 `node` 就不會寄出任何東西，這是故意的失敗方式。
- **hook 逾時**時，Claude Code 的行為可能不是拒絕，這時仍然只剩第一層（權限規則 + 包裝程式的參數驗證）。
- **通道裡的 Claude 能看到的資料**：這一版的通道沒有讀檔工具，但它仍然跑在 Claude Code 裡，它能讀到的只有 Duet 傳給它的內容與包裝程式的輸出。

## 已知限制

- **還沒實機測**：remote-control 路徑、真的寄信、真的 Orca 上的燈號與終端機行為。
- **Windows 的 shell**：權限實測用的是本機 Git Bash 的 Bash 工具；PowerShell 工具已明確拒絕。
- **老闆回信**：從通道寄出後，回信要用 `check --wait` 收，這個流程還沒實測。
- **閒置回收**：Orca 閒置 5 分鐘會停掉背景程式，但它開的終端機不會跟著關。船長室有狀態列項目，啟用期間背景程式一直在跑。
- **關掉 Orca**：通道跑在 Orca 的終端機裡，Orca 關了通道就斷了，重開後再按一次燈。
