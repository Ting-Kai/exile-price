// 所有對外查價請求的唯一出口：主動限速 + 優先順序排隊（狀態存 ~/.exile-price/ratelimit.json，重啟後延續）
// 1. 官方標頭公布的規則：互動查價用到 80%、背景監看用到 40% 就先等
// 2. 標頭沒寫的「總請求密度」限制：搜尋、取物品、資料加起來一起算（HOST_RULES）
//    2026-12-21、22 幾次 429 都發生在公布額度還剩很多的時候，回應只有 retry-after: 600；
//    被罰前 60 秒送了 18 個請求，而沒事的時候最高是 10 個，所以上限訂在 9
//    2026-12-23 又一次：前 60 秒 9 個、前 300 秒 19 個就被罰，所以 300 秒從 20 降到 15（不要調高）
// 4. 同一台電腦的所有程式（bot、每個 Claude 視窗）共用同一份紀錄：送出前上鎖、重讀、記帳
// 3. 429 依 Retry-After 停止，只停那個網站；解除後一小時內再放慢三成
import fs from 'node:fs';
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';
import { HOME, TRADE, UA, pause, settings, sleep, writeFileAtomic } from './core.js';

const RL_FILE = path.join(HOME, 'ratelimit.json');
const MIN_GAP = { poe: 2000, tw: 2000, ninja: 300 }, H6 = 21600000;
const HOST_RULES = { poe: [[3, 6], [6, 30], [9, 60], [15, 300]], tw: [[5, 10], [15, 60]], ninja: [[12, 10], [40, 60]] };
const DEFAULT_RULES = { // 收到新標頭會自動更新
  search: [[5, 10], [15, 60], [30, 300], [600, 21600]],
  fetch: [[12, 4], [16, 12], [50, 300], [1000, 21600]],
  data: [[5, 10], [15, 60]],
  character: [[15, 60], [90, 1800], [180, 7200]],
  items: [[30, 60], [90, 1800], [180, 7200]],
  passive: [[30, 60], [90, 1800], [180, 7200]],
};
const POE_POLICIES = Object.keys(DEFAULT_RULES);
const hostOf = (url) => url.includes('poe.ninja') ? 'ninja' : url.includes('pathofexile.tw') ? 'tw' : 'poe';
const policyOf = (url) => hostOf(url) !== 'poe' ? hostOf(url) : url.includes('/search/') ? 'search' : url.includes('/fetch/') ? 'fetch'
  : url.includes('get-characters') ? 'character' : url.includes('get-items') ? 'items' : url.includes('get-passive-skills') ? 'passive' : 'data';

export class LockedError extends Error { // 要等太久，沒有送出請求
  constructor(ms, official) {
    super((official ? '官方市集暫時限制查詢' : '查價額度用完了') + '，請約 ' + (ms > 90000 ? Math.ceil(ms / 60000) + ' 分鐘' : Math.ceil(ms / 1000) + ' 秒') + '後再試');
    this.waitMs = ms; this.official = official; this.locked = true;
  }
}

// 誰在查：{ bg: 背景監看, maxWait: 最多願意排隊多久 }。預設是互動查詢、25 秒（claude.ai 等太久會 Bad Gateway）
const ctx = new AsyncLocalStorage();
export const withPriority = (o, fn) => ctx.run(o, fn);
export const priority = () => ctx.getStore() || {};

const st = { hits: {}, rules: {}, blocked: {} };
let seen = ''; // 上次讀到的檔案版本
function reload() { // 別的程式改過才重讀；讀不到就沿用手上的，不要當成沒用過
  try {
    const s = fs.statSync(RL_FILE), v = s.mtimeMs + ':' + s.size + ':' + s.ino;
    if (v === seen) return;
    const n = JSON.parse(fs.readFileSync(RL_FILE, 'utf8'));
    for (const k of Object.keys(st)) delete st[k];
    Object.assign(st, { hits: {}, rules: {}, blocked: {} }, n);
    seen = v;
  } catch (e) { if (e.code !== 'ENOENT') seen = ''; }
}
// 改紀錄一律包在這裡：上鎖 → 重讀 → 改 → 存。全部同步做完，只要幾毫秒
const LOCK = RL_FILE + '.lock';
function exclusive(fn) {
  for (let i = 0; ; i++) {
    try { fs.mkdirSync(LOCK); break; }
    catch (e) {
      if (!['EEXIST', 'EPERM', 'EACCES'].includes(e.code)) throw e;
      let age = 0; try { age = Date.now() - fs.statSync(LOCK).mtimeMs; } catch {}
      if (age > 2000) { try { fs.rmdirSync(LOCK); } catch {} } // 上鎖的程式當掉了
      else if (i > 1000) throw new Error('限速紀錄一直被占用，請稍後再試');
      else pause(5);
    }
  }
  try { reload(); const v = fn(); save(); return v; }
  finally { try { fs.rmdirSync(LOCK); } catch {} }
}
reload();
function save() {
  const now = Date.now();
  for (const k of Object.keys(st.hits)) st.hits[k] = st.hits[k].filter((t) => now - t < H6);
  writeFileAtomic(RL_FILE, JSON.stringify(st)); // seen 不更新，下次會重讀一次，內容一樣
}
const hostHits = (host) => host === 'poe' ? POE_POLICIES.flatMap((p) => st.hits[p] || []) : st.hits[host] || [];
const recentlyPunished = (now) => st.last429 && now - Math.max(st.last429, st.blocked.poe || 0) < 3600000;

