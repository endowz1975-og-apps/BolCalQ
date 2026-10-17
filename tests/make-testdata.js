/* 試験用ファイルの作成: node tests/make-testdata.js
 * testdata フォルダに、「4人分の正常なファイル」と「異常系のファイル」を出力する。
 * アプリの「入出力 → 取り込み」で読み込んで、統合や警告の動きを確認する。 */
'use strict';
const fs = require('fs');
const path = require('path');
const E = require(path.join(__dirname, '..', 'app', 'engine.js'));
const D = require(path.join(__dirname, '..', 'app', 'debug-data.js'));

const OUT = path.join(__dirname, '..', 'testdata');
fs.mkdirSync(OUT, { recursive: true });
for (const f of fs.readdirSync(OUT)) fs.unlinkSync(path.join(OUT, f));

const P = (id) => E.BUILTIN_PARTS.find((p) => p.id === id);
const oldParts = { sw: P('builtin:sw-spring-old'), pw: P('builtin:pw-flat-old'), nt: P('builtin:nt-hex-old') };
const ctx = {
  parts: {
    sw: [...E.BUILTIN_PARTS.filter((p) => p.slot === 'sw'), ...D.TEST_PARTS.filter((p) => p.slot === 'sw')],
    pw: [...E.BUILTIN_PARTS.filter((p) => p.slot === 'pw'), ...D.TEST_PARTS.filter((p) => p.slot === 'pw')],
    nt: [...E.BUILTIN_PARTS.filter((p) => p.slot === 'nt'), ...D.TEST_PARTS.filter((p) => p.slot === 'nt')],
  },
  defaults: { sw: 'builtin:sw-spring-old', pw: 'builtin:pw-flat-old', nt: 'builtin:nt-hex-old' },
  types: ['CAP', 'HEX'], finishes: ['黒HT', '三価W'], notes: ['-'],
};
const stdOld = { id: 'builtin:jis-old', name: '旧JIS', hash: E.partsHash(oldParts) };
const NOW = 1790000000000;

const write = (name, obj) => fs.writeFileSync(path.join(OUT, name), typeof obj === 'string' ? obj : JSON.stringify(obj));
const pack = (order, from, units, std) => ({ app: 'BolCalQ', v: 1, order, from, exportedAt: NOW, std: std || stdOld, units });

// ---- 正常: 15ユニットを4人で分担 (1人あたり3〜4ユニット) ----
const all = D.makeUnits(E, ctx, { units: 15, rows: 25, seed: 1, base: NOW - 3600000 });
D.PEOPLE.forEach((name, i) => {
  const mine = all.filter((u) => u.assignee === name);
  write('01_正常_TEST-A_' + name + '.json', pack('TEST-A', name, mine));
});

// ---- 重複: 田中のUnit 1 を、あとから別の内容で更新したもの / 古い内容 ----
const u1 = all.find((u) => u.unitNo === '1');
const newer = D.makeUnits(E, ctx, { units: 1, rows: 10, seed: 77, base: NOW + 3600000, people: ['田中'] })[0];
newer.unitNo = '1'; newer.dwg = u1.dwg;
write('02_重複_Unit1の新しい版(更新が新しい).json', pack('TEST-A', '田中', [newer]));
const older = D.makeUnits(E, ctx, { units: 1, rows: 10, seed: 78, base: NOW - 86400000, people: ['田中'] })[0];
older.unitNo = '1'; older.dwg = u1.dwg;
write('03_重複_Unit1の古い版(更新が古い).json', pack('TEST-A', '田中', [older]));
write('04_重複_完全に同じ内容(田中と同じ).json', pack('TEST-A', '田中', [u1]));

// ---- 別のO/N ----
write('05_別オーダー_TEST-B.json', pack('TEST-B', '佐藤', D.makeUnits(E, ctx, { units: 2, rows: 8, seed: 5, people: ['佐藤'] })));

// ---- 規格が違う (部品の厚みのハッシュが違う) ----
write('06_規格違い_TEST-A.json', pack('TEST-A', '鈴木', D.makeUnits(E, ctx, { units: 2, rows: 8, seed: 6, base: NOW - 7200000, people: ['鈴木'] }).map((u, i) => ({ ...u, unitNo: String(50 + i) })),
  { id: 'builtin:jis-new', name: '新JIS (ISO準拠・暫定値)', hash: 'zzzzzz' }));

// ---- 異常系 ----
const good = JSON.stringify(pack('TEST-A', '高橋', all.filter((u) => u.assignee === '高橋')));
write('10_異常_途中で切れたJSON.json', good.slice(0, Math.floor(good.length * 0.6)));
write('11_異常_別アプリのJSON.json', { hello: 'world', items: [1, 2, 3] });
write('12_異常_空のファイル.json', '');
write('13_異常_unitsが配列でない.json', { app: 'BolCalQ', v: 1, order: 'TEST-A', units: 'なし' });
write('14_異常_明細の中身が壊れている.json', pack('TEST-A', '田中', [{
  id: 'x', unitNo: '90', dwg: null, assignee: undefined, rows: [
    null, {}, { qty: null, size: null, length: 'abc' }, { type: 123, size: '8', length: '20', qty: '5', sw: '5' }, { qty: -3, size: -1, length: 1e12 },
    { type: 'CAP', size: 8, length: 20, qty: 1, extraField: 'これは無視される', swType: { a: 1 } },
  ],
}]));
write('15_異常_ユニット番号が空や重複.json', pack('TEST-A', '田中', [
  { id: 'a', unitNo: '', rows: [] }, { id: 'b', unitNo: '91', rows: [] }, { id: 'c', unitNo: '91', rows: [{ type: 'CAP', size: 8, length: 20, qty: 1 }] }, { id: 'd', unitNo: 92, rows: [] },
]));
write('16_異常_問題のある明細(空・0・巨大など).json', pack('TEST-A', '田中', [{ id: 'w', unitNo: '99', dwg: 'A-WEIRD', assignee: '田中', done: false, updatedAt: NOW, rows: D.weirdRows(D.rng(1)) }]));

