/* 自動テスト: node tests/run.js
 * 計算エンジン(Excelの期待値)、自動補正の性質、集計の突き合わせ(独立した別の実装と比較)を確認する。 */
'use strict';
const assert = require('assert');
const path = require('path');
const E = require(path.join(__dirname, '..', 'app', 'engine.js'));
const D = require(path.join(__dirname, '..', 'app', 'debug-data.js'));

let pass = 0, fail = 0;
const failures = [];
function test(name, fn) {
  try { fn(); pass++; }
  catch (e) { fail++; failures.push([name, e.message.split('\n')[0]]); }
}
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, (msg || '') + ' 期待 ' + b + ' / 実際 ' + a);

const P = (id) => E.BUILTIN_PARTS.find((p) => p.id === id);
const OLD = { sw: P('builtin:sw-spring-old'), pw: P('builtin:pw-flat-old'), nt: P('builtin:nt-hex-old') };
const NEW = { sw: P('builtin:sw-spring-new'), pw: P('builtin:pw-flat-new'), nt: P('builtin:nt-hex-new') };
const base = { size: 8, sw: true, pw: true, nt: false, shim: 0, swCountNt: 1, pwCountNt: 0, depth: 1, t1: 5, t2: 20, corr: 0, qty: 8 };

/* ===== 計算エンジン (Excel v2.3 の期待値) ===== */
test('M8 SW+PW(旧JIS): 演算結果17 / 補正+3 → 長さ20 / SW8 PW8', () => {
  const r = E.calcLength(base, OLD);
  assert.strictEqual(r.raw, 17); assert.strictEqual(r.sw, 8); assert.strictEqual(r.pw, 8); assert.strictEqual(r.nt, 0);
  const ac = E.autoCorr(base, OLD, 5); assert.strictEqual(ac.corr, 3); assert.strictEqual(ac.length, 20);
  assert.strictEqual(E.calcLength({ ...base, corr: 3 }, OLD).length, 20);
});
test('M10 NT使用(旧JIS): 演算結果32 / SW4 PW8 NT4', () => {
  const r = E.calcLength({ ...base, size: 10, nt: true, pwCountNt: 2, t1: 6, t2: 12, qty: 4 }, OLD);
  assert.strictEqual(r.raw, 32); assert.strictEqual(r.sw, 4); assert.strictEqual(r.pw, 8); assert.strictEqual(r.nt, 4);
});
test('NT使用でSWを両側(SW数2): 演算結果34 / SW数は2倍', () => {
  const r = E.calcLength({ ...base, size: 10, nt: true, pwCountNt: 2, swCountNt: 2, t1: 6, t2: 12, qty: 4 }, OLD);
  assert.strictEqual(r.raw, 34); assert.strictEqual(r.sw, 8);
});
test('新JIS NT使用: 演算結果33', () => {
  assert.strictEqual(E.calcLength({ ...base, size: 10, nt: true, pwCountNt: 2, t1: 6, t2: 12, qty: 4 }, NEW).raw, 33);
});
test('NT使用時はボルト数を足さない (v2.3 Excelの誤りを直した)', () => {
  const a = E.calcLength({ ...base, size: 10, nt: true, pwCountNt: 2, t1: 6, t2: 12, qty: 4 }, OLD).raw;
  const b = E.calcLength({ ...base, size: 10, nt: true, pwCountNt: 2, t1: 6, t2: 12, qty: 400 }, OLD).raw;
  assert.strictEqual(a, b);
});
test('NT使用時、SW/PW/NTを使わない場合の数', () => {
  const r = E.calcLength({ ...base, nt: true, sw: false, pw: false, pwCountNt: 0 }, OLD);
  assert.strictEqual(r.sw, 0); assert.strictEqual(r.pw, 0); assert.strictEqual(r.nt, 8);
});
test('ノルトロック M8 厚み2.4: 演算結果17、数量は組', () => {
  const parts = { ...OLD, sw: { ...P('builtin:sw-nordlock'), rows: [[8, 2.4]] } };
  const r = E.calcLength(base, parts); assert.strictEqual(r.raw, 17); assert.strictEqual(r.sw, 8);
});
test('厚みが無い部品はエラー / 使わないスロットは厚み不要', () => {
  const nl = { ...OLD, sw: P('builtin:sw-nordlock') };
  const r = E.calcLength(base, nl); assert.strictEqual(r.ok, false); assert.ok(r.error.includes('ノルトロック'));
  assert.strictEqual(E.calcLength({ ...base, sw: false, pw: false }, nl).ok, true);
});
test('部品が選ばれていない場合のエラー', () => {
  assert.strictEqual(E.calcLength(base, { sw: null, pw: OLD.pw, nt: OLD.nt }).ok, false);
});
test('かかり判定: M6 嵌合1.5 子5 SW/PWなし', () => {
  const inp = { ...base, size: 6, sw: false, pw: false, depth: 1.5, t1: 5, t2: 20 };
  const a = E.calcLength({ ...inp, corr: -2 }, OLD);   // 長さ12 → 実7 < 必要9
  assert.strictEqual(a.length, 12); near(a.actual, 7); near(a.need, 9); assert.strictEqual(a.shallow, true);
  const b = E.calcLength({ ...inp, corr: 0 }, OLD);    // 長さ14 → 実9 = 必要9
  assert.strictEqual(b.shallow, false);
});
test('底づき判定: 実際のかかり > 母材/タップ深さ。タップ深さ0は判定しない', () => {
  const inp = { ...base, size: 6, sw: false, pw: false, depth: 1.5, t1: 5, t2: 10, corr: 3 };
  assert.strictEqual(E.calcLength(inp, OLD).over, true);
  assert.strictEqual(E.calcLength({ ...inp, t2: 0 }, OLD).over, false);
  assert.strictEqual(E.calcLength({ ...inp, nt: true, t2: 10 }, OLD).over, false);   // NT使用は判定しない
});
test('Excel式の四捨五入 (0.5は絶対値が大きい方へ)', () => {
  assert.strictEqual(E.xround(16.5), 17); assert.strictEqual(E.xround(-16.5), -17); assert.strictEqual(E.xround(16.4), 16);
});

