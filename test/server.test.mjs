import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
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
  assert.equal((await call('find_stats', { text: 'maximum life' })).results[0].id, 'explicit.stat_1');
  assert.match((await call('search_items', {})).err, /query_json/);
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
