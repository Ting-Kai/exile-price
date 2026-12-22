# 共用查價額度（pool）

pool 是幾台電腦合起來用查價額度。中間有一台**主機**決定每筆由誰查，每台電腦用自己的網路去查官方市集。

```
每個人的 exile-price  →  主動連到主機領工作  →  查官方市集  →  把結果送回主機
```

- 只有主機要有對外的 HTTPS 網址。加入的電腦只會主動連出去，不用開 port，也不用安裝 cloudflared。
- **不需要 Discord。** 主機可以是 Discord bot、網站，或任何照下面協定寫的程式。
- 在同一個網路的電腦共用同一份額度，多加一台不會變多。
- 用自己的 `exile-price` 直接查價時，只用自己的額度。共用的是主機派出來的工作，例如監看。

## 加入別人的 pool

先照 [README](../README.md) 裝好，並且能查價。加入前要知道：主機和其他成員可能看得到你的查詢條件；主機會用你的電腦查官方市集，但不能叫它連別的網站或執行程式。

1. 跟 pool 的主人拿網址，格式是 `https://…/pool`。
2. 在 `exile-price` 資料夾執行：

```
node index.js --pool "<網址>"
```

3. 有些主機要等主人核准。

- 成功：出現 `✔ 已加入 pool`。這個指令會一直執行，看到後就可以關掉視窗。
- 重開 Claude 後會多出 `set_watch`、`list_watches`、`run_watch`、`remove_watch` 四個工具，要主機有支援才能用。
- Claude 開著時會自動幫忙查。想一直幫忙就執行 `npm run pool`，不要關掉視窗。
- 出借上限由主機設定。退出：`node index.js --pool off`。移除 `exile-price` 之前先退出。

給 AI：網址等於密碼，不要請使用者貼到對話裡，讓他自己在終端機執行。

| 狀況 | 處理 |
|---|---|
| `pool 不認得這個網址` | 網址換過或被移除，重新拿一次 |
| Claude 沒有監看工具 | 完全結束再重開 Claude |

## 自己架主機

這個 repo 不包含主機。主機要做的事：

1. 給每個人一個結尾是 `/pool` 的 HTTPS 網址，裡面要有猜不到的金鑰。金鑰不對回 404。
2. 收 `exile-price` 送來的 `POST` JSON。每一筆都帶 `v: 1`（協定版本）和 `app`（程式版本）。
3. 有東西要查時，在 `poll` 的回應裡派工作，再從 `result` 收結果。

| `type` | 節點送出 | 主機回應 |
|---|---|---|
| `hello` | 第一次設定 | `{ name, message }` |
| `poll` | `left`（還能送幾個請求）、`wait`、`wait_bg`（手動、背景要等幾毫秒）、`locked_until` | 有工作或約 25 秒後回 `{ state, message, share, jobs }`。`state` 不是 `ok` 就不派工作；`share` 是出借上限 1～100 |
| `result` | `id`、`status`，加上 `data`，或 `error`、`wait`、`official`（被官方鎖住） | `{}` |
| `tool` | `name`、`args`：上面四個監看工具 | `{ result }`，錯誤回 4xx 和 `{ error }` |

派一筆查價要兩種工作：先 `search` 拿到物品 id，再用 `fetch` 取物品資料（一次最多 10 件）。

```
{ "id": "a1", "bg": false, "max_wait": 25000, "kind": "search", "league": "<聯盟>", "body": { "query": …, "sort": … } }
{ "id": "a2", "bg": false, "max_wait": 25000, "kind": "fetch", "ids": ["…"], "query": "<search 回傳的 id>" }
```

- 成功時 `result` 的 `data`：`search` 是 `{ id, result, total }`，`result` 是物品 id 清單；`fetch` 是 `{ result }`，`result` 是物品資料的陣列。
- `body` 是官方 trade2 的搜尋格式，見[規格](reference.md#search_items-的條件)。`bg: true` 是背景工作，會讓手動查價先用額度。
- 沒有工作時先不要回應，等約 25 秒再回空的 `jobs`，這樣一有工作就能馬上派出去。
- 回傳的資料可能是假的，要檢查格式，發通知前自己再確認一次。
- 被官方鎖住的電腦會回 `official`。等它解除，不要把同一筆馬上轉給別台。
