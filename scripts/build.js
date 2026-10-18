/* 公開用のフォルダ dist を作る: app をコピーし、開発者モードのファイル (debug.js / debug-data.js) は入れない。
 * 使い方: BolCalQ フォルダで `node scripts/build.js` → dist を Cloudflare Pages などに公開する。
 * (テストは app/debug-data.js を使うので、app からは消さない) */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const src = path.join(root, 'app');
const out = path.join(root, 'dist');
const EXCLUDE = new Set(['debug.js', 'debug-data.js']);

fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(src, out, { recursive: true, filter: (p) => !EXCLUDE.has(path.basename(p)) });

// オフライン用に保存するファイル (sw.js の FILES) が全部そろっているか確認する
const sw = fs.readFileSync(path.join(out, 'sw.js'), 'utf8');
const list = (sw.match(/const FILES = \[([^\]]*)\]/) || [])[1] || '';
const missing = [...list.matchAll(/'([^']+)'/g)].map((m) => m[1]).filter((f) => f !== './' && !fs.existsSync(path.join(out, f)));
if (missing.length) { console.error('sw.js の FILES にあるのに見つからないファイル: ' + missing.join(', ')); process.exit(1); }

const count = fs.readdirSync(out, { recursive: true }).length;
console.log('dist を作りました (' + count + ' ファイル、開発者モードのファイルは除外)');
