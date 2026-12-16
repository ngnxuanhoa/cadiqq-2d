/* CADIQQ - Lớp vẽ GPU (WebGL) cho bản vẽ rất lớn.
   Các nét đơn giản của không gian mô hình (đoạn, tròn, cung, đa tuyến, elip, spline và nét con của khối chỉ gồm các loại đó)
   được chia nhỏ thành đoạn thẳng trong toạ độ thế giới, gom theo kiểu nét (màu + dạng đường) vào bộ đệm đỉnh trên GPU.
   Mỗi khung hình chỉ cần đổi ma trận biến đổi → vẽ hàng triệu đoạn trong vài mili giây.
   Dạng đường (nét đứt, chấm gạch...) tính trong bộ tô điểm ảnh theo quãng đường dọc nét.
   Sửa đối tượng (kể cả hàng loạt, hoàn tác/làm lại): cập nhật từng phần — "tắt" phần đỉnh cũ của chúng (gom các khoảng liền nhau,
   ghi một lần bằng bufferSubData) rồi ghi bản mới vào cuối lô cùng kiểu nét; lô hết chỗ thì thêm khúc bộ đệm mới (không chép lại
   bộ đệm cũ). Đỉnh đã tắt gấp đôi đỉnh còn dùng, mặt cắt mới chen giữa thứ tự vẽ, đổi chung (khối, lớp, kiểu kích thước), thu phóng xa → dựng lại.
   Nét có bề dày (khi bật hiển thị bề dày): mỗi đoạn thành một dải hai tam giác dựng trong bộ tô đỉnh
   (instancing, dùng lại đúng bộ đệm đỉnh của nét mảnh), bề dày tính theo điểm ảnh như Canvas2D.
   Chữ (TEXT, thuộc tính, chữ trong khối): mỗi ký tự một hình chữ nhật lấy mẫu từ atlas "trường khoảng cách"
   (SDF) → sắc nét ở mọi mức thu phóng.
   Mặt cắt: vùng chẵn–lẻ chia hình thang → tam giác (đặc, hoặc tô mờ khi mẫu dày hơn 2 điểm ảnh — quyết định trong bộ tô
   theo tỉ lệ hiện tại nên không phải dựng lại khi thu phóng); đường mẫu cắt sẵn theo vùng. Kích thước / dung sai hình học:
   đường, cung, mũi tên (tam giác), chữ SDF. Gradient, biên quá nhiều đỉnh, mẫu quá dày: Canvas2D vẽ chồng lên. */
