// 選填：連接器模式。把同一組工具開成 HTTP MCP，網址加進 claude.ai 就能在網頁版和手機用
// 只聽 127.0.0.1，對外要靠通道（--tunnel 或自己的）。網址裡的金鑰就是密碼，log 和錯誤訊息都不要印
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { HOME, readJson, writeFileAtomic } from './core.js';

const FILE = path.join(HOME, 'connector.json'), MAX_BODY = 1024 * 1024;
export function secret(renew = false) { // 存起來，重開後網址的金鑰不變
  const old = readJson(FILE, {}).key;
  if (!renew && /^[\w-]{43}$/.test(old || '')) return old;
  const key = crypto.randomBytes(32).toString('base64url');
  writeFileAtomic(FILE, JSON.stringify({ key }, null, 2)); try { fs.chmodSync(FILE, 0o600); } catch {}
  return key;
}
export function publicBase(s) {
  let u; try { u = new URL(s); } catch { throw new Error('--public 要給完整網址，例如 https://poe.example.com'); }
  if (u.protocol !== 'https:') throw new Error('--public 的網址要用 https:// 開頭');
  return u.origin + u.pathname.replace(/\/+$/, '');
}
const same = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const fail = (res, status, message) => { if (res.headersSent) return res.end(); res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message }, id: null })); };
async function readBody(req) {
  const parts = []; let n = 0;
  for await (const c of req) { if ((n += c.length) > MAX_BODY) throw new Error('too large'); parts.push(c); }
  return JSON.parse(Buffer.concat(parts).toString('utf8'));
}

export function listen(build, port, key) { // build() 每個請求建一個 MCP server（無狀態）
  const web = http.createServer(async (req, res) => {
    if (!same((req.url || '').split('?')[0], `/${key}/mcp`)) { res.writeHead(404); return res.end(); }
    if (req.method !== 'POST') return fail(res, 405, 'Method not allowed');
    let body; try { body = await readBody(req); } catch { return fail(res, 400, 'Bad request'); }
    const server = build(), t = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => { t.close(); server.close(); });
    try { await server.connect(t); await t.handleRequest(req, res, body); }
    catch (e) { console.error('MCP 錯誤：', e.message); fail(res, 500, 'Internal error'); }
  });
  return new Promise((ok, no) => {
    web.once('error', (e) => no(e.code === 'EADDRINUSE' ? new Error(`連接埠 ${port} 已經有程式在用，可以加 --port 換一個`) : e));
    web.listen(port, '127.0.0.1', () => ok(web));
  });
}

export function tunnel(port, onExit) { // Cloudflare Quick Tunnel：不用帳號和網域，但每次重開網址都會變
  const p = spawn(process.env.CLOUDFLARED || 'cloudflared', ['tunnel', '--url', `http://127.0.0.1:${port}`], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  process.on('exit', () => p.kill());
  return new Promise((ok, no) => {
    let log = '', done = false;
    const end = (fn, v) => { if (done) return; done = true; clearTimeout(timer); fn(v); };
    const timer = setTimeout(() => { p.kill(); end(no, new Error('等不到 Cloudflare 給網址，請檢查網路後再試一次')); }, 40000);
    const read = (d) => { if (done) return; log = (log + d).slice(-20000); const m = log.match(/https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/); if (m) end(ok, m[0]); };
    p.stdout.on('data', read); p.stderr.on('data', read);
    p.on('error', (e) => end(no, new Error(e.code === 'ENOENT' ? '找不到 cloudflared，請先安裝（見 docs/connector.md），裝好後重開終端機' : 'cloudflared 啟動失敗：' + e.message)));
    p.on('exit', () => { if (done) onExit(); else end(no, new Error('cloudflared 沒有成功啟動。家目錄的 .cloudflared 裡有 config.yaml 或 config.yml 的話不能用 --tunnel，請改用 --public')); });
  });
}
