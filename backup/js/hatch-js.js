/* CADIQQ - Dò đường bao mặt cắt, nối khe hở, đường mẫu bằng JavaScript (js/hatch.js tới bản 1.6.161), nay ở rust/glkern/src/hb.rs, gap.rs, hat.rs.
   Chỉ để đối chiếu trong tests/run.js: CAD.HatchJS. Dùng cho phần mềm: CAD.Hatch.findBoundary.js = CAD.HatchJS.findIn */
(function (CAD) {
  'use strict';
  const G = CAD.G, E = CAD.E, H = CAD.Hatch, J = CAD.HatchJS = {}, { patOf, polys, loopArea } = H._, inside = H.inside, primsOf = (e, doc) => E.prims(e, doc), findBoundary = H.findBoundary;
  function gapLinksOf(ents, tol, doc) {
    const P = [], V = new Map(), key = (p) => Math.round(p.x * 1e5) + ',' + Math.round(p.y * 1e5), lim = findBoundary.MAXP;
    for (const e of ents) for (const q of primsOf(e, doc)) { if (q.k === 'C') { P.push(q); continue; } if (q.k === 'L' && G.dist(q.a, q.b) < 1e-9) continue; P.push(q); if (P.length > lim) return []; }
    const endsOf = (q) => (q.k === 'L' ? [q.a, q.b] : [G.polar(q.c, q.a1, q.r), G.polar(q.c, q.a2, q.r)]);
    P.forEach((q, i) => { if (q.k !== 'C') endsOf(q).forEach((p, s) => { const k = key(p); if (V.has(k)) V.set(k, null); else V.set(k, { p, i, s, near: [] }); }); });
    let D = [...V.values()].filter(Boolean); if (!D.length) return [];
    // nét gần mỗi đầu: lưới ô cho các đầu, từng nét chỉ xét các đầu quanh nó
    const W = 2 * tol, g = 4 * tol, cell = new Map(), ck = (x, y) => x + ',' + y; for (const d of D) { const k = ck(Math.floor(d.p.x / g), Math.floor(d.p.y / g)); if (!cell.has(k)) cell.set(k, []); cell.get(k).push(d); }
    const bbox = (q) => (q.k === 'L' ? { x0: Math.min(q.a.x, q.b.x), x1: Math.max(q.a.x, q.b.x), y0: Math.min(q.a.y, q.b.y), y1: Math.max(q.a.y, q.b.y) } : { x0: q.c.x - q.r, x1: q.c.x + q.r, y0: q.c.y - q.r, y1: q.c.y + q.r });
    P.forEach((q, i) => {
      const b = bbox(q), X0 = Math.floor((b.x0 - W) / g), X1 = Math.floor((b.x1 + W) / g), Y0 = Math.floor((b.y0 - W) / g), Y1 = Math.floor((b.y1 + W) / g), hit = (d) => { if (d.i !== i && d.p.x >= b.x0 - W && d.p.x <= b.x1 + W && d.p.y >= b.y0 - W && d.p.y <= b.y1 + W) d.near.push(i); };
      if ((X1 - X0 + 1) * (Y1 - Y0 + 1) > cell.size) { for (const L of cell.values()) L.forEach(hit); } else for (let x = X0; x <= X1; x++) for (let y = Y0; y <= Y1; y++) (cell.get(ck(x, y)) || []).forEach(hit);
    });
    const closest = (q, p) => { // điểm gần p nhất trên nét q
      if (q.k === 'L') { const v = G.sub(q.b, q.a), t = Math.max(0, Math.min(1, G.dot(G.sub(p, q.a), v) / G.dot(v, v))); return G.lerp(q.a, q.b, t); }
      const a = G.ang(q.c, p); if (q.k === 'C' || G.angOnArc(a, q.a1, q.a2, 1e-9)) return G.polar(q.c, a, q.r); const [u, w] = endsOf(q); return G.dist(p, u) < G.dist(p, w) ? u : w;
    };
    const eps = 1e-6 * tol, along = (q, p, o) => (q.k === 'L' ? G.dist(p, o) : q.r * Math.abs(((G.ang(q.c, p) - G.ang(q.c, o) + 3 * Math.PI) % G.TAU + G.TAU) % G.TAU - Math.PI)); // khoảng cách dọc theo nét
    /** Phần kéo dài của đầu d thêm một đoạn len */
    const ext = (d, len) => { const q = P[d.i]; if (q.k === 'L') { const o = d.s ? q.a : q.b, u = G.norm(G.sub(d.p, o)); return { k: 'L', a: d.p, b: G.add(d.p, G.mul(u, len)) }; } const w = Math.min(len / q.r, Math.max(0, G.TAU - G.sweep(q.a1, q.a2) - 1e-9)); return d.s ? { k: 'A', c: q.c, r: q.r, a1: q.a2, a2: q.a2 + w } : { k: 'A', c: q.c, r: q.r, a1: q.a1 - w, a2: q.a1 }; };
    const dir = (d) => { const q = P[d.i]; if (q.k === 'L') return G.norm(G.sub(d.p, d.s ? q.a : q.b)); const n = G.norm(G.sub(d.p, q.c)); return d.s ? { x: -n.y, y: n.x } : { x: n.y, y: -n.x }; };
    // bỏ đầu nằm trên nét khác, và mẩu thừa ngắn vượt quá chỗ giao
    D = D.filter((d) => !d.near.some((i) => G.dist(closest(P[i], d.p), d.p) <= Math.max(eps, 1e-7) || E.primInt(P[d.i], P[i]).some((x) => along(P[d.i], d.p, x) <= W && G.dist(x, d.p) > eps)));
    const byI = new Map(); for (const d of D) { if (!byI.has(d.i)) byI.set(d.i, []); byI.get(d.i).push(d); } const live = new Set(D), C = [], e0 = 1e-6 * (tol + 1);
    const at = (p) => { // đầu nét còn lơ lửng nằm ngay tại p
      const x0 = Math.floor((p.x - e0) / g), x1 = Math.floor((p.x + e0) / g), y0 = Math.floor((p.y - e0) / g), y1 = Math.floor((p.y + e0) / g);
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (const f of cell.get(ck(x, y)) || []) if (live.has(f) && G.dist(f.p, p) <= e0) return f; return undefined;
    };
    for (const d of D) {
      const X = ext(d, W), u = dir(d); const others = d.near.flatMap((i) => byI.get(i) || []).filter((f) => f.i !== d.i); // hai đầu của cùng một cung: để hở, như AutoCAD
      const facing = (f) => { const v = dir(f), w = G.sub(f.p, d.p); return G.dot(u, v) < -1 + 1e-9 && Math.abs(u.x * w.y - u.y * w.x) <= 1e-6 * (tol + 1); };
      let best = null; const cand = (x, f) => { const c = along(P[d.i], d.p, x); if (c > eps && c <= W * (1 + 1e-9) && (!best || c < best.c)) best = { c, x, f }; };
      for (const i of d.near) { for (const x of E.primInt(X, P[i])) cand(x, at(x)); if (P[i].k !== 'C') for (const e of endsOf(P[i])) if (G.dist(closest(X, e), e) <= 1e-6 * (tol + 1)) cand(e, at(e)); }
      if (best && !(best.f && facing(best.f) && best.c > tol * (1 + 1e-9))) C.push({ w: 0.45 * best.c, use: best.f ? [d, best.f] : [d], seg: [[d, best.x]] });
      for (const f of others) {
        const l = G.dist(d.p, f.p); if (l <= tol * (1 + 1e-9) && l > eps) C.push({ w: l, use: [d, f], line: [d.p, f.p] });
        if (l <= W * Math.SQRT2 && f !== d) for (const x of E.primInt(ext(d, tol * (1 + 1e-9)), ext(f, tol * (1 + 1e-9)))) { const c = along(P[d.i], d.p, x) + along(P[f.i], f.p, x); if (c > eps) C.push({ w: 0.45 * c, use: [d, f], seg: [[d, x], [f, x]] }); }
      }
      for (const i of d.near) { const x = closest(P[i], d.p), l = G.dist(x, d.p); if (l > eps && l <= tol * (1 + 1e-9) && !at(x)) C.push({ w: 1.5 * l, use: [d], line: [d.p, x] }); }
    }
    const used = new Set(), out = []; const ln = (a, b) => out.push({ type: 'line', layer: '0', p1: { x: a.x, y: a.y }, p2: { x: b.x, y: b.y } });
    for (const c of C.map((x, i) => [x, i]).sort((a, b) => a[0].w - b[0].w || a[1] - b[1]).map((x) => x[0])) {
      if (c.use.some((d) => used.has(d))) continue; c.use.forEach((d) => used.add(d)); if (c.line) { ln(...c.line); continue; }
      for (const [d, x] of c.seg) { const q = P[d.i]; if (G.dist(d.p, x) <= 1e-9) continue; if (q.k === 'L') ln(d.p, x); else out.push({ type: 'arc', layer: '0', c: { x: q.c.x, y: q.c.y }, r: q.r, a1: d.s ? q.a2 : G.normAng(G.ang(q.c, x)), a2: d.s ? G.normAng(G.ang(q.c, x)) : q.a1 }); }
    }
    return out;
  }
  function findIn(doc, pt, ents, opt) {
    const outer = opt && opt.outer && opt.outer.length ? opt.outer : null; // mặt cắt liên kết: vùng phải có đủ các đối tượng bao ngoài cũ
    // 1. Thu thập nguyên thủy
    const prims = [];
    for (const e of ents) for (const P0 of primsOf(e, doc)) {
      const P = Object.assign({}, P0, { src: e.id });
      if (P.k === 'L') { if (G.dist(P.a, P.b) > 1e-9) prims.push(P); }
      else if (P.k === 'C') prims.push({ k: 'A', c: P.c, r: P.r, a1: 0, a2: G.TAU, full: true, src: e.id });
      else prims.push(P);
    }
    const pb = prims.map((P) => P.k === 'L' ? { minx: Math.min(P.a.x, P.b.x), maxx: Math.max(P.a.x, P.b.x), miny: Math.min(P.a.y, P.b.y), maxy: Math.max(P.a.y, P.b.y) } : { minx: P.c.x - P.r, maxx: P.c.x + P.r, miny: P.c.y - P.r, maxy: P.c.y + P.r });
    // 2. Cắt tại giao điểm
    const cuts = prims.map(() => []);
    const tol = 1e-7;
    const pair = (i, j) => { // i < j: cùng thứ tự đối số như vòng lặp gốc
      const a = pb[i], b = pb[j]; if (a.maxx < b.minx - tol || b.maxx < a.minx - tol || a.maxy < b.miny - tol || b.maxy < a.miny - tol) return;
      const Pi = prims[i].full ? { k: 'C', c: prims[i].c, r: prims[i].r } : prims[i];
      const Pj = prims[j].full ? { k: 'C', c: prims[j].c, r: prims[j].r } : prims[j];
      for (const p of E.primInt(Pi, Pj)) { cuts[i].push(p); cuts[j].push(p); }
    };
    // Quét theo x: chỉ xét các cặp có khung bao chồng nhau (trước đây xét mọi cặp: elip / spline chia hàng trăm đoạn → hàng trăm triệu cặp).
    // Cùng các cặp được tính giao như vòng lặp gốc; thứ tự điểm cắt khác nhưng sau đó chỉ dùng tham số đã sắp xếp → kết quả như cũ.
    const fin = pb.every((b) => isFinite(b.minx) && isFinite(b.maxx) && !Number.isNaN(b.miny) && !Number.isNaN(b.maxy));
    if (!fin || J.brute) { for (let i = 0; i < prims.length; i++) for (let j = i + 1; j < prims.length; j++) pair(i, j); }
    else {
      const ord = prims.map((_, i) => i).sort((i, j) => pb[i].minx - pb[j].minx);
      for (let a = 0; a < ord.length; a++) {
        const i = ord[a], mx = pb[i].maxx;
        for (let b = a + 1; b < ord.length; b++) { const j = ord[b]; if (mx < pb[j].minx - tol) break; if (i < j) pair(i, j); else pair(j, i); }
      }
    }
    const edges = [];
    prims.forEach((P, i) => {
      if (P.k === 'L') {
        const d = G.sub(P.b, P.a), L2 = G.dot(d, d);
        const ts = [0, 1, ...cuts[i].map((p) => G.dot(G.sub(p, P.a), d) / L2)].filter((t) => t >= -1e-9 && t <= 1 + 1e-9).sort((a, b) => a - b);
        for (let k = 0; k + 1 < ts.length; k++) if (ts[k + 1] - ts[k] > 1e-9) edges.push({ k: 'L', a: G.lerp(P.a, P.b, ts[k]), b: G.lerp(P.a, P.b, ts[k + 1]), src: P.src });
      } else {
        const sw = P.full ? G.TAU : G.sweep(P.a1, P.a2);
        let ts = cuts[i].map((p) => G.normAng(G.ang(P.c, p) - P.a1)).filter((t) => t <= sw + 1e-9);
        if (!P.full) ts.push(0, sw);
        ts = ts.sort((a, b) => a - b).filter((t, k, arr) => k === 0 || t - arr[k - 1] > 1e-9);
        if (P.full) {
          if (!ts.length) ts = [0];
          for (let k = 0; k < ts.length; k++) { const s = ts[k], e = k + 1 < ts.length ? ts[k + 1] : ts[0] + G.TAU; edges.push({ k: 'A', c: P.c, r: P.r, s: P.a1 + s, sw: e - s, src: P.src }); }
        } else for (let k = 0; k + 1 < ts.length; k++) edges.push({ k: 'A', c: P.c, r: P.r, s: P.a1 + ts[k], sw: ts[k + 1] - ts[k], src: P.src });
      }
    });
    const at = (ed, f) => ed.k === 'L' ? G.lerp(ed.a, ed.b, f) : G.polar(ed.c, ed.s + ed.sw * f, ed.r);
    // 3. Đỉnh
    const vk = (p) => Math.round(p.x * 1e5) + ',' + Math.round(p.y * 1e5);
    const verts = new Map(); const vid = (p) => { const k = vk(p); if (!verts.has(k)) verts.set(k, { p, out: [] }); return k; };
    edges.forEach((ed) => { ed.v0 = vid(at(ed, 0)); ed.v1 = vid(at(ed, 1)); });
    // 4. Loại cạnh treo
    // Bóc dần đỉnh bậc ≤ 1 bằng hàng đợi (tuyến tính). Trước đây mỗi vòng bỏ một lớp lá rồi đếm lại cả đồ thị:
    // đa tuyến hở dài hàng chục nghìn đoạn → hàng chục nghìn vòng. Cùng điểm dừng (lõi bậc 2), giữ thứ tự cạnh.
    let alive;
    if (J.oldPrune) { // cách cũ (đối chiếu trong phép thử)
      alive = edges.slice(); let changed = true;
      while (changed) {
        changed = false; const deg = new Map();
        for (const ed of alive) { deg.set(ed.v0, (deg.get(ed.v0) || 0) + 1); deg.set(ed.v1, (deg.get(ed.v1) || 0) + 1); }
        const nx = alive.filter((ed) => deg.get(ed.v0) > 1 && deg.get(ed.v1) > 1);
        if (nx.length !== alive.length) { alive = nx; changed = true; }
      }
    } else {
      const deg = new Map(), inc = new Map(); const dead = new Uint8Array(edges.length);
      edges.forEach((ed, k) => {
        deg.set(ed.v0, (deg.get(ed.v0) || 0) + 1); deg.set(ed.v1, (deg.get(ed.v1) || 0) + 1);
        let a = inc.get(ed.v0); if (!a) inc.set(ed.v0, a = []); a.push(k);
        if (ed.v1 !== ed.v0) { let b = inc.get(ed.v1); if (!b) inc.set(ed.v1, b = []); b.push(k); }
      });
      const q = []; for (const [v, n] of deg) if (n <= 1) q.push(v);
      while (q.length) {
        const v = q.pop();
        for (const k of inc.get(v)) {
          if (dead[k]) continue; dead[k] = 1; const ed = edges[k];
          for (const u of [ed.v0, ed.v1]) { const n = deg.get(u) - 1; deg.set(u, n); if (n === 1 && u !== v) q.push(u); }
        }
      }
      alive = edges.filter((ed, k) => !dead[k]);
    }
    // 5. Nửa cạnh + sắp xếp góc
    const H = [];
    alive.forEach((ed) => {
      const L = ed.k === 'L' ? G.dist(ed.a, ed.b) : ed.r * ed.sw; const f = Math.min(0.01, 1e-3 / Math.max(L, 1e-9) * 10);
      const h0 = { ed, rev: false, from: ed.v0, to: ed.v1, ang: G.ang(at(ed, 0), at(ed, f)) };
      const h1 = { ed, rev: true, from: ed.v1, to: ed.v0, ang: G.ang(at(ed, 1), at(ed, 1 - f)) };
      h0.twin = h1; h1.twin = h0; H.push(h0, h1);
      verts.get(ed.v0).out.push(h0); verts.get(ed.v1).out.push(h1);
    });
    for (const v of verts.values()) v.out.sort((a, b) => a.ang - b.ang);
    const next = (h) => { const out = verts.get(h.to).out; const i = out.indexOf(h.twin); return out[(i - 1 + out.length) % out.length]; };
    // 6. Lần theo các mặt
    const faces = []; const seen = new Set();
    for (const h of H) {
      if (seen.has(h)) continue;
      const cyc = []; let c = h; let guard = 0;
      while (!seen.has(c) && guard++ < 100000) { seen.add(c); cyc.push(c); c = next(c); }
      if (c !== h) continue;
      const loop = []; const pts = []; const src = new Set();
      for (const he of cyc) {
        const ed = he.ed; if (ed.src != null) src.add(ed.src);
        if (ed.k === 'L') { const s = he.rev ? ed.b : ed.a; loop.push({ x: s.x, y: s.y, b: 0 }); pts.push(s); }
        else {
          const nseg = ed.sw > Math.PI ? 2 : 1; const bg = Math.tan(ed.sw / nseg / 4) * (he.rev ? -1 : 1);
          for (let k = 0; k < nseg; k++) { const f = he.rev ? 1 - k / nseg : k / nseg; const s = at(ed, f); loop.push({ x: s.x, y: s.y, b: bg }); }
          const ap = E.arcPts(ed.c, ed.r, ed.s, ed.s + ed.sw); if (he.rev) ap.reverse(); pts.push(...ap.slice(0, -1));
        }
      }
      faces.push({ loop, pts, src, area: loopArea(loop) });
    }
    if (opt && opt.outline) { // chỉ lấy đường bao ngoài của từng cụm nét (mặt có diện tích âm)
      const fs = faces.filter((f) => f.area < -1e-12), ids = new Set(); for (const f of faces) for (const id of f.src) ids.add(id);
      return fs.length ? { loops: fs.map((f) => f.loop), src: ids } : null;
    }
    // 7. Mặt nhỏ nhất chứa điểm
    let best = null;
    const okFace = (f) => !outer || outer.every((id) => f.src.has(id));
    for (const f of faces) if (f.area > 1e-12 && okFace(f) && inside([f.pts], pt) && (!best || f.area < best.area)) best = f;
    if (!best && outer) { // điểm chọn cũ đã ra ngoài: lấy vùng duy nhất có đúng các đối tượng bao ngoài
      const c = faces.filter((f) => f.area > 1e-12 && f.src.size === outer.length && okFace(f)); if (c.length === 1) best = c[0];
    }
    if (!best) return null;
    // 8. Đảo: đường bao ngoài (CW) của các thành phần nằm trong
    const twin = (f) => f.pts.length === best.pts.length && Math.abs(f.area + best.area) <= 1e-6 * best.area; // chính biên ngoài lần theo chiều ngược: sai số làm tròn có thể cho diện tích nhỏ hơn chút ít
    const isl0 = faces.filter((f) => f.area < -1e-12 && -f.area < best.area && !twin(f) && inside([best.pts], f.pts[0]) && (outer || !inside([f.pts], pt))
      && f.pts.every((p) => inside([best.pts], p) || best.pts.some((q) => G.eq(p, q, 1e-6))));
    const isl = isl0.filter((f) => !isl0.some((g) => g !== f && -g.area > -f.area && inside([g.pts], f.pts[0])));
    const loops = [best.loop, ...isl.map((f) => f.loop)];
    const src = new Set(best.src); for (const f of isl) for (const id of f.src) src.add(id);
    const ptsBox = G.bboxEmpty(); for (const p of best.pts) G.bboxAdd(ptsBox, p); // khung của vùng (đảo nằm trong) — cho findBoundary dò theo khung
    const res = { loops, src: [...src], outer: [...best.src], area: best.area + isl.reduce((s, f) => s + f.area, 0) };
    Object.defineProperty(res, 'ptsBox', { value: ptsBox, enumerable: false });
    if (isl.length < isl0.length) { const D = isl0.filter((f) => !isl.includes(f)), ds = new Set(); for (const f of D) for (const id of f.src) if (!src.has(id)) ds.add(id); res.deep = { loops: D.map((f) => f.loop), src: [...ds] }; } // đảo nằm trong đảo (kiểu Normal)
    return res;
  }

  /** Sinh các đường mẫu (vô hạn → giới hạn bởi bbox) */
  function patternLines(h, bb, maxLines = 30000) {
    const fams = patOf(h).f; if (!fams) return [];
    const s = h.scale || 1, A = h.ang || 0, org = h.org || { x: 0, y: 0 };
    const corners = [{ x: bb.minx, y: bb.miny }, { x: bb.maxx, y: bb.miny }, { x: bb.maxx, y: bb.maxy }, { x: bb.minx, y: bb.maxy }];
    const out = [];
    for (const f of fams) {
      const a = G.rad(f[0]) + A; const u = { x: Math.cos(a), y: Math.sin(a) }, n = G.perp(u);
      const o = G.add(org, G.rot({ x: f[1] * s, y: f[2] * s }, { x: 0, y: 0 }, A));
      const dx = f[3] * s, dy = f[4] * s; if (Math.abs(dy) < 1e-9) continue;
      const dashes = f.slice(5).map((v) => v * s);
      const step = G.add(G.mul(u, dx), G.mul(n, dy));
      const tn = corners.map((c) => G.dot(G.sub(c, o), n) / dy);
      const k0 = Math.floor(Math.min(...tn)), k1 = Math.ceil(Math.max(...tn));
      if (k1 - k0 > maxLines) return null;
      for (let k = k0; k <= k1; k++) {
        const base = G.add(o, G.mul(step, k));
        const tu = corners.map((c) => G.dot(G.sub(c, base), u));
        out.push({ base, u, t0: Math.min(...tu), t1: Math.max(...tu), dashes });
      }
      if (out.length > maxLines) return null;
    }
    return out;
  }
  function gradBox(h) {
    const A = h.ang || 0; const u = { x: Math.cos(A), y: Math.sin(A) }, n = G.perp(u);
    let t0 = Infinity, t1 = -Infinity, s0 = Infinity, s1 = -Infinity;
    for (const pts of polys(h)) for (const p of pts) { const t = G.dot(p, u), s = G.dot(p, n); t0 = Math.min(t0, t); t1 = Math.max(t1, t); s0 = Math.min(s0, s); s1 = Math.max(s1, s); }
    return [t0, t1, s0, s1];
  }
  function strokeDist(e, p, doc) {
    if (e.type !== 'insert') return E.hitDist(e, p, doc);
    let d = Infinity;
    for (const q of E.prims(e, doc)) {
      if (q.k === 'L') { d = Math.min(d, G.distToSeg(p, q.a, q.b)); continue; }
      if (q.k === 'C' || G.normAng(G.ang(q.c, p) - q.a1) <= G.sweep(q.a1, q.a2)) d = Math.min(d, Math.abs(G.dist(q.c, p) - q.r));
    }
    return d;
  }
  /** Khe hở lớn nhất giữa các vòng và đối tượng biên của từng vòng */
  function gapOf(h, per, doc) {
    let g = 0; const B = H.bboxOf(h), T = 1e-3 * (B.maxx - B.minx + B.maxy - B.miny);
    h.loops.forEach((l, i) => {
      const os = per[i]; if (H.isText(l) || !os.length || l.length * os.length > 5000) return;
      const far = (p) => { let d = Infinity; for (const o of os) d = Math.min(d, strokeDist(o, p, doc)); return d; };
      l.forEach((p, k) => { const q = l[(k + 1) % l.length]; g = Math.max(g, far(p)); if (!p.b) g = Math.max(g, 2 * far(G.mid(p, q))); });
    });
    return g > T && isFinite(g) ? g * 1.001 : 0;
  }
  Object.assign(J, { gapOf, gapLinksOf, findIn, patternLines, gradBox });
})(globalThis.CAD = globalThis.CAD || {});
