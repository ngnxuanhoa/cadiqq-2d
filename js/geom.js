/* CADIQQ - Hình học 2D cơ bản (vector, giao điểm, cung, bulge) */
(function (CAD) {
  /** Giải mã windows-1252: Node 20 trả byte 80–9F nguyên giá trị (€ thành U+0080), trình duyệt thì đúng bảng; ở đây luôn đúng bảng */
  const C1 = '€\x81‚ƒ„…†‡ˆ‰Š‹Œ\x8dŽ\x8f\x90‘’“”•–—˜™š›œ\x9džŸ'; let d1252 = null;
  CAD.dec1252 = (u8) => (d1252 || (d1252 = new TextDecoder('windows-1252'))).decode(u8).replace(/[\x80-\x9f]/g, (c) => C1[c.charCodeAt(0) - 128]);
  'use strict';
  const EPS = 1e-9;
  const TAU = Math.PI * 2;

  const G = {
    EPS, TAU,
    v: (x, y) => ({ x, y }),
    add: (a, b) => ({ x: a.x + b.x, y: a.y + b.y }),
    sub: (a, b) => ({ x: a.x - b.x, y: a.y - b.y }),
    mul: (a, s) => ({ x: a.x * s, y: a.y * s }),
    dot: (a, b) => a.x * b.x + a.y * b.y,
    cross: (a, b) => a.x * b.y - a.y * b.x,
    len: (a) => Math.hypot(a.x, a.y),
    dist: (a, b) => Math.hypot(b.x - a.x, b.y - a.y),
    mid: (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }),
    lerp: (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }),
    ang: (a, b) => Math.atan2(b.y - a.y, b.x - a.x),
    polar: (p, a, d) => ({ x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d }),
    perp: (a) => ({ x: -a.y, y: a.x }),
    eq: (a, b, tol = 1e-7) => Math.abs(a.x - b.x) <= tol && Math.abs(a.y - b.y) <= tol,
    copy: (p) => ({ x: p.x, y: p.y }),
  };

  G.norm = (a) => { const l = G.len(a); return l < EPS ? { x: 0, y: 0 } : { x: a.x / l, y: a.y / l }; };
  G.normAng = (a) => { a = a % TAU; return a < 0 ? a + TAU : a; };
  /** Góc quét CCW từ a1 tới a2, trong (0, 2π] */
  G.sweep = (a1, a2) => { const s = G.normAng(a2 - a1); return s < 1e-12 ? TAU : s; };
  /** Góc a có nằm trên cung CCW a1→a2 */
  G.angOnArc = (a, a1, a2, tol = 1e-9) => G.normAng(a - a1) <= G.sweep(a1, a2) + tol || G.normAng(a - a1) >= TAU - tol;
  G.rot = (p, c, a) => {
    const s = Math.sin(a), co = Math.cos(a), dx = p.x - c.x, dy = p.y - c.y;
    return { x: c.x + dx * co - dy * s, y: c.y + dx * s + dy * co };
  };
  G.scaleP = (p, c, k) => ({ x: c.x + (p.x - c.x) * k, y: c.y + (p.y - c.y) * k });
  G.mirrorP = (p, a, b) => {
    const d = G.norm(G.sub(b, a)); const v = G.sub(p, a); const t = G.dot(v, d);
    const f = G.add(a, G.mul(d, t));
    return { x: 2 * f.x - p.x, y: 2 * f.y - p.y };
  };

  /** Điểm gần nhất trên đoạn ab, trả về {pt, t} (t chưa kẹp nếu infinite=true) */
  G.closestOnSeg = (p, a, b, infinite = false) => {
    const d = G.sub(b, a); const l2 = G.dot(d, d);
    let t = l2 < EPS ? 0 : G.dot(G.sub(p, a), d) / l2;
    if (!infinite) t = Math.max(0, Math.min(1, t));
    return { pt: G.lerp(a, b, t), t };
  };
  G.distToSeg = (p, a, b) => G.dist(p, G.closestOnSeg(p, a, b).pt);

  /** Giao 2 đường thẳng vô hạn: {pt, t, u} với t trên a1a2, u trên b1b2 */
  G.lineLine = (a1, a2, b1, b2) => {
    const r = G.sub(a2, a1), s = G.sub(b2, b1);
    const den = G.cross(r, s);
    if (Math.abs(den) < 1e-12 * (G.len(r) * G.len(s) + 1e-30)) return null;
    const q = G.sub(b1, a1);
    const t = G.cross(q, s) / den, u = G.cross(q, r) / den;
    return { pt: G.lerp(a1, a2, t), t, u };
  };
  /** Giao đường thẳng (a,b) với đường tròn: [{pt, t}] */
  G.lineCircle = (a, b, c, r) => {
    const d = G.sub(b, a), f = G.sub(a, c);
    const A = G.dot(d, d), B = 2 * G.dot(f, d), C = G.dot(f, f) - r * r;
    if (A < EPS) return [];
    let disc = B * B - 4 * A * C;
    if (disc < -1e-9 * A * r * r) return [];
    if (disc < 0) disc = 0;
    const sq = Math.sqrt(disc);
    const t1 = (-B - sq) / (2 * A), t2 = (-B + sq) / (2 * A);
    const out = [{ pt: G.lerp(a, b, t1), t: t1 }];
    if (sq > 1e-12) out.push({ pt: G.lerp(a, b, t2), t: t2 });
    return out;
  };
  G.circleCircle = (c1, r1, c2, r2) => {
    const d = G.dist(c1, c2);
    if (d < EPS || d > r1 + r2 + 1e-9 || d < Math.abs(r1 - r2) - 1e-9) return [];
    const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, r1 * r1 - a * a));
    const u = G.norm(G.sub(c2, c1)); const m = G.add(c1, G.mul(u, a));
    if (h < 1e-12) return [m];
    const n = G.perp(u);
    return [G.add(m, G.mul(n, h)), G.sub(m, G.mul(n, h))];
  };

  /** Bulge → cung {c, r, a1, a2} theo chiều CCW */
  G.bulgeArc = (p1, p2, b) => {
    const d = G.dist(p1, p2); const s = d / 2;
    const m = G.mid(p1, p2);
    const n = G.norm(G.perp(G.sub(p2, p1)));
    const off = s * (1 - b * b) / (2 * b);
    const c = G.add(m, G.mul(n, off));
    const r = s * (1 + b * b) / (2 * Math.abs(b));
    let a1 = G.ang(c, p1), a2 = G.ang(c, p2);
    if (b < 0) { const t = a1; a1 = a2; a2 = t; }
    return { c, r, a1, a2 };
  };
  /** Bulge cho cung tiếp tuyến: từ p theo hướng tiếp tuyến t, đến q */
  G.tangentBulge = (p, t, q) => {
    const d = G.sub(q, p);
    const phi = Math.atan2(G.cross(t, d), G.dot(t, d));
    return Math.tan(phi / 2);
  };
  /** Cung qua 3 điểm */
  // giữ JS: một cung mỗi lần gọi, trả về đối tượng JS; gọi sang WASM tốn hơn phép tính
  G.arc3P = (p1, p2, p3) => {
    const ax = p1.x, ay = p1.y, bx = p2.x, by = p2.y, cx = p3.x, cy = p3.y;
    const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
    if (Math.abs(d) < 1e-12) return null;
    const ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / d;
    const uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / d;
    const c = { x: ux, y: uy }; const r = G.dist(c, p1);
    const ccw = G.cross(G.sub(p2, p1), G.sub(p3, p2)) > 0;
    return ccw ? { c, r, a1: G.ang(c, p1), a2: G.ang(c, p3) } : { c, r, a1: G.ang(c, p3), a2: G.ang(c, p1) };
  };

  /** Diện tích có dấu của đa giác */
  G.polyArea = (pts) => {
    let a = 0;
    for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p.x * q.y - q.x * p.y; }
    return a / 2;
  };

  G.bboxEmpty = () => ({ minx: Infinity, miny: Infinity, maxx: -Infinity, maxy: -Infinity });
  G.bboxAdd = (b, p) => { if (p.x < b.minx) b.minx = p.x; if (p.y < b.miny) b.miny = p.y; if (p.x > b.maxx) b.maxx = p.x; if (p.y > b.maxy) b.maxy = p.y; return b; };
  /** Nới khung b theo các điểm chia thứ k0…k1 của cung (tâm x y, bán kính r, góc a1 + sw·k/m): đúng kết quả như xét từng điểm.
   *  Điểm xa nhất theo mỗi trục chỉ có thể là hai đầu hoặc hai điểm chia kề góc phần tư; cả đường tròn đã nằm trong khung thì khỏi xét */
  // giữ JS: một cung mỗi lần gọi, trả về đối tượng JS; gọi sang WASM tốn hơn phép tính
  G.bboxArc = (b, x, y, r, a1, sw, m, k0, k1) => {
    if (x - r >= b.minx && x + r <= b.maxx && y - r >= b.miny && y + r <= b.maxy) return b;
    const put = (k) => { const t = a1 + sw * k / m, u = x + Math.cos(t) * r, v = y + Math.sin(t) * r; if (u < b.minx) b.minx = u; if (v < b.miny) b.miny = v; if (u > b.maxx) b.maxx = u; if (v > b.maxy) b.maxy = v; };
    if (!(sw / m > 1e-4 && r > 0) || k1 - k0 < 6) { for (let k = k0; k <= k1; k++) put(k); return b; } // bước quá nhỏ: sai số làm tròn của cos có thể đổi điểm xa nhất
    put(k0); put(k1); const H = Math.PI / 2;
    for (let q = Math.ceil(a1 / H); q * H < a1 + sw; q++) { const k = Math.floor((q * H - a1) / sw * m); if (k >= k0 && k <= k1) put(k); if (k + 1 >= k0 && k + 1 <= k1) put(k + 1); }
    return b;
  };
  G.bboxUnion = (a, b) => ({ minx: Math.min(a.minx, b.minx), miny: Math.min(a.miny, b.miny), maxx: Math.max(a.maxx, b.maxx), maxy: Math.max(a.maxy, b.maxy) });
  G.bboxValid = (b) => isFinite(b.minx) && isFinite(b.maxx);

  /** Đoạn thẳng có cắt hình chữ nhật? */
  G.segRect = (a, b, r) => {
    const inside = (p) => p.x >= r.minx && p.x <= r.maxx && p.y >= r.miny && p.y <= r.maxy;
    if (inside(a) || inside(b)) return true;
    const c = [{ x: r.minx, y: r.miny }, { x: r.maxx, y: r.miny }, { x: r.maxx, y: r.maxy }, { x: r.minx, y: r.maxy }];
    for (let i = 0; i < 4; i++) {
      const x = G.lineLine(a, b, c[i], c[(i + 1) % 4]);
      if (x && x.t >= 0 && x.t <= 1 && x.u >= 0 && x.u <= 1) return true;
    }
    return false;
  };

  /** Định dạng số theo độ chính xác, bỏ số 0 thừa */
  G.fmt = (n, prec = 4) => {
    if (!isFinite(n)) return String(n);
    let s = n.toFixed(prec);
    if (s.indexOf('.') >= 0) s = s.replace(/0+$/, '').replace(/\.$/, '');
    return s === '-0' ? '0' : s;
  };
  G.deg = (r) => r * 180 / Math.PI;
  G.rad = (d) => d * Math.PI / 180;

  CAD.G = G;
})(globalThis.CAD = globalThis.CAD || {});
