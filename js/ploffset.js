/* Offset đa tuyến (đoạn thẳng + cung) đúng hình học, nhanh trên đa tuyến dài.
 *  1. Offset từng cạnh (cung co quá tâm → giữ làm đoạn "thô" để bước 3 loại).
 *  2. Nối cạnh kề bằng cung bán kính d quanh đỉnh gốc (đường thô = biên dải rộng d, đầy đủ).
 *  3. Tách đường thô tại điểm tự cắt (quét theo x) và nơi khoảng cách tới đường gốc đi qua d, bỏ phần gần hơn d (lưới băm),
 *     nối phần còn lại; cung nối còn sót giữa hai đoạn thẳng đổi thành góc kéo dài tới giao điểm như AutoCAD (OFFSETGAPTYPE 0).
 *  Kết quả: mảng đa tuyến (có thể nhiều mảnh, như AutoCAD). */
(function (CAD) {
  'use strict';
  const G = CAD.G, TAU = Math.PI * 2;
  const normAng = (a) => { a %= TAU; return a < 0 ? a + TAU : a; };

  /* ----- cạnh: { k:'L', a, b } | { k:'A', c, r, s0, sw (có dấu: + ngược kim đồng hồ), a, b } ----- */
  const arcFrom = (c, r, a, b, dir, swRef) => { // cung tâm c qua a → b theo chiều dir (±1), góc quét gần swRef nhất (có thể âm = đi lùi)
    const s0 = Math.atan2(a.y - c.y, a.x - c.x), s1 = Math.atan2(b.y - c.y, b.x - c.x);
    let u = dir > 0 ? normAng(s1 - s0) : normAng(s0 - s1); // [0, 2π) theo chiều dir
    const ref = Math.abs(swRef);
    if (u > ref / 2 + Math.PI) u -= TAU; // gần với góc quét gốc hơn: lùi lại thay vì vòng gần đủ vòng
    return { k: 'A', c, r, s0, sw: dir * u, a, b };
  };
  const ptAt = (s, t) => (s.k === 'L' ? { x: s.a.x + (s.b.x - s.a.x) * t, y: s.a.y + (s.b.y - s.a.y) * t } : { x: s.c.x + s.r * Math.cos(s.s0 + s.sw * t), y: s.c.y + s.r * Math.sin(s.s0 + s.sw * t) });
  const tanAt = (s, t) => { // hướng đi tại tham số t (chưa chuẩn hoá)
    if (s.k === 'L') return { x: s.b.x - s.a.x, y: s.b.y - s.a.y };
    const a = s.s0 + s.sw * t, k = s.sw >= 0 ? 1 : -1; return { x: -Math.sin(a) * k, y: Math.cos(a) * k };
  };
  const segLen = (s) => (s.k === 'L' ? Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y) : Math.abs(s.sw) * s.r);
  const bboxOf = (s) => {
    if (s.k === 'L') return [Math.min(s.a.x, s.b.x), Math.min(s.a.y, s.b.y), Math.max(s.a.x, s.b.x), Math.max(s.a.y, s.b.y)];
    let x0 = Math.min(s.a.x, s.b.x), y0 = Math.min(s.a.y, s.b.y), x1 = Math.max(s.a.x, s.b.x), y1 = Math.max(s.a.y, s.b.y);
    // điểm cực (0, 90, 180, 270°) nằm trong cung
    for (let q = 0; q < 4; q++) { const ang = q * Math.PI / 2; if (onArcT(s, ang) != null) { const x = s.c.x + s.r * Math.cos(ang), y = s.c.y + s.r * Math.sin(ang); if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
    return [x0, y0, x1, y1];
  };
  /** tham số t ∈ [0,1] của góc ang trên cung (null nếu ngoài cung, dung sai góc tol) */
  function onArcT(s, ang, tol = 1e-12) {
    const sw = Math.abs(s.sw); if (sw < 1e-15) return null;
    let u = s.sw > 0 ? normAng(ang - s.s0) : normAng(s.s0 - ang);
    if (u > TAU - tol) u -= TAU;
    if (u < -tol || u > sw + tol) return null;
    return Math.min(1, Math.max(0, u / sw));
  }
  /** tham số (không giới hạn) của góc trên cung kéo dài: gần khoảng [0, 1] nhất */
  function arcTExt(s, ang) { const sw = Math.abs(s.sw); let u = s.sw > 0 ? normAng(ang - s.s0) : normAng(s.s0 - ang); if (u > sw / 2 + Math.PI) u -= TAU; return u / sw; }

  /* ----- giao điểm (dạng đầy đủ: đường thẳng vô hạn / đường tròn) ----- */
  function fullInts(P, Q) { // → [{ p, t1, t2 }] t theo tham số đoạn/cung kéo dài
    const out = [];
    if (P.k === 'L' && Q.k === 'L') {
      const r = { x: P.b.x - P.a.x, y: P.b.y - P.a.y }, s = { x: Q.b.x - Q.a.x, y: Q.b.y - Q.a.y };
      const den = r.x * s.y - r.y * s.x; const L = Math.hypot(r.x, r.y) * Math.hypot(s.x, s.y);
      if (!(L > 0) || Math.abs(den) <= 1e-12 * L) return out;
      const qp = { x: Q.a.x - P.a.x, y: Q.a.y - P.a.y }; const t = (qp.x * s.y - qp.y * s.x) / den, u = (qp.x * r.y - qp.y * r.x) / den;
      out.push({ p: { x: P.a.x + r.x * t, y: P.a.y + r.y * t }, t1: t, t2: u }); return out;
    }
    if (P.k !== 'L' && Q.k === 'L') return fullInts(Q, P).map((x) => ({ p: x.p, t1: x.t2, t2: x.t1 }));
    if (P.k === 'L') { // đường thẳng – đường tròn
      const dx = P.b.x - P.a.x, dy = P.b.y - P.a.y, fx = P.a.x - Q.c.x, fy = P.a.y - Q.c.y;
      const A = dx * dx + dy * dy, B = 2 * (fx * dx + fy * dy), C = fx * fx + fy * fy - Q.r * Q.r; if (!(A > 0)) return out;
      let disc = B * B - 4 * A * C; const scale = Math.max(B * B, Math.abs(4 * A * C), 1e-300);
      if (disc < 0) { if (disc > -1e-12 * scale) disc = 0; else return out; }
      const sq = Math.sqrt(disc); const ts = disc === 0 ? [-B / (2 * A)] : [(-B - sq) / (2 * A), (-B + sq) / (2 * A)];
      for (const t of ts) { const p = { x: P.a.x + dx * t, y: P.a.y + dy * t }; out.push({ p, t1: t, t2: arcTExt(Q, Math.atan2(p.y - Q.c.y, p.x - Q.c.x)) }); }
      return out;
    }
    // đường tròn – đường tròn
    const dx = Q.c.x - P.c.x, dy = Q.c.y - P.c.y, d = Math.hypot(dx, dy);
    if (!(d > 1e-15 * Math.max(P.r, Q.r))) return out;
    let a = (P.r * P.r - Q.r * Q.r + d * d) / (2 * d); let h2 = P.r * P.r - a * a;
    if (h2 < 0) { if (h2 > -1e-12 * P.r * P.r) h2 = 0; else return out; }
    const h = Math.sqrt(h2); const mx = P.c.x + dx * a / d, my = P.c.y + dy * a / d;
    const pts = h === 0 ? [{ x: mx, y: my }] : [{ x: mx + h * dy / d, y: my - h * dx / d }, { x: mx - h * dy / d, y: my + h * dx / d }];
    for (const p of pts) out.push({ p, t1: arcTExt(P, Math.atan2(p.y - P.c.y, p.x - P.c.x)), t2: arcTExt(Q, Math.atan2(p.y - Q.c.y, p.x - Q.c.x)) });
    return out;
  }
  const TT = 1e-9; // dung sai tham số
  const segInts = (P, Q) => fullInts(P, Q).filter((x) => x.t1 >= -TT && x.t1 <= 1 + TT && x.t2 >= -TT && x.t2 <= 1 + TT);

  /** khoảng cách điểm → cạnh */
  function distTo(s, p) {
    if (s.k === 'L') {
      const dx = s.b.x - s.a.x, dy = s.b.y - s.a.y, L2 = dx * dx + dy * dy;
      let t = L2 > 0 ? ((p.x - s.a.x) * dx + (p.y - s.a.y) * dy) / L2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
      return Math.hypot(p.x - s.a.x - dx * t, p.y - s.a.y - dy * t);
    }
    if (onArcT(s, Math.atan2(p.y - s.c.y, p.x - s.c.x), 1e-12) != null) return Math.abs(Math.hypot(p.x - s.c.x, p.y - s.c.y) - s.r);
    return Math.min(Math.hypot(p.x - s.a.x, p.y - s.a.y), Math.hypot(p.x - s.b.x, p.y - s.b.y));
  }

  /** đa tuyến → cạnh (bỏ cạnh độ dài 0) */
  function segsOf(e) {
    const out = []; const n = e.pts.length; const cnt = e.closed ? n : n - 1;
    for (let i = 0; i < cnt; i++) {
      const p = e.pts[i], q = e.pts[(i + 1) % n];
      if (p.x === q.x && p.y === q.y) continue;
      const a = { x: p.x, y: p.y }, b = { x: q.x, y: q.y };
      if (p.b && Math.abs(p.b) > 1e-9) { const A = G.bulgeArc(p, q, p.b); out.push({ k: 'A', c: A.c, r: A.r, s0: Math.atan2(a.y - A.c.y, a.x - A.c.x), sw: 4 * Math.atan(p.b), a, b }); }
      else out.push({ k: 'L', a, b });
    }
    return out;
  }

  /** Lưới băm các cạnh gốc: hỏi "có cạnh nào gần p hơn R không" */
  function nearIndex(segs, R) {
    let tot = 0; for (const s of segs) tot += segLen(s);
    const h = Math.max(R, tot / Math.max(1, segs.length), 1e-12); const cells = new Map(), big = [];
    const key = (i, j) => i * 73856093 + j * 19349663;
    const BB = new Float64Array(segs.length * 4);
    segs.forEach((s, n) => {
      const b = bboxOf(s); BB[n * 4] = b[0]; BB[n * 4 + 1] = b[1]; BB[n * 4 + 2] = b[2]; BB[n * 4 + 3] = b[3]; const i0 = Math.floor(b[0] / h), i1 = Math.floor(b[2] / h), j0 = Math.floor(b[1] / h), j1 = Math.floor(b[3] / h);
      if ((i1 - i0 + 1) * (j1 - j0 + 1) > 4096) { big.push(s); return; }
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const k = key(i, j); let a = cells.get(k); if (!a) cells.set(k, (a = [])); a.push(n); }
    });
    const stamp = new Int32Array(segs.length); let st = 0;
    return {
      near(p, lim) { // true nếu có cạnh cách p < lim
        for (const s of big) if (distTo(s, p) < lim) return true;
        const i0 = Math.floor((p.x - lim) / h), i1 = Math.floor((p.x + lim) / h), j0 = Math.floor((p.y - lim) / h), j1 = Math.floor((p.y + lim) / h);
        const x0 = p.x - lim, x1 = p.x + lim, y0 = p.y - lim, y1 = p.y + lim; st++;
        for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
          const a = cells.get(key(i, j)); if (!a) continue;
          for (const k of a) {
            if (stamp[k] === st) continue; const s = segs[k]; stamp[k] = st; const o = k * 4;
            if (BB[o] > x1 || BB[o + 2] < x0 || BB[o + 1] > y1 || BB[o + 3] < y0) continue; // hộp bao xa hơn lim
            if (distTo(s, p) < lim) return true;
          }
        }
        return false;
      },
    };
  }

  /** Các cặp cạnh tự cắt (quét theo x trên hộp bao) → cb(i, j) */
  function pairs(segs, cb) {
    const n = segs.length; const bb = segs.map(bboxOf); const ord = Array.from({ length: n }, (_, i) => i).sort((a, b) => bb[a][0] - bb[b][0]);
    const act = [];
    for (const i of ord) {
      const B = bb[i]; let w = 0;
      for (let k = 0; k < act.length; k++) { const j = act[k]; if (bb[j][2] < B[0]) continue; act[w++] = j; if (bb[j][1] <= B[3] && bb[j][3] >= B[1]) cb(Math.min(i, j), Math.max(i, j)); }
      act.length = w; act.push(i);
    }
  }

  /**
   * Offset đa tuyến e một khoảng d về phía điểm side → mảng đa tuyến (rỗng nếu không còn gì)
   */
  function offsetPline(e, d, side) {
    const segs = segsOf(e); if (!segs.length || !(d > 0)) return [];
    const closed = !!e.closed && segs.length > 1;
    // phía: theo cạnh gần điểm side nhất (bên trái chiều đi → s > 0)
    let best = null, bd = Infinity; for (const s of segs) { const x = distTo(s, side); if (x < bd) { bd = x; best = s; } }
    let left;
    if (best.k === 'L') left = (best.b.x - best.a.x) * (side.y - best.a.y) - (best.b.y - best.a.y) * (side.x - best.a.x) > 0;
    else left = (Math.hypot(side.x - best.c.x, side.y - best.c.y) < best.r) === (best.sw > 0);
    const s = left ? d : -d;
    // kích thước bản vẽ → dung sai
    let M = d; for (const g of segs) M = Math.max(M, Math.abs(g.a.x), Math.abs(g.a.y), Math.abs(g.b.x), Math.abs(g.b.y));
    const eps = 1e-9 * M;

    /* 1. offset thô từng cạnh */
    const raw = segs.map((g) => {
      if (g.k === 'L') {
        const dx = g.b.x - g.a.x, dy = g.b.y - g.a.y, L = Math.hypot(dx, dy); const nx = -dy / L * s, ny = dx / L * s;
        return { k: 'L', a: { x: g.a.x + nx, y: g.a.y + ny }, b: { x: g.b.x + nx, y: g.b.y + ny } };
      }
      const r = g.r - s * Math.sign(g.sw); const e0 = g.s0, e1 = g.s0 + g.sw;
      const a = { x: g.c.x + r * Math.cos(e0), y: g.c.y + r * Math.sin(e0) }, b = { x: g.c.x + r * Math.cos(e1), y: g.c.y + r * Math.sin(e1) };
      if (r <= eps) return { k: 'L', a, b, bad: true }; // co quá tâm: đoạn thô (bị loại ở bước 3)
      return { k: 'A', c: g.c, r, s0: e0, sw: g.sw, a, b };
    });

    /* 2. nối cạnh kề */
    const out = []; // cạnh sau khi nối (theo thứ tự)
    const n = raw.length;
    const endT = (x, t) => tanAt(x, t);
    const roundJoin = (V, P, Q, turn, t1) => { // cung tâm V bán kính d từ P tới Q, quay theo chiều turn
      let dir = turn > 0 ? 1 : turn < 0 ? -1 : 0;
      if (!dir) { const m = { x: V.x + t1.x, y: V.y + t1.y }; dir = (P.x - V.x) * (m.y - V.y) - (P.y - V.y) * (m.x - V.x) > 0 ? 1 : -1; } // quay đầu: đi vòng phía trước
      return Object.assign(arcFrom(V, d, P, Q, dir, Math.PI), { j: true }); // j: cung nối (sau khi dọn: đổi thành góc kéo dài nếu hai bên là đoạn thẳng)
    };
    const cur = raw.map((x) => Object.assign({}, x)); // đầu/cuối sẽ chỉnh
    const joins = new Array(n).fill(null); // nối giữa cạnh i và i+1 (cạnh chèn thêm, nếu có)
    const last = closed ? n : n - 1;
    for (let i = 0; i < last; i++) {
      const j = (i + 1) % n; const A = cur[i], B = cur[j];
      const E1 = A.b, S2 = B.a; const V = segs[i].b;
      if (Math.hypot(E1.x - S2.x, E1.y - S2.y) <= eps) { B.a = E1; continue; }
      const t1 = endT(segs[i], 1), t2 = endT(segs[j], 0); const L1 = Math.hypot(t1.x, t1.y), L2 = Math.hypot(t2.x, t2.y);
      const turn = (t1.x * t2.y - t1.y * t2.x) / (L1 * L2), dot = (t1.x * t2.x + t1.y * t2.y) / (L1 * L2);
      if (Math.abs(turn) < 1e-12 && dot > 0) { joins[i] = { k: 'L', a: E1, b: S2 }; continue; } // tiếp tuyến: khe nhỏ
      // mọi góc: cung bán kính d quanh đỉnh gốc (biên đúng của dải rộng d); phần nằm trong (góc lõm) bị loại ở bước 3
      joins[i] = roundJoin(V, E1, S2, turn, { x: t1.x / L1, y: t1.y / L1 });
    }
    const fix = (x, g) => (x.k === 'L' ? { k: 'L', a: x.a, b: x.b } : arcFrom(x.c, x.r, x.a, x.b, g.sw > 0 ? 1 : -1, g.sw));
    for (let i = 0; i < n; i++) { out.push(fix(cur[i], segs[i])); if (joins[i]) out.push(joins[i]); }
    const path = out.filter((x) => segLen(x) > eps);
    if (!path.length) return [];

    /* 3. tách tại điểm tự cắt, bỏ phần quá gần đường gốc, nối lại */
    const m = path.length; const cuts = path.map(() => []); let node = 0;
    const adj = (i, j) => j === i + 1 || (closed && i === 0 && j === m - 1);
    pairs(path, (i, j) => {
      for (const x of segInts(path[i], path[j])) {
        if (adj(i, j)) { // bỏ điểm nối chung
          const sharedEnd = j === i + 1 ? (x.t1 > 1 - 1e-7 && x.t2 < 1e-7) : (x.t1 < 1e-7 && x.t2 > 1 - 1e-7);
          if (sharedEnd) continue;
        }
        const id = node++; cuts[i].push({ t: x.t1, id, p: x.p }); cuts[j].push({ t: x.t2, id, p: x.p });
      }
    });
    // đường hở: tách tại giao với đường tròn bán kính d quanh hai đầu gốc (ranh giới phần quá gần đầu mút)
    const NI = nearIndex(segs, d);
    const circ = (c, r) => ({ k: 'A', c, r, s0: 0, sw: TAU, a: { x: c.x + r, y: c.y }, b: { x: c.x + r, y: c.y } });
    if (!closed) for (const c of [segs[0].a, segs[segs.length - 1].b]) { const C = circ(c, d); for (let i = 0; i < m; i++) for (const x of fullInts(path[i], C)) if (x.t1 > 1e-9 && x.t1 < 1 - 1e-9) cuts[i].push({ t: x.t1, id: node++, p: x.p }); }
    // gộp nút trùng chỗ (giao điểm rơi đúng đỉnh được tìm hai lần với hai cạnh kề)
    const NP = []; for (const cs of cuts) for (const c of cs) NP[c.id] = c.p;
    const root = NP.map((_, i) => i); const find = (i) => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; };
    { const ord = NP.map((_, i) => i).sort((a, b) => NP[a].x - NP[b].x); const tol = Math.max(1e-11 * M, Math.min(10 * eps, 1e-3 * d)); // chỉ gộp sai số số học, không gộp hai giao điểm thật gần nhau
      for (let a = 0; a < ord.length; a++) for (let b = a + 1; b < ord.length && NP[ord[b]].x - NP[ord[a]].x <= tol; b++) if (Math.abs(NP[ord[b]].y - NP[ord[a]].y) <= tol) { const ra = find(ord[a]), rb = find(ord[b]); if (ra !== rb) root[Math.max(ra, rb)] = Math.min(ra, rb); } }
    for (const cs of cuts) for (const c of cs) c.id = find(c.id);
    // chia cạnh tại các tham số cắt; nút (id) là ranh giới giữa các mảnh
    const piece = (g, t0, t1, P0, P1) => (g.k === 'L' ? { k: 'L', a: P0, b: P1 } : { k: 'A', c: g.c, r: g.r, s0: g.s0 + g.sw * t0, sw: g.sw * (t1 - t0), a: P0, b: P1, j: g.j });
    const pieces = []; let curP = { segs: [], n0: -1, n1: -1 }; pieces.push(curP);
    for (let i = 0; i < m; i++) {
      const g = path[i]; const cs = cuts[i].map((c) => ({ t: Math.min(1, Math.max(0, c.t)), id: c.id, p: c.p })).sort((a, b) => a.t - b.t);
      let t0 = 0, P0 = g.a;
      for (const c of cs) {
        if (c.t - t0 > 1e-12) { const x = piece(g, t0, c.t, P0, c.p); if (segLen(x) > eps) curP.segs.push(x); t0 = c.t; P0 = c.p; }
        if (!curP.segs.length && curP.n0 >= 0) { const ra = find(curP.n0), rb = find(c.id); if (ra !== rb) root[Math.max(ra, rb)] = Math.min(ra, rb); continue; } // hai điểm tách trùng chỗ: một nút
        curP.n1 = c.id; curP = { segs: [], n0: c.id, n1: -1 }; pieces.push(curP);
      }
      const x = piece(g, t0, 1, P0, g.b); if (segLen(x) > eps) curP.segs.push(x);
    }
    if (closed && pieces.length > 1) { const f = pieces[0], l = pieces.pop(); f.segs = l.segs.concat(f.segs); f.n0 = l.n0; } // đường kín: mảnh cuối nối vào mảnh đầu
    for (const P of pieces) { if (P.n0 >= 0) P.n0 = find(P.n0); if (P.n1 >= 0) P.n1 = find(P.n1); }
    // hợp lệ: mọi điểm giữa cách đường gốc ≥ d (trừ dung sai)
    const lim = d * (1 - 1e-9) - 1e-12 * M;
    for (const P of pieces) {
      P.ok = P.segs.length > 0 && P.segs.every((x) => !NI.near(ptAt(x, 0.5), lim));
      if (P.ok && P.n0 >= 0 && P.n0 === P.n1) { let L = 0; for (const x of P.segs) L += segLen(x); if (L < 0.01 * d) P.ok = false; } // vòng tí hon ở góc lõm gần thẳng (sai số số học)
    }
    if (CAD.PlOffset && CAD.PlOffset.dbg) CAD.PlOffset.dbg({ path, pieces, raw, segs });
    // nối mảnh hợp lệ qua nút
    const byStart = new Map(); for (const P of pieces) if (P.ok && P.n0 >= 0) { let a = byStart.get(P.n0); if (!a) byStart.set(P.n0, (a = [])); a.push(P); }
    const used = new Set(); const res = [];
    const chainFrom = (P0) => {
      const chain = [P0]; used.add(P0); let P = P0;
      for (;;) {
        if (P.n1 < 0) break;
        const nx = (byStart.get(P.n1) || []).find((q) => !used.has(q));
        if (!nx) { if (P.n1 === P0.n0) chain.closed = true; break; }
        chain.push(nx); used.add(nx); P = nx;
      }
      if (P.n1 >= 0 && P.n1 === P0.n0) chain.closed = true;
      return chain;
    };
    // bắt đầu từ mảnh có đầu tự do (đầu đường hở), rồi các mảnh còn lại
    for (const P of pieces) if (P.ok && !used.has(P) && P.n0 < 0) res.push(chainFrom(P));
    for (const P of pieces) if (P.ok && !used.has(P)) res.push(chainFrom(P));
    // → đa tuyến: gộp lại các đoạn bị tách mà vẫn thẳng hàng / cùng cung
    const merge = (ss) => {
      const o = [];
      for (const x of ss) {
        if (segLen(x) <= 1e-6 * d && ss.length > 1) continue; // đoạn tí hon (tách hai lần sát nhau ở chỗ tiếp xúc): bỏ
        const y = o[o.length - 1];
        if (y && y.k === 'L' && x.k === 'L') {
          const ux = y.b.x - y.a.x, uy = y.b.y - y.a.y, vx = x.b.x - x.a.x, vy = x.b.y - x.a.y;
          const L = Math.hypot(ux, uy) * Math.hypot(vx, vy);
          if (ux * vx + uy * vy > 0 && Math.abs(ux * vy - uy * vx) <= 1e-9 * L) { o[o.length - 1] = { k: 'L', a: y.a, b: x.b }; continue; }
        }
        if (y && y.k === 'A' && x.k === 'A' && Math.sign(y.sw) === Math.sign(x.sw) && Math.abs(y.r - x.r) <= eps && Math.hypot(y.c.x - x.c.x, y.c.y - x.c.y) <= eps && Math.abs(y.sw + x.sw) < TAU - 1e-9) {
          o[o.length - 1] = { k: 'A', c: y.c, r: y.r, s0: y.s0, sw: y.sw + x.sw, a: y.a, b: x.b, j: y.j && x.j }; continue;
        }
        o.push(x);
      }
      return o;
    };
    // cung nối giữa hai đoạn thẳng → kéo dài hai đoạn tới giao điểm (OFFSETGAPTYPE 0 của AutoCAD)
    const miter = (ss, isClosed) => {
      const n2 = ss.length; if (n2 < 3) return ss; const drop = new Array(n2).fill(false);
      for (let i = 0; i < n2; i++) {
        const x = ss[i]; if (x.k !== 'A' || !x.j) continue;
        if (!isClosed && (i === 0 || i === n2 - 1)) continue;
        const P = ss[(i - 1 + n2) % n2], Q = ss[(i + 1) % n2]; if (P.k !== 'L' || Q.k !== 'L' || drop[(i - 1 + n2) % n2]) continue;
        const X = fullInts(P, Q)[0]; if (!X || X.t1 < 1 - TT || X.t2 > TT) continue;
        // góc kéo dài không được tiến lại gần đường gốc hơn d (góc rất nhọn cạnh hình khác): giữ cung nối
        let bad = false; for (let k = 1; k <= 8 && !bad; k++) { const t = k / 8; bad = NI.near({ x: P.b.x + (X.p.x - P.b.x) * t, y: P.b.y + (X.p.y - P.b.y) * t }, lim) || NI.near({ x: X.p.x + (Q.a.x - X.p.x) * t, y: X.p.y + (Q.a.y - X.p.y) * t }, lim); }
        if (bad) continue;
        P.b = X.p; Q.a = X.p; drop[i] = true;
      }
      return ss.filter((_, i) => !drop[i]);
    };
    let plines = [];
    for (const ch of res) {
      const isClosed = (closed && pieces.length === 1 && pieces[0].ok) || !!ch.closed;
      let ss = merge([].concat(...ch.map((P) => P.segs.map((x) => Object.assign({}, x)))));
      if (isClosed && ss.length > 1) { const m2 = merge([ss[ss.length - 1], ss[0]]); if (m2.length === 1) { ss = [m2[0], ...ss.slice(1, -1)]; } } // đường kín: nối đầu cuối
      ss = miter(ss, isClosed); if (!ss.length) continue;
      let tot = 0; for (const x of ss) tot += segLen(x);
      const pts = ss.map((x) => ({ x: x.a.x, y: x.a.y, b: x.k === 'A' ? Math.tan(x.sw / 4) : 0 }));
      if (!isClosed) { const l = ss[ss.length - 1]; pts.push({ x: l.b.x, y: l.b.y, b: 0 }); }
      plines.push({ tot, e: Object.assign({}, e, { id: undefined, pts, closed: isClosed }) });
    }
    // mảnh vụn ở chỗ hai nhánh gần tiếp xúc (suy biến số học): bỏ khi còn mảnh khác
    if (plines.length > 1) plines = plines.filter((x) => x.tot > 0.05 * d);
    plines = plines.filter((x) => x.tot > Math.max(eps, d * 1e-6)).map((x) => x.e);
    return plines;
  }

  CAD.PlOffset = { offsetPline, segsOf, fullInts, segInts, distTo, pairs, nearIndex };
})(globalThis.CAD);
