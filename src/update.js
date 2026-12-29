// 啟動時檢查 GitHub 有沒有新版，有就在背景更新，下次啟動生效
// 只更新用 git clone 裝的、來源是官方 repo、沒有自己改過的資料夾；其他情況只提醒
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CACHE, DAY, UA, VERSION, readJson, writeFileAtomic } from './core.js';

const RAW = 'https://raw.githubusercontent.com/Ting-Kai/exile-price/main/package.json';
const OFFICIAL = /^(https:\/\/github\.com\/|git@github\.com:)Ting-Kai\/exile-price(\.git)?\/?$/i;
const FILE = path.join(CACHE, 'update.json'), LOCK = path.join(CACHE, 'update.lock'), ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const parts = (v) => /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(v) ? v.split('.').map(Number) : null; // 只收純版本號：這段文字會給 AI 看，不能夾帶別的內容
export function newer(a, b) { const x = parts(a), y = parts(b); if (!x || !y) return false; const i = x.findIndex((n, k) => n !== y[k]); return i >= 0 && x[i] > y[i]; }
const save = (o) => { try { writeFileAtomic(FILE, JSON.stringify({ ...readJson(FILE, {}), ...o })); } catch {} };
const mode = () => { const m = (process.env.EXILE_PRICE_UPDATE || 'auto').toLowerCase(); return m === 'auto' || m === 'notify' ? m : 'off'; };

let state = null; // { v, done }
async function find(maxAge) { // 有新版回版本號，沒有或查不到回 null。同一台電腦一小時內只問一次
  const old = readJson(FILE, {}), age = Date.now() - (old.at || 0);
  let v = old.latest;
  if (!(age >= 0 && age < maxAge)) try {
    const r = await fetch(RAW, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(5000) });
    v = r.ok ? String((await r.json()).version) : null;
    if (parts(v)) save({ at: Date.now(), latest: v });
  } catch { v = null; }
  return newer(v, VERSION) ? v : null;
}

const run = (cwd, cmd, args, timeout = 60000) => new Promise((ok, no) => execFile(cmd, args, { cwd, timeout, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }, (e, out) => e ? no(e) : ok(out.trim())));
const npmCli = () => [path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js'), path.join(path.dirname(process.execPath), '../lib/node_modules/npm/bin/npm-cli.js')].find((f) => fs.existsSync(f));
const lock = () => { // 同時開很多個 Claude 視窗時只有一個去更新
  try { if (Date.now() - fs.statSync(LOCK).mtimeMs > 10 * 60000) fs.rmSync(LOCK, { force: true }); } catch {}
  try { fs.closeSync(fs.openSync(LOCK, 'wx')); return true; } catch { return false; }
};

// 更新到 v。成功回 true；不適合自動更新或失敗回 false，資料夾維持原樣
export async function install(v, { root = ROOT, official = OFFICIAL } = {}) {
  const onDisk = () => readJson(path.join(root, 'package.json'), {}).version;
  if (!newer(v, onDisk())) return true; // 別的視窗已經更新好了
  if (!fs.existsSync(path.join(root, '.git')) || readJson(FILE, {}).failed === v || !lock()) return false;
  const git = (...a) => run(root, 'git', a);
  const deps = () => { const cli = npmCli(), a = ['ci', '--ignore-scripts', '--no-audit', '--no-fund']; if (!cli) throw new Error('找不到 npm'); return run(root, process.execPath, [cli, ...a], 5 * 60000); };
  let from = null, moved = false, npmRan = false;
  try {
    if (!official.test(await git('remote', 'get-url', 'origin')) || await git('rev-parse', '--abbrev-ref', 'HEAD') !== 'main' || await git('status', '--porcelain')) return false;
    from = await git('rev-parse', 'HEAD');
    await git('fetch', '--quiet', 'origin', 'main');
    const to = await git('rev-parse', 'FETCH_HEAD');
    if (await git('merge-base', from, to) !== from || !newer(JSON.parse(await git('show', to + ':package.json')).version, onDisk())) return false; // 有自己的 commit，或還沒拿到新版
    const needDeps = !!await git('diff', '--name-only', from, to, '--', 'package-lock.json') && await git('show', from + ':package-lock.json').then(depsOf) !== await git('show', to + ':package-lock.json').then(depsOf);
    if (needDeps && !npmCli()) return false;
    moved = true; await git('merge', '--ff-only', '--quiet', to);
    if (needDeps) { npmRan = true; await deps(); }
    await run(root, process.execPath, ['index.js', '--version'], 30000); // 新版載入得起來才算成功
    return true;
  } catch (e) {
    console.error('自動更新失敗：', String(e.message).split('\n')[0]);
    if (moved) { save({ failed: v }); try { await git('reset', '--keep', '--quiet', from); if (npmRan) await deps(); } catch (x) { console.error('退回舊版失敗：', String(x.message).split('\n')[0]); } }
    return false;
  } finally { fs.rmSync(LOCK, { force: true }); }
}
const depsOf = (text) => { const p = { ...JSON.parse(text).packages }; p[''] = p[''] && { dependencies: p[''].dependencies }; return JSON.stringify(p); }; // 只改自己的版本號不用重裝套件

export async function checkUpdate({ maxAge = 3600000, apply = true } = {}) {
  if (mode() === 'off') return null;
  const v = await find(maxAge);
  if (!v) return state = null;
  state = { v, done: false };
  if (apply && mode() === 'auto') state.done = await install(v).catch(() => false);
  return state;
}
const howTo = () => (fs.existsSync(path.join(ROOT, '.git')) ? `在 ${ROOT} 執行 git pull 和 npm install` : '重新下載 https://github.com/Ting-Kai/exile-price ，蓋掉原本的資料夾，再執行 npm install') + '，然後完全結束並重開 Claude';
export const updateLine = (s) => s.done ? `已自動更新到 ${s.v}（目前執行的是 ${VERSION}），重新啟動後生效` : `有新版 ${s.v}（目前 ${VERSION}）。更新方法：${howTo()}`;
export function updateNote() { // 附在工具結果後面給 AI 看，同一台電腦一天最多一次
  if (!state) return null;
  const age = Date.now() - (readJson(FILE, {}).told || 0);
  if (age >= 0 && age < DAY) return null;
  save({ told: Date.now() });
  return `【exile-price 更新提醒】${updateLine(state)}。先回答使用者的問題，最後用一句話告訴使用者。${state.done ? '不用做其他事。' : '使用者同意才更新，不要自己動手。'}`;
}
