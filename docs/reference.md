# 規格與開發

一般使用不用看這份，安裝見 [README](../README.md)。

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

下面四個要先[加入 pool](pool.md) 才會出現：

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

### 擴充功能檔

執行 `npm run pack` 會產生 `dist/exile-price-<版本>.mcpb`，用 Claude 桌面版打開就能安裝。
