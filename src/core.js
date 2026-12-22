// 共用：資料夾、讀寫檔、小工具
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const VERSION = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'package.json'), 'utf8')).version;
// 限速紀錄和快取放在家目錄，同一台電腦上的所有程式共用（官方照 IP 算額度，各算各的會被鎖）
// 不放 AppData：Windows 版 Claude 桌面程式看到的 AppData 可能是自己的一份，就不會共用了
export const HOME = process.env.EXILE_PRICE_DATA || path.join(os.homedir(), '.exile-price');
export const CACHE = path.join(HOME, 'cache');
fs.mkdirSync(CACHE, { recursive: true });

export const DAY = 86400000;
export const TRADE = 'https://www.pathofexile.com';
export const TRADE_TW = 'https://pathofexile.tw';
export const UA = `exile-price/${VERSION} (personal PoE2 price check; low volume)`;

// 選填：需要登入才查得到時用。不會寫進檔案或 log
export const settings = { poesessid: (process.env.POESESSID || '').trim() };

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const cut = (s, n) => { const a = [...String(s ?? '')]; return a.length > n ? a.slice(0, n - 1).join('') + '…' : a.join(''); };
export const round2 = (x) => Math.round(x * 100) / 100;
export const median = (a) => { const b = a.filter((x) => x != null).sort((x, y) => x - y); return b.length ? (b.length % 2 ? b[(b.length - 1) / 2] : (b[b.length / 2 - 1] + b[b.length / 2]) / 2) : null; };
export const sha = (s, n) => crypto.createHash('sha1').update(s).digest('hex').slice(0, n);
export const newId = () => crypto.randomBytes(4).toString('hex');
export function stable(v) { // 鍵排序過的 JSON，用來判斷兩組條件是不是同一組
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
  return JSON.stringify(v);
}

export const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); // 同步等一下
export function writeFileAtomic(file, text) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text, 'utf8');
  for (let i = 0; ; i++) { // Windows：別的程式正在讀的時候改名會失敗，等一下再試
    try { return fs.renameSync(tmp, file); }
    catch (e) { if (i >= 20 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) { fs.rmSync(tmp, { force: true }); throw e; } pause(10); }
  }
}
export const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
