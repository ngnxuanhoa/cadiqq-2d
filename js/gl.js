/* CADIQQ - Lớp vẽ GPU (WebGL) cho bản vẽ rất lớn.
   Các nét đơn giản của không gian mô hình (đoạn, tròn, cung, đa tuyến, elip, spline và nét con của khối chỉ gồm các loại đó)
   được chia nhỏ thành đoạn thẳng trong toạ độ thế giới, gom theo kiểu nét (màu + dạng đường) vào bộ đệm đỉnh trên GPU.
   Mỗi khung hình chỉ cần đổi ma trận biến đổi → vẽ hàng triệu đoạn trong vài mili giây.
   Dạng đường (nét đứt, chấm gạch...) tính trong bộ tô điểm ảnh theo quãng đường dọc nét.
   Sửa đối tượng (kể cả hàng loạt, hoàn tác/làm lại): cập nhật từng phần — bản mới cùng kiểu nét, cùng số đỉnh (di chuyển, xoay...) ghi đè
   đúng chỗ cũ; khác thì "tắt" phần đỉnh cũ rồi ghi bản mới vào cuối lô cùng kiểu nét; lô hết chỗ thì thêm khúc bộ đệm mới (không chép lại
   bộ đệm cũ). Các khoảng liền nhau gom một lần bufferSubData. Đổi layer (màu, dạng đường, bật/tắt...): chỉ xét đối tượng thuộc layer đó
   (và khối có nét thuộc layer đó); LTSCALE: không đụng bộ đệm (đọc lúc vẽ).
   Đổi định nghĩa khối / kiểu kích thước: chỉ các đối tượng dùng nó (kể cả qua khối lồng).
   Đỉnh đã tắt gấp đôi đỉnh còn dùng, mặt cắt mới chen giữa thứ tự vẽ, thu phóng xa, vào / ra chế độ sửa khối → dựng lại.
   Nét có bề dày (khi bật hiển thị bề dày): mỗi đoạn thành một dải hai tam giác dựng trong bộ tô đỉnh
   (instancing, dùng lại đúng bộ đệm đỉnh của nét mảnh), bề dày tính theo điểm ảnh như Canvas2D.
   Chữ (TEXT, thuộc tính, chữ trong khối): mỗi ký tự một hình chữ nhật lấy mẫu từ atlas "trường khoảng cách"
   (SDF) → sắc nét ở mọi mức thu phóng.
   Mặt cắt: vùng chẵn–lẻ chia hình thang → tam giác (đặc, hoặc tô mờ khi mẫu dày hơn 2 điểm ảnh — quyết định trong bộ tô
   theo tỉ lệ hiện tại nên không phải dựng lại khi thu phóng); đường mẫu cắt sẵn theo vùng. Kích thước / dung sai hình học:
   đường, cung, mũi tên (tam giác), chữ SDF. Gradient, ảnh: tam giác lấy mẫu từ ảnh vân (texture).
   Thứ tự vẽ (DRAWORDER): mỗi đỉnh mang số thứ tự của đối tượng, thành độ sâu; vùng che, chữ có nền, ảnh chỉ là vùng tô có thứ tự.
   Tô sáng, đánh dấu chọn, hình xem trước của lệnh: over(). Tờ giấy dùng một lớp riêng (CAD.GL.layer(true)).
   Còn Canvas2D: ảnh lớn hơn 4096 điểm, mẫu mặt cắt quá dày, đa tuyến rộng nét đứt bị cắt XCLIP, OLE trong suốt — dán vào đúng bậc thứ tự (quad()). */