function waitNeeded(pol, bg, now) {
  const host = POE_POLICIES.includes(pol) ? 'poe' : pol;
  let until = Math.max(st.blocked[host] || 0, st.blocked[pol] || 0, (st.last?.[host] || 0) + MIN_GAP[host]);
  if (bg && host === 'poe' && st.last429) until = Math.max(until, (st.blocked.poe || 0) + 30 * 60000); // 背景監看多停 30 分鐘
  const slow = host === 'poe' && recentlyPunished(now) ? 0.7 : 1;
  const check = (hits, rules, share) => { // 多等 1.5 秒：記帳和官方收到的時間會差一點
    hits = hits.slice().sort((a, b) => a - b);
    for (const [max, period] of rules) {
      const allowed = Math.max(1, Math.floor(max * share(period)));
      const inWin = hits.filter((t) => now - t < period * 1000 + 1500);
      if (inWin.length >= allowed) until = Math.max(until, inWin[inWin.length - allowed] + period * 1000 + 1500);
    }
  };
  check(hostHits(host), HOST_RULES[host], (period) => (bg ? (period >= 300 ? 0.7 : 0.5) : 1) * slow);
  if (host === 'poe') check(st.hits[pol] || [], st.rules[pol] || DEFAULT_RULES[pol], (period) => bg ? (period >= 21600 ? 0.6 : 0.4) : 0.8);
  return Math.max(0, until - now);
}

function applyRateHeaders(pol, h) {
  const now = Date.now();
  for (const rule of (h.get('x-rate-limit-rules') || '').split(',').map((x) => x.trim()).filter(Boolean)) {
    const parse = (v) => (v || '').split(',').filter(Boolean).map((x) => x.split(':').map(Number));
    const limits = parse(h.get('x-rate-limit-' + rule)), states = parse(h.get('x-rate-limit-' + rule + '-state'));
    if (limits.length) st.rules[pol] = limits.map(([max, period]) => [max, period]);
    states.forEach(([cur, period, restricted], i) => {
      const max = limits[i]?.[0];
      // 官方算整個 IP 的用量（包含使用者自己開網頁查）。比本機多的補成「現在」用掉的。
      // 官方的時間窗邊界跟本機差幾秒，窗口要放寬一點再比，不然每次都會多補 1 次
      const mine = (st.hits[pol] ||= []).filter((t) => now - t < period * 1050 + 5000).length;
      if (cur > mine) { st.hits[pol].push(...Array(cur - mine).fill(now)); console.log(`[限速] ${pol} ${cur}/${max}（${period} 秒）比本機多 ${cur - mine} 次，已補記`); }
      if (restricted > 0) st.blocked[pol] = Math.max(st.blocked[pol] || 0, now + restricted * 1000);
    });
  }
}

