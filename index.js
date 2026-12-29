#!/usr/bin/env node
// 本機 MCP（stdio）：給 Claude 桌面版、Claude Code 用。查價從這台電腦的網路送出去
//   node index.js           啟動 MCP（由 Claude 執行，不用自己開）
//   node index.js --check   檢查這台電腦能不能用
//   node index.js --version 印出版本
//   node index.js --connector [--tunnel | --public <https 網址>] [--port 8765] [--new-key]
//                           產生自己的連接器網址，給網頁版和手機的 Claude 用
//   node index.js --pool "<網址>"   加入 pool，大家一起用查價額度（off = 退出；不給網址 = 持續執行）
const out = console.log;
console.log = console.info = console.error; // stdout 只能放 MCP 訊息，log 走 stderr。要在載入其他模組之前
const major = Number(process.versions.node.split('.')[0]);
if (major < 20) { console.error(`需要 Node.js 20 以上，目前是 ${process.versions.node}`); process.exit(1); }

let mods;
try {
  mods = await Promise.all([import('@modelcontextprotocol/sdk/server/mcp.js'), import('@modelcontextprotocol/sdk/server/stdio.js'), import('./src/core.js'), import('./src/tools.js'), import('./src/connector.js'), import('./src/pool.js'), import('./src/update.js')]);
} catch (e) {
  if (e.code !== 'ERR_MODULE_NOT_FOUND') throw e;
  console.error('還沒安裝相依套件，請先在這個資料夾執行：npm install'); process.exit(1);
}
const [{ McpServer }, { StdioServerTransport }, { HOME, VERSION }, { INSTRUCTIONS, priceTools, toolFor }, connector, P, U] = mods;
const paired = () => { try { return P.pool(); } catch { return null; } };
const build = () => { const s = new McpServer({ name: 'exile-price', version: VERSION }, { instructions: INSTRUCTIONS }); const tool = toolFor(s, U.updateNote); priceTools(tool); if (paired()) P.poolTools(tool); return s; };
const tellUpdate = (o) => U.checkUpdate(o).then((v) => { if (v) out('ℹ ' + U.updateLine(v)); }); // 查不到就不說，不影響查價

const has = (k) => process.argv.includes(k), arg = (k) => { const i = process.argv.indexOf(k), v = i > 0 ? process.argv[i + 1] : undefined; return i < 0 ? undefined : v && !v.startsWith('--') ? v : ''; };
if (has('--version')) out(VERSION);
else if (has('--pool')) {
  const url = arg('--pool');
  try {
    if (url === 'off') { P.clearPool(); out('已退出 pool，自己查價照常可以用。pool 上的監看要到 Discord 刪除'); }
    else {
      const old = paired();
      if (!url && !old) throw new Error('請給網址：node index.js --pool "<pool 給你的網址>"');
      if (url) {
        const p = P.parsePool(url), r = await P.send(p, { type: 'hello' }); // 先確認能用才存
        P.savePool(p); out(`✔ 已連上${r.name ? '「' + String(r.name).slice(0, 60) + '」' : ' pool'}。${r.message || ''}\nClaude 或連接器開著時會自動幫忙查，也可以讓這個視窗開著。重開 Claude 後會多出監看工具`);
      }
      const stop = new AbortController(); process.on('SIGINT', () => { stop.abort(); process.exit(0); });
      if (!has('--no-run')) tellUpdate();
      if (!has('--no-run')) await P.runNode({ signal: stop.signal, say: out });
    }
  } catch (e) { out('✘ ' + e.message); process.exitCode = 1; }
} else if (process.argv.includes('--check')) {
  const { defaultLeague, rates } = await import('./src/data.js');
  const { budget } = await import('./src/limiter.js');
  out(`exile-price ${VERSION}，Node ${process.versions.node}，資料夾 ${HOME}`);
  try {
    const league = await defaultLeague(); out('✔ 官方市集連得到，目前聯盟：' + league);
    const r = await rates(league); out(`✔ poe.ninja 連得到，1 神聖石 = ${Math.round(r.exalted)} 崇高石`);
    out(`✔ 可以用了（最近 60 秒用了 ${budget().requests_60s} 個請求）`);
    await tellUpdate({ maxAge: 0, apply: false });
    const p = paired(); if (p) await P.send(p, { type: 'hello' }).then(() => out('✔ pool 連得到'), (e) => out('✘ pool：' + e.message));
    const me = (await import('node:url')).fileURLToPath(import.meta.url);
    out(`\n接下來選一種，加進 Claude：\n\n【Claude Code】執行這行\nclaude mcp add --scope user exile-price -- node "${me}"\n\n【Claude 桌面版】設定 → Developer → Edit Config，把這段放進設定檔，存檔後完全結束再重開 Claude\n${JSON.stringify({ mcpServers: { 'exile-price': { command: 'node', args: [me] } } }, null, 2)}`);
  } catch (e) { out('✘ ' + e.message); process.exitCode = 1; }
} else if (process.argv.includes('--connector')) {
  try {
    const port = Number(arg('--port') ?? 8765);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('--port 要是 1～65535 的數字');
    if (has('--tunnel') && has('--public')) throw new Error('--tunnel 和 --public 選一個就好');
    const pub = has('--public') ? connector.publicBase(arg('--public')) : null;
    const key = connector.secret(has('--new-key'));
    await connector.listen(build, port, key);
    if (has('--tunnel')) out('正在向 Cloudflare 要網址…');
    const base = has('--tunnel') ? await connector.tunnel(port, () => { out('✘ Cloudflare 通道斷線了，請重新執行'); process.exit(1); }) : pub || `http://127.0.0.1:${port}`;
    out(`✔ 連接器執行中，關掉這個視窗就會停止\n\n${base}/${key}/mcp\n`);
    out(base.startsWith('https:') ? '把上面整行網址加進 claude.ai → 設定 → 連接器 → 新增自訂連接器。\n這個網址等於鑰匙，拿到的人都能用你的電腦查價、改你的監看，不要公開。' : '這個網址只有這台電腦連得到。網頁版和手機要用的話，加上 --tunnel 或 --public（見 docs/connector.md）');
    P.runNode(); tellUpdate();
  } catch (e) { out('✘ ' + e.message); process.exit(1); }
} else {
  const stop = new AbortController(); process.stdin.on('end', () => stop.abort()); // Claude 關掉時一起結束
  P.runNode({ signal: stop.signal }); U.checkUpdate();
  await build().connect(new StdioServerTransport());
}