(function (CAD) {
  'use strict';
  const G = CAD.G, E = CAD.E;
  const SIMPLE = { line: 1, circle: 1, arc: 1, pline: 1, ellipse: 1, spline: 1, region: 1 };
  const MAXPAT = 8, PART_MIN = 200;
  /** Số nét phải vẽ của danh sách: khối tính theo số đối tượng trong định nghĩa (kể cả khối lồng). Dừng khi đạt stop */
  const wCache = new WeakMap();
  function weight(doc, list, stop) {
    if (list.length >= stop) return list.length;
    const ver = doc.blockVer || 0; let C = wCache.get(doc); if (!C || C.ver !== ver || C.blocks !== doc.blocks) wCache.set(doc, C = { ver, blocks: doc.blocks, m: new Map() });
    const of = (name) => {
      const k = String(name).toUpperCase(); let n = C.m.get(k); if (n !== undefined) return n; C.m.set(k, 1); // chặn khối tự chứa mình
      const b = doc.blocks && doc.blocks[k]; n = 0; if (b) for (const x of b.ents || []) n += x.type === 'insert' ? of(x.name) : 1; n = Math.max(1, n); C.m.set(k, n); return n;
    };
    let w = 0; for (const e of list) { w += e.type === 'insert' ? of(e.name) : 1; if (w >= stop) break; }
    return w;
  }

  /* ---------- Chia nhỏ hình thành các đường gấp khúc (thuần JS, kiểm thử được trong node) ---------- */
  let ARC_MAX = 512; // bản vẽ nhỏ: 4096 (phóng rất to vẫn tròn)
  const nArc = (r, sweep, tol) => {
    if (!(r > 0)) return 1;
    const t = Math.min(1, tol / r); const step = t >= 1 ? Math.PI / 2 : 2 * Math.acos(1 - t);
    return Math.max(2, Math.ceil(Math.abs(sweep) * 4 / Math.PI - 1e-9), Math.min(ARC_MAX, Math.ceil(Math.abs(sweep) / Math.max(step, 1e-4))));
  };
  function arcPts(out, c, r, a0, sw, tol, skipFirst) {
    const n = nArc(r, sw, tol);
    for (let i = skipFirst ? 1 : 0; i <= n; i++) { const a = a0 + sw * i / n; out.push(c.x + r * Math.cos(a), c.y + r * Math.sin(a)); }
  }
  const DOTC = [], DOTS = []; for (let i = 0; i <= 16; i++) { const t = 2 * Math.PI * i / 16; DOTC.push(Math.cos(t)); DOTS.push(Math.sin(t)); } // chấm tròn của mũi tên kích thước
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
    const r = splineRS(s, tol); if (r) return r;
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
  /** splinePts bằng Rust (rust/glkern, trùng từng bit); null: chưa nạp được / dữ liệu lạ */
  function splineRS(s, tol) {
    const X = GLK.ex; if (!X || !GLK.use || !X.glk_spline) return null;
    const C = s.ctrl, nc = C.length, K = s.knots, W = s.w ? s.w : null; // như sPt: có s.w là dùng trọng số (thiếu phần tử → NaN)
    const n = 4 + 2 * nc + (W ? nc : 0) + K.length;
    const ptr = X.glk_inp(n); const D = new Float64Array(X.memory.buffer, ptr, n); let o = 0;
    D[o++] = s.deg; D[o++] = nc; D[o++] = W ? 1 : 0; D[o++] = K.length;
    for (let i = 0; i < nc; i++) { D[o++] = C[i].x; D[o++] = C[i].y; }
    if (W) for (let i = 0; i < nc; i++) D[o++] = W[i];
    for (let i = 0; i < K.length; i++) D[o++] = K[i];
    const m = X.glk_spline(tol); return Array.from(new Float64Array(X.memory.buffer, X.glk_out(), m));
  }
  /** Elip lấy mẫu rồi rút gọn theo sai số (Rust: hat.rs) */
  const ellPts = (e, tol) => { const CV = CAD.Curves, A = CV.eAxes(e), R = CV.kern([7, e.c.x, e.c.y, A.u.x, A.u.y, A.a, A.b, e.t1 || 0, CV.eSweep(e), tol], 'hat_run'); return R.length ? R : simplify(CV.curvePts(e), tol); };
  /** Các đường gấp khúc [x0,y0,x1,y1,...] của đối tượng đơn giản, sai số dây cung ≤ tol (đơn vị thế giới) */
  function tess(e, tol) {
    switch (e.type) {
      case 'line': return [[e.p1.x, e.p1.y, e.p2.x, e.p2.y]];
      case 'circle': { const o = []; arcPts(o, e.c, e.r, 0, -Math.PI * 2, tol); return [o]; } // cùng chiều Canvas2D (nét đứt khớp pha)
      case 'arc': { const o = []; arcPts(o, e.c, e.r, e.a1, G.sweep(e.a1, e.a2), tol); return [o]; }
      case 'spline': return [splinePts(e, tol)];
      case 'region': return E.regionPls(e).flatMap((q) => tess(q, tol)); // vùng: từng vòng như đa tuyến kín
      case 'ellipse': { const a = Math.hypot(e.maj.x, e.maj.y); if (tol > 0 && 2.01 * Math.max(a, Math.abs(a * e.ratio)) < tol) { const [p, q] = CAD.Curves.eEnds(e); return [[p.x, p.y, q.x, q.y]]; } return [ellPts(e, tol)]; } // nhỏ hơn sai số: rút gọn kiểu gì cũng chỉ còn hai đầu
      case 'pline': {
        const segs = E.plineSegs(e); const out = []; let cur = null, lx = NaN, ly = NaN;
        if (!segs.length && e.pts && e.pts.length) return [[e.pts[0].x, e.pts[0].y, e.pts[0].x, e.pts[0].y]];
        for (const s of segs) {
          const a = s.k === 'L' ? s.a : s.p;
          // như AutoCAD (PLINEGEN tắt): mỗi cạnh là một đoạn riêng, nét đứt bắt đầu lại ở từng đỉnh
          if (!cur || !e.ltgen || Math.abs(a.x - lx) > 1e-9 || Math.abs(a.y - ly) > 1e-9) { cur = [a.x, a.y]; out.push(cur); }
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
  /** SDF từ ảnh RGBA (kênh alpha): Rust (rust/glkern, trùng từng byte) nếu đã nạp, không thì JS */
  function sdfRGBA(img, w, h) {
    const X = GLK.ex;
    if (X && GLK.use && X.glk_sdf) {
      const ip = X.glk_inp8(img.length); new Uint8Array(X.memory.buffer, ip, img.length).set(img); // lấy buffer SAU khi cấp (bộ nhớ có thể lớn lên → buffer cũ bị tách)
      const p = X.glk_sdf(w, h); return new Uint8ClampedArray(X.memory.buffer.slice(p, p + w * h));
    }
    const a = new Float64Array(w * h); for (let i = 0; i < a.length; i++) a[i] = img[i * 4 + 3] / 255;
    return sdf(a, w, h);
  }
  const FONT = '"Segoe UI", "Helvetica Neue", Arial, sans-serif', FONT_K = 1.4;
  const SZ = 48, PAD = 8, ML = Math.ceil(SZ * 0.12), BASE = PAD + Math.ceil(SZ * 1.15), CELLH = PAD * 2 + Math.ceil(SZ * 1.45), ATLAS = 2048; let ATLASH = 2048; // chiều cao: tới 8192 khi card đồ hoạ cho phép (nhiều phông, chữ Hán)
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
  function fillTris(pls) { const r = fillTrisRS(pls); return r || fillTrisJS(pls); }
  /** fillTris bằng Rust (rust/glkern, trùng từng bit): Float64Array; null nếu chưa nạp / có số không hữu hạn */
  function fillTrisRS(pls) {
    const X = GLK.ex; if (!X || !GLK.use || !X.glk_fill_tris) return null;
    let n = 1; for (const P of pls) n += 1 + 2 * P.length;
    const ptr = X.glk_inp(n); const D = new Float64Array(X.memory.buffer, ptr, n); let o = 0;
    D[o++] = pls.length; for (const P of pls) { D[o++] = P.length; for (const p of P) { D[o++] = p.x; D[o++] = p.y; } }
    const m = X.glk_fill_tris(); if (m < 0) return null;
    return new Float64Array(X.memory.buffer, X.glk_out(), m).slice();
  }
  function fillTrisJS(pls) {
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
  /* Nhân Rust/WebAssembly (rust/glkern, nhúng ở js/glk-wasm.js): nạp không đồng bộ (trình duyệt cấm dịch đồng bộ
     module > 4 KB trên luồng chính), trong lúc chờ hoặc khi không nạp được thì dùng bản JS cùng thuật toán. */
  const GLK = { ex: null, failed: false, use: true };
  (() => {
    const b64 = CAD.GLK_WASM; if (!b64 || typeof WebAssembly === 'undefined') { GLK.failed = true; return; }
    let bytes; try { bytes = typeof Buffer !== 'undefined' ? new Uint8Array(Buffer.from(b64, 'base64')) : Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); } catch (e) { GLK.failed = true; return; }
    const done = (inst) => { GLK.ex = inst.exports; };
    // cây R (rt_order), dò biên mặt cắt (hb_find) gọi đúng hàm Math của JS → trùng tới từng bit với bản JS
    const imp = { env: { js_log: Math.log, js_exp: Math.exp, js_pow: Math.pow, js_atan2: Math.atan2, js_atan: Math.atan, js_cos: Math.cos, js_sin: Math.sin, js_tan: Math.tan, js_acos: Math.acos, js_hypot: Math.hypot } };
    try {
      try { done(new WebAssembly.Instance(new WebAssembly.Module(bytes), imp)); } // đồng bộ: Node, luồng nền, Electron (Chromium mới cho dịch tới 8 MB trên luồng chính), sẵn sàng ngay khi mở phần mềm
      catch (e) { WebAssembly.instantiate(bytes, imp).then((r) => done(r.instance), () => { GLK.failed = true; }); }
    } catch (e) { GLK.failed = true; }
  })();
  /** Đỉnh của đường tròn, cung, đa tuyến có cung bằng Rust (gpl.rs): trả về mảng nhìn thẳng vào bộ nhớ WASM (chỉ dùng tới lần gọi sau),
   *  độ dài ở vertsRS.n; null: chưa nạp / số liệu lạ / đối tượng khác → tess + push */
  let HB = null, H32 = null, H64 = null; const heap = (X) => { const b = X.memory.buffer; if (b !== HB) { HB = b; H32 = new Float32Array(b); H64 = new Float64Array(b); } };
  function vertsRS(x, ox, oy, z, tol) {
    const X = GLK.ex; if (!X || !GLK.use || !X.gpl_arc) return null; let n = -1; const t = x.type;
    if (t === 'circle') n = X.gpl_arc(x.c.x, x.c.y, x.r, 0, -Math.PI * 2, ox, oy, z, tol, ARC_MAX);
    else if (t === 'arc') n = X.gpl_arc(x.c.x, x.c.y, x.r, x.a1, G.sweep(x.a1, x.a2), ox, oy, z, tol, ARC_MAX);
    else if (t === 'pline' && x.pts && x.pts.length) {
      const P = x.pts; let o = X.glk_inp(3 * P.length) >> 3; heap(X); for (let i = 0; i < P.length; i++) { const p = P[i]; H64[o++] = p.x; H64[o++] = p.y; H64[o++] = p.b || 0; }
      n = X.gpl_pline((x.closed ? 1 : 0) | (x.ltgen ? 2 : 0), ox, oy, z, tol, ARC_MAX);
    }
    if (n < 0) return null; heap(X); vertsRS.at = X.gpl_out() >> 2; vertsRS.n = n; return H32;
  }
  /** patSegs bằng Rust: đóng gói họ đường (đã xoay, nhân tỉ lệ) + các vòng vào bộ nhớ WASM. undefined: không dùng được */
  function patSegsRS(fams, sc, A, org, pls, maxLines, limit) {
    const X = GLK.ex; if (!X || !GLK.use) return undefined;
    let n = 2; for (const f of fams) n += 10 + Math.max(0, f.length - 5); for (const P of pls) n += 1 + 2 * P.length;
    const ptr = X.glk_inp(n); const D = new Float64Array(X.memory.buffer, ptr, n); let o = 0;
    D[o++] = fams.length;
    for (const f of fams) {
      const a = G.rad(f[0]) + A; const ux = Math.cos(a), uy = Math.sin(a);
      const q = G.add(org, G.rot({ x: f[1] * sc, y: f[2] * sc }, { x: 0, y: 0 }, A));
      const dashes = f.slice(5).map((v) => v * sc); const tot = dashes.reduce((s, v) => s + Math.abs(v), 0);
      D[o++] = q.x; D[o++] = q.y; D[o++] = ux; D[o++] = uy; D[o++] = -uy; D[o++] = ux; D[o++] = f[3] * sc; D[o++] = f[4] * sc; D[o++] = dashes.length; D[o++] = tot;
      for (const v of dashes) D[o++] = v;
    }
    D[o++] = pls.length;
    for (const P of pls) { D[o++] = P.length; for (const p of P) { D[o++] = p.x; D[o++] = p.y; } }
    const m = X.glk_pat_segs(maxLines, limit, 1e-3 * sc); if (m < 0) return null;
    return new Float64Array(X.memory.buffer, X.glk_out(), m).slice(); // chép ra (bộ nhớ WASM dùng lại ở lần gọi sau)
  }
  /** Mặt cắt làm trọn trong Rust: vòng biên → chia cung → tam giác, đường mẫu. null: chưa nạp / toạ độ hỏng → từng bước như cũ */
  function hatchRS(h) {
    const X = GLK.ex; if (!X || !GLK.use || !X.hat_loops) return null; const H = CAD.Hatch, L = H.rawLoops(h); let n = 1; for (const l of L) n += 1 + 3 * l.length;
    const at = X.glk_inp(n), D = new Float64Array(X.memory.buffer, at, n); let o = 0; D[o++] = L.length; /* glk_inp có thể nới bộ nhớ: gọi trước khi lấy memory.buffer */ for (const l of L) { D[o++] = l.length; for (const p of l) { D[o++] = p.x; D[o++] = p.y; D[o++] = p.b || 0; } }
    const np = X.hat_loops(); if (!np || np > 200000) return { np }; const m = X.hat_tris(); if (m < 0) return null; const copy = (k) => new Float64Array(X.memory.buffer, X.glk_out(), k).slice(), tri = copy(m);
    // gọi ngay sau đó: Rust còn giữ các vòng vừa chia
    return { np, tri, segs: (maxLines = 20000, limit = 200000) => { const F = H.patOf(h).f; if (!F) return []; const s = h.scale || 1, a = H.famsOf(F, s, h.ang || 0, h.org || { x: 0, y: 0 }); const at = X.glk_inp(a.length); new Float64Array(X.memory.buffer, at, a.length).set(a); const k = X.hat_pats(maxLines, limit, 1e-3 * s); return k < 0 ? null : copy(k); } };
  }
  function patSegs(h, pls, maxLines = 20000, limit = 200000) {
    const H = CAD.Hatch; const fams = H.patOf(h).f; if (!fams) return [];
    { const r = patSegsRS(fams, h.scale || 1, h.ang || 0, h.org || { x: 0, y: 0 }, pls, maxLines, limit); if (r !== undefined) return r; }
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
  /** tan góc nghiêng của chữ (0: thẳng) */
  const obl = (e) => { const d = CAD.SHX ? CAD.SHX.obliqueOf(e) : 0; return d ? Math.tan(d * Math.PI / 180) : 0; };
  /** textQuads dùng bố cục dòng đã lưu trong atlas (AT.line): cùng phép tính, cùng thứ tự tạo ô ký tự */
  function textQuadsAT(e, AT, emit) {
    const lines = E.textLines(e); const h = e.h; const ls = h * E.TEXT_LS; const n = lines.length; const ha = e.ha || 0, va = e.va || 0;
    const y0 = va === 3 ? -h : va === 2 ? ((n - 1) * ls + h) / 2 - h : va === 1 ? (n - 1) * ls + 0.3 * h : (n - 1) * ls;
    const FK = AT.k || FONT_K, k = h * FK / SZ * (e.wf || 1);
    const fs = e.h * FK, u = fs / SZ, wf = e.wf || 1;
    const r = e.rot || 0, co = Math.cos(r), si = Math.sin(r), px = e.p.x, py = e.p.y;
    const LI = new Array(n); for (let i = 0; i < n; i++) { const li = AT.line(lines[i]); if (!li.ok) return null; LI[i] = li; }
    const t = obl(e), sb = -(CELLH - BASE) * u * t, st = BASE * u * t; // nghiêng: dời ngang theo độ cao so với chân chữ
    for (let i = 0; i < n; i++) {
      const li = LI[i], w = li.wpx * k, lx = ha === 1 || ha === 4 ? -w / 2 : ha === 2 ? -w : 0, ly = y0 - i * ls; const P = li.pen, Gs = li.g;
      for (let j = 0; j < Gs.length; j++) {
        const g = Gs[j];
        const x0 = lx + (P[j] - (PAD + ML)) * u * wf, x1 = x0 + g.w * u * wf, y1 = ly + BASE * u, y0 = ly - (CELLH - BASE) * u;
        const ax = px + co * (x0 + sb) - si * y0, ay = py + si * (x0 + sb) + co * y0, bx = px + co * (x1 + sb) - si * y0, by = py + si * (x1 + sb) + co * y0;
        const cx = px + co * (x1 + st) - si * y1, cy = py + si * (x1 + st) + co * y1, dx = px + co * (x0 + st) - si * y1, dy = py + si * (x0 + st) + co * y1;
        emit(ax, ay, bx, by, cx, cy, dx, dy, g);
      }
    }
    return true;
  }
  function textQuads(e, adv, glyph, kern, emit, AT) {
    if (AT && emit) return textQuadsAT(e, AT, emit);
    const L = layoutFast(e, adv, kern); const fs = e.h * FONT_K, u = fs / SZ, wf = e.wf || 1;
    const r = e.rot || 0, co = Math.cos(r), si = Math.sin(r), px = e.p.x, py = e.p.y; const out = emit ? null : [];
    const t = obl(e), sb = -(CELLH - BASE) * u * t, st = BASE * u * t;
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
          const ax = px + co * (x0 + sb) - si * y0, ay = py + si * (x0 + sb) + co * y0, bx = px + co * (x1 + sb) - si * y0, by = py + si * (x1 + sb) + co * y0;
          const cx = px + co * (x1 + st) - si * y1, cy = py + si * (x1 + st) + co * y1, dx = px + co * (x0 + st) - si * y1, dy = py + si * (x0 + st) + co * y1;
          if (emit) emit(ax, ay, bx, by, cx, cy, dx, dy, g); else out.push([[ax, ay], [bx, by], [cx, cy], [dx, dy], g]);
        }
        pen += a;
      }
    }
    return emit ? true : out;
  }
  class Atlas {
    /** root, F: phần của một phông TrueType riêng (cùng ảnh atlas, bề rộng và ô ký tự riêng) */
    constructor(root, F) {
      this.root = root || this; this.font = F ? F.css(SZ) : `${SZ}px ${FONT}`; this.k = F ? F.k : FONT_K; this.subs = new Map();
      this.cx = (typeof document === 'undefined' ? new OffscreenCanvas(8, 8) : document.createElement('canvas')).getContext('2d', { willReadFrequently: true }); // chỉ để đo; vẽ ở flush
      this.cx.font = this.font; this.cx.fontKerning = 'normal'; this.map = new Map(); this.advs = new Map(); this.kp = new Map(); this.lines = new Map();
      this.F = F || null; this.data = root || this.virtual ? null : new Uint8Array(ATLAS * ATLASH * 2); /* mỗi điểm ảnh: độ phủ thật (chữ rất nhỏ), trường khoảng cách */ this.x = 0; this.y = 0; this.dirty = false; this.full = false; this.draws = []; this.todo = []; // draws: ô đã xếp chỗ, chưa vẽ; todo: ký tự chưa tính trường khoảng cách
    }
    adv(ch) { let a = this.advs.get(ch); if (a === undefined) { a = this.cx.measureText(ch).width; this.advs.set(ch, a); } return a; }
    /** Kerning của cặp ký tự (điểm ảnh atlas), đo một lần cho mỗi cặp */
    kern(a, b) {
      const k = a + b; let v = this.kp.get(k);
      if (v === undefined) { v = this.cx.measureText(k).width - this.adv(a) - this.adv(b); if (Math.abs(v) < 0.01) v = 0; this.kp.set(k, v); }
      return v;
    }
    /** Bố cục một dòng chữ (lưu lại, nhiều chữ lặp lại): bề rộng như layoutFast, vị trí bút + ô của từng ký tự hiện như textQuads */
    line(s) {
      let r = this.lines.get(s); if (r !== undefined) return r;
      let wpx = 0, prev = null; for (const ch of s) { wpx += this.adv(ch) + (prev !== null ? this.kern(prev, ch) : 0); prev = ch; }
      const pen = [], g = []; let ok = true, p = 0; prev = null;
      for (const ch of s) {
        if (prev !== null) p += this.kern(prev, ch); prev = ch; const a = this.adv(ch);
        if (ch.trim()) { const q = this.glyph(ch); if (!q) { ok = false; break; } pen.push(p); g.push(q); }
        p += a;
      }
      r = { wpx, pen, g, ok }; if (this.lines.size > 200000) this.lines.clear(); this.lines.set(s, r); return r;
    }
    /** Atlas cho phông của đối tượng chữ e */
    of(e, doc) { const F = CAD.Fonts ? CAD.Fonts.of(e, doc) : null; return F ? this.sub(F) : this; }
    sub(F) { let a = this.subs.get(F); if (!a) { a = new this.constructor(this, F); this.subs.set(F, a); } return a; }
    /** Tính trường khoảng cách của các ký tự mới, tối đa ms mili giây (tốn hơn vẽ ký tự nhiều lần, chỉ chữ to mới cần). true: hết việc */
    settle(ms) {
      const t = Date.now(), Q = this.todo; let img = null;
      while (Q.length) {
        const [X, Y, cw] = Q.pop(), n = cw * CELLH; if (!img || img.length !== n * 4) img = new Uint8ClampedArray(n * 4);
        for (let y = 0, i = 3; y < CELLH; y++) for (let x = 0, o = ((Y + y) * ATLAS + X) * 2; x < cw; x++, o += 2, i += 4) img[i] = this.data[o];
        const d = sdfRGBA(img, cw, CELLH); for (let y = 0, i = 0; y < CELLH; y++) for (let x = 0, o = ((Y + y) * ATLAS + X) * 2 + 1; x < cw; x++, o += 2) this.data[o] = d[i++];
        this.dirty = true; this.d0 = Math.min(this.d0 == null ? Y : this.d0, Y); if (Q.length && Date.now() - t > ms) return false;
      }
      return true;
    }
    /** Vẽ các ký tự mới xếp chỗ, mỗi lần một hàng dài rồi đọc ảnh một lần (đọc từng ký tự: ~0,2 ms mỗi lần). true: hết việc */
    flush() {
      const D = this.draws; if (!D.length) return true; let c = this.wx;
      if (!c) { const cv = document.createElement('canvas'); cv.width = ATLAS; cv.height = CELLH; c = this.wx = cv.getContext('2d', { willReadFrequently: true }); c.fillStyle = '#000'; c.textBaseline = 'alphabetic'; }
      let n = 0, w = 0, f = null; while (n < D.length && w + D[n][4] <= ATLAS) w += D[n++][4]; const L = D.splice(0, n); c.clearRect(0, 0, ATLAS, CELLH);
      let at = 0; for (const [font, ch, , , cw] of L) { c.save(); if (font !== f) { c.restore(); c.font = f = font; c.fontKerning = 'normal'; c.save(); } c.beginPath(); c.rect(at, 0, cw, CELLH); c.clip(); c.fillText(ch, at + PAD + ML, BASE); c.restore(); at += cw; }
      const img = c.getImageData(0, 0, w, CELLH).data, A = this.data; at = 0;
      for (const [, , X, Y, cw] of L) {
        for (let y = 0; y < CELLH; y++) for (let x = 0, i = (y * w + at) * 4 + 3, o = ((Y + y) * ATLAS + X) * 2; x < cw; x++, i += 4) { const a = img[i]; A[o++] = a; A[o++] = 175 + (a >> 3); } // trường khoảng cách: tạm lấy theo độ phủ, tính đúng ở settle
        this.todo.push([X, Y, cw]); at += cw;
      }
      return !D.length;
    }
    glyphsOk(s) { for (const ch of Array.from(String(s))) if (ch.trim() && !this.glyph(ch)) return false; return true; }
    glyph(ch) {
      let g = this.map.get(ch); if (g !== undefined) return g;
      const Z = this.root, cw = PAD * 2 + ML * 2 + Math.ceil(this.adv(ch));
      if (Z.x + cw > ATLAS) { Z.x = 0; Z.y += CELLH; }
      if (Z.y + CELLH > ATLASH || cw > ATLAS) { Z.full = true; this.map.set(ch, null); return null; }
      Z.draws.push([this.font, ch, Z.x, Z.y, cw]);
      g = { u0: Z.x / ATLAS, v0: Z.y / ATLASH, u1: (Z.x + cw) / ATLAS, v1: (Z.y + CELLH) / ATLASH, w: cw };
      Z.x += cw + 1; this.map.set(ch, g); Z.dirty = true; Z.d0 = Math.min(Z.d0 == null ? Z.y : Z.d0, Z.y); return g;
    }
  }

  /** Atlas ở luồng nền: đo như thật nhưng chưa xếp chỗ; ô của ký tự thứ k mang toạ độ tạm u = 4k…4k + 1, v = 0…1, luồng chính xếp chỗ rồi đổi lại (CAD.Geo.fix) */
  class VAtlas extends Atlas {
    get virtual() { return true; }
    constructor(root, F) { super(root, F); this.list = root ? root.list : []; }
    glyph(ch) {
      let g = this.map.get(ch); if (g !== undefined) return g; const w = PAD * 2 + ML * 2 + Math.ceil(this.adv(ch)), k = this.list.length * 4, F = this.F; g = w > ATLAS ? null : { u0: k, v0: 0, u1: k + 1, v1: 1, w };
      if (g) this.list.push([F ? [F.n, F.b, F.i] : null, ch, w]); this.map.set(ch, g); return g;
    }
  }
  /** Ảnh vân của dải màu gradient */
  const gradMake = (st) => () => { const cv = document.createElement('canvas'); cv.width = 256; cv.height = 1; const x = cv.getContext('2d'), G0 = x.createLinearGradient(0, 0, 256, 0); for (const [t, q] of st) G0.addColorStop(t, q); x.fillStyle = G0; x.fillRect(0, 0, 256, 1); return cv; };

  /* ---------- Bộ tô bóng ---------- */
  // Thứ tự vẽ (DRAWORDER) thành độ sâu: a_z = số thứ tự, u_zn = (số thứ tự lớn nhất, phần cộng theo loại: vùng tô 0 < nét 0,4 < chữ 0,7)
  const ZC = (z) => `1.0 - 2.0 * (${z} + u_zn.y + 1.0) / (u_zn.x + 3.0)`;
  const VS = `attribute vec2 a_p; attribute float a_d; attribute float a_z; uniform mat2 u_k; uniform vec2 u_t; uniform vec2 u_zn; varying float v_d;
    void main() { v_d = a_d; gl_Position = vec4(u_k * a_p + u_t, ${ZC('a_z')}, 1.0); }`;
  // u_hm > 0: đường mẫu mặt cắt — v_d là khoảng cách mẫu (thế giới), u_hm là tỉ lệ (điểm ảnh/đơn vị): dày hơn 2 điểm ảnh thì bỏ (vẽ tô mờ)
  const FS = `precision highp float; varying float v_d; uniform vec4 u_c; uniform float u_pat[${MAXPAT}]; uniform int u_n; uniform float u_tot; uniform float u_hm;
    void main() {
      if (u_hm > 0.0 && v_d * u_hm < 2.0) discard;
      if (u_n > 0) {
        float t = mod(v_d, u_tot); float acc = 0.0; bool on = true;
        for (int i = 0; i < ${MAXPAT}; i++) { if (i >= u_n) break; float L = abs(u_pat[i]); if (t < acc + L) { on = u_pat[i] >= 0.0; break; } acc += L; }
        if (!on) discard;
      }
      gl_FragColor = vec4(u_c.rgb * u_c.a, u_c.a);
    }`;
  // Nét dày: mỗi đoạn (một "instance" = cặp đỉnh liền nhau trong bộ đệm GL_LINES) thành hình chữ nhật rộng u_w điểm ảnh, đầu vuông
  // Đoạn thẳng đơn (đường, cạnh đa tuyến) lưu quãng đường −L…0: v_d = quãng đường từ đầu đoạn, v_l = L → như AutoCAD, nét đứt bắt đầu ở đầu đoạn
  // và đoạn ngắn hơn một chu kỳ mẫu thì vẽ liền (FSW). Đường cong chia nhỏ giữ quãng đường cộng dồn ≥ 0 (v_l = −1)
  const VSW = `attribute vec4 a_a; attribute vec4 a_b; attribute vec2 a_c; uniform vec2 u_zn; uniform mat2 u_k; uniform vec2 u_t; uniform vec2 u_px; uniform float u_w; varying float v_d; varying float v_l;
    void main() {
      vec2 pa = u_k * a_a.xy + u_t, pb = u_k * a_b.xy + u_t; vec2 dv = (pb - pa) / u_px; float L = length(dv);
      vec2 t = L > 1e-6 ? dv / L : vec2(1.0, 0.0); vec2 n = vec2(-t.y, t.x);
      vec2 off = (n * a_c.y + t * (a_c.x * 2.0 - 1.0)) * (u_w * 0.5);
      v_d = mix(a_a.z, a_b.z, a_c.x); v_l = -1.0;
      if (a_a.z < 0.0) { v_l = -a_a.z; v_d += v_l; }
      gl_Position = vec4(mix(pa, pb, a_c.x) + off * u_px, ${ZC('a_a.w')}, 1.0);
    }`;
  // Vùng tô (mặt cắt đặc, mũi tên kích thước): v_d = 0 → đặc; v_d > 0 → khoảng cách mẫu: tô 60–85 % (theo mật độ) khi mẫu dày hơn 2 điểm ảnh (như Canvas2D)
  // u_op: lượt 1 chỉ phần đặc (ghi độ sâu), lượt 0 chỉ phần mờ (không ghi độ sâu → hoà màu với lớp dưới như Canvas2D)
  const FSF = `precision highp float; varying float v_d; uniform vec4 u_c; uniform float u_s; uniform float u_op;
    void main() {
      float a = v_d <= 0.0 ? 1.0 : (v_d * u_s < 2.0 ? clamp(1.2 / max(v_d * u_s, 1e-3), 0.6, 0.85) : 0.0);
      // mẫu dày: đậm theo mật độ nét như AutoCAD
      a *= u_c.a; // đối tượng trong suốt: vẽ ở lượt mờ
      if (a <= 0.0 || (a >= 1.0) != (u_op > 0.5)) discard;
      gl_FragColor = vec4(u_c.rgb * a, a);
    }`;
  const VST = `attribute vec2 a_p; attribute vec2 a_uv; attribute float a_z; uniform mat2 u_k; uniform vec2 u_t; uniform vec2 u_zn; varying vec2 v_uv;
    void main() { v_uv = a_uv; gl_Position = vec4(u_k * a_p + u_t, ${ZC('a_z')}, 1.0); }`;
  /* Chữ: cỡ thường lấy biên từ trường khoảng cách (kênh alpha: sắc ở mọi mức phóng); chữ nhỏ thì trường khoảng cách qua mip không còn là khoảng cách
     → lấy độ phủ thật của ký tự (kênh màu, mip = trung bình đúng). q: số điểm ảnh bảng ký tự trên một điểm ảnh màn hình (chữ cao ~34/q điểm ảnh).
     Chữ càng nhỏ càng tăng đậm như bộ vẽ chữ của Canvas2D (đo so hình từng cỡ, xem phép thử 1.6.58) */
  /* Chữ: cỡ thường lấy biên từ trường khoảng cách (kênh alpha: sắc ở mọi mức phóng); chữ nhỏ thì trường khoảng cách qua mip không còn là khoảng cách
     → lấy độ phủ thật của ký tự (kênh màu, mip = trung bình đúng). q: số điểm ảnh bảng ký tự trên một điểm ảnh màn hình (chữ cao ~34/q điểm ảnh).
     Chữ càng nhỏ càng tăng đậm như bộ vẽ chữ của Canvas2D (đo so hình từng cỡ, xem phép thử 1.6.58) */
  /* Chữ: cỡ thường lấy biên từ trường khoảng cách (kênh alpha: sắc ở mọi mức phóng); chữ nhỏ thì trường khoảng cách qua mip không còn là khoảng cách
     → lấy độ phủ thật của ký tự (kênh màu, mip = trung bình đúng). q: số điểm ảnh bảng ký tự trên một điểm ảnh màn hình (chữ cao ~34/q điểm ảnh).
     Chữ càng nhỏ càng tăng đậm như bộ vẽ chữ của Canvas2D (đo so hình từng cỡ, xem phép thử 1.6.58) */
  const FST = `#extension GL_OES_standard_derivatives : enable
    precision highp float; varying vec2 v_uv; uniform sampler2D u_tex; uniform vec4 u_c;
    void main() {
      vec2 dx = dFdx(v_uv), dy = dFdy(v_uv); float q = length(vec2(dx.x, dy.x)) * ${ATLAS.toFixed(1)};
      vec2 p0 = v_uv + dx * -0.125 + dy * -0.375, p1 = v_uv + dx * 0.375 + dy * -0.125, p2 = v_uv + dx * 0.125 + dy * 0.375, p3 = v_uv + dx * -0.375 + dy * 0.125;
      vec4 c0 = texture2D(u_tex, p0, -1.5), c1 = texture2D(u_tex, p1, -1.5), c2 = texture2D(u_tex, p2, -1.5), c3 = texture2D(u_tex, p3, -1.5);
      float w = max(fwidth(texture2D(u_tex, v_uv).a) * 0.4, 0.004), e = ${(1 - SDF_CUT).toFixed(2)}, t = smoothstep(2.5, 4.5, q);
      float a = mix(dot(smoothstep(e - w, e + w, vec4(c0.a, c1.a, c2.a, c3.a)), vec4(0.25)), (c0.r + c1.r + c2.r + c3.r) * 0.25, t);
      a = pow(clamp(a, 0.0, 1.0), mix(1.0, 0.45, smoothstep(0.6, 3.8, q))); if (a < 0.01) discard; a *= u_c.a;
      gl_FragColor = vec4(u_c.rgb * a, a);
    }`;
  // Đa tuyến có bề rộng, nét đứt: a_d = quãng đường dọc tim, a_l = dài cạnh (−1: PLINEGEN, mẫu chạy liền); mẫu nét tính trong bộ tô như nét thường
  const VSP = `attribute vec2 a_p; attribute float a_d; attribute float a_l; attribute float a_z; uniform mat2 u_k; uniform vec2 u_t; uniform vec2 u_zn; varying float v_d; varying float v_l;
    void main() { v_d = a_d; v_l = a_l; gl_Position = vec4(u_k * a_p + u_t, ${ZC('a_z')}, 1.0); }`;
  // Đối tượng điểm: dấu cộng cỡ cố định trên màn hình; a_d = đầu nét 0…3
  const VSC = `attribute vec2 a_p; attribute float a_d; attribute float a_z; uniform vec2 u_zn; uniform mat2 u_k; uniform vec2 u_t; uniform vec2 u_px; varying float v_d;
    void main() { v_d = 0.0; vec2 o = a_d < 0.5 ? vec2(-3.0, 0.0) : a_d < 1.5 ? vec2(3.0, 0.0) : a_d < 2.5 ? vec2(0.0, -3.0) : vec2(0.0, 3.0); gl_Position = vec4(u_k * a_p + u_t + o * u_px, ${ZC('a_z')}, 1.0); }`;
  // Ảnh và gradient: u_m = 1 → gradient tròn (toạ độ dải màu = khoảng cách tới tâm / bán kính)
  const VSI = `attribute vec2 a_p; attribute vec2 a_uv; uniform mat2 u_k; uniform vec2 u_t; uniform float u_z; uniform vec2 u_zn; varying vec2 v_uv;
    void main() { v_uv = a_uv; gl_Position = vec4(u_k * a_p + u_t, ${ZC('u_z')}, 1.0); }`;
  const FSI = `precision highp float; varying vec2 v_uv; uniform sampler2D u_tex; uniform float u_a; uniform float u_m;
    void main() { vec4 c = texture2D(u_tex, u_m > 0.5 ? vec2(length(v_uv), 0.5) : v_uv) * u_a; if (c.a < 0.004) discard; gl_FragColor = c; }`;
  const IMG_MAX = 4096; // ảnh lớn hơn: Canvas2D vẽ (giữ đủ chi tiết khi phóng to)
  const HSEG_MAX = 3e6; // số nét mẫu mặt cắt tối đa trên GPU
  const gapOf = (n) => Math.max(1, Math.min(16, Math.floor(ZMAX / 3 / Math.max(1, n)))); // khe giữa hai số thứ tự vẽ
  const ZMAX = 3e6; // độ sâu 24 bit: tới 3 triệu bậc thứ tự
  const glassC = (c) => typeof c === 'string' && c.length === 9; // #rrggbbaa: trong suốt
  /** Đối tượng che những gì vẽ trước nó: vùng che (WIPEOUT), ảnh, MTEXT có nền */
  const covers = (x) => !!(x.wipe || x.type === 'image' || (x.mt && CAD.MText && CAD.MText.masked(x)));
  /** Đỉnh suy biến (ngoài màn hình) để tắt n đỉnh có st thành phần */
  const DEGEN = {};
  function degen(st, n) {
    let a = DEGEN[st]; if (!a || a.length < n * st) { a = new Float32Array(Math.max(n, 4096) * st); for (let i = 0; i < a.length; i += st) { a[i] = 1e30; a[i + 1] = 1e30; } DEGEN[st] = a; }
    return a.subarray(0, n * st);
  }
  /** Nhân biến đổi đỉnh của bản chèn (phép đồng dạng, có thể lật: x' = m0·x + m2·y + tx, y' = m1·x + m3·y + ty), z: thứ tự vẽ:
   *  kind 0: [x,y,d] → [x',y',s·d,z] (nét); 1: [x,y,u,v] → [x',y',u,v,z] (chữ); 2: [x,y] → [x',y',sp,z] (vùng tô). */
  const XF_JS = {
    run(kind, src, dst, o, m0, m1, m2, m3, tx, ty, s, z, sp) {
      const n = src.length;
      if (kind === 0) for (let i = 0; i < n; i += 3) { const x = src[i], y = src[i + 1]; dst[o++] = m0 * x + m2 * y + tx; dst[o++] = m1 * x + m3 * y + ty; dst[o++] = s * src[i + 2]; dst[o++] = z; }
      else if (kind === 1) for (let i = 0; i < n; i += 4) { const x = src[i], y = src[i + 1]; dst[o++] = m0 * x + m2 * y + tx; dst[o++] = m1 * x + m3 * y + ty; dst[o++] = src[i + 2]; dst[o++] = src[i + 3]; dst[o++] = z; }
      else for (let i = 0; i < n; i += 2) { const x = src[i], y = src[i + 1]; dst[o++] = m0 * x + m2 * y + tx; dst[o++] = m1 * x + m3 * y + ty; dst[o++] = sp; dst[o++] = z; }
    },
  };
  const rgb = (s) => { const m = /^#?([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(s || ''); const n = m ? parseInt(m[1], 16) : 0xffffff; return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255, m && m[2] ? parseInt(m[2], 16) / 255 : 1]; };

  /** Chạy tiếp ngay sau khi giao diện xử lý xong việc đang chờ (setTimeout lồng nhau bị trình duyệt giãn 4 ms mỗi lần) */
  const soonQ = []; let soonC = null;
  /** Mảng số lớn dần (Float64): ghi thẳng, không qua mảng JS */
  class Buf {
    constructor(f) { this.f = f || new Float64Array(96); this.n = f ? f.length : 0; }
    room(k) { if (this.n + k > this.f.length) { const f = new Float64Array(Math.max(this.n + k, this.f.length * 2)); f.set(this.f.subarray(0, this.n)); this.f = f; } }
    push(...v) { this.room(v.length); for (const x of v) this.f[this.n++] = x; }
    /** Ô ký tự: 2 tam giác, đỉnh [x, y, u, v] */
    quad(ax, ay, bx, by, cx, cy, dx, dy, g) {
      this.room(24); const f = this.f, u0 = g.u0, v0 = g.v0, u1 = g.u1, v1 = g.v1; let k = this.n;
      f[k++] = ax; f[k++] = ay; f[k++] = u0; f[k++] = v1; f[k++] = bx; f[k++] = by; f[k++] = u1; f[k++] = v1; f[k++] = cx; f[k++] = cy; f[k++] = u1; f[k++] = v0;
      f[k++] = ax; f[k++] = ay; f[k++] = u0; f[k++] = v1; f[k++] = cx; f[k++] = cy; f[k++] = u1; f[k++] = v0; f[k++] = dx; f[k++] = dy; f[k++] = u0; f[k++] = v0; this.n = k;
    }
    done() { return this.n === this.f.length ? this.f : this.f.slice(0, this.n); }
  }
  const f64 = (a) => (a instanceof Float64Array ? a : Float64Array.from(a));
  const soon = (f) => { if (typeof MessageChannel === 'undefined' || typeof document === 'undefined') { setTimeout(f, 0); return; } if (!soonC) { soonC = new MessageChannel(); soonC.port1.onmessage = () => { const g = soonQ.shift(); if (g) g(); }; } soonQ.push(f); soonC.port2.postMessage(0); };
  class GLLayer {
    constructor(gl0, bare) { // bare: chỉ dùng bộ chia nét (luồng nền)
      this.ok = false; this.built = null; this.baked = new Map(); this.batches = []; this.tbatches = []; this.bmap = new Map(); this.zOf = new Map(); this.zGone = new Map(); this.hz = 0; this.dead = 0; this.killed = 0; this.stats = {}; this.rest = []; this.loose = new Set(); this.part = new Map(); this.texs = new Map(); this.ovs = new Map(); this.runOf = new Set(); this._runs = null; this.stampK = 0;
      if (gl0) { this.gl = gl0; this.init(); return; } // kiểm thử: ngữ cảnh WebGL giả
      if (bare || typeof document === 'undefined') return;
      this.canvas = document.createElement('canvas');
      let gl = null; try { gl = this.canvas.getContext('webgl', { antialias: true, alpha: true, depth: true, stencil: true, premultipliedAlpha: true, preserveDrawingBuffer: true }); } catch (e) { gl = null; }
      if (!gl) return;
      this.gl = gl;
      this.canvas.addEventListener('webglcontextlost', (ev) => { ev.preventDefault(); this.ok = false; this.built = null; this.batches = []; this.tbatches = []; this.baked = new Map(); this.runOf = new Set(); this._runs = null; this.texs = new Map(); this.ovs = new Map(); });
      this.canvas.addEventListener('webglcontextrestored', () => this.init());
      this.init();
    }
    init() {
      const gl = this.gl;
      const sh = (t, src) => { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
      try {
        const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(p);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
        this.prog = p; this.loc = { p: gl.getAttribLocation(p, 'a_p'), d: gl.getAttribLocation(p, 'a_d'), z: gl.getAttribLocation(p, 'a_z'), k: gl.getUniformLocation(p, 'u_k'), t: gl.getUniformLocation(p, 'u_t'), zn: gl.getUniformLocation(p, 'u_zn'),
          c: gl.getUniformLocation(p, 'u_c'), pat: gl.getUniformLocation(p, 'u_pat'), n: gl.getUniformLocation(p, 'u_n'), tot: gl.getUniformLocation(p, 'u_tot'), hm: gl.getUniformLocation(p, 'u_hm') };
        this.ok = true;
      } catch (err) { this.ok = false; if (typeof console !== 'undefined') console.warn('WebGL:', err.message); return; }
      const link = (vs, fs) => { const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); return p; };
      // nét dày (cần instancing)
      this.inst = gl.getExtension('ANGLE_instanced_arrays'); this.wide = null;
      if (this.inst) try {
        const p = link(VSW, FS.replace('varying float v_d;', 'varying float v_d; varying float v_l;').replace('if (u_n > 0) {', 'if (u_n > 0 && !(v_l >= 0.0 && v_l < u_tot)) {')); const g = (n) => gl.getUniformLocation(p, n);
        this.wide = { p, a: gl.getAttribLocation(p, 'a_a'), b: gl.getAttribLocation(p, 'a_b'), c: gl.getAttribLocation(p, 'a_c'), k: g('u_k'), t: g('u_t'), px: g('u_px'), w: g('u_w'), zn: g('u_zn'), col: g('u_c'), pat: g('u_pat'), n: g('u_n'), tot: g('u_tot') };
        this.corner = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.corner); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, -1, 1, -1, 1, 1, 0, -1, 1, 1, 0, 1]), gl.STATIC_DRAW);
      } catch (err) { this.wide = null; console.warn('WebGL nét dày:', err.message); }
      // vùng tô
      this.fill = null;
      try {
        const p = link(VS, FSF); const g = (n) => gl.getUniformLocation(p, n); this.fill = { p, pos: gl.getAttribLocation(p, 'a_p'), d: gl.getAttribLocation(p, 'a_d'), z: gl.getAttribLocation(p, 'a_z'), k: g('u_k'), t: g('u_t'), zn: g('u_zn'), col: g('u_c'), s: g('u_s'), op: g('u_op') };
        const q = link(VS, FS); const h = (n) => gl.getUniformLocation(q, n); this.hl = { p: q, pos: gl.getAttribLocation(q, 'a_p'), d: gl.getAttribLocation(q, 'a_d'), z: gl.getAttribLocation(q, 'a_z'), k: h('u_k'), t: h('u_t'), zn: h('u_zn'), col: h('u_c'), hm: h('u_hm'), n: h('u_n'), tot: h('u_tot') };
      } catch (err) { this.fill = null; this.hl = null; console.warn('WebGL vùng tô:', err.message); }
      this.dashW = this.cross = this.img = null;
      try {
        const loc = (p, A, U) => { const o = { p }; for (const a of A) o[a === 'p' ? 'pos' : a] = gl.getAttribLocation(p, 'a_' + a); for (const u of U) o['u' + u] = gl.getUniformLocation(p, 'u_' + u); return o; };
        this.dashW = loc(link(VSP, FS.replace('varying float v_d;', 'varying float v_d; varying float v_l;').replace('if (u_n > 0) {', 'if (u_n > 0 && !(v_l >= 0.0 && v_l < u_tot)) {')), ['p', 'd', 'l', 'z'], ['k', 't', 'zn', 'c', 'pat', 'n', 'tot']);
        this.cross = loc(link(VSC, FS), ['p', 'd', 'z'], ['k', 't', 'zn', 'px', 'c', 'n']); this.img = loc(link(VSI, FSI), ['p', 'uv'], ['k', 't', 'zn', 'z', 'tex', 'a', 'm']);
      } catch (err) { this.dashW = this.cross = this.img = null; console.warn('WebGL ảnh, điểm:', err.message); }
      this.txt = null; // chữ (cần đạo hàm màn hình cho biên SDF)
      if (gl.getExtension('OES_standard_derivatives')) try {
        const p = link(VST, FST); const g = (n) => gl.getUniformLocation(p, n);
        this.txt = { p, pos: gl.getAttribLocation(p, 'a_p'), uv: gl.getAttribLocation(p, 'a_uv'), z: gl.getAttribLocation(p, 'a_z'), zn: g('u_zn'), k: g('u_k'), t: g('u_t'), tex: g('u_tex'), col: g('u_c') };
        ATLASH = Math.max(2048, Math.min(8192, +gl.getParameter(gl.MAX_TEXTURE_SIZE) || 2048)); this.atlas = new Atlas(); this.tex = gl.createTexture(); this.texOn = false; this.texFull = false;
      } catch (err) { this.txt = null; console.warn('WebGL chữ:', err.message); }
    }
    /** Chương trình vẽ theo loại lô: { p, k, t, zn, st: số thành phần mỗi đỉnh, A: [vị trí, số thành phần, độ lệch] } */
    progOf(n) {
      const M = this._pg && this._pg.of === this.prog ? this._pg.m : (this._pg = { of: this.prog, m: {} }).m; if (M[n] !== undefined) return M[n]; const L = this.loc, F = this.fill, H = this.hl, D = this.dashW, X = this.cross, I = this.img, X4 = (P, k, t, zn, a, d, z) => ({ p: P, k, t, zn, st: 4, A: [[a, 2, 0], [d, 1, 2], [z, 1, 3]] });
      const q = n === 'l' ? X4(this.prog, L.k, L.t, L.zn, L.p, L.d, L.z) : n === 'f' ? F && X4(F.p, F.k, F.t, F.zn, F.pos, F.d, F.z) : n === 'hl' ? H && X4(H.p, H.k, H.t, H.zn, H.pos, H.d, H.z) : n === 'pt' ? X && X4(X.p, X.uk, X.ut, X.uzn, X.pos, X.d, X.z)
        : n === 'w' ? D && { p: D.p, k: D.uk, t: D.ut, zn: D.uzn, st: 5, A: [[D.pos, 2, 0], [D.d, 1, 2], [D.l, 1, 3], [D.z, 1, 4]] } : n === 'tex' ? I && { p: I.p, k: I.uk, t: I.ut, zn: I.uzn, st: 4, A: [[I.pos, 2, 0], [I.uv, 2, 2]] }
          : this.txt && { p: this.txt.p, k: this.txt.k, t: this.txt.t, zn: this.txt.zn, st: 5, A: [[this.txt.pos, 2, 0], [this.txt.uv, 2, 2], [this.txt.z, 1, 4]] };
      return (M[n] = q || null);
    }
    /** Bộ nhớ khối đã chia nét (theo bản vẽ + atlas chữ; atlas mới → toạ độ ô chữ cũ sai) */
    blockCache(doc, at) {
      let c = this._bc; if (!c || c.doc !== doc || c.at !== at || c.map.size > 20000) c = this._bc = { doc, at, map: new Map() };
      return c.map;
    }
    /** Đối tượng đã nằm trong bộ đệm GPU (Canvas2D bỏ qua) */
    has(e) { return this.baked.has(e); }
    release() {
      const gl = this.gl; if (gl) for (const b of [...this.batches, ...(this.tbatches || [])]) for (const sg of b.segs || []) gl.deleteBuffer(sg.buf);
      this.batches = []; this.tbatches = []; this.bmap = new Map(); this.baked = new Map(); this.built = null; this.killed = 0; this.dead = 0; this.rest = []; this.loose = new Set(); this.part = new Map(); this._others = null; this._runs = null; this.runOf = new Set();
      this.zOf = new Map(); this.zGone = new Map(); this.hz = 0; this.cancelJob();
    }
    /** Đối tượng Canvas2D phải vẽ (không nằm trên GPU), theo thứ tự bản vẽ */
    others(ix) {
      if (this._others && this._others.ver === ix.ver) return this._others.list;
      const seen = new Set(); const arr = [];
      for (const e of this.rest) if (!seen.has(e) && !this.baked.has(e) && ix.map.has(e)) { seen.add(e); arr.push(e); }
      for (const e of this.loose) if (!seen.has(e) && !this.baked.has(e) && ix.map.has(e)) { seen.add(e); arr.push(e); }
      for (const e of this.part.keys()) if (!seen.has(e) && ix.map.has(e)) { seen.add(e); arr.push(e); } // khối lớn: vài đối tượng con GPU không vẽ được
      arr.sort((a, b) => ix.map.get(a).ord - ix.map.get(b).ord);
      this._others = { ver: ix.ver, list: arr }; return arr;
    }

    /** Đồng bộ bộ đệm với bản vẽ: đối tượng đổi → tắt đỉnh cũ rồi ghi bản mới vào cuối bộ đệm (cập nhật từng phần);
     *  đổi chung (khối, lớp, kiểu kích thước...), thu phóng xa, đổi quá 3/4 bản vẽ, đỉnh đã tắt quá nhiều → dựng lại */
    sync(doc, list, scale, lazy) {
      const t0 = Date.now(), ix = CAD.Spatial.indexOf(doc, list); const B = this.built;
      const cheap = B && this.stats.build < 12; // bản vẽ nhỏ: dựng lại ngay, cung tròn luôn mịn
      const lodOk = B && scale <= B.scale * (cheap ? 1.5 : 4) && scale >= B.scale / (cheap ? 64 : 16); if (cheap && !lodOk) lazy = false;
      const ek = this.editKey(doc); if (B && B.ek !== ek) { this.release(); return this.sync(doc, list, scale, lazy); }
      // lazy (khung nhìn): ra ngoài mức chi tiết thì vẫn vẽ bộ đệm cũ, dựng lại ngầm theo từng lát sau khi ngừng thu phóng
      if (B && B.list === list && B.doc === doc && (lodOk || lazy)) {
        if (!lodOk) this.schedule(doc, list, scale); else if (this._job && !this._job.keep) this.cancelJob(); // (B hợp lệ: không còn lần dựng mới nào dở)
        if (B.ver === ix.ver) return true;
        const q = ix.lookSince(B.ver), ch = q && this.withLayers(doc, ix, q); // thay đổi chưa rà soát xong sẽ đến ở phiên bản sau (CAD.Spatial.onLate vẽ lại)
        let n = 0; if (ch) for (const e of ch) if (ix.map.has(e)) n++; // số đối tượng phải chia nhỏ lại (hoàn tác: bản cũ chỉ cần tắt)
        if (ch && n <= Math.max(5000, (this.baked.size + this.rest.length) * 0.75) && this.patch(doc, ix, ch)) { B.ver = ix.ver; this._others = null; return true; }
        this.lastWhy = !ch ? 'all' : this.stats.why || 'many';
      }
      if (this.bg && !(B && B.doc === doc && B.list === list)) return this.first(doc, list, scale, ix, ek, Date.now() - t0); // sửa bản vẽ đang mở: dựng ngay, không để trống màn hình
      this.cancelJob(); this.build(doc, list, scale, ix); this.lastWhy = ''; return true;
    }
    /** Dựng mới (mở tệp, đổi thẻ, đổi tờ giấy) mà không chặn giao diện: thử trong 150 ms, chưa xong thì làm tiếp từng lát.
     *  false: đang dựng (khung nhìn hiện tiến độ; vẽ tạm bằng Canvas2D ở bản vẽ như vậy lâu ngang lần dựng) */
    /** Phần đã dựng (0…1) của lần dựng mới đang dở; null: không có */
    progress() { const J = this._job; return J && J.first && J.run ? J.run.i / Math.max(1, J.run.arr.length) : null; }
    first(doc, list, scale, ix, ek, used = 0) { // used: thời gian lần gọi này đã dùng (dựng chỉ mục)
      const J = this._job; if (J && J.first && J.doc === doc && J.list === list && J.ek === ek) return false; this.cancelJob();
      const f = doc._vpFrz, o = doc._vpOv, job = this._job = { first: true, doc, list, scale, ek, run: null, timer: 0 }; doc._vpFrz = doc._vpOv = null;
      const end = () => { this._job = null; this.endBuild(job.run); this.lastWhy = ''; };
      try { job.run = this.beginBuild(doc, list, scale, ix); if (this.stepBuild(job.run, Math.max(20, 150 - used))) { end(); return true; } } catch (err) { this._job = null; throw err; } finally { doc._vpFrz = f; doc._vpOv = o; }
      const slice = () => {
        if (this._job !== job) return;
        try { if (!this.stepBuild(job.run, 60)) { soon(slice); if (this.onStep) this.onStep(); return; } if (!this.ok) { this._job = null; return; } end(); } catch (err) { console.warn('WebGL:', err); this._job = null; this.ok = false; }
        if (this.onBuilt) this.onBuilt();
      };
      soon(slice); return false;
    }
    /** Hình sơ bộ của lần dựng mới còn dở (đổi layout, đổi thẻ): phần đỉnh đã có được đưa dần lên GPU, vẽ bằng chính draw().
     *  Trả về lớp vẽ tạm (tmp) dùng chung ngữ cảnh với lớp này; null: chưa có gì, hoặc không phải lần dựng của danh sách này.
     *  Khác bản hoàn chỉnh: phần trong suốt vẽ theo lô, đối tượng Canvas2D phải vẽ thì chờ dựng xong.
     *  giữ JS: chỉ chép đỉnh đã dựng lên GPU bằng lời gọi WebGL, không tính hình. */
    partial(doc, list) {
      const J = this._job, run = J && J.first && J.doc === doc && J.list === list ? J.run : null, gl = this.gl; if (!run || !gl || !this.ok) return null;
      let Q = run.tmp; if (Q && Date.now() - Q.t < 200) return Q.P; // kéo, lăn chuột trong lúc chờ: dùng lại phần đã đưa lên
      if (!Q) {
        const P = Object.create(this); Q = run.tmp = { P, t: 0, M: new Map() };
        Object.assign(P, { tmp: true, stats: {}, part: new Map(), others: () => [], has: () => false, built: { doc, list, scale: run.scale, ver: run.ver, ox: run.ox, oy: run.oy, zn: 1, ek: J.ek } });
        P.fine = (d, l, scale, vb) => Math.max(Math.abs(vb.minx - run.ox), Math.abs(vb.maxx - run.ox), Math.abs(vb.miny - run.oy), Math.abs(vb.maxy - run.oy)) * scale <= 4e6;
        P.runs = (dyn) => (dyn ? [...dyn] : [...P.batches, ...P.tbatches].filter((b) => b.run)).map((b) => ({ z: b.kind === 'f' || b.kind === 'hl' || b.kind === 'tex' ? 0 : 1, b, sp: 0 })); // cả lô một lần: vùng tô trước, nét và chữ sau
      }
      const up = (L) => {
        const out = []; for (const s of L) {
          if (!s.n) continue; let b = Q.M.get(s); if (!b) { b = Object.assign(Object.create(s), { segs: [], n: 0, dead: 0, rgba: rgb(s.color), ci: 0, cn: 0 }); Q.M.set(s, b); }
          if (s.chunks) for (;;) { // phần thêm từ lần trước của từng khúc
            const ch = s.chunks[b.ci]; if (!ch) break; if (ch.n > b.cn) { const buf = gl.createBuffer(), n = (ch.n - b.cn) / s.stride; gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, ch.f.subarray(b.cn, ch.n), gl.STATIC_DRAW); b.segs.push({ buf, n, stride: s.stride }); b.n += n; b.cn = ch.n; }
            if (b.ci + 1 >= s.chunks.length) break; b.ci++; b.cn = 0;
          } else if (!b.own) { b.own = true; for (const sg of b.segs) gl.deleteBuffer(sg.buf); b.segs = s.segs; b.n = s.n; } // bước cuối: lô này đã lên GPU đủ
          if (b.n) out.push(b);
        } return out;
      };
      Q.P.batches = up(run.bk.styles.values()); Q.P.tbatches = up(run.bk.tstyles.values()); if (Q.P.tbatches.length) this.uploadAtlas();
      if (!Q.P.batches.length && !Q.P.tbatches.length) return null; Q.P.built.zn = Math.max(1, run.hz); Q.t = Date.now(); return Q.P;
    }
    /** Bỏ bộ đệm của hình sơ bộ */
    dropTmp(run) { const Q = run && run.tmp; if (!Q) return; run.tmp = null; if (this.gl) for (const b of Q.M.values()) if (!b.own) for (const sg of b.segs) this.gl.deleteBuffer(sg.buf); }
    /** Dấu nhận biết trạng thái sửa khối (REFEDIT, BEDIT): đổi thì màu mờ của đối tượng đổi → dựng lại */
    editKey(doc) { const e = doc.edit; if (!e) return 0; const c = this._ek; if (c && c.e === e && c.rev === doc.rev) return c.k; const k = CAD.Spatial.sigOf(e) || 1; this._ek = { e, rev: doc.rev, k }; return k; }
    /** Bộ đệm số thực 32 bit còn đủ chính xác ở khung nhìn vb, tỉ lệ scale không; thiếu và dựng nhanh được thì dựng lại quanh khung nhìn. false: khung này để Canvas2D vẽ */
    fine(doc, list, scale, vb) {
      const B = this.built, bad = () => Math.max(Math.abs(vb.minx - this.built.ox), Math.abs(vb.maxx - this.built.ox), Math.abs(vb.miny - this.built.oy), Math.abs(vb.maxy - this.built.oy)) * scale > 4e6;
      if (!bad()) return true; if (this.stats.build > 60) return false;
      this.org = { x: (vb.minx + vb.maxx) / 2, y: (vb.miny + vb.maxy) / 2 }; try { this.lastWhy = 'org'; this.build(doc, list, Math.max(scale, 1e-300), CAD.Spatial.indexOf(doc, list)); this.lastWhy = ''; } finally { this.org = null; } return !!B && !bad();
    }
    /** Đối tượng phải cập nhật: tự đổi + thuộc layer đổi (bản chèn: cả khi khối, kể cả khối lồng, có nét thuộc layer đó) */
    withLayers(doc, ix, q) {
      const { ents, lays } = q; if (!lays.size) return [...ents];
      const names = new Map(), blks = new Map(); const dflt = lays.has('\x00');
      const hit = (n) => { let r = names.get(n); if (r === undefined) { r = lays.has(String(n).toUpperCase()) || (dflt && !doc.layer(n)); names.set(n, r); } return r; };
      const blkHit = (name) => {
        const k = String(name).toUpperCase(); let r = blks.get(k); if (r !== undefined) return r; blks.set(k, false); // chặn khối tự chứa mình
        const b = doc.blocks && doc.blocks[k]; r = !!b && (b.ents || []).some((x) => hit(x.layer) || (x.type === 'insert' && (blkHit(x.name) || atts(x)))); blks.set(k, r); return r;
      };
      const atts = (e) => !!e.xatts && Object.values(e.xatts).some((x) => x && x.layer != null && hit(x.layer));
      for (const e of ix.map.keys()) if (hit(e.layer) || (e.type === 'insert' && (blkHit(e.name) || atts(e)))) ents.add(e);
      return [...ents];
    }
    /** Hẹn dựng lại ngầm ở tỉ lệ scale: chờ ngừng thu phóng (150 ms), rồi chia nhỏ thành lát ~10 ms (không chặn vẽ);
     *  xong thì thay bộ đệm và gọi onBuilt (khung nhìn vẽ lại). Thay đổi bản vẽ trong lúc dựng: lần sync sau cập nhật từng phần. */
    schedule(doc, list, scale) {
      const J = this._job; if (J && J.doc === doc && J.list === list && scale <= J.scale * 2 && scale >= J.scale / 2) return; // đang dựng cho tỉ lệ gần đúng
      this.cancelJob(); if (typeof setTimeout === 'undefined') return;
      const job = this._job = { doc, list, scale, run: null, timer: 0 };
      const slice = () => {
        if (this._job !== job) return;
        if (!job.run) { const ix = CAD.Spatial.indexOf(doc, list); job.run = this.beginBuild(doc, list, scale, ix); job.keep = true; }
        if (!this.stepBuild(job.run, 10)) { job.timer = setTimeout(slice, 0); return; }
        this._job = null; if (!this.ok || !this.built || this.built.doc !== doc || this.built.list !== list) { this.dropJob(job.run); return; }
        this.lastWhy = 'lod'; this.endBuild(job.run); this.lastWhy = ''; if (this.onBuilt) this.onBuilt();
      };
      job.timer = setTimeout(slice, 150);
    }
    cancelJob() { const J = this._job; if (J) { clearTimeout(J.timer); this._job = null; this.dropJob(J.run); } }
    /** Tắt đỉnh của các đối tượng (ghi đỉnh suy biến ngoài màn hình): gom các khoảng liền nhau của cùng bộ đệm thành một lần ghi */
    killAll(ents) {
      const bySeg = new Map(); let n = 0;
      for (const e of ents) {
        const r = this.baked.get(e); if (!r) continue; this.baked.delete(e); this.runOf.delete(e); this.killed++;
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
    /** Ghi đè đỉnh tại chỗ cũ: W = khúc bộ đệm → [đỉnh đích, số đỉnh, mảng nguồn, đỉnh nguồn, ...]; gom khoảng đích liền nhau thành một lần ghi */
    overwrite(W) {
      const gl = this.gl; if (!gl) return;
      for (const [sg, a] of W) {
        const st = sg.stride, idx = []; for (let i = 0; i < a.length; i += 4) idx.push(i); let asc = true; for (let i = 4; asc && i < a.length; i += 4) asc = a[i] > a[i - 4]; if (!asc) idx.sort((p, q) => a[p] - a[q]);
        gl.bindBuffer(gl.ARRAY_BUFFER, sg.buf);
        for (let i = 0; i < idx.length;) {
          const p0 = idx[i], src = a[p0 + 2]; let j = i + 1, end = a[p0] + a[p0 + 1], se = a[p0 + 3] + a[p0 + 1], cont = true;
          while (j < idx.length && a[idx[j]] === end) { const p = idx[j++]; if (a[p + 2] !== src || a[p + 3] !== se) cont = false; end += a[p + 1]; se = a[p + 3] + a[p + 1]; }
          const n = end - a[p0]; let D;
          if (cont) D = src.subarray(a[p0 + 3] * st, (a[p0 + 3] + n) * st);
          else { if (!this._tmp || this._tmp.length < n * st) this._tmp = new Float32Array(Math.max(n * st, 1 << 16)); D = this._tmp; let o = 0; for (let k = i; k < j; k++) { const p = idx[k], c = a[p + 1] * st, s0 = a[p + 3] * st; D.set(a[p + 2].subarray(s0, s0 + c), o); o += c; } D = D.subarray(0, o); }
          gl.bufferSubData(gl.ARRAY_BUFFER, a[p0] * st * 4, D); i = j;
        }
      }
    }
    /** Cập nhật từng phần: bản mới cùng lô, cùng số đỉnh với bản cũ → ghi đè tại chỗ; không thì tắt bản cũ, ghi bản mới vào cuối bộ đệm cùng kiểu nét (thiếu chỗ thì thêm khúc bộ đệm mới).
     *  Trả về false nếu nên dựng lại toàn bộ (đỉnh đã tắt quá nhiều, thứ tự chồng mặt cắt không giữ được) */
    patch(doc, ix, ch) {
      const B = this.built; const t0 = Date.now();
      // thứ tự vẽ giữ số cũ theo id (hoàn tác / làm lại thay đối tượng mới cùng id; đối tượng bị xoá: nhớ để trả lại đúng chỗ)
      const byId = new Map(); let hs = this.stats.hsegs || 0; // byId: bản cũ của đối tượng bị thay (hoàn tác) hoặc xoá
      const cur = [], olds = []; // cur: đối tượng còn trong bản vẽ { en, r: dãy khoảng cũ }; olds: mọi dãy khoảng cũ (mỗi bảng chỉ tra một lần: hàng vạn đối tượng)
      for (const e of ch) {
        const z = this.zOf.get(e); if (z) { if (e.id != null) this.zGone.set(e.id, z); this.zOf.delete(e); }
        const r = this.baked.get(e), en = ix.map.get(e); if (en) cur.push({ en, ord: en.ord, r, z });
        if (!r) continue; olds.push(r);
        if (e.id != null && !en) byId.set(e.id, r);
        for (const x of r) if (x[3].kind === 'hl') hs -= x[2] / 2; // trả lại ngân sách đoạn mẫu của bản cũ
      }
      { let asc = true; for (let i = 1; asc && i < cur.length; i++) asc = cur[i].ord >= cur[i - 1].ord; if (!asc) cur.sort((p, q) => p.ord - q.ord); }
      const zFor = (owner) => this.zOf.get(owner)[0];
      const bk = this.baker(doc, 0.25 / B.scale, B.ox, B.oy, zFor, Math.max(0, hs));
      if (!this.orderZ(B.list, ix, cur, bk)) { this.stats.why = 'order'; return false; }
      this._runs = null; if (this.part.size) for (const e of ch) this.part.delete(e);
      for (const c of cur) { const e = c.en.e; if (this.loose.size) this.loose.delete(e); if (!bk.one(e)) this.loose.add(e); }
      // bản mới khớp bản cũ (cùng dãy lô, cùng số đỉnh từng khoảng) → dùng lại chỗ
      // Khoảng rải rác (hàng vạn lần ghi nhỏ) thì tắt + ghi cuối nhanh hơn, và lần sửa sau của cùng nhóm đối tượng thành khoảng liền;
      // chỉ ghi đè rải rác khi đỉnh đã tắt sắp quá mức (khỏi dựng lại).
      const K = ++this.stampK, pairs = []; let runs = 0, k = 0, kAll = 0; // q.k === K: dãy khoảng cũ được dùng lại
      for (const s of [...bk.styles.values(), ...bk.tstyles.values()]) { s.to = this.bmap.get(s.key); if (s.src && s.to) { s.to.src = s.src; s.to.z = s.z; } } // lô đích (tra khoá chuỗi một lần cho mỗi lô)
      const fits = (r, q) => { if (!q || !r.length || q.length !== r.length || q.k === K) return false; for (let i = 0; i < r.length; i++) if (r[i][2] !== q[i][2] || q[i][3] !== r[i][0].to) return false; return true; };
      let ci = 0;
      for (const [o, r] of bk.rec) { // bk.rec theo đúng thứ tự cur (thiếu đối tượng Canvas2D vẽ)
        while (cur[ci].en.e !== o) ci++;
        const q = cur[ci].r || (byId.size && o.id != null ? byId.get(o.id) : null);
        if (!fits(r, q)) { pairs.push(r, null); continue; }
        q.k = K; pairs.push(r, q); for (const x of q) { const sg = x[0]; if (sg.eK !== K || sg.end !== x[1]) runs++; sg.eK = K; sg.end = x[1] + x[2]; }
      }
      for (const r of olds) { let c = 0; for (const x of r) c += x[2]; kAll += c; if (r.k !== K) k += c; }
      // sau lần này đỉnh đã tắt gấp đôi đỉnh còn dùng (bản vẽ rất lớn: bằng) → dựng lại luôn để thu hồi bộ nhớ (quyết trước khi ghi gì)
      const live = this.totalVerts() - this.dead; // bản mới coi như cùng cỡ bản cũ
      const lim = Math.max(65536, live * (live < 2e6 ? 2 : 1)); if (this.dead + k > lim) { this.stats.why = 'dead'; return false; }
      const over = runs > 0 && (runs <= CAD.GL.RUNS || this.dead + kAll > lim);
      const t1 = Date.now(); let inPlace = 0;
      if (over) for (const e of ch) { const r = this.baked.get(e); if (r && r.k === K) this.baked.delete(e); } // chỗ sẽ bị ghi đè: khỏi tắt
      this.killAll(ch);
      if (over) {
        const flat = (s) => { // cả lô tạm thành một mảng
          if (s.chunks.length > 1) { const f = new Float32Array(s.n * (s.stride)); let o = 0; for (const c of s.chunks) { f.set(c.f.subarray(0, c.n), o); o += c.n; } s.chunks = [{ f, n: o }]; }
          return s.chunks[0].f;
        };
        const W = new Map(), left = new Map(); // left: lô tạm → các khoảng còn phải ghi vào cuối
        for (let p = 0; p < pairs.length; p += 2) {
          const r = pairs[p], q = pairs[p + 1]; if (!q) { for (const x of r) { let a = left.get(x[0]); if (!a) left.set(x[0], a = []); a.push(x); } continue; }
          for (let i = 0; i < r.length; i++) { let a = W.get(q[i][0]); if (!a) W.set(q[i][0], a = []); a.push(q[i][1], r[i][2], flat(r[i][0]), r[i][1]); inPlace += r[i][2]; }
        }
        this.overwrite(W);
        for (const s of [...bk.styles.values(), ...bk.tstyles.values()]) { // dồn phần còn lại của từng lô tạm
          const a = left.get(s); if (!a) { s.n = 0; continue; }
          const st = s.stride; let n = 0; for (const x of a) n += x[2]; if (n === s.n) continue;
          const src = flat(s), f = new Float32Array(n * st); let o = 0; for (const x of a) { f.set(src.subarray(x[1] * st, (x[1] + x[2]) * st), o * st); x[1] = o; o += x[2]; }
          s.chunks = [{ f, n: n * st }]; s.n = n;
        }
      }
      const t2 = Date.now(); const gl = this.gl; const DYN = gl ? gl.DYNAMIC_DRAW : 0;
      const put = (s, isText) => { // gộp kiểu nét tạm vào lô cùng khoá: ghi một lần vào khúc cuối (hoặc khúc mới)
        if (!s.n) return;
        let b = this.bmap.get(s.key);
        if (!b) { b = s; b.segs = []; b.dead = 0; b.rgba = rgb(b.color); this.bmap.set(s.key, b); (isText ? this.tbatches : this.batches).push(b); }
        if (b !== s && s.src) { b.src = s.src; b.z = s.z; } // ảnh, gradient: thông số riêng
        const st = s.stride; let sg = b.segs[b.segs.length - 1];
        if (!sg || sg.cap - sg.n < s.n) {
          const cap = Math.max(s.n * 2, Math.ceil(b.n / 4), 4096);
          sg = { buf: gl ? gl.createBuffer() : null, n: 0, cap, stride: st }; b.segs.push(sg);
          if (gl) { gl.bindBuffer(gl.ARRAY_BUFFER, sg.buf); gl.bufferData(gl.ARRAY_BUFFER, cap * st * 4, DYN); }
        }
        const n = s.n;
        if (gl) { gl.bindBuffer(gl.ARRAY_BUFFER, sg.buf); let o = sg.n * st; for (const ch of s.chunks) { gl.bufferSubData(gl.ARRAY_BUFFER, o * 4, ch.f.subarray(0, ch.n)); o += ch.n; } }
        s.seg = sg; s.base = sg.n; s.batch = b; s.chunks = null; s.cur = null; sg.n += n; if (b === s) b.n = n; else b.n += n;
      };
      for (const s of bk.styles.values()) put(s, false);
      for (const s of bk.tstyles.values()) put(s, true);
      let pi = 1;
      for (const [owner, r] of bk.rec) { const q = pairs[pi]; pi += 2; if (over && q) { for (let i = 0; i < q.length; i++) { q[i][4] = r[i][4]; q[i][5] = r[i][5]; } this.owns(owner, q); this.baked.set(owner, q); continue; } for (const x of r) { const s = x[0]; x[0] = s.seg; x[1] += s.base; x[3] = s.batch; } this.owns(owner, r); this.baked.set(owner, r); }
      for (const [o, xs] of bk.part) this.part.set(o, xs);
      this.uploadAtlas();
      B.zn = this.hz;
      const st = this.stats; st.patch = Date.now() - t0; st.pBake = t1 - t0; st.pOver = t2 - t1; st.pUp = Date.now() - t2; st.inPlace = inPlace; st.why = ''; st.patched = (st.patched || 0) + cur.length; st.hsegs = bk.hsegOf(); st.dead = this.dead; st.verts = this.totalVerts();
      return true;
    }
    /** Số thứ tự vẽ cho các đối tượng phải chia nhỏ lại (cur, theo thứ tự bản vẽ): giữ số cũ khi còn đúng chỗ, không thì lấy số trống giữa hai đối tượng
     *  đứng sát hai bên (dựng bộ đệm chừa sẵn khe); hết khe → false (dựng lại) */
    orderZ(L, ix, cur, bk) {
      const m = cur.length; if (!m) return true; const pos = new Int32Array(m);
      if (m > 64 && m > L.length / 20) { const at = new Map(); for (let i = 0; i < m; i++) at.set(cur[i].en.e, i); for (let i = 0; i < L.length; i++) { const k = at.get(L[i]); if (k !== undefined) pos[k] = i; } }
      else for (let i = 0; i < m; i++) { const o = cur[i].ord; let lo = 0, hi = L.length - 1; while (lo < hi) { const k = (lo + hi) >> 1; if (ix.map.get(L[k]).ord < o) lo = k + 1; else hi = k; } if (L[lo] !== cur[i].en.e) return false; pos[i] = lo; }
      for (let i = 0; i < m;) {
        let j = i + 1; while (j < m && pos[j] === pos[j - 1] + 1) j++;
        const p = pos[i] > 0 ? this.zOf.get(L[pos[i] - 1]) : null, q = pos[j - 1] + 1 < L.length ? this.zOf.get(L[pos[j - 1] + 1]) : null; if ((pos[i] > 0 && !p) || (pos[j - 1] + 1 < L.length && !q)) return false;
        const a = p ? p[0] + p[1] : 0, b = q ? q[0] : Infinity; let z = a, keep = true, sum = 0; const N = [];
        for (let k = i; k < j; k++) { const e = cur[k].en.e, n = bk.levels(e), o = cur[k].z || (e.id != null ? this.zGone.get(e.id) : null); N.push(n); sum += n; if (keep && o && o[1] >= n && o[0] >= z && o[0] + o[1] <= b) z = o[0] + o[1]; else keep = false; }
        if (keep) for (let k = i; k < j; k++) { const e = cur[k].en.e, o = cur[k].z || this.zGone.get(e.id); this.zOf.set(e, o); }
        else {
          let step = 1; if (b === Infinity) { z = Math.max(a, this.hz); if (z + sum > ZMAX) return false; } else { const free = b - a - sum; if (free < 0) return false; const g = Math.floor(free / (j - i + 1)); z = a + g; step = 1 + g; }
          for (let k = i; k < j; k++) { this.zOf.set(cur[k].en.e, [z, N[k - i]]); z += N[k - i] + (step - 1); } if (b === Infinity) this.hz = z;
        }
        i = j;
      }
      for (const c of cur) if (c.en.e.id != null) this.zGone.delete(c.en.e.id); return true;
    }
    totalVerts() { let n = 0; for (const b of this.batches) n += b.n; for (const b of this.tbatches || []) n += b.n; return n; }
    uploadAtlas() {
      const AT = this.txt ? this.atlas : null; const gl = this.gl; if (!AT || !AT.dirty || !gl) return; if (AT.flush) while (!AT.flush());
      if (AT.todo.length) { if (!this.bg || AT.todo.length < 20) AT.settle(Infinity); else this.settleLater(); }
      gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); // nạp atlas lên GPU (kèm mipmap cho chữ nhỏ)
      if (!this.texOn) { this.texOn = true; AT.d0 = 0; gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE_ALPHA, ATLAS, ATLASH, 0, gl.LUMINANCE_ALPHA, gl.UNSIGNED_BYTE, null); }
      { const y0 = AT.d0 || 0, y1 = Math.min(ATLASH, AT.y + CELLH); AT.d0 = null; gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y0, ATLAS, y1 - y0, gl.LUMINANCE_ALPHA, gl.UNSIGNED_BYTE, AT.data.subarray(y0 * ATLAS * 2, y1 * ATLAS * 2)); } // chỉ các hàng mới
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      AT.dirty = false;
    }
    settleLater() {
      if (this._st) return; const go = () => { this._st = 0; if (!this.atlas || !this.ok) return; if (!this.atlas.settle(12)) { this._st = setTimeout(go, 4); return; } this.uploadAtlas(); if (this.onBuilt) this.onBuilt(); };
      this._st = setTimeout(go, 30);
    }
    /** Chuẩn bị lúc máy rảnh (sau khi mở phần mềm): biên dịch bộ tô, bảng chữ cái của phông mặc định */
    warm() {
      const AT = this.txt ? this.atlas : null; if (!AT) return; for (const ch of '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz.,:;-+()/%°Ø') AT.glyph(ch); this.bg = true; this.uploadAtlas();
    }
    /** Bộ chia nhỏ đối tượng thành đỉnh, gom theo kiểu nét (khối nhớ tạm). one(e): false nếu Canvas2D phải vẽ e.
     *  rec: chủ → [[kiểu, đỉnh đầu, số đỉnh], ...] (các khoảng liền nhau của cùng kiểu đã gộp); zFor(chủ, số bậc): số thứ tự vẽ đầu tiên của chủ.
     *  pen { color, mark, all }: hình tạm (xem trước, tô sáng): ép một màu, nét liền mảnh; mark: vùng tô chỉ vẽ viền; all: bỏ qua layer tắt */
    baker(doc, tol, ox, oy, zFor, hsegs0, pen) {
      ARC_MAX = (this.nEnt != null ? this.nEnt : (doc.entities || []).length) < 5000 ? 4096 : 512; const SL = CAD.Slice;
      const styles = new Map(); const vis = new Map(); const rec = new Map(); const part = new Map();
      let Z = 0, ZB = 0, ZN = 1; const begin = (e, n) => { ZB = Z = zFor(e, n); ZN = n; }, level = (k) => { Z = ZB + Math.min(k, ZN - 1); }; // Z: thứ tự vẽ của đỉnh đang ghi; khối có vùng tô chồng lên nét: nhiều bậc
      const paint = pen ? () => pen.color : (x) => doc.paintOf(x), MK = !!(pen && pen.mark);
      // part: khối lớn → các đối tượng con Canvas2D phải vẽ
      let lastO = null, lastR = null; const addRec = (owner, s, start, cnt, sp) => { // khoảng: [lô, đỉnh đầu, số đỉnh, , thứ tự, khoảng cách mẫu]
        if (!cnt) return; let r = lastR; if (owner !== lastO) { r = rec.get(owner); lastO = owner; if (!r) { rec.set(owner, lastR = [[s, start, cnt, null, Z, sp]]); return; } lastR = r; }
        const l = r[r.length - 1]; if (l && l[0] === s && l[1] + l[2] === start && (!s.run || (l[4] === Z && l[5] === sp))) l[2] += cnt; else r.push([s, start, cnt, null, Z, sp]);
      };
      const NF = doc.fillmode === 0, NFK = NF ? '|nf' : ''; // FILL tắt: mặt cắt ẩn, phần tô chỉ vẽ viền
      const shown = (x) => (pen && pen.all ? !x.hid && !(NF && x.type === 'hatch' && !x.wipe) : visible(x)); // đối tượng gốc
      const visible = (x) => { if (x.hid || (NF && x.type === 'hatch' && !x.wipe)) return false; let v = vis.get(x.layer); if (v === undefined) { v = doc.isVisible(x); vis.set(x.layer, v); } return v; };
      // bảng tra nhiều tầng theo thuộc tính gốc (layer, màu, dạng đường, tỉ lệ, bề dày) → lô: khỏi ghép chuỗi khoá cho từng đối tượng.
      // Kết quả chỉ phụ thuộc các thuộc tính này và LK (trừ lúc sửa khối/REFEDIT: màu mờ theo từng đối tượng → đường thường)
      const sfast = new Map(); const lvl = (m, k) => { let n = m.get(k); if (n === undefined) { n = new Map(); m.set(k, n); } return n; };
      let pX = null, pK = '', pS = null; const styleOf = (x) => {
        if (!x.type || doc.edit || pen || x.pst) return styleSlow(x);
        if (pS && pK === LK && pX.layer === x.layer && pX.color === x.color && pX.tr === x.tr && pX.lt === x.lt && pX.lts === x.lts && pX.lw === x.lw) return pS; // liền nhau thường cùng thuộc tính
        const m = lvl(lvl(lvl(lvl(lvl(lvl(sfast, LK), x.layer), x.color), x.tr), x.lt), x.lts);
        let s = m.get(x.lw); if (s === undefined) { s = styleSlow(x); m.set(x.lw, s); } pX = x; pK = LK; return (pS = s);
      };
      /** Thuộc tính gốc của nét con (để khung nhìn có màu, dạng nét, bề dày riêng cho layer giải lại lúc vẽ) + dấu thuộc tính nào theo layer */
      const descOf = (x, color) => { const own = color === undefined || color === paint(x); const q = { type: 'line', layer: x.layer, color: own ? x.color : color, tr: own ? x.tr : 0, lt: x.lt, lts: x.lts || 1, lw: x.lw }; if (x.pst) q.pst = x.pst; if (!own) q.cx = 1; return q; }; // cx: màu đã giải của nét con (chữ, mũi tên có màu riêng)
      /** Màu gốc, kiểu nét in của lô: hai số màu cùng RGB (1 và 10) có thể in khác nhau */
      const src0 = (x0) => (x0 ? (x0.color === 'BYLAYER' || x0.color == null ? '' : '|' + x0.color) + (x0.cx ? 'x' : '') + (x0.pst ? '\x03' + x0.pst : '') : '');
      const byLay = (x) => (x.color === 'BYLAYER' || x.color == null ? 1 : 0) | (!x.lt || x.lt === 'BYLAYER' ? 2 : 0) | (x.lw == null || x.lw === -1 ? 4 : 0) | (x.tr == null ? 8 : 0);
      const styleSlow = (x) => { // x không có type: thuộc tính đã giải (x0: thuộc tính gốc; nd: nét chữ, không cắt nét đứt khi tô sáng)
        const plain = !x.type; const color = pen ? pen.color : plain ? x.color : doc.paintOf(x), lt = pen ? 'CONTINUOUS' : plain ? x.lt : doc.ltOf(x), lts = x.lts || 1, lw = pen ? 0 : plain ? x.lw : doc.lwOf(x), x0 = plain ? x.x0 || null : descOf(x), bl = x0 ? byLay(x0) : 0; const key = color + '|' + lt + '|' + lts + '|' + lw + '|' + bl + (x.nd ? 'n' : '') + src0(x0) + LK;
        let s = styles.get(key); if (!s) { s = { key, color, lt, lts, lw, chunks: [], n: 0, stride: 4, ly: LY, x0, run: glassC(color), nd: !!x.nd }; styles.set(key, s); } return s;
      };
      const flatS = (x, color, o) => { const x0 = descOf(x, color); x0.lt = 'CONTINUOUS'; if (!(o && o.lwx)) x0.lw = 0; return styleSlow({ color, lt: 'CONTINUOUS', lts: 1, lw: o && o.lwx ? doc.lwOf(x) : 0, x0, nd: o && o.nd }); };
      const tstyle = (x, color) => { const x0 = descOf(x, color), key = 't|' + color + '|' + (byLay(x0) & 9) + src0(x0) + LK; let s = tstyles.get(key); if (!s) { s = { key, kind: 't', color, chunks: [], cur: null, n: 0, stride: 5, ly: LY, x0, run: glassC(color) }; tstyles.set(key, s); } return s; };
      /* Thẻ layer của lô: [layer đối tượng gốc, layer nét con] — khung nhìn trên giấy đóng băng layer riêng thì bỏ qua lô đó.
         setLay(gốc, con) gọi trước khi ghi đỉnh; LK là đuôi khoá lô tương ứng. */
      let LY = ['0', '0'], LK = '\x020\x020';
      const setLay = (own, lay) => { if (LY[0] !== own || LY[1] !== lay) { LY = [own, lay]; LK = '\x02' + own + '\x02' + lay; } };
      // chữ: gom theo màu, mỗi ký tự 2 tam giác, đỉnh [x, y, u, v]
      const AT = this.txt ? this.atlas : null; const tstyles = new Map();
      const adv = AT && ((ch) => AT.adv(ch)), glyph = AT && ((ch) => AT.glyph(ch)), kern = AT && ((x, y) => AT.kern(x, y));
      let CP = null; // vùng cắt XCLIP của đối tượng con đang ghi (chữ, mặt cắt, kích thước vắt qua đường cắt)
      /** MTEXT có định dạng riêng từng đoạn → các mẩu chữ + nét gạch; undefined: chữ thường; null: có ký tự chưa có ô trong atlas */
      const richOf = (x, msk) => { if (!msk && x.mt && CAD.MText && CAD.MText.masked(x)) return null; /* có nền che: putCover */ const R = (x.mt || x.sk) && CAD.MText ? CAD.MText.parts(x, doc) : null; if (!R) return undefined; for (const q of R.texts) if (!(CAD.SHX && CAD.SHX.fontOf(q, doc)) && (!AT || !AT.of(q, doc).glyphsOk(q.text))) return null; return R; };
      const pushText = (x, owner, color, msk, x0) => { // x0: đối tượng gốc (layer, màu) khi x là mẩu chữ
        const R = richOf(x, msk); if (R === null) return false;
        if (R) {
          const own = color || paint(x), pc = (q) => (pen ? pen.color : CAD.MText.paint(x, q.col, own, doc)), src = x0 || x; for (const q of R.texts) pushText(q, owner, pc(q), false, src);
          for (const l of R.lines) push(flatS(src, pc(l), { nd: 1 }), [[l.a.x, l.a.y, l.b.x, l.b.y]], owner); return true;
        }
        const SX = CAD.SHX && x.text && x.h > 0 ? CAD.SHX.strokes(x, doc) : null;
        if (SX) { push(flatS(x0 || x, color || paint(x), { nd: 1 }), SX, owner); return true; } // phông nét SHX: đường mảnh
        if (!AT || !x.text || !(x.h > 0)) return !!AT && !!x.h; // chữ rỗng: coi như đã vẽ
        color = color || paint(x); const s = tstyle(x0 || x, color);
        const start = s.n;
        const ok = textQuads(x, adv, glyph, kern, (ax, ay, bx, by, cx, cy, dx, dy, g) => {
          if (CP) {
            const T = CAD.XClip.clipTris(CP, [ax, ay, g.u0, g.v1, bx, by, g.u1, g.v1, cx, cy, g.u1, g.v0, ax, ay, g.u0, g.v1, cx, cy, g.u1, g.v0, dx, dy, g.u0, g.v0], 4);
            const nv = T.length / 4, need = nv * 5; let A = s.cur; if (!A || A.n + need > A.f.length) { A = { f: new Float32Array(Math.max(need, 1 << 12)), n: 0 }; s.chunks.push(A); s.cur = A; }
            const f = A.f; let k = A.n; for (let i = 0; i < T.length; i += 4) { f[k++] = T[i] - ox; f[k++] = T[i + 1] - oy; f[k++] = T[i + 2]; f[k++] = T[i + 3]; f[k++] = Z; } A.n = k; s.n += nv; return;
          }
          let A = s.cur; if (!A || A.n + 30 > A.f.length) { A = { f: new Float32Array(Math.min(1 << 21, Math.max(1 << 12, s.n * 5))), n: 0 }; s.chunks.push(A); s.cur = A; }
          const f = A.f; let k = A.n; ax -= ox; bx -= ox; cx -= ox; dx -= ox; ay -= oy; by -= oy; cy -= oy; dy -= oy;
          const u0 = g.u0, u1 = g.u1, v0 = g.v0, v1 = g.v1; // hai tam giác a b c, a c d
          f[k++] = ax; f[k++] = ay; f[k++] = u0; f[k++] = v1; f[k++] = Z; f[k++] = bx; f[k++] = by; f[k++] = u1; f[k++] = v1; f[k++] = Z; f[k++] = cx; f[k++] = cy; f[k++] = u1; f[k++] = v0; f[k++] = Z;
          f[k++] = ax; f[k++] = ay; f[k++] = u0; f[k++] = v1; f[k++] = Z; f[k++] = cx; f[k++] = cy; f[k++] = u1; f[k++] = v0; f[k++] = Z; f[k++] = dx; f[k++] = dy; f[k++] = u0; f[k++] = v0; f[k++] = Z;
          A.n = k; s.n += 6;
        }, AT.of(x, doc));
        if (!ok) return false;
        addRec(owner, s, start, s.n - start);
        return true;
      };
      const TEXTY = { text: 1, attdef: 1 }; const asText = (x) => (x.type === 'attdef' ? E.attdefText(x) : x);
      // gom đỉnh: [x, y, quãng đường, thứ tự] cho từng cặp đầu–cuối đoạn (GL_LINES)
      const push = (s, polys, owner) => {
        const grow = () => { const a = { f: new Float32Array(Math.min(1 << 20, Math.max(1 << 12, s.n * 4))), n: 0 }; s.chunks.push(a); s.cur = a; return a; }; // khối nhớ lớn dần
        let arr = s.cur || grow();
        const start = s.n; if (CP) polys = CAD.XClip.clipFlat(CP, polys);
        for (const P of polys) {
          let d = P.length === 4 ? -Math.hypot(P[2] - P[0], P[3] - P[1]) : 0; // đoạn thẳng đơn: quãng đường −L…0 để bộ vẽ biết độ dài (xem VSW)
          for (let i = 0; i + 3 < P.length; i += 2) {
            const x0 = P[i] - ox, y0 = P[i + 1] - oy, x1 = P[i + 2] - ox, y1 = P[i + 3] - oy; const L = Math.hypot(x1 - x0, y1 - y0);
            if (arr.n + 8 > arr.f.length) arr = grow();
            const f = arr.f; let k = arr.n; f[k++] = x0; f[k++] = y0; f[k++] = d; f[k++] = Z; d += L; f[k++] = x1; f[k++] = y1; f[k++] = d; f[k++] = Z; arr.n = k; s.n += 2;
          }
        }
        addRec(owner, s, start, s.n - start); // [bộ đệm, đỉnh đầu, số đỉnh]
      };
      /** Chép n số (đỉnh đã đủ x, y, quãng đường, thứ tự) từ V[o…] vào lô */
      const pushRaw = (s, V, o, n, owner) => {
        let A = s.cur; if (!A || A.n + n > A.f.length) { A = { f: new Float32Array(Math.max(n, Math.min(1 << 20, Math.max(1 << 12, s.n * 4)))), n: 0 }; s.chunks.push(A); s.cur = A; }
        const f = A.f, k = A.n; if (n > 256) f.set(V.subarray(o, o + n), k); else for (let i = 0; i < n; i++) f[k + i] = V[o + i]; A.n = k + n; addRec(owner, s, s.n, n >> 2); s.n += n >> 2;
      };
      /** push cho một đoạn thẳng: cùng giá trị, không tạo mảng trung gian */
      const pushLine = (s, a, b, owner) => {
        let A = s.cur; if (!A || A.n + 8 > A.f.length) { A = { f: new Float32Array(Math.min(1 << 20, Math.max(1 << 12, s.n * 4))), n: 0 }; s.chunks.push(A); s.cur = A; }
        const d = -Math.hypot(b.x - a.x, b.y - a.y), x0 = a.x - ox, y0 = a.y - oy, x1 = b.x - ox, y1 = b.y - oy, f = A.f; let k = A.n;
        f[k++] = x0; f[k++] = y0; f[k++] = d; f[k++] = Z; f[k++] = x1; f[k++] = y1; f[k++] = d + Math.hypot(x1 - x0, y1 - y0); f[k++] = Z; A.n = k; addRec(owner, s, s.n, 2); s.n += 2;
      };
      // đỉnh thô [x, y, d] (vùng tô: d = khoảng cách mẫu; đường mẫu mặt cắt: d = khoảng cách mẫu)
      const kindStyle = (kind, color, x, pat) => { const x0 = x ? descOf(x, color) : null, key = kind + (pat ? 'p|' : '|') + color + '|' + (x0 ? byLay(x0) & 9 : 0) + src0(x0) + LK; let s = styles.get(key); if (!s) { s = { key, kind, color, lt: 'CONTINUOUS', lts: 1, lw: 0, chunks: [], n: 0, stride: 4, ly: LY, x0, pat: !!pat, run: !!pat || glassC(color) }; styles.set(key, s); } return s; }; // pat: nền của mẫu mặt cắt (chỉ hiện khi mẫu quá dày)
      const vtx0 = (s, x, y, d) => { // [x, y, d, thứ tự]
        let A = s.cur; if (!A || A.n + 4 > A.f.length) { A = { f: new Float32Array(Math.min(1 << 20, Math.max(1 << 12, s.n * 4))), n: 0 }; s.chunks.push(A); s.cur = A; }
        const f = A.f; f[A.n++] = x - ox; f[A.n++] = y - oy; f[A.n++] = d; f[A.n++] = Z; s.n++;
      };
      const vtx5 = (s, x, y, d, l) => { let A = s.cur; if (!A || A.n + 5 > A.f.length) { A = { f: new Float32Array(Math.min(5 << 18, Math.max(5 << 10, s.n * 5))), n: 0 }; s.chunks.push(A); s.cur = A; } const f = A.f; f[A.n++] = x - ox; f[A.n++] = y - oy; f[A.n++] = d; f[A.n++] = l; f[A.n++] = Z; s.n++; };
      const vtxs = (s, T, d) => { // như vtx cho từng điểm [x, y] của T, ghi liền một khối (cùng giá trị)
        const nv = T.length >> 1, need = nv * 4;
        let A = s.cur; if (!A || A.n + need > A.f.length) { A = { f: new Float32Array(Math.max(need, Math.min(1 << 20, Math.max(1 << 12, s.n * 4)))), n: 0 }; s.chunks.push(A); s.cur = A; }
        const f = A.f; let k = A.n; for (let i = 0; i < T.length; i += 2) { f[k++] = T[i] - ox; f[k++] = T[i + 1] - oy; f[k++] = d; f[k++] = Z; } A.n = k; s.n += nv;
      };
      const mark = (s, start, owner, sp) => addRec(owner, s, start, s.n - start, sp);
      const FILL = !!this.fill;
      // Mặt cắt: vùng (chẵn–lẻ) chia hình thang → tam giác; đường mẫu cắt sẵn theo vùng. Bỏ qua (Canvas2D vẽ): gradient, biên quá nhiều đỉnh, mẫu quá dày
      const H = CAD.Hatch; const self = { hsegs: hsegs0 };
      const prepHatch = (h) => {
        if (!FILL || (h.grad && !this.img) || h.wipe || !h.loops || !h.loops.length) return null; // vùng che: Canvas2D vẽ màu nền
        const q = hatchRS(h), pls = q ? null : H.polys(h); let np = q ? q.np : 0; if (!q) for (const p of pls) np += p.length; if (!np || np > 200000) return null;
        const tri = q ? q.tri : fillTris(pls); if (h.grad) { const g = H.gradSpec(h); if (g) return { tri, sp: 0, segs: null, g }; }
        if (H.isSolid(h)) return { tri, sp: 0, segs: null };
        const sp = Math.min(H.minSpacing(h), 1e30); if (!(sp > 0)) return null;
        const segs = q ? q.segs() : patSegs(h, pls); if (!segs || self.hsegs + segs.length / 4 > HSEG_MAX) return null;
        self.hsegs += segs.length / 4; return { tri, sp, segs };
      };
      const BGZ = 0.2; // nền của mẫu nằm dưới mẫu, trên chữ (0,7) của đối tượng đứng ngay trước
      const putHatch = (h, job, owner) => {
        if (job.g) { putGrad(h, job, owner); return; }
        const color = paint(h);
        if (CP) job = { tri: CAD.XClip.clipTris(CP, job.tri, 2), sp: job.sp, segs: job.segs ? CAD.XClip.clipSegs(CP, job.segs) : null };
        if (job.tri.length && !pen && H.hasBg(h) && !(doc.edit && doc.isDimmed(h))) { const z0 = Z, b = H.bgEnt(h), s = kindStyle('f', paint(b), b), st = s.n; Z = z0 - BGZ; vtxs(s, job.tri, 0); mark(s, st, owner); Z = z0; } // màu nền: ngay dưới mẫu
        if (job.tri.length) { const s = kindStyle('f', color, h, job.sp > 0), st = s.n; vtxs(s, job.tri, job.sp); mark(s, st, owner, job.sp); }
        if (job.segs && job.segs.length) { const s = kindStyle('hl', color, h), st = s.n; vtxs(s, job.segs, job.sp); mark(s, st, owner); }
      };
      /** Lô ảnh / gradient: mỗi đối tượng một lô riêng (thứ tự chồng z, độ đục a). uv: điểm thế giới → toạ độ ảnh */
      const putTex = (owner, T, uv, src) => {
        if (CP) T = CAD.XClip.clipTris(CP, T, 2); if (!T.length) return; const z = Z;
        let n = 0, key; do { key = 'tex|' + src.key + '|' + (owner.id == null ? 'x' : owner.id) + '|' + n++ + LK; } while (styles.has(key));
        const s = { key, kind: 'tex', src, z, color: '#ffffff', lt: 'CONTINUOUS', lts: 1, lw: 0, chunks: [], n: 0, stride: 4, ly: LY, run: !src.op, x0: src.x0 }; styles.set(key, s);
        const f = new Float32Array(T.length * 2); let k = 0; for (let i = 0; i < T.length; i += 2) { const q = uv(T[i], T[i + 1]); f[k++] = T[i] - ox; f[k++] = T[i + 1] - oy; f[k++] = q[0]; f[k++] = q[1]; }
        s.chunks.push({ f, n: k }); s.n = k / 4; addRec(owner, s, 0, s.n);
      };
      const putGrad = (h, job, owner) => {
        const g = job.g, c = doc.edit && doc.isDimmed(h) ? doc.colorOf(h) : null, st = c ? [[0, c], [1, c]] : g.stops, key = 'g' + JSON.stringify(st), a = 1 - doc.trOf(h) / 100;
        const src = { key, a, a0: 1, x0: { type: 'line', layer: h.layer, tr: h.tr }, rad: g.kind === 'rad', op: a >= 1, st, make: gradMake(st) };
        if (src.rad) { const r = Math.max(g.r, 1e-9); putTex(owner, job.tri, (x, y) => [(x - g.c.x) / r, (y - g.c.y) / r], src); return; }
        const dx = g.p1.x - g.p0.x, dy = g.p1.y - g.p0.y, L = dx * dx + dy * dy || 1; putTex(owner, job.tri, (x, y) => [((x - g.p0.x) * dx + (y - g.p0.y) * dy) / L, 0.5], src);
      };
      const I = CAD.Image;
      const prepImg = (x) => { this.sawImg = true; if (x.pg != null) return null; // PDF: Canvas2D vẽ theo độ phóng đang xem
        const r = I.get(x, doc), on = r.st === 'ok' && (x.fl == null || !!(x.fl & 1)); return !this.img || (on && (r.w > IMG_MAX || r.h > IMG_MAX || typeof document === 'undefined')) ? null : { r, on }; };
      const imgId = (o) => { const m = GLLayer.ids || (GLLayer.ids = new WeakMap()); if (!m.has(o)) m.set(o, (GLLayer.idn = (GLLayer.idn || 0) + 1)); return m.get(o); };
      const putImg = (x, j, owner) => {
        const { r, on } = j;
        if (on) {
          const bi = r.bi ? paint(x) : null; if (bi && I.solidBg(x, r) && !doc.trOf(x)) { let T = fillTris(I.polys(x)); if (CP) T = CAD.XClip.clipTris(CP, T, 2); if (T.length) { const z0 = Z, s = kindStyle('f', 'bg', null), st = s.n; Z = z0 - BGZ; vtxs(s, T, 0); mark(s, st, owner); Z = z0; } } // ảnh hai màu: nền che hình bên dưới
          const f = bi ? '' : I.filterOf(x), po = (v) => Math.min(IMG_MAX, Math.pow(2, Math.ceil(Math.log2(Math.max(1, v))))), a0 = bi ? 1 : 1 - Math.min(100, x.fd > 0 ? x.fd : 0) / 100, a = a0 * (1 - doc.trOf(x) / 100), D = x.u.x * x.v.y - x.u.y * x.v.x;
          const src = { key: 'i' + imgId(r.img) + '|' + f + (bi || ''), a, a0, x0: { type: 'line', layer: x.layer, tr: x.tr }, rad: false, op: !bi && a >= 1 && /jpe?g|bmp/.test(r.mime || ''), make: () => { const cv = document.createElement('canvas'); cv.width = po(r.w); cv.height = po(r.h); const c = cv.getContext('2d'); if (f) c.filter = f; c.imageSmoothingQuality = 'high'; c.drawImage(r.img, 0, 0, cv.width, cv.height); if (bi) I.dye(c, bi); return cv; } };
          putTex(owner, fillTris(I.polys(x)), (X, Y) => { const qx = X - x.p.x, qy = Y - x.p.y; return [(qx * x.v.y - qy * x.v.x) / D / x.px.x, 1 - (x.u.x * qy - x.u.y * qx) / D / x.px.y]; }, src);
        }
        if (!on || I.frameOf(doc) !== 0) { const o = I.outline(x), P = []; for (const q of [...o, o[0]]) P.push(q.x, q.y); push(styleOf(x), [P], owner); }
        if (!on && r.st !== 'wait') { const D = I.dims(x), s = I.nameOf(x.path), h = Math.min(D.h * 0.2, D.w / Math.max(4, s.length * 0.9)); if (h > 0) pushText({ type: 'text', layer: x.layer, p: I.at(x, x.px.x / 2, x.px.y / 2), h, rot: D.rot, text: s, ha: 1, va: 2 }, owner, paint(x)); }
      };
      /** Đối tượng che (WIPEOUT, MTEXT có nền, ảnh): chuẩn bị; null: GPU không vẽ được */
      const prepCover = (x) => {
        if (!FILL) return null; if (x.type === 'image') { const j = prepImg(x); return j && { img: j }; } if (x.wipe) return { pls: H.polys(x), col: 'bg' };
        if (richOf(x, true) === null || !AT || !AT.of(x, doc).glyphsOk(x.text)) return null; const M = CAD.MText.mask(x, doc); if (!M) return { txt: true, pls: [] };
        let col = M.col == null ? 'bg' : CAD.MText.paint(x, M.col, doc.paintOf(x), doc); if (M.al < 1 && col !== 'bg') col = col.slice(0, 7) + Math.round((glassC(col) ? parseInt(col.slice(7), 16) : 255) * M.al).toString(16).padStart(2, '0');
        return { txt: true, pls: M.polys, col };
      };
      const putCover = (x, j, owner) => { // 'bg': màu nền bản vẽ / giấy trắng, lấy lúc vẽ
        if (j.img) { putImg(x, j.img, owner); return; }
        let T = j.pls.length ? fillTris(j.pls) : []; if (CP) T = CAD.XClip.clipTris(CP, T, 2); if (T.length) { const s = kindStyle('f', j.col, null), st = s.n; vtxs(s, T, 0); mark(s, st, owner); }
        if (j.txt) pushText(x, owner, undefined, true); else if (doc.wipeFrame !== 0) push(styleOf(x), x.loops.map(ringOf), owner);
      };
      /** Hình tô sáng của đối tượng có vùng tô: viền nét đứt, mặt cắt thêm lớp mờ 18 % như Canvas2D */
      const putMark = (x, owner) => {
        let P = null; if (x.type === 'solid') P = [E.solidPts(x)]; else if (x.type === 'image') P = [I.outline(x)]; else if (x.type === 'hatch') P = H.polys(x);
        if (P) { push(styleSlow({ color: pen.color }), P.filter((p) => p.length).map(ringOf), owner); if (x.type === 'hatch' && !x.wipe && FILL) { let T = fillTris(P); if (CP) T = CAD.XClip.clipTris(CP, T, 2); const s = kindStyle('f', pen.color.slice(0, 7) + '2e', null), st = s.n; vtxs(s, T, 0); mark(s, st, owner); } return; }
        push(styleSlow({ color: pen.color }), [...tess(x, tol), ...E.PW.outline(x).map(([a, b]) => [a.x, a.y, b.x, b.y])], owner);
      };
      const markable = (x) => x.type === 'solid' || x.type === 'image' || x.type === 'hatch' || isWide(x);
      // SOLID, điểm, khung nhìn, khung tên
      const putTris = (x, T, owner) => { if (CP) T = CAD.XClip.clipTris(CP, T, 2); if (T.length) { const s = kindStyle('f', paint(x), x), st = s.n; vtxs(s, T, 0); mark(s, st, owner); } };
      const solidTris = (x) => {
        const p = E.solidPts(x), T = [], tri = (a, b, c) => T.push(a.x, a.y, b.x, b.y, c.x, c.y);
        if (p.length === 4) { // hình lõm: chia từ đỉnh lõm; hai cạnh cắt nhau (hình nơ): hai tam giác, như Canvas2D
          const c = p.map((q, i) => { const r = p[(i + 1) % 4], o = p[(i + 3) % 4]; return Math.sign((q.x - o.x) * (r.y - q.y) - (q.y - o.y) * (r.x - q.x)); }), a = c.filter((v) => v > 0).length, b = c.filter((v) => v < 0).length;
          if (a && b) {
            if (a !== b) { const r = c.indexOf(a < b ? 1 : -1); tri(p[r], p[(r + 1) % 4], p[(r + 2) % 4]); tri(p[r], p[(r + 2) % 4], p[(r + 3) % 4]); return T; }
            for (const [i, j, k, l] of [[0, 1, 2, 3], [1, 2, 3, 0]]) { const A = p[i], B = p[j], C = p[k], D = p[l], d = (B.x - A.x) * (D.y - C.y) - (B.y - A.y) * (D.x - C.x), t = ((C.x - A.x) * (D.y - C.y) - (C.y - A.y) * (D.x - C.x)) / d; if (t > 0 && t < 1) { const X = { x: A.x + (B.x - A.x) * t, y: A.y + (B.y - A.y) * t }; tri(X, B, C); tri(X, D, A); return T; } }
          }
        }
        for (let i = 2; i < p.length; i++) tri(p[0], p[i - 1], p[i]); return T;
      };
      const ringOf = (P) => { const o = []; for (const q of [...P, P[0]]) o.push(q.x, q.y); return o; };
      const MISC = { solid: 1, point: 1, vport: 1, tblock: 1 };
      const prepMisc = (x) => { if (x.type === 'solid') return FILL ? 1 : null; if (x.type === 'point') return this.cross ? 1 : null; if (x.type === 'vport') return 1; if (!FILL || !AT) return null; const g = CAD.Layout.tblockGeom(x, doc); return g.texts.every((t) => !t.s || AT.of({ style: t.style }, doc).glyphsOk(t.s)) ? g : null; };
      const putMisc = (x, g, owner) => {
        if (x.type === 'solid') { if (NF) push(styleOf(Object.assign(thinOf(x), { lt: 'CONTINUOUS' })), [ringOf(E.solidPts(x))], owner); else putTris(x, solidTris(x), owner); return; }
        if (x.type === 'point') { if (CP && !x.clipP.every((R) => CAD.XClip.keepsAll([R], x.p))) return; const s = kindStyle('pt', paint(x), x), st = s.n; for (let k = 0; k < 4; k++) vtx0(s, x.p.x, x.p.y, k); mark(s, st, owner); return; }
        if (x.type === 'vport') { push(styleOf(x), [ringOf(CAD.Layout.vportOutline(x))], owner); return; }
        const T = []; for (const l of g.lines) /* bề dày theo mm giấy */ { const [a, b] = l, w = (l.thick ? 0.5 : 0.18) / 2, L = G.dist(a, b); if (!(L > 0)) continue; const nx = -(b.y - a.y) / L * w, ny = (b.x - a.x) / L * w; T.push(a.x + nx, a.y + ny, a.x - nx, a.y - ny, b.x - nx, b.y - ny, a.x + nx, a.y + ny, b.x - nx, b.y - ny, b.x + nx, b.y + ny); }
        push(flatS(x, paint(x)), g.lines.map(([a, b]) => [a.x, a.y, b.x, b.y]), owner); if (!MK) putTris(x, T, owner); const col = paint(x); for (const t of g.texts) pushText({ p: t.p, rot: t.rot, text: t.s, h: t.h, ha: t.ha, va: t.va, wf: t.wf, style: t.style }, owner, col, false, x);
      };
      // Kích thước / dung sai hình học: đường, cung, mũi tên (tam giác / chấm), chữ
      const prepDim = (x) => {
        if (!AT || !FILL) return null;
        const g = x.type === 'fcf' ? CAD.Tol.fcfGeom(x) : E.dimGeom(x, E.dimSt(doc, x));
        for (const q of g.texts) if (q.s && !AT.of({ style: q.style }, doc).glyphsOk(q.s)) return null;
        return g;
      };
      const putDim = (x, g0, owner) => { for (const g of E.dimGroups(x, g0, doc, paint(x))) putDim1(x, g, owner, pen ? pen.color : g.color); };
      const putDim1 = (x, g, owner, color) => {
        const s = flatS(x, color, { lwx: 1 });
        const polys = g.lines.map((l) => [l[0].x, l[0].y, l[1].x, l[1].y]);
        for (const a of g.arcs) { const P = []; arcPts(P, a.c, a.r, a.a1, G.sweep(a.a1, a.a2), tol); polys.push(P); }
        push(s, polys, owner);
        if (NF) push(s, g.arrows.map((a) => { const P = []; if (a.dot) arcPts(P, a.c, a.r, 0, 2 * Math.PI, tol); else for (let i = 0; i < 4; i++) P.push(a.pts[i % 3].x, a.pts[i % 3].y); return P; }), owner);
        else if (g.arrows.length) {
          const f = kindStyle('a', color, x), st = f.n; // mũi tên
          const T = CP ? [] : null; const vtx = T ? (_s, x, y) => T.push(x, y) : vtx0;
          for (const a of g.arrows) {
            if (a.dot) for (let i = 0; i < 16; i++) { vtx(f, a.c.x, a.c.y, 0); vtx(f, a.c.x + a.r * DOTC[i], a.c.y + a.r * DOTS[i], 0); vtx(f, a.c.x + a.r * DOTC[i + 1], a.c.y + a.r * DOTS[i + 1], 0); }
            else for (let i = 0; i < 3; i++) vtx(f, a.pts[i].x, a.pts[i].y, 0);
          }
          if (T) for (let i = 0, V = CAD.XClip.clipTris(CP, T, 2); i < V.length; i += 2) vtx0(f, V[i], V[i + 1], 0);
          mark(f, st, owner);
        }
        if (g.fill && FILL && !NF && !pen) { const k = E.dimFillCol(g.fill); let T = fillTris([g.fill.pts]); if (CP) T = CAD.XClip.clipTris(CP, T, 2); if (T.length) { const s = kindStyle('f', k == null ? 'bg' : k === 'BYBLOCK' ? paint(x) : doc.paintOf({ type: 'dim', layer: x.layer, color: k, tr: x.tr, id: x.id }), null), st = s.n; vtxs(s, T, 0); mark(s, st, owner); } } // nền chữ (DIMTFILL)
        for (const q of g.texts) pushText({ p: q.p, rot: q.rot, text: q.s, h: q.h, ha: q.ha, va: q.va, wf: q.wf, style: q.style }, owner, color, false, x);
      };
      const DIMS = { dim: 1, fcf: 1 };
      // Đa tuyến có bề rộng: phần tô (tam giác) + tim nét mảnh. Dạng đường đứt: chiều dài nét phụ thuộc mức thu phóng → Canvas2D vẽ
      const isWide = (x) => x.type === 'pline' && E.PW.has(x);
      const wideOk = (x) => { if (NF) return true; if (!FILL) return false; const L = CAD.LINETYPES[doc.ltOf(x)]; return !(L && L.pat.length) || (L.pat.length <= MAXPAT && !!this.dashW); };
      const dashed = (x) => { const L = CAD.LINETYPES[doc.ltOf(x)]; return !!(L && L.pat.length); };
      /** Phần tô của đa tuyến rộng nét đứt: mỗi cạnh một dải, đỉnh mang quãng đường dọc tim và chiều dài cạnh */
      const putDashW = (x, owner) => {
        const c = doc.paintOf(x), lt = doc.ltOf(x), lts = x.lts || 1, x0 = descOf(x), key = 'w|' + c + '|' + lt + '|' + lts + '|' + (byLay(x0) & 11) + src0(x0) + LK; let s = styles.get(key); if (!s) { s = { key, kind: 'w', color: c, lt, lts, lw: 0, chunks: [], n: 0, stride: 5, ly: LY, x0, run: glassC(c) }; styles.set(key, s); }
        const st = s.n; let at = 0; for (const q of E.plineSegs(x)) {
          const [w0, w1] = E.PW.of(x.pts[q.i]), len = q.k === 'L' ? G.dist(q.a, q.b) : q.r * G.sweep(q.a1, q.a2), l = x.ltgen ? -1 : len, o = x.ltgen ? at : 0; at += len; if (!(w0 > 0 || w1 > 0)) continue;
          const row = (t) => { const h = (w0 + (w1 - w0) * t) / 2; if (q.k === 'L') { const nx = -(q.b.y - q.a.y) / len * h, ny = (q.b.x - q.a.x) / len * h, X = q.a.x + (q.b.x - q.a.x) * t, Y = q.a.y + (q.b.y - q.a.y) * t; return [X + nx, Y + ny, X - nx, Y - ny, o + len * t]; } const sw = G.sweep(q.a1, q.a2) * (q.b > 0 ? 1 : -1), a = (q.b > 0 ? q.a1 : q.a2) + sw * t, r0 = Math.max(0, q.r - h), r1 = q.r + h; return [q.c.x + r0 * Math.cos(a), q.c.y + r0 * Math.sin(a), q.c.x + r1 * Math.cos(a), q.c.y + r1 * Math.sin(a), o + len * t]; };
          const n = q.k === 'L' ? 1 : nArc(q.r + Math.max(w0, w1) / 2, G.sweep(q.a1, q.a2), tol); let p = row(0); for (let k = 1; k <= n; k++) { const r = row(k / n); for (const [f, i] of [[p, 0], [p, 2], [r, 2], [p, 0], [r, 2], [r, 0]]) vtx5(s, f[i], f[i + 1], f[4], l); p = r; }
        }
        mark(s, st, owner);
      };
      const wideTris = (x) => { const T = []; for (const P of E.PW.polys(x)) for (let i = 2; i < P.length; i++) T.push(P[0].x, P[0].y, P[i - 1].x, P[i - 1].y, P[i].x, P[i].y); return T; };
      const thinOf = (x) => ({ type: 'line', layer: x.layer, color: doc.edit && doc.isDimmed(x) ? doc.colorOf(x) : x.color, tr: x.tr, lt: x.lt, lts: x.lts, lw: 0, pst: x.pst });
      const putLine = (x, owner) => {
        if (x.type === 'line' && !CP) { pushLine(styleOf(x), x.p1, x.p2, owner); return; }
        if (!isWide(x)) {
          if (x.type === 'pline' && !CP && !x.ltgen) { // đa tuyến toàn cạnh thẳng: ghi thẳng từng cạnh (như tess)
            const Q = x.pts, n = Q.length, m = x.closed ? n : n - 1; let i = 0; while (i < m && !(Math.abs(Q[i].b) > 1e-9)) i++;
            if (i === m) { const s = styleOf(x); let any = false; for (i = 0; i < m; i++) { const a = Q[i], b = Q[i + 1 === n ? 0 : i + 1]; if (!G.eq(a, b, 1e-12)) { pushLine(s, a, b, owner); any = true; } } if (any) return; }
          }
          const V = CP ? null : vertsRS(x, ox, oy, Z, tol); if (V) { pushRaw(styleOf(x), V, vertsRS.at, vertsRS.n, owner); return; }
          push(styleOf(x), tess(x, tol), owner); return;
        }
        if (NF) { push(styleOf(Object.assign(thinOf(x), { lt: 'CONTINUOUS' })), E.PW.outline(x).map(([a, b]) => [a.x, a.y, b.x, b.y]), owner); return; }
        push(styleOf(thinOf(x)), tess(x, tol), owner); if (!pen && dashed(x)) { putDashW(x, owner); return; } let T = wideTris(x); if (CP) T = CAD.XClip.clipTris(CP, T, 2);
        if (T.length) { const s = kindStyle('f', paint(x), x), st = s.n; vtxs(s, T, 0); mark(s, st, owner); }
      };
      /** Bậc thứ tự của dãy đối tượng vẽ lần lượt (con của khối, mẩu của đường dẫn): vùng tô chồng lên những gì đứng trước → lên một bậc.
       *  Cùng bậc: vùng tô dưới nét, nét dưới chữ */
      const area = (x) => x.type === 'hatch' || (x.type === 'solid' && !NF) || covers(x) || (!NF && isWide(x)) || E.dimFilled(doc, x);
      /** Khung bao các điểm điều khiển của spline: chứa trọn đường cong, khỏi lấy mẫu */
      const ctrlBox = (x) => { const b = G.bboxEmpty(); for (const q of x.ctrl) { if (q.x < b.minx) b.minx = q.x; if (q.x > b.maxx) b.maxx = q.x; if (q.y < b.miny) b.miny = q.y; if (q.y > b.maxy) b.maxy = q.y; } return b; };
      const area2 = (x) => area(x) || DIMS[x.type] === 1 || x.type === 'tblock'; // trong bản dựng chung: kích thước ở bản chèn lật tách thành mảnh tô, cần bậc riêng
      const levelsOf = (xs, boxed) => SL.drain(levelsG(xs, boxed));
      const levelsG = function* (xs, boxed, nest) { // nest: khối con để nguyên → bản dựng của nó (chiếm lvn bậc liền nhau, khung bao chung)
        const isArea = nest ? (x) => { const N = nest.get(x); return N ? N.lvn > 1 || N.area : area2(x); } : area;
        if (!xs.some(isArea)) return { lv: null, n: 1 }; const lv = new Uint32Array(xs.length); let k = 0, B = [], up = 0; // B: khung bao các đối tượng cùng bậc, chỉ tính tới up (khi có vùng tô cần so)
        const boxOf = (x) => (!boxed ? null : nest && nest.has(x) ? nest.get(x).bb || nestBox(x, nest.get(x)) : x.type === 'spline' && !x.clipP ? ctrlBox(x) : CAD.Blocks.childBox(x, doc));
        for (let i = 0; i < xs.length; i++) {
          if (SL.due()) yield; const x = xs[i];
          if (i && isArea(x)) {
            // chạm nhau hoặc quá 1000 đối tượng thì lên bậc và xoá B: đủ biết là dừng, đối tượng đứng ngay trước dễ chạm nhất nên so từ đó lùi lại
            const b = B.length + i - up > 1000 ? null : boxOf(x), hit = (q) => !(q.maxx < b.minx || q.minx > b.maxx || q.maxy < b.miny || q.miny > b.maxy);
            let on = !b || B.some(hit); for (let j = i - 1, B1 = B; !on && j >= up; j--) { if (SL.due()) yield; const q = boxOf(xs[j]); B1.push(q); on = hit(q); }
            up = i; if (on) { k++; B = []; }
          }
          lv[i] = k; const N = nest && nest.get(x); if (N && N.lvn > 1) { k += N.lvn - 1; B = []; up = i; } // những gì đứng trước đều thấp hơn bậc cuối của khối con
        }
        return { lv, n: k + 1 };
      };
      const partsOf = (e) => (CAD.Leader.split(e) ? CAD.Leader.parts(e, doc) : null);
      const kidsOf = (e) => CAD.Leader.flat(CAD.Blocks.expand(e, doc), doc), kidsG = function* (e, keep) { return CAD.Leader.flat(yield* CAD.Blocks.expandS(e, doc, keep), doc); };
      /** Số bậc thứ tự đối tượng cần (biết trước khi ghi đỉnh) */
      const levels = (e) => { const P = partsOf(e); if (P) return levelsOf(P, false).n; if (e.type !== 'insert' || !visible(e)) return 1; const B = doc.edit && doc.isDimmed(e) ? null : instOf(e); return B ? Math.max(B.lvn, levelsAlt(e, B)) : levelsOf(kidsOf(e), true).n; };
      const levelsAlt = (e, B) => (instOk(e, B) && looseOk(e, B) ? 1 : levelsOf(kidsOf(e), true).n);
      /* Khối chèn nhiều lần: chia nét định nghĩa khối MỘT lần (toạ độ khối, theo mức chi tiết), mỗi bản chèn chỉ biến đổi đỉnh
         (xoay + co giãn đều + dời — phép đồng dạng giữ đúng quãng đường nét đứt, chữ, mật độ mẫu mặt cắt). Lớp "0" / BYBLOCK
         giải theo bản chèn như CAD.Blocks.expand. Bản chèn lật, co giãn không đều, thuộc tính, khối động, mảng: đường cũ. */
      const BC = this.blockCache(doc, AT);
      const instOf = (e) => { const B = instHit(e); return B === undefined ? SL.drain(instNew()) : B; };
      let need = null; const instNew = function* () { const [name, lv, key] = need, B = yield* bakeBlock(name, Math.pow(2, lv)); BC.set(key, B); return B; }; // dựng định nghĩa vừa hỏi ở instHit (chia lát được)
      /** Tham chiếu dùng được bản dựng chung của định nghĩa khối: phép đồng dạng (có thể lật), không thuộc tính, tham số, vùng cắt, mảng */
      const plainIns = (e) => {
        const sx = e.sx == null ? 1 : e.sx, sy = e.sy == null ? 1 : e.sy;
        const as = Math.abs(sx); if (!(as > 0) || Math.abs(as - Math.abs(sy)) > 1e-9 * as || e.dyn || e.clip || e.xatts || e.attPos || e.attFit || (e.atts && Object.keys(e.atts).length) || (e.cols > 1) || (e.rows > 1) || (e.o3 && CAD.Blocks.lifted(e, doc))) return false;
        const blk = doc.blocks && doc.blocks[String(e.name).toUpperCase()]; /* khối lưu theo tên HOA, như CAD.Blocks */ return !!blk && !CAD.Blocks.isDyn(blk);
      };
      /** null: không dùng bản chung được; undefined: định nghĩa chưa dựng (gọi instNew) */
      const instHit = (e) => {
        if (!CAD.GL.INST || MK) return null;
        if (!plainIns(e)) return null; const as = Math.abs(e.sx == null ? 1 : e.sx);
        const lv = Math.floor(Math.log2(tol / as)); // mức chi tiết trong toạ độ khối (lũy thừa 2, mịn hơn hoặc bằng yêu cầu)
        const key = e.name + '|' + lv + '|' + (doc.blockVer || 0) + '|' + CAD.Blocks.attMode(doc) + NFK;
        const B = BC.get(key); if (B === undefined) need = [e.name, lv, key];
        return B; // lật gương: chữ soi gương theo khối như AutoCAD
      };
      const descKey = (x) => x.layer + '\x01' + x.color + '\x01' + x.tr + '\x01' + x.lt + '\x01' + (x.lts || 1) + '\x01' + x.lw + (x.pst ? '\x03' + x.pst : '');
      // phần không phụ thuộc mức chi tiết (đoạn thẳng, đa tuyến không cung, chữ, mặt cắt) tính MỘT lần cho mỗi định nghĩa;
      // đường cong chia nét lại theo từng mức. null: khối có đối tượng GPU không vẽ được → đường cũ
      const segsOf = (a, P) => { let d = P.length === 4 ? -Math.hypot(P[2] - P[0], P[3] - P[1]) : 0; for (let i = 0; i + 3 < P.length; i += 2) { const L = Math.hypot(P[i + 2] - P[i], P[i + 3] - P[i + 1]); a.room(6); const f = a.f; let k = a.n; f[k++] = P[i]; f[k++] = P[i + 1]; f[k++] = d; f[k++] = P[i + 2]; f[k++] = P[i + 3]; f[k++] = d + L; a.n = k; d += L; } }; // đoạn thẳng đơn: −L…0 (xem VSW)
      const straight = (x) => x.type === 'line' || (x.type === 'pline' && !(x.pts || []).some((q, i) => q.b && (i < x.pts.length - 1 || x.closed)));
      /* Khối con trong định nghĩa: ghép thẳng từ đỉnh đã dựng của nó (nhân ma trận), không bung lại từng nét ở mỗi khối cha.
         (vòng lặp ngắn trên mảng có sẵn trong JS, như XF: chép qua lại WASM tốn hơn) */
      const insM = (e) => { const sx = e.sx == null ? 1 : e.sx, sy = e.sy == null ? 1 : e.sy, r = e.rot || 0, co = Math.cos(r), si = Math.sin(r), h = e.sh || 0; return [sx * co, sx * si, sy * (h * co - si), sy * (h * si + co), e.p.x, e.p.y]; };
      const xfm = (a, src, n, st, m, s) => { // chép n số (st số một đỉnh) vào cuối a: x, y nhân ma trận; st = 3: số thứ ba (quãng đường) nhân tỉ lệ s; st = 4: toạ độ ô chữ giữ nguyên
        a.room(n); const f = a.f, [m0, m1, m2, m3, tx, ty] = m; let k = a.n;
        for (let i = 0; i < n; i += st) { const x = src[i], y = src[i + 1]; f[k++] = m0 * x + m2 * y + tx; f[k++] = m1 * x + m3 * y + ty; if (st === 3) f[k++] = src[i + 2] * s; else if (st === 4) { f[k++] = src[i + 2]; f[k++] = src[i + 3]; } }
        a.n = k;
      };
      const xfmOf = (src, m) => { const a = new Buf(new Float64Array(src.length)); a.n = 0; xfm(a, src, src.length, 2, m, 1); return a.f; };
      const boxOfBase = (S) => {
        if (S.box) return S.box; const b = G.bboxEmpty(), add = (f, n, st) => { for (let i = 0; i < n; i += st) { const x = f[i], y = f[i + 1]; if (x < b.minx) b.minx = x; if (x > b.maxx) b.maxx = x; if (y < b.miny) b.miny = y; if (y > b.maxy) b.maxy = y; } };
        for (const g of S.lines.values()) add(g.a.f, g.a.n, 3); for (const g of S.texts) add(g.f, g.f.length, 4); for (const g of [...S.hatches, ...S.wides]) add(g.tri, g.tri.length, 2);
        for (const [x] of S.curves) { const q = x.type === 'spline' ? ctrlBox(x) : E.bbox(x, doc); add([q.minx, q.miny, q.maxx, q.maxy], 4, 2); } for (const l of S.loose) if (G.bboxValid(l.bb)) add([l.bb.minx, l.bb.miny, l.bb.maxx, l.bb.maxy], 4, 2); return (S.box = b);
      };
      const nestBox = (e, S) => mapBox(boxOfBase(S), insM(e)), mapBox = (q, m) => { const b = G.bboxEmpty(); if (!G.bboxValid(q)) return b; for (const x of [q.minx, q.maxx]) for (const y of [q.miny, q.maxy]) G.bboxAdd(b, { x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] }); return b; };
      const baseKey = (name) => 'b|' + name + '|' + (doc.blockVer || 0) + '|' + CAD.Blocks.attMode(doc) + NFK, making = new Set(); // making: định nghĩa đang dựng dở (khối tự chứa chính nó)
      /* Đối tượng lẻ (loose): kích thước, gradient, vùng che, ảnh… và khối con có đường cắt XCLIP không dùng chung đỉnh được. Bản dựng chung giữ
         chúng { x, via, lv, n: số bậc, a: có vùng tô, bb, c: số đối tượng }; mỗi bản chèn chỉ bung và dựng lại riêng chúng. x ở toạ độ khối trực tiếp chứa nó,
         via: các khối con phải đi qua từ ngoài vào (đặt theo tham chiếu tổng như lúc bung hết: kích thước trong khối lật hai lần vẫn là kích thước). */
      const cutIns = (x) => !!x.clip && !x.ole && CAD.XClip.active(x.clip);
      const cutOf = function* (x) { const ks = yield* kidsG(Object.assign({}, x)), V = yield* levelsG(ks, true); let bb = G.bboxEmpty(); for (const y of ks) { if (SL.due()) yield; const b = CAD.Blocks.childBox(y, doc); if (G.bboxValid(b)) bb = G.bboxUnion(bb, b); } return { cut: true, lvn: V.n, lvs: V.lv, area: ks.some(area2), bb, cnt: ks.length }; };
      const LC = this._lc || (this._lc = new WeakMap());
      const looseG = function* (e, B) { // đối tượng lẻ của bản chèn e, toạ độ thế giới: [[x, bậc]…]; null: phải bung cả khối
        const sig = [e.p.x, e.p.y, e.sx, e.sy, e.sh, e.rot, e.layer, e.color, e.tr, e.lt, e.lw, doc.xclipFrame].join('|'), c = LC.get(e); if (c && c.L === B.loose && c.sig === sig) return c.out;
        const at = new Map(), all = () => true, out = []; let bad = false; for (const l of B.loose) {
          let I = e; if (l.via) { I = at.get(l.via); if (!I) { I = e; for (const v of l.via) I = (yield* CAD.Blocks.expandL(I, doc, [v], all))[0]; at.set(l.via, I); } }
          const ks = CAD.Leader.flat(yield* CAD.Blocks.expandL(I, doc, [l.x]), doc); let V = l.lvs; // bậc tính ở toạ độ khối đúng với mọi góc xoay (khung bao lúc xoay chạm nhau nhiều hơn)
          if (l.x.type === 'insert' && ks.length !== l.c) { const q = yield* levelsG(ks, true); if (q.n > l.n) { bad = true; break; } V = q.lv; } // lật: kích thước tách thành nét; thiếu bậc thì bung cả khối
          ks.forEach((x, i) => out.push([x, l.lv + (V ? V[i] : 0)]));
        }
        const r = bad ? null : out; LC.set(e, { L: B.loose, sig, out: r }); return r;
      };
      /** Chuẩn bị đối tượng lẻ (chưa ghi đỉnh); null: phải bung cả khối. left: phần Canvas2D vẽ (chỉ ở khối lớn, như slowIns) */
      const prepLoose = function* (B, K) {
        if (!K) return null;
        const h0 = self.hsegs, jobs = [], left = []; for (const [x, lv] of K) { if (SL.due()) yield; if (!visible(x)) continue; const j = prep(x); if (j) jobs.push([x, j, lv]); else left.push(x); }
        if (left.length && (B.cnt < PART_MIN || !jobs.length)) { self.hsegs = h0; return null; } return { jobs, left };
      };
      const looseOk = (e, B) => { if (!B.loose.length) return true; const h0 = self.hsegs, P = SL.drain(prepLoose(B, SL.drain(looseG(e, B)))); self.hsegs = h0; return !!P; };
      const baseOf = function* (name) { // lines, texts...: nhóm theo thuộc tính và bậc thứ tự lv
        const key = baseKey(name);
        let S = BC.get(key); if (S !== undefined) return S;
        const id = { type: 'insert', name, p: { x: 0, y: 0 }, sx: 1, sy: 1, rot: 0, layer: '0', color: 'BYBLOCK', tr: 'BYBLOCK', lt: 'BYBLOCK', lw: -2, pst: 'BYBLOCK' };
        const nest = new Map(), cuts = [], okNest = (x) => !x.ole && !making.has(baseKey(x.name)) && plainIns(x); making.add(key);
        for (const x of doc.blocks[String(name).toUpperCase()].ents) if (x.type === 'insert' && okNest(x) && (yield* baseOf(x.name)) === null && BC.has(baseKey(x.name) + '|bad')) { making.delete(key); BC.set(key + '|bad', 1); BC.set(key, null); return null; } // khối con có đối tượng GPU không vẽ được: khối cha cũng vậy
        const xs = yield* kidsG(id, (x) => { if (cutIns(x)) { cuts.push(x); return true; } const N = okNest(x) && BC.get(baseKey(x.name)); if (!N) return false; nest.set(x, N); return true; });
        for (const x of cuts) nest.set(x, yield* cutOf(x));
        const LV = yield* levelsG(xs, true, nest); making.delete(key); let lv = 0; S = null;
        if (xs.length) {
          const lines = new Map(), texts = new Map(), hatches = [], curves = [], wides = [], loose = []; let hs = 0, bad = false, cnt = 0;
          const lone = (x) => loose.push({ x, lv, n: 1, a: area2(x), bb: CAD.Blocks.childBox(x, doc), c: 1 });
          let gm = null, gx = null, gl = 0, ga = null; // con liền nhau thường cùng thuộc tính: khỏi ghép khoá
          const grp = (m, x) => { if (m === gm && lv === gl && x.layer === gx.layer && x.color === gx.color && x.tr === gx.tr && x.lt === gx.lt && x.lw === gx.lw && x.pst === gx.pst && (x.lts || 1) === (gx.lts || 1)) return ga; gm = m; gl = lv; gx = x; return (ga = grp0(m, x)); };
          const grp0 = (m, x) => { const k = lv + '\x01' + descKey(x); let g = m.get(k); if (!g) { g = { lv, x: { type: 'line', layer: x.layer, color: x.color, tr: x.tr, lt: x.lt, lts: x.lts || 1, lw: x.lw, pst: x.pst }, a: new Buf() }; m.set(k, g); } return g.a; };
          for (let xi = 0; xi < xs.length; xi++) {
            if (SL.due()) yield; const x = xs[xi]; lv = LV.lv ? LV.lv[xi] : 0; cnt++; const xt = x.type;
            if (xt === 'insert') {
              const N = nest.get(x); cnt += N.cnt - 1; if (N.cut) { loose.push({ x, lv, n: N.lvn, lvs: N.lvs, a: N.area, bb: N.bb, c: N.cnt }); continue; } const m = insM(x), s0 = Math.abs(m[0] * m[3] - m[1] * m[2]) ** 0.5, l0 = lv;
              for (const g of N.lines.values()) { lv = l0 + g.lv; xfm(grp(lines, resolve(g.x, x, 'line')), g.a.f, g.a.n, 3, m, s0); }
              for (const g of N.texts) { lv = l0 + g.lv; xfm(grp(texts, resolve(g.x, x, 'text')), g.f, g.f.length, 4, m, 1); }
              for (const h of N.hatches) hatches.push({ lv: l0 + h.lv, x: resolve(h.x, x, 'hatch'), tri: xfmOf(h.tri, m), segs: h.segs ? xfmOf(h.segs, m) : null, sp: h.sp * s0 }); hs += N.hs;
              for (const g of N.wides) wides.push({ lv: l0 + g.lv, x: Object.assign(resolve(g.x, x, 'line'), { sld: g.x.sld }), tri: xfmOf(g.tri, m) });
              const mir = m[0] * m[3] - m[1] * m[2] < 0; for (const [c, l] of N.curves) { const y = Object.assign({}, c, resolve(c, x, c.type)); for (const z of mir ? CAD.Curves.image(y, m) : [E.transform(y, m)]) curves.push([z, l0 + l]); }
              const vs = new Map(); for (const l of N.loose) { let via = vs.get(l.via); if (!via) vs.set(l.via, via = l.via ? [x, ...l.via] : [x]); loose.push({ x: l.x, via, lv: l0 + l.lv, n: l.n, lvs: l.lvs, a: l.a, bb: mapBox(l.bb, m), c: l.c }); }
              continue;
            }
            if (x.clipP) { bad = true; break; } // mảnh XCLIP trong khối phóng lệch: đường cũ
            if (NF && xt === 'hatch' && !x.wipe) continue;
            if (covers(x)) { lone(x); continue; }
            if (NF && isWide(x)) { const a = grp(lines, Object.assign(thinOf(x), { lt: 'CONTINUOUS' })); for (const [p, q] of E.PW.outline(x)) segsOf(a, [p.x, p.y, q.x, q.y]); continue; }
            if (isWide(x)) { // bề rộng theo khối, dạng đường xét theo từng bản chèn (emitInst)
              if (!FILL) { bad = true; break; } if (x.lt !== 'BYBLOCK' && (x.layer !== '0' || x.lt !== 'BYLAYER') && (!wideOk(x) || dashed(x))) { lone(x); continue; } // chắc chắn nét đứt: cắt từng khối theo bản chèn
              wides.push({ lv, x: thinOf(x), tri: Float64Array.from(wideTris(x)) }); const y = Object.assign({}, x, { lw: 0 }); if (straight(x)) { const a = grp(lines, y); for (const P of tess(x, 1)) segsOf(a, P); } else curves.push([y, lv]);
            } else if (xt === 'solid' && FILL && !NF) wides.push({ lv, x: Object.assign(thinOf(x), { lt: 'CONTINUOUS', sld: 1 }), tri: Float64Array.from(solidTris(x)) });
            else if (SIMPLE[xt]) { if (straight(x)) { const a = grp(lines, x); for (const P of tess(x, 1)) segsOf(a, P); } else curves.push([x, lv]); }
            else if (TEXTY[xt]) {
              const RT = richOf(asText(x)); if (RT === null) { bad = true; break; }
              if (RT) { // từng đoạn theo màu riêng
                const of = (q) => (q.col == null || q.col === 'BYBLOCK' ? x : Object.assign({}, x, { color: q.col })); for (const l of RT.lines) segsOf(grp(lines, Object.assign({}, of(l), { lt: 'CONTINUOUS' })), [l.a.x, l.a.y, l.b.x, l.b.y]);
                for (const q of RT.texts) { const SQ = CAD.SHX && CAD.SHX.strokes(q, doc); if (SQ) { const a = grp(lines, Object.assign({}, of(q), { lt: 'CONTINUOUS' })); for (const P of SQ) segsOf(a, P); } else { const a = grp(texts, of(q)); textQuads(q, adv, glyph, kern, (ax, ay, bx, by, cx, cy, dx, dy, g) => a.quad(ax, ay, bx, by, cx, cy, dx, dy, g), AT.of(q, doc)); } }
                continue;
              }
              const tx = asText(x); const SX = CAD.SHX && tx.text && tx.h > 0 ? CAD.SHX.strokes(tx, doc) : null;
              if (SX) { const a = grp(lines, Object.assign({}, x, { lt: 'CONTINUOUS' })); for (const P of SX) segsOf(a, P); continue; } // phông nét SHX
              if (!AT) { bad = true; break; } if (!tx.text || !(tx.h > 0)) continue;
              const a = grp(texts, x);
              const ok = textQuads(tx, adv, glyph, kern, (ax, ay, bx, by, cx, cy, dx, dy, g) => a.quad(ax, ay, bx, by, cx, cy, dx, dy, g), AT.of(tx, doc));
              if (!ok) { bad = true; break; }
            } else if (xt === 'hatch') {
              const h0 = self.hsegs, j = prepHatch(x); if (!j || j.g) { self.hsegs = h0; lone(x); continue; }
              const ns = j.segs ? j.segs.length / 4 : 0; hs += ns; self.hsegs -= ns; // ngân sách tính theo từng bản chèn (emitInst)
              if (H.hasBg(x)) hatches.push({ lv: lv - BGZ, x: H.bgEnt(x), tri: f64(j.tri), segs: null, sp: 0 });
              hatches.push({ lv, x: { type: 'hatch', layer: x.layer, color: x.color, tr: x.tr, lt: x.lt, lts: 1, lw: x.lw, pst: x.pst }, tri: f64(j.tri), segs: j.segs ? f64(j.segs) : null, sp: j.sp });
            } else lone(x); // kích thước, dung sai, điểm…
          }
          if (bad) BC.set(key + '|bad', 1); else S = { lvn: LV.n, lines, texts: [...texts.values()].map((g) => ({ lv: g.lv, x: g.x, f: g.a.done() })), hatches, curves, wides, hs, loose, cnt, area: hatches.length > 0 || wides.length > 0 || loose.some((l) => l.a) };
        }
        BC.set(key, S); return S;
      };
      const bakeBlock = function* (name, ltol) {
        const S = yield* baseOf(name); if (!S) return null;
        const lines = new Map(); for (const [k, g] of S.lines) { const f = g.a.done(); g.a = new Buf(f); lines.set(k, { lv: g.lv, x: g.x, a: new Buf(f) }); } // (đường cong ghi thêm vào bản riêng: mảng đầy → chép ra trước khi ghi)
        for (const [x, lv] of S.curves) { if (SL.due()) yield; const k = lv + '\x01' + descKey(x); let g = lines.get(k); if (!g) { g = { lv, x: { type: 'line', layer: x.layer, color: x.color, tr: x.tr, lt: x.lt, lts: x.lts || 1, lw: x.lw, pst: x.pst }, a: new Buf() }; lines.set(k, g); } for (const P of tess(x, ltol)) segsOf(g.a, P); }
        return { lvn: S.lvn, lines: [...lines.values()].map((g) => ({ lv: g.lv, x: g.x, f: g.a.done() })), texts: S.texts, hatches: S.hatches, wides: S.wides, hs: S.hs, loose: S.loose, cnt: S.cnt };
      };
      // giải thuộc tính con theo bản chèn (lớp 0 → lớp bản chèn, BYBLOCK → của bản chèn)
      const resolve = (x, e, type) => ({ type, layer: x.layer === '0' ? e.layer : x.layer, color: x.color === 'BYBLOCK' ? e.color : x.color, tr: x.tr === 'BYBLOCK' ? e.tr : x.tr, lt: x.lt === 'BYBLOCK' ? e.lt : x.lt, lts: x.lts, lw: x.lw === -2 ? e.lw : x.lw, pst: x.pst === 'BYBLOCK' ? e.pst : x.pst });
      const XF = XF_JS; // (vòng lặp ngắn trên dữ liệu đã có sẵn trong JS: chép sang WASM rồi chép về còn chậm hơn)
      const widesOf = (e, B) => B.wides.map((g) => ({ lv: g.lv, x: Object.assign(resolve(g.x, e, 'line'), { sld: g.x.sld }), tri: g.tri }));
      const instOk = (e, B) => !(B.hs && self.hsegs + B.hs > HSEG_MAX) && !(B.wides.length && !pen && widesOf(e, B).some((g) => visible(g.x) && !g.x.sld && (!wideOk(g.x) || dashed(g.x))));
      const emitInst = (e, B) => {
        if (!instOk(e, B)) return false; const wds = widesOf(e, B); begin(e, B.lvn);
        const sx = e.sx == null ? 1 : e.sx, sy = e.sy == null ? 1 : e.sy, r = e.rot || 0, co = Math.cos(r), si = Math.sin(r);
        const sh = e.sh || 0, m0 = sx * co, m1 = sx * si, m2 = sy * (sh * co - si), m3 = sy * (sh * si + co), s0 = Math.abs(sx); const tx = e.p.x - ox, ty = e.p.y - oy; // xoay·co giãn (có thể lật)
        const put = (s, src, stride, kind, sp) => { // ghi đỉnh đã biến đổi vào cuối lô s
          const nv = src.length / stride; const need = nv * (kind === 2 ? 4 : stride + 1);
          let A = s.cur; if (!A || A.n + need > A.f.length) { A = { f: new Float32Array(Math.min(1 << 21, Math.max(1 << 12, s.n * s.stride, need))), n: 0 }; if (A.f.length < need) A.f = new Float32Array(need); s.chunks.push(A); s.cur = A; }
          const st = s.n; XF.run(kind, src, A.f, A.n, m0, m1, m2, m3, tx, ty, s0, Z, sp || 0); A.n += need; s.n += nv; return st;
        };
        for (const g of B.lines) { const x = resolve(g.x, e, 'line'); if (!visible(x)) continue; level(g.lv); setLay(e.layer, x.layer); const s = styleOf(x); addRec(e, s, put(s, g.f, 3, 0), g.f.length / 3); }
        for (const g of B.texts) {
          const x = resolve(g.x, e, 'text'); if (!visible(x)) continue; level(g.lv); setLay(e.layer, x.layer); const s = tstyle(x, paint(x));
          addRec(e, s, put(s, g.f, 4, 1), g.f.length / 4);
        }
        for (const h of B.hatches) {
          const x = resolve(h.x, e, 'hatch'); if (!visible(x)) continue; level(h.lv); setLay(e.layer, x.layer); const color = paint(x);
          if (h.tri.length) { const s = kindStyle('f', color, x, h.sp > 0); addRec(e, s, put(s, h.tri, 2, 2, h.sp * s0), h.tri.length / 2, h.sp * s0); }
          if (h.segs && h.segs.length) { const s = kindStyle('hl', color, x); addRec(e, s, put(s, h.segs, 2, 2, h.sp * s0), h.segs.length / 2); }
        }
        for (const g of wds) { if (!visible(g.x) || !g.tri.length) continue; level(g.lv); setLay(e.layer, g.x.layer); const s = kindStyle('f', paint(g.x), g.x); addRec(e, s, put(s, g.tri, 2, 2, 0), g.tri.length / 2); }
        self.hsegs += B.hs;
        return true;
      };
      const cnt = { ents: 0, skipped: 0, texts: 0, hatches: 0, dims: 0 }; // ents: số đối tượng đưa lên GPU
      const done = (e) => { if (e !== lastO && !rec.has(e)) rec.set(e, []); cnt.ents++; return true; };
      /** until: hạn giờ (dựng ngầm): khối lớn chưa xong thì trả về undefined, gọi tiếp cont(hạn mới) */
      const api = { cont: null };
      /** Chuẩn bị (chưa ghi đỉnh); null: GPU không vẽ được */
      const prep = (x) => {
        const xt = x.type; if (MK && markable(x)) return FILL || xt !== 'hatch' ? 1 : null;
        if (SIMPLE[xt]) return isWide(x) && (!wideOk(x) || (x.clipP && dashed(x))) ? null : 1; if (covers(x) && !MK) return prepCover(x); if (MISC[xt]) return prepMisc(x);
        if (TEXTY[xt]) { const q = asText(x); return !q.text || !(q.h > 0) ? 1 : richOf(q, MK) !== null && ((CAD.SHX && CAD.SHX.fontOf && CAD.SHX.fontOf(q, doc)) || (AT && AT.of(q, doc).glyphsOk(q.text))) ? 1 : null; }
        if (xt === 'hatch') return prepHatch(x); if (DIMS[xt]) return prepDim(x); return null;
      };
      const emit = (x, j, e, top) => {
        const xt = x.type; if (!top) setLay(e.layer, x.layer); CP = x.clipP || null;
        if (MK && markable(x)) putMark(x, e); else if (covers(x) && !MK) putCover(x, j, e); else if (SIMPLE[xt]) putLine(x, e); else if (MISC[xt]) putMisc(x, j, e); else if (TEXTY[xt]) pushText(asText(x), e, undefined, MK);
        else if (xt === 'hatch') putHatch(x, j, e); else putDim(x, j, e); CP = null;
      };
      const one = (e, until) => {
        const t = e.type; setLay(e.layer, e.layer);
        const P = partsOf(e);
        if (P) { if (!shown(e)) return false; const J = P.map(prep); if (J.some((j) => !j)) return false; const V = levelsOf(P, false); begin(e, V.n); P.forEach((x, i) => { level(V.lv ? V.lv[i] : 0); emit(x, J[i], e, true); }); return done(e); }
        if (t !== 'insert') { if (!shown(e)) return false; const j = prep(e); if (!j) return false; begin(e, 1); emit(e, j, e, true); if (TEXTY[t]) cnt.texts++; else if (t === 'hatch') cnt.hatches++; else if (DIMS[t]) cnt.dims++; return done(e); }
        if (t === 'insert' && e.ole && doc.trOf(e)) return false; // OLE trong suốt: Canvas2D vẽ cả nhóm rồi mới pha
        if (t === 'insert' && shown(e)) {
          const B = doc.edit && doc.isDimmed(e) ? null : instHit(e); if (B && !B.loose.length && emitInst(e, B)) return done(e);
          return go(slowIns(e, B), until || 0);
        }
        return false;
      };
      /** Chạy hàm sinh tới hạn until (0: tới cùng); chưa xong: undefined, gọi tiếp api.cont(hạn mới) */
      const go = (g, until) => { SL.until = until; let r; try { r = g.next(); } finally { SL.until = 0; } if (r.done) { api.cont = null; return r.value; } api.cont = (t) => go(g, t); return undefined; };
      /** Tham chiếu khối phải tính lâu: dựng định nghĩa lần đầu (B undefined), dựng đối tượng lẻ, hoặc bung từng đối tượng con */
      const slowIns = function* (e, B) {
          if (B === undefined) { B = yield* instNew(); if (B && !B.loose.length && emitInst(e, B)) return done(e); }
          if (B && B.loose.length) {
            const h0 = self.hsegs, P = yield* prepLoose(B, yield* looseG(e, B));
            if (P && emitInst(e, B)) { for (const [x, j, l] of P.jobs) { if (SL.due()) yield; level(l); emit(x, j, e, false); } if (P.left.length) part.set(e, P.left); return done(e); } self.hsegs = h0;
          }
          let xs = yield* kidsG(e); const V = yield* levelsG(xs, true); if (doc.edit && !pen && doc.isDimmed(e)) xs = xs.map((x) => Object.assign({}, x, { color: doc.colorOf(e), lt: 'CONTINUOUS', lw: 0, tr: 0 })); // đang sửa khối khác: cả tham chiếu một màu mờ
          if (!xs.length) { cnt.skipped++; return false; }
          // mọi đối tượng con đều phải đưa lên GPU được (chuẩn bị trước, chưa ghi đỉnh nào)
          const jobs = [];
          begin(e, V.n); const emitK = (i, j) => { level(V.lv ? V.lv[i] : 0); emit(xs[i], j, e, false); };
          if (xs.length >= PART_MIN) { // khối lớn: phần GPU không vẽ được để lại cho Canvas2D, không kéo cả khối theo; dựng ngầm thì chia lát
            let good = 0; const left = [];
            for (let i = 0; i < xs.length; i++) { if (SL.due()) yield; if (!visible(xs[i])) continue; const j = prep(xs[i]); if (j) { good++; emitK(i, j); } else left.push(xs[i]); }
            if (!good) { if (left.length) cnt.skipped++; return left.length ? false : done(e); }
            if (left.length) part.set(e, left); return done(e);
          }
          for (const x of xs) { if (SL.due()) yield; if (!visible(x)) { jobs.push(null); continue; } const j = prep(x); if (!j) { cnt.skipped++; return false; } jobs.push(j); }
          for (let i = 0; i < xs.length; i++) if (jobs[i]) emitK(i, jobs[i]);
          return done(e);
      };
      return Object.assign(api, { one, levels, styles, tstyles, rec, part, cnt, hsegOf: () => self.hsegs });
    }
    build(doc, list, scale, ix) { // (gọi được trong lúc vẽ khung nhìn: bỏ qua layer đóng băng, màu riêng của khung nhìn đó)
      const f = doc._vpFrz, o = doc._vpOv; doc._vpFrz = doc._vpOv = null; try { const job = this.beginBuild(doc, list, scale, ix); this.stepBuild(job, Infinity); this.endBuild(job); } finally { doc._vpFrz = f; doc._vpOv = o; }
    }
    /** Dựng bộ đệm theo từng phần: beginBuild → stepBuild (lặp, giới hạn thời gian) → endBuild (thay bộ đệm cũ) */
    beginBuild(doc, list, scale, ix) {
      const tol = 0.25 / scale; const ext = ix.tree.data; let ox = isFinite(ext.minx) ? (ext.minx + ext.maxx) / 2 : 0, oy = isFinite(ext.miny) ? (ext.miny + ext.maxy) / 2 : 0; if (this.org) { ox = this.org.x; oy = this.org.y; }
      const job = { doc, list, arr: list.slice(), scale, ver: ix.ver, ox, oy, i: 0, rest: [], hz: 0, ms: 0, zOf: new Map(), gap: gapOf(list.length) }; // arr: bản chụp (dựng ngầm trong lúc bản vẽ có thể đổi) // hz: số thứ tự vẽ tiếp theo; gap: chừa khe để chèn, đổi thứ tự mà không phải dựng lại
      job.bk = this.baker(doc, tol, ox, oy, (o, n) => { const z = job.hz; job.zOf.set(o, [z, n]); job.hz = Math.min(ZMAX, z + n - 1 + job.gap); return z; }, 0); return job;
    }
    stepBuild(job, ms) {
      const t = Date.now(); const L = job.arr, bk = job.bk; let ok = true;
      const until = ms < 1e9 ? t + ms : 0;
      while (job.i < L.length) {
        const e = L[job.i], r = bk.cont ? bk.cont(until) : bk.one(e, until); if (r === undefined) { ok = false; break; } job.i++; if (!r) { job.rest.push(e); if (!job.zOf.has(e)) { job.zOf.set(e, [job.hz, 1]); job.hz = Math.min(ZMAX, job.hz + job.gap); } }
        if (until && ((job.i & 15) === 0 || !SIMPLE[e.type]) && Date.now() > until) { ok = false; break; }
      }
      if (ok) { if (!job.fin) job.fin = this.finish(job); const SL = CAD.Slice; SL.until = until; try { ok = job.fin.next().done; } finally { SL.until = 0; } }
      job.ms += Date.now() - t; return ok;
    }
    /** Phần cuối của lần dựng, cũng chia lát: đưa từng lô lên GPU, đổi [lô] trong sổ đối tượng thành [khúc bộ đệm] */
    * finish(job) {
      const bk = job.bk, SL = CAD.Slice; let k = 0; job.up = [...bk.styles.values(), ...bk.tstyles.values()].filter((s) => s.n); job.nu = 0; job.runOf = new Set();
      if (this.txt && this.atlas && this.atlas.flush) while (!this.atlas.flush()) if (SL.due()) yield;
      while (job.nu < job.up.length) { if (SL.due()) yield; yield* this.uploadG(job.up[job.nu++]); }
      for (const [e, r] of bk.rec) {
        let run = false; for (const x of r) { const s = x[0]; x[3] = s; x[0] = s.seg; if (s.run) run = true; }
        if (run) job.runOf.add(e); if ((++k & 255) === 0 && SL.due()) yield;
      }
    }
    /** Bỏ bộ đệm đã nạp của lần dựng dở */
    dropJob(run) { this.dropTmp(run); if (run && run.up && this.gl) for (let i = 0; i < run.nu; i++) for (const sg of run.up[i].segs || []) this.gl.deleteBuffer(sg.buf); }
    endBuild(job) {
      const t0 = Date.now() - job.ms; this.dropTmp(job); this.release();
      const gl = this.gl; const { doc, list, scale, ox, oy, bk, rest } = job; const hz = job.hz;
      // mỗi kiểu nét một lô, ban đầu một khúc bộ đệm vừa khít (thêm khúc khi cập nhật từng phần)
      const mk = (s) => { this.bmap.set(s.key, s); return s; }; this.runOf = job.runOf;
      const batches = [], tb = [];
      for (const s of bk.styles.values()) if (s.n) batches.push(mk(s));
      for (const s of bk.tstyles.values()) if (s.n) tb.push(mk(s));
      this.hz = hz; this.zOf = job.zOf;
      this.uploadAtlas();
      this.rest = rest; this.part = bk.part;
      this.baked = bk.rec; // đối tượng → các đoạn đỉnh của nó [khúc bộ đệm, đỉnh đầu, số đỉnh, lô] (khối nhiều kiểu nét nằm ở nhiều lô)
      this.batches = batches; this.tbatches = tb;
      this.built = { doc, list, scale, ver: job.ver, ox, oy, zn: hz, ek: this.editKey(doc) };
      { const use = new Set(); for (const b of batches) if (b.src) use.add(b.src.key); for (const o of this.ovs.values()) for (const b of o.S) if (b.src) use.add(b.src.key); for (const [k, t] of this.texs) if (!use.has(k)) { if (gl) gl.deleteTexture(t); this.texs.delete(k); } }
      const c = bk.cnt;
      this.stats = { why: this.lastWhy || '', build: Date.now() - t0, ents: c.ents, skipped: c.skipped, texts: c.texts, hatches: c.hatches, dims: c.dims, hsegs: bk.hsegOf(), glyphs: tb.reduce((a, b) => a + b.n / 6, 0), verts: batches.reduce((a, b) => a + b.n, 0), batches: batches.length, wide: !!this.wide, gpuText: !!this.txt };
    }
    /** Đưa một lô mới lên GPU: một khúc bộ đệm vừa khít */
    upload(s) { CAD.Slice.drain(this.uploadG(s)); }
    * uploadG(s) {
      const gl = this.gl, st = s.stride, buf = gl ? gl.createBuffer() : null, sg = { buf, n: s.n, cap: s.n, stride: st }; s.segs = [sg]; s.seg = sg;
      if (gl) { // đưa thẳng từng khúc lên GPU (khỏi ghép thành một mảng trước)
        gl.bindBuffer(gl.ARRAY_BUFFER, buf); const C = s.chunks;
        if (C.length === 1) gl.bufferData(gl.ARRAY_BUFFER, C[0].f.subarray(0, C[0].n), gl.STATIC_DRAW);
        else { gl.bufferData(gl.ARRAY_BUFFER, s.n * st * 4, gl.STATIC_DRAW); let o = 0; for (const ch of C) { if (CAD.Slice.due()) { yield; gl.bindBuffer(gl.ARRAY_BUFFER, buf); } gl.bufferSubData(gl.ARRAY_BUFFER, o * 4, ch.f.subarray(0, ch.n)); o += ch.n; } }
      }
      s.dead = 0; s.rgba = rgb(s.color); s.chunks = null; s.cur = null;
    }
    /** Ghi nhớ đối tượng có phần phải vẽ theo từng bậc (trong suốt, nền mẫu dày, ảnh có độ trong) */
    owns(e, r) { for (const x of r) if (x[3].run) { this.runOf.add(e); return; } }
    /** Đối tượng chỉ gồm đường nét trên GPU (tô sáng, đánh dấu chọn vẽ được bằng drawEnts) */
    linesOnly(e) { const r = this.baked.get(e); return !!(r && r.length && !this.part.has(e) && r.every((x) => !x[3].kind)) && e.type !== 'vport'; }
    /** Vẽ vào canvas GL theo khung nhìn view (cùng kích thước điểm ảnh với lớp nền) */
    /** xf: phép chiếu thật của canvas (khung nhìn trên giấy: co giãn đều + dời, CSS px) {s, ox, oy, ltk}; mặc định khung nhìn mô hình */
    /** Vẽ riêng nét của vài đối tượng (tô sáng khi rê chuột, đang chọn) từ bộ đệm đã nạp: khối hàng vạn nét chỉ mất vài mili giây.
     *  st: { color, dash: [vẽ, hở] điểm ảnh CSS, w: bề dày điểm ảnh CSS }. Trả về canvas, null nếu GPU không vẽ được */
    drawEnts(view, ents, st, m) {
      const P = this.wide, I = this.inst, B = this.built, gl = this.gl; if (!this.ok || !P || !gl || !B || !this.canvas) return null;
      const W = view.base.width, H = view.base.height, dpr = view.dpr, s = view.scale, { K, T } = this.proj(view, m, W, H, B);
      if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; }
      gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clearDepth(1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.disable(gl.DEPTH_TEST); gl.disable(gl.STENCIL_TEST); gl.disable(gl.BLEND);
      gl.useProgram(P.p); gl.uniform2f(P.zn, B.zn, 0); gl.uniformMatrix2fv(P.k, false, K); gl.uniform2f(P.t, T[0], T[1]); gl.uniform2f(P.px, 2 / W, 2 / H);
      const pat = new Float32Array(MAXPAT); pat[0] = st.dash[0] / s; pat[1] = -st.dash[1] / s;
      gl.uniform4fv(P.col, rgb(st.color)); gl.uniform1fv(P.pat, pat); gl.uniform1i(P.n, 2); gl.uniform1f(P.tot, (st.dash[0] + st.dash[1]) / s); gl.uniform1f(P.w, st.w * dpr);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.corner); gl.enableVertexAttribArray(P.c); gl.vertexAttribPointer(P.c, 2, gl.FLOAT, false, 8, 0); I.vertexAttribDivisorANGLE(P.c, 0);
      gl.enableVertexAttribArray(P.a); gl.enableVertexAttribArray(P.b); I.vertexAttribDivisorANGLE(P.a, 1); I.vertexAttribDivisorANGLE(P.b, 1);
      for (const e of ents) for (const [sg, off, n, b] of this.baked.get(e) || []) {
        if (b.kind) continue; // chỉ đường nét
        gl.bindBuffer(gl.ARRAY_BUFFER, sg.buf); gl.vertexAttribPointer(P.a, 4, gl.FLOAT, false, 32, off * 16); gl.vertexAttribPointer(P.b, 4, gl.FLOAT, false, 32, off * 16 + 16);
        I.drawArraysInstancedANGLE(gl.TRIANGLES, 0, 6, n / 2);
      }
      I.vertexAttribDivisorANGLE(P.a, 0); I.vertexAttribDivisorANGLE(P.b, 0); gl.disableVertexAttribArray(P.a); gl.disableVertexAttribArray(P.b); gl.disableVertexAttribArray(P.c);
      return this.canvas;
    }
    /** Phép chiếu toạ độ bộ đệm (đã trừ gốc) → toạ độ cắt; m: ma trận thế giới → điểm ảnh thiết bị của canvas (có thể xoay), không có: khung nhìn mô hình; B: gốc toạ độ của bộ đệm */
    proj(view, m, W, H, B) {
      const p = view.dpr, s = view.scale, r = view.rot || 0, q = m || { a: p * s * Math.cos(r), b: -p * s * Math.sin(r), c: -p * s * Math.sin(r), d: -p * s * Math.cos(r), e: p * view.ox, f: p * view.oy };
      return { K: new Float32Array([2 * q.a / W, -2 * q.b / H, 2 * q.c / W, -2 * q.d / H]), T: [2 * (q.a * B.ox + q.c * B.oy + q.e) / W - 1, 1 - 2 * (q.b * B.ox + q.d * B.oy + q.f) / H] };
    }
    /** Trên giấy, nền sáng: trắng → đen như Canvas2D */
    ink(c, C) { return (C.xf || C.view.lightBg) && c[0] === 1 && c[1] === 1 && c[2] === 1 ? [0, 0, 0, c[3]] : c; }
    /** Màu, dạng nét, bề dày của lô ở lần vẽ này; layer có thuộc tính riêng trong khung nhìn (VP Color, Linetype, Lineweight, Transparency) → giải lại từ thuộc tính gốc */
    look(b, C) {
      if (b.color === 'bg') return { c: C.xf ? [1, 1, 1, 1] : rgb(C.view.bg), lt: b.lt, lw: 0 };
      const D = C.doc, own = b.x0 && (D._ps || (C.ov && C.ov[D.layerOf(b.x0).name]));
      if (b.kind === 'tex') { const a = own ? b.src.a0 * (1 - D.trOf(b.x0) / 100) : b.src.a; return { c: [1, 1, 1, a], lt: b.lt, lw: 0, a }; }
      return own ? { c: this.ink(rgb(D.paintOf(b.x0)), C), lt: D.ltOf(b.x0), lw: D.lwOf(b.x0) } : { c: this.ink(b.rgba, C), lt: b.lt, lw: b.lw };
    }
    /** Mẫu nét đứt theo đơn vị bản vẽ vào C.pat → [số phần, tổng] */
    patOf(b, k, C) {
      const pat = C.pat; if (C.dash) { if (b.nd) return [0, 1]; pat.fill(0); pat[0] = C.dash[0] / C.s; pat[1] = -C.dash[1] / C.s; return [2, (C.dash[0] + C.dash[1]) / C.s]; }
      const LT = CAD.LINETYPES[k.lt], q = LT && LT.mm && C.doc._ps ? C.doc._ps.u * C.ltk : (C.doc.ltscale || 1) * b.lts * C.ltk; if (!LT || !LT.pat.length || LT.pat.length > MAXPAT || !(LT.pat.reduce((a, v) => a + Math.abs(v), 0) * q * C.s > 6)) return [0, 1];
      pat.fill(0); let tot = 0; LT.pat.forEach((v, i) => { const L0 = Math.max(Math.abs(v) * q, 0.5 / C.s); pat[i] = v < 0 ? -L0 : L0; tot += L0; }); return [LT.pat.length, tot || 1];
    }
    /** Vẽ một lô (rs: các khoảng [khúc, đỉnh đầu, số đỉnh], không có: cả lô). op: vùng tô 1 phần đặc, 0 phần mờ */
    prim(C, b, k, rs, op) {
      const gl = this.gl, kind = b.kind === 'a' ? 'f' : b.kind || 'l', L = rs || b.segs; let n = 0, tot = 1, w = 0;
      if (kind === 'l') { [n, tot] = this.patOf(b, k, C); w = C.w || (C.view.showLwt && k.lw > 0 ? Math.max(1, Math.round(k.lw * 3.78)) : 1) * C.dpr; } else if (kind === 'w') [n, tot] = this.patOf(b, k, C); // bề dày theo điểm ảnh thiết bị, cùng công thức Canvas2D
      const zo = b.kind === 't' ? 0.7 : kind === 'f' && b.kind !== 'a' || kind === 'hl' || kind === 'tex' ? 0 : 0.4;
      if (kind === 'l' && this.wide && (n > 0 || w > 1.5)) { // nét đứt, nét dày: mỗi đoạn một hình chữ nhật
        const P = this.wide, I = this.inst;
        if (C.cur !== 'wide') {
          this.leave(C); C.cur = 'wide'; gl.useProgram(P.p); gl.uniformMatrix2fv(P.k, false, C.K); gl.uniform2f(P.t, C.T[0], C.T[1]); gl.uniform2f(P.px, 2 / C.W, 2 / C.H); gl.uniform2f(P.zn, C.B.zn, zo);
          gl.bindBuffer(gl.ARRAY_BUFFER, this.corner); gl.enableVertexAttribArray(P.c); gl.vertexAttribPointer(P.c, 2, gl.FLOAT, false, 8, 0); I.vertexAttribDivisorANGLE(P.c, 0); gl.enableVertexAttribArray(P.a); gl.enableVertexAttribArray(P.b); I.vertexAttribDivisorANGLE(P.a, 1); I.vertexAttribDivisorANGLE(P.b, 1);
        }
        gl.uniform4fv(P.col, k.c); gl.uniform1fv(P.pat, C.pat); gl.uniform1i(P.n, n); gl.uniform1f(P.tot, tot); gl.uniform1f(P.w, w);
        for (const q of L) { const sg = rs ? q[0] : q, o = rs ? q[1] : 0, m = rs ? q[2] : q.n; gl.bindBuffer(gl.ARRAY_BUFFER, sg.buf); gl.vertexAttribPointer(P.a, 4, gl.FLOAT, false, 32, o * 16); gl.vertexAttribPointer(P.b, 4, gl.FLOAT, false, 32, o * 16 + 16); I.drawArraysInstancedANGLE(gl.TRIANGLES, 0, 6, m / 2); }
        return;
      }
      const P = this.progOf(kind); if (!P) return; const D = kind === 'l' ? this.loc : kind === 'f' ? this.fill : kind === 'hl' ? this.hl : kind === 'w' ? this.dashW : kind === 'pt' ? this.cross : kind === 'tex' ? this.img : this.txt;
      if (C.cur !== kind) {
        this.leave(C); C.cur = kind; C.buf = null; gl.useProgram(P.p); gl.uniformMatrix2fv(P.k, false, C.K); gl.uniform2f(P.t, C.T[0], C.T[1]); for (const a of P.A) gl.enableVertexAttribArray(a[0]);
        if (kind === 'f') gl.uniform1f(D.s, C.s); else if (kind === 'hl') { gl.uniform1f(D.hm, C.s); gl.uniform1i(D.n, 0); gl.uniform1f(D.tot, 1); } else if (kind === 'pt') { gl.uniform2f(D.upx, 2 * C.dpr / C.W, 2 * C.dpr / C.H); gl.uniform1i(D.un, 0); }
        else if (kind === 'tex' || kind === 't') { gl.activeTexture(gl.TEXTURE0); gl.uniform1i(kind === 't' ? D.tex : D.utex, 0); if (kind === 't') gl.bindTexture(gl.TEXTURE_2D, this.tex); }
      }
      gl.uniform2f(P.zn, C.B.zn, zo);
      if (kind === 'l') { gl.uniform4fv(D.c, k.c); gl.uniform1fv(D.pat, C.pat); gl.uniform1i(D.n, n); gl.uniform1f(D.tot, tot); }
      else if (kind === 'w') { gl.uniform4fv(D.uc, k.c); gl.uniform1fv(D.upat, C.pat); gl.uniform1i(D.un, n); gl.uniform1f(D.utot, tot); }
      else if (kind === 'pt') gl.uniform4fv(D.uc, k.c);
      else if (kind === 'tex') { gl.bindTexture(gl.TEXTURE_2D, this.texture(b.src)); gl.uniform1f(D.uz, b.z); gl.uniform1f(D.ua, k.a); gl.uniform1f(D.um, b.src.rad ? 1 : 0); }
      else { gl.uniform4fv(D.col, k.c); if (kind === 'f') gl.uniform1f(D.op, op); }
      const mode = kind === 'l' || kind === 'hl' || kind === 'pt' ? gl.LINES : gl.TRIANGLES;
      for (const q of L) { const sg = rs ? q[0] : q; if (C.buf !== sg.buf) { C.buf = sg.buf; gl.bindBuffer(gl.ARRAY_BUFFER, sg.buf); for (const [l, c, o] of P.A) gl.vertexAttribPointer(l, c, gl.FLOAT, false, P.st * 4, o * 4); } gl.drawArrays(mode, rs ? q[1] : 0, rs ? q[2] : q.n); }
    }
    /** Trả lại trạng thái đỉnh của chương trình đang dùng */
    leave(C) {
      const gl = this.gl, k = C.cur; C.cur = null; C.buf = null; if (!k) return;
      if (k === 'wide') { const P = this.wide, I = this.inst; I.vertexAttribDivisorANGLE(P.a, 0); I.vertexAttribDivisorANGLE(P.b, 0); for (const l of [P.a, P.b, P.c]) gl.disableVertexAttribArray(l); return; }
      for (const a of this.progOf(k).A) gl.disableVertexAttribArray(a[0]);
    }
    /** Các khoảng vẽ theo từng bậc, xếp theo thứ tự vẽ. dyn: các lô chỉ trong suốt ở một khung nhìn */
    runs(dyn) {
      const key = dyn ? [...dyn].map((b) => b.key).join('\n') : '', M = this._runs || (this._runs = new Map()), old = M.get(key); if (old) return old; const R = []; for (const e of dyn ? this.baked.keys() : this.runOf) for (const [sg, off, n, b, z, sp] of this.baked.get(e) || []) if (dyn ? dyn.has(b) : b.run) R.push({ z: z + (b.kind === 't' ? 0.7 : b.kind === 'f' || b.kind === 'hl' || b.kind === 'tex' ? 0 : 0.4), b, sg, off, n, sp });
      R.sort((p, q) => p.z - q.z || (p.b === q.b ? p.off - q.off : 0)); if (M.size > 20) M.clear(); M.set(key, R); return R;
    }
    /** Canvas GL đúng cỡ lớp nền, xoá sạch */
    clean(view) {
      const gl = this.gl, W = view.base.width, H = view.base.height; if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; }
      gl.viewport(0, 0, W, H); gl.disable(gl.SCISSOR_TEST); gl.disable(gl.STENCIL_TEST); gl.stencilMask(255); gl.depthMask(true); gl.clearColor(0, 0, 0, 0); gl.clearDepth(1); gl.clearStencil(0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      return { W, H };
    }
    /** Vẽ bộ đệm đúng thứ tự vẽ (DRAWORDER): mỗi đỉnh mang số thứ tự của đối tượng → độ sâu. xf: phép chiếu của canvas { m, s: điểm ảnh CSS / đơn vị, ltk, frz: layer đóng băng riêng }, không có: khung nhìn mô hình.
     *  left: hình Canvas2D đã vẽ của đối tượng GPU không vẽ được [{ cv, x, y, w, h, z }] → dán đúng bậc thứ tự.
     *  Phần đặc (vùng tô, ảnh, nét) → chữ → những gì phải hoà màu, xếp từ dưới lên → chữ nằm trên phần hoà màu */
    draw(view, doc, xf, left) {
      const gl = this.gl, B = this.built, { W, H } = this.clean(view), { K, T } = this.proj(view, xf && xf.m, W, H, B), C = { view, doc, xf, K, T, W, H, B, s: xf ? xf.s : view.scale, dpr: view.dpr, ltk: (xf && xf.ltk) || 1, pat: new Float32Array(MAXPAT), ov: doc._vpOv || null, cur: null };
      const fz = xf && xf.frz && xf.frz.length ? xf.frz : null, off = (b) => b.dead >= b.n || (!!fz && !!b.ly && (fz.includes(b.ly[0]) || fz.includes(b.ly[1]))); // layer đóng băng trong khung nhìn
      const solid = [], texts = [], dyn = new Set(), looks = new Map(), its = []; const rank = { f: 0, tex: 1 };
      for (const L of [this.batches, this.tbatches || []]) for (const b of L) {
        if (off(b)) continue; const k = this.look(b, C), glass = k.c[3] < 1 || (b.kind === 'tex' && b.run && !(b.src.a < 1)); looks.set(b, k); k.it = glass || b.pat;
        if (b.pat) continue; if (glass) { if (!b.run) dyn.add(b); } else (b.kind === 't' ? texts : solid).push([b, k]); // !b.run: chỉ trong suốt ở khung nhìn này
      }
      solid.sort((p, q) => (rank[p[0].kind] === undefined ? 2 : rank[p[0].kind]) - (rank[q[0].kind] === undefined ? 2 : rank[q[0].kind]));
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.BLEND); for (const [b, k] of solid) this.prim(C, b, k, null, 1);
      gl.enable(gl.BLEND); gl.depthMask(false); for (const [b, k] of texts) this.prim(C, b, k);
      for (const r of this.runs()) { const k = looks.get(r.b); if (k && k.it && !(r.b.pat && r.sp * C.s >= 2)) its.push(r); }
      if (dyn.size) for (const r of this.runs(dyn)) its.push(r);
      let q0 = 0; for (const q of left || []) its.push({ z: q.z, q, i: q0++ }); if (its.length !== 0) its.sort((p, q) => p.z - q.z);
      if (its.length) {
        // cùng bậc: mỗi điểm ảnh chỉ hoà màu một lần (LESS) — chỗ các đoạn chồng nhau không đậm lên, như Canvas2D; đánh dấu vùng đã hoà màu vào stencil
        gl.enable(gl.STENCIL_TEST); gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
        const D = []; for (const r of its) { const l = D[D.length - 1]; if (l && r.sg && l.sg === r.sg && l.b === r.b && l.off + l.n === r.off) l.n += r.n; else D.push(r.sg ? { b: r.b, sg: r.sg, off: r.off, n: r.n } : r); }
        if (D.length <= 6000) { gl.depthMask(true); gl.depthFunc(gl.LESS); gl.stencilFunc(gl.ALWAYS, 1, 255); for (const r of D) if (r.q) this.quad(C, r); else this.prim(C, r.b, looks.get(r.b), r.sg ? [[r.sg, r.off, r.n]] : null, 0); }
        else { // quá nhiều mảnh xen kẽ: vẽ theo lô (thứ tự giữa các phần hoà màu với nhau chỉ gần đúng)
          const by = new Map(); for (const r of D) { const k = r.b || r; let a = by.get(k); if (!a) by.set(k, a = []); a.push(r); } let ref = 0;
          for (const [b, a] of by) { if (++ref > 255) { ref = 1; gl.clear(gl.STENCIL_BUFFER_BIT); } gl.stencilFunc(gl.NOTEQUAL, ref, 255); if (a[0].q) this.quad(C, a[0]); else this.prim(C, b, looks.get(b), a[0].sg ? a.map((r) => [r.sg, r.off, r.n]) : null, 0); }
        }
        gl.depthMask(false); gl.depthFunc(gl.LEQUAL); gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP); gl.stencilFunc(gl.NOTEQUAL, 0, 255); for (const [b, k] of texts) this.prim(C, b, k); // chữ nằm trên phần hoà màu
      }
      this.leave(C); gl.depthMask(true); gl.disable(gl.STENCIL_TEST); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); return this.canvas;
    }
    /** Dán hình Canvas2D r.q (điểm ảnh thiết bị) ở bậc thứ tự r.z */
    quad(C, r) {
      const gl = this.gl, P = this.img, q = r.q; if (!P) return; this.leave(C); const Q = this.qt || (this.qt = []); let t = Q[r.i]; if (!t) t = Q[r.i] = gl.createTexture(); if (!this.qb) this.qb = gl.createBuffer();
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, q.cv); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      for (const [a, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, a, v);
      const x0 = 2 * q.x / C.W - 1, x1 = 2 * (q.x + q.w) / C.W - 1, y0 = 1 - 2 * q.y / C.H, y1 = 1 - 2 * (q.y + q.h) / C.H; gl.bindBuffer(gl.ARRAY_BUFFER, this.qb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([x0, y0, 0, 0, x1, y0, 1, 0, x1, y1, 1, 1, x0, y0, 0, 0, x1, y1, 1, 1, x0, y1, 0, 1]), gl.DYNAMIC_DRAW);
      gl.useProgram(P.p); gl.uniformMatrix2fv(P.uk, false, new Float32Array([1, 0, 0, 1])); gl.uniform2f(P.ut, 0, 0); gl.uniform2f(P.uzn, C.B.zn, 0.4); gl.uniform1f(P.uz, r.z); gl.uniform1f(P.ua, 1); gl.uniform1f(P.um, 0); gl.uniform1i(P.utex, 0);
      gl.enableVertexAttribArray(P.pos); gl.enableVertexAttribArray(P.uv); gl.vertexAttribPointer(P.pos, 2, gl.FLOAT, false, 16, 0); gl.vertexAttribPointer(P.uv, 2, gl.FLOAT, false, 16, 8); gl.drawArrays(gl.TRIANGLES, 0, 6); gl.disableVertexAttribArray(P.pos); gl.disableVertexAttribArray(P.uv);
    }
    /** Hình tạm trên GPU: tô sáng, đánh dấu chọn, xem trước của lệnh. groups: [{ ents, color, dash, w: bề dày điểm ảnh CSS, mark: vùng tô chỉ vẽ viền, all: kể cả layer tắt }];
     *  id + sig: giữ lại bộ đệm cho lần vẽ sau khi chưa đổi gì (không có id: dùng một lần). xf: canvas là tờ giấy.
     *  Trả về { cv, left: [[nhóm, đối tượng Canvas2D phải vẽ]...] }, null nếu không vẽ được */
    over(view, doc, id, sig, groups, xf, vb) {
      const gl = this.gl; if (!this.ok || !gl || !this.wide || !this.canvas) return null; let O = id ? this.ovs.get(id) : null;
      const cx = (vb.minx + vb.maxx) / 2, cy = (vb.miny + vb.maxy) / 2, s = xf ? xf.s : view.scale; const far = (o) => Math.max(Math.abs(cx - o.ox), Math.abs(cy - o.oy)) * s > 2e6;
      if (O && (O.sig !== sig || O.doc !== doc || s > O.scale * 4 || s < O.scale / 16 || far(O))) { this.drop(O); this.ovs.delete(id); O = null; }
      if (!O) {
        O = { sig, doc, scale: s, ox: cx, oy: cy, S: [], G: [], zn: 0 };
        for (const g of groups) {
          const pen = { color: g.color, mark: !!g.mark, all: !!g.all }, bk = this.baker(doc, 0.25 / s, cx, cy, (e, n) => { const z = O.zn; O.zn += n; return z; }, 0, pen), left = []; for (const e of g.ents) if (!bk.one(e) || bk.part.has(e)) left.push(e);
          const S = [...bk.styles.values(), ...bk.tstyles.values()].filter((b) => b.n); for (const b of S) { this.upload(b); O.S.push(b); } O.G.push({ S, g, left });
        }
        this.uploadAtlas(); if (id) this.ovs.set(id, O);
      }
      const { W, H } = this.clean(view), { K, T } = this.proj(view, xf && xf.m, W, H, O), C = { view, doc, xf, K, T, W, H, B: O, s, dpr: view.dpr, ltk: 1, pat: new Float32Array(MAXPAT), ov: null, cur: null }, rk = (b) => (b.kind === 'f' || b.kind === 'tex' ? 0 : b.kind === 't' ? 2 : 1);
      gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND);
      for (const { S, g } of O.G) { C.dash = g.dash || null; C.w = (g.w || 1) * view.dpr; for (const b of S.sort((p, q) => rk(p) - rk(q))) { const k = this.look(b, C); this.prim(C, b, k, null, k.c[3] < 1 || b.pat ? 0 : 1); } }
      this.leave(C); gl.disable(gl.BLEND); if (!id) this.drop(O); return { cv: this.canvas, left: O.G.filter((x) => x.left.length).map((x) => [x.g, x.left]) };
    }
    drop(O) { for (const b of O.S) for (const sg of b.segs) this.gl.deleteBuffer(sg.buf); }
    texture(src) {
      const gl = this.gl; let t = this.texs.get(src.key); if (t) return t; t = gl.createTexture(); this.texs.set(src.key, t); const cv = src.make(); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); const mip = cv.height > 1; if (mip) gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t;
    }
  }

  let shared = null, paper = null;
  CAD.GL = {
    GLLayer, VAtlas, gradMake, gapOf, HSEG_MAX, tess, SIMPLE, sdf, sdfRGBA, edt, textQuads, fillTris, fillTrisJS, fillTrisRS, patSegs, GLK, SDF_CUT, SDF_RAD, ATLAS_SZ: SZ,
    /** Lớp GPU dùng chung (null nếu máy không hỗ trợ WebGL). sheet: lớp riêng cho đối tượng nằm trên tờ giấy */
    layer(sheet) { if (sheet) { if (paper === null) { paper = new GLLayer(); if (!paper.ok) paper = paper.gl ? paper : false; } return paper || null; } if (shared === null) { shared = new GLLayer(); if (!shared.ok) shared = shared.gl ? shared : false; } return shared || null; },
    /** Bỏ bộ đệm đã dựng (vd vừa nạp phông nét SHX: chữ đổi hình mà đối tượng không đổi) → lần vẽ sau dựng lại */
    reset() { for (const g of [shared, paper]) if (g) { g.cancelJob(); g.built = null; g._bc = null; } },
    INST: true, // chèn khối theo bản chia nét chung của định nghĩa khối (tắt: mỗi bản chèn chia nét riêng — để so sánh)
    RUNS: 4096, // cập nhật từng phần: tới bấy nhiêu khoảng rời thì ghi đè tại chỗ, nhiều hơn thì tắt + ghi cuối
    weight, heavy: (doc, list) => weight(doc, list, CAD.GL.MIN) >= CAD.GL.MIN,
    MIN: 1, // số đối tượng để dùng GPU ở chế độ Tự động (từ 1.6.56: mọi bản vẽ)
  };
})(globalThis.CAD);
