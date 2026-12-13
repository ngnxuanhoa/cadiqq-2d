/* CADIQQ - Lớp vẽ GPU (WebGL) cho bản vẽ rất lớn.
   Các nét đơn giản của không gian mô hình (đoạn, tròn, cung, đa tuyến, elip, spline và nét con của khối chỉ gồm các loại đó)
   được chia nhỏ thành đoạn thẳng trong toạ độ thế giới, gom theo kiểu nét (màu + dạng đường) vào bộ đệm đỉnh trên GPU.
   Mỗi khung hình chỉ cần đổi ma trận biến đổi → vẽ hàng triệu đoạn trong vài mili giây.
   Dạng đường (nét đứt, chấm gạch...) tính trong bộ tô điểm ảnh theo quãng đường dọc nét.
   Sửa ít đối tượng: chỉ "tắt" phần đỉnh cũ của chúng (Canvas2D vẽ bản mới); sửa nhiều thì dựng lại.
   Nét có bề dày (khi bật hiển thị bề dày): mỗi đoạn thành một dải hai tam giác dựng trong bộ tô đỉnh
   (instancing, dùng lại đúng bộ đệm đỉnh của nét mảnh), bề dày tính theo điểm ảnh như Canvas2D.
   Chữ (TEXT, thuộc tính, chữ trong khối): mỗi ký tự một hình chữ nhật lấy mẫu từ atlas "trường khoảng cách"
   (SDF) → sắc nét ở mọi mức thu phóng. Mặt cắt, kích thước... vẫn vẽ bằng Canvas2D chồng lên. */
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
  /** Các đường gấp khúc [x0,y0,x1,y1,...] của đối tượng đơn giản, sai số dây cung ≤ tol (đơn vị thế giới) */
  function tess(e, tol) {
    switch (e.type) {
      case 'line': return [[e.p1.x, e.p1.y, e.p2.x, e.p2.y]];
      case 'circle': { const o = []; arcPts(o, e.c, e.r, 0, -Math.PI * 2, tol); return [o]; } // cùng chiều Canvas2D (nét đứt khớp pha)
      case 'arc': { const o = []; arcPts(o, e.c, e.r, e.a1, G.sweep(e.a1, e.a2), tol); return [o]; }
      case 'ellipse': case 'spline': { const p = CAD.Curves.curvePts(e); const o = []; for (const q of p) o.push(q.x, q.y); return [o]; }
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
  const FS = `precision highp float; varying float v_d; uniform vec4 u_c; uniform float u_pat[${MAXPAT}]; uniform int u_n; uniform float u_tot;
    void main() {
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
  const VST = `attribute vec2 a_p; attribute vec2 a_uv; uniform vec2 u_k; uniform vec2 u_t; varying vec2 v_uv;
    void main() { v_uv = a_uv; gl_Position = vec4(a_p * u_k + u_t, 0.0, 1.0); }`;
  const FST = `#extension GL_OES_standard_derivatives : enable
    precision mediump float; varying vec2 v_uv; uniform sampler2D u_tex; uniform vec4 u_c;
    void main() {
      float d = texture2D(u_tex, v_uv).a; float w = max(fwidth(d) * 0.75, 0.004);
      float a = smoothstep(${(1 - 0.25).toFixed(2)} - w, ${(1 - 0.25).toFixed(2)} + w, d); if (a < 0.01) discard;
      gl_FragColor = vec4(u_c.rgb * a, a);
    }`;
  const rgb = (s) => { const m = /^#?([0-9a-f]{6})$/i.exec(s || ''); const n = m ? parseInt(m[1], 16) : 0xffffff; return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255, 1]; };

  class GLLayer {
    constructor() {
      this.ok = false; this.built = null; this.baked = new Map(); this.batches = []; this.killed = 0; this.stats = {}; this.rest = []; this.loose = new Set();
      if (typeof document === 'undefined') return;
      this.canvas = document.createElement('canvas');
      let gl = null; try { gl = this.canvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true }); } catch (e) { gl = null; }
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
          c: gl.getUniformLocation(p, 'u_c'), pat: gl.getUniformLocation(p, 'u_pat'), n: gl.getUniformLocation(p, 'u_n'), tot: gl.getUniformLocation(p, 'u_tot') };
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
    release() { const gl = this.gl; if (gl) for (const b of [...this.batches, ...(this.tbatches || [])]) gl.deleteBuffer(b.buf); this.batches = []; this.tbatches = []; this.baked = new Map(); this.built = null; this.killed = 0; this.rest = []; this.loose = new Set(); this._others = null; }
    /** Đối tượng Canvas2D phải vẽ (không nằm trên GPU), theo thứ tự bản vẽ */
    others(ix) {
      if (this._others && this._others.ver === ix.ver) return this._others.list;
      const seen = new Set(); const arr = [];
      for (const e of this.rest) if (!seen.has(e) && !this.baked.has(e) && ix.map.has(e)) { seen.add(e); arr.push(e); }
      for (const e of this.loose) if (!seen.has(e) && !this.baked.has(e) && ix.map.has(e)) { seen.add(e); arr.push(e); }
      arr.sort((a, b) => ix.map.get(a).ord - ix.map.get(b).ord);
      this._others = { ver: ix.ver, list: arr }; return arr;
    }

    /** Đồng bộ bộ đệm với bản vẽ: sửa ít → tắt đỉnh cũ; sửa nhiều / đổi lớp / thu phóng xa → dựng lại */
    sync(doc, list, scale) {
      const ix = CAD.Spatial.indexOf(doc, list); const B = this.built;
      const lodOk = B && scale <= B.scale * 4 && scale >= B.scale / 16;
      if (B && B.list === list && B.doc === doc && lodOk) {
        if (B.ver === ix.ver) return true;
        const ch = ix.changesSince(B.ver);
        if (ch && ch.length + this.killed < Math.max(5000, this.baked.size * 0.1)) {
          for (const e of ch) { this.kill(e); if (ix.map.has(e)) this.loose.add(e); } // bản mới của đối tượng đã sửa: Canvas2D vẽ
          B.ver = ix.ver; this._others = null; return true;
        }
      }
      this.build(doc, list, scale, ix); return true;
    }
    kill(e) {
      const r = this.baked.get(e); if (!r) return; this.baked.delete(e); this.killed++;
      const gl = this.gl;
      for (const [b, off, cnt] of r) { const st = b.stride || 3; gl.bindBuffer(gl.ARRAY_BUFFER, b.buf); const z = new Float32Array(cnt * st).fill(1e30); for (let i = 2; i < z.length; i += st) { z[i] = 0; if (st > 3) z[i + 1] = 0; } gl.bufferSubData(gl.ARRAY_BUFFER, off * st * 4, z); }
    }
    build(doc, list, scale, ix) {
      const t0 = Date.now(); this.release();
      const gl = this.gl; const tol = 0.25 / scale;
      const ext = ix.tree.data; const ox = isFinite(ext.minx) ? (ext.minx + ext.maxx) / 2 : 0, oy = isFinite(ext.miny) ? (ext.miny + ext.maxy) / 2 : 0;
      const styles = new Map(); const vis = new Map();
      const visible = (x) => { let v = vis.get(x.layer); if (v === undefined) { v = doc.isVisible(x); vis.set(x.layer, v); } return v; };
      const styleOf = (x) => {
        const color = doc.colorOf(x), lt = doc.ltOf(x), lts = x.lts || 1, lw = doc.lwOf(x); const key = color + '|' + lt + '|' + lts + '|' + lw;
        let s = styles.get(key); if (!s) { s = { color, lt, lts, lw, chunks: [], n: 0, items: [] }; styles.set(key, s); } return s;
      };
      // chữ: gom theo màu, mỗi ký tự 2 tam giác, đỉnh [x, y, u, v]
      const AT = this.txt ? this.atlas : null; const tstyles = new Map();
      const adv = AT && ((ch) => AT.adv(ch)), glyph = AT && ((ch) => AT.glyph(ch)), kern = AT && ((x, y) => AT.kern(x, y));
      const pushText = (x, owner) => {
        if (!AT || !x.text || !(x.h > 0)) return !!AT && !!x.h; // chữ rỗng: coi như đã vẽ
        const color = doc.colorOf(x); let s = tstyles.get(color); if (!s) { s = { color, chunks: [], cur: null, n: 0, stride: 4 }; tstyles.set(color, s); }
        const start = s.n;
        const ok = textQuads(x, adv, glyph, kern, (ax, ay, bx, by, cx, cy, dx, dy, g) => {
          let A = s.cur; if (!A || A.n + 24 > A.f.length) { A = { f: new Float32Array(Math.min(1 << 21, Math.max(1 << 12, s.n * 4))), n: 0 }; s.chunks.push(A); s.cur = A; }
          const f = A.f; let k = A.n; ax -= ox; bx -= ox; cx -= ox; dx -= ox; ay -= oy; by -= oy; cy -= oy; dy -= oy;
          f[k++] = ax; f[k++] = ay; f[k++] = g.u0; f[k++] = g.v1; f[k++] = bx; f[k++] = by; f[k++] = g.u1; f[k++] = g.v1; f[k++] = cx; f[k++] = cy; f[k++] = g.u1; f[k++] = g.v0;
          f[k++] = ax; f[k++] = ay; f[k++] = g.u0; f[k++] = g.v1; f[k++] = cx; f[k++] = cy; f[k++] = g.u1; f[k++] = g.v0; f[k++] = dx; f[k++] = dy; f[k++] = g.u0; f[k++] = g.v0;
          A.n = k; s.n += 6;
        });
        if (!ok) return false;
        if (s.n > start) { let r = rec.get(owner); if (!r) { r = []; rec.set(owner, r); } r.push([s, start, s.n - start]); }
        return true;
      };
      const TEXTY = { text: 1, attdef: 1 }; const asText = (x) => (x.type === 'attdef' ? E.attdefText(x) : x);
      // gom đỉnh: [x, y, quãng đường] cho từng cặp đầu–cuối đoạn (GL_LINES)
      const push = (s, polys, owner, rec) => {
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
        if (s.n > start) { let r = rec.get(owner); if (!r) { r = []; rec.set(owner, r); } r.push([s, start, s.n - start]); } // [bộ đệm, đỉnh đầu, số đỉnh]
      };
      const rec = new Map(), rest = []; let ents = 0, skipped = 0, texts = 0; // ents: số đối tượng đưa lên GPU
      for (const e of list) {
        const t = e.type;
        if (SIMPLE[t]) { if (visible(e)) { push(styleOf(e), tess(e, tol), e, rec); ents++; } else rest.push(e); continue; }
        if (TEXTY[t] && AT) { if (visible(e)) { const x = asText(e); if (pushText(x, e)) { if (!rec.has(e)) rec.set(e, []); ents++; texts++; continue; } } rest.push(e); continue; }
        if (t === 'insert' && visible(e)) {
          const xs = CAD.Blocks.expand(e, doc); if (!xs.length || !xs.every((x) => SIMPLE[x.type] || (AT && TEXTY[x.type]))) { skipped++; rest.push(e); continue; }
          let okT = true; for (const x of xs) if (TEXTY[x.type] && visible(x) && x.text && !AT.glyphsOk(asText(x).text)) okT = false;
          if (!okT) { skipped++; rest.push(e); continue; }
          for (const x of xs) if (visible(x)) { if (SIMPLE[x.type]) push(styleOf(x), tess(x, tol), e, rec); else pushText(asText(x), e); }
          if (!rec.has(e)) rec.set(e, []); ents++; continue;
        }
        rest.push(e);
      }
      const batches = [];
      for (const s of styles.values()) {
        if (!s.n) continue;
        const data = new Float32Array(s.n * 3); let o = 0; for (const ch of s.chunks) { data.set(ch.f.subarray(0, ch.n), o); o += ch.n; }
        const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        s.buf = buf; s.rgba = rgb(s.color); s.chunks = null; s.cur = null; batches.push(s);
      }
      const tb = [];
      for (const s of tstyles.values()) {
        if (!s.n) continue;
        const data = new Float32Array(s.n * 4); let o = 0; for (const ch of s.chunks) { data.set(ch.f.subarray(0, ch.n), o); o += ch.n; }
        const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        s.buf = buf; s.rgba = rgb(s.color); s.chunks = null; s.cur = null; tb.push(s);
      }
      if (AT && AT.dirty) { // nạp atlas lên GPU (kèm mipmap cho chữ nhỏ)
        gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.ALPHA, ATLAS, ATLAS, 0, gl.ALPHA, gl.UNSIGNED_BYTE, AT.data);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        AT.dirty = false;
      }
      this.rest = rest;
      this.baked = rec; // đối tượng → các đoạn đỉnh của nó (khối nhiều kiểu nét nằm ở nhiều bộ đệm)
      this.batches = batches; this.tbatches = tb;
      this.built = { doc, list, scale, ver: ix.ver, ox, oy };
      this.stats = { build: Date.now() - t0, ents, skipped, texts, glyphs: tb.reduce((a, b) => a + b.n / 6, 0), verts: batches.reduce((a, b) => a + b.n, 0), batches: batches.length, wide: !!this.wide, gpuText: !!AT };
    }
    /** Vẽ vào canvas GL theo khung nhìn view (cùng kích thước điểm ảnh với lớp nền) */
    draw(view, doc) {
      const gl = this.gl, B = this.built; const W = view.base.width, H = view.base.height;
      if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; }
      gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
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
      const thin = [], wide = []; for (const b of this.batches) (this.wide && wpx(b) > 1.5 ? wide : thin).push(b);
      gl.enableVertexAttribArray(L.p); gl.enableVertexAttribArray(L.d);
      for (const b of thin) {
        const [n, tot] = patOf(b);
        gl.uniform4fv(L.c, b.rgba); gl.uniform1fv(L.pat, pat); gl.uniform1i(L.n, n); gl.uniform1f(L.tot, tot);
        gl.bindBuffer(gl.ARRAY_BUFFER, b.buf);
        gl.vertexAttribPointer(L.p, 2, gl.FLOAT, false, 12, 0); gl.vertexAttribPointer(L.d, 1, gl.FLOAT, false, 12, 8);
        gl.drawArrays(gl.LINES, 0, b.n);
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
          gl.bindBuffer(gl.ARRAY_BUFFER, b.buf);
          gl.vertexAttribPointer(P.a, 3, gl.FLOAT, false, 24, 0); gl.vertexAttribPointer(P.b, 3, gl.FLOAT, false, 24, 12);
          I.drawArraysInstancedANGLE(gl.TRIANGLES, 0, 6, b.n / 2);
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
          gl.uniform4fv(P.col, b.rgba); gl.bindBuffer(gl.ARRAY_BUFFER, b.buf);
          gl.vertexAttribPointer(P.pos, 2, gl.FLOAT, false, 16, 0); gl.vertexAttribPointer(P.uv, 2, gl.FLOAT, false, 16, 8);
          gl.drawArrays(gl.TRIANGLES, 0, b.n);
        }
        gl.disableVertexAttribArray(P.pos); gl.disableVertexAttribArray(P.uv); gl.disable(gl.BLEND);
      }
      return this.canvas;
    }
  }

  let shared = null;
  CAD.GL = {
    tess, SIMPLE, sdf, edt, textQuads, SDF_CUT, SDF_RAD, ATLAS_SZ: SZ,
    /** Lớp GPU dùng chung (null nếu máy không hỗ trợ WebGL) */
    layer() { if (shared === null) { shared = new GLLayer(); if (!shared.ok) shared = shared.gl ? shared : false; } return shared || null; },
    MIN: 20000, // số đối tượng trong khung nhìn để chuyển sang GPU (chế độ Tự động)
  };
})(globalThis.CAD);
