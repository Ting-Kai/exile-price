// 官方市集：搜尋 + 取物品。同條件共用快取；官方鎖住時退回一小時內的舊結果
import { TRADE, stable } from './core.js';
import { tradeFetch } from './limiter.js';
import { exValues } from './data.js';
import { slimItem } from './items.js';
import { searchLink } from './links.js';

const KEEP = 3600000;           // 舊結果留一小時，被鎖時還有東西可以看
const SEARCH_TTL = 5 * 60000;   // 同一組條件 5 分鐘內不重搜
const ITEM_TTL = 5 * 60000;
const searches = new Map(), itemCache = new Map();
const prune = (map) => { const now = Date.now(); for (const [k, v] of map) if (v.t && now - v.t > KEEP) map.delete(k); };

export async function search(league, body, { maxAge = SEARCH_TTL, staleOk = false } = {}) {
  prune(searches);
  const key = league + '|' + stable(body), hit = searches.get(key);
  const age = hit?.t ? Date.now() - hit.t : Infinity;
  if (hit?.p) return { ...(await hit.p), cached: true, age_s: 0 };
  if (age < maxAge) return { ...hit, cached: true, age_s: Math.round(age / 1000) };
  const p = tradeFetch(TRADE + '/api/trade2/search/poe2/' + encodeURIComponent(league), {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }).then((x) => ({ id: x.id, result: x.result || [], total: x.total ?? 0 }));
  p.catch(() => {});
  searches.set(key, { ...hit, p });
  try {
    const v = await p;
    searches.set(key, { ...v, t: Date.now() });
    return { ...v, cached: false, age_s: 0 };
  } catch (e) {
    if (hit) searches.set(key, hit); else searches.delete(key);
    if (staleOk && hit && e.locked) return { ...hit, cached: true, stale: true, age_s: Math.round(age / 1000) };
    throw e;
  }
}
export async function fetchItems(ids, queryId, { maxAge = ITEM_TTL, staleOk = false } = {}) {
  prune(itemCache);
  const need = ids.filter((id) => !(Date.now() - itemCache.get(id)?.t < maxAge));
  let calls = 0;
  try {
    for (let i = 0; i < need.length; i += 10) {
      const f = await tradeFetch(TRADE + '/api/trade2/fetch/' + need.slice(i, i + 10).join(',') + (queryId ? '?query=' + queryId : ''));
      calls++;
      for (const id of need.slice(i, i + 10)) itemCache.delete(id); // 官方沒回 = 已經不在，不能留著舊資料當作還在
      for (const r of f.result || []) if (r?.id) itemCache.set(r.id, { t: Date.now(), r });
    }
  } catch (e) { if (!(staleOk && e.locked && ids.some((id) => itemCache.has(id)))) throw e; }
  return { rows: ids.map((id) => itemCache.get(id)?.r).filter(Boolean), fetch_calls: calls, from_cache: ids.length - need.length };
}

// 一次查價 = 1 次搜尋 + 1 次取物品（10 件以內）
export async function priceCheck(league, body, { limit = 10, offset = 0, maxAge, staleOk } = {}) {
  const s = await search(league, body, { maxAge, staleOk });
  const ids = s.result.slice(offset, offset + limit);
  const ex = await exValues(league).catch((e) => { console.log('換算失敗：', e.message); return null; });
  const f = ids.length ? await fetchItems(ids, s.id, { staleOk }) : { rows: [], fetch_calls: 0, from_cache: 0 };
  return { total: s.total, more: offset + ids.length < s.result.length, cached: s.cached, stale: s.stale, age_s: s.age_s,
    cost: { search: s.cached ? 0 : 1, fetch: f.fetch_calls, items_from_cache: f.from_cache },
    url: searchLink(league, s.id), items: f.rows.filter((r) => r.listing).map((r) => slimItem(r, { league, ex })) };
}
