// 物品資料整理：官方市集的物品 JSON → 精簡格式
import { tradeLink } from './links.js';

export const clean = (s) => String(s).replace(/\[([^|\]]+)\|([^\]]+)\]/g, '$2').replace(/\[([^\]]+)\]/g, '$1');
// 詞綴可能是字串，也可能是 { description, domain, flags, mods:[{tier}] } 物件
export function modText(m) {
  if (typeof m === 'string') return clean(m);
  let s = clean(m?.description ?? JSON.stringify(m));
  const tiers = (m?.mods || []).map((x) => x.tier).filter(Boolean);
  if (tiers.length) s += ` (${tiers.join('/')})`;
  if (m?.flags?.crafted || m?.domain === 'crafted') s += ' [crafted]';
  if (m?.flags?.fractured) s += ' [fractured]';
  if (m?.flags?.desecrated || m?.domain === 'desecrated') s += ' [desecrated]';
  return s;
}
export const num = (s) => { const m = String(s).match(/[+-]?\d+(?:\.\d+)?/); return m ? Number(m[0]) : null; };
const avgRange = (v) => { const m = String(v).match(/(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)/); return m ? (Number(m[1]) + Number(m[2])) / 2 : 0; };
export const ALL_MOD_KEYS = ['enchantMods', 'runeMods', 'implicitMods', 'explicitMods', 'fracturedMods', 'desecratedMods', 'craftedMods'];
const allMods = (it) => ALL_MOD_KEYS.flatMap((k) => (it[k] || []).map((m) => ({ m, text: clean(typeof m === 'string' ? m : m?.description || '') })));

// 6. 生命、抗性、能量護盾總和（含 implicit、rune、crafted 等全部詞綴）
function totals(it, props) {
  const t = { life: 0, fire_res: 0, cold_res: 0, lightning_res: 0, chaos_res: 0, energy_shield_mods: 0 };
  for (const { text } of allMods(it)) {
    const v = num(text); if (v == null) continue;
    if (/^[+-]?[\d.]+ to maximum Life$/i.test(text)) t.life += v;
    else if (/^[+-]?[\d.]+ to maximum Energy Shield$/i.test(text)) t.energy_shield_mods += v;
    else if (/to all Elemental Resistances$/i.test(text)) { t.fire_res += v; t.cold_res += v; t.lightning_res += v; }
    else if (/^[+-]?[\d.]+% to (.+) Resistances?$/i.test(text) && !/Maximum/i.test(text)) {
      const what = text.match(/% to (.+) Resistances?$/i)[1].toLowerCase();
      if (what.includes('fire')) t.fire_res += v;
      if (what.includes('cold')) t.cold_res += v;
      if (what.includes('lightning')) t.lightning_res += v;
      if (what.includes('chaos')) t.chaos_res += v;
    }
  }
  t.energy_shield = props.energy_shield ?? t.energy_shield_mods;
  return t;
}

// 5. 武器 DPS / 防具數值（properties 是實際值；extended 的 *_q20 是市集篩選用的 20% 品質值）
export function equipStats(it) {
  const out = {};
  let phys = 0, ele = 0, chaos = 0, aps = null;
  for (const p of it.properties || []) {
    const name = clean(p.name), vals = (p.values || []).map((v) => v[0]);
    if (name === 'Quality') out.quality = num(vals[0]);
    else if (name === 'Physical Damage') phys = avgRange(vals[0]);
    else if (name === 'Elemental Damage' || /^(Fire|Cold|Lightning) Damage$/.test(name)) ele += vals.reduce((a, v) => a + avgRange(v), 0);
    else if (name === 'Chaos Damage') chaos = avgRange(vals[0]);
    else if (name === 'Attacks per Second') aps = num(vals[0]);
    else if (name === 'Critical Hit Chance') out.crit = vals[0];
    else if (name === 'Armour') out.armour = num(vals[0]);
    else if (name === 'Evasion Rating') out.evasion = num(vals[0]);
    else if (name === 'Energy Shield') out.energy_shield = num(vals[0]);
    else if (name === 'Block chance' || name === 'Block Chance') out.block = vals[0];
    else if (name === 'Spirit') out.spirit = num(vals[0]);
  }
  if (aps) {
    const r = (x) => Math.round(x * 10) / 10;
    Object.assign(out, { aps, pdps: r(phys * aps), edps: r(ele * aps), chaos_dps: chaos ? r(chaos * aps) : undefined, dps: r((phys + ele + chaos) * aps) });
  }
  const x = it.extended || {};
  if (x.pdps != null || x.dps != null) Object.assign(out, { pdps_q20: x.pdps, edps_q20: x.edps, dps_q20: x.dps });
  if (x.ar != null || x.ev != null || x.es != null) Object.assign(out, { armour_q20: x.ar, evasion_q20: x.ev, energy_shield_q20: x.es });
  return out;
}

