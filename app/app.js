/* BolCalQ UI: オーダー > ユニット > 明細。ユニット単位でファイル (.bqnyar) を書き出し/取り込みして統合する */
(function () {
  'use strict';
  const E = window.Engine;
  const KEY = 'bolcalq.v1';

  // ---------- ファイル: Ore-Apps 共通の Nyar 形式 (nyar.js)、拡張子 .bqnyar ----------
  // ユニットのデータも設定も同じ拡張子で、中身で見分ける。以前の .json も読める
  const NYAR_APP = 'bolcalq', BQ_EXT = Nyar.ext(NYAR_APP).slice(1);
  const FILE_ACCEPT = Nyar.accept(NYAR_APP, '.json', 'application/json');
  const isSettingsFile = (j) => !!j && j.kind === 'settings';
  const isUnitsFile = (j) => !!j && j.app === 'BolCalQ' && !isSettingsFile(j) && Array.isArray(j.units);
  // 中身 (オブジェクト) を返す。ほかのアプリのファイルは Nyar.OtherApp、読めなければ Error を投げる
  async function readBq(f) { const n = await Nyar.read(f, [NYAR_APP]); return JSON.parse(n ? n.manifest : await f.text()); }
  // 「送る/共有」できればそうし、できなければ保存する。'shared' | 'saved' | 'cancel'
  async function saveOrShare(name, payload, share) {
    const blob = await Nyar.build(NYAR_APP, payload);
    if (share && navigator.canShare && navigator.share) {
      const f = new File([blob], name, { type: Nyar.type(NYAR_APP) });
      if (navigator.canShare({ files: [f] })) {
        try { await navigator.share({ files: [f], title: name }); return 'shared'; }
        catch (e) { if (e.name === 'AbortError') return 'cancel'; /* 共有できなければ保存にフォールバック */ }
      }
    }
    Nyar.save(name, blob);
    return 'saved';
  }

  // ---------- 状態 ----------
  const DEFAULT_CALC = { type: 'CAP', size: 8, sw: true, pw: true, nt: false, shim: 0, swCountNt: 1, pwCountNt: 0, depth: 1, t1: '', t2: '', corr: 0, autoCorr: true, qty: '', finish: '', note: '-', partNo: '', parts: {} };
  let S = load();
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const SLOTS = [['sw', 'SW', '座金'], ['pw', 'PW', '平座金'], ['nt', 'NT', 'ナット']];

  // Master = 配布される基準設定の控え。「Masterに戻す」はこの控えから戻す (手元の編集では変わらない)
  function ensureMaster() {
    if (!S.master || !Array.isArray(S.master.parts)) S.master = clone(E.MASTER);   // 旧形式(patterns)の控えは作り直す
  }
  ensureMaster();

  // 規格: 部品(SW/PW/NTの種類)と規格セット。builtin はMaster由来
  function ensurePat() {
    const old = S.pat && Array.isArray(S.pat.list) ? S.pat.list : null;   // 旧形式 (厚み表パターン) からの移行
    if (!S.pat || !Array.isArray(S.pat.parts)) S.pat = { parts: [], sets: [], active: (S.pat && S.pat.active) || E.MASTER.sets[0].id, url: (S.pat && S.pat.url) || '' };
    if (old) {
      for (const p of old.filter((x) => !x.builtin)) {
        const mkPart = (slot, i, label) => ({ id: 'user:' + Date.now().toString(36) + slot + Math.random().toString(36).slice(2, 6), slot, name: label + '(' + p.name + ')', unit: '個', verified: p.verified !== false, note: '', builtin: false, edited: true, rows: (p.rows || []).map((r) => [r[0], r[i]]) });
        const a = mkPart('sw', 1, 'ばね座金'), b = mkPart('pw', 2, '平座金'), c = mkPart('nt', 3, '六角ナット');
        S.pat.parts.push(a, b, c);
        S.pat.sets.push({ id: p.id, name: p.name, verified: p.verified !== false, note: '', sw: a.id, pw: b.id, nt: c.id, builtin: false, edited: true });
      }
    }
    for (const k of ['parts', 'sets']) for (const b of S.master[k]) if (!S.pat[k].some((x) => x.id === b.id)) S.pat[k].push({ ...clone(b), builtin: true, edited: false });
    if (!S.pat.sets.some((x) => x.id === S.pat.active)) S.pat.active = S.pat.sets[0].id;
  }
  ensurePat();

  // Master由来の名前と「Master」は、手元の保存・複製・取り込みで使えない (Masterをいつでも読み込めるようにするため)
  const RESERVED = ['master', 'マスター'];
  function nameTaken(kind, name, selfId) {   // kind: 'parts' | 'sets'
    const n = String(name).trim().toLowerCase();
    if (RESERVED.includes(n)) return true;
    if (S.master[kind].some((m) => m.id !== selfId && m.name.trim().toLowerCase() === n)) return true;
    return S.pat[kind].some((x) => x.id !== selfId && x.name.trim().toLowerCase() === n);
  }
  const partById = (id) => S.pat.parts.find((p) => p.id === id);
  const partsOfSlot = (slot) => S.pat.parts.filter((p) => p.slot === slot);
  const activeSet = () => S.pat.sets.find((x) => x.id === S.pat.active);
  // いまの計算で使う部品: 計算画面で選び直していればそれ、なければ規格セットの既定
  function resolveParts(c) {
    const set = activeSet(), out = {};
    for (const [slot] of SLOTS) out[slot] = partById((c && c.parts && c.parts[slot]) || (set && set[slot])) || partsOfSlot(slot)[0] || null;
    return out;
  }
  const calcParts = () => resolveParts(S.calc);
  const partName = (slot) => { const p = calcParts()[slot]; return p ? p.name : ''; };
  const setUnverified = () => { const set = activeSet(); return !!(set && set.verified === false); };
  const sortedSizes = () => {
    const sizes = new Set();
    const r = calcParts();
    for (const [slot] of SLOTS) ((r[slot] && r[slot].rows) || []).forEach((row) => { const v = parseFloat(row[0]); if (v > 0) sizes.add(v); });
    return [...(sizes.size ? sizes : E.DEFAULT_SIZES)].sort((a, b) => a - b);
  };
  let view = 'units';
  let mobileDetail = false;
  const sel = new Set(); // 書き出し対象

  function load() {
    try {
      const j = JSON.parse(localStorage.getItem(KEY));
      if (j && Array.isArray(j.units)) return Object.assign({ order: '', me: '', sel: null, calc: { ...DEFAULT_CALC } }, j, { calc: { ...DEFAULT_CALC, ...(j.calc || {}) } });
    } catch (e) { /* 読めなければ初期状態 */ }
    return { order: '', me: '', units: [], sel: null, calc: { ...DEFAULT_CALC } };
  }
  let saveFailed = false;
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(S)); saveFailed = false; }
    catch (e) { if (!saveFailed) toast('この端末に保存できません。書き出しでバックアップしてください'); saveFailed = true; }
  }

  // ---------- 小物 ----------
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const unitById = (id) => S.units.find((u) => u.id === id);
  const curUnit = () => unitById(S.sel) || null;
  // 入力欄の文字列を数値に ("-" など途中入力は空扱い)
  const pfNum = (v) => { const x = parseFloat(v); return Number.isFinite(x) ? x : ''; };
  const nz = (v) => { const x = parseFloat(v); return Number.isFinite(x) ? x : 0; };
  const fmt = (n) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));
  const natCmp = (a, b) => String(a).localeCompare(String(b), 'ja', { numeric: true });

  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(kid));
    return el;
  }
  let toastTimer;
  function toast(msg) {
    const t = document.getElementById('toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
  }
  // 「元に戻す」などのボタン付きの通知 (数秒間だけ出る)
  function toastAction(msg, label, fn, ms) {
    const t = document.getElementById('toast');
    t.replaceChildren(h('span', {}, msg), h('button', { type: 'button', class: 'toast-act', onclick: () => { t.hidden = true; clearTimeout(toastTimer); fn(); } }, label));
    t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, ms || 10000);
  }
  function modal(title, body, buttons) {
    const m = document.getElementById('modal');
    m.replaceChildren(h('div', { class: 'box' }, h('h2', {}, title), body,
      h('div', { class: 'row', style: 'margin-top:14px;justify-content:flex-end' }, buttons.map((b) =>
        h('button', { class: 'btn ' + (b.cls || ''), onclick: () => {
          closeModal(); // fn が別のモーダルを開く場合があるので先に閉じる
          if (b.fn && b.fn() === false) m.hidden = false;
        } }, b.label)))));
    m.hidden = false;
  }
  function closeModal() { document.getElementById('modal').hidden = true; }
  const touch = (u) => { u.updatedAt = Date.now(); save(); };

  // ---------- 描画ルート ----------
  function render() {
    if (!hasOrder() && (view === 'units' || view === 'total')) view = homeView();
    document.body.classList.toggle('setup', view === 'new' || view === 'quick');
    for (const [id, arr] of [['dlType', S.types], ['dlFinish', S.finishes], ['dlNote', S.notes], ['dlSw', partsOfSlot('sw').map((p) => p.name)], ['dlPw', partsOfSlot('pw').map((p) => p.name)], ['dlNt', partsOfSlot('nt').map((p) => p.name)]]) {
      let dl = document.getElementById(id);
      if (!dl) { dl = h('datalist', { id }); document.body.append(dl); }
      dl.replaceChildren(...arr.map((t) => h('option', { value: t })));
    }
    document.getElementById('orderBadge').textContent = (S.order ? 'O/N ' + S.order : (S.quick ? '計算だけ' : 'O/N 未設定')) + (hasOrder() ? ' ・ ' + activeSet().name : '') + (S.me ? ' ・ ' + S.me : '') + ' ▾';
    document.querySelectorAll('#nav button').forEach((b) => b.classList.toggle('on', b.dataset.view === view));
    const app = document.getElementById('app');
    app.replaceChildren(view === 'new' ? viewNewOrder() : view === 'quick' ? viewQuick() : view === 'units' ? viewUnits() : view === 'total' ? viewTotal() : view === 'parts' ? viewParts() : view === 'std' ? viewStd() : viewIO());
  }
  document.getElementById('nav').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    view = b.dataset.view; render(); window.scrollTo(0, 0);
  });

  // ---------- オーダー ----------
  // S.order / S.units / S.sel が「いま開いているオーダー」。ほかのオーダーは S.orders に退避する。
  const hasOrder = () => !!(S.order || S.units.length);
  // オーダーが無いときの入口 (「計算だけ使う」を選んでいれば、そちら)
  const homeView = () => (S.quick ? 'quick' : 'new');
  const snapshot = () => ({ id: S.orderId, order: S.order, std: S.pat.active, units: S.units, sel: S.sel });
  const stashCurrent = () => { if (hasOrder()) S.orders.push(snapshot()); };
  const allOrderNos = () => [S.order, ...S.orders.map((o) => o.order)].filter(Boolean);
  function loadSnap(o) {
    S.orderId = o.id; S.order = o.order; S.units = o.units; S.sel = o.sel;
    if (S.pat.sets.some((p) => p.id === o.std)) S.pat.active = o.std;
    S.calc.parts = {};   // 部品の選び直しは、オーダーごとにリセット
    sel.clear(); mobileDetail = false;
  }
  function startOrder(orderNo, stdId) {
    stashCurrent();
    S.orderId = uid(); S.order = orderNo; S.units = []; S.sel = null; S.pat.active = stdId; S.calc.parts = {};
    sel.clear(); mobileDetail = false; save();
  }
  function switchOrder(id) {
    const i = S.orders.findIndex((o) => o.id === id); if (i < 0) return;
    const o = S.orders.splice(i, 1)[0];
    stashCurrent(); loadSnap(o); view = 'units'; save(); render();
  }
  function deleteOrder(id) {
    if (id === S.orderId) {
      const o = S.orders.shift();
      if (o) loadSnap(o); else { S.order = ''; S.units = []; S.sel = null; S.orderId = uid(); view = 'new'; }
    } else S.orders = S.orders.filter((o) => o.id !== id);
    save(); render();
  }

  function patOptions(selected) {
    return S.pat.sets.map((p) => h('option', { value: p.id, selected: p.id === selected }, p.name + (p.verified === false ? ' ⚠暫定' : '')));
  }

  function viewNewOrder() {
    const on = h('input', { placeholder: '例: A-18-111', autocomplete: 'off' });
    const me = h('input', { value: S.me, placeholder: '例: 田中' });
    const pat = h('select', {}, patOptions(S.pat.active));
    const warn = h('p', { class: 'hint', style: 'margin:8px 0 0' }, '⚠ このセットには、暫定値の部品があります。「規格」タブで値を確認してから使ってください。');
    const showWarn = () => { const p = S.pat.sets.find((x) => x.id === pat.value); warn.hidden = !(p && p.verified === false); };
    pat.addEventListener('change', showWarn); showWarn();
    const create = () => {
      const no = on.value.trim();
      if (!no) { toast('オーダーNo を入力してください'); on.focus(); return; }
      if (allOrderNos().includes(no)) { toast('オーダー ' + no + ' は既にあります。上のオーダー名から切り替えてください'); return; }
      S.me = me.value.trim();
      S.quick = false; startOrder(no, pat.value); view = 'units'; render(); addUnitDialog();
    };
    on.addEventListener('keydown', (e) => { if (e.key === 'Enter') create(); });
    return h('div', { class: 'panel', style: 'max-width:520px;margin:24px auto' },
      h('h2', { style: 'font-size:18px' }, '新規オーダー'),
      h('p', { class: 'muted', style: 'margin-top:0' }, 'オーダーNo と使う規格(厚み表)を決めてから、ユニットを追加します。'),
      h('div', { class: 'field' }, h('label', {}, 'オーダーNo (O/N)'), on),
      h('div', { class: 'field', style: 'margin-top:10px' }, h('label', {}, '規格セット (SW・PW・NT の部品の既定)'), pat, warn),
      h('div', { class: 'field', style: 'margin-top:10px' }, h('label', {}, '自分の名前 (担当者)'), me),
      h('div', { class: 'row', style: 'margin-top:16px' },
        h('button', { class: 'btn primary', onclick: create }, '作成してユニット追加へ'),
        hasOrder() ? h('button', { class: 'btn', onclick: () => { view = 'units'; render(); } }, 'キャンセル') : null),
      h('div', { style: 'margin-top:16px;padding-top:14px;border-top:1px solid var(--line)' },
        h('p', { class: 'muted', style: 'margin:0 0 8px' }, 'オーダーを作らず、長さだけ計算したいとき'),
        h('button', { class: 'btn', onclick: () => { S.quick = true; S.pat.active = pat.value; S.calc.parts = {}; save(); view = 'quick'; render(); } }, 'オーダー登録をスキップして、計算だけ使う')),
      h('p', { class: 'muted', style: 'margin:14px 0 0' }, '配られたファイルから始める場合は ',
        h('a', { href: '#', onclick: (e) => { e.preventDefault(); view = 'io'; render(); } }, '入出力'), ' から取り込めます。'));
  }

  // オーダー・ユニットを作らず、長さ計算だけ使う (結果は残らない)
  function viewQuick() {
    const pat = h('select', { onchange: (e) => { S.pat.active = e.target.value; S.calc.parts = {}; save(); render(); } }, patOptions(S.pat.active));
    return h('div', {},
      h('div', { class: 'panel' },
        h('h2', {}, '計算だけ'),
        h('p', { class: 'muted', style: 'margin-top:0' }, 'オーダーやユニットを作らずに、長さだけを計算します。結果は残りません。'),
        h('div', { class: 'field' }, h('label', {}, '規格セット'), pat),
        h('div', { class: 'row', style: 'margin-top:10px' },
          h('button', { class: 'btn', onclick: () => { S.quick = false; save(); view = 'new'; render(); } }, 'オーダーを作って管理する'),
          h('button', { class: 'btn', onclick: () => { view = 'std'; render(); } }, '規格・部品を見る'))),
      calcPanel(null));
  }

  function openOrders() {
    const all = [{ id: S.orderId, order: S.order, std: S.pat.active, units: S.units, current: true }, ...S.orders].filter((o) => o.current ? hasOrder() : true);
    const items = all.map((o) => {
      const pname = (S.pat.sets.find((p) => p.id === o.std) || {}).name || '';
      const cnt = o.units.length;
      return h('li', { class: o.current ? 'on' : '', style: 'grid-template-columns:1fr auto auto',
        onclick: () => { closeModal(); if (!o.current) switchOrder(o.id); } },
      h('span', { class: 'u' }, (o.order || '(O/N未設定)') + (o.current ? '  ● 使用中' : '')),
      h('span', { class: 'badge' }, cnt + ' ユニット'),
      h('button', { class: 'btn sm danger', 'aria-label': 'オーダー削除', onclick: (e) => {
        e.stopPropagation();
        modal('オーダーを削除', h('p', {}, 'O/N ' + (o.order || '(未設定)') + ' と、ユニット ' + cnt + ' 件の明細をすべて削除します。元に戻せません。'),
          [{ label: 'キャンセル' }, { label: '削除', cls: 'danger', fn: () => { deleteOrder(o.id); } }]);
      } }, '削除'),
      h('span', { class: 'meta' }, pname));
    });
    modal('オーダー', all.length ? h('ul', { class: 'ulist' }, items) : h('p', { class: 'muted' }, 'オーダーがありません。'),
      [{ label: '閉じる' }, { label: '＋ 新規オーダー', cls: 'primary', fn: () => { view = 'new'; render(); } }]);
  }

  // ---------- ユニット ----------
  function unitSummary(u) {
    const qty = u.rows.reduce((a, r) => a + nz(r.qty), 0);
    return { rows: u.rows.length, qty };
  }

  function viewUnits() {
    const u = curUnit();
    const list = h('ul', { class: 'ulist' }, [...S.units].sort((a, b) => natCmp(a.unitNo, b.unitNo)).map((x) => {
      const s = unitSummary(x);
      return h('li', { class: x.id === S.sel ? 'on' : '', onclick: () => { S.sel = x.id; recallCalc(x); mobileDetail = true; save(); render(); window.scrollTo(0, 0); } },
        h('span', { class: 'u' }, 'Unit ' + (x.unitNo || '?')),
        h('span', { class: 'badge ' + (x.done ? 'ok' : s.rows ? 'warn' : '') }, x.done ? '完了' : s.rows ? '作業中' : '未着手'),
        h('span', { class: 'meta' }, [x.dwg || '図番未入力', x.assignee ? ' ・ ' + x.assignee : '', ' ・ ' + s.rows + '行 / ' + fmt(s.qty) + '本'].join('')));
    }));
    const listcol = h('div', { class: 'listcol' },
      h('div', { class: 'row', style: 'margin-bottom:10px' },
        h('button', { class: 'btn primary', onclick: addUnitDialog }, '＋ ユニット追加'),
        h('span', { class: 'muted' }, S.units.length + ' ユニット')),
      S.units.length ? list : h('div', { class: 'hint' }, 'ユニットがありません。「ユニット追加」か、「入出力」で一括作成/取り込みをしてください。'));
    const detailcol = h('div', { class: 'detailcol' },
      h('button', { class: 'btn back', onclick: () => { mobileDetail = false; render(); } }, '← ユニット一覧'),
      u ? unitDetail(u) : h('div', { class: 'panel muted' }, 'ユニットを選んでください。'));
    return h('div', { class: 'split' + (mobileDetail && u ? ' detail' : '') }, listcol, detailcol);
  }

  function addUnitDialog() {
    const no = h('input', { placeholder: '例: 3 / 1-20 / 1,3,5', inputmode: 'text' });
    const dwg = h('input', { placeholder: '例: A-AAA-020' });
    const asg = h('input', { value: S.me, placeholder: '担当者' });
    modal('ユニット追加  O/N ' + (S.order || '-'), h('div', {},
      h('div', { class: 'field' }, h('label', {}, 'Unit No. (範囲でまとめて追加できます)'), no),
      h('div', { class: 'grid', style: 'grid-template-columns:1fr 1fr;margin-top:10px' },
        h('div', { class: 'field' }, h('label', {}, '図番 (1ユニットのときだけ)'), dwg),
        h('div', { class: 'field' }, h('label', {}, '担当者'), asg)),
      h('p', { class: 'muted', style: 'margin:10px 0 0' }, '図番は、あとからユニットごとに入力できます。')),
    [{ label: S.units.length ? 'キャンセル' : '後で' }, { label: '追加', cls: 'primary', fn: () => {
      const nos = parseRange(no.value);
      if (!nos.length) { toast('Unit No. を入力してください'); return false; }
      const fresh = nos.filter((n) => !S.units.some((x) => x.unitNo === n));
      if (!fresh.length) { toast('すべて既にあるUnit No. です'); return false; }
      let last;
      for (const n of fresh) { last = newUnit(n, nos.length === 1 ? dwg.value.trim() : '', asg.value.trim()); S.units.push(last); }
      S.sel = last.id; mobileDetail = true; save(); render();
      toast(fresh.length + ' ユニットを追加しました' + (fresh.length < nos.length ? '(既存は除く)' : ''));
    } }]);
    setTimeout(() => no.focus(), 50);
  }
  const newUnit = (unitNo, dwg, assignee) => ({ id: uid(), unitNo, dwg: dwg || '', assignee: assignee || '', done: false, updatedAt: Date.now(), rows: [] });

  function unitDetail(u) {
    const frag = document.createDocumentFragment();
    const bind = (key) => (e) => { u[key] = e.target.value.trim(); touch(u); refreshOrderBits(); };
    const refreshOrderBits = () => { /* 一覧は再描画時に更新 */ };

    // ヘッダ
    frag.append(h('div', { class: 'panel' },
      h('div', { class: 'grid' },
        h('div', { class: 'field' }, h('label', {}, 'Unit No.'), h('input', { value: u.unitNo, onchange: (e) => {
          const v = e.target.value.trim();
          if (!v || S.units.some((x) => x !== u && x.unitNo === v)) { toast('Unit No. が空か重複しています'); e.target.value = u.unitNo; return; }
          u.unitNo = v; touch(u); render();
        } })),
        h('div', { class: 'field' }, h('label', {}, '図番'), h('input', { value: u.dwg, onchange: (e) => { bind('dwg')(e); render(); } })),
        h('div', { class: 'field' }, h('label', {}, '担当者'), h('input', { value: u.assignee, onchange: (e) => { bind('assignee')(e); render(); } }))),
      h('div', { class: 'row', style: 'margin-top:10px' },
        h('label', { class: 'row', style: 'gap:6px' }, h('input', { type: 'checkbox', checked: u.done, onchange: (e) => { u.done = e.target.checked; touch(u); render(); } }), 'このユニットは完了'),
        h('span', { class: 'spacer' }),
        h('button', { class: 'btn danger sm', onclick: () => {
          modal('ユニットを削除', h('p', {}, 'Unit ' + u.unitNo + ' と明細 ' + u.rows.length + ' 行を削除します。元に戻せません。'),
            [{ label: 'キャンセル' }, { label: '削除', cls: 'danger', fn: () => { S.units = S.units.filter((x) => x !== u); S.sel = null; mobileDetail = false; save(); render(); } }]);
        } }, 'ユニット削除'))));

    // 長さ計算
    frag.append(calcPanel(u));

    // 明細
    const totalsHost = h('div');
    const bulkBtn = h('button', { class: 'btn sm danger', disabled: true, onclick: () => deleteRows(u, new Set(u.rows.filter((r) => rowSel.has(r.id)).map((r) => r.id))) }, '選択した行を削除');
    const bulkEditBtn = h('button', { class: 'btn sm', disabled: true, onclick: () => bulkEditDialog(u, new Set(u.rows.filter((r) => rowSel.has(r.id)).map((r) => r.id))) }, '選択した行を一括変更');
    const onSel = (n) => { bulkEditBtn.disabled = n === 0; bulkBtn.disabled = n === 0; bulkBtn.textContent = n ? '選択した行を削除 (' + n + ')' : '選択した行を削除'; };
    frag.append(h('div', { class: 'panel' },
      h('div', { class: 'row' }, h('h2', { style: 'margin:0' }, '明細'), h('span', { class: 'spacer' }),
        u.rows.length ? [bulkEditBtn, bulkBtn] : null,
        h('button', { class: 'btn sm', onclick: () => { const cleared = clearRowFilter(u); u.rows.push(blankRow()); touch(u); render(); if (cleared) toast('新しい行を表示するため、絞り込みを解除しました'); } }, '＋ 行追加'),
        h('button', { class: 'btn sm', onclick: () => { sortRows(u); touch(u); render(); } }, '並べ替え')),
      u.rows.length ? rowsTable(u, totalsHost, onSel) : h('p', { class: 'muted' }, '明細はありません。上の長さ計算から追加するか、「行追加」で直接入力します。'),
      totalsHost));
    updateTotals(u, totalsHost);
    return frag;
  }

  const blankRow = () => ({ id: uid(), partNo: '', type: 'CAP', size: 8, length: 20, qty: 1, finish: '', note: '-', sw: 0, pw: 0, nt: 0, swType: '', pwType: '', ntType: '' });
  function sortRows(u) {
    u.rows.sort((a, b) => natCmp(a.partNo, b.partNo) || natCmp(a.type, b.type) || nz(a.size) - nz(b.size) || nz(a.length) - nz(b.length));
  }

  const rowSel = new Set();   // 選択中の明細行 (行ID)

  // ---------- 並べ替え・絞り込み (集計と明細で共通) ----------
  const EMPTY = '\u0000empty';              // 「空」の値を選ぶための印
  const totalViews = {}, rowViews = {};    // 表ごとの状態 { sort:{k,d}|null, filter:{列:値} }
  const viewOf = (store, id) => store[id] || (store[id] = { sort: null, filter: {} });
  const filterActive = (st) => !!st && Object.values(st.filter).some((v) => v !== '' && v != null);
  const cellText = (v) => (v == null ? '' : String(v));

  // 描き直しても、横スクロールと縦の位置を保つ (見出しを押すたびに、表が左端に戻らないように)
  function rerenderKeep() {
    const xs = [...document.querySelectorAll('#app .tw')].map((t) => t.scrollLeft), y = window.scrollY;
    render();
    [...document.querySelectorAll('#app .tw')].forEach((t, i) => { if (xs[i]) t.scrollLeft = xs[i]; });
    window.scrollTo(0, y);
  }

  // 絞り込み → 並べ替え (同じ値の行は、もとの順序を保つ)
  function applyView(list, cols, st) {
    const match = (item) => cols.every((c) => {
      const f = st.filter[c.k];
      if (f === '' || f == null) return true;
      const v = cellText(c.get(item));
      if (c.filter === 'text') return v.toLowerCase().includes(String(f).toLowerCase());
      return f === EMPTY ? v === '' : v === String(f);
    });
    let out = list.filter(match);
    const sc = st.sort && cols.find((c) => c.k === st.sort.k);
    if (sc) {
      const sg = sc.sortGet || sc.get;
      out = out.map((x, i) => [x, i]).sort(([a, i], [b, j]) => {
        const r = sc.kind === 'n' ? nz(sg(a)) - nz(sg(b)) : natCmp(cellText(sg(a)), cellText(sg(b)));
        return (r * st.sort.d) || (i - j);
      }).map(([x]) => x);
    }
    return out;
  }

  // 見出し(押すと 昇順 → 降順 → もとの順) と、その下の絞り込みの行
  // o: { lead:[先頭に足す見出しの要素], tail:[末尾に足す見出しの要素] }
  function sortFilterHead(cols, st, list, o) {
    o = o || {};
    const ths = cols.map((c) => {
      const on = st.sort && st.sort.k === c.k, dir = on ? st.sort.d : 0;
      return h('th', { class: (c.cls || '') + (on ? ' sorted' : ''), 'aria-sort': dir === 1 ? 'ascending' : dir === -1 ? 'descending' : 'none' },
        h('button', { type: 'button', class: 'thbtn', title: '押すと並べ替え (昇順 → 降順 → もとの順)',
          onclick: () => { st.sort = on ? (st.sort.d === 1 ? { k: c.k, d: -1 } : null) : { k: c.k, d: 1 }; rerenderKeep(); } },
        c.label, h('span', { class: 'ar' }, dir === 1 ? '▲' : dir === -1 ? '▼' : '↕')));
    });
    const fcells = cols.map((c) => {
      if (!c.filter) return h('th', { class: 'fcell' });
      const cur = st.filter[c.k] || '';
      if (c.filter === 'text') {
        return h('th', { class: 'fcell' }, h('input', { class: 'fin', placeholder: '絞り込み', value: cur, 'aria-label': c.label + 'で絞り込み',
          onchange: (e) => { st.filter[c.k] = e.target.value.trim(); rerenderKeep(); } }));
      }
      const values = [...new Set(list.map((x) => cellText(c.get(x))))];
      values.sort((a, b) => (c.kind === 'n' ? nz(a) - nz(b) : natCmp(a, b)));
      if (cur && cur !== EMPTY && !values.includes(cur)) values.push(cur);
      const sel = h('select', { class: 'fin' + (cur ? ' on' : ''), 'aria-label': c.label + 'で絞り込み', onchange: (e) => { st.filter[c.k] = e.target.value; rerenderKeep(); } },
        h('option', { value: '' }, 'すべて'),
        ...values.map((v) => h('option', { value: v === '' ? EMPTY : v }, v === '' ? '(空)' : (c.show ? c.show(v) : v))));
      sel.value = cur;
      return h('th', { class: 'fcell' }, sel);
    });
    const blank = (nodes) => (nodes || []).map((n) => h('th', { class: n.className && n.className.includes('selcell') ? 'selcell' : 'fcell' }));
    return [h('tr', {}, [...(o.lead || []), ...ths, ...(o.tail || [])]), h('tr', { class: 'frow' }, [...blank(o.lead), ...fcells, ...blank(o.tail)])];
  }

  // 表の上に出す「絞り込み中」の表示 (n / 全体 と、解除ボタン)
  function viewNote(st, shown, all) {
    if (!filterActive(st)) return null;
    return h('div', { class: 'row noprint', style: 'margin:0 0 6px;gap:8px' },
      h('span', { class: 'badge warn' }, '絞り込み中'), h('span', { class: 'muted' }, '表示 ' + shown + ' / ' + all + ' 行'),
      h('button', { class: 'btn sm', onclick: () => { st.filter = {}; rerenderKeep(); } }, '絞り込みを解除'));
  }
  const clearRowFilter = (u) => { const st = rowViews[u.id]; if (filterActive(st)) { st.filter = {}; return true; } return false; };

  // ユニットごとに、最後に登録した条件を記憶する。同じ設備(ユニット)は、種類・処理などが同じことが多いため。
  // ボルト数・子材・母材・Parts No.・サイズは、毎回違うので引き継がない
  const CALC_KEEP = ['type', 'finish', 'note', 'sw', 'pw', 'nt', 'parts', 'depth', 'shim', 'swCountNt', 'pwCountNt'];
  function rememberCalc(u) { u.calc = {}; for (const k of CALC_KEEP) u.calc[k] = S.calc[k] === undefined ? undefined : clone(S.calc[k]); }
  function recallCalc(u) {
    if (!u || !u.calc) return;   // 記憶がない(初めて開く)ユニットは、いまの条件=直前に使った条件を、そのまま使う
    for (const k of CALC_KEEP) if (u.calc[k] !== undefined) S.calc[k] = clone(u.calc[k]);
    save();
  }

  // 選んだ行の 種類 / 処理 / 備考 を一括変更する (長さの再計算が要らない項目だけ)
  function bulkEditDialog(u, ids) {
    const targets = u.rows.filter((r) => ids.has(r.id));
    if (!targets.length) return;
    const st = { type: { on: false, v: S.types[0] || '' }, finish: { on: false, v: '' }, note: { on: false, v: '-' } };
    const field = (key, label, control) => {
      const cb = h('input', { type: 'checkbox', onchange: (e) => { st[key].on = e.target.checked; } });
      control.addEventListener('input', () => { st[key].on = true; cb.checked = true; });
      control.addEventListener('change', () => { st[key].on = true; cb.checked = true; });
      return h('div', { class: 'row', style: 'gap:10px;align-items:center;margin:8px 0' },
        h('label', { class: 'row', style: 'gap:6px;min-width:110px' }, cb, label), control);
    };
    const typeSel = h('select', { style: 'flex:1', onchange: (e) => { st.type.v = e.target.value; } }, S.types.map((t) => h('option', { value: t }, t)));
    const finishSel = h('select', { style: 'flex:1', onchange: (e) => { st.finish.v = e.target.value; } }, [h('option', { value: '' }, '(なし)'), ...S.finishes.map((t) => h('option', { value: t }, t))]);
    const noteIn = h('input', { value: '-', list: 'dlNote', style: 'flex:1', oninput: (e) => { st.note.v = e.target.value; } });
    modal('選択した ' + targets.length + ' 行を一括変更', h('div', {},
      h('p', { class: 'muted', style: 'margin-top:0' }, '変更する項目に、チェックを入れます(入力すると、自動でチェックされます)。長さやSW・PW・NTの数は、変わりません。'),
      field('type', '種類', typeSel), field('finish', '処理', finishSel), field('note', '備考', noteIn)),
    [{ label: 'キャンセル' }, { label: '変更する', cls: 'primary', fn: () => {
      const keys = ['type', 'finish', 'note'].filter((k) => st[k].on);
      if (!keys.length) { toast('変更する項目にチェックを入れてください'); return false; }
      const prev = targets.map((r) => ({ r, old: { type: r.type, finish: r.finish, note: r.note } }));
      targets.forEach((r) => { for (const k of keys) r[k] = k === 'note' ? ((st.note.v || '').trim() || '-') : st[k].v; });
      touch(u); render();
      toastAction(targets.length + '行を一括変更しました', '元に戻す', () => {
        prev.forEach(({ r, old }) => Object.assign(r, old));
        touch(u); render(); toast('元に戻しました');
      });
    } }]);
  }

  // 行の削除 (1行でも複数行でも共通)。削除の直後に「元に戻す」を出す
  function deleteRows(u, ids) {
    const removed = [];
    u.rows.forEach((r, i) => { if (ids.has(r.id)) removed.push({ r, i }); });
    if (!removed.length) return;
    u.rows = u.rows.filter((r) => !ids.has(r.id));
    ids.forEach((id) => rowSel.delete(id));
    touch(u); render();
    toastAction(removed.length + '行を削除しました', '元に戻す', () => {
      const cur = S.units.find((x) => x.id === u.id);
      if (!cur) return;
      removed.forEach(({ r, i }) => cur.rows.splice(Math.min(i, cur.rows.length), 0, r));   // もとの位置へ (小さい番号から順に挿入)
      touch(cur); render(); toast(removed.length + '行を元に戻しました');
    });
  }

  // 明細の表の列: [項目, 見出し, class, 入力の種類, 絞り込み]
  const ROW_COLS = [['partNo', 'Parts No.', 'l', 'text', 'text'], ['type', '種類', '', 'text', 'select'], ['size', 'サイズ', '', 'number', 'select'], ['length', '長さ', '', 'number', 'select'],
    ['qty', 'ボルト数', '', 'number', null], ['finish', '処理', '', 'text', 'select'], ['note', '備考', '', 'text', 'select'], ['sw', 'SW数', '', 'number', null], ['pw', 'PW数', '', 'number', null], ['nt', 'NT数', '', 'number', null],
    ['swType', 'SW部品', '', 'text', 'select'], ['pwType', 'PW部品', '', 'text', 'select'], ['ntType', 'NT部品', '', 'text', 'select']];

  function rowsTable(u, totalsHost, onSel) {
    const st = viewOf(rowViews, u.id);
    const cols = ROW_COLS;
    const viewCols = cols.map(([k, label, cls, t, f]) => ({ k, label, cls, kind: t === 'number' ? 'n' : 's', get: (r) => r[k], filter: f, show: k === 'size' ? (v) => 'M' + v : undefined }));
    const visible = applyView(u.rows, viewCols, st);
    // 表示されていない行の選択は外す (見えない行を、まとめて削除・変更しないように)
    const vis = new Set(visible.map((r) => r.id));
    for (const id of [...rowSel]) if (!vis.has(id)) rowSel.delete(id);
    const rowChecks = [];
    const headCheck = h('input', { type: 'checkbox', 'aria-label': 'すべて選択 (表示中の行)', onchange: (e) => { visible.forEach((r) => (e.target.checked ? rowSel.add(r.id) : rowSel.delete(r.id))); syncSel(); } });
    function syncSel() {
      const n = visible.filter((r) => rowSel.has(r.id)).length;
      rowChecks.forEach(([r, cb]) => { cb.checked = rowSel.has(r.id); });
      headCheck.checked = n > 0 && n === visible.length;
      headCheck.indeterminate = n > 0 && n < visible.length;
      if (onSel) onSel(n);
    }
    const body = h('tbody', {}, visible.map((r) => h('tr', {}, [h('td', { class: 'selcell' }, (() => { const cb = h('input', { type: 'checkbox', 'aria-label': 'この行を選択', onchange: (e) => { e.target.checked ? rowSel.add(r.id) : rowSel.delete(r.id); syncSel(); } }); rowChecks.push([r, cb]); return cb; })())].concat(cols.map(([k, , cls, t]) =>
      h('td', { class: cls }, h('input', { type: t === 'number' ? 'number' : 'text', list: k === 'type' ? 'dlType' : k === 'finish' ? 'dlFinish' : k === 'note' ? 'dlNote' : k === 'swType' ? 'dlSw' : k === 'pwType' ? 'dlPw' : k === 'ntType' ? 'dlNt' : null, inputmode: t === 'number' ? 'decimal' : 'text', step: 'any', value: r[k] ?? '', style: k === 'partNo' ? 'min-width:64px' : k.endsWith('Type') ? 'min-width:130px' : '',
        onchange: (e) => {
          if (t === 'number' && pfNum(e.target.value) < 0) { toast('0以上の数を入れてください'); e.target.value = r[k] ?? ''; return; }
          r[k] = t === 'number' ? (e.target.value === '' ? '' : pfNum(e.target.value)) : e.target.value.trim();
          if (k === 'note' && r.note === '') r.note = '-';
          touch(u); updateTotals(u, totalsHost);
        } }))
    )).concat(h('td', {}, h('button', { class: 'btn sm danger', 'aria-label': '行削除', onclick: () => deleteRows(u, new Set([r.id])) }, '✕'))))));
    syncSel();
    const head = sortFilterHead(viewCols, st, u.rows, { lead: [h('th', { class: 'selcell' }, headCheck)], tail: [h('th', {}, '')] });
    return h('div', {}, viewNote(st, visible.length, u.rows.length),
      h('div', { class: 'tw' }, h('table', {}, h('thead', {}, ...head), body)),
      visible.length ? null : h('p', { class: 'muted' }, '条件に合う行がありません。'));
  }

  function updateTotals(u, host) {
    if (!host) return;
    const q = u.rows.reduce((a, r) => a + nz(r.qty), 0), sw = u.rows.reduce((a, r) => a + nz(r.sw), 0),
      pw = u.rows.reduce((a, r) => a + nz(r.pw), 0), nt = u.rows.reduce((a, r) => a + nz(r.nt), 0);
    host.replaceChildren(u.rows.length ? h('p', { class: 'muted', style: 'margin:10px 0 0' }, `ユニット合計: ボルト ${fmt(q)} 本 / SW ${fmt(sw)} / PW ${fmt(pw)} / NT ${fmt(nt)}`) : '');
  }

  // 長さ計算パネル
  function calcPanel(u) {
    const c = S.calc;
    if (!c.parts) c.parts = {};
    if (!sortedSizes().includes(nz(c.size))) c.size = sortedSizes()[0] || 8;
    if (!S.types.includes(c.type)) c.type = S.types[0] || '';
    if (c.finish && !S.finishes.includes(c.finish)) c.finish = '';
    const area = (name, el) => { el.classList.add('a-' + name); return el; };
    const parts = () => resolveParts(c);
    const cin = () => ({ ...c, headH: ((activeSet() || {}).head || {})[c.size] });   // 皿ボルトの頭の高さは規格セットの表から

    // 必須項目 (0以下・未入力は登録不可)。嵌合量はNT使用時は使わない(グレー)ので対象外
    const REQUIRED = [['qty', 'ボルト数'], ['t1', '子材'], ['t2', '母材 / タップ深さ'], ['depth', '嵌合量']];
    function missingFields() { return REQUIRED.filter(([k]) => !(k === 'depth' && c.nt) && !(nz(c[k]) > 0)); }

    const addBtn = h('button', { class: 'btn primary', onclick: () => {
      const r = E.calcLength(cin(), parts());
      if (!r.ok) { toast(r.error); return; }
      if (r.csk && !(r.head > 0)) { toast('皿ボルトの頭の高さが未入力です。「規格」タブの規格セットで、皿ボルトの頭の高さ M' + c.size + ' を入力してください'); return; }
      const miss = missingFields();
      if (miss.length) { toast('入力してください: ' + miss.map((m) => m[1]).join('・')); return; }
      const push = () => {
        const rp = parts();
        u.rows.push({ id: uid(), partNo: c.partNo, type: c.type, size: nz(c.size), length: r.length, qty: nz(c.qty), finish: c.finish, note: c.note || '-',
          sw: r.sw, pw: r.pw, nt: r.nt, swType: r.sw ? ((rp.sw && rp.sw.name) || '') : '', pwType: r.pw ? ((rp.pw && rp.pw.name) || '') : '', ntType: r.nt ? ((rp.nt && rp.nt.name) || '') : '' });
        rememberCalc(u);
        const cleared = clearRowFilter(u);
        touch(u); toast('明細に追加しました (長さ ' + fmt(r.length) + ')' + (cleared ? ' ※絞り込みを解除しました' : ''));
        // 入力し忘れを防ぐため、ボルト数・子材・母材は追加のたびに空に戻す
        c.qty = ''; c.t1 = ''; c.t2 = ''; save(); render();
      };
      if (!r.shallow && !r.over) { push(); return; }
      // 登録前の確認。どちらも黙って登録しない
      const rd = (x) => fmt(Math.round(x * 100) / 100);
      const msgs = [];
      if (r.shallow) msgs.push(h('p', { style: 'margin:0 0 10px' }, h('b', {}, 'かかりが浅い: '), '実際のかかり ' + rd(r.actual) + ' mm が、必要かかり ' + rd(r.need) + ' mm (サイズ × 嵌合量) に足りません。'));
      if (r.over) msgs.push(h('p', { style: 'margin:0 0 10px' }, h('b', {}, '底づき / 飛び出し: '), '実際のかかり ' + rd(r.actual) + ' mm が、母材/タップ深さ ' + rd(r.tap) + ' mm を超えています。',
        h('br'), 'タップが貫通していて、飛び出しても問題なければ「貫通OK」です。止まり穴なら底づきするのでNGです。'));
      modal(r.over ? '底づき / 飛び出しの確認' : 'かかりの確認',
        h('div', {}, ...msgs, h('p', { class: 'muted', style: 'margin:0' }, '長さ ' + fmt(r.length) + ' mm で明細に追加しますか? 見直す場合は、キャンセルして補正値や板厚を調整してください。')),
        [{ label: 'キャンセル' }, { label: r.over && r.shallow ? '確認して追加' : r.over ? '貫通OKとして追加' : 'このまま追加', cls: 'primary', fn: push }]);
    } }, '明細に追加');

    // 計算結果 (補正値の入力もここに含める)
    const rawEl = h('b', {}, '-');
    const lenEl = h('span', { class: 'len' }, '-');
    const detailEl = h('div', { class: 'muted' });
    const unvEl = h('p', { class: 'hint', style: 'margin:8px 0 0' });
    let pwnField, swnField, depthField;
    function refresh() {
      // 補正値の自動決定 (手動に切り替えている間は触らない)
      let auto = null;
      if (c.autoCorr !== false) {
        auto = E.autoCorr(cin(), parts(), S.autoStep);
        if (auto && auto.corr !== c.corr) { c.corr = auto.corr; save(); }
        if (auto) corrIn.value = auto.corr;
      }
      autoBtn.classList.toggle('on', c.autoCorr !== false);
      autoBtn.setAttribute('aria-pressed', String(c.autoCorr !== false));
      autoBtn.textContent = c.autoCorr !== false ? '自動' : '手動 → 自動に戻す';
      const r = E.calcLength(cin(), parts());
      const miss = missingFields(), missKeys = miss.map((m) => m[0]);
      addBtn.disabled = !r.ok || miss.length > 0;
      for (const [k] of REQUIRED) reqIn[k].classList.toggle('invalid', missKeys.includes(k) && !(k === 'qty' && !u));
      qtyMsg.textContent = miss.length ? '入力すると登録できます: ' + miss.map((m) => m[1]).join('・') + ' (0より大きい値)' : '追加後、ボルト数・子材・母材は空に戻ります(他の値は残ります)';
      qtyMsg.classList.toggle('err', miss.length > 0);
      // いまの組み合わせで効かない入力はグレー表示 (入力はできる)。母材/タップ深さは常に通常表示
      pwnField.classList.toggle('dim', !c.nt);
      swnField.classList.toggle('dim', !c.nt);
      depthField.classList.toggle('dim', !!c.nt);
      lenEl.title = r.csk ? '皿ボルト: 全長' : '首下長さ';
      // 未確認(暫定)の部品を使うときの注意
      const p = parts();
      const unv = SLOTS.filter(([slot]) => c[slot] && p[slot] && p[slot].verified === false).map(([slot]) => p[slot].name);
      unvEl.hidden = !unv.length;
      unvEl.textContent = unv.length ? '⚠ 未確認(暫定)の部品を使っています: ' + unv.join('、') + '。「規格」タブで値を確認してから使ってください。' : '';
      rawEl.textContent = r.ok ? fmt(r.raw) : '-';
      lenEl.replaceChildren(r.ok ? fmt(r.length) : '-', h('small', {}, ' mm'));
      const rd = (x) => fmt(Math.round(x * 100) / 100);
      const sg = (n) => (n > 0 ? '+' + n : String(n));
      const autoNote = !auto ? '' : ({
        exact: '自動: ' + S.autoStep + 'mm刻みにちょうど (補正 0)',
        up: '自動: ' + S.autoStep + 'mm刻みで切り上げ (補正 ' + sg(auto.corr) + ')',
        upMore: '自動: かかり確保のため、さらに長く (補正 ' + sg(auto.corr) + ')',
        down: '自動: 底づき回避のため短く (補正 ' + sg(auto.corr) + ')',
        downShallow: '自動: 標準長さ(' + S.autoStep + 'mm刻み)では収まりません。仮の値です (補正 ' + sg(auto.corr) + ')。特殊ボルトなどは補正値を手で直してください',
        none: '自動: 標準長さ(' + S.autoStep + 'mm刻み)では収まりません。切り上げで仮設定 (補正 ' + sg(auto.corr) + ')。特殊ボルトなどは補正値を手で直してください',
      })[auto.how] || '';
      detailEl.replaceChildren(...(r.ok ? [
        r.csk ? h('span', { class: 'kakari' }, '皿ボルト: 全長' + (r.head > 0 ? ' (頭 ' + fmt(r.head) + ' を含む)' : ' ※「規格」タブで M' + c.size + ' の頭の高さを入力してください')) : '',
        'SW ' + fmt(r.sw) + ' / PW ' + fmt(r.pw) + ' / NT ' + fmt(r.nt) + (c.nt ? '' : '  '),
        c.nt ? '' : h('span', { class: 'kakari' + (r.shallow ? ' shallow' : ''), title: '実際のかかり = 長さ - SW - PW - シム - 子材 / 必要 = サイズ × 嵌合量' },
          r.shallow ? '⚠ かかりが浅い: 実 ' + rd(r.actual) + ' < 必要 ' + rd(r.need) : 'かかり: 実 ' + rd(r.actual) + ' / 必要 ' + rd(r.need) + ' OK'),
        c.nt || !r.over ? '' : h('span', { class: 'kakari over', title: '実際のかかり > 母材/タップ深さ。追加するときに確認します' },
          '⚠ 底づき/飛び出し: 実 ' + rd(r.actual) + ' > タップ深さ ' + rd(r.tap)),
        autoNote ? h('span', { style: 'flex-basis:100%' }, autoNote) : '',
      ] : [h('span', { class: 'err' }, r.error + '。「規格」タブで厚みを入力するか、別の部品を選んでください')]));
      resultEl.classList.toggle('shallow-box', !!(r.ok && r.shallow));
      resultEl.classList.toggle('over-box', !!(r.ok && r.over));
    }
    const corrIn = h('input', { type: 'number', inputmode: 'decimal', step: 'any', value: c.corr, 'aria-label': '補正値',
      onfocus: (e) => e.target.select(), oninput: (e) => { c.autoCorr = false; c.corr = e.target.value === '' ? '' : pfNum(e.target.value); save(); refresh(); } });
    const autoBtn = h('button', { type: 'button', class: 'btn sm autobtn', title: '補正値を5mm刻みなどで自動決定します。補正値を手で直すと手動になります',
      onclick: () => { c.autoCorr = c.autoCorr === false; save(); refresh(); } });
    const num = (key, label) => h('div', { class: 'field' }, h('label', {}, label),
      h('input', { type: 'number', inputmode: 'decimal', step: 'any', value: c[key], onfocus: (e) => e.target.select(),
        oninput: (e) => { c[key] = e.target.value === '' ? '' : pfNum(e.target.value); save(); refresh(); } }));
    const text = (key, label, list) => h('div', { class: 'field' }, h('label', {}, label),
      h('input', { value: c[key], list, oninput: (e) => { c[key] = e.target.value; save(); refresh(); } }));
    // タップ/クリックのたびに 使用 ⇄ 不使用 を切り替える
    const toggle = (key, label, sub) => {
      const b = h('button', { class: 'tgl', type: 'button', 'aria-label': label + sub });
      // 皿ボルトはナット不使用のとき SW/PW を使わない (選択は残す)
      const blocked = () => key !== 'nt' && E.isCountersunk(c.type) && !c.nt;
      const paint = () => {
        const on = !!c[key] && !blocked();
        b.classList.toggle('on', on);
        b.classList.toggle('dim', blocked());
        b.setAttribute('aria-pressed', String(on));
        b.replaceChildren(h('span', { class: 'k' }, label), h('span', { class: 's' }, sub), h('span', { class: 'v' }, blocked() ? '不使用(皿)' : on ? '使用' : '不使用'));
      };
      b.addEventListener('click', () => {
        if (blocked()) { toast('皿ボルトは、ナットを使わないときSW・PWを使いません'); return; }
        c[key] = !c[key]; save(); if (key === 'nt') render(); else { paint(); refresh(); }
      });
      paint();
      return b;
    };
    // SW / PW / NT の部品の種類 (規格セットの既定から、その場で選び直せる)
    const partSel = (slot, label) => {
      const cur = parts()[slot], def = activeSet() && activeSet()[slot];
      return h('select', { 'aria-label': label + 'の部品', title: cur ? cur.name : '', class: 'partsel',
        onchange: (e) => { if (e.target.value === def) delete c.parts[slot]; else c.parts[slot] = e.target.value; save(); render(); } },
      partsOfSlot(slot).map((p) => h('option', { value: p.id, selected: cur && p.id === cur.id }, p.name + (p.verified === false ? ' ⚠' : ''))));
    };
    const typeSel = h('div', { class: 'field' }, h('label', {}, '種類'),
      h('select', { onchange: (e) => { c.type = e.target.value; save(); render(); } }, S.types.map((t) => h('option', { value: t, selected: t === c.type }, t))));
    const finishSel = h('div', { class: 'field' }, h('label', {}, '処理'),
      h('select', { onchange: (e) => { c.finish = e.target.value; save(); } },
        [h('option', { value: '' }, '(なし)'), ...S.finishes.map((t) => h('option', { value: t, selected: t === c.finish }, t))]));
    const sizeSel = h('div', { class: 'field' }, h('label', {}, 'サイズ (M)'),
      h('select', { onchange: (e) => { c.size = pfNum(e.target.value); save(); refresh(); } },
        sortedSizes().map((sz) => h('option', { value: sz, selected: sz === nz(c.size) }, 'M' + sz))));

    const qtyIn = h('input', { type: 'number', inputmode: 'decimal', step: 'any', value: c.qty, 'aria-label': 'ボルト数', placeholder: u ? '必須' : '任意',
      onfocus: (e) => e.target.select(), oninput: (e) => { c.qty = e.target.value === '' ? '' : pfNum(e.target.value); save(); refresh(); } });
    const qtyMsg = h('span', { class: 'muted' });
    // 計算結果ボックス: Parts No. / ボルト数 / 補正値 もここで入力する
    const resultEl = h('div', { class: 'result', style: 'margin:0;align-self:stretch;flex-direction:column;flex-wrap:nowrap;align-items:stretch;gap:10px' },
      h('b', { style: 'font-size:13px' }, '計算結果'),
      h('div', { class: 'resbody' },
        h('div', { class: 'resmain' },
          h('div', { class: 'row', style: 'gap:10px;align-items:center' },
            h('span', {}, '演算結果 ', rawEl), h('span', {}, '＋ 補正値'), corrIn, autoBtn, h('span', {}, '＝'), lenEl,
            h('span', { style: 'margin-left:14px' }, 'ボルト数'), qtyIn),
          detailEl),
        h('div', { class: 'respic', 'aria-hidden': 'true' }, h('img', { src: 'donchan.png', alt: '', draggable: 'false', onerror: (e) => e.target.parentNode.remove() }))));
    const resultBox = area('result', resultEl);

    swnField = area('swn', num('swCountNt', 'NT使用時 SW数'));
    pwnField = area('pwn', num('pwCountNt', 'NT使用時 PW数'));
    const t1Field = area('t1', num('t1', '子材'));
    const t2Field = area('t2', num('t2', '母材 / タップ深さ'));
    depthField = area('depth', num('depth', '嵌合量 (×径)'));
    const reqIn = { qty: qtyIn, t1: t1Field.querySelector('input'), t2: t2Field.querySelector('input'), depth: depthField.querySelector('input') };
    for (const k of ['t1', 't2', 'depth']) reqIn[k].placeholder = '必須';

    const el = h('div', { class: 'panel' },
      h('div', { class: 'row' }, h('h2', { style: 'margin:0' }, '長さ計算'), h('span', { class: 'badge ' + (setUnverified() ? 'warn' : '') }, '規格セット: ' + activeSet().name)),
      unvEl,
      h('div', { class: 'cgrid' },
        area('part', text('partNo', 'Parts No.')),
        area('type', typeSel), area('size', sizeSel),
        area('sw', toggle('sw', 'SW', '（バネ座金）')), area('pw', toggle('pw', 'PW', '（平座金）')), area('nt', toggle('nt', 'NT', '（ナット）')),
        area('swp', partSel('sw', 'SW')), area('pwp', partSel('pw', 'PW')), area('ntp', partSel('nt', 'NT')),
        swnField, pwnField, area('shim', num('shim', '厚ワッシャ / シム')),
        t1Field, t2Field, depthField,
        area('finish', finishSel), area('note', text('note', '備考', 'dlNote')),        resultBox),
      u ? h('div', { class: 'row', style: 'margin-top:12px' }, addBtn,
        qtyMsg) : null);
    refresh();
    return el;
  }

  // ---------- 全体集計 ----------
  function viewTotal() {
    const onlyDone = viewTotal.onlyDone || false;
    const target = S.units.filter((u) => !onlyDone || u.done);
    const rows = target.flatMap((u) => u.rows);
    const A = E.aggregate(rows);
    const unitOf = (slot, name) => { const p = S.pat.parts.find((x) => x.slot === slot && x.name === name); return p ? p.unit : '個'; };

    // 列の定義 (get = 絞り込み・表示の値 / sortGet = 並べ替えの値)
    const boltCols = [
      { k: 'type', label: '種類', get: (b) => b.type, kind: 's', filter: 'select' },
      { k: 'size', label: 'サイズ', get: (b) => b.size, kind: 'n', filter: 'select', show: (v) => 'M' + v },
      { k: 'length', label: '長さ', get: (b) => b.length, kind: 'n', filter: 'select' },
      { k: 'finish', label: '処理', get: (b) => b.finish, kind: 's', filter: 'select' },
      { k: 'note', label: '備考', get: (b) => b.note, kind: 's', filter: 'select' },
      { k: 'qty', label: '数量', get: (b) => b.qty, kind: 'n' }];
    const smallCols = [
      { k: 'type', label: '部品', cls: 'l', get: (x) => x.type || '(種類未指定)', kind: 's', filter: 'select' },
      { k: 'size', label: 'サイズ', get: (x) => x.size, kind: 'n', filter: 'select', show: (v) => 'M' + v },
      { k: 'qty', label: '数量', get: (x) => x.qty, kind: 'n' }];
    const stB = viewOf(totalViews, 'bolts'), boltsV = applyView(A.bolts, boltCols, stB);
    const smallV = {}; for (const slot of ['sw', 'pw', 'nt']) smallV[slot] = applyView(A[slot], smallCols, viewOf(totalViews, slot));
    const view = { bolts: boltsV, sw: smallV.sw, pw: smallV.pw, nt: smallV.nt };   // 画面に出ている内容 (CSVも同じ)
    const totalQty = boltsV.reduce((a, b) => a + b.qty, 0);

    const boltTable = h('div', {}, viewNote(stB, boltsV.length, A.bolts.length), h('div', { class: 'tw' }, h('table', {},
      h('thead', {}, ...sortFilterHead(boltCols, stB, A.bolts)),
      h('tbody', {}, boltsV.map((b) => h('tr', {}, [b.type, 'M' + fmt(b.size), fmt(b.length), b.finish, b.note, fmt(b.qty)].map((v) => h('td', {}, v))))),
      h('tfoot', {}, h('tr', {}, h('td', { colspan: 5, class: 'l' }, filterActive(stB) ? '合計 (表示中)' : '合計'), h('td', {}, fmt(totalQty)))))),
      boltsV.length ? null : h('p', { class: 'muted' }, '条件に合う行がありません。'));
    const small = (title, slot) => {
      const all = A[slot], list = smallV[slot], st = viewOf(totalViews, slot), totals = new Map();
      list.forEach((x) => totals.set(unitOf(slot, x.type), (totals.get(unitOf(slot, x.type)) || 0) + x.qty));
      return h('div', { class: 'panel' }, h('h2', {}, title),
        all.length ? h('div', {}, viewNote(st, list.length, all.length), h('div', { class: 'tw' }, h('table', {}, h('thead', {}, ...sortFilterHead(smallCols, st, all)),
          h('tbody', {}, list.map((x) => h('tr', {}, h('td', { class: 'l' }, x.type || '(種類未指定)'), h('td', {}, 'M' + fmt(x.size)), h('td', {}, fmt(x.qty) + ' ' + unitOf(slot, x.type))))),
          h('tfoot', {}, h('tr', {}, h('td', { colspan: 2, class: 'l' }, filterActive(st) ? '合計 (表示中)' : '合計'), h('td', {}, [...totals.entries()].map(([u, q]) => fmt(q) + ' ' + u).join(' / ')))))),
          list.length ? null : h('p', { class: 'muted' }, '条件に合う行がありません。')) : h('p', { class: 'muted' }, 'なし'));
    };

    // ユニット別の状況
    const items = [...S.units].sort((a, b) => natCmp(a.unitNo, b.unitNo)).map((u) => { const s = unitSummary(u); return { u, s, status: u.done ? '完了' : s.rows ? '作業中' : '未着手' }; });
    const rank = { '未着手': 0, '作業中': 1, '完了': 2 };
    const unitCols = [
      { k: 'unitNo', label: 'Unit', get: (i) => i.u.unitNo, kind: 's', filter: 'text' },
      { k: 'dwg', label: '図番', get: (i) => i.u.dwg, kind: 's', filter: 'text' },
      { k: 'assignee', label: '担当', get: (i) => i.u.assignee, kind: 's', filter: 'select' },
      { k: 'status', label: '状態', get: (i) => i.status, sortGet: (i) => rank[i.status], kind: 'n', filter: 'select' },
      { k: 'rows', label: '行数', get: (i) => i.s.rows, kind: 'n' },
      { k: 'qty', label: 'ボルト数', get: (i) => i.s.qty, kind: 'n' }];
    const stU = viewOf(totalViews, 'units'), unitsV = applyView(items, unitCols, stU);
    const perUnit = h('div', {}, viewNote(stU, unitsV.length, items.length), h('div', { class: 'tw' }, h('table', {},
      h('thead', {}, ...sortFilterHead(unitCols, stU, items)),
      h('tbody', {}, unitsV.map((i) => h('tr', { style: onlyDone && !i.u.done ? 'opacity:.4' : '' }, [i.u.unitNo, i.u.dwg, i.u.assignee, i.status, i.s.rows, fmt(i.s.qty)].map((v) => h('td', {}, v))))))),
      unitsV.length ? null : h('p', { class: 'muted' }, '条件に合う行がありません。'));

    const anyFilter = Object.values(totalViews).some(filterActive);
    return h('div', {},
      h('div', { class: 'panel noprint' }, h('div', { class: 'row' },
        h('label', { class: 'row', style: 'gap:6px' }, h('input', { type: 'checkbox', checked: onlyDone, onchange: (e) => { viewTotal.onlyDone = e.target.checked; render(); } }), '完了ユニットのみ集計'),
        h('span', { class: 'spacer' }),
        h('span', { class: 'muted' }, `${target.length} / ${S.units.length} ユニットを集計`),
        anyFilter ? h('button', { class: 'btn sm', onclick: () => { Object.values(totalViews).forEach((st) => { st.filter = {}; }); rerenderKeep(); } }, '絞り込みをすべて解除') : null,
        h('button', { class: 'btn sm', onclick: () => exportTotalCSV(view, anyFilter) }, 'CSV'),
        h('button', { class: 'btn sm', onclick: () => window.print() }, '印刷')),
        h('p', { class: 'muted', style: 'margin:6px 0 0' }, '見出しを押すと並べ替え、見出しの下の欄で絞り込みができます。CSVと印刷は、いま画面に出ている内容です。')),
      h('p', { class: 'hint' }, '⚠ 計算結果は目安です。手配の前に、図面・現物で長さと数量を確認してください(個人が開発したアプリで、結果を保証するものではありません)。'),
      h('div', { class: 'panel' }, h('h2', {}, 'ボルト (総数計算)'), A.bolts.length ? boltTable : h('p', { class: 'muted' }, 'データがありません。')),
      small('SW (座金)', 'sw'), small('PW (平座金)', 'pw'), small('NT (ナット)', 'nt'),
      h('div', { class: 'panel' }, h('h2', {}, 'ユニット別の状況'), S.units.length ? perUnit : h('p', { class: 'muted' }, 'ユニットがありません。')));
  }

  const csvCell = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  function exportTotalCSV(A, filtered) {
    const lines = [['種類', 'サイズ', '長さ', '処理', '備考', '数量']];
    A.bolts.forEach((b) => lines.push([b.type, b.size, b.length, b.finish, b.note, b.qty]));
    for (const [slot, label, list] of [['sw', 'SW', A.sw], ['pw', 'PW', A.pw], ['nt', 'NT', A.nt]]) {
      lines.push([]); lines.push([label, '部品', 'サイズ', '数量', '単位']);
      list.forEach((x) => { const p = S.pat.parts.find((q) => q.slot === slot && q.name === x.type); lines.push(['', x.type, x.size, x.qty, p ? p.unit : '個']); });
    }
    download(fileName('総数計算', 'csv'), '\ufeff' + lines.map((l) => l.map(csvCell).join(',')).join('\r\n'), 'text/csv');
    if (filtered) toast('絞り込み中の表示内容を、CSVに書き出しました');
  }

  // ---------- 入出力 ----------
  function viewIO() {
    const orderIn = h('input', { value: S.order, placeholder: '例: A-18-111', onchange: (e) => { S.order = e.target.value.trim(); save(); render(); } });
    const meIn = h('input', { value: S.me, placeholder: '例: 田中', onchange: (e) => { S.me = e.target.value.trim(); save(); render(); } });

    const range = h('input', { placeholder: '例: 1-20 または 1,3,5' });
    const asg = h('input', { placeholder: '担当者 (任意)' });
    const bulk = h('div', { class: 'panel' }, h('h2', {}, 'ユニット一括作成'),
      h('p', { class: 'muted', style: 'margin-top:0' }, '取りまとめ役が最初にユニットを作り、担当者ごとに書き出して配ると、割り当てが明確になります。'),
      h('div', { class: 'row' }, h('div', { class: 'field', style: 'flex:1;min-width:150px' }, h('label', {}, 'Unit No.'), range),
        h('div', { class: 'field', style: 'flex:1;min-width:150px' }, h('label', {}, '担当者'), asg),
        h('button', { class: 'btn', style: 'align-self:flex-end', onclick: () => {
          const nos = parseRange(range.value);
          if (!nos.length) { toast('Unit No. を入力してください'); return; }
          let n = 0;
          for (const no of nos) if (!S.units.some((u) => u.unitNo === no)) { S.units.push(newUnit(no, '', asg.value.trim())); n++; }
          save(); toast(n + ' ユニットを作成しました'); render();
        } }, '作成')));

    const checks = [...S.units].sort((a, b) => natCmp(a.unitNo, b.unitNo)).map((u) =>
      h('label', { class: 'row', style: 'gap:6px;padding:3px 0' },
        h('input', { type: 'checkbox', checked: sel.has(u.id), onchange: (e) => { e.target.checked ? sel.add(u.id) : sel.delete(u.id); } }),
        `Unit ${u.unitNo}`, h('span', { class: 'muted' }, ` ${u.dwg || ''} ${u.assignee ? '・' + u.assignee : ''} ・ ${u.rows.length}行`)));
    const assignees = [...new Set(S.units.map((u) => u.assignee).filter(Boolean))];

    const exp = h('div', { class: 'panel' }, h('h2', {}, '書き出し (ユニット単位)'),
      S.units.length ? h('div', {},
        h('div', { class: 'row noprint', style: 'margin-bottom:8px' },
          h('button', { class: 'btn sm', onclick: () => { S.units.forEach((u) => sel.add(u.id)); render(); } }, '全選択'),
          h('button', { class: 'btn sm', onclick: () => { sel.clear(); render(); } }, '解除'),
          S.me ? h('button', { class: 'btn sm', onclick: () => { sel.clear(); S.units.filter((u) => u.assignee === S.me).forEach((u) => sel.add(u.id)); render(); } }, '自分の担当') : null,
          assignees.filter((a) => a !== S.me).map((a) => h('button', { class: 'btn sm', onclick: () => { sel.clear(); S.units.filter((u) => u.assignee === a).forEach((u) => sel.add(u.id)); render(); } }, a))),
        h('div', { style: 'columns:2 180px' }, checks),
        h('div', { class: 'row', style: 'margin-top:12px' },
          h('button', { class: 'btn primary', onclick: () => doExport(true) }, '送る / 共有'),
          h('button', { class: 'btn', onclick: () => doExport(false) }, 'ファイルに保存')),
        h('p', { class: 'muted', style: 'margin-bottom:0' }, '「送る/共有」はメール・チャット等を選べます(スマホ向け)。PCでは「ファイルに保存」して添付/共有フォルダへ。'))
        : h('p', { class: 'muted' }, 'ユニットがありません。'));

    const fileIn = h('input', { type: 'file', multiple: true, accept: FILE_ACCEPT, onchange: async (e) => { await doImport([...e.target.files]); e.target.value = ''; } });
    const imp = h('div', { class: 'panel' }, h('h2', {}, '取り込み (統合)'),
      h('p', { class: 'muted', style: 'margin-top:0' }, '各担当者のファイルを複数まとめて選べます。同じ Unit No. が既にある場合は、どちらを採用するか選べます。'),
      fileIn);

    const csvBtn = h('button', { class: 'btn', onclick: () => exportAllCSV() }, '全明細をCSVで保存');
    const misc = h('div', { class: 'panel' }, h('h2', {}, 'その他'),
      h('div', { class: 'row' }, csvBtn,
        h('button', { class: 'btn danger', onclick: () => modal('全データ消去', h('p', {}, 'この端末のすべてのオーダー・ユニット・明細を消去します。必要なら先に書き出してください。'),
          [{ label: 'キャンセル' }, { label: '消去', cls: 'danger', fn: () => { S = { order: '', me: S.me, units: [], sel: null, calc: { ...DEFAULT_CALC }, pat: S.pat, master: S.master, types: S.types, finishes: S.finishes, notes: S.notes, orders: [], orderId: uid() }; sel.clear(); view = 'new'; save(); render(); } }]) }, 'この端末のデータをすべて消去')));

    return h('div', {},
      h('div', { class: 'panel' }, h('h2', {}, '基本設定'),
        h('div', { class: 'grid', style: 'grid-template-columns:repeat(auto-fill,minmax(200px,1fr))' },
          h('div', { class: 'field' }, h('label', {}, 'オーダー (O/N)'), orderIn),
          h('div', { class: 'field' }, h('label', {}, '自分の名前'), meIn))),
      bulk, exp, imp, misc);
  }

  function parseRange(s) {
    const out = [];
    for (const part of s.split(/[,\s、]+/).filter(Boolean)) {
      const m = part.match(/^(\d+)\s*[-~〜]\s*(\d+)$/);
      if (m && +m[2] - +m[1] < 500) for (let i = +m[1]; i <= +m[2]; i++) out.push(String(i));
      else out.push(part);
    }
    return [...new Set(out)];
  }

  function fileName(base, ext) {
    const d = new Date(), p = (n) => String(n).padStart(2, '0');
    const safe = (s) => String(s || '').replace(/[\\/:*?"<>|\s]+/g, '_');
    return [safe(S.order) || 'order', safe(base), `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`].join('_') + '.' + ext;
  }
  function download(name, text, type) {
    const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  function exportAllCSV() {
    const lines = [['Unit', '図番', '担当', 'Parts No.', '種類', 'サイズ', '長さ', 'ボルト数', '処理', '備考', 'SW', 'PW', 'NT', 'SW部品', 'PW部品', 'NT部品']];
    [...S.units].sort((a, b) => natCmp(a.unitNo, b.unitNo)).forEach((u) => u.rows.forEach((r) =>
      lines.push([u.unitNo, u.dwg, u.assignee, r.partNo, r.type, r.size, r.length, r.qty, r.finish, r.note, r.sw, r.pw, r.nt, r.swType || '', r.pwType || '', r.ntType || ''])));
    download(fileName('明細', 'csv'), '﻿' + lines.map((l) => l.map(csvCell).join(',')).join('\r\n'), 'text/csv');
  }

  async function doExport(share) {
    const units = S.units.filter((u) => sel.has(u.id));
    if (!units.length) { toast('書き出すユニットを選んでください'); return; }
    const payload = { app: 'BolCalQ', v: 1, order: S.order, from: S.me, exportedAt: Date.now(), std: { id: activeSet().id, name: activeSet().name, hash: E.partsHash(resolveParts(null)) }, units };
    const label = S.me || (new Set(units.map((u) => u.assignee)).size === 1 && units[0].assignee) || 'units';
    const name = fileName(label + '_' + units.length + 'units', BQ_EXT);
    if (await saveOrShare(name, payload, share) === 'saved') toast('ファイルを保存しました');
  }

  // 取り込み
  const rowSig = (u) => JSON.stringify([u.dwg, u.assignee, u.done, u.rows.map((r) => [r.partNo, r.type, r.size, r.length, r.qty, r.finish, r.note, r.sw, r.pw, r.nt, r.swType || '', r.pwType || '', r.ntType || ''])]);

  async function doImport(files) {
    if (!files.length) return;
    const incoming = []; const bad = []; const stdWarn = []; const others = []; const settings = [];
    let orderIn = null; const orders = new Set();
    for (const f of files) {
      try {
        const j = await readBq(f);
        if (isSettingsFile(j)) { settings.push(f.name); bad.push(f.name + '(設定)'); continue; }
        if (!isUnitsFile(j)) throw new Error('形式が違います');
        if (j.order) orders.add(j.order);
        if (j.std && j.std.hash && j.std.hash !== E.partsHash(resolveParts(null))) stdWarn.push((j.from || f.name) + ': ' + (j.std.name || '?'));
        for (const u of j.units) if (u && typeof u === 'object') incoming.push({ u, file: f.name, from: typeof j.from === 'string' ? j.from : '' });
      } catch (e) {
        if (Nyar.isOtherApp(e)) { others.push(e); bad.push(f.name + '(' + Nyar.apps[e.app].name + '用)'); }
        else bad.push(f.name);
      }
    }
    if (!incoming.length) {
      // 全部がほかのアプリのファイル / 設定のファイルなら、どこで使うものかを案内する
      if (others.length === files.length) { Nyar.showOtherApp(others[0]); return; }
      if (settings.length === files.length) {
        modal('設定のファイルです', h('p', {}, '「' + settings.join('」「') + '」は、ユニットのデータではなく設定のファイルです。', h('br'), '「設定」タブの「設定ファイルを取り込み」から取り込んでください。'), [{ label: '閉じる' }]);
        return;
      }
      toast('取り込めるデータがありません' + (bad.length ? '(' + bad.join(', ') + ')' : ''));
      return;
    }
    orderIn = [...orders];
    const mismatch = orderIn.length > 1 || (S.order && orderIn.length && orderIn[0] !== S.order);
    const go = () => applyImport(incoming, orderIn, bad);
    if (mismatch || stdWarn.length) {
      modal('確認', h('div', {},
        mismatch ? h('p', {}, `オーダーが一致しません。現在: ${S.order || '未設定'} / ファイル: ${orderIn.join(', ')}`, h('br'), '別オーダーのデータを混ぜると集計が崩れます。') : null,
        stdWarn.length ? h('p', {}, '使う部品の厚み(規格)がこの端末と違うファイルがあります: ' + stdWarn.join(' / '), h('br'),
          '取り込んだ長さはそのまま使われます。以降の計算は、端末ごとの厚み表が揃っていないと結果が食い違います。') : null,
        h('p', { style: 'margin-bottom:0' }, '続けますか?')),
      [{ label: 'やめる' }, { label: '続ける', cls: 'danger', fn: () => { go(); } }]);
    } else go();
  }

  function applyImport(incoming, orders, bad) {
    try { applyImportInner(incoming, orders, bad); }
    catch (e) { toast('取り込み中にエラーが起きました: ' + ((e && e.message) || e)); render(); }
  }

  function applyImportInner(incoming, orders, bad) {
    // 先に全部を整える (途中でエラーになっても、いまのデータは変わらない)
    const prepared = []; let noNo = 0;
    for (const it of incoming) {
      const nu = sanitize(it.u);
      if (!nu.unitNo) { noNo++; continue; }   // Unit No. が空のものは取り込まない
      prepared.push({ nu, upd: +it.u.updatedAt || 0, from: it.from });
    }
    // 同じ Unit No. が取り込み側に複数ある場合は、更新が新しいもの (同じなら、行数が多いもの) を残す
    const byNo = new Map();
    for (const p of prepared) {
      const prev = byNo.get(p.nu.unitNo);
      if (!prev || p.upd > prev.upd || (p.upd === prev.upd && p.nu.rows.length > prev.nu.rows.length)) byNo.set(p.nu.unitNo, p);
    }
    if (!S.order && orders.length === 1) S.order = orders[0];
    let added = 0, same = 0; const conflicts = [];
    for (const p of byNo.values()) {
      const cur = S.units.find((x) => x.unitNo === p.nu.unitNo);
      if (!cur) { S.units.push(p.nu); added++; }
      else if (rowSig(cur) === rowSig(p.nu)) same++;
      else if (!cur.rows.length && !cur.done) { Object.assign(cur, p.nu, { id: cur.id }); added++; } // 未着手の枠には黙って入れる
      else conflicts.push({ cur, p });
    }
    save();
    const finish = (extra) => { learnLists(); save(); render(); toast(`追加 ${added + (extra || 0)} / 同一でスキップ ${same}` + (bad.length ? ` / 取り込まなかったファイル: ${bad.join(', ')}` : '') + (noNo ? ` / Unit No.が空の ${noNo} 件は除外` : '')); };
    if (!conflicts.length) { finish(0); return; }

    const choices = conflicts.map(({ cur, p }) => p.upd > (cur.updatedAt || 0) ? 'incoming' : 'keep');
    const fmtT = (t) => t ? new Date(t).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '不明';
    const body = h('div', {}, h('p', { class: 'muted', style: 'margin-top:0' }, '内容が違う Unit があります。初期値は更新が新しい方です。'),
      conflicts.map(({ cur, p }, i) => h('div', { class: 'panel', style: 'padding:10px;margin-bottom:8px' },
        h('div', {}, h('b', {}, 'Unit ' + cur.unitNo), h('span', { class: 'muted' }, ` ${p.from ? '(' + p.from + ')' : ''}`)),
        h('div', { class: 'muted' }, `現在: ${cur.rows.length}行 ${fmtT(cur.updatedAt)} ／ ファイル: ${p.nu.rows.length}行 ${fmtT(p.upd)}`),
        h('select', { onchange: (e) => { choices[i] = e.target.value; }, style: 'margin-top:6px;width:100%;padding:8px' },
          h('option', { value: 'incoming', selected: choices[i] === 'incoming' }, 'ファイルの内容を採用'),
          h('option', { value: 'keep', selected: choices[i] === 'keep' }, '現在の内容を残す'),
          h('option', { value: 'both', selected: false }, '両方残す(ファイル側は別Unit名にする)')))));
    modal('重複するUnitの扱い', body, [
      { label: '取り込まない', fn: () => { finish(0); } },
      { label: '反映する', cls: 'primary', fn: () => {
        let extra = 0;
        conflicts.forEach(({ cur, p }, i) => {
          if (choices[i] === 'incoming') { Object.assign(cur, p.nu, { id: cur.id }); }
          else if (choices[i] === 'both') {
            const nu = { ...p.nu, id: uid() }; let n = 2;
            while (S.units.some((x) => x.unitNo === nu.unitNo + '-' + n)) n++;
            nu.unitNo = nu.unitNo + '-' + n; S.units.push(nu); extra++;
          }
        });
        finish(extra);
      } }]);
  }

  // 取り込んだ明細に、設定にない種類・処理があれば追加する (備考は自由入力なので対象外)
  function learnLists() {
    const added = [];
    for (const [key, field] of [['types', 'type'], ['finishes', 'finish']]) {
      const fresh = [...new Set(S.units.flatMap((u) => u.rows.map((r) => r[field])).filter((t) => t && !S[key].includes(t)))];
      if (fresh.length) { S[key].push(...fresh); added.push(...fresh); }
    }
    if (added.length) toast('設定に追加しました: ' + added.join(', '));
  }

  // 取り込んだユニットを、安全な形に整える (壊れた行・文字でない値・無限大などを、無害な値にする)
  const strOf = (v) => (typeof v === 'string' ? v : (v == null || typeof v === 'object') ? '' : String(v));
  function sanitize(u) {
    u = (u && typeof u === 'object') ? u : {};
    const upd = +u.updatedAt;
    return { id: uid(), unitNo: strOf(u.unitNo).trim(), dwg: strOf(u.dwg), assignee: strOf(u.assignee), done: !!u.done, updatedAt: Number.isFinite(upd) && upd > 0 ? upd : Date.now(),
      rows: (Array.isArray(u.rows) ? u.rows : []).filter((r) => r && typeof r === 'object' && !Array.isArray(r)).map((r) => ({
        id: uid(), partNo: strOf(r.partNo), type: strOf(r.type), size: nz(r.size), length: nz(r.length), qty: nz(r.qty), finish: strOf(r.finish), note: strOf(r.note).trim() || '-',
        sw: nz(r.sw), pw: nz(r.pw), nt: nz(r.nt),
        // 部品の種類が無い行 (古いファイル) は、いまの規格セットの既定の部品とみなす
        swType: r.swType == null ? (nz(r.sw) > 0 ? defaultPartName('sw') : '') : strOf(r.swType),
        pwType: r.pwType == null ? (nz(r.pw) > 0 ? defaultPartName('pw') : '') : strOf(r.pwType),
        ntType: r.ntType == null ? (nz(r.nt) > 0 ? defaultPartName('nt') : '') : strOf(r.ntType) })) };
  }
  const defaultPartName = (slot) => (partById(activeSet() && activeSet()[slot]) || {}).name || '';

  // ---------- 規格パターン (厚み表) ----------
  let pendingStd = null; // オンラインで見つけた新しい規格データ

  function numpadPanel() {
    const sel = h('select', { style: 'max-width:300px', onchange: (e) => { S.numpad = e.target.value; save(); if (window.Numpad) window.Numpad.refresh(); toast('テンキーの設定を変えました'); } },
      [['both', 'PCもスマホも出す (初期設定)'], ['pc', 'PCだけ出す'], ['off', '出さない']].map(([v, t]) => h('option', { value: v, selected: S.numpad === v }, t)));
    return h('div', { class: 'panel' }, h('h2', {}, '画面上のテンキー'),
      h('div', { class: 'field', style: 'max-width:300px' }, h('label', {}, '出す端末'), sel),
      h('p', { class: 'muted', style: 'margin:8px 0 0' }, 'PC(マウス)は、数値欄の近くに出ます。出ている間も、キーボードで直接入力できます。スマホ・タブレットは、画面の下に出ます(OSのキーボードは出ません)。マイナスは、テンキーの「±」で入れます。「PCだけ」にすると、スマホはOS標準の数字キーボードになります。'));
  }

  function autoPanel() {
    const inp = h('input', { type: 'number', min: 1, step: 'any', value: S.autoStep, style: 'max-width:110px',
      onchange: (e) => { const v = pfNum(e.target.value); if (!(v > 0)) { toast('0より大きい値を入れてください'); e.target.value = S.autoStep; return; } S.autoStep = v; save(); toast('補正の刻みを ' + v + ' mm にしました'); } });
    return h('div', { class: 'panel' }, h('h2', {}, '長さの自動補正'),
      h('p', { class: 'muted', style: 'margin-top:0' }, '演算結果を、この刻みの長さにそろえるよう、補正値を自動で決めます。基本は+側(切り上げ)です。NTを使うときは常に+側です。NTを使わないときに底づきする場合は、底づきしなくなるまで短くします。補正値の欄は手で直せます(その間は手動になり、「自動に戻す」で戻せます)。'),
      h('div', { class: 'field', style: 'max-width:200px' }, h('label', {}, '刻み (mm)'), inp));
  }

  // o: { key: S のリスト名, field: 明細の項目名, title, desc, ph, min(最低件数) }
  function listPanel(o) {
    const arr = () => S[o.key];
    const usedCount = (t) => S.units.reduce((a, u) => a + u.rows.filter((r) => r[o.field] === t).length, 0);
    const list = h('div');
    const draw = () => list.replaceChildren(...(arr().length ? arr().map((t, i) => {
      const n = usedCount(t);
      const move = (d) => () => { const j = i + d; if (j < 0 || j >= arr().length) return; [arr()[i], arr()[j]] = [arr()[j], arr()[i]]; save(); draw(); };
      return h('div', { class: 'row', style: 'padding:4px 0;border-bottom:1px solid var(--line);flex-wrap:nowrap' },
        h('b', { style: 'min-width:90px' }, t), h('span', { class: 'muted' }, n ? '使用中 ' + n + '行' : ''), h('span', { class: 'spacer' }),
        h('button', { class: 'btn sm', 'aria-label': '上へ', onclick: move(-1) }, '↑'),
        h('button', { class: 'btn sm', 'aria-label': '下へ', onclick: move(1) }, '↓'),
        h('button', { class: 'btn sm danger', 'aria-label': '削除', onclick: () => {
          if (arr().length <= o.min) { toast(o.title + 'は最低' + o.min + 'つ必要です'); return; }
          const del = () => { arr().splice(arr().indexOf(t), 1); save(); draw(); };
          if (!n) { del(); return; }
          modal(o.title + 'を削除', h('p', {}, '「' + t + '」は ' + n + ' 行で使われています。リストから消しても、既存の明細の値はそのまま残ります。'),
            [{ label: 'キャンセル' }, { label: '削除', cls: 'danger', fn: del }]);
        } }, '✕'));
    }) : [h('p', { class: 'muted', style: 'margin:0' }, '登録なし')]));
    draw();
    const add = h('input', { placeholder: o.ph, style: 'max-width:220px', autocomplete: 'off' });
    const doAdd = () => {
      const v = add.value.trim();
      if (!v) return;
      if (arr().some((t) => t.toLowerCase() === v.toLowerCase())) { toast('「' + v + '」は既にあります'); return; }
      arr().push(v); add.value = ''; save(); draw();
    };
    add.addEventListener('keydown', (e) => { if (e.key === 'Enter') doAdd(); });
    return h('div', { class: 'panel' }, h('h2', {}, o.title),
      h('p', { class: 'muted', style: 'margin-top:0' }, o.desc),
      list,
      h('div', { class: 'row', style: 'margin-top:10px' }, add, h('button', { class: 'btn', onclick: doAdd }, '＋ 追加')));
  }

  // ---------- 規格タブ (部品と規格セット) ----------
  let partsSlot = 'sw';     // 部品の編集で表示中のスロット
  const partPick = {};      // スロットごとの、表示中の部品ID
  const slotLabel = (slot) => (SLOTS.find((x) => x[0] === slot) || [])[1] || slot;
  const markEdited = (p) => { if (p.builtin) p.edited = true; };
  const askName = (title, init, cb) => {
    const inp = h('input', { value: init });
    modal(title, h('div', { class: 'field' }, inp), [{ label: 'キャンセル' }, { label: 'OK', cls: 'primary', fn: () => { const v = inp.value.trim(); if (!v) return false; if (cb(v) === false) return false; } }]);
    setTimeout(() => inp.select(), 50);
  };
  const nameNg = (kind, name, selfId) => { if (nameTaken(kind, name, selfId)) { toast('「' + name + '」は予約済み、または既にある名前です'); return true; } return false; };

  // 皿ボルト(種類名に「皿」を含む)の頭の高さ。規格セットごと・サイズ別。皿ボルトを選んだときだけ使う
  function headPanel(set) {
    if (!set.head) set.head = {};
    const fields = sortedSizes().map((sz) => h('div', { class: 'field', style: 'min-width:0' }, h('label', {}, 'M' + sz),
      h('input', { type: 'number', min: 0, step: 'any', inputmode: 'decimal', placeholder: '-', value: set.head[sz] === undefined ? '' : set.head[sz],
        onfocus: (e) => e.target.select(),
        onchange: (e) => {
          const v = e.target.value === '' ? '' : pfNum(e.target.value);
          if (v !== '' && !(v >= 0)) { toast('0以上の値を入れてください'); e.target.value = set.head[sz] === undefined ? '' : set.head[sz]; return; }
          if (v === '' || v === 0) delete set.head[sz]; else set.head[sz] = v;
          markEdited(set); save();
        } })));
    return h('div', { style: 'margin-top:14px' }, h('b', { style: 'font-size:14px' }, '皿ボルトの頭の高さ (mm)'),
      h('p', { class: 'muted', style: 'margin:4px 0 8px' }, '種類の名前に「皿」を含むボルトを選んだときだけ使います。長さ(全長) = (子材 + 母材 または 嵌合量) + 頭の高さ + 補正値 です。かかりの判定では、頭の高さを引きます。ナットを使わない場合、SW・PWは使いません。'),
      h('div', { style: 'display:grid;grid-template-columns:repeat(auto-fill,minmax(88px,1fr));gap:10px' }, ...fields));
  }

  function setPanel() {
    const set = activeSet();
    const partSelect = (slot) => h('div', { class: 'field' }, h('label', {}, slotLabel(slot) + ' の既定の部品'),
      h('select', { onchange: (e) => { set[slot] = e.target.value; markEdited(set); S.calc.parts = {}; save(); render(); } },
        partsOfSlot(slot).map((p) => h('option', { value: p.id, selected: p.id === set[slot] }, p.name + (p.verified === false ? ' ⚠' : '')))));
    const select = h('select', { onchange: (e) => { S.pat.active = e.target.value; S.calc.parts = {}; save(); render(); } },
      S.pat.sets.map((x) => h('option', { value: x.id, selected: x.id === set.id }, x.name + (x.verified === false ? ' ⚠暫定' : ''))));
    return h('div', { class: 'panel' }, h('h2', {}, '規格セット (SW・PW・NT の部品の既定の組み合わせ)'),
      h('div', { class: 'field', style: 'max-width:420px' }, h('label', {}, 'このオーダー (O/N ' + (S.order || '-') + ') で使う規格セット'), select),
      set.verified === false ? h('p', { class: 'hint', style: 'margin-bottom:0' }, '⚠ 暫定のセットです。含まれる部品の厚みを、原本やカタログで確認してください。') : null,
      set.note ? h('p', { class: 'muted' }, set.note) : null,
      h('div', { class: 'grid', style: 'margin-top:10px' }, partSelect('sw'), partSelect('pw'), partSelect('nt')),
      h('div', { class: 'row', style: 'margin-top:10px' },
        h('label', { class: 'row', style: 'gap:6px' }, h('input', { type: 'checkbox', checked: set.verified !== false, onchange: (e) => { set.verified = e.target.checked; markEdited(set); save(); render(); } }), '確認済み'),
        h('span', { class: 'spacer' }),
        h('button', { class: 'btn sm', onclick: () => askName('複製して新しい規格セットを作る', set.name + ' (コピー)', (name) => {
          if (nameNg('sets', name)) return false;
          const ns = { ...clone(set), id: 'user:' + uid(), name, builtin: false, edited: true, note: '' };
          S.pat.sets.push(ns); S.pat.active = ns.id; S.calc.parts = {}; save(); render();
        }) }, '複製'),
        !set.builtin ? h('button', { class: 'btn sm', onclick: () => askName('規格セット名の変更', set.name, (name) => { if (nameNg('sets', name, set.id)) return false; set.name = name; save(); render(); }) }, '名前変更') : null,
        set.builtin && set.edited ? h('button', { class: 'btn sm', onclick: () => {
          const orig = S.master.sets.find((b) => b.id === set.id); if (!orig) return;
          Object.assign(set, { head: {} }, clone(orig), { builtin: true, edited: false }); save(); render(); toast('Masterの値に戻しました');
        } }, 'Masterの値に戻す') : null,
        !set.builtin ? h('button', { class: 'btn sm danger', onclick: () => {
          if (S.pat.sets.length <= 1) { toast('規格セットは最低1つ必要です'); return; }
          modal('規格セットを削除', h('p', {}, '「' + set.name + '」を削除します。'), [{ label: 'キャンセル' }, { label: '削除', cls: 'danger', fn: () => {
            S.pat.sets = S.pat.sets.filter((x) => x !== set); S.pat.active = S.pat.sets[0].id; S.orders.forEach((o) => { if (o.std === set.id) o.std = S.pat.active; }); S.calc.parts = {}; save(); render();
          } }]);
        } }, '削除') : null),
      headPanel(set),
      h('p', { class: 'muted', style: 'margin-bottom:0' }, '規格セットは、部品の「既定」を決めるだけです。計算画面で、SW・PW・NTの部品を、その場で変えられます。'));
  }

  function partPanel() {
    const slot = partsSlot, list = partsOfSlot(slot);
    let p = partById(partPick[slot]);
    if (!p || p.slot !== slot) { const def = partById(activeSet()[slot]); p = (def && def.slot === slot) ? def : list[0]; partPick[slot] = p && p.id; }
    const tabs = h('div', { class: 'row', style: 'margin-bottom:10px' }, SLOTS.map(([k, label, sub]) =>
      h('button', { class: 'btn sm' + (k === slot ? ' primary' : ''), onclick: () => { partsSlot = k; render(); } }, label + ' (' + sub + ')')));
    if (!p) return h('div', { class: 'panel' }, h('h2', {}, '部品'), tabs, h('p', { class: 'muted' }, 'このスロットに部品がありません。'));

    const rowsBody = h('tbody');
    const drawRows = () => rowsBody.replaceChildren(...p.rows.map((r, i) => h('tr', {},
      [0, 1].map((k) => h('td', {}, h('input', { type: 'number', step: 'any', inputmode: 'decimal', value: r[k],
        onchange: (e) => {
          const v = pfNum(e.target.value);
          if (!Number.isFinite(v) || v < 0 || (k === 0 && (v <= 0 || p.rows.some((x, j) => j !== i && nz(x[0]) === v)))) { toast('値が不正か、サイズが重複しています'); e.target.value = r[k]; return; }
          r[k] = v; markEdited(p); save();
        } }))),
      h('td', {}, h('button', { class: 'btn sm danger', 'aria-label': '行削除', onclick: () => { p.rows.splice(i, 1); markEdited(p); save(); drawRows(); } }, '✕')))));
    drawRows();

    const used = S.pat.sets.filter((x) => x[slot] === p.id).map((x) => x.name);
    return h('div', { class: 'panel' }, h('h2', {}, '部品 (サイズ別の厚み)'), tabs,
      h('div', { class: 'row' },
        h('div', { class: 'field', style: 'flex:1;min-width:240px' }, h('label', {}, slotLabel(slot) + ' の部品'),
          h('select', { onchange: (e) => { partPick[slot] = e.target.value; render(); } },
            list.map((x) => h('option', { value: x.id, selected: x.id === p.id }, x.name + (x.verified === false ? ' ⚠' : ''))))),
        h('div', { class: 'field' }, h('label', {}, '数える単位'),
          h('select', { onchange: (e) => { p.unit = e.target.value; markEdited(p); save(); } },
            ['個', '組'].map((u) => h('option', { value: u, selected: (p.unit || '個') === u }, u))))),
      p.verified === false ? h('p', { class: 'hint', style: 'margin-bottom:0' }, '⚠ 未確認(暫定)の部品です。原本やカタログで厚みを確認して、入力してください。確認したら、下の「確認済み」にチェックを入れます。') : null,
      h('div', { class: 'field', style: 'margin-top:8px' }, h('label', {}, 'メモ (規格名・カタログ名など)'),
        h('input', { value: p.note || '', onchange: (e) => { p.note = e.target.value.trim(); markEdited(p); save(); } })),
      used.length ? h('p', { class: 'muted', style: 'margin:6px 0 0' }, '既定にしている規格セット: ' + used.join('、')) : null,
      h('div', { class: 'row', style: 'margin-top:10px' },
        h('label', { class: 'row', style: 'gap:6px' }, h('input', { type: 'checkbox', checked: p.verified !== false, onchange: (e) => { p.verified = e.target.checked; markEdited(p); save(); render(); } }), '確認済み'),
        h('span', { class: 'spacer' }),
        h('button', { class: 'btn sm', onclick: () => askName('複製して新しい部品を作る', p.name + ' (コピー)', (name) => {
          if (nameNg('parts', name)) return false;
          const np = { ...clone(p), id: 'user:' + uid(), name, builtin: false, edited: true, note: '' };
          S.pat.parts.push(np); partPick[slot] = np.id; save(); render();
        }) }, '複製'),
        h('button', { class: 'btn sm', onclick: () => askName(slotLabel(slot) + 'の新しい部品を追加', '', (name) => {
          if (nameNg('parts', name)) return false;
          const np = { id: 'user:' + uid(), slot, name, unit: '個', verified: true, note: '', builtin: false, edited: true, rows: [] };
          S.pat.parts.push(np); partPick[slot] = np.id; save(); render();
        }) }, '＋ 新しい部品'),
        !p.builtin ? h('button', { class: 'btn sm', onclick: () => askName('部品名の変更', p.name, (name) => { if (nameNg('parts', name, p.id)) return false; p.name = name; save(); render(); }) }, '名前変更') : null,
        p.builtin && p.edited ? h('button', { class: 'btn sm', onclick: () => {
          const orig = S.master.parts.find((b) => b.id === p.id); if (!orig) return;
          Object.assign(p, clone(orig), { builtin: true, edited: false }); save(); render(); toast('Masterの値に戻しました');
        } }, 'Masterの値に戻す') : null,
        !p.builtin ? h('button', { class: 'btn sm danger', onclick: () => {
          if (used.length) { toast('この部品を既定にしている規格セットがあります: ' + used.join('、')); return; }
          if (list.length <= 1) { toast('各スロットに、部品は最低1つ必要です'); return; }
          modal('部品を削除', h('p', {}, '「' + p.name + '」を削除します。すでに明細に入っている部品名は、そのまま残ります。'), [{ label: 'キャンセル' }, { label: '削除', cls: 'danger', fn: () => {
            S.pat.parts = S.pat.parts.filter((x) => x !== p); for (const k of Object.keys(S.calc.parts || {})) if (S.calc.parts[k] === p.id) delete S.calc.parts[k]; delete partPick[slot]; save(); render();
          } }]);
        } }, '削除') : null),
      h('div', { class: 'tw', style: 'margin-top:10px;max-width:420px' }, h('table', {},
        h('thead', {}, h('tr', {}, ['サイズ M', '厚み (mm)', ''].map((t) => h('th', {}, t)))), rowsBody)),
      h('div', { class: 'row', style: 'margin-top:8px' },
        h('button', { class: 'btn sm', onclick: () => { p.rows.push([nz(Math.max(0, ...p.rows.map((r) => nz(r[0])))) + 1, 0]); markEdited(p); save(); drawRows(); } }, '＋ 行追加'),
        h('button', { class: 'btn sm', onclick: () => { p.rows.sort((a, b) => nz(a[0]) - nz(b[0])); save(); drawRows(); } }, 'サイズ順に並べ替え')),
      h('p', { class: 'muted', style: 'margin-bottom:0' }, '表を変えても、すでに明細にある長さは変わりません。これから計算するものにだけ反映されます。ノルトロックのような「組」の部品は、1組の合計の厚みを入れてください。'));
  }

  function viewParts() {
    return h('div', {}, setPanel(), partPanel());
  }

  // ---------- 設定タブ ----------
  function viewStd() {
    const urlIn = h('input', { value: S.pat.url || '', placeholder: '空欄 = このアプリと同じ場所の master.json', onchange: (e) => { S.pat.url = e.target.value.trim(); save(); } });

    return h('div', {},
      masterPanel(urlIn),
      h('div', { style: 'display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:14px;align-items:start' },
        listPanel({ key: 'types', field: 'type', title: 'ボルトの種類', min: 1, ph: '例: BH / FH / SET', desc: '長さ計算の「種類」の選択肢。並び順もここで決まります。' }),
        listPanel({ key: 'finishes', field: 'finish', title: '処理', min: 0, ph: '例: 三価W / 黒HT', desc: '長さ計算の「処理」の選択肢です。' }),
        listPanel({ key: 'notes', field: 'note', title: '備考の候補', min: 0, ph: '例: 溶接ボルト', desc: '備考は直接入力もできます。ここは入力時の候補です。' })),
      autoPanel(),
      numpadPanel(),
      h('div', { class: 'panel' }, h('h2', {}, '設定の共有 (配布用)'),
        h('p', { class: 'muted', style: 'margin-top:0' }, 'ボルトの種類・処理・備考の候補・規格(部品と規格セット)を1つのファイルにまとめます。取りまとめ役が書き出して配り、各自が取り込めば、全員の設定が揃います。'),
        h('div', { class: 'row' },
          h('button', { class: 'btn primary', onclick: () => shareSettings(true) }, '設定を送る / 共有'),
          h('button', { class: 'btn', onclick: () => shareSettings(false) }, '設定をファイルに保存'),
          h('label', { class: 'btn', style: 'display:inline-block;margin:0' }, '設定ファイルを取り込み',
            h('input', { type: 'file', accept: FILE_ACCEPT, style: 'display:none', onchange: async (e) => { await importSettingsFile(e.target.files[0]); e.target.value = ''; } }))),
        h('p', { class: 'muted', style: 'margin-bottom:0' }, '取り込むときに、反映する項目と「置き換え/追加のみ」を選べます。')),
      window.BolDebug ? window.BolDebug.panel() : null,
    );
  }

  // 部品・規格セットの共通処理 (kind: 'parts' | 'sets')
  const KINDS = [['parts', '部品'], ['sets', '規格セット']];
  const cleanItem = (kind, it) => kind === 'parts'
    ? { id: it.id, slot: it.slot, name: it.name, unit: it.unit || '個', verified: it.verified !== false, note: it.note || '', rows: clone(it.rows || []) }
    : { id: it.id, name: it.name, verified: it.verified !== false, note: it.note || '', sw: it.sw, pw: it.pw, nt: it.nt, head: cleanHeads(it.head) };
  const sameItem = (kind, a, b) => JSON.stringify(cleanItem(kind, a)) === JSON.stringify(cleanItem(kind, b));

  // まだ何も入力・編集していない端末か (最初の起動直後)
  function isFreshDevice() {
    const d = E.MASTER, same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    return !hasOrder() && S.orders.length === 0 && [...S.pat.parts, ...S.pat.sets].every((p) => p.builtin && !p.edited)
      && same(S.types, d.types) && same(S.finishes, d.finishes) && same(S.notes, d.notes);
  }

  function applyMaster(j, opts) {
    const fresh = [];
    for (const key of ['types', 'finishes', 'notes']) {
      const items = asStrList(j[key]) || [];
      const add = items.filter((x) => !S[key].includes(x));
      S[key].push(...add); fresh.push(...add);
    }
    let added = 0, replaced = 0, copies = 0;
    for (const [kind] of KINDS) {
      for (const np of (j[kind] || [])) {
        const cur = S.pat[kind].find((x) => x.id === np.id);
        if (!cur) { S.pat[kind].push({ ...clone(np), builtin: true, edited: false }); added++; }
        else if (!cur.edited) { Object.assign(cur, kind === 'sets' ? { head: {} } : {}, clone(np), { builtin: true, edited: false }); replaced++; }
        else {
          let name = np.name + ' (更新版 v' + j.version + ')', k = 2;
          while (nameTaken(kind, name)) name = np.name + ' (更新版 v' + j.version + '-' + k++ + ')';
          S.pat[kind].push({ ...clone(np), id: 'user:' + uid(), name, builtin: false, edited: true }); copies++;
        }
      }
    }
    S.master = { ...clone(j), version: j.version }; pendingStd = null; save();
    // 初回の自動読み込みでは、入力中の「新規オーダー」の画面を、描き直さない
    const typing = opts && opts.fresh && view === 'new' && document.querySelector('#app input') && document.querySelector('#app input').value;
    if (!typing) render();
    if (opts && opts.fresh) { toast('Master v' + j.version + ' を、初期設定として読み込みました'); return; }
    toast('Master を v' + j.version + ' に更新 (リスト追加 ' + fresh.length + ' / 規格 追加' + added + '・更新' + replaced + '・更新版として別追加' + copies + ')');
  }

  function masterPanel(urlIn) {
    const newer = pendingStd && pendingStd.version > S.master.version;
    return h('div', { class: 'panel' }, h('h2', {}, 'Master (配布される基準設定)'),
      h('p', { class: 'muted', style: 'margin-top:0' }, 'Master v' + S.master.version + ' ・ 種類 / 処理 / 備考の候補 / 規格(部品と規格セット。皿ボルトの頭の高さを含む)の基準です。Master由来の名前(「' + S.master.sets.map((m) => m.name).join('」「') + '」など)は予約されていて、手元の保存では使えません。手元で変更しても、「Masterに戻す」でいつでも基準に戻せます。'),
      newer ? h('div', { class: 'hint' }, 'Master の更新があります (v' + S.master.version + ' → v' + pendingStd.version + ')。 ',
        h('button', { class: 'btn sm primary', onclick: () => applyMaster(pendingStd) }, '更新する')) : null,
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', onclick: () => fetchStandards(true) }, '最新のMasterを確認'),
        h('button', { class: 'btn', onclick: restoreMasterDialog }, 'Masterに戻す…'),
        h('button', { class: 'btn', onclick: exportMasterDialog }, 'Masterとして書き出し (公開用)')),
      h('div', { class: 'field', style: 'max-width:520px;margin-top:10px' }, h('label', {}, '更新元URL (任意)'), urlIn),
      h('p', { class: 'muted', style: 'margin-bottom:0' }, '更新は追加のみです。手元で編集した部品・規格セットは上書きせず「(更新版)」として別に追加します。完全に合わせたいときは「Masterに戻す」を使います。'));
  }

  function restoreMasterDialog() {
    const m = S.master, st = { lists: true, std: true };
    const changed = KINDS.reduce((a, [kind]) => a + S.pat[kind].filter((p) => p.builtin && p.edited).length, 0);
    modal('Masterに戻す', h('div', {},
      h('label', { class: 'row', style: 'gap:6px;padding:4px 0' }, h('input', { type: 'checkbox', checked: true, onchange: (e) => { st.lists = e.target.checked; } }), h('span', {}, 'リスト(種類・処理・備考の候補)をMasterの内容に置き換える')),
      h('div', { class: 'muted', style: 'margin:0 0 8px 24px' }, '種類: ' + m.types.join(' / ') + '  処理: ' + (m.finishes.join(' / ') || '(なし)') + '  備考: ' + (m.notes.join(' / ') || '(なし)')),
      h('label', { class: 'row', style: 'gap:6px;padding:4px 0' }, h('input', { type: 'checkbox', checked: true, onchange: (e) => { st.std = e.target.checked; } }), h('span', {}, 'Master由来の部品・規格セットを、Masterの値に戻す (編集済み ' + changed + ' 件)')),
      h('p', { class: 'muted', style: 'margin-bottom:0' }, '自分で作った部品・規格セットは、そのまま残ります。計算済みの長さは変わりません。')),
    [{ label: 'キャンセル' }, { label: '戻す', cls: 'danger', fn: () => {
      if (st.lists) { S.types = [...m.types]; S.finishes = [...m.finishes]; S.notes = [...m.notes]; }
      if (st.std) for (const [kind] of KINDS) for (const mp of m[kind]) {
        const cur = S.pat[kind].find((x) => x.id === mp.id);
        if (cur) Object.assign(cur, kind === 'sets' ? { head: {} } : {}, clone(mp), { builtin: true, edited: false }); else S.pat[kind].push({ ...clone(mp), builtin: true, edited: false });
      }
      S.calc.parts = {};
      save(); render(); toast('Master v' + m.version + ' に戻しました');
    } }]);
  }

  // 取りまとめ役向け: いまの設定を master.json として書き出す (これをアプリと同じ場所に置いて公開する)
  function exportMasterDialog() {
    const next = S.master.version + 1;
    const pick = new Map([...S.pat.parts, ...S.pat.sets].map((p) => [p.id, true]));
    const group = (title, items, label) => h('div', { style: 'margin-top:8px' }, h('b', { style: 'font-size:13px' }, title),
      items.map((p) => h('label', { class: 'row', style: 'gap:6px;padding:2px 0' },
        h('input', { type: 'checkbox', checked: true, onchange: (e) => pick.set(p.id, e.target.checked) }), h('span', {}, label(p)), p.builtin ? h('span', { class: 'badge' }, 'Master') : h('span', { class: 'badge warn' }, '新規にMasterへ'))));
    modal('Masterとして書き出し', h('div', {},
      h('p', { class: 'muted', style: 'margin-top:0' }, '現在の「種類・処理・備考の候補」と、選んだ部品・規格セットを master.json (v' + next + ') にします。ファイルをアプリと同じ場所に置いて公開すると、全員に更新が届きます。'),
      h('div', { class: 'muted' }, '種類: ' + S.types.join(' / ') + '  処理: ' + (S.finishes.join(' / ') || '(なし)') + '  備考: ' + (S.notes.join(' / ') || '(なし)')),
      group('部品', S.pat.parts, (p) => slotLabel(p.slot) + ': ' + p.name), group('規格セット', S.pat.sets, (p) => p.name)),
    [{ label: 'キャンセル' }, { label: '書き出す', cls: 'primary', fn: () => {
      const parts = S.pat.parts.filter((p) => pick.get(p.id)), sets = S.pat.sets.filter((p) => pick.get(p.id));
      if (!sets.length) { toast('規格セットを1つ以上選んでください'); return false; }
      for (const set of sets) for (const [slot] of SLOTS) if (!parts.some((p) => p.id === set[slot])) { toast('セット「' + set.name + '」が使う部品が選ばれていません'); return false; }
      for (const [slot] of SLOTS) if (!parts.some((p) => p.slot === slot)) { toast(slotLabel(slot) + 'の部品を1つ以上選んでください'); return false; }
      // 手元で作ったものはMaster所有になる (IDを付け替える。参照も追従)
      const idMap = new Map();
      parts.forEach((p) => { if (!p.builtin) idMap.set(p.id, 'master:' + p.slot + ':' + p.name); });
      sets.forEach((p) => { if (!p.builtin) idMap.set(p.id, 'master:' + p.name); });
      const mapId = (id) => idMap.get(id) || id;
      [...S.pat.parts, ...S.pat.sets].forEach((p) => { if (idMap.has(p.id)) { p.id = idMap.get(p.id); p.builtin = true; p.edited = false; } });
      S.pat.sets.forEach((st) => { for (const [slot] of SLOTS) st[slot] = mapId(st[slot]); });
      S.pat.active = mapId(S.pat.active);
      S.orders.forEach((o) => { o.std = mapId(o.std); });
      for (const k of Object.keys(S.calc.parts || {})) S.calc.parts[k] = mapId(S.calc.parts[k]);
      Object.keys(partPick).forEach((k) => { partPick[k] = mapId(partPick[k]); });
      const out = { name: 'Master', version: next, updated: new Date().toISOString().slice(0, 10), types: [...S.types], finishes: [...S.finishes], notes: [...S.notes],
        parts: parts.map((p) => cleanItem('parts', p)), sets: sets.map((p) => cleanItem('sets', p)) };
      S.master = clone(out); [...parts, ...sets].forEach((p) => { p.edited = false; });
      save(); render();
      download('master.json', JSON.stringify(out, null, 1), 'application/json');
      toast('master.json (v' + next + ') を書き出しました');
    } }]);
  }

  async function fetchStandards(manual) {
    const url = (S.pat.url || 'master.json');
    try {
      const res = await fetch(url + (url.includes('?') ? '&' : '?') + '_=' + Date.now(), { cache: 'no-store' });
      if (!res.ok) throw new Error(res.status);
      const j = await res.json();
      if (!j || !Array.isArray(j.parts) || !Array.isArray(j.sets) || !Number.isFinite(j.version) || !j.parts.every((x) => x.id && x.slot && Array.isArray(x.rows)) || !j.sets.every((x) => x.id && x.name)) throw new Error('形式が違います');
      if (j.version > S.master.version && !manual && isFreshDevice()) {
        // 初めて開いた(まだ何も入力・編集していない)端末は、確認を待たずに、Masterの内容を初期設定にする
        for (const key of ['types', 'finishes', 'notes']) { const items = asStrList(j[key]); if (items) S[key] = [...items]; }
        applyMaster(j, { fresh: true });
        return;
      }
      if (j.version > S.master.version) {
        pendingStd = j;
        if (manual) { render(); toast('新しい Master v' + j.version + ' があります'); }
        else { toast('Master の更新があります(「設定」タブ)'); if (view === 'std') render(); }
      } else if (manual) toast('Master は最新です (v' + S.master.version + ')');
    } catch (e) {
      if (manual) toast('Master を取得できませんでした。オンラインか、更新元URLを確認してください');
    }
  }

  // 皿ボルトの頭の高さ {サイズ: mm} を、正の数だけに整える
  const cleanHeads = (o) => {
    const out = {};
    if (o && typeof o === 'object' && !Array.isArray(o)) for (const [k, v] of Object.entries(o)) { const n = Number(v); if (Number(k) > 0 && Number.isFinite(n) && n > 0) out[k] = n; }
    return out;
  };
  const asStrList = (v) => (Array.isArray(v) ? [...new Set(v.map((x) => String(x).trim()).filter(Boolean))] : null);
  const validPart = (x) => x && x.name && ['sw', 'pw', 'nt'].includes(x.slot) && Array.isArray(x.rows) && x.rows.every((r) => Array.isArray(r) && r.length >= 2);
  const validSet = (x) => x && x.name && x.sw && x.pw && x.nt;

  async function shareSettings(share) {
    const payload = {
      app: 'BolCalQ', kind: 'settings', v: 2, exportedAt: Date.now(), from: S.me,
      types: S.types, finishes: S.finishes, notes: S.notes,
      parts: S.pat.parts.map((p) => cleanItem('parts', p)), sets: S.pat.sets.map((p) => cleanItem('sets', p)),
    };
    const name = fileName('設定', BQ_EXT);
    if (await saveOrShare(name, payload, share) === 'saved') toast('設定ファイルを保存しました');
  }

  async function importSettingsFile(f) {
    if (!f) return;
    let j;
    try { j = await readBq(f); }
    catch (e) { if (Nyar.isOtherApp(e)) Nyar.showOtherApp(e); else toast('取り込めません: BolCalQ のファイルとして読めません'); return; }
    if (isUnitsFile(j)) {
      modal('ユニットのデータです', h('p', {}, '「' + f.name + '」は、設定ではなくユニットのデータです。', h('br'), '「入出力」タブの「取り込み (統合)」から取り込んでください。'), [{ label: '閉じる' }]);
      return;
    }
    const lists = [['types', 'ボルトの種類'], ['finishes', '処理'], ['notes', '備考の候補']]
      .map(([key, label]) => ({ key, label, items: asStrList(j[key]) })).filter((x) => x.items && x.items.length);
    const inc = { parts: Array.isArray(j.parts) ? j.parts.filter(validPart) : [], sets: Array.isArray(j.sets) ? j.sets.filter(validSet) : [] };
    const legacy = Array.isArray(j.patterns) && j.patterns.length > 0 && !inc.parts.length;   // 古い形式 (厚み表パターン)
    if (!lists.length && !inc.parts.length && !inc.sets.length) { toast(legacy ? '古い形式の設定ファイルです。規格パターン(厚み表)は取り込めません' : '取り込める設定が見つかりません'); return; }

    const state = {};
    const listRows = lists.map((l) => {
      state[l.key] = { on: true, mode: 'replace' };
      const mode = h('select', { onchange: (e) => { state[l.key].mode = e.target.value; } },
        h('option', { value: 'replace' }, '置き換え'), h('option', { value: 'merge' }, '足りないものだけ追加'));
      return h('div', { class: 'panel', style: 'padding:10px;margin-bottom:8px' },
        h('label', { class: 'row', style: 'gap:6px' }, h('input', { type: 'checkbox', checked: true, onchange: (e) => { state[l.key].on = e.target.checked; } }), h('b', {}, l.label)),
        h('div', { class: 'muted' }, '配布内容: ' + l.items.join(' / ')),
        h('div', { class: 'muted' }, '現在: ' + (S[l.key].join(' / ') || '(なし)')),
        h('div', { style: 'margin-top:6px' }, mode));
    });
    const stdState = { on: true };
    const tagOf = (kind, p) => {
      const cur = p.id && S.pat[kind].find((x) => x.id === p.id);
      return !cur && nameTaken(kind, p.name) ? '名前が重複 (スキップ)' : !cur ? '新規追加' : (sameItem(kind, cur, p) ? '同一(変更なし)' : '上書き');
    };
    const stdRows = [];
    for (const [kind, label] of KINDS) for (const p of inc[kind]) {
      const tag = tagOf(kind, p);
      stdRows.push(h('div', { class: 'row', style: 'padding:2px 0' }, h('span', {}, label + ': ' + p.name + (p.verified === false ? ' ⚠暫定' : '')), h('span', { class: 'badge ' + (tag === '上書き' ? 'warn' : '') }, tag)));
    }
    const stdBox = stdRows.length ? h('div', { class: 'panel', style: 'padding:10px;margin-bottom:8px' },
      h('label', { class: 'row', style: 'gap:6px' }, h('input', { type: 'checkbox', checked: true, onchange: (e) => { stdState.on = e.target.checked; } }), h('b', {}, '規格 (部品・規格セット)')),
      h('div', { class: 'muted' }, '同じIDのものは上書き、なければ追加します。使用中のオーダーの規格は変わりますが、計算済みの長さは変わりません。'),
      stdRows) : null;

    modal('設定を取り込み', h('div', {}, h('p', { class: 'muted', style: 'margin-top:0' }, f.name + (j.from ? ' ・ 作成: ' + j.from : '')), legacy ? h('p', { class: 'hint' }, '古い形式の規格パターン(厚み表)は取り込めません。リストだけ取り込みます。') : null, listRows, stdBox),
      [{ label: 'キャンセル' }, { label: '取り込む', cls: 'primary', fn: () => {
        const done = [];
        for (const l of lists) {
          if (!state[l.key].on) continue;
          if (state[l.key].mode === 'replace') S[l.key] = [...l.items];
          else S[l.key].push(...l.items.filter((x) => !S[l.key].includes(x)));
          done.push(l.label);
        }
        if (stdState.on && stdRows.length) {
          let n = 0, skipped = 0;
          for (const [kind] of KINDS) for (const p of inc[kind]) {
            const cur = p.id && S.pat[kind].find((x) => x.id === p.id);
            if (!cur && nameTaken(kind, p.name)) { skipped++; continue; }
            if (cur) {
              if (sameItem(kind, cur, p)) continue;
              Object.assign(cur, cleanItem(kind, p), { id: cur.id }); markEdited(cur); n++;
            } else { S.pat[kind].push({ ...cleanItem(kind, p), id: p.id || 'user:' + uid(), builtin: false, edited: true }); n++; }
          }
          // 規格セットが使う部品が無いものは使えないので、既定を埋める
          for (const st of S.pat.sets) for (const [slot] of SLOTS) if (!partById(st[slot])) st[slot] = (partsOfSlot(slot)[0] || {}).id;
          done.push('規格 ' + n + '件' + (skipped ? ' (名前重複 ' + skipped + ' 件はスキップ)' : ''));
        }
        if (S.types.length === 0) S.types = ['CAP'];
        S.calc.parts = {};
        save(); render(); toast(done.length ? '取り込みました: ' + done.join(' / ') : '変更はありません');
      } }]);
  }

  // ---------- 起動 ----------
  // 保存データの読み込み直後に、足りない項目を補う (起動時と、他のタブの保存を取り込んだとき)
  function normalizeState() {
    ensureMaster(); ensurePat();
    if (!Array.isArray(S.orders)) S.orders = [];
    if (!(S.autoStep > 0)) S.autoStep = 5;
    // 皿ボルトの頭の高さは、規格セットが持つ (以前の設定タブの表は、頭の高さが空の規格セットに移す)
    if (S.cskHead) { const old = cleanHeads(S.cskHead); if (Object.keys(old).length) for (const st of S.pat.sets) if (!Object.keys(cleanHeads(st.head)).length) { st.head = { ...old }; markEdited(st); } delete S.cskHead; }
    // テンキー: both=PCもスマホも / pc=PCだけ / off=出さない (旧: true/false からの移行)
    if (S.numpad === false) S.numpad = 'off'; else if (!['both', 'pc', 'off'].includes(S.numpad)) S.numpad = 'both';
    if (!Array.isArray(S.types) || !S.types.length) S.types = [...S.master.types];
    if (!Array.isArray(S.finishes)) S.finishes = [...S.master.finishes];
    if (!Array.isArray(S.notes)) S.notes = [...S.master.notes];
    learnLists();
    if (!S.orderId) S.orderId = uid();
    if (!curUnit()) S.sel = S.units.length ? S.units[0].id : null;
  }
  normalizeState();
  // 保存データを消されにくくする（ブラウザに「大事なデータ」と伝える。断られても動きは同じ）
  try { if (navigator.storage && navigator.storage.persisted) navigator.storage.persisted().then((p) => { if (!p && navigator.storage.persist) navigator.storage.persist().catch(() => {}); }).catch(() => {}); } catch (e) { /* 対応していない端末 */ }
  if (!hasOrder()) view = homeView();

  // 同じアプリを別のタブでも開いているとき: 向こうで保存されたら、最新の内容を読み込む (後から保存した側が、もう一方の変更を消さないように)
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY || e.newValue == null) return;
    try {
      S = load(); normalizeState();
      rowSel.clear(); sel.clear(); mobileDetail = false;
      if (!hasOrder()) view = homeView(); else if (view === 'new' || view === 'quick') view = 'units';
      render();
      toast('別のタブでデータが更新されたので、最新の内容を読み込みました');
    } catch (err) { /* 読めなければ、そのまま */ }
  });
  document.getElementById('orderBadge').addEventListener('click', openOrders);
  if (window.Numpad) window.Numpad.init({ mode: () => S.numpad });
  // 開発者モードは自分のPC (localhost) で開いた時だけ。公開サイトには開発者モードのファイル自体を置かない (scripts/build.js)
  if (/[?&]debug=1\b/.test(location.search) && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) {
    window.__bol = { get S() { return S; }, save, render, uid, h, E, toast, startOrder, deleteOrder, activeSet, go: (v) => { view = v; render(); } };
    const load = (src, next) => { const el = document.createElement('script'); el.src = src; el.onload = next; document.head.append(el); };
    load('debug-data.js', () => load('debug.js'));
  }
  render();
  if (navigator.onLine) fetchStandards(false);
