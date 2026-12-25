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
   Vùng che (WIPEOUT), chữ có nền, ảnh: vẽ xong cả bản vẽ thì lần lượt đánh dấu vùng vào stencil, tô nền / ảnh, rồi vẽ lại trong vùng đó
   những gì đứng sau nó (this.cov, plan()). Tờ giấy dùng một lớp riêng (CAD.GL.layer(true)).
   Còn Canvas2D: ảnh lớn hơn 4096 điểm, mẫu mặt cắt quá dày, đa tuyến rộng nét đứt bị cắt XCLIP, vùng che chồng lên những thứ đó. */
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
  /** Các đường gấp khúc [x0,y0,x1,y1,...] của đối tượng đơn giản, sai số dây cung ≤ tol (đơn vị thế giới) */
  function tess(e, tol) {
    switch (e.type) {
      case 'line': return [[e.p1.x, e.p1.y, e.p2.x, e.p2.y]];
      case 'circle': { const o = []; arcPts(o, e.c, e.r, 0, -Math.PI * 2, tol); return [o]; } // cùng chiều Canvas2D (nét đứt khớp pha)
      case 'arc': { const o = []; arcPts(o, e.c, e.r, e.a1, G.sweep(e.a1, e.a2), tol); return [o]; }
      case 'spline': return [splinePts(e, tol)];
      case 'region': return E.regionPls(e).flatMap((q) => tess(q, tol)); // vùng: từng vòng như đa tuyến kín
      case 'ellipse': return [simplify(CAD.Curves.curvePts(e), tol)];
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
    const imp = { env: { js_log: Math.log, js_exp: Math.exp, js_pow: Math.pow, js_atan2: Math.atan2, js_cos: Math.cos, js_sin: Math.sin, js_tan: Math.tan, js_hypot: Math.hypot } };
    try {
      if (typeof document === 'undefined') done(new WebAssembly.Instance(new WebAssembly.Module(bytes), imp)); // Node (kiểm thử): đồng bộ
      else WebAssembly.instantiate(bytes, imp).then((r) => done(r.instance), () => { GLK.failed = true; });
    } catch (e) { GLK.failed = true; }
  })();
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
      this.cv = document.createElement('canvas'); this.cv.width = SZ * 4; this.cv.height = CELLH; this.cx = this.cv.getContext('2d', { willReadFrequently: true });
      this.cx.font = this.font; this.cx.fontKerning = 'normal'; this.map = new Map(); this.advs = new Map(); this.kp = new Map(); this.lines = new Map();
      this.data = root ? null : new Uint8Array(ATLAS * ATLASH); this.x = 0; this.y = 0; this.dirty = false; this.full = false;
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
    of(e, doc) { const F = CAD.Fonts ? CAD.Fonts.of(e, doc) : null; if (!F) return this; let a = this.subs.get(F); if (!a) { a = new Atlas(this, F); this.subs.set(F, a); } return a; }
    glyphsOk(s) { for (const ch of Array.from(String(s))) if (ch.trim() && !this.glyph(ch)) return false; return true; }
    glyph(ch) {
      let g = this.map.get(ch); if (g !== undefined) return g;
      const Z = this.root, cw = PAD * 2 + ML * 2 + Math.ceil(this.adv(ch));
      if (Z.x + cw > ATLAS) { Z.x = 0; Z.y += CELLH; }
      if (Z.y + CELLH > ATLASH || cw > ATLAS) { Z.full = true; this.map.set(ch, null); return null; }
      const c = this.cx; if (this.cv.width < cw) { this.cv.width = cw; c.font = this.font; }
      c.clearRect(0, 0, this.cv.width, this.cv.height); c.fillStyle = '#000'; c.textBaseline = 'alphabetic'; c.fillText(ch, PAD + ML, BASE);
      const img = c.getImageData(0, 0, cw, CELLH).data;
      const d = sdfRGBA(img, cw, CELLH);
      for (let y = 0; y < CELLH; y++) Z.data.set(d.subarray(y * cw, y * cw + cw), (Z.y + y) * ATLAS + Z.x);
      g = { u0: Z.x / ATLAS, v0: Z.y / ATLASH, u1: (Z.x + cw) / ATLAS, v1: (Z.y + CELLH) / ATLASH, w: cw };
      Z.x += cw + 1; this.map.set(ch, g); Z.dirty = true; Z.d0 = Math.min(Z.d0 == null ? Z.y : Z.d0, Z.y); return g;
    }
  }

  /* ---------- Bộ tô bóng ---------- */
  const VS = `attribute vec2 a_p; attribute float a_d; uniform mat2 u_k; uniform vec2 u_t; varying float v_d;
    void main() { v_d = a_d; gl_Position = vec4(u_k * a_p + u_t, 0.0, 1.0); }`;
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
  const VSW = `attribute vec3 a_a; attribute vec3 a_b; attribute vec2 a_c; uniform mat2 u_k; uniform vec2 u_t; uniform vec2 u_px; uniform float u_w; varying float v_d; varying float v_l;
    void main() {
      vec2 pa = u_k * a_a.xy + u_t, pb = u_k * a_b.xy + u_t; vec2 dv = (pb - pa) / u_px; float L = length(dv);
      vec2 t = L > 1e-6 ? dv / L : vec2(1.0, 0.0); vec2 n = vec2(-t.y, t.x);
      vec2 off = (n * a_c.y + t * (a_c.x * 2.0 - 1.0)) * (u_w * 0.5);
      v_d = mix(a_a.z, a_b.z, a_c.x); v_l = -1.0;
      if (a_a.z < 0.0) { v_l = -a_a.z; v_d += v_l; }
      gl_Position = vec4(mix(pa, pb, a_c.x) + off * u_px, 0.0, 1.0);
    }`;
  // Mặt cắt có thứ tự vẽ: a_z = số thứ tự mặt cắt → độ sâu (mặt cắt vẽ sau nằm trên, che cả đường mẫu của mặt cắt dưới như Canvas2D)
  const VSZ = `attribute vec2 a_p; attribute float a_d; attribute float a_z; uniform mat2 u_k; uniform vec2 u_t; uniform float u_zn; varying float v_d;
    void main() { v_d = a_d; gl_Position = vec4(u_k * a_p + u_t, a_z < 0.0 ? -0.999999 : 1.0 - 2.0 * (a_z + 1.0) / (u_zn + 2.0), 1.0); }`;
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
  const VST = `attribute vec2 a_p; attribute vec2 a_uv; uniform mat2 u_k; uniform vec2 u_t; varying vec2 v_uv;
    void main() { v_uv = a_uv; gl_Position = vec4(u_k * a_p + u_t, 0.0, 1.0); }`;
  const FST = `#extension GL_OES_standard_derivatives : enable
    precision mediump float; varying vec2 v_uv; uniform sampler2D u_tex; uniform vec4 u_c;
    void main() {
      float d = texture2D(u_tex, v_uv).a; float fw = fwidth(d);
      // fw ≈ (điểm ảnh atlas trên một điểm ảnh màn hình) / ${SDF_RAD}: chữ cỡ ${SZ} trong atlas hiện cao dưới ~6 điểm ảnh khi fw > 1.
      // Chỉ chữ rất nhỏ đó mới hạ ngưỡng (hiện thành vệt mờ như AutoCAD, không biến mất); chữ cỡ thường giữ đúng biên, không tô đậm dính nét/dấu
      float tn = clamp(fw - 1.0, 0.0, 1.0); float e = ${(1 - 0.25).toFixed(2)} - 0.35 * tn;
      // Chữ nhỏ: mip thô làm mờ trường khoảng cách → nét mảnh (nhất là chữ hẹp, hệ số rộng < 1) mất hẳn.
      // Lấy 4 mẫu (lưới xoay) trong điểm ảnh ở mức mip sắc hơn (bias −1.5) rồi lấy trung bình độ phủ.
      vec2 dx = dFdx(v_uv), dy = dFdy(v_uv); float w = max(fw * 0.4, 0.004); float a = 0.0;
      a += smoothstep(e - w, e + w, texture2D(u_tex, v_uv + dx * -0.125 + dy * -0.375, -1.5).a);
      a += smoothstep(e - w, e + w, texture2D(u_tex, v_uv + dx * 0.375 + dy * -0.125, -1.5).a);
      a += smoothstep(e - w, e + w, texture2D(u_tex, v_uv + dx * 0.125 + dy * 0.375, -1.5).a);
      a += smoothstep(e - w, e + w, texture2D(u_tex, v_uv + dx * -0.375 + dy * 0.125, -1.5).a);
      a = a * 0.25 * (1.0 - 0.35 * tn); if (a < 0.01) discard; a *= u_c.a;
      gl_FragColor = vec4(u_c.rgb * a, a);
    }`;
  // Đa tuyến có bề rộng, nét đứt: a_d = quãng đường dọc tim, a_z = dài cạnh (−1: PLINEGEN, mẫu chạy liền); mẫu nét tính trong bộ tô như nét thường
  const VSP = `attribute vec2 a_p; attribute float a_d; attribute float a_z; uniform mat2 u_k; uniform vec2 u_t; varying float v_d; varying float v_l;
    void main() { v_d = a_d; v_l = a_z; gl_Position = vec4(u_k * a_p + u_t, 0.0, 1.0); }`;
  // Đối tượng điểm: dấu cộng cỡ cố định trên màn hình; a_d = đầu nét 0…3
  const VSC = `attribute vec2 a_p; attribute float a_d; uniform mat2 u_k; uniform vec2 u_t; uniform vec2 u_px; varying float v_d;
    void main() { v_d = 0.0; vec2 o = a_d < 0.5 ? vec2(-3.0, 0.0) : a_d < 1.5 ? vec2(3.0, 0.0) : a_d < 2.5 ? vec2(0.0, -3.0) : vec2(0.0, 3.0); gl_Position = vec4(u_k * a_p + u_t + o * u_px, 0.0, 1.0); }`;
  // Ảnh và gradient: u_m = 1 → gradient tròn (toạ độ dải màu = khoảng cách tới tâm / bán kính)
  const VSI = `attribute vec2 a_p; attribute vec2 a_uv; uniform mat2 u_k; uniform vec2 u_t; uniform float u_z; varying vec2 v_uv;
    void main() { v_uv = a_uv; gl_Position = vec4(u_k * a_p + u_t, u_z, 1.0); }`;
  const FSI = `precision highp float; varying vec2 v_uv; uniform sampler2D u_tex; uniform float u_a; uniform float u_m;
    void main() { vec4 c = texture2D(u_tex, u_m > 0.5 ? vec2(length(v_uv), 0.5) : v_uv) * u_a; if (c.a < 0.004) discard; gl_FragColor = c; }`;
  const IMG_MAX = 4096; // ảnh lớn hơn: Canvas2D vẽ (giữ đủ chi tiết khi phóng to)
  /** Khoảng đỉnh của đối tượng con [khoảng của chủ, lệch, số đỉnh] → [khúc, đỉnh đầu, số đỉnh, lô] */
  const kr = ([r, d, n]) => [r[0], r[1] + d, n, r[3]];
  /** Gom các khoảng đỉnh theo lô thành lô con để vẽ riêng (khoảng liền nhau gộp một) */
  function group(L) {
    const m = new Map(); for (const [sg, off, n, b] of L) { let q = m.get(b); if (!q) m.set(b, q = []); q.push([sg, off, n]); }
    return [...m].map(([b, a]) => { a.sort((p, q) => (p[0] === q[0] ? p[1] - q[1] : (p[0].no || 0) - (q[0].no || 0))); const segs = []; for (const [sg, off, n] of a) { const l = segs[segs.length - 1]; if (l && l.sg === sg && l.o + l.n === off) l.n += n; else segs.push({ sg, buf: sg.buf, stride: sg.stride, o: off, n }); } return Object.assign(Object.create(b), { of: b, segs }); });
  }
  /** Đối tượng che những gì vẽ trước nó: vùng che (WIPEOUT), ảnh, MTEXT có nền */
  const covers = (x) => !!(x.wipe || x.type === 'image' || (x.mt && CAD.MText && CAD.MText.masked(x)));
  /** Đỉnh suy biến (ngoài màn hình) để tắt n đỉnh có st thành phần */
  const DEGEN = {};
  function degen(st, n) {
    let a = DEGEN[st]; if (!a || a.length < n * st) { a = new Float32Array(Math.max(n, 4096) * st); for (let i = 0; i < a.length; i += st) { a[i] = 1e30; a[i + 1] = 1e30; } DEGEN[st] = a; }
    return a.subarray(0, n * st);
  }
  /** Nhân biến đổi đỉnh của bản chèn (phép đồng dạng, có thể lật: x' = m0·x + m2·y + tx, y' = m1·x + m3·y + ty):
   *  kind 0: [x,y,d] → [x',y',s·d] (nét); 1: [x,y,u,v] → [x',y',u,v] (chữ); 2: [x,y] → [x',y',sp,z] (mặt cắt).
   */
  const XF_JS = {
    run(kind, src, dst, o, m0, m1, m2, m3, tx, ty, s, z, sp) {
      const n = src.length;
      if (kind === 0) for (let i = 0; i < n; i += 3) { const x = src[i], y = src[i + 1]; dst[o++] = m0 * x + m2 * y + tx; dst[o++] = m1 * x + m3 * y + ty; dst[o++] = s * src[i + 2]; }
      else if (kind === 1) for (let i = 0; i < n; i += 4) { const x = src[i], y = src[i + 1]; dst[o++] = m0 * x + m2 * y + tx; dst[o++] = m1 * x + m3 * y + ty; dst[o++] = src[i + 2]; dst[o++] = src[i + 3]; }
      else for (let i = 0; i < n; i += 2) { const x = src[i], y = src[i + 1]; dst[o++] = m0 * x + m2 * y + tx; dst[o++] = m1 * x + m3 * y + ty; dst[o++] = sp; dst[o++] = z; }
    },
  };
  const rgb = (s) => { const m = /^#?([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(s || ''); const n = m ? parseInt(m[1], 16) : 0xffffff; return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255, m && m[2] ? parseInt(m[2], 16) / 255 : 1]; };

  class GLLayer {
    constructor(gl0) {
      this.ok = false; this.built = null; this.baked = new Map(); this.batches = []; this.tbatches = []; this.bmap = new Map(); this.zOf = new Map(); this.zGone = new Map(); this.hz = 0; this.dead = 0; this.killed = 0; this.stats = {}; this.rest = []; this.loose = new Set(); this.part = new Map(); this.cov = new Map(); this.texs = new Map(); this.stampK = 0;
      if (gl0) { this.gl = gl0; this.init(); return; } // kiểm thử: ngữ cảnh WebGL giả
      if (typeof document === 'undefined') return;
      this.canvas = document.createElement('canvas');
      let gl = null; try { gl = this.canvas.getContext('webgl', { antialias: true, alpha: true, depth: true, stencil: true, premultipliedAlpha: true, preserveDrawingBuffer: true }); } catch (e) { gl = null; }
      if (!gl) return;
      this.gl = gl;
      this.canvas.addEventListener('webglcontextlost', (ev) => { ev.preventDefault(); this.ok = false; this.built = null; this.batches = []; this.tbatches = []; this.baked = new Map(); this.cov = new Map(); this.texs = new Map(); });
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
        const p = link(VSW, FS.replace('varying float v_d;', 'varying float v_d; varying float v_l;').replace('if (u_n > 0) {', 'if (u_n > 0 && !(v_l >= 0.0 && v_l < u_tot)) {')); const g = (n) => gl.getUniformLocation(p, n);
        this.wide = { p, a: gl.getAttribLocation(p, 'a_a'), b: gl.getAttribLocation(p, 'a_b'), c: gl.getAttribLocation(p, 'a_c'), k: g('u_k'), t: g('u_t'), px: g('u_px'), w: g('u_w'), col: g('u_c'), pat: g('u_pat'), n: g('u_n'), tot: g('u_tot') };
        this.corner = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.corner); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, -1, 1, -1, 1, 1, 0, -1, 1, 1, 0, 1]), gl.STATIC_DRAW);
      } catch (err) { this.wide = null; console.warn('WebGL nét dày:', err.message); }
      // vùng tô
      this.fill = null;
      try {
        const p = link(VSZ, FSF); const g = (n) => gl.getUniformLocation(p, n); this.fill = { p, pos: gl.getAttribLocation(p, 'a_p'), d: gl.getAttribLocation(p, 'a_d'), z: gl.getAttribLocation(p, 'a_z'), k: g('u_k'), t: g('u_t'), zn: g('u_zn'), col: g('u_c'), s: g('u_s'), op: g('u_op') };
        const q = link(VSZ, FS); const h = (n) => gl.getUniformLocation(q, n); this.hl = { p: q, pos: gl.getAttribLocation(q, 'a_p'), d: gl.getAttribLocation(q, 'a_d'), z: gl.getAttribLocation(q, 'a_z'), k: h('u_k'), t: h('u_t'), zn: h('u_zn'), col: h('u_c'), hm: h('u_hm'), n: h('u_n'), tot: h('u_tot') };
      } catch (err) { this.fill = null; this.hl = null; console.warn('WebGL vùng tô:', err.message); }
      this.dashW = this.cross = this.img = null;
      try {
        const loc = (p, A, U) => { const o = { p }; for (const a of A) o[a === 'p' ? 'pos' : a] = gl.getAttribLocation(p, 'a_' + a); for (const u of U) o['u' + u] = gl.getUniformLocation(p, 'u_' + u); return o; };
        this.dashW = loc(link(VSP, FS.replace('varying float v_d;', 'varying float v_d; varying float v_l;').replace('if (u_n > 0) {', 'if (u_n > 0 && !(v_l >= 0.0 && v_l < u_tot)) {')), ['p', 'd', 'z'], ['k', 't', 'c', 'pat', 'n', 'tot']);
        this.cross = loc(link(VSC, FS), ['p', 'd'], ['k', 't', 'px', 'c', 'n']); this.img = loc(link(VSI, FSI), ['p', 'uv'], ['k', 't', 'z', 'tex', 'a', 'm']);
      } catch (err) { this.dashW = this.cross = this.img = null; console.warn('WebGL ảnh, điểm:', err.message); }
      // chữ (cần đạo hàm màn hình cho biên SDF)
      this.txt = null;
      if (gl.getExtension('OES_standard_derivatives')) try {
        const p = link(VST, FST); const g = (n) => gl.getUniformLocation(p, n);
        this.txt = { p, pos: gl.getAttribLocation(p, 'a_p'), uv: gl.getAttribLocation(p, 'a_uv'), k: g('u_k'), t: g('u_t'), tex: g('u_tex'), col: g('u_c') };
        ATLASH = Math.max(2048, Math.min(8192, +gl.getParameter(gl.MAX_TEXTURE_SIZE) || 2048)); this.atlas = new Atlas(); this.tex = gl.createTexture(); this.texOn = false; this.texFull = false;
      } catch (err) { this.txt = null; console.warn('WebGL chữ:', err.message); }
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
      this.batches = []; this.tbatches = []; this.bmap = new Map(); this.baked = new Map(); this.built = null; this.killed = 0; this.dead = 0; this.rest = []; this.loose = new Set(); this.part = new Map(); this.cov = new Map(); this._others = null;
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
      const ix = CAD.Spatial.indexOf(doc, list); const B = this.built;
      const cheap = B && this.stats.build < 12; // bản vẽ nhỏ: dựng lại ngay, cung tròn luôn mịn
      const lodOk = B && scale <= B.scale * (cheap ? 1.5 : 4) && scale >= B.scale / (cheap ? 64 : 16); if (cheap && !lodOk) lazy = false;
      const ek = this.editKey(doc); if (B && B.ek !== ek) { this.release(); return this.sync(doc, list, scale, lazy); }
      // lazy (khung nhìn): ra ngoài mức chi tiết thì vẫn vẽ bộ đệm cũ, dựng lại ngầm theo từng lát sau khi ngừng thu phóng
      if (B && B.list === list && B.doc === doc && (lodOk || lazy)) {
        if (!lodOk) this.schedule(doc, list, scale); else if (this._job && !this._job.keep) this.cancelJob();
        if (B.ver === ix.ver) return true;
        const q = ix.lookSince(B.ver), ch = q && this.withLayers(doc, ix, q); // thay đổi chưa rà soát xong sẽ đến ở phiên bản sau (CAD.Spatial.onLate vẽ lại)
        let n = 0; if (ch) for (const e of ch) if (ix.map.has(e)) n++; // số đối tượng phải chia nhỏ lại (hoàn tác: bản cũ chỉ cần tắt)
        if (ch && n <= Math.max(5000, (this.baked.size + this.rest.length) * 0.75) && this.patch(doc, ix, ch)) { B.ver = ix.ver; this._others = null; return true; }
        this.lastWhy = !ch ? 'all' : this.stats.why || 'many';
      }
      this.cancelJob(); this.build(doc, list, scale, ix); this.lastWhy = ''; return true;
    }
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
        this._job = null; if (!this.ok || !this.built || this.built.doc !== doc || this.built.list !== list) return;
        this.lastWhy = 'lod'; this.endBuild(job.run); this.lastWhy = ''; if (this.onBuilt) this.onBuilt();
      };
      job.timer = setTimeout(slice, 150);
    }
    cancelJob() { const J = this._job; if (J) { clearTimeout(J.timer); this._job = null; } }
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
      // mặt cắt giữ số thứ tự cũ theo id (hoàn tác/làm lại thay đối tượng mới cùng id; đối tượng bị xoá: nhớ để hoàn tác trả lại đúng chỗ);
      // mặt cắt mới phải nằm trên mọi mặt cắt đang có
      const zStash = new Map(), byId = new Map(); let hs = this.stats.hsegs || 0; // byId: bản cũ của đối tượng bị thay (hoàn tác) hoặc xoá
      const cur = [], olds = []; // cur: đối tượng còn trong bản vẽ { en, r: dãy khoảng cũ }; olds: mọi dãy khoảng cũ (mỗi bảng chỉ tra một lần: hàng vạn đối tượng)
      for (const e of ch) {
        const z = this.zOf.size ? this.zOf.get(e) : null; if (z) { if (e.id != null) { zStash.set(e.id, z.slice()); this.zGone.set(e.id, z.slice()); } this.zOf.delete(e); }
        const r = this.baked.get(e), en = ix.map.get(e); if (en) cur.push({ en, ord: en.ord, r });
        if (!r) continue; olds.push(r);
        if (e.id != null && !en) byId.set(e.id, r);
        for (const x of r) if (x[3].kind === 'hl') hs -= x[2] / 2; // trả lại ngân sách đoạn mẫu của bản cũ
      }
      { let asc = true; for (let i = 1; asc && i < cur.length; i++) asc = cur[i].ord >= cur[i - 1].ord; if (!asc) cur.sort((p, q) => p.ord - q.ord); }
      const fresh = []; // [chủ, số thứ tự mới]
      const zFor = (owner) => {
        let q = owner.id != null ? zStash.get(owner.id) : null;
        if (!q && owner.id != null && this.zGone.has(owner.id)) { q = this.zGone.get(owner.id); this.zGone.delete(owner.id); zStash.set(owner.id, q); }
        if (q && q.length) return q.shift();
        const z = this.hz++; fresh.push(owner); return z;
      };
      const bk = this.baker(doc, 0.25 / B.scale, B.ox, B.oy, zFor, Math.max(0, hs));
      if (this.part.size) for (const e of ch) this.part.delete(e); if (this.cov.size) for (const e of ch) this.cov.delete(e);
      for (const c of cur) { const e = c.en.e; if (this.loose.size) this.loose.delete(e); if (!bk.one(e)) this.loose.add(e); }
      for (const o of bk.zOf.keys()) if (o.id != null) this.zGone.delete(o.id); // còn lại trong zGone: đã xoá hoặc layer đang tắt (hiện lại thì về đúng chỗ)
      if (fresh.length) { // mặt cắt mới vẽ trên cùng: chỉ đúng khi nó đứng sau mọi mặt cắt khác trong thứ tự bản vẽ
        const fs = new Set(fresh); let maxOld = -Infinity, minNew = Infinity;
        for (const o of this.zOf.keys()) if (!fs.has(o)) { const en = ix.map.get(o); if (en && en.ord > maxOld) maxOld = en.ord; }
        for (const o of bk.zOf.keys()) if (!fs.has(o)) { const en = ix.map.get(o); if (en && en.ord > maxOld) maxOld = en.ord; }
        for (const o of fresh) { const en = ix.map.get(o); if (en && en.ord < minNew) minNew = en.ord; }
        if (minNew < maxOld) { this.stats.why = 'order'; return false; }
      }
      // bản mới khớp bản cũ (cùng dãy lô, cùng số đỉnh từng khoảng) → dùng lại chỗ
      // Khoảng rải rác (hàng vạn lần ghi nhỏ) thì tắt + ghi cuối nhanh hơn, và lần sửa sau của cùng nhóm đối tượng thành khoảng liền;
      // chỉ ghi đè rải rác khi đỉnh đã tắt sắp quá mức (khỏi dựng lại).
      const K = ++this.stampK, pairs = []; let runs = 0, k = 0, kAll = 0; // q.k === K: dãy khoảng cũ được dùng lại
      for (const s of [...bk.styles.values(), ...bk.tstyles.values()]) s.to = this.bmap.get(s.key); // lô đích (tra khoá chuỗi một lần cho mỗi lô)
      const fits = (r, q) => { if (!q || !r.length || q.length !== r.length || q.k === K) return false; for (let i = 0; i < r.length; i++) if (r[i][2] !== q[i][2] || q[i][3] !== r[i][0].to) return false; return true; };
      let ci = 0;
      for (const [o, r] of bk.rec) { // bk.rec theo đúng thứ tự cur (thiếu đối tượng Canvas2D vẽ)
        while (cur[ci].en.e !== o) ci++;
        const q = bk.cov.has(o) ? null : cur[ci].r || (byId.size && o.id != null ? byId.get(o.id) : null); // có vùng che: các khoảng con trỏ vào khoảng của chủ → không ghi đè chỗ cũ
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
          if (s.chunks.length > 1) { const f = new Float32Array(s.n * (s.stride || 3)); let o = 0; for (const c of s.chunks) { f.set(c.f.subarray(0, c.n), o); o += c.n; } s.chunks = [{ f, n: o }]; }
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
          const st = s.stride || 3; let n = 0; for (const x of a) n += x[2]; if (n === s.n) continue;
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
        const st = s.stride || 3; let sg = b.segs[b.segs.length - 1];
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
      for (const [owner, r] of bk.rec) { const q = pairs[pi]; pi += 2; if (over && q) { this.baked.set(owner, q); continue; } for (const x of r) { const s = x[0]; x[0] = s.seg; x[1] += s.base; x[3] = s.batch; } this.baked.set(owner, r); }
      for (const [o, z] of bk.zOf) this.zOf.set(o, z);
      for (const [o, xs] of bk.part) this.part.set(o, xs); for (const [o, xs] of bk.cov) this.cov.set(o, xs);
      this.uploadAtlas();
      B.zn = this.hz;
      const st = this.stats; st.patch = Date.now() - t0; st.pBake = t1 - t0; st.pOver = t2 - t1; st.pUp = Date.now() - t2; st.inPlace = inPlace; st.why = ''; st.patched = (st.patched || 0) + cur.length; st.hsegs = bk.hsegOf(); st.dead = this.dead; st.verts = this.totalVerts();
      return true;
    }
    totalVerts() { let n = 0; for (const b of this.batches) n += b.n; for (const b of this.tbatches || []) n += b.n; return n; }
    uploadAtlas() {
      const AT = this.txt ? this.atlas : null; const gl = this.gl; if (!AT || !AT.dirty || !gl) return;
      gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); // nạp atlas lên GPU (kèm mipmap cho chữ nhỏ)
      if (!this.texOn) { this.texOn = true; AT.d0 = 0; gl.texImage2D(gl.TEXTURE_2D, 0, gl.ALPHA, ATLAS, ATLASH, 0, gl.ALPHA, gl.UNSIGNED_BYTE, null); }
      { const y0 = AT.d0 || 0, y1 = Math.min(ATLASH, AT.y + CELLH); AT.d0 = null; gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y0, ATLAS, y1 - y0, gl.ALPHA, gl.UNSIGNED_BYTE, AT.data.subarray(y0 * ATLAS, y1 * ATLAS)); } // chỉ các hàng mới
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      AT.dirty = false;
    }
    /** Bộ chia nhỏ đối tượng thành đỉnh, gom theo kiểu nét (khối nhớ tạm). one(e): false nếu Canvas2D phải vẽ e.
     *  rec: chủ → [[kiểu, đỉnh đầu, số đỉnh], ...] (các khoảng liền nhau của cùng kiểu đã gộp); zFor(chủ): số thứ tự mặt cắt mới */
    baker(doc, tol, ox, oy, zFor, hsegs0) {
      ARC_MAX = (doc.entities || []).length < 5000 ? 4096 : 512;
      const styles = new Map(); const vis = new Map(); const rec = new Map(); const zOf = new Map(), part = new Map(), cov = new Map(); let KR = null; // KR: khoảng đỉnh của đối tượng con đang ghi [khoảng của chủ, lệch, số đỉnh] (khối có vùng che)
      // part: khối lớn → các đối tượng con Canvas2D phải vẽ
      const addRec = (owner, s, start, cnt) => {
        if (!cnt) return; let r = rec.get(owner); if (!r) { r = []; rec.set(owner, r); }
        const l = r[r.length - 1]; if (l && l[0] === s && l[1] + l[2] === start) { if (KR) KR.push([l, l[2], cnt]); l[2] += cnt; } else { const q = [s, start, cnt, null]; r.push(q); if (KR) KR.push([q, 0, cnt]); }
      };
      const NF = doc.fillmode === 0, NFK = NF ? '|nf' : ''; // FILL tắt: mặt cắt ẩn, phần tô chỉ vẽ viền
      const visible = (x) => { if (NF && x.type === 'hatch' && !x.wipe) return false; let v = vis.get(x.layer); if (v === undefined) { v = doc.isVisible(x); vis.set(x.layer, v); } return v; };
      // bảng tra nhiều tầng theo thuộc tính gốc (layer, màu, dạng đường, tỉ lệ, bề dày) → lô: khỏi ghép chuỗi khoá cho từng đối tượng.
      // Kết quả chỉ phụ thuộc các thuộc tính này và LK (trừ lúc sửa khối/REFEDIT: màu mờ theo từng đối tượng → đường thường)
      const sfast = new Map(); const lvl = (m, k) => { let n = m.get(k); if (n === undefined) { n = new Map(); m.set(k, n); } return n; };
      const styleOf = (x) => {
        if (!x.type || doc.edit) return styleSlow(x);
        const m = lvl(lvl(lvl(lvl(lvl(lvl(sfast, LK), x.layer), x.color), x.tr), x.lt), x.lts);
        let s = m.get(x.lw); if (s === undefined) { s = styleSlow(x); m.set(x.lw, s); } return s;
      };
      const styleSlow = (x) => {
        const plain = !x.type; const color = plain ? x.color : doc.paintOf(x), lt = plain ? x.lt : doc.ltOf(x), lts = x.lts || 1, lw = plain ? x.lw : doc.lwOf(x); const key = color + '|' + lt + '|' + lts + '|' + lw + LK;
        let s = styles.get(key); if (!s) { s = { key, color, lt, lts, lw, chunks: [], n: 0, stride: 3, ly: LY }; styles.set(key, s); } return s;
      };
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
      const pushText = (x, owner, color, msk) => {
        const R = richOf(x, msk); if (R === null) return false;
        if (R) {
          const own = color || doc.paintOf(x), pc = (q) => CAD.MText.paint(x, q.col, own, doc); for (const q of R.texts) pushText(q, owner, pc(q));
          for (const l of R.lines) push(styleSlow({ color: pc(l), lt: 'CONTINUOUS', lts: 1, lw: 0 }), [[l.a.x, l.a.y, l.b.x, l.b.y]], owner); return true;
        }
        const SX = CAD.SHX && x.text && x.h > 0 ? CAD.SHX.strokes(x, doc) : null;
        if (SX) { push(styleSlow({ color: color || doc.paintOf(x), lt: 'CONTINUOUS', lts: 1, lw: 0 }), SX, owner); return true; } // phông nét SHX: đường mảnh
        if (!AT || !x.text || !(x.h > 0)) return !!AT && !!x.h; // chữ rỗng: coi như đã vẽ
        color = color || doc.paintOf(x); const key = 't|' + color + LK; let s = tstyles.get(key); if (!s) { s = { key, color, chunks: [], cur: null, n: 0, stride: 4, ly: LY }; tstyles.set(key, s); }
        const start = s.n;
        const ok = textQuads(x, adv, glyph, kern, (ax, ay, bx, by, cx, cy, dx, dy, g) => {
          if (CP) {
            const T = CAD.XClip.clipTris(CP, [ax, ay, g.u0, g.v1, bx, by, g.u1, g.v1, cx, cy, g.u1, g.v0, ax, ay, g.u0, g.v1, cx, cy, g.u1, g.v0, dx, dy, g.u0, g.v0], 4);
            for (let i = 0; i < T.length; i += 4) { T[i] -= ox; T[i + 1] -= oy; }
            let A = s.cur; if (!A || A.n + T.length > A.f.length) { A = { f: new Float32Array(Math.max(T.length, 1 << 12)), n: 0 }; s.chunks.push(A); s.cur = A; }
            A.f.set(T, A.n); A.n += T.length; s.n += T.length / 4; return;
          }
          let A = s.cur; if (!A || A.n + 24 > A.f.length) { A = { f: new Float32Array(Math.min(1 << 21, Math.max(1 << 12, s.n * 4))), n: 0 }; s.chunks.push(A); s.cur = A; }
          const f = A.f; let k = A.n; ax -= ox; bx -= ox; cx -= ox; dx -= ox; ay -= oy; by -= oy; cy -= oy; dy -= oy;
          f[k++] = ax; f[k++] = ay; f[k++] = g.u0; f[k++] = g.v1; f[k++] = bx; f[k++] = by; f[k++] = g.u1; f[k++] = g.v1; f[k++] = cx; f[k++] = cy; f[k++] = g.u1; f[k++] = g.v0;
          f[k++] = ax; f[k++] = ay; f[k++] = g.u0; f[k++] = g.v1; f[k++] = cx; f[k++] = cy; f[k++] = g.u1; f[k++] = g.v0; f[k++] = dx; f[k++] = dy; f[k++] = g.u0; f[k++] = g.v0;
          A.n = k; s.n += 6;
        }, AT.of(x, doc));
        if (!ok) return false;
        addRec(owner, s, start, s.n - start);
        return true;
      };
      const TEXTY = { text: 1, attdef: 1 }; const asText = (x) => (x.type === 'attdef' ? E.attdefText(x) : x);
      // gom đỉnh: [x, y, quãng đường] cho từng cặp đầu–cuối đoạn (GL_LINES)
      const push = (s, polys, owner) => {
        const grow = () => { const a = { f: new Float32Array(Math.min(1 << 20, Math.max(1 << 12, s.n * 3))), n: 0 }; s.chunks.push(a); s.cur = a; return a; }; // khối nhớ lớn dần
        let arr = s.cur || grow();
        const start = s.n; if (CP) polys = CAD.XClip.clipFlat(CP, polys);
        for (const P of polys) {
          let d = P.length === 4 ? -Math.hypot(P[2] - P[0], P[3] - P[1]) : 0; // đoạn thẳng đơn: quãng đường −L…0 để bộ vẽ biết độ dài (xem VSW)
          for (let i = 0; i + 3 < P.length; i += 2) {
            const x0 = P[i] - ox, y0 = P[i + 1] - oy, x1 = P[i + 2] - ox, y1 = P[i + 3] - oy; const L = Math.hypot(x1 - x0, y1 - y0);
            if (arr.n + 6 > arr.f.length) arr = grow();
            const f = arr.f; let k = arr.n; f[k++] = x0; f[k++] = y0; f[k++] = d; d += L; f[k++] = x1; f[k++] = y1; f[k++] = d; arr.n = k; s.n += 2;
          }
        }
        addRec(owner, s, start, s.n - start); // [bộ đệm, đỉnh đầu, số đỉnh]
      };
      // đỉnh thô [x, y, d] (vùng tô: d = khoảng cách mẫu; đường mẫu mặt cắt: d = khoảng cách mẫu)
      const kindStyle = (kind, color) => { const key = kind + '|' + color + LK; let s = styles.get(key); if (!s) { s = { key, kind, color, lt: 'CONTINUOUS', lts: 1, lw: 0, chunks: [], n: 0, stride: 4, ly: LY }; styles.set(key, s); } return s; };
      const vtx0 = (s, x, y, d, z) => { // [x, y, d, thứ tự]
        let A = s.cur; if (!A || A.n + 4 > A.f.length) { A = { f: new Float32Array(Math.min(1 << 20, Math.max(1 << 12, s.n * 4))), n: 0 }; s.chunks.push(A); s.cur = A; }
        const f = A.f; f[A.n++] = x - ox; f[A.n++] = y - oy; f[A.n++] = d; f[A.n++] = z; s.n++;
      };
      const vtxs = (s, T, d, z) => { // như vtx cho từng điểm [x, y] của T, ghi liền một khối (cùng giá trị)
        const nv = T.length >> 1, need = nv * 4;
        let A = s.cur; if (!A || A.n + need > A.f.length) { A = { f: new Float32Array(Math.max(need, Math.min(1 << 20, Math.max(1 << 12, s.n * 4)))), n: 0 }; s.chunks.push(A); s.cur = A; }
        const f = A.f; let k = A.n; for (let i = 0; i < T.length; i += 2) { f[k++] = T[i] - ox; f[k++] = T[i + 1] - oy; f[k++] = d; f[k++] = z; } A.n = k; s.n += nv;
      };
      const mark = (s, start, owner) => addRec(owner, s, start, s.n - start);
      const FILL = !!this.fill;
      // Mặt cắt: vùng (chẵn–lẻ) chia hình thang → tam giác; đường mẫu cắt sẵn theo vùng. Bỏ qua (Canvas2D vẽ): gradient, biên quá nhiều đỉnh, mẫu quá dày
      const H = CAD.Hatch; const HSEG_MAX = 3e6; const self = { hsegs: hsegs0 };
      const prepHatch = (h) => {
        if (!FILL || (h.grad && !this.img) || h.wipe || !h.loops || !h.loops.length) return null; // vùng che: Canvas2D vẽ màu nền
        const pls = H.polys(h); let np = 0; for (const p of pls) np += p.length; if (!np || np > 200000) return null;
        const tri = fillTris(pls); if (h.grad) { const g = H.gradSpec(h); if (g) return { tri, sp: 0, segs: null, g }; }
        if (H.isSolid(h)) return { tri, sp: 0, segs: null };
        const sp = Math.min(H.minSpacing(h), 1e30); if (!(sp > 0)) return null;
        const segs = patSegs(h, pls); if (!segs || self.hsegs + segs.length / 4 > HSEG_MAX) return null;
        self.hsegs += segs.length / 4; return { tri, sp, segs };
      };
      const putHatch = (h, job, owner) => {
        if (job.g) { putGrad(h, job, owner); return; }
        const color = doc.paintOf(h); const z = zFor(owner); let zs = zOf.get(owner); if (!zs) { zs = []; zOf.set(owner, zs); } zs.push(z);
        if (CP) job = { tri: CAD.XClip.clipTris(CP, job.tri, 2), sp: job.sp, segs: job.segs ? CAD.XClip.clipSegs(CP, job.segs) : null };
        if (job.tri.length) { const s = kindStyle('f', color), st = s.n; vtxs(s, job.tri, job.sp, z); mark(s, st, owner); }
        if (job.segs && job.segs.length) { const s = kindStyle('hl', color), st = s.n; vtxs(s, job.segs, job.sp, z); mark(s, st, owner); }
      };
      /** Lô ảnh / gradient: mỗi đối tượng một lô riêng (thứ tự chồng z, độ đục a). uv: điểm thế giới → toạ độ ảnh */
      const putTex = (owner, T, uv, src) => {
        if (CP) T = CAD.XClip.clipTris(CP, T, 2); if (!T.length) return; const z = zFor(owner); let zs = zOf.get(owner); if (!zs) { zs = []; zOf.set(owner, zs); } zs.push(z);
        let n = 0, key; do { key = 'tex|' + src.key + '|' + (owner.id == null ? 'x' : owner.id) + '|' + n++ + LK; } while (styles.has(key));
        const s = { key, kind: 'tex', src, z, color: '#ffffff', lt: 'CONTINUOUS', lts: 1, lw: 0, chunks: [], n: 0, stride: 4, ly: LY }; styles.set(key, s);
        const f = new Float32Array(T.length * 2); let k = 0; for (let i = 0; i < T.length; i += 2) { const q = uv(T[i], T[i + 1]); f[k++] = T[i] - ox; f[k++] = T[i + 1] - oy; f[k++] = q[0]; f[k++] = q[1]; }
        s.chunks.push({ f, n: k }); s.n = k / 4; addRec(owner, s, 0, s.n);
      };
      const putGrad = (h, job, owner) => {
        const g = job.g, c = doc.edit && doc.isDimmed(h) ? doc.colorOf(h) : null, st = c ? [[0, c], [1, c]] : g.stops, key = 'g' + JSON.stringify(st), a = 1 - doc.trOf(h) / 100;
        const src = { key, a, rad: g.kind === 'rad', op: a >= 1, make: () => { const cv = document.createElement('canvas'); cv.width = 256; cv.height = 1; const x = cv.getContext('2d'), G0 = x.createLinearGradient(0, 0, 256, 0); for (const [t, q] of st) G0.addColorStop(t, q); x.fillStyle = G0; x.fillRect(0, 0, 256, 1); return cv; } };
        if (src.rad) { const r = Math.max(g.r, 1e-9); putTex(owner, job.tri, (x, y) => [(x - g.c.x) / r, (y - g.c.y) / r], src); return; }
        const dx = g.p1.x - g.p0.x, dy = g.p1.y - g.p0.y, L = dx * dx + dy * dy || 1; putTex(owner, job.tri, (x, y) => [((x - g.p0.x) * dx + (y - g.p0.y) * dy) / L, 0.5], src);
      };
      const I = CAD.Image;
      const prepImg = (x) => { const r = I.get(x, doc), on = r.st === 'ok' && (x.fl == null || !!(x.fl & 1)); return !this.img || (on && (r.w > IMG_MAX || r.h > IMG_MAX || typeof document === 'undefined')) ? null : { r, on }; };
      const imgId = (o) => { const m = GLLayer.ids || (GLLayer.ids = new WeakMap()); if (!m.has(o)) m.set(o, (GLLayer.idn = (GLLayer.idn || 0) + 1)); return m.get(o); };
      const putImg = (x, j, owner) => {
        const { r, on } = j;
        if (on) {
          const f = I.filterOf(x), po = (v) => Math.min(IMG_MAX, Math.pow(2, Math.ceil(Math.log2(Math.max(1, v))))), a = (1 - Math.min(100, x.fd > 0 ? x.fd : 0) / 100) * (1 - doc.trOf(x) / 100), D = x.u.x * x.v.y - x.u.y * x.v.x;
          const src = { key: 'i' + imgId(r.img) + '|' + f, a, rad: false, op: a >= 1 && /jpe?g|bmp/.test(r.mime || ''), make: () => { const cv = document.createElement('canvas'); cv.width = po(r.w); cv.height = po(r.h); const c = cv.getContext('2d'); if (f) c.filter = f; c.imageSmoothingQuality = 'high'; c.drawImage(r.img, 0, 0, cv.width, cv.height); return cv; } };
          putTex(owner, fillTris(I.polys(x)), (X, Y) => { const qx = X - x.p.x, qy = Y - x.p.y; return [(qx * x.v.y - qy * x.v.x) / D / x.px.x, 1 - (x.u.x * qy - x.u.y * qx) / D / x.px.y]; }, src);
        }
        if (!on || I.frameOf(doc) !== 0) { const o = I.outline(x), P = []; for (const q of [...o, o[0]]) P.push(q.x, q.y); push(styleOf(x), [P], owner); }
        if (!on && r.st !== 'wait') { const D = I.dims(x), s = I.nameOf(x.path), h = Math.min(D.h * 0.2, D.w / Math.max(4, s.length * 0.9)); if (h > 0) pushText({ type: 'text', layer: x.layer, p: I.at(x, x.px.x / 2, x.px.y / 2), h, rot: D.rot, text: s, ha: 1, va: 2 }, owner, doc.paintOf(x)); }
      };
      /** Đối tượng che (WIPEOUT, MTEXT có nền, ảnh): chuẩn bị; null: GPU không vẽ được */
      const prepCover = (x) => {
        if (!FILL || doc.trOf(x) && x.wipe) return null; if (x.type === 'image') { const j = prepImg(x); return j && { img: j, pls: I.polys(x) }; } if (x.wipe) return { pls: H.polys(x), col: null, al: 1 };
        if (richOf(x, true) === null || !AT || !AT.of(x, doc).glyphsOk(x.text)) return null; const M = CAD.MText.mask(x, doc); return { txt: true, pls: M ? M.polys : [], col: M && M.col != null ? CAD.MText.paint(x, M.col, doc.paintOf(x), doc) : null, al: M && M.al < 1 ? M.al : 1 };
      };
      const putCover = (x, j, owner) => {
        let T = j.pls.length ? fillTris(j.pls) : []; if (CP) T = CAD.XClip.clipTris(CP, T, 2); const k0 = KR; KR = [];
        if (T.length) { const s = kindStyle('cov', ''), st = s.n; vtxs(s, T, 0, 0); mark(s, st, owner); } const fill = KR; KR = [];
        if (j.img) putImg(x, j.img, owner); else if (j.txt) pushText(x, owner, undefined, true); else if (doc.wipeFrame !== 0) push(styleOf(x), x.loops.map((L) => { const P = []; for (const q of [...L, L[0]]) P.push(q.x, q.y); return P; }), owner);
        const own = KR; KR = k0; return { x, img: !!j.img, col: j.col == null ? null : rgb(j.col), al: j.al == null ? 1 : j.al, fill, own, ly: LY };
      };
      const boxOf = (x) => CAD.Blocks.childBox(x, doc), hitB = (p, q) => !(p.maxx < q.minx || p.minx > q.maxx || p.maxy < q.miny || p.miny > q.maxy);
      /** items: [đối tượng con, khoảng đỉnh, bản ghi che | null] theo thứ tự → vùng che + các con đứng sau chồng lên nó */
      const setCov = (e, items) => { const L = []; items.forEach(([x, , c], i) => { if (!c) return; const b = e === x ? E.bbox(x, doc) : boxOf(x), tops = []; for (let k = i + 1; k < items.length; k++) if (!items[k][2] && hitB(boxOf(items[k][0]), b)) tops.push(...items[k][1]); L.push(Object.assign(c, { e, box: b, tops })); }); if (L.length) cov.set(e, L); };
      // SOLID, điểm, khung nhìn, khung tên
      const putTris = (x, T, owner) => { if (CP) T = CAD.XClip.clipTris(CP, T, 2); if (T.length) { const s = kindStyle('f', doc.paintOf(x)), st = s.n; vtxs(s, T, 0, -1); mark(s, st, owner); } };
      const solidTris = (x) => { const p = E.solidPts(x), T = []; for (let i = 2; i < p.length; i++) T.push(p[0].x, p[0].y, p[i - 1].x, p[i - 1].y, p[i].x, p[i].y); return T; };
      const ringOf = (P) => { const o = []; for (const q of [...P, P[0]]) o.push(q.x, q.y); return o; };
      const MISC = { solid: 1, point: 1, vport: 1, tblock: 1 };
      const prepMisc = (x) => { if (x.type === 'solid') return FILL ? 1 : null; if (x.type === 'point') return this.cross ? 1 : null; if (x.type === 'vport') return 1; if (!FILL || !AT) return null; const g = CAD.Layout.tblockGeom(x, doc); return g.texts.every((t) => !t.s || AT.of({ style: t.style }, doc).glyphsOk(t.s)) ? g : null; };
      const putMisc = (x, g, owner) => {
        const hair = (o) => styleSlow({ color: doc.paintOf(x), lt: 'CONTINUOUS', lts: 1, lw: 0, ...o });
        if (x.type === 'solid') { if (NF) push(styleOf(Object.assign(thinOf(x), { lt: 'CONTINUOUS' })), [ringOf(E.solidPts(x))], owner); else putTris(x, solidTris(x), owner); return; }
        if (x.type === 'point') { if (CP && !x.clipP.every((R) => CAD.XClip.keepsAll([R], x.p))) return; const s = kindStyle('pt', doc.paintOf(x)), st = s.n; for (let k = 0; k < 4; k++) vtx0(s, x.p.x, x.p.y, k, 0); mark(s, st, owner); return; }
        if (x.type === 'vport') { push(styleOf(x), [ringOf(CAD.Layout.vportOutline(x))], owner); return; }
        const T = []; for (const l of g.lines) /* bề dày theo mm giấy */ { const [a, b] = l, w = (l.thick ? 0.5 : 0.18) / 2, L = G.dist(a, b); if (!(L > 0)) continue; const nx = -(b.y - a.y) / L * w, ny = (b.x - a.x) / L * w; T.push(a.x + nx, a.y + ny, a.x - nx, a.y - ny, b.x - nx, b.y - ny, a.x + nx, a.y + ny, b.x - nx, b.y - ny, b.x + nx, b.y + ny); }
        push(hair(), g.lines.map(([a, b]) => [a.x, a.y, b.x, b.y]), owner); putTris(x, T, owner); const col = doc.paintOf(x); for (const t of g.texts) pushText({ p: t.p, rot: t.rot, text: t.s, h: t.h, ha: t.ha, va: t.va, wf: t.wf, style: t.style }, owner, col);
      };
      // Kích thước / dung sai hình học: đường, cung, mũi tên (tam giác / chấm), chữ
      const prepDim = (x) => {
        if (!AT || !FILL) return null;
        const g = x.type === 'fcf' ? CAD.Tol.fcfGeom(x) : E.dimGeom(x, E.dimSt(doc, x));
        for (const q of g.texts) if (q.s && !AT.of({ style: q.style }, doc).glyphsOk(q.s)) return null;
        return g;
      };
      const putDim = (x, g0, owner) => { for (const g of E.dimGroups(x, g0, doc, doc.paintOf(x))) putDim1(x, g, owner, g.color); };
      const putDim1 = (x, g, owner, color) => {
        const s = styleOf({ color, lt: 'CONTINUOUS', lts: 1, lw: doc.lwOf(x) });
        const polys = g.lines.map((l) => [l[0].x, l[0].y, l[1].x, l[1].y]);
        for (const a of g.arcs) { const P = []; arcPts(P, a.c, a.r, a.a1, G.sweep(a.a1, a.a2), tol); polys.push(P); }
        push(s, polys, owner);
        if (NF) push(s, g.arrows.map((a) => { const P = []; if (a.dot) arcPts(P, a.c, a.r, 0, 2 * Math.PI, tol); else for (let i = 0; i < 4; i++) P.push(a.pts[i % 3].x, a.pts[i % 3].y); return P; }), owner);
        else if (g.arrows.length) {
          const f = kindStyle('f', color), st = f.n; const Z = -1; // mũi tên kích thước: trên mọi mặt cắt
          const T = CP ? [] : null; const vtx = T ? (_s, x, y) => T.push(x, y) : vtx0;
          for (const a of g.arrows) {
            if (a.dot) { const n = 16; for (let i = 0; i < n; i++) { const t0 = 2 * Math.PI * i / n, t1 = 2 * Math.PI * (i + 1) / n; vtx(f, a.c.x, a.c.y, 0, Z); vtx(f, a.c.x + a.r * Math.cos(t0), a.c.y + a.r * Math.sin(t0), 0, Z); vtx(f, a.c.x + a.r * Math.cos(t1), a.c.y + a.r * Math.sin(t1), 0, Z); } }
            else for (let i = 0; i < 3; i++) vtx(f, a.pts[i].x, a.pts[i].y, 0, Z);
          }
          if (T) for (let i = 0, V = CAD.XClip.clipTris(CP, T, 2); i < V.length; i += 2) vtx0(f, V[i], V[i + 1], 0, Z);
          mark(f, st, owner);
        }
        for (const q of g.texts) pushText({ p: q.p, rot: q.rot, text: q.s, h: q.h, ha: q.ha, va: q.va, wf: q.wf, style: q.style }, owner, color);
      };
      const DIMS = { dim: 1, fcf: 1 };
      // Đa tuyến có bề rộng: phần tô (tam giác) + tim nét mảnh. Dạng đường đứt: chiều dài nét phụ thuộc mức thu phóng → Canvas2D vẽ
      const isWide = (x) => x.type === 'pline' && E.PW.has(x);
      const wideOk = (x) => { if (NF) return true; if (!FILL) return false; const L = CAD.LINETYPES[doc.ltOf(x)]; return !(L && L.pat.length) || (L.pat.length <= MAXPAT && !!this.dashW); };
      const dashed = (x) => { const L = CAD.LINETYPES[doc.ltOf(x)]; return !!(L && L.pat.length); };
      /** Phần tô của đa tuyến rộng nét đứt: mỗi cạnh một dải, đỉnh mang quãng đường dọc tim và chiều dài cạnh */
      const putDashW = (x, owner) => {
        const c = doc.paintOf(x), lt = doc.ltOf(x), lts = x.lts || 1, key = 'w|' + c + '|' + lt + '|' + lts + LK; let s = styles.get(key); if (!s) { s = { key, kind: 'w', color: c, lt, lts, lw: 0, chunks: [], n: 0, stride: 4, ly: LY }; styles.set(key, s); }
        const st = s.n; let at = 0; for (const q of E.plineSegs(x)) {
          const [w0, w1] = E.PW.of(x.pts[q.i]), len = q.k === 'L' ? G.dist(q.a, q.b) : q.r * G.sweep(q.a1, q.a2), l = x.ltgen ? -1 : len, o = x.ltgen ? at : 0; at += len; if (!(w0 > 0 || w1 > 0)) continue;
          const row = (t) => { const h = (w0 + (w1 - w0) * t) / 2; if (q.k === 'L') { const nx = -(q.b.y - q.a.y) / len * h, ny = (q.b.x - q.a.x) / len * h, X = q.a.x + (q.b.x - q.a.x) * t, Y = q.a.y + (q.b.y - q.a.y) * t; return [X + nx, Y + ny, X - nx, Y - ny, o + len * t]; } const sw = G.sweep(q.a1, q.a2) * (q.b > 0 ? 1 : -1), a = (q.b > 0 ? q.a1 : q.a2) + sw * t, r0 = Math.max(0, q.r - h), r1 = q.r + h; return [q.c.x + r0 * Math.cos(a), q.c.y + r0 * Math.sin(a), q.c.x + r1 * Math.cos(a), q.c.y + r1 * Math.sin(a), o + len * t]; };
          const n = q.k === 'L' ? 1 : nArc(q.r + Math.max(w0, w1) / 2, G.sweep(q.a1, q.a2), tol); let p = row(0); for (let k = 1; k <= n; k++) { const r = row(k / n); for (const [f, i] of [[p, 0], [p, 2], [r, 2], [p, 0], [r, 2], [r, 0]]) vtx0(s, f[i], f[i + 1], f[4], l); p = r; }
        }
        mark(s, st, owner);
      };
      const wideTris = (x) => { const T = []; for (const P of E.PW.polys(x)) for (let i = 2; i < P.length; i++) T.push(P[0].x, P[0].y, P[i - 1].x, P[i - 1].y, P[i].x, P[i].y); return T; };
      const thinOf = (x) => ({ type: 'line', layer: x.layer, color: doc.edit && doc.isDimmed(x) ? doc.colorOf(x) : x.color, tr: x.tr, lt: x.lt, lts: x.lts, lw: 0 });
      const putLine = (x, owner) => {
        if (!isWide(x)) { push(styleOf(x), tess(x, tol), owner); return; }
        if (NF) { push(styleOf(Object.assign(thinOf(x), { lt: 'CONTINUOUS' })), E.PW.outline(x).map(([a, b]) => [a.x, a.y, b.x, b.y]), owner); return; }
        push(styleOf(thinOf(x)), tess(x, tol), owner); if (dashed(x)) { putDashW(x, owner); return; } let T = wideTris(x); if (CP) T = CAD.XClip.clipTris(CP, T, 2);
        if (T.length) { const s = kindStyle('f', doc.paintOf(x)), st = s.n; vtxs(s, T, 0, -1); mark(s, st, owner); }
      };
      /* Khối chèn nhiều lần: chia nét định nghĩa khối MỘT lần (toạ độ khối, theo mức chi tiết), mỗi bản chèn chỉ biến đổi đỉnh
         (xoay + co giãn đều + dời — phép đồng dạng giữ đúng quãng đường nét đứt, chữ, mật độ mẫu mặt cắt). Lớp "0" / BYBLOCK
         giải theo bản chèn như CAD.Blocks.expand. Bản chèn lật, co giãn không đều, thuộc tính, khối động, mảng: đường cũ. */
      const BC = this.blockCache(doc, AT);
      const instOf = (e) => {
        if (!CAD.GL.INST) return null;
        const sx = e.sx == null ? 1 : e.sx, sy = e.sy == null ? 1 : e.sy;
        const as = Math.abs(sx); if (!(as > 0) || Math.abs(as - Math.abs(sy)) > 1e-9 * as || e.dyn || e.clip || e.xatts || e.attPos || e.attFit || (e.atts && Object.keys(e.atts).length) || (e.cols > 1) || (e.rows > 1)) return null;
        const blk = doc.blocks && doc.blocks[String(e.name).toUpperCase()]; /* khối lưu theo tên HOA, như CAD.Blocks */ if (!blk || CAD.Blocks.isDyn(blk)) return null;
        const lv = Math.floor(Math.log2(tol / as)); // mức chi tiết trong toạ độ khối (lũy thừa 2, mịn hơn hoặc bằng yêu cầu)
        const key = e.name + '|' + lv + '|' + (doc.blockVer || 0) + '|' + CAD.Blocks.attMode(doc) + NFK;
        let B = BC.get(key); if (B !== undefined) return B;
        B = bakeBlock(e.name, Math.pow(2, lv)); BC.set(key, B);
        return B && B.texts.length && sx * sy < 0 ? null : B; // lật gương có chữ: chữ không lật theo (đường cũ)
      };
      const descKey = (x) => x.layer + '\x01' + x.color + '\x01' + x.tr + '\x01' + x.lt + '\x01' + (x.lts || 1) + '\x01' + x.lw;
      // phần không phụ thuộc mức chi tiết (đoạn thẳng, đa tuyến không cung, chữ, mặt cắt) tính MỘT lần cho mỗi định nghĩa;
      // đường cong chia nét lại theo từng mức. null: khối có đối tượng GPU không vẽ được → đường cũ
      const segsOf = (a, P) => { let d = P.length === 4 ? -Math.hypot(P[2] - P[0], P[3] - P[1]) : 0; for (let i = 0; i + 3 < P.length; i += 2) { const L = Math.hypot(P[i + 2] - P[i], P[i + 3] - P[i + 1]); a.push(P[i], P[i + 1], d, P[i + 2], P[i + 3], d + L); d += L; } }; // đoạn thẳng đơn: −L…0 (xem VSW)
      const straight = (x) => x.type === 'line' || (x.type === 'pline' && !(x.pts || []).some((q, i) => q.b && (i < x.pts.length - 1 || x.closed)));
      const baseOf = (name) => {
        const key = 'b|' + name + '|' + (doc.blockVer || 0) + '|' + CAD.Blocks.attMode(doc) + NFK;
        let S = BC.get(key); if (S !== undefined) return S;
        const id = { type: 'insert', name, p: { x: 0, y: 0 }, sx: 1, sy: 1, rot: 0, layer: '0', color: 'BYBLOCK', tr: 'BYBLOCK', lt: 'BYBLOCK', lw: -2 };
        const xs = CAD.Leader.flat(CAD.Blocks.expand(id, doc), doc); S = null;
        if (xs.length) {
          const lines = new Map(), texts = new Map(), hatches = [], curves = [], wides = []; let hs = 0, bad = false;
          const grp = (m, x) => { const k = descKey(x); let g = m.get(k); if (!g) { g = { x: { type: 'line', layer: x.layer, color: x.color, tr: x.tr, lt: x.lt, lts: x.lts || 1, lw: x.lw }, a: [] }; m.set(k, g); } return g.a; };
          for (const x of xs) {
            const xt = x.type; if (x.clipP) { bad = true; break; } // khối con có vùng cắt XCLIP: đường cũ
            if (NF && xt === 'hatch' && !x.wipe) continue;
            if (NF && isWide(x)) { const a = grp(lines, Object.assign(thinOf(x), { lt: 'CONTINUOUS' })); for (const [p, q] of E.PW.outline(x)) segsOf(a, [p.x, p.y, q.x, q.y]); continue; }
            if (isWide(x)) { // bề rộng theo khối, dạng đường xét theo từng bản chèn (emitInst)
              if (!FILL) { bad = true; break; } wides.push({ x: thinOf(x), tri: Float64Array.from(wideTris(x)) }); const y = Object.assign({}, x, { lw: 0 }); if (straight(x)) { const a = grp(lines, y); for (const P of tess(x, 1)) segsOf(a, P); } else curves.push(y);
            } else if (xt === 'solid' && FILL && !NF) wides.push({ x: Object.assign(thinOf(x), { lt: 'CONTINUOUS', sld: 1 }), tri: Float64Array.from(solidTris(x)) });
            else if (SIMPLE[xt]) { if (straight(x)) { const a = grp(lines, x); for (const P of tess(x, 1)) segsOf(a, P); } else curves.push(x); }
            else if (TEXTY[xt]) {
              const RT = richOf(asText(x)); if (RT === null) { bad = true; break; }
              if (RT) { // từng đoạn theo màu riêng
                const of = (q) => (q.col == null || q.col === 'BYBLOCK' ? x : Object.assign({}, x, { color: q.col })); for (const l of RT.lines) segsOf(grp(lines, Object.assign({}, of(l), { lt: 'CONTINUOUS' })), [l.a.x, l.a.y, l.b.x, l.b.y]);
                for (const q of RT.texts) { const SQ = CAD.SHX && CAD.SHX.strokes(q, doc); if (SQ) { const a = grp(lines, Object.assign({}, of(q), { lt: 'CONTINUOUS' })); for (const P of SQ) segsOf(a, P); } else { const a = grp(texts, of(q)); textQuads(q, adv, glyph, kern, (ax, ay, bx, by, cx, cy, dx, dy, g) => { a.push(ax, ay, g.u0, g.v1, bx, by, g.u1, g.v1, cx, cy, g.u1, g.v0, ax, ay, g.u0, g.v1, cx, cy, g.u1, g.v0, dx, dy, g.u0, g.v0); }, AT.of(q, doc)); } }
                continue;
              }
              const tx = asText(x); const SX = CAD.SHX && tx.text && tx.h > 0 ? CAD.SHX.strokes(tx, doc) : null;
              if (SX) { const a = grp(lines, Object.assign({}, x, { lt: 'CONTINUOUS' })); for (const P of SX) segsOf(a, P); continue; } // phông nét SHX
              if (!AT) { bad = true; break; } if (!tx.text || !(tx.h > 0)) continue;
              const a = grp(texts, x);
              const ok = textQuads(tx, adv, glyph, kern, (ax, ay, bx, by, cx, cy, dx, dy, g) => { a.push(ax, ay, g.u0, g.v1, bx, by, g.u1, g.v1, cx, cy, g.u1, g.v0, ax, ay, g.u0, g.v1, cx, cy, g.u1, g.v0, dx, dy, g.u0, g.v0); }, AT.of(tx, doc));
              if (!ok) { bad = true; break; }
            } else if (xt === 'hatch') {
              const j = prepHatch(x); if (!j || j.g) { bad = true; break; }
              const ns = j.segs ? j.segs.length / 4 : 0; hs += ns; self.hsegs -= ns; // ngân sách tính theo từng bản chèn (emitInst)
              hatches.push({ x: { type: 'hatch', layer: x.layer, color: x.color, tr: x.tr, lt: x.lt, lts: 1, lw: x.lw }, tri: Float64Array.from(j.tri), segs: j.segs ? Float64Array.from(j.segs) : null, sp: j.sp });
            } else { bad = true; break; } // kích thước, chữ nhiều dòng... trong khối: đường cũ
          }
          if (!bad) S = { lines, texts: [...texts.values()].map((g) => ({ x: g.x, f: Float64Array.from(g.a) })), hatches, curves, wides, hs };
        }
        BC.set(key, S); return S;
      };
      const bakeBlock = (name, ltol) => {
        const S = baseOf(name); if (!S) return null;
        const lines = new Map(); for (const [k, g] of S.lines) lines.set(k, { x: g.x, a: g.a.slice() });
        for (const x of S.curves) { const k = descKey(x); let g = lines.get(k); if (!g) { g = { x: { type: 'line', layer: x.layer, color: x.color, tr: x.tr, lt: x.lt, lts: x.lts || 1, lw: x.lw }, a: [] }; lines.set(k, g); } for (const P of tess(x, ltol)) segsOf(g.a, P); }
        return { lines: [...lines.values()].map((g) => ({ x: g.x, f: Float64Array.from(g.a) })), texts: S.texts, hatches: S.hatches, wides: S.wides, hs: S.hs };
      };
      // giải thuộc tính con theo bản chèn (lớp 0 → lớp bản chèn, BYBLOCK → của bản chèn)
      const resolve = (x, e, type) => ({ type, layer: x.layer === '0' ? e.layer : x.layer, color: x.color === 'BYBLOCK' ? e.color : x.color, tr: x.tr === 'BYBLOCK' ? e.tr : x.tr, lt: x.lt === 'BYBLOCK' ? e.lt : x.lt, lts: x.lts, lw: x.lw === -2 ? e.lw : x.lw });
      const XF = XF_JS; // (vòng lặp ngắn trên dữ liệu đã có sẵn trong JS: chép sang WASM rồi chép về còn chậm hơn)
      const emitInst = (e, B) => {
        if (B.hs && self.hsegs + B.hs > HSEG_MAX) return false;
        const wds = B.wides.map((g) => ({ x: Object.assign(resolve(g.x, e, 'line'), { sld: g.x.sld }), tri: g.tri })); if (wds.some((g) => visible(g.x) && !g.x.sld && (!wideOk(g.x) || dashed(g.x)))) return false;
        const sx = e.sx == null ? 1 : e.sx, sy = e.sy == null ? 1 : e.sy, r = e.rot || 0, co = Math.cos(r), si = Math.sin(r);
        const m0 = sx * co, m1 = sx * si, m2 = -sy * si, m3 = sy * co, s0 = Math.abs(sx); const tx = e.p.x - ox, ty = e.p.y - oy; // xoay·co giãn (có thể lật)
        const put = (s, src, stride, kind, z, sp) => { // ghi đỉnh đã biến đổi vào cuối lô s
          const nv = src.length / stride; const need = nv * (kind === 2 ? 4 : stride);
          let A = s.cur; if (!A || A.n + need > A.f.length) { A = { f: new Float32Array(Math.min(1 << 21, Math.max(1 << 12, s.n * (s.stride || 3), need))), n: 0 }; if (A.f.length < need) A.f = new Float32Array(need); s.chunks.push(A); s.cur = A; }
          const st = s.n; XF.run(kind, src, A.f, A.n, m0, m1, m2, m3, tx, ty, s0, z || 0, sp || 0); A.n += need; s.n += nv; return st;
        };
        for (const g of B.lines) { const x = resolve(g.x, e, 'line'); if (!visible(x)) continue; setLay(e.layer, x.layer); const s = styleOf(x); addRec(e, s, put(s, g.f, 3, 0), g.f.length / 3); }
        for (const g of B.texts) {
          const x = resolve(g.x, e, 'text'); if (!visible(x)) continue; setLay(e.layer, x.layer); const color = doc.paintOf(x); const key = 't|' + color + LK;
          let s = tstyles.get(key); if (!s) { s = { key, color, chunks: [], cur: null, n: 0, stride: 4, ly: LY }; tstyles.set(key, s); }
          addRec(e, s, put(s, g.f, 4, 1), g.f.length / 4);
        }
        for (const h of B.hatches) {
          const x = resolve(h.x, e, 'hatch'); if (!visible(x)) continue; setLay(e.layer, x.layer);
          const color = doc.paintOf(x); const z = zFor(e); let zs = zOf.get(e); if (!zs) { zs = []; zOf.set(e, zs); } zs.push(z);
          if (h.tri.length) { const s = kindStyle('f', color); addRec(e, s, put(s, h.tri, 2, 2, z, h.sp * s0), h.tri.length / 2); }
          if (h.segs && h.segs.length) { const s = kindStyle('hl', color); addRec(e, s, put(s, h.segs, 2, 2, z, h.sp * s0), h.segs.length / 2); }
        }
        for (const g of wds) { if (!visible(g.x) || !g.tri.length) continue; setLay(e.layer, g.x.layer); const s = kindStyle('f', doc.paintOf(g.x)); addRec(e, s, put(s, g.tri, 2, 2, -1, 0), g.tri.length / 2); }
        self.hsegs += B.hs;
        return true;
      };
      const cnt = { ents: 0, skipped: 0, texts: 0, hatches: 0, dims: 0 }; // ents: số đối tượng đưa lên GPU
      const done = (e) => { if (!rec.has(e)) rec.set(e, []); cnt.ents++; return true; };
      /** until: hạn giờ (dựng ngầm): khối lớn chưa xong thì trả về undefined, gọi tiếp cont(hạn mới) */
      const api = { cont: null };
      const one = (e, until) => {
        const t = e.type; setLay(e.layer, e.layer);
        if (t === 'mleader' || ((e.ldr || e.af) && t === 'pline')) { const P = CAD.Leader.parts(e, doc); if (P) { if (!visible(e)) return false; const J = P.map((x) => (DIMS[x.type] ? prepDim(x) : SIMPLE[x.type] ? !isWide(x) || wideOk(x) : TEXTY[x.type] && AT ? !x.text || (richOf(asText(x)) !== null && AT.of(asText(x), doc).glyphsOk(asText(x).text)) : null)); if (J.some((j) => !j)) return false; P.forEach((x, i) => (DIMS[x.type] ? putDim(x, J[i], e) : TEXTY[x.type] ? pushText(asText(x), e) : putLine(x, e))); return done(e); } }
        if (SIMPLE[t]) { if (!visible(e) || (isWide(e) && !wideOk(e))) return false; putLine(e, e); return done(e); }
        if (covers(e)) { if (!visible(e)) return false; const j = prepCover(e); if (!j) return false; const c = putCover(e, j, e); setCov(e, [[e, [], c]]); return done(e); }
        if (MISC[t]) { if (!visible(e)) return false; const g = prepMisc(e); if (!g) return false; putMisc(e, g, e); return done(e); }
        if (TEXTY[t]) { if (visible(e) && pushText(asText(e), e)) { cnt.texts++; return done(e); } return false; } // không có atlas: chỉ chữ phông nét SHX
        if (t === 'hatch' && visible(e)) { const j = prepHatch(e); if (!j) return false; putHatch(e, j, e); cnt.hatches++; return done(e); }
        if (DIMS[t] && visible(e)) { const g = prepDim(e); if (!g) return false; putDim(e, g, e); cnt.dims++; return done(e); }
        if (t === 'insert' && e.ole && doc.trOf(e)) return false; // OLE trong suốt: Canvas2D vẽ cả nhóm rồi mới pha
        if (t === 'insert' && visible(e)) {
          const B = doc.edit && doc.isDimmed(e) ? null : instOf(e); if (B && emitInst(e, B)) return done(e);
          let xs = CAD.Leader.flat(CAD.Blocks.expand(e, doc), doc); if (doc.edit && doc.isDimmed(e)) xs = xs.map((x) => Object.assign({}, x, { color: doc.colorOf(e), lt: 'CONTINUOUS', lw: 0, tr: 0 })); // đang sửa khối khác: cả tham chiếu một màu mờ
          if (!xs.length) { cnt.skipped++; return false; }
          // mọi đối tượng con đều phải đưa lên GPU được (chuẩn bị trước, chưa ghi đỉnh nào)
          const jobs = [];
          const prep = (x) => {
            const xt = x.type; let j = null;
            if (SIMPLE[xt]) j = isWide(x) && (!wideOk(x) || (x.clipP && dashed(x))) ? null : 1; else if (covers(x)) j = prepCover(x); else if (MISC[xt]) j = prepMisc(x); else if (AT && TEXTY[xt]) j = !x.text || (AT.of(asText(x), doc).glyphsOk(asText(x).text) && richOf(asText(x)) !== null) ? 1 : null;
            else if (xt === 'hatch') j = prepHatch(x); else if (DIMS[xt]) j = prepDim(x);
            return j;
          };
          const emit = (x, j) => {
            const xt = x.type; setLay(e.layer, x.layer); CP = x.clipP || null;
            if (covers(x)) { const c = putCover(x, j, e); CP = null; return c; }
            if (SIMPLE[xt]) putLine(x, e); else if (MISC[xt]) putMisc(x, j, e); else if (TEXTY[xt]) pushText(asText(x), e);
            else if (xt === 'hatch') putHatch(x, j, e); else putDim(x, j, e);
            CP = null; return null;
          };
          const items = xs.some(covers) ? [] : null, emitK = (x, j) => { if (!items) { emit(x, j); return; } KR = []; let c = null; const k = KR; try { c = emit(x, j); } finally { KR = null; } items.push([x, k, c]); };
          if (xs.length >= PART_MIN) { // khối lớn: phần GPU không vẽ được để lại cho Canvas2D, không kéo cả khối theo; dựng ngầm thì chia lát
            let i = 0, good = 0; const left = [];
            const run = (t1) => {
              for (; i < xs.length; i++) {
                if (t1 && (i & 31) === 31 && Date.now() > t1) { t1 = 0; api.cont = run; if (visible(xs[i])) step(xs[i]); i++; return undefined; }
                if (visible(xs[i])) step(xs[i]);
              }
              api.cont = null; if (!good) { if (left.length) cnt.skipped++; return left.length ? false : done(e); }
              if (items) setCov(e, items); if (left.length) part.set(e, left); return done(e);
            };
            const step = (x) => { const j = prep(x); if (j) { good++; emitK(x, j); } else left.push(x); };
            return run(until || 0);
          }
          for (const x of xs) { if (!visible(x)) { jobs.push(null); continue; } const j = prep(x); if (!j) { cnt.skipped++; return false; } jobs.push(j); }
          xs.forEach((x, i) => { if (jobs[i]) emitK(x, jobs[i]); }); if (items) setCov(e, items);
          return done(e);
        }
        return false;
      };
      return Object.assign(api, { one, styles, tstyles, rec, zOf, part, cov, cnt, hsegOf: () => self.hsegs });
    }
    build(doc, list, scale, ix) { const job = this.beginBuild(doc, list, scale, ix); this.stepBuild(job, Infinity); this.endBuild(job); }
    /** Dựng bộ đệm theo từng phần: beginBuild → stepBuild (lặp, giới hạn thời gian) → endBuild (thay bộ đệm cũ) */
    beginBuild(doc, list, scale, ix) {
      const tol = 0.25 / scale; const ext = ix.tree.data; let ox = isFinite(ext.minx) ? (ext.minx + ext.maxx) / 2 : 0, oy = isFinite(ext.miny) ? (ext.miny + ext.maxy) / 2 : 0; if (this.org) { ox = this.org.x; oy = this.org.y; }
      const job = { doc, list, arr: list.slice(), scale, ver: ix.ver, ox, oy, i: 0, rest: [], hz: 0, ms: 0 }; // arr: bản chụp (dựng ngầm trong lúc bản vẽ có thể đổi) // hz: số thứ tự mặt cắt (theo thứ tự bản vẽ)
      job.bk = this.baker(doc, tol, ox, oy, () => job.hz++, 0); return job;
    }
    stepBuild(job, ms) {
      const t = Date.now(); const L = job.arr, bk = job.bk; let ok = true;
      const until = ms < 1e9 ? t + ms : 0;
      while (job.i < L.length) {
        const e = L[job.i], r = bk.cont ? bk.cont(until) : bk.one(e, until); if (r === undefined) { ok = false; break; } job.i++; if (!r) job.rest.push(e);
        if (ms < 1e9 && Date.now() - t > ms) { ok = job.i >= L.length; break; }
      }
      job.ms += Date.now() - t; return ok;
    }
    endBuild(job) {
      const t0 = Date.now() - job.ms; this.release();
      const gl = this.gl; const { doc, list, scale, ox, oy, bk, rest } = job; const hz = job.hz;
      // mỗi kiểu nét một lô, ban đầu một khúc bộ đệm vừa khít (thêm khúc khi cập nhật từng phần)
      const mk = (s) => {
        const st = s.stride || 3; const buf = gl ? gl.createBuffer() : null;
        if (gl) { // đưa thẳng từng khúc lên GPU (khỏi ghép thành một mảng trước)
          gl.bindBuffer(gl.ARRAY_BUFFER, buf); const C = s.chunks;
          if (C.length === 1) gl.bufferData(gl.ARRAY_BUFFER, C[0].f.subarray(0, C[0].n), gl.STATIC_DRAW);
          else { gl.bufferData(gl.ARRAY_BUFFER, s.n * st * 4, gl.STATIC_DRAW); let o = 0; for (const ch of C) { gl.bufferSubData(gl.ARRAY_BUFFER, o * 4, ch.f.subarray(0, ch.n)); o += ch.n; } }
        }
        const sg = { buf, n: s.n, cap: s.n, stride: st };
        s.segs = [sg]; s.dead = 0; s.rgba = rgb(s.color); s.chunks = null; s.cur = null; s.seg = sg; this.bmap.set(s.key, s); return s;
      };
      const batches = [], tb = [];
      for (const s of bk.styles.values()) if (s.n) batches.push(mk(s));
      for (const s of bk.tstyles.values()) if (s.n) tb.push(mk(s));
      for (const r of bk.rec.values()) for (const x of r) { x[3] = x[0]; x[0] = x[0].seg; }
      this.hz = hz; this.zOf = bk.zOf;
      this.uploadAtlas();
      this.rest = rest; this.part = bk.part;
      this.baked = bk.rec; // đối tượng → các đoạn đỉnh của nó [khúc bộ đệm, đỉnh đầu, số đỉnh, lô] (khối nhiều kiểu nét nằm ở nhiều lô)
      this.batches = batches; this.tbatches = tb;
      this.cov = bk.cov; this.built = { doc, list, scale, ver: job.ver, ox, oy, zn: hz, ek: this.editKey(doc) };
      { const use = new Set(); for (const b of batches) if (b.src) use.add(b.src.key); for (const [k, t] of this.texs) if (!use.has(k)) { if (gl) gl.deleteTexture(t); this.texs.delete(k); } }
      const c = bk.cnt;
      this.stats = { why: this.lastWhy || '', build: Date.now() - t0, ents: c.ents, skipped: c.skipped, texts: c.texts, hatches: c.hatches, dims: c.dims, hsegs: bk.hsegOf(), glyphs: tb.reduce((a, b) => a + b.n / 6, 0), verts: batches.reduce((a, b) => a + b.n, 0), batches: batches.length, wide: !!this.wide, gpuText: !!this.txt };
    }
    /** Đối tượng chỉ gồm đường nét trên GPU (tô sáng, đánh dấu chọn vẽ được bằng drawEnts) */
    linesOnly(e) { const r = this.baked.get(e); return !!(r && r.length && !this.part.has(e) && r.every((x) => !x[3].kind && x[0].stride === 3)) && e.type !== 'vport'; }
    /** Vẽ vào canvas GL theo khung nhìn view (cùng kích thước điểm ảnh với lớp nền) */
    /** xf: phép chiếu thật của canvas (khung nhìn trên giấy: co giãn đều + dời, CSS px) {s, ox, oy, ltk}; mặc định khung nhìn mô hình */
    /** Vẽ riêng nét của vài đối tượng (tô sáng khi rê chuột, đang chọn) từ bộ đệm đã nạp: khối hàng vạn nét chỉ mất vài mili giây.
     *  st: { color, dash: [vẽ, hở] điểm ảnh CSS, w: bề dày điểm ảnh CSS }. Trả về canvas, null nếu GPU không vẽ được */
    drawEnts(view, ents, st, m) {
      const P = this.wide, I = this.inst, B = this.built, gl = this.gl; if (!this.ok || !P || !gl || !B || !this.canvas) return null;
      const W = view.base.width, H = view.base.height, dpr = view.dpr, s = view.scale, { K, T } = this.proj(view, m, W, H);
      if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; }
      gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clearDepth(1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
      gl.useProgram(P.p); gl.uniformMatrix2fv(P.k, false, K); gl.uniform2f(P.t, T[0], T[1]); gl.uniform2f(P.px, 2 / W, 2 / H);
      const pat = new Float32Array(MAXPAT); pat[0] = st.dash[0] / s; pat[1] = -st.dash[1] / s;
      gl.uniform4fv(P.col, rgb(st.color)); gl.uniform1fv(P.pat, pat); gl.uniform1i(P.n, 2); gl.uniform1f(P.tot, (st.dash[0] + st.dash[1]) / s); gl.uniform1f(P.w, st.w * dpr);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.corner); gl.enableVertexAttribArray(P.c); gl.vertexAttribPointer(P.c, 2, gl.FLOAT, false, 8, 0); I.vertexAttribDivisorANGLE(P.c, 0);
      gl.enableVertexAttribArray(P.a); gl.enableVertexAttribArray(P.b); I.vertexAttribDivisorANGLE(P.a, 1); I.vertexAttribDivisorANGLE(P.b, 1);
      for (const e of ents) for (const [sg, off, n, b] of this.baked.get(e) || []) {
        if (b.kind || sg.stride !== 3) continue; // chỉ đường nét
        gl.bindBuffer(gl.ARRAY_BUFFER, sg.buf); gl.vertexAttribPointer(P.a, 3, gl.FLOAT, false, 24, off * 12); gl.vertexAttribPointer(P.b, 3, gl.FLOAT, false, 24, off * 12 + 12);
        I.drawArraysInstancedANGLE(gl.TRIANGLES, 0, 6, n / 2);
      }
      I.vertexAttribDivisorANGLE(P.a, 0); I.vertexAttribDivisorANGLE(P.b, 0); gl.disableVertexAttribArray(P.a); gl.disableVertexAttribArray(P.b); gl.disableVertexAttribArray(P.c);
      return this.canvas;
    }
    /** Phép chiếu toạ độ bộ đệm (đã trừ gốc) → toạ độ cắt; m: ma trận thế giới → điểm ảnh thiết bị của canvas (có thể xoay), không có: khung nhìn mô hình */
    proj(view, m, W, H) {
      const B = this.built, p = view.dpr, s = view.scale, q = m || { a: p * s, b: 0, c: 0, d: -p * s, e: p * view.ox, f: p * view.oy };
      return { K: new Float32Array([2 * q.a / W, -2 * q.b / H, 2 * q.c / W, -2 * q.d / H]), T: [2 * (q.a * B.ox + q.c * B.oy + q.e) / W - 1, 1 - 2 * (q.b * B.ox + q.d * B.oy + q.f) / H] };
    }
    /** Vẽ bộ đệm; xf: phép chiếu của canvas { m, s: điểm ảnh CSS / đơn vị, ltk, frz: layer đóng băng riêng }, không có: khung nhìn mô hình. vb: vùng đang thấy (xét vùng che).
     *  this.left: đối tượng che mà Canvas2D phải vẽ tiếp */
    draw(view, doc, xf, vb) {
      const gl = this.gl, B = this.built; const W = view.base.width, H = view.base.height;
      if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; }
      gl.viewport(0, 0, W, H); gl.disable(gl.SCISSOR_TEST); gl.disable(gl.STENCIL_TEST); gl.stencilMask(255); gl.clearColor(0, 0, 0, 0); gl.clearDepth(1); gl.clearStencil(0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
      const { K, T } = this.proj(view, xf && xf.m, W, H), C = { view, doc, xf, K, T, W, H, s: xf ? xf.s : view.scale, dpr: view.dpr, ltk: (xf && xf.ltk) || 1 };
      const P = this.plan(view, doc, xf, vb, C.s); this.left = P.left;
      this.pass(C, this.batches, this.tbatches || [], P.skip);
      let ref = 0; const px = (x, y) => { x -= B.ox; y -= B.oy; return [(K[0] * x + K[2] * y + T[0] + 1) / 2 * W, (K[1] * x + K[3] * y + T[1] + 1) / 2 * H]; };
      for (const c of P.list) { // như drawWipes: tô vùng che, rồi vẽ lại trong đúng vùng đó những gì đứng sau nó
        const b = c.box, Q = [px(b.minx, b.miny), px(b.maxx, b.miny), px(b.maxx, b.maxy), px(b.minx, b.maxy)], x0 = Math.max(0, Math.floor(Math.min(...Q.map((q) => q[0]))) - 2), y0 = Math.max(0, Math.floor(Math.min(...Q.map((q) => q[1]))) - 2), x1 = Math.min(W, Math.ceil(Math.max(...Q.map((q) => q[0]))) + 2), y1 = Math.min(H, Math.ceil(Math.max(...Q.map((q) => q[1]))) + 2);
        if (!(x1 > x0 && y1 > y0)) continue; gl.enable(gl.SCISSOR_TEST); gl.scissor(x0, y0, x1 - x0, y1 - y0); gl.enable(gl.STENCIL_TEST);
        if (++ref > 255) { ref = 1; gl.disable(gl.SCISSOR_TEST); gl.clear(gl.STENCIL_BUFFER_BIT); gl.enable(gl.SCISSOR_TEST); }
        gl.stencilFunc(gl.ALWAYS, ref, 255); gl.stencilOp(gl.REPLACE, gl.REPLACE, gl.REPLACE); gl.disable(gl.DEPTH_TEST);
        { const F = this.fill, bg = xf ? [1, 1, 1, 1] : rgb(view.bg), col = c.col ? this.ink(c.col, C) : bg, al = c.al * (c.col ? col[3] : 1); gl.useProgram(F.p); gl.uniformMatrix2fv(F.k, false, K); gl.uniform2f(F.t, T[0], T[1]); gl.uniform1f(F.zn, B.zn); gl.uniform1f(F.s, C.s); gl.uniform1f(F.op, al >= 1 ? 1 : 0); gl.uniform4fv(F.col, [col[0], col[1], col[2], al]);
          gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); if (c.img) gl.colorMask(false, false, false, false); // ảnh: chỉ đánh dấu vùng
          for (const l of [F.pos, F.d, F.z]) gl.enableVertexAttribArray(l);
          for (const q of c.fill) { const [sg, off, n] = kr(q); gl.bindBuffer(gl.ARRAY_BUFFER, sg.buf); gl.vertexAttribPointer(F.pos, 2, gl.FLOAT, false, 16, 0); gl.vertexAttribPointer(F.d, 1, gl.FLOAT, false, 16, 8); gl.vertexAttribPointer(F.z, 1, gl.FLOAT, false, 16, 12); gl.drawArrays(gl.TRIANGLES, off, n); }
          for (const l of [F.pos, F.d, F.z]) gl.disableVertexAttribArray(l); gl.colorMask(true, true, true, true); gl.disable(gl.BLEND); }
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP); if (!c.img) gl.disable(gl.STENCIL_TEST); // chữ, khung của chính nó: không cắt theo vùng
        if (c.G.own.length) this.pass(C, c.G.own.filter((b) => b.stride !== 4 || b.kind), c.G.own.filter((b) => b.stride === 4 && !b.kind), null, true);
        gl.enable(gl.STENCIL_TEST); gl.stencilFunc(gl.EQUAL, ref, 255);
        if (c.G.tops.length) this.pass(C, c.G.tops.filter((b) => b.stride !== 4 || b.kind), c.G.tops.filter((b) => b.stride === 4 && !b.kind), null, true);
      }
      gl.disable(gl.SCISSOR_TEST); gl.disable(gl.STENCIL_TEST); return this.canvas;
    }
    /** Trên giấy, nền sáng: trắng → đen như Canvas2D */
    ink(c, C) { return (C.xf || C.view.lightBg) && c[0] === 1 && c[1] === 1 && c[2] === 1 ? [0, 0, 0, c[3]] : c; }
    /** Các vùng che đang thấy theo thứ tự vẽ: { list, skip: lô ảnh chỉ vẽ ở lượt che, left: Canvas2D vẽ } */
    plan(view, doc, xf, vb, s) {
      const R = { list: [], skip: new Set(), left: [] }; if (!this.cov.size || !this.fill) return R; const B = this.built, L = B.list, ix = CAD.Spatial.indexOf(doc, L), px = 1 / s;
      const hit = (p, q) => !(p.maxx < q.minx || p.minx > q.maxx || p.maxy < q.miny || p.miny > q.maxy), ord = (e) => { const q = ix.map.get(e); return q ? q.ord : -1; }, box = (e) => ix.map.get(e) || view.bb(e);
      const C = []; for (const [e, it] of this.cov) { const q = ix.map.get(e); if (!q || !doc.isVisible(e)) continue; C.push([q.ord, e, it]); } C.sort((p, q) => p[0] - q[0]);
      const bad = []; // vùng do Canvas2D vẽ: vùng che đứng sau, chồng lên nó cũng phải để Canvas2D
      for (const [i0, e, it] of C) {
        const single = it.length === 1 && it[0].x === e, vis = [];
        for (const c of it) {
          if (!doc.isVisible(c.x)) continue; if (c.img && single) { if (c.tv !== ix.ver) { c.tv = ix.ver; c.top = CAD.Image.isTop(e, doc, L, ord, box); } if (!c.top) continue; }
          if (c.img) for (const q of c.own) if (kr(q)[3].kind === 'tex') R.skip.add(kr(q)[3]); if (vb && !hit(c.box, vb)) continue; if (c.box.maxx - c.box.minx < px && c.box.maxy - c.box.miny < px) continue; vis.push(c);
        }
        let ok = true; for (const c of vis) {
          if (c.gv !== ix.ver) { // những gì đứng sau và chồng lên vùng che; có đối tượng GPU không vẽ được chồng lên → cả vùng để Canvas2D
            c.gv = ix.ver; const own = c.own.map(kr), tops = c.tops.map(kr); c.un = false;
            for (const o of ix.query(c.box)) { if (o === e) { if (this.part.has(o)) c.un = true; continue; } const r = this.baked.get(o); if (covers(o)) { if (!r && doc.isVisible(o)) c.un = true; continue; } if (!r || this.part.has(o)) { if (doc.isVisible(o)) c.un = true; continue; } if (ord(o) > i0) for (const x of r) if (x[3].kind !== 'cov') tops.push(x); }
            c.G = { own: group(own), tops: group(tops) };
          }
          if (c.un || bad.some((b) => hit(b, c.box))) ok = false;
        }
        if (ok) R.list.push(...vis); else { R.left.push(e); for (const c of vis) bad.push(c.box); }
      }
      return R;
    }
    texture(src) {
      const gl = this.gl; let t = this.texs.get(src.key); if (t) return t; t = gl.createTexture(); this.texs.set(src.key, t); const cv = src.make(); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); const mip = cv.height > 1; if (mip) gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t;
    }
    /** Một lượt vẽ các lô (mặt cắt, ảnh → nét → chữ). Khúc bộ đệm có o: chỉ vẽ từ đỉnh o. sub: vẽ lại trong vùng che */
    pass(C, batches, tbatches, skip, sub) {
      const gl = this.gl, B = this.built, { view, doc, xf, K, T, W, H, s, dpr, ltk } = C;
      const px = 1 / s; const pat = new Float32Array(MAXPAT); if (sub) gl.clear(gl.DEPTH_BUFFER_BIT); gl.useProgram(this.prog); const L = this.loc; gl.disable(gl.BLEND); gl.uniformMatrix2fv(L.k, false, K); gl.uniform2f(L.t, T[0], T[1]);
      const patOf = (b) => {
        let n = 0, tot = 0; const LT = CAD.LINETYPES[b.lt]; const k = (doc.ltscale || 1) * b.lts * ltk;
        pat.fill(0);
        if (LT && LT.pat.length && LT.pat.length <= MAXPAT && LT.pat.reduce((a, v) => a + Math.abs(v), 0) * k * s > 6) {
          LT.pat.forEach((v, i) => { const L0 = Math.max(Math.abs(v) * k, 0.5 * px); pat[i] = v < 0 ? -L0 : L0; tot += L0; }); n = LT.pat.length;
        }
        return [n, tot || 1];
      };
      // bề dày theo điểm ảnh thiết bị — cùng công thức Canvas2D (lw mm · 3,78, làm tròn, ≥ 1 điểm ảnh CSS)
      const wpx = (b) => (view.showLwt && b.lw > 0 ? Math.max(1, Math.round(b.lw * 3.78)) : 1) * dpr;
      const ink = (b) => this.ink(b.rgba, C);
      const thin = [], wide = [], fills = [], hls = [], texs = [], dws = [], pts = [];
      const fz = xf && xf.frz && xf.frz.length ? xf.frz : null; const off = (b) => !!fz && !!b.ly && (fz.includes(b.ly[0]) || fz.includes(b.ly[1])); // layer đóng băng trong khung nhìn
      // nét đứt cũng đi đường nét dày (biết độ dài từng đoạn, như AutoCAD); nét liền mảnh dùng GL_LINES
      for (const b of batches) { if (off(b) || b.kind === 'cov' || (skip && skip.has(b.of || b))) continue; if (b.kind === 'f') fills.push(b); else if (b.kind === 'hl') hls.push(b); else if (b.kind === 'tex') { if (b.dead < b.n || sub) texs.push(b); } else if (b.kind === 'w') dws.push(b); else if (b.kind === 'pt') pts.push(b); else (this.wide && (wpx(b) > 1.5 || patOf(b)[0] > 0) ? wide : thin).push(b); }
      if ((fills.length || hls.length || texs.length) && this.fill) { // mặt cắt (vùng tô rồi đường mẫu) vẽ trước, nằm dưới nét; độ sâu giữ thứ tự chồng giữa các mặt cắt
        gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
        const zn = B.zn;
        const bindZ = (P, sg) => { gl.bindBuffer(gl.ARRAY_BUFFER, sg.buf); gl.vertexAttribPointer(P.pos, 2, gl.FLOAT, false, 16, 0); gl.vertexAttribPointer(P.d, 1, gl.FLOAT, false, 16, 8); gl.vertexAttribPointer(P.z, 1, gl.FLOAT, false, 16, 12); };
        const on = (P) => { gl.useProgram(P.p); gl.uniformMatrix2fv(P.k, false, K); gl.uniform2f(P.t, T[0], T[1]); gl.uniform1f(P.zn, zn); gl.enableVertexAttribArray(P.pos); gl.enableVertexAttribArray(P.d); gl.enableVertexAttribArray(P.z); };
        const offA = (P) => { gl.disableVertexAttribArray(P.pos); gl.disableVertexAttribArray(P.d); gl.disableVertexAttribArray(P.z); };
        const drawFills = (op) => { // op 1: phần đặc; 0: phần mờ
          const P = this.fill; on(P); gl.uniform1f(P.s, s); gl.uniform1f(P.op, op); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(!!op);
          for (const b of fills) { gl.uniform4fv(P.col, ink(b)); for (const sg of b.segs) { bindZ(P, sg); gl.drawArrays(gl.TRIANGLES, sg.o || 0, sg.n); } }
          offA(P); gl.depthMask(true); gl.disable(gl.BLEND);
        };
        // phần đặc → đường mẫu → phần mờ: vùng mờ không ghi độ sâu nên phải vẽ sau cùng mới phủ được đường mẫu của mặt cắt nằm dưới nó
        texs.sort((p, q) => p.z - q.z);
        const drawTexs = (op) => { // ảnh, gradient: cùng độ sâu với mặt cắt cùng thứ tự
          const L0 = texs.filter((b) => !!b.src.op === !!op); if (!L0.length || !this.img) return; const P = this.img; gl.useProgram(P.p); gl.uniformMatrix2fv(P.uk, false, K); gl.uniform2f(P.ut, T[0], T[1]); gl.activeTexture(gl.TEXTURE0); gl.uniform1i(P.utex, 0);
          gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(!!op); gl.enableVertexAttribArray(P.pos); gl.enableVertexAttribArray(P.uv);
          for (const b of L0) { const t = this.texture(b.src); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1f(P.uz, 1 - 2 * (b.z + 1) / (zn + 2)); gl.uniform1f(P.ua, b.src.a); gl.uniform1f(P.um, b.src.rad ? 1 : 0); for (const sg of b.segs) { gl.bindBuffer(gl.ARRAY_BUFFER, sg.buf); gl.vertexAttribPointer(P.pos, 2, gl.FLOAT, false, 16, 0); gl.vertexAttribPointer(P.uv, 2, gl.FLOAT, false, 16, 8); gl.drawArrays(gl.TRIANGLES, sg.o || 0, sg.n); } }
          gl.disableVertexAttribArray(P.pos); gl.disableVertexAttribArray(P.uv); gl.depthMask(true); gl.disable(gl.BLEND);
        };
        drawTexs(1); drawFills(1);
        if (hls.length) {
          const P = this.hl; on(P); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.uniform1f(P.hm, s); gl.uniform1i(P.n, 0); gl.uniform1f(P.tot, 1); // ngưỡng 2 điểm ảnh CSS như Canvas2D
          for (const b of hls) { gl.uniform4fv(P.col, ink(b)); for (const sg of b.segs) { bindZ(P, sg); gl.drawArrays(gl.LINES, sg.o || 0, sg.n); } }
          offA(P); gl.disable(gl.BLEND);
        }
        drawTexs(0); drawFills(0);
        gl.disable(gl.DEPTH_TEST); gl.useProgram(this.prog);
      }
      // Lô trong suốt: hoà màu, mỗi điểm ảnh chỉ vẽ một lần (độ sâu xoá theo lô) — chỗ các đoạn chồng nhau không đậm lên, như Canvas2D
      const glass = (b) => { if (!(b.rgba[3] < 1)) return false; gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT); return true; };
      const unglass = () => { gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); };
      if (dws.length && this.dashW) { // đa tuyến rộng nét đứt
        const P = this.dashW; gl.useProgram(P.p); gl.uniformMatrix2fv(P.uk, false, K); gl.uniform2f(P.ut, T[0], T[1]); for (const l of [P.pos, P.d, P.z]) gl.enableVertexAttribArray(l);
        for (const b of dws) { const gs = glass(b), [n, tot] = patOf(b); gl.uniform4fv(P.uc, ink(b)); gl.uniform1fv(P.upat, pat); gl.uniform1i(P.un, n); gl.uniform1f(P.utot, tot); for (const sg of b.segs) { gl.bindBuffer(gl.ARRAY_BUFFER, sg.buf); gl.vertexAttribPointer(P.pos, 2, gl.FLOAT, false, 16, 0); gl.vertexAttribPointer(P.d, 1, gl.FLOAT, false, 16, 8); gl.vertexAttribPointer(P.z, 1, gl.FLOAT, false, 16, 12); gl.drawArrays(gl.TRIANGLES, sg.o || 0, sg.n); } if (gs) unglass(); }
        for (const l of [P.pos, P.d, P.z]) gl.disableVertexAttribArray(l);
      }
      if (pts.length && this.cross) {
        const P = this.cross; gl.useProgram(P.p); gl.uniformMatrix2fv(P.uk, false, K); gl.uniform2f(P.ut, T[0], T[1]); gl.uniform2f(P.upx, 2 * dpr / W, 2 * dpr / H); gl.uniform1i(P.un, 0); gl.enableVertexAttribArray(P.pos); gl.enableVertexAttribArray(P.d);
        for (const b of pts) { gl.uniform4fv(P.uc, ink(b)); for (const sg of b.segs) { gl.bindBuffer(gl.ARRAY_BUFFER, sg.buf); gl.vertexAttribPointer(P.pos, 2, gl.FLOAT, false, 16, 0); gl.vertexAttribPointer(P.d, 1, gl.FLOAT, false, 16, 8); gl.drawArrays(gl.LINES, sg.o || 0, sg.n); } }
        gl.disableVertexAttribArray(P.pos); gl.disableVertexAttribArray(P.d);
      }
      gl.useProgram(this.prog); gl.enableVertexAttribArray(L.p); gl.enableVertexAttribArray(L.d);
      for (const b of thin) {
        const gs = glass(b);
        const [n, tot] = patOf(b);
        gl.uniform4fv(L.c, ink(b)); gl.uniform1fv(L.pat, pat); gl.uniform1i(L.n, n); gl.uniform1f(L.tot, tot);
        for (const sg of b.segs) {
          gl.bindBuffer(gl.ARRAY_BUFFER, sg.buf);
          gl.vertexAttribPointer(L.p, 2, gl.FLOAT, false, 12, 0); gl.vertexAttribPointer(L.d, 1, gl.FLOAT, false, 12, 8);
          gl.drawArrays(gl.LINES, sg.o || 0, sg.n);
        }
        if (gs) unglass();
      }
      gl.disableVertexAttribArray(L.p); gl.disableVertexAttribArray(L.d);
      if (wide.length) {
        const P = this.wide, I = this.inst; gl.useProgram(P.p);
        gl.uniformMatrix2fv(P.k, false, K); gl.uniform2f(P.t, T[0], T[1]); gl.uniform2f(P.px, 2 / W, 2 / H);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.corner); gl.enableVertexAttribArray(P.c); gl.vertexAttribPointer(P.c, 2, gl.FLOAT, false, 8, 0); I.vertexAttribDivisorANGLE(P.c, 0);
        gl.enableVertexAttribArray(P.a); gl.enableVertexAttribArray(P.b); I.vertexAttribDivisorANGLE(P.a, 1); I.vertexAttribDivisorANGLE(P.b, 1);
        for (const b of wide) {
          const gs = glass(b);
          const [n, tot] = patOf(b);
          gl.uniform4fv(P.col, ink(b)); gl.uniform1fv(P.pat, pat); gl.uniform1i(P.n, n); gl.uniform1f(P.tot, tot); gl.uniform1f(P.w, wpx(b));
          for (const sg of b.segs) {
            gl.bindBuffer(gl.ARRAY_BUFFER, sg.buf);
            const o = (sg.o || 0) * 12; gl.vertexAttribPointer(P.a, 3, gl.FLOAT, false, 24, o); gl.vertexAttribPointer(P.b, 3, gl.FLOAT, false, 24, o + 12);
            I.drawArraysInstancedANGLE(gl.TRIANGLES, 0, 6, sg.n / 2);
          }
          if (gs) unglass();
        }
        I.vertexAttribDivisorANGLE(P.a, 0); I.vertexAttribDivisorANGLE(P.b, 0);
        gl.disableVertexAttribArray(P.a); gl.disableVertexAttribArray(P.b); gl.disableVertexAttribArray(P.c);
      }
      if (tbatches.length) {
        const P = this.txt; gl.useProgram(P.p); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.uniformMatrix2fv(P.k, false, K); gl.uniform2f(P.t, T[0], T[1]);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.uniform1i(P.tex, 0);
        gl.enableVertexAttribArray(P.pos); gl.enableVertexAttribArray(P.uv);
        for (const b of tbatches) { if (off(b)) continue;
          gl.uniform4fv(P.col, ink(b));
          for (const sg of b.segs) {
            gl.bindBuffer(gl.ARRAY_BUFFER, sg.buf);
            gl.vertexAttribPointer(P.pos, 2, gl.FLOAT, false, 16, 0); gl.vertexAttribPointer(P.uv, 2, gl.FLOAT, false, 16, 8);
            gl.drawArrays(gl.TRIANGLES, sg.o || 0, sg.n);
          }
        }
        gl.disableVertexAttribArray(P.pos); gl.disableVertexAttribArray(P.uv); gl.disable(gl.BLEND);
      }
    }
  }

  let shared = null, paper = null;
  CAD.GL = {
    GLLayer, tess, SIMPLE, sdf, sdfRGBA, edt, textQuads, fillTris, fillTrisJS, fillTrisRS, patSegs, GLK, SDF_CUT, SDF_RAD, ATLAS_SZ: SZ,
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
