#!/usr/bin/env node
// 本機 MCP（stdio）：給 Claude 桌面版、Claude Code 用。查價從這台電腦的網路送出去
//   node index.js           啟動 MCP（由 Claude 執行，不用自己開）
//   node index.js --check   檢查這台電腦能不能用
const out = console.log;
console.log = console.info = console.error; // stdout 只能放 MCP 訊息，log 走 stderr。要在載入其他模組之前
const major = Number(process.versions.node.split('.')[0]);
if (major < 20) { console.error(`需要 Node.js 20 以上，目前是 ${process.versions.node}`); process.exit(1); }

let mods;
try {
  mods = await Promise.all([import('@modelcontextprotocol/sdk/server/mcp.js'), import('@modelcontextprotocol/sdk/server/stdio.js'), import('./src/core.js'), import('./src/tools.js')]);
} catch (e) {
  if (e.code !== 'ERR_MODULE_NOT_FOUND') throw e;
  console.error('還沒安裝相依套件，請先在這個資料夾執行：npm install'); process.exit(1);
}
const [{ McpServer }, { StdioServerTransport }, { HOME, VERSION }, { priceTools, toolFor }] = mods;

if (process.argv.includes('--check')) {
  const { defaultLeague, rates } = await import('./src/data.js');
  const { budget } = await import('./src/limiter.js');
  out(`exile-price ${VERSION}，Node ${process.versions.node}，資料夾 ${HOME}`);
  try {
    const league = await defaultLeague(); out('✔ 官方市集連得到，目前聯盟：' + league);
    const r = await rates(league); out(`✔ poe.ninja 連得到，1 神聖石 = ${Math.round(r.exalted)} 崇高石`);
    out(`✔ 可以用了（最近 60 秒用了 ${budget().requests_60s} 個請求）`);
    const me = (await import('node:url')).fileURLToPath(import.meta.url);
    out(`\n接下來選一種，加進 Claude：\n\n【Claude Code】執行這行\nclaude mcp add --scope user exile-price -- node "${me}"\n\n【Claude 桌面版】設定 → Developer → Edit Config，把這段放進設定檔，存檔後完全結束再重開 Claude\n${JSON.stringify({ mcpServers: { 'exile-price': { command: 'node', args: [me] } } }, null, 2)}`);
  } catch (e) { out('✘ ' + e.message); process.exitCode = 1; }
} else {
  const server = new McpServer({ name: 'exile-price', version: VERSION });
  priceTools(toolFor(server));
  await server.connect(new StdioServerTransport());
}
