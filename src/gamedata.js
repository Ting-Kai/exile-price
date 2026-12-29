// 遊戲資料：詞綴、技能寶石、天賦、名詞。來源是 RePoE（直接從遊戲檔匯出，MIT 授權）
// 網站只提供整份檔案，所以抓下來後留一份暫存；每次查之前先看網站是哪一版（30 分鐘內問過就不再問），換版就自動重抓
import path from 'node:path';
import { CACHE, UA, readJson, writeFileAtomic } from './core.js';
import { cached } from './data.js';
import { clean } from './items.js';
import { ITEM_TAGS } from './query.js';

const SITE = 'https://repoe-fork.github.io/poe2/', ZH = 'Traditional%20Chinese/', FORMAT = { passives: 2 }; // 整理方式有改就把那一種加 1，沒寫的是 1
async function get(p, json = true) {
  const r = await fetch(SITE + p, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(90000) });
  if (!r.ok) throw new Error(`遊戲資料網站回應 ${r.status}`);
  return json ? r.json() : r.text();
}
const two = (f) => Promise.all([get(f + '.min.json'), get(ZH + f + '.min.json')]); // [英文, 繁中]
const siteVersion = () => cached('game-version', 1800000, async () => {
  const v = (await get('', false)).match(/PoE2 version ([\d.]+)/)?.[1];
  if (!v) throw new Error('讀不到遊戲資料的版本');
  return v;
});
const mem = new Map(), pending = new Map();
async function section(name) {
  const format = FORMAT[name] || 1, version = await siteVersion().catch(() => null), file = path.join(CACHE, `game-${name}.json`);
  const current = (d) => d?.format === format && (!version || d.version === version); // 網站連不上時先用手上的
  if (current(mem.get(name))) return mem.get(name);
  if (pending.has(name)) return pending.get(name);
  const disk = readJson(file, null);
  if (current(disk)) { mem.set(name, disk); return disk; }
  if (!version) throw new Error('遊戲資料網站連不上，請稍後再試');
  const p = (async () => {
    try {
      const d = { format, version, data: await BUILD[name]() };
      writeFileAtomic(file, JSON.stringify(d));
      mem.set(name, d);
      return d;
    } catch (e) {
      if (disk?.format === format) return { ...disk, old: true };
      throw new Error('遊戲資料抓不下來：' + e.message);
    } finally { pending.delete(name); }
  })();
  pending.set(name, p);
  return p;
}
const from = (d) => ({ source: 'RePoE（遊戲檔匯出）', game_version: d.version, ...(d.old ? { warning: '網站有新版但抓不下來，這是舊版資料' } : {}) });
const missing = (d, what) => new Error(`遊戲資料（版本 ${d.version}）裡找不到${what}。換個說法或英文名再查一次；還是沒有就直接告訴使用者查不到，不要憑記憶回答。`);
const unused = (s) => !s || /DNT|UNUSED|DO NOT USE|PLACEHOLDER|^\.\.\.$/i.test(s);
const low = (s) => String(s || '').toLowerCase().trim();
const label = (x) => [x.zh, x.en].filter(Boolean).join(' ');
function byName(list, q, more = () => []) { // 完全一樣 → 開頭一樣 → 包含
  const t = low(q);
  for (const f of [(n) => n === t, (n) => n.startsWith(t), (n) => n.includes(t)]) {
    const r = list.filter((x) => [x.en, x.zh, ...more(x)].some((n) => n && f(low(n))));
    if (r.length) return r;
  }
  return [];
}
// 玩家常用的簡稱 → 遊戲裡的寫法
const SHORT = [[/火抗/g, '火焰抗性'], [/冰抗/g, '冰冷抗性'], [/(閃電抗|電抗|閃抗)(?!性)/g, '閃電抗性'], [/(混沌抗|混抗)(?!性)/g, '混沌抗性'], [/全抗(?!性)/g, '全 抗性'], [/(跑速|移速)/g, '移動速度'],
  [/攻速/g, '攻擊速度'], [/施速/g, '施法速度'], [/爆擊/g, '暴擊'], [/暴傷/g, '暴擊 傷害'], [/暴率/g, '暴擊 率'], [/(血量|最大血)/g, '最大生命'], [/^血$/g, '生命'], [/能盾/g, '能量護盾']];
