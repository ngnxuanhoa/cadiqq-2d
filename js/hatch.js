/* CADIQQ - Mặt cắt (HATCH): mẫu tô, tô đặc, dò đường bao kín tự động, đảo (island) */
(function (CAD) {
  'use strict';
  const G = CAD.G, E = CAD.E;

  /* Mẫu theo acadiso.pat (mm): [góc°, x0, y0, dx, dy, ...nét(+vẽ, -hở, 0 chấm)] */
  const PATTERNS = {
    SOLID: { d: 'Tô đặc', f: null },
    ANSI31: { d: 'Kim loại chung / gang (45°)', f: [[45, 0, 0, 0, 3.175]] },
    ANSI32: { d: 'Thép', f: [[45, 0, 0, 0, 9.525], [45, 4.49013, 0, 0, 9.525]] },
    ANSI33: { d: 'Đồng, đồng thau', f: [[45, 0, 0, 0, 6.35], [45, 4.49013, 0, 0, 6.35, 3.175, -1.5875]] },
    ANSI34: { d: 'Nhựa, cao su', f: [[45, 0, 0, 0, 19.05], [45, 4.49013, 0, 0, 19.05], [45, 8.98026, 0, 0, 19.05], [45, 13.4704, 0, 0, 19.05]] },
    ANSI37: { d: 'Chì, kẽm, vật liệu cách điện', f: [[45, 0, 0, 0, 3.175], [135, 0, 0, 0, 3.175]] },
    ANSI38: { d: 'Nhôm', f: [[45, 0, 0, 0, 3.175], [135, 0, 0, 6.35, 3.175, 7.9375, -4.7625]] },
    NET: { d: 'Lưới vuông', f: [[0, 0, 0, 0, 3.175], [90, 0, 0, 0, 3.175]] },
    LINE: { d: 'Đường song song', f: [[0, 0, 0, 0, 3.175]] },
    DOTS: { d: 'Chấm', f: [[0, 0, 0, 0.79375, 1.5875, 0, -1.5875]] },
    BRICK: { d: 'Gạch xây', f: [[0, 0, 0, 0, 6.35], [90, 0, 0, 6.35, 6.35, 6.35, -6.35]] },
    EARTH: { d: 'Đất', f: [[0, 0, 0, 6.35, 6.35, 6.35, -6.35], [0, 0, 2.38125, 6.35, 6.35, 6.35, -6.35], [0, 0, 4.7625, 6.35, 6.35, 6.35, -6.35], [90, 0.79375, 5.55625, 6.35, 6.35, 6.35, -6.35], [90, 3.175, 5.55625, 6.35, 6.35, 6.35, -6.35], [90, 5.55625, 5.55625, 6.35, 6.35, 6.35, -6.35]] },
    CROSS: { d: 'Chữ thập', f: [[0, 0, 0, 6.35, 6.35, 3.175, -9.525], [90, 1.5875, -1.5875, 6.35, 6.35, 3.175, -9.525]] },
    'AR-CONC': { d: 'Bê tông (đơn giản)', f: [[50, 0, 0, 4.12, -5.89, 0.76, -7.13], [355, 0, 0, -2.5, 6.15, 0.6, -5.85], [100.45, 0.75, -0.07, 5.26, 6.94, 0.64, -6.21], [46.2, 0, 2, 6.1, -6.4, 0.53, -6], [96.7, 0.3, 2.4, 4.5, 8.7, 0.45, -8.3]] },
  };
  const BUILTIN = new Set(Object.keys(PATTERNS));
  /* Loại của mẫu tô (mã 76): 0 User defined, 1 có sẵn, 2 Custom. h.cst = true: Custom, tức mẫu của tệp .pat riêng.
     STD: tên trong acad.pat, acadiso.pat của AutoCAD 2027; nạp qua PATLOAD thì vẫn là mẫu có sẵn, như AutoCAD ghi */
  const ISO = '02 03 04 05 06 07 08 09 10 11 12 13 14 15'.split(' ').map((n) => `ACAD_ISO${n}W100`);
  const STD = new Set([...BUILTIN, ...ISO, ...('ANGLE ANSI35 ANSI36 AR-B816 AR-B816C AR-B88 AR-BRELM AR-BRSTD AR-HBONE AR-PARQ1 AR-RROOF AR-RSHKE AR-SAND BOX BRASS BRSTONE CLAY CORK DASH DOLMIT ESCHER FLEX GOST_GLASS GOST_WOOD GOST_GROUND '
    + 'GRASS GRATE GRAVEL HEX HONEY HOUND INSUL JIS_LC_20 JIS_LC_20A JIS_LC_8 JIS_LC_8A JIS_RC_10 JIS_RC_15 JIS_RC_18 JIS_RC_30 JIS_STN_1E JIS_STN_2.5 JIS_WOOD MUDST NET3 PLAST PLASTI SACNCR SQUARE STARS STEEL SWAMP TRANS TRIANG ZIGZAG').split(' ')]);
  const setCst = (h, on) => { if (on) h.cst = true; else delete h.cst; return h; };
  const patType = (h) => (isSolid(h) ? 1 : isUser(h.pat) ? 0 : h.cst ? 2 : 1);
  /** Tệp do bản trước 1.6.101 ghi (dữ liệu riêng j không có cst): mẫu .pat bị ghi là mẫu có sẵn. Tên không phải của AutoCAD: Custom */
  const cstTo = (h) => (h.cst ? { cst: 1 } : h.pdef && !isUser(h.pat) && !STD.has(String(h.pat || '').toUpperCase()) ? { cst: 0 } : {}); // dữ liệu riêng ghi vào tệp; mẫu của AutoCAD: khỏi ghi
  const cstFrom = (h, j) => (j.cst == null && j.pdef && !isUser(h.pat) && !isSolid(h) && !STD.has(String(h.pat || '').toUpperCase()) ? setCst(h, true) : h);
  /* Mẫu do người dùng đặt bước nét (User defined của AutoCAD: tên _USER, mã 76 = 0): scale = bước nét, một họ đường (hai chiều: thêm họ vuông góc) */
  const USER = '_USER', isUser = (p) => /^_U(SER)?$/i.test(String(p || '')), userFams = (dbl) => (dbl ? [[0, 0, 0, 0, 1], [90, 0, 0, 0, 1]] : [[0, 0, 0, 0, 1]]);
  const isDbl = (h) => isUser(h.pat) && !!h.pdef && h.pdef.length === 2;
  /** Đổi sang mẫu User defined. o: { dbl, space, ang (rad) }, thiếu mục nào thì giữ như cũ */
  const setUser = (h, o = {}) => {
    const was = isUser(h.pat), dbl = o.dbl == null ? (was ? isDbl(h) : !!hv('hpDbl', false)) : !!o.dbl; if (!was) h.scale = hv('hpSpace', 1);
    h.pat = USER; h.pdef = userFams(dbl); delete h.grad; delete h.cst; if (o.space > 0) h.scale = o.space; if (typeof o.ang === 'number') h.ang = o.ang; return h;
  };
  const hv = (k, d) => { const V = CAD.Commands && CAD.Commands.vars; return V && V[k] != null ? V[k] : d; };
  /* Màu nền của mẫu tô: h.bgc = số ACI 1–255 | '#rrggbb', không có: trong suốt. AutoCAD lưu ở XDATA HATCHBACKGROUNDCOLOR, mã 1071: 0xC3 + số ACI, 0xC2 + RGB */
  const bgIn = (v) => { const u = v >>> 0, t = u >>> 24, n = u & 0xffffff; return t === 0xc2 ? '#' + n.toString(16).padStart(6, '0') : t === 0xc3 && n >= 1 && n <= 255 ? n : null; };
  const bgRaw = (c) => (typeof c === 'string' ? 0xc2000000 | parseInt(c.slice(1, 7), 16) : 0xc3000000 | c) | 0;
  const setBg = (h, c) => { if (c == null) delete h.bgc; else h.bgc = c; return h; };
  /** Nền có hiện không (tô đặc, gradient, vùng che: không) */
  const hasBg = (h) => h.bgc != null && !h.wipe && !isSolid(h);
  /** Đối tượng thay thế mang màu nền, để tra màu vẽ, bút in, độ trong suốt như chính mặt cắt */
  const bgEnt = (h) => ({ type: 'hatch', layer: h.layer, color: h.bgc, tr: h.tr, lt: h.lt, lts: 1, lw: h.lw, id: h.id });
  /** Mẫu của mặt cắt: định nghĩa đi kèm (pdef, đọc từ file như AutoCAD vẽ) → thư viện → ANSI31 */
  const patOf = (h) => { const k = String(h.pat || 'ANSI31').toUpperCase(); if (isUser(k) && !(h.pdef && h.pdef.length)) return { d: k, f: userFams(false) }; return h.pdef && h.pdef.length ? { d: (PATTERNS[k] && PATTERNS[k].d) || k, f: h.pdef } : PATTERNS[k] || PATTERNS.ANSI31; };
  const isSolid = (h) => !!h.grad || String(h.pat || '').toUpperCase() === 'SOLID';
  /** Gán mẫu cho mặt cắt (kèm định nghĩa nếu là mẫu nạp từ .pat để bản vẽ mang theo được) */
  const setPattern = (h, name) => {
    const k = String(name || 'ANSI31').toUpperCase(); if (isUser(k)) return setUser(h); if (isUser(h.pat)) h.scale = hv('hatchScale', 1); h.pat = k; // bước nét không phải là tỉ lệ delete h.grad;
    const P = PATTERNS[k]; if (P && P.user && P.f) h.pdef = P.f.map((x) => x.slice()); else if (P) delete h.pdef;
    if (P) setCst(h, P.user && P.f && !STD.has(k));
    return h;
  };

  /* ---------- Mẫu tùy chọn (.pat) ---------- */
  /** Đọc nội dung file .pat (AutoCAD): *TÊN, mô tả  /  góc, x0, y0, dx, dy [, nét...] */
  function parsePat(text) {
    const out = {}; let cur = null;
    for (const raw of String(text).replace(/^\uFEFF/, '').split(/\r?\n/)) {
      const line = raw.replace(/;.*$/, '').trim(); if (!line) continue;
      if (line[0] === '*') {
        const parts = line.slice(1).split(','); const name = parts[0].trim().toUpperCase();
        cur = name && name !== 'SOLID' ? (out[name] = { d: parts.slice(1).join(',').trim() || name, f: [] }) : null; continue;
      }
      if (!cur) continue;
      const v = line.split(',').map((x) => parseFloat(x)); if (v.length < 5 || v.slice(0, 5).some((x) => !isFinite(x))) continue;
      cur.f.push(v.filter((x) => isFinite(x)));
    }
    for (const k of Object.keys(out)) if (!out[k].f.length) delete out[k];
    return out;
  }
  const LS_KEY = 'cadiqq.userPats';
  const saveUserPats = () => {
    try { const o = {}; for (const [k, v] of Object.entries(PATTERNS)) if (v.user) o[k] = { d: v.d, f: v.f, src: v.src }; localStorage.setItem(LS_KEY, JSON.stringify(o)); } catch (e) { /* không có localStorage */ }
  };
  /** Thêm mẫu vào thư viện (mẫu gốc không bị ghi đè). Trả về tên đã thêm */
  function addPatterns(map, src, persist = true) {
    const added = [];
    for (const [k, v] of Object.entries(map || {})) {
      const K = k.toUpperCase(); if (BUILTIN.has(K) || !v || !Array.isArray(v.f) || !v.f.length) continue;
      PATTERNS[K] = { d: v.d || K, f: v.f, user: true, src: src || v.src || '' }; added.push(K);
    }
    if (added.length && persist) saveUserPats();
    return added;
  }
  function clearUserPatterns() { let n = 0; for (const k of Object.keys(PATTERNS)) if (PATTERNS[k].user) { delete PATTERNS[k]; n++; } saveUserPats(); return n; }
  try { const raw = typeof localStorage !== 'undefined' && localStorage.getItem(LS_KEY); if (raw) addPatterns(JSON.parse(raw), null, false); } catch (e) { /* bỏ qua */ }

  /* ---------- Tô chuyển màu (GRADIENT) ---------- */
  const GRADS = { LINEAR: 'Tuyến tính', CYLINDER: 'Trụ', INVCYLINDER: 'Trụ ngược', SPHERICAL: 'Cầu', INVSPHERICAL: 'Cầu ngược', HEMISPHERICAL: 'Bán cầu', INVHEMISPHERICAL: 'Bán cầu ngược', CURVED: 'Cong', INVCURVED: 'Cong ngược' };
  const hex2 = (c) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(c || '')); const v = m ? parseInt(m[1], 16) : 0; return [v >> 16 & 255, v >> 8 & 255, v & 255]; };
  const mix = (a, b, t) => { const A = hex2(a), B = hex2(b); return '#' + A.map((x, i) => Math.round(x + (B[i] - x) * t).toString(16).padStart(2, '0')).join(''); };
  /** Hai màu thật của gradient. Một màu (như AutoCAD): màu 2 = màu 1 pha đen (tint < 0,5) hoặc pha trắng (tint > 0,5) */
  const gradColors = (g) => {
    g = g || {}; const c1 = g.c1 || '#0000ff'; if (!g.one) return [c1, g.c2 || '#ffff00'];
    const t = Math.min(1, Math.max(0, g.tint == null ? 0.75 : +g.tint));
    return [c1, t >= 0.5 ? mix(c1, '#ffffff', (t - 0.5) * 2) : mix(c1, '#000000', (0.5 - t) * 2)];
  };
  /** Hình học gradient trong toạ độ thế giới: {kind:'lin', p0, p1 | kind:'rad', c, r, stops:[[t, màu]]} */
  function gradSpec(h) {
    const g = h.grad || {}; const A = h.ang || 0; const u = { x: Math.cos(A), y: Math.sin(A) }, n = G.perp(u);
    let t0 = Infinity, t1 = -Infinity, s0 = Infinity, s1 = -Infinity;
    for (const pts of polys(h)) for (const p of pts) { const t = G.dot(p, u), s = G.dot(p, n); t0 = Math.min(t0, t); t1 = Math.max(t1, t); s0 = Math.min(s0, s); s1 = Math.max(s1, s); }
    if (!isFinite(t0)) return null;
    const L = Math.max(t1 - t0, 1e-9), W = Math.max(s1 - s0, 1e-9), sh = (g.shift || 0) * L / 2;
    const P = (t, s) => G.add(G.mul(u, t - sh), G.mul(n, s));
    const [c1, c2] = gradColors(g); const name = String(g.name || 'LINEAR').toUpperCase();
    const inv = name.startsWith('INV'); const a = inv ? c2 : c1, b = inv ? c1 : c2;
    const tm = (t0 + t1) / 2, sm = (s0 + s1) / 2;
    switch (name.replace(/^INV/, '')) {
      case 'CYLINDER': return { kind: 'lin', p0: P(t0, sm), p1: P(t1, sm), stops: [[0, a], [0.5, b], [1, a]] };
      case 'SPHERICAL': return { kind: 'rad', c: P(tm, sm), r: Math.hypot(L, W) / 2, stops: [[0, b], [1, a]] };
      case 'HEMISPHERICAL': return { kind: 'rad', c: P(tm, s0), r: Math.hypot(L / 2, W), stops: [[0, b], [1, a]] };
      case 'CURVED': return { kind: 'lin', p0: P(tm, s1), p1: P(tm, s0), stops: [0, 0.15, 0.35, 0.6, 1].map((t) => [t, mix(a, b, Math.sqrt(t))]) };
      default: return { kind: 'lin', p0: P(t0, sm), p1: P(t1, sm), stops: [[0, a], [1, b]] };
    }
  }

  /* ---------- Hình học đường bao ---------- */
  /** Chuỗi điểm (cung được chia nhỏ) của một vòng */
  let VC = null; // điểm chia của từng vòng, dùng chung trong một lượt sharing (không sửa mảng trả về)
  const loopPts = (loop) => { if (!VC) return loopPtsOf(loop); let r = VC.get(loop); if (!r) VC.set(loop, r = loopPtsOf(loop)); return r; };
  const loopPtsOf = (loop) => {
    const out = []; const n = loop.length;
    for (let i = 0; i < n; i++) {
      const p = loop[i], q = loop[(i + 1) % n];
      out.push({ x: p.x, y: p.y });
      if (p.b && Math.abs(p.b) > 1e-9 && !G.eq(p, q, 1e-12)) {
        const a = G.bulgeArc(p, q, p.b); let pts = E.arcPts(a.c, a.r, a.a1, a.a2); if (p.b < 0) pts.reverse();
        for (let k = 1; k < pts.length - 1; k++) out.push(pts[k]);
      }
    }
    return out;
  };
  /* Kiểu đảo như AutoCAD (mã 75): h.isl = 0/không có: Normal (chẵn–lẻ), 1: Outer (chỉ tô vùng ngoài cùng), 2: Ignore (tô cả các đảo).
     Mọi vòng dò được đều giữ lại, kể cả đảo nằm trong đảo; vai trò ghi ở điểm đầu của vòng (f, theo bit của mã 92):
     1 biên ngoài, 16 đảo ngoài cùng, 0 vòng sâu hơn, 8 khung chữ. Không có f: tính theo bậc lồng nhau. */
  const allPolys = (h) => (h.af ? CAD.Curves.bentLoops(h, h.loops) : h.loops).map(loopPts); // h.af: đang REFEDIT tham chiếu phóng lệch (curves.js)
  const isText = (l) => !!(l[0] && l[0].f & 8);
  const setF = (l, f) => { const p = Object.assign({}, l[0]); if (f == null) delete p.f; else p.f = f; return [p, ...l.slice(1)]; };
  /** Vai trò của từng vòng */
  function roles(loops) {
    const need = loops.some((l) => l[0] && l[0].f == null); if (!need) return loops.map((l) => l[0].f);
    const ix = loops.map((_, i) => i).filter((i) => !isText(loops[i])), N = ix.length > 1500 ? ix.map((_, k) => (k ? [0] : [])) : nesting(ix.map((i) => loopPts(loops[i]))); // quá nhiều vòng: vòng đầu là biên ngoài
    const out = loops.map((l) => (l[0] ? l[0].f : 0)); ix.forEach((i, k) => { if (out[i] == null) out[i] = [1, 16][N[k].length] || 0; }); return out;
  }
  const EFF = new WeakMap();
  /** Các vòng có hiệu lực theo kiểu đảo: tô chẵn–lẻ các vòng này ra đúng vùng AutoCAD tô */
  function effLoops(h) {
    const isl = h.isl || 0, L = h.loops; if (!isl && !L.some(isText)) return L;
    const c = EFF.get(L); if (c && c.isl === isl && c.n === L.length) return c.out;
    const R = isl ? roles(L) : null; let out = L.filter((l, i) => !isText(l) && (!isl || R[i] & 1 || (isl === 1 && R[i] & 16)));
    if (isl !== 2 && out.length < L.length) { // chữ: luôn chừa ra; khung nằm hẳn ngoài phần tô thì bỏ
      const T = L.filter(isText); if (T.length) { const F = cutTexts(out, T); EFF.set(L, { isl, n: L.length, out: out.concat(T.filter((l) => F.hit.has(l))), fill: F.fill }); return EFF.get(L).out; }
    }
    EFF.set(L, { isl, n: L.length, out }); return out;
  }
  /** Các vòng để tô chẵn–lẻ ra đúng phần nhìn thấy: như effLoops, nhưng khung chữ vắt qua biên, qua đảo hay chồng khung khác đã cắt gọn */
  const fillLoops = (h) => { const e = effLoops(h), c = EFF.get(h.loops); return (c && c.out === e && c.fill) || e; };
  const boxOf = (P) => { const b = G.bboxEmpty(); for (const p of P) G.bboxAdd(b, p); return b; };
  /** Phần của đa giác P nằm trong đa giác lồi C (ngược chiều kim đồng hồ). Đa giác lõm có thể cho cạnh trùng nhau: tô chẵn–lẻ vẫn đúng */
  const clipTo = (P, C) => {
    let S = P; for (let i = 0; i < C.length && S.length; i++) {
      const a = C[i], b = C[(i + 1) % C.length], nx = a.y - b.y, ny = b.x - a.x, T = [], d = (p) => (p.x - a.x) * nx + (p.y - a.y) * ny; let q = S[S.length - 1], dq = d(q);
      for (const p of S) { const dp = d(p); if ((dp >= 0) !== (dq >= 0)) { const t = dq / (dq - dp); T.push({ x: q.x + (p.x - q.x) * t, y: q.y + (p.y - q.y) * t }); } if (dp >= 0) T.push(p); q = p; dq = dp; } S = T;
    }
    return S;
  };
  const pArea = (P) => Math.abs(G.polyArea(P)), ccw = (l) => { const P = l.map((p) => ({ x: p.x, y: p.y })); return G.polyArea(P) < 0 ? P.reverse() : P; };
  /** Khung chữ l nằm trong đa giác P bao nhiêu: 0 ngoài, 1 một phần, 2 trọn vẹn */
  const boxIn = (l, P) => { const C = ccw(l), A = pArea(C), a = pArea(clipTo(P, C)); return !(a > 1e-9 * A) ? 0 : a < A * (1 - 1e-9) ? 1 : 2; };
  /* ---------- Phần tính bằng Rust (rust/glkern/src/hat.rs) ---------- */
  /** Gọi việc op với các số a và các danh sách vòng; rỗng: WebAssembly chưa nạp */
  function hat(op, a, ...lists) {
    const g = CAD.GL && CAD.GL.GLK, X = g && g.ex; if (!X || !X.hat_run) return []; let n = 1 + a.length; for (const L of lists) { n++; for (const l of L) n += 1 + 3 * l.length; }
    const at = X.glk_inp(n), D = new Float64Array(X.memory.buffer, at, n); D[0] = op; D.set(a, 1); let o = 1 + a.length; for (const L of lists) { D[o++] = L.length; for (const l of L) { D[o++] = l.length; for (const p of l) { D[o++] = p.x; D[o++] = p.y; D[o++] = p.b || 0; } } }
    const m = X.hat_run(); return new Float64Array(X.memory.buffer, X.glk_out(), m).slice();
  }
  /** Bỏ các khung chữ T khỏi vùng tô chẵn–lẻ B, lần lượt từng khung: vùng ⊕ (vùng ∩ khung). → { fill: các vòng, hit: khung có tác dụng } */
  function cutTexts(B, T) {
    const R = hat(2, [], B, T); if (!R.length) return { fill: B, hit: new Set() }; let i = 1 + R[0]; const hit = new Set(Array.from(R.subarray(1, i), (k) => T[k])), fill = [];
    while (i < R.length) { const k = R[i++], n = R[i++]; if (k < 2) { fill.push((k ? T : B)[n]); continue; } const l = new Array(n); for (let j = 0; j < n; j++, i += 2) l[j] = { x: R[i], y: R[i + 1], b: 0 }; fill.push(l); }
    return { fill, hit };
  }
  const rawLoops = (h) => { const L = fillLoops(h); return h.af ? CAD.Curves.bentLoops(h, L) : L; }, polys = (h) => rawLoops(h).map(loopPts);
  /** Hai vòng có cùng hình không (cung chia đoạn từ điểm đầu khác nhau: khung lệch chút ít) */
  const shape = (l) => { const b = G.bboxEmpty(); for (const p of loopPts(l)) G.bboxAdd(b, p); return { b, s: Math.abs(loopArea(l)) }; };
  const sameLoop = (x, y) => sameShape(shape(x), shape(y));
  const sameShape = (x, y) => { const a = x.b, b = y.b, s = x.s, t = 5e-3 * (a.maxx - a.minx + a.maxy - a.miny); return ['minx', 'miny', 'maxx', 'maxy'].every((c) => Math.abs(a[c] - b[c]) <= t) && Math.abs(s - y.s) <= 1e-6 * s; };
  /** Thêm các vòng của một vùng (có f) vào danh sách: vòng trùng một vòng đang có hiệu lực thì hai vòng khử nhau (tô vào đảo của chính mặt cắt) */
  function mergeLoops(list, fresh, isl) {
    const on = (l) => !isText(l) && (!isl || !!(l[0].f & (isl === 1 ? 17 : 1))); let next = list.slice(), hit = false;
    if (isl && next.some((l) => l[0].f == null)) { const R = roles(next); next = next.map((l, i) => setF(l, R[i])); }
    const SH = new Map(), sh = (l) => { let q = SH.get(l); if (!q) SH.set(l, (q = shape(l))); return q; };
    if (fresh.some((l) => l[0].f == null)) { const R = roles(fresh); fresh = fresh.map((l, i) => setF(l, R[i])); } // vòng đã bỏ vai trò (Normal)
    if (!next.length) next = fresh.slice();
    else for (const l of fresh) {
      const i = next.findIndex((x) => isText(x) === isText(l) && sameShape(sh(x), sh(l))); if (i < 0) { next.push(l); continue; }
      if (isText(l) || !(l[0].f & (isl === 2 ? 1 : 17))) continue; hit = true; if (on(next[i])) next.splice(i, 1); else next[i] = l;
    }
    if (hit && isl === 1) { const A = next.filter(on), N = nesting(A.map(loopPts)); A.forEach((l, k) => { next[next.indexOf(l)] = setF(l, N[k].length % 2 ? 16 : 1); }); }
    return isl ? next : next.map((l) => (isText(l) || l[0].f == null ? l : setF(l)));
  }
  /** Đổi kiểu đảo: tính lại vai trò của các vòng */
  function setIsl(h, v) {
    v = v === 1 || v === 2 ? v : 0; if ((h.isl || 0) === v) return h; const L = h.loops.map((l) => (isText(l) ? l : setF(l))), R = v ? roles(L) : null;
    h.loops = L.map((l, i) => (!v || isText(l) ? l : setF(l, R[i]))); if (v) h.isl = v; else delete h.isl; if (h.assoc && h.assoc.hs) h.assoc.hs = loopsKey(h); return h;
  }
  /** Khung chữ (nới 0,25 chiều cao chữ như AutoCAD) của chữ, kích thước, chữ trong khối */
  function textLoops(e, doc, depth = 0) {
    const box = (t) => { // góc theo thứ tự dưới trái, dưới phải, trên phải, trên trái; đáy đã chừa sẵn 0,25h cho nét móc (g, p, y…)
      if (!t.h || !String(t.text == null ? '' : t.text).trim()) return []; const c = E.textCorners(t), k = 0.25 * t.h, r = t.rot || 0, low = /[gjpqyQ,;()\[\]{}|_\u1EA0-\u1EF9]/.test(t.text) ? k : 0;
      const mv = (p, x, y) => { const d = G.rot({ x, y }, { x: 0, y: 0 }, r); return { x: p.x + d.x, y: p.y + d.y, b: 0 }; }; const L = [mv(c[0], -k, -low), mv(c[1], k, -low), mv(c[2], k, k), mv(c[3], -k, k)]; L[0].f = 8; return [L];
    };
    if (e.type === 'text') return e.hidden ? [] : box(e);
    if (e.type === 'dim') return E.dimGeom(e, E.dimSt(doc, e)).texts.filter((t) => t.s).flatMap((t) => box({ p: t.p, rot: t.rot, text: t.s, h: t.h, ha: t.ha, va: t.va }));
    if (e.type === 'insert' && depth < 4) { const b = doc && doc.blocks[String(e.name).toUpperCase()]; if (!b || !b.ents || b.ents.length > 5000 || !b.ents.some((x) => /^(text|dim|insert|attdef)$/.test(x.type))) return []; return E.explode(e, doc).filter((x) => /^(text|dim|insert)$/.test(x.type)).flatMap((x) => textLoops(x, doc, depth + 1)); }
    return [];
  }
  /** Dò vùng quanh điểm pt: các vòng có vai trò (biên ngoài, đảo, đảo sâu, chữ) và id của đối tượng chỉ góp đảo sâu hoặc chữ (opt).
   *  texts: đối tượng có thể chứa chữ */
  function findRegion(doc, pt, ents, opt, texts) {
    const r = findBoundary(doc, pt, ents, opt); if (!r) return null; const deep = r.deep || { loops: [], src: [] };
    const L = [...r.loops.map((l, i) => setF(l, i ? 16 : 1)), ...deep.loops.map((l) => setF(l, 0))], ids = new Set(deep.src); let pl = null;
    for (const e of texts || []) {
      const b = E.bbox(e, doc), B = r.ptsBox, m = 0.3 * (e.h || 0); if (!b || b.minx - m > B.maxx || b.maxx + m < B.minx || b.miny - m > B.maxy || b.maxy + m < B.miny) continue;
      for (const l of textLoops(e, doc)) { if (!pl) pl = loopPts(L[0]); const k = boxIn(l, pl); if (!k) continue; L.push(k === 2 ? l : setF(l, 9)); if (!r.src.includes(e.id)) ids.add(e.id); } // vắt qua biên: vẫn chừa phần chữ nằm trong (cờ 1 + 8 như AutoCAD)
    }
    return Object.assign({}, r, { all: L, opt: [...ids] });
  }
  const pathOf = (ctx, h) => {
    ctx.beginPath();
    for (const loop of fillLoops(h)) {
      const n = loop.length; if (n < 2) continue;
      ctx.moveTo(loop[0].x, loop[0].y);
      for (let i = 0; i < n; i++) {
        const p = loop[i], q = loop[(i + 1) % n];
        if (p.b && Math.abs(p.b) > 1e-9 && !G.eq(p, q, 1e-12)) {
          const a = G.bulgeArc(p, q, p.b);
          ctx.arc(a.c.x, a.c.y, a.r, G.ang(a.c, p), G.ang(a.c, q), p.b < 0);
        } else ctx.lineTo(q.x, q.y);
      }
      ctx.closePath();
    }
  };
  const inside = (pls, p) => {
    let c = false;
    for (const pts of pls) for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[i], b = pts[j];
      if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) c = !c;
    }
    return c;
  };

  /* ---------- Đường mẫu ---------- */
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
  /** Khoảng cách nhỏ nhất giữa các đường mẫu (để quyết định vẽ chi tiết hay tô mờ) */
  const minSpacing = (h) => { const f = patOf(h).f; if (!f) return Infinity; return Math.min(...f.map((x) => Math.abs(x[4]) || Infinity)) * (h.scale || 1); };

  /** Gốc mẫu tô theo khung của các vòng: corner 'BL' | 'BR' | 'TR' | 'TL' | 'C' (HPORIGINMODE của AutoCAD) */
  const cornerOf = (loops, c) => { const b = bboxOf({ loops }); return c === 'C' ? { x: (b.minx + b.maxx) / 2, y: (b.miny + b.maxy) / 2 } : { x: c[1] === 'L' ? b.minx : b.maxx, y: c[0] === 'B' ? b.miny : b.maxy }; };
  /** Tách gốc mẫu khỏi định nghĩa đọc từ file: các đường của mẫu có trong thư viện lệch chung một đoạn → { org, pdef } hoặc null */
  function splitOrigin(pat, pdef, scale, ang) {
    const q = fitLib(pat, pdef); if (!q || Math.hypot(q.x, q.y) * scale < 1e-9) return null;
    return { org: G.rot({ x: q.x * scale, y: q.y * scale }, { x: 0, y: 0 }, ang), pdef: pdef.map((f) => [f[0], f[1] - q.x, f[2] - q.y, ...f.slice(3)]) };
  }
  const flatF = (L) => [L.length, ...L.flatMap((f) => [f.length, ...f])];
  /** So các đường của mẫu với thư viện (Rust): { t: góc xoay thêm (độ), k: tỉ số cỡ, x, y: gốc lệch }; null: không phải mẫu đó */
  function fitLib(pat, f) { const P = isUser(pat) ? { f: userFams(f.length === 2) } : PATTERNS[String(pat || '').toUpperCase()], R = P && P.f ? hat(9, [...flatF(P.f), ...flatF(f)]) : []; return R.length ? { t: R[0], k: R[1], x: R[2], y: R[3] } : null; }
  const turnF = (f, t) => { const R = hat(10, [t, ...flatF(f)]), o = []; for (let i = 0; i < R.length; i += 1 + R[i]) o.push(Array.from(R.subarray(i + 1, i + 1 + R[i]))); return o; };
  /** Góc (độ) đã cộng vào các đường của mẫu do tô trong UCS xoay; null: mẫu không có trong thư viện nên không biết */
  const turnOf = (h) => { if (isSolid(h)) return null; const f = patOf(h).f, q = f && fitLib(h.pat, f); return q && q.t; };
  /** Đặt góc đó bằng t (độ). Như AutoCAD: góc mẫu (mã 52) tính từ trục X của UCS, các đường = thư viện + góc mẫu + góc UCS */
  function setTurn(h, t) {
    const t0 = turnOf(h); if (t0 == null || t == null) return h; const d = (((t - t0) % 360) + 360) % 360; if (d < 1e-7 || 360 - d < 1e-7) return h; const f = turnF(patOf(h).f, d); h.pdef = f;
    const P = PATTERNS[String(h.pat || '').toUpperCase()], z = ((t % 360) + 360) % 360; if (P && !P.user && P.f && (z < 1e-7 || 360 - z < 1e-7)) { const q = fitLib(h.pat, f); if (q && Math.abs(q.k - 1) < 1e-9 && Math.hypot(q.x, q.y) < 1e-9) delete h.pdef; } return h;
  }
  const ucsTurn = (doc) => G.deg(CAD.UCS.cur(doc).a);
  /** Đoạn thẳng mẫu đã cắt theo vùng (dùng cho xuất DXF/SVG/EXPLODE) */
  /** Các họ đường của mẫu, dạng số cho Rust: gốc, hướng, pháp tuyến, bước dọc, bước ngang, số nét, tổng dài, các nét */
  function famsOf(fams, s, A, org) {
    const o = [fams.length]; for (const f of fams) { const a = G.rad(f[0]) + A, ux = Math.cos(a), uy = Math.sin(a), q = G.add(org, G.rot({ x: f[1] * s, y: f[2] * s }, { x: 0, y: 0 }, A)), d = f.slice(5).map((v) => v * s); o.push(q.x, q.y, ux, uy, -uy, ux, f[3] * s, f[4] * s, d.length, d.reduce((t, v) => t + Math.abs(v), 0), ...d); } return o;
  }
  function segments(h, limit = 200000) {
    const F = patOf(h).f; if (!F) return []; const s = h.scale || 1, R = hat(3, [30000, limit, 1e-3 * s, ...famsOf(F, s, h.ang || 0, h.org || { x: 0, y: 0 })], rawLoops(h)), out = [];
    for (let i = 0; i < R.length; i += 4) out.push([{ x: R[i], y: R[i + 1] }, { x: R[i + 2], y: R[i + 3] }]); return out;
  }
  /** Chia vùng tô đặc thành hình thang (SOLID trong DXF R12) */
  function trapezoids(h) { const R = hat(4, [], rawLoops(h)), out = []; for (let i = 0; i < R.length; i += 6) { const [y0, y1, a, b, c, d] = R.subarray(i, i + 6); out.push([{ x: a, y: y0 }, { x: b, y: y0 }, { x: c, y: y1 }, { x: d, y: y1 }]); } return out; }
  /** Diện tích có dấu chính xác của một vòng (kể cả cung bulge) */
  const loopArea = (loop) => {
    let a = G.polyArea(loop); const n = loop.length;
    for (let i = 0; i < n; i++) {
      const p = loop[i], q = loop[(i + 1) % n];
      if (p.b && Math.abs(p.b) > 1e-12 && !G.eq(p, q, 1e-12)) { const ar = G.bulgeArc(p, q, p.b); const th = G.sweep(ar.a1, ar.a2); a += (p.b > 0 ? 1 : -1) * ar.r * ar.r * (th - Math.sin(th)) / 2; }
    }
    return a;
  };
  /** Diện tích vùng theo quy tắc chẵn-lẻ (vòng lồng nhau xen kẽ cộng/trừ) */
  const areaOf = (h) => hat(1, [], effLoops(h).filter((l) => !isText(l)))[0] || 0; // không trừ khung chữ, như lệnh AREA của AutoCAD
  /** Khung bao của các điểm chia vòng (loopPts), không dựng danh sách điểm */
  const bboxOf = (h) => {
    const b = G.bboxEmpty();
    for (const l of rawLoops(h)) for (let i = 0, n = l.length; i < n; i++) {
      const p = l[i]; G.bboxAdd(b, p); if (!(p.b && Math.abs(p.b) > 1e-9)) continue; const q = l[i + 1 === n ? 0 : i + 1]; if (G.eq(p, q, 1e-12)) continue;
      const a = G.bulgeArc(p, q, p.b), sw = G.sweep(a.a1, a.a2), m = Math.max(8, Math.min(256, Math.ceil(sw / (G.TAU / 96)))); G.bboxArc(b, a.c.x, a.c.y, a.r, a.a1, sw, m, 1, m - 1);
    }
    return b;
  };

  /* ---------- Vẽ lên canvas (không gian thế giới) ---------- */
  function draw(ctx, h, view, color, dashPx, bg) { // bg: màu nền của mẫu
    const px = 1 / view.scale;
    ctx.save(); ctx.fillStyle = color; ctx.strokeStyle = color;
    pathOf(ctx, h); const al = /^#[0-9a-f]{8}$/i.test(color) ? parseInt(color.slice(7), 16) / 255 : 1; // độ đục (đối tượng trong suốt)
    if (dashPx) { ctx.setLineDash(dashPx.map((v) => v * px)); ctx.lineWidth = 2 * px; ctx.stroke(); ctx.globalAlpha = 0.18; ctx.fill('evenodd'); ctx.restore(); return; }
    if (h.grad) {
      const g = gradSpec(h);
      if (g) {
        const gr = g.kind === 'lin' ? ctx.createLinearGradient(g.p0.x, g.p0.y, g.p1.x, g.p1.y) : ctx.createRadialGradient(g.c.x, g.c.y, 0, g.c.x, g.c.y, Math.max(g.r, 1e-9));
        for (const [t, c] of g.stops) gr.addColorStop(t, c);
        ctx.fillStyle = gr; ctx.globalAlpha *= al;
      }
      ctx.fill('evenodd'); ctx.restore(); return;
    }
    if (isSolid(h)) { ctx.fill('evenodd'); ctx.restore(); return; }
    if (bg) { ctx.fillStyle = bg; ctx.fill('evenodd'); ctx.fillStyle = color; }
    { const sp = minSpacing(h) * view.scale; if (sp < 2) { ctx.globalAlpha = Math.min(0.85, Math.max(0.6, 1.2 / Math.max(sp, 1e-3))); ctx.fill('evenodd'); ctx.restore(); return; } } // mẫu dày: đậm theo mật độ nét như AutoCAD
    ctx.clip('evenodd');
    const vb = view.viewBox(); const bb = bboxOf(h);
    const clipBox = { minx: Math.max(vb.minx, bb.minx), miny: Math.max(vb.miny, bb.miny), maxx: Math.min(vb.maxx, bb.maxx), maxy: Math.min(vb.maxy, bb.maxy) };
    if (clipBox.minx > clipBox.maxx || clipBox.miny > clipBox.maxy) { ctx.restore(); return; }
    const lines = patternLines(h, clipBox, 8000);
    if (!lines) { ctx.globalAlpha = 0.6; ctx.fill('evenodd'); ctx.restore(); return; }
    ctx.lineWidth = px; ctx.lineCap = 'butt';
    let curKey = null;
    for (const L of lines) {
      const key = L.dashes.join(',');
      if (key !== curKey) {
        if (curKey !== null) ctx.stroke();
        ctx.beginPath(); curKey = key;
        if (L.dashes.length) ctx.setLineDash(L.dashes.map((v) => (v === 0 ? px : Math.abs(v)))); else ctx.setLineDash([]);
      }
      if (L.dashes.length) {
        // Mỗi đường cần độ lệch nét riêng → vẽ riêng
        ctx.stroke(); ctx.beginPath();
        const tot = L.dashes.reduce((s, v) => s + (v === 0 ? px : Math.abs(v)), 0);
        ctx.lineDashOffset = ((L.t0 % tot) + tot) % tot;
        const a = G.add(L.base, G.mul(L.u, L.t0)), b = G.add(L.base, G.mul(L.u, L.t1));
        ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); ctx.beginPath();
      } else {
        const a = G.add(L.base, G.mul(L.u, L.t0)), b = G.add(L.base, G.mul(L.u, L.t1));
        ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  /* ---------- Dò đường bao kín quanh một điểm (như BHATCH "Pick points") ---------- */
  /** Dò theo khung lớn dần quanh điểm chọn: chỉ đối tượng có khung bao chạm khung dò. Vùng tìm được (cả đảo) nằm hẳn trong khung
   *  (chừa lề) thì là đúng vùng khi xét mọi đối tượng: đối tượng nằm ngoài khung chỉ cắt các nét ở ngoài khung, không chia hay
   *  thêm cạnh vào vùng đó, và mọi mặt chứa điểm nhỏ hơn đều lồng bên trong. Trước đây bản vẽ lớn ở mức phóng toàn bộ phải dựng
   *  đồ thị giao của cả bản vẽ (rất chậm, có thể hết bộ nhớ). */
  let PC = null; // nét của từng đối tượng, dùng chung cho mọi khung dò của một lần tìm (khối lớn: bung lại rất lâu)
  const primsOf = (e, doc) => { if (!PC) return E.prims(e, doc); let r = PC.get(e); if (!r) { r = E.prims(e, doc); PC.set(e, r); } return r; };
  let LC = null; // các nét nối khe đã tính (cùng danh sách đối tượng, cùng khe)
  let BC = null; // đồ thị mặt đang giữ trong Rust (hb_build): [{ ents, doc, k, at, n }]
  let KC = null; // dấu của các vòng (loopsKey): cùng mảng vòng thì cùng dấu
  /** Nhiều lần dò liên tiếp mà đối tượng biên và các vòng không đổi: tính nét, nét nối khe, đồ thị mặt, dấu của vòng một lần */
  function sharing(f) {
    if (PC) return f(); PC = new Map(); LC = []; BC = []; KC = new Map(); VC = new Map();
    try { return f(); } finally { if (BC.length) CAD.GL.GLK.ex.hb_drop(-1); PC = LC = BC = KC = VC = null; }
  }
  function findBoundary(doc, pt, ents, opt) { return sharing(() => findGap(doc, pt, ents, opt)); }
  function findGap(doc, pt, ents, opt) {
    const tol = opt && opt.gap; if (!(tol > 0)) return findPlain(doc, pt, ents, opt);
    const a = findPlain(doc, pt, ents, opt), big = findBoundary.tooBig, b = findPlain(doc, pt, ents, opt, tol); if (!b) { findBoundary.tooBig = findBoundary.tooBig || (a ? 0 : big); return a; } findBoundary.tooBig = 0;
    if (a && !(Math.abs(loopArea(b.loops[0])) < Math.abs(loopArea(a.loops[0])) * (1 - 1e-9))) return a; b.gap = tol; return b; // vùng nhỏ hơn nhờ nối khe được ưu tiên, như AutoCAD
  }
  /** Các nét nối khe hở không quá tol (HPGAPTOL): từ mỗi đầu nét lơ lửng, kéo dài tới nét khác (tới 2·tol như AutoCAD) hoặc tới chỗ gặp phần kéo dài của đầu kia,
   *  không được thì nối thẳng sang đầu kia hay sang chỗ gần nhất. → các đối tượng tạm không có id (đoạn, cung) */
  function gapLinks(ents, tol, doc) {
    const c = LC && LC.find((x) => x.tol === tol && x.doc === doc && x.ents.length === ents.length && x.ents.every((e, i) => e === ents[i])); if (c) return c.out;
    const out = gapLinksOf(ents, tol, doc); if (LC) { if (LC.length > 15) LC.shift(); LC.push({ ents: ents.slice(), tol, doc, out }); } return out;
  }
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
  function findPlain(doc, pt, ents, opt, gap) {
    const findBoundaryIn = (d, p, L, o) => findIn(d, p, gap ? L.concat(gapLinks(L, gap, d)) : L, o);
    findBoundary.tooBig = 0;
    if (findBoundary.noWindow || (opt && opt.outer && opt.outer.length) || ents.length < 64) return findBoundaryIn(doc, pt, ents, opt);
    const S = CAD.Spatial, ix = S && doc && doc._spatial && doc._spatial.get(doc.entities);
    const bbs = ents.map((e) => { const b = ix ? ix.bboxOf(e) : null; return b || E.bbox(e, doc); });
    const all = G.bboxEmpty(); for (const b of bbs) if (b && isFinite(b.minx) && isFinite(b.maxx)) { G.bboxAdd(all, { x: b.minx, y: b.miny }); G.bboxAdd(all, { x: b.maxx, y: b.maxy }); }
    if (!G.bboxValid(all) || bbs.some((b) => !b || Number.isNaN(b.minx) || Number.isNaN(b.miny) || Number.isNaN(b.maxx) || Number.isNaN(b.maxy))) return findBoundaryIn(doc, pt, ents, opt);
    let r = Math.max(Math.max(all.maxx - all.minx, all.maxy - all.miny) / 256, gap ? 50 * gap : 0); if (!(r > 0)) return findBoundaryIn(doc, pt, ents, opt);
    for (;;) {
      const W = { minx: pt.x - r, miny: pt.y - r, maxx: pt.x + r, maxy: pt.y + r };
      if (W.minx <= all.minx && W.miny <= all.miny && W.maxx >= all.maxx && W.maxy >= all.maxy) return findBoundaryIn(doc, pt, ents, opt);
      const sub = []; for (let i = 0; i < ents.length; i++) { const b = bbs[i]; if (b.minx <= W.maxx && b.maxx >= W.minx && b.miny <= W.maxy && b.maxy >= W.miny) sub.push(ents[i]); }
      if (sub.length < ents.length) {
        const res = findBoundaryIn(doc, pt, sub, opt); if (findBoundary.tooBig) return null;
        if (res && res.ptsBox) { const m = r * 0.05, b = res.ptsBox; if (b.minx > W.minx + m && b.miny > W.miny + m && b.maxx < W.maxx - m && b.maxy < W.maxy - m) return res; }
      }
      r *= 4;
    }
  }
  /** Bước 2–8 của findBoundaryIn bằng Rust (rust/glkern/src/hb.rs, trùng từng bit). undefined: chưa nạp / dữ liệu lạ → JS làm.
   *  Nhóm nét vừa phải: Rust giữ đồ thị mặt tới hết lượt sharing, điểm sau trên cùng nhóm đối tượng chỉ còn phải hỏi (at: prims rỗng) */
  const KEEP = 200000, kept = (ents, doc) => (BC && BC.find((x) => x.doc === doc && x.ents.length === ents.length && x.ents.every((e, i) => e === ents[i]))) || null;
  function boundaryRS(pt, prims, ents, outer, doc, had) {
    if (!rsReady()) return undefined; const X = CAD.GL.GLK.ex; let m, code = had && had.code;
    // mã nguồn: chỉ số đối tượng đầu tiên có id đó (-1: không có id) — cùng phép so như Set các id của JS
    if (!code) { code = new Map(); ents.forEach((e, i) => { if (e.id != null && !code.has(e.id)) code.set(e.id, i); }); }
    const cs = (id) => (id == null ? -1 : code.has(id) ? code.get(id) : -1);
    const oc = outer ? outer.map((id) => (code.has(id) ? code.get(id) : -2)) : [], put = (h) => { const p = X.glk_inp(oc.length); new Float64Array(X.memory.buffer, p, oc.length).set(oc); return X.hb_ask(h.k, pt.x, pt.y); };
    if (had) m = put(had);
    else {
      const n = prims.length, len = 4 + 8 * n + oc.length; const ptr = X.glk_inp(len); const D = new Float64Array(X.memory.buffer, ptr, len);
      D[0] = pt.x; D[1] = pt.y; D[2] = n; D[3] = oc.length; let o = 4;
      for (const P of prims) {
        if (P.k === 'L') { D[o] = 0; D[o + 1] = cs(P.src); D[o + 2] = P.a.x; D[o + 3] = P.a.y; D[o + 4] = P.b.x; D[o + 5] = P.b.y; D[o + 6] = 0; D[o + 7] = 0; }
        else { D[o] = 1; D[o + 1] = cs(P.src); D[o + 2] = P.c.x; D[o + 3] = P.c.y; D[o + 4] = P.r; D[o + 5] = P.a1; D[o + 6] = P.a2; D[o + 7] = P.full ? 1 : 0; }
        o += 8;
      }
      for (const c of oc) D[o++] = c;
      if (BC && n <= KEEP && X.hb_build) {
        const k = X.hb_build(); if (k < 0) return undefined; const h = { ents: ents.slice(), doc, code, k, n }; BC.push(h);
        while (BC.length > 1 && BC.reduce((t, x) => t + x.n, 0) > KEEP) X.hb_drop(BC.shift().k); m = put(h);
      } else m = X.hb_find();
    }
    const R = new Float64Array(X.memory.buffer, X.glk_out(), m);
    if (R[0] < 0) return undefined; if (R[0] === 0) return null;
    let k = 1; const nl = R[k++], loops = [];
    for (let i = 0; i < nl; i++) { const c = R[k++], L = []; for (let j = 0; j < c; j++) { L.push({ x: R[k], y: R[k + 1], b: R[k + 2] }); k += 3; } loops.push(L); }
    const ids = (c) => { const a = []; for (let j = 0; j < c; j++) a.push(ents[R[k + j]].id); k += c; return a; };
    const src = ids(R[k++]); const out = ids(R[k++]); const area = R[k++];
    const res = { loops, src, outer: out, area };
    Object.defineProperty(res, 'ptsBox', { value: { minx: R[k], miny: R[k + 1], maxx: R[k + 2], maxy: R[k + 3] }, enumerable: false }); k += 4;
    const nd = R[k++]; if (nd) { const D2 = []; for (let i = 0; i < nd; i++) { const c = R[k++], L = []; for (let j = 0; j < c; j++) { L.push({ x: R[k], y: R[k + 1], b: R[k + 2] }); k += 3; } D2.push(L); } res.deep = { loops: D2, src: ids(R[k++]) }; }
    return res;
  }
  // số nét nguyên thủy tối đa của một lần dò (findBoundary.tooBig: số nét khi vượt): bản JS / bản Rust (~1,3 triệu nét ≈ 10 s, 700 MB)
  findBoundary.MAXP = 250000; findBoundary.MAXP_RS = 1500000;
  const rsReady = () => { const GLK = CAD.GL && CAD.GL.GLK, X = GLK && GLK.ex; return !!(findBoundary.rs !== false && X && GLK.use && X.hb_find); };
  function findIn(doc, pt, ents, opt) {
    const outer = opt && opt.outer && opt.outer.length ? opt.outer : null; // mặt cắt liên kết: vùng phải có đủ các đối tượng bao ngoài cũ
    if (!(opt && opt.outline) && rsReady()) { const h = kept(ents, doc); if (h) return boundaryRS(pt, null, ents, outer, doc, h); }
    // 1. Thu thập nguyên thủy
    const prims = [];
    for (const e of ents) for (const P0 of primsOf(e, doc)) {
      const P = Object.assign({}, P0, { src: e.id });
      if (P.k === 'L') { if (G.dist(P.a, P.b) > 1e-9) prims.push(P); }
      else if (P.k === 'C') prims.push({ k: 'A', c: P.c, r: P.r, a1: 0, a2: G.TAU, full: true, src: e.id });
      else prims.push(P);
    }
    const lim = rsReady() ? findBoundary.MAXP_RS : findBoundary.MAXP;
    if (prims.length > lim) { findBoundary.tooBig = prims.length; return null; } // quá lớn: dừng (trước đây treo / hết bộ nhớ)
    if (!(opt && opt.outline)) { const r = boundaryRS(pt, prims, ents, outer, doc); if (r !== undefined) return r; }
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
    if (!fin || findBoundary.brute) { for (let i = 0; i < prims.length; i++) for (let j = i + 1; j < prims.length; j++) pair(i, j); }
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
    if (findBoundary.oldPrune) { // cách cũ (đối chiếu trong phép thử)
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

  /** Đường bao từ đối tượng kín đã chọn (đa tuyến kín, đường tròn) */
  function loopFromEntity(e) {
    if (e.af) e = CAD.Curves.unaf(e);
    if (e.type === 'circle') return [{ x: e.c.x + e.r, y: e.c.y, b: 1 }, { x: e.c.x - e.r, y: e.c.y, b: 1 }];
    if (e.type === 'pline' && (e.closed || (e.pts.length > 2 && G.eq(e.pts[0], e.pts[e.pts.length - 1], 1e-9)))) {
      const pts = e.pts.map((p) => ({ x: p.x, y: p.y, b: p.b || 0 })); if (!e.closed) pts.pop(); return pts;
    }
    if (e.type === 'solid') return E.solidPts(e).map((p) => ({ x: p.x, y: p.y, b: 0 }));
    if (CAD.Curves && CAD.Curves.isCurve(e)) { // elip đủ / spline kín
      const closed = e.type === 'ellipse' ? CAD.Curves.eFull(e) : CAD.Curves.sClosedGeom(e); if (!closed) return null;
      const pts = CAD.Curves.curvePts(e).map((p) => ({ x: p.x, y: p.y, b: 0 })); pts.pop(); return pts;
    }
    return null;
  }

  /** Đường bao từ các đối tượng đã chọn: đối tượng kín cho một vòng; khối và nét rời ghép lại, lấy đường bao ngoài của từng cụm.
   *  → { loops, ids: Set các đối tượng đã dùng } hoặc null */
  function selLoops(ents, doc, gap) {
    const loops = [], ids = new Set(), open = []; let gp = 0;
    for (const e of ents) {
      if (!e || e.type === 'hatch' || e.type === 'text' || e.type === 'dim') continue;
      const l = loopFromEntity(e); if (l) { loops.push(l); ids.add(e.id); } else open.push(e);
    }
    if (open.length) {
      let r = findIn(doc, { x: 0, y: 0 }, open, { outline: true });
      if (gap > 0 && !(r && open.every((e) => r.src.has(e.id)))) { const q = findIn(doc, { x: 0, y: 0 }, open.concat(gapLinks(open, gap, doc)), { outline: true }); if (q && (!r || q.src.size > r.src.size)) { r = q; gp = gap; } } // còn nét chưa khép: nối khe hở
      if (r) { loops.push(...r.loops); for (const id of r.src) ids.add(id); }
    }
    return loops.length ? Object.assign({ loops, ids }, gp ? { gap: gp } : {}) : null;
  }

  /* ---------- Gắn vào hệ thống đối tượng ---------- */
  const base = Object.assign({}, E);
  E.prims = (e, doc) => e.type === 'hatch' ? [] : base.prims(e, doc);
  E.bbox = (e, doc) => e.type === 'hatch' ? bboxOf(e) : base.bbox(e, doc);
  E.tess = (e, doc) => e.type === 'hatch' ? polys(e).map((p) => [...p, p[0]]) : base.tess(e, doc);
  E.hitDist = (e, p, doc) => {
    if (e.type !== 'hatch') return base.hitDist(e, p, doc);
    const pls = polys(e); if (inside(pls, p)) return 0;
    let d = Infinity; for (const pts of pls) for (let i = 0; i < pts.length; i++) d = Math.min(d, G.distToSeg(p, pts[i], pts[(i + 1) % pts.length])); return d;
  };
  E.crossRect = (e, r, doc) => {
    if (e.type !== 'hatch') return base.crossRect(e, r, doc);
    if (base.crossRect(e, r, doc)) return true;
    return inside(polys(e), { x: (r.minx + r.maxx) / 2, y: (r.miny + r.maxy) / 2 });
  };
  E.snapPts = (e, doc) => e.type === 'hatch' ? { end: [], mid: [], cen: [], qua: [], node: [], ins: [] } : base.snapPts(e, doc);
  E.grips = (e, doc) => { if (e.type !== 'hatch') return base.grips(e, doc); const b = bboxOf(e); return [{ x: (b.minx + b.maxx) / 2, y: (b.miny + b.maxy) / 2 }]; };
  E.moveGrip = (e, i, p, doc) => {
    if (e.type !== 'hatch') return base.moveGrip(e, i, p, doc);
    const b = bboxOf(e); return E.transform(e, CAD.M.translate(p.x - (b.minx + b.maxx) / 2, p.y - (b.miny + b.maxy) / 2));
  };
  /* Phép lật (đo với AutoCAD 2027). MIRROR với MIRRHATCH = 0: đường mẫu và gốc mẫu giữ nguyên, chỉ biên lật. MIRRHATCH = 1: từng đường của mẫu
     lật theo, góc của mặt cắt (52) giữ nguyên; hướng chuyển màu không đổi. Trong tham chiếu khối bị lật (E.place): cả mẫu lẫn chuyển màu lật theo. */
  let mirPat = false;
  E.mirrorHatch = (e, m) => { const o = mirPat; mirPat = true; try { return E.transform(e, m); } finally { mirPat = o; } };
  /** Lật mẫu của mặt cắt qua ma trận lật m (gốc, từng đường); grad: lật cả hướng chuyển màu. Không đụng tới biên */
  function mirrorPattern(e, m, grad) {
    const M = CAD.M, A = e.ang || 0;
    if (e.grad) { if (grad) { const v = M.vec(m, { x: Math.cos(A), y: Math.sin(A) }); e.ang = G.normAng(Math.atan2(v.y, v.x) + (/CURVED|HEMI/i.test(e.grad.name || '') ? Math.PI : 0)); } return e; } // hai dạng này lệch về một phía của trục: quay thêm nửa vòng
    if (isSolid(e)) return e;
    const s = e.scale || 1, k = Math.sqrt(Math.abs(M.det(m))), z = { x: 0, y: 0 }, r9 = (v) => +v.toFixed(10), o0 = e.org || z;
    const f = patOf(e).f.map((l) => {
      const a = G.rad(l[0]) + A, u = { x: Math.cos(a), y: Math.sin(a) }, n = G.perp(u), w = G.norm(M.vec(m, u)), q = G.perp(w), st = M.vec(m, G.add(G.mul(u, l[3]), G.mul(n, l[4]))), b = G.rot(M.vec(m, G.rot({ x: l[1], y: l[2] }, z, A)), z, -A);
      return [r9(((G.deg(Math.atan2(w.y, w.x) - A) % 360) + 360) % 360), r9(b.x / k), r9(b.y / k), r9(G.dot(st, w) / k), r9(G.dot(st, q) / k), ...l.slice(5)];
    });
    e.org = M.apply(m, o0); e.scale = s; e.pdef = f;
    if (isUser(e.pat) && f.length < 3 && f.every((l) => l.length === 5 && !l[1] && !l[2])) { e.ang = G.normAng(A + G.rad(f[0][0])); e.pdef = userFams(f.length === 2); return e; } // nét liền qua gốc: chỉ cần đổi góc
    const P = PATTERNS[String(e.pat || '').toUpperCase()]; // lật hai lần: lại đúng mẫu của thư viện
    if (P && !P.user && P.f && P.f.length === f.length && P.f.every((l, i) => l.length === f[i].length && l.every((v, j) => { const d = Math.abs(v - f[i][j]); return d < 1e-8 || (!j && Math.abs(d % 360) < 1e-8); }))) delete e.pdef;
    return e;
  }
  E.transform = (e, m) => {
    if (e.type !== 'hatch') return base.transform(e, m);
    if (e.xd) e.xd = CAD.Keep.xmove(e.xd, m); const M = CAD.M; const det = M.det(m); const mir = det < 0;
    if (mir && (mirPat || E.exact())) mirrorPattern(e, m, E.exact()); else if (!mir) e.org = M.apply(m, e.org || { x: 0, y: 0 });
    e.loops = e.loops.map((l) => l.map((p) => { const q = M.apply(m, p), r = { x: q.x, y: q.y, b: mir ? -(p.b || 0) : (p.b || 0) }; if (p.f != null) r.f = p.f; return r; }));
    if (e.assoc && e.assoc.seeds) e.assoc = Object.assign({}, e.assoc, { seeds: e.assoc.seeds.map((p) => Object.assign({}, p, M.apply(m, p))) }); // không ghi đè: bản sao nông (bung khối) dùng chung assoc với định nghĩa
    if (!isSolid(e)) e.scale = (e.scale || 1) * Math.sqrt(Math.abs(det));
    if (!mir) { const v = M.vec(m, { x: 1, y: 0 }); e.ang = G.normAng((e.ang || 0) + Math.atan2(v.y, v.x)); }
    return e;
  };
  E.explode = (e, doc) => {
    if (e.type !== 'hatch') return base.explode(e, doc);
    const props = { layer: e.layer, color: e.color, lt: 'BYLAYER', lw: e.lw, ...CAD.E.trp(e) };
    if (isSolid(e)) return trapezoids(e).map((t) => Object.assign({ type: 'solid', pts: t }, props));
    return segments(e).map(([a, b]) => Object.assign({ type: 'line', p1: a, p2: b }, props));
  };
  E.area = (e) => e.type === 'hatch' ? areaOf(e) : base.area(e);
  E.length = (e) => e.type === 'hatch' ? polys(e).reduce((s, pts) => s + pts.reduce((t, p, i) => t + G.dist(p, pts[(i + 1) % pts.length]), 0), 0) : base.length(e);
  E.TYPE_NAMES.hatch = 'Mặt cắt (Hatch)';

  /* ---------- Mặt cắt liên kết: tự dò lại đường bao khi đối tượng biên thay đổi ---------- */
  const TE = typeof TextEncoder === 'undefined' ? null : new TextEncoder();
  /** Dấu FNV-1a của chuỗi. Chuỗi dài toàn ký tự ASCII: tính bằng Rust (glk_fnv), kết quả như nhau */
  const hash = (str) => { const n = str.length, g = n > 160 && TE && CAD.GL && CAD.GL.GLK, X = g && g.use && g.ex; if (X && X.glk_fnv) { const at = X.glk_inp((n + 7) >> 3), w = TE.encodeInto(str, new Uint8Array(X.memory.buffer, at, n)); if (w.read === n && w.written === n) return (X.glk_fnv(n) >>> 0).toString(36) + ':' + n; } let h1 = 0x811c9dc5; for (let i = 0; i < str.length; i++) { h1 ^= str.charCodeAt(i); h1 = Math.imul(h1, 16777619); } return (h1 >>> 0).toString(36) + ':' + str.length; };
  const geomKey = (e) => { const o = Object.assign({}, e); delete o.id; delete o.bk; delete o.et; delete o.color; delete o.tr; delete o.lt; delete o.lw; delete o.layer; delete o.lts; return JSON.stringify(o); };
  /** Dấu nhận biết hình của định nghĩa khối (kể cả khối lồng); nhớ lại tới khi doc.blockVer đổi */
  const blkKeys = new WeakMap();
  function blkKey(name, doc, depth = 0) {
    const b = doc && doc.blocks && doc.blocks[String(name).toUpperCase()]; if (!b || !b.ents || depth > 16) return '';
    const ver = doc.blockVer || 0, c = blkKeys.get(b); if (c && c.ver === ver && c.ents === b.ents && c.n === b.ents.length) return c.key;
    const key = hash(JSON.stringify([b.base, b.dyn]) + b.ents.map((e) => (e.type === 'hatch' || e.type === 'text' || e.type === 'attdef' ? '' : srcKey(e, doc, depth + 1))).join('|'));
    blkKeys.set(b, { ver, ents: b.ents, n: b.ents.length, key }); return key;
  }
  const srcKey = (e, doc, depth = 0) => (e.type === 'insert' ? geomKey(e) + '#' + blkKey(e.name, doc, depth) : geomKey(e));
  const insMat = (e, doc) => { const b = doc && doc.blocks[String(e.name).toUpperCase()]; return b && CAD.Blocks ? CAD.Blocks.insMatrix(e, b) : null; };
  const srcIds = (a) => [...new Set([...(a.src || []), ...(a.sel || [])])];
  /** Đối tượng biên bắt buộc và đối tượng chỉ góp đảo sâu, chữ (opt: mất đi thì bỏ qua, không mất liên kết) */
  const linkEnts = (a, byId) => [...srcIds(a).map((id) => byId.get(id)), ...(a.opt || []).map((id) => byId.get(id)).filter(Boolean)];
  const loopsKey = (h) => { let k = KC && KC.get(h.loops); if (!k) { k = hash(JSON.stringify(h.loops)); if (KC) KC.set(h.loops, k); } return k; };
  /** Ghi dấu hiện trạng (biên + mặt cắt) sau khi tạo/cập nhật */
  function stampAssoc(h, byId, doc) {
    const a = h.assoc; if (!a) return h;
    const ents = linkEnts(a, byId).filter(Boolean); if (a.opt && !a.opt.length) delete a.opt;
    a.sig = hash(ents.map((e) => srcKey(e, doc)).join('|')); a.hs = loopsKey(h);
    delete a.im; for (const id of [...srcIds(a), ...(a.opt || [])]) { const e = byId.get(id); if (e && e.type === 'insert') { const m = insMat(e, doc); if (m) (a.im = a.im || {})[id] = m; } } // vị trí khối: khối dời/xoay thì điểm chọn đi theo
    let b = G.bboxEmpty(); for (const e of ents) if (!(a.opt || []).includes(e.id)) b = G.bboxUnion(b, E.bbox(e, doc)); a.bb = G.bboxValid(b) ? b : null;
    return h;
  }
  /** Dò lại đường bao từ điểm chọn + đối tượng biên. Trả về loops hoặc null */
  function rebuildLoops(h, byId, doc) {
    const a = h.assoc, ign = h.isl === 2 && (a.seeds || []).length > 0, isl = ign ? 0 : h.isl || 0; let loops = []; const extra = (a.opt || []).map((id) => byId.get(id)).filter(Boolean);
    const pickEnts = (a.src || []).map((id) => byId.get(id));
    const selEnts = (a.sel || []).map((id) => byId.get(id));
    if (pickEnts.some((e) => !e) || selEnts.some((e) => !e)) return null;
    if (selEnts.length) { const r = selLoops(selEnts, doc, a.gap); if (!r || selEnts.some((e) => !r.ids.has(e.id))) return null; loops.push(...r.loops); if (isl) { const old = h.loops.filter((l) => !isText(l)), R = !(a.seeds || []).length && old.length === loops.length && r.ids.size === loops.length ? roles(old) : roles(loops); loops = loops.map((l, i) => setF(l, R[i])); } }
    const self = a.hs && loopsKey(h) !== a.hs; // mặt cắt đã được biến đổi cùng biên: điểm chọn đã đi theo
    const carry = (k) => { // biên ngoài chỉ gồm (các) khối cùng dời/xoay/co giãn như nhau → biến đổi của khối
      const o = a.outer && a.outer[k]; if (self || !a.im || !o || !o.length) return null; let D = null;
      for (const id of o) {
        const e = byId.get(id), m0 = a.im[id]; if (!e || e.type !== 'insert' || !m0) return null; const m = insMat(e, doc), iv = CAD.Blocks.minv(m0); if (!m || !iv) return null;
        const X = CAD.M.mul(m, iv); if (D && X.some((v, i) => Math.abs(v - D[i]) > 1e-6 * (1 + Math.abs(v)))) return null; D = D || X;
      }
      return D.every((v, i) => Math.abs(v - [1, 0, 0, 1, 0, 0][i]) < 1e-12) ? null : D;
    };
    if ((a.seeds || []).length) {
      let nb = G.bboxEmpty(); for (const e of [...pickEnts, ...selEnts]) nb = G.bboxUnion(nb, E.bbox(e, doc));
      const ob = a.bb;
      const mapPt = (p) => { // ánh xạ điểm chọn theo khung bao cũ → mới (biên bị dời/co giãn mà mặt cắt không đi theo)
        if (!ob || !G.bboxValid(nb)) return null;
        const f = (v, o0, o1, n0, n1) => (o1 - o0 > 1e-9 ? n0 + (v - o0) * (n1 - n0) / (o1 - o0) : v + (n0 - o0));
        return { x: f(p.x, ob.minx, ob.maxx, nb.minx, nb.maxx), y: f(p.y, ob.miny, ob.maxy, nb.miny, nb.maxy) };
      };
      const newSeeds = [], cand = pickEnts.concat(extra.filter((e) => e.type !== 'text' && e.type !== 'dim'));
      for (let k = 0; k < a.seeds.length; k++) {
        const sd = a.seeds[k]; if (sd.rm) continue; const opt = a.outer && a.outer[k] ? { outer: a.outer[k] } : {}; if (a.gap) opt.gap = a.gap;
        const mv = carry(k), s0 = mv ? CAD.M.apply(mv, sd) : sd;
        let res = findRegion(doc, s0, cand, opt), used = s0;
        if (!res && !mv) { const q = mapPt(sd); if (q) { res = findRegion(doc, q, cand, opt); used = q; } }
        if (!res) return null;
        newSeeds.push(used); if (loops.length && inside(polys({ loops, isl }), used)) continue; // đã nằm trong vùng tô
        loops = mergeLoops(loops, res.all, isl);
      }
      const pt = (p, k) => { const m = carry(k); return Object.assign({}, p, (m ? CAD.M.apply(m, p) : ob && G.bboxValid(nb) && !self && mapPt(p)) || {}); }, off = a.seeds.map((p, k) => (p.rm ? pt(p, k) : null)).filter(Boolean), real = a.outer && a.outer.filter((_, k) => !a.seeds[k].rm), was = a.outer && a.outer.filter((_, k) => a.seeds[k].rm);
      if (off.length && loops.length) { // đảo đã lấp: bỏ vòng nhỏ nhất chứa điểm đánh dấu; đảo không còn trong biên thì điểm nằm ở vòng ngoài cùng, không bỏ gì
        const ix = loops.map((_, i) => i).filter((i) => !isText(loops[i])), pl = ix.map((i) => loopPts(loops[i])), N = nesting(pl), del = new Set(); for (const p of off) { let b = -1; pl.forEach((q, i) => { if (N[i].length && inside([q], p) && (b < 0 || N[i].length > N[b].length)) b = i; }); if (b >= 0) del.add(ix[b]); }
        if (del.size) { const f = loops.some((l) => !isText(l) && l[0].f != null); loops = loops.filter((_, i) => !del.has(i)).map((l) => (isText(l) ? l : setF(l))); if (f) { const R = roles(loops); loops = loops.map((l, i) => setF(l, R[i])); } }
      }
      a.seeds = newSeeds.concat(off); if (a.outer) a.outer = real.concat(was);
    }
    if (!loops.length) return null; if (ign) { const R = roles(loops); loops = loops.map((l, i) => setF(l, R[i])); } // Ignore: gộp vùng như Normal để đảo đã lấp vẫn nằm trong điểm chọn khi đổi lại kiểu đảo
    { const pl = loops.map(loopPts); for (const e of new Set([...pickEnts, ...selEnts, ...extra])) for (const l of textLoops(e, doc)) { let k = 0; for (const x of pl) if (k < 2) k = Math.max(k, boxIn(l, x)); if (k) loops.push(k === 2 ? l : setF(l, 9)); } }
    return loops;
  }
  /** Khoảng cách từ điểm tới nét (không tính vùng tô, chữ bên trong khối) */
  function strokeDist(e, p, doc) {
    if (e.type !== 'insert') return E.hitDist(e, p, doc);
    let d = Infinity;
    for (const q of E.prims(e, doc)) {
      if (q.k === 'L') { d = Math.min(d, G.distToSeg(p, q.a, q.b)); continue; }
      if (q.k === 'C' || G.normAng(G.ang(q.c, p) - q.a1) <= G.sweep(q.a1, q.a2)) d = Math.min(d, Math.abs(G.dist(q.c, p) - q.r));
    }
    return d;
  }
  /** Nét của một đối tượng gửi sang Rust (rust/glkern/src/near.rs): [kiểu, số nét, mỗi nét 6 số]; null: loại mà JS tự đo khoảng cách */
  function strokesOf(e, doc) {
    const ins = e.type === 'insert'; if (!ins && !(e.type === 'line' || e.type === 'circle' || e.type === 'arc' || (e.type === 'pline' && !e.ldr && !e.af && !E.PW.has(e)))) return null;
    const P = E.prims(e, doc), L = new Float64Array(2 + P.length * 6); L[0] = ins ? 0 : 1; L[1] = P.length;
    P.forEach((q, i) => { const k = 2 + i * 6; if (q.k === 'L') { L[k + 1] = q.a.x; L[k + 2] = q.a.y; L[k + 3] = q.b.x; L[k + 4] = q.b.y; } else { L[k] = q.k === 'C' ? 1 : 2; L[k + 1] = q.c.x; L[k + 2] = q.c.y; L[k + 3] = q.r; if (q.k === 'A') { L[k + 4] = q.a1; L[k + 5] = q.a2; } } });
    return L;
  }
  /** Các đối tượng biên tạo nên từng vòng: trung điểm mỗi cạnh nằm trên đối tượng nào (tính bằng Rust). seen: bảng nét đã lấy, dùng lại cho nhiều mặt cắt */
  function sourcesOf(loops, ents, doc, seen = new Map()) {
    const out = loops.map(() => []); if (!ents.length) return out; const pts = [], of = [];
    loops.forEach((loop, n) => {
      if (isText(loop)) { const c = G.mid(loop[0], loop[2] || loop[0]), t = 1e-6 * (1 + G.dist(loop[0], loop[2] || loop[0])), o = ents.find((e) => textLoops(e, doc).some((l) => G.dist(G.mid(l[0], l[2]), c) <= t)); if (o) out[n].push(o); return; }
      const b = G.bboxEmpty(); for (const p of loop) G.bboxAdd(b, p); const tol = 1e-6 * (1 + Math.hypot(b.maxx - b.minx, b.maxy - b.miny));
      loop.forEach((p, i) => {
        const q = loop[(i + 1) % loop.length]; if (G.eq(p, q, 1e-12)) return; let m = G.mid(p, q);
        if (p.b && Math.abs(p.b) >= 1e-12) { const A = G.bulgeArc(p, q, p.b); m = G.polar(A.c, A.a1 + G.sweep(A.a1, A.a2) / 2, A.r); }
        pts.push(m.x, m.y, tol); of.push(n);
      });
    });
    const g = CAD.GL && CAD.GL.GLK, X = g && g.ex; if (!of.length || !X || !X.near_run) return out;
    const S = ents.map((e) => {
      let s = seen.get(e); if (s === undefined) seen.set(e, s = strokesOf(e, doc)); if (s) return s;
      s = new Float64Array(2 + of.length); s[0] = 2; s[1] = of.length; for (let k = 0; k < of.length; k++) s[k + 2] = strokeDist(e, { x: pts[k * 3], y: pts[k * 3 + 1] }, doc); return s;
    });
    const n = S.reduce((a, s) => a + s.length, 2 + pts.length), at = X.glk_inp(n), V = new Float64Array(X.memory.buffer, at, n); V[0] = of.length; V[1] = ents.length; V.set(pts, 2); let k = 2 + pts.length; for (const s of S) { V.set(s, k); k += s.length; }
    const m = X.near_run(), R = new Float64Array(X.memory.buffer, X.glk_out(), m); for (let i = 0; i < m; i++) if (R[i] >= 0) { const o = out[of[i]], e = ents[R[i]]; if (!o.includes(e)) o.push(e); }
    return out;
  }
  const loopSources = (loop, ents, doc) => sourcesOf([loop], ents, doc)[0];
  /** Khe hở lớn nhất giữa các vòng và đối tượng biên của từng vòng (0: khít): mặt cắt đọc từ tệp không ghi dung sai đã dùng */
  function gapOf(h, per, doc, seen = new Map()) {
    let g = 0; const B = bboxOf(h), T = 1e-3 * (B.maxx - B.minx + B.maxy - B.miny), K = CAD.GL && CAD.GL.GLK, X = K && K.ex;
    h.loops.forEach((l, i) => {
      const os = per[i]; if (isText(l) || !os.length || l.length * os.length > 5000) return;
      if (X && X.near_gap) { // khoảng cách tính bằng Rust; loại lạ (elip, chữ…) thì JS đo sẵn từng điểm
        const Q = []; l.forEach((p, k) => { Q.push(p.x, p.y, 1); if (!p.b) { const m = G.mid(p, l[(k + 1) % l.length]); Q.push(m.x, m.y, 2); } }); const np = Q.length / 3;
        const S = os.map((e) => { let s = seen.get(e); if (s === undefined) seen.set(e, s = strokesOf(e, doc)); if (s) return s; s = new Float64Array(2 + np); s[0] = 2; s[1] = np; for (let k = 0; k < np; k++) s[k + 2] = strokeDist(e, { x: Q[k * 3], y: Q[k * 3 + 1] }, doc); return s; });
        const n = S.reduce((a, s) => a + s.length, 2 + Q.length), at = X.glk_inp(n), V = new Float64Array(X.memory.buffer, at, n); V[0] = np; V[1] = S.length; V.set(Q, 2); let k = 2 + Q.length; for (const s of S) { V.set(s, k); k += s.length; }
        g = Math.max(g, X.near_gap()); return;
      }
      const far = (p) => { let d = Infinity; for (const o of os) d = Math.min(d, strokeDist(o, p, doc)); return d; };
      l.forEach((p, k) => { const q = l[(k + 1) % l.length]; g = Math.max(g, far(p)); if (!p.b) g = Math.max(g, 2 * far(G.mid(p, q))); });
    });
    return g > T && isFinite(g) ? g * 1.001 : 0;
  }
  /** Một điểm nằm trong vùng (vòng ngoài trừ các đảo): giữa đoạn trong dài nhất trên vài đường quét ngang */
  const ptOf = (R) => (R.length ? { x: R[0], y: R[1] } : null), interiorPoint = (region) => ptOf(hat(5, [], region));
  /** Điểm trong vùng cách xa mọi cạnh nhất trong các đường quét ngang (điểm đánh dấu không được nằm sát cạnh) */
  const clearPoint = (region) => ptOf(hat(6, [], region));
  /** Vòng nào nằm trong vòng nào: with[i] = các vòng bao quanh vòng i */
  function nesting(pls) { const R = hat(0, [], pls); let i = 0; return pls.map(() => { const n = R[i++] || 0; return Array.from(R.subarray ? R.subarray(i, (i += n)) : []); }); }
  /** Dựng liên kết từ đối tượng nguồn của từng vòng (per[i]). Vòng do đúng một đối tượng kín tạo nên → "chọn đối tượng";
   *  còn lại → "chọn điểm" bên trong vùng (điểm gợi ý sds nếu hợp lệ) */
  function assocFrom(e, per, sds, byId, doc, seen) { // seen: bảng nét đã lấy, dùng chung khi nối nhiều mặt cắt
    const sel = [], src = [], seeds = [], outer = [], pls = allPolys(e), rest = [], isl = e.isl || 0, more = new Set(), R = isl ? roles(e.loops) : null;
    const lone = e.loops.map((l, i) => isText(l) || (per[i].length === 1 && !!loopFromEntity(per[i][0]))), mix = isl && lone.some((x) => !x), NA = mix ? nesting(pls) : null;
    const geo = (i) => !mix || lone.every((x, j) => x || (!NA[i].includes(j) && !NA[j].includes(i))); // Outer / Ignore: các vòng lồng nhau đều là đối tượng kín → theo đối tượng; không thì dò lại theo điểm chọn
    e.loops.forEach((l, i) => { const os = per[i]; if (isText(l)) for (const o of os) more.add(o.id); else if (geo(i) && os.length === 1 && loopFromEntity(os[0])) sel.push(os[0].id); else rest.push(i); });
    if (rest.length) {
      const N = nesting(rest.map((i) => pls[i]));
      for (let a = 0; a < rest.length; a++) {
        const i = rest[a]; if (isl ? !(R[i] & 1) : N[a].length % 2) { if (isl && !(R[i] & 17)) for (const o of per[i]) more.add(o.id); continue; }
        const ils = rest.filter((_, b) => (isl ? R[rest[b]] & 16 : N[b].length === N[a].length + 1) && N[b].includes(a)), region = [pls[i], ...ils.map((j) => pls[j])];
        const sd = (sds || []).find((p) => inside(region, p)) || interiorPoint(region); if (!sd) return false;
        seeds.push({ x: sd.x, y: sd.y }); outer.push(per[i].map((o) => o.id));
        for (const j of [i, ...ils]) for (const o of per[j]) if (!src.includes(o.id)) src.push(o.id);
      }
    }
    const op = [...more].filter((x) => !src.includes(x) && !sel.includes(x)), gp = gapOf(e, per, doc, seen); e.assoc = Object.assign({ seeds, outer, src, sel }, op.length ? { opt: op } : {}, gp ? { gap: gp } : {}); stampAssoc(e, byId, doc); return true;
  }
  /* Mặt cắt liên kết bên trong định nghĩa khối: assoc trỏ tới đối tượng cùng khối theo khoá bk (ngoài bản vẽ: theo id) */
  const byKey = (list, key = 'bk') => { const m = new Map(); for (const x of list) if (x[key] != null) m.set(x[key], key === 'id' ? x : Object.assign({}, x, { id: x[key] })); return m; };
  /** Đổi các tham chiếu trong assoc theo bảng to (khoá cũ → khoá mới); thiếu đối tượng biên thì bỏ liên kết */
  function remapAssoc(list, to, key, doc) {
    let by = null; for (const h of list) {
      if (h.type !== 'hatch' || !h.assoc) continue; const a = h.assoc; if (srcIds(a).some((k) => !to.has(k))) { delete h.assoc; continue; }
      const f = (L) => (L || []).filter((k) => to.has(k)).map((k) => to.get(k)); if (!by) by = byKey(list, key);
      const n = Object.assign({}, a, { src: f(a.src), sel: f(a.sel), outer: (a.outer || []).map(f), seeds: (a.seeds || []).map((p) => ({ ...p })) }); if (a.opt) { n.opt = f(a.opt); if (!n.opt.length) delete n.opt; }
      h.assoc = n; if (srcIds(n).some((k) => !by.has(k))) { delete h.assoc; continue; } stampAssoc(h, by, doc);
    }
  }
  /** Khối động, ràng buộc trong khối: biên của mặt cắt liên kết đã đổi hình thì dò lại đường bao. list: hình thể hiện của một tham chiếu */
  function followList(list, doc) {
    if (!list.some((x) => x.type === 'hatch' && x.assoc)) return list; const by = byKey(list);
    return list.map((x) => {
      if (x.type !== 'hatch' || !x.assoc) return x; const s = /#\d+$/.exec(x.bk || ''), k1 = (k) => (s && by.has(k + s[0]) ? k + s[0] : k), a = x.assoc; // bản sao của mảng: biên là bản sao cùng số
      if (srcIds(a).some((k) => !by.has(k1(k)))) return x; const f = (L) => (L || []).map(k1), n = Object.assign({}, a, { src: f(a.src), sel: f(a.sel), outer: (a.outer || []).map(f), seeds: (a.seeds || []).slice() });
      if (a.opt) n.opt = f(a.opt); if (a.im) { n.im = {}; for (const k of Object.keys(a.im)) n.im[k1(k)] = a.im[k]; }
      if (hash(linkEnts(n, by).map((e) => srcKey(e, doc)).join('|')) === a.sig) return x;
      const L = rebuildLoops(Object.assign({}, x, { assoc: n }), by, doc); return L ? Object.assign({}, x, { loops: L, assoc: n }) : x;
    });
  }
  const srcMap = (h, doc) => { const a = h.assoc, m = new Map(); if (a) for (const id of [...srcIds(a), ...(a.opt || [])]) { const e = doc.index.get(id); if (e) m.set(id, e); } return m; };
  /** Diện tích có dấu theo luật chẵn–lẻ: tổng các vòng, vòng nằm ở bậc lẻ trừ đi */
  const netArea = (all) => hat(8, [], all.filter((l) => !isText(l)))[0] || 0;
  /** Dò lại từ các biên có ra đúng vùng đang tô không */
  function linkOk(h, byId, doc) {
    const want = netArea(h.loops), L = rebuildLoops({ loops: h.loops, isl: h.isl, assoc: JSON.parse(JSON.stringify(h.assoc)) }, byId, doc);
    const nn = (x) => x.filter((l) => !isText(l)).length; return !!L && nn(L) === nn(h.loops) && Math.abs(netArea(L) - want) <= 1e-6 * (1 + Math.abs(want));
  }
  /** Đảo đã lấp nằm cùng đối tượng (khối, vùng) với một biên còn dùng: dò lại từ biên sẽ gặp lại đảo đó. Đánh dấu bằng một điểm
   *  (rm: 1) trong lòng đảo, nằm cùng danh sách điểm chọn nên đi theo khối, theo phép biến đổi và được lưu cùng tệp. → true nếu liên kết đúng */
  function fillIslands(h, byId, doc) { return sharing(() => fillIslandsIn(h, byId, doc)); }
  function fillIslandsIn(h, byId, doc) {
    if (linkOk(h, byId, doc)) return true; const a = h.assoc; if (!a || !(a.seeds || []).length) return false;
    const ents = linkEnts(a, byId).filter(Boolean), have = h.loops.filter((l) => !isText(l)).map(shape), S0 = JSON.stringify([a.seeds, a.outer, a.src]), skip = [];
    { // điểm chọn của từng vùng có thể rơi đúng vào đảo đã lấp: dời ra sát biên ngoài của vùng, nơi dò lại gặp đúng biên đó
      const pls = allPolys(h), N = nesting(pls), cand = ents.filter((e) => e.type !== 'text' && e.type !== 'dim');
      a.seeds.forEach((sd, k) => {
        let i = -1; pls.forEach((q, j) => { if (!isText(h.loops[j]) && inside([q], sd) && (i < 0 || N[j].length > N[i].length)) i = j; }); if (i < 0) return;
        const want = shape(h.loops[i]), opt = Object.assign({ outer: a.outer[k] }, a.gap ? { gap: a.gap } : {}), good = (p) => { const r = findRegion(doc, p, cand, opt); return !!r && sameShape(shape(r.loops[0]), want); }; if (good(sd)) return;
        const q = pls[i], d0 = want.b.maxx - want.b.minx + want.b.maxy - want.b.miny, st = Math.max(1, Math.floor(q.length / 12)); let left = 4; // sát biên mà vẫn không gặp đúng biên: thử thêm chỗ khác cũng vô ích
        for (const f of [0.02, 2e-3, 1e-4]) for (let j = 0; j < q.length; j += st) for (const s of [1, -1]) {
          const u = q[j], v = q[(j + 1) % q.length], l = G.dist(u, v); if (l < 1e-9 * d0) continue; const p = { x: (u.x + v.x) / 2 - (v.y - u.y) / l * s * f * d0, y: (u.y + v.y) / 2 + (v.x - u.x) / l * s * f * d0 };
          if (inside(pls, p) === inside(pls, sd) && inside([q], p)) { if (good(p)) { a.seeds[k] = p; return; } if (!--left) return; }
        }
      });
      if (linkOk(h, byId, doc)) { stampAssoc(h, byId, doc); return true; }
    }
    for (let k = 0; k < 200; k++) {
      const L = (rebuildLoops({ loops: h.loops, isl: h.isl, assoc: JSON.parse(JSON.stringify(a)) }, byId, doc) || []).filter((l) => !isText(l)), N = L.length ? nesting(L.map(loopPts)) : []; if (!k) { const T = L.map(shape); if (!have.every((s) => T.some((x) => sameShape(x, s)))) break; } // điểm đánh dấu chỉ bớt vòng: thiếu vòng đang tô thì không cứu được
      const ix = L.map((_, i) => i).filter((i) => { const s = shape(L[i]); return !have.some((x) => sameShape(x, s)) && !skip.some((x) => sameShape(x, s)); }).sort((p, q) => N[p].length - N[q].length); if (!ix.length) break;
      const i = ix[0], sd = clearPoint([L[i], ...L.filter((_, j) => N[j].includes(i) && N[j].length === N[i].length + 1)].map(loopPts)); skip.push(shape(L[i])); if (!sd) break;
      a.seeds.push({ x: sd.x, y: sd.y, rm: 1 }); a.outer.push(loopSources(L[i], ents, doc).map((e) => e.id)); if (linkOk(h, byId, doc)) { stampAssoc(h, byId, doc); return true; }
    }
    [a.seeds, a.outer, a.src] = JSON.parse(S0); return false;
  }
  /** Đổi nhiều thuộc tính của các mặt cắt L cùng lúc. o: pat, dbl (hai chiều, mẫu User defined), bgc (màu nền, null: bỏ), scale, ang (rad, tính từ trục X của UCS đang dùng), org ({x}, {y}, {x,y} hoặc {c: góc khung biên của từng mặt cắt}), isl, grad, assoc: false */
  function setMany(L, o, doc) {
    for (const e of L) {
      if (e.type !== 'hatch') continue; const t0 = o.dbl != null && !o.pat && isUser(e.pat) ? turnOf(e) : null; if (o.pat) { delete e.grad; setPattern(e, o.pat); } if (o.dbl != null && isUser(e.pat)) setUser(e, { dbl: o.dbl }); if (o.bgc !== undefined) setBg(e, o.bgc); if (o.grad) { e.grad = Object.assign({}, o.grad); e.pat = 'SOLID'; delete e.pdef; delete e.cst; }
      if (o.scale > 0) e.scale = o.scale; if (typeof o.ang === 'number') e.ang = o.ang; if (doc && (o.pat || typeof o.ang === 'number')) setTurn(e, ucsTurn(doc)); else setTurn(e, t0); if (o.org) { const g = e.org || { x: 0, y: 0 }; e.org = o.org.c ? cornerOf(e.loops, o.org.c) : { x: o.org.x == null ? g.x : o.org.x, y: o.org.y == null ? g.y : o.org.y }; }
      if (o.isl != null) setIsl(e, o.isl); if (o.assoc === false) delete e.assoc; if (doc && doc.touch) doc.touch(e);
    }
  }
  /** Mẫu tô của mặt cắt nguồn cho các mặt cắt L: mẫu (kể cả mẫu kèm bản vẽ), gradient, tỉ lệ, góc; org: cả gốc mẫu */
  function matchTo(src, L, doc, org) {
    for (const e of L) {
      if (e === src || e.type !== 'hatch') continue; setBg(e, src.bgc); e.pat = src.pat; for (const k of ['pdef', 'grad', 'cst']) if (src[k]) e[k] = JSON.parse(JSON.stringify(src[k])); else delete e[k];
      for (const k of ['scale', 'ang']) if (src[k] == null) delete e[k]; else e[k] = src[k]; if (org) e.org = Object.assign({ x: 0, y: 0 }, src.org); if (doc && doc.touch) doc.touch(e);
    }
  }
  /** Gắn lại liên kết cho mặt cắt vừa đổi vòng; chỉ giữ nếu dò lại từ các biên ra đúng vùng này. Trả về true nếu liên kết được */
  function relink(h, byId, doc) {
    const ents = [...byId.values()]; delete h.assoc; if (!ents.length) return false;
    const per = sourcesOf(h.loops, ents, doc); if (per.some((p, i) => !p.length && !isText(h.loops[i]))) return false;
    if (assocFrom(h, per, [], byId, doc) && fillIslands(h, byId, doc)) return true;
    delete h.assoc; return false;
  }
  /** Tách mặt cắt nhiều vùng rời thành nhiều mặt cắt: mỗi đường bao ngoài cùng các vòng bên trong nó → một mặt cắt. null nếu chỉ có một vùng */
  function separate(h, doc) {
    const N = nesting(allPolys(h)), tops = h.loops.map((_, i) => i).filter((i) => !N[i].length && !isText(h.loops[i])); if (tops.length < 2) return null;
    const by = srcMap(h, doc);
    return tops.map((t) => {
      const x = Object.assign(E.clone(h), { loops: h.loops.filter((l, i) => i === t || (isText(l) ? boxIn(l, loopPts(h.loops[t])) : N[i].includes(t))).map((l) => l.map((p) => ({ ...p }))) }); delete x.id; delete x.assoc;
      if (h.assoc) relink(x, by, doc); return x;
    });
  }

  /** Các mặt cắt liên kết của danh sách. Danh sách lớn: giữ tập theo nhật ký thay đổi của chỉ mục không gian thay vì duyệt cả danh sách mỗi lệnh */
  const AC = new WeakMap();
  const isAssoc = (e) => e.type === 'hatch' && !!e.assoc;
  function assocOf(doc, list) {
    const S = CAD.Spatial;
    if (!S || list.length < S.MIN) { const out = []; for (const e of list) if (isAssoc(e)) out.push(e); return { hs: out, ix: null }; }
    const ix = S.indexOf(doc, list); let c = AC.get(list);
    if (c && c.ix === ix) {
      const ch = ix.changesSince(c.ver, false);
      if (ch) { for (const e of ch) if (isAssoc(e)) c.set.add(e); c.ver = ix.ver; } else c = null;
    } else c = null;
    if (!c) { c = { ix, ver: ix.ver, set: new Set() }; for (const e of list) if (isAssoc(e)) c.set.add(e); AC.set(list, c); }
    const hs = []; for (const h of c.set) { if (!isAssoc(h) || !ix.map.has(h)) { c.set.delete(h); continue; } hs.push(h); }
    if (hs.length > 1) hs.sort((p, q) => ix.map.get(p).ord - ix.map.get(q).ord); // theo thứ tự bản vẽ như trước
    return { hs, ix };
  }
  /** Gọi sau mỗi thay đổi: cập nhật các mặt cắt liên kết. Trả về {updated, dropped} */
  function updateAssoc(doc) {
    const res = { updated: 0, dropped: 0 };
    const lists = [doc.model, ...(doc.layouts || []).map((l) => l.ents)];
    for (const list of lists) {
      const { hs, ix } = assocOf(doc, list); if (!hs.length) continue;
      // tra id: dùng bảng id của bản vẽ nếu đúng danh sách này (kiểm bằng chỉ mục), lệch thì dựng bảng riêng
      let full = null;
      const fast = ix && list === doc.entities && doc.index ? { get: (id) => { const e = doc.index.get(id); return e && ix.map.has(e) ? e : undefined; } } : null;
      const byIdFor = (ids) => {
        if (fast && ids.every((id) => fast.get(id))) return fast;
        if (!full) full = new Map(list.map((e) => [e.id, e]));
        return full;
      };
      for (const h of hs) {
        if (!isAssoc(h)) continue;
        const a = h.assoc; const ids = srcIds(a); const byId = byIdFor(ids); const req = ids.map((id) => byId.get(id));
        if (!ids.length || req.some((e) => !e)) { delete h.assoc; res.dropped++; continue; } // biên bị xoá
        const ents = linkEnts(a, byId), sig = hash(ents.map((e) => srcKey(e, doc)).join('|'));
        if (sig === a.sig) { if (a.hs && loopsKey(h) !== a.hs) { delete h.assoc; res.dropped++; } continue; } // chỉ mặt cắt bị sửa riêng → bỏ liên kết
        const loops = rebuildLoops(h, byId, doc);
        if (!loops) { delete h.assoc; res.dropped++; continue; }
        h.loops = loops; stampAssoc(h, byId, doc); if (doc.touch) doc.touch(h); res.updated++;
      }
    }
    return res;
  }

  CAD.Hatch = { _: { patOf, polys, loopPts, effLoops, isText, bboxOf, loopArea, nesting, segments, trapezoids, areaOf, interiorPoint, clearPoint, netArea, cutTexts }, rawLoops, famsOf, sourcesOf, fillLoops, mirrorPattern, loopArea, PATTERNS, GRADS, USER, isUser, isDbl, userFams, setUser, setCst, patType, cstTo, cstFrom, bgIn, bgRaw, setBg, hasBg, bgEnt, gradSpec, gradColors, mix, parsePat, addPatterns, clearUserPatterns, setPattern, patOf, isSolid, updateAssoc, stampAssoc, rebuildLoops, selLoops, loopSources, assocFrom, linkOk, fillIslands, sharing, setMany, matchTo, relink, separate, nesting, netArea, srcMap, allPolys, effLoops, fillLoops, gapLinks, roles, isText, setF, setIsl, mergeLoops, textLoops, findRegion, remapAssoc, followList, byKey, sameLoop, cornerOf, splitOrigin, turnOf, setTurn, ucsTurn, interiorPoint, draw, minSpacing, pathOf, findBoundary, loopFromEntity, segments, trapezoids, areaOf, bboxOf, polys, inside, patternLines };
})(globalThis.CAD = globalThis.CAD || {});
