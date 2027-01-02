/* CADIQQ - Hệ toạ độ người dùng (UCS) trong mặt phẳng bản vẽ: gốc và góc trục X riêng để gõ toạ độ, vẽ thẳng, đọc toạ độ.
   Lưu ở doc.keep.ucs = { l: [{ n, c }] hệ có tên, c: hệ hiện hành của mô hình, p: của trang giấy }; c: 9 số gốc, trục X, trục Y rồi cao độ, hướng chuẩn (xem pagesetup.js).
   Hệ nghiêng trong không gian (bản vẽ 3D) giữ nguyên trong tệp, không dùng để nhập. Viết bằng JS vì chỉ đổi vài toạ độ ở mỗi lần di chuột. */
(function (CAD) {
  'use strict';
  const G = CAD.G, U = (s) => String(s || '').toUpperCase(), W9 = [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], ID = { o: { x: 0, y: 0 }, a: 0, cs: 1, sn: 0, w: true };
  const side = (d) => (d.curLayout() && !d.vpId ? 'p' : 'c'), rec = (d) => (d.keep && d.keep.ucs) || {}, memo = new WeakMap(), past = new WeakMap();
  const flat = (c) => Math.abs(c[5]) < 1e-9 && Math.abs(c[8]) < 1e-9 && Math.abs(c[3] * c[7] - c[4] * c[6] - 1) < 1e-6;
  const isW = (c) => c.slice(0, 9).every((x, i) => Math.abs(x - W9[i]) < 1e-12);
  /** Hệ đang dùng: { o: gốc, a: góc trục X (rad), cs, sn, w: là hệ gốc của bản vẽ } */
  function cur(d) {
    if (!d || (d.edit && d.edit.kind === 'BEDIT')) return ID; const q = rec(d)[side(d)]; if (!q || isW(q.c) || !flat(q.c)) return ID; let m = memo.get(q);
    if (!m) { let a = Math.atan2(q.c[4], q.c[3]); const k = Math.round(a / (Math.PI / 2)), r = Math.abs(a - k * Math.PI / 2) < 1e-12; if (r) a = k * Math.PI / 2; m = { o: { x: q.c[0], y: q.c[1] }, a, cs: r ? Math.round(Math.cos(a)) : Math.cos(a), sn: r ? Math.round(Math.sin(a)) : Math.sin(a), w: false, n: q.n }; memo.set(q, m); } return m;
  }
  /** Vectơ, điểm: hệ đang dùng ↔ bản vẽ */
  const vw = (u, v) => ({ x: v.x * u.cs - v.y * u.sn, y: v.x * u.sn + v.y * u.cs }), vl = (u, v) => ({ x: v.x * u.cs + v.y * u.sn, y: v.y * u.cs - v.x * u.sn });
  const toW = (u, p) => { if (u.w) return p; const q = vw(u, p); return Object.assign({}, p, { x: u.o.x + q.x, y: u.o.y + q.y }); }, toL = (u, p) => (u.w ? p : Object.assign({}, p, vl(u, { x: p.x - u.o.x, y: p.y - u.o.y })));
  const make = (o, a, z) => { const k = Math.round(a / (Math.PI / 2)), r = Math.abs(a - k * Math.PI / 2) < 1e-12, c = r ? Math.round(Math.cos(a)) + 0 : Math.cos(a), s = r ? Math.round(Math.sin(a)) + 0 : Math.sin(a); return [o.x, o.y, z || 0, c, s, 0, -s + 0, c, 0, 0, 0]; };
  const put = (d, k) => { const K = Object.assign({}, d.keep); if (k && (k.l && k.l.length || k.c || k.p)) K.ucs = k; else delete K.ucs; d.keep = K; };
  const same = (a, b) => a.every((x, i) => i > 8 || Math.abs(x - b[i]) < 1e-12);
  const UC = {
    cur, toW, toL, vw, vl, make,
    raw: (d) => (rec(d)[side(d)] || { n: '', c: W9 }), list: (d) => rec(d).l || [], find: (d, n) => UC.list(d).find((q) => U(q.n) === U(n)), flat: (d) => flat(UC.raw(d).c), isFlat: flat, angOf: (c) => Math.atan2(c[4], c[3]),
    /** Đặt hệ hiện hành (gọi trong commit); n: tên nếu lấy từ danh sách */
    set(d, c, n, back) { const s = side(d), o = UC.raw(d), k = Object.assign({}, rec(d)); if (same(o.c, c) && (o.n || '') === (n || '')) return; if (!back) { const H = past.get(d) || {}; past.set(d, H); (H[s] || (H[s] = [])).push(o); if (H[s].length > 10) H[s].shift(); } if (isW(c) && !n) delete k[s]; else k[s] = { n: n || '', c }; put(d, k); },
    world: (d) => UC.set(d, W9),
    prev(d) { const H = past.get(d), L = H && H[side(d)]; if (!L || !L.length) return false; const q = L.pop(); UC.set(d, q.c, UC.find(d, q.n) ? q.n : '', true); return true; }, hasPrev: (d) => { const H = past.get(d); return !!(H && (H[side(d)] || []).length); },
    save(d, n) { const k = Object.assign({}, rec(d)), L = (k.l || []).slice(), i = L.findIndex((q) => U(q.n) === U(n)), c = UC.raw(d).c.slice(); if (i >= 0) L[i] = { n: L[i].n, c }; else L.push({ n, c }); k.l = L; k[side(d)] = { n: i >= 0 ? L[i].n : n, c }; put(d, k); },
    drop(d, n) { const k = Object.assign({}, rec(d)); k.l = (k.l || []).filter((q) => U(q.n) !== U(n)); if (!k.l.length) delete k.l; for (const s of ['c', 'p']) if (k[s] && U(k[s].n) === U(n)) { if (isW(k[s].c)) delete k[s]; else k[s] = { n: '', c: k[s].c }; } put(d, k); },
    /** Gốc và góc theo đối tượng bấm vào ở p (như tuỳ chọn OBject của AutoCAD). null: không lấy được */
    ofEnt(d, e, p) {
      const near = (a, b) => (G.dist(p, a) <= G.dist(p, b) ? [a, b] : [b, a]), at = (a, b) => (G.dist(a, b) > 1e-12 ? { o: a, a: G.ang(a, b) } : null);
      if (e.type === 'line') return at(...near(e.p1, e.p2)); if (e.type === 'circle') return at(e.c, p); if (e.type === 'arc') return at(e.c, near(G.polar(e.c, e.a1, e.r), G.polar(e.c, e.a2, e.r))[0]);
      if (e.type === 'ellipse') return { o: e.c, a: Math.atan2(e.maj.y, e.maj.x) }; if (e.type === 'pline' && e.pts.length > 1) return at(e.pts[0], e.pts[1]); if (e.type === 'text' || e.type === 'insert') return { o: e.p, a: e.rot || 0 }; if (e.type === 'image') return { o: e.p, a: Math.atan2(e.u.y, e.u.x) };
      if (e.type === 'point') return { o: e.p, a: cur(d).a }; if (e.type === 'dim' && e.p1 && e.p2) return { o: e.tp || G.mid(e.p1, e.p2), a: e.dt === 'linear' ? e.rot || 0 : 0 }; return null;
    },
    /** Góc xoay màn hình của không gian mô hình (PLAN), lưu ở keep.tw; tờ giấy và trình sửa khối không xoay */
    twist: (d) => (d && d.keep && d.keep.tw && !d.curLayout() && !(d.edit && d.edit.kind === 'BEDIT') ? d.keep.tw : 0),
    setTwist(d, a) { const t = G.normAng(a), K = Object.assign({}, d.keep); if (t < 1e-12 || Math.abs(t - G.TAU) < 1e-12) delete K.tw; else K.tw = t; d.keep = K; },
    /** Ràng buộc trực giao, cực theo trục của hệ */
    constrain(u, base, p, ortho, polar, inc) { if (u.w) return CAD.Snap.constrain(base, p, ortho, polar, inc); const r = CAD.Snap.constrain(toL(u, base), toL(u, p), ortho, polar, inc); return r.pt ? { pt: toW(u, r.pt), polarAng: r.polarAng + u.a } : toW(u, r); },
  };
  CAD.UCS = UC;
})(globalThis.CAD = globalThis.CAD || {});