const words = (q) => low(SHORT.reduce((s, [a, b]) => s.replace(a, b), String(q))).replace(/[+#%()]/g, ' ').split(/\s+/).filter(Boolean);
const has = (q, ...texts) => { const w = words(q); return w.length > 0 && texts.some((t) => w.every((y) => low(t).includes(y))); };

// ---------- 整理資料：只留用得到的 ----------
const DOMAINS = new Set(['item', 'misc', 'flask', 'area', 'tablet', 'sanctum_relic', 'desecrated']);
const BUILD = {
  async mods() {
    const [m, zm] = await two('mods'), [b, zb] = await two('base_items'), [c, zc] = await two('item_classes');
    const bases = [], implicit = new Set(), mods = {};
    for (const [id, x] of Object.entries(b)) {
      if (!DOMAINS.has(x.domain) || x.release_state !== 'released' || unused(x.name) || !c[x.item_class]?.name || /Logbook/.test(x.item_class)) continue;
      x.implicits.forEach((i) => implicit.add(i));
      bases.push({ en: x.name, zh: zb[id]?.name, cls: x.item_class, tags: x.tags, domain: x.domain, level: x.drop_level, imp: x.implicits });
    }
    for (const [id, x] of Object.entries(m)) {
      const affix = DOMAINS.has(x.domain) && ['prefix', 'suffix', 'corrupted'].includes(x.generation_type);
      if (!x.text || !(affix || implicit.has(id))) continue;
      mods[id] = { gen: x.generation_type, dom: x.domain, fam: x.type, grp: x.groups, lvl: x.required_level, en: x.name, zh: zm[id]?.name, t: clean(x.text), tz: clean(zm[id]?.text || x.text), w: x.spawn_weights.map((s) => [s.tag, s.weight > 0 ? 1 : 0]) };
    }
    return { mods, bases, classes: Object.fromEntries([...new Set(bases.map((x) => x.cls))].map((k) => [k, { en: c[k].name, zh: zc[k]?.name }])) };
  },
  async gems() {
    const [g, zg] = await two('skill_gems'), [k, zk] = await two('skills');
    const title = (q) => clean(q.active_skill?.display_name || '').replace(/\s*[:：]?\s*\{0\}\s*/g, '');
    const text = (o) => Object.values(o || {}).filter(Boolean).map(clean);
    const quality = (q) => (q.static?.quality_stats || []).filter((y) => y.stat).map((y) => clean(y.stat.replace(/\{([^}]+)\}/g, (_, i) => +((y.stats[i] ?? 0) * 20 / 1000).toFixed(2)))); // 資料是每 1000% 品質的數值
    return Object.entries(g).filter(([, x]) => x.base_item.release_state === 'released' && !unused(x.base_item.display_name)).map(([id, x]) => ({
      id, en: x.base_item.display_name, zh: zg[id]?.base_item.display_name, type: x.gem_type, tags: x.tags, tier: x.crafting_level, lineage: x.is_lineage, support: clean(zg[id]?.support_text || x.support_text || ''), best: x.recommended_supports,
      skills: x.grants_skills.filter((i) => k[i]).map((i) => {
        const s = k[i], z = zk[i] || s, sets = z.stat_sets || [];
        return { en: title(s), zh: title(z), desc: clean(z.active_skill?.description || ''), types: s.active_skill?.types, weapons: s.active_skill?.weapon_restrictions, cast: s.cast_time, fixed: s.static,
          parts: sets.map((q, n) => ({ label: q.label?.[1], crit: s.stat_sets[n]?.static?.crit_chance, text: text(q.static?.stat_text), quality: quality(q) })),
          lv: Object.fromEntries(Object.entries(s.per_level).map(([n, l]) => [n, { ...l, text: sets.map((q) => text(q.per_level?.[n]?.stat_text)) }])) };
      }),
    }));
  },
  async terms() {
    const [k, z] = await two('keywords'), tidy = (s) => clean(s || '').replace(/\r/g, '');
    return Object.entries(k).filter(([, x]) => !unused(x.term) && x.definition).map(([id, x]) => ({ en: clean(x.term), zh: clean(z[id]?.term || ''), text: tidy(z[id]?.definition || x.definition), text_en: tidy(x.definition) }));
  },
  async passives() {
    const [t, zt] = await two('passive_skill_trees/Default'), [a, za] = await two('ascendancies'), handlers = await get('stat_value_handlers.min.json');
    const [p1, z1] = await two('stat_translations/stat_descriptions'), [p2, z2] = await two('stat_translations/passive_skill_stat_descriptions');
    const index = (lists, lang) => { const m = new Map(); for (const l of lists) for (const x of l) if (x[lang]) for (const i of x.ids) m.set(i, { ids: x.ids, v: x[lang] }); return m; };
    const en = index([p1, p2], 'English'), zh = index([z1, z2], 'Traditional Chinese'), roots = new Set((t.roots || []).map(String)), out = [];
    for (const [id, x] of Object.entries(t.passives)) {
      if (unused(x.name)) continue;
      const start = x.is_ascendancy_starting_node || roots.has(id), bare = start || !Object.keys(x.stats || {}).length || undefined; // bare：沒有效果文字，只有讀角色的天賦樹才用得到
      const asc = x.ascendancy ? { en: a[x.ascendancy]?.name, zh: za[x.ascendancy]?.name } : null;
      if (asc && unused(asc.en)) continue;
      out.push({ id, bare, en: clean(x.name), zh: clean(zt.passives[id]?.name || ''), kind: start ? '起點' : x.is_jewel_socket ? '珠寶插槽' : x.is_keystone ? '核心天賦' : x.is_notable ? '重要天賦' : '小天賦', asc, t: render(x.stats, en, handlers), tz: render(x.stats, zh, handlers) });
    }
    return out;
  },
};
// 內部數值 → 遊戲裡看到的句子。看不懂的保留原本的代號，不要亂猜
function render(stats, map, handlers) {
  const out = [], done = new Set();
  for (const id of Object.keys(stats)) {
    if (done.has(id)) continue;
    done.add(id);
    const tr = map.get(id), raw = `[${id} ${stats[id]}]`;
    if (!tr) { out.push(raw); continue; }
    tr.ids.forEach((i) => done.add(i));
    const v = tr.ids.map((i) => stats[i] ?? 0);
    const line = tr.v.find((l) => l.condition.every((c, i) => ((c.min == null || v[i] >= c.min) && (c.max == null || v[i] <= c.max)) !== !!c.negated));
    if (!line) continue; // 沒有對應的句子 = 遊戲裡不顯示
    let bad = false;
    const nums = v.map((x, i) => {
      for (const h of line.index_handlers?.[i] || []) {
        const q = handlers[h];
        if (h === 'canonical_stat' || q?.type === 'noop') continue;
        if (q?.type !== 'int') { bad = true; continue; }
        x = x * (q.multiplier ?? 1) / (q.divisor ?? 1) + (q.addend ?? 0);
        if (q.precision != null) x = +x.toFixed(q.precision);
      }
      return +x.toFixed(4);
    });
    out.push(bad ? raw : clean(line.string.replace(/\{(\d+)(?::[^}]*)?\}/g, (_, i) => (line.format[i] === '+#' && nums[i] >= 0 ? '+' : '') + nums[i])));
  }
  return out;
}