// ---------- 排隊：每個網站一條，互動查詢永遠排在背景監看前面 ----------
const lanes = {};
export function tradeFetch(url, opts = {}) {
  const c = ctx.getStore() || {}, host = hostOf(url);
  const lane = (lanes[host] ||= { jobs: [], running: false });
  return new Promise((resolve, reject) => {
    const job = { url, opts, pol: policyOf(url), host, bg: !!c.bg, deadline: Date.now() + (c.maxWait ?? 25000), resolve, reject, tries: 0 };
    const at = job.bg ? lane.jobs.length : lane.jobs.findIndex((j) => j.bg);
    lane.jobs.splice(at < 0 ? lane.jobs.length : at, 0, job);
    if (!lane.running) pump(lane);
  });
}
async function pump(lane) {
  lane.running = true;
  while (lane.jobs.length) {
    reload();
    const now = Date.now();
    for (const j of lane.jobs.slice()) { // 等不到的馬上回覆，不要讓人乾等
      const wait = waitNeeded(j.pol, j.bg, now);
      if (now + wait > j.deadline) { lane.jobs.splice(lane.jobs.indexOf(j), 1); j.reject(new LockedError(wait, (st.blocked[j.host] || 0) > now)); }
    }
    const job = lane.jobs[0];
    if (!job) break;
    const wait = waitNeeded(job.pol, job.bg, Date.now());
    if (wait) { await sleep(Math.min(wait, 500)); continue; } // 小段等，讓後來的互動查詢可以插到前面
    // 真正要送之前再確認一次：剛剛可能有別的程式先用掉了
    let go;
    try { go = exclusive(() => { const n = Date.now(); if (waitNeeded(job.pol, job.bg, n)) return false; (st.last ||= {})[job.host] = n; (st.hits[job.pol] ||= []).push(n); return true; }); }
    catch (e) { lane.jobs.shift(); job.reject(e); continue; } // 記不了帳就不送
    if (!go) continue;
    lane.jobs.shift();
    try { await run(job, lane); } catch (e) { job.reject(e); }
  }
  lane.running = false;
}
async function run(job, lane) {
  const { url, opts, pol, host } = job;
  const headers = { 'User-Agent': UA, Accept: 'application/json', ...(opts.headers || {}) };
  if (settings.poesessid && url.startsWith(TRADE)) headers.Cookie = 'POESESSID=' + settings.poesessid;
  const res = await fetch(url, { ...opts, headers, signal: AbortSignal.timeout(20000) });
  if (host === 'poe') exclusive(() => applyRateHeaders(pol, res.headers));
  if (res.status === 429) {
    const ra = Number(res.headers.get('retry-after')) || 60;
    exclusive(() => { st.blocked[host] = Math.max(st.blocked[host] || 0, Date.now() + ra * 1000); if (host === 'poe') st.last429 = Date.now(); });
    const n = (s) => hostHits(host).filter((t) => Date.now() - t < s * 1000).length;
    console.log(`[限速] 429 ${host}/${pol}，Retry-After ${ra}s；之前 10/30/60/300 秒的總請求數 ${[10, 30, 60, 300].map(n).join('/')}；state=${res.headers.get('x-rate-limit-ip-state') || '無標頭'}`);
    if (job.tries++ < 1) { lane.jobs.unshift(job); return; } // 願意等的（Discord）解除後自動重試，等不了的下一圈會收到 LockedError
    throw new LockedError(ra * 1000, true);
  }
  const text = await res.text();
  if (res.ok) return job.resolve(opts.raw ? text : JSON.parse(text));
  if (res.status === 403 && ['character', 'items', 'passive'].includes(pol)) throw new Error('官方回 403 Permission Denied：這個帳號的角色資料不公開，或 PoE2 角色資料需要登入。可在 pathofexile.com 帳號的隱私設定公開角色，或自己設定 POESESSID（見 README）後重新啟動。');
  let msg = text.slice(0, 200);
  try { msg = JSON.parse(text).error?.message || msg; } catch {}
  throw new Error(`${host === 'ninja' ? 'poe.ninja' : '市集'}回應 ${res.status}：${msg}`);
}

export function waitFor(bg) { reload(); const now = Date.now(); return Math.max(waitNeeded('search', bg, now), waitNeeded('fetch', bg, now)); } // 現在送出要等多久

// 給人看的狀態：現在送出一次查價要等多久
export function limiterStatus() {
  reload();
  const now = Date.now(), locked = (st.blocked.poe || 0) > now;
  const used = (pol, s) => (st.hits[pol] || []).filter((t) => now - t < s * 1000).length;
  const ahead = (lanes.poe?.jobs || []).filter((j) => !j.bg).length;
  return {
    locked, locked_until: locked ? new Date(st.blocked.poe).toISOString() : null,
    wait_ms: Math.max(waitNeeded('search', false, now), waitNeeded('fetch', false, now)) + ahead * 6000, queue: ahead,
    search_6h: used('search', 21600), search_6h_max: (st.rules.search || DEFAULT_RULES.search).find(([, p]) => p === 21600)?.[0] || 600,
    last_429: st.last429 ? new Date(st.last429).toISOString() : null,
  };
}
export function budget() { // 給 MCP 工具的剩餘額度
  const now = Date.now(), s = limiterStatus(), used = (sec) => hostHits('poe').filter((t) => now - t < sec * 1000).length;
  return { requests_60s: used(60) + '/9', requests_300s: used(300) + '/15', next_search_in_s: Math.ceil(s.wait_ms / 1000), locked_until: s.locked_until || undefined };
}