/* ===== 自動補正の性質 ===== */
test('自動補正: 5mm刻みの長さになる (見つかった場合)', () => {
  const r = D.rng(7);
  let n = 0;
  for (let i = 0; i < 2000; i++) {
    const inp = { size: [6, 8, 10, 12][Math.floor(r() * 4)], sw: r() < 0.7, pw: r() < 0.7, nt: r() < 0.4, shim: Math.floor(r() * 3), swCountNt: 1 + Math.floor(r() * 2),
      pwCountNt: Math.floor(r() * 3), depth: [1, 1.5, 2][Math.floor(r() * 3)], t1: 3 + Math.floor(r() * 12), t2: Math.floor(r() * 40), corr: 0, qty: 1 };
    const ac = E.autoCorr(inp, OLD, 5);
    if (!ac) continue;
    n++;
    assert.strictEqual(ac.length % 5, 0, '長さが5の倍数でない ' + JSON.stringify(inp));
    const res = E.calcLength({ ...inp, corr: ac.corr }, OLD);
    assert.strictEqual(res.length, ac.length, '補正後の長さが一致しない');
    if (inp.nt) assert.ok(ac.corr >= 0 && ac.corr < 5, 'NT使用は切り上げ(0〜4) ' + ac.corr);
    if (ac.how === 'up' || ac.how === 'exact') assert.ok(ac.corr >= 0 && ac.corr < 5);
    // 両立できた結果(exact/up/upMore/down)は、浅くも底づきでもない。downShallow(底づき回避で短くした結果、かかりは浅い)と none は対象外
    if (!inp.nt && ['exact', 'up', 'upMore', 'down'].includes(ac.how)) assert.ok(!res.shallow && !res.over, ac.how + ' なのに浅い/底づき ' + JSON.stringify(inp));
    if (ac.how === 'downShallow') assert.ok(!res.over, 'downShallow は底づきしない');
  }
  assert.ok(n > 1500);
});
test('自動補正: 例 (M10 嵌合1 子3 母9 → 底づき回避で10)', () => {
  const ac = E.autoCorr({ ...base, size: 10, sw: false, pw: false, depth: 1, t1: 3, t2: 9 }, OLD, 5);
  assert.strictEqual(ac.how, 'downShallow'); assert.strictEqual(ac.length, 10); assert.strictEqual(ac.corr, -3);
});
test('自動補正: かかり不足は長くする (M10 SW/PW 子6 嵌合1 → 25)', () => {
  const ac = E.autoCorr({ ...base, size: 10, depth: 1, t1: 6, t2: 30 }, OLD, 5);
  assert.strictEqual(ac.how, 'upMore'); assert.strictEqual(ac.length, 25);
});
test('自動補正: 刻みを変える (2mm)', () => {
  const ac = E.autoCorr(base, OLD, 2); assert.strictEqual(ac.length % 2, 0);
});