(function (CAD) {
  'use strict';
  const G = CAD.G, E = CAD.E;
  const SIMPLE = { line: 1, circle: 1, arc: 1, pline: 1, ellipse: 1, spline: 1 };
  const MAXPAT = 8;

  /* ---------- Chia nhỏ hình thành các đường gấp khúc (thuần JS, kiểm thử được trong node) ---------- */
  const nArc = (r, sweep, tol) => {
    if (!(r > 0)) return 1;
    const t = Math.min(1, tol / r); const step = t >= 1 ? Math.PI / 2 : 2 * Math.acos(1 - t);
    return Math.max(2, Math.min(512, Math.ceil(Math.abs(sweep) / Math.max(step, 1e-3))));
  };
  function arcPts(out, c, r, a0, sw, tol, skipFirst) {
    const n = nArc(r, sw, tol);
    for (let i = skipFirst ? 1 : 0; i <= n; i++) { const a = a0 + sw * i / n; out.push(c.x + r * Math.cos(a), c.y + r * Math.sin(a)); }
  }
  /** Rút gọn dãy điểm mẫu (Douglas–Peucker): bỏ điểm cách dây cung ≤ tol. Spline/ellipse lấy mẫu dày cố định (64 điểm / nhịp);
   *  xem xa thì vài đoạn là đủ — khối chứa nhiều spline chèn hàng trăm lần không còn sinh hàng chục triệu đỉnh. Trả về [x0,y0,x1,y1,...] */
  function simplify(p, tol) {
    const n = p.length; const o = [];
    if (n < 3 || !(tol > 0)) { for (const q of p) o.push(q.x, q.y); return o; }
    const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1; const st = [0, n - 1]; const t2 = tol * tol;
    while (st.length) {
      const b = st.pop(), a = st.pop(); if (b - a < 2) continue;
      const A = p[a], B = p[b], dx = B.x - A.x, dy = B.y - A.y, L = dx * dx + dy * dy; let im = -1, dm = t2;
      for (let i = a + 1; i < b; i++) {
        const q = p[i]; let ex = q.x - A.x, ey = q.y - A.y;
        if (L > 0) { const t = Math.max(0, Math.min(1, (ex * dx + ey * dy) / L)); ex -= t * dx; ey -= t * dy; }
        const d2 = ex * ex + ey * ey; if (d2 > dm) { dm = d2; im = i; }
      }
      if (im >= 0) { keep[im] = 1; st.push(a, im, im, b); }
    }
    for (let i = 0; i < n; i++) if (keep[i]) o.push(p[i].x, p[i].y);
    return o;
  }
  /** Spline lấy mẫu thích nghi theo sai số: mỗi nhịp nút 4 đoạn, chia đôi khi điểm giữa lệch dây cung > tol,
   *  dày nhất 64 đoạn / nhịp như CAD.Curves.sSamples. Khối chèn nhiều lần: mỗi bản sao là spline mới (không dùng được bộ đệm mẫu),
   *  nên xem xa chỉ tính vài điểm / nhịp thay vì 64. */
  function splinePts(s, tol) {
    const CV = CAD.Curves;
    if (!(tol > 0) || !s.ctrl || !s.knots || !(s.deg >= 1) || s.knots.length < s.ctrl.length + s.deg + 1) return simplify(CV.curvePts(s), tol);
    const [u0, u1] = CV.sDom(s); const kn = [];
    for (const k of s.knots) if (k >= u0 && k <= u1 && (!kn.length || k > kn[kn.length - 1])) kn.push(k);
    if (kn.length < 2) return simplify(CV.curvePts(s), tol);
    const o = []; let P = CV.sPt(s, kn[0]); o.push(P.x, P.y);
    if (s.deg <= 1) { for (let i = 1; i < kn.length; i++) { P = CV.sPt(s, kn[i]); o.push(P.x, P.y); } return o; }
    const t2 = tol * tol;
    const seg = (ua, A, ub, B, lv) => { // ghi các điểm sau A đến hết B
      if (lv < 4) {
        const um = (ua + ub) / 2, Q = CV.sPt(s, um);
        const dx = B.x - A.x, dy = B.y - A.y, L = dx * dx + dy * dy; let ex = Q.x - A.x, ey = Q.y - A.y;
        if (L > 0) { const t = Math.max(0, Math.min(1, (ex * dx + ey * dy) / L)); ex -= t * dx; ey -= t * dy; }
        if (ex * ex + ey * ey > t2) { seg(ua, A, um, Q, lv + 1); seg(um, Q, ub, B, lv + 1); return; }
      }
      o.push(B.x, B.y);
    };
    for (let i = 0; i + 1 < kn.length; i++) {
      const a = kn[i], b = kn[i + 1];
      for (let j = 0; j < 4; j++) { const ua = a + (b - a) * j / 4, ub = j === 3 ? b : a + (b - a) * (j + 1) / 4; const B = CV.sPt(s, ub); seg(ua, P, ub, B, 0); P = B; }
    }
    return o;
  }
  /** Các đường gấp khúc [x0,y0,x1,y1,...] của đối tượng đơn giản, sai số dây cung ≤ tol (đơn vị thế giới) */
  function tess(e, tol) {
    switch (e.type) {
      case 'line': return [[e.p1.x, e.p1.y, e.p2.x, e.p2.y]];
      case 'circle': { const o = []; arcPts(o, e.c, e.r, 0, -Math.PI * 2, tol); return [o]; } // cùng chiều Canvas2D (nét đứt khớp pha)
      case 'arc': { const o = []; arcPts(o, e.c, e.r, e.a1, G.sweep(e.a1, e.a2), tol); return [o]; }
      case 'spline': return [splinePts(e, tol)];
      case 'ellipse': return [simplify(CAD.Curves.curvePts(e), tol)];
      case 'pline': {
        const segs = E.plineSegs(e); const out = []; let cur = null, lx = NaN, ly = NaN;
        if (!segs.length && e.pts && e.pts.length) return [[e.pts[0].x, e.pts[0].y, e.pts[0].x, e.pts[0].y]];
        for (const s of segs) {
          const a = s.k === 'L' ? s.a : s.p;
          if (!cur || Math.abs(a.x - lx) > 1e-9 || Math.abs(a.y - ly) > 1e-9) { cur = [a.x, a.y]; out.push(cur); }
          if (s.k === 'L') cur.push(s.b.x, s.b.y);
          else { const sw = G.sweep(s.a1, s.a2); if (s.b > 0) arcPts(cur, s.c, s.r, s.a1, sw, tol, true); else arcPts(cur, s.c, s.r, s.a2, -sw, tol, true); }
          lx = cur[cur.length - 2]; ly = cur[cur.length - 1];
        }
        return out;
      }
    }
    return [];
  }

  /* ---------- Atlas ký tự dạng trường khoảng cách (SDF) ----------
     Biến đổi khoảng cách Euclid chính xác (Felzenszwalb–Huttenlocher), hai bước 1 chiều theo cột rồi theo hàng. */
  const INF = 1e20;
  function edt1d(g, off, stride, n, f, v, z) {
    v[0] = 0; z[0] = -INF; z[1] = INF; f[0] = g[off];
    for (let q = 1, k = 0, s = 0; q < n; q++) {
      f[q] = g[off + q * stride]; const q2 = q * q;
      do { const r = v[k]; s = (f[q] - f[r] + q2 - r * r) / (q - r) / 2; } while (s <= z[k] && --k > -1);
      k++; v[k] = q; z[k] = s; z[k + 1] = INF;
    }
    for (let q = 0, k = 0; q < n; q++) { while (z[k + 1] < q) k++; const r = v[k], d = q - r; g[off + q * stride] = f[r] + d * d; }
  }
  function edt(g, w, h) {
    const n = Math.max(w, h); const f = new Float64Array(n), v = new Uint16Array(n), z = new Float64Array(n + 1);
    for (let x = 0; x < w; x++) edt1d(g, x, w, h, f, v, z);
    for (let y = 0; y < h; y++) edt1d(g, y * w, 1, w, f, v, z);
  }
  /** Độ phủ alpha (0..1, w×h) → SDF 0..255: biên chữ ở mức 255·(1 − CUT), đổi RAD điểm ảnh = toàn dải */
  const SDF_CUT = 0.25, SDF_RAD = 8;
  function sdf(alpha, w, h) {
    const n = w * h, out = new Uint8ClampedArray(n), go = new Float64Array(n), gi = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const a = alpha[i];
      go[i] = a >= 1 ? 0 : a <= 0 ? INF : Math.max(0, 0.5 - a) ** 2;
      gi[i] = a >= 1 ? INF : a <= 0 ? 0 : Math.max(0, a - 0.5) ** 2;
    }
    edt(go, w, h); edt(gi, w, h);
    for (let i = 0; i < n; i++) { const d = Math.sqrt(go[i]) - Math.sqrt(gi[i]); out[i] = Math.round(255 - 255 * (d / SDF_RAD + SDF_CUT)); }
    return out;
  }
  const FONT = '"Segoe UI", "Helvetica Neue", Arial, sans-serif', FONT_K = 1.4;
  const SZ = 48, PAD = 8, ML = Math.ceil(SZ * 0.12), BASE = PAD + Math.ceil(SZ * 1.15), CELLH = PAD * 2 + Math.ceil(SZ * 1.45), ATLAS = 2048;
  /** Các hình chữ nhật ký tự của một chữ, toạ độ thế giới.
   *  adv(ch): bề rộng tiến của ký tự ở cỡ SZ; glyph(ch): ô trong atlas {u0,v0,u1,v1,w} (w: bề rộng ô, điểm ảnh) hoặc null.
   *  Trả về null nếu có ký tự không lấy được ô (atlas đầy) → chữ này để Canvas2D vẽ. */
  /** Bố cục dòng như E.textLayout nhưng bề rộng = tổng bề rộng ký tự (không đo cả chuỗi: nhanh với hàng chục nghìn chữ khác nhau) */
  /** Bố cục dòng như E.textLayout; bề rộng dòng wpx (điểm ảnh atlas) = tổng bề rộng ký tự + kerning từng cặp
   *  (không đo cả chuỗi: nhanh với hàng chục nghìn chữ khác nhau). kern(a, b) có thể null. */
  function layoutFast(e, adv, kern) {
    const lines = E.textLines(e); const h = e.h; const ls = h * E.TEXT_LS; const n = lines.length; const ha = e.ha || 0, va = e.va || 0;
    const y0 = va === 3 ? -h : va === 2 ? ((n - 1) * ls + h) / 2 - h : va === 1 ? (n - 1) * ls + 0.3 * h : (n - 1) * ls;
    const k = h * FONT_K / SZ * (e.wf || 1);
    return { lines: lines.map((s, i) => {
      let wpx = 0, prev = null; for (const ch of s) { wpx += adv(ch) + (kern && prev !== null ? kern(prev, ch) : 0); prev = ch; }
      const w = wpx * k; return { s, x: ha === 1 || ha === 4 ? -w / 2 : ha === 2 ? -w : 0, y: y0 - i * ls, w, wpx };
    }) };
  }
  /* ---------- Mặt cắt: chia vùng & cắt đường mẫu bằng quét (nhanh, dùng cho GPU) ---------- */
  /** Tam giác [x,y,...] phủ vùng chẵn–lẻ của các vòng (mảng điểm {x,y}): quét theo dải y, cạnh hoạt động */
  function fillTris(pls) {
    const E2 = []; const ys = [];
    for (const P of pls) for (let i = 0, n = P.length; i < n; i++) {
      const a = P[i], b = P[(i + 1) % n]; ys.push(a.y);
      if (a.y === b.y) continue;
      E2.push(a.y < b.y ? { y0: a.y, y1: b.y, x0: a.x, k: (b.x - a.x) / (b.y - a.y) } : { y0: b.y, y1: a.y, x0: b.x, k: (a.x - b.x) / (a.y - b.y) });
    }
    ys.sort((p, q) => p - q); E2.sort((p, q) => p.y0 - q.y0);
    const out = []; let act = []; let ei = 0;
    for (let i = 0; i + 1 < ys.length; i++) {
      const y0 = ys[i], y1 = ys[i + 1]; if (y1 - y0 < 1e-12) continue; const ym = (y0 + y1) / 2;
      while (ei < E2.length && E2[ei].y0 < ym) act.push(E2[ei++]);
      act = act.filter((e) => e.y1 > ym);
      const cr = act.map((e) => ({ e, xm: e.x0 + e.k * (ym - e.y0) })).sort((p, q) => p.xm - q.xm);
      for (let j = 0; j + 1 < cr.length; j += 2) {
        const A = cr[j].e, B = cr[j + 1].e;
        const ax0 = A.x0 + A.k * (y0 - A.y0), ax1 = A.x0 + A.k * (y1 - A.y0), bx0 = B.x0 + B.k * (y0 - B.y0), bx1 = B.x0 + B.k * (y1 - B.y0);
        out.push(ax0, y0, bx0, y0, bx1, y1, ax0, y0, bx1, y1, ax1, y1);
      }
    }
    return out;
  }
  /** Đoạn mẫu [x0,y0,x1,y1,...] cắt theo vùng — cùng kết quả CAD.Hatch.segments nhưng mỗi cạnh chỉ xét các đường mẫu nó cắt.
   *  null nếu quá maxLines đường / quá limit đoạn */
  function patSegs(h, pls, maxLines = 20000, limit = 200000) {
    const H = CAD.Hatch; const fams = H.patOf(h).f; if (!fams) return [];
    const sc = h.scale || 1, A = h.ang || 0, org = h.org || { x: 0, y: 0 }; const out = []; let nLines = 0;
    for (const f of fams) {
      const a = G.rad(f[0]) + A; const ux = Math.cos(a), uy = Math.sin(a), nx = -uy, ny = ux;
      const o = G.add(org, G.rot({ x: f[1] * sc, y: f[2] * sc }, { x: 0, y: 0 }, A));
      const dx = f[3] * sc, dy = f[4] * sc; if (Math.abs(dy) < 1e-9) continue;
      const dashes = f.slice(5).map((v) => v * sc); const tot = dashes.reduce((q, v) => q + Math.abs(v), 0);
      let kmin = Infinity, kmax = -Infinity; const edges = [];
      for (const P of pls) for (let i = 0, n = P.length; i < n; i++) {
        const p = P[i], q = P[(i + 1) % n];
        const pu = (p.x - o.x) * ux + (p.y - o.y) * uy, pn = ((p.x - o.x) * nx + (p.y - o.y) * ny) / dy;
        const qu = (q.x - o.x) * ux + (q.y - o.y) * uy, qn = ((q.x - o.x) * nx + (q.y - o.y) * ny) / dy;
        if (pn === qn) continue; edges.push(pu, pn, qu, qn);
        kmin = Math.min(kmin, Math.ceil(Math.min(pn, qn))); kmax = Math.max(kmax, Math.floor(Math.max(pn, qn)));
      }
      if (!edges.length || kmax < kmin) continue;
      nLines += kmax - kmin + 1; if (nLines > maxLines) return null;
      const bk = new Array(kmax - kmin + 1); // giao điểm (theo u) của từng đường mẫu
      for (let i = 0; i < edges.length; i += 4) {
        const pu = edges[i], pn = edges[i + 1], qu = edges[i + 2], qn = edges[i + 3]; const lo = Math.min(pn, qn), hi = Math.max(pn, qn);
        for (let k = Math.ceil(lo); k < hi; k++) { // nửa mở [lo, hi): đỉnh chung hai cạnh chỉ tính một lần
          const t = (k - pn) / (qn - pn); const U = pu + (qu - pu) * t; const j = k - kmin; (bk[j] || (bk[j] = [])).push(U);
        }
      }
      for (let j = 0; j < bk.length; j++) {
        const ts = bk[j]; if (!ts || ts.length < 2) continue; ts.sort((p, q) => p - q);
        const k = j + kmin; const bx = o.x + nx * dy * k, by = o.y + ny * dy * k, sh = dx * k; // gốc đường k (dịch theo u: k·dx)
        const P = (U) => { out.push(bx + ux * U, by + uy * U); };
        for (let i = 0; i + 1 < ts.length; i += 2) {
          const a0 = ts[i], b0 = ts[i + 1]; if (b0 - a0 < 1e-9) continue;
          if (!dashes.length) { P(a0); P(b0); }
          else if (tot > 1e-9) {
            const a1 = a0 - sh, b1 = b0 - sh; let t = Math.floor(a1 / tot) * tot;
            while (t < b1) {
              for (const dd of dashes) {
                const len = Math.abs(dd); const s0 = t, s1 = t + len; t = s1;
                if (dd >= 0 && s1 >= a1 && s0 <= b1) { const c0 = Math.max(s0, a1), c1 = Math.min(dd === 0 ? s0 + 1e-3 * sc : s1, b1); if (c1 >= c0) { P(c0 + sh); P(c1 + sh); } }
                if (t >= b1) break;
              }
              if (out.length > limit * 4) return null;
            }
          }
          if (out.length > limit * 4) return null;
        }
      }
    }
    return out;
  }
  function textQuads(e, adv, glyph, kern, emit) {
    const L = layoutFast(e, adv, kern); const fs = e.h * FONT_K, u = fs / SZ, wf = e.wf || 1;
    const r = e.rot || 0, co = Math.cos(r), si = Math.sin(r), px = e.p.x, py = e.p.y; const out = emit ? null : [];
    // kiểm tra trước mọi ký tự có ô trong atlas (để không ghi dở dang)
    for (const l of L.lines) for (const ch of l.s) if (ch.trim() && !glyph(ch)) return null;
    for (const l of L.lines) {
      let pen = 0, prev = null;
      for (const ch of l.s) {
        if (kern && prev !== null) pen += kern(prev, ch); prev = ch;
        const a = adv(ch);
        if (ch.trim()) {
          const g = glyph(ch);
          const x0 = l.x + (pen - (PAD + ML)) * u * wf, x1 = x0 + g.w * u * wf, y1 = l.y + BASE * u, y0 = l.y - (CELLH - BASE) * u;
          const ax = px + co * x0 - si * y0, ay = py + si * x0 + co * y0, bx = px + co * x1 - si * y0, by = py + si * x1 + co * y0;
          const cx = px + co * x1 - si * y1, cy = py + si * x1 + co * y1, dx = px + co * x0 - si * y1, dy = py + si * x0 + co * y1;
          if (emit) emit(ax, ay, bx, by, cx, cy, dx, dy, g); else out.push([[ax, ay], [bx, by], [cx, cy], [dx, dy], g]);
        }
        pen += a;
      }
    }
    return emit ? true : out;
  }
  class Atlas {
    constructor() {
      this.cv = document.createElement('canvas'); this.cv.width = SZ * 4; this.cv.height = CELLH; this.cx = this.cv.getContext('2d', { willReadFrequently: true });
      this.cx.font = `${SZ}px ${FONT}`; this.cx.fontKerning = 'normal'; this.map = new Map(); this.advs = new Map(); this.kp = new Map();
      this.data = new Uint8Array(ATLAS * ATLAS); this.x = 0; this.y = 0; this.dirty = false; this.full = false;
    }
    adv(ch) { let a = this.advs.get(ch); if (a === undefined) { a = this.cx.measureText(ch).width; this.advs.set(ch, a); } return a; }
    /** Kerning của cặp ký tự (điểm ảnh atlas), đo một lần cho mỗi cặp */
    kern(a, b) {
      const k = a + b; let v = this.kp.get(k);
      if (v === undefined) { v = this.cx.measureText(k).width - this.adv(a) - this.adv(b); if (Math.abs(v) < 0.01) v = 0; this.kp.set(k, v); }
      return v;
    }
    glyphsOk(s) { for (const ch of Array.from(String(s))) if (ch.trim() && !this.glyph(ch)) return false; return true; }
    glyph(ch) {
      let g = this.map.get(ch); if (g !== undefined) return g;
      const cw = PAD * 2 + ML * 2 + Math.ceil(this.adv(ch));
      if (this.x + cw > ATLAS) { this.x = 0; this.y += CELLH; }
      if (this.y + CELLH > ATLAS || cw > ATLAS) { this.full = true; this.map.set(ch, null); return null; }
      const c = this.cx; if (this.cv.width < cw) { this.cv.width = cw; c.font = `${SZ}px ${FONT}`; }
      c.clearRect(0, 0, this.cv.width, this.cv.height); c.fillStyle = '#000'; c.textBaseline = 'alphabetic'; c.fillText(ch, PAD + ML, BASE);
      const img = c.getImageData(0, 0, cw, CELLH).data; const a = new Float64Array(cw * CELLH);
      for (let i = 0; i < a.length; i++) a[i] = img[i * 4 + 3] / 255;
      const d = sdf(a, cw, CELLH);
      for (let y = 0; y < CELLH; y++) this.data.set(d.subarray(y * cw, y * cw + cw), (this.y + y) * ATLAS + this.x);
      g = { u0: this.x / ATLAS, v0: this.y / ATLAS, u1: (this.x + cw) / ATLAS, v1: (this.y + CELLH) / ATLAS, w: cw };
      this.x += cw + 1; this.map.set(ch, g); this.dirty = true; return g;
    }
  }

  /* ---------- Bộ tô bóng ---------- */
  const VS = `attribute vec2 a_p; attribute float a_d; uniform vec2 u_k; uniform vec2 u_t; varying float v_d;
    void main() { v_d = a_d; gl_Position = vec4(a_p * u_k + u_t, 0.0, 1.0); }`;
  // u_hm > 0: đường mẫu mặt cắt — v_d là khoảng cách mẫu (thế giới), u_hm là tỉ lệ (điểm ảnh/đơn vị): dày hơn 2 điểm ảnh thì bỏ (vẽ tô mờ)
  const FS = `precision highp float; varying float v_d; uniform vec4 u_c; uniform float u_pat[${MAXPAT}]; uniform int u_n; uniform float u_tot; uniform float u_hm;
    void main() {
      if (u_hm > 0.0 && v_d * u_hm < 2.0) discard;
      if (u_n > 0) {
        float t = mod(v_d, u_tot); float acc = 0.0; bool on = true;
        for (int i = 0; i < ${MAXPAT}; i++) { if (i >= u_n) break; float L = abs(u_pat[i]); if (t < acc + L) { on = u_pat[i] >= 0.0; break; } acc += L; }
        if (!on) discard;
      }
      gl_FragColor = u_c;
    }`;
  // Nét dày: mỗi đoạn (một "instance" = cặp đỉnh liền nhau trong bộ đệm GL_LINES) thành hình chữ nhật rộng u_w điểm ảnh, đầu vuông
  const VSW = `attribute vec3 a_a; attribute vec3 a_b; attribute vec2 a_c; uniform vec2 u_k; uniform vec2 u_t; uniform vec2 u_px; uniform float u_w; varying float v_d;
    void main() {
      vec2 pa = a_a.xy * u_k + u_t, pb = a_b.xy * u_k + u_t; vec2 dv = (pb - pa) / u_px; float L = length(dv);
      vec2 t = L > 1e-6 ? dv / L : vec2(1.0, 0.0); vec2 n = vec2(-t.y, t.x);
      vec2 off = (n * a_c.y + t * (a_c.x * 2.0 - 1.0)) * (u_w * 0.5);
      v_d = mix(a_a.z, a_b.z, a_c.x);
      gl_Position = vec4(mix(pa, pb, a_c.x) + off * u_px, 0.0, 1.0);
    }`;
  // Mặt cắt có thứ tự vẽ: a_z = số thứ tự mặt cắt → độ sâu (mặt cắt vẽ sau nằm trên, che cả đường mẫu của mặt cắt dưới như Canvas2D)
  const VSZ = `attribute vec2 a_p; attribute float a_d; attribute float a_z; uniform vec2 u_k; uniform vec2 u_t; uniform float u_zn; varying float v_d;
    void main() { v_d = a_d; gl_Position = vec4(a_p * u_k + u_t, a_z < 0.0 ? -0.999999 : 1.0 - 2.0 * (a_z + 1.0) / (u_zn + 2.0), 1.0); }`;
  // Vùng tô (mặt cắt đặc, mũi tên kích thước): v_d = 0 → đặc; v_d > 0 → khoảng cách mẫu: tô mờ 35 % khi mẫu dày hơn 2 điểm ảnh (như Canvas2D)
  // u_op: lượt 1 chỉ phần đặc (ghi độ sâu), lượt 0 chỉ phần mờ (không ghi độ sâu → hoà màu với lớp dưới như Canvas2D)
  const FSF = `precision highp float; varying float v_d; uniform vec4 u_c; uniform float u_s; uniform float u_op;
    void main() {
      float a = v_d <= 0.0 ? 1.0 : (v_d * u_s < 2.0 ? 0.35 : 0.0); if (a <= 0.0 || (a >= 1.0) != (u_op > 0.5)) discard;
      gl_FragColor = vec4(u_c.rgb * a, a);
    }`;
  const VST = `attribute vec2 a_p; attribute vec2 a_uv; uniform vec2 u_k; uniform vec2 u_t; varying vec2 v_uv;
    void main() { v_uv = a_uv; gl_Position = vec4(a_p * u_k + u_t, 0.0, 1.0); }`;
  const FST = `#extension GL_OES_standard_derivatives : enable
    precision mediump float; varying vec2 v_uv; uniform sampler2D u_tex; uniform vec4 u_c;
    void main() {
      float d = texture2D(u_tex, v_uv).a; float w = max(fwidth(d) * 0.75, 0.004);
      float a = smoothstep(${(1 - 0.25).toFixed(2)} - w, ${(1 - 0.25).toFixed(2)} + w, d); if (a < 0.01) discard;
      gl_FragColor = vec4(u_c.rgb * a, a);
    }`;
  /** Đỉnh suy biến (ngoài màn hình) để tắt n đỉnh có st thành phần */
  const DEGEN = {};
  function degen(st, n) {
    let a = DEGEN[st]; if (!a || a.length < n * st) { a = new Float32Array(Math.max(n, 4096) * st); for (let i = 0; i < a.length; i += st) { a[i] = 1e30; a[i + 1] = 1e30; } DEGEN[st] = a; }
    return a.subarray(0, n * st);
  }
  /** Ghép các khối nhớ tạm của một kiểu nét thành một mảng */
  function concat(s, st) { const data = new Float32Array(s.n * st); let o = 0; for (const ch of s.chunks) { data.set(ch.f.subarray(0, ch.n), o); o += ch.n; } return data; }
  const rgb = (s) => { const m = /^#?([0-9a-f]{6})$/i.exec(s || ''); const n = m ? parseInt(m[1], 16) : 0xffffff; return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255, 1]; };

  class GLLayer {
    constructor(gl0) {
      this.ok = false; this.built = null; this.baked = new Map(); this.batches = []; this.tbatches = []; this.bmap = new Map(); this.zOf = new Map(); this.zGone = new Map(); this.hz = 0; this.dead = 0; this.killed = 0; this.stats = {}; this.rest = []; this.loose = new Set();
      if (gl0) { this.gl = gl0; this.init(); return; } // kiểm thử: ngữ cảnh WebGL giả
      if (typeof document === 'undefined') return;
      this.canvas = document.createElement('canvas');
      let gl = null; try { gl = this.canvas.getContext('webgl', { antialias: true, alpha: true, depth: true, premultipliedAlpha: true, preserveDrawingBuffer: true }); } catch (e) { gl = null; }
      if (!gl) return;
      this.gl = gl;
      this.canvas.addEventListener('webglcontextlost', (ev) => { ev.preventDefault(); this.ok = false; this.built = null; this.batches = []; this.baked = new Map(); });
      this.canvas.addEventListener('webglcontextrestored', () => this.init());
      this.init();
    }
    init() {
      const gl = this.gl;
      const sh = (t, src) => { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
      try {
        const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(p);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
        this.prog = p; this.loc = { p: gl.getAttribLocation(p, 'a_p'), d: gl.getAttribLocation(p, 'a_d'), k: gl.getUniformLocation(p, 'u_k'), t: gl.getUniformLocation(p, 'u_t'),
          c: gl.getUniformLocation(p, 'u_c'), pat: gl.getUniformLocation(p, 'u_pat'), n: gl.getUniformLocation(p, 'u_n'), tot: gl.getUniformLocation(p, 'u_tot'), hm: gl.getUniformLocation(p, 'u_hm') };
        this.ok = true;
      } catch (err) { this.ok = false; if (typeof console !== 'undefined') console.warn('WebGL:', err.message); return; }
      const link = (vs, fs) => { const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); return p; };
      // nét dày (cần instancing)
      this.inst = gl.getExtension('ANGLE_instanced_arrays'); this.wide = null;
      if (this.inst) try {
        const p = link(VSW, FS); const g = (n) => gl.getUniformLocation(p, n);
        this.wide = { p, a: gl.getAttribLocation(p, 'a_a'), b: gl.getAttribLocation(p, 'a_b'), c: gl.getAttribLocation(p, 'a_c'), k: g('u_k'), t: g('u_t'), px: g('u_px'), w: g('u_w'), col: g('u_c'), pat: g('u_pat'), n: g('u_n'), tot: g('u_tot') };
        this.corner = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.corner); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, -1, 1, -1, 1, 1, 0, -1, 1, 1, 0, 1]), gl.STATIC_DRAW);
      } catch (err) { this.wide = null; console.warn('WebGL nét dày:', err.message); }
      // vùng tô
      this.fill = null;
      try {
        const p = link(VSZ, FSF); const g = (n) => gl.getUniformLocation(p, n); this.fill = { p, pos: gl.getAttribLocation(p, 'a_p'), d: gl.getAttribLocation(p, 'a_d'), z: gl.getAttribLocation(p, 'a_z'), k: g('u_k'), t: g('u_t'), zn: g('u_zn'), col: g('u_c'), s: g('u_s'), op: g('u_op') };
        const q = link(VSZ, FS); const h = (n) => gl.getUniformLocation(q, n); this.hl = { p: q, pos: gl.getAttribLocation(q, 'a_p'), d: gl.getAttribLocation(q, 'a_d'), z: gl.getAttribLocation(q, 'a_z'), k: h('u_k'), t: h('u_t'), zn: h('u_zn'), col: h('u_c'), hm: h('u_hm'), n: h('u_n'), tot: h('u_tot') };
      } catch (err) { this.fill = null; this.hl = null; console.warn('WebGL vùng tô:', err.message); }
      // chữ (cần đạo hàm màn hình cho biên SDF)
      this.txt = null;
      if (gl.getExtension('OES_standard_derivatives')) try {
        const p = link(VST, FST); const g = (n) => gl.getUniformLocation(p, n);
        this.txt = { p, pos: gl.getAttribLocation(p, 'a_p'), uv: gl.getAttribLocation(p, 'a_uv'), k: g('u_k'), t: g('u_t'), tex: g('u_tex'), col: g('u_c') };
        this.atlas = new Atlas(); this.tex = gl.createTexture(); this.texFull = false;
      } catch (err) { this.txt = null; console.warn('WebGL chữ:', err.message); }
    }
    /** Đối tượng đã nằm trong bộ đệm GPU (Canvas2D bỏ qua) */
    has(e) { return this.baked.has(e); }
    release() {
      const gl = this.gl; if (gl) for (const b of [...this.batches, ...(this.tbatches || [])]) for (const sg of b.segs || []) gl.deleteBuffer(sg.buf);
      this.batches = []; this.tbatches = []; this.bmap = new Map(); this.baked = new Map(); this.built = null; this.killed = 0; this.dead = 0; this.rest = []; this.loose = new Set(); this._others = null;
      this.zOf = new Map(); this.zGone = new Map(); this.hz = 0;
    }
    /** Đối tượng Canvas2D phải vẽ (không nằm trên GPU), theo thứ tự bản vẽ */
    others(ix) {
      if (this._others && this._others.ver === ix.ver) return this._others.list;
      const seen = new Set(); const arr = [];
      for (const e of this.rest) if (!seen.has(e) && !this.baked.has(e) && ix.map.has(e)) { seen.add(e); arr.push(e); }
      for (const e of this.loose) if (!seen.has(e) && !this.baked.has(e) && ix.map.has(e)) { seen.add(e); arr.push(e); }
      arr.sort((a, b) => ix.map.get(a).ord - ix.map.get(b).ord);
      this._others = { ver: ix.ver, list: arr }; return arr;
    }

    /** Đồng bộ bộ đệm với bản vẽ: đối tượng đổi → tắt đỉnh cũ rồi ghi bản mới vào cuối bộ đệm (cập nhật từng phần);
     *  đổi chung (khối, lớp, kiểu kích thước...), thu phóng xa, đổi quá 3/4 bản vẽ, đỉnh đã tắt quá nhiều → dựng lại */
    sync(doc, list, scale) {
      const ix = CAD.Spatial.indexOf(doc, list); const B = this.built;
      const lodOk = B && scale <= B.scale * 4 && scale >= B.scale / 16;
      if (B && B.list === list && B.doc === doc && lodOk) {
        if (B.ver === ix.ver) return true;
        const ch = ix.changesSince(B.ver, false); // thay đổi chưa rà soát xong sẽ đến ở phiên bản sau (CAD.Spatial.onLate vẽ lại)
        let n = 0; if (ch) for (const e of ch) if (ix.map.has(e)) n++; // số đối tượng phải chia nhỏ lại (hoàn tác: bản cũ chỉ cần tắt)
        if (ch && n <= Math.max(5000, (this.baked.size + this.rest.length) * 0.75) && this.patch(doc, ix, ch)) { B.ver = ix.ver; this._others = null; return true; }
        this.lastWhy = !ch ? 'all' : this.stats.why || 'many';
      }
      this.build(doc, list, scale, ix); this.lastWhy = ''; return true;
    }
    /** Tắt đỉnh của các đối tượng (ghi đỉnh suy biến ngoài màn hình): gom các khoảng liền nhau của cùng bộ đệm thành một lần ghi */
    killAll(ents) {
      const bySeg = new Map(); let n = 0;
      for (const e of ents) {
        const r = this.baked.get(e); if (!r) continue; this.baked.delete(e); this.zOf.delete(e); this.killed++;
        for (const [sg, off, cnt, b] of r) { let a = bySeg.get(sg); if (!a) { a = []; bySeg.set(sg, a); } a.push(off, cnt); b.dead += cnt; n += cnt; }
      }
      this.dead += n; if (!n || !this.gl) return n;
      const gl = this.gl;
      for (const [sg, a] of bySeg) {
        const idx = []; for (let i = 0; i < a.length; i += 2) idx.push(i); idx.sort((p, q) => a[p] - a[q]);
        const st = sg.stride; let s0 = -1, s1 = -1;
        const flush = () => { if (s1 > s0) { gl.bindBuffer(gl.ARRAY_BUFFER, sg.buf); gl.bufferSubData(gl.ARRAY_BUFFER, s0 * st * 4, degen(st, s1 - s0)); } };
        for (const i of idx) { const o = a[i], c = a[i + 1]; if (o === s1) s1 += c; else { flush(); s0 = o; s1 = o + c; } }
        flush();
      }
      return n;
    }
    kill(e) { this.killAll([e]); }
    /** Cập nhật từng phần: tắt bản cũ của đối tượng đổi, ghi bản mới vào cuối bộ đệm cùng kiểu nét (thiếu chỗ thì thêm khúc bộ đệm mới).
     *  Trả về false nếu nên dựng lại toàn bộ (đỉnh đã tắt quá nhiều, thứ tự chồng mặt cắt không giữ được) */
    patch(doc, ix, ch) {
      const B = this.built; const t0 = Date.now();
      // mặt cắt giữ số thứ tự cũ theo id (hoàn tác/làm lại thay đối tượng mới cùng id; đối tượng bị xoá: nhớ để hoàn tác trả lại đúng chỗ);
      // mặt cắt mới phải nằm trên mọi mặt cắt đang có
      const zStash = new Map();
      for (const e of ch) { const z = this.zOf.get(e); if (z && e.id != null) { zStash.set(e.id, z.slice()); if (!ix.map.has(e)) this.zGone.set(e.id, z.slice()); } }
      // sau lần này đỉnh đã tắt gấp đôi đỉnh còn dùng (bản vẽ rất lớn: bằng) → dựng lại luôn để thu hồi bộ nhớ (quyết trước khi ghi gì)
      let k = 0; for (const e of ch) { const r = this.baked.get(e); if (r) for (const x of r) k += x[2]; }
      const live = this.totalVerts() - this.dead; // bản mới coi như cùng cỡ bản cũ
      if (this.dead + k > Math.max(65536, live * (live < 2e6 ? 2 : 1))) { this.stats.why = 'dead'; return false; }
      this.killAll(ch); const t1 = Date.now();
      const cur = []; for (const e of ch) { const en = ix.map.get(e); if (en) cur.push(en); }
      cur.sort((p, q) => p.ord - q.ord);
      const fresh = []; // [chủ, số thứ tự mới]
      const zFor = (owner) => {
        let q = owner.id != null ? zStash.get(owner.id) : null;
        if (!q && owner.id != null && this.zGone.has(owner.id)) { q = this.zGone.get(owner.id); this.zGone.delete(owner.id); zStash.set(owner.id, q); }
        if (q && q.length) return q.shift();
        const z = this.hz++; fresh.push(owner); return z;
      };
      const bk = this.baker(doc, 0.25 / B.scale, B.ox, B.oy, zFor, this.stats.hsegs || 0);
      for (const en of cur) { const e = en.e; this.loose.delete(e); if (!bk.one(e)) this.loose.add(e); }
      if (fresh.length) { // mặt cắt mới vẽ trên cùng: chỉ đúng khi nó đứng sau mọi mặt cắt khác trong thứ tự bản vẽ
        const fs = new Set(fresh); let maxOld = -Infinity, minNew = Infinity;
        for (const o of this.zOf.keys()) if (!fs.has(o)) { const en = ix.map.get(o); if (en && en.ord > maxOld) maxOld = en.ord; }
        for (const o of bk.zOf.keys()) if (!fs.has(o)) { const en = ix.map.get(o); if (en && en.ord > maxOld) maxOld = en.ord; }
        for (const o of fresh) { const en = ix.map.get(o); if (en && en.ord < minNew) minNew = en.ord; }
        if (minNew < maxOld) { this.stats.why = 'order'; return false; }
      }
      const t2 = Date.now(); const gl = this.gl; const DYN = gl ? gl.DYNAMIC_DRAW : 0;
      const put = (s, isText) => { // gộp kiểu nét tạm vào lô cùng khoá: ghi một lần vào khúc cuối (hoặc khúc mới)
        if (!s.n) return;
        let b = this.bmap.get(s.key);
        if (!b) { b = s; b.segs = []; b.dead = 0; b.rgba = rgb(b.color); this.bmap.set(s.key, b); (isText ? this.tbatches : this.batches).push(b); }
        const st = s.stride || 3; let sg = b.segs[b.segs.length - 1];
        if (!sg || sg.cap - sg.n < s.n) {
          const cap = Math.max(s.n * 2, Math.ceil(b.n / 4), 4096);
          sg = { buf: gl ? gl.createBuffer() : null, n: 0, cap, stride: st }; b.segs.push(sg);
          if (gl) { gl.bindBuffer(gl.ARRAY_BUFFER, sg.buf); gl.bufferData(gl.ARRAY_BUFFER, cap * st * 4, DYN); }
        }
        const data = concat(s, st); const n = s.n;
        if (gl) { gl.bindBuffer(gl.ARRAY_BUFFER, sg.buf); gl.bufferSubData(gl.ARRAY_BUFFER, sg.n * st * 4, data); }
        s.seg = sg; s.base = sg.n; s.batch = b; s.chunks = null; s.cur = null; sg.n += n; if (b === s) b.n = n; else b.n += n;
      };
      for (const s of bk.styles.values()) put(s, false);
      for (const s of bk.tstyles.values()) put(s, true);
      for (const [owner, r] of bk.rec) { for (const x of r) { const s = x[0]; x[0] = s.seg; x[1] += s.base; x[3] = s.batch; } this.baked.set(owner, r); }
      for (const [o, z] of bk.zOf) this.zOf.set(o, z);
      this.uploadAtlas();
      B.zn = this.hz;
      const st = this.stats; st.patch = Date.now() - t0; st.pKill = t1 - t0; st.pBake = t2 - t1; st.pUp = Date.now() - t2; st.why = ''; st.patched = (st.patched || 0) + cur.length; st.hsegs = bk.hsegs; st.dead = this.dead; st.verts = this.totalVerts();
      return true;
    }
    totalVerts() { let n = 0; for (const b of this.batches) n += b.n; for (const b of this.tbatches || []) n += b.n; return n; }
    uploadAtlas() {
      const AT = this.txt ? this.atlas : null; const gl = this.gl; if (!AT || !AT.dirty || !gl) return;
      gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); // nạp atlas lên GPU (kèm mipmap cho chữ nhỏ)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.ALPHA, ATLAS, ATLAS, 0, gl.ALPHA, gl.UNSIGNED_BYTE, AT.data);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      AT.dirty = false;
    }
    /** Bộ chia nhỏ đối tượng thành đỉnh, gom theo kiểu nét (khối nhớ tạm). one(e): false nếu Canvas2D phải vẽ e.
     *  rec: chủ → [[kiểu, đỉnh đầu, số đỉnh], ...] (các khoảng liền nhau của cùng kiểu đã gộp); zFor(chủ): số thứ tự mặt cắt mới */
    baker(doc, tol, ox, oy, zFor, hsegs0) {
      const styles = new Map(); const vis = new Map(); const rec = new Map(); const zOf = new Map();
      const addRec = (owner, s, start, cnt) => {
        if (!cnt) return; let r = rec.get(owner); if (!r) { r = []; rec.set(owner, r); }
        const l = r[r.length - 1]; if (l && l[0] === s && l[1] + l[2] === start) l[2] += cnt; else r.push([s, start, cnt, null]);
      };
      const visible = (x) => { let v = vis.get(x.layer); if (v === undefined) { v = doc.isVisible(x); vis.set(x.layer, v); } return v; };
      const styleOf = (x) => {
        const plain = !x.type; const color = plain ? x.color : doc.colorOf(x), lt = plain ? x.lt : doc.ltOf(x), lts = x.lts || 1, lw = plain ? x.lw : doc.lwOf(x); const key = color + '|' + lt + '|' + lts + '|' + lw;
        let s = styles.get(key); if (!s) { s = { key, color, lt, lts, lw, chunks: [], n: 0, stride: 3 }; styles.set(key, s); } return s;
      };
      // chữ: gom theo màu, mỗi ký tự 2 tam giác, đỉnh [x, y, u, v]
      const AT = this.txt ? this.atlas : null; const tstyles = new Map();
      const adv = AT && ((ch) => AT.adv(ch)), glyph = AT && ((ch) => AT.glyph(ch)), kern = AT && ((x, y) => AT.kern(x, y));
      const pushText = (x, owner, color) => {
        if (!AT || !x.text || !(x.h > 0)) return !!AT && !!x.h; // chữ rỗng: coi như đã vẽ
        color = color || doc.colorOf(x); const key = 't|' + color; let s = tstyles.get(key); if (!s) { s = { key, color, chunks: [], cur: null, n: 0, stride: 4 }; tstyles.set(key, s); }
        const start = s.n;
        const ok = textQuads(x, adv, glyph, kern, (ax, ay, bx, by, cx, cy, dx, dy, g) => {
          let A = s.cur; if (!A || A.n + 24 > A.f.length) { A = { f: new Float32Array(Math.min(1 << 21, Math.max(1 << 12, s.n * 4))), n: 0 }; s.chunks.push(A); s.cur = A; }
          const f = A.f; let k = A.n; ax -= ox; bx -= ox; cx -= ox; dx -= ox; ay -= oy; by -= oy; cy -= oy; dy -= oy;
          f[k++] = ax; f[k++] = ay; f[k++] = g.u0; f[k++] = g.v1; f[k++] = bx; f[k++] = by; f[k++] = g.u1; f[k++] = g.v1; f[k++] = cx; f[k++] = cy; f[k++] = g.u1; f[k++] = g.v0;
          f[k++] = ax; f[k++] = ay; f[k++] = g.u0; f[k++] = g.v1; f[k++] = cx; f[k++] = cy; f[k++] = g.u1; f[k++] = g.v0; f[k++] = dx; f[k++] = dy; f[k++] = g.u0; f[k++] = g.v0;
          A.n = k; s.n += 6;
        });
        if (!ok) return false;
        addRec(owner, s, start, s.n - start);
        return true;
      };
      const TEXTY = { text: 1, attdef: 1 }; const asText = (x) => (x.type === 'attdef' ? E.attdefText(x) : x);
      // gom đỉnh: [x, y, quãng đường] cho từng cặp đầu–cuối đoạn (GL_LINES)
      const push = (s, polys, owner) => {
        const grow = () => { const a = { f: new Float32Array(Math.min(1 << 20, Math.max(1 << 12, s.n * 3))), n: 0 }; s.chunks.push(a); s.cur = a; return a; }; // khối nhớ lớn dần
        let arr = s.cur || grow();
        const start = s.n;
        for (const P of polys) {
          let d = 0;
          for (let i = 0; i + 3 < P.length; i += 2) {
            const x0 = P[i] - ox, y0 = P[i + 1] - oy, x1 = P[i + 2] - ox, y1 = P[i + 3] - oy; const L = Math.hypot(x1 - x0, y1 - y0);
            if (arr.n + 6 > arr.f.length) arr = grow();
            const f = arr.f; let k = arr.n; f[k++] = x0; f[k++] = y0; f[k++] = d; d += L; f[k++] = x1; f[k++] = y1; f[k++] = d; arr.n = k; s.n += 2;
          }
        }
        addRec(owner, s, start, s.n - start); // [bộ đệm, đỉnh đầu, số đỉnh]
      };
      // đỉnh thô [x, y, d] (vùng tô: d = khoảng cách mẫu; đường mẫu mặt cắt: d = khoảng cách mẫu)
      const kindStyle = (kind, color) => { const key = kind + '|' + color; let s = styles.get(key); if (!s) { s = { key, kind, color, lt: 'CONTINUOUS', lts: 1, lw: 0, chunks: [], n: 0, stride: 4 }; styles.set(key, s); } return s; };
      const vtx = (s, x, y, d, z) => { // [x, y, d, thứ tự]
        let A = s.cur; if (!A || A.n + 4 > A.f.length) { A = { f: new Float32Array(Math.min(1 << 20, Math.max(1 << 12, s.n * 4))), n: 0 }; s.chunks.push(A); s.cur = A; }
        const f = A.f; f[A.n++] = x - ox; f[A.n++] = y - oy; f[A.n++] = d; f[A.n++] = z; s.n++;
      };
      const mark = (s, start, owner) => addRec(owner, s, start, s.n - start);
      const FILL = !!this.fill;
      // Mặt cắt: vùng (chẵn–lẻ) chia hình thang → tam giác; đường mẫu cắt sẵn theo vùng. Bỏ qua (Canvas2D vẽ): gradient, biên quá nhiều đỉnh, mẫu quá dày
      const H = CAD.Hatch; const HSEG_MAX = 3e6; const self = { hsegs: hsegs0 };
      const prepHatch = (h) => {
        if (!FILL || h.grad || !h.loops || !h.loops.length) return null;
        const pls = H.polys(h); let np = 0; for (const p of pls) np += p.length; if (!np || np > 200000) return null;
        const tri = fillTris(pls);
        if (H.isSolid(h)) return { tri, sp: 0, segs: null };
        const sp = Math.min(H.minSpacing(h), 1e30); if (!(sp > 0)) return null;
        const segs = patSegs(h, pls); if (!segs || self.hsegs + segs.length / 4 > HSEG_MAX) return null;
        self.hsegs += segs.length / 4; return { tri, sp, segs };
      };
      const putHatch = (h, job, owner) => {
        const color = doc.colorOf(h); const z = zFor(owner); let zs = zOf.get(owner); if (!zs) { zs = []; zOf.set(owner, zs); } zs.push(z);
        if (job.tri.length) { const s = kindStyle('f', color), st = s.n; const T = job.tri; for (let i = 0; i < T.length; i += 2) vtx(s, T[i], T[i + 1], job.sp, z); mark(s, st, owner); }
        if (job.segs && job.segs.length) { const s = kindStyle('hl', color), st = s.n; const S = job.segs; for (let i = 0; i < S.length; i += 2) vtx(s, S[i], S[i + 1], job.sp, z); mark(s, st, owner); }
      };
      // Kích thước / dung sai hình học: đường, cung, mũi tên (tam giác / chấm), chữ
      const prepDim = (x) => {
        if (!AT || !FILL) return null;
        const g = x.type === 'fcf' ? CAD.Tol.fcfGeom(x) : E.dimGeom(x, doc.dimStyle);
        for (const q of g.texts) if (q.s && !AT.glyphsOk(q.s)) return null;
        return g;
      };
      const putDim = (x, g, owner) => {
        const color = doc.colorOf(x); const s = styleOf({ color, lt: 'CONTINUOUS', lts: 1, lw: doc.lwOf(x) });
        const polys = g.lines.map((l) => [l[0].x, l[0].y, l[1].x, l[1].y]);
        for (const a of g.arcs) { const P = []; arcPts(P, a.c, a.r, a.a1, G.sweep(a.a1, a.a2), tol); polys.push(P); }
        push(s, polys, owner);
        if (g.arrows.length) {
          const f = kindStyle('f', color), st = f.n; const Z = -1; // mũi tên kích thước: trên mọi mặt cắt
          for (const a of g.arrows) {
            if (a.dot) { const n = 16; for (let i = 0; i < n; i++) { const t0 = 2 * Math.PI * i / n, t1 = 2 * Math.PI * (i + 1) / n; vtx(f, a.c.x, a.c.y, 0, Z); vtx(f, a.c.x + a.r * Math.cos(t0), a.c.y + a.r * Math.sin(t0), 0, Z); vtx(f, a.c.x + a.r * Math.cos(t1), a.c.y + a.r * Math.sin(t1), 0, Z); } }
            else for (let i = 0; i < 3; i++) vtx(f, a.pts[i].x, a.pts[i].y, 0, Z);
          }
          mark(f, st, owner);
        }
        for (const q of g.texts) pushText({ p: q.p, rot: q.rot, text: q.s, h: q.h, ha: q.ha, va: q.va }, owner, color);
      };
      const DIMS = { dim: 1, fcf: 1 };
      const cnt = { ents: 0, skipped: 0, texts: 0, hatches: 0, dims: 0 }; // ents: số đối tượng đưa lên GPU
      const done = (e) => { if (!rec.has(e)) rec.set(e, []); cnt.ents++; return true; };
      const one = (e) => {
        const t = e.type;
        if (SIMPLE[t]) { if (!visible(e)) return false; push(styleOf(e), tess(e, tol), e); return done(e); }
        if (TEXTY[t] && AT) { if (visible(e) && pushText(asText(e), e)) { cnt.texts++; return done(e); } return false; }
        if (t === 'hatch' && visible(e)) { const j = prepHatch(e); if (!j) return false; putHatch(e, j, e); cnt.hatches++; return done(e); }
        if (DIMS[t] && visible(e)) { const g = prepDim(e); if (!g) return false; putDim(e, g, e); cnt.dims++; return done(e); }
        if (t === 'insert' && visible(e)) {
          const xs = CAD.Blocks.expand(e, doc); if (!xs.length) { cnt.skipped++; return false; }
          // mọi đối tượng con đều phải đưa lên GPU được (chuẩn bị trước, chưa ghi đỉnh nào)
          const jobs = [];
          for (const x of xs) {
            if (!visible(x)) { jobs.push(null); continue; }
            const xt = x.type; let j = null;
            if (SIMPLE[xt]) j = 1; else if (AT && TEXTY[xt]) j = !x.text || AT.glyphsOk(asText(x).text) ? 1 : null;
            else if (xt === 'hatch') j = prepHatch(x); else if (DIMS[xt]) j = prepDim(x);
            if (!j) { cnt.skipped++; return false; } jobs.push(j);
          }
          xs.forEach((x, i) => {
            const j = jobs[i]; if (!j) return; const xt = x.type;
            if (SIMPLE[xt]) push(styleOf(x), tess(x, tol), e); else if (TEXTY[xt]) pushText(asText(x), e);
            else if (xt === 'hatch') putHatch(x, j, e); else putDim(x, j, e);
          });
          return done(e);
        }
        return false;
      };
      return { one, styles, tstyles, rec, zOf, cnt, get hsegs() { return self.hsegs; } };
    }
    build(doc, list, scale, ix) {
      const t0 = Date.now(); this.release();
      const gl = this.gl; const tol = 0.25 / scale;
      const ext = ix.tree.data; const ox = isFinite(ext.minx) ? (ext.minx + ext.maxx) / 2 : 0, oy = isFinite(ext.miny) ? (ext.miny + ext.maxy) / 2 : 0;
      let hz = 0; // số thứ tự mặt cắt (theo thứ tự bản vẽ)
      const bk = this.baker(doc, tol, ox, oy, () => hz++, 0);
      const rest = [];
      for (const e of list) if (!bk.one(e)) rest.push(e);
      // mỗi kiểu nét một lô, ban đầu một khúc bộ đệm vừa khít (thêm khúc khi cập nhật từng phần)
      const mk = (s) => {
        const st = s.stride || 3; const data = concat(s, st); const buf = gl ? gl.createBuffer() : null;
        if (gl) { gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); }
        const sg = { buf, n: s.n, cap: s.n, stride: st };
        s.segs = [sg]; s.dead = 0; s.rgba = rgb(s.color); s.chunks = null; s.cur = null; s.seg = sg; this.bmap.set(s.key, s); return s;
      };
      const batches = [], tb = [];
      for (const s of bk.styles.values()) if (s.n) batches.push(mk(s));
      for (const s of bk.tstyles.values()) if (s.n) tb.push(mk(s));
      for (const r of bk.rec.values()) for (const x of r) { x[3] = x[0]; x[0] = x[0].seg; }
      this.hz = hz; this.zOf = bk.zOf;
      this.uploadAtlas();
      this.rest = rest;
      this.baked = bk.rec; // đối tượng → các đoạn đỉnh của nó [khúc bộ đệm, đỉnh đầu, số đỉnh, lô] (khối nhiều kiểu nét nằm ở nhiều lô)
      this.batches = batches; this.tbatches = tb;
      this.built = { doc, list, scale, ver: ix.ver, ox, oy, zn: hz };
      const c = bk.cnt;
      this.stats = { why: this.lastWhy || '', build: Date.now() - t0, ents: c.ents, skipped: c.skipped, texts: c.texts, hatches: c.hatches, dims: c.dims, hsegs: bk.hsegs, glyphs: tb.reduce((a, b) => a + b.n / 6, 0), verts: batches.reduce((a, b) => a + b.n, 0), batches: batches.length, wide: !!this.wide, gpuText: !!this.txt };
    }
    /** Vẽ vào canvas GL theo khung nhìn view (cùng kích thước điểm ảnh với lớp nền) */
    draw(view, doc) {
      const gl = this.gl, B = this.built; const W = view.base.width, H = view.base.height;
      if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; }
      gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clearDepth(1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.useProgram(this.prog); const L = this.loc; gl.disable(gl.BLEND);
      // Xdev = dpr·(s·x + ox); clip = 2·Xdev/W − 1 ; Ydev = dpr·(oy − s·y); clip = 1 − 2·Ydev/H
      const dpr = view.dpr, s = view.scale;
      gl.uniform2f(L.k, 2 * dpr * s / W, 2 * dpr * s / H);
      gl.uniform2f(L.t, 2 * dpr * (view.ox + s * B.ox) / W - 1, 1 - 2 * dpr * (view.oy - s * B.oy) / H);
      const K = [2 * dpr * s / W, 2 * dpr * s / H], T = [2 * dpr * (view.ox + s * B.ox) / W - 1, 1 - 2 * dpr * (view.oy - s * B.oy) / H];
      const px = 1 / s; const pat = new Float32Array(MAXPAT);
      const patOf = (b) => {
        let n = 0, tot = 0; const LT = CAD.LINETYPES[b.lt]; const k = (doc.ltscale || 1) * b.lts;
        pat.fill(0);
        if (LT && LT.pat.length && LT.pat.length <= MAXPAT && LT.pat.reduce((a, v) => a + Math.abs(v), 0) * k * s > 6) {
          LT.pat.forEach((v, i) => { const L0 = Math.max(Math.abs(v) * k, 0.5 * px); pat[i] = v < 0 ? -L0 : L0; tot += L0; }); n = LT.pat.length;
        }
        return [n, tot || 1];
      };
      // bề dày theo điểm ảnh thiết bị — cùng công thức Canvas2D (lw mm · 3,78, làm tròn, ≥ 1 điểm ảnh CSS)
      const wpx = (b) => (view.showLwt && b.lw > 0 ? Math.max(1, Math.round(b.lw * 3.78)) : 1) * dpr;
      const thin = [], wide = [], fills = [], hls = [];
      for (const b of this.batches) { if (b.kind === 'f') fills.push(b); else if (b.kind === 'hl') hls.push(b); else (this.wide && wpx(b) > 1.5 ? wide : thin).push(b); }
      if ((fills.length || hls.length) && this.fill) { // mặt cắt (vùng tô rồi đường mẫu) vẽ trước, nằm dưới nét; độ sâu giữ thứ tự chồng giữa các mặt cắt
        gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
        const zn = B.zn;
        const bindZ = (P, sg) => { gl.bindBuffer(gl.ARRAY_BUFFER, sg.buf); gl.vertexAttribPointer(P.pos, 2, gl.FLOAT, false, 16, 0); gl.vertexAttribPointer(P.d, 1, gl.FLOAT, false, 16, 8); gl.vertexAttribPointer(P.z, 1, gl.FLOAT, false, 16, 12); };
        let P = this.fill; gl.useProgram(P.p); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.uniform2f(P.k, K[0], K[1]); gl.uniform2f(P.t, T[0], T[1]); gl.uniform1f(P.s, s); gl.uniform1f(P.zn, zn);
        gl.enableVertexAttribArray(P.pos); gl.enableVertexAttribArray(P.d); gl.enableVertexAttribArray(P.z);
        for (const op of [1, 0]) { gl.uniform1f(P.op, op); gl.depthMask(!!op); for (const b of fills) { gl.uniform4fv(P.col, b.rgba); for (const sg of b.segs) { bindZ(P, sg); gl.drawArrays(gl.TRIANGLES, 0, sg.n); } } }
        gl.depthMask(true); gl.disable(gl.BLEND);
        P = this.hl; gl.useProgram(P.p); gl.uniform2f(P.k, K[0], K[1]); gl.uniform2f(P.t, T[0], T[1]); gl.uniform1f(P.zn, zn);
        gl.uniform1f(P.hm, s); gl.uniform1i(P.n, 0); gl.uniform1f(P.tot, 1); // ngưỡng 2 điểm ảnh CSS như Canvas2D
        for (const b of hls) { gl.uniform4fv(P.col, b.rgba); for (const sg of b.segs) { bindZ(P, sg); gl.drawArrays(gl.LINES, 0, sg.n); } }
        gl.disableVertexAttribArray(P.pos); gl.disableVertexAttribArray(P.d); gl.disableVertexAttribArray(P.z);
        gl.disable(gl.DEPTH_TEST); gl.useProgram(this.prog);
      }
      gl.enableVertexAttribArray(L.p); gl.enableVertexAttribArray(L.d);
      for (const b of thin) {
        const [n, tot] = patOf(b);
        gl.uniform4fv(L.c, b.rgba); gl.uniform1fv(L.pat, pat); gl.uniform1i(L.n, n); gl.uniform1f(L.tot, tot);
        for (const sg of b.segs) {
          gl.bindBuffer(gl.ARRAY_BUFFER, sg.buf);
          gl.vertexAttribPointer(L.p, 2, gl.FLOAT, false, 12, 0); gl.vertexAttribPointer(L.d, 1, gl.FLOAT, false, 12, 8);
          gl.drawArrays(gl.LINES, 0, sg.n);
        }
      }
      gl.disableVertexAttribArray(L.p); gl.disableVertexAttribArray(L.d);
      if (wide.length) {
        const P = this.wide, I = this.inst; gl.useProgram(P.p);
        gl.uniform2f(P.k, K[0], K[1]); gl.uniform2f(P.t, T[0], T[1]); gl.uniform2f(P.px, 2 / W, 2 / H);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.corner); gl.enableVertexAttribArray(P.c); gl.vertexAttribPointer(P.c, 2, gl.FLOAT, false, 8, 0); I.vertexAttribDivisorANGLE(P.c, 0);
        gl.enableVertexAttribArray(P.a); gl.enableVertexAttribArray(P.b); I.vertexAttribDivisorANGLE(P.a, 1); I.vertexAttribDivisorANGLE(P.b, 1);
        for (const b of wide) {
          const [n, tot] = patOf(b);
          gl.uniform4fv(P.col, b.rgba); gl.uniform1fv(P.pat, pat); gl.uniform1i(P.n, n); gl.uniform1f(P.tot, tot); gl.uniform1f(P.w, wpx(b));
          for (const sg of b.segs) {
            gl.bindBuffer(gl.ARRAY_BUFFER, sg.buf);
            gl.vertexAttribPointer(P.a, 3, gl.FLOAT, false, 24, 0); gl.vertexAttribPointer(P.b, 3, gl.FLOAT, false, 24, 12);
            I.drawArraysInstancedANGLE(gl.TRIANGLES, 0, 6, sg.n / 2);
          }
        }
        I.vertexAttribDivisorANGLE(P.a, 0); I.vertexAttribDivisorANGLE(P.b, 0);
        gl.disableVertexAttribArray(P.a); gl.disableVertexAttribArray(P.b); gl.disableVertexAttribArray(P.c);
      }
      if (this.tbatches && this.tbatches.length) {
        const P = this.txt; gl.useProgram(P.p); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.uniform2f(P.k, K[0], K[1]); gl.uniform2f(P.t, T[0], T[1]);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.uniform1i(P.tex, 0);
        gl.enableVertexAttribArray(P.pos); gl.enableVertexAttribArray(P.uv);
        for (const b of this.tbatches) {
          gl.uniform4fv(P.col, b.rgba);
          for (const sg of b.segs) {
            gl.bindBuffer(gl.ARRAY_BUFFER, sg.buf);
            gl.vertexAttribPointer(P.pos, 2, gl.FLOAT, false, 16, 0); gl.vertexAttribPointer(P.uv, 2, gl.FLOAT, false, 16, 8);
            gl.drawArrays(gl.TRIANGLES, 0, sg.n);
          }
        }
        gl.disableVertexAttribArray(P.pos); gl.disableVertexAttribArray(P.uv); gl.disable(gl.BLEND);
      }
      return this.canvas;
    }
  }

  let shared = null;
  CAD.GL = {
    GLLayer, tess, SIMPLE, sdf, edt, textQuads, fillTris, patSegs, SDF_CUT, SDF_RAD, ATLAS_SZ: SZ,
    /** Lớp GPU dùng chung (null nếu máy không hỗ trợ WebGL) */
    layer() { if (shared === null) { shared = new GLLayer(); if (!shared.ok) shared = shared.gl ? shared : false; } return shared || null; },
    MIN: 20000, // số đối tượng trong khung nhìn để chuyển sang GPU (chế độ Tự động)
  };
})(globalThis.CAD);
