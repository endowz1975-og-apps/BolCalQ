/* テストデータの生成 (開発者モード ?debug=1 と、tests/make-testdata.js の両方で使う)。
 * 本番の画面からは読み込まれない。乱数はシード固定なので、同じ設定なら同じデータになる。 */
(function (root) {
  'use strict';

  const PEOPLE = ['田中', '佐藤', '鈴木', '高橋'];

  // 乱数 (mulberry32)。シードが同じなら、同じ並びになる
  function rng(seed) {
    let a = (seed >>> 0) || 1;
    return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
  const int = (r, a, b) => a + Math.floor(r() * (b - a + 1));
  const weighted = (r, items) => {
    const total = items.reduce((s, x) => s + x[1], 0);
    let v = r() * total;
    for (const [val, w] of items) { v -= w; if (v < 0) return val; }
    return items[items.length - 1][0];
  };

  // SW/PW/NT の使用・不使用の組み合わせ (NT使用時のSW数/PW数も含む)
  const COMBOS = [
    { label: 'NT不使用 SW+PW', nt: false, sw: true, pw: true, w: 8 },
    { label: 'NT不使用 SWのみ', nt: false, sw: true, pw: false, w: 3 },
    { label: 'NT不使用 PWのみ', nt: false, sw: false, pw: true, w: 2 },
    { label: 'NT不使用 座金なし', nt: false, sw: false, pw: false, w: 1 },
    { label: 'NT使用 SW+PW', nt: true, sw: true, pw: true, swN: 1, pwN: 1, w: 4 },
    { label: 'NT使用 PW両側', nt: true, sw: true, pw: true, swN: 1, pwN: 2, w: 3 },
    { label: 'NT使用 SWもPWも両側', nt: true, sw: true, pw: true, swN: 2, pwN: 2, w: 1 },
    { label: 'NT使用 座金なし', nt: true, sw: false, pw: false, swN: 1, pwN: 0, w: 1 },
  ];

  /** テスト用の部品 (厚みの値は仮。実際の規格値ではない) */
  const TEST_PARTS = [
    { id: 'user:test:sw-nord', slot: 'sw', name: 'テスト:ノルトロック', unit: '組', rows: [[6, 1.6], [8, 2.2], [10, 2.8], [12, 3.4], [16, 4.2]] },
    { id: 'user:test:sw-disc', slot: 'sw', name: 'テスト:皿ばね座金(軽)', unit: '個', rows: [[6, 0.9], [8, 1.1], [10, 1.4], [12, 1.7], [16, 2.0]] },
    { id: 'user:test:pw-big', slot: 'pw', name: 'テスト:平座金(特大)', unit: '個', rows: [[6, 1.6], [8, 2.0], [10, 2.5], [12, 3.0], [16, 3.5]] },
    { id: 'user:test:nt-low', slot: 'nt', name: 'テスト:低ナット', unit: '個', rows: [[6, 3.2], [8, 4.0], [10, 5.0], [12, 6.0], [16, 8.0]] },
  ].map((p) => ({ ...p, verified: false, note: 'テスト用の仮の値です', builtin: false, edited: true }));

  const thick = (E, part, size) => E.thicknessOf(part, size);

  /**
   * 明細1行を作る (画面の「明細に追加」と同じ流れ: 計算 → 補正値の自動 → 再計算)
   * ctx: { parts:{sw:[],pw:[],nt:[]}, defaults:{sw,pw,nt}(部品ID), types, finishes, notes }
   */
  function makeRow(E, r, ctx, n) {
    for (let tries = 0; tries < 50; tries++) {
      const size = weighted(r, [[6, 2], [8, 5], [10, 4], [12, 3], [16, 1]]);
      const combo = weighted(r, COMBOS.map((c) => [c, c.w]));
      const eligible = (slot) => ctx.parts[slot].filter((p) => thick(E, p, size) != null);
      const choose = (slot) => {
        const list = eligible(slot);
        if (!list.length) return null;
        const def = list.find((p) => p.id === ctx.defaults[slot]);
        return (def && r() < 0.7) ? def : pick(r, list);
      };
      const parts = { sw: choose('sw'), pw: choose('pw'), nt: choose('nt') };
      if ((combo.sw && !parts.sw) || (combo.pw && !parts.pw) || (combo.nt && !parts.nt)) continue;
      const depth = combo.nt ? 1 : pick(r, [1, 1.5, 2]);
      const t1 = int(r, 3, 15);
      // 母材/タップ深さ: だいたい余裕あり。ときどき浅い(底づき・飛び出しの確認になる)
      const t2 = r() < 0.12 ? Math.max(3, Math.round(size * depth * 0.8)) : Math.round(size * depth + t1 + int(r, 6, 20));
      const inp = { size, sw: combo.sw, pw: combo.pw, nt: combo.nt, shim: weighted(r, [[0, 8], [1, 1], [2, 1]]),
        swCountNt: combo.swN || 1, pwCountNt: combo.pwN || 0, depth, t1, t2, corr: 0, qty: int(r, 1, 40) };
      const base = E.calcLength(inp, parts);
      if (!base.ok) continue;
      const ac = E.autoCorr(inp, parts, 5);
      inp.corr = ac ? ac.corr : 0;
      const res = E.calcLength(inp, parts);
      if (!res.ok) continue;
      return {
        id: 'r' + n + '_' + Math.floor(r() * 1e9).toString(36),
        partNo: 'P' + n, type: weighted(r, [[ctx.types[0] || 'CAP', 6], [ctx.types[1] || 'HEX', 3], [pick(r, ctx.types), 1]]),
        size, length: res.length, qty: inp.qty,
        finish: weighted(r, [['', 3], [pick(r, ctx.finishes.length ? ctx.finishes : ['']), 7]]),
        note: weighted(r, [['-', 8], ['溶接', 1], ['特殊', 1]]),
        sw: res.sw, pw: res.pw, nt: res.nt,
        swType: res.sw ? parts.sw.name : '', pwType: res.pw ? parts.pw.name : '', ntType: res.nt ? parts.nt.name : '',
        _combo: combo.label,   // 確認用 (保存データには含めない)
      };
    }
    throw new Error('明細を作れませんでした (部品の厚みを確認してください)');
  }

  /** ユニットを作る。people人に、順番に割り当てる */
  function makeUnits(E, ctx, opts) {
    const o = Object.assign({ units: 15, rows: 25, seed: 1, people: PEOPLE, done: 0.5, base: 1700000000000 }, opts || {});
    const r = rng(o.seed);
    const units = [];
    for (let u = 1; u <= o.units; u++) {
      const rows = [];
      for (let i = 1; i <= o.rows; i++) { const row = makeRow(E, r, ctx, i); delete row._combo; rows.push(row); }
      units.push({
        id: 'u' + u + '_' + Math.floor(r() * 1e9).toString(36), unitNo: String(u), dwg: 'A-TEST-' + String(u).padStart(2, '0'),
        assignee: o.people[(u - 1) % o.people.length], done: u <= Math.round(o.units * o.done), updatedAt: o.base + u * 1000, rows,
      });
    }
    return units;
  }

  /** 問題のある明細 (手で直した、古いファイルから来た、などで起こりうるもの) */
  function weirdRows(r) {
    const mk = (o) => Object.assign({ id: 'w' + Math.floor((r || Math.random)() * 1e9).toString(36), partNo: '', type: 'CAP', size: 8, length: 20, qty: 1, finish: '', note: '-', sw: 0, pw: 0, nt: 0, swType: '', pwType: '', ntType: '' }, o);
    return [
      mk({ partNo: 'W1 ボルト数が空', qty: '' }),
      mk({ partNo: 'W2 ボルト数0', qty: 0 }),
      mk({ partNo: 'W3 ボルト数が巨大', qty: 999999, sw: 999999, pw: 999999 }),
      mk({ partNo: 'W4 長さがマイナス', length: -5 }),
      mk({ partNo: 'W5 長さが空', length: '' }),
      mk({ partNo: 'W6 サイズが空', size: '' }),
      mk({ partNo: 'W7 種類が空', type: '' }),
      mk({ partNo: 'W8 備考の前後に空白', note: ' - ' }),
      mk({ partNo: 'W9 備考が長い', note: '長い備考'.repeat(40) }),
      mk({ partNo: 'W10 部品名なしでSW数あり(古い形式)', sw: 8, pw: 8, swType: '', pwType: '' }),
      mk({ partNo: 'W11 サイズが小数', size: 2.6, length: 10, sw: 3, swType: 'ばね座金(旧JIS)' }),
      mk({ partNo: 'W12 数が文字列', qty: '8', length: '20', size: '8' }),
      mk({ partNo: 'W13 全角', type: 'ＣＡＰ', note: '－' }),
    ];
  }

  const api = { PEOPLE, COMBOS, TEST_PARTS, rng, makeRow, makeUnits, weirdRows };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BolDebugData = api;
})(typeof self !== 'undefined' ? self : this);