// 7. 只搜得到這一件的篩選條件（Item Type + 2–3 條 min=max 的 stat）
export const KEY_STAT = [/maximum Life$/i, /Resistances?$/i, /maximum Energy Shield$/i, /increased Physical Damage$/i, /Attack Speed$/i, /Critical/i, /Spirit$/i, /Movement Speed$/i, /to (Strength|Dexterity|Intelligence|all Attributes)$/i, /Charm Slot/i];
const PRICE_OPTIONS = new Set(['aug', 'transmute', 'exalted', 'regal', 'chaos', 'vaal', 'alch', 'divine', 'annul', 'mirror']); // 官方價格篩選能指定的通貨
// 有給 listing 就再加上賣家、直購和價格，打開官方市集只剩這一件。價格只設上限，賣家降價後連結還能用
export function exactFilter(it, league, listing) {
  const cands = [];
  for (const { m, text } of allMods(it)) {
    if (typeof m !== 'object' || !m.hash) continue;
    const nums = text.match(/[+-]?\d+(?:\.\d+)?/g) || [];
    if (!nums.length && m.domain === 'explicit' && m.hash.includes('|')) cands.push({ id: m.hash.replace(/^stat\./, ''), text, prio: -1, implicit: false }); // 沒有數字、選一種的詞綴（例如 Greater Leadership Affinity）：最能分辨是哪一件
    if (nums.length !== 1) continue;
    const prio = KEY_STAT.findIndex((re) => re.test(text));
    cands.push({ id: m.hash.replace(/^stat\./, ''), text, value: Math.abs(Number(nums[0])) * (/^-|reduced/i.test(text) ? -1 : 1), prio: prio < 0 ? 99 : prio, implicit: m.domain === 'implicit' });
  }
  cands.sort((a, b) => a.prio - b.prio || a.implicit - b.implicit);
  const pick = cands.slice(0, 3);
  const query = {
    query: {
      status: { option: 'any' },
      type: it.baseType,
      stats: [{ type: 'and', filters: pick.map((c) => ({ id: c.id, ...(c.value == null ? {} : { value: { min: c.value, max: c.value } }) })) }],
    },
    sort: { price: 'asc' },
  };
  if (it.rarity === 'Unique' && it.name) query.query.name = it.name;
  const seller = listing?.account?.name, price = listing?.price, filters = {}, more = [];
  if (seller) { filters.account = { input: seller }; more.push('Seller Account: ' + seller); }
  if (price?.amount > 0 && PRICE_OPTIONS.has(price.currency)) { filters.price = { max: price.amount, option: price.currency }; more.push('Buyout Price: max ' + price.amount + ' ' + price.currency); }
  if (seller) query.query.filters = { trade_filters: { filters } };
  if (seller && listing.fee != null) query.query.status = { option: 'securable' };
  return {
    english: [ 'Item Type: ' + it.baseType + (query.query.name ? ' (' + query.query.name + ')' : ''), ...pick.map((c) => c.value == null ? c.text : c.text + '  → min ' + c.value + ' / max ' + c.value), ...(seller ? more : []) ],
    query_json: query,
    url: tradeLink(league, query),
  };
}

export function slimItem(r, ctx) {
  const it = r.item || {};
  const l = r.listing || {};
  const mods = {};
  for (const k of ALL_MOD_KEYS) if (it[k]?.length) mods[k.replace('Mods', '')] = it[k].map(modText);
  const online = l.account?.online;
  const eq = equipStats(it);
  const rate = l.price && ctx.ex ? ctx.ex[l.price.currency] : null;
  const instant = l.fee != null; // Instant Buyout 的上架會帶金幣手續費 fee
  return {
    price: l.price ? l.price.amount + ' ' + l.price.currency : '未標價',
    price_ex: rate != null ? Math.round(l.price.amount * rate * 100) / 100 : null,
    price_div: rate != null && ctx.ex.divine ? Number((l.price.amount * rate / ctx.ex.divine).toPrecision(4)) : null,
    instant_buyout: instant,
    name: [it.name, it.typeLine].filter(Boolean).map(clean).join(' ').trim(),
    base: it.baseType,
    rarity: it.rarity,
    ilvl: it.ilvl,
    corrupted: it.corrupted || undefined,
    ...(Object.keys(eq).length ? { stats: eq } : {}),
    totals: totals(it, eq),
    mods,
    seller: l.account?.name,
    seller_character: l.account?.lastCharacterName || null,
    seller_online: !!online,
    seller_status: online ? (online.status || 'online') : 'offline',
    whisper: l.whisper || null,
    listed: l.indexed,
    exact_filter: exactFilter(it, ctx.league, l),
  };
}
