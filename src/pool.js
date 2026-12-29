// 選填：pool 節點。把這台電腦的查價額度放進 pool 大家一起用，並從這裡管理 pool 上的監看
// 出借上限、暫停等設定都在 pool 主機（Discord）改，這裡照主機說的執行；官方的速度上限由 limiter.js 守，誰都不能調高
// 只有對外連線（輪詢 pool 主機領工作），不開連接埠。只會執行「搜尋」和「取物品」兩種工作，不能叫它連別的地方
// 協定寫在 docs/pool.md。網址裡的金鑰就是密碼，log 和錯誤訊息都不要印
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { HOME, VERSION, readJson, sleep, writeFileAtomic } from './core.js';
import { budget, waitFor, withPriority } from './limiter.js';
import { runJob } from './search.js';

const FILE = path.join(HOME, 'pool.json'), LOCK = path.join(HOME, 'pool.lock');
const MAX_300S = 15; // 跟 limiter.js 的 5 分鐘上限一樣，出借比例照這個算
export const PROTOCOL = 1;

export function parsePool(s) {
  let u; try { u = new URL(String(s).trim()); } catch { throw new Error('網址格式不對，請整個複製再貼上'); }
  if (/\/mcp$/.test(u.pathname)) throw new Error('這是連接器網址，要加進 Claude。這裡要貼的是 pool 給你的網址');
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && u.hostname === '127.0.0.1')) throw new Error('網址要用 https:// 開頭');
  if (!/\/pool$/.test(u.pathname)) throw new Error('這不是 pool 的網址，結尾應該是 /pool');
  return { url: u.origin + u.pathname };
}
export const savePool = (p) => { writeFileAtomic(FILE, JSON.stringify(p, null, 2)); try { fs.chmodSync(FILE, 0o600); } catch {} };
export const clearPool = () => fs.rmSync(FILE, { force: true });
export function pool() { const p = readJson(FILE, {}); return p.url ? parsePool(p.url) : null; }

