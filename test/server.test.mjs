import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const open = [];
test.afterEach(async () => { for (const c of open.splice(0)) await c.close(); }); // 失敗時也要關掉，不然測試不會結束
const start = async (env) => {
  const c = new Client({ name: 'test', version: '1' });
  await c.connect(new StdioClientTransport({ command: process.execPath, args: ['--import', pathToFileURL(path.join(ROOT, 'test/mock.mjs')).href, path.join(ROOT, 'index.js')], env: { ...process.env, ...env }, stderr: 'ignore' }));
  open.push(c);
  const call = async (name, args = {}) => { const r = await c.callTool({ name, arguments: args }); return r.isError ? { err: r.content[0].text } : JSON.parse(r.content[0].text); };
  return { c, call };
};
const box = (extra) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'exile-price-')); return { EXILE_PRICE_DATA: d, MOCK_LOG: path.join(d, 'log.txt'), ...extra }; };
const q = (min) => ({ query_json: { query: { status: { option: 'securable' }, stats: [{ type: 'and', filters: [{ id: 'explicit.stat_1', value: { min } }] }] } } });

test('工具清單和 manifest 一致，查價換算成神聖石', async () => {
  const { c, call } = await start(box());
  const names = (await c.listTools()).tools.map((t) => t.name).sort();
  assert.deepEqual(names, JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'))).tools.map((t) => t.name).sort());
  const r = await call('search_items', q(1));
  assert.equal(r.total, 2); assert.equal(r.items[0].price_div, 0.5); assert.equal(r.league, 'Test League');
  assert.equal((await call('search_items', q(1))).cached, true);
  assert.ok(!('exact_filter' in r.items[0]) && !('whisper' in r.items[0]) && r.items[0].mods);
  const d = await call('search_items', { ...q(1), detail: true, limit: 1, offset: 1 });
  assert.equal(d.cached, true); assert.equal(d.items.length, 1); assert.equal(d.items[0].seller, r.items[1].seller); assert.match(d.items[0].exact_filter.url, /^https:/); assert.ok('whisper' in d.items[0]);
  assert.equal((await call('find_stats', { text: 'maximum life' })).results[0].id, 'explicit.stat_1');
  assert.match((await call('search_items', {})).err, /query_json/);
});

test('遊戲資料：詞綴、物品解析、寶石、天賦、名詞，換版自動更新', async () => {
  const env = box(), { call } = await start(env), item = (...l) => ({ text: ['物品種類: 戒指', '稀有度: 稀有', '某某', '紅玉戒指', '--------', '物品等級: 50', '--------', ...l].join('\n') });
  const a = await call('item_mods', { item: '戒指', stat: '生命' }); assert.equal(a.game_version, '1.0'); assert.deepEqual(a.results[0].all_tiers.map((t) => [t.tier, t.needs_ilvl]), [[1, 60], [2, 1]]);
  assert.equal((await call('item_mods', { item: 'ring', ilvl: 50, kind: 'prefix' })).results.find((r) => /生命/.test(r.text)).best_tier, 2);
  assert.deepEqual((await call('item_mods', { stat: '火抗' })).results.map((r) => r.item), ['戒指 Rings', '鞋子 Boots']);
  assert.match((await call('item_mods', { item: '戒指', stat: '移速' })).err, /沒有符合/);
  const r = await call('read_item', item('+15最大生命', '+8%火焰抗性')); assert.equal(r.certain, true); assert.deepEqual(r.affixes.map((x) => [x.kind, x.tier]), [['前綴', 2], ['後綴', 1]]); assert.equal(r.open_prefixes, 2);
  const m = await call('read_item', item('增加9%找到的物品稀有度')); assert.equal(m.certain, false); assert.equal(m.possibilities, 2); // 前綴或後綴都有可能
  assert.equal((await call('read_item', item('+99最大生命'))).solved, false); assert.equal((await call('read_item', item('{ 前綴 "Magpie" }', '增加9%找到的物品稀有度'))).certain, true);
  const g = await call('gem_info', { name: '測試箭' }); assert.equal(g.skills[0].levels[1].reservation, '精魂 30'); assert.deepEqual(g.skills[0].quality_20, ['+10%']); assert.match(g.skills[0].levels[1].effects[0].lines[0], /造成9火焰傷害/);
  assert.deepEqual((await call('passive_info', { ascendancy: '獄火師' })).results[0].effects, ['減少10%', '+2 regen', '[odd 1]']);
  assert.equal((await call('game_term', { term: 'spirit' })).results[0].text, '保留能量'); assert.match((await call('game_term', { term: '沒有的' })).err, /不要憑記憶/);
  const files = () => fs.readFileSync(env.MOCK_LOG + '.game', 'utf8').split('\n').filter((x) => /mods/.test(x)).length, n = files();
  assert.equal((await (await start(env)).call('item_mods', { item: '戒指' })).game_version, '1.0'); assert.equal(files(), n, '同一版不重抓');
  assert.equal((await (await start({ ...env, MOCK_GAME: 'down' })).call('item_mods', { item: '戒指' })).game_version, '1.0');
  assert.equal((await (await start({ ...env, MOCK_GAME: '1.1' })).call('item_mods', { item: '戒指' })).game_version, '1.1');
  assert.ok(!fs.existsSync(env.MOCK_LOG), '不能花官方額度');
});

test('讀角色的天賦：分類、自選效果、武器組、找不到的編號', async () => {
  const { call } = await start(box()), p = (await call('get_character', { account: 'a#1234', character: 'x' })).passives;
  assert.equal(p.allocated, 9); assert.deepEqual(p.ascendancy.map((x) => x.name), ['誓言 Oath']); assert.deepEqual(p.unknown_nodes, ['99']); assert.equal(p.jewel_sockets, 1);
  assert.deepEqual([p.attributes['智慧'].count, p.attributes['力量'].count], [2, 1]);
  assert.deepEqual(p.small.map((x) => [x.name, x.weapon_set]), [['速度 Speed', 2], ['速度 Speed', undefined], ['力量刺青 Strength Tattoo', undefined]]);
  assert.match((await call('passive_info', { name: '刺青' })).results.map((x) => x.name).join(), /^力量刺青 Strength Tattoo$/);
  const down = await (await start(box({ MOCK_GAME: 'down' }))).call('get_character', { account: 'a#1234', character: 'x' }); assert.match(down.passives.error, /讀不到/); assert.equal(down.character.level, 88);
});

test('兩個程式同時查，合計不超過限速', { timeout: 90000 }, async () => {
  const env = box(), a = await start(env), b = await start(env), t0 = Date.now();
  const rs = await Promise.all([a, b].flatMap((s, i) => Array.from({ length: 5 }, (_, k) => s.call('search_items', q(100 * i + k)))));
  const t = fs.readFileSync(env.MOCK_LOG, 'utf8').trim().split('\n').map(Number).sort((x, y) => x - y);
  for (const [max, sec] of [[3, 6], [6, 30], [9, 60]]) for (const s of t) assert.ok(t.filter((x) => x >= s && x < s + sec * 1000).length <= max, `${sec} 秒內超過 ${max} 個`);
  for (let i = 1; i < t.length; i++) assert.ok(t[i] - t[i - 1] >= 1900, '間隔太短');
  assert.ok(rs.some((r) => /查價額度用完了/.test(r.err || '')), '等不到的要馬上說');
  assert.ok(Date.now() - t0 < 45000);
});

test('一個程式被 429，另一個也要停', async () => {
  const env = box(), a = await start({ ...env, MOCK_429: '1' });
  assert.match((await a.call('search_items', q(1))).err, /官方市集暫時限制查詢/);
  const b = await start(env), n = fs.readFileSync(env.MOCK_LOG, 'utf8').length;
  assert.match((await b.call('search_items', q(2))).err, /官方市集暫時限制查詢/);
  assert.equal(fs.readFileSync(env.MOCK_LOG, 'utf8').length, n);
});

test('連接器：有金鑰才連得到，通道網址正確，換金鑰後舊的失效', { timeout: 60000 }, async () => {
  const env = box(), dir = env.EXILE_PRICE_DATA, port = 20000 + Math.floor(Math.random() * 20000), procs = [];
  fs.writeFileSync(path.join(dir, 'tunnel.js'), "console.error('INF |  https://quick-test-words.trycloudflare.com  |'); setInterval(() => {}, 1000);"); // 假的 cloudflared：node tunnel --url …
  const run = async (...a) => {
    const p = spawn(process.execPath, ['--import', pathToFileURL(path.join(ROOT, 'test/mock.mjs')).href, path.join(ROOT, 'index.js'), '--connector', '--port', String(port), ...a], { cwd: dir, env: { ...process.env, ...env, CLOUDFLARED: a.includes('--no-cf') ? path.join(dir, 'nope') : process.execPath } });
    procs.push(p); let o = ''; p.stdout.on('data', (d) => o += d);
    while (p.exitCode === null && !/不要公開|只有這台電腦/.test(o)) await new Promise((r) => setTimeout(r, 50));
    return { p, o, url: o.match(/https?:\/\/\S+\/mcp/)?.[0] };
  };
  const stop = async (p) => { if (p.exitCode === null && p.signalCode === null) { const e = once(p, 'exit'); p.kill(); await e; } };
  try {
    const a = await run(); assert.match(a.url, new RegExp('^http://127.0.0.1:' + port + '/[\\w-]{43}/mcp$'));
    const c = new Client({ name: 'test', version: '1' }); await c.connect(new StreamableHTTPClientTransport(new URL(a.url))); open.push(c);
    assert.equal((await c.listTools()).tools.length, 12); assert.match(c.getInstructions(), /不要憑記憶/);
    assert.equal(JSON.parse((await c.callTool({ name: 'search_items', arguments: q(1) })).content[0].text).total, 2);
    const st = async (u, o) => (await fetch(u, o)).status, post = (body) => ({ method: 'POST', body });
    assert.equal(await st(a.url.replace(/[\w-]{43}/, 'x'.repeat(43)), post('{}')), 404); assert.equal(await st('http://127.0.0.1:' + port + '/'), 404);
    assert.equal(await st(a.url), 405); assert.equal(await st(a.url, post('{')), 400);
    assert.match((await run()).o, /已經有程式在用/);
    await stop(a.p);
    const b = await run('--tunnel'); assert.equal(b.url, a.url.replace(/^http:\/\/[^/]+/, 'https://quick-test-words.trycloudflare.com')); await stop(b.p); // 金鑰不變
    assert.match((await run('--tunnel', '--no-cf')).o, /找不到 cloudflared/);
    assert.match((await run('--public', 'http://x.example')).o, /https/);
    const d = await run('--new-key', '--public', 'https://poe.example.com/x/'); assert.match(d.url, /^https:\/\/poe\.example\.com\/x\/[\w-]{43}\/mcp$/);
    assert.equal(await st(a.url, post('{}')), 404);
  } finally { for (const p of procs) await stop(p); }
});

test('pool：配對、領工作、回傳、守出借上限，監看工具轉給主機', { timeout: 90000 }, async () => {
  const env = box(), seen = []; let jobs = [], wake = null, state = 'ok';
  const web = http.createServer(async (req, res) => { // 假的 pool 主機
    let b = ''; for await (const c of req) b += c;
    const j = (o, s = 200) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.url !== '/good-key/api/pool') return j({}, 404);
    b = JSON.parse(b); seen.push(b);
    if (b.type === 'hello') return j({ name: '測試 pool' });
    if (b.type === 'tool') return b.args.name === 'bad' ? j({ error: '主機說不行' }, 400) : j({ result: { got: b.name } });
    if (b.type === 'poll') { if (!jobs.length) await Promise.race([new Promise((r) => { wake = r; }), new Promise((r) => setTimeout(r, 1000))]); return j({ state, share: 10, jobs: jobs.splice(0) }); }
    j({});
  }).listen(0, '127.0.0.1'); await once(web, 'listening');
  const base = 'http://127.0.0.1:' + web.address().port, give = (j) => { jobs.push(j); wake?.(); };
  const node = (...a) => { const p = spawn(process.execPath, ['--import', pathToFileURL(path.join(ROOT, 'test/mock.mjs')).href, path.join(ROOT, 'index.js'), '--pool', ...a], { env: { ...process.env, ...env } }); p.o = ''; p.stdout.on('data', (d) => p.o += d); return p; };
  const setup = async (...a) => { const p = node(...a, '--no-run'); await once(p, 'close'); return p.o; };
  const until = async (f) => { for (let i = 0; i < 400; i++) { const v = f(); if (v) return v; await new Promise((r) => setTimeout(r, 50)); } assert.fail('等太久：' + f); };
  const result = (id) => until(() => seen.find((x) => x.type === 'result' && x.id === id));
  let run;
  try {
    const bad = await setup(base + '/old-key/api/pool'); assert.match(bad, /不認得這個網址/); assert.doesNotMatch(bad, /old-key/);
    assert.match(await setup('https://example.com/k/mcp'), /這是連接器網址/);
    const plain = await start(env); assert.equal((await plain.c.listTools()).tools.length, 12); // 沒加入就沒有監看工具，也不會輪詢
    assert.ok(!seen.some((x) => x.type === 'poll'));
    assert.match(await setup(base + '/good-key/api/pool'), /已連上「測試 pool」/);
    run = node(); await until(() => /最多出借 10%/.test(run.o));
    const two = node(); await until(() => /另一個程式在當節點/.test(two.o)); two.kill();
    give({ id: '1', kind: 'search', league: 'Test League', body: { query: {} }, max_wait: 20000 });
    assert.deepEqual((await result('1')).data.result, ['a', 'b']);
    give({ id: '2', kind: 'fetch', ids: ['a'], query: 'Q0', max_wait: 20000 }); assert.equal((await result('2')).data.result[0].id, 'a');
    give({ id: '3', kind: 'search', league: 'Test League', body: { query: {} }, max_wait: 20000 }); const over = await result('3'); assert.match(over.error, /出借額度用完/); // 10% = 5 分鐘 2 個請求
    assert.ok(over.wait > 200000);
    for (const [i, x] of [{ kind: 'get', url: 'http://127.0.0.1/' }, { kind: 'fetch', ids: ['../x'] }, { kind: 'fetch', ids: ['a'], query: 'x&y' }].entries()) { give({ id: 'b' + i, ...x }); assert.match((await result('b' + i)).error, /不支援/); }
    assert.equal(fs.readFileSync(env.MOCK_LOG, 'utf8').trim().split('\n').length, 2);
    const s = await start(env); assert.equal((await s.c.listTools()).tools.length, 16);
    assert.deepEqual(await s.call('set_watch', { name: 'x', ...q(1) }), { got: 'set_watch' }); assert.equal((await s.call('remove_watch', { name: 'bad' })).err, '主機說不行');
    assert.match(await setup('off'), /已退出/); assert.match((await s.call('list_watches')).err, /還沒加入/);
    await until(() => run.exitCode !== null); // 退出後自己停
  } finally { run?.kill(); web.closeAllConnections(); web.close(); }
});

