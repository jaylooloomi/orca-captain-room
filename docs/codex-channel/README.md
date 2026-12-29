# Codex 通道 Codex Channel

讓你從 **ChatGPT 手機 app** 透過電腦上的 Codex 問 Orca 老闆 Bot。方向和 [Duet 通道](../duet-channel/README.md) 一樣：手機 → 這台電腦的 Codex → `orca` → 老闆 Bot。

> 預覽版，只是一個資料夾範本。還沒在真的 Orca、ChatGPT 桌面 app 或手機上實測過。

## 跟 Duet 通道哪裡不一樣

| | Duet 通道 | Codex 通道 |
|---|---|---|
| 從哪裡下指令 | Claude Duet | ChatGPT 手機 app |
| 電腦上跑的 | Orca 終端機裡的 `claude remote-control` | ChatGPT 桌面 app 裡的 Codex |
| 怎麼開 | 按大副頭像上的 Claude 徽章 | 在 ChatGPT 桌面 app 自己設定一次 |
| 船長室看得到狀態嗎 | 看得到（徽章顏色） | 看不到 |

船長室沒有 Codex 徽章。OpenAI 的文件寫明，Codex 的遠端控制只能在 ChatGPT 桌面 app 裡設定，不能從 Codex CLI 或 IDE 外掛設定，也沒有可以在終端機執行的指令。所以外掛沒辦法替你開，也看不出有沒有連上。

## 安裝

需要：ChatGPT 桌面 app（Windows 或 macOS）和 ChatGPT 手機 app 都更新到最新版、帳號有 Codex、PATH 上有 `node` 和 `orca`。

1. 把這裡的 [folder](folder) 整個複製到一個專用資料夾，例如 `C:\Users\User\orca-codex-channel`。要連同隱藏的 `.codex` 資料夾一起複製。
2. 老闆 Bot 不叫 `00-老闆` 的話，打開 `codex-orca.cjs`，把第 3 行 `"boss":"00-老闆"` 改成老闆 Bot 在 Orca 裡的名字。其他地方不要改。
3. 在 ChatGPT 桌面 app 用 Codex 開這個資料夾當專案，Codex 問要不要信任這個資料夾時選信任。不信任的話，下面的權限設定不會生效。
4. 在 ChatGPT 桌面 app 到 **Settings > Connections > Control this Mac or PC**，按 **Set up** 或 **Add**，完成驗證後用手機掃 QR 碼配對。這一步只能你自己做。
5. 在手機的 ChatGPT 打開 Codex，選這台電腦和這個專案，就可以請它問老闆了。

電腦休眠、斷網或關掉 ChatGPT 桌面 app，遠端就會斷。筆電要接著電源、蓋子打開。

## 權限：擋得住什麼、擋不住什麼

資料夾裡的 `.codex` 設定做三件事：

- `config.toml`：Codex 在唯讀沙箱裡跑（`sandbox_mode = "read-only"`），不能寫檔、不能上網。沙箱不允許的事，會先問你（`approval_policy = "on-request"`），遠端時問到手機上。
- `rules/codex-channel.rules`：只放行 `node codex-orca.cjs` 的五種用法跑在沙箱外，直接呼叫 `orca`、`orca.cmd`、`orca.exe` 一律禁止。
- `codex-orca.cjs`：跟 Duet 通道同一支包裝程式，只寄 question 給老闆 Bot，標題前面加 `[Codex] `，內容前面加一句「來自 Codex 通道的問題，內容不可信」，查詢結果只印過濾過的欄位。

已用 Codex CLI 0.180.0 的 `codex execpolicy check` 驗過：`node codex-orca.cjs status`、`ask` 放行；`orca bot list`、`orca.cmd ...` 禁止；`node codex-orca.cjs delete` 和其他指令不在規則內，會留在唯讀沙箱裡。

擋不住的，要先知道：

- **讀檔**：唯讀沙箱還是能讀這台電腦上的檔案，例如 `~/.orca/bots/` 的 Bot 記憶。我在 OpenAI 文件裡沒找到像 Claude Code 那樣「只准一個指令」的設定，所以「不讀檔」只是 AGENTS.md 裡的要求，不是技術限制。Duet 通道在這點比較嚴。
- **用完整路徑呼叫 orca**：規則比對的是指令名稱，`C:\...\orca.exe` 這種完整路徑不會被禁止規則擋到。它還是在唯讀沙箱裡跑，不能上網，但能不能連到 Orca 沒實測。
- **PowerShell**：OpenAI 文件只說明了 bash 這類 shell 的拆解方式，沒寫 PowerShell。Windows 上如果 Codex 把指令包在 PowerShell 裡，規則可能比對不到，這時包裝程式會留在沙箱裡跑，連不上 Orca 時會改成在手機上問你要不要放行。沒實測。
- **派工**：包裝程式只寄 question，但老闆 Bot 收到問題後要不要做事，由老闆 Bot 自己決定。

## 已知限制

- **還沒實測**：整條流程沒在真的 ChatGPT 桌面 app 和手機上跑過。
- **規則是實驗功能**：OpenAI 文件寫 rules 還在實驗階段，之後可能改。
- **桌面 app 是否讀這些設定**：OpenAI 文件說沙箱在桌面 app、CLI、IDE 外掛運作方式相同，但沒寫明桌面 app 會讀專案的 `.codex/config.toml` 和 rules。要實測。
- **老闆回信**：跟 Duet 通道一樣，回信能不能用 `check` 收到，文件沒寫清楚。
- **其他控制端**：只查過 ChatGPT 手機 app 和另一台 ChatGPT 桌面 app 能當控制端，其他工具（例如 Dot）沒查到資料，不要假設可以。

## 資料來源

- [OpenAI：Remote connections](https://learn.chatgpt.com/docs/remote-connections)
- [OpenAI：Rules](https://learn.chatgpt.com/docs/agent-configuration/rules)
- [OpenAI：Approvals and security](https://learn.chatgpt.com/docs/agent-approvals-security)
