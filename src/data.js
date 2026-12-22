// 少變動的資料：聯盟、詞條、物品、篩選欄位（官方，快取一天）與 poe.ninja 價格（快取 10 分鐘）
import fs from 'node:fs';
import path from 'node:path';
import { CACHE, DAY, TRADE, TRADE_TW, writeFileAtomic } from './core.js';
import { tradeFetch } from './limiter.js';

const mem = new Map(), pending = new Map();
export async function cached(key, ttlMs, loader, onDisk = false) {
  const hit = mem.get(key);
  if (hit && Date.now() - hit.t < ttlMs) return hit.v;
  const file = path.join(CACHE, key.replace(/[^a-z0-9_-]/gi, '_') + '.json');
  if (onDisk && fs.existsSync(file)) {
    const t = fs.statSync(file).mtimeMs;
    if (Date.now() - t < ttlMs) { const v = JSON.parse(fs.readFileSync(file, 'utf8')); mem.set(key, { t, v }); return v; }
  }
  if (pending.has(key)) return pending.get(key); // 同時要同一份：只抓一次
  const p = (async () => {
    try {
      const v = await loader();
      mem.set(key, { t: Date.now(), v });
      if (onDisk) writeFileAtomic(file, JSON.stringify(v));
      return v;
    } catch (e) { // 抓不到時用舊的，5 分鐘後再試
      const old = hit?.v ?? (onDisk && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : undefined);
      if (old === undefined) throw e;
      if (ttlMs >= 600000) mem.set(key, { t: Date.now() - ttlMs + 300000, v: old, old: true });
      return old;
    } finally { pending.delete(key); }
  })();
  pending.set(key, p);
  return p;
}
const official = async (what) => {
  const en = await tradeFetch(`${TRADE}/api/trade2/data/${what}`);
  const tw = await tradeFetch(`${TRADE_TW}/api/trade2/data/${what}`).catch((e) => { console.log('繁中資料抓取失敗：', what, e.message); return { result: [] }; });
  return [en.result, tw.result];
};

export const leagues = () => cached('leagues', 6 * 3600000, async () => (await tradeFetch(`${TRADE}/api/trade2/data/leagues`)).result, true);
export const defaultLeague = async () => (await leagues()).find((x) => !/^(HC |Hardcore|Standard)/.test(x.id))?.id || 'Standard';