// ---------- 詞綴 ----------
const GEN = { prefix: '前綴', suffix: '後綴', corrupted: '汙染' }, ORDER = ['前綴', '後綴', '前綴（褻瀆）', '後綴（褻瀆）', '汙染'];
const ATTR = { str_dex_int_armour: '三屬', str_dex_armour: '力敏', str_int_armour: '力智', dex_int_armour: '敏智', str_armour: '力量', dex_armour: '敏捷', int_armour: '智慧' };
const ALIAS = { 鞋: 'Boots', 靴: 'Boots', 靴子: 'Boots', 頭: 'Helmets', 頭盔: 'Helmets', 帽子: 'Helmets', 身體: 'Body Armours', 衣服: 'Body Armours', 護甲: 'Body Armours', 胸: 'Body Armours', 'body armor': 'Body Armours', chest: 'Body Armours',
  護身符: 'Amulets', 項鏈: 'Amulets', 戒: 'Rings', 手: 'Gloves', 魔杖: 'Wands', 弩: 'Crossbows', focus: 'Foci', 聖物: 'Relics', 地圖: 'Waystones' };
const ODDS = '遊戲檔沒有詞綴出現的機率，官方也沒公開；被問到機率請直接說沒有可靠數據。';
const kindOf = (m) => GEN[m.gen] + (m.dom === 'desecrated' ? '（褻瀆）' : '');
const rolls = (m, b) => { // 第一個符合的標籤決定會不會出現
  if (m.dom !== b.domain && !(m.dom === 'desecrated' && b.domain !== 'flask')) return false;
  for (const [t, w] of m.w) if (b.tags.includes(t)) return !!w;
  return false;
};
const byTier = (mods) => (x, y) => mods[y].lvl - mods[x].lvl || y.localeCompare(x, 'en', { numeric: true }); // 1 階（最高）在前
const singular = (s) => low(s).replace(/(es|s)$/, '');
function findBases(d, q) { // 類別或底子名稱 → 底子清單
  const name = ALIAS[low(q)] || q, t = low(name), base = d.bases.find((b) => [b.en, b.zh].some((x) => low(x) === t));
  const cls = Object.entries(d.classes), named = (f) => cls.some(([, c]) => [c.en, c.zh].some((x) => x && f(x)));
  if (base && !named((x) => low(x) === t || singular(x) === singular(t))) return { bases: [base], label: label(base) };
  for (const f of [(x) => low(x) === t || singular(x) === singular(t), (x) => low(x).includes(t)]) {
    const hit = cls.filter(([, c]) => [c.en, c.zh].some((x) => x && f(x)));
    if (hit.length) return { bases: d.bases.filter((b) => hit.some(([k]) => k === b.cls)), label: hit.map(([, c]) => label(c)).join('、') };
  }
  const some = byName(d.bases, name)[0];
  return some && { bases: [some], label: label(some) };
}
function families(d, bases) { // 每一族詞綴和它的階級；同一類裝備依屬性分開算
  const many = new Set(bases.map((x) => x.cls)).size > 1, variants = new Map(), all = new Map();
  for (const b of bases) {
    if (bases.length > 1 && b.tags.includes('demigods')) continue; // 比賽獎品，不是一般裝備
    const attr = Object.keys(ATTR).find((t) => b.tags.includes(t)), k = b.cls + '|' + (attr || b.tags.filter((t) => /jewel|tower_augment|map_key|relic/.test(t)).join());
    if (!variants.has(k)) variants.set(k, { b, name: [many || !attr ? (attr || many ? d.classes[b.cls].zh : b.zh) : '', attr ? ATTR[attr] : ''].filter(Boolean).join(' ') });
  }
  for (const { b, name } of variants.values()) {
    const fam = new Map();
    for (const [id, m] of Object.entries(d.mods)) if (GEN[m.gen] && rolls(m, b)) { const k = [m.gen, m.dom, m.fam].join('|'); if (!fam.has(k)) fam.set(k, []); fam.get(k).push(id); }
    for (const [k, ids] of fam) { ids.sort(byTier(d.mods)); const key = k + ids; if (!all.has(key)) all.set(key, { ids, on: [] }); all.get(key).on.push(name); }
  }
  return { list: [...all.values()], variants: [...variants.values()].map((v) => v.name) };
}
export async function itemMods({ item, stat, kind, ilvl }) {
  if (!item && !stat) throw new Error('請給 item（裝備類別或底子）或 stat（詞綴文字）');
  const S = await section('mods'), d = S.data;
  const open = (f) => f.ids.map((id, i) => ({ m: d.mods[id], tier: i + 1 })).filter((x) => !ilvl || x.m.lvl <= ilvl);
  const keep = (f) => {
    const m = d.mods[f.ids[0]];
    return (!kind || (kind === 'desecrated' ? m.dom === 'desecrated' : m.gen === kind && m.dom !== 'desecrated')) && (!stat || f.ids.some((i) => has(stat, d.mods[i].tz, d.mods[i].t))) && open(f).length > 0;
  };
  const row = (f, full) => {
    const a = open(f), top = a[0].m;
    return { kind: kindOf(top), text: top.tz, text_en: top.t, tiers: f.ids.length, best_tier: a[0].tier, needs_ilvl: top.lvl, ...(full ? { all_tiers: a.map(({ m, tier }) => ({ tier, name: m.zh || m.en, needs_ilvl: m.lvl, text: m.tz })) } : {}) };
  };
  if (!item) { // 哪些裝備會有這條
    const res = [];
    for (const [k, c] of Object.entries(d.classes)) { const { list, variants } = families(d, d.bases.filter((b) => b.cls === k)); for (const f of list.filter(keep)) res.push({ item: label(c), ...(f.on.length < variants.length ? { only_on: f.on.join('、') } : {}), ...row(f) }); }
    if (!res.length) throw missing(S, `「${stat}」這條詞綴`);
    return { ...from(S), total: res.length, results: res.slice(0, 60), note: ODDS };
  }
  const hit = findBases(d, item);
  if (!hit) throw missing(S, `「${item}」這種裝備`);
  const { list, variants } = families(d, hit.bases), found = list.filter(keep), b = hit.bases[0];
  if (!found.length) throw new Error(`遊戲資料（版本 ${S.version}）裡，${hit.label}${ilvl ? `（物品等級 ${ilvl}）` : ''}沒有符合${stat ? `「${stat}」` : '條件'}的詞綴。可能是自然不會出現，也可能是詞綴的寫法不同；先不給 stat 列出全部確認，再回答使用者。`);
  const order = (f) => ORDER.indexOf(kindOf(d.mods[f.ids[0]]));
  return { ...from(S), item: hit.label, ...(hit.bases.length === 1 ? { base_level: b.level, implicit: b.imp.map((i) => d.mods[i]?.tz).filter(Boolean) } : {}), ...(variants.length > 1 ? { variants } : {}), ...(ilvl ? { ilvl } : {}), total: found.length,
    results: found.sort((x, y) => order(x) - order(y)).map((f) => ({ ...row(f, !!stat && found.length <= 12), ...(f.on.length < variants.length ? { only_on: f.on.join('、') } : {}) })),
    note: '1 階最高。needs_ilvl = 物品等級至少要多少才會出現。褻瀆的詞綴只能從褻瀆取得。' + ODDS };
}