// 新しいバージョンのお知らせ：待機中の新しい版を見つけたら、画面の下に「更新」「あとで」を出す。
// 「更新」を押したときだけ切り替えて読み直す（作業中に勝手に読み直さない）。
function setupUpdateNotice(){
  if(!('serviceWorker' in navigator)||!/^https?:/.test(location.protocol))return;
  let reloading=false,snooze=0;const hadCtl=!!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange',()=>{if(hadCtl&&!reloading){reloading=true;location.reload()}});
  const show=(w)=>{
    if(!w||!navigator.serviceWorker.controller||document.getElementById('updNotice')||Date.now()<snooze)return;
    const bar=document.createElement('div');bar.id='updNotice';bar.setAttribute('role','status');
    bar.style.cssText='position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:99999;max-width:calc(100% - 24px);display:flex;gap:10px;align-items:center;flex-wrap:wrap;justify-content:center;background:#1c2330;color:#fff;border:1px solid rgba(255,255,255,.25);border-radius:14px;padding:10px 14px;font:14px/1.4 system-ui,"Yu Gothic UI",sans-serif;box-shadow:0 8px 28px rgba(0,0,0,.35)';
    const msg=document.createElement('span');msg.textContent='新しいバージョンがあります';
    const mk=(t,main,fn)=>{const b=document.createElement('button');b.type='button';b.textContent=t;b.style.cssText='font:inherit;border:1px solid '+(main?'#4c8dff':'rgba(255,255,255,.35)')+';background:'+(main?'#4c8dff':'transparent')+';color:'+(main?'#06101f':'#fff')+';border-radius:8px;padding:5px 12px;cursor:pointer';b.onclick=fn;return b};
    bar.append(msg,
      mk('更新',true,()=>{msg.textContent='更新しています…';w.postMessage('SKIP_WAITING')}),
      mk('あとで',false,()=>{snooze=Date.now()+30*60*1000;bar.remove()}));
    document.body.append(bar);
  };
  navigator.serviceWorker.register('sw.js').then((reg)=>{
    if(reg.waiting)show(reg.waiting);
    reg.addEventListener('updatefound',()=>{const w=reg.installing;if(w)w.addEventListener('statechange',()=>{if(w.state==='installed')show(w)})});
    // 開きっぱなしでも気づけるよう、画面に戻ったとき・1時間ごとに新しい版を確認する
    const chk=()=>reg.update().then(()=>{if(reg.waiting)show(reg.waiting)}).catch(()=>{});
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)chk()});
    setInterval(chk,60*60*1000);
  }).catch(()=>{});
}
  setupUpdateNotice();

  // インストールしたアプリで .bqnyar をダブルクリックしたとき: ユニットのデータは「取り込み (統合)」、設定は設定の取り込みへ
  if ('launchQueue' in window) launchQueue.setConsumer(async (p) => {
    const files = await Promise.all((p.files || []).map((fh) => fh.getFile()));
    const units = [], settingsFiles = [];
    for (const f of files) {
      let j = null;
      try { j = await readBq(f); } catch (e) { /* 読めない・ほかのアプリのファイルの案内は doImport が出す */ }
      (isSettingsFile(j) ? settingsFiles : units).push(f);
    }
    if (units.length) await doImport(units);
    else if (settingsFiles.length) await importSettingsFile(settingsFiles[0]);
  });
})();