// 詞條：分類清單（給網頁）與攤平索引（給搜尋）
export const statList = () => cached('stat-list', DAY, async () => {
  const [en, tw] = await official('stats');
  const zh = new Map(), zhOpt = new Map(), zhLabel = new Map();
  for (const g of tw) { zhLabel.set(g.id, g.label); for (const e of g.entries) { zh.set(e.id, e.text); for (const o of e.option?.options || []) zhOpt.set(e.id + '|' + o.id, o.text); } }
  return en.map((g) => ({
    id: g.id, label: g.label, zh: zhLabel.get(g.id) || null,
    entries: g.entries.map((e) => ({ id: e.id, en: e.text, zh: zh.get(e.id) || null,
      ...(e.option?.options ? { options: e.option.options.map((o) => ({ id: o.id, en: o.text, zh: zhOpt.get(e.id + '|' + o.id) || null })) } : {}) })),
  }));
}, true);
let idx = null;
export async function statIndex() {
  const src = await statList();
  if (idx?.src !== src) { const list = src.flatMap((g) => g.entries.map((e) => ({ id: e.id, type: e.id.split('.')[0], en: e.en, zh: e.zh, option: e.options ? true : undefined }))); idx = { src, list, by: new Map(list.map((s) => [s.id, s])) }; }
  return idx;
}
const norm = (s) => (s || '').toLowerCase().replace(/[+#%\-]/g, ' ').replace(/\s+/g, ' ').trim();
export async function searchStats(text, type, limit = 15) {
  const q = norm(text), terms = q.split(' ').filter(Boolean), hits = [];
  for (const s of (await statIndex()).list) {
    if (type && s.type !== type) continue;
    const en = norm(s.en), zh = norm(s.zh);
    if (!terms.every((t) => en.includes(t) || zh.includes(t))) continue;
    let score = Math.min(en.length, zh.length || 999);
    if (en.includes(q) || zh.includes(q)) score -= 100;
    if (s.type === 'pseudo') score -= 20;
    if (s.type === 'explicit') score -= 10;
    hits.push([score, s]);
  }
  hits.sort((a, b) => a[0] - b[0]);
  return { total: hits.length, results: hits.slice(0, limit).map(([, s]) => s) };
}

// 底子與傳奇。中英清單筆數一樣時才對得起來，對不起來就只有英文
export const itemList = () => cached('item-list', DAY, async () => {
  const [en, tw] = await official('items');
  return en.map((g) => {
    const t = tw.find((x) => x.id === g.id), same = t && t.entries.length === g.entries.length;
    return { id: g.id, label: g.label, zh: t?.label || null,
      entries: g.entries.map((e, i) => {
        const z = same ? t.entries[i] : null;
        const x = { type: e.type, type_zh: z?.type && z.type !== e.type ? z.type : undefined };
        if (e.name) { x.name = e.name; x.name_zh = z?.name && z.name !== e.name ? z.name : undefined; }
        if (e.flags?.unique) x.unique = true;
        return x;
      }) };
  });
}, true);
const GEAR = ['accessory', 'armour', 'weapon', 'jewel', 'flask'];
export const gearList = async () => (await itemList()).filter((c) => GEAR.includes(c.id)).flatMap((c) => c.entries);

export const rawFilters = () => cached('filters', DAY, () => tradeFetch(TRADE + '/api/trade2/data/filters'), true);
export async function filterDefs() {
  const en = await rawFilters();
  const tw = await cached('filters-tw', DAY, () => tradeFetch(TRADE_TW + '/api/trade2/data/filters'), true).catch(() => ({ result: [] }));
  const zh = new Map();
  for (const g of tw.result || []) {
    zh.set(g.id, g.title);
    for (const f of g.filters || []) { zh.set(g.id + '.' + f.id, f.text); for (const o of f.option?.options || []) zh.set(g.id + '.' + f.id + '=' + o.id, o.text); }
  }
  return (en.result || []).filter((g) => g.id !== 'status_filters').map((g) => ({
    id: g.id, title: zh.get(g.id) || g.title || g.id, title_en: g.title,
    filters: (g.filters || []).map((f) => ({
      id: f.id, text: zh.get(g.id + '.' + f.id) || f.text || f.id, en: f.text,
      options: f.option ? (f.option.options || []).map((o) => ({ id: o.id, text: zh.get(g.id + '.' + f.id + '=' + o.id) || o.text, en: o.text })) : undefined,
    })),
  }));
}
export const categories = async () => (await filterDefs()).find((g) => g.id === 'type_filters')?.filters.find((f) => f.id === 'category')?.options.filter((o) => o.id) || [];

// ---------- poe.ninja（不花官方額度） ----------
const NINJA = 'https://poe.ninja/poe2/api/economy/';
const EXCHANGE = ['Currency', 'Fragments', 'Runes', 'Essences', 'Ritual', 'Expedition', 'Delirium', 'Breach', 'Abyss', 'UncutGems', 'Verisium', 'Forgemarks', 'SoulCores', 'Idols', 'Waystones', 'Vaal'];
const UNIQUES = ['UniqueWeapons', 'UniqueArmours', 'UniqueAccessories', 'UniqueJewels', 'UniqueFlasks'];
const FRESH = 20000; // 查詢前更新：20 秒內剛抓過的才沿用（避免連按時重複抓）
const ninjaKey = (league, type) => 'ninja-' + league + '-' + type;
const ninja = (league, path, type, maxAge = 1800000) => cached(ninjaKey(league, type), maxAge, () => tradeFetch(`${NINJA}${path}?league=${encodeURIComponent(league)}&type=${type}${maxAge === FRESH ? "&v=" + Date.now() : ""}`), true); // v：略過 poe.ninja 的 CDN 快取
const settled = async (types, f) => (await Promise.allSettled(types.map(f))).map((r) => r.status === 'fulfilled' ? r.value : null);

const perDivine = new Map(); // 聯盟 → 1 div 是幾 ex（最近一次的匯率）
const sig = (x) => x >= 100 ? Math.round(x) : x >= 0.1 ? Math.round(x * 100) / 100 : Number(x.toPrecision(2));
export async function rates(league) {
  const d = await ninja(league, 'exchange/current/overview', 'Currency');
  const r = d.core?.rates || {};
  if (!r.exalted) throw new Error('poe.ninja 沒有匯率');
  perDivine.set(league, r.exalted);
  return { exalted: r.exalted, chaos: r.chaos };
}
// 顯示用：一律以神聖石為主。內部仍用 ex 存。不到 0.1 div 的在括號補 ex；還沒有匯率才只寫 ex
export const toDiv = (ex, league) => ex != null && perDivine.has(league) ? sig(ex / perDivine.get(league)) : null;
export function money(ex, league) {
  if (ex == null) return '？';
  const d = toDiv(ex, league), e = sig(ex) + ' ex';
  return d == null ? e : d < 0.1 ? `${d} div（${e}）` : d + ' div';
}
// 可兌換物品的價格：id -> { name, ex, change }
export async function exchangePrices(league) {
  const { exalted } = await rates(league), out = {};
  for (const d of await settled(EXCHANGE, (t) => ninja(league, 'exchange/current/overview', t))) {
    const names = new Map([...(d?.items || []), ...(d?.core?.items || [])].map((i) => [i.id, i]));
    for (const l of d?.lines || []) if (l.primaryValue != null) out[l.id] ||= { name: names.get(l.id)?.name || l.id, image: names.get(l.id)?.image, ex: l.primaryValue * exalted, change: l.sparkline?.totalChange };
  }
  out.divine = { ...out.divine, name: 'Divine Orb', ex: exalted };
  out.exalted = { ...out.exalted, name: 'Exalted Orb', ex: 1 };
  return out;
}
export async function exValues(league) { // 物品標價換算成 Exalted 用
  return Object.fromEntries(Object.entries(await exchangePrices(league)).map(([k, v]) => [k, v.ex]));
}
export async function uniquePrices(league) {
  const { exalted } = await rates(league), out = {};
  for (const d of await settled(UNIQUES, (t) => ninja(league, 'stash/current/item/overview', t))) for (const l of d?.lines || []) {
    if (l.primaryValue == null || !l.name) continue;
    (out[l.name] ||= []).push({ base: l.baseType, ex: l.primaryValue * exalted, change: l.sparkline?.totalChange ?? l.sparkLine?.totalChange, count: l.listingCount, icon: l.icon, variant: l.variant, corrupted: l.corrupted });
  }
  return out;
}
// 給人看之前先更新：只重抓匯率 + 這次要看的那一類。抓不到就沿用舊的。回傳資料時間（ISO）
async function refresh(league, path, types, has) {
  const found = [];
  for (const t of types) { const d = await ninja(league, path, t).catch(() => null); if (d && has(d)) { found.push(t); break; } }
  const want = [['exchange/current/overview', 'Currency'], ...found.filter((t) => t !== 'Currency').map((t) => [path, t])];
  await Promise.allSettled(want.map(([p, t]) => ninja(league, p, t, FRESH)));
  const times = want.map(([, t]) => { const m = mem.get(ninjaKey(league, t)); return m && !m.old ? m.t : null; });
  return times.every(Boolean) ? new Date(Math.min(...times)).toISOString() : null;
}
export const refreshRates = (league, id) => refresh(league, 'exchange/current/overview', id ? EXCHANGE : [], (d) => (d.lines || []).some((l) => l.id === id));
export const refreshUnique = (league, name) => refresh(league, 'stash/current/item/overview', UNIQUES, (d) => (d.lines || []).some((l) => l.name === name));
export const warm = async () => { await Promise.all([statList(), itemList(), filterDefs(), leagues()]); const lg = await defaultLeague(); await exchangePrices(lg); await uniquePrices(lg); };
