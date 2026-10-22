/* BolCalQ 計算エンジン (ボルト計算v2.3.xlsm の「ボルト長さ計算」「総数計算」と同等 + 部品の種類) */
(function (root) {
  'use strict';

  /* ---- 規格 ----
   * 部品(parts): SW(座金)・PW(平座金)・NT(ナット)の「種類」。サイズ別の厚みを持つ。
   *   { id, slot:'sw'|'pw'|'nt', name, unit:'個'|'組', verified, note, rows:[[サイズ, 厚み], ...] }
   * 規格セット(sets): 部品の既定の組み合わせ。オーダーごとに選ぶ。 { id, name, sw, pw, nt, verified, note }
   * builtin のものは master.json でも配信され、オンライン時に更新できる。
   * verified:false の値は暫定。原本やカタログで確認してから使うこと。 */
  const STANDARDS_VERSION = 2;

  // 旧Excel(v2.3)の厚み表 [サイズ, SW厚, PW厚, NT厚]
  const OLD = [
    [2, 0.5, 0.4, 1.6], [2.6, 0.6, 0.5, 2], [3, 0.7, 0.5, 2.4], [4, 1, 0.5, 3.2],
    [5, 1.3, 0.8, 4], [6, 1.5, 1, 5], [8, 2, 1.6, 6.5], [10, 2.5, 1.6, 8],
    [12, 3, 2.3, 10], [14, 3.5, 2.6, 11], [16, 4, 2.6, 13], [18, 4.3, 2.6, 15],
    [20, 5.1, 3.2, 16], [24, 5.9, 4, 19], [30, 7.5, 4.5, 24],
  ];
  // 新JIS(ISO準拠・暫定): PW=ISO 7089系 / NT=ISO 4032系 の呼び寸法。SWは旧JISと同じ
  const NEW = [
    [2, 0.5, 0.3, 1.6], [2.5, 0.6, 0.5, 2], [3, 0.7, 0.5, 2.4], [4, 1, 0.8, 3.2],
    [5, 1.3, 1, 4.7], [6, 1.5, 1.6, 5.2], [8, 2, 1.6, 6.8], [10, 2.5, 2, 8.4],
    [12, 3, 2.5, 10.8], [14, 3.5, 2.5, 12.8], [16, 4, 3, 14.8], [18, 4.3, 3, 15.8],
    [20, 5.1, 3, 18], [24, 5.9, 4, 21.5], [30, 7.5, 4, 25.6],
  ];
  const col = (tbl, i) => tbl.map((r) => [r[0], r[i]]);

  const BUILTIN_PARTS = [
    { id: 'builtin:sw-spring-old', slot: 'sw', name: 'ばね座金(旧JIS)', unit: '個', verified: true, note: '確認済みの厚み表。', rows: col(OLD, 1) },
    { id: 'builtin:sw-spring-new', slot: 'sw', name: 'ばね座金(新JIS)', unit: '個', verified: false, note: '旧JISと同じ値を仮に入れています。JIS B 1251の原本で確認してください。', rows: col(NEW, 1) },
    { id: 'builtin:sw-disc-light', slot: 'sw', name: '皿ばね座金(軽荷重)', unit: '個', verified: false, note: '厚みは未入力です。JIS B 1251などの原本を見て、サイズ別の厚みを入力してください。', rows: [] },
    { id: 'builtin:sw-disc-heavy', slot: 'sw', name: '皿ばね座金(重荷重)', unit: '個', verified: false, note: '厚みは未入力です。JIS B 1251などの原本を見て、サイズ別の厚みを入力してください。', rows: [] },
    { id: 'builtin:sw-nordlock', slot: 'sw', name: 'ノルトロック', unit: '組', verified: false, note: '厚みは未入力です。メーカーのカタログを見て、1組(2枚)の合計の厚みを入力してください。', rows: [] },
    { id: 'builtin:pw-flat-old', slot: 'pw', name: '平座金(旧JIS)', unit: '個', verified: true, note: '確認済みの厚み表。', rows: col(OLD, 2) },
    { id: 'builtin:pw-flat-new', slot: 'pw', name: '平座金(新JIS)', unit: '個', verified: false, note: 'ISO 7089系の呼び寸法を元にした暫定値です。JIS B 1256の原本で確認してください。', rows: col(NEW, 2) },
    { id: 'builtin:nt-hex-old', slot: 'nt', name: '六角ナット(旧JIS)', unit: '個', verified: true, note: '確認済みの厚み表。', rows: col(OLD, 3) },
    { id: 'builtin:nt-hex-new', slot: 'nt', name: '六角ナット(新JIS)', unit: '個', verified: false, note: 'ISO 4032系の呼び寸法を元にした暫定値です。JIS B 1181の原本で確認してください。', rows: col(NEW, 3) },
  ];
  const BUILTIN_SETS = [
    { id: 'builtin:jis-old', name: '旧JIS', verified: true, note: '', sw: 'builtin:sw-spring-old', pw: 'builtin:pw-flat-old', nt: 'builtin:nt-hex-old' },
    { id: 'builtin:jis-new', name: '新JIS (ISO準拠・暫定値)', verified: false, note: 'PW/NTは暫定値です。原本で確認してください。', sw: 'builtin:sw-spring-new', pw: 'builtin:pw-flat-new', nt: 'builtin:nt-hex-new' },
  ];

  /* Master: 配布される基準設定 (master.json の初期内容)。端末内にも控えを持ち「Masterに戻す」に使う */
  const MASTER = {
    name: 'Master', version: STANDARDS_VERSION,
    types: ['CAP', 'HEX'], finishes: ['黒HT', '三価W'], notes: ['-'],
    parts: BUILTIN_PARTS, sets: BUILTIN_SETS,
  };

  const DEFAULT_SIZES = OLD.map((r) => r[0]);

  // Excel の ROUND(x,0) と同じ (0.5 は絶対値が大きい方へ)
  const xround = (x) => (x < 0 ? -Math.round(-x) : Math.round(x));
  const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };

  /** 部品のサイズ別の厚み (なければ null) */
  function thicknessOf(part, size) {
    if (!part) return null;
    const row = (part.rows || []).find((r) => num(r[0]) === size);
    return row ? num(row[1]) : null;
  }

  /**
   * 長さ計算。inp:
   *  size, sw/pw/nt(boolean=使用), shim(厚ワッシャ・シム), swCountNt(NT使用時SW数・既定1), pwCountNt(NT使用時PW数),
   *  depth(嵌合量・×径), t1(子材), t2(母材・タップ深さ), corr(補正値), qty(ボルト数)
   * parts: { sw, pw, nt } 使う部品 (厚み表を持つ)。使わないスロットは null でもよい
   * NT使用時は NT厚を足す (v2.3 Excel は誤ってボルト数を足していた)
   */
  function isCountersunk(type) { return /皿/.test(String(type || '')); }

  function calcLength(inp, parts) {
    const size = num(inp.size), qty = num(inp.qty);
    parts = parts || {};
    const look = (part, label, used) => {
      if (!used) return { t: 0 };
      if (!part) return { err: label + 'の部品が選ばれていません' };
      const t = thicknessOf(part, size);
      return t == null ? { err: label + '「' + part.name + '」に M' + inp.size + ' の厚みがありません' } : { t };
    };
    // 皿ボルトは、ナットを使わないときSW・PWを使わない (頭は座ぐりに埋まる)
    const csk = isCountersunk(inp.type), noWasher = csk && !inp.nt;
    const useSW = !!inp.sw && !noWasher, usePW = !!inp.pw && !noWasher;
    const a = look(parts.sw, 'SW', useSW), b = look(parts.pw, 'PW', usePW), c = look(parts.nt, 'NT', inp.nt);
    const err = a.err || b.err || c.err;
    if (err) return { ok: false, error: err };
    const swT = a.t, pwT = b.t, ntT = c.t;
    const shim = num(inp.shim), pwN = num(inp.pwCountNt), depth = num(inp.depth);
    const swN = (inp.swCountNt === '' || inp.swCountNt == null) ? 1 : num(inp.swCountNt);   // NT使用時の1本あたりSW数 (両側なら2)
    const t1 = num(inp.t1), t2 = num(inp.t2), corr = num(inp.corr);

    // 皿ボルトは全長 = (子材 + 母材 または 嵌合量) + 頭の高さ (+補正値)。頭の高さは設定の表 (サイズ別) から渡される
    const head = csk ? num(inp.headH) : 0;
    const noNT = xround(size * depth + shim + t1 + swT + pwT + head);
    const withNT = xround(t1 + t2 + shim + ntT + swT * swN + pwT * pwN + head);
    const raw = inp.nt ? withNT : noNT;
    const length = raw + corr;

    // かかり判定 (Excel: 長さ判定1=必要かかり J6 / 長さ判定2=実際のかかり K6)。NT不使用(タップ)のときだけ意味がある
    const need = size * depth;                         // 必要かかり = サイズ × 嵌合量
    const actual = length - head - swT - pwT - shim - t1;   // 実際のかかり = 長さ - 頭 - SW - PW - シム - 子材 (頭は皿ボルトのみ)

    return {
      ok: true,
      swT, pwT, ntT, raw, length,
      check: actual, need, actual, csk, head,
      shallow: !inp.nt && need > 0 && actual < need - 1e-9,
      // タップ深さが未入力(0)のときは判定しない (Excelは空欄だと常に黄色になってしまうため)
      over: !inp.nt && t2 > 0 && actual > t2 + 1e-9, tap: t2,
      noWasher,
      sw: useSW ? qty * (inp.nt ? swN : 1) : 0,
      pw: inp.nt ? qty * pwN : (usePW ? qty : 0),
      nt: inp.nt ? qty : 0,
    };
  }

  /**
   * 補正値の自動決定。長さを step(mm) 刻みにそろえる。基本は + 側(切り上げ)。
   *  - NT使用: 常に切り上げ (マイナスだとかかりが浅くなるため)
   *  - NT不使用: 切り上げた長さが底づき(かかり > タップ深さ)なら、底づきしなくなるまで step ずつ短く。
   *              かかりが浅いなら、足りるまで step ずつ長く (底づきになる手前で打ち切り)
   * @returns {{corr:number,length:number,how:string,found:boolean}|null}
   *   how: exact / up / upMore / down / downShallow(底づき回避で短くしたが、かかりが浅い) / none(見つからず→切り上げで仮設定)
   */
  function autoCorr(inp, parts, step) {
    step = step > 0 ? step : 5;
    const base = calcLength({ ...inp, corr: 0 }, parts);
    if (!base.ok) return null;
    const EPS = 1e-9, raw = base.raw;
    const up = Math.ceil(raw / step - EPS) * step;
    const mk = (L, how, found) => ({ corr: L - raw, length: L, how, found: found !== false });
    if (inp.nt) return mk(up, up === raw ? 'exact' : 'up');
    const t1 = num(inp.t1), shim = num(inp.shim), t2 = num(inp.t2), need = base.need;
    const state = (L) => { const a = L - base.swT - base.pwT - shim - t1; return { over: t2 > 0 && a > t2 + EPS, shallow: need > 0 && a < need - EPS }; };
    const st = state(up);
    if (!st.over && !st.shallow) return mk(up, up === raw ? 'exact' : 'up');
    if (st.over) {
      // 底づきしなくなるまで短くする (その結果かかりが浅くなる場合は、登録前の確認で知らせる)
      for (let L = up - step; L >= step; L -= step) { const x = state(L); if (!x.over) return mk(L, x.shallow ? 'downShallow' : 'down'); }
    } else {
      for (let L = up + step; L <= up + step * 20; L += step) { const x = state(L); if (x.over) break; if (!x.shallow) return mk(L, 'upMore'); }
    }
    return mk(up, 'none', false);
  }

  const cmpStr = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const keyOf = (r) => [r.type, r.size, r.length, r.finish, r.note].join('\u0001');

  /** 明細行(複数ユニット可)を 種類/サイズ/長さ/処理/備考 で合算し、SW/PW/NT は 部品の種類×サイズ で合算する */
  function aggregate(rows) {
    const bolts = new Map(), sw = new Map(), pw = new Map(), nt = new Map();
    const addTo = (m, name, size, qty) => {
      if (!qty) return;
      const k = name + '\u0001' + size;
      if (!m.has(k)) m.set(k, { type: name, size, qty: 0 });
      m.get(k).qty += qty;
    };
    for (const r of rows) {
      const k = keyOf(r);
      if (!bolts.has(k)) bolts.set(k, { type: r.type, size: num(r.size), length: num(r.length), finish: r.finish, note: r.note, qty: 0 });
      bolts.get(k).qty += num(r.qty);
      addTo(sw, r.swType || '', num(r.size), num(r.sw));
      addTo(pw, r.pwType || '', num(r.size), num(r.pw));
      addTo(nt, r.ntType || '', num(r.size), num(r.nt));
    }
    const sorted = [...bolts.values()].sort((a, b) =>
      cmpStr(a.type, b.type) || a.size - b.size || a.length - b.length || cmpStr(a.finish, b.finish) || cmpStr(a.note, b.note));
    const toList = (m) => [...m.values()].sort((a, b) => cmpStr(a.type, b.type) || a.size - b.size);
    return { bolts: sorted, sw: toList(sw), pw: toList(pw), nt: toList(nt) };
  }

  /** 使う部品の厚みの簡易ハッシュ (ファイル間で規格が揃っているかの確認用) */
  function partsHash(parts) {
    const s = ['sw', 'pw', 'nt'].map((k) => {
      const p = parts && parts[k];
      return p ? p.name + ':' + (p.rows || []).map((r) => r.map(num).join(',')).join(';') : '';
    }).join('|');
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
    return h.toString(36);
  }

  const api = { STANDARDS_VERSION, MASTER, BUILTIN_PARTS, BUILTIN_SETS, DEFAULT_SIZES, thicknessOf, calcLength, isCountersunk, autoCorr, aggregate, xround, partsHash };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Engine = api;
})(typeof self !== 'undefined' ? self : this);