export async function send(p, body, { timeout = 40000, signal } = {}) {
  let r;
  try { r = await fetch(p.url, { method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json', 'user-agent': 'exile-price/' + VERSION }, body: JSON.stringify({ v: PROTOCOL, app: VERSION, ...body }), signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout) }); }
  catch { throw new Error('連不到 pool 的主機，可能暫時關機，請稍後再試。自己查價不受影響'); } // 不帶原始錯誤，裡面可能有網址
  const j = await r.json().catch(() => ({}));
  if (r.ok) return j;
  if ([401, 403, 404].includes(r.status)) throw Object.assign(new Error('pool 不認得這個網址，可能已經換過或停用，請重新拿一個'), { denied: true });
  throw new Error(typeof j.error === 'string' ? j.error.slice(0, 300) : 'pool 回應 ' + r.status);
}

// ---------- 做工作 ----------
let share = 100; // 主機每次回覆都會帶最新的出借上限（%）
const ID = /^[A-Za-z0-9_-]{1,8000}$/;
export function checkJob(j) { // 只認得兩種工作，其他一律不做
  if (j?.kind === 'search' && typeof j.league === 'string' && j.league.length < 100 && j.body?.query && typeof j.body.query === 'object') return { kind: 'search', league: j.league, body: { query: j.body.query, sort: j.body.sort || { price: 'asc' } } };
  if (j?.kind === 'fetch' && Array.isArray(j.ids) && j.ids.length >= 1 && j.ids.length <= 10 && j.ids.every((x) => typeof x === 'string' && ID.test(x)) && (j.query == null || ID.test(j.query))) return { kind: 'fetch', ids: j.ids, query: j.query ?? null };
  throw new Error('不支援的工作');
}
const lent = []; // 最近 5 分鐘替 pool 送出的請求
const quota = () => Math.max(1, Math.round(MAX_300S * share / 100));
function lentWait(now = Date.now()) {
  while (lent.length && now - lent[0] > 300000) lent.shift();
  return lent.length < quota() ? 0 : lent[lent.length - quota()] + 300000 - now;
}
const status = () => { const b = budget(), w = lentWait(); return { left: Math.max(0, Math.min(quota() - lent.length, MAX_300S - parseInt(b.requests_300s, 10))), wait: Math.max(w, waitFor(false)), wait_bg: Math.max(w, waitFor(true)), locked_until: b.locked_until || null }; };
async function work(p, job) {
  let r;
  try {
    const j = checkJob(job), maxWait = Math.min(60000, Math.max(0, Number(job.max_wait) || 0)), w = lentWait();
    if (w > 0) r = { error: '這台電腦的出借額度用完了', wait: w };
    else { lent.push(Date.now()); r = { data: await withPriority({ bg: !!job.bg, maxWait }, () => runJob(j)) }; }
  } catch (e) { r = { error: String(e.message).slice(0, 300), ...(e.locked ? { wait: e.waitMs, official: !!e.official } : {}) }; }
  await send(p, { type: 'result', id: job.id, ...r, status: status() }).catch((e) => console.log('[pool] 回傳失敗：', e.message));
}

// ---------- 同一台電腦只讓一個程式當節點 ----------
let held = false;
const drop = () => { if (held) { held = false; try { fs.rmdirSync(LOCK); } catch {} } };
process.on('exit', drop);
function lease() {
  try {
    if (held) { fs.utimesSync(LOCK, new Date(), new Date()); return true; }
    fs.mkdirSync(LOCK); return held = true;
  } catch (e) {
    if (held) { held = false; return false; } // 被別的程式清掉了，下一圈重拿
    if (e.code === 'EEXIST') try { if (Date.now() - fs.statSync(LOCK).mtimeMs > 90000) fs.rmdirSync(LOCK); } catch {} // 上次的程式當掉了
    return false;
  }
}
export async function runNode({ signal, say = () => {} } = {}) { // 一直跑到 signal 中止或取消加入
  let last = '', fails = 0;
  const tell = (s) => { if (s !== last) say(last = s); }, nap = (ms) => Promise.race([sleep(ms), new Promise((r) => signal?.addEventListener('abort', r, { once: true }))]);
  while (!signal?.aborted) {
    let p = null; try { p = pool(); } catch {}
    if (!p) { drop(); return; }
    if (!lease()) { tell('這台電腦已經有另一個程式在當節點，等它結束後會接手'); await nap(15000); continue; }
    try {
      const r = await send(p, { type: 'poll', ...status() }, { signal });
      fails = 0;
      if (Number.isInteger(r.share) && r.share >= 1 && r.share <= 100) share = r.share;
      tell(r.state === 'ok' ? '✔ 已加入 pool，' + (share < 100 ? `最多出借 ${share}% 的額度` : '額度大家一起用') : r.message || '還不能加入');
      for (const j of (Array.isArray(r.jobs) ? r.jobs : []).slice(0, 5)) work(p, j);
      if (r.state !== 'ok') await nap(3000);
    } catch (e) {
      if (signal?.aborted) break;
      tell('✘ ' + e.message); await nap(e.denied ? 300000 : Math.min(60000, 5000 * 2 ** fails++));
    }
  }
  drop();
}

// ---------- pool 上的監看：清單只存在 pool 主機，這裡不留副本 ----------
export function poolTools(tool) {
  const go = (name) => async (args) => { const p = pool(); if (!p) throw new Error('還沒加入 pool'); return (await send(p, { type: 'tool', name, args }, { timeout: 90000 })).result; };
  const one = z.string().min(1).describe('監看名稱或 id');
  tool('list_watches', '列出我的監看', '列出使用者自己在 pool 上的背景監看、每筆上次結果和最近的通知。預設不附完整條件和網址，需要時用 detail=true。回答時價格一律以神聖石為主。', {
    recent: z.number().int().min(0).max(20).optional().describe('附上最近幾則通知，預設 5'),
    detail: z.boolean().optional().describe('true = 附上完整搜尋條件和網址；要看或要改條件時才開，並用 name 指定一筆'),
    name: z.string().optional().describe('只看這一筆（監看名稱或 id）'),
  }, go('list_watches'));
  tool('set_watch', '新增或修改我的監看', '新增或修改一筆背景監看，出現明顯低於行情的直購物品時，由 pool 的 Discord bot 通知使用者。使用者說「幫我監看」「便宜時通知我」時用。用 name 或 id 判斷，找得到就修改，沒給的欄位維持原樣。條件給 query_json（和 search_items 一樣）或 trade_url，會自動改成只看直購。不用設預算。同一詞綴用 count 群組展開最多 2 組，太多官方會拒絕。', {
    name: z.string().min(1).describe('監看名稱，例如「戒指：生命+抗性」；修改時可以給 id'),
    new_name: z.string().min(1).optional().describe('改名'),
    league: z.string().optional().describe('聯盟 id，省略 = pool 預設的聯盟'),
    query_json: z.union([z.string(), z.record(z.string(), z.any())]).optional().describe('官方市集搜尋 JSON；修改既有監看時可省略'),
    trade_url: z.string().optional().describe('官方市集網址，可代替 query_json'),
    where: z.enum(['default', 'dm']).optional().describe('通知位置：default = 通知頻道並 @ 本人（預設）；dm = 私訊'),
    drop_ratio: z.number().min(0.1).max(0.95).optional().describe('低於行情多少才通知，預設 0.6（= 便宜 40% 以上）'),
    rare_total: z.number().int().min(0).max(50).optional().describe('符合條件的直購總數 ≤ 這個數字時，任何新上架都通知；0 = 關閉'),
    max_price_div: z.number().min(0).optional().describe('選填的價格上限（神聖石）；0 = 取消'),
    enabled: z.boolean().optional().describe('是否啟用'),
  }, go('set_watch'), false);
  tool('run_watch', '立刻跑一次我的監看', '立刻查一筆自己的監看。會花查價額度，不要連續執行。', { name: one }, go('run_watch'), false);
  tool('remove_watch', '刪除我的監看', '刪除一筆自己的監看。只想暫停請用 set_watch 設 enabled=false。', { name: one }, go('remove_watch'), false);
}
