/* CADIQQ 2D - Chữ nhiều dòng (MTEXT) có định dạng riêng từng đoạn.
   Đọc chuỗi định dạng của AutoCAD (e.mt.s) và xếp chữ như AutoCAD 2027 (quy tắc đo từ lệnh EXPLODE):
   cỡ, màu, phông, hệ số rộng, độ nghiêng, giãn chữ, gạch dưới / trên / ngang, phân số, căn đoạn, thụt dòng, cột dừng (tab), giãn dòng, tự xuống dòng theo bề rộng khung, cột (tĩnh, động), nền che và khung chữ.
   Kết quả là các mẩu chữ một dòng (đối tượng 'text' tạm) và các nét gạch, nên mọi nơi vẽ dùng chung đường vẽ chữ sẵn có. */
(function () {
  'use strict';
  const CAD = (typeof window !== 'undefined' ? window : globalThis).CAD;
  const G = CAD.G, E = CAD.E, TTF_TOL = 1.02, NARROW = 0.82;

  const unesc = (s) => s.replace(/\\U\+([0-9A-Fa-f]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/%%[cC]/g, 'Ø').replace(/%%[dD]/g, '°').replace(/%%[pP]/g, '±').replace(/%%%/g, '%').replace(/%%[uUoO]/g, '');
  const same = (a, b) => a === b || (a.h === b.h && a.col === b.col && a.u === b.u && a.o === b.o && a.k === b.k && a.wf === b.wf && a.ob === b.ob && a.tr === b.tr && a.al === b.al && a.fk === b.fk && a.b === b.b && a.i === b.i);

  /** Mã phông \F, \f → { fk: khoá phông (null: phông của kiểu chữ), fnt: phông nét riêng, b, i, nw } */
  function fontOf(arg, base) {
    const p = arg.split('|'), n = p[0].trim(), flag = (c) => p.slice(1).some((x) => x[0] === c && x[1] === '1'); const f = n.split(',');
    if (/\.shx$/i.test(f[0])) { const k = n.toLowerCase(); return k === base.shx ? { rl: false, raw: arg, fk: null, fnt: null, b: false, i: false, nw: 1 } : { rl: false, raw: arg, fk: k, fnt: { f: f[0].trim(), b: (f[1] || '').trim() }, b: false, i: false, nw: 1 }; }
    const F = CAD.Fonts && CAD.Fonts.face(n, flag('b'), flag('i')); if (F) return { raw: arg, fk: 'tt' + F.key, fnt: { f: '', b: '', tt: n, bo: F.b, it: F.i }, b: F.b, i: F.i, nw: 1, rl: true }; // máy có phông: vẽ, đo đúng phông (đậm, nghiêng của chính phông)
    const nw = /narrow|condensed/i.test(n) ? NARROW : 1; return { rl: false, raw: arg, fk: base.shx || nw !== 1 ? 'ttf' + nw : null, fnt: base.shx ? { f: 'arial.ttf', b: '' } : null, b: flag('b'), i: flag('i'), nw };
  }
  /** Chuỗi định dạng → các đoạn { p: thuộc tính đoạn, it: [{ s, st } | { tab, st } | { a, b, k, st }], st }. base: { h, wf, ob, shx } */
  function parse(src, base) {
    const s = unesc(src); let st = { h: base.h, col: null, u: false, o: false, k: false, wf: base.wf, ob: base.ob, tr: 1, al: 0, fk: null, fnt: null, b: false, i: false, nw: 1 }; const st0 = st;
    let pr = { x: false, i: 0, l: 0, r: 0, t: [], q: null, sp: null }; const pr0 = pr; const out = [], stack = []; let cur, buf = '', rich = false;
    const open = () => { cur = { p: pr, it: [], st }; out.push(cur); }, flush = () => { if (buf) { cur.it.push({ s: buf, st }); buf = ''; } }, set = (o) => { flush(); st = Object.assign({}, st, o); }; open();
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (c === '{') { flush(); stack.push(st); continue; }
      if (c === '}') { flush(); if (stack.length) st = stack.pop(); continue; }
      if (c === '\t' || (c === '^' && s[i + 1] === 'I')) { flush(); cur.it.push({ tab: true, st }); if (c === '^') i++; continue; }
      if (c === '\n' || (c === '^' && s[i + 1] === 'J')) { flush(); open(); if (c === '^') i++; continue; }
      if (c === '^' && s[i + 1] === 'M') { i++; continue; }
      if (c === '\r') continue;
      if (c === '^' && s[i + 1] === ' ') { buf += '^'; i++; continue; }
      if (c !== '\\') { buf += c; continue; }
      const d = s[++i]; if (d === undefined) break;
      if (d === 'P' || d === 'N') { flush(); open(); if (d === 'N') cur.cb = true; continue; } // \N: sang cột mới
      if (d === '~') { buf += '\u00A0'; continue; }
      if (d === 'L') { set({ u: true }); continue; } if (d === 'l') { set({ u: false }); continue; }
      if (d === 'O') { set({ o: true }); continue; } if (d === 'o') { set({ o: false }); continue; }
      if (d === 'K') { set({ k: true }); continue; } if (d === 'k') { set({ k: false }); continue; }
      if (d === 'S') { // phân số: tử, dấu ngăn (/ có gạch, # gạch chéo, ^ chồng không gạch), mẫu
        let a = '', b = null, k = '', j = i + 1; for (; j < s.length && s[j] !== ';'; j++) { let x = s[j]; if (x === '\\' && j + 1 < s.length) { x = s[++j]; } else if (b === null && (x === '/' || x === '#' || x === '^')) { k = x; b = ''; continue; } if (b === null) a += x; else b += x; }
        i = j; flush(); cur.it.push({ a: a.trim(), b: (b || '').trim(), k, st }); continue;
      }
      if (/[ACcFfHhQqTtWwp]/.test(d)) {
        if (d === 'H') { const z = /^\s*([\d.]+)(x?)\s*;?/i.exec(s.slice(i + 1, i + 40)); if (z && +z[1] > 0) { set({ h: z[2] ? st.h * +z[1] : +z[1] }); i += z[0].length; continue; } }
        const j = s.indexOf(';', i); if (j < 0) { buf += d; continue; } const v = s.slice(i + 1, j), n = parseFloat(v); i = j;
        if (d === 'A') set({ al: v.trim() === '1' ? 1 : v.trim() === '2' ? 2 : 0 });
        else if (d === 'C') { if (n >= 0 && n <= 256) set({ col: n === 256 ? 'BYLAYER' : n === 0 ? 'BYBLOCK' : n }); }
        else if (d === 'c') { if (n >= 0) set({ col: '#' + [n & 255, (n >> 8) & 255, (n >> 16) & 255].map((q) => q.toString(16).padStart(2, '0')).join('') }); }
        else if (d === 'W' || d === 'w') { if (n > 0) set({ wf: /x\s*$/i.test(v) ? st.wf * n : n }); }
        else if (d === 'Q' || d === 'q') { if (isFinite(n)) set({ ob: n }); }
        else if (d === 'T' || d === 't') { if (n > 0) set({ tr: /x\s*$/i.test(v) ? st.tr * n : n }); }
        else if (d === 'F' || d === 'f') set(fontOf(v, base));
        else { pr = paraOf(v, pr); if (!cur.it.length && !buf) cur.p = pr; }
        continue;
      }
      buf += d; // \\ \{ \} và ký tự thoát khác
    }
    flush(); for (const p of out) { if (p.p !== pr0 && (p.p.q || p.p.i || p.p.l || p.p.r || p.p.sp)) rich = true; for (const t of p.it) if (t.tab || t.k !== undefined || !same(t.st, st0)) rich = true; }
    return { P: out, rich };
  }
  /** \p…; thuộc tính đoạn: i, l, r (thụt đầu dòng, trái, phải), t (cột dừng), q (căn), s (giãn dòng); x: theo cỡ chữ */
  function paraOf(v, p0) {
    const p = Object.assign({}, p0); let m = null;
    for (let t of v.split(',')) {
      t = t.trim(); while (t[0] === 'x') { p.x = true; t = t.slice(1); } if (!t) continue;
      if (m === 't' && /^[crd]?-?[\d.]/.test(t)) { p.t = p.t.concat([tabOf(t)]); continue; } m = t[0]; const r = t.slice(1), n = r === '*' ? 0 : parseFloat(r);
      if (m === 'i' || m === 'l' || m === 'r') { if (isFinite(n)) p[m] = n; }
      else if (m === 'q') p.q = /^[lcrjd]/.test(r) ? r[0] : null;
      else if (m === 't') p.t = /^z|^\*/.test(r) || !r ? [] : [tabOf(r)];
      else if (m === 's') { if (r === '*') p.sp = null; else if (/^[em]/.test(r) && parseFloat(r.slice(1)) > 0) p.sp = { k: r[0], v: parseFloat(r.slice(1)) }; }
    }
    return p;
  }
  const tabOf = (s) => ({ k: /^[crd]/.test(s) ? s[0] : 'l', x: parseFloat(s.replace(/^[a-z]/, '')) || 0 });

  /** Đối tượng chữ tạm của một mẩu (để đo và vẽ) */
  const probe = (e, st) => { const q = { type: 'text', h: st.h, wf: st.wf * st.nw, ob: st.ob + (st.i && !st.rl ? 12 : 0), style: e.style }; if (st.fnt) q.fnt = st.fnt; return q; };
  function meter(e) {
    const memo = new Map(); return (s, st) => {
      let m = memo.get(st); if (!m) { m = { q: probe(e, st), w: new Map() }; memo.set(st, m); } let v = m.w.get(s); if (v !== undefined) return v;
      const w = CAD.SHX ? CAD.SHX.measure(m.q, s, st.h) : null; m.shx = w != null; v = (w != null ? w : (CAD.textW ? CAD.textW(m.q, s, st.h) : CAD.measureText(s, st.h)) * (st.b && !st.rl ? 1.05 : 1)) * m.q.wf * st.tr; m.w.set(s, v); return v;
    };
  }
  /** Xếp chữ trong hệ của đối tượng (gốc ở điểm đặt, chưa xoay) → { T: [mẩu chữ], L: [nét gạch], x0, x1, top, bottom } hoặc null (chữ thường: vẽ như cũ) */
  function layout(e, doc) {
    const m = e.mt; if (!m || (m.dir && m.dir !== 1 && m.dir !== 5) || !(e.h > 0) || !e.text) return null;
    const bg = m.bg && (m.bg.f & 19) ? m.bg : null, col = m.col && (m.col.t === 1 || m.col.t === 2) && m.col.w > 0 ? m.col : null;
    const dirV = !!(CAD.SHX && CAD.SHX.vertOf(e, doc)); if (!dirV && !bg && !col && !(m.w > 0) && e.va === 3 && !e.ha && m.ls == null && m.lsf == null && !/[\\{}^\t]/.test(m.s.replace(/\\[P~]/g, ''))) return null; // không có gì để định dạng
    const N = CAD.Native && CAD.Native.mtext(e, doc); if (!N) return null; if (dirV) return layoutV(e, doc, N, bg); const S = (CAD.SHX && CAD.SHX.styleOf(e, doc)) || {}, H = e.h, fs = CAD.SHX && CAD.SHX.isShx(S.f) && CAD.SHX.fontOf({ style: e.style }, doc) ? String(S.f + (S.b ? ',' + S.b : '')).toLowerCase() : null;
    const base = { h: H, wf: S.wf > 0 ? S.wf : 1, ob: +S.ob || 0, shx: fs }, R = parse(N.s, base), mw = meter(e), W = col ? col.w : m.w > 0 ? m.w : 0, lsf = m.lsf > 0 ? m.lsf : 1, ha = e.ha || 0, tol = (fs ? 1 : TTF_TOL) + 1e-6;
    const trail = (q) => (q && q.s !== undefined && CAD.SHX && CAD.SHX.trail ? CAD.SHX.trail(probe(e, q.st), q.s, q.st.h) * q.st.wf * q.st.nw : 0), ink = (s, st) => mw(s, st) - trail({ s, st }), shx = (st) => !!(CAD.SHX && CAD.SHX.fontOf(probe(e, st), doc));
    // từng đoạn → các dòng; mẩu: { x, w, s | tử/mẫu, st }
    const lines = []; let wrapped = false, pi = -1;
    for (const P of R.P) {
      pi++; let pos = 0, w0 = 0; // pos: số ký tự (theo mô hình của js/mtedit.js) đã qua, w0: đầu từ đang gom
      const n0 = lines.length, p = P.p, un = p.x ? H : 1, left = W ? p.l * un : 0, first = W ? left + p.i * un : 0, lim = W ? Math.max(W - p.r * un, 0) : Infinity;
      const stops = p.t.map((t) => ({ k: t.k, x: t.x * un })).sort((a, b) => a.x - b.x); if (p.i < 0 && left > 0 && !stops.some((t) => Math.abs(t.x - left) < 1e-9)) { stops.push({ k: 'l', x: left }); stops.sort((a, b) => a.x - b.x); }
      let x = first, ln = null, sp = 0, pendT = null; const start = () => { ln = { it: [], p, x0: x, w: 0, st: P.st, at: [pi, w0] }; lines.push(ln); }; start();
      const settle = () => { if (!pendT) return; const d = x - pendT.from, k = pendT.k === 'c' ? d / 2 : d, sh = Math.max(pendT.x - k, pendT.min) - pendT.from; for (const q of ln.it.slice(pendT.n)) q.x += sh; x += sh; pendT = null; };
      const word = []; let ww = 0;
      const place = () => { // đặt một từ (có thể gồm nhiều mẩu khác định dạng)
        if (!word.length) return; if (W && ln.it.length && x + ww - (word[word.length - 1].gp || trail(word[word.length - 1])) > lim * tol) { settle(); wrapped = true; x = left; start(); }
        for (const q of word) { const a = ln.it[ln.it.length - 1]; if (a && a.s !== undefined && q.s !== undefined && a.st === q.st && !pendT) { const s = a.s + ' '.repeat(ln.sp || 0) + q.s, w = mw(s, a.st); a.s = s; a.w = w; x = a.x + w; } else { q.x = x; x += q.w; ln.it.push(q); } ln.sp = 0; }
        word.length = 0; ww = 0; ln.end = x;
      };
      for (const t of P.it) {
        if (t.tab) { place(); w0 = ++pos; settle(); const T = stops.find((q) => q.x > x + 1e-6), T0 = T || { k: 'l', x: (Math.floor(x / (4 * H) + 1e-6) + 1) * 4 * H }; if (T0.k === 'l') { x = T0.x; ln.sp = 0; ln.it.push({ gap: true, x, w: 0, st: t.st }); } else { pendT = { k: T0.k, x: T0.x, from: x, min: x, n: ln.it.length }; ln.sp = 0; } continue; }
        if (t.k !== undefined) { if (!word.length) w0 = pos; pos++; const q = { a: t.a, b: t.b, k: t.k, st: t.st, wa: ink(t.a, t.st), wb: ink(t.b, t.st) }, gp = shx(t.st) ? 2 / 7 * t.st.h * t.st.wf : 0; q.gp = gp; q.xb = t.k === '#' ? q.wa + gp + (gp ? 0.05 * t.st.h : 0) : 0; q.w = (t.k === '#' ? q.xb + q.wb : Math.max(q.wa, q.wb)) + gp; word.push(q); ww += q.w; continue; }
        for (const z of t.s.match(/ +|[\u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF]|[^ \u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF]+/g) || []) {
          if (z[0] === ' ') { place(); w0 = pos += z.length; const a = ln.it[ln.it.length - 1]; if (a && a.s !== undefined && a.st === t.st) { ln.sp = (ln.sp || 0) + z.length; x += mw(z, t.st); } else { ln.sp = 0; ln.it.push({ s: z, sps: true, st: t.st, x, w: mw(z, t.st) }); x += mw(z, t.st); } continue; }
          if (z >= '\u2E80') place(); if (!word.length) w0 = pos; if (col) pos += [...z].length; const l = word[word.length - 1], v = z.replace(/\u00A0/g, ' '); if (l && l.s !== undefined && l.st === t.st) { ww -= l.w; l.s += v; l.w = mw(l.s, l.st); ww += l.w; } else { const q = { s: v, st: t.st, w: mw(v, t.st) }; word.push(q); ww += q.w; } if (z >= '\u2E80') place();
        }
      }
      place(); settle(); if (P.cb) lines[n0].cb = true;
    }
    while (lines.length > 1 && !lines[lines.length - 1].it.some((q) => !q.gap && !q.sps)) lines.pop();
    if (!bg && !col && !R.rich && !wrapped && lsf === 1 && e.va === 3 && !ha) return null; // góc trên trái: bố cục chữ thường đã đúng
    // chiều cao từng dòng và chỗ đặt theo phương đứng
    let y = 0, prev = null; const exact = m.ls === 2, cols = [{ L: [], H: 0 }], tall = fs ? 0 : 0.0164 * H; let cu = cols[0];
    const most = !col ? 1 : col.t === 2 && col.a ? Infinity : Math.max(1, col.n || 0, col.t === 2 ? col.h.length : 0), highOf = (i) => (!col ? 0 : col.t === 2 && !col.a ? col.h[i] || 0 : col.H > 0 ? col.H : m.rh || 0); cu.H = highOf(0);
    for (let li = 0; li < lines.length; li++) {
      const l = lines[li]; if (l.cb && cu.L.length && cols.length < most) { cu = { L: [], H: highOf(cols.length) }; cols.push(cu); prev = null; }
      const txt = l.it.filter((q) => q.s !== undefined), ht = txt.length ? Math.max(...txt.map((q) => q.st.h)) : l.it.length ? 0 : l.st.h; let box = ht;
      for (const q of l.it) if (q.k !== undefined) { const h = q.st.h, na = q.a ? h : 0, nb = q.b ? h : 0; q.H = q.k === '#' ? 2 * h : na + nb + h / 3; box = Math.max(box, q.H); }
      const over = l.it.some((q) => q.st.o && (q.s === undefined || !q.gap)) ? 0.2 * Math.max(...l.it.filter((q) => q.st.o).map((q) => q.st.h)) : 0, sp = l.p.sp, f = sp && sp.k === 'm' ? sp.v : lsf, ex = sp ? sp.k === 'e' : exact; l.box = box;
      if (!prev) y = ex ? -Math.min(H, sp ? sp.v : H * f) : -(box + over); else if (ex) y -= (sp ? 5 / 3 * sp.v : 5 / 3 * f * H); else y -= box + over + prev.desc + H * prev.f / 3;
      l.desc = Math.max(4 / 3 * f * ht, box > ht + 1e-9 ? box : 0) - box;
      if (prev && cu.H > 0 && cols.length < most && -y + tall > cu.H + 1e-9 * H) { cu = { L: [], H: highOf(cols.length) }; cols.push(cu); prev = null; li--; continue; } // hết chiều cao cột: sang cột sau
      l.y = y; l.f = f; prev = l; cu.L.push(l);
    }
    if (col && col.t === 1) while (cols.length < col.n) cols.push({ L: [], H: highOf(cols.length) }); // cột tĩnh: giữ đủ số cột
    for (const C of cols) {
      const last = C.L[C.L.length - 1], low = last && last.it.some((q) => q.s !== undefined && /[gjpqy()[\]{}|]/.test(q.s)), dr = low ? last.st.h / 3 : 0, tot = last ? -last.y + dr : 0; C.last = last; C.dy = e.va === 3 ? 0 : e.va === 2 ? tot / 2 : tot;
      C.box = Math.max(C.H || (col ? 0 : m.rh || 0), last ? -last.y + (fs ? dr : low ? 0.315 * last.st.h : 0.033 * last.st.h) : 0); for (const l of C.L) l.C = C;
    }
    // căn ngang
    for (const l of lines) { let i = l.it.length - 1; while (i >= 0 && l.it[i].sps) i--; const q = l.it[i]; l.x1 = q ? q.x + q.w - (q.gp || trail(q)) : l.x0; }
    const BW = W || Math.max(...lines.map((l) => l.x1), 0), TW = col ? (m.w > 0 ? m.w : W) : BW, o0 = ha === 1 ? -TW / 2 : ha === 2 ? -TW : 0; const T = [], L = [], Q = { x0: Infinity, x1: -Infinity, top: -Infinity, bottom: Infinity };
    cols.forEach((C, i) => { C.ox = o0 + (col ? (col.f ? cols.length - 1 - i : i) * (W + col.g) : 0); }); // cột chạy ngược: cột đầu ở bên phải
    const put = (s, x, yy, st) => {
      if (!s || !s.trim()) return; const q = probe(e, st), o = (ss, xx) => T.push(Object.assign({ x: xx, y: yy, text: ss, col: st.col, bold: st.b && !st.rl }, q)); if (Math.abs(st.tr - 1) < 1e-9) { o(s, x); return; }
      let c = 0; for (const ch of s) { if (ch !== ' ') o(ch, x + c); c += mw(ch, st); }
    };
    const seg = (x1, y1, x2, y2, st) => L.push({ x1, y1, x2, y2, col: st.col });
    for (const l of lines) {
      const a = l.p.q || (ha === 1 ? 'c' : ha === 2 ? 'r' : 'l'), un = l.p.x ? H : 1, lo = l.x0, hi = W ? W - l.p.r * un : BW, d = a === 'c' ? (hi - lo - (l.x1 - lo)) / 2 : a === 'r' ? hi - l.x1 : 0, X = l.C.ox + d, Y = l.y + l.C.dy;
      if (l.x1 > l.x0) { Q.x0 = Math.min(Q.x0, X + l.x0); Q.x1 = Math.max(Q.x1, X + l.x1); }
      for (const q of l.it) {
        if (q.gap) continue; const st = q.st, h = st.h, hh = q.k !== undefined ? q.H : h, yy = Y + (st.al === 1 ? (l.box - hh) / 2 : st.al === 2 ? l.box - hh : 0), x = X + q.x; let top = yy + h;
        if (q.k === undefined) put(q.s, x, yy, st);
        else if (q.k === '#') { put(q.a, x, yy + h, st); put(q.b, x + q.xb, yy, st); const c = Math.cos(G.rad(55)) * h, s = Math.sin(G.rad(55)) * h, cx = x + q.wa + 0.6 * q.gp; seg(cx - c, yy + h - s, cx + c, yy + h + s, st); top = yy + 2 * h; }
        else {
          const w = q.w - q.gp, mid = q.k === '/', ya = yy + (q.b ? h : 0) + h / 3; put(q.a, x + (mid ? (w - q.wa) / 2 : 0), ya, st); put(q.b, x + (mid ? (w - q.wb) / 2 : 0), yy, st);
          if (mid) seg(x, yy + 7 / 6 * h, x + w, yy + 7 / 6 * h, st); top = ya + h;
        }
        const e1 = q === l.it[l.it.length - 1] ? l.x1 + X : x + q.w; if (st.u) seg(x, yy - 0.2 * h, e1, yy - 0.2 * h, st); if (st.o) seg(x, top + 0.2 * h, e1, top + 0.2 * h, st); if (st.k) seg(x, yy + h / 2, e1, yy + h / 2, st);
      }
    }
    if (!(Q.x1 > Q.x0)) { Q.x0 = o0; Q.x1 = o0 + 0.2 * H; }
    for (const C of cols) if (C.last) { Q.top = Math.max(Q.top, C.dy); Q.bottom = Math.min(Q.bottom, C.last.y + C.dy - 0.25 * C.last.st.h); }
    const out = { T, L, x0: Q.x0, x1: Q.x1, top: Q.top, bottom: Q.bottom, full: Math.max(...cols.map((C) => (C.last ? -C.last.y + C.last.desc : 0))), n: lines.length, cols: cols.length }; if (col) out.brk = cols.map((C) => ({ x: C.ox, at: C.L[0] ? C.L[0].at : null })); // chỗ bắt đầu từng cột trong chuỗi
    if (bg) { // nền che: khung chữ của từng cột nới ra mỗi bên (hệ số - 1) x cỡ chữ
      const g = Math.max(0, (bg.s > 0 ? bg.s : 1.5) - 1) * H, w = Math.max(W, W ? 0 : BW); out.bg = [];
      for (const C of cols) { const t = e.va === 3 ? 0 : e.va === 2 ? C.box / 2 : C.box, x1 = Math.max(C.ox + w, ...C.L.map((l) => C.ox + l.x1)); out.bg.push([C.ox - g, t - C.box - g, x1 + g, t + g]); }
      for (const b of out.bg) { out.x0 = Math.min(out.x0, b[0]); out.bottom = Math.min(out.bottom, b[1]); out.x1 = Math.max(out.x1, b[2]); out.top = Math.max(out.top, b[3]); }
      if (bg.f & 16) out.fr = outline(out.bg);
    }
    return out;
  }
  /** MTEXT có kiểu chữ viết dọc (đo từ AutoCAD 2027): mỗi dòng là một cột chạy xuống, cột xếp từ trái sang phải; bề rộng khung giới hạn chiều dài cột.
     Nét mực của từng mẩu sát mép trái cột; căn trên, giữa, dưới tính theo từng cột; gạch chân, căn đoạn, thụt đầu dòng, cột chữ không có tác dụng */
  function layoutV(e, doc, N, bg) {
    const m = e.mt, X = CAD.SHX, S = X.styleOf(e, doc) || {}, H = e.h, R = parse(N.s, { h: H, wf: S.wf > 0 ? S.wf : 1, ob: +S.ob || 0, shx: String(S.f + (S.b ? ',' + S.b : '')).toLowerCase() }), W = m.w > 0 ? m.w * (1 + 1e-6) : Infinity, f0 = m.lsf > 0 ? m.lsf : 1, ha = e.ha || 0, va = e.va || 0;
    const path = (s, st) => { // mẩu phông hệ thống: nằm ngang, chiếm một dòng cao
      const q = probe(e, st), fo = X.vertOf(q, doc); if (fo) return X.pathV(fo, s, st.h, q.wf, Math.tan(G.rad(q.ob))); const w = (CAD.textW ? CAD.textW(q, s, st.h) : CAD.measureText(s, st.h)) * q.wf; return { x0: 0, x1: w, y0: -st.h, y1: 0, mx: w, dy: s.trim() ? -st.h : 0, flat: st.h };
    };
    const cols = []; for (const P of R.P) {
      let c = null, word = [], ww = 0; const start = () => { c = { R: [], y: 0, p: P.p }; cols.push(c); }; start();
      const add = (q) => { const a = c.R[c.R.length - 1]; if (a && a.s !== undefined && q.s !== undefined && a.st === q.st && !a.P.flat) { a.s += q.s; a.P = path(a.s, a.st); c.y = a.y + a.P.dy; } else { q.y = c.y; c.R.push(q); c.y += q.P.dy; } };
      const flush = () => { if (!word.length) return; const l = word[word.length - 1]; if (c.R.some((q) => q.ink) && -(c.y + ww - l.P.dy + l.P.y0) > W) start(); for (const q of word) add(q); word = []; ww = 0; };
      const push = (q) => { q.ink = true; word.push(q); ww += q.P.dy; };
      for (const t of P.it) {
        if (t.tab) { flush(); c.y = -(Math.floor(-c.y / (4 * H) + 1e-6) + 1) * 4 * H; c.R.push({ gap: true, y: c.y, P: { dy: 0 } }); continue; }
        if (t.k !== undefined) { // phân số: tử trên, mẫu dưới, chiếm hai bước
          const a = path(t.a || ' ', t.st), b = path(t.b || ' ', t.st), h = t.st.h, y2 = a.y0 - (t.b ? h / 3 : 0); push({ k: t.k, a: t.a, b: t.b, A: a, B: b, st: t.st, y2, P: { x0: 0, x1: Math.max(a.x1 - a.x0, b.x1 - b.x0), y0: t.b ? y2 + b.y0 : a.y0, y1: a.y1, mx: Math.max(a.mx, b.mx), dy: a.dy + (t.b ? b.dy : 0) } }); continue;
        }
        for (const z of t.s.match(/ +|[\u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF]|[^ \u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF]+/g) || []) {
          if (z[0] === ' ') { flush(); add({ s: z, st: t.st, P: path(z, t.st) }); continue; } if (z >= '\u2E80') flush(); const s = z.replace(/\u00A0/g, ' '); push({ s, st: t.st, P: path(s, t.st) }); if (z >= '\u2E80') flush();
        }
      }
      flush();
    }
    const inked = (c) => c.R.some((q) => q.ink || (q.s && q.s.trim())); while (cols.length > 1 && !inked(cols[cols.length - 1])) cols.pop();
    let x = 0; for (const c of cols) { const sp = c.p.sp, ex = sp ? sp.k === 'e' : m.ls === 2; c.x = x; const w = Math.max(0, ...c.R.map((q) => q.P.mx || 0)); x += ex && sp ? (10 / 6) * sp.v : X.pitchV(w, H, sp ? sp.v : f0, ex); }
    const TW = x - (2 / 3) * H, o0 = ha === 1 || ha === 4 ? -TW / 2 : ha === 2 ? -TW : 0, T = [], L = [], Q = { x0: Infinity, x1: -Infinity, top: -Infinity, bottom: Infinity };
    for (const c of cols) {
      const I = c.R.filter((q) => q.k !== undefined || (q.s && q.s.trim())); if (!I.length) continue; const box = { y0: Math.min(...I.map((q) => q.y + q.P.y0)), y1: Math.max(...I.map((q) => q.y + q.P.y1)) }, dy = X.alongV(box, va === 3 ? 0 : va === 2 ? 1 : 2), cx = o0 + c.x;
      Q.top = Math.max(Q.top, box.y1 + dy); Q.bottom = Math.min(Q.bottom, box.y0 + dy);
      for (const q of I) {
        const st = q.st, put = (s, P, px, y) => { if (s && s.trim()) T.push(Object.assign({ x: px - P.x0, y: y - (P.flat || 0), text: s, col: st.col, bold: st.b && !st.rl }, probe(e, st))); }, y = q.y + dy, w = q.P.x1 - q.P.x0; Q.x0 = Math.min(Q.x0, cx); Q.x1 = Math.max(Q.x1, cx + w);
        if (q.k === undefined) { put(q.s, q.P, cx, y); continue; }
        put(q.a, q.A, cx + (w - q.A.x1 + q.A.x0) / 2, y); put(q.b, q.B, cx + (w - q.B.x1 + q.B.x0) / 2, y + q.y2); if (q.b && q.k !== '^') { const z = y + q.A.y0 - st.h / 6; L.push({ x1: cx, y1: z, x2: cx + w, y2: z, col: st.col }); }
      }
    }
    if (!(Q.top > Q.bottom)) { Q.top = 0; Q.bottom = -H; } if (!(Q.x1 > Q.x0)) { if (!T.length) Q.x0 = o0; Q.x1 = Q.x0 + 0.2 * H; }
    const out = { T, L, x0: Q.x0, x1: Q.x1, top: Q.top, bottom: Q.bottom, n: cols.length, cols: 1, v: true };
    if (bg) { const g = Math.max(0, (bg.s > 0 ? bg.s : 1.5) - 1) * H; out.x0 -= g; out.x1 += g; out.top += g; out.bottom -= g; out.bg = [[out.x0, out.bottom, out.x1, out.top]]; if (bg.f & 16) out.fr = outline(out.bg); }
    return out;
  }
  /** Đường viền chung của các khung cột (cột chạm hoặc chồng nhau thì nhập làm một) → các đoạn [x1, y1, x2, y2] */
  function outline(B) {
    const S = []; let X = [...new Set(B.flatMap((b) => [b[0], b[2]]))].sort((a, b) => a - b); const eps = 1e-6 * Math.max(1e-9, X[X.length - 1] - X[0]); X = X.filter((x, i) => !i || x - X[i - 1] > eps);
    const at = (x) => { const L = B.filter((b) => b[0] < x && x < b[2]); return L.length ? [Math.min(...L.map((b) => b[1])), Math.max(...L.map((b) => b[3]))] : null; }; let p = null;
    for (let i = 0; i < X.length; i++) {
      const c = i + 1 < X.length ? at((X[i] + X[i + 1]) / 2) : null, x = X[i];
      if (p && c) { if (p[0] !== c[0]) S.push([x, p[0], x, c[0]]); if (p[1] !== c[1]) S.push([x, p[1], x, c[1]]); } else if (p || c) { const q = p || c; S.push([x, q[0], x, q[1]]); }
      if (c) S.push([x, c[0], X[i + 1], c[0]], [x, c[1], X[i + 1], c[1]]); p = c;
    }
    return S;
  }
  const memo = new WeakMap();
  /** Bố cục (đã nhớ theo nội dung, cỡ, kiểu chữ và phông đã nạp) */
  function of(e, doc) {
    if (!e.mt || e.type !== 'text') return null; doc = doc || CAD.curDoc; const v = CAD.SHX ? CAD.SHX.ver() : 0, ts = doc && doc.syms && doc.syms.ts, c = memo.get(e);
    if (c && c.mt === e.mt && c.t === e.text && c.h === e.h && c.wf === e.wf && c.s === e.style && c.ob === e.ob && c.ha === e.ha && c.va === e.va && c.v === v && c.ts === ts) return c.R;
    let R = null; try { R = layout(e, doc); } catch (err) { R = null; }
    memo.set(e, { mt: e.mt, t: e.text, h: e.h, wf: e.wf, s: e.style, ob: e.ob, ha: e.ha, va: e.va, v, ts, R }); return R;
  }
  /** Các mẩu để vẽ theo toạ độ bản vẽ: { texts: [chữ một dòng, col: màu riêng], lines: [{ a, b, col }] } hoặc null. bold: chữ đậm vẽ hai lần, lệch nhẹ; one: mỗi mẩu một lần (EXPLODE) */
  function parts(e, doc, one) {
    let R = of(e, doc); if (!R && e.sk && e.type === 'text') { const ob = CAD.SHX ? CAD.SHX.obliqueOf(e, doc) : e.ob || 0; R = { L: [], T: E.textLayout(e).lines.map((l) => ({ x: l.x, y: l.y, text: l.s, h: e.h, wf: e.wf || 1, ob, style: e.style, col: null })) }; } // chữ thường bị giãn, nghiêng: từng dòng
    if (!R) return null; const r = e.rot || 0, co = Math.cos(r), si = Math.sin(r), K = E.skT(e), P = (x0, y0) => { const { x, y } = K(x0, y0); return { x: e.p.x + co * x - si * y, y: e.p.y + si * x + co * y }; }, texts = [];
    for (const t of R.T) { const mk = (d) => { const q = { type: 'text', p: P(t.x + d, t.y), rot: r, h: t.h, text: t.text, ha: 0, va: 0, wf: t.wf, ob: t.ob, style: t.style, col: t.col }; if (e.sk) Object.assign(q, E.skText(e.sk, t.wf, t.ob)); if (t.fnt) q.fnt = t.fnt; texts.push(q); }; mk(0); if (t.bold && !one) mk(0.04 * t.h); }
    const lines = R.L.map((l) => ({ a: P(l.x1, l.y1), b: P(l.x2, l.y2), col: l.col })); if (R.fr && !one) for (const s of R.fr) lines.push({ a: P(s[0], s[1]), b: P(s[2], s[3]), col: null }); // khung chữ
    return { texts, lines };
  }
  /** Chữ có nền che (không tính khung chữ trơn)? */
  const masked = (e) => !!(e.mt && e.type === 'text' && e.mt.bg && (e.mt.bg.f & 3));
  /** Nền che theo toạ độ bản vẽ: { polys: [4 góc], col: màu (null: màu nền bản vẽ), al: độ đục } hoặc null */
  function mask(e, doc) {
    const R = masked(e) ? of(e, doc) : null; if (!R || !R.bg) return null; const b = e.mt.bg, r = e.rot || 0, co = Math.cos(r), si = Math.sin(r), K = E.skT(e), P = (x0, y0) => { const { x, y } = K(x0, y0); return { x: e.p.x + co * x - si * y, y: e.p.y + si * x + co * y }; };
    return { polys: R.bg.map((q) => [P(q[0], q[1]), P(q[2], q[1]), P(q[2], q[3]), P(q[0], q[3])]), col: b.f & 2 ? null : b.tc != null ? '#' + (b.tc & 0xffffff).toString(16).padStart(6, '0') : b.c == null || b.c === 256 ? 'BYLAYER' : b.c === 0 ? 'BYBLOCK' : b.c, al: b.tr && (b.tr >>> 24) === 2 ? (b.tr & 255) / 255 : 1 };
  }
  /** Màu của mẩu: màu riêng trong chuỗi, không có thì màu của đối tượng */
  const paint = (e, col, own, doc) => (col == null ? own : doc.paintOf({ type: 'text', layer: e.layer, color: col === 'BYBLOCK' ? e.color : col, tr: e.tr, id: e.id }));
  CAD.MText = { parse, of, parts, paint, masked, mask };
})();
