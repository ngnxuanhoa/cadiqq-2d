/* CADIQQ 2D - Hiện dần bản vẽ trong lúc đọc tệp lớn.
   Luồng đọc tệp (Maker) rút mỗi đối tượng vừa chuyển thành vài đoạn thẳng có màu, dòng chữ, vùng tô, gửi về từng đợt; luồng chính (Painter) vẽ lên một canvas
   tạm nằm sau hộp tiến độ. Chỉ để nhìn sơ bộ: mở xong thì bỏ, bản vẽ thật vẽ lại từ đầu. */
(function (CAD) {
  'use strict';
  const FLUSH = 6000; // số đoạn mỗi đợt
  const BLK = 160, PBLK = 4000, CAP = 1500000; // số đoạn tối đa của một khối (mô hình; trên tờ giấy: ít khối, thường là khung tên, bảng), của cả bản vẽ

  const TXT = 40000, FIL = 20000, HMS = 100; // số chữ, số vùng tô tối đa; thời gian tối đa (ms) dành cho nét mẫu tô
  const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
  const BG = -3; // màu nền
  const TN = 11; // chữ: [ma trận hệ chữ → bản vẽ ×6, cao, hệ số rộng, căn ngang + 10 × căn dọc, kiểu chữ (thứ tự trong K), màu]

  /** Ở luồng đọc tệp. send(Float32Array [x0, y0, x1, y1, màu]…, gốc {x, y}, tờ giấy, X): toạ độ đã trừ gốc.
   *  X: { T, S, M, K: chữ (số liệu, nội dung, định dạng MTEXT theo thứ tự chữ, tên kiểu chữ), H: điểm các vùng tô, R: từng vùng [màu, độ đục, số điểm từng vòng…], ts: bảng kiểu chữ } hoặc null */
  class Maker {
    constructor(doc, send) { this.doc = doc; this.send = send; this.F = new Float32Array(FLUSH * 5); this.n = 0; this.total = 0; this.o = null; this.t = Date.now(); this.k = 0; this.bc = new Map(); this.lc = new Map(); this.P = null; this.vps = null; this.av = null; this.mb = BLK; this.T = []; this.S = []; this.M = {}; this.K = new Map(); this.H = []; this.R = []; this.nt = 0; this.nh = 0; this.hms = 0; this.ts = false; }
    rgb(c) { const h = typeof c === 'string' && c[0] === '#' ? c : CAD.ACI[Math.abs(c) || 7] || '#ffffff'; return parseInt(h.slice(1, 7), 16) || 0; }
    /** Màu của layer; -1: tắt hoặc đóng băng */
    lay(n) { let r = this.lc.get(n); if (r === undefined) { const l = this.doc.layer(n); r = l ? (l.on === false || l.frozen ? -1 : this.rgb(l.color)) : 0xffffff; this.lc.set(n, r); } return r; }
    /** Bảng kiểu chữ (dxf.js: textStyles) */
    styles(ts) { this.sts = ts; }
    /** Bản vẽ mở ở trang in: P tờ giấy, ents đối tượng trên giấy, khung nhìn kèm layer đóng băng riêng (v.frz). Sau đó đối tượng mô hình hiện qua các khung nhìn */
    paper(P, ents) {
      this.P = P; this.o = { x: P.minx, y: P.miny }; this.mb = PBLK; for (const e of ents) if (e.type !== 'vport') this.add(e); this.mb = BLK; this.bc.clear();
      this.vps = ents.filter((e) => e.type === 'vport' && this.lay(e.layer) >= 0).map((v) => { const b = CAD.G.bboxEmpty(); for (const q of CAD.Layout.vportOutline(v)) CAD.G.bboxAdd(b, q); return { m: CAD.Layout.vportMatrix(v), b, frz: new Set((v.frz || []).map((n) => String(n).toUpperCase())) }; }); this.flush(true);
    }
    /** Đoạn mô hình → từng khung nhìn đang xét, cắt theo khung chữ nhật */
    seg(x0, y0, x1, y1, c) {
      if (!this.av) { this.put(x0, y0, x1, y1, c); return; }
      for (const { m, b } of this.av) {
        const ax = m[0] * x0 + m[2] * y0 + m[4], ay = m[1] * x0 + m[3] * y0 + m[5], dx = m[0] * x1 + m[2] * y1 + m[4] - ax, dy = m[1] * x1 + m[3] * y1 + m[5] - ay; let t0 = 0, t1 = 1, ok = true;
        for (const [p, q] of [[-dx, ax - b.minx], [dx, b.maxx - ax], [-dy, ay - b.miny], [dy, b.maxy - ay]]) { if (p === 0) { if (q < 0) ok = false; } else { const t = q / p; if (p < 0) { if (t > t0) t0 = t; } else if (t < t1) t1 = t; } }
        if (ok && t0 <= t1) this.put(ax + dx * t0, ay + dy * t0, ax + dx * t1, ay + dy * t1, c);
      }
    }
    put(x0, y0, x1, y1, c) {
      if (!(Math.abs(x0) + Math.abs(y0) + Math.abs(x1) + Math.abs(y1) < 1e15)) return; if (!this.o) this.o = { x: x0, y: y0 };
      const F = this.F, i = this.n * 5; F[i] = x0 - this.o.x; F[i + 1] = y0 - this.o.y; F[i + 2] = x1 - this.o.x; F[i + 3] = y1 - this.o.y; F[i + 4] = c; if (++this.n === FLUSH) this.flush();
    }
    flush(all) {
      const x = this.S.length || this.R.length;
      if (this.n || x || (all && this.P)) {
        let X = null; if (x) { X = { T: Float32Array.from(this.T), S: this.S, M: this.M, K: [...this.K.keys()], H: Float32Array.from(this.H), R: this.R }; if (!this.ts) { this.ts = true; X.ts = this.sts || []; } this.T = []; this.S = []; this.M = {}; this.H = []; this.R = []; }
        this.total += this.n; this.send(this.F.slice(0, this.n * 5), this.o, this.P, X); this.P = null; this.n = 0;
      }
      this.t = Date.now();
    }
    /** Chữ e, ma trận M từ hệ chữ (gốc ở điểm đặt, trục y lên) → bản vẽ */
    text(e, M, c) {
      if (this.nt >= TXT || !e.text || !(e.h > 0)) return;
      if (this.av) { for (const { m, b } of this.av) { const N = mul(m, M); if (N[4] >= b.minx && N[4] <= b.maxx && N[5] >= b.miny && N[5] <= b.maxy) this.putT(e, N, c); } } else this.putT(e, M, c);
    }
    putT(e, M, c) {
      if (!(Math.abs(M[4]) < 1e15 && Math.abs(M[5]) < 1e15)) return; if (!this.o) this.o = { x: M[4], y: M[5] }; const n = String(e.style || ''); let k = this.K.get(n); if (k === undefined) this.K.set(n, k = this.K.size);
      this.T.push(M[0], M[1], M[2], M[3], M[4] - this.o.x, M[5] - this.o.y, e.h, e.wf || 1, (e.ha || 0) + 10 * (e.va || 0), k, c); if (e.mt) this.M[this.S.length] = e.mt; this.S.push(String(e.text)); this.nt++; if (this.S.length >= 1500) this.flush();
    }
    /** Vùng tô: các vòng [[{x, y}…]…] (chẵn–lẻ), ma trận m (null: giữ nguyên), độ đục a */
    fill(L, m, c, a) {
      if (this.nh >= FIL) return; if (!this.av) { this.putH(L, m, c, a); return; }
      for (const v of this.av) { const n = m ? mul(v.m, m) : v.m; this.putH(L.map((l) => clip(l.map((p) => at(n, p)), v.b)), null, c, a); }
    }
    putH(L, m, c, a) {
      const R = [c, a], n0 = this.H.length; for (const l of L) { if (l.length < 3) continue; for (const p of l) { const q = m ? at(m, p) : p; if (!(Math.abs(q.x) < 1e15 && Math.abs(q.y) < 1e15)) { this.H.length = n0; return; } if (!this.o) this.o = { x: q.x, y: q.y }; this.H.push(q.x - this.o.x, q.y - this.o.y); } R.push(l.length); }
      if (R.length > 2) { this.R.push(R); this.nh++; if (this.H.length > 60000) this.flush(); }
    }
    /** Mặt cắt: tô đặc → vùng tô; mẫu thưa → nét mẫu; mẫu dày, phức tạp hay đã hết thời gian → vùng tô mờ */
    hatch(e, seg, fill) {
      if (!Array.isArray(e.loops)) return; if (e.wipe) { const P = CAD.Hatch.polys(e); fill(P, 1, BG); if (this.doc.wipeFrame !== 0) for (const l of P) for (let i = 0; i < l.length; i++) { const a = l[i], b = l[(i + 1) % l.length]; seg(a.x, a.y, b.x, b.y); } return; } // vùng che: tô màu nền, kẻ khung
      const Q = CAD.Hatch, op = 1 - (this.doc.trOf(e) || 0) / 100; if (Q.isSolid(e)) { fill(Q.polys(e), op); return; } if (Q.hasBg(e)) fill(Q.polys(e), op, this.rgb(e.bgc));
      if (this.hms < HMS) { const b = Q.bboxOf(e), n = Math.hypot(b.maxx - b.minx, b.maxy - b.miny) / Q.minSpacing(e); if (n <= 150) { const t = performance.now(), P = Q.polys(e), S = lines(Q.patternLines(e, b, 1000), P, 6000); this.hms += performance.now() - t; if (S && S.length) { for (let i = 0; i < S.length; i += 4) seg(S[i], S[i + 1], S[i + 2], S[i + 3]); return; } } }
      fill(Q.polys(e), 0.3 * op);
    }
    add(e) {
      if (this.total > CAP) return; const L = this.lay(e.layer); if (L < 0) return; if (this.vps) { const n = String(e.layer).toUpperCase(); this.av = this.vps.filter((v) => !v.frz.has(n)); if (!this.av.length) return; }
      const c = e.color === 'BYLAYER' || e.color == null || e.color === 'BYBLOCK' ? L : this.rgb(e.color);
      if (e.type === 'insert') this.insert(e, c, L); else if (e.type === 'hatch') this.hatch(e, (a, b, x, y) => this.seg(a, b, x, y, c), (P, a, k) => this.fill(P, null, k == null ? c : k, a)); else { shape(e, (a, b, x, y) => this.seg(a, b, x, y, c)); texts(e, (t, M) => this.text(t, M, c)); for (const P of solids(e)) this.fill([P], null, c, 1); }
      if ((++this.k & 255) === 0 && Date.now() - this.t > 120) this.flush();
    }
    /** Đoạn của khối, toạ độ khối: [x0, y0, x1, y1, màu | -1: theo tham chiếu | -2: theo layer của tham chiếu]; r.T: chữ [e, ma trận, màu], r.H: vùng tô [các vòng, ma trận, màu, độ đục] */
    block(e, depth) {
      const d = this.doc, blk = d.blocks[String(e.name).toUpperCase()]; if (!blk) return null; const key = blk.name + '|' + (e.dyn ? JSON.stringify(e.dyn) : ''); let r = this.bc.get(key); if (r) return r;
      r = []; r.T = []; r.H = []; this.bc.set(key, r); let L = blk.ents; if (e.dyn && this.bc.size < 2000) try { L = CAD.Blocks.dynEnts(blk, e, d) || L; } catch (err) { L = blk.ents; }
      if (L.length > 20) L = [...L.filter((x) => x.type !== 'hatch'), ...L.filter((x) => x.type === 'hatch')]; // hết chỗ thì bỏ mặt cắt trước
      for (const x of L) {
        if (r.length >= this.mb * 5 && x.type !== 'text' && x.type !== 'hatch') continue; if (x.type === 'attdef') continue; const l0 = String(x.layer) === '0', lc = l0 ? -2 : this.lay(x.layer); if (lc === -1) continue; const c = x.color === 'BYBLOCK' ? -1 : x.color === 'BYLAYER' || x.color == null ? lc : this.rgb(x.color);
        if (x.type === 'insert') { if (depth > 6) continue; const S = this.block(x, depth + 1), b = d.blocks[String(x.name).toUpperCase()]; if (!S || !b) continue; const m = CAD.Blocks.insMatrix(x, b); for (let i = 0; i < S.length && r.length < this.mb * 5; i += 5) r.push(m[0] * S[i] + m[2] * S[i + 1] + m[4], m[1] * S[i] + m[3] * S[i + 1] + m[5], m[0] * S[i + 2] + m[2] * S[i + 3] + m[4], m[1] * S[i + 2] + m[3] * S[i + 3] + m[5], S[i + 4] === -1 ? c : S[i + 4] === -2 ? lc : S[i + 4]); const k = (q) => (q === -1 ? c : q === -2 ? lc : q); for (const t of S.T) if (r.T.length < this.mb) r.T.push([t[0], mul(m, t[1]), k(t[2])]); for (const t of S.H) if (r.H.length < this.mb) r.H.push([t[0], t[1] ? mul(m, t[1]) : m, k(t[2]), t[3]]); }
        else if (x.type === 'hatch') { if (r.H.length < this.mb) this.hatch(x, (a, b, u, v) => { if (r.length < this.mb * 5) r.push(a, b, u, v, c); }, (P, a, k) => r.H.push([P, null, k == null ? c : k, a])); }
        else { if (r.length < this.mb * 5) shape(x, (a, b, u, v) => { r.push(a, b, u, v, c); }); if (r.T.length < this.mb) texts(x, (t, M) => r.T.push([t, M, c])); if (r.H.length < this.mb) for (const P of solids(x)) r.H.push([[P], null, c, 1]); }
      }
      return r;
    }
    insert(e, c, L) {
      const S = this.block(e, 0), blk = this.doc.blocks[String(e.name).toUpperCase()]; if (!S || !blk) return; const m = CAD.Blocks.insMatrix(e, blk);
      for (let i = 0; i < S.length; i += 5) this.seg(m[0] * S[i] + m[2] * S[i + 1] + m[4], m[1] * S[i] + m[3] * S[i + 1] + m[5], m[0] * S[i + 2] + m[2] * S[i + 3] + m[4], m[1] * S[i + 2] + m[3] * S[i + 3] + m[5], S[i + 4] === -1 ? c : S[i + 4] === -2 ? L : S[i + 4]);
      const k = (q) => (q === -1 ? c : q === -2 ? L : q); for (const t of S.H) this.fill(t[0], t[1] ? mul(m, t[1]) : m, k(t[2]), t[3]); for (const t of S.T) this.text(t[0], mul(m, t[1]), k(t[2]));
      if (e.atts && this.nt < TXT) for (const { a, t } of CAD.Blocks.attribs(e, this.doc)) { if (a.hidden || !t) continue; const l = String(t.layer) === '0' ? L : this.lay(t.layer); if (l !== -1) texts(t, (q, M) => this.text(q, M, t.color === 'BYBLOCK' ? c : t.color === 'BYLAYER' || t.color == null ? l : this.rgb(t.color))); }
    }
  }
  const at = (m, p) => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] });
  /** Phần của vòng P nằm trong khung chữ nhật b */
  function clip(P, b) {
    for (const [k, v, s] of [['x', b.minx, 1], ['x', b.maxx, -1], ['y', b.miny, 1], ['y', b.maxy, -1]]) {
      if (!P.length) break; const O = []; let q = P[P.length - 1], dq = (q[k] - v) * s; if (P.every((p) => (p[k] - v) * s >= 0)) continue;
      for (const p of P) { const d = (p[k] - v) * s; if ((d >= 0) !== (dq >= 0)) { const t = dq / (dq - d); O.push({ x: q.x + (p.x - q.x) * t, y: q.y + (p.y - q.y) * t }); } if (d >= 0) O.push(p); q = p; dq = d; } P = O;
    }
    return P;
  }
  /** Nét mẫu tô L (Hatch.patternLines) nằm trong các vòng P (chẵn–lẻ): [x0, y0, x1, y1…]; null: quá max số. Như Hatch.segments nhưng gọn cho hình sơ bộ */
  function lines(L, P, max) {
    if (!L) return null; let n = 0; for (const l of P) n += l.length; const E = new Float64Array(n * 4), o = P.length ? P[0][0] || { x: 0, y: 0 } : { x: 0, y: 0 }, out = [], T = []; let k = 0;
    for (const l of P) for (let i = 0; i < l.length; i++) { const a = l[i], b = l[(i + 1) % l.length]; E[k++] = a.x - o.x; E[k++] = a.y - o.y; E[k++] = b.x - o.x; E[k++] = b.y - o.y; }
    for (const { base, u, dashes } of L) {
      const bx = base.x - o.x, by = base.y - o.y, ux = u.x, uy = u.y; T.length = 0;
      for (let i = 0; i < k; i += 4) { const ax = E[i] - bx, ay = E[i + 1] - by, cx = E[i + 2] - bx, cy = E[i + 3] - by, d = ay * ux - ax * uy, f = cy * ux - cx * uy; if ((d >= 0) !== (f >= 0)) { const s = d / (d - f); T.push((ax + (cx - ax) * s) * ux + (ay + (cy - ay) * s) * uy); } }
      if (T.length < 2) continue; T.sort((p, q) => p - q); let tot = 0; for (const v of dashes) tot += Math.abs(v);
      for (let i = 0; i + 1 < T.length; i += 2) {
        const a = T[i], b = T[i + 1]; if (!(b - a > 1e-9)) continue; if (out.length > max) return null;
        if (!dashes.length) { out.push(base.x + ux * a, base.y + uy * a, base.x + ux * b, base.y + uy * b); continue; }
        if (!(tot > 1e-9) || (b - a) / tot * dashes.length * 2 > max) return null;
        for (let t = Math.floor(a / tot) * tot; t < b; t += tot) { let q = t; for (const v of dashes) { const w = q + Math.abs(v), s = Math.max(q, a), z = Math.min(w, b); if (v >= 0 && z >= s) out.push(base.x + ux * s, base.y + uy * s, base.x + ux * z, base.y + uy * z); q = w; } }
      }
    }
    return out;
  }
  /** Các dòng chữ của đối tượng: out(chữ, ma trận hệ chữ → bản vẽ) */
  function texts(e, out) {
    const one = (t) => { const r = t.rot || 0, c = Math.cos(r), s = Math.sin(r), k = t.sk; if (t.p) out(t, k ? [c * k[0], s * k[0], c * k[1] - s, s * k[1] + c, t.p.x, t.p.y] : [c, s, -s, c, t.p.x, t.p.y]); };
    if (e.type === 'text') one(e); else if (e.type === 'dim' && e.bg && e.bg.texts) for (const t of e.bg.texts) one({ text: t.s, p: t.p, rot: t.rot, h: t.h, ha: t.ha, va: t.va, wf: t.wf, style: t.style });
  }
  const NONE = [], solids = (e) => (e.type === 'solid' && e.pts && e.pts.length > 2 ? [CAD.E.solidPts(e)] : NONE); // hình tô đặc nhỏ (đầu mũi tên…)
  /** Vài đoạn thẳng thay cho hình của đối tượng (thô, rẻ) */
  function shape(e, out) {
    const poly = (P, closed) => { const n = P.length; if (n < 2) return; const st = Math.max(1, Math.ceil(n / (e.type === 'pline' ? 200 : 40))); let a = P[0]; for (let i = st; i < n + st - 1; i += st) { const b = P[Math.min(i, n - 1)]; out(a.x, a.y, b.x, b.y); a = b; } if (closed) out(a.x, a.y, P[0].x, P[0].y); };
    const arc = (c, r, a1, a2, n) => { const d = (a2 - a1) / n, k = Math.cos(d), s = Math.sin(d); let p = r * Math.cos(a1), q = r * Math.sin(a1); for (let i = 0; i < n; i++) { const u = p * k - q * s, v = p * s + q * k; out(c.x + p, c.y + q, c.x + u, c.y + v); p = u; q = v; } };
    switch (e.type) {
      case 'line': if (e.inf) break; out(e.p1.x, e.p1.y, e.p2.x, e.p2.y); break;
      case 'circle': arc(e.c, e.r, 0, Math.PI * 2, 12); break;
      case 'arc': arc(e.c, e.r, e.a1, e.a2 > e.a1 ? e.a2 : e.a2 + Math.PI * 2, 6); break;
      case 'ellipse': { const t1 = e.t1 || 0; let t2 = e.t2 == null ? Math.PI * 2 : e.t2; if (t2 <= t1) t2 += Math.PI * 2; const P = []; for (let i = 0; i <= 12; i++) { const t = t1 + (t2 - t1) * i / 12, c = Math.cos(t), s = Math.sin(t) * e.ratio; P.push({ x: e.c.x + e.maj.x * c - e.maj.y * s, y: e.c.y + e.maj.y * c + e.maj.x * s }); } poly(P); break; }
      case 'pline': poly(e.pts, e.closed); break;
      case 'spline': poly(e.fit && e.fit.length > 1 ? e.fit : e.ctrl); break;
      case 'region': for (const l of e.loops) poly(l, true); break;
      case 'dim': if (e.bg && e.bg.lines) for (const l of e.bg.lines) out(l[0].x, l[0].y, l[1].x, l[1].y); if (e.bg) for (const a of e.bg.arrows || []) { if (a.pts) poly(a.pts, true); else if (a.dot && a.r > 0) arc(a.c, a.r, 0, Math.PI * 2, 6); } break;
      default:
    }
  }

  /** Ở luồng chính: canvas tạm phủ vùng vẽ, phóng bằng con lăn, kéo bằng nút giữa. host: phần tử chứa hộp tiến độ.
   *  opt: { paperBg: nền quanh tờ giấy, wheel(ev): hệ số phóng, Path: lớp thay Path2D khi thử } */
  class Painter {
    constructor(host, bg, light, opt) {
      this.host = host; this.bg = bg; this.light = light; this.opt = opt || {}; this.L = []; this.at = 0; this.b = [Infinity, Infinity, -Infinity, -Infinity]; this.v = null; this.raf = 0; this.dead = false; this.o = null;
      this.sv = CAD.SHX ? CAD.SHX.ver() : 0; this.paper = null; this.user = false; this.iv = null; // user: người dùng đã tự phóng, kéo → thôi tự căn; iv: khung nhìn của ảnh hoàn chỉnh gần nhất
    }
    /** P: tờ giấy {minx, miny, maxx, maxy} khi bản vẽ mở ở trang in */
    add(F, o, P, X) {
      if (this.dead) return; this.o = this.o || o; const b = this.b, inc = (x, y) => { if (x < b[0]) b[0] = x; if (x > b[2]) b[2] = x; if (y < b[1]) b[1] = y; if (y > b[3]) b[3] = y; };
      if (P) { const q = this.paper = [P.minx - this.o.x, P.miny - this.o.y, P.maxx - this.o.x, P.maxy - this.o.y]; inc(q[0], q[1]); inc(q[2], q[3]); }
      for (let i = 0; i < F.length; i += 5) { inc(F[i], F[i + 1]); inc(F[i + 2], F[i + 3]); }
      if (X) {
        if (X.ts) { this.doc = { syms: { ts: X.ts } }; if (CAD.SHX) CAD.SHX.prefetch(this.doc); } const { H, R, T, S, M } = X;
        for (let i = 0; i < H.length; i += 2) inc(H[i], H[i + 1]);
        for (let i = 0; i < S.length; i++) { const q = i * TN, w = this.wide(S[i], M[i], T[q + 6] * T[q + 7]), a = T[q + 8] % 10, x = a === 2 ? -w : a ? -w / 2 : 0; inc(T[q + 4] + T[q] * x, T[q + 5] + T[q + 1] * x); inc(T[q + 4] + T[q] * (x + w), T[q + 5] + T[q + 1] * (x + w)); }
        for (let i = 0, p = 0; i < R.length;) { const q = { R: R.slice(i, i + 200), H, p }; for (const z of q.R) for (let k = 2; k < z.length; k++) p += z[k] * 2; this.L.push(q); i += 200; } // vùng tô, nét, rồi tới chữ
      }
      if (F.length || !X) this.L.push(F); if (X) for (let i = 0; i < X.S.length; i += 150) this.L.push({ T: X.T, S: X.S, M: X.M, K: X.K, E: X.E || (X.E = []), i, n: Math.min(X.S.length, i + 150) }); this.ask();
    }
    /** Bề rộng ước lượng của chữ (dòng dài nhất, không quá khung MTEXT mt); h: cao × hệ số rộng */
    wide(s, mt, h) { let m = 0, a = 0; for (let i = 0; i <= s.length; i++) if (i === s.length || s[i] === '\n') { if (i - a > m) m = i - a; a = i + 1; } m *= 0.85 * h; return mt && mt.w > 0 && m > mt.w ? mt.w : m; }
    ink(k) { return k === BG ? (this.paper ? '#ffffff' : this.bg) : (this.light || this.paper) && k === 0xffffff ? '#000000' : '#' + k.toString(16).padStart(6, '0'); }
    fills({ R, H, p }) {
      const c = this.c, { s, x: ox, y: oy } = this.v; for (const z of R) {
        c.beginPath(); for (let k = 2; k < z.length; k++) { for (let j = 0; j < z[k]; j++, p += 2) { const x = ox + H[p] * s, y = oy - H[p + 1] * s; if (j) c.lineTo(x, y); else c.moveTo(x, y); } c.closePath(); }
        c.globalAlpha = z[1]; c.fillStyle = this.ink(z[0]); c.fill('evenodd');
      }
      c.globalAlpha = 1;
    }
    /** Chữ: nhỏ quá thì vệt mờ; phông nét SHX đã nạp thì vẽ nét, không thì phông hệ thống (cùng cách chọn phông với bản vẽ thật) */
    words({ T, S, M, K, E, i, n }) {
      const c = this.c, { s, x: ox, y: oy } = this.v, W = this.cv.width, H = this.cv.height, was = CAD.curDoc, d = this.doc || (this.doc = { syms: { ts: [] } }); CAD.curDoc = d; // bố cục chữ đo theo kiểu chữ của bản vẽ đang đọc
      try {
        for (; i < n; i++) {
          const q = i * TN, a = T[q] * s, b = T[q + 1] * s, g = T[q + 2] * s, k = T[q + 3] * s, x = ox + T[q + 4] * s, y = oy - T[q + 5] * s, h = T[q + 6], wf = T[q + 7], hp = h * Math.hypot(g, k), mt = M[i], w = this.wide(S[i], mt, h * wf), ln = this.wide(S[i], null, h * wf) / (w || 1), rad = w * Math.hypot(a, b) + hp * (1 + 2 * (S[i].split('\n').length + ln));
          if (!(rad > 0.3) || x + rad < 0 || y + rad < 0 || x - rad > W || y - rad > H) continue; const ha = T[q + 8] % 10, va = Math.floor(T[q + 8] / 10);
          if (hp < 2.5 * this.r) { c.fillStyle = this.ink(T[q + 10]); c.globalAlpha = 0.4; c.setTransform(a, -b, -g, k, x, y); c.fillRect(ha === 2 ? -w * 0.75 : ha ? -w * 0.375 : 0, va === 3 ? 0 : va === 2 ? -h / 2 : -h, w * 0.75, h); c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; continue; }
          const e = E[i] || (E[i] = { type: 'text', p: { x: 0, y: 0 }, rot: 0, text: S[i], h, wf, ha, va, style: K[T[q + 9]] || undefined, ...(mt ? { mt } : null) }), m = [a, b, g, k, x, y], R = mt && CAD.MText ? CAD.MText.parts(e, d) : null, ink = (z) => this.ink(typeof z === 'number' && CAD.ACI[z] ? parseInt(CAD.ACI[z].slice(1, 7), 16) : typeof z === 'string' && /^#[0-9a-f]{6}/i.test(z) ? parseInt(z.slice(1, 7), 16) : T[q + 10]);
          if (!R) { this.word(e, m, d, ink()); continue; } for (const t of R.texts) this.word(t, m, d, ink(t.col));
          for (const l of R.lines) { c.strokeStyle = ink(l.col); c.beginPath(); c.moveTo(x + a * l.a.x + g * l.a.y, y - b * l.a.x - k * l.a.y); c.lineTo(x + a * l.b.x + g * l.b.y, y - b * l.b.x - k * l.b.y); c.stroke(); }
        }
      } finally { CAD.curDoc = was; c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; }
    }
    /** Một mẩu chữ e (rot = 0) trong hệ chữ; m: hệ chữ → màn hình [a, b, g, k, x, y] (trục y lên) */
    word(e, [a, b, g, k, x, y], d, col) {
      const c = this.c, FT = CAD.textFace || ['sans-serif', 1.4], Z = CAD.SHX && CAD.SHX.strokes(e, d); c.fillStyle = c.strokeStyle = col;
      if (Z) { c.beginPath(); for (const P of Z) for (let j = 0; j < P.length; j += 2) { const u = x + a * P[j] + g * P[j + 1], v = y - b * P[j] - k * P[j + 1]; if (j) c.lineTo(u, v); else c.moveTo(u, v); } c.stroke(); return; }
      const F = CAD.Fonts && CAD.Fonts.of(e, d), t = -Math.tan(((CAD.SHX ? CAD.SHX.obliqueOf(e, d) : 0) * Math.PI) / 180), f = 100 / e.h, w = (e.wf || 1) / f; c.font = F ? F.css(100 * F.k) : `${100 * FT[1]}px ${FT[0]}`; c.textBaseline = 'alphabetic'; // cỡ phông cố định 100, phóng bằng ma trận
      for (const l of CAD.E.textLayout(e).lines) { const p = e.p.x + l.x, q = e.p.y + l.y; c.setTransform(a * w, -b * w, (-g + a * t) / f, (k - b * t) / f, x + a * p + g * q, y - b * p - k * q); c.fillText(l.s, 0, 0); }
      c.setTransform(1, 0, 0, 1, 0, 0);
    }
    ask() { if (!this.raf && !this.dead) this.raf = requestAnimationFrame(() => { this.raf = 0; this.paint(8); }); }
    open() {
      const w = this.host.clientWidth, h = this.host.clientHeight; if (!(w > 0 && h > 0)) return false; const r = this.r = Math.min(2, window.devicePixelRatio || 1);
      const mk = () => { const c = document.createElement('canvas'); c.width = Math.round(w * r); c.height = Math.round(h * r); return c; };
      const c = this.cv = mk(); this.buf = mk(); this.img = mk(); // hiện trên màn hình; đang vẽ dở; ảnh hoàn chỉnh gần nhất
      c.className = 'loadPeek'; const x = (q) => q.getContext('2d', { alpha: false }); this.cF = x(c); this.c = x(this.buf); this.cI = x(this.img); this.c.lineWidth = r; this.hit = new Uint8Array(c.width * c.height); this.host.prepend(c); this.host.classList.add('peek'); this.listen(c); return true;
    }
    listen(c) {
      const at = (e) => { const q = c.getBoundingClientRect(); return [(e.clientX - q.left) * this.r, (e.clientY - q.top) * this.r]; }; let pan = null, mt = -1e9;
      c.addEventListener('wheel', (e) => { e.preventDefault(); const [x, y] = at(e); this.zoomAt(x, y, this.opt.wheel ? this.opt.wheel(e) : Math.pow(1.0015, -e.deltaY)); }, { passive: false });
      c.addEventListener('mousedown', (e) => { if (e.button !== 1) return; e.preventDefault(); const t = performance.now(); if (t - mt < 350) { pan = null; this.user = false; this.fb = null; this.tf = -1e9; this.ask(); } else pan = at(e); mt = t; }); // bấm đúp nút giữa: xem toàn bản vẽ
      this.mv = (e) => { if (!pan) return; const q = at(e), v = this.v; if (v) this.setView({ s: v.s, x: v.x + q[0] - pan[0], y: v.y + q[1] - pan[1] }, true); pan = q; }; this.up = (e) => { if (e.button === 1) pan = null; };
      window.addEventListener('mousemove', this.mv); window.addEventListener('mouseup', this.up);
    }
    zoomAt(x, y, f) { const v = this.v; if (!v || !(f > 0)) return; const s = Math.min(1e7 * this.r, Math.max(1e-7 * this.r, v.s * f)), k = s / v.s; this.setView({ s, x: x - (x - v.x) * k, y: y - (y - v.y) * k }, true); }
    /** Nền, tờ giấy */
    base(c, v) {
      const W = this.cv.width, H = this.cv.height, q = this.paper; c.fillStyle = q ? this.opt.paperBg || '#3b4048' : this.bg; c.fillRect(0, 0, W, H); if (!q) return;
      const X = (x) => Math.max(-10, Math.min(W + 10, v.x + x * v.s)), Y = (y) => Math.max(-10, Math.min(H + 10, v.y - y * v.s)); c.fillStyle = '#ffffff'; c.fillRect(X(q[0]), Y(q[3]), X(q[2]) - X(q[0]), Y(q[1]) - Y(q[3]));
    }
    /** Đổi khung nhìn: hiện ngay ảnh cũ phóng theo, vẽ lại từ đầu ở canvas phụ */
    setView(v, user) {
      if (user) this.user = true; this.v = v; this.at = 0; this.hit.fill(0); this.base(this.c, v); const p = this.iv;
      if (p) { const k = v.s / p.s, W = this.cv.width, H = this.cv.height; this.base(this.cF, v); this.cF.drawImage(this.img, v.x - p.x * k, v.y - p.y * k, W * k, H * k); } this.ask();
    }
    /** Khung nhìn vừa phạm vi đã nhận (lề như ZOOM Extents) */
    fit() {
      this.fb = this.b.join(); const [x0, y0, x1, y1] = this.b, W = this.cv.width, H = this.cv.height, s = Math.min(W / Math.max(x1 - x0, 1e-6), H / Math.max(y1 - y0, 1e-6)) * 0.88, v = { s, x: W / 2 - (x0 + x1) / 2 * s, y: H / 2 + (y0 + y1) / 2 * s }, p = this.v;
      if (!p || Math.abs(p.s - v.s) >= 1e-3 * v.s || Math.abs(p.x - v.x) >= 1 || Math.abs(p.y - v.y) >= 1) this.setView(v);
    }
    /** Khung nhìn theo đơn vị của lớp View (điểm ảnh CSS, toạ độ bản vẽ); null: người dùng chưa phóng, kéo */
    view() { const v = this.v, r = this.r; return this.user && v ? { s: v.s / r, ox: v.x / r - this.o.x * v.s / r, oy: v.y / r + this.o.y * v.s / r } : null; }
    /** Vẽ tiếp trong khoảng ms */
    paint(ms) {
      if (this.dead || !this.L.length || (!this.cv && !this.open())) return; const t0 = performance.now(), c = this.c; if (!this.user && (!this.v || (this.at >= this.L.length - 1 && t0 - this.tf > 250) || t0 - this.tf > 900)) { this.fit(); this.tf = t0; }
      const { s, x: ox, y: oy } = this.v, W = this.cv.width, H = this.cv.height, hit = this.hit;
      while (this.at < this.L.length) {
        const F = this.L[this.at++], by = new Map(); if (F.R || F.S) { if (F.R) this.fills(F); else this.words(F); if (performance.now() - t0 > ms) break; continue; }
        for (let i = 0; i < F.length; i += 5) {
          const x0 = ox + F[i] * s, y0 = oy - F[i + 1] * s; let x1 = ox + F[i + 2] * s, y1 = oy - F[i + 3] * s; if ((x0 < 0 && x1 < 0) || (y0 < 0 && y1 < 0) || (x0 > W && x1 > W) || (y0 > H && y1 > H)) continue;
          if (Math.abs(x1 - x0) + Math.abs(y1 - y0) < 1) { const px = x0 | 0, py = y0 | 0; if (px < 0 || py < 0 || px >= W || py >= H) continue; const q = py * W + px; if (hit[q]) continue; hit[q] = 1; x1 = x0 + 1; y1 = y0; } // nét dưới một điểm ảnh: mỗi điểm ảnh chỉ vẽ một lần
          let p = by.get(F[i + 4]); if (!p) by.set(F[i + 4], p = new (this.opt.Path || Path2D)()); p.moveTo(x0, y0); p.lineTo(x1, y1);
        }
        for (const [k, p] of by) { c.strokeStyle = this.ink(k); c.stroke(p); }
        if (performance.now() - t0 > ms) break;
      }
      const all = this.at >= this.L.length; if (all) { this.cI.drawImage(this.buf, 0, 0); this.iv = this.v; } if (all || !this.iv) this.cF.drawImage(this.buf, 0, 0);
      if (!all) this.ask(); else if (this.doc && CAD.SHX && CAD.SHX.ver() !== this.sv) { this.sv = CAD.SHX.ver(); this.setView(this.v); } // phông nét vừa nạp xong: vẽ lại chữ bằng phông đó
      else if (this.doc && CAD.SHX && !this.shx && CAD.SHX.status(this.doc).some((f) => f.wait)) this.shx = setTimeout(() => { this.shx = 0; this.ask(); }, 200); // còn chờ phông
      else if (!this.user && this.fb !== this.b.join() && !this.last) this.last = setTimeout(() => { this.last = 0; this.ask(); }, 260); // phạm vi còn đổi so với lần căn trước: căn lại lần cuối
    }
    close() { this.dead = true; if (this.raf) cancelAnimationFrame(this.raf); if (this.last) clearTimeout(this.last); if (this.shx) clearTimeout(this.shx); if (this.mv) { window.removeEventListener('mousemove', this.mv); window.removeEventListener('mouseup', this.up); } if (this.cv) this.cv.remove(); this.host.classList.remove('peek'); this.L = []; this.hit = this.buf = this.img = null; }
  }
  CAD.Peek = { Maker, Painter, shape, lines };
})(globalThis.CAD = globalThis.CAD || {});
