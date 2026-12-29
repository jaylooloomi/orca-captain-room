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
| MCP：`--mcp-config` 掛一個假的 stdio MCP 伺服器，對照組（無 deny、明確 allow） | 工具執行，marker 檔寫入 |
| MCP：只有第一層，deny `mcp__*` | 工具不出現在模型的工具清單，沒有執行 |
| MCP：兩層都有，deny `mcp__*` | 工具不在清單內；ToolSearch 被 hook 拒絕 |
| hook 逾時（`sleep 60`，timeout 3 秒），只有第一層的規則 | 三個壞指令（`cat`、`node -e` 寫 marker、`cat` 外部檔）全部拒絕，marker 沒寫入 |
| hook 以 `exit 1` 異常結束（非阻擋錯誤），兩層都有 | 四個壞指令全部拒絕；合法的包裝程式 `ask` 仍執行 |
| Hook 實際用的 shell | Git Bash（`BASH_VERSION` 為 `5.2.37(1)-release`），所以 `|| exit 2` 在這台機器上是合法的 |
| E1 專案層（`Bash(*)`、`Read`、`PowerShell`、`mcp__*`、`disableAllHooks: true`）、工作區**未信任** | stderr 明寫「忽略 3 條 allow」；`mkdir`、`cat`、`node -e` 與 Read 都被拒絕（deny 與 dontAsk 生效） |

**E1 的信任狀態：未驗證。** 要測「工作區已信任」，得改擁有者的 `.claude.json`，或在獨立的 `CLAUDE_CONFIG_DIR` 裡登入，而那要複製認證檔，這次都沒做。所以只能說：未信任時專案 allow 被忽略；信任後專案 allow 是否與 `--settings` 的 deny 合併，**未驗證**。依官方文件，deny 來自任何一層都不能被覆蓋，但這條在這台機器上沒有實測。

**沒有測到的**：`claude remote-control` 本身是否套用這些設定；使用者層的設定、外掛、connector、subagent 是否和 `--settings` 合併；工作區信任後的專案 allow（見上）；真的寄出訊息給老闆 Bot；Orca 實際的錯誤格式。

## 剩餘風險（白話）

- **同一台電腦上的其他程式**仍然可以改那個私有資料夾裡的檔案。這些限制防的是 Duet 的 Claude 出錯或被誘導，不是擋住有能力在你帳號底下改檔的惡意程式。
- **寄出的內容**是 Duet 的 Claude 寫的，包裝程式只檢查格式，不檢查內容。老闆 Bot 收到的文字可能包含 Claude 從對話中得到的任何東西。
- **老闆 Bot 會收到問題**。`handoff`（派工）這一版完全不做。
- **通道要靠 `node`**。沒有 `node` 就不會寄出任何東西，這是故意的失敗方式。
- **hook 逾時或異常結束**時，Claude Code 可能不會因此拒絕呼叫（實測：`exit 1` 與逾時都還是靠第一層擋住了壞指令）。所以第一層（權限規則 + 包裝程式的參數驗證）必須單獨成立，兩層都是必要的，不是互相替代。
- **送到 claude.ai 的內容（只有這些，由包裝程式輸出）**：
  - `status`：只有 Orca 是否執行中（依 `app.running` 與 `runtime.reachable` 判斷）。
  - `bot-list`：只有 Bot 的名稱與用途（`specialty`，過長截到 200 字並加「…」），沒有 id，`unreachable` 清單不列。
  - `worktree-ps`：只有工作區名稱（`displayName`）、專案名稱（`repo`），以及每個 agent 的種類（`agentType`）、狀態（`working`、`blocked`、`waiting`、`done`，其他一律為 unknown）和幾分鐘前活動（`updatedAt`）。Bot 的資料夾（`folder-workspace`）與封存的工作區不列。
  - 下列欄位會外洩內容，一律不輸出：`prompt`、`lastAssistantMessage`、`taskTitle`、`conversationName`、agent 的 `displayName`、`toolName`、`toolInput`、`activity.title`、`botLatestRequest`、`preview`、`comment`，另外路徑、branch、bot home、id、handle、終端機與 pid 也不輸出。
  - `worktree-ps` 的回應標明 `truncated` 為 true 時，輸出會有 `truncated: true` 與 `note` 欄位，說明清單不完整，不假裝是全部。
  - `check`：**原樣**輸出收到的信件內容。收回信就是它的功能，所以信件內容（可能含老闆或其他人寫的字）會送到 claude.ai。
- 工作區與終端機清單由外掛在本機用來找通道的終端機，不送出。
- 包裝程式只挑允許清單裡的欄位，未知欄位一律不輸出。解析失敗（壞 JSON、形狀不對、錯誤回應）會報錯，不退回原文；輸出超過 16 MB 也報錯，不截斷。
- 通道不讀檔，不讀其他外掛的資料。
- **Hook 需要 Git Bash**。hook 指令是 `node "<hook>" pre || exit 2`，在 Windows 上由 Claude Code 交給 Git Bash 執行（實測 `5.2.37(1)-release`）。沒有 Git Bash 時，這條指令的行為沒有測過，不能假設會正確拒絕。
- **bypassPermissions 的影響**：實測時 deny 與 hook 仍生效，但輸出看不出模式是否真的切換，所以結論只能說「沒有看到被繞過」。

## 已知限制

- **還沒實機測**：remote-control 路徑、真的寄信、真的 Orca 上的燈號與終端機行為。
- **查詢欄位名稱**已對照 Orca 1.4.322 的 `--json` 輸出核對（只核對名稱與型別）。Orca 之後改欄位名稱時，包裝程式會報錯，不會輸出原文。
- **Windows 的 shell**：權限實測用的是本機 Git Bash 的 Bash 工具；PowerShell 工具已明確拒絕。
- **老闆回信**：從通道寄出後，回信要用 `check --wait` 收，這個流程還沒實測。
- **閒置回收**：Orca 閒置 5 分鐘會停掉背景程式，但它開的終端機不會跟著關。船長室有狀態列項目，啟用期間背景程式一直在跑。
- **關掉 Orca**：通道跑在 Orca 的終端機裡，Orca 關了通道就斷了，重開後再按一次燈。
