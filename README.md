# exile-price

讓 Claude 查 Path of Exile 2 市集價格和遊戲資料的本機 MCP 伺服器（stdio）。在使用者的電腦上執行，不用登入。

**給人看的**：把這個 repo 的網址貼給 Claude Code，說「照 README 幫我裝」。沒有 Claude Code 的話，自己照下面的步驟做也可以。

**給 AI 看的**：以下是安裝規格。照順序做，每一步符合「成功」才做下一步，失敗就查[錯誤處理](#錯誤處理)。

## 規則

- 安裝軟體、修改 Claude 設定前，先告訴使用者並取得同意。
- 不要跟使用者要帳號、密碼或 `POESESSID`，安裝用不到。
- 不要修改 `src/limiter.js` 的限速，會害使用者的網路被官方鎖住。
- 不需要開 port、設定路由器或安裝 cloudflared。

## 1. 檢查環境

```
node --version
```

- 成功：`v20` 或更新。
- 沒有或太舊：安裝 [Node.js](https://nodejs.org/) LTS，然後重開終端機。
- 還需要 Claude 桌面版或 Claude Code，至少一個。

## 2. 下載和安裝

選一個之後不會搬動的資料夾，不要放在暫存資料夾：

```
git clone https://github.com/Ting-Kai/exile-price.git
cd exile-price
npm install
npm run check
```

沒有 git 就下載 <https://github.com/Ting-Kai/exile-price/archive/refs/heads/main.zip>，解壓縮後從 `npm install` 開始。

- 成功：`npm run check` 印出三個 `✔`，結束代碼是 0。
- 它最後會印出**已經填好絕對路徑**的 Claude 設定，下一步直接用那份，不要自己拼路徑。

## 3. 加進 Claude

使用者用哪一個就設定哪一個，兩個都用就都設定。

**Claude Code**：執行 `npm run check` 印出的那一行，格式是：

```
claude mcp add --scope user exile-price -- node "<絕對路徑>/index.js"
```

- 成功：`claude mcp list` 的 `exile-price` 顯示已連線。

**Claude 桌面版**：編輯 `claude_desktop_config.json`。位置以 Claude 的 設定 → Developer → Edit Config 打開的為準，常見位置：

- Windows：`%APPDATA%\Claude\claude_desktop_config.json`
- macOS：`~/Library/Application Support/Claude/claude_desktop_config.json`

加入後要像這樣：

```json
{
  "mcpServers": {
    "exile-price": { "command": "node", "args": ["<絕對路徑>/index.js"] }
  }
}
```

- 先備份原檔。已經有其他設定時，只在 `mcpServers` 裡加 `exile-price`，其他內容都要保留。
- Windows 路徑的 `\` 在 JSON 裡要寫成 `\\`。
- 成功：檔案是有效的 JSON。

## 4. 確認能用

請使用者完全結束 Claude（桌面版包括右下角或選單列的圖示）再重開，然後開新對話問：

> PoE2 現在 1 神聖石換多少混沌石？

- 成功：Claude 呼叫 `currency_rates` 並回答匯率。第一次會問要不要允許使用工具。

## 共用查價額度（選用）

官方按網路限制查價次數，一個人大約 5 分鐘能查 10 次。幾個朋友可以把電腦接到同一台主機（pool），由主機把查價和監看分給有額度的電腦。自己直接問 Claude 查價，仍然只用自己的額度。不加入也能正常查價，安裝時跳過這段。

- 需要一台 pool 主機負責分配，**這個 repo 只包含加入的功能，不包含主機**。
- 朋友已經有主機：跟他拿網址，照 [docs/pool.md](docs/pool.md) 加入。
- 想自己架主機：照同一份文件的協定寫，不限語言，也不一定要有 Discord bot。

## 錯誤處理

| 狀況 | 處理 |
|---|---|
| 找不到 `node` 或 `npm` | 安裝 Node.js 後重開終端機和 Claude |
| PowerShell 不允許執行 `npm.ps1` | 改用 `npm.cmd install`、`npm.cmd run check` |
| `還沒安裝相依套件` | 在專案資料夾執行 `npm install` |
| `npm run check` 出現 `✘` | 看後面的訊息。連不到網路就檢查網路和防火牆；官方限制查詢就等它說的時間，**不要一直重試** |
| Claude 裡沒有工具 | 確認設定檔是有效的 JSON、路徑正確，並且完全結束再重開 Claude |
| 找不到 `claude` 指令 | 只裝桌面版時很常見。改編輯家目錄的 `.claude.json`，先備份，在最外層的 `mcpServers` 加入跟桌面版一樣的 `exile-price` 設定，其他內容都要保留 |
| 桌面版找不到 `node` | 把 `command` 的 `node` 換成完整路徑。Windows 用 `where.exe node` 查，macOS 和 Linux 用 `which node` |
| 資料夾搬過位置 | 重跑 `npm run check`，用新的路徑重做第 3 步 |
| `查價額度用完了` | 正常的保護，等訊息說的秒數 |

## 更新和移除

- 更新：在專案資料夾執行 `git pull` 和 `npm install`，重開 Claude。用 ZIP 裝的就重新下載，蓋掉原本的資料夾，再執行 `npm install`。
- 移除：Claude Code 執行 `claude mcp remove --scope user exile-price`；桌面版刪掉設定檔裡的 `exile-price`。最後刪掉專案資料夾和家目錄的 `.exile-price`。

## 其他文件

安裝用不到，需要時再看：

- [在 claude.ai 網頁版和手機用](docs/connector.md)
- [工具參數、限速、隱私、開發](docs/reference.md)
- [共用查價額度：加入和串接](docs/pool.md)

非官方工具，與 Grinding Gear Games 和 poe.ninja 無關。
