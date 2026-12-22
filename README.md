# exile-price

讓 Claude 幫你查 **Path of Exile 2** 的市集價格。在你自己的電腦上執行，用你自己的網路查，不用登入、不用 API key。

你可以直接這樣問：

- 「這個戒指值多少？」然後貼上遊戲裡 Ctrl+C 的文字
- 「幫我找生命 100 以上、火抗 30 以上的腰帶，最便宜的 5 件」
- 「這個連結現在最低多少？」加上官方市集的網址
- 「Headhunter 現在行情？」「1 神聖石換多少混沌石？」
- 「看一下 `PlayerName#1234` 的角色 `MyWitch`，哪一件裝備最該換？」

> 非官方工具，與 Grinding Gear Games 和 poe.ninja 無關。官方沒有公開支援的 PoE2 市集 API，這裡用的是市集網站自己的介面，官方改版時可能會失效。

## 安裝

需要：

- [Node.js](https://nodejs.org/) 20 以上（安裝檔選 LTS）
- Claude 桌面版或 Claude Code。claude.ai 網頁版和手機不能用，因為它們連不到你的電腦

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
| `find_stats` | 用中文或英文找詞綴 id | `text`，選填 `type`、`limit` | 不會（詞綴表一天抓一次） |
| `list_filters` | 市集有哪些篩選欄位 | 選填 `group` | 不會（一天抓一次） |
| `list_leagues` | 目前的聯盟 | 無 | 不會（6 小時抓一次） |

`league` 省略時，用目前的非專家挑戰聯盟。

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

- 只會連到 `www.pathofexile.com`、`pathofexile.tw`、`poe.ninja`。沒有遙測，也不會開對外的連接埠。
- 只在家目錄的 `.exile-price` 寫入快取和用量紀錄。想換位置，設環境變數 `EXILE_PRICE_DATA`。
- 所有工具都是唯讀，不會買東西，也不會傳訊息給賣家。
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
| 讀不到角色 | 確認角色是公開的，並且在 poe.ninja 找得到 |
| 搬了資料夾之後不能用 | 重跑 `npm run check`，用新的路徑重新設定 |

## 開發

```
npm test
```

測試用假的市集，不會連外網，也不會用到真的額度。

| 檔案 | 內容 |
|---|---|
| `index.js` | MCP 入口（stdio）、`--check` |
| `src/tools.js` | 工具的定義 |
| `src/search.js` | 搜尋、取物品、快取 |
| `src/limiter.js` | 限速，所有對外請求的唯一出口 |
| `src/data.js` | 詞綴、物品、聯盟、匯率 |
| `src/query.js`、`src/links.js` | 組條件、讀物品文字、解析市集網址 |
| `src/items.js`、`src/character.js` | 整理物品和角色資料 |

也可以當函式庫用：`import { priceCheck } from 'exile-price/search'`。
