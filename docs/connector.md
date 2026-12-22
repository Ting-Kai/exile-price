# 在網頁版和手機用：連接器

只在自己電腦用 Claude 桌面版或 Claude Code 的話，**不需要這份**，照 [README](../README.md) 設定好就能查價；加入 pool 也不需要。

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
- 連接器突然不能用：確認電腦和 `--connector` 的視窗開著。用 `--tunnel` 的話，重開後網址會變，要到 claude.ai 換新的。
