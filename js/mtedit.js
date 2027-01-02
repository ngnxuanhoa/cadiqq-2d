/* CADIQQ 2D - Soạn chữ nhiều dòng (MTEXT) có định dạng từng đoạn.
   Chuỗi định dạng của AutoCAD ↔ mô hình [{ p: thuộc tính đoạn, cb: sang cột mới, st, ch: [{ c, st } | { a, b, k, st } | { f: trường, o?: lựa chọn vừa chèn, st }] }] ↔ ô soạn trên màn hình (contenteditable).
   Mã không có nút bấm (cột dừng, thụt dòng, giãn chữ, hệ số rộng, độ nghiêng…) vẫn đi theo chữ khi ghi lại. */
(function (CAD) {
  'use strict';
  const { G, E } = CAD;
  const P0 = { x: false, i: 0, l: 0, r: 0, t: [], q: null, sp: null }, num = (x) => String(+(+x).toPrecision(10));
  const keyOf = (s) => [s.h, s.col, s.u, s.o, s.k, s.wf, s.ob, s.tr, s.al, s.raw || '', s.b, s.i].join('\x01');
  const isShx = (s) => /\.shx/i.test(s.raw || '');
  const styleOf = (e, doc) => (((doc && doc.syms && doc.syms.ts) || []).find((x) => String(x.n).toUpperCase() === String(e.style || 'STANDARD').toUpperCase())) || {};
  /** Định dạng gốc của đối tượng: theo kiểu chữ và cỡ chữ */
  const baseOf = (e, doc) => { const S = styleOf(e, doc); return { h: e.h, wf: S.wf > 0 ? S.wf : 1, ob: +S.ob || 0, shx: null }; };
  const state0 = (b) => ({ h: b.h, col: null, u: false, o: false, k: false, wf: b.wf, ob: b.ob, tr: 1, al: 0, raw: null, b: false, i: false });

  /* ---------- Chuỗi ↔ mô hình ---------- */
  function fromS(s, base) {
    return CAD.MText.parse(s, base).P.map((P) => ({ p: P.p, cb: !!P.cb, st: P.st, ch: P.it.flatMap((t) => (t.tab ? [{ c: '\t', st: t.st }] : t.k !== undefined ? [{ a: t.a, b: t.b, k: t.k, st: t.st }] : [...t.s].map((c) => ({ c, st: t.st })))) }));
  }
  const fromPlain = (text, st) => String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n').map((l) => ({ p: P0, cb: false, st, ch: [...l].map((c) => ({ c, st })) }));
  const escC = (c) => (c === '\\' || c === '{' || c === '}' ? '\\' + c : c === '\u00A0' ? '\\~' : c === '^' ? '^ ' : c === '\t' ? '^I' : c < ' ' ? ' ' : c);
  /** Mã đổi từ định dạng gốc sang st */
  function codes(st, z, font0) {
    let s = ''; if (st.wf !== z.wf) s += `\\W${num(st.wf)};`;
    if (isShx(st)) s += `\\F${st.raw};`; else if (st.raw || st.b || st.i) { const p = String(st.raw || font0 || 'Arial').split('|'), f = (c, d) => { const x = p.slice(1).find((q) => q[0] === c); return x || d; }; s += `\\f${p[0]}|b${st.b ? 1 : 0}|i${st.i ? 1 : 0}|${f('c', 'c0')}|${f('p', 'p34')};`; }
    if (st.h !== z.h) s += `\\H${num(st.h)};`; if (st.ob !== z.ob) s += `\\Q${num(st.ob)};`; if (st.tr !== 1) s += `\\T${num(st.tr)};`; if (st.al) s += `\\A${st.al};`;
    if (st.col != null) { const c = st.col; if (typeof c === 'string' && c[0] === '#') { const v = parseInt(c.slice(1), 16); s += `\\c${((v & 255) << 16) | (v & 0xff00) | (v >> 16)};`; } else s += `\\C${c === 'BYLAYER' ? 256 : c === 'BYBLOCK' ? 0 : c};`; }
    return s + (st.u ? '\\L' : '') + (st.o ? '\\O' : '') + (st.k ? '\\K' : '');
  }
  const fldS = (f, F, raw) => (F ? `%<\\_FldIdx ${F.push(f) - 1}>%` : CAD.Field.show(f, raw));
  const paraS = (p) => `\\p${p.x ? 'x' : ''}i${num(p.i)},l${num(p.l)},r${num(p.r)},${p.q ? 'q' + p.q : 'q*'},${p.t.length ? 't' + p.t.map((t) => (t.k === 'l' ? '' : t.k) + num(t.x)).join(',') : 'tz'},${p.sp ? 's' + p.sp.k + num(p.sp.v) : 's*'};`;
  /** F: danh sách nhận các trường; có F thì chỗ của trường ghi thành %<\_FldIdx i>%, không có thì ghi chữ của trường */
  function toS(M, base, font0, F) {
    const z = state0(base), kz = keyOf(z); let out = '', pp = JSON.stringify(P0);
    M.forEach((P, i) => {
      if (i) out += P.cb ? '\\N' : '\\P'; const k = JSON.stringify(P.p); if (k !== pp) { out += paraS(P.p); pp = k; }
      for (let a = 0; a < P.ch.length;) {
        const st = P.ch[a].st, ks = keyOf(st); let b = a, s = '';
        for (; b < P.ch.length && (P.ch[b].st === st || keyOf(P.ch[b].st) === ks); b++) { const q = P.ch[b], e1 = (v) => v.replace(/[\\;{}/#^]/g, '\\$&'); s += q.f ? fldS(q.f, F) : q.c !== undefined ? escC(q.c) : `\\S${e1(q.a)}${q.k ? q.k + e1(q.b) : ''};`; }
        const c = ks === kz ? '' : codes(st, z, font0); out += c ? `{${c}${s}}` : s; a = b;
      }
    });
    return out;
  }
  /** Chia chữ nhiều cột thành từng cột như AutoCAD trước 2018 lưu: [{ s: chuỗi, dx: điểm đặt của cột, tính theo hướng chữ }]; nối các chuỗi lại thì được chữ ban đầu. null: không chia được */
  function split(e, doc) {
    const R = CAD.MText.of(e, doc); if (!R || !R.brk) return null; const c = e.mt.col, ha = e.ha || 0, sh = ha === 1 ? c.w / 2 : ha === 2 ? c.w : 0, M = read(e, doc), b = baseOf(e, doc), d0 = JSON.stringify(P0), B = R.brk.filter((q, i) => q.at || !i), out = []; let last = d0;
    for (let i = 0; i < B.length; i++) {
      const [p, o] = B[i].at || [0, 0], n = B[i + 1], [p2, o2] = n ? n.at : [M.length, 0], L = M.slice(p, o2 ? p2 + 1 : p2).map((P) => Object.assign({}, P)); if (!L.length) return null;
      if (o2) L[L.length - 1].ch = L[L.length - 1].ch.slice(0, o2); if (o) { L[0].ch = L[0].ch.slice(o); if (L[0].p.i) L[0].p = Object.assign({}, L[0].p, { i: 0 }); } // dòng nối tiếp của đoạn: không thụt đầu dòng
      const own = JSON.stringify(L[0].p) === d0 && last !== d0 ? paraS(P0) : ''; last = JSON.stringify(L[L.length - 1].p); out.push({ s: own + toS(L, b, 'Arial') + (n && !o2 ? (M[p2].cb ? '\\N' : '\\P') : ''), dx: B[i].x + sh });
    }
    return out;
  }
  const isPlain = (M, base) => { const kz = keyOf(state0(base)), p0 = JSON.stringify(P0); return M.every((P) => !P.cb && JSON.stringify(P.p) === p0 && P.ch.every((q) => q.c !== undefined && q.c !== '\t' && q.c !== '\u00A0' && keyOf(q.st) === kz)); };
  /** Chữ mang trường → mô hình, mỗi trường là một mẩu liền. null: không có trường hoặc chữ đã khác trường */
  const PU = 0x100000, hole = (f) => CAD.Field.code(f).replace(/%<\\_FldIdx (\d+)>%/g, (m, i) => (f.k && f.k[+i] ? String.fromCodePoint(PU + +i) : m));
  function readFld(e, doc) {
    const F = CAD.Field, q = e.fld; if (!F || !q || q.t !== CAD.Tbl.textOf(e)) return null; const K = F.kind(q.f) === '_text' ? q.f.k || [] : [q.f]; if (!K.length || K.length > 60000) return null; const s = F.kind(q.f) === '_text' ? hole(q.f) : String.fromCodePoint(PU);
    const back = (M) => M.some((P) => P.ch.some((c) => c.k !== undefined && /[\u{100000}-\u{10FFFF}]/u.test(c.a + c.b))) ? null : M.map((P) => Object.assign({}, P, { ch: P.ch.map((c) => { const i = c.c === undefined ? -1 : c.c.codePointAt(0) - PU; return i >= 0 && i < K.length ? { f: K[i], st: c.st } : c; }) }));
    if (!e.mt) { if (F.show(q.f, true) !== e.text) return null; return back(fromPlain(s, plainSt(e, baseOf(e, doc)))); }
    if (CAD.DXF.mtextPlain(F.show(q.f)) !== e.text || !CAD.Native) return null; const N = CAD.Native.mtext(Object.assign({}, e, { text: CAD.DXF.mtextPlain(s), mt: Object.assign({}, e.mt, { s }) }), doc); return N ? back(fromS(N.s, baseOf(e, doc))) : null;
  }
  const plainSt = (e, b) => { const st = state0(b); if (e.wf > 0) st.wf = e.wf; if (e.ob != null) st.ob = +e.ob || 0; return st; };
  /** Mô hình của một đối tượng chữ (TEXT hoặc MTEXT). fld: trường tự động là một mẩu (ô soạn), không thì là chữ thường */
  function read(e, doc, fld) {
    const Q = fld && readFld(e, doc); if (Q) return Q;
    const b = baseOf(e, doc), N = e.mt && CAD.Native ? CAD.Native.mtext(e, doc) : null; if (N) return fromS(N.s, b);
    return fromPlain(e.text, plainSt(e, b));
  }
  /* ---------- Sửa mô hình ---------- */
  const size = (M) => M.reduce((n, P) => n + P.ch.length + 1, -1);
  const locate = (M, at) => { let n = at; for (let i = 0; i < M.length; i++) { if (n <= M[i].ch.length) return [i, n]; n -= M[i].ch.length + 1; } const l = M.length - 1; return [l, M[l].ch.length]; };
  const each = (M, a, b, fn) => { let n = 0; return M.map((P) => { const s = n; n += P.ch.length + 1; if (s > b || s + P.ch.length < a) return P; const hit = (i) => s + i >= a && s + i < b; return fn(P, hit); }); };
  /** Đổi định dạng các ký tự trong [a, b): o = { b, i, u, o, k, h, col, raw, … } */
  function format(M, a, b, o) {
    const m = new Map(), up = (st) => { const k = keyOf(st); let v = m.get(k); if (!v) { v = Object.assign({}, st, o); if (o.raw !== undefined && isShx(v)) v.b = v.i = false; m.set(k, v); } return v; };
    return each(M, a, b, (P, hit) => Object.assign({}, P, { st: hit(0) || !P.ch.length ? up(P.st) : P.st, ch: P.ch.map((q, i) => (hit(i) ? Object.assign({}, q, { st: up(q.st) }) : q)) }));
  }
  /** Đổi thuộc tính các đoạn chạm [a, b] */
  const para = (M, a, b, o) => each(M, a, b, (P) => Object.assign({}, P, { p: Object.assign({}, P.p, o) }));
  /** Định dạng tại vị trí at (ký tự đứng trước; đầu đoạn thì ký tự đứng sau) */
  const stateAt = (M, at) => { const [i, n] = locate(M, at), P = M[i], q = P.ch[n > 0 ? n - 1 : 0]; return q ? q.st : P.st; };
  /** Thay [a, b) bằng các ký tự */
  function splice(M, a, b, ch) {
    const [i, n] = locate(M, a), [j, m] = locate(M, b), P = M[i]; return [...M.slice(0, i), Object.assign({}, P, { ch: [...P.ch.slice(0, n), ...ch, ...M[j].ch.slice(m)] }), ...M.slice(j + 1)];
  }
  /** Chữ đang chọn (một dòng) → phân số a/b, a#b, a^b; phân số → chữ */
  function stack(M, a, b) {
    const [i, n] = locate(M, a), [j, m] = locate(M, b); if (i !== j || n === m) return null; const L = M[i].ch.slice(n, m); if (L.length === 1 && L[0].k !== undefined) { const q = L[0]; return splice(M, a, b, [...(q.a + q.k + q.b)].map((c) => ({ c, st: q.st }))); }
    if (L.some((q) => q.c === undefined)) return null; const r = /^([^/#^]*)([/#^])([^/#^]*)$/.exec(L.map((q) => q.c).join('')); return r && (r[1] || r[3]) ? splice(M, a, b, [{ a: r[1].trim(), k: r[2], b: r[3].trim(), st: L[0].st }]) : null;
  }
  /** Ngắt cột tại vị trí at */
  function colBreak(M, at) { const [i, n] = locate(M, at), P = M[i]; return [...M.slice(0, i), Object.assign({}, P, { ch: P.ch.slice(0, n) }), Object.assign({}, P, { cb: true, st: stateAt(M, at), ch: P.ch.slice(n) }), ...M.slice(i + 1)]; }

  /** Ghi mô hình vào đối tượng chữ. o: { w: bề rộng khung, ha, va, bg, col } (thiếu: giữ như cũ; bg / col = null: bỏ). Không có định dạng và không có khung: vẫn là chữ thường */
  function put(doc, e, M, o = {}) {
    if (M.some((P) => P.ch.some((q) => q.o))) M = M.map((P) => Object.assign({}, P, { ch: P.ch.map((q) => (q.o ? { f: CAD.Field.one(doc, q.o), st: q.st } : q)) })); // trường vừa chèn: dựng trên bản vẽ thật (khoá tới đối tượng)
    const fl = M.some((P) => P.ch.some((q) => q.f)); delete e.fld; const keep = (code, F) => { if (F.length) { const f = CAD.Field.join(code, F, !!e.mt); e.fld = { t: CAD.Tbl.textOf(e), f }; } return e; };
    const b = baseOf(e, doc), S = styleOf(e, doc), f0 = S.f && !/\.shx$/i.test(S.f) ? ((CAD.Fonts.famOf(S) || {}).n || String(S.f).replace(/\.\w+$/, '')) : 'Arial', s = toS(M, b, /^(arial|txt)?$/i.test(f0) ? 'Arial' : f0), text = CAD.DXF.mtextPlain(s), w = o.w !== undefined ? Math.max(0, +o.w || 0) : (e.mt && e.mt.w) || 0;
    if (!e.mt && !(w > 0) && !o.bg && !o.col && !o.force && !(fl && M.length > 1)) { const k0 = keyOf(state0({ h: e.h, wf: e.wf > 0 ? e.wf : 1, ob: e.ob != null ? +e.ob || 0 : b.ob })); if (M.every((P) => !P.cb && !P.p.q && !P.p.i && !P.p.l && !P.p.r && !P.p.sp && P.ch.every((q) => (q.f || q.c !== undefined) && q.c !== '\t' && keyOf(q.st) === k0))) { const F = [], raw = (F) => M.map((P) => P.ch.map((q) => (q.f ? fldS(q.f, F, true) : q.c)).join('')).join('\n'); e.text = raw(); if (o.ha !== undefined) e.ha = o.ha; if (o.va !== undefined && o.va !== (e.va || 0)) e.va = o.va; return keep(raw(F), F); } }
    if (!e.mt || !(e.va >= 1)) { const L = E.textLayout(e); e.p = G.add(e.p, G.rot({ x: 0, y: L.top }, { x: 0, y: 0 }, e.rot || 0)); e.va = 3; e.ha = e.ha === 4 ? 1 : (e.ha || 0) % 3; } // TEXT thành MTEXT: giữ chỗ đỉnh chữ
    const m = Object.assign({}, e.mt || {}, { s, h: e.h, w }); if (o.bg !== undefined) { if (o.bg) m.bg = o.bg; else delete m.bg; }
    if (o.col !== undefined) { if (o.col) { m.col = o.col; delete m.rh; } else delete m.col; }
    e.mt = m; e.text = text; if (o.ha !== undefined) e.ha = o.ha; if (o.va >= 1) e.va = o.va;
    const lead = /^\{?\\W([\d.]+)x?;/i.exec(s), wf = lead && +lead[1] > 0 ? +lead[1] : b.wf; if (Math.abs(wf - 1) > 1e-9) e.wf = wf; else delete e.wf; if (b.ob) e.ob = b.ob; else delete e.ob;
    if (m.col && o.col) { if (m.col.t === 2 && m.col.a) { const R = CAD.MText.of(e, doc); if (R) m.col.n = R.cols; } m.w = m.col.n * m.col.w + (m.col.n - 1) * m.col.g; e.mt = Object.assign({}, m); } // bề rộng khung = cả các cột
    const F = []; return fl ? keep(toS(M, b, /^(arial|txt)?$/i.test(f0) ? 'Arial' : f0, F), F) : e;
  }

  /* ---------- Ô soạn trên màn hình ---------- */
  const PX = 18;
  class Editor {
    constructor(el, M, h, colorOf, onSel) {
      this.el = el; this.h = h; this.colorOf = colorOf; this.onSel = onSel || (() => {}); this.S = []; this.F = []; this.P = []; this.a = this.b = 0; this.pend = null; this.hist = [{ M, a: 0, b: 0 }]; this.hi = 0;
      el.contentEditable = 'true'; el.spellcheck = false; el.classList.add('mtEd'); this.render(M);
      this._sel = () => { const s = document.getSelection(); if (!s.rangeCount || !el.contains(s.anchorNode)) return; const r = s.getRangeAt(0), a = this.off(r.startContainer, r.startOffset), b = this.off(r.endContainer, r.endOffset); if (a !== this.a || b !== this.b) this.pend = null; this.a = a; this.b = b; this.onSel(); };
      document.addEventListener('selectionchange', this._sel);
      el.addEventListener('beforeinput', (ev) => {
        if (ev.inputType === 'historyUndo' || ev.inputType === 'historyRedo') { ev.preventDefault(); this.undo(ev.inputType === 'historyRedo' ? 1 : -1); return; }
        if (/^format/.test(ev.inputType)) { ev.preventDefault(); return; } // Ctrl+B, I, U: xử lý ở keydown
        if (this.pend && ev.inputType === 'insertText' && ev.data) { ev.preventDefault(); const st = this.pend, ch = [...ev.data].map((c) => ({ c, st })); this.set(splice(this.model(), this.a, this.b, ch), this.a + ch.length); }
      });
      el.addEventListener('input', () => { if (!this.busy) this.push(this.model()); });
      el.addEventListener('paste', (ev) => { ev.preventDefault(); this.insert((ev.clipboardData || window.clipboardData).getData('text/plain')); });
      el.addEventListener('drop', (ev) => ev.preventDefault());
      el.addEventListener('keydown', (ev) => {
        const k = ev.key.toLowerCase(), c = ev.ctrlKey || ev.metaKey; if (ev.key === 'Tab' && !c) { ev.preventDefault(); this.insert('\t'); return; } if (!c || ev.altKey) return;
        if (k === 'b' || k === 'i' || k === 'u') { ev.preventDefault(); this.toggle(k); } else if (k === 'z' || k === 'y') { ev.preventDefault(); this.undo(k === 'y' || ev.shiftKey ? 1 : -1); }
      });
    }
    free() { document.removeEventListener('selectionchange', this._sel); }
    css(st) {
      const d = [st.u && 'underline', st.o && 'overline', st.k && 'line-through'].filter(Boolean).join(' '), f = st.raw ? st.raw.split('|')[0].replace(/["\\;{}<>]/g, '') : '';
      return `font-size:${Math.max(7, Math.min(90, PX * st.h / this.h)).toFixed(1)}px;${st.col == null ? '' : `color:${this.colorOf(st.col)};`}${st.b ? 'font-weight:700;' : ''}${st.i || st.ob > 0 ? 'font-style:italic;' : ''}${d ? `text-decoration:${d};` : ''}${f && !isShx(st) ? `font-family:'${f.replace(/'/g, '')}',Arial,sans-serif;` : ''}`;
    }
    ref(st) { const k = keyOf(st); let i = this.S.findIndex((s) => keyOf(s) === k); if (i < 0) i = this.S.push(st) - 1; return i; }
    render(M) {
      this.P = M; const F = document.createDocumentFragment();
      M.forEach((P, i) => {
        const d = document.createElement('div'); d.dataset.p = i; if (P.p.q) d.style.textAlign = { l: 'left', c: 'center', r: 'right', j: 'justify', d: 'justify' }[P.p.q]; if (P.cb) d.className = 'cb'; let sp = null, k = null;
        for (const q of P.ch) {
          const j = this.ref(q.st); if (q.f) { const a = document.createElement('span'); a.contentEditable = 'false'; a.className = 'fld'; a.dataset.s = j; a.dataset.f = this.F.push({ f: q.f, o: q.o }) - 1; a.style.cssText = this.css(q.st); a.textContent = CAD.DXF.mtextPlain(CAD.Field.show(q.f)) || '----'; a.title = CAD.t('Trường tự động: nhấp đúp để sửa'); d.append(a); sp = null; k = null; continue; }
          if (q.c === undefined) { const a = document.createElement('span'); a.contentEditable = 'false'; a.className = 'frac'; a.dataset.s = j; a.dataset.a = JSON.stringify([q.a, q.b, q.k]); a.style.cssText = this.css(q.st); a.textContent = q.a + (q.k === '^' ? '|' : q.k === '#' ? '⁄' : '/') + q.b; d.append(a); sp = null; k = null; continue; }
          if (!sp || k !== j) { sp = document.createElement('span'); sp.dataset.s = j; sp.style.cssText = this.css(q.st); sp.append(''); d.append(sp); k = j; } sp.append(q.c);
        }
        if (!P.ch.length) { d.style.fontSize = Math.max(7, Math.min(90, PX * P.st.h / this.h)).toFixed(1) + 'px'; d.append(document.createElement('br')); } d.normalize(); F.append(d);
      });
      this.busy = true; this.el.replaceChildren(F); this.busy = false;
    }
    blocks() { const out = []; let loose = null; for (const n of this.el.childNodes) { if (n.nodeType === 1 && /^(DIV|P)$/.test(n.tagName)) { out.push([n]); loose = null; } else if (loose) loose.push(n); else out.push(loose = [n]); } return out; }
    /** Các mẩu lá của một khối: [nút, số ký tự] */
    leaves(B) { const out = [], go = (n) => { if (n.nodeType === 3) out.push([n, [...n.data].length]); else if (n.dataset && (n.dataset.a || n.dataset.f)) out.push([n, 1]); else for (const c of n.childNodes) go(c); }; B.forEach(go); return out; }
    stOf(n, d) { for (let x = n.nodeType === 1 ? n : n.parentNode; x && x !== this.el; x = x.parentNode) if (x.dataset && x.dataset.s != null) return this.S[+x.dataset.s] || d; return d; }
    /** Đọc nội dung đang có trong ô soạn */
    model() {
      const used = new Set(), M = this.blocks().map((B) => {
        const i = B[0].dataset && B[0].dataset.p != null ? +B[0].dataset.p : -1, R = this.P[i] || { p: P0, st: this.P[0].st }, ch = []; for (const [n] of this.leaves(B)) { const st = this.stOf(n, R.st); if (n.nodeType === 3) for (const c of n.data) { if (c !== '\n' && c !== '\r' && c !== '\u200B') ch.push({ c, st }); } else if (n.dataset.f) ch.push(Object.assign({}, this.F[+n.dataset.f], { st })); else { const [a, b, k] = JSON.parse(n.dataset.a); ch.push({ a, b, k, st }); } }
        const cb = !!R.cb && !used.has(i); used.add(i); return { p: R.p, cb, st: ch.length ? ch[0].st : R.st, ch };
      }); return M.length ? M : [{ p: P0, cb: false, st: this.P[0].st, ch: [] }];
    }
    off(node, o) {
      let n = 0; const B = this.blocks(); if (node === this.el) { for (let i = 0; i < Math.min(o, B.length); i++) n += this.leaves(B[i]).reduce((s, l) => s + l[1], 0) + 1; return Math.max(0, Math.min(n, o >= B.length ? n - 1 : n)); }
      for (const b of B) { const L = this.leaves(b); if (b.some((x) => x === node || x.contains(node))) { for (const [l, k] of L) { if (l === node) return n + (l.nodeType === 3 ? [...l.data.slice(0, o)].length : 0); const r = document.createRange(); r.setStart(node, o); r.collapse(true); if (r.comparePoint(l, 0) >= 0) return n; n += k; } return n; } n += L.reduce((s, l) => s + l[1], 0) + 1; }
      return Math.max(0, n - 1);
    }
    pos(at) {
      let n = at; const B = this.blocks(); for (const b of B) { const L = this.leaves(b), t = L.reduce((s, l) => s + l[1], 0); if (n > t) { n -= t + 1; continue; } if (!L.length) return [b[0], 0]; for (const [l, k] of L) { if (n <= k && l.nodeType === 3) return [l, [...l.data].slice(0, n).join('').length]; if (n < k || (n === k && l === L[L.length - 1][0])) { const i = [...l.parentNode.childNodes].indexOf(l); return [l.parentNode, i + (n ? 1 : 0)]; } n -= k; } }
      return [this.el, this.el.childNodes.length];
    }
    select(a, b) { this.a = a; this.b = b == null ? a : b; const r = document.createRange(), p = this.pos(this.a), q = this.pos(this.b); r.setStart(p[0], p[1]); r.setEnd(q[0], q[1]); const s = document.getSelection(); this.el.focus(); s.removeAllRanges(); s.addRange(r); }
    push(M) { this.hist.length = this.hi + 1; this.hist.push({ M, a: this.a, b: this.b }); if (this.hist.length > 300) this.hist.shift(); this.hi = this.hist.length - 1; this.onSel(); }
    set(M, a, b) { this.render(M); this.select(a, b); this.push(M); }
    undo(d) { const i = this.hi + d; if (i < 0 || i >= this.hist.length) return; this.hi = i; const H = this.hist[i]; this.render(H.M); this.select(Math.min(H.a, size(H.M)), Math.min(H.b, size(H.M))); }
    insert(text) { const M = this.model(), st = this.pend || stateAt(M, this.a), L = String(text).replace(/\r\n?/g, '\n').split('\n').map((l) => [...l].filter((c) => c >= ' ' || c === '\t').map((c) => ({ c, st }))); let R = splice(M, this.a, this.b, L[0]); if (L.length > 1) { const [i, n] = locate(R, this.a + L[0].length), P = R[i]; R = [...R.slice(0, i), Object.assign({}, P, { ch: P.ch.slice(0, n) }), ...L.slice(1).map((ch, j) => ({ p: P.p, cb: false, st, ch: j === L.length - 2 ? [...ch, ...P.ch.slice(n)] : ch })), ...R.slice(i + 1)]; } this.set(R, this.a + L.reduce((s, l) => s + l.length + 1, -1)); }
    /** Định dạng chỗ con trỏ / đầu vùng chọn */
    cur() { const M = this.model(); if (this.pend) return { st: this.pend, p: M[locate(M, this.a)[0]].p }; return { st: this.a < this.b ? stateAt(M, this.a + 1) : stateAt(M, this.a), p: M[locate(M, this.a)[0]].p }; }
    format(o) { const a = this.a, b = this.b; if (a === b) { const st = Object.assign({}, this.cur().st, o); if (o.raw !== undefined && isShx(st)) st.b = st.i = false; const M = this.model(); if (size(M) === 0) this.set(format(M, 0, 0, o), 0); else this.select(a, b); this.pend = st; this.onSel(); return; } this.set(format(this.model(), a, b, o), a, b); }
    toggle(k) { const st = this.cur().st; if ((k === 'b' || k === 'i') && isShx(st)) return; this.format({ [k]: !st[k] }); }
    para(o) { const a = this.a, b = this.b; this.set(para(this.model(), a, b, o), a, b); }
    stack() { let a = this.a, b = this.b; const M = this.model(); if (a === b) { const [i, n] = locate(M, a), L = M[i].ch; let s = n, t = n; if (n && L[n - 1].c === undefined) s = n - 1; else { while (s > 0 && L[s - 1].c !== undefined && !/\s/.test(L[s - 1].c)) s--; while (t < L.length && L[t].c !== undefined && !/\s/.test(L[t].c)) t++; } a += s - n; b += t - n; } const R = stack(M, a, b); if (!R) return false; this.set(R, a, a + (size(R) - size(M)) + (b - a)); return true; }
    /** Chèn trường tại con trỏ (thay chữ đang chọn), hoặc thay trường ở vị trí at. f: trường đã tính để hiện, o: lựa chọn để dựng lại lúc ghi */
    field(f, o, at) { const M = this.model(), a = at == null ? this.a : at, b = at == null ? this.b : at + 1, st = at == null ? this.pend || stateAt(M, this.a) : this.atom(at).st; this.set(splice(M, a, b, [{ f, o, st }]), a + 1); }
    /** Mẩu chữ ở vị trí at */
    atom(at) { const M = this.model(), [i, n] = locate(M, at); return M[i].ch[n] || null; }
    /** Vị trí của trường đang được chọn hoặc ngay cạnh con trỏ; n: nút vừa nhấp. -1: không có */
    fieldAt(n) { if (n) return this.off(n.parentNode, [...n.parentNode.childNodes].indexOf(n)); const is = (i) => { const q = i >= 0 && this.atom(i); return !!(q && q.f); }; return this.b - this.a === 1 && is(this.a) ? this.a : -1; }
    colBreak() { const M = this.model(), a = this.a; this.set(colBreak(M, a), a + 1); }
  }
  CAD.MEdit = { split, readFld, fromS, fromPlain, toS, read, put, format, para, splice, stack, colBreak, stateAt, size, isPlain, baseOf, state0, Editor };
})(globalThis.CAD = globalThis.CAD || {});
