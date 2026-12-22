// 官方市集網址 ⇄ 搜尋條件。網址最後一段就是 gzip 過的條件，本機就能解開，不花查詢額度
import zlib from 'node:zlib';
import { TRADE, stable } from './core.js';

const base = (league) => `${TRADE}/trade2/search/poe2/${encodeURIComponent(league)}`;
export const searchLink = (league, id) => base(league) + '/' + id; // 搜尋過的：用官方回傳的代碼
export function tradeLink(league, body) { // 還沒搜尋過的：短的用 ?q=，太長（Discord 按鈕上限 512 字）才自己壓縮
  const q = body.query || body, plain = base(league) + '?q=' + encodeURIComponent(JSON.stringify({ query: q }));
  if (plain.length <= 512) return plain;
  const gz = zlib.gzipSync(Buffer.from(stable(q)));
  gz[9] = 3;
  return searchLink(league, gz.toString('base64url'));
}
export function parseLink(text) {
  const m = String(text).match(/https?:\/\/(?:[a-z]{2,3}\.)?(?:www\.)?pathofexile\.(?:com|tw)\/trade2\/(?:search|exchange)\/(?:poe2\/)?([^\/?#\s]+)(?:\/([A-Za-z0-9_-]+))?(?:\/live)?\/?(\?[^#\s]*)?/i);
  if (!m) throw new Error('這不是 PoE2 官方市集的網址（要像 https://www.pathofexile.com/trade2/search/poe2/聯盟/一串代碼）');
  let query;
  try {
    const q = m[3] && new URLSearchParams(m[3]).get('q');
    if (q && q.length < 50000) { const o = JSON.parse(q); query = o.query || o; }
    else if (m[2]) { const o = JSON.parse(zlib.gunzipSync(Buffer.from(m[2], 'base64url'), { maxOutputLength: 200000 }).toString('utf8')); query = o.query || o; }
  } catch { throw new Error('這個市集網址讀不出條件，請在官方市集按一次「搜尋」後再複製網址'); }
  if (!query || typeof query !== 'object' || Array.isArray(query)) throw new Error('網址裡沒有條件，請先在官方市集按「搜尋」再複製網址');
  let league; try { league = decodeURIComponent(m[1]); } catch { league = m[1]; }
  return { league, query };
}