/* ===== 集計の突き合わせ (独立した別の実装と比較) ===== */
const parts = (list) => ({
  sw: [...E.BUILTIN_PARTS.filter((p) => p.slot === 'sw'), ...D.TEST_PARTS.filter((p) => p.slot === 'sw')],
  pw: [...E.BUILTIN_PARTS.filter((p) => p.slot === 'pw'), ...D.TEST_PARTS.filter((p) => p.slot === 'pw')],
  nt: [...E.BUILTIN_PARTS.filter((p) => p.slot === 'nt'), ...D.TEST_PARTS.filter((p) => p.slot === 'nt')],
});
const ctx = { parts: parts(), defaults: { sw: 'builtin:sw-spring-old', pw: 'builtin:pw-flat-old', nt: 'builtin:nt-hex-old' }, types: ['CAP', 'HEX', 'BH'], finishes: ['黒HT', '三価W'], notes: ['-'] };

// 別実装: Number() とオブジェクトのキーだけで数える
function refAggregate(rows) {
  const bolts = {}, sw = {}, pw = {}, nt = {};
  const N = (v) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
  for (const r of rows) {
    const k = JSON.stringify([r.type, N(r.size), N(r.length), r.finish, r.note]);
    bolts[k] = (bolts[k] || 0) + N(r.qty);
    for (const [m, cnt, name] of [[sw, r.sw, r.swType], [pw, r.pw, r.pwType], [nt, r.nt, r.ntType]]) {
      if (!N(cnt)) continue;
      const kk = JSON.stringify([name || '', N(r.size)]);
      m[kk] = (m[kk] || 0) + N(cnt);
    }
  }
  return { bolts, sw, pw, nt };
}
const asMap = (list, keyFn, valFn) => { const m = {}; for (const x of list) m[keyFn(x)] = valFn(x); return m; };
function sameAgg(rows) {
  const a = E.aggregate(rows), ref = refAggregate(rows);
  assert.deepStrictEqual(asMap(a.bolts, (b) => JSON.stringify([b.type, b.size, b.length, b.finish, b.note]), (b) => b.qty), ref.bolts, 'ボルトの集計');
  for (const s of ['sw', 'pw', 'nt']) assert.deepStrictEqual(asMap(a[s], (x) => JSON.stringify([x.type, x.size]), (x) => x.qty), ref[s], s + 'の集計');
  return a;
}
const sumQty = (list) => list.reduce((s, x) => s + x.qty, 0);

