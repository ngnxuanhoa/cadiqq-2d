/* CADIQQ 2D - Chữ nhiều dòng (MTEXT) có định dạng riêng từng đoạn.
   Đọc chuỗi định dạng của AutoCAD (e.mt.s) và xếp chữ như AutoCAD 2027 (quy tắc đo từ lệnh EXPLODE):
   cỡ, màu, phông, hệ số rộng, độ nghiêng, giãn chữ, gạch dưới / trên / ngang, phân số, căn đoạn, thụt dòng, cột dừng (tab), giãn dòng, tự xuống dòng theo bề rộng khung, cột (tĩnh, động), nền che và khung chữ.
   Đọc chuỗi và xếp chữ bằng Rust (rust/glkern/src/mtx.rs); ở đây: tìm phông, đổi sang đối tượng, đổi toạ độ.
   Kết quả là các mẩu chữ một dòng (đối tượng 'text' tạm) và các nét gạch, nên mọi nơi vẽ dùng chung đường vẽ chữ sẵn có. */
(function () {
  'use strict';
  const CAD = (typeof window !== 'undefined' ? window : globalThis).CAD;
  const E = CAD.E, NARROW = 0.82;

  /** Mã phông \F, \f → { fk: khoá phông (null: phông của kiểu chữ), fnt: phông nét riêng, b, i, nw } */
  function fontOf(arg, base) {
    const p = arg.split('|'), n = p[0].trim(), flag = (c) => p.slice(1).some((x) => x[0] === c && x[1] === '1'); const f = n.split(',');
    if (/\.shx$/i.test(f[0])) { const k = n.toLowerCase(); return k === base.shx ? { rl: false, raw: arg, fk: null, fnt: null, b: false, i: false, nw: 1 } : { rl: false, raw: arg, fk: k, fnt: { f: f[0].trim(), b: (f[1] || '').trim() }, b: false, i: false, nw: 1 }; }
    const F = CAD.Fonts && CAD.Fonts.face(n, flag('b'), flag('i')); if (F) return { raw: arg, fk: 'tt' + F.key, fnt: { f: '', b: '', tt: n, bo: F.b, it: F.i }, b: F.b, i: F.i, nw: 1, rl: true }; // máy có phông: vẽ, đo đúng phông (đậm, nghiêng của chính phông)
    const nw = /narrow|condensed/i.test(n) ? NARROW : 1; return { rl: false, raw: arg, fk: base.shx || nw !== 1 ? 'ttf' + nw : null, fnt: base.shx ? { f: 'arial.ttf', b: '' } : null, b: flag('b'), i: flag('i'), nw };
  }
  const kern = (L, fn) => CAD.Curves.peek(L, fn), utf = (s) => { const L = new Array(s.length); for (let i = 0; i < L.length; i++) L[i] = s.charCodeAt(i); return L; }, strAt = (R, i) => String.fromCharCode(...R.subarray(i + 1, i + 1 + R[i])), chr = (c) => (c ? String.fromCharCode(c) : null);
  const COLS = [() => null, (v) => v, (v) => '#' + [v & 255, (v >> 8) & 255, (v >> 16) & 255].map((q) => q.toString(16).padStart(2, '0')).join(''), () => 'BYLAYER', () => 'BYBLOCK'], NOF = { rl: false, fk: null, fnt: null, b: false, i: false, nw: 1 };
  /** Đọc chuỗi (Rust giữ kết quả cho lần xếp ngay sau) → các phông gặp trong chuỗi */
  function open(src, base) { const R = kern([base.h, base.wf, base.ob, ...utf(src)], 'mtx_parse'), F = []; for (let i = 1; F.length < R[0]; i += R[i] + 1) F.push(strAt(R, i)); return F.map((s) => fontOf(s, base)); }
  /** Bảng định dạng từ vị trí i của R → [các định dạng, vị trí sau bảng] */
  function stOf(R, i, F) { const S = new Array(R[i++]); for (let k = 0; k < S.length; k++, i += 11) S[k] = Object.assign({ h: R[i], col: COLS[R[i + 1]](R[i + 2]), u: !!R[i + 3], o: !!R[i + 4], k: !!R[i + 5], wf: R[i + 6], ob: R[i + 7], tr: R[i + 8], al: R[i + 9] }, F[R[i + 10]] || NOF); return [S, i]; }
  /** Chuỗi định dạng → các đoạn { p: thuộc tính đoạn, it: [{ s, st } | { tab, st } | { a, b, k, st }], st } (cho bộ soạn chữ). base: { h, wf, ob, shx } */
  // giữ JS: phần đọc chuỗi ở rust/glkern/src/mtx.rs, ở đây dựng lại đối tượng
  function parse(src, base) {
    const F = open(src, base), R = kern([], 'mtx_dump'), ps = new Map(), P = []; let [S, i] = stOf(R, 0, F); const str = () => { const s = strAt(R, i); i += R[i] + 1; return s; };
    for (let n = R[i++]; n > 0; n--) {
      const o = { st: S[R[i]], it: [] }; if (R[i + 1]) o.cb = true; const id = R[i + 2], p = { x: !!R[i + 3], i: R[i + 4], l: R[i + 5], r: R[i + 6], t: [], q: chr(R[i + 7]), sp: R[i + 8] ? { k: chr(R[i + 8]), v: R[i + 9] } : null }; let t = R[i + 10]; i += 11; for (; t > 0; t--, i += 2) p.t.push({ k: chr(R[i]), x: R[i + 1] });
      if (!ps.has(id)) ps.set(id, p); o.p = ps.get(id); for (let m = R[i++]; m > 0; m--) { const kd = R[i], st = S[R[i + 1]]; i += 2; if (kd === 1) o.it.push({ tab: true, st }); else if (!kd) o.it.push({ s: str(), st }); else { const k = chr(R[i++]) || '', a = str(), b = str(); o.it.push({ a, b, k, st }); } } P.push(o);
    } return { P };
  }

  /** Đối tượng chữ tạm của một mẩu (để đo và vẽ) */
  const probe = (e, st) => { const q = { type: 'text', h: st.h, wf: st.wf * st.nw, ob: st.ob + (st.i && !st.rl ? 12 : 0), style: e.style }; if (st.fnt) q.fnt = st.fnt; return q; };
  /** Bề rộng chữ phông hệ thống: Rust hỏi lại trong lúc xếp (nhập js_tw ở js/gl.js), chỉ trình duyệt đo được */
  let TW = null; const tw = (s, f, h) => { const q = TW[f + 1]; return CAD.textW ? CAD.textW(q, s, h) : CAD.measureText(s, h); };
  /** Xếp chữ trong hệ của đối tượng (gốc ở điểm đặt, chưa xoay; rust/glkern/src/mtx.rs) → { T: [mẩu chữ], L: [nét gạch], x0, x1, top, bottom } hoặc null (chữ thường: vẽ như cũ) */
  function layout(e, doc) {
    const m = e.mt; if (!m || (m.dir && m.dir !== 1 && m.dir !== 5) || !(e.h > 0) || !e.text) return null; const X = CAD.SHX;
    const bg = m.bg && (m.bg.f & 19) ? m.bg : null, col = m.col && (m.col.t === 1 || m.col.t === 2) && m.col.w > 0 ? m.col : null, V = X.vertOf(e, doc);
    if (!V && !bg && !col && !(m.w > 0) && e.va === 3 && !e.ha && m.ls == null && m.lsf == null && !/[\\{}^\t]/.test(m.s.replace(/\\[P~]/g, ''))) return null; // không có gì để định dạng
    const N = CAD.Native && CAD.Native.mtext(e, doc); if (!N) return null; const S = X.styleOf(e, doc) || {}, fs = V || (X.isShx(S.f) && X.fontOf({ style: e.style }, doc)) ? String(S.f + (S.b ? ',' + S.b : '')).toLowerCase() : null;
    const F = open(N.s, { h: e.h, wf: S.wf > 0 ? S.wf : 1, ob: +S.ob || 0, shx: fs }), c = col || {}, of = (q) => X.wire(V ? X.vertOf(q, doc) : X.fontOf(q, doc), N.s), q0 = { style: e.style }, Q = F.map((f) => (f.fnt ? { style: e.style, fnt: f.fnt } : q0)); TW = [q0, ...Q];
    const R = kern([V ? 1 : 0, e.h, e.ha || 0, e.va || 0, fs ? 1 : 0, m.w > 0 ? m.w : 0, m.ls || 0, m.lsf > 0 ? m.lsf : 1, m.rh || 0, bg ? bg.f : 0, (bg && bg.s) || 0, c.t || 0, c.n || 0, c.H || 0, c.w || 0, c.g || 0, c.a ? 1 : 0, c.f ? 1 : 0, ...(c.h ? [c.h.length, ...c.h.map((h) => h || 0)] : [0]), ...of(q0), F.length, ...F.flatMap((f, i) => [f.fk === null ? 0 : 1, f.b ? 1 : 0, f.i ? 1 : 0, f.nw, f.rl ? 1 : 0, ...of(Q[i])])], 'mtx_layout');
    if (!R.length) throw new Error('mtx_layout'); if (!R[0]) return null; let [st, i] = stOf(R, 8, F); const list = (n, f) => { const o = new Array(R[i++]); for (let k = 0; k < o.length; k++) { o[k] = f(R, i); i += n; } return o; }, four = (r, k) => [r[k], r[k + 1], r[k + 2], r[k + 3]];
    const T = list(0, () => { const t = st[R[i + 2]], o = Object.assign({ x: R[i], y: R[i + 1], text: strAt(R, i + 3), col: t.col, bold: t.b && !t.rl }, probe(e, t)); i += 4 + R[i + 3]; return o; }), L = list(5, (r, k) => ({ x1: r[k], y1: r[k + 1], x2: r[k + 2], y2: r[k + 3], col: st[r[k + 4]].col }));
    const out = { T, L, x0: R[1], x1: R[2], top: R[3], bottom: R[4], n: R[6], cols: R[7] }, B = list(4, four), fr = list(4, four), k = list(3, (r, j) => ({ x: r[j], at: r[j + 1] < 0 ? null : [r[j + 1], r[j + 2]] })); if (V) out.v = true; else out.full = R[5];
    if (col && !V) out.brk = k; if (bg) { out.bg = B; if (bg.f & 16) out.fr = fr; } return out;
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
  CAD.MText = { parse, tw, of, parts, paint, masked, mask };
})();
