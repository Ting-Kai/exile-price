# 加入 pool

朋友給了你加入指令才需要這份。先照 [README](../README.md) 裝好，並且能查價。

pool 是把幾個人的電腦接起來，共用查價額度，也能設定監看。加入前先告訴使用者：成員看得到彼此的查詢條件；pool 會用他的電腦查官方市集，但不能叫它連別的網站或執行程式。

1. 請使用者跟 pool 的主人拿加入指令。有 Discord bot 的話，打 `/pool` → 加入我的電腦。
2. 請使用者**自己**在 `exile-price` 資料夾開終端機，貼上並執行。格式是：

```
node index.js --pool "<pool 給的網址>"
```

3. 等 pool 主人核准。

- 成功：那個視窗出現 `✔ 已加入 pool`。這個指令會一直執行，看到後就可以關掉視窗。
- 重開 Claude 後會多出 `set_watch`、`list_watches`、`run_watch`、`remove_watch` 四個工具。
- Claude 開著時會自動幫忙查。想一直幫忙就執行 `npm run pool`，不要關掉視窗。
- 出借上限和暫停在 pool 的 Discord 設定。退出：`node index.js --pool off`。

給 AI：指令裡的網址等於密碼，不要請使用者貼到對話裡。加入 pool 不需要開 port 或安裝 cloudflared。

| 狀況 | 處理 |
|---|---|
| `pool 不認得這個網址` | 網址換過、被移除，或已經退出那個 Discord 伺服器。重新拿一次指令 |
| Claude 沒有監看工具 | 完全結束再重開 Claude |
| 監看都沒有通知 | 要先累積 3 輪行情，而且價格要比行情低 40% 以上才通知 |
| 已加入但沒有派工作 | 跟另一台電腦在同一個網路，額度是同一份，所以不會用到 |
| 移除 `exile-price` 之前 | 先執行 `node index.js --pool off` |