test('集計: 15ユニット×25行 (シード1〜30) が、別実装と一致する', () => {
  for (let seed = 1; seed <= 30; seed++) {
    const units = D.makeUnits(E, ctx, { units: 15, rows: 25, seed });
    sameAgg(units.flatMap((u) => u.rows));
  }
});
test('集計: 合計ボルト数 = 全明細のボルト数の合計 / SW・PW・NT の合計も一致', () => {
  const units = D.makeUnits(E, ctx, { units: 15, rows: 25, seed: 3 });
  const rows = units.flatMap((u) => u.rows), a = E.aggregate(rows);
  assert.strictEqual(sumQty(a.bolts), rows.reduce((s, r) => s + r.qty, 0));
  assert.strictEqual(sumQty(a.sw), rows.reduce((s, r) => s + r.sw, 0));
  assert.strictEqual(sumQty(a.pw), rows.reduce((s, r) => s + r.pw, 0));
  assert.strictEqual(sumQty(a.nt), rows.reduce((s, r) => s + r.nt, 0));
});
test('集計: ユニットごとの合計を足すと、全体と一致する', () => {
  const units = D.makeUnits(E, ctx, { units: 15, rows: 25, seed: 5 });
  const total = E.aggregate(units.flatMap((u) => u.rows));
  const per = units.map((u) => E.aggregate(u.rows));
  assert.strictEqual(per.reduce((s, a) => s + sumQty(a.bolts), 0), sumQty(total.bolts));
  assert.strictEqual(per.reduce((s, a) => s + sumQty(a.sw), 0), sumQty(total.sw));
});
test('集計: 4人に分けて、あとで1つにまとめても同じ (分担と統合)', () => {
  const units = D.makeUnits(E, ctx, { units: 15, rows: 25, seed: 9 });
  const whole = E.aggregate(units.flatMap((u) => u.rows));
  const byPerson = D.PEOPLE.map((p) => units.filter((u) => u.assignee === p));
  assert.strictEqual(byPerson.reduce((s, l) => s + l.length, 0), 15);
  const merged = byPerson.flat();   // 取り込みで、全員のユニットが揃った状態
  assert.deepStrictEqual(E.aggregate(merged.flatMap((u) => u.rows)), whole);
});
test('集計: 空の明細・ユニットが空でも壊れない', () => {
  const a = E.aggregate([]); assert.deepStrictEqual(a, { bolts: [], sw: [], pw: [], nt: [] });
  assert.doesNotThrow(() => E.aggregate([{}]));
});
test('集計: 同じ部品でも、部品の種類が違えば別の行になる (ばね座金とノルトロック)', () => {
  const mk = (swType, qty) => ({ type: 'CAP', size: 8, length: 20, finish: '', note: '-', qty, sw: qty, pw: 0, nt: 0, swType, pwType: '', ntType: '' });
  const a = E.aggregate([mk('ばね座金(旧JIS)', 8), mk('ノルトロック', 4), mk('ばね座金(旧JIS)', 2)]);
  assert.strictEqual(a.sw.length, 2); assert.strictEqual(a.sw.find((x) => x.type === 'ノルトロック').qty, 4); assert.strictEqual(a.sw.find((x) => x.type.startsWith('ばね')).qty, 10);
  assert.strictEqual(a.bolts.length, 1); assert.strictEqual(a.bolts[0].qty, 14);
});
test('集計: 種類・サイズ・長さ・処理・備考が1つでも違えば、別の行', () => {
  const b = { type: 'CAP', size: 8, length: 20, finish: '黒HT', note: '-', qty: 1, sw: 0, pw: 0, nt: 0 };
  const a = E.aggregate([b, { ...b, type: 'HEX' }, { ...b, size: 10 }, { ...b, length: 25 }, { ...b, finish: '' }, { ...b, note: '溶接' }, b]);
  assert.strictEqual(a.bolts.length, 6); assert.strictEqual(a.bolts.find((x) => x.type === 'CAP' && x.size === 8 && x.length === 20 && x.finish === '黒HT' && x.note === '-').qty, 2);
});
test('集計: 問題のある明細(空・0・文字列・巨大・負)で、NaN/例外にならない', () => {
  const rows = D.weirdRows(D.rng(1));
  const a = E.aggregate(rows);
  for (const list of [a.bolts, a.sw, a.pw, a.nt]) for (const x of list) { assert.ok(Number.isFinite(x.qty), 'qty が NaN'); if ('size' in x) assert.ok(Number.isFinite(x.size)); }
  assert.ok(a.bolts.every((x) => Number.isFinite(x.length)));
});
test('集計: ボルト数が文字列でも数えられる / 巨大な数でも桁あふれしない', () => {
  const a = E.aggregate([{ type: 'CAP', size: '8', length: '20', finish: '', note: '-', qty: '8', sw: 0, pw: 0, nt: 0 }, { type: 'CAP', size: 8, length: 20, finish: '', note: '-', qty: 999999, sw: 999999, pw: 0, nt: 0 }]);
  assert.strictEqual(a.bolts.length, 1); assert.strictEqual(a.bolts[0].qty, 1000007); assert.strictEqual(a.sw[0].qty, 999999);
});
test('集計: 小数のサイズ(M2.6)も、そのまま集計される', () => {
  const a = E.aggregate([{ type: 'CAP', size: 2.6, length: 10, finish: '', note: '-', qty: 3, sw: 3, pw: 0, nt: 0, swType: 'ばね座金(旧JIS)' }]);
  assert.strictEqual(a.bolts[0].size, 2.6); assert.strictEqual(a.sw[0].size, 2.6);
});
test('生成データ: 組み合わせが偏りなく含まれる (NT使用/不使用、SW両側、ノルトロックなど)', () => {
  const rows = D.makeUnits(E, ctx, { units: 15, rows: 25, seed: 1 }).flatMap((u) => u.rows);
  assert.ok(rows.some((r) => r.nt > 0) && rows.some((r) => r.nt === 0));
  assert.ok(rows.some((r) => r.sw > r.qty), 'SW両側が無い');
  assert.ok(rows.some((r) => r.swType.includes('ノルトロック')));
  assert.ok(rows.some((r) => r.sw === 0) && rows.some((r) => r.pw === 0));
  assert.ok(new Set(rows.map((r) => r.size)).size >= 4 && new Set(rows.map((r) => r.type)).size >= 2);
});

/* ===== 結果 ===== */
console.log('\n' + (fail ? '失敗あり' : 'すべて成功') + ': 成功 ' + pass + ' / 失敗 ' + fail);
for (const [name, msg] of failures) console.log('  ✕ ' + name + '\n      ' + msg);
process.exit(fail ? 1 : 0);
