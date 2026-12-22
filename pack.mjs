// 打包成 Claude 桌面版的擴充功能（.mcpb = zip）：npm install 之後執行 npm run pack
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8')), mf = JSON.parse(fs.readFileSync('manifest.json', 'utf8'));
if (mf.version !== version) throw new Error('package.json 和 manifest.json 的版本不一樣');
if (!fs.existsSync('node_modules')) throw new Error('請先執行 npm install');
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => { const p = path.posix.join(d, e.name); return e.isDirectory() ? (e.name === '.bin' ? [] : walk(p)) : e.isFile() && !/\.(map|d\.[cm]?ts)$/.test(e.name) ? [p] : []; });
const files = ['manifest.json', 'package.json', 'index.js', 'README.md', ...walk('docs'), ...walk('src'), ...walk('node_modules')];
const table = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = (b) => { let c = 0xFFFFFFFF; for (const x of b) c = table[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
const parts = [], dir = []; let at = 0;
for (const f of files) {
  const raw = fs.readFileSync(f), z = zlib.deflateRawSync(raw, { level: 9 }), name = Buffer.from(f);
  const h = Buffer.alloc(26); // 版本、旗標（UTF-8 檔名）、壓縮法、時間、日期、crc、大小、檔名長度
  h.writeUInt16LE(20, 0); h.writeUInt16LE(0x800, 2); h.writeUInt16LE(8, 4); h.writeUInt16LE(0x21, 8); h.writeUInt32LE(crc(raw), 10); h.writeUInt32LE(z.length, 14); h.writeUInt32LE(raw.length, 18); h.writeUInt16LE(name.length, 22);
  const c = Buffer.alloc(14); c.writeUInt32LE(at, 10);
  parts.push(Buffer.from('PK\x03\x04'), h, name, z); dir.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), h, c, name);
  at += 30 + name.length + z.length;
}
const cd = Buffer.concat(dir), end = Buffer.alloc(18);
end.writeUInt16LE(files.length, 4); end.writeUInt16LE(files.length, 6); end.writeUInt32LE(cd.length, 8); end.writeUInt32LE(at, 12);
fs.mkdirSync('dist', { recursive: true });
const file = `dist/exile-price-${version}.mcpb`;
fs.writeFileSync(file, Buffer.concat([...parts, cd, Buffer.from('PK\x05\x06'), end]));
console.log(`${file}（${files.length} 個檔案，${(fs.statSync(file).size / 1048576).toFixed(1)} MB）`);
