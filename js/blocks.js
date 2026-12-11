/* CADIQQ - Khối (BLOCK / INSERT) và thư viện ký hiệu chuyên ngành */
(function (CAD) {
  'use strict';
  const G = CAD.G, E = CAD.E, M = CAD.M;

  /** Ma trận của một tham chiếu khối: T(p)·R(rot)·S(sx,sy)·T(-base) */
  const insMatrix = (e, blk) => {
    let m = M.translate(-(blk.base ? blk.base.x : 0), -(blk.base ? blk.base.y : 0));
    m = M.mul([e.sx == null ? 1 : e.sx, 0, 0, e.sy == null ? 1 : e.sy, 0, 0], m);
    m = M.mul(M.rotate({ x: 0, y: 0 }, e.rot || 0), m);
    return M.mul(M.translate(e.p.x, e.p.y), m);
  };
  const docOf = (doc) => doc || CAD.curDoc;
  const blockOf = (e, doc) => { const d = docOf(doc); return d && d.blocks ? d.blocks[String(e.name).toUpperCase()] : null; };

  /** Bung khối thành đối tượng trong toạ độ thế giới. flatten=true: bung cả khối lồng nhau */
  const cache = new WeakMap();
  function expand(e, doc, flatten = true, depth = 0) {
    const d = docOf(doc); const blk = blockOf(e, d); if (!blk || depth > 16) return [];
    const sig = `${flatten}|${e.name}|${e.p.x}|${e.p.y}|${e.sx}|${e.sy}|${e.rot}|${e.layer}|${e.color}|${e.lt}|${e.lw}|${d.blockVer || 0}`;
    const c = cache.get(e); if (c && c.sig === sig) return c.ents;
    const m = insMatrix(e, blk); const out = [];
    for (const src of blk.ents) {
      const x = E.transform(E.clone(src), m);
      if (!x.layer || x.layer === '0') x.layer = e.layer;
      if (x.color === 'BYBLOCK') x.color = e.color;
      if (x.lt === 'BYBLOCK') x.lt = e.lt;
      if (x.lw === -2) x.lw = e.lw;
      if (x.type === 'insert' && flatten) { for (const y of expand(x, d, true, depth + 1)) out.push(y); }
      else out.push(x);
    }
    cache.set(e, { sig, ents: out });
    return out;
  }

  /** Khung bao của một đối tượng con đã bung (đối tượng con không bị sửa nên lưu mãi) */
  const cbb = new WeakMap();
  function childBox(x, doc) { let b = cbb.get(x); if (!b) { b = E.bbox(x, doc); cbb.set(x, b); } return b; }
  const boxDist = (b, p) => Math.hypot(Math.max(b.minx - p.x, 0, p.x - b.maxx), Math.max(b.miny - p.y, 0, p.y - b.maxy));

  const base = Object.assign({}, E);
  const emptySnap = () => ({ end: [], mid: [], cen: [], qua: [], node: [], ins: [] });
  E.prims = (e, doc) => e.type === 'insert' ? expand(e, doc).flatMap((x) => E.prims(x, doc)) : base.prims(e, doc);
  E.bbox = (e, doc) => {
    if (e.type !== 'insert') return base.bbox(e, doc);
    const ents = expand(e, doc); const c = cache.get(e); if (c && c.bb) return c.bb;
    let b = G.bboxEmpty(); for (const x of ents) { const xb = childBox(x, doc); if (G.bboxValid(xb)) b = G.bboxUnion(b, xb); }
    if (!G.bboxValid(b)) b = { minx: e.p.x, maxx: e.p.x, miny: e.p.y, maxy: e.p.y };
    if (c) c.bb = b;
    return b;
  };
  E.tess = (e, doc) => e.type === 'insert' ? expand(e, doc).flatMap((x) => E.tess(x, doc)) : base.tess(e, doc);
  E.hitDist = (e, p, doc) => {
    if (e.type !== 'insert') return base.hitDist(e, p, doc);
    let d = Infinity; // bỏ qua đối tượng con có khung bao xa hơn khoảng cách tốt nhất hiện có
    for (const x of expand(e, doc)) { if (boxDist(childBox(x, doc), p) >= d) continue; d = Math.min(d, E.hitDist(x, p, doc)); }
    return d;
  };
  E.crossRect = (e, r, doc) => e.type === 'insert' ? expand(e, doc).some((x) => { const b = childBox(x, doc); return !(b.maxx < r.minx || b.minx > r.maxx || b.maxy < r.miny || b.miny > r.maxy) && E.crossRect(x, r, doc); }) : base.crossRect(e, r, doc);
  E.snapPts = (e, doc) => {
    if (e.type !== 'insert') return base.snapPts(e, doc);
    const s = emptySnap(); s.ins.push(e.p);
    for (const x of expand(e, doc)) { const t = E.snapPts(x, doc); for (const k in s) if (k !== 'ins') for (const q of t[k]) s[k].push(q); }
    return s;
  };
  E.grips = (e, doc) => e.type === 'insert' ? [e.p] : base.grips(e, doc);
  E.moveGrip = (e, i, p) => { if (e.type !== 'insert') return base.moveGrip(e, i, p); e.p = G.copy(p); return e; };
  E.transform = (e, m) => {
    if (e.type !== 'insert') return base.transform(e, m);
    const sx = e.sx == null ? 1 : e.sx, sy = e.sy == null ? 1 : e.sy;
    const xv = M.vec(m, { x: Math.cos(e.rot || 0) * sx, y: Math.sin(e.rot || 0) * sx });
    const k = Math.sqrt(Math.abs(M.det(m)));
    e.p = M.apply(m, e.p); e.rot = G.normAng(Math.atan2(xv.y, xv.x)); e.sx = G.len(xv);
    e.sy = sy * k * (M.det(m) < 0 ? -1 : 1);
    if (sx < 0) { e.sx = -e.sx; e.rot = G.normAng(e.rot + Math.PI); }
    return e;
  };
  E.explode = (e, doc) => e.type === 'insert' ? expand(e, doc, false).map((x) => { const y = E.clone(x); delete y.id; return y; }) : base.explode(e, doc);
  E.TYPE_NAMES.insert = 'Tham chiếu khối (Block)';

  /* ---------- Định nghĩa khối ---------- */
  /** Tạo định nghĩa khối từ các đối tượng (toạ độ thế giới) với điểm gốc */
  function define(doc, name, basePt, ents) {
    const key = name.toUpperCase();
    const list = ents.map((e) => { const c = E.transform(E.clone(e), M.translate(-basePt.x, -basePt.y)); delete c.id; return c; });
    doc.blocks[key] = { name, base: { x: 0, y: 0 }, ents: list };
    doc.blockVer = (doc.blockVer || 0) + 1;
    return doc.blocks[key];
  }
  /** Các khối đang được dùng (kể cả lồng nhau) */
  function usedNames(doc) {
    const used = new Set(); const visit = (list) => { for (const e of list) if (e.type === 'insert') { const k = String(e.name).toUpperCase(); if (!used.has(k)) { used.add(k); const b = doc.blocks[k]; if (b) visit(b.ents); } } };
    visit(doc.allEntities ? doc.allEntities() : doc.entities); return used;
  }
  /** Khối cần ghi khi lưu: mọi khối có tên (như AutoCAD, giữ đến khi PURGE) + khối vô danh còn được dùng, kể cả khối lồng bên trong */
  function keepNames(doc) {
    const keep = usedNames(doc); const visit = (list) => { for (const e of list) if (e.type === 'insert') { const k = String(e.name).toUpperCase(); if (!keep.has(k)) { keep.add(k); const b = doc.blocks[k]; if (b) visit(b.ents); } } };
    for (const [k, b] of Object.entries(doc.blocks)) if (!k.startsWith('*') && b) { keep.add(k); visit(b.ents || []); }
    return keep;
  }
  /** Khối có chứa (trực tiếp/gián tiếp) khối tên name? — chống đệ quy */
  function contains(doc, ents, name, depth = 0) {
    const k = name.toUpperCase(); if (depth > 16) return true;
    return ents.some((e) => e.type === 'insert' && (String(e.name).toUpperCase() === k || (doc.blocks[String(e.name).toUpperCase()] && contains(doc, doc.blocks[String(e.name).toUpperCase()].ents, name, depth + 1))));
  }

  /* ---------- Thư viện ký hiệu (kích thước mm, gốc tại điểm chèn) ---------- */
  const L = (x1, y1, x2, y2) => ({ type: 'line', p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 }, layer: '0', color: 'BYBLOCK', lt: 'BYLAYER', lw: -1 });
  const Ci = (x, y, r) => ({ type: 'circle', c: { x, y }, r, layer: '0', color: 'BYBLOCK', lt: 'BYLAYER', lw: -1 });
  const Ar = (x, y, r, a1, a2) => ({ type: 'arc', c: { x, y }, r, a1: G.rad(a1), a2: G.rad(a2), layer: '0', color: 'BYBLOCK', lt: 'BYLAYER', lw: -1 });
  const Pl = (pts, closed) => ({ type: 'pline', pts: pts.map(([x, y, b]) => ({ x, y, b: b || 0 })), closed, layer: '0', color: 'BYBLOCK', lt: 'BYLAYER', lw: -1 });
  const Tx = (x, y, h, s, ha = 1, va = 2) => ({ type: 'text', p: { x, y }, h, rot: 0, text: s, ha, va, layer: '0', color: 'BYBLOCK', lt: 'BYLAYER', lw: -1 });
  const Ha = (loops, pat, scale) => ({ type: 'hatch', loops: loops.map((l) => l.map(([x, y, b]) => ({ x, y, b: b || 0 }))), pat, scale, ang: 0, layer: '0', color: 'BYBLOCK', lt: 'BYLAYER', lw: -1 });
  const hex = (s) => { const R = s / Math.sqrt(3); return Pl([0, 1, 2, 3, 4, 5].map((k) => [R * Math.cos(k * Math.PI / 3), R * Math.sin(k * Math.PI / 3)]), true); };

  const LIBRARY = {
    // Điện (IEC 60617) — vẽ cho tỉ lệ 1:1, cỡ ký hiệu ~10 mm
    'E-OCAM': { group: 'Điện', d: 'Ổ cắm', ents: [Ar(0, 0, 4, 0, 180), L(-4, 0, 4, 0), L(0, 4, 0, 7)] },
    'E-OCAM-DOI': { group: 'Điện', d: 'Ổ cắm đôi', ents: [Ar(0, 0, 4, 0, 180), L(-4, 0, 4, 0), L(-1.5, 4, -1.5, 7), L(1.5, 4, 1.5, 7)] },
    'E-CONGTAC': { group: 'Điện', d: 'Công tắc 1 cực', ents: [Ci(0, 0, 1.5), L(1.06, 1.06, 6.4, 6.4), L(6.4, 6.4, 8, 4.8)] },
    'E-DEN': { group: 'Điện', d: 'Đèn', ents: [Ci(0, 0, 5), L(-3.54, -3.54, 3.54, 3.54), L(-3.54, 3.54, 3.54, -3.54)] },
    'E-DEN-HUYNHQUANG': { group: 'Điện', d: 'Đèn huỳnh quang', ents: [L(-10, 0, 10, 0), L(-10, -2, -10, 2), L(10, -2, 10, 2)] },
    'E-NOIDAT': { group: 'Điện', d: 'Nối đất', ents: [L(0, 0, 0, -5), L(-4, -5, 4, -5), L(-2.6, -6.5, 2.6, -6.5), L(-1.2, -8, 1.2, -8)] },
    'E-CB': { group: 'Điện', d: 'Aptomat (CB)', ents: [L(0, 0, 0, 4), L(0, 4, 3.5, 10), L(0, 10, 0, 14), L(-1, 3, 1, 5), L(-1, 5, 1, 3)] },
    'E-CAUCHI': { group: 'Điện', d: 'Cầu chì', ents: [Pl([[-1.5, 2], [1.5, 2], [1.5, 10], [-1.5, 10]], true), L(0, 0, 0, 12)] },
    'E-TU': { group: 'Điện', d: 'Tủ điện', ents: [Pl([[-6, -3], [6, -3], [6, 3], [-6, 3]], true), Ha([[[-6, -3], [6, -3], [-6, 3]]], 'SOLID', 1)] },
    // Cơ khí
    'M-DAIOC-M10': { group: 'Cơ khí', d: 'Đai ốc lục giác M10 (S16)', ents: [hex(16), Ci(0, 0, 8 * 0.95), Ci(0, 0, 5), Ar(0, 0, 4.25, 0, 270)] },
    'M-DAIOC-M12': { group: 'Cơ khí', d: 'Đai ốc lục giác M12 (S18)', ents: [hex(18), Ci(0, 0, 9 * 0.95), Ci(0, 0, 6), Ar(0, 0, 5.1, 0, 270)] },
    'M-DAUTAM': { group: 'Cơ khí', d: 'Dấu tâm lỗ', ents: [L(-6, 0, 6, 0), L(0, -6, 0, 6)] },
    'M-DONHAM': { group: 'Cơ khí', d: 'Ký hiệu độ nhám', ents: [L(-3, 5.2, 0, 0), L(0, 0, 6, 10.4), L(6, 10.4, 14, 10.4), Tx(7, 12.5, 2.5, 'Ra 1.6', 1, 0)] },
    'M-CHUAN': { group: 'Cơ khí', d: 'Ký hiệu chuẩn (datum)', ents: [Pl([[-3, 0], [3, 0], [0, 4]], true), Ha([[[-3, 0], [3, 0], [0, 4]]], 'SOLID', 1), L(0, 4, 0, 8), Pl([[-3.5, 8], [3.5, 8], [3.5, 15], [-3.5, 15]], true), Tx(0, 11.5, 3.5, 'A')] },
    // Xây dựng (kích thước thật, mm)
    'A-CUA-900': { group: 'Xây dựng', d: 'Cửa đi 900', ents: [L(0, 0, 0, 900), Ar(0, 0, 900, 0, 90), L(-50, 0, 0, 0), L(900, 0, 950, 0)] },
    'A-CUASO-1200': { group: 'Xây dựng', d: 'Cửa sổ 1200 (tường 220)', ents: [Pl([[0, 0], [1200, 0], [1200, 220], [0, 220]], true), L(0, 90, 1200, 90), L(0, 130, 1200, 130)] },
    'A-COT-400': { group: 'Xây dựng', d: 'Cột 400×400', ents: [Pl([[-200, -200], [200, -200], [200, 200], [-200, 200]], true), Ha([[[-200, -200], [200, -200], [200, 200], [-200, 200]]], 'ANSI31', 20)] },
    'A-TRUC': { group: 'Xây dựng', d: 'Đầu trục định vị', ents: [Ci(0, 0, 400), Tx(0, 0, 300, 'A')] },
    'A-COTCAO': { group: 'Xây dựng', d: 'Ký hiệu cốt cao độ', ents: [Pl([[-150, 150], [150, 150], [0, 0]], true), L(0, 150, 1200, 150), Tx(150, 250, 200, '±0.000', 0, 0)] },
  };
  function fromLibrary(doc, name) {
    const k = String(name).toUpperCase(); const lib = LIBRARY[k]; if (!lib) return null;
    for (const e of lib.ents) if (e.layer !== '0') doc.ensureLayer(e.layer);
    doc.blocks[k] = { name: k, base: { x: 0, y: 0 }, ents: lib.ents.map(E.clone) }; doc.blockVer = (doc.blockVer || 0) + 1;
    return doc.blocks[k];
  }

  CAD.Blocks = { expand, childBox, insMatrix, define, usedNames, keepNames, contains, LIBRARY, fromLibrary };
})(globalThis.CAD = globalThis.CAD || {});
