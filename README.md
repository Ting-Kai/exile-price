# exile-price

讓 Claude 幫你查 **Path of Exile 2** 的市集價格。在你自己的電腦上執行，用你自己的網路查，不用登入、不用 API key。

你可以直接這樣問：

- 「這個戒指值多少？」然後貼上遊戲裡 Ctrl+C 的文字
- 「幫我找生命 100 以上、火抗 30 以上的腰帶，最便宜的 5 件」
- 「這個連結現在最低多少？」加上官方市集的網址
- 「Headhunter 現在行情？」「1 神聖石換多少混沌石？」
- 「戒指有哪些後綴？火抗最高多少，物品等級要多少？」「這件還有空的前綴嗎？」
- 「骷髏縱火者 20 級要多少精魂？」「獄火師有哪些昇華天賦？」
- 「幫我監看這種戒指，便宜就通知我」（要先[加入 pool](#加入-pool大家一起查選用)）
- 「看一下 `PlayerName#1234` 的角色 `MyWitch`，哪一件裝備最該換？」

> 非官方工具，與 Grinding Gear Games 和 poe.ninja 無關。官方沒有公開支援的 PoE2 市集 API，這裡用的是市集網站自己的介面，官方改版時可能會失效。

## 安裝

需要：

- [Node.js](https://nodejs.org/) 20 以上（安裝檔選 LTS）
- Claude 桌面版或 Claude Code。想在 claude.ai 網頁版或手機用，要另外[開連接器](#在網頁版和手機用連接器選用)

### 1. 下載並安裝

用 git 下載，或在 GitHub 按 Code → Download ZIP 後解壓縮。放在一個之後不會搬動的資料夾，在那個資料夾開終端機執行（用 ZIP 的話跳過前兩行）：

```
git clone https://github.com/Ting-Kai/exile-price.git
cd exile-price
npm install
npm run check
```

`npm run check` 會確認連得到官方市集和 poe.ninja，最後**印出已經填好路徑的設定**。看到三個 ✔ 就可以往下。

### 2. 加進 Claude（選一種）

**Claude Code**：執行 `npm run check` 印出的那行，長這樣：

```
claude mcp add --scope user exile-price -- node "<資料夾>/index.js"
```

**Claude 桌面版**：設定 → Developer → Edit Config，把印出的內容放進 `claude_desktop_config.json`：

```json
{
  "mcpServers": {
    "exile-price": { "command": "node", "args": ["<資料夾>/index.js"] }
  }
}
```

設定檔裡已經有 `mcpServers` 的話，只要把 `"exile-price": { … }` 加進去，不要整個蓋掉。存檔後**完全結束** Claude（包括右下角的圖示）再重開。

**擴充功能檔**：執行 `npm run pack` 會產生 `dist/exile-price-<版本>.mcpb`，用 Claude 桌面版打開就能安裝。這個檔案也可以傳給不想碰終端機的朋友。

### 3. 試一下

開新對話，問「PoE2 現在 1 神聖石換多少混沌石？」。Claude 第一次使用會問你要不要允許，按允許就好。

### 在網頁版和手機用：連接器（選用）

只在自己電腦用 Claude 桌面版或 Claude Code 的話，**不需要這段**，上面設定好就能查價。

claude.ai 網頁版和手機連不到你的電腦，所以要開一個對外的網址，也就是連接器。查價還是由你的電腦執行，**電腦和這個程式要開著才能用**。

**最快的方式：Cloudflare 臨時網址**（不用帳號和網域）

1. 安裝 [cloudflared](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/downloads/)。Windows 可以執行 `winget install --id Cloudflare.cloudflared`，裝完重開終端機。
2. 在專案資料夾執行，不要關掉視窗：

```
node index.js --connector --tunnel
```

3. 等幾秒，視窗會印出你的連接器網址，像這樣：

```
https://<一串英文>.trycloudflare.com/<一長串金鑰>/mcp
```

4. 從 `https` 到 `/mcp` 整行複製，用電腦打開 claude.ai → 自訂（Customize）→ 連接器（Connectors）→ + Add → 新增自訂連接器（Add custom connector），貼上網址。有問登入方式的話，選不需要登入。
5. 開新對話就能查價，手機上的 Claude 也會有。

臨時網址**每次重新執行都會變**，要到 claude.ai 換成新的。Cloudflare 也說明這種網址只適合測試，不保證穩定。

**固定網址**：你有自己的網域和通道（例如 Cloudflare Tunnel、Tailscale Funnel）時，把它轉到 `http://127.0.0.1:8765`，再執行：

```
node index.js --connector --public https://poe.example.com
```

`--public` 只用來印出正確的網址，通道要自己先設定好。連接埠可以用 `--port` 換。

- **網址等於鑰匙。** 拿到的人都能用你的電腦和額度查價；有加入 pool 的話，也能看到、修改你的監看。不要公開，也不要貼在對話或 issue 裡。
- 外流了就加上 `--new-key` 重新執行，舊網址立刻失效。
- 公司或組織的 Claude 帳號，可能要管理員才能新增連接器。

### 加入 pool：大家一起查（選用）

只查價可以跳過，不加入就完全不會幫別人查，也不會連到 pool。

pool 是一台主機（通常附一個 Discord bot），把好幾個人的電腦接起來，查價額度大家一起用。監看清單、排程和通知都在主機上，你的電腦只負責查市集。加入後會多出監看工具，可以跟 Claude 說「幫我監看…，便宜就通知我」。

1. 跟 pool 的主人拿加入指令（有 bot 的話，在 Discord 打 `/pool` → 加入我的電腦）。
2. 在專案資料夾執行一次：

```
node index.js --pool "<pool 給你的網址>"
```

3. 等 pool 主人核准，重開 Claude。

之後 Claude 或連接器開著時，就會自動幫忙查。想讓電腦一直幫忙，就執行 `npm run pool`，不要關掉視窗。

- **預設額度全部一起用。** 要設出借上限、暫停，或讓自己的監看優先，到 pool 的 Discord 設定，馬上生效。
- 不管怎麼設，你的電腦都守同一個[速度限制](#查價速度限制)。被官方鎖住時會停下來等，不會把手上的工作轉給別台。
- 你用瀏覽器逛官方市集也算同一份額度，常常被擋的話就設上限或先暫停。
- 你會看到別人的查詢條件，pool 主人和其他節點也會看到你的。只加入信得過的 pool。
- 主機只能叫你的電腦做兩件事：在官方市集搜尋、取物品資料，不能叫它連別的網站或執行程式。
- 跟 pool 裡另一台電腦在同一個網路的話，額度是同一份，所以不會用到。
- 網址等於鑰匙，**不要給別人**，也不要貼在對話或 issue 裡。
- 退出：`node index.js --pool off`。

### 更新和移除

- 更新：重新下載（或 `git pull`），再執行一次 `npm install`，重開 Claude。
- 移除：Claude Code 執行 `claude mcp remove --scope user exile-price`；桌面版刪掉設定檔裡那一段。最後刪掉專案資料夾和家目錄的 `.exile-price`。

## 工具規格

Claude 會自己選要用哪一個。

| 工具 | 做什麼 | 主要參數 | 花官方查價額度 |
|---|---|---|---|
| `search_items` | 查市集上符合條件的物品 | `trade_url` 或 `query_json`，選填 `league`、`limit`（1～20，預設 10）、`offset`、`fresh` | 會：搜尋 1 次＋每 10 件 1 次 |
| `unique_prices` | 傳奇裝備行情 | `name`（英文名，可只打一部分） | 不會（poe.ninja） |
| `currency_rates` | 神聖石、崇高石、混沌石匯率 | 選填 `league` | 不會（poe.ninja） |
| `get_character` | 角色的裝備、珠寶、寶石 | `account`、`character`、選填 `league` | 通常不會；poe.ninja 沒有資料時會改問官方 |
| `item_mods` | 某種裝備有哪些前綴、後綴、褻瀆、汙染詞綴，每一階的數值和物品等級；或查某條詞綴會出現在哪些裝備 | `item`、`stat`，選填 `kind`、`ilvl` | 不會（遊戲資料） |
| `read_item` | 解析遊戲裡 Ctrl+C 的物品文字：前綴還是後綴、第幾階、剩幾個空位 | `text` | 不會（遊戲資料） |
| `gem_info` | 技能、精魂、輔助寶石的說明和每一級數值 | `name`，選填 `level` | 不會（遊戲資料） |
| `passive_info` | 天賦和昇華的效果 | `name`、`stat` 或 `ascendancy` | 不會（遊戲資料） |
| `game_term` | 遊戲名詞和機制的說明 | `term` | 不會（遊戲資料） |
| `find_stats` | 用中文或英文找詞綴 id | `text`，選填 `type`、`limit` | 不會（詞綴表一天抓一次） |
| `list_filters` | 市集有哪些篩選欄位 | 選填 `group` | 不會（一天抓一次） |
| `list_leagues` | 目前的聯盟 | 無 | 不會（6 小時抓一次） |

**遊戲資料**來自 [RePoE](https://repoe-fork.github.io/poe2/)（直接從遊戲檔匯出，有繁體中文，MIT 授權）。程式裡沒有包資料，查的時候才從網站抓，並在電腦上留一份暫存；網站換版就自動換新，不用手動更新。每次回答都附上 `game_version`，遊戲剛改版時要等網站更新。

- 詞綴出現的**機率查不到**：遊戲檔裡沒有，官方也沒公開。
- `read_item` 遇到不只一種拆法時會列出可能的組合，不會硬猜。用 Ctrl+Alt+C 複製會標出前綴後綴，最準。
- 工具會要求 Claude 先查再回答、查不到就說查不到，但 Claude 仍然可能說錯，重要的數字請看它查到的原始內容。

下面四個要先[加入 pool](#加入-pool大家一起查選用) 才會出現：

| 工具 | 做什麼 | 主要參數 |
|---|---|---|
| `set_watch` | 新增或修改監看 | `name`、`trade_url` 或 `query_json`，選填 `where`（`default` 頻道／`dm` 私訊）、`drop_ratio`（預設 0.6 = 比行情便宜 40% 以上才通知）、`rare_total`、`max_price_div`、`enabled` |
| `list_watches` | 我的監看和最近通知 | 選填 `recent` |
| `run_watch` | 立刻查一次 | `name` |
| `remove_watch` | 刪除監看 | `name` |

### `search_items` 的條件

`trade_url`：在官方市集設好條件，把網址整個貼上。會自動改成只看直購。

`query_json`：官方 trade2 的搜尋格式。例如生命 100 以上、火抗 30 以上的腰帶：

```json
{
  "query": {
    "status": { "option": "securable" },
    "filters": { "type_filters": { "filters": { "category": { "option": "accessory.belt" } } } },
    "stats": [{ "type": "and", "filters": [
      { "id": "pseudo.pseudo_total_life", "value": { "min": 100 } },
      { "id": "pseudo.pseudo_total_fire_resistance", "value": { "min": 30 } }
    ] }]
  },
  "sort": { "price": "asc" }
}
```

`status`：`securable` 只看直購（建議）、`available` 直購＋線上面交、`online` 線上面交、`any` 全部。

### `search_items` 的結果

| 欄位 | 內容 |
|---|---|
| `total`、`shown`、`has_more` | 符合的總數、這次回傳幾件、後面還有沒有（用 `offset` 翻頁，最多前 100 件） |
| `items[].price` | 賣家的標價，例如 `35 divine` |
| `items[].price_div`、`price_ex` | 用 poe.ninja 匯率換算成神聖石、崇高石；換算不了是 `null` |
| `items[].stats`、`totals` | 武器和防具數值；生命、抗性、能量護盾合計 |
| `items[].exact_filter` | 只搜得到這一件的條件和網址 |
| `cached`、`stale` | 用了 5 分鐘內的快取；官方鎖住時改用一小時內的舊結果 |
| `budget` | 目前用掉的額度，以及下一次查價要等幾秒 |
| `trade_url` | 在官方市集看同一組結果 |

價格是賣家的**標價**，不是成交價。

## 查價速度限制

官方按 IP 計算用量，查太快會鎖住你家的網路約 10 分鐘，連瀏覽器開官方市集都不能查。所以程式會自動排隊，**最多每 60 秒 9 個、每 5 分鐘 20 個請求**，大約 1 分鐘查 4 次、5 分鐘查 10 次。

- 要等超過 25 秒時不會乾等，會直接告訴你幾秒後再試。
- 同一台電腦上開很多個 Claude 視窗，額度會合併計算。
- 你用瀏覽器查市集、家裡其他電腦查價，也會用掉同一個 IP 的額度。
- **不要調高 `src/limiter.js` 的數字**，調高很容易被鎖。

## 隱私與安全

- 只會連到 `www.pathofexile.com`、`pathofexile.tw`、`poe.ninja`、`repoe-fork.github.io`；有加入 pool 的話，再加上 pool 主機。沒有遙測。
- 預設不會讓外面連進來。只有自己執行 `--connector` 時才會開一個只有本機連得到的連接埠，加上 `--tunnel` 才會經過 Cloudflare 對外。網址裡有隨機金鑰，不對的一律回 404。
- 只在家目錄的 `.exile-price` 寫入快取、用量紀錄、連接器金鑰（`connector.json`）和 pool 網址（`pool.json`）。想換位置，設環境變數 `EXILE_PRICE_DATA`。
- 查價工具都是唯讀，監看工具只會改你自己在 pool 上的監看。不會買東西，也不會傳訊息給賣家。
- **不需要登入。** 只有讀取沒公開的角色時才可能用到 `POESESSID`，可以在 Claude 的 MCP 設定用 `env` 給。它等於你的 PoE 帳號登入，不要貼在對話、截圖或 issue 裡，也不要 commit。程式只會把它送到 `www.pathofexile.com`，不會寫進檔案或 log。

## 常見問題

| 狀況 | 怎麼辦 |
|---|---|
| Claude 裡看不到工具 | 先跑 `npm run check`。通過的話，確認設定檔路徑正確，並且有完全結束再重開 Claude |
| `node` 不是可辨識的指令 | 還沒裝 Node.js，或裝完沒有重開終端機和 Claude |
| 「還沒安裝相依套件」 | 在專案資料夾執行 `npm install` |
| 「查價額度用完了，請約 X 秒後再試」 | 等一下就好，這是在防止被官方鎖 |
| 「官方市集暫時限制查詢」 | 已經被官方鎖了，時間到會自動恢復，期間傳奇行情和匯率還能查 |
| `Query is too complex` | 條件太多，少放幾條詞綴 |
| 連接器突然不能用 | 確認電腦和 `--connector` 的視窗開著。用 `--tunnel` 的話，重開後網址會變，要到 claude.ai 換新的 |
| Claude 說沒有監看功能 | 要先加入 pool，然後重開 Claude |
| 「pool 不認得這個網址」 | 網址換過、被移除，或你已經退出那個 Discord 伺服器，重新拿一次指令 |
| 監看都沒有通知 | 要先累積 3 輪行情，而且價格要低於行情 40% 以上才通知 |
| 讀不到角色 | 確認角色是公開的，並且在 poe.ninja 找得到 |
| 搬了資料夾之後不能用 | 重跑 `npm run check`，用新的路徑重新設定 |

## 開發

```
npm test
```

測試用假的市集，不會連外網，也不會用到真的額度。

| 檔案 | 內容 |
|---|---|
| `index.js` | MCP 入口（stdio）和其他指令 |
| `src/connector.js` | 連接器模式（HTTP）、Cloudflare 通道 |
| `src/tools.js` | 工具的定義 |
| `src/gamedata.js` | 遊戲資料：詞綴、物品解析、寶石、天賦、名詞 |
| `src/pool.js` | pool 節點、監看工具（選用） |
| `src/search.js` | 搜尋、取物品、快取 |
| `src/limiter.js` | 限速，所有對外請求的唯一出口 |
| `src/data.js` | 詞綴、物品、聯盟、匯率 |
| `src/query.js`、`src/links.js` | 組條件、讀物品文字、解析市集網址 |
| `src/items.js`、`src/character.js` | 整理物品和角色資料 |

### pool 的協定

想自己架 pool 主機的話，給每個人一個結尾是 `/pool` 的 HTTPS 網址，裡面要有猜不到的金鑰。節點只會主動 `POST` JSON 過來，都帶 `v: 1`（協定版本）和 `app`（程式版本）：

| `type` | 節點送出 | 主機回應 |
|---|---|---|
| `hello` | 第一次設定 | `{ name, message }` |
| `poll` | `left`（還能送幾個請求）、`wait`、`wait_bg`（手動、背景要等幾毫秒）、`locked_until` | 有工作或約 25 秒後回 `{ state, message, share, jobs }`。`state` 不是 `ok` 就不派工作；`share` 是出借上限 1～100 |
| `result` | `id`、`status`，加上 `data`，或 `error`、`wait`、`official`（被官方鎖住） | `{}` |
| `tool` | `name`、`args`：上面四個監看工具 | `{ result }`，錯誤回 4xx 和 `{ error }` |

工作只有兩種：`{ id, bg, max_wait, kind: "search", league, body }` 和 `{ id, bg, max_wait, kind: "fetch", ids, query }`（一次最多 10 件）。金鑰不對回 404。節點回傳的資料可能是假的，主機要檢查格式，通知前自己再確認一次。

也可以當函式庫用：`import { priceCheck } from 'exile-price/search'`。
