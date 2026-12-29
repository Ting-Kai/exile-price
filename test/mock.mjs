// 假的市集和 poe.ninja：不連外網。每次市集請求的時間記到 MOCK_LOG
import fs from 'node:fs';
import zlib from 'node:zlib';
const POB = '<PathOfBuilding2><Build className="Witch" ascendClassName="Infernalist" level="88"/><Tree activeSpec="2"><Spec nodes="4"><URL>x</URL></Spec><Spec nodes="1,2,3,4,5,6,7,8,9,99"><URL>x</URL><WeaponSet2 nodes="4"/><Sockets/><Overrides><VariantOverride effectId="20" nodeId="7"/><AttributeOverride dexNodes="" intNodes="2,3" strNodes="9"/></Overrides></Spec></Tree></PathOfBuilding2>';
const J = (o, s = 200, h = {}) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json', ...h } });
const item = (id, i) => ({ id, listing: { indexed: new Date().toISOString(), account: { name: 'seller' + i }, price: { amount: 100 + i * 10, currency: 'exalted' }, fee: 5 }, item: { name: 'Test ' + id, typeLine: 'Sapphire Ring', baseType: 'Sapphire Ring', rarity: 'Rare', ilvl: 80, explicitMods: ['+80 to maximum Life'] } });
let n = 0;
const real = globalThis.fetch;
globalThis.fetch = async (u, o) => {
  u = String(u);
  if (u.startsWith('http://127.0.0.1:')) return real(u, o);
  if (u.includes('www.pathofexile.com')) fs.appendFileSync(process.env.MOCK_LOG, Date.now() + '\n');
  if (process.env.MOCK_429 && u.includes('/search/')) return J({}, 429, { 'retry-after': '600' });
  if (u.includes('raw.githubusercontent.com')) { fs.appendFileSync(process.env.MOCK_LOG + '.update', 'x'); return process.env.MOCK_LATEST ? J({ version: process.env.MOCK_LATEST }) : J({}, 503); }
  if (u.includes('/data/leagues')) return J({ result: [{ id: 'Test League', realm: 'poe2' }, { id: 'Standard', realm: 'poe2' }] });
  if (u.includes('/data/stats')) return J({ result: [{ id: 'explicit', label: 'Explicit', entries: [{ id: 'explicit.stat_1', text: '# to maximum Life', type: 'explicit' }] }] });
  if (u.includes('/search/')) return J({ id: 'Q' + n++, result: ['a', 'b'], total: 2 });
  if (u.includes('/fetch/')) return J({ result: u.split('/fetch/')[1].split('?')[0].split(',').map(item) });
  if (u.includes('/pob/raw/')) return new Response(zlib.deflateSync(Buffer.from(POB + '<!--' + [...Array(200).keys()].join() + '-->')).toString('base64url'));
  if (u.includes('poe.ninja')) return J({ core: { rates: { exalted: 200, chaos: 20 }, items: [] }, lines: [], items: [] });
  if (u.includes('repoe-fork')) return repoe(decodeURIComponent(u.split('/poe2/')[1]));
  return J({ result: [] });
};
// 假的遊戲資料。MOCK_GAME：版本，"down" = 網站掛掉
function repoe(p) {
  const v = process.env.MOCK_GAME || '1.0'; fs.appendFileSync(process.env.MOCK_LOG + '.game', p + '\n');
  if (v === 'down') return new Response('', { status: 503 });
  if (!p) return new Response('RePoE - PoE2 version ' + v);
  const zh = p.startsWith('Traditional'), t = (en, tw) => zh ? tw : en, f = p.split('/').pop().replace('.min.json', '');
  const mod = (gen, type, lvl, name, text, tags, domain = 'item') => ({ domain, generation_type: gen, type, groups: [type], required_level: lvl, name, text, spawn_weights: [...tags.map((tag) => ({ tag, weight: 1 })), { tag: 'default', weight: 0 }] });
  return J({
    mods: { Life1: mod('prefix', 'Life', 1, 'Hale', t('+(10-19) to maximum Life', '+(10-19)最大生命'), ['ring']), Life2: mod('prefix', 'Life', 60, 'Virile', t('+(20-29) to maximum Life', '+(20-29)最大生命'), ['ring']),
      Fire1: mod('suffix', 'Fire', 1, 'Whelpling', t('+(6-10)% to [Resistances|Fire Resistance]', '+(6-10)%[Resistances|火焰抗性]'), ['ring', 'boots']), Speed: mod('prefix', 'Speed', 1, 'Runner', t('10% increased Movement Speed', '增加10%移動速度'), ['boots']),
      RareP: mod('prefix', 'RareP', 1, 'Magpie', t('(8-11)% increased Rarity of Items found', '增加(8-11)%找到的物品稀有度'), ['ring']), RareS: mod('suffix', 'RareS', 1, 'Plunder', t('(6-10)% increased Rarity of Items found', '增加(6-10)%找到的物品稀有度'), ['ring']) },
    base_items: { r: { name: t('Ruby Ring', '紅玉戒指'), item_class: 'Ring', domain: 'item', release_state: 'released', tags: ['ring', 'default'], implicits: [], drop_level: 1 }, b: { name: t('Rough Boots', '粗製靴'), item_class: 'Boots', domain: 'item', release_state: 'released', tags: ['boots', 'str_armour', 'default'], implicits: [], drop_level: 1 } },
    item_classes: { Ring: { name: t('Rings', '戒指') }, Boots: { name: t('Boots', '鞋子') } },
    skill_gems: { g: { base_item: { display_name: t('Test Bolt', '測試箭'), release_state: 'released' }, gem_type: 'active', tags: ['spell'], grants_skills: ['s'], recommended_supports: [] } },
    skills: { s: { active_skill: { display_name: t('Test Bolt', '測試箭'), description: '', types: [], weapon_restrictions: [] }, cast_time: 800, static: {}, per_level: { 1: { costs: { Mana: 5 } }, 20: { costs: { Mana: 50 }, reservations: { spirit: 30 } } }, stat_sets: [{ per_level: { 20: { stat_text: { d: t('Deals 9 [Fire] Damage', '造成9[Fire|火焰]傷害') } } }, static: { quality_stats: [{ stat: '+{x}%', stats: { x: 500 } }] } }] } },
    keywords: { Spirit: { term: t('Spirit', '精魂'), definition: t('Reserve [Power|power]', '保留能量') } },
    Default: { passives: { 1: { name: t('Oath', '誓言'), is_notable: true, ascendancy: 'W1', stats: { 'dmg_+%': -10, regen: 120, odd: 1 } }, 2: { name: t('Attribute', '能力'), stats: { odd: 5 } }, 3: { name: t('Attribute', '能力'), stats: { odd: 5 } }, 4: { name: t('Speed', '速度'), stats: { odd: 1 } }, 5: { name: t('Speed', '速度'), stats: { odd: 1 } },
      6: { name: 'WITCH', stats: {} }, 7: { name: t('Tattoo', '刺青'), stats: {} }, 8: { name: '[Jewel] Socket', is_jewel_socket: true, stats: {} }, 9: { name: t('Attribute', '能力'), stats: { odd: 5 } }, 20: { name: t('Strength Tattoo', '力量刺青'), stats: { odd: 7 } } }, roots: [6] },
    ascendancies: { W1: { name: t('Infernalist', '獄火師') } }, stat_value_handlers: { negate: { type: 'int', multiplier: -1 }, pm: { type: 'int', divisor: 60 } }, passive_skill_stat_descriptions: [],
    stat_descriptions: [{ ids: ['dmg_+%'], [t('English', 'Traditional Chinese')]: [{ condition: [{ min: 1 }], format: ['#'], index_handlers: [[]], string: '{0}% up' }, { condition: [{ max: -1 }], format: ['#'], index_handlers: [['negate']], string: t('{0}% reduced', '減少{0}%') }] }, { ids: ['regen'], [t('English', 'Traditional Chinese')]: [{ condition: [{}], format: ['+#'], index_handlers: [['pm']], string: '{0:+d} regen' }] }],
  }[f] || {});
}
