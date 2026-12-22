# exile-price

**讓 Claude 查得到 Path of Exile 2 的即時價格和遊戲資料。**

[![version](https://img.shields.io/github/package-json/v/Ting-Kai/exile-price?label=version)](package.json)
[![Node.js 20+](https://img.shields.io/badge/Node.js-20%2B-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![MCP server](https://img.shields.io/badge/MCP-server-5A67D8)](https://modelcontextprotocol.io/)

exile-price 是在你自己電腦上執行的 [MCP](https://modelcontextprotocol.io/) 伺服器。接上 Claude 之後，用平常講話的方式就能查官方市集、詞綴、技能寶石和天賦，中文和英文都可以。

[快速開始](#快速開始) · [可以查什麼](#可以查什麼) · [運作方式](#運作方式) · [文件](#文件)

## 特色

- **即時市價**：直接查官方市集，價格換算成神聖石。
- **有根據的遊戲資料**：詞綴階級、寶石數值和天賦來自遊戲檔，每次回答都附遊戲版本。
- **自動更新**：資料來源換版後會自動換新，不用重裝。
- **不用登入**：不需要帳號、密碼或 API key。
- **保護你的網路**：自動控制查詢速度，降低被官方暫時封鎖的機會。

## 範例

> **戒指的火抗最高多少？**
>
> 最高是第 1 階 **+41～45%**，物品等級要 82。第 2 階是 +36～40%，要 71。

> **這個戒指還能再加詞綴嗎？**（貼上遊戲裡 Ctrl+C 的文字）
>
> 可以，還有 **2 個前綴、1 個後綴**的空位。目前有生命第 3 階、火抗第 2 階、閃電抗性第 4 階。

> **Headhunter 現在多少錢？**
>
> 約 **323 神聖石**，過去 7 天跌了 8.2%。

<sub>數字是 2026 年 12 月實際查到的結果，文字經過整理。價格隨時會變。</sub>

## 快速開始

需要 [Node.js](https://nodejs.org/) 20 以上，以及 Claude 桌面版或 Claude Code。

### 讓 AI 幫你裝

把這段貼給 Claude Code：

```text
照這份說明幫我安裝 exile-price：
https://raw.githubusercontent.com/Ting-Kai/exile-price/main/docs/install.md
```

### 自己裝

```bash
git clone https://github.com/Ting-Kai/exile-price.git
cd exile-price
npm install
npm run check
```

`npm run check` 會測試連線，並印出已經填好路徑的 Claude 設定。照著加進 Claude，重開後就能使用。

詳細步驟、更新和疑難排解見[安裝說明](docs/install.md)。

## 可以查什麼

| 類別 | 內容 | 工具 |
|---|---|---|
| 市集 | 用條件或市集網址找物品 | `search_items` |
| 行情 | 傳奇裝備價格、通貨匯率 | `unique_prices`、`currency_rates` |
| 詞綴 | 各裝備的前綴、後綴、階級和物品等級 | `item_mods` |
| 物品 | 解析複製的物品文字，找出階級和空位 | `read_item` |
| 寶石和天賦 | 技能寶石每級數值、天賦和昇華效果 | `gem_info`、`passive_info` |
| 遊戲名詞 | 遊戲內建的機制說明 | `game_term` |
| 角色 | 公開角色的裝備、珠寶和寶石 | `get_character` |

另有 `find_stats`、`list_filters`、`list_leagues` 協助組合搜尋條件。完整參數見[規格](docs/reference.md)。

## 運作方式

```mermaid
flowchart LR
    A[Claude] <--> B[exile-price<br/>你的電腦]
    B --> C[官方市集<br/>物品和價格]
    B --> D[poe.ninja<br/>行情和角色]
    B --> E[RePoE<br/>遊戲資料]
```

查詢都從你的電腦送出，沒有遙測，也不會買東西或傳訊息給賣家。

### 限制

- 官方按網路限制查詢次數，5 分鐘大約能查 10 次市集。遊戲資料和行情不受影響。
- 市集價格是賣家的標價，不是成交價。
- 詞綴的出現機率沒有公開資料，所以查不到。
- Claude 仍可能說錯，重要的數字請核對它查到的原始內容。

## 共用查價額度

幾個朋友可以把電腦接到同一台主機，由主機把查價和監看分給還有額度的電腦。串接不需要 Discord，加入的人也不用開 port。

這個專案包含加入的功能和通訊協定，不包含主機程式。見[共用查價額度](docs/pool.md)。

## 文件

| 文件 | 內容 |
|---|---|
| [安裝說明](docs/install.md) | 完整步驟、更新、移除、疑難排解 |
| [網頁版和手機](docs/connector.md) | 在 claude.ai 和手機上使用 |
| [共用查價額度](docs/pool.md) | 加入 pool、自己架主機 |
| [規格與開發](docs/reference.md) | 工具參數、限速、隱私、測試 |

有問題或建議，歡迎開 [issue](https://github.com/Ting-Kai/exile-price/issues)。請不要貼上連接器網址、pool 網址或 `POESESSID`。

---

<sub>非官方工具，與 Grinding Gear Games、poe.ninja 和 RePoE 無關。官方沒有公開支援的 PoE2 市集 API，網站改版時可能會暫時失效。</sub>
