/* CADIQQ 2D - Đường dẫn nhiều nhánh (MLEADER / MULTILEADER của AutoCAD) và kiểu của nó (MLEADERSTYLE).
   Đối tượng { type: 'mleader', C: số liệu ngữ cảnh theo mã DXF (40 tỉ lệ, 41 cao chữ, 140 mũi tên, 145 khe…), F: thuộc tính ghi đè theo mã DXF,
     p: gốc nội dung, tx: { s: chuỗi MTEXT, p, d: hướng, st: kiểu chữ, F } hoặc bk: { n: khối, p, sc, rot, F }, at: thuộc tính khối [{ t: nhãn, v }],
     L: các cụm đường dẫn [{ p: điểm nối, d: hướng ra nội dung, k: đoạn ngang, F, ln: [{ pts, F }] }] }.
   Hình dựng đo từ AutoCAD 2027 (EXPLODE): đường từ chân mũi tên tới điểm nối, đoạn ngang tới nội dung, chữ là MTEXT đặt ở mã 12. */
(function (CAD) {
  'use strict';
  const { G, E, M } = CAD, U = (s) => String(s == null ? '' : s).trim().toUpperCase(), num = (v, d) => { const x = parseFloat(v); return isFinite(x) ? x : d; };
  const BYL = -1073741824, BYB = -1056964608; // màu "theo layer", "theo đối tượng" (mã màu thô 32 bit)
  /** Màu thô → màu CADIQQ và ngược lại */
  const colOf = (v) => { const n = Number(v) >>> 0, t = n >>> 24; return t === 0xc2 ? '#' + (n & 0xffffff).toString(16).padStart(6, '0') : t === 0xc3 ? ((n & 0x1ff) === 256 ? 'BYLAYER' : (n & 0x1ff) || 'BYBLOCK') : t === 0xc0 ? 'BYLAYER' : 'BYBLOCK'; };
  const rawOf = (c) => (c === 'BYLAYER' ? BYL : c === 'BYBLOCK' || c == null ? BYB : typeof c === 'string' && c[0] === '#' ? (0xc2000000 | parseInt(c.slice(1), 16)) | 0 : (0xc3000000 | (Math.abs(c) & 0xff)) | 0);

  /* ---------- Đọc từ danh sách mã DXF ---------- */
  const HND = new Set([330, 340, 341, 342, 343, 344, 345]);
  const scal = (g, only) => { const o = {}; for (const [c, v] of g) if (!HND.has(c) && !(c in o) && (!only || only.has(c))) o[c] = num(v, 0); return o; };
  const CTX = new Set([40, 41, 140, 145, 174, 175, 176, 177, 297]), TXF = new Set([42, 43, 44, 45, 170, 90, 171, 172, 91, 141, 92, 291, 292, 173, 293, 142, 143, 294, 295]);
  const at = (g, c) => { const q = g.find((x) => x[0] === c); return q ? q[1] : undefined; }, pt = (g, c, d) => { const x = at(g, c); return x === undefined ? d : { x: num(x, 0), y: num(at(g, c + 10), 0) }; };
  /** R: { style(h), lt(h), blk(h), ts(h), tag(h) } tra tên theo handle */
  function fromRec(rec, R) {
    const g = rec.g, i0 = g.findIndex((q) => q[0] === 300 && /^CONTEXT_DATA/.test(String(q[1]).trim())); if (i0 < 0) return null; let i1 = g.length; const cx = [], Ls = []; let L = null, ln = null;
    for (let i = i0 + 1; i < g.length; i++) {
      const [c, v] = g[i], s = typeof v === 'string' ? v.trim() : v;
      if (ln) { if (c === 305) ln = null; else ln.push(g[i]); } else if (L) { if (c === 303) L = null; else if (c === 304) { ln = []; L.ln.push(ln); } else L.g.push(g[i]); } else if (c === 302 && s === 'LEADER{') { L = { g: [], ln: [] }; Ls.push(L); } else if (c === 301) { i1 = i; break; } else cx.push(g[i]);
    }
    let xe = g.findIndex((q, i) => i > i1 && q[0] === 1001); if (xe < 0) xe = g.length; const rs = g.slice(i1 + 1, xe); if (!Ls.length && at(cx, 304) === undefined && !num(at(cx, 296), 0)) return null;
    const e = { type: 'mleader', C: scal(cx, CTX), F: scal(rs.filter((q) => ![10, 20, 30, 94, 302, 177, 44].includes(q[0]))), p: pt(cx, 10, { x: 0, y: 0 }) }; const nm = (f, h) => { const n = h !== undefined && U(h) !== '0' && R && R[f] ? R[f](U(h)) : null; return n || undefined; }, set = (o, k, v) => { if (v !== undefined && v !== null) o[k] = v; };
    for (const c of [272, 273]) { const v = at(cx, c); if (v !== undefined) e.C[c] = num(v, 9); }
    set(e, 'sn', nm('style', at(rs, 340))); set(e, 'ltn', nm('lt', at(rs, 341))); set(e, 'ah', nm('blk', at(rs, 342))); set(e, 'ts', nm('ts', at(rs, 343))); set(e, 'cb', nm('blk', at(rs, 344))); e.sc = [num(at(rs, 10), 1), num(at(rs, 20), 1), num(at(rs, 30), 1)];
    if (num(at(cx, 290), 0)) { const F = scal(cx, TXF); const h = cx.filter((q) => q[0] === 144).map((q) => num(q[1], 0)); e.tx = { s: String(at(cx, 304) || ''), p: pt(cx, 12, e.p), d: pt(cx, 13, { x: 1, y: 0 }), F }; if (h.length) e.tx.hs = h; if (num(at(cx, 31), 1) < 0) e.tx.nz = -1; set(e.tx, 'st', nm('ts', at(cx, 340))); }
    else if (num(at(cx, 296), 0)) { e.bk = { n: nm('blk', at(cx, 341)) || '', p: pt(cx, 15, e.p), sc: [num(at(cx, 16), 1), num(at(cx, 26), 1), num(at(cx, 36), 1)], rot: num(at(cx, 46), 0), c: num(at(cx, 93), BYL) }; const lh = rs.filter((q) => q[0] === 330), lt = rs.filter((q) => q[0] === 302), li = rs.filter((q) => q[0] === 177), lw = rs.filter((q) => q[0] === 44);
      if (lh.length) e.at = lh.map((q, i) => ({ t: nm('tag', q[1]) || '', v: String((lt[i] || [0, ''])[1]), i: num((li[i] || [0, i + 1])[1], i + 1), w: num((lw[i] || [0, 0])[1], 0) })); }
    const o = pt(cx, 110); if (o) { e.o = o; const X = pt(cx, 111, { x: 1, y: 0 }), Y = pt(cx, 112, { x: 0, y: 1 }); if (X.x !== 1 || X.y || Y.x || Y.y !== 1) { e.ox = X; e.oy = Y; } }
    const pts = (q, c) => { const r = []; for (let i = 0; i < q.length; i++) if (q[i][0] === c) r.push({ x: num(q[i][1], 0), y: q[i + 1] && q[i + 1][0] === c + 10 ? num(q[i + 1][1], 0) : 0 }); return r; };
    /** Chỗ ngắt của một nhánh: 90 thứ tự đoạn, rồi các cặp 11 / 12 → [[đoạn, đầu, cuối]…] */
    const brOf = (z) => { const r = []; let k = 0, a = null; for (let i = 0; i < z.length; i++) { const c = z[i][0], q = { x: num(z[i][1], 0), y: z[i + 1] ? num(z[i + 1][1], 0) : 0 }; if (c === 90) k = q.x; else if (c === 11) a = q; else if (c === 12 && a) { r.push([k, a, q]); a = null; } } return r; };
    e.L = Ls.map((q) => { const l = { p: pt(q.g, 10, e.p), d: pt(q.g, 11, { x: 1, y: 0 }), k: num(at(q.g, 40), 0), F: scal(q.g, new Set([290, 291, 90, 271])), ln: q.ln.map((z) => { const o1 = { pts: pts(z, 10), F: scal(z, new Set([91, 170, 92, 171, 40, 93])) }; set(o1, 'ltn', nm('lt', at(z, 340))); set(o1, 'ah', nm('blk', at(z, 341))); return o1; }) }; l.ln.forEach((o, i) => { const B = brOf(q.ln[i]); if (B.length) o.br = B; }); const a = pts(q.g, 12), b = pts(q.g, 13); if (a.length && a.length === b.length) l.br = a.map((x, i) => [x, b[i]]); return l; });
    return e;
  }

  /* ---------- Ghi thành danh sách mã DXF (đúng thứ tự AutoCAD) ---------- */
  /** H: { style(n), lt(n), blk(n), ts(n), tag(khối, nhãn, thứ tự) } → handle; v13: có mã 295 */
  function toRec(e, H) {
    const o = [], w = (c, v) => o.push([c, v]), P = (c, q, z) => { w(c, q.x); w(c + 10, q.y); w(c + 20, z || 0); }, C = e.C, F = e.F, f = (O, c, d) => w(c, O[c] == null ? d : O[c]), Z = { x: 0, y: 0 };
    w(270, 2); w(300, 'CONTEXT_DATA{'); f(C, 40, 1); P(10, e.p); f(C, 41, 2.5); f(C, 140, 2.5); f(C, 145, 1); f(C, 174, 1); f(C, 175, 1); f(C, 176, 0); f(C, 177, 0);
    if (e.tx) { const t = e.tx, Q = t.F; w(290, 1); w(304, t.s); P(11, Z, t.nz || 1); w(340, H.ts(t.st)); P(12, t.p); P(13, t.d); for (const [c, d] of [[42, 0], [43, 0], [44, 0], [45, 1], [170, 1], [90, BYL], [171, 1], [172, 5], [91, BYL], [141, 0], [92, 0], [291, 0], [292, 0], [173, 0], [293, 0], [142, 0], [143, 0], [294, 0]]) f(Q, c, d); for (const h of t.hs || []) w(144, h); f(Q, 295, 0); w(296, 0); }
    else { w(290, 0); const b = e.bk, h = b && H.blk(b.n); w(296, h ? 1 : 0); if (h) { w(341, h); P(14, Z, 1); P(15, b.p); w(16, b.sc[0]); w(26, b.sc[1]); w(36, b.sc[2]); w(46, b.rot || 0); w(93, b.c == null ? BYL : b.c); const c = Math.cos(b.rot || 0), s = Math.sin(b.rot || 0); for (const v of [c * b.sc[0], -s * b.sc[1], 0, b.p.x, s * b.sc[0], c * b.sc[1], 0, b.p.y, 0, 0, b.sc[2], 0, 0, 0, 0, 1]) w(47, v); } }
    P(110, e.o || Z); P(111, e.ox || { x: 1, y: 0 }); P(112, e.oy || { x: 0, y: 1 }); f(C, 297, 0);
    e.L.forEach((l, i) => {
      w(302, 'LEADER{'); f(l.F, 290, 1); f(l.F, 291, 1); P(10, l.p); P(11, l.d); for (const [a, b] of l.br || []) { P(12, a); P(13, b); } w(90, l.F[90] == null ? i : l.F[90]); w(40, l.k);
      l.ln.forEach((n, j) => { w(304, 'LEADER_LINE{'); for (const q of n.pts) P(10, q); { let k = -1; for (const [s, a, b] of n.br || []) { if (s !== k) w(90, k = s); P(11, a); P(12, b); } } w(91, n.F[91] == null ? j : n.F[91]); if (n.F[170] != null) w(170, n.F[170]); if (n.F[92] != null) w(92, n.F[92]); if (n.F[93] & 4) { const h = H.lt(n.ltn); if (h) w(340, h); } if (n.F[171] != null) w(171, n.F[171]); if (n.F[40] != null) w(40, n.F[40]); { const h = n.ah && H.blk(n.ah); if (h) w(341, h); } if (n.F[93] != null) w(93, n.F[93]); w(305, '}'); });
      f(l.F, 271, 0); w(303, '}');
    });
    f(C, 272, 9); f(C, 273, 9); w(301, '}'); w(340, H.style(e.sn)); f(F, 90, 0); f(F, 170, 1); f(F, 91, BYB); w(341, H.lt(e.ltn || 'BYBLOCK')); f(F, 171, -2); f(F, 290, 1); f(F, 291, 1); f(F, 41, 8); { const h = e.ah && H.blk(e.ah); if (h) w(342, h); } f(F, 42, 2.5); f(F, 172, e.tx ? 2 : e.bk ? 1 : 0); w(343, H.ts(e.ts || (e.tx && e.tx.st)));
    f(F, 173, 1); f(F, 95, 1); f(F, 174, 1); f(F, 175, 0); f(F, 92, BYB); f(F, 292, 0); { const h = (e.cb || e.bk) && H.blk(e.cb || e.bk.n); if (h) w(344, h); } f(F, 93, BYB); const s = e.sc || [1, 1, 1]; w(10, s[0]); w(20, s[1]); w(30, s[2]); f(F, 43, 0); f(F, 176, 0); f(F, 293, 0);
    (e.at || []).forEach((a, i) => { const h = e.bk && H.tag(e.bk.n, a.t, i); if (h) { w(330, h); w(177, a.i || i + 1); w(44, a.w || 0); w(302, a.v); } });
    f(F, 294, 0); f(F, 178, 0); f(F, 179, 1); f(F, 45, 1); f(F, 271, 0); f(F, 272, 9); f(F, 273, 9); f(F, 295, 0); return o;
  }

  /* ---------- Kiểu (MLEADERSTYLE): doc.mls = [{ n, F: theo mã DXF, ts, lt, ah, cb, s: chữ mặc định }] ---------- */
  const DEF = { 179: 2, 170: 2, 171: 1, 172: 0, 90: 2, 40: 0, 41: 0, 173: 1, 91: BYB, 92: -2, 290: 1, 42: 2, 291: 1, 43: 8, 44: 4, 174: 1, 178: 1, 175: 1, 176: 0, 93: BYB, 45: 4, 292: 0, 297: 0, 46: 4, 94: BYB, 47: 1, 49: 1, 140: 1, 293: 1, 141: 0, 294: 1, 177: 0, 142: 1, 295: 0, 296: 0, 143: 3.75, 271: 0, 272: 9, 273: 9, 298: 0 };
  function styleFrom(g, n, R) { const F = scal(g.filter((q) => ![5, 3, 300, 102, 100, 1001].includes(q[0]) && q[0] < 1000)), o = { n, F }, nm = (f, c, k) => { const h = at(g, c), v = h !== undefined && U(h) !== '0' && R[f](U(h)); if (v) o[k] = v; }; const d = at(g, 3), s = at(g, 300); if (d) o.d = String(d); if (s) o.s = String(s); nm('lt', 340, 'ltn'); nm('blk', 341, 'ah'); nm('ts', 342, 'ts'); nm('blk', 343, 'cb'); return o; }
  function styleRec(s, H) {
    const o = [], F = Object.assign({}, DEF, s.F), w = (c, v) => o.push([c, v]), f = (...c) => { for (const x of c) w(x, F[x]); }; f(179, 170, 171, 172, 90, 40, 41, 173, 91); w(340, H.lt(s.ltn || 'BYBLOCK')); f(92, 290, 42, 291, 43); w(3, s.d || s.n); { const h = s.ah && H.blk(s.ah); if (h) w(341, h); } f(44); w(300, s.s || ''); w(342, H.ts(s.ts)); f(174, 178, 175, 176, 93, 45, 292, 297, 46); { const h = s.cb && H.blk(s.cb); if (h) w(343, h); }
    f(94, 47, 49, 140, 293, 141, 294, 177, 142, 295, 296, 143, 271, 272, 273, 298); return o;
  }
  const list = (doc) => (doc.mls && doc.mls.length ? doc.mls : [{ n: 'Standard', F: Object.assign({}, DEF) }]), find = (doc, n) => { const L = list(doc); return L.find((s) => U(s.n) === U(n || doc.cmls)) || L.find((s) => U(s.n) === 'STANDARD') || L[0]; };

  /* ---------- Dựng hình ---------- */
  const okTs = (n) => (n && U(n) !== 'STANDARD' ? n : undefined);
  /** Nội dung chữ → đối tượng MTEXT của CADIQQ */
  // giữ JS: vài phép tính cho từng đường dẫn, trên thuộc tính của đối tượng
  function textOf(e, doc) {
    const t = e.tx; if (!t || !String(t.s).trim()) return null; const F = t.F, h = e.C[41] > 0 ? e.C[41] : 2.5, a = F[171] >= 1 && F[171] <= 9 ? F[171] : 1, q = e.F[175] === 2 ? '\\pxqr;' : e.F[175] === 1 ? '\\pxqc;' : '', s = q + t.s, S = ((doc && doc.syms && doc.syms.ts) || []).find((x) => U(x.n) === (U(t.st) || 'STANDARD')) || {};
    const o = { type: 'text', p: G.copy(t.p), h, rot: Math.atan2(t.d.y, t.d.x), text: CAD.DXF.mtextPlain(s), ha: (a - 1) % 3, va: 3 - Math.floor((a - 1) / 3) === 1 ? 1 : 3 - Math.floor((a - 1) / 3), mt: { s, w: F[43] > 0 ? F[43] : 0, h } }; if (okTs(t.st)) o.style = t.st; if (S.wf > 0 && S.wf !== 1) o.wf = S.wf; if (S.ob) o.ob = S.ob;
    if (t.nz < 0) { o.sk = [-1, 0]; o.rot = Math.atan2(-t.d.y, -t.d.x); } // pháp tuyến ngược: chữ soi gương
    if (F[45] > 0 && F[45] !== 1) o.mt.lsf = F[45]; if (F[170] === 2) o.mt.ls = 2; if (F[291]) { const c = colOf(F[91]); o.mt.bg = { f: F[292] ? 2 : 1, s: F[141] >= 1 ? F[141] : 1.5, c: typeof c === 'number' ? c : 256 }; if (typeof c === 'string' && c[0] === '#') o.mt.bg.tc = parseInt(c.slice(1), 16); } return o;
  }
  const insOf = (e) => { const b = e.bk; if (!b || !b.n) return null; const o = { type: 'insert', name: b.n, p: G.copy(b.p), sx: b.sc[0], sy: b.sc[1], rot: b.rot || 0 }; if (e.at) { o.atts = {}; for (const a of e.at) if (a.t) o.atts[a.t] = a.v; } return o; };
  const extOf = (t, doc) => { const R = t.mt && CAD.MText ? CAD.MText.of(t, doc) : null; if (R) return R; const L = E.textLayout(t); return { x0: Math.min(...L.lines.map((l) => (l.vb ? l.vb[0] : l.x))), x1: Math.max(...L.lines.map((l) => (l.vb ? l.vb[1] : l.x + l.w))), top: L.top, bottom: L.bottom, n: L.lines.length }; };
  /** Cắt đường P tại các chỗ ngắt br = [[đoạn, đầu, cuối]…]; đường bắt đầu ở s0 (chân mũi tên) trên đoạn đầu → các mảnh còn lại */
  // giữ JS: vài phép so cho từng đoạn, chỉ chạy khi đường dẫn có chỗ ngắt
  function cut(P, br, s0) {
    const out = []; let R = [s0]; const end = () => { if (R.length > 1 && R.some((q) => !G.eq(q, R[0], 1e-9))) out.push(R); };
    for (let i = 1; i < P.length; i++) {
      const a = P[i - 1], b = P[i], n = G.dist(a, b); if (n < 1e-12) continue; const u = G.mul(G.sub(b, a), 1 / n), t = (q) => Math.max(0, Math.min(n, G.dot(G.sub(q, a), u))), from = i === 1 ? t(s0) : 0;
      const g = br.filter((q) => q[0] === i - 1).map((q) => [t(q[1]), t(q[2])].sort((x, y) => x - y)).filter((q) => q[1] > from && q[1] - q[0] > 1e-9).sort((x, y) => x[0] - y[0]);
      for (const [x, y] of g) { if (x > from) R.push(G.add(a, G.mul(u, x))); end(); R = [G.add(a, G.mul(u, y))]; } if (!G.eq(R[R.length - 1], b, 1e-9)) R.push(b);
    }
    end(); return out;
  }
  /** Các phần (chưa phá khối): nét, mũi tên (kích thước chỉ có hình), chữ, tham chiếu khối */
  // giữ JS: ghép nét, mũi tên, chữ từ số liệu của một đường dẫn, kết quả được nhớ; spline, chữ, mũi tên đã tính bằng Rust
  function pieces(e, doc, whole) { // whole: bỏ qua các chỗ ngắt (phá khối, tìm giao)
    const own = {}; for (const k of ['layer', 'lt', 'lw', 'lts', 'tr', 'clipP', 'bk0']) if (e[k] !== undefined) own[k] = e[k]; const col = (v) => { const c = colOf(v); return c === 'BYBLOCK' ? e.color : c; }, out = [], F = e.F, asz0 = e.C[140] > 0 ? e.C[140] : (F[42] || 0) * (F[45] || 1), typ0 = F[170] == null ? 1 : F[170], c0 = F[91], lw0 = F[171] >= 0 ? F[171] / 100 : null;
    const line = (type, o, c, l) => { const x = Object.assign({}, own, { type, color: col(c) }, o); if (l != null) x.lw = l; if (e.ltn && !/^BY(BLOCK|LAYER)$/i.test(e.ltn)) x.lt = e.ltn; return x; };
    for (const l of e.L) {
      const land = l.F[291] !== 0 && F[291] !== 0 && l.k > 0 && typ0 === 1;
      for (const n of l.ln) {
        const b = n.F[93] || 0, typ = b & 1 ? n.F[170] : typ0; if (!typ || !n.pts.length) continue; const c = b & 2 ? n.F[92] : c0, asz = b & 16 ? n.F[40] : asz0, P = [...n.pts, l.p].map((q) => ({ x: q.x, y: q.y })).filter((q, i, A) => !i || !G.eq(q, A[i - 1], 1e-9)); if (P.length < 2) continue;
        const lw = b & 8 && n.F[171] >= 0 ? n.F[171] / 100 : lw0, u = G.norm(G.sub(P[0], P[1])), an = (b & 32 ? n.ah : e.ah) || 'closed'; let g = null; const Q = P.slice();
        if (asz > 0 && !/^_?NONE$/i.test(an) && G.dist(P[0], P[1]) >= 2 * asz * (1 - 1e-9)) { g = { lines: [], arcs: [], arrows: [], texts: [] }; Q[0] = G.sub(P[0], G.mul(u, E.Arrows.put(g, E.Arrows.isBlk(an) ? an : 'closed', doc, asz, P[0], u) * asz)); }
        let s = null; if (typ === 2 && Q.length > 2) s = CAD.Curves.fitAcad(Q, { t0: G.sub(Q[1], Q[0]), t1: G.sub(Q[Q.length - 1], Q[Q.length - 2]) }); if (!s && n.br && n.br.length && !whole) { for (const R of cut([...n.pts, l.p], n.br, Q[0])) out.push(line('pline', { pts: R.map((q) => ({ x: q.x, y: q.y, b: 0 })), closed: false }, c, lw)); } else out.push(line(s ? 'spline' : 'pline', s || { pts: Q.map((q) => ({ x: q.x, y: q.y, b: 0 })), closed: false }, c, lw));
        if (g && g.lines.length + g.arcs.length + g.arrows.length) { const x = line('dim', { dt: 'ldr', bg: g }, c, lw); delete x.lt; x.bsig = E.dimSig(x); out.push(x); }
      }
      if (land) for (const R of cut([l.p, G.add(l.p, G.mul(l.d, l.k))], whole ? [] : (l.br || []).map((q) => [0, ...q]), l.p)) out.push(line('line', { p1: G.copy(R[0]), p2: G.copy(R[R.length - 1]) }, c0, lw0));
    }
    const t = textOf(e, doc);
    if (t) {
      const y = Object.assign({}, own, t, { color: col(e.tx.F[90]) }); delete y.lt; out.push(y); const R = extOf(t, doc), r = t.rot, at2 = (x, z) => G.add(t.p, G.rot({ x: t.sk ? -x : x, y: z }, { x: 0, y: 0 }, r)), gp = e.C[145] || 0;
      if (F[292]) { const a = R.x0 - gp, b = R.x1 + gp, lo = R.bottom + 0.25 * t.h - descOf(t.text) * t.h - gp, hi = R.top + gp; out.push(line('pline', { pts: [at2(a, lo), at2(b, lo), at2(b, hi), at2(a, hi)].map((q) => Object.assign(q, { b: 0 })), closed: true }, c0, lw0)); }
      else for (const l of e.L) { const k = l.d.x * t.p.x + l.d.y * t.p.y >= l.d.x * l.p.x + l.d.y * l.p.y ? F[173] : F[95]; if (k === 5 || k === 6 || k === 8) { const en = G.add(l.p, G.mul(l.d, l.k)); out.push(line('line', { p1: en, p2: G.add(en, G.mul(l.d, R.x1 - R.x0 + gp)) }, c0, lw0)); } } // gạch dưới nối tiếp đoạn ngang
    }
    const i = insOf(e); if (i && doc && doc.blocks && doc.blocks[U(i.name)]) out.push(Object.assign({}, own, i, { color: col(e.bk.c == null ? BYL : e.bk.c) })); return out;
  }
  /** Phần chữ thò dưới chân dòng cuối (đo với Arial trong AutoCAD): khung quanh chữ ôm đúng nét chữ */
  function descOf(s) { const l = String(s).split('\n').pop().normalize('NFD'); return /[gjpqy()[\]{}|@]/.test(l) ? 0.294 : /\u0323/.test(l) ? 0.26 : /[,;]/.test(l) ? 0.2 : /[Q_$]/.test(l) ? 0.12 : 0; }
  const memo = new WeakMap();
  /** Các phần để vẽ (khối đã phá thành đối tượng con) */
  function parts(e, doc) {
    doc = doc || CAD.curDoc; const sv = CAD.SHX ? CAD.SHX.ver() : 0, key = JSON.stringify([e, sv, (doc && doc.blockVer) || 0]), c = memo.get(e); if (c && c.key === key && c.doc === doc) return c.v;
    let v; try { v = pieces(e, doc).flatMap((x) => (x.type === 'insert' ? CAD.Leader.flat(CAD.Blocks.expand(x, doc), doc) : [x])); } catch (err) { v = []; } if (e.id != null) for (const x of v) x.id = e.id; memo.set(e, { key, doc, v }); return v;
  }

  /* ---------- gắn vào hệ thống đối tượng ---------- */
  const is = (e) => e.type === 'mleader', b0 = Object.assign({}, E), LP = CAD.Leader.parts, uni = (b, q) => { if (G.bboxValid(q)) { G.bboxAdd(b, { x: q.minx, y: q.miny }); G.bboxAdd(b, { x: q.maxx, y: q.maxy }); } };
  const bwf = (e) => e.type === 'fcf' && !!e.bw; // khung dung sai soi gương: vẽ bằng ảnh lật của các nét, chữ
  CAD.Leader.split = (e) => is(e) || bwf(e) || ((e.ldr || e.af) && e.type === 'pline');
  CAD.Leader.parts = (e, doc) => (is(e) ? parts(e, doc) : bwf(e) ? E.explode(e, doc).map((x) => Object.assign(x, { id: e.id }, e.clipP ? { clipP: e.clipP } : null)) : LP(e, doc)); CAD.Leader.is = (e) => is(e) || !!(e.ldr && e.type === 'pline');
  CAD.Leader.flat = (xs, doc) => (xs.some((x) => x.ldr || x.af || is(x) || bwf(x)) ? xs.flatMap((x) => ((x.ldr || x.af || is(x) || bwf(x)) && CAD.Leader.parts(x, doc)) || [x]) : xs);
  E.tess = (e, doc) => (is(e) ? parts(e, doc).flatMap((x) => E.tess(x, doc)) : b0.tess(e, doc));
  E.bbox = (e, doc) => { if (!is(e)) return b0.bbox(e, doc); const b = G.bboxEmpty(); for (const x of parts(e, doc)) uni(b, E.bbox(x, doc)); for (const l of e.L) { G.bboxAdd(b, l.p); for (const n of l.ln) for (const q of n.pts) G.bboxAdd(b, q); } return b; };
  E.hitDist = (e, p, doc) => (is(e) ? Math.min(Infinity, ...parts(e, doc).map((x) => E.hitDist(x, p, doc))) : b0.hitDist(e, p, doc));
  E.prims = (e, doc) => (is(e) ? parts(e, doc).flatMap((x) => (x.type === 'text' || x.type === 'dim' ? [] : E.prims(x, doc))) : b0.prims(e, doc));
  const verts = (e) => e.L.flatMap((l) => l.ln.flatMap((n) => n.pts));
  E.snapPts = (e, doc) => { if (!is(e)) return b0.snapPts(e, doc); const s = { end: [], mid: [], cen: [], qua: [], node: [], ins: [G.copy(e.tx ? e.tx.p : e.bk ? e.bk.p : e.p)] }; for (const l of e.L) { s.end.push(G.copy(l.p), G.add(l.p, G.mul(l.d, l.k))); for (const n of l.ln) { const P = [...n.pts, l.p]; P.forEach((q, i) => { if (i < P.length - 1) { s.end.push(G.copy(q)); s.mid.push(G.mid(q, P[i + 1])); } }); } } return s; };
  // điểm nắm: các đỉnh đường dẫn, điểm nối của từng cụm, chỗ nội dung, cuối đoạn ngang (kéo dài, rút ngắn)
  E.grips = (e, doc) => (is(e) ? [...verts(e).map(G.copy), ...e.L.map((l) => G.copy(l.p)), G.copy(e.tx ? e.tx.p : e.bk ? e.bk.p : e.p), ...lands(e).map((i) => G.add(e.L[i].p, G.mul(e.L[i].d, e.L[i].k)))] : b0.grips(e, doc));
  /** Dời nội dung cùng các điểm nối, đầu mũi tên đứng yên */
  const shift = (e, d) => { const f = (q) => ({ x: q.x + d.x, y: q.y + d.y }); e.p = f(e.p); if (e.tx) e.tx = Object.assign({}, e.tx, { p: f(e.tx.p) }); if (e.bk) e.bk = Object.assign({}, e.bk, { p: f(e.bk.p) }); e.L = e.L.map((l) => Object.assign({}, l, { p: f(l.p), ln: l.ln.map((n) => (n.br ? Object.assign({}, n, { br: undefined }) : n)) }, l.br ? { br: undefined } : {})); return e; };
  E.moveGrip = (e, i, p, doc) => {
    if (!is(e)) return b0.moveGrip(e, i, p, doc); const V = verts(e); if (i < V.length) { let k = i; e.L = e.L.map((l) => Object.assign({}, l, { ln: l.ln.map((n) => { const q = n.pts, a = k; k -= q.length; return a >= 0 && a < q.length ? Object.assign({}, n, { pts: q.map((z, j) => (j === a ? { x: p.x, y: p.y } : z)), br: undefined }) : n; }) })); if (i === 0) e.o = { x: p.x, y: p.y }; return e; }
    const z = i - V.length - e.L.length - 1; if (z >= 0) { const c = lands(e)[z]; return c == null ? e : stretch(e, c, Math.max(1e-6, G.dot(G.sub(p, e.L[c].p), e.L[c].d))); }
    return shift(e, G.sub(p, E.grips(e, doc)[i]));
  };
  // giữ JS: vài phép tính cho từng đường dẫn, trên thuộc tính của đối tượng
  E.transform = (e, m) => {
    if (!is(e)) return b0.transform(e, m); const det = m[0] * m[3] - m[1] * m[2], k = Math.sqrt(Math.abs(det)) || 1, P = (q) => { const z = M.apply(m, q); return { x: z.x, y: z.y }; }, D = (q) => G.norm(M.vec(m, q)), mul = (O, cs) => { const o = Object.assign({}, O); for (const c of cs) if (o[c]) o[c] *= k; return o; };
    if (e.tx) {
      const t = e.tx, F = mul(t.F, [43, 44, 142, 143]); let p = P(t.p), d = D(t.d), nz = t.nz;
      if (det < 0 && E.exact()) nz = nz < 0 ? 1 : -1; // đúng phép lật: chữ soi gương theo
      else if (det < 0 && nz < 0) { const q = textOf(e, CAD.curDoc); if (q) { E.transform(q, m); p = q.p; d = { x: -Math.cos(q.rot), y: -Math.sin(q.rot) }; F[171] = (3 - (q.va || 3)) * 3 + (q.ha || 0) + 1; } }
      else if (det < 0) { // lật: chữ vẫn đọc được — giữ chỗ khung chữ, đổi mép canh khi chữ quay đầu
        const T = textOf(e, CAD.curDoc), R = T && extOf(T, CAD.curDoc); if (d.x < -1e-9 || (Math.abs(d.x) <= 1e-9 && d.y < 0)) d = { x: -d.x, y: -d.y };
        if (R) { const u0 = t.d, v0 = { x: -u0.y, y: u0.x }, cx = (R.x0 + R.x1) / 2, cy = (R.top + R.bottom) / 2, C0 = P({ x: t.p.x + u0.x * cx + v0.x * cy, y: t.p.y + u0.y * cx + v0.y * cy }), rev = G.dot(D(t.d), d) < 0, a = F[171] || 1, h = (a - 1) % 3; if (rev && h !== 1) { F[171] = a + (h === 0 ? 2 : -2); e.F = Object.assign({}, e.F); if (e.F[175] === 0 || e.F[175] === 2) e.F[175] = 2 - e.F[175]; } const x = (rev && h !== 1 ? -cx : cx) * k, y = cy * k, v = { x: -d.y, y: d.x }; p = { x: C0.x - d.x * x - v.x * y, y: C0.y - d.y * x - v.y * y }; }
      }
      F[42] = Math.atan2(d.y, d.x); e.tx = Object.assign({}, t, { p, d, F }, nz === t.nz ? {} : { nz }, t.hs ? { hs: t.hs.map((x) => x * k) } : {});
    }
    if (e.bk) { const b = e.bk, u = D({ x: Math.cos(b.rot || 0), y: Math.sin(b.rot || 0) }); e.bk = Object.assign({}, b, { p: P(b.p), rot: det < 0 ? b.rot || 0 : Math.atan2(u.y, u.x), sc: b.sc.map((x) => x * k) }); }
    e.p = P(e.p); if (e.o) e.o = P(e.o); if (e.ox) { e.ox = D(e.ox); e.oy = D(e.oy); } e.C = mul(e.C, [40, 41, 140, 145]); e.F = mul(e.F, [45]);
    e.L = e.L.map((l) => Object.assign({}, l, { p: P(l.p), d: D(l.d), k: l.k * k, ln: l.ln.map((n) => Object.assign({}, n, { pts: n.pts.map(P), F: mul(n.F, [40]) }, n.br ? { br: n.br.map((z) => [z[0], P(z[1]), P(z[2])]) } : {})) }, l.br ? { br: l.br.map((z) => z.map(P)) } : {})); return e;
  };
  /** Phá vỡ: chữ của đường dẫn giữ trường, như AutoCAD */
  const keepFld = (e, o, doc) => { const F = CAD.Field, t = F && editOf(e, doc); if (!t || !t.fld || !o.mt.s.endsWith(t.mt.s)) return; const f = t.fld.f, a = o.mt.s.slice(0, o.mt.s.length - t.mt.s.length), q = F.kind(f) === '_text' ? F.join(a + F.code(f), f.k || [], true) : F.join(a + '%<\\_FldIdx 0>%', [f], true); o.fld = { t: CAD.Tbl.textOf(o), f: q }; };
  E.explode = (e, doc) => (is(e) ? pieces(e, doc, true).flatMap((x) => { if (x.type === 'dim') return E.explode(x, doc); const o = JSON.parse(JSON.stringify(x)); delete o.id; if (o.type === 'text' && o.mt && e.fld) keepFld(e, o, doc); return [o]; }) : b0.explode(e, doc));
  E.TYPE_NAMES.mleader = 'Đường dẫn nhiều nhánh (Mleader)';

  /* ---------- Tạo, sửa ---------- */
  /** Đặt nội dung cạnh cuối đoạn ngang của cụm đầu; right: chữ nằm bên phải */
  // giữ JS: vài phép tính cho từng đường dẫn, trên thuộc tính của đối tượng
  function place(e, doc) {
    const l = e.L[0], right = l.d.x >= 0, en = G.add(l.p, G.mul(l.d, l.F[291] ? l.k : 0)), g = e.C[145] || 0, sg = right ? 1 : -1;
    if (e.tx) {
      e.tx = Object.assign({}, e.tx, { F: Object.assign({}, e.tx.F, { 171: right !== e.tx.nz < 0 ? 1 : 3 }), p: { x: en.x + sg * g, y: en.y }, d: { x: e.tx.nz < 0 ? -1 : 1, y: 0 } }); const T = textOf(e, doc), R = T ? extOf(T, doc) : { x0: 0, x1: 0, top: 0, bottom: 0 }, h = e.C[41], k = right ? e.F[173] : e.F[95], H = Math.max(h, -R.bottom - 0.25 * h);
      const up = k === 0 ? 0 : k === 2 ? H / 2 : k === 3 ? H - h / 2 : k === 4 ? H : k === 5 ? H + g : k === 6 || k === 7 ? h + g : k === 8 ? H + g : h / 2; e.tx.p.y = en.y + up; e.p = { x: right ? en.x : en.x - (R.x1 - R.x0) - 2 * g, y: en.y };
    } else if (e.bk) { e.bk = Object.assign({}, e.bk, { p: G.copy(en) }); const i = insOf(e), b = doc && doc.blocks[U(i.name)] ? E.bbox(i, doc) : null; if (b && G.bboxValid(b) && e.F[176] !== 1) { const cx = (b.minx + b.maxx) / 2, cy = (b.miny + b.maxy) / 2, w = b.maxx - b.minx; e.bk.p = { x: 2 * en.x - cx + sg * w / 2, y: 2 * en.y - cy }; e.p = { x: right ? en.x : en.x - w, y: en.y }; } else e.p = G.copy(en); }
    return e;
  }
  /** o: { pts: từ đầu mũi tên tới điểm nối, style, s: chuỗi MTEXT | blk, atts, typ, dog: dài đoạn ngang riêng (0: không có) } */
  // giữ JS: vài phép tính cho từng đường dẫn, trên thuộc tính của đối tượng
  function create(doc, o) {
    const S = find(doc, o.style), F = Object.assign({}, DEF, S.F), k = F[142] > 0 ? F[142] : 1, n = o.pts.length, q = o.pts[n - 1], pr = o.pts[n - 2] || q, right = q.x >= pr.x, typ = o.typ == null ? F[173] : o.typ, dl = o.dog == null ? F[43] * k : o.dog, dog = (o.dog == null ? F[291] : o.dog > 0) && typ !== 2 ? 1 : 0, L = CAD.Syms ? CAD.Syms.curText(doc) : null, ts = S.ts || (L && L.n);
    const e = { type: 'mleader', sn: S.n, C: { 40: k, 41: F[45] * k, 140: F[44] * k, 145: F[42] * k, 174: F[174], 175: F[178], 176: 0, 177: 0, 297: 0, 272: 9, 273: 9 }, F: { 90: (typ === F[173] ? 0 : 1) | (o.dog == null ? 0 : o.dog > 0 ? 192 : 64), 170: typ, 91: F[91], 171: F[92], 290: F[290], 291: dog, 41: dl / k, 42: F[44], 172: 0, 173: F[174], 95: F[178], 174: F[175], 175: 0, 92: F[93], 292: F[292], 93: F[94], 43: 0, 176: F[177], 293: 0, 294: 0, 178: 0, 179: 1, 45: k, 271: 0, 272: 9, 273: 9, 295: 0 }, p: G.copy(q), o: G.copy(o.pts[0]), sc: [1, 1, 1],
      L: [{ p: { x: q.x, y: q.y }, d: { x: right ? 1 : -1, y: 0 }, k: dl, F: { 290: 1, 291: dog, 90: 0, 271: 0 }, ln: [{ pts: o.pts.slice(0, -1).map((z) => ({ x: z.x, y: z.y })), F: { 91: 0 } }] }] };
    if (S.ah) e.ah = S.ah; if (S.ltn) e.ltn = S.ltn; if (okTs(ts)) e.ts = ts;
    if (o.blk) { e.F[172] = 1; e.bk = { n: o.blk, p: G.copy(q), sc: [F[47] * k, F[49] * k, F[140] * k], rot: 0, c: BYL }; e.cb = o.blk; e.sc = [F[47], F[49], F[140]]; if (o.atts) e.at = Object.entries(o.atts).map(([t, v], i) => ({ t, v: String(v), i: i + 1, w: 0 })); }
    else if (o.s) { e.F[172] = 2; e.tx = { s: String(o.s).replace(/^\\pxq[lcr];/, ''), p: G.copy(q), d: { x: 1, y: 0 }, F: { 42: 0, 43: o.w > 0 ? o.w : 0, 44: 0, 45: 1, 170: 1, 90: F[93], 171: 1, 172: 5, 91: BYL, 141: 0, 92: 0, 291: 0, 292: 0, 173: 0, 293: 0, 142: 0, 143: 0, 294: 0, 295: 0 } }; if (okTs(ts)) e.tx.st = ts; }
    return place(e, doc);
  }
  /** Số trống nhỏ nhất cho nhánh mới, như AutoCAD (bỏ nhánh thì số của nó để trống) */
  const freeNo = (e) => { const S = new Set(e.L.flatMap((q) => q.ln.map((z) => z.F[91] || 0))); let k = 0; while (S.has(k)) k++; return k; };
  /** Ràng buộc góc của kiểu (mã 40, 41: radian) → số lần 15° như AutoCAD: 1–6, 12 (nằm ngang); 0: góc bất kỳ */
  const angNo = (v) => { const n = Math.floor(v / (Math.PI / 12) + 1e-6); return (n >= 1 && n <= 6) || n === 12 ? n : 0; };
  /** Thêm một nhánh có đầu mũi tên ở p: cùng phía với cụm sẵn có thì nối vào đó, khác phía thì mở cụm ở mép bên kia */
  // giữ JS: vài phép tính cho từng đường dẫn, trên thuộc tính của đối tượng
  function addLine(e, p, doc) {
    const b = contentBox(e, doc), c = (b.minx + b.maxx) / 2, d = p.x < c ? 1 : -1; let l = e.L.find((q) => (q.d.x >= 0 ? 1 : -1) === d); const n = { pts: [{ x: p.x, y: p.y }], F: { 91: freeNo(e) } };
    if (l) { e.L = e.L.map((q) => (q === l ? Object.assign({}, q, { ln: [...q.ln, n] }) : q)); return e; } const l0 = e.L[0], k = l0 ? l0.k : (e.F[41] || 0) * (e.F[45] || 1), g = e.C[145] || 0, y = l0 ? l0.p.y : (b.miny + b.maxy) / 2, on = e.F[291] ? k : 0; l = { p: { x: d > 0 ? b.minx - (e.tx ? g : 0) - on : b.maxx + (e.tx ? g : 0) + on, y }, d: { x: d, y: 0 }, k, F: { 290: 1, 291: e.F[291] ? 1 : 0, 90: e.L.length, 271: 0 }, ln: [n] }; e.L = [...e.L, l]; return e;
  }
  /** Bật, tắt chữ soi gương, khung chữ đứng yên */
  function setBack(e, on, doc) {
    const T = e.tx && textOf(e, doc); if (!T || E.backward(T) === !!on) return e; const c = E.textCorners(T), q = G.mid(c[0], c[2]), u = e.tx.d, k = 2 * G.dot(G.sub(q, e.tx.p), u);
    e.tx = Object.assign({}, e.tx, { p: G.add(e.tx.p, G.mul(u, k)), d: { x: -u.x, y: -u.y }, nz: on ? -1 : 1 }); return e;
  }
  const contentBox = (e, doc) => { const t = textOf(e, doc), i = insOf(e), b = t ? E.bbox(t, doc) : i ? E.bbox(i, doc) : null; return b && G.bboxValid(b) ? b : { minx: e.p.x, maxx: e.p.x, miny: e.p.y, maxy: e.p.y }; };
  /** Bỏ nhánh gần p nhất; false: chỉ còn một nhánh */
  function dropLine(e, p) {
    let best = null; e.L.forEach((l, i) => l.ln.forEach((n, j) => { const P = [...n.pts, l.p]; for (let k = 1; k < P.length; k++) { const d = G.distToSeg(p, P[k - 1], P[k]); if (!best || d < best.d - 1e-12) best = { d, i, j }; } })); if (!best || e.L.reduce((a, l) => a + l.ln.length, 0) < 2) return false;
    e.L = e.L.map((l, i) => (i === best.i ? Object.assign({}, l, { ln: l.ln.filter((_, j) => j !== best.j) }) : l)).filter((l) => l.ln.length); return true;
  }
  /** Đường dẫn có nội dung đặt ở c (góc trên trái); đầu mũi tên giữ chỗ, nối vào mép gần nó */
  function putAt(e, c, doc) { for (let i = 0; i < 2; i++) { const b = contentBox(e, doc); shift(e, { x: c.x - b.minx, y: c.y - b.maxy }); if (!i) CAD.MLeader.reside(e, doc); } return e; }
  /** Ràng buộc góc: điểm p quanh a theo bội số của góc w (radian; 0: tự do), giữ hình chiếu lên hướng gần nhất */
  function snapAng(a, p, w) { if (!(w > 0)) return p; const t = Math.round(G.ang(a, p) / w) * w, u = { x: Math.cos(t), y: Math.sin(t) }, k = G.dot(G.sub(p, a), u); return { x: a.x + u.x * k, y: a.y + u.y * k }; }
  /** Nhánh gần p nhất: { i: cụm, j: nhánh, k: đoạn, d: khoảng cách, v: đỉnh gần nhất (-1: đầu mũi tên hoặc điểm nối) } */
  function nearLine(e, p) { let b = null; e.L.forEach((l, i) => l.ln.forEach((n, j) => { const P = [...n.pts, l.p]; for (let k = 0; k + 1 < P.length; k++) { const d = G.distToSeg(p, P[k], P[k + 1]); if (!b || d < b.d - 1e-12) b = { i, j, k, d }; } })); if (b) { const P = e.L[b.i].ln[b.j].pts; b.v = -1; let m = Infinity; for (let k = 1; k < P.length; k++) { const d = G.dist(p, P[k]); if (d < m) { m = d; b.v = k; } } } return b; }
  const mapLine = (e, i, j, fn) => { e.L = e.L.map((l, a) => (a === i ? Object.assign({}, l, { ln: l.ln.map((n, c) => (c === j ? fn(n) : n)) }) : l)); return e; }, withBr = (n, B) => { const o = Object.assign({}, n); if (B.length) o.br = B; else delete o.br; return o; };
  /** Thêm đỉnh q vào đoạn k của nhánh j, cụm i; bỏ đỉnh v. Khe ở các đoạn khác giữ nguyên */
  const addVertex = (e, i, j, k, q) => mapLine(e, i, j, (n) => withBr(Object.assign({}, n, { pts: [...n.pts.slice(0, k + 1), { x: q.x, y: q.y }, ...n.pts.slice(k + 1)] }), (n.br || []).filter((b) => b[0] !== k).map((b) => (b[0] > k ? [b[0] + 1, b[1], b[2]] : b))));
  const dropVertex = (e, i, j, v) => mapLine(e, i, j, (n) => withBr(Object.assign({}, n, { pts: n.pts.filter((_, a) => a !== v) }), (n.br || []).filter((b) => b[0] !== v && b[0] !== v - 1).map((b) => (b[0] > v ? [b[0] - 1, b[1], b[2]] : b))));
  const LBIT = { typ: [1, 170], col: [2, 92], ltn: [4], lw: [8, 171], asz: [16, 40], ah: [32] };
  /** Thuộc tính riêng của một nhánh (typ loại, col màu, asz cỡ mũi tên, ah ký hiệu đầu); v undefined: theo cả đường dẫn */
  function setLine(e, i, j, key, v, doc) { if (key === 'ah' && v && doc) E.Arrows.define(doc, v); /* lưu tệp cần khối mũi tên */ const [bit, c] = LBIT[key]; return mapLine(e, i, j, (n) => { const F = Object.assign({}, n.F), o = Object.assign({}, n, { F }), on = v !== undefined; F[93] = on ? (F[93] || 0) | bit : (F[93] || 0) & ~bit; if (c) { if (on) F[c] = key === 'col' ? rawOf(v) : v; else delete F[c]; } else if (on) o[key] = v; else delete o[key]; if (key === 'typ' && v !== undefined && v !== 1) delete o.br; return o; }); }
  /** Thuộc tính đang áp dụng cho nhánh: { own: có đặt riêng, v } */
  function lineProp(e, i, j, key) { const n = e.L[i].ln[j], own = !!((n.F[93] || 0) & LBIT[key][0]), c = LBIT[key][1]; return { own, v: own ? (key === 'col' ? colOf(n.F[c]) : c ? n.F[c] : n[key] || (key === 'ah' ? 'closed' : undefined)) : key === 'col' ? colOf(e.F[91]) : key === 'typ' ? e.F[170] : key === 'asz' ? e.C[140] : key === 'ah' ? e.ah || 'closed' : undefined }; }
  /** Kéo dài đoạn ngang của cụm i tới độ dài v: điểm nối đứng yên, nội dung và các cụm khác dời theo */
  function stretch(e, i, v) { const l = e.L[i], p = l.p; shift(e, G.mul(l.d, v - l.k)); e.L = e.L.map((x, a) => (a === i ? Object.assign({}, x, { p: G.copy(p), k: v }) : x)); if (e.L.length === 1) e.F = Object.assign({}, e.F, { 41: v / (e.F[45] || 1), 90: (e.F[90] || 0) | 128 }); return e; }
  const lands = (e) => (e.F[291] !== 0 && (e.F[170] == null || e.F[170] === 1) ? e.L.map((l, i) => i).filter((i) => e.L[i].F[291] !== 0 && e.L[i].k > 0) : []);
  /** Sửa nội dung chữ từ đối tượng chữ t (hộp soạn): giữ mép phía đường dẫn */
  function setText(e, t) { const s = t.mt ? t.mt.s : String(t.text).replace(/[\\{}]/g, '\\$&').replace(/\n/g, '\\P'); e.tx = Object.assign({}, e.tx, { s: s.replace(/^\\pxq[lcr];/, ''), F: Object.assign({}, e.tx.F, { 43: t.mt && t.mt.w > 0 ? t.mt.w : 0 }) }); return setFld(e, t); }
  /** Trường của đối tượng chữ t (ô soạn) chuyển sang đường dẫn; không có thì bỏ trường cũ */
  function setFld(e, t) { const q = t.fld, F = CAD.Field, B = CAD.Tbl; delete e.fld; if (q && F && e.tx && q.t === B.textOf(t)) { const one = F.kind(q.f) !== '_text', f = one ? q.f : F.join(F.code(q.f).replace(/^\\pxq[lcr];/, ''), q.f.k || [], 'ml'); if (F.show(f) === e.tx.s) e.fld = { t: B.textOf(e), f }; } return e; }
  /** Đối tượng chữ để sửa trong ô soạn: bỏ mã căn lề của đường dẫn, mang theo trường */
  function editOf(e, doc) { const t = textOf(e, doc); if (!t) return null; t.layer = e.layer; t.color = e.color; const q = /^\\pxq[lcr];/.exec(t.mt.s); if (q) t.mt.s = t.mt.s.slice(q[0].length); if (e.fld && e.fld.t === CAD.Tbl.textOf(e) && t.mt.s === e.tx.s) { const F = CAD.Field, ok = (f) => F.show(f) === e.tx.s; let f = e.fld.f; if (!ok(f)) f = F.evaluate(doc, f, {}); /* AutoCAD lưu trường của đường dẫn có khi thiếu chữ đã tính: tính lại */ if (ok(f)) t.fld = { t: CAD.Tbl.textOf(t), f }; } return t; }
  /** Đổi độ dài đoạn ngang: điểm nối dời, nội dung đứng yên */
  function setDogleg(e, v) { e.F = Object.assign({}, e.F, { 41: v / (e.F[45] || 1) }); e.L = e.L.map((l) => Object.assign({}, l, { p: G.add(l.p, G.mul(l.d, l.k - v)), k: v, br: undefined, ln: l.ln.map((n) => (n.br ? Object.assign({}, n, { br: undefined }) : n)) })); return e; }
  /** Gán kiểu: dựng lại số liệu theo kiểu, giữ đường dẫn, nội dung và chỗ đặt */
  function restyle(e, name, doc) {
    const l0 = e.L[0], s = find(doc, name), n = l0 && l0.ln[0]; e.sn = s.n; if (!n) return e; const q = create(doc, { pts: [...n.pts, l0.p], style: s.n, ...(e.tx ? { s: e.tx.s, w: e.tx.F[43] } : e.bk ? { blk: e.bk.n } : {}) });
    e.C = Object.assign({}, e.C, q.C); e.F = Object.assign({}, e.F, q.F, { 172: e.F[172], 175: e.F[175] }); for (const k of ['ah', 'ltn', 'ts']) if (q[k]) e[k] = q[k]; else delete e[k]; if (e.bk) { e.bk = Object.assign({}, e.bk, { sc: q.bk.sc }); e.sc = q.sc; } if (e.tx) { e.tx = Object.assign({}, e.tx, { F: Object.assign({}, e.tx.F, { 90: q.tx ? q.tx.F[90] : e.tx.F[90] }) }); if (q.ts) e.tx.st = q.ts; else delete e.tx.st; }
    const k = q.L[0].k; e.L = e.L.map((l) => Object.assign({}, l, { k, F: Object.assign({}, l.F, { 291: q.F[291] }) })); if (e.L.length === 1 && (l0.d.x === 1 || l0.d.x === -1) && l0.d.y === 0) place(e, doc); return e;
  }
  /** Lưu các kiểu, đặt kiểu hiện hành; đối tượng dùng kiểu vừa sửa được dựng lại */
  function setStyles(doc, L, cur) {
    const old = new Map(list(doc).map((s) => [U(s.n), JSON.stringify([Object.assign({}, DEF, s.F), s.ts, s.ah, s.cb, s.ltn])])), ch = new Set(L.filter((s) => old.has(U(s.n)) && old.get(U(s.n)) !== JSON.stringify([Object.assign({}, DEF, s.F), s.ts, s.ah, s.cb, s.ltn])).map((s) => U(s.n)));
    for (const s of L) if (s.ah) E.Arrows.define(doc, s.ah); doc.mls = L; doc.cmls = cur; if (ch.size) for (const e of [...doc.model, ...doc.layouts.flatMap((l) => l.ents)]) if (is(e) && ch.has(U(e.sn))) { if (doc.touch) doc.touch(e); restyle(e, e.sn, doc); }
  }
  CAD.MLeader = { is, setBack, setDogleg, restyle, setStyles, fromRec, toRec, styleFrom, styleRec, DEF, list, find, pieces, parts, textOf, insOf, descOf, contentBox, cut, create, place, addLine, dropLine, setText, putAt, snapAng, angNo, nearLine, addVertex, dropVertex, setLine, lineProp, setFld, editOf, stretch, shift, colOf, rawOf, BYL, BYB };
})(globalThis.CAD = globalThis.CAD || {});
