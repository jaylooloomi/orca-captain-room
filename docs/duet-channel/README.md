# Duet 通道 Duet Channel

船長室固定列第一位大副頭像右下角有一個 Claude 小徽章，像通知圓點。按頭像照舊開大副，按徽章就在 Orca 的終端機裡啟動 `claude remote-control`。Claude Duet 會透過這個 Claude Code 讀 Orca 的資訊、跟老闆 Bot 溝通。方向是 Duet 找老闆，不是老闆主動連 Duet。

> 初版，還沒在真的 Orca 上跑過。下面「已知限制」列了要實測的地方。

## 徽章顏色

徽章的可點範圍比看到的圓點大一圈（26px），蓋住頭像右下角。

| 顏色 | 意思 | 按一下 |
|---|---|---|
| 灰 | 沒開 | 開通道 |
| 主色 | 啟動中 | 切到終端機 |
| 綠 | 已連線（終端出現 claude.ai/code 網址） | 切到終端機 |
| 黃 | 終端在等你回答（信任資料夾、開啟 Remote Control），會輕微閃動 | 切到終端機，並跳通知說要回答什麼 |
| 紅 | 找不到 claude，或 Claude Code 太舊 | 再試一次 |

命令面板也有「船長室：開啟 Duet 通道」和「船長室：關閉 Duet 通道」。

## 終端機跑的指令

```
claude remote-control --name "Orca Boss Channel" --spawn same-dir --settings "<暫存資料夾>/orca-captain-room-duet/settings.json"
```

## 第一次啟動要回答的兩題

Claude Code 官方文件寫明，兩題都只在第一次問，回答 y 之後會記住：

- `Trust <資料夾>? [y/N]`：每個資料夾問一次。專用資料夾不能是使用者家目錄，家目錄的信任永遠不會存。
- `Enable Remote Control? (y/n)`：Remote Control 的一次性確認。

所以要夜間無人使用，先在白天按一次徽章、兩題都回 y。之後再開通道不會再問。也可以事先在那個資料夾開終端執行一次 `claude`，接受信任對話框。指令已帶 `--spawn same-dir`，照文件推測不會再問 spawn 模式，這點還沒實測。


需要：Claude Code v2.1.321 以上（`--settings` 要這版），用 claude.ai 帳號登入（API key 不能用 Remote Control）。

1. 建一個專用資料夾，例如 `C:\Users\User\orca-duet-channel`，把這裡的 [CLAUDE.md](CLAUDE.md) 複製進去。它告訴通道裡的 Claude 能做什麼、怎麼找老闆 Bot。
2. 在 Orca 把這個資料夾加成工作區。
3. 更新船長室外掛後，Orca 會因為權限變多要你重新同意。
4. 在船長室的外掛設定，把「Duet 工作區」填成第 2 步那個工作區在側欄的名字。「老闆 Bot」留空就用固定列第一位大副。
5. 在 Claude Duet 的專案設定，把這個資料夾加到可以直接使用的資料夾。

## 權限

船長室為了通道多要四種 Orca 權限：開關終端機（terminal:send）、讀終端機輸出（terminal:read）、讀自己的設定（settings:own）、顯示通知（notifications:show）。船長室本身仍然不連網路，連網的是 Claude Code。

通道裡的 Claude Code 預設是「只讀＋老闆 Bot」（`boss-only`）。船長室把設定寫到暫存資料夾，再用 `--settings` 交給 Claude Code：

- 模式是 `dontAsk`，自動模式關掉：沒列在允許清單的工具一律拒絕，不會卡在等人按允許。
- 允許：讀檔、搜尋、`~/.orca/bots/` 底下的檔案、`orca bot list / chats / asks / item list / item show`、`orca worktree ps`、`orca status`、寄給老闆 Bot 的 `orca orchestration send`、`orca orchestration check`。
- 拒絕：改檔、寫檔、上網。

能寄 `--type handoff` 給老闆 Bot，代表 Duet 能透過它派工，所以這不是嚴格唯讀。想拿掉限制，把「Duet 通道權限」改成 `claude-default`。

## 已知限制

- **還沒實測**：Orca 外掛文件和原始碼支援這些呼叫，但整條流程還沒在真的 Orca 上跑過。
- **Windows 的 shell**：Claude Code 在 Windows 若用 PowerShell 工具而不是 Bash 工具，`Bash(...)` 規則比對不到，`orca` 指令會被拒絕。
- **老闆回信**：從一般終端機用 `--type question` 寄出後，回信能不能用 `orca orchestration check --wait` 收到，文件沒寫清楚。
- **規則比對**：寄信規則是前綴比對，要寫成 `orca orchestration send --to bot:<老闆> ...`，加引號或用完整路徑會被拒絕。
- **「來自 Duet」標籤還沒做**：信箱分不出哪些工作是通道寄的，要等確認 Orca 記錄寄件者的方式。
- **閒置回收**：Orca 閒置 5 分鐘會停掉背景程式，但它開的終端機不會跟著關。船長室有狀態列項目，啟用期間背景程式一直在跑。
- **關掉 Orca**：通道跑在 Orca 的終端機裡，Orca 關了通道就斷了，重開後再按一次徽章。
- **夜間斷線**：網路斷超過約 10 分鐘，`claude remote-control` 會自己結束，要再按一次徽章才會重開。