// ---- 大量 (動作の重さの確認): 100ユニット × 30行 = 3000行 ----
write('20_大量_100ユニット×30行.json', pack('TEST-BIG', '大量', D.makeUnits(E, ctx, { units: 100, rows: 30, seed: 2, people: D.PEOPLE })));

// ---- 設定の共有ファイル ----
const settings = {
  app: 'BolCalQ', kind: 'settings', v: 2, exportedAt: NOW, from: '取りまとめ',
  types: ['CAP', 'HEX', 'BH', 'FH'], finishes: ['黒HT', '三価W', 'ユニクロ'], notes: ['-', '溶接', '特殊'],
  parts: [...D.TEST_PARTS.map((p) => ({ id: p.id, slot: p.slot, name: p.name, unit: p.unit, verified: true, note: '', rows: p.rows })),
    { id: 'user:xx', slot: 'sw', name: 'ノルトロック', unit: '組', verified: true, note: '予約名と同じ(名前が重複してスキップされるはず)', rows: [] }],
  sets: [{ id: 'user:set-a', name: 'テスト客先セット', verified: true, note: '', sw: 'user:test:sw-nord', pw: 'user:test:pw-big', nt: 'user:test:nt-low' }],
};
write('30_設定_テスト用の部品とセット.json', settings);
write('31_設定_古い形式(patterns).json', { app: 'BolCalQ', kind: 'settings', v: 1, types: ['CAP'], patterns: [{ id: 'user:old', name: '旧形式', rows: [[8, 2, 1.6, 6.5]] }] });
write('32_設定_壊れている.json', '{"app":"BolCalQ","kind":"settings","types":[');

const readme = `# 試験用ファイル

\`node tests/make-testdata.js\` で、作り直せます (同じ内容ができます)。アプリの「入出力 → 取り込み」で読み込みます。

## 正常 (4人で分担した状態を再現)
01_正常_TEST-A_田中 / 佐藤 / 鈴木 / 高橋 ... 15ユニットを4人に割り当てたもの (各3〜4ユニット)。
- 4つを順に、または、まとめて取り込むと、O/N「TEST-A」に、15ユニット × 25行 = 375行 がそろう。
- 取り込み後の「全体集計」は、4人分を足した値と一致するはず。
- 同じファイルを、もう一度取り込むと、「同一でスキップ」になる (増えない)。

## 重複 (同じUnit No.の扱い)
- 02 ... Unit 1 の、更新が **新しい** 版。取り込むと、確認の画面が出て、初期値は「ファイルの内容を採用」。
- 03 ... Unit 1 の、更新が **古い** 版。初期値は「現在の内容を残す」。
- 04 ... 田中のUnit 1 と **完全に同じ** 内容。確認なしで、「同一でスキップ」になる。
- 「両方残す」を選ぶと、ファイル側が「1-2」のような別のUnit名で残る。

## 警告
- 05 ... 別のO/N (TEST-B)。「オーダーが一致しません」の確認が出る。
- 06 ... 規格 (部品の厚み) が違う。「使う部品の厚みがこの端末と違うファイルがあります」の確認が出る。

## 異常系 (エラーにならず、メッセージが出て、データが壊れないこと)
10 途中で切れたJSON / 11 別アプリのJSON / 12 空のファイル → 「取り込めるデータがありません」など。
13 unitsが配列でない → 取り込めない。
14 明細の中身が壊れている (null、文字、マイナス、巨大な数) → 取り込めて、集計で NaN にならない。
15 ユニット番号が空・重複・数値 → 例外にならない。
16 問題のある明細 (空・0・巨大・マイナス・全角など) → 取り込めて、全体集計で NaN にならない。

## 大量
20 100ユニット × 30行 = 3000行。取り込みの時間、集計、ユニット一覧、書き出しの重さを見る。

## 設定の共有 (「設定」タブの「設定ファイルを取り込み」)
30 テスト用の部品と規格セット。「ノルトロック」という名前の部品は、予約名なのでスキップされるはず。
31 古い形式(patterns) → 規格パターンは取り込めないという説明が出て、リスト(種類)だけ取り込める。
32 壊れている → 「JSONとして読めません」。
`;
write('README.md', readme);

console.log('testdata に ' + fs.readdirSync(OUT).length + ' ファイルを出力しました: ' + OUT);
for (const f of fs.readdirSync(OUT).sort()) console.log('  ' + f + '  (' + Math.round(fs.statSync(path.join(OUT, f)).size / 1024) + ' KB)');
