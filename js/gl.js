/* CADIQQ - Lớp vẽ GPU (WebGL) cho bản vẽ rất lớn.
   Các nét đơn giản của không gian mô hình (đoạn, tròn, cung, đa tuyến, elip, spline và nét con của khối chỉ gồm các loại đó)
   được chia nhỏ thành đoạn thẳng trong toạ độ thế giới, gom theo kiểu nét (màu + dạng đường) vào bộ đệm đỉnh trên GPU.
   Mỗi khung hình chỉ cần đổi ma trận biến đổi → vẽ hàng triệu đoạn trong vài mili giây.
   Dạng đường (nét đứt, chấm gạch...) tính trong bộ tô điểm ảnh theo quãng đường dọc nét.
   Sửa ít đối tượng: chỉ "tắt" phần đỉnh cũ của chúng (Canvas2D vẽ bản mới); sửa nhiều thì dựng lại.
   Chữ, mặt cắt, kích thước, nét có bề dày hiển thị... vẫn vẽ bằng Canvas2D chồng lên. */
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
      } catch (err) { this.ok = false; if (typeof console !== 'undefined') console.warn('WebGL:', err.message); }
    }
    /** Đối tượng đã nằm trong bộ đệm GPU (Canvas2D bỏ qua) */
    has(e) { return this.baked.has(e); }
    release() { const gl = this.gl; if (gl) for (const b of this.batches) gl.deleteBuffer(b.buf); this.batches = []; this.baked = new Map(); this.built = null; this.killed = 0; this.rest = []; this.loose = new Set(); this._others = null; }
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
      for (const [b, off, cnt] of r) { gl.bindBuffer(gl.ARRAY_BUFFER, b.buf); const z = new Float32Array(cnt * 3).fill(1e30); for (let i = 2; i < z.length; i += 3) z[i] = 0; gl.bufferSubData(gl.ARRAY_BUFFER, off * 12, z); }
    }
    build(doc, list, scale, ix) {
      const t0 = Date.now(); this.release();
      const gl = this.gl; const tol = 0.25 / scale;
      const ext = ix.tree.data; const ox = isFinite(ext.minx) ? (ext.minx + ext.maxx) / 2 : 0, oy = isFinite(ext.miny) ? (ext.miny + ext.maxy) / 2 : 0;
      const styles = new Map(); const vis = new Map();
      const visible = (x) => { let v = vis.get(x.layer); if (v === undefined) { v = doc.isVisible(x); vis.set(x.layer, v); } return v; };
      const styleOf = (x) => {
        const color = doc.colorOf(x), lt = doc.ltOf(x), lts = x.lts || 1; const key = color + '|' + lt + '|' + lts;
        let s = styles.get(key); if (!s) { s = { color, lt, lts, chunks: [], n: 0, items: [] }; styles.set(key, s); } return s;
      };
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
      const rec = new Map(), rest = []; let ents = 0, skipped = 0; // ents: số đối tượng đưa lên GPU
      for (const e of list) {
        const t = e.type;
        if (SIMPLE[t]) { if (visible(e)) { push(styleOf(e), tess(e, tol), e, rec); ents++; } else rest.push(e); continue; }
        if (t === 'insert' && visible(e)) {
          const xs = CAD.Blocks.expand(e, doc); if (!xs.length || !xs.every((x) => SIMPLE[x.type])) { skipped++; rest.push(e); continue; }
          for (const x of xs) if (visible(x)) push(styleOf(x), tess(x, tol), e, rec);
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
      this.rest = rest;
      this.baked = rec; // đối tượng → các đoạn đỉnh của nó (khối nhiều kiểu nét nằm ở nhiều bộ đệm)
      this.batches = batches;
      this.built = { doc, list, scale, ver: ix.ver, ox, oy };
      this.stats = { build: Date.now() - t0, ents, skipped, verts: batches.reduce((a, b) => a + b.n, 0), batches: batches.length };
    }
    /** Vẽ vào canvas GL theo khung nhìn view (cùng kích thước điểm ảnh với lớp nền) */
    draw(view, doc) {
      const gl = this.gl, B = this.built; const W = view.base.width, H = view.base.height;
      if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; }
      gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(this.prog); const L = this.loc;
      // Xdev = dpr·(s·x + ox); clip = 2·Xdev/W − 1 ; Ydev = dpr·(oy − s·y); clip = 1 − 2·Ydev/H
      const dpr = view.dpr, s = view.scale;
      gl.uniform2f(L.k, 2 * dpr * s / W, 2 * dpr * s / H);
      gl.uniform2f(L.t, 2 * dpr * (view.ox + s * B.ox) / W - 1, 1 - 2 * dpr * (view.oy - s * B.oy) / H);
      gl.enableVertexAttribArray(L.p); gl.enableVertexAttribArray(L.d);
      const px = 1 / s; const pat = new Float32Array(MAXPAT);
      for (const b of this.batches) {
        let n = 0, tot = 0;
        const LT = CAD.LINETYPES[b.lt]; const k = (doc.ltscale || 1) * b.lts;
        if (LT && LT.pat.length && LT.pat.length <= MAXPAT && LT.pat.reduce((a, v) => a + Math.abs(v), 0) * k * s > 6) {
          pat.fill(0); LT.pat.forEach((v, i) => { const L0 = Math.max(Math.abs(v) * k, 0.5 * px); pat[i] = v < 0 ? -L0 : L0; tot += L0; }); n = LT.pat.length;
        }
        gl.uniform4fv(L.c, b.rgba); gl.uniform1fv(L.pat, pat); gl.uniform1i(L.n, n); gl.uniform1f(L.tot, tot || 1);
        gl.bindBuffer(gl.ARRAY_BUFFER, b.buf);
        gl.vertexAttribPointer(L.p, 2, gl.FLOAT, false, 12, 0); gl.vertexAttribPointer(L.d, 1, gl.FLOAT, false, 12, 8);
        gl.drawArrays(gl.LINES, 0, b.n);
      }
      return this.canvas;
    }
  }

  let shared = null;
  CAD.GL = {
    tess, SIMPLE,
    /** Lớp GPU dùng chung (null nếu máy không hỗ trợ WebGL) */
    layer() { if (shared === null) { shared = new GLLayer(); if (!shared.ok) shared = shared.gl ? shared : false; } return shared || null; },
    MIN: 20000, // số đối tượng trong khung nhìn để chuyển sang GPU (chế độ Tự động)
  };
})(globalThis.CAD);
