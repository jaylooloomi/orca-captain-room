# Duet 通道 Duet Channel

一鍵在 Orca 的終端機裡啟動 `claude remote-control`，讓 Claude Duet 透過這個 Claude Code 讀 Orca 的資訊、跟老闆 Bot 溝通。不用自己開終端機、打指令。

> 初版（0.1.0），還沒在真的 Orca 上跑過。下面「已知限制」列了要實測的地方。

## 它做什麼

1. 你按狀態列的「Duet 未開」，或在命令面板選「Duet 通道：開啟」。
2. 外掛在你指定的工作區開一個終端機，執行：

   ```
   claude remote-control --name "Orca 老闆通道" --spawn same-dir --settings "<暫存資料夾>/orca-duet-channel/settings.json"
   ```

3. 第一次會問你兩三個問題（信任資料夾、開啟 Remote Control），外掛會跳通知並切到那個終端機，你回答 y 就好。
4. 終端機出現 claude.ai/code 的網址後，狀態列變「Duet 已連線」。之後 Duet 就能在這台電腦上開對話，讀 Orca、問老闆 Bot。

## 安裝

需要：Orca 1.4.259 以上，Claude Code v2.1.321 以上（`--settings` 參數要這版），而且用 claude.ai 帳號登入（API key 不能用 Remote Control）。

1. 建一個專用資料夾，例如 `C:\Users\User\orca-duet-channel`，把這裡的 `channel-folder/CLAUDE.md` 複製進去。它告訴通道裡的 Claude 能做什麼、怎麼找老闆 Bot。
2. 在 Orca 把這個資料夾加成工作區。
3. Orca 設定 → 外掛 → 從本機資料夾安裝，選 `plugins/duet-channel` 這個資料夾（不是 repo 根目錄，根目錄是船長室外掛）。
4. 在外掛設定填：
   - **工作區名稱**：第 2 步那個工作區在側欄顯示的名字。留空就用目前聚焦的工作區。
   - **老闆 Bot 名稱**：跟 `orca bot list` 顯示的一樣，預設 `00-老闆`。
5. 在 Claude Duet 的專案設定，把這個資料夾加到可以直接使用的資料夾。

## 權限

外掛本身要的 Orca 權限：讀工作區、開關和讀終端機、顯示通知、存自己的設定。它不連網路，也不碰 Bot 資料。

通道裡的 Claude Code 權限，預設是「只讀＋老闆 Bot」（`boss-only`）。外掛把下面的設定寫到暫存資料夾，再用 `--settings` 交給 Claude Code：

- 模式是 `dontAsk`，自動模式關掉：沒列在允許清單的工具一律拒絕，不會卡在等人按允許。
- 允許：讀檔、搜尋、`~/.orca/bots/` 底下的檔案、`orca bot list / chats / asks / item list / item show`、`orca worktree ps`、`orca status`、寄給老闆 Bot 的 `orca orchestration send`、`orca orchestration check`。
- 拒絕：改檔、寫檔、上網。

注意：能寄 `--type handoff` 給老闆 Bot，就代表 Duet 能透過它派工，所以這不是嚴格唯讀。老闆 Bot 收到後做什麼，照它自己的設定。

想拿掉限制，把外掛設定的「權限」改成 `claude-default`，就照這台電腦 Claude Code 自己的設定跑。

## 已知限制

- **還沒實測**：Orca 的外掛文件和原始碼支援這些呼叫，但整條流程還沒在真的 Orca 上跑過。
- **Windows 的 shell**：Claude Code 在 Windows 若用 PowerShell 工具而不是 Bash 工具，`Bash(...)` 的允許規則比對不到，`orca` 指令會被拒絕。遇到再加對應規則。
- **老闆回信送不送得到**：`orca orchestration send --type question` 的回信，從一般終端機寄出時能不能用 `orca orchestration check --wait` 收到，文件沒寫清楚，要實測。
- **規則比對**：寄信規則是前綴比對，指令要寫成 `orca orchestration send --to bot:00-老闆 ...`，加引號或用完整路徑都會被拒絕。CLAUDE.md 有提醒。
- **閒置回收**：Orca 閒置 5 分鐘會停掉外掛的背景程式，但它開的終端機不會跟著關，只有停用或移除外掛才會。而且這個外掛有狀態列項目，啟用期間背景程式會一直跑。
- **關掉 Orca**：通道跑在 Orca 的終端機裡，Orca 關了通道就斷了。重開後再按一次開啟。
