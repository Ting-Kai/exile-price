// 角色裝備：poe.ninja 的 PoB 匯出（優先），失敗才試官方 character-window
import zlib from 'node:zlib';
import { TRADE } from './core.js';
import { tradeFetch } from './limiter.js';
import { cached, defaultLeague } from './data.js';
import { passiveTree } from './gamedata.js';
import { ALL_MOD_KEYS, clean, equipStats, modText, num } from './items.js';

const xmlDecode = (t) => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, '&');
const attrs = (tag) => Object.fromEntries([...tag.matchAll(/(\w+)="([^"]*)"/g)].map(([, k, v]) => [k, xmlDecode(v)]));
function pobLine(line) { // 把 {range:r}(a-b) 換成實際數值，並標出來源
  const r = Number((line.match(/\{range:([\d.]+)/) || [])[1] ?? 0.5);
  const tags = (line.match(/\{(rune|enchant|crafted|desecrated|fractured|mutated)\}/g) || []).map((x) => x.slice(1, -1));
  const text = line.replace(/\{[^}]*\}/g, '').replace(/\((-?[\d.]+)-(-?[\d.]+)\)/g, (_, a, b) => {
    const v = +a + (+b - +a) * r;
    return Number.isInteger(+a) && Number.isInteger(+b) ? String(Math.round(v)) : v.toFixed(2);
  }).trim();
  return { text, tags };
}
function pobItem(raw, slot) {
  const L = xmlDecode(raw.replace(/<[^>]+\/?>/g, '\n')).split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  const rarity = (L[0] || '').replace('Rarity: ', '');
  const named = !/^(MAGIC|NORMAL)$/i.test(rarity);
  const ni = L.findIndex((l) => l.startsWith('Implicits:'));
  const nImp = ni >= 0 ? Number(L[ni].split(':')[1]) : 0;
  const prop = (k) => (L.find((l) => l.startsWith(k + ': ')) || '').slice(k.length + 2) || undefined;
  const lines = ni >= 0 ? L.slice(ni + 1).filter((l) => !/^(Corrupted|Mirrored|Unidentified)$/.test(l)) : [];
  const mods = {};
  const add = (k, v) => (mods[k] ||= []).push(v);
  lines.forEach((l, i) => {
    const { text, tags } = pobLine(l);
    if (i < nImp) add(tags.includes('rune') ? 'rune' : tags.includes('enchant') ? 'enchant' : 'implicit', text);
    else add('explicit', text + (tags.length ? ' [' + tags.join(',') + ']' : ''));
  });
  return {
    slot, rarity: rarity.charAt(0) + rarity.slice(1).toLowerCase(),
    name: L[1], base: named ? L[2] : undefined,
    ilvl: prop('Item Level') ? Number(prop('Item Level')) : undefined,
    quality: prop('Quality') ? Number(prop('Quality')) : undefined,
    armour: prop('Armour') ? Number(prop('Armour')) : undefined,
    evasion: prop('Evasion') ? Number(prop('Evasion')) : undefined,
    energy_shield: prop('Energy Shield') ? Number(prop('Energy Shield')) : undefined,
    spirit: prop('Spirit') ? Number(prop('Spirit')) : undefined,
    runes_socketed: L.filter((l) => l.startsWith('Rune: ')).map((l) => l.slice(6)),
    corrupted: L.includes('Corrupted') || undefined,
    mods,
  };
}
function pobTree(spec) { // PoB 的 <Spec>：點了哪些天賦、武器組、自選的效果和能力值
  const ids = (s) => String(s || '').match(/\d+/g) || [], sets = {}, variants = {}, attrs_ = {};
  for (const m of spec.matchAll(/<WeaponSet([12]) [^>]*>/g)) sets[m[1]] = ids(attrs(m[0]).nodes);
  for (const m of spec.matchAll(/<VariantOverride [^>]*>/g)) { const a = attrs(m[0]); variants[a.nodeId] = a.effectId; }
  for (const m of spec.matchAll(/<AttributeOverride [^>]*>/g)) { const a = attrs(m[0]); for (const [k, v] of [['strNodes', '力量'], ['dexNodes', '敏捷'], ['intNodes', '智慧']]) for (const id of ids(a[k])) attrs_[id] = v; }
  const nodes = [...new Set([...ids(attrs((spec.match(/<Spec [^>]*>/) || [''])[0]).nodes), ...ids(sets[1]), ...ids(sets[2])])];
  return { nodes, sets, variants, attrs: attrs_ };
}
function parsePob(xml) {
  const b = attrs((xml.match(/<Build [^>]*>/) || [''])[0]);
  const items = {};
  for (const m of xml.matchAll(/<Item id="(\d+)"[^>]*>([\s\S]*?)<\/Item>/g)) items[m[1]] = m[2];
  const setBlock = (xml.match(/<ItemSet [\s\S]*?<\/ItemSet>/) || [''])[0];
  const equipment = [], charms = [], flasks = [];
  for (const m of setBlock.matchAll(/<Slot [^>]*\/>/g)) {
    const a = attrs(m[0]);
    if (!a.itemId || a.itemId === '0' || !items[a.itemId] || /Swap|Abyssal/i.test(a.name)) continue;
    const it = pobItem(items[a.itemId], a.name);
    (/^Charm/.test(a.name) ? charms : /^Flask/.test(a.name) ? flasks : equipment).push(it);
  }
  const jewels = [];
  const specs = xml.match(/<Spec [\s\S]*?<\/Spec>/g) || [], spec = specs[Number(attrs((xml.match(/<Tree [^>]*>/) || [''])[0]).activeSpec) - 1] || specs[0] || '';
  for (const m of spec.matchAll(/<Socket [^>]*\/>/g)) {
    const a = attrs(m[0]);
    if (a.itemId && a.itemId !== '0' && items[a.itemId]) jewels.push(pobItem(items[a.itemId], 'Tree node ' + a.nodeId));
  }
  const gems = [];
  for (const m of xml.matchAll(/<Skill ([^>]*)>([\s\S]*?)<\/Skill>/g)) {
    const sa = attrs('<Skill ' + m[1] + '>');
    if (sa.enabled === 'false') continue;
    const gs = [...m[2].matchAll(/<Gem [^>]*\/?>/g)].map((g) => attrs(g[0])).filter((g) => g.enabled !== 'false');
    const isSup = (g) => /Support/i.test(g.gemId || '') || /Support/i.test(g.skillId || '');
    const actives = gs.filter((g) => !isSup(g)), sups = gs.filter(isSup);
    if (!actives.length && !sups.length) continue;
    const main = actives[0] || sups[0];
    gems.push({
      name: main.nameSpec, level: Number(main.level), quality: Number(main.quality) || undefined,
      from: sa.slot || (sa.source || '').replace(/^Tree:.*/, 'passive tree / ascendancy') || undefined,
      ...(actives.length > 1 ? { contains_skills: actives.slice(1).map((g) => g.nameSpec + ' ' + g.level) } : {}),
      supports: sups.map((g) => g.nameSpec + (g.level && g.level !== '1' ? ' ' + g.level : '')),
    });
  }
  return {
    tree: pobTree(spec),
    character: { class: b.className, ascendancy: b.ascendClassName, level: Number(b.level) || undefined },
    equipment, jewels, charms, flasks, gems,
    counts: { equipment: equipment.length, jewels: jewels.length, charms: charms.length, flasks: flasks.length, gems: gems.length },
  };
}
async function ninjaCharacter(account, character, league) {
  const acc = account.replace(/#(\d{4})$/, '-$1');
  const lg = league.toLowerCase().replace(/[^a-z0-9]/g, '');
  const url = 'https://poe.ninja/poe2/pob/raw/profile/code/' + encodeURIComponent(acc) + '/' + lg + '/' + encodeURIComponent(character);
  // 加變動參數：不加的話 poe.ninja 的 CDN 會給放了一兩個小時的舊檔（2026-12-22 實測）
  const code = (await tradeFetch(url + '?v=' + Date.now(), { raw: true })).trim();
  if (!/^[A-Za-z0-9_\-+/=]{100,}$/.test(code)) throw new Error('poe.ninja 沒有這個角色的 PoB 資料（帳號、聯盟或角色名稱可能不對，或角色還沒被 poe.ninja 收錄）');
  const xml = zlib.inflateSync(Buffer.from(code.replace(/-/g, '+').replace(/_/g, '/'), 'base64'), { maxOutputLength: 5000000 }).toString('utf8');
  const { tree, ...out } = parsePob(xml);
  out.passives = tree.nodes.length ? await passiveTree(tree).catch((e) => ({ error: '天賦這次讀不到：' + e.message })) : { error: '資料裡沒有點過的天賦' };
  out.character = { name: character, account: acc.replace(/-(\d{4})$/, '#$1'), league, ...out.character };
  out.source = 'poe.ninja（Path of Building 匯出）';
  out.profile_url = 'https://poe.ninja/poe2/profile/' + acc + '/' + lg + '/character/' + encodeURIComponent(character);
  out.note = '詞綴數值由 PoB 的擲骰比例換算，可能有 ±1 誤差；gems 的 level 是寶石本身等級，不含裝備的 +技能等級；contains_skills = meta 技能（例如 Demon Magus）裡放的技能';
  return out;
}

// ---------- 角色裝備整理（官方 character-window 格式） ----------
function slimGem(g) {
  const lvl = (g.properties || []).find((p) => clean(p.name) === 'Level')?.values?.[0]?.[0];
  const q = (g.properties || []).find((p) => clean(p.name) === 'Quality')?.values?.[0]?.[0];
  const support = !!g.support || /Support/i.test(g.typeLine || '') || (g.properties || []).some((p) => /Support/i.test(clean(p.name)));
  return { name: clean(g.typeLine || g.baseType || g.name), level: lvl ? num(lvl) : undefined, quality: q || undefined, support };
}
function slimGear(it) {
  const mods = {};
  for (const k of ALL_MOD_KEYS) if (it[k]?.length) mods[k.replace('Mods', '')] = it[k].map(modText);
  const sock = (it.socketedItems || []);
  const eq = equipStats(it);
  return {
    slot: it.inventoryId,
    name: [it.name, it.typeLine].filter(Boolean).map(clean).join(' ').trim(),
    base: it.baseType,
    rarity: it.rarity,
    ilvl: it.ilvl,
    corrupted: it.corrupted || undefined,
    ...(Object.keys(eq).length ? { stats: eq } : {}),
    mods,
    ...(sock.length ? { socketed: sock.map((g) => (g.frameType === 4 || g.support != null ? slimGem(g) : clean(g.typeLine || g.name))) } : {}),
  };
}
function shapeCharacter(d, jewels) {
  const all = d.items || [];
  const isFlask = (it) => /Flask/i.test(it.inventoryId || '') || /Flask/i.test(it.baseType || '');
  const isCharm = (it) => /Charm/i.test(it.inventoryId || '') || /Charm/i.test(it.baseType || '');
  const isGem = (it) => it.frameType === 4 || /Skill|Gem/i.test(it.inventoryId || '');
  const gear = [], flasks = [], charms = [], gems = [];
  for (const it of all) {
    if (isGem(it)) {
      const g = slimGem(it);
      const supports = (it.socketedItems || []).map(slimGem);
      gems.push({ ...g, slot: it.inventoryId, ...(supports.length ? { supports } : {}) });
    } else if (isFlask(it)) flasks.push(slimGear(it));
    else if (isCharm(it)) charms.push(slimGear(it));
    else gear.push(slimGear(it));
  }
  // 舊格式：技能寶石插在裝備上
  for (const it of all) for (const g of it.socketedItems || []) if (g.frameType === 4 && !isGem(it)) gems.push({ ...slimGem(g), socketed_in: it.inventoryId });
  const c = d.character || {};
  return {
    character: { name: c.name, class: c.class, level: c.level, league: c.league },
    equipment: gear, jewels, charms, flasks, gems,
    counts: { equipment: gear.length, jewels: jewels.length, charms: charms.length, flasks: flasks.length, gems: gems.length },
  };
}

async function officialCharacter(acc, character) {
  const q = 'accountName=' + encodeURIComponent(acc) + '&character=' + encodeURIComponent(character) + '&realm=poe2';
  const d = await tradeFetch(TRADE + '/character-window/get-items?' + q);
  let jewels = [];
  try { jewels = ((await tradeFetch(TRADE + '/character-window/get-passive-skills?' + q)).items || []).map(slimGear); }
  catch (e) { console.log('讀珠寶失敗：', e.message); }
  return { ...shapeCharacter(d, jewels), passives: { error: '官方來源這裡沒有整理天賦，要 poe.ninja 有這個角色才讀得到' }, source: 'pathofexile.com 官方角色資料' };
}
export async function getCharacter(account, character, league) {
  const acc = account.replace(/-(\d{4})$/, '#$1');
  league ||= await defaultLeague();
  const key = 'char-' + acc + '-' + character + '-' + league;
  const v = await cached(key, 20000, async () => { // 每次都重抓，20 秒內重複問才沿用
    const fetched_at = new Date().toISOString();
    let ninjaErr;
    try { return { fetched_at, ...await ninjaCharacter(acc, character, league) }; } catch (e) { ninjaErr = e; console.log('poe.ninja 角色讀取失敗：', e.message); }
    try { return { fetched_at, ...await officialCharacter(acc, character) }; }
    catch (e) { throw new Error('兩個來源都讀不到。poe.ninja：' + ninjaErr.message + '｜官方：' + e.message); }
  });
  return Date.now() - Date.parse(v.fetched_at) > 60000 ? { stale: '這次更新失敗，這是 fetched_at 當時的舊資料', ...v } : v;
}