test('物品連結只剩那一件：詞綴、賣家、價格上限、直購', async () => {
  process.env.EXILE_PRICE_DATA = box().EXILE_PRICE_DATA;
  const { exactFilter } = await import('../src/items.js'), { parseLink } = await import('../src/links.js');
  const it = { baseType: 'Sapphire Ring', rarity: 'Rare', explicitMods: [{ description: '+80 to maximum Life', hash: 'stat.explicit.stat_1', domain: 'explicit' }] };
  const at = (listing) => parseLink(exactFilter(it, 'Test League', listing).url).query, l = { account: { name: 'Seller#1234' }, price: { amount: 2, currency: 'divine' }, fee: 5 };
  const a = at(l); assert.deepEqual(a.filters.trade_filters.filters, { account: { input: 'Seller#1234' }, price: { max: 2, option: 'divine' } }); assert.equal(a.status.option, 'securable');
  assert.deepEqual(at({ ...l, price: { amount: 2, currency: 'other' }, fee: undefined }).filters.trade_filters.filters, { account: { input: 'Seller#1234' } }); // 篩選沒有的通貨就不設價格
  assert.equal(at({ ...l, fee: undefined }).status.option, 'any');
  assert.equal(at().filters, undefined);
  it.explicitMods.push({ description: 'Grants [X::6|Greater Leadership Affinity]', hash: 'stat.explicit.stat_2|6', domain: 'explicit' });
  assert.deepEqual(at(l).stats[0].filters, [{ id: 'explicit.stat_2|6' }, { id: 'explicit.stat_1', value: { min: 80, max: 80 } }]); // 沒有數字的詞綴也要用
});
