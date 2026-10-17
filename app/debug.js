/* 開発者モード (?debug=1 を付けて開いたときだけ読み込まれる)。設定タブの最下部に「テストデータ」の枠を出す。
 * 通常の画面では、このファイルは読み込まれない。 */
(function () {
  'use strict';
  const B = window.__bol, D = window.BolDebugData, E = B.E, h = B.h;
  if (!B || !D) return;
  const state = { units: 15, rows: 25, seed: 1, people: D.PEOPLE.join(',') };
  let report = '';
  const clone = (o) => JSON.parse(JSON.stringify(o));

  // 本番のデータに触らないよう、テスト用のオーダーは「TEST-」で始める
  const isTest = (o) => String(o || '').startsWith('TEST-');

  function ensureTestParts() {
    const S = B.S;
    for (const tp of D.TEST_PARTS) if (!S.pat.parts.some((p) => p.id === tp.id)) S.pat.parts.push(clone(tp));
  }
  function context() {
    const S = B.S, parts = { sw: [], pw: [], nt: [] };
    S.pat.parts.forEach((p) => parts[p.slot].push(p));
    const set = B.activeSet();
    return { parts, defaults: { sw: set.sw, pw: set.pw, nt: set.nt }, types: S.types, finishes: S.finishes, notes: S.notes };
  }
  const nextTestNo = () => {
    const S = B.S, used = new Set([S.order, ...S.orders.map((o) => o.order)]);
    let n = 1, no = 'TEST-001';
    while (used.has(no)) no = 'TEST-' + String(++n).padStart(3, '0');
    return no;
  };

  function summarize(units) {
    const rows = units.flatMap((u) => u.rows);
    const count = (f) => rows.filter(f).length;
    return units.length + 'ユニット / ' + rows.length + '行 ・ NT使用 ' + count((r) => r.nt > 0) + ' ・ SW両側 ' + count((r) => r.sw > r.qty) +
      ' ・ SWなし ' + count((r) => r.sw === 0) + ' ・ PWなし ' + count((r) => r.pw === 0) + ' ・ ノルトロック ' + count((r) => (r.swType || '').includes('ノルトロック')) +
      ' ・ 種類 ' + [...new Set(rows.map((r) => r.type))].join('/') + ' ・ サイズ M' + [...new Set(rows.map((r) => r.size))].sort((a, b) => a - b).join('/M');
  }

  function createOrder() {
    const S = B.S;
    ensureTestParts();
    const people = state.people.split(/[,、\s]+/).filter(Boolean);
    const t0 = performance.now();
    const units = D.makeUnits(E, context(), { units: state.units, rows: state.rows, seed: state.seed, people: people.length ? people : D.PEOPLE });
    const t1 = performance.now();
    B.startOrder(nextTestNo(), S.pat.active);
    S.units = units; S.sel = units[0].id; S.me = (people[0] || '');
    B.save();
    B.go('total');
    const t2 = performance.now();
    report = 'O/N ' + S.order + ' を作成: ' + summarize(units) + '  [生成 ' + Math.round(t1 - t0) + 'ms / 保存+集計の描画 ' + Math.round(t2 - t1) + 'ms]';
    B.toast('テストオーダーを作りました');
    B.go('std');
  }

  function addWeird() {
    const S = B.S, u = S.units.find((x) => x.id === S.sel);
    if (!u) { B.toast('先にユニットを選んでください(ユニットタブ)'); return; }
    u.rows.push(...D.weirdRows(D.rng(state.seed)));
    u.updatedAt = Date.now(); B.save(); B.go('units');
    B.toast('問題のある明細を ' + D.weirdRows(D.rng(1)).length + ' 行、Unit ' + u.unitNo + ' に足しました');
  }

  function clearTests() {
    const S = B.S;
    S.orders = S.orders.filter((o) => !isTest(o.order));
    if (isTest(S.order)) B.deleteOrder(S.orderId);
    const ids = new Set(D.TEST_PARTS.map((p) => p.id));
    S.pat.parts = S.pat.parts.filter((p) => !ids.has(p.id));
    for (const k of Object.keys(S.calc.parts || {})) if (ids.has(S.calc.parts[k])) delete S.calc.parts[k];
    S.pat.sets.forEach((st) => { for (const slot of ['sw', 'pw', 'nt']) if (ids.has(st[slot])) st[slot] = (S.pat.parts.find((p) => p.slot === slot) || {}).id; });
    report = ''; B.save(); B.render(); B.toast('テスト用のオーダーと部品を消しました');
  }

  function numInput(key, label, min, max) {
    return h('div', { class: 'field' }, h('label', {}, label),
      h('input', { type: 'number', value: state[key], min, max, onchange: (e) => { const v = parseInt(e.target.value, 10); state[key] = Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : state[key]; e.target.value = state[key]; } }));
  }

  function panel() {
    const S = B.S;
    const testOrders = [S.order, ...S.orders.map((o) => o.order)].filter(isTest);
    return h('div', { class: 'panel', style: 'border:2px dashed #b4540a' },
      h('h2', {}, '🧪 テストデータ (開発者モード)'),
      h('p', { class: 'muted', style: 'margin-top:0' }, 'アドレスに ?debug=1 を付けて開いたときだけ表示されます。作るオーダーは、O/Nが「TEST-」で始まります。本番のオーダーには触りません。シードを同じにすると、同じデータができます。'),
      h('div', { class: 'grid', style: 'grid-template-columns:repeat(auto-fill,minmax(140px,1fr))' },
        numInput('units', 'ユニット数', 1, 60), numInput('rows', '1ユニットの明細行数', 1, 200), numInput('seed', 'シード', 1, 99999),
        h('div', { class: 'field' }, h('label', {}, '担当者 (カンマ区切り)'), h('input', { value: state.people, onchange: (e) => { state.people = e.target.value; } }))),
      h('div', { class: 'row', style: 'margin-top:10px' },
        h('button', { class: 'btn primary', onclick: createOrder }, '通常運用のテストオーダーを作る'),
        h('button', { class: 'btn', onclick: addWeird }, '問題のある明細を、いまのユニットに足す'),
        h('button', { class: 'btn danger', onclick: clearTests }, 'テスト用のオーダーと部品を消す')),
      report ? h('p', { class: 'hint', style: 'margin:10px 0 0' }, report) : null,
      h('p', { class: 'muted', style: 'margin:8px 0 0' }, 'テスト用の部品(ノルトロックなどの仮の厚み)も、一緒に追加されます。現在のテストオーダー: ' + (testOrders.join(', ') || 'なし')));
  }

  window.BolDebug = { panel };
  B.render();   // 読み込みが終わったので、枠を表示する
})();
