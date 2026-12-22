// 假的市集和 poe.ninja：不連外網。每次市集請求的時間記到 MOCK_LOG
import fs from 'node:fs';
const J = (o, s = 200, h = {}) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json', ...h } });
const item = (id, i) => ({ id, listing: { indexed: new Date().toISOString(), account: { name: 'seller' + i }, price: { amount: 100 + i * 10, currency: 'exalted' }, fee: 5 }, item: { name: 'Test ' + id, typeLine: 'Sapphire Ring', baseType: 'Sapphire Ring', rarity: 'Rare', ilvl: 80, explicitMods: ['+80 to maximum Life'] } });
let n = 0;
const real = globalThis.fetch;
globalThis.fetch = async (u, o) => {
  u = String(u);
  if (u.startsWith('http://127.0.0.1:')) return real(u, o);
  if (u.includes('www.pathofexile.com')) fs.appendFileSync(process.env.MOCK_LOG, Date.now() + '\n');
  if (process.env.MOCK_429 && u.includes('/search/')) return J({}, 429, { 'retry-after': '600' });
  if (u.includes('/data/leagues')) return J({ result: [{ id: 'Test League', realm: 'poe2' }, { id: 'Standard', realm: 'poe2' }] });
  if (u.includes('/data/stats')) return J({ result: [{ id: 'explicit', label: 'Explicit', entries: [{ id: 'explicit.stat_1', text: '# to maximum Life', type: 'explicit' }] }] });
  if (u.includes('/search/')) return J({ id: 'Q' + n++, result: ['a', 'b'], total: 2 });
  if (u.includes('/fetch/')) return J({ result: u.split('/fetch/')[1].split('?')[0].split(',').map(item) });
  if (u.includes('poe.ninja')) return J({ core: { rates: { exalted: 200, chaos: 20 }, items: [] }, lines: [], items: [] });
  return J({ result: [] });
};
