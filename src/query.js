// 組搜尋條件：從 Discord 選項、或從遊戲內 Ctrl+C 的物品文字
import { categories, gearList, searchStats, statIndex, statList } from './data.js';
import { cut } from './core.js';
import { KEY_STAT } from './items.js';

const MAX_EXPAND = 2; // 沒登入時官方限制複雜度：實測 2 條展開 + 3 條可以，3 條展開會回 Query is too complex
const VARIANTS = ['desecrated', 'fractured', 'crafted'];
const both = (zh, en) => zh && en && zh !== en ? `${zh}｜${en}` : (zh || en || '');
const hit = (q, ...s) => q.toLowerCase().split(/\s+/).filter(Boolean).every((t) => s.some((x) => x && x.toLowerCase().includes(t)));
export const shortStat = (s) => (s.zh || s.en).replace(/\s*\((Local|部分)\)/gi, '').replace(/\+?#%?/g, '').replace(/\s+/g, ' ').trim();
export const COMMON_STATS = ['explicit.stat_3299347043', 'pseudo.pseudo_total_elemental_resistance', 'pseudo.pseudo_total_fire_resistance', 'pseudo.pseudo_total_cold_resistance',
  'pseudo.pseudo_total_lightning_resistance', 'pseudo.pseudo_total_chaos_resistance', 'explicit.stat_2162097452', 'explicit.stat_3981240776', 'explicit.stat_770672621',
  'explicit.stat_1589917703', 'explicit.stat_3091578504', 'explicit.stat_328541901', 'pseudo.pseudo_total_strength', 'implicit.stat_1416292992', 'implicit.stat_1058934731'];

// ---------- Discord 自動完成（最多 25 個，名稱和值各 100 字內） ----------
export async function suggest(kind, text) {
  const q = String(text || '').trim();
  if (kind === 'category') return (await categories()).filter((o) => hit(q, o.text, o.en, String(o.id))).slice(0, 25).map((o) => ({ name: cut(both(o.text, o.en), 100), value: String(o.id) }));
  if (kind === 'item') return (await gearList()).filter((e) => hit(q, e.name, e.name_zh, e.type, e.type_zh)).sort((a, b) => !!b.unique - !!a.unique).slice(0, 25).map((e) => e.unique
    ? { name: cut(`【傳奇】${both(e.name_zh, e.name)}（${e.type}）`, 100), value: `u|${e.name}|${e.type}`.slice(0, 100) }
    : { name: cut(both(e.type_zh, e.type), 100), value: `b|${e.type}`.slice(0, 100) });
  const { by } = await statIndex(), tz = new Map((await statList()).map((g) => [g.id, g.zh || g.label]));
  const list = !q ? COMMON_STATS.map((id) => by.get(id)).filter(Boolean)
    : (await searchStats(q, undefined, 200)).results.filter((s) => !(VARIANTS.includes(s.type) && by.has('explicit.' + s.id.slice(s.id.indexOf('.') + 1)))); // 褻瀆／破裂／工藝會自動一起算
  return list.slice(0, 25).map((s) => ({ name: cut(`[${tz.get(s.type) || s.type}] ${both(s.zh, s.en)}`, 100), value: s.id }));
}

// 詞條條件 → 官方 stats 群組。前 2 條隨機詞綴會連褻瀆／破裂／工藝版本一起找，其餘只比對一般版本
function statGroups(list, by) {
  const groups = [], and = [], plain = [];
  for (const { id, min, label } of list) {
    const mk = (x) => min != null ? { id: x, value: { min } } : { id: x };
    const vs = id.startsWith('explicit.') ? VARIANTS.map((t) => t + id.slice(8)).filter((x) => by.has(x)) : [];
    if (vs.length && groups.length < MAX_EXPAND) groups.push({ type: 'count', value: { min: 1 }, filters: [id, ...vs].map(mk) });
    else { and.push(mk(id)); if (vs.length) plain.push(label); }
  }
  if (and.length || !groups.length) groups.push({ type: 'and', filters: and });
  return { groups, plain };
}
export const direct = (query) => ({ query: { ...query, status: { option: 'securable' } }, sort: { price: 'asc' } }); // 只看直購

// o: { category, item, stat1, min1, … } → { query, title, parts, plain, unique }
export async function fromOptions(o) {
  const query = {}, title = [], stats = [], used = new Set();
  let unique = null;
  if (!o.category && !o.item) throw new Error('請選「類別」或「物品」，或直接貼官方市集連結');
  if (o.item) {
    const found = (await gearList()).find((e) => (e.unique ? `u|${e.name}|${e.type}` : `b|${e.type}`).slice(0, 100) === o.item);
    if (!found) throw new Error('「物品」請從跳出的選單點選，不能只打字');
    query.type = found.type;
    if (found.unique) { query.name = found.name; unique = found; }
    title.push(found.unique ? found.name : found.type);
  }
  if (o.category) {
    const c = (await categories()).find((x) => String(x.id) === o.category);
    if (!c) throw new Error('「類別」請從跳出的選單點選，不能只打字');
    query.filters = { type_filters: { filters: { category: { option: c.id } } } };
    if (!o.item) title.push(c.text || c.en);
  }
  const { by } = await statIndex();
  for (let i = 1; i <= 5; i++) {
    const id = o['stat' + i], min = o['min' + i];
    if (!id) { if (min != null) throw new Error(`填了「最小${i}」但沒有選「詞條${i}」`); continue; }
    const s = by.get(id);
    if (!s) throw new Error(`「詞條${i}」請從跳出的選單點選，不能只打字`);
    if (used.has(id)) throw new Error(`「詞條${i}」和前面重複了`);
    used.add(id);
    stats.push({ id, min, label: shortStat(s) });
  }
  const g = statGroups(stats, by);
  query.stats = g.groups;
  return { query, title: title.join(' '), parts: stats.map((s) => s.label + (s.min != null ? ` ≥ ${s.min}` : '')), plain: g.plain, unique: stats.length ? null : unique };
}
// 從現成的條件產生簡短說明（貼連結時用）
export async function describe(query) {
  const { by } = await statIndex(), parts = [];
  const cat = query.filters?.type_filters?.filters?.category?.option;
  const c = cat && (await categories()).find((x) => x.id === cat);
  const name = typeof query.name === 'object' ? query.name?.option : query.name, type = typeof query.type === 'object' ? query.type?.option : query.type;
  for (const g of query.stats || []) {
    if (g.disabled) continue;
    const fs = (g.filters || []).filter((f) => !f.disabled), seen = new Set();
    for (const f of fs) {
      const s = by.get(String(f.id).split('|')[0]), label = s ? shortStat(s) : f.id;
      if (seen.has(label)) continue; seen.add(label);
      parts.push((g.type === 'not' ? '沒有 ' : '') + label + (f.value?.min != null ? ` ≥ ${f.value.min}` : ''));
    }
  }
  return { title: name || type || c?.text || c?.en || '自訂條件', parts };
}

// ---------- 遊戲內複製的物品文字（英文或繁中） ----------
const CLASS = { 'Wands': 'weapon.wand', 'Bows': 'weapon.bow', 'Crossbows': 'weapon.crossbow', 'Quarterstaves': 'weapon.warstaff', 'Staves': 'weapon.staff', 'Sceptres': 'weapon.sceptre', 'Spears': 'weapon.spear', 'Flails': 'weapon.flail',
  'Talismans': 'weapon.talisman', 'Claws': 'weapon.claw', 'Daggers': 'weapon.dagger', 'One Hand Swords': 'weapon.onesword', 'One Hand Axes': 'weapon.oneaxe', 'One Hand Maces': 'weapon.onemace', 'Two Hand Swords': 'weapon.twosword', 'Two Hand Axes': 'weapon.twoaxe', 'Two Hand Maces': 'weapon.twomace',
  'Helmets': 'armour.helmet', 'Body Armours': 'armour.chest', 'Gloves': 'armour.gloves', 'Boots': 'armour.boots', 'Quivers': 'armour.quiver', 'Shields': 'armour.shield', 'Foci': 'armour.focus', 'Bucklers': 'armour.buckler',
  'Amulets': 'accessory.amulet', 'Belts': 'accessory.belt', 'Rings': 'accessory.ring', 'Jewels': 'jewel', 'Life Flasks': 'flask.life', 'Mana Flasks': 'flask.mana', 'Charms': 'flask.charm', 'Waystones': 'map.waystone', 'Tablet': 'map.tablet', 'Relics': 'sanctum.relic' };
const RARITY = { Normal: 'normal', Magic: 'magic', Rare: 'rare', Unique: 'unique', Currency: 'currency', Gem: 'gem', 普通: 'normal', 魔法: 'magic', 稀有: 'rare', 傳奇: 'unique', 通貨: 'currency', 寶石: 'gem' };
export const ITEM_TAGS = [[/\((implicit|固定|固性)\)/i, 'implicit'], [/\((rune|符文|增幅)\)/i, 'rune'], [/\((enchant|附魔)\)/i, 'enchant'], [/\((crafted|工藝|已工藝)\)/i, 'crafted'], [/\((desecrated|褻瀆)\)/i, 'desecrated'], [/\((fractured|破裂)\)/i, 'fractured']];
const NUM = /[+-]?\d+(?:\.\d+)?/g;
const key = (s) => s.toLowerCase().replace(/\((local|部分)\)/g, '').replace(/[+-]?(?:\d+(?:\.\d+)?|#)/g, '#').replace(/[\s,，。.、]+/g, '');
let tpl = null;
async function templates() {
  const idx = await statIndex();
  if (tpl?.idx === idx) return tpl.map;
  const map = new Map();
  for (const s of idx.list) {
    if (['pseudo', 'sanctum', 'skill'].includes(s.type)) continue;
    for (const t of new Set([s.en, s.zh])) if (t) {
      const slots = (t.match(/#|\d+(?:\.\d+)?/g) || []).map((x) => x === '#'); // 哪幾個數字是變數
      const k = key(t); if (!map.has(k)) map.set(k, []);
      map.get(k).push({ s, slots, local: /\((local|部分)\)/i.test(t), lines: t.split('\n').length });
    }
  }
  tpl = { idx, map };
  return map;
}
const FLIP = [[/reduced/i, 'increased'], [/less/i, 'more'], [/減少/, '增加']];
function matchLine(map, line, type, isLocal) {
  const find = (l, sign) => {
    const c = map.get(key(l)); if (!c) return null;
    const rank = (x) => (x.s.type === type ? 4 : x.s.type === 'explicit' ? 2 : 0) + (x.local === isLocal ? 1 : 0);
    const best = c.slice().sort((a, b) => rank(b) - rank(a))[0];
    const nums = (l.match(NUM) || []).map(Number).filter((_, i) => best.slots[i]);
    return { id: best.s.id, stat: best.s, text: line, value: nums.length ? sign * nums.reduce((a, b) => a + b, 0) / nums.length : null, type };
  };
  let r = find(line, 1);
  for (const [re, to] of FLIP) if (!r && re.test(line)) r = find(line.replace(re, to), -1);
  return r;
}

export async function parseItem(text) {
  const raw = String(text).replace(/\r/g, '').split('\n').map((l) => l.trim());
  const start = raw.findIndex((l) => /^(Item Class|物品種類|物品類別|Rarity|稀有度)\s*[:：]/.test(l));
  if (start < 0) throw new Error('看不懂這段文字。請在遊戲裡把滑鼠移到物品上按 Ctrl+C，再整段貼上（要包含「稀有度」那一行）');
  const L = raw.slice(start), after = (l) => l.replace(/^[^:：]*[:：]\s*/, '');
  const find = (re) => { const l = L.find((x) => re.test(x)); return l ? after(l) : null; };
  const klass = find(/^(Item Class|物品種類|物品類別)\s*[:：]/), rarity = RARITY[find(/^(Rarity|稀有度)\s*[:：]/)] || 'rare';
  const sep = L.findIndex((l) => /^-{4,}$/.test(l));
  const head = L.slice(0, sep < 0 ? 3 : sep).filter((l) => l && !/^(Item Class|物品種類|物品類別|Rarity|稀有度)\s*[:：]/.test(l));
  const gear = await gearList(), cats = await categories();
  const out = { klass, rarity, name: head[0] || '', base: head[1] || head[0] || '', stats: [], props: {}, corrupted: L.some((l) => /^(Corrupted|已汙染|已污染)$/.test(l)) };
  // 類別：先用英文分類，再用中文分類名稱，最後看底子
  out.category = CLASS[klass] || cats.find((c) => c.text === klass || c.en === klass)?.id || cats.find((c) => klass && c.text && klass.includes(c.text) && String(c.id).includes('.'))?.id || null;
  const baseHit = gear.filter((e) => !e.unique && [e.type, e.type_zh].some((t) => t && (out.base === t || out.base.endsWith(' ' + t) || (rarity === 'magic' && out.base.includes(t))))).sort((a, b) => b.type.length - a.type.length)[0];
  out.type = baseHit?.type || null;
  if (rarity === 'unique') { const u = gear.find((e) => e.unique && [e.name, e.name_zh].includes(out.name)); if (u) { out.unique = u; out.type = u.type; } }
  const n = (re) => { const v = find(re); return v == null ? null : Number((v.replace(/,/g, '').match(/\d+(?:\.\d+)?/) || [])[0]); };
  const dmg = (re) => { const v = find(re); return v ? [...v.replace(/,/g, '').matchAll(/(\d+)\s*[-–]\s*(\d+)/g)].reduce((a, m) => a + (Number(m[1]) + Number(m[2])) / 2, 0) : 0; };
  out.ilvl = n(/^(Item Level|物品等級)\s*[:：]/);
  const aps = n(/^(Attacks per Second|每秒攻擊次數)\s*[:：]/);
  if (aps) {
    const p = dmg(/^(Physical Damage|物理傷害)\s*[:：]/) * aps;
    const e = ['Elemental Damage|元素傷害', 'Fire Damage|火焰傷害', 'Cold Damage|冰冷傷害', 'Lightning Damage|閃電傷害'].reduce((a, x) => a + dmg(new RegExp(`^(${x})\\s*[:：]`)), 0) * aps;
    Object.assign(out.props, { pdps: Math.round(p), dps: Math.round(p + e) });
  }
  for (const [k, re] of [['ar', /^(Armour|護甲)\s*[:：]/], ['ev', /^(Evasion Rating|閃避值|閃避)\s*[:：]/], ['es', /^(Energy Shield|能量護盾)\s*[:：]/], ['spirit', /^(Spirit|精魂)\s*[:：]/]]) { const v = n(re); if (v) out.props[k] = v; }

  const map = await templates(), isLocal = /^(weapon|armour)/.test(out.category || '');
  const body = L.slice(sep + 1).map((l) => l.replace(/(\d)\([-\d.]+[-–][-\d.]+\)/g, '$1').replace(/\s+[—–-]+\s+(Unscalable Value|無法調整數值).*$/i, ''));
  for (let i = 0; i < body.length; i++) {
    if (!body[i] || /^-{4,}$/.test(body[i]) || /^\{/.test(body[i]) || /^(Requires|需求|Item Level|物品等級|Sockets|插槽|Quality|品質)/.test(body[i])) continue;
    for (const span of [3, 2, 1]) {
      const lines = body.slice(i, i + span);
      if (lines.length < span || lines.some((l) => !l || /^-{4,}$/.test(l))) continue;
      const joined = lines.join('\n'), tag = ITEM_TAGS.find(([re]) => re.test(joined));
      const clean = ITEM_TAGS.reduce((s, [re]) => s.replace(new RegExp(re.source, 'gi'), ''), joined).trim();
      const m = matchLine(map, clean, tag ? tag[1] : 'explicit', isLocal);
      if (m) { out.stats.push(m); i += span - 1; break; }
    }
  }
  if (!out.category && !out.type) throw new Error('認不出這件物品的類別。可以改用 /price 的「類別」選單，或貼官方市集連結');
  return out;
}

// 物品 → 可勾選的條件清單。on = 預設拿來比對的
const EXTRA_KEY = /Minion|召喚物|Level of all|技能等級|Spirit|精魂|Movement Speed|移動速度|Critical|暴擊|Charm Slot|護符欄|Rarity of Items|物品稀有度|Attack Speed|攻擊速度|Cast Speed|施法速度/i;
export async function criteriaOf(it) {
  const list = [], { by } = await statIndex(), weapon = !!it.props.dps;
  const add = (c) => list.push({ on: false, ...c, key: String(list.length) });
  if (weapon) add(it.props.pdps >= it.props.dps * 0.6 ? { kind: 'equip', id: 'pdps', label: '物理 DPS', value: it.props.pdps, on: true } : { kind: 'equip', id: 'dps', label: '總 DPS', value: it.props.dps, on: true });
  if (it.rarity !== 'unique') for (const [k, label] of [['ar', '護甲'], ['ev', '閃避'], ['es', '能量護盾']]) if (it.props[k]) add({ kind: 'equip', id: k, label, value: it.props[k], on: it.props[k] >= 100 });
  if (it.props.spirit && /sceptre/.test(it.category || '')) add({ kind: 'equip', id: 'spirit', label: '精魂', value: it.props.spirit, on: true });
  if (it.rarity !== 'unique') {
    const sum = (re, mult = () => 1) => it.stats.reduce((a, s) => a + (re.test(s.stat.en) && s.value ? s.value * mult(s.stat.en) : 0), 0);
    const life = sum(/^\+?# to maximum Life$/i), chaos = sum(/^\+?#% to (.+ and )?Chaos Resistances?$/i);
    const ele = sum(/^\+?#% to (all Elemental|(Fire|Cold|Lightning)( and .+)?) Resistances?$/i, (t) => /all Elemental/.test(t) ? 3 : /(Fire|Cold|Lightning) and (Fire|Cold|Lightning)/.test(t) ? 2 : 1);
    if (life) add({ kind: 'stat', id: 'pseudo.pseudo_total_life', label: '總生命', value: life, on: true });
    if (ele) add({ kind: 'stat', id: 'pseudo.pseudo_total_elemental_resistance', label: '元素抗合計', value: ele, on: true });
    if (chaos) add({ kind: 'stat', id: 'pseudo.pseudo_total_chaos_resistance', label: '混沌抗', value: chaos, on: true });
  }
  const covered = (s) => it.rarity !== 'unique' && /to maximum Life$|to .*Resistances?$/i.test(s.stat.en) && !/Maximum .*Resistance|Minion|Enem/i.test(s.stat.en);
  const local = (s) => (weapon && /Physical Damage|Attack Speed|Adds # to #|Elemental Damage/i.test(s.stat.en) && !/Minion|Spell|Skill/i.test(s.stat.en)) || (/^armour/.test(it.category || '') && /^\+?#%?( to| increased).*(Armour|Evasion|Energy Shield)/i.test(s.stat.en) && !/Recharge/i.test(s.stat.en));
  const seen = new Set();
  const rest = it.stats.filter((s) => !['rune', 'enchant'].includes(s.type) && !covered(s) && !seen.has(s.id) && seen.add(s.id) && by.has(s.id));
  const rank = (s) => (local(s) ? 9 : EXTRA_KEY.test(s.stat.en) ? 0 : KEY_STAT.some((re) => re.test(s.stat.en)) ? 1 : 5) + (s.type === 'implicit' ? 6 : 0);
  rest.sort((a, b) => rank(a) - rank(b));
  for (const s of rest) add({ kind: 'stat', id: s.id, label: shortStat(s.stat), value: s.value, on: it.rarity !== 'unique' && rank(s) <= 1 && list.filter((c) => c.on).length < 5 });
  return list.slice(0, 25);
}
// 勾選的條件 + 寬鬆度（0.85 = 數值打 85 折） → 官方條件
export async function fromCriteria(it, list, tol) {
  const { by } = await statIndex(), query = {}, filters = {}, stats = [], parts = [];
  const lower = (v) => v == null ? undefined : v < 0 ? v : v <= 5 ? Math.round(v) : Math.floor(v * tol);
  if (it.rarity === 'unique') { if (it.unique) { query.name = it.unique.name; query.type = it.unique.type; } }
  else if (!it.category && it.type) query.type = it.type;
  const tf = {};
  if (it.category && !it.unique) tf.category = { option: it.category };
  tf.rarity = { option: it.rarity === 'unique' ? 'unique' : 'nonunique' };
  filters.type_filters = { filters: tf };
  if (it.corrupted) filters.misc_filters = { filters: { corrupted: { option: 'true' } } };
  for (const c of list.filter((x) => x.on)) {
    const min = lower(c.value);
    if (c.kind === 'equip') ((filters.equipment_filters ||= { filters: {} }).filters)[c.id] = { min };
    else stats.push({ id: c.id, min, label: c.label });
    parts.push(c.label + (min != null ? ` ≥ ${min}` : ''));
  }
  query.filters = filters;
  query.stats = statGroups(stats, by).groups;
  return { query, parts, title: it.unique?.name || (it.rarity === 'unique' ? it.name : it.base) };
}
