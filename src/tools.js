// 查價用的 MCP 工具
import { z } from 'zod';
import { defaultLeague, leagues, rates, rawFilters, refreshRates, refreshUnique, searchStats, uniquePrices } from './data.js';
import { getCharacter } from './character.js';
import { budget as localBudget } from './limiter.js';
import { parseLink } from './links.js';
import { gameTerm, gemInfo, itemMods, passiveInfo, readItem } from './gamedata.js';
import { direct } from './query.js';
import { priceCheck } from './search.js';

// 給 AI 的總則：先查再答
export const INSTRUCTIONS = '回答 Path of Exile 2 的問題前，先用這裡的工具查，不要憑記憶回答：詞綴、前綴後綴、階級用 item_mods；使用者貼上物品文字用 read_item；技能和輔助寶石用 gem_info；天賦和昇華用 passive_info；遊戲名詞和機制用 game_term；價格用 search_items 或 unique_prices；角色的裝備和點過的天賦用 get_character。查不到就直接說查不到，自己推論的部分要說是推論。引用遊戲資料時附上 game_version。';
export const asText = (obj) => ({ content: [{ type: 'text', text: JSON.stringify(obj) }] }); // 不縮排，少佔對話空間
// 查價結果的精簡版：拿掉單件連結、密語和賣家角色。不能直接買的才留賣家是否在線
export const brief = ({ exact_filter, whisper, seller_character, seller_online, seller_status, ...it }) => it.instant_buyout ? it : { ...it, seller_status };
export const parseQuery = (q) => { const o = typeof q === 'string' ? JSON.parse(q) : q; if (!o?.query) throw new Error('query_json 需要有 "query" 欄位'); return o; };
// 舊對話手上的工具說明沒有新參數的型別，會把 true、5、{...} 當成文字送來，這裡先轉回來再檢查。對外的 schema 不變
const fromText = (type) => (v) => {
  if (typeof v !== 'string') return v;
  const s = v.trim(), low = s.toLowerCase();
  if (type.nullable && low === 'null') return null;
  if (type.is === 'boolean') return low === 'true' ? true : low === 'false' ? false : v;
  if (type.is === 'number') return s && Number.isFinite(Number(s)) ? Number(s) : v;
  try { const o = JSON.parse(s); return o && typeof o === 'object' ? o : v; } catch { return v; }
};
export function lenient(shape) {
  return Object.fromEntries(Object.entries(shape).map(([key, field]) => {
    let core = field, optional = false, nullable = false;
    for (;;) { const t = core.def.type; if (t === 'optional') optional = true; else if (t === 'nullable') nullable = true; else break; core = core.unwrap(); }
    const is = { boolean: 'boolean', number: 'number', object: 'json', record: 'json', array: 'json' }[core.def.type];
    if (!is) return [key, field];
    let out = z.preprocess(fromText({ is, nullable }), nullable ? core.nullable() : core);
    if (optional) out = out.optional();
    return [key, field.description ? out.describe(field.description) : out];
  }));
}
// note：選填，回傳文字就附在結果後面（例如更新提醒）
export const toolFor = (server, note) => (name, title, description, inputSchema, fn, readOnly = true) => server.registerTool(name, { title, description, inputSchema: lenient(inputSchema), annotations: readOnly ? { readOnlyHint: true } : undefined }, async (a) => {
  try { const r = asText(await fn(a)), t = note?.(); if (t) r.content.push({ type: 'text', text: t }); return r; } catch (e) { return { isError: true, content: [{ type: 'text', text: String(e?.message || e) }] }; }
});