// ---------- 解析物品文字 ----------
const RANGE = /\(([-+]?\d+(?:\.\d+)?)\s*[-–—]\s*([-+]?\d+(?:\.\d+)?)\)|\d+(?:\.\d+)?/g;
const shape = (s) => low(s).replace(RANGE, '#').replace(/[\s,，。.、+\-−:：]+/g, '');
const linesOf = (text) => text.split('\n').map((l) => ({ k: shape(l), r: [...l.matchAll(RANGE)].map((m) => m[1] != null ? [Math.abs(+m[1]), Math.abs(+m[2])].sort((a, b) => a - b) : [+m[0], +m[0]]) }));
const HEAD = /^(Item Class|物品種類|物品類別|Rarity|稀有度)\s*[:：]\s*/, LINE = /^-{4,}$/, EPS = 0.06;
export async function readItem({ text }) {
  const S = await section('mods'), d = S.data, L = String(text).replace(/\r/g, '').split('\n').map((l) => l.trim()), at = L.findIndex((l) => HEAD.test(l));
  if (at < 0) throw new Error('看不懂這段文字。請在遊戲裡把滑鼠移到物品上按 Ctrl+C，整段貼上（要包含「稀有度」那一行）');
  const all = L.slice(at), sep = all.findIndex((l) => LINE.test(l)), head = all.slice(0, sep < 0 ? 4 : sep).filter((l) => l && !HEAD.test(l));
  const field = (re) => all.find((l) => re.test(l))?.replace(/^[^:：]*[:：]\s*/, '');
  const rare = field(/^(Rarity|稀有度)/) || '', rarity = /Magic|魔法/i.test(rare) ? 'magic' : /Rare|稀有/i.test(rare) ? 'rare' : /Unique|傳奇/i.test(rare) ? 'unique' : 'normal';
  if (rarity === 'unique') throw new Error('傳奇裝備的詞綴是固定的，沒有前綴、後綴和階級。查行情請用 unique_prices。');
  const klass = low(field(/^(Item Class|物品種類|物品類別)/)), title = head[1] || head[0] || '';
  const inClass = d.bases.filter((b) => klass && [d.classes[b.cls].en, d.classes[b.cls].zh].some((x) => low(x) === klass));
  const base = (inClass.length ? inClass : d.bases).filter((b) => [b.en, b.zh].some((x) => x && low(title).includes(low(x)))).sort((x, y) => y.en.length - x.en.length)[0];
  if (!base) throw missing(S, `「${title}」這個底子`);

  const ilvl = parseInt(field(/^(Item Level|物品等級)/), 10) || undefined;
  // how：0 = 這個底子會自然出現，1 = 褻瀆，2 = 精髓等特殊來源
  const cands = Object.entries(d.mods).filter(([id, m]) => ['prefix', 'suffix'].includes(m.gen) && (rolls(m, base) || (m.dom === base.domain && /essence/i.test(id))))
    .map(([id, m]) => ({ id, m, how: !rolls(m, base) ? 2 : m.dom === 'desecrated' ? 1 : 0, en: linesOf(m.t), zh: linesOf(m.tz) })).filter((c) => c.how || !ilvl || c.m.lvl <= ilvl);
  const known = new Set(cands.flatMap((c) => [...c.en, ...c.zh].map((l) => l.k)));
  const rows = [], unknown = [], extra = { prefix: 0, suffix: 0 };
  let mark = null; // Ctrl+Alt+C 會在詞綴上一行標示 { 前綴 "名稱" … }，有的話照標示
  for (const raw of all.slice(sep + 1)) {
    if (!raw || LINE.test(raw)) { mark = null; continue; }
    if (/^\{.*\}$/.test(raw)) { mark = { gen: /Prefix|前綴/i.test(raw) ? 'prefix' : /Suffix|後綴/i.test(raw) ? 'suffix' : 'other', name: low(raw.match(/["“「]([^"”」]+)["”」]/)?.[1]) }; continue; }
    const tag = ITEM_TAGS.find(([re]) => re.test(raw))?.[1];
    const t = ITEM_TAGS.reduce((s, [re]) => s.replace(new RegExp(re.source, 'gi'), ''), raw).replace(/(\d)\([-+\d.]+\s*[-–—]\s*[-+\d.]+\)/g, '$1').replace(/\s+[—–]\s+.*$/, '').trim(), k = shape(t);
    const more = /(Prefix|Suffix) Modifiers? allowed|(前綴|後綴).*(允許|上限|數量)|(允許|上限|數量).*(前綴|後綴)/i.test(t) && t.match(/[+-]?\d+/);
    if (more) { extra[/Prefix|前綴/i.test(t) ? 'prefix' : 'suffix'] += Number(more[0]); continue; }
    if (['implicit', 'rune', 'enchant'].includes(tag) || mark?.gen === 'other') continue;
    if (known.has(k)) rows.push({ t, k, v: (t.match(/\d+(?:\.\d+)?/g) || []).map(Number), mark });
    else if (tag || mark) unknown.push(raw);
  }
  const cap = rarity === 'magic' ? 1 : rarity === 'normal' ? 0 : base.domain === 'misc' ? 2 : 3, max = { prefix: cap + extra.prefix, suffix: cap + extra.suffix };

  // 找出一組詞綴，讓每一行的數字都落在範圍內（同一行可能是兩條詞綴加起來的）
  const usable = cands.map((c) => {
    for (const r of [c.en, c.zh]) { const on = r.map((l) => rows.findIndex((x) => x.k === l.k && x.v.length === l.r.length)); if (on.every((i) => i >= 0)) return { ...c, on, r }; }
    return null;
  }).filter(Boolean);
  function solve(level) {
    const list = usable.filter((c) => c.how <= level), found = [];
    const been = new Set();
    (function go(picked) {
      const key = picked.map((c) => c.id).sort().join();
      if (been.has(key) || been.size > 60000 || found.length >= 200) return;
      been.add(key);
      const lo = rows.map((r) => r.v.map(() => 0)), hi = rows.map((r) => r.v.map(() => 0)), hit = rows.map(() => 0), n = { prefix: 0, suffix: 0 };
      for (const c of picked) { n[c.m.gen]++; c.on.forEach((i, j) => { hit[i]++; c.r[j].r.forEach(([a, b], q) => { lo[i][q] += a; hi[i][q] += b; }); }); }
      if (n.prefix > max.prefix || n.suffix > max.suffix || rows.some((r, i) => r.v.some((v, q) => lo[i][q] > v + EPS))) return;
      const todo = rows.findIndex((r, i) => !hit[i] || r.v.some((v, q) => hi[i][q] < v - EPS));
      if (todo < 0) found.push(picked); // 對得上了，但再多一條也可能對得上，所以繼續找
      const mk = rows[todo]?.mark;
      for (const c of list) {
        if ((todo >= 0 && !c.on.includes(todo)) || c.on.some((i) => hit[i] >= 2 || (rows[i].mark && hit[i])) || picked.some((p) => p.m.grp.some((g) => c.m.grp.includes(g)))) continue;
        if (mk && (c.m.gen !== mk.gen || (mk.name && ![low(c.m.en), low(c.m.zh)].includes(mk.name)))) continue;
        go([...picked, c]);
      }
    })([]);
    return found;
  }
  let sols = [];
  for (const level of [0, 1, 2]) if (rows.length && !sols.length) sols = solve(level);
  sols.sort((x, y) => x.length - y.length);

  const tierOf = (c) => {
    if (c.how === 2) return { special: '精髓等特殊來源' };
    const ids = Object.keys(d.mods).filter((i) => { const m = d.mods[i]; return m.gen === c.m.gen && m.dom === c.m.dom && m.fam === c.m.fam && rolls(m, base); }).sort(byTier(d.mods));
    return { tier: ids.indexOf(c.id) + 1, tiers: ids.length };
  };
  const show = (s) => s.slice().sort((x, y) => x.m.gen.localeCompare(y.m.gen)).map((c) => ({ kind: kindOf(c.m), name: c.m.zh || c.m.en, ...tierOf(c), needs_ilvl: c.m.lvl,
    lines: c.on.map((i, j) => ({ text: rows[i].t, range: c.m.tz.split('\n')[j], ...(s.filter((o) => o.on.includes(i)).length > 1 ? { combined: '這行是兩條詞綴加起來的' } : {}) })) }));
  const out = { ...from(S), base: label(base), rarity, ilvl, corrupted: all.some((l) => /^(Corrupted|已汙染|已污染)$/.test(l)) || undefined };
  if (!sols.length) return { ...out, solved: false, lines: rows.map((r) => r.t), unknown_lines: unknown.length ? unknown : undefined, note: rows.length ? '這些詞綴的數值和遊戲資料對不起來，可能有品質或其他加成。請告訴使用者無法判斷，不要猜階級。' : '沒有讀到前綴或後綴。' };
  const left = (g) => { const o = sols.map((s) => Math.max(0, max[g] - s.filter((c) => c.m.gen === g).length)), a = Math.min(...o), b = Math.max(...o); return a === b ? a : `${a}～${b}`; };
  const sure = sols.length === 1;
  return { ...out, solved: true, certain: sure, affixes: show(sols[0]), open_prefixes: left('prefix'), open_suffixes: left('suffix'), ...(sure ? {} : { possibilities: sols.length, other_possibilities: sols.slice(1, 4).map(show) }), unknown_lines: unknown.length ? unknown : undefined,
    note: ['1 階最高。', sure ? '' : '有不只一種拆法，請告訴使用者這是推測；在遊戲裡按 Ctrl+Alt+C 複製會標出前綴後綴，就能確定。', unknown.length ? 'unknown_lines 在遊戲資料裡對不到，空位數可能不準。' : ''].join('') };
}

// ---------- 技能寶石 ----------
const COST = { mana: '魔力', life: '生命', es: '能量護盾', rage: '盛怒', spirit: '精魂' };
const costs = (o) => o && Object.entries(o).map(([k, v]) => `${COST[k.toLowerCase()] || k} ${v}`).join('、');
export async function gemInfo({ name, level }) {
  const S = await section('gems');
  let list = byName(S.data, name);
  if (!list.length) list = byName(S.data, name, (x) => x.skills.flatMap((s) => [s.en, s.zh]));
  if (!list.length) throw missing(S, `「${name}」這顆寶石`);
  const g = list[0], exact = [g.en, g.zh].some((n) => low(n) === low(name)), support = g.type === 'support', ids = new Map(S.data.map((x) => [x.id, x]));
  const levels = support ? [1] : level ? [level] : [1, 20];
  return { ...from(S), gem: label(g), kind: { active: '技能寶石', spirit: '精魂寶石', support: '輔助寶石' }[g.type] || g.type, lineage: g.lineage || undefined, tags: g.tags, supports: support ? g.support : undefined,
    skills: g.skills.map((s) => ({ name: label(s) || undefined, description: s.desc || undefined, types: s.types, weapons: s.weapons?.length ? s.weapons : undefined, use_time_s: !support && s.cast ? s.cast / 1000 : undefined,
      levels: levels.map((n) => {
        const l = s.lv[n] && { ...s.fixed, ...s.lv[n] }; if (!l) return null;
        return { level: support ? undefined : n, cost: costs(l.costs), reservation: costs(l.reservations), cooldown_s: l.cooldown ? l.cooldown / 1000 : undefined, uses: l.stored_uses, cost_multiplier_pct: l.cost_multiplier, attack_speed_pct: l.attack_speed_multiplier != null ? 100 + l.attack_speed_multiplier : undefined,
          effects: s.parts.map((p, i) => ({ part: s.parts.length > 1 ? p.label : undefined, crit_pct: p.crit ? p.crit / 100 : undefined, lines: [...(l.text[i] || []), ...p.text] })).filter((p) => p.lines.length || p.crit_pct) };
      }).filter(Boolean),
      quality_20: [...new Set(s.parts.flatMap((p) => p.quality))] })),
    recommended_supports: g.best?.map((i) => ids.get(i)).filter(Boolean).map(label), other_matches: !exact && list.length > 1 ? list.slice(1, 15).map(label) : undefined,
    note: (support ? '' : '寶石本身最高 20 級，更高是裝備等加成；要看其他等級用 level。quality_20 是 20% 品質的效果。') + 'recommended_supports 是遊戲內建的推薦，不代表最強。' };
}

// ---------- 名詞、天賦 ----------
export async function gameTerm({ term }) {
  const S = await section('terms'), hit = byName(S.data, term), list = hit.length ? hit : S.data.filter((x) => has(term, x.text, x.text_en));
  if (!list.length) throw missing(S, `「${term}」這個名詞`);
  return { ...from(S), note: hit.length ? undefined : '沒有這個名詞，以下是說明裡有提到的', results: list.slice(0, 5).map((x) => ({ term: label(x), text: x.text, text_en: x.text_en })), others: list.length > 5 ? list.slice(5, 25).map(label) : undefined };
}
// 角色點過的天賦 → 名稱和效果。nodes：編號；sets：{ 1: [編號], 2: [編號] } 只在該武器組生效；variants：編號 → 實際選的效果；attrs：編號 → 選的能力值
export async function passiveTree({ nodes, sets = {}, variants = {}, attrs = {} }) {
  const S = await section('passives'), all = new Map(S.data.map((x) => [x.id, x])), groups = new Map(), attributes = {}, unknown = [];
  const setOf = (id) => [1, 2].find((n) => sets[n]?.includes(id)); let points = 0, sockets = 0;
  for (const id of nodes) {
    const x = all.get(id), v = variants[id] ? all.get(variants[id]) : null;
    if (x?.kind === '起點') continue;
    points++;
    if (!x || (variants[id] && !v)) { unknown.push(id); continue; }
    if (x.kind === '珠寶插槽') { sockets++; continue; }
    const set = setOf(id), y = v || x;
    if (attrs[id] && !set) { const a = attributes[attrs[id]] ||= { count: 0, effect: x.tz.join('；') }; a.count++; continue; }
    const k = [y.en, y.t.join(), x.kind, x.asc?.en, set, attrs[id]].join('|');
    if (groups.has(k)) groups.get(k).count++; else groups.set(k, { y, kind: x.asc ? '昇華' : x.kind, asc: x.asc, set, attr: attrs[id], count: 1 });
  }
  const pick = (kind) => [...groups.values()].filter((g) => g.kind === kind).sort((a, b) => b.count - a.count).map((g) => ({ name: label(g.y), effects: g.y.tz.length ? g.y.tz : ['遊戲資料沒有這個天賦的效果文字'], count: g.count > 1 ? g.count : undefined, chosen: g.attr, weapon_set: g.set }));
  return {
    ...from(S), allocated: points, keystones: pick('核心天賦'), notables: pick('重要天賦'), ascendancy: pick('昇華'), small: pick('小天賦'), attributes, jewel_sockets: sockets,
    unknown_nodes: unknown.length ? unknown : undefined,
    note: 'allocated 含昇華天賦；effects 是一個天賦的效果，count 是點了幾個；attributes 是自選能力值的天賦各選了什麼；weapon_set 代表只在那個武器組生效。樹上的珠寶在 jewels' + (unknown.length ? '；unknown_nodes 在遊戲資料裡找不到，直接說查不到' : ''),
  };
}
export async function passiveInfo({ name, stat, ascendancy, limit = 15 }) {
  if (!name && !stat && !ascendancy) throw new Error('請給 name、stat 或 ascendancy');
  const S = await section('passives');
  let list = S.data.filter((x) => !x.bare);
  if (ascendancy) {
    const a = byName([...new Map(list.filter((x) => x.asc).map((x) => [x.asc.en, x.asc])).values()], ascendancy)[0];
    if (!a) throw missing(S, `「${ascendancy}」這個昇華`);
    list = list.filter((x) => x.asc?.en === a.en); limit = Math.max(limit, 40);
  }
  if (name) list = byName(list, name);
  if (stat) list = list.filter((x) => has(stat, x.tz.join('\n'), x.t.join('\n')));
  if (!list.length) throw missing(S, '符合條件的天賦');
  const rank = ['核心天賦', '重要天賦', '小天賦'], seen = new Map();
  for (const x of list) { const k = x.en + x.t.join(); if (seen.has(k)) seen.get(k).count++; else seen.set(k, { ...x, count: 1 }); }
  const r = [...seen.values()].sort((a, b) => rank.indexOf(a.kind) - rank.indexOf(b.kind));
  return { ...from(S), total: r.length, results: r.slice(0, limit).map((x) => ({ name: label(x), kind: x.kind, ascendancy: x.asc ? label(x.asc) : undefined, effects: x.tz, effects_en: x.t, count: x.count > 1 ? x.count : undefined })), note: '方括號裡的英文代號是遊戲資料沒有翻譯的數值，照原樣說明，不要猜意思。' };
}
