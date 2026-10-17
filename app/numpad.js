/* 画面上のテンキー。
 * PC(マウス): 数値欄をクリックすると近くにフローティングで出る。ボタン入力と、キーボードの直接入力を併用できる。
 * スマホ/タブレット(タッチ端末): 画面の下に固定で出る。OSのキーボードは出さない (iPhoneの数字キーボードに「-」が無いため)。
 * 設定: 'both' = PCもスマホも / 'pc' = PCだけ / 'off' = 出さない */
(function (root) {
  'use strict';

  let opts = { mode: () => 'both' };
  let pad = null, titleEl = null;
  let target = null;   // いま入力中の欄
  let fresh = true;    // true: 欄の値が選択された状態 (最初のキーで置き換える)
  let dirty = false;   // ボタンで値を変えたが、まだ change を通知していない
  let moved = false;   // ユーザーがドラッグで動かした (その間は位置を固定)

  const fine = () => !!(window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches);
  const docked = () => !fine();   // タッチ端末は画面下に固定
  const active = () => { const m = opts.mode(); return m === 'both' || (m === 'pc' && fine()); };
  // OSのキーボードを出さない条件: タッチ端末で、このテンキーを使う設定のとき
  const noOsKeyboard = () => docked() && opts.mode() === 'both';
  const applyInputMode = (el) => { el.inputMode = noOsKeyboard() ? 'none' : 'decimal'; };
  const isNum = (el) => !!(el && el.tagName === 'INPUT' && el.dataset && el.dataset.num === '1');

  /** 全角や記号の混入を整える: 数字・小数点1つ・先頭のマイナスだけ残す */
  function sanitize(v) {
    let s = String(v)
      .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
      .replace(/[．。]/g, '.').replace(/[−－ー]/g, '-')
      .replace(/[^\d.\-]/g, '');
    const neg = s.startsWith('-');
    s = s.replace(/-/g, '');
    const i = s.indexOf('.');
    if (i >= 0) s = s.slice(0, i + 1) + s.slice(i + 1).replace(/\./g, '');
    return (neg ? '-' : '') + s;
  }

  /** type=number の欄を、テキスト入力 (数字キーボード指定) に切り替える */
  function enhance(node) {
    if (!node || node.nodeType !== 1) return;
    const list = [node, ...node.querySelectorAll('input[type=number]')];
    for (const el of list) {
      if (el.tagName === 'INPUT' && el.type === 'number') {
        el.type = 'text'; el.dataset.num = '1'; el.autocomplete = 'off'; applyInputMode(el);
      }
    }
  }

  const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  function build() {
    pad = mk('div', 'numpad'); pad.hidden = true;
    pad.setAttribute('role', 'dialog'); pad.setAttribute('aria-label', 'テンキー');

    const hd = mk('div', 'hd');
    titleEl = mk('span', 'ttl', 'テンキー');
    const x = mk('button', 'x', '✕'); x.type = 'button'; x.setAttribute('aria-label', '閉じる');
    x.addEventListener('click', () => close());
    hd.append(titleEl, x);
    pad.append(hd);

    const keys = [['7'], ['8'], ['9'], ['⌫', 'bs'], ['4'], ['5'], ['6'], ['C', 'clr'], ['1'], ['2'], ['3'], ['±', 'neg'], ['0'], ['.'], ['次へ', 'next']];
    const grid = mk('div', 'keys');
    for (const [label, k] of keys) {
      const b = mk('button', k === 'next' ? 'next' : '', label); b.type = 'button';
      b.dataset.k = k || label;
      grid.append(b);
    }
    pad.append(grid);
    grid.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) press(b.dataset.k); });

    // ボタンを押しても、入力欄からフォーカスを奪わない (直接入力を続けられる)
    pad.addEventListener('mousedown', (e) => e.preventDefault());

    // ヘッダをドラッグして動かす
    hd.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button') || pad.classList.contains('dock')) return;
      e.preventDefault();
      const r = pad.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
      const move = (ev) => {
        moved = true;
        pad.style.left = Math.max(0, Math.min(window.innerWidth - pad.offsetWidth, ev.clientX - dx)) + 'px';
        pad.style.top = Math.max(0, Math.min(window.innerHeight - 40, ev.clientY - dy)) + 'px';
      };
      const up = () => { document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); };
      document.addEventListener('pointermove', move); document.addEventListener('pointerup', up);
    });
    document.body.append(pad);
  }

  function labelOf(input) {
    // 表のセルは、列の見出しをタイトルにする
    const td = input.closest('td');
    if (td && td.closest('table')) {
      const th = td.closest('table').querySelectorAll('thead th')[td.cellIndex];
      const label = th && th.textContent.replace(/[▲▼↕]/g, '').trim();
      if (label) return label;
    }
    const f = input.closest('.field');
    const l = f && f.querySelector('label');
    return (l && l.textContent) || input.getAttribute('aria-label') || '数値';
  }

  // タッチ端末: 画面下に固定。入力欄がテンキーに隠れないようにスクロールする
  function layoutDock() {
    pad.style.left = ''; pad.style.top = '';
    const h = pad.offsetHeight;
    document.body.style.paddingBottom = h + 'px';
    const r = target.getBoundingClientRect(), limit = window.innerHeight - h - 12;
    if (r.bottom > limit) window.scrollBy(0, r.bottom - limit);
    else if (r.top < 70) window.scrollBy(0, r.top - 90);
  }

  function position() {
    if (!pad || !target) return;
    if (pad.classList.contains('dock')) { layoutDock(); return; }
    const r = target.getBoundingClientRect(), w = pad.offsetWidth, h = pad.offsetHeight, m = 8;
    let left = Math.max(m, Math.min(r.left, window.innerWidth - w - m));
    let top = r.bottom + 6;
    if (top + h > window.innerHeight - m) top = r.top - h - 6;   // 下に入らなければ上に出す
    if (top < m) top = m;
    pad.style.left = left + 'px'; pad.style.top = top + 'px';
  }

  function show() {
    if (!pad) build();
    titleEl.textContent = labelOf(target);
    pad.classList.toggle('dock', docked());
    pad.hidden = false;
    if (pad.classList.contains('dock') || !moved) position();
  }

  function commit() {
    if (dirty && target) { dirty = false; target.dispatchEvent(new Event('change', { bubbles: true })); }
  }

  function close() {
    commit();
    if (pad) pad.hidden = true;
    document.body.style.paddingBottom = '';
    target = null; moved = false;
  }

  function press(k) {
    if (!target) return;
    const cur = target.value, base = fresh ? '' : cur;
    let s = cur;
    if (/^\d$/.test(k)) {
      s = base + k;
      s = s.replace(/^(-?)0+(\d)/, '$1$2');      // 先頭の余分な0を消す
    } else if (k === '.') {
      s = (base === '' || base === '-') ? base + '0.' : (base.includes('.') ? base : base + '.');
    } else if (k === 'neg') {
      s = cur.startsWith('-') ? cur.slice(1) : '-' + cur;
    } else if (k === 'bs') {
      s = fresh ? '' : cur.slice(0, -1);
    } else if (k === 'clr') {
      s = '';
    } else if (k === 'next') {
      focusNext(); return;
    }
    if (document.activeElement !== target) target.focus({ preventScroll: true });
    target.value = s; fresh = false; dirty = true;
    target.dispatchEvent(new Event('input', { bubbles: true }));
    try { target.setSelectionRange(s.length, s.length); } catch (e) { /* 無視 */ }
  }

  const navTargets = () => [...document.querySelectorAll('input[data-num]')].filter((el) => el.offsetParent !== null && !el.disabled && !el.readOnly);

  /** 矢印キーの移動先。表のセルの ↑↓ は同じ列の上下の行。それ以外は、画面の並び順の前後 */
  function neighbor(t, key) {
    const all = navTargets(), i = all.indexOf(t);
    if (i < 0) return null;
    const td = t.closest('td');
    if (td && (key === 'ArrowUp' || key === 'ArrowDown')) {
      const tr = td.parentElement;
      const sib = key === 'ArrowUp' ? tr.previousElementSibling : tr.nextElementSibling;
      const cell = sib && sib.cells && sib.cells[td.cellIndex];
      return (cell && cell.querySelector('input[data-num]')) || null;   // 端では動かさない
    }
    return (key === 'ArrowUp' || key === 'ArrowLeft') ? (all[i - 1] || null) : (all[i + 1] || null);
  }

  function moveTo(t, key) {
    const nx = neighbor(t, key);
    if (!nx) return;
    nx.focus();
    try { nx.select(); } catch (e) { /* 無視 */ }   // テンキーを使わない設定でも、値を選択状態にする
  }

  // PCのキーボード操作: Enter = 確定 / 矢印 = 欄の移動
  function onKey(e) {
    const t = e.target;
    if (!isNum(t) || e.isComposing || !fine()) return;
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      const wasDirty = dirty && target === t;
      if (target === t) close();                                  // ボタン入力の分は close() が確定する
      if (!wasDirty) t.dispatchEvent(new Event('change', { bubbles: true }));
      try { t.select(); } catch (err) { /* 無視 */ }
      fresh = true;
      return;
    }
    if (e.shiftKey) return;
    const len = t.value.length, a = t.selectionStart, b = t.selectionEnd, whole = a === 0 && b === len;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); moveTo(t, e.key); return; }
    if (e.key === 'ArrowLeft' && (whole || (a === 0 && b === 0))) { e.preventDefault(); moveTo(t, e.key); return; }
    if (e.key === 'ArrowRight' && (whole || (a === len && b === len))) { e.preventDefault(); moveTo(t, e.key); return; }
  }

  function focusNext() {
    const all = navTargets();
    const i = all.indexOf(target);
    commit();
    const nx = i >= 0 ? all[i + 1] : null;
    if (nx) nx.focus(); else close();
  }

  function init(o) {
    opts = Object.assign(opts, o || {});
    enhance(document.body);
    new MutationObserver((muts) => {
      for (const m of muts) m.addedNodes.forEach(enhance);
      if (target && !document.body.contains(target)) close();   // 画面が描き直されたら閉じる
    }).observe(document.body, { childList: true, subtree: true });

    // 入力の整形 (直接入力・貼り付け)。アプリ側の input 処理より先に実行する
    document.addEventListener('input', (e) => {
      if (!isNum(e.target)) return;
      const v = sanitize(e.target.value);
      if (v !== e.target.value) e.target.value = v;
      if (e.isTrusted) fresh = false;   // 直接タイプしたら、以降は追記扱い
    }, true);

    const openFor = (t) => {
      if (!active()) return;
      if (t === target && pad && !pad.hidden) return;   // 同じ欄に戻っただけなら、そのまま (入力中の状態を保つ)
      target = t; fresh = true; dirty = false;
      try { t.select(); } catch (err) { /* 無視 */ }
      show();
    };
    document.addEventListener('focusin', (e) => {
      const t = e.target;
      if (isNum(t)) openFor(t);
      else if (pad && !pad.hidden && !pad.contains(t)) close();
    });
    // 閉じた後に、フォーカス済みの同じ欄をもう一度クリックしたときも開く
    document.addEventListener('click', (e) => {
      const t = e.target;
      if (isNum(t) && (!pad || pad.hidden || target !== t)) openFor(t);
    });
    document.addEventListener('focusout', (e) => { if (isNum(e.target) && e.target === target) commit(); });
    document.addEventListener('mousedown', (e) => {
      if (pad && !pad.hidden && !pad.contains(e.target) && !isNum(e.target)) close();
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && pad && !pad.hidden) close(); });
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', () => { if (pad && !pad.hidden && target && !moved && !pad.classList.contains('dock')) position(); }, true);
    window.addEventListener('resize', () => { if (pad && !pad.hidden && target && (!moved || pad.classList.contains('dock'))) { pad.classList.toggle('dock', docked()); position(); } });
  }

  /** 設定が変わったとき: 入力欄のキーボード指定を更新し、使わない設定なら閉じる */
  function refresh() {
    document.querySelectorAll('input[data-num]').forEach(applyInputMode);
    if (!active()) close();
  }

  root.Numpad = { init, refresh, sanitize };
})(typeof self !== 'undefined' ? self : this);
