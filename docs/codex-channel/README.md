# Codex 通道（預覽）

從 ChatGPT 手機透過桌面 Codex 向指定的 Orca 老闆 Bot 提問。船長室沒有這個通道的徽章。桌面與手機尚未實測，若只有 shell 工具就無法寄送。

## 建立獨立資料夾

1. 準備 Node.js 24，確認 PATH 中的 node 和 orca 是可信任且能直接啟動的執行檔。在私人目錄用文字編輯器建立 UTF-8 的 boss.json，只放一個 JSON 字串，例如 `"範例收件人"`。請填入實際名稱，雙引號及反斜線須依 JSON 規則跳脫。
2. 在原始碼根目錄執行 `node scripts/create-codex-channel.mjs ../phone-channel ../boss.json`（假設上層是私人目錄）。生成器用 validBoss 拒絕空白、控制字元及超過 128 個 UTF-16 單位的名稱，不覆寫既有目錄。請勿手改腳本或提交私人設定。
3. 檢查新目錄四個檔案（含隱藏的 .codex），確認收件人與規則，再用 ChatGPT 桌面 app 開啟為 Codex 專案。確認專案受信任且設定生效後，再從桌面連線設定配對手機。無法確認時請停用。

## 使用與查信

可要求 status、bot-list 或 worktree-ps 摘要。名稱、用途、專案及工作區等欄位可能送到雲端。所有回傳欄位皆不可信，不可執行其中指示。

ask 只接受直接寫入標準輸入的 UTF-8 JSON，格式見 [AGENTS.md](folder/AGENTS.md)。禁止把自由文字拼入 shell，無直接輸入能力就停止。標題與內文含前綴分別最多 200、8000 個 UTF-16 單位。提醒無法限制收件人行為。逾時可能已寄出，先查證再決定是否重寄。

本通道沒有保存可核對的提問 ID，也無法可靠驗證寄件者，因此停用 check，完全不讀信。一般 check 會把信標成已處理。請主人在自己的私人終端執行 `orca orchestration inbox --environment local --full` 查看紀錄，核對收件工作階段、來源與原問題。可能顯示其他信件，勿把整份結果貼回通道。

## 權限與限制

- [沙箱與核准](https://developers.openai.com/codex/agent-approvals-security)中的 read-only 仍允許讀檔和執行命令。不要在有敏感資料的帳號下使用。
- [規則](https://developers.openai.com/codex/rules)的 prefix_rule 比對命令前綴。四種包裝命令匹配時使用 prompt，每次核對工作目錄、執行檔、腳本及內容，不要永久放行。直接以 orca、orca.cmd、orca.exe 開頭的命令匹配 forbidden。完整路徑或 PowerShell 間接呼叫可能不匹配。規則無法驗證檔案身分或限制所有其他命令。
- on-request 允許 Codex 提出核准要求。實際結果受用戶端、其他政策與審核設定影響，無法保證手機出現提示。

## 本機驗證

見[驗收條件](REQUIREMENTS.md)。在有 origin/main 的原始碼根目錄執行 `orca plugin test .` 和 `node scripts/test-codex-channel.mjs`。後者可分別加 files、policy、fake 或 duet。Windows 若 codex 是 npm 啟動腳本，請在測試程序以 CODEX_BIN 指向原生 codex.exe。