// quota：每次查價前呼叫，要擋就丟錯。budget：回報額度，pool 主機會換成整個 pool 的
export function priceTools(tool, { quota = () => {}, budget = localBudget } = {}) {
  tool('list_leagues', '列出 PoE2 聯盟', '列出 Path of Exile 2 官方市集目前可查的聯盟（league id 給 search_items 用）。', {},
    async () => (await leagues()).map((x) => ({ id: x.id, realm: x.realm })));

  tool('find_stats', '找詞綴 stat id', '用文字（英文或繁體中文）找 PoE2 市集詞綴的 stat id，例如「最大生命」「cold resistance」「混沌抗性」。多個關鍵字用空格分開，全部都要符合。pseudo.* 是合計類（例如總抗性），explicit.* 是一般詞綴。不花查價額度。', {
    text: z.string().min(1).describe('要找的詞綴文字，中英文皆可'),
    type: z.string().optional().describe('只看某一類：pseudo、explicit、implicit、enchant、rune、desecrated、fractured、sanctum、skill'),
    limit: z.number().int().min(1).max(50).optional().describe('最多回傳幾筆，預設 15'),
  }, ({ text, type, limit = 15 }) => searchStats(text, type, limit));

  tool('list_filters', '列出市集篩選器', '列出 PoE2 官方市集 query.filters 可用的所有群組、鍵名和選項（快取 24 小時）。group 可只看某一群組，例如 equipment_filters。', {
    group: z.string().optional().describe('只看某一群組，例如 equipment_filters、type_filters、status_filters'),
  }, async ({ group }) => (await rawFilters()).result.filter((g) => !group || g.id === group).map((g) => ({
    group: g.id, title: g.title,
    filters: (g.filters || []).map((f) => ({ key: f.id, text: f.text, kind: f.option ? 'option' : 'range', options: f.option?.options?.map((o) => o.id + (o.text ? ' = ' + o.text : '')) })),
  })));

  tool('search_items', '查市集物品價格', [
    '在 PoE2 官方市集搜尋物品。回答使用者時價格一律以神聖石為主（price_div）。每件回傳：price、price_div（用 poe.ninja 換算成 Divine，抓不到為 null）、price_ex（換算成 Exalted）、instant_buyout、名稱、詞綴、stats（武器 pdps/edps/dps/品質/攻速；防具 armour/evasion/energy_shield）、totals（生命、火冰閃混抗、能量護盾總和）、賣家帳號、上架時間。',
    '【預設是精簡版】不含單件連結。使用者決定要買某一件時，用同樣的條件再呼叫一次，加上 detail=true、limit=1、offset=那一件的位置（這次的 offset + 在 items 裡的第幾個，0 起算），就會多附 exact_filter（只搜得到這一件的條件和網址 url）、whisper（面交密語）和賣家角色；5 分鐘內不用重新搜尋。回來後先核對賣家和價格是同一件。不要一開始就對整頁開 detail。',
    '條件二選一：trade_url（使用者貼的官方市集網址，直接讀出條件）或 query_json（官方 trade2 搜尋格式）。只想知道傳奇的行情請先用 unique_prices，不花額度。',
    'query.status.option：securable = 只看 Instant Buyout（賣家離線也能直接買，建議優先用）；available = Instant Buyout + 線上面交；online = 線上面交；onlineleague = 在本聯盟線上；any = 全部。',
    'query.filters 的群組與鍵（PoE2 沒有 weapon_filters / armour_filters，要用 equipment_filters）：type_filters: category, rarity, ilvl, quality｜equipment_filters: damage, aps, crit, dps, pdps, edps, reload_time, ar, ev, es, ward, block, spirit, rune_sockets, total_augment_sockets｜req_filters: lvl, str, dex, int｜map_filters: map_tier, map_packsize, map_iir, map_bonus…｜misc_filters: gem_level, gem_sockets, area_level, stack_size, identified, corrupted, fractured_item, desecrated, mirrored…｜trade_filters: account, collapse, indexed, sale_type, fee, price。完整鍵名與選項用 list_filters 查。',
    '【省額度】查太快整個家裡的 IP 會被官方鎖 10 分鐘，所以每 60 秒最多 9 個請求（一次查價 = 搜尋 1 + 每 10 件 1）。同條件 5 分鐘內重複查用快取；看更多請用 offset 翻頁（最多前 100 筆，不會重新搜尋）；條件盡量一次寫齊、用 pseudo 合計詞綴，不要同時發很多查詢，也不要為了微調一個數字連續重搜。budget.next_search_in_s > 0 代表下一次要等幾秒。官方鎖住時會回傳一小時內的舊結果（stale=true）。',
    '數值型寫 {"min":x,"max":y}，選項型寫 {"option":"..."}。範例：{"query":{"status":{"option":"securable"},"filters":{"type_filters":{"filters":{"category":{"option":"weapon.crossbow"}}},"equipment_filters":{"filters":{"pdps":{"min":247}}}},"stats":[{"type":"and","filters":[{"id":"pseudo.pseudo_total_life","value":{"min":80}}]}]},"sort":{"price":"asc"}}。stat id 先用 find_stats 查。',
  ].join('\n'), {
    league: z.string().optional().describe('聯盟 id，例如 "Conquerors of Wraeclast"；省略 = 網址裡的聯盟，或目前的挑戰聯盟'),
    query_json: z.union([z.string(), z.record(z.string(), z.any())]).optional().describe('官方市集搜尋 JSON（字串或物件）'),
    trade_url: z.string().optional().describe('官方市集網址（pathofexile.com/trade2/search/poe2/…），會改成只看直購'),
    limit: z.number().int().min(1).max(20).optional().describe('最多回傳幾筆，預設 10，上限 20'),
    offset: z.number().int().min(0).max(99).optional().describe('從第幾筆開始（翻頁用，0 起算）；同條件翻頁不會重新搜尋'),
    detail: z.boolean().optional().describe('true = 每件多附 exact_filter（單件連結和篩選條件）、whisper、賣家角色；內容約多三倍，要買時才開'),
    fresh: z.boolean().optional().describe('true = 忽略 5 分鐘快取強制重新搜尋（會花搜尋額度）'),
  }, async ({ league, query_json, trade_url, limit = 10, offset = 0, detail = false, fresh = false }) => {
    let body;
    if (trade_url) { const l = parseLink(trade_url); body = direct(l.query); league ||= l.league; }
    else if (query_json) { body = parseQuery(query_json); body.sort ||= { price: 'asc' }; }
    else throw new Error('請給 query_json 或 trade_url');
    league ||= await defaultLeague();
    quota();
    await refreshRates(league).catch(() => {});
    const r = await priceCheck(league, body, { limit, offset, maxAge: fresh ? 0 : undefined, staleOk: true });
    return { league, total: r.total, offset, shown: r.items.length, has_more: r.more, cached: r.cached, stale: r.stale, cache_age_s: r.age_s, cost: r.cost, budget: budget(), trade_url: r.url, items: detail ? r.items : r.items.map(brief) };
  });

  tool('unique_prices', '傳奇裝備行情', '從 poe.ninja 查傳奇裝備的行情（不花官方查價額度）。name 用英文名，可只打一部分。', {
    name: z.string().min(2).describe('傳奇英文名，例如 "Headhunter"'), league: z.string().optional().describe('聯盟 id，預設目前的挑戰聯盟'),
  }, async ({ name, league }) => {
    league ||= await defaultLeague();
    const q = name.toLowerCase(), hit = Object.keys(await uniquePrices(league)).find((n) => n.toLowerCase().includes(q));
    const at = await refreshUnique(league, hit || name);
    const all = await uniquePrices(league), { exalted } = await rates(league);
    const results = Object.entries(all).filter(([n]) => n.toLowerCase().includes(q)).slice(0, 20).flatMap(([n, list]) => list.map((x) => ({ name: n, base: x.base, variant: x.variant, corrupted: x.corrupted || undefined, price_ex: Math.round(x.ex * 100) / 100, price_div: Math.round(x.ex / exalted * 100) / 100, change_7d_pct: x.change, listings: x.count })));
    return { league, source: 'poe.ninja', fetched_at: at, results };
  });

  tool('currency_rates', '通貨匯率', '從 poe.ninja 取得 PoE2 的 Divine / Exalted / Chaos 匯率。', { league: z.string().optional().describe('聯盟名稱，預設為目前的非 HC 挑戰聯盟') }, async ({ league }) => {
    league ||= await defaultLeague();
    const at = await refreshRates(league), { exalted: ex, chaos: ch } = await rates(league);
    return { league, source: 'poe.ninja', fetched_at: at, base: 'divine', exalted_per_divine: ex, chaos_per_divine: ch, exalted_per_chaos: ex && ch ? +(ex / ch).toFixed(3) : null };
  });

  // ---------- 遊戲資料（不花查價額度） ----------
  tool('item_mods', '查詞綴、前綴後綴、階級', '查某種裝備會有哪些前綴、後綴、褻瀆和汙染詞綴，每條有幾階、數值範圍、需要的物品等級；或反過來查某條詞綴會出現在哪些裝備。資料來自遊戲檔，不花查價額度。關於詞綴的問題一律先查這個，不要憑記憶回答。', {
    item: z.string().optional().describe('裝備類別或底子，中英文皆可，例如「戒指」「Body Armours」「Ruby Ring」。不給 = 查哪些裝備有這條詞綴'),
    stat: z.string().optional().describe('只看含有這些字的詞綴，例如「火焰抗性」「movement speed」；有給才會列出每一階'),
    kind: z.enum(['prefix', 'suffix', 'corrupted', 'desecrated']).optional().describe('只看前綴、後綴、汙染或褻瀆'),
    ilvl: z.number().int().min(1).max(100).optional().describe('物品等級，只看這個等級能出現的階級'),
  }, itemMods);

  tool('read_item', '解析物品文字', '使用者貼上遊戲裡 Ctrl+C（或 Ctrl+Alt+C）的裝備文字時用。判斷每條是前綴還是後綴、第幾階、數值範圍，還剩幾個空位。certain=false 代表有不只一種可能。這不是查價。', { text: z.string().min(10).max(8000).describe('整段物品文字，英文或繁體中文') }, readItem);

  tool('gem_info', '查技能寶石', '查技能、精魂、輔助寶石：說明、每一級的消耗、保留精魂、傷害、冷卻、品質效果、遊戲推薦的輔助。不要憑記憶回答數值。', {
    name: z.string().min(1).describe('寶石名稱，中英文皆可'), level: z.number().int().min(1).max(40).optional().describe('要看幾級；不給 = 1 級和 20 級'),
  }, gemInfo);

  tool('passive_info', '查天賦和昇華', '查天賦樹和昇華的天賦效果。可以用名稱、效果文字，或列出某個昇華的全部天賦。', {
    name: z.string().optional().describe('天賦名稱，中英文皆可'), stat: z.string().optional().describe('效果包含的文字，例如「召喚物 傷害」'),
    ascendancy: z.string().optional().describe('昇華名稱，例如 "Infernalist"'), limit: z.number().int().min(1).max(50).optional().describe('最多幾筆，預設 15'),
  }, passiveInfo);

  tool('game_term', '查遊戲名詞和機制', '查遊戲內建的名詞說明，例如精魂、破甲、能量護盾、點燃。', { term: z.string().min(1).describe('名詞，中英文皆可') }, gameTerm);

  tool('get_character', '讀取角色裝備和天賦', '讀取 PoE2 角色目前的裝備和天賦樹：每個欄位的物品名稱、底子、詞綴、珠寶、護符、藥劑、技能寶石與輔助寶石；passives 是點過的核心天賦、重要天賦、昇華和小天賦，附效果。來源依序：1. poe.ninja 的 Path of Building 匯出（角色要被 poe.ninja 收錄，個人檔案要公開）；2. pathofexile.com 官方角色資料（通常要登入）。每次都向 poe.ninja 重新抓；fetched_at 是抓取時間，不是遊戲內的時間：poe.ninja 自己還沒同步到的新裝備，要先到 profile_url 按更新。有 stale 代表這次沒抓到，是舊資料。account 可寫 "name#1234" 或 poe.ninja 網址裡的 "name-1234"。', {
    account: z.string().describe('帳號，例如 "PlayerName#1234" 或 "PlayerName-1234"'),
    character: z.string().describe('角色名稱'),
    league: z.string().optional().describe('聯盟，例如 "Conquerors of Wraeclast"；省略時用目前的非 HC 挑戰聯盟'),
    fresh: z.boolean().optional().describe('已不需要：現在每次都會重新抓（20 秒內重複問才沿用）'),
  }, ({ account, character, league }) => (quota(), getCharacter)(account, character, league));
}
