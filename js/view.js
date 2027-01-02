/* CADIQQ - Khung nhìn: pan/zoom, lưới, vẽ đối tượng lên canvas */
(function (CAD) {
  'use strict';
  const G = CAD.G, E = CAD.E;
  const FONT = '"Segoe UI", "Helvetica Neue", Arial, sans-serif';
  const FONT_K = 1.4; // cỡ font / chiều cao chữ hoa

  /** Đối tượng che những gì vẽ trước nó: vùng che (WIPEOUT), MTEXT có nền */
  const covers = (x) => !!(x.wipe || x.type === 'image' || (x.mt && CAD.MText && CAD.MText.masked(x)));
  // Bộ đo chữ thật
  (function () {
    if (typeof document === 'undefined') return;
    const c = document.createElement('canvas').getContext('2d');
    c.font = '100px ' + FONT; CAD.textFace = [FONT, FONT_K];
    const cache = new Map();
    CAD.measureText = (s, h) => {
      let w = cache.get(s);
      if (w === undefined) { w = c.measureText(s).width / 100 * FONT_K; if (cache.size > 200000) cache.clear(); cache.set(s, w); }
      return w * h;
    };
  })();

  /** Cho dựng bộ đệm GPU ở nền (CAD.GL.sync = true: dựng xong ngay, để đo và thử) */
  const bgBuild = () => typeof document !== 'undefined' && !CAD.GL.sync;
  const bright = (c) => { const n = parseInt(String(c).slice(1), 16) || 0; return 0.299 * (n >> 16 & 255) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255) > 128; };
  const PREV = { '#9fc5ff': '#2f6fd0', '#e8e8e8': '#555555' }; // màu xem trước của lệnh → màu thấy được trên nền sáng
  class View {
    /** Nền mô hình sáng: nét trắng vẽ đen (như AutoCAD) */
    get lightBg() { if (this._lb !== this.bg) { this._lb = this.bg; this._lbv = bright(this.bg); } return this._lbv; }
    get ink() { return (this.doc.curLayout() ? bright(this.bgPaper) : this.lightBg) ? '#20252d' : '#e6edf3'; }
    constructor(canvas, doc) {
      this.canvas = canvas; this.doc = doc;
      // Canvas độ trễ thấp: hình đưa thẳng lên màn hình, bỏ qua bộ ghép hình → dấu cộng bám sát chuột hơn.
      // Mỗi khung hình được ghép xong ở canvas phụ rồi chép một lần (không nhấp nháy hình dở dang).
      let ctx = null; try { ctx = canvas.getContext('2d', { desynchronized: true, alpha: false }); } catch (e) { ctx = null; }
      this.ctx = ctx || canvas.getContext('2d');
      const at = this.ctx.getContextAttributes ? this.ctx.getContextAttributes() : null;
      this.lowLatency = !!(at && at.desynchronized);
      if (this.lowLatency) { this.frame = document.createElement('canvas'); this.fctx = this.frame.getContext('2d', { alpha: false }); }
      this.scale = 2; this.ox = 0; this.oy = 0; this.dpr = 1; this.rot = 0; // rot: góc xoay màn hình (lệnh PLAN trong mô hình: doc.keep.tw; sửa trong khung nhìn xoay)
      this.bg = '#1e232b'; this.bgPaper = '#3b4048'; // nền mô hình, nền quanh tờ giấy (OPTIONS)
      this.ui0 = { cross: 100, pick: 5, grip: 4, snap: 7, snapCol: '#ffd400', gripCol: '#2f7cf6', gripHot: '#ff4d4d', crossCol: '', tip: true, mark: true, grips: true }; // cỡ, màu con trỏ, nút, dấu bắt điểm
      this.showGrid = true; this.showLwt = false; this.gridSpacing = 10;
      this.temp = []; this.highlight = new Set(); this.selection = new Set();
      this.cursor = null; this.snapMark = null; this.rubber = null; this.selRect = null; this.hoverGrip = null;
      this.cursorMode = 'cross';
      if (typeof requestIdleCallback !== 'undefined') setTimeout(() => requestIdleCallback(() => { if (this.glMode !== 'off' && CAD.GL) { const g = CAD.GL.layer(); if (g && g.ok) g.warm(); } }, { timeout: 4000 }), 600); // lần mở tệp đầu khỏi chờ biên dịch bộ tô
      this.glMode = 'auto'; try { this.glMode = localStorage.getItem('cadiqq.webgl') || 'auto'; } catch (e) { /* không có bộ nhớ */ } // vẽ GPU: auto | on | off
      this.glActive = false;
      this.history = [];
      this._raf = 0;
      this.bbc = new WeakMap(); this.gc = new WeakMap(); this.rev = 0;
      // Lớp nền (bản vẽ) được lưu sẵn: di chuột chỉ vẽ lại lớp phủ (con trỏ, chọn, xem trước)
      this.base = document.createElement('canvas'); this.bctx = this.base.getContext('2d'); this._baseKey = '';
      this.hl = document.createElement('canvas'); this.hctx = this.hl.getContext('2d'); this._hlKey = ''; // lớp tô sáng (đối tượng dưới con trỏ)
      this.setDoc(doc);
      this.resize();
      this.ox = this.w / 2; this.oy = this.h / 2;
    }
    resize() {
      const r = this.canvas.getBoundingClientRect(); this.dpr = window.devicePixelRatio || 1;
      this.w = Math.max(1, r.width); this.h = Math.max(1, r.height);
      this.canvas.width = Math.round(this.w * this.dpr); this.canvas.height = Math.round(this.h * this.dpr);
      this.base.width = this.canvas.width; this.base.height = this.canvas.height; this._baseKey = '';
      this.hl.width = this.canvas.width; this.hl.height = this.canvas.height; this._hlKey = '';
      if (this.frame) { this.frame.width = this.canvas.width; this.frame.height = this.canvas.height; }
      this.redraw();
    }
    toScreen(p) {
      if (!this.rot) return { x: p.x * this.scale + this.ox, y: -p.y * this.scale + this.oy };
      const c = Math.cos(this.rot), s = Math.sin(this.rot); return { x: (c * p.x - s * p.y) * this.scale + this.ox, y: -(s * p.x + c * p.y) * this.scale + this.oy };
    }
    toWorld(sx, sy) {
      const x = (sx - this.ox) / this.scale, y = -(sy - this.oy) / this.scale; if (!this.rot) return { x, y };
      const c = Math.cos(this.rot), s = Math.sin(this.rot); return { x: c * x + s * y, y: -s * x + c * y };
    }
    /** Đặt phép biến đổi canvas thế giới → màn hình (có góc xoay khi sửa trong khung nhìn xoay) */
    worldXf(c) {
      const k = this.dpr * this.scale; if (!this.rot) { c.setTransform(k, 0, 0, -k, this.dpr * this.ox, this.dpr * this.oy); return; }
      const co = Math.cos(this.rot) * k, si = Math.sin(this.rot) * k; c.setTransform(co, -si, -si, -co, this.dpr * this.ox, this.dpr * this.oy);
    }
    pushView() { this.history.push({ s: this.scale, ox: this.ox, oy: this.oy, r: this.rot }); if (this.history.length > 50) this.history.shift(); }
    zoomPrev() {
      const v = this.history.pop(); if (!v) return; this.scale = v.s; this.ox = v.ox; this.oy = v.oy;
      if ((v.r || 0) !== this.rot && !this.paperFrame) { const r = this.rot; this.rot = v.r || 0; const c = this.toWorld(this.w / 2, this.h / 2); this.rot = r; this.center(c); } // PLAN đã đổi góc xoay: về đúng chỗ, giữ góc hiện tại
      this.afterViewChange(); this.redraw();
    }
    /** Đưa điểm c của bản vẽ về giữa màn hình */
    center(c) { this.ox = 0; this.oy = 0; const q = this.toScreen(c); this.ox = this.w / 2 - q.x; this.oy = this.h / 2 - q.y; }
    /** Góc xoay màn hình của không gian đang hiện (PLAN lưu ở doc.keep.tw); giữ nguyên chỗ giữa màn hình */
    syncRot() {
      if (this.paperFrame) return; const t = CAD.UCS ? CAD.UCS.twist(this.doc) : 0; if (t === this.rot) return;
      const c = this.toWorld(this.w / 2, this.h / 2); this.rot = t; this.center(c); this.invalidate();
    }
    /** Vùng đang thấy trong hệ của màn hình đã xoay: { minx…, tw, tg } như CAD.Views.frame; không xoay thì là viewBox */
    frameBox() {
      if (!this.rot || this._vb) return this.viewBox(); const x = -this.ox / this.scale, y = (this.oy - this.h) / this.scale;
      return { minx: x, miny: y, maxx: x + this.w / this.scale, maxy: y + this.h / this.scale, tw: this.rot, tg: { x: 0, y: 0 } };
    }
    /** Khung bao trong hệ của màn hình đã xoay: của khung b0, hoặc bao sát mọi đối tượng đang hiện (Rust: rust/glkern/src/ext.rs) */
    rotExtents(b0) {
      const d = this.doc; if (!b0) { const r = CAD.extentsRS(d, true, this.rot, d.entities); if (r) return r; b0 = d.extents(); }
      const c = Math.cos(this.rot), s = Math.sin(this.rot), b = G.bboxEmpty(); for (const x of [b0.minx, b0.maxx]) for (const y of [b0.miny, b0.maxy]) G.bboxAdd(b, { x: c * x - s * y, y: s * x + c * y }); return b;
    }
    zoomAt(sx, sy, f) {
      const w = this.toWorld(sx, sy);
      this.scale = Math.min(1e7, Math.max(1e-7, this.scale * f));
      this.ox = 0; this.oy = 0; const q = this.toScreen(w); this.ox = sx - q.x; this.oy = sy - q.y; this.afterViewChange(); this.interact(); this.redraw();
    }
    pan(dx, dy) { this.ox += dx; this.oy += dy; this.afterViewChange(); this.interact(); this.redraw(); }
    /** Đánh dấu đang tương tác (kéo/lăn): vẽ nhanh bằng ảnh cũ, 150 ms sau khi dừng thì vẽ lại đầy đủ */
    interact() {
      if (typeof setTimeout === 'undefined') return;
      this._interactive = true; clearTimeout(this._settle);
      this._settle = setTimeout(() => { this._interactive = false; this.redraw(); }, 150);
    }

    /* ---- Sửa trong khung nhìn: màn hình dùng toạ độ mô hình, giấy được vẽ ngược qua khung nhìn ---- */
    get vp() { return this.doc.activeVp ? this.doc.activeVp() : null; }
    enterVport() { this.paperFrame = { s: this.scale, ox: this.ox, oy: this.oy }; this.history = []; this.setModelFrame(); }
    exitVport() { if (this.paperFrame) { this.scale = this.paperFrame.s; this.ox = this.paperFrame.ox; this.oy = this.paperFrame.oy; } this.paperFrame = null; this.rot = 0; this.history = []; this.invalidate(); this.syncRot(); }
    /** R(góc xoay khung nhìn)·tâm mô hình·tỉ lệ màn hình: phần dời của mô hình trên màn hình */
    vcScreen(v, s) { const t = CAD.Layout.twistOf(v), c = Math.cos(t), si = Math.sin(t); return { x: (c * v.vc.x - si * v.vc.y) * s, y: (si * v.vc.x + c * v.vc.y) * s }; }
    setModelFrame() {
      const v = this.vp, pf = this.paperFrame; if (!v || !pf) return;
      this.scale = pf.s * v.scale; this.rot = CAD.Layout.twistOf(v) || 0; const r = this.vcScreen(v, this.scale);
      this.ox = pf.ox + v.p.x * pf.s - r.x; this.oy = pf.oy - v.p.y * pf.s + r.y; this.invalidate();
    }
    /** Sau khi thu phóng/kéo trong khung nhìn: khung nhìn khoá → thu phóng tờ giấy; không khoá → đổi tỉ lệ/tâm khung nhìn */
    afterViewChange() {
      const v = this.vp, pf = this.paperFrame; if (!v || !pf) return;
      if (v.locked) { pf.s = this.scale / v.scale; const r = this.vcScreen(v, this.scale); pf.ox = this.ox - v.p.x * pf.s + r.x; pf.oy = this.oy + v.p.y * pf.s - r.y; return; }
      v.scale = this.scale / pf.s;
      const A = (pf.ox + pf.s * v.p.x - this.ox) / this.scale, B = (this.oy - pf.oy + pf.s * v.p.y) / this.scale; // = R(t)·vc
      const t = CAD.Layout.twistOf(v), c = Math.cos(t), si = Math.sin(t); v.vc = { x: c * A + si * B, y: -si * A + c * B };
      this.doc.dirty = true; if (this.onVportView) this.onVportView(v);
    }
    /** dcs: b đã ở hệ của màn hình đã xoay (màn hình không xoay: như nhau) */
    zoomBox(b, margin = 0.06, dcs) {
      if (!G.bboxValid(b)) { this.scale = 2; this.ox = this.w / 2; this.oy = this.h / 2; this.redraw(); return; }
      this.pushView();
      const bw = Math.max(b.maxx - b.minx, 1e-6), bh = Math.max(b.maxy - b.miny, 1e-6);
      if (this.rot && !this.vp) { const q = dcs ? b : this.rotExtents(b); this.scale = Math.min(this.w / Math.max(q.maxx - q.minx, 1e-6), this.h / Math.max(q.maxy - q.miny, 1e-6)) * (1 - 2 * margin); this.ox = this.w / 2 - (q.minx + q.maxx) / 2 * this.scale; this.oy = this.h / 2 + (q.miny + q.maxy) / 2 * this.scale; this.afterViewChange(); this.redraw(); return; }
      const vp = this.vp;
      if (vp && !vp.locked && this.paperFrame) { // vừa khung chữ nhật vào khung nhìn
        vp.scale = Math.min(vp.w / bw, vp.h / bh) * (1 - 2 * margin); vp.vc = { x: (b.minx + b.maxx) / 2, y: (b.miny + b.maxy) / 2 };
        this.doc.dirty = true; this.setModelFrame(); if (this.onVportView) this.onVportView(vp); return;
      }
      this.scale = Math.min(this.w / bw, this.h / bh) * (1 - 2 * margin);
      const x0 = (b.minx + b.maxx) / 2, y0 = (b.miny + b.maxy) / 2, rc = Math.cos(this.rot || 0), rs = Math.sin(this.rot || 0), cx = rc * x0 - rs * y0, cy = rs * x0 + rc * y0; // khung nhìn xoay: tâm trên màn hình
      this.ox = this.w / 2 - cx * this.scale; this.oy = this.h / 2 + cy * this.scale; this.afterViewChange(); this.redraw();
    }
    zoomExtents() { const b = this.doc.extents(); if (this.rot && !this.vp && G.bboxValid(b)) { const q = this.rotExtents(); if (G.bboxValid(q)) { this.zoomBox(q, undefined, true); return; } } this.zoomBox(b); }
    /** Dựng sẵn lớp GPU theo lát cho khung nhìn toàn bản vẽ (gọi lúc đang nạp file, sau khi có chỉ mục không gian):
     *  trả về step(ms) → true khi xong; null nếu không dùng GPU. Không làm thì lần vẽ đầu dựng một lèo (~2 s, giao diện đứng). */
    prebuildGL() {
      const d = this.doc, q = this.planGL(() => d.extents()); if (!q) return null; const { g, scale } = q;
      g.cancelJob(); const job = g.beginBuild(d, d.model, scale, CAD.Spatial.indexOf(d, d.model));
      return (ms) => { if (!g.stepBuild(job, ms)) return false; if (g.ok) { g.lastWhy = ''; g.endBuild(job); } return true; };
    }
    /** Lớp GPU và tỉ lệ của lần vẽ đầu sau khi mở tệp (ext(): khung toàn bản vẽ); null: không dựng trước */
    planGL(ext) {
      const d = this.doc;
      if (d.edit || this.paperFrame || this.glMode === 'off' || typeof CAD.GL === 'undefined' || !CAD.GL.heavy(d, d.model) || !(this.w > 0)) return null;
      const g = CAD.GL.layer(); if (!g || !g.ok || (this.showLwt && !g.wide)) return null;
      const b = ext(); if (!G.bboxValid(b)) return null;
      const s0 = Math.min(this.w / Math.max(b.maxx - b.minx, 1e-6), this.h / Math.max(b.maxy - b.miny, 1e-6)) * (1 - 2 * 0.06); // tỉ lệ sau zoomExtents
      const L = d.curLayout(); let scale = s0;
      if (L) { // trang giấy: tỉ lệ dựng như paperGL (khung nhìn lớn nhất đang thấy)
        const cx = (b.minx + b.maxx) / 2, cy = (b.miny + b.maxy) / 2, hw = this.w / 2 / s0, hh = this.h / 2 / s0;
        scale = this.paperScale(L, { minx: cx - hw, maxx: cx + hw, miny: cy - hh, maxy: cy + hh }, s0); if (!(scale > 0)) return null;
      }
      return { g, scale };
    }
    pixel() { return 1 / this.scale; }
    bb(e) { let b = this.bbc.get(e); if (!b) { b = E.bbox(e, this.doc); this.bbc.set(e, b); } return b; }
    /** Bản vẽ đang hiện (nhiều bản vẽ: đổi theo thẻ) */
    setDoc(doc) {
      this.doc = doc; const S = this._docs || (this._docs = new WeakSet()); if (S.has(doc)) return; S.add(doc);
      doc.on(() => { if (this.doc !== doc) return; this.bbc = new WeakMap(); this.gc = new WeakMap(); this.rev++; });
    }
    invalidate() { this.bbc = new WeakMap(); this.gc = new WeakMap(); this.rev++; this.redraw(); }
    /** Hình đối tượng đổi mà đối tượng không đổi (vd nạp phông nét SHX): bỏ mọi bộ nhớ đệm hình, chỉ mục không gian, bộ đệm GPU */
    refreshGeometry() {
      const d = this.doc; d._spatial = new WeakMap(); d.blockVer = (d.blockVer || 0) + 1; if (CAD.GL && CAD.GL.reset) CAD.GL.reset();
      this.invalidate();
    }
    /** Bộ nhớ đệm hình học (kích thước, khối) — xoá khi bản vẽ thay đổi */
    /** Phần tô của đa tuyến có bề rộng (dash: mẫu nét đứt theo đơn vị bản vẽ) */
    widePolys(e, dash) { const k = dash.join(), c = this.cached(e, 'wide', () => ({})); if (c.k !== k) { c.k = k; c.v = E.PW.polys(e, dash); } return c.v; }
    cached(e, k, f) { let m = this.gc.get(e); if (!m) { m = {}; this.gc.set(e, m); } if (!(k in m)) m[k] = f(); return m[k]; }

    redraw() {
      if (this._raf || typeof requestAnimationFrame === 'undefined') return;
      this._raf = requestAnimationFrame(() => { this._raf = 0; this.render(); });
    }

    /* ---------------- Vẽ ---------------- */
    render() {
      if (this.hold) return; // đang nạp bản vẽ (chỉ mục không gian dựng theo lát): vẽ khi xong, kẻo lần vẽ này dựng cả chỉ mục một lèo
      if (!this.fctx) { this.renderFrame(); return; }
      const screen = this.ctx; this.ctx = this.fctx;
      try { this.renderFrame(); } finally { this.ctx = screen; }
      screen.setTransform(1, 0, 0, 1, 0, 0); screen.drawImage(this.frame, 0, 0);
    }
    renderFrame() {
      const d = this.doc; const L = d.curLayout(); const AV = L && this.paperFrame ? this.vp : null;
      const key = [this.rev, this.rot, this.w, this.h, this.dpr, this.showGrid, this.gridSpacing, this.showLwt, this.bg, this.bgPaper, d.space, d.vpId, d.ltscale,
        d.entities.length, AV ? [AV.scale, AV.vc.x, AV.vc.y] : 0, this.selSig()].join('|');
      const same = key === this._baseKey && d.entities === this._baseEnts;
      const bv = this._baseView, moved = !bv || bv.s !== this.scale || bv.ox !== this.ox || bv.oy !== this.oy;
      const c = this.ctx; this.paperMode = !!L;
      c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1;
      if (same && moved && this._interactive && !AV && !(this._baseMs < 25)) { // vẽ nền nhanh (GPU hoặc bản vẽ nhỏ) thì vẽ thật luôn khi kéo/lăn
        // đang kéo/lăn chuột: dịch/phóng ảnh đã vẽ, vẽ lại thật khi dừng tay
        const f = this.scale / bv.s, dp = this.dpr;
        c.fillStyle = L ? this.bgPaper : this.bg; c.fillRect(0, 0, this.canvas.width, this.canvas.height);
        c.setTransform(f, 0, 0, f, dp * (this.ox - f * bv.ox), dp * (this.oy - f * bv.oy)); c.drawImage(this.base, 0, 0);
        c.setTransform(1, 0, 0, 1, 0, 0);
      } else {
        if (!same || moved) {
          const m = this.ctx; this.ctx = this.bctx;
          const t0 = performance.now(); this._rfMs = 0;
          try { this.renderBase(); } finally { this.ctx = m; }
          this._baseMs = performance.now() - t0 - this._rfMs;
          this._baseKey = key; this._baseEnts = d.entities; this._baseView = { s: this.scale, ox: this.ox, oy: this.oy };
        }
        c.drawImage(this.base, 0, 0);
      }
      this.worldXf(c);
      this.renderOverlay(L, AV);
    }
    /** Vẽ hình tạm (tô sáng, đánh dấu chọn, xem trước của lệnh) bằng GPU lên canvas c. id, sig: giữ bộ đệm giữa các lần vẽ khi chưa đổi gì.
     *  groups: [{ ents, color, dash, w, mark, all }]; trả về các nhóm còn lại cho Canvas2D: [[nhóm, đối tượng]...] */
    glOver(c, id, sig, groups) {
      const all = groups.map((g) => [g, g.ents]); if (this.glMode === 'off' || typeof CAD.GL === 'undefined') return all;
      const LO = this.doc.curLayout(), g = CAD.GL.layer(!!LO); if (!g || !g.ok) return all;
      const m = c.getTransform(), blit = (cv) => { c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(cv, 0, 0); c.restore(); }, G2 = [];
      const bake = this.glActive && (!LO || this.doc.entities !== this.doc.model) && g.built && g.built.list === this.doc.entities; // khối rất lớn: lấy nét từ bộ đệm bản vẽ
      try {
        for (const q of groups) {
          const big = [], ents = []; for (const e of q.ents) (bake && q.mark && !q.all && g.has(e) && (e.type === 'insert' ? CAD.Blocks.expand(e, this.doc).length >= 1500 : g.linesOnly(e)) ? big : ents).push(e);
          if (big.length) { const cv = g.drawEnts(this, big, { color: (LO || this.lightBg) && /^#f{6}/i.test(q.color) ? '#000000' : q.color, dash: q.dash, w: q.w }, m); if (cv) blit(cv); else ents.push(...big); }
          if (ents.length) G2.push(Object.assign({}, q, { ents }));
        }
        if (!G2.length) return []; const r = g.over(this, this.doc, id, sig, G2, LO ? { m, s: Math.hypot(m.a, m.b) / (this.dpr || 1) } : null, this.viewBox()); if (!r) return G2.map((q) => [q, q.ents]);
        blit(r.cv); return r.left;
      } catch (err) { console.warn('WebGL:', err); return all; }
    }
    /** Đối tượng con của khối đang được tô sáng (lệnh đo kích thước) */
    setSub(x) { if (this.hlSub !== x) { this.hlSub = x; this._subN = (this._subN || 0) + 1; } }
    selSig() { let a = 0, x = 0; for (const id of this.selection) { a += id; x ^= (id * 2654435761) >>> 0; } return this.selection.size + ':' + a + ':' + x; }
    renderBase() {
      const c = this.ctx, d = this.doc; this._wait = this._pre = null; this._preOn = false; // giữ JS: phát lệnh vẽ
      const L = d.curLayout(); this.paperMode = !!L; const AV = L && this.paperFrame ? this.vp : null;
      c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      c.fillStyle = L ? this.bgPaper : this.bg; c.fillRect(0, 0, this.w, this.h);
      if (!L && this.showGrid) this.drawGrid();
      if (!L) this.drawAxes();
      // Không gian thế giới
      this.worldXf(c);
      let vb = this.viewBox(); const S0 = this.scale;
      if (AV) { // đang sửa trong khung nhìn: vẽ giấy trong hệ toạ độ giấy
        const s = AV.scale; const M = CAD.Layout.vportMatrix(AV), det = M[0] * M[3] - M[1] * M[2]; c.save(); // giấy → mô hình = nghịch đảo ma trận khung nhìn
        c.transform(M[3] / det, -M[1] / det, -M[2] / det, M[0] / det, (M[2] * M[5] - M[3] * M[4]) / det, (M[1] * M[4] - M[0] * M[5]) / det);
        let pb = G.bboxEmpty(); for (const q of [{ x: vb.minx, y: vb.miny }, { x: vb.maxx, y: vb.miny }, { x: vb.maxx, y: vb.maxy }, { x: vb.minx, y: vb.maxy }]) { const m = CAD.Layout.modelToPaper(AV, q); pb = G.bboxUnion(pb, { minx: m.x, miny: m.y, maxx: m.x, maxy: m.y }); }
        vb = pb; this.scale = S0 / s; this._vb = vb;
      }
      this._psv = L ? this.plotShow(L) : null;
      try {
        if (L) { // tờ giấy + nội dung các khung nhìn
          const sh = Math.max(1.5, 4 / this.scale); const P = CAD.Layout.sheet(L), pw = P.maxx - P.minx, ph = P.maxy - P.miny; // giấy đặt theo thiết lập in
          c.fillStyle = 'rgba(0,0,0,0.45)'; c.fillRect(P.minx + sh, P.miny - sh, pw, ph);
          c.fillStyle = '#ffffff'; c.fillRect(P.minx, P.miny, pw, ph);
          const gv = this.paperGL(L, vb); // nội dung khung nhìn bằng GPU (bộ đệm chung với không gian mô hình)
          if (gv || this._wait == null) for (const v of L.ents) if (v.type === 'vport' && d.isVisible(v)) this.drawVport(v, vb, gv);
        }
        this._pre = null; this._glUse = L ? this.sheetGL(L, vb) : this.useGL(vb) ? CAD.GL.layer() : this._pre; this.glActive = !!this._glUse && !this._glUse.tmp;
        try { if (this._glUse || this._wait == null || (L && L.ents.length < 5000)) this.drawList(L ? L.ents : d.entities, vb); } finally { this._glUse = null; }
      } finally { this._psv = null; if (AV) { this.scale = S0; this._vb = null; c.restore(); } }
      if (this.selection.size) { // đối tượng đang chọn: nét đứt xanh
        if (AV) { c.save(); c.beginPath(); CAD.Layout.vportModelPath(c, AV); c.clip(); }
        const sel = []; for (const id of this.selection) { const e = d.get(id); if (e) sel.push(e); }
        for (const [, L2] of this.glOver(c, 'sel', [this.rev, d.space, d.vpId, this.selSig()].join('|'), [{ ents: sel, color: '#5ab0ff', dash: [6, 4], w: 1, mark: 1 }])) this.drawList(L2, this.viewBox(), { color: '#5ab0ff', dash: [6, 4] });
        if (AV) c.restore();
      }
      if (this._wait != null) { // còn đang dựng hình: báo phần trăm (đã có hình sơ bộ thì nằm ở mép dưới)
        const t = CAD.t(`Đang dựng hình ${Math.round(this._wait * 100)}%`), pre = this._preOn, y = pre ? this.h - 24 : this.h / 2; c.save(); c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); c.font = '13px ' + FONT; c.textAlign = 'center'; c.textBaseline = 'middle';
        if (pre) { const w = c.measureText(t).width + 20; c.fillStyle = L ? this.bgPaper : this.bg; c.globalAlpha = 0.85; c.fillRect(this.w / 2 - w / 2, y - 12, w, 24); c.globalAlpha = 1; }
        c.fillStyle = L && !pre ? '#6b7280' : this.ink; c.fillText(t, this.w / 2, y); c.restore();
      }
    }
    /** Có vẽ bằng GPU không: chế độ Bật, hoặc Tự động khi khung nhìn chứa nhiều đối tượng.
     *  Hiện bề dày nét cần GPU vẽ được nét dày (instancing). */
    useGL(vb) {
      const d = this.doc;
      if (this.glMode === 'off' || typeof CAD.GL === 'undefined' || d.curLayout() || d.entities !== d.model) return false;
      // Tự động: bản vẽ lớn thì dùng GPU ở mọi mức thu phóng (trước đây phóng to là rơi về Canvas2D: khung đầu hàng trăm ms → giật);
      // đã có bộ đệm thì vẫn dùng khi phóng vào vùng ít đối tượng, chưa có thì chỉ dựng khi khung nhìn đủ nhiều đối tượng
      if (this.glMode !== 'on') {
        if (!CAD.GL.heavy(d, d.model)) return false;
        const g0 = CAD.GL.layer(); const has = g0 && g0.built && g0.built.doc === d && g0.built.list === d.model;
        if (!has && !CAD.GL.heavy(d, CAD.Spatial.query(d, d.model, vb))) return false;
      }
      const g = CAD.GL.layer(); if (!g || !g.ok || (this.showLwt && !g.wide)) return false;
      this.glBg(g); g.onBuilt = () => { this.rev++; this.redraw(); }; // dựng lại ngầm (đổi mức chi tiết) xong → vẽ lại nền (khoá ảnh nền đổi)
      try { if (!this.glSync(g, d.model, this.scale)) return false; this.glRefine(g, d.model, this.scale, vb); return g.fine(d, d.model, this.scale, vb); } catch (err) { console.warn('WebGL:', err); g.release(); return false; }
    }
    /** Dựng bộ đệm GPU không chặn giao diện: đang dựng dở thì khung hình chỉ hiện tiến độ (_wait), vẽ lại sau mỗi ~300 ms (mỗi lần vẽ tiến độ tốn thêm ~20 ms) */
    glBg(g) {
      g.bg = bgBuild(); g.onStep = () => { const t = performance.now(); if (t - (this._stepT || 0) < Math.max(300, 6 * (this._baseMs || 0))) return; this._stepT = t; this.rev++; this.redraw(); };
    }
    glSync(g, list, scale) {
      if (g.bg && !(g.built && g.built.doc === this.doc && g.built.list === list) && this.shxWait()) { this._wait = Math.max(this._wait || 0, 0); return false; }
      if (g.sync(this.doc, list, scale, true)) return true; const p = g.progress(); if (p != null) this._wait = Math.max(this._wait || 0, p); this._pre = g.partial(this.doc, list); return false;
    }
    /** Chia lại ngay cung đang thấy khi phóng to. Thời gian tính riêng: không phải cớ để lúc lăn chuột chuyển sang phóng ảnh cũ */
    glRefine(g, list, scale, vb, id) { const t = performance.now(); g.refine(this.doc, list, scale, vb, id); this._rfMs = (this._rfMs || 0) + performance.now() - t; }
    /** Lần dựng GPU đầu tiên của bản vẽ còn dở */
    glBusy() { return this._wait != null; }
    /** Phông nét SHX của bản vẽ mới mở còn đang đọc: chờ (tối đa 0,8 s) rồi mới dựng, kẻo phông tới là phải dựng lại từ đầu */
    shxWait() {
      const d = this.doc; if (!CAD.SHX || CAD.SHX.off || !CAD.SHX.pending(d)) return false; const t = performance.now(); if (this._shxDoc !== d) { this._shxDoc = d; this._shxT = t; } if (t - this._shxT > 800) return false;
      if (!this._shxP) this._shxP = setTimeout(() => { this._shxP = 0; this.rev++; this.redraw(); }, 25); return true;
    }
    /** Lớp GPU cho đối tượng nằm trên tờ giấy (khung tên, chữ, viền khung nhìn) */
    sheetGL(L, vb) {
      const d = this.doc; if (this.glMode === 'off' || typeof CAD.GL === 'undefined' || d.edit || !L.ents.length) return null;
      const g = CAD.GL.layer(true); if (!g || !g.ok || (this.showLwt && !g.wide)) return null; this.glBg(g); g.onBuilt = () => { this.rev++; this.redraw(); };
      try { const on = this.glSync(g, L.ents, this.scale); if (on) this.glRefine(g, L.ents, this.scale, vb); return on ? (g.fine(d, L.ents, this.scale, vb) ? g : null) : L.ents.length < 5000 ? null : this._pre; } catch (err) { console.warn('WebGL:', err); g.release(); return null; }
    }
    /** Khung nhìn trên giấy vẽ được bằng GPU, kể cả khung nhìn xoay (bộ đệm GPU là của cả mô hình; layer đóng băng riêng: bỏ qua lô theo thẻ layer).
     *  Layer có màu, dạng nét, bề dày, độ trong suốt riêng cho khung nhìn: giải lại theo lô lúc vẽ */
    vportGLok(v) { const M = CAD.Layout.vportMatrix(v); const k = Math.hypot(M[0], M[1]); return k > 0 && Math.abs(M[3] - M[0]) < 1e-9 * k && Math.abs(M[1] + M[2]) < 1e-9 * k; }
    /** GPU cho các khung nhìn của tờ giấy L: dựng một lần ở tỉ lệ lớn nhất trong các khung nhìn đang thấy
     *  (mức chi tiết dùng được cho tỉ lệ nhỏ hơn tới 16 lần; mỗi khung nhìn tự dựng theo tỉ lệ riêng sẽ dựng lại liên tục) */
    paperGL(L, vb) {
      const d = this.doc;
      if (this.glMode === 'off' || typeof CAD.GL === 'undefined' || d.edit || (this.glMode !== 'on' && !CAD.GL.heavy(d, d.model))) return null;
      const sm = this.paperScale(L, vb, this.scale); if (!(sm > 0)) return null;
      const g = CAD.GL.layer(); if (!g || !g.ok || (this.showLwt && !g.wide)) return null;
      this.glBg(g); g.onBuilt = () => { this.rev++; this.redraw(); };
      try {
        if (!this.glSync(g, d.model, sm)) return this._pre;
        for (const v of L.ents) if (v.type === 'vport' && d.isVisible(v) && this.vportGLok(v)) { const w = this.vportWin(v, vb); if (w) this.glRefine(g, d.model, this.scale * v.scale, w, v.id); } return g;
      } catch (err) { console.warn('WebGL:', err); g.release(); return null; }
    }
    /** Tỉ lệ dựng GPU cho tờ giấy L ở tỉ lệ giấy s, khung nhìn vb: lớn nhất trong các khung nhìn đang thấy (0: không có) */
    paperScale(L, vb, s) {
      const d = this.doc; let sm = 0;
      for (const v of L.ents) if (v.type === 'vport' && d.isVisible(v) && this.vportGLok(v)) { const r = E.bbox(v, d); if (!(r.maxx < vb.minx || r.minx > vb.maxx || r.maxy < vb.miny || r.miny > vb.maxy)) sm = Math.max(sm, s * v.scale); }
      return sm;
    }
    setGLMode(m) { this.glMode = m; try { localStorage.setItem('cadiqq.webgl', m); } catch (e) { /* bỏ qua */ } this.invalidate(); }
    renderOverlay(L, AV) {
      const c = this.ctx, d = this.doc;
      if (AV) { c.save(); c.beginPath(); CAD.Layout.vportModelPath(c, AV); c.clip(); }
      // tô sáng & xem trước cũng dùng đường vẽ gộp (khối lớn có hàng chục nghìn nét con)
      const ovb = this.viewBox();
      const hls = []; for (const id of this.highlight) { const e = d.get(id); if (e && !this.selection.has(id)) hls.push(e); }
      const sub = this.cursorMode === 'pick' && this.hlSub; if (sub) hls.push(sub);
      if (hls.length && !this._interactive) { // vẽ vào lớp riêng (bỏ qua lúc đang kéo/lăn), chỉ vẽ lại khi đổi đối tượng hoặc đổi khung nhìn
        const hk = [this._baseKey, this.scale, this.ox, this.oy, hls.map((e) => e.id).join(','), sub ? this._subN : 0].join('|');
        if (hk !== this._hlKey) {
          const h = this.hctx; h.setTransform(1, 0, 0, 1, 0, 0); h.clearRect(0, 0, this.hl.width, this.hl.height);
          h.setTransform(c.getTransform()); const m = this.ctx; this.ctx = h;
          try { if (AV) { h.save(); h.beginPath(); CAD.Layout.vportModelPath(h, AV); h.clip(); }
            const by = new Map(); for (const e of hls) { const k = d.colorOf(e); let a = by.get(k); if (!a) by.set(k, a = []); a.push(e); }
            for (const [q, L2] of this.glOver(h, 'hl', [this.rev, d.space, d.vpId, hls.map((e) => e.id).join(','), sub ? this._subN : 0].join('|'), [...by].map(([color, ents]) => ({ ents, color, dash: [5, 3], w: 3, mark: 1 })))) this.drawList(L2, ovb, { color: q.color, dash: [5, 3], extra: 2 });
            if (AV) h.restore();
          } finally { this.ctx = m; }
          this._hlKey = hk;
        }
        c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(this.hl, 0, 0); c.restore();
      }
      if (this.temp.length) { // hình xem trước của lệnh
        const by = new Map(); for (const e of this.temp) { if (e._look) { this.drawLook(e, ovb, !!(L || AV)); continue; } const lt = AV || this.ink === '#20252d', color = (lt && PREV[e._c]) || e._c || (lt ? '#555555' : '#e8e8e8'), k = color + (e._dash ? '|-' : ''); let g = by.get(k); if (!g) by.set(k, g = { ents: [], color, dash: e._dash ? [6, 4] : null, w: 1, mark: !!e._dash, all: 1 }); g.ents.push(e); }
        for (const [q, L2] of this.glOver(c, null, '', [...by.values()])) this.drawList(L2, ovb, { color: q.color, dash: q.dash, temp: true });
      }
      if (AV) c.restore();
      // Lớp phủ màn hình
      c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      if (AV) { // viền khung nhìn đang sửa
        const w = CAD.Layout.vportWindow(AV); const a = this.toScreen({ x: w.minx, y: w.maxy });
        const ol = CAD.Layout.vportOutline(AV).map((q) => this.toScreen(CAD.Layout.paperToModel(AV, q)));
        c.strokeStyle = '#2f7cf6'; c.lineWidth = 3; c.setLineDash([]); c.beginPath(); ol.forEach((q, i) => (i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y))); c.closePath(); c.stroke();
        c.font = '11px ' + FONT; const lbl = CAD.t(`Đang sửa trong khung nhìn ${CAD.Layout.scaleLabel(AV.scale)}${AV.locked ? ' (khoá)' : ''} — nhấp đúp ra ngoài hoặc gõ PS để về giấy`);
        const tw = c.measureText(lbl).width; c.fillStyle = 'rgba(47,124,246,0.92)'; c.fillRect(a.x, a.y - 18, tw + 10, 16); c.fillStyle = '#fff'; c.fillText(lbl, a.x + 5, a.y - 6);
      }
      CAD.Cons.draw(this); this.drawGrips();
      if (this.rubber) {
        const a = this.toScreen(this.rubber[0]), b = this.toScreen(this.rubber[1]);
        c.strokeStyle = '#9aa5b1'; c.setLineDash([4, 4]); c.lineWidth = 1;
        c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke(); c.setLineDash([]);
      }
      if (this.selRect) {
        const a = this.toScreen(this.selRect[0]), b = this.toScreen(this.selRect[1]);
        const crossing = b.x < a.x;
        c.fillStyle = crossing ? 'rgba(60,200,90,0.15)' : 'rgba(70,120,255,0.15)';
        c.strokeStyle = crossing ? '#5fd47a' : '#6f9bff'; c.lineWidth = 1; c.setLineDash(crossing ? [5, 4] : []);
        c.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
        c.strokeRect(Math.min(a.x, b.x) + 0.5, Math.min(a.y, b.y) + 0.5, Math.abs(b.x - a.x), Math.abs(b.y - a.y)); c.setLineDash([]);
      }
      if (this.snapCens && this.snapCens.length) { // tâm của cung vừa lướt qua: dấu cộng nhỏ, rê tới thì bắt được
        c.strokeStyle = this.ui0.snapCol; c.lineWidth = 1; c.setLineDash([]); c.beginPath();
        for (const p of this.snapCens) { const s = this.toScreen(p); c.moveTo(s.x - 4, s.y); c.lineTo(s.x + 4, s.y); c.moveTo(s.x, s.y - 4); c.lineTo(s.x, s.y + 4); } c.stroke();
      }
      if (this.snapMark) this.drawSnapMark(this.snapMark);
      if (this.cursor) this.drawCursor(this.cursor);
      if (this.cursor && this.temp.some((e) => e._look === 'cut')) { // dấu × đỏ cạnh con trỏ: bấm là cắt bỏ
        const s = this.toScreen(this.cursor), x = s.x + this.ui0.pick + 9, y = s.y - this.ui0.pick - 9; c.strokeStyle = '#ff4d4d'; c.lineWidth = 2; c.setLineDash([]); c.beginPath(); c.moveTo(x - 4, y - 4); c.lineTo(x + 4, y + 4); c.moveTo(x + 4, y - 4); c.lineTo(x - 4, y + 4); c.stroke();
      }
      this.drawUCS();
    }
    /** Hình xem trước của TRIM, EXTEND. cut: phần sẽ mất được làm mờ bằng màu nền, đúng bề dày đang hiện; add: phần sẽ nối thêm, màu của đối tượng, nét đậm hơn.
     *  Vẽ thẳng lên lớp phủ nên giống nhau ở chế độ GPU và Canvas */
    drawLook(e, vb, paper) {
      if (e._look === 'add') { this.drawList([e], vb, { color: this.doc.colorOf(e), real: true, extra: 1.2, temp: true }); return; }
      const c = this.ctx, bg = paper || /^#f{6}$/i.test(this.bg) ? 'white' : this.bg; // 'white': mã #ffffff bị đổi thành đen trên nền sáng
      c.save(); c.globalAlpha *= 0.78; this.drawList([e], vb, { color: bg, real: true, extra: 1.5, temp: true }); c.restore();
    }
    /** Bộ đệm GPU dựng theo thuộc tính gốc: bỏ bảng nét in trong lúc dựng */
    glFine(d, list, k, vb) { const q = d._ps; d._ps = null; try { return this._glUse.fine(d, list, k, vb); } finally { d._ps = q; } }
    /** Bảng nét in đang hiện trên tờ giấy L (cờ "Hiện kiểu in trên màn hình"); chưa nạp thì nạp rồi vẽ lại */
    plotShow(L) {
      const d = this.doc, PS = CAD.PStyle; if (!L || !PS || !((L.pf || 0) & 2) || !L.ctb || !PS.fits(d, L.ctb)) return null;
      const T = PS.peek(L.ctb); if (T === undefined) { if (this._psWait !== L.ctb) { this._psWait = L.ctb; PS.load(L.ctb).catch(() => null).then((t) => { this._psWait = t ? null : L.ctb; if (t) this.redraw(); }); } return null; }
      if (!T) return null; const S = CAD.Layout.sheet(L); return PS.live(d, T, (S && S.k) || 1);
    }
    /** Vẽ nội dung mô hình qua khung nhìn v (trên giấy) */
    /** Phần của khung nhìn v đang thấy trong vb (toạ độ giấy) → cửa sổ mô hình; null: ngoài màn hình. giữ JS: vài phép tính cho mỗi khung nhìn, tách nguyên từ drawVport */
    vportWin(v, vb) {
      const d = this.doc, LY = CAD.Layout;
      const r = E.bbox(v, d); if (r.maxx < vb.minx || r.minx > vb.maxx || r.maxy < vb.miny || r.miny > vb.maxy) return null;
      const w0 = LY.vportWindow(v);
      // phần khung nhìn đang thấy trên màn hình → cửa sổ mô hình (khung bao 4 góc, khung nhìn có thể xoay)
      const pr = { minx: Math.max(vb.minx, r.minx), miny: Math.max(vb.miny, r.miny), maxx: Math.min(vb.maxx, r.maxx), maxy: Math.min(vb.maxy, r.maxy) };
      let mb = G.bboxEmpty(); for (const q of [{ x: pr.minx, y: pr.miny }, { x: pr.maxx, y: pr.miny }, { x: pr.maxx, y: pr.maxy }, { x: pr.minx, y: pr.maxy }]) { const m = LY.paperToModel(v, q); mb = G.bboxUnion(mb, { minx: m.x, miny: m.y, maxx: m.x, maxy: m.y }); }
      return { minx: Math.max(w0.minx, mb.minx), miny: Math.max(w0.miny, mb.miny), maxx: Math.min(w0.maxx, mb.maxx), maxy: Math.min(w0.maxy, mb.maxy) };
    }
    drawVport(v, vb, gv) {
      const c = this.ctx, d = this.doc; const LY = CAD.Layout;
      const win = this.vportWin(v, vb); if (!win) return;
      c.save(); c.beginPath(); LY.vportPath(c, v); c.clip();
      const M = LY.vportMatrix(v); c.transform(M[0], M[1], M[2], M[3], M[4], M[5]);
      const s0 = this.scale, vb0 = this._vb; this.scale = s0 * v.scale; this._vb = win; this._ltk = 1 / v.scale;
      const fz0 = d._vpFrz, ov0 = d._vpOv; d._vpFrz = v.frz && v.frz.length ? v.frz : null; // layer đóng băng riêng trong khung nhìn này
      d._vpOv = v.lov || null; // màu / nét / độ dày layer riêng của khung nhìn
      this._glUse = gv && this.vportGLok(v) ? gv : null;
      try { if (this._glUse || !(gv && gv.tmp)) this.drawList(d.model, win); } finally { d._vpFrz = fz0; d._vpOv = ov0; this.scale = s0; this._vb = vb0; this._ltk = 1; this._glUse = null; c.restore(); }
    }
    /** Vẽ danh sách đối tượng trong khung vb (ov: ép màu/nét, dùng cho đối tượng đang chọn).
     *  Nét đơn giản (đoạn, tròn, cung, đa tuyến, đường kích thước) cùng kiểu được gộp thành một Path2D
     *  theo toạ độ điểm ảnh màn hình rồi vẽ một lần: nhanh hơn hàng chục lần so với vẽ từng nét trong
     *  hệ toạ độ thế giới. Đúng thứ tự vẽ (DRAWORDER): vùng tô, ảnh, vùng che đè lên nét đang chờ thì vẽ các nét đó ra trước. */
    drawList(list, vb, ov) { const d = this.doc, q = d._ps; d._ps = ov ? null : this._psv || null; try { return this.drawList0(list, vb, ov); } finally { d._ps = q || null; } } // _psv: hiện kiểu nét in
    drawList0(list, vb, ov) {
      const c = this.ctx, d = this.doc; const m = c.getTransform ? c.getTransform() : null;
      const k = m ? Math.hypot(m.a, m.b) : 0, tx = m ? m.e : 0, ty = m ? m.f : 0;
      const fast = typeof Path2D !== 'undefined' && m && Math.abs(m.b) < 1e-12 && Math.abs(m.c) < 1e-12 && m.a > 0 && Math.abs(m.d + k) < 1e-9 * k;
      const tiny = 0.8 / (k || 1);
      const vis = new Map(); // layer → hiện?
      const LO = d.curLayout();
      const glL = this._glUse && !ov && this._glUse.built.list === list && this.glFine(d, list, k / (this.dpr || 1), vb) ? this._glUse : null; // nét đơn giản đã nằm trên GPU
      const full = list; if (this._glUse && this._glUse.tmp && !ov) this._preOn = true; if (!glL && !ov && this._glUse && this._glUse.tmp) return; // hình sơ bộ: phóng quá to thì chờ dựng xong
      if (glL) { // GPU vẽ gần hết; vài đối tượng GPU không vẽ được: Canvas2D vẽ ra ảnh riêng rồi GPU dán vào đúng bậc thứ tự
        const left = this.leftovers(glL, list, vb, m), t0 = performance.now(), dp = this.dpr || 1; // phép chiếu thật của canvas (khung nhìn trên giấy: co giãn + dời)
        const cv = glL.draw(this, d, LO ? { m, s: k / dp, ltk: this._ltk || 1, frz: d._vpFrz } : null, left); glL.stats.draw = performance.now() - t0; glL.stats.left = left.length;
        c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(cv, 0, 0); c.restore(); if (d.splframe && !ov) this.drawFrames(full, vb); return;
      }
      if (list.length >= CAD.Spatial.MIN && (list === d.model || list === d.entities || (LO && list === LO.ents))) list = CAD.Spatial.query(d, list, vb); // chỉ mục không gian: chỉ đối tượng trong khung nhìn
      const parts = this._glPart; // khối lớn: phần GPU không vẽ được
      {
        const strokes = new Map(), fills = new Map(), sty = new Map(); // sty: kiểu riêng của đối tượng → đường vẽ gộp
        // lưới thô trên màn hình: ô có nét (1), vùng tô (2) đang chờ vẽ
        const NG = 48, order = fast && !ov, grid = order ? new Uint8Array(NG * NG) : null, gx = NG / Math.max(1, c.canvas ? c.canvas.width : 1), gy = NG / Math.max(1, c.canvas ? c.canvas.height : 1), at = (v, q) => Math.max(0, Math.min(NG - 1, Math.floor(v * q)));
        const touch = (b, bit, set) => { const x0 = at(k * b.minx + tx - 2, gx), x1 = at(k * b.maxx + tx + 2, gx), y0 = at(ty - k * b.maxy - 2, gy), y1 = at(ty - k * b.miny + 2, gy); for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { if (set) grid[y * NG + x] |= bit; else if (grid[y * NG + x] & bit) return true; } return false; };
        const flush = () => {
          if (!strokes.size && !fills.size) return; c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.lineJoin = 'round';
          for (const [col, f] of fills) { c.fillStyle = f.col || col; c.fill(f); }
          for (const { st, path } of strokes.values()) {
            // nét mảnh (≤ 1,5 điểm ảnh) vẽ đúng 1 điểm ảnh: trình duyệt dùng đường "hairline" nhanh gấp nhiều lần
            let w = st.width * k; const thin = w <= 1.5; if (thin) w = 1;
            c.strokeStyle = st.color; c.lineWidth = w; c.lineCap = thin ? 'butt' : 'round';
            c.setLineDash(st.dash.map((v) => v * k)); c.stroke(path);
          }
          c.restore(); strokes.clear(); fills.clear(); sty.clear(); if (grid) grid.fill(0);
        };
        const isArea = (x) => x.type === 'hatch' || x.type === 'solid' || covers(x) || E.dimFilled(d, x) || (x.type === 'pline' && d.fillmode !== 0 && this.cached(x, 'wd', () => E.PW.has(x)));
        const BATCH = { line: 1, circle: 1, arc: 1, pline: 1, ellipse: 1, spline: 1, region: 1, dim: 1, fcf: 1 };
        /** Gọi trước khi vẽ x: vùng tô đè lên nét đang chờ, hoặc chữ đè lên vùng tô đang chờ → vẽ những gì đang chờ ra trước */
        const before = (x, b) => { if (!order) return; const A = isArea(x), wait = BATCH[x.type] && !x.clipP; if (touch(b, A ? 3 : wait && !(x.type === 'dim' || x.type === 'fcf') ? 0 : 2)) flush(); if (wait) touch(b, A ? 3 : 1, true); };
        const bucket = (st) => {
          const key = st.color + '|' + st.width + '|' + st.dash.join(',');
          let b = strokes.get(key); if (!b) { b = { st, path: new Path2D() }; strokes.set(key, b); } return b.path;
        };
        const visible = (x) => { if (x.hid || (d.fillmode === 0 && x.type === 'hatch' && !x.wipe)) return false; let v = vis.get(x.layer); if (v === undefined) { v = d.isVisible(x); vis.set(x.layer, v); } return v; };
        const proc = (e, b, q) => {
          const t = e.type; if (!q) before(e, b); if (CAD.Leader.split(e)) { const P = this.cached(e, 'ldr', () => CAD.Leader.parts(e, d)); if (P) { for (const x of P) { before(x, b); proc(x, b, 1); } return; } } // đường dẫn: mũi tên, đường cong
          if (fast && !e.clipP && (t === 'line' || t === 'circle' || t === 'arc' || t === 'pline' || t === 'ellipse' || t === 'spline' || t === 'region')) {
            const wd = t === 'pline' && this.cached(e, 'wd', () => E.PW.has(e)), nf = wd && (!ov || ov.real) && d.fillmode === 0; // có bề rộng: tim vẽ nét mảnh (không theo bề dày nét), phần tô gộp theo màu
            const sk = (wd ? 'W' : '') + (ov ? '' : e.layer + '\x01' + e.color + '\x01' + e.tr + '\x01' + e.lt + '\x01' + e.lw + '\x01' + (e.lts || 1) + (e.pst ? '\x03' + e.pst : '') + (d.edit && d.isDimmed(e) ? '\x01D' : ''));
            let S = sty.get(sk);
            if (!S) {
              const st = ov ? this.strokeStyle(e, ov.color, 'CONTINUOUS', ov.real && !wd ? d.lwOf(e) : 0, ov.dash, ov.extra || 0) : this.strokeStyle(e, d.paintOf(e), d.ltOf(e), wd ? 0 : d.lwOf(e));
              const tot = st.dash.length ? st.dash.reduce((a, v) => a + v, 0) : 0; // chu kỳ nét đứt (đơn vị bản vẽ)
              S = { path: bucket(st), st, tot, solid: tot ? bucket({ color: st.color, width: st.width, dash: [] }) : null }; sty.set(sk, S);
            }
            const path = S.path;
            if (b.maxx - b.minx < tiny && b.maxy - b.miny < tiny) { const X = k * b.minx + tx, Y = ty - k * b.miny; path.moveTo(X, Y); path.lineTo(X + 0.8, Y); return; } // nhỏ hơn 1 điểm ảnh
            if (wd) {
              if ((ov && !ov.real) || nf) for (const [p, q] of this.cached(e, 'wout', () => E.PW.outline(e))) { path.moveTo(k * p.x + tx, ty - k * p.y); path.lineTo(k * q.x + tx, ty - k * q.y); } // chọn, rê chuột, FILL tắt: viền phần tô
              else {
                const fk = S.st.color + '|w'; let f = fills.get(fk); if (!f) { f = new Path2D(); f.col = S.st.color; fills.set(fk, f); }
                for (const P of this.widePolys(e, S.st.dash)) { f.moveTo(k * P[0].x + tx, ty - k * P[0].y); for (let i = 1; i < P.length; i++) f.lineTo(k * P[i].x + tx, ty - k * P[i].y); }
              }
            }
            if (nf || (wd && ov && ov.real)) return; // xem trước đường có bề rộng: chỉ phần tô, tim không bị phủ hai lần
            if (t === 'region') { for (const q of this.cached(e, 'rpl', () => E.regionPls(e))) { if (S.tot) this.devPathLT(path, S.solid, S.tot, q, k, tx, ty); else this.devPath(path, q, k, tx, ty); } } // vùng: từng vòng như đa tuyến kín
            else if (S.tot && (t === 'line' || (t === 'pline' && !e.ltgen))) this.devPathLT(path, S.solid, S.tot, e, k, tx, ty);
            else this.devPath(path, e, k, tx, ty);
            return;
          }
          const color = ov ? ov.color : d.paintOf(e), lt = ov ? 'CONTINUOUS' : d.ltOf(e), lw = ov ? 0 : d.lwOf(e);
          if (fast && !ov && !e.clipP && (t === 'dim' || t === 'fcf') && !E.dimFilled(d, e)) {
            const g0 = this.cached(e, 'geom', () => (t === 'fcf' ? CAD.Tol.fcfGeom(e) : E.dimGeom(e, E.dimSt(d, e))));
            for (const g of E.dimGroups(e, g0, d, color)) {
            const st = this.strokeStyle(e, g.color, 'CONTINUOUS', lw); const path = bucket(st);
            for (const l of g.lines) { path.moveTo(k * l[0].x + tx, ty - k * l[0].y); path.lineTo(k * l[1].x + tx, ty - k * l[1].y); }
            for (const a of g.arcs) this.devArc(path, a.c, a.r, a.a1, a.a1 + G.sweep(a.a1, a.a2), false, k, tx, ty);
            if (g.arrows.length) {
              const nf = d.fillmode === 0; let f = nf ? path : fills.get(st.color); if (!f) { f = new Path2D(); fills.set(st.color, f); }
              for (const a of g.arrows) {
                if (a.dot) { f.moveTo(k * (a.c.x + a.r) + tx, ty - k * a.c.y); f.arc(k * a.c.x + tx, ty - k * a.c.y, a.r * k, 0, Math.PI * 2); }
                else { f.moveTo(k * a.pts[0].x + tx, ty - k * a.pts[0].y); f.lineTo(k * a.pts[1].x + tx, ty - k * a.pts[1].y); f.lineTo(k * a.pts[2].x + tx, ty - k * a.pts[2].y); if (nf) f.lineTo(k * a.pts[0].x + tx, ty - k * a.pts[0].y); } // không closePath: rất chậm trên Path2D lớn, tô màu tự khép
              }
            }
            for (const q of g.texts) this.drawText({ p: q.p, rot: q.rot, text: q.s, h: q.h, ha: q.ha, va: q.va, wf: q.wf, style: q.style }, st.color);
            }
            return;
          }
          if (ov) this.drawEntity(e, ov.color, 'CONTINUOUS', ov.real && !E.PW.has(e) ? d.lwOf(e) : 0, ov.dash, ov.extra || 0); else this.drawEntity(e, color, lt, lw);
        };
        for (const e of list) {
          const part = parts && parts.get(e);
          if (!(ov && ov.temp) && !visible(e)) continue;
          const b = this.bb(e);
          if (b.maxx < vb.minx || b.minx > vb.maxx || b.maxy < vb.miny || b.miny > vb.maxy) continue;
          if (fast && e.type === 'insert' && (ov || !e.ole || !d.trOf(e)) && !(d.edit && d.isDimmed(e))) { // khối: đưa từng đối tượng con vào đường vẽ gộp (khối bị làm mờ khi sửa khối: vẽ một màu)
            if (b.maxx - b.minx < 2 * tiny && b.maxy - b.miny < 2 * tiny) { proc({ type: 'line', p1: { x: b.minx, y: b.miny }, p2: { x: b.maxx, y: b.maxy }, layer: e.layer, color: e.color, tr: e.tr, lt: 'CONTINUOUS', lw: e.lw, pst: e.pst }, b); continue; }
            for (const x of part || CAD.Blocks.expand(e, d)) {
              if (!visible(x)) continue;
              const xb = CAD.Blocks.childBox(x, d);
              if (xb.maxx < vb.minx || xb.minx > vb.maxx || xb.maxy < vb.miny || xb.miny > vb.maxy) continue;
              if (x.type === 'insert') { if (order && touch(xb, 3)) flush(); this.drawEntity(x, ov ? ov.color : d.paintOf(x), ov ? 'CONTINUOUS' : d.ltOf(x), ov ? 0 : d.lwOf(x), ov && ov.dash, ov ? ov.extra || 0 : 0); }
              else proc(x, xb);
            }
            continue;
          }
          if (!ov && e.type === 'insert' && e.ole && d.trOf(e)) { if (order && touch(b, 3)) flush(); this.drawGroup(e, b); continue; }
          proc(e, b);
        }
        flush();
      }
      if (d.splframe && !ov) this.drawFrames(full, vb);
    }
    /** Đối tượng GPU không vẽ được (ảnh quá lớn, mẫu quá dày, OLE trong suốt…): vẽ ra ảnh riêng, kèm bậc thứ tự → [{ cv, x, y, w, h, z }]. Nhiều quá thì gộp tám nhóm */
    leftovers(g, list, vb, m) {
      const d = this.doc, L = g.others(CAD.Spatial.indexOf(d, list)).filter((e) => { if (!d.isVisible(e)) return false; const b = this.bb(e); return !(b.maxx < vb.minx || b.minx > vb.maxx || b.maxy < vb.miny || b.miny > vb.maxy); }); if (!L.length) return [];
      const n = Math.min(8, L.length), out = [], c0 = this.ctx, u0 = this._glUse, W = c0.canvas.width, H = c0.canvas.height, mg = Math.ceil(12 * (this.dpr || 1)), P = this._lvCv || (this._lvCv = []);
      this._glUse = null; this._glPart = g.part;
      try {
        for (let i = 0; i < n; i++) {
          const Q = L.slice(Math.floor(L.length * i / n), Math.floor(L.length * (i + 1) / n)), X = [], Y = []; for (const e of Q) { const b = this.bb(e); for (const x of [b.minx, b.maxx]) for (const y of [b.miny, b.maxy]) { X.push(m.a * x + m.c * y + m.e); Y.push(m.b * x + m.d * y + m.f); } }
          const x = Math.max(0, Math.floor(Math.min(...X)) - mg), y = Math.max(0, Math.floor(Math.min(...Y)) - mg), w = Math.min(W, Math.ceil(Math.max(...X)) + mg) - x, h = Math.min(H, Math.ceil(Math.max(...Y)) + mg) - y; if (!(w > 0 && h > 0)) continue;
          const cv = P[i] || (P[i] = document.createElement('canvas')); cv.width = w; cv.height = h; const c = cv.getContext('2d'); c.setTransform(m.a, m.b, m.c, m.d, m.e - x, m.f - y); this.ctx = c; this.drawList(Q, vb);
          const z = g.zOf.get(Q[Q.length - 1]) || [0, 1]; out.push({ cv, x, y, w, h, z: z[0] + z[1] - 1 });
        }
      } finally { this.ctx = c0; this._glUse = u0; this._glPart = null; }
      return out;
    }
    /** SPLFRAME = 1: khung gốc của đa tuyến làm cong, đa giác điều khiển của spline (chỉ trên màn hình, kể cả trong khối) */
    drawFrames(list, vb) {
      const d = this.doc, CV = CAD.Curves; if (list.length >= CAD.Spatial.MIN && (list === d.model || list === d.entities)) list = CAD.Spatial.query(d, list, vb);
      const one = (e, dp) => {
        if (e.type === 'insert') { if (dp < 16) for (const x of CAD.Blocks.expand(e, d)) one(x, dp + 1); return; }
        if (e.type !== 'spline' && !e.crv) return; if (!d.isVisible(e)) return; const f = e.crv ? CV.frameOf(e) : null, P = e.type === 'spline' ? e.ctrl : f && f.pts; if (!P) return;
        this.drawEntity({ type: 'pline', pts: P.map((p) => ({ x: p.x, y: p.y, b: 0 })), closed: !!(f && e.closed), layer: e.layer }, d.paintOf(e), 'CONTINUOUS', 0);
      };
      for (const e of list) one(e, 0);
    }
    /** Ảnh gắn ngoài: cắt theo đường bao, sáng / tương phản / mờ; thiếu tệp thì hiện khung và tên tệp */
    drawImg(e, st, sel) {
      const c = this.ctx, I = CAD.Image, r = I.get(e, this.doc), P = I.polys(e); const path = (L) => { c.beginPath(); for (const p of L) { p.forEach((q, i) => (i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y))); c.closePath(); } };
      const ok = r.st === 'ok' && (e.fl == null || e.fl & 1);
      if (ok && !sel && e.pg != null) { // PDF gắn ngoài: ghép các mảnh đã vẽ sẵn, mảnh nét che mảnh thô
        const bg = this.doc.curLayout() ? '#ffffff' : this.bg, L = I.tiles(e, r, c, bg); c.save(); path(P); c.clip('evenodd'); c.globalAlpha *= (1 - Math.min(100, e.fd || 0) / 100) * (1 - this.doc.trOf(e) / 100); const f = I.pdfFilter(e, bg); if (f) c.filter = f;
        L.forEach((t, i) => { c.save(); const h = L[i + 1]; if (h) { const R = (q) => [[q.x0, q.y0], [q.x1, q.y0], [q.x1, q.y1], [q.x0, q.y1]].map(([x, y]) => I.at(e, x, y)); path([R(t), R(h)]); c.clip('evenodd'); } const k = (t.x1 - t.x0) / t.img.width, o = I.at(e, t.x0, t.y1); c.transform(e.u.x * k, e.u.y * k, -e.v.x * k, -e.v.y * k, o.x, o.y); c.imageSmoothingQuality = 'high'; c.drawImage(t.img, 0, 0); c.restore(); }); c.restore();
      } else if (ok && !sel) {
        c.save(); path(P); if (I.solidBg(e, r) && !this.doc.trOf(e)) { c.fillStyle = this.doc.curLayout() ? '#ffffff' : this.bg; c.fill('evenodd'); } c.clip('evenodd'); if (e.fd > 0 && !r.bi) c.globalAlpha *= 1 - Math.min(100, e.fd) / 100; c.globalAlpha *= 1 - this.doc.trOf(e) / 100; const f = r.bi ? '' : I.filterOf(e); if (f) c.filter = f;
        c.transform(e.u.x, e.u.y, -e.v.x, -e.v.y, e.p.x + e.v.x * e.px.y, e.p.y + e.v.y * e.px.y); c.drawImage(I.pic(r, st.color), 0, 0, e.px.x, e.px.y); c.restore();
      }
      if (sel || !ok || I.frameOf(this.doc) !== 0) { path([I.outline(e)]); c.stroke(); }
      if (!ok && !sel && r.st !== 'wait' && !(e.pg != null && r.st === 'ok')) { const D = I.dims(e), s = I.nameOf(e.path), h = Math.min(D.h * 0.2, D.w / Math.max(4, s.length * 0.9)); if (h > 0) this.drawText({ type: 'text', p: I.at(e, e.px.x / 2, e.px.y / 2), h, rot: D.rot, text: s, ha: 1, va: 2 }, st.color); }
    }
    /** Đối tượng OLE trong suốt: vẽ đục cả nhóm ra lớp riêng rồi pha một lần (nền và chữ của OLE không lộ qua nhau). b: khung bao */
    drawGroup(e, b) {
      const c = this.ctx, d = this.doc, m = c.getTransform(), X = [], Y = [], k = 1 - d.trOf(e) / 100; for (const x of [b.minx, b.maxx]) for (const y of [b.miny, b.maxy]) { X.push(m.a * x + m.c * y + m.e); Y.push(m.b * x + m.d * y + m.f); }
      const x0 = Math.max(0, Math.floor(Math.min(...X)) - 3), y0 = Math.max(0, Math.floor(Math.min(...Y)) - 3), w = Math.min(c.canvas.width, Math.ceil(Math.max(...X)) + 3) - x0, h = Math.min(c.canvas.height, Math.ceil(Math.max(...Y)) + 3) - y0; if (!(w > 0 && h > 0)) return;
      const cv = this._grpCv || (this._grpCv = document.createElement('canvas')); cv.width = w; cv.height = h; const g = cv.getContext('2d'); g.setTransform(m.a, m.b, m.c, m.d, m.e - x0, m.f - y0);
      const t0 = d._noTr; this.ctx = g; d._noTr = true; try { this.drawEntity(e, d.paintOf(e), d.ltOf(e), d.lwOf(e)); } finally { this.ctx = c; d._noTr = t0; }
      c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha *= k; c.drawImage(cv, x0, y0); c.restore();
    }
    /** Cung tròn trong toạ độ màn hình (trục y lật nên góc đổi dấu, chiều quay đảo) */
    devArc(p, cc, r, a1, a2, ccw, k, tx, ty) {
      const X = k * cc.x + tx, Y = ty - k * cc.y;
      p.moveTo(X + r * k * Math.cos(a1), Y - r * k * Math.sin(a1));
      p.arc(X, Y, r * k, -a1, -a2, !ccw);
    }
    /** Hình của đoạn/tròn/cung/đa tuyến theo toạ độ màn hình: X = k·x + tx, Y = ty − k·y */
    /** Nét đứt như AutoCAD (PLINEGEN tắt): mỗi đoạn thẳng / cạnh đa tuyến bắt đầu lại chu kỳ mẫu (đường con mới),
     *  đoạn ngắn hơn một chu kỳ (tot, đơn vị bản vẽ) vẽ liền vào solid */
    devPathLT(p, solid, tot, e, k, tx, ty) {
      if (e.inf && !(e = CAD.Xline.seg(e, this.viewBox(), tot))) return;
      if (e.type === 'line') { const q = Math.hypot(e.p2.x - e.p1.x, e.p2.y - e.p1.y) < tot ? solid : p; q.moveTo(k * e.p1.x + tx, ty - k * e.p1.y); q.lineTo(k * e.p2.x + tx, ty - k * e.p2.y); return; }
      const segs = this.cached(e, 'segs', () => E.plineSegs(e));
      if (!segs.length) { this.devPath(p, e, k, tx, ty); return; }
      for (const q of segs) {
        if (q.k === 'L') { const P = Math.hypot(q.b.x - q.a.x, q.b.y - q.a.y) < tot ? solid : p; P.moveTo(k * q.a.x + tx, ty - k * q.a.y); P.lineTo(k * q.b.x + tx, ty - k * q.b.y); continue; }
        const sw = G.sweep(q.a1, q.a2); const P = q.r * Math.abs(sw) < tot ? solid : p;
        const X = k * q.c.x + tx, Y = ty - k * q.c.y; P.moveTo(k * q.p.x + tx, ty - k * q.p.y);
        if (q.b > 0) P.arc(X, Y, q.r * k, -q.a1, -(q.a1 + sw), true); else P.arc(X, Y, q.r * k, -q.a2, -(q.a2 - sw), false);
      }
    }
    devPath(p, e, k, tx, ty) {
      if (e.inf && !(e = CAD.Xline.seg(e, this.viewBox()))) return;
      if (e.type === 'region') { for (const q of this.cached(e, 'rpl', () => E.regionPls(e))) this.devPath(p, q, k, tx, ty); return; }
      switch (e.type) {
        case 'ellipse': case 'spline': {
          const pts = this.cached(e, 'cpts', () => CAD.Curves.curvePts(e));
          p.moveTo(k * pts[0].x + tx, ty - k * pts[0].y); for (let i = 1; i < pts.length; i++) p.lineTo(k * pts[i].x + tx, ty - k * pts[i].y);
          break;
        }
        case 'line': p.moveTo(k * e.p1.x + tx, ty - k * e.p1.y); p.lineTo(k * e.p2.x + tx, ty - k * e.p2.y); break;
        case 'circle': p.moveTo(k * (e.c.x + e.r) + tx, ty - k * e.c.y); p.arc(k * e.c.x + tx, ty - k * e.c.y, e.r * k, 0, Math.PI * 2); break;
        case 'arc': this.devArc(p, e.c, e.r, e.a1, e.a1 + G.sweep(e.a1, e.a2), false, k, tx, ty); break;
        case 'pline': {
          const segs = this.cached(e, 'segs', () => E.plineSegs(e));
          if (!segs.length && e.pts.length) { const X = k * e.pts[0].x + tx, Y = ty - k * e.pts[0].y; p.moveTo(X, Y); p.lineTo(X, Y); break; }
          const end = (q) => (q.k === 'L' ? q.b : q.q), start = (q) => (q.k === 'L' ? q.a : q.p);
          segs.forEach((q, i) => {
            const a = start(q); const join = i > 0 && G.eq(end(segs[i - 1]), a, 1e-9);
            if (!join) p.moveTo(k * a.x + tx, ty - k * a.y);
            if (q.k === 'L') p.lineTo(k * q.b.x + tx, ty - k * q.b.y);
            else {
              const X = k * q.c.x + tx, Y = ty - k * q.c.y, sw = G.sweep(q.a1, q.a2);
              if (q.b > 0) p.arc(X, Y, q.r * k, -q.a1, -(q.a1 + sw), true);
              else p.arc(X, Y, q.r * k, -q.a2, -(q.a2 - sw), false);
            }
          });
          if (e.closed && segs.length > 1) { const a = start(segs[0]); if (G.eq(a, end(segs[segs.length - 1]), 1e-9)) p.lineTo(k * a.x + tx, ty - k * a.y); } // thay closePath (chậm)
          break;
        }
      }
    }
    /** Kiểu nét của 1 đối tượng (màu, bề dày thế giới, mẫu nét) */
    strokeStyle(e, color, lt, lw, dashPx, extraPx = 0) {
      const px = 1 / this.scale;
      if ((this.paperMode || this.lightBg) && typeof color === 'string' && /^#f{6}([0-9a-f]{2})?$/i.test(color)) color = '#000000' + color.slice(7);
      const wpx = this.showLwt && lw > 0 ? Math.max(1, Math.round(lw * 3.78)) : 1;
      let dash = [];
      if (dashPx) dash = dashPx.map((v) => v * px);
      else {
        const L = CAD.LINETYPES[lt]; const k = L && L.mm && this.doc._ps ? this.doc._ps.u * (this._ltk || 1) : (this.doc.ltscale || 1) * (e.lts || 1) * (this._ltk || 1);
        if (L && L.pat.length && (L.pat.reduce((s, v) => s + Math.abs(v), 0) * k * this.scale > 6)) dash = L.pat.map((v) => Math.max(Math.abs(v) * k, 0.5 * px));
      }
      return { color, width: (wpx + extraPx) * px, dash };
    }
    /** Thêm hình của đoạn/tròn/cung/đa tuyến vào đường vẽ p (ctx hoặc Path2D) */
    pathEntity(p, e) {
      if (e.inf && !(e = CAD.Xline.seg(e, this.viewBox(), this.ctx.getLineDash().reduce((a, v) => a + v, 0)))) return;
      if (e.type === 'region') { for (const q of this.cached(e, 'rpl', () => E.regionPls(e))) this.pathEntity(p, q); return; }
      switch (e.type) {
        case 'ellipse': case 'spline': {
          const pts = this.cached(e, 'cpts', () => CAD.Curves.curvePts(e));
          p.moveTo(pts[0].x, pts[0].y); for (let i = 1; i < pts.length; i++) p.lineTo(pts[i].x, pts[i].y);
          break;
        }
        case 'line': p.moveTo(e.p1.x, e.p1.y); p.lineTo(e.p2.x, e.p2.y); break;
        case 'circle': p.moveTo(e.c.x + e.r, e.c.y); p.arc(e.c.x, e.c.y, e.r, 0, Math.PI * 2); break;
        case 'arc': p.moveTo(e.c.x + e.r * Math.cos(e.a1), e.c.y + e.r * Math.sin(e.a1)); p.arc(e.c.x, e.c.y, e.r, e.a1, e.a1 + G.sweep(e.a1, e.a2), false); break;
        case 'pline': {
          const segs = this.cached(e, 'segs', () => E.plineSegs(e));
          if (!segs.length && e.pts.length) { p.moveTo(e.pts[0].x, e.pts[0].y); p.lineTo(e.pts[0].x, e.pts[0].y); }
          segs.forEach((s, i) => {
            if (s.k === 'L') { if (i === 0 || !G.eq(segs[i - 1].k === 'L' ? segs[i - 1].b : segs[i - 1].q, s.a, 1e-9)) p.moveTo(s.a.x, s.a.y); p.lineTo(s.b.x, s.b.y); }
            else {
              if (i === 0 || !G.eq(segs[i - 1].k === 'L' ? segs[i - 1].b : segs[i - 1].q, s.p, 1e-9)) p.moveTo(s.p.x, s.p.y);
              if (s.b > 0) p.arc(s.c.x, s.c.y, s.r, s.a1, s.a1 + G.sweep(s.a1, s.a2), false);
              else p.arc(s.c.x, s.c.y, s.r, s.a2, s.a2 - G.sweep(s.a1, s.a2), true);
            }
          });
          if (e.closed && segs.length > 1 && G.eq(segs[0].k === 'L' ? segs[0].a : segs[0].p, segs[segs.length - 1].k === 'L' ? segs[segs.length - 1].b : segs[segs.length - 1].q, 1e-9)) p.closePath();
          break;
        }
      }
    }
    viewBox() {
      if (this._vb) return this._vb; if (!this.rot) { const a = this.toWorld(0, this.h), b = this.toWorld(this.w, 0); return { minx: a.x, miny: a.y, maxx: b.x, maxy: b.y }; }
      const q = [this.toWorld(0, 0), this.toWorld(this.w, 0), this.toWorld(this.w, this.h), this.toWorld(0, this.h)]; // màn hình xoay: khung bao 4 góc
      return { minx: Math.min(...q.map((p) => p.x)), miny: Math.min(...q.map((p) => p.y)), maxx: Math.max(...q.map((p) => p.x)), maxy: Math.max(...q.map((p) => p.y)) };
    }

    drawGrid() {
      const c = this.ctx; const vb = this.viewBox();
      let sp = this.gridSpacing;
      while (sp * this.scale < 8) sp *= 10;
      while (sp * this.scale > 120) sp /= 10;
      const major = sp * 10;
      const line = (x1, y1, x2, y2) => { c.moveTo(Math.round(x1) + 0.5, Math.round(y1) + 0.5); c.lineTo(Math.round(x2) + 0.5, Math.round(y2) + 0.5); };
      for (const [step, color] of this.bg === '#1e232b' ? [[sp, '#262c35'], [major, '#2f3742']] : [[sp, this.lightBg ? 'rgba(0,0,0,0.07)' : 'rgba(255,255,255,0.06)'], [major, this.lightBg ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.1)']]) {
        c.beginPath(); c.strokeStyle = color; c.lineWidth = 1; const u = CAD.UCS.cur(this.doc);
        if (!u.w || this.rot) { // lưới theo trục của UCS, màn hình xoay
          const Q = [[vb.minx, vb.miny], [vb.maxx, vb.miny], [vb.maxx, vb.maxy], [vb.minx, vb.maxy]].map(([x, y]) => CAD.UCS.toL(u, { x, y })), ax = Math.min(...Q.map((p) => p.x)), bx = Math.max(...Q.map((p) => p.x)), ay = Math.min(...Q.map((p) => p.y)), by = Math.max(...Q.map((p) => p.y)), seg = (p, q) => { const a = this.toScreen(CAD.UCS.toW(u, p)), b = this.toScreen(CAD.UCS.toW(u, q)); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); };
          if ((bx - ax) / step < 800) for (let i = Math.floor(ax / step); i * step <= bx; i++) seg({ x: i * step, y: ay }, { x: i * step, y: by }); if ((by - ay) / step < 800) for (let i = Math.floor(ay / step); i * step <= by; i++) seg({ x: ax, y: i * step }, { x: bx, y: i * step }); c.stroke(); continue;
        }
        const x0 = Math.floor(vb.minx / step) * step, y0 = Math.floor(vb.miny / step) * step;
        if ((vb.maxx - vb.minx) / step < 400) for (let x = x0; x <= vb.maxx; x += step) { const s = this.toScreen({ x, y: 0 }); line(s.x, 0, s.x, this.h); }
        if ((vb.maxy - vb.miny) / step < 400) for (let y = y0; y <= vb.maxy; y += step) { const s = this.toScreen({ x: 0, y }); line(0, s.y, this.w, s.y); }
        c.stroke();
      }
      this.gridShown = sp;
    }
    drawAxes() {
      const c = this.ctx; const u = CAD.UCS.cur(this.doc), o = this.toScreen(u.o);
      c.lineWidth = 1;
      if (!u.w || this.rot) { const a = u.a + (this.rot || 0), ux = Math.cos(a), uy = -Math.sin(a), R = this.w + this.h + Math.abs(o.x - this.w / 2) + Math.abs(o.y - this.h / 2); for (const [dx, dy, col] of [[ux, uy, 'rgba(200,70,70,0.45)'], [uy, -ux, 'rgba(70,180,90,0.45)']]) { c.strokeStyle = col; c.beginPath(); c.moveTo(o.x - R * dx, o.y - R * dy); c.lineTo(o.x + R * dx, o.y + R * dy); c.stroke(); } return; }
      c.strokeStyle = 'rgba(200,70,70,0.45)'; c.beginPath(); c.moveTo(0, Math.round(o.y) + 0.5); c.lineTo(this.w, Math.round(o.y) + 0.5); c.stroke();
      c.strokeStyle = 'rgba(70,180,90,0.45)'; c.beginPath(); c.moveTo(Math.round(o.x) + 0.5, 0); c.lineTo(Math.round(o.x) + 0.5, this.h); c.stroke();
    }
    drawUCS() {
      const c = this.ctx, u = CAD.UCS.cur(this.doc), a = u.a + (this.rot || 0), ux = Math.cos(a), uy = -Math.sin(a), ink = this.ink === '#e6edf3' ? '#c9d1d9' : this.ink; let x = 18, y = this.h - 18;
      if (Math.abs(ux - 1) > 1e-9) { const X = [0, 52 * ux, 52 * uy], Y = [0, 52 * uy, -52 * ux]; x = 18 - Math.min(...X); y = this.h - 18 - Math.max(...Y); } // xoay: lùi vào để cả biểu tượng nằm trong màn hình
      if (!u.w) { const o = this.toScreen(u.o); if (o.x > 4 && o.y > 4 && o.x < this.w - 4 && o.y < this.h - 4) { x = Math.round(o.x); y = Math.round(o.y); } } // như AutoCAD: biểu tượng đặt ở gốc khi gốc nằm trong màn hình
      c.lineWidth = 2; c.setLineDash([]);
      c.strokeStyle = '#d65b5b'; c.beginPath(); c.moveTo(x, y); c.lineTo(x + 40 * ux, y + 40 * uy); c.stroke();
      c.strokeStyle = '#5bc46b'; c.beginPath(); c.moveTo(x, y); c.lineTo(x + 40 * uy, y - 40 * ux); c.stroke();
      c.fillStyle = ink; c.font = '11px ' + FONT; c.fillText('X', x + 47 * ux - 3, y + 47 * uy + 4); c.fillText('Y', x + 49 * uy - 3, y - 49 * ux + 3);
    }

    /** Vẽ 1 entity trong không gian thế giới */
    drawEntity(e, color, lt, lw, dashPx, extraPx = 0) {
      if (CAD.Leader.split(e)) { const P = this.cached(e, 'ldr', () => CAD.Leader.parts(e, this.doc)); if (P) { const own = color === this.doc.paintOf(e); for (const x of P) this.drawEntity(x, own ? this.doc.paintOf(x) : color, lt, lw, dashPx, extraPx); return; } }
      if (e.clipP) { // chữ, mặt cắt, kích thước… trong khối, vắt qua đường cắt XCLIP
        const q = Object.assign({}, e); delete q.clipP; const c0 = this.ctx; c0.save();
        try { CAD.XClip.toCanvas(c0, e.clipP, (p) => [p.x, p.y]); this.drawEntity(this.cached(e, 'unclip', () => q), color, lt, lw, dashPx, extraPx); } finally { c0.restore(); } return;
      }
      const c = this.ctx; const px = 1 / this.scale, color0 = color;
      const st = this.strokeStyle(e, color, lt, lw, dashPx, extraPx); color = st.color;
      c.strokeStyle = color; c.fillStyle = color; c.lineWidth = st.width; c.setLineDash(st.dash);
      c.lineCap = 'round'; c.lineJoin = 'round';
      switch (e.type) {
        case 'image': this.drawImg(e, st, !!dashPx); break;
        case 'line': case 'circle': case 'arc': case 'ellipse': case 'spline': c.beginPath(); this.pathEntity(c, e); c.stroke(); break;
        case 'region': for (const q of this.cached(e, 'rpl', () => E.regionPls(e))) this.drawEntity(q, color, lt, lw, dashPx, extraPx); break;
        case 'pline': {
          if (this.cached(e, 'wd', () => E.PW.has(e))) {
            c.lineWidth = (1 + extraPx) * px; c.beginPath();
            if (dashPx || this.doc.fillmode === 0) { if (!dashPx) c.setLineDash([]); for (const [p, q] of this.cached(e, 'wout', () => E.PW.outline(e))) { c.moveTo(p.x, p.y); c.lineTo(q.x, q.y); } c.stroke(); if (!dashPx) break; } else {
              for (const P of this.widePolys(e, st.dash)) { c.moveTo(P[0].x, P[0].y); for (let i = 1; i < P.length; i++) c.lineTo(P[i].x, P[i].y); c.closePath(); } c.fill(); }
          }
          c.beginPath(); const segs = this.cached(e, 'segs', () => E.plineSegs(e));
          if (!segs.length && e.pts.length) { c.moveTo(e.pts[0].x, e.pts[0].y); c.lineTo(e.pts[0].x, e.pts[0].y); }
          segs.forEach((s, i) => {
            if (s.k === 'L') { if (i === 0 || !G.eq(segs[i - 1].k === 'L' ? segs[i - 1].b : segs[i - 1].q, s.a, 1e-9)) c.moveTo(s.a.x, s.a.y); c.lineTo(s.b.x, s.b.y); }
            else {
              if (i === 0 || !G.eq(segs[i - 1].k === 'L' ? segs[i - 1].b : segs[i - 1].q, s.p, 1e-9)) c.moveTo(s.p.x, s.p.y);
              if (s.b > 0) c.arc(s.c.x, s.c.y, s.r, s.a1, s.a1 + G.sweep(s.a1, s.a2), false);
              else c.arc(s.c.x, s.c.y, s.r, s.a2, s.a2 - G.sweep(s.a1, s.a2), true);
            }
          });
          if (e.closed && segs.length > 1 && G.eq(segs[0].k === 'L' ? segs[0].a : segs[0].p, segs[segs.length - 1].k === 'L' ? segs[segs.length - 1].b : segs[segs.length - 1].q, 1e-9)) c.closePath();
          c.stroke(); break;
        }
        case 'point': {
          const s = 3 * px; c.setLineDash([]); c.beginPath();
          c.moveTo(e.p.x - s, e.p.y); c.lineTo(e.p.x + s, e.p.y); c.moveTo(e.p.x, e.p.y - s); c.lineTo(e.p.x, e.p.y + s); c.stroke(); break;
        }
        case 'solid': {
          const p = E.solidPts(e); c.beginPath(); c.moveTo(p[0].x, p[0].y); for (let i = 1; i < p.length; i++) c.lineTo(p[i].x, p[i].y); c.closePath();
          if (dashPx || this.doc.fillmode === 0) c.stroke(); else c.fill(); break;
        }
        case 'text': if (!dashPx) this.drawMask(e, color0); this.drawText(e, color, color0); break;
        case 'attdef': this.drawText(E.attdefText(e), color); break;
        case 'vport': { c.beginPath(); CAD.Layout.vportPath(c, e); c.stroke(); break; }
        case 'tblock': {
          const g = CAD.Layout.tblockGeom(e, this.doc); c.setLineDash(dashPx ? dashPx.map((v) => v * px) : []); c.lineCap = 'butt';
          for (const th of [false, true]) {
            if (!dashPx) c.lineWidth = Math.max(th ? 0.5 : 0.18, px) + extraPx * px;
            c.beginPath(); for (const l of g.lines) if (!!l.thick === th) { c.moveTo(l[0].x, l[0].y); c.lineTo(l[1].x, l[1].y); } c.stroke();
          }
          for (const t of g.texts) this.drawText({ p: t.p, rot: t.rot, text: t.s, h: t.h, ha: t.ha, va: t.va, wf: t.wf, style: t.style }, color);
          break;
        }
        case 'hatch':
          if (e.wipe && !dashPx) { // vùng che: tô màu nền (giấy trắng), khung theo WIPEOUTFRAME
            c.save(); c.beginPath(); for (const L of e.loops) { L.forEach((q, i) => (i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y))); c.closePath(); }
            c.fillStyle = this.doc.curLayout() ? '#ffffff' : this.bg; c.fill(); if (this.doc.wipeFrame !== 0) c.stroke(); c.restore(); break;
          }
          CAD.Hatch.draw(c, e, this, color, dashPx, !dashPx && CAD.Hatch.hasBg(e) && color0 === this.doc.paintOf(e) && !(this.doc.edit && this.doc.isDimmed(e)) ? this.strokeStyle(e, this.doc.paintOf(CAD.Hatch.bgEnt(e)), 'CONTINUOUS', 0).color : null); break; // vẽ bằng màu khác (rê chuột, làm mờ): không tô nền
        case 'insert': {
          const d = this.doc;
          for (const x of this.cached(e, 'blk', () => CAD.Blocks.expand(e, d))) {
            if (!d.isVisible(x)) continue;
            if (dashPx || e._c || (d.edit && d.isDimmed(e))) this.drawEntity(x, color, 'CONTINUOUS', 0, dashPx, extraPx);
            else this.drawEntity(x, d.paintOf(x), d.ltOf(x), d.lwOf(x));
          }
          break;
        }
        case 'dim': case 'fcf': {
          const g0 = this.cached(e, 'geom', () => (e.type === 'fcf' ? CAD.Tol.fcfGeom(e) : E.dimGeom(e, E.dimSt(this.doc, e))));
          c.setLineDash(dashPx ? dashPx.map((v) => v * px) : []);
          for (const g of E.dimGroups(e, g0, this.doc, color0)) {
          const color = g.color === color0 ? st.color : this.strokeStyle(e, g.color, lt, lw, dashPx, extraPx).color; c.strokeStyle = c.fillStyle = color;
          c.beginPath(); for (const l of g.lines) { c.moveTo(l[0].x, l[0].y); c.lineTo(l[1].x, l[1].y); } c.stroke();
          for (const a of g.arcs) { c.beginPath(); c.arc(a.c.x, a.c.y, a.r, a.a1, a.a1 + G.sweep(a.a1, a.a2)); c.stroke(); }
          for (const a of g.arrows) {
            c.beginPath();
            if (a.dot) c.arc(a.c.x, a.c.y, a.r, 0, Math.PI * 2);
            else { c.moveTo(a.pts[0].x, a.pts[0].y); c.lineTo(a.pts[1].x, a.pts[1].y); c.lineTo(a.pts[2].x, a.pts[2].y); c.closePath(); }
            if (this.doc.fillmode === 0) c.stroke(); else c.fill();
          }
          if (g.fill) { const F = g.fill, k = E.dimFillCol(F), own = color0 === this.doc.paintOf(e); c.fillStyle = k == null ? (this.doc.curLayout() ? '#ffffff' : this.bg) : this.strokeStyle(e, k === 'BYBLOCK' || !own ? color0 : this.doc.paintOf({ type: 'dim', layer: e.layer, color: k, tr: e.tr, id: e.id }), 'CONTINUOUS', 0).color; c.beginPath(); F.pts.forEach((q, i) => (i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y))); c.closePath(); c.fill(); c.fillStyle = color; } // nền chữ (DIMTFILL)
          for (const t of g.texts) this.drawText({ p: t.p, rot: t.rot, text: t.s, h: t.h, ha: t.ha, va: t.va, wf: t.wf, style: t.style }, color);
          }
          break;
        }
      }
    }
    /** Nền che của MTEXT (dưới chữ) */
    drawMask(e, color0) {
      const M = CAD.MText && CAD.MText.masked(e) ? CAD.MText.mask(e, this.doc) : null; if (!M) return; const c = this.ctx; c.save(); if (M.al < 1) c.globalAlpha *= M.al;
      c.fillStyle = M.col == null ? (this.doc.curLayout() ? '#ffffff' : this.bg) : this.strokeStyle(e, CAD.MText.paint(e, M.col, color0, this.doc), 'CONTINUOUS', 0).color;
      c.beginPath(); for (const L of M.polys) { L.forEach((q, i) => (i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y))); c.closePath(); } c.fill(); c.restore();
    }
    drawText(e, color, color0 = color) {
      const c = this.ctx; const hpx = e.h * this.scale;
      if (hpx < 1.5) { // quá nhỏ: vẽ hộp xám
        const cr = E.textCorners(e); c.save(); c.globalAlpha = 0.35; c.beginPath(); c.moveTo(cr[0].x, cr[0].y); cr.forEach((q) => c.lineTo(q.x, q.y)); c.closePath(); c.fill(); c.restore(); return;
      }
      const R = (e.mt || e.sk) && CAD.MText ? CAD.MText.parts(e, this.doc) : null;
      if (R) { // MTEXT có định dạng riêng từng đoạn; đang tô sáng thì mọi đoạn cùng màu
        const own = color0 === this.doc.paintOf(e), pc = (q) => (own && q.col != null ? this.strokeStyle(e, CAD.MText.paint(e, q.col, color0, this.doc), 'CONTINUOUS', 0).color : color); for (const q of R.texts) this.drawText(q, pc(q));
        if (R.lines.length) { const m = c.getTransform(); c.save(); c.setLineDash([]); c.lineWidth = Math.max(c.lineWidth || 0, 1 / (Math.hypot(m.a, m.b) || 1)); for (const l of R.lines) { c.strokeStyle = pc(l); c.beginPath(); c.moveTo(l.a.x, l.a.y); c.lineTo(l.b.x, l.b.y); c.stroke(); } c.restore(); } return;
      }
      const S = CAD.SHX && CAD.SHX.strokes(e, this.doc);
      if (S) { // phông nét SHX: vẽ bằng đường mảnh
        const m = c.getTransform(); c.save(); c.strokeStyle = color; c.lineWidth = Math.max(c.lineWidth || 0, 1 / (Math.hypot(m.a, m.b) || 1)); c.lineCap = 'round'; c.lineJoin = 'round'; c.setLineDash([]); c.beginPath();
        for (const P of S) { c.moveTo(P[0], P[1]); for (let i = 2; i < P.length; i += 2) c.lineTo(P[i], P[i + 1]); }
        c.stroke(); c.restore(); return;
      }
      const L = E.textLayout(e); const ob = CAD.SHX ? CAD.SHX.obliqueOf(e, this.doc) : 0;
      c.save();
      c.translate(e.p.x, e.p.y); c.rotate(e.rot || 0); c.scale(1, -1);
      c.fillStyle = color; c.textBaseline = 'alphabetic';
      const FA = CAD.Fonts.of(e, this.doc); c.font = FA ? FA.css(e.h * FA.k) : `${e.h * FONT_K}px ${FONT}`;
      for (const l of L.lines) {
        // nghiêng quanh đường chân chữ của từng dòng: x' = x + y·tan (trục y đã lật)
        if ((e.wf && e.wf !== 1) || ob) { c.save(); c.translate(l.x, -l.y); if (ob) c.transform(1, 0, -Math.tan(ob * Math.PI / 180), 1, 0, 0); if (e.wf && e.wf !== 1) c.scale(e.wf, 1); c.fillText(l.s, 0, 0); c.restore(); }
        else c.fillText(l.s, l.x, -l.y);
      }
      c.restore();
    }
    drawGrips() {
      if (this.selection.size === 0 || this.selection.size > 400 || !this.ui0.grips) return;
      const c = this.ctx;
      for (const id of this.selection) {
        const e = this.doc.get(id); if (!e || !this.doc.isEditable(e)) continue;
        const info = e.type === 'insert' && E.gripInfo ? E.gripInfo(e, this.doc) : null;
        E.grips(e, this.doc).forEach((g, i) => {
          const s = this.toScreen(g); const hot = this.hoverGrip && this.hoverGrip.id === id && this.hoverGrip.i === i;
          const k = info && info[i] ? info[i] : null;
          if (k && k.k !== 'ins' && k.k !== 'att') { this.drawDynGrip(c, s, k, hot); return; }
          const gz = this.ui0.grip; c.fillStyle = hot ? this.ui0.gripHot : this.ui0.gripCol; c.strokeStyle = '#e6edf3'; c.lineWidth = 1;
          c.fillRect(s.x - gz, s.y - gz, 2 * gz, 2 * gz); c.strokeRect(s.x - gz - 0.5, s.y - gz - 0.5, 2 * gz + 1, 2 * gz + 1);
        });
      }
    }
    /** Grip động: kéo giãn ▶ (theo hướng tham số), xoay ●, lật ⇄, trạng thái hiển thị ▼ — màu lam ngọc như AutoCAD */
    drawDynGrip(c, s, g, hot) {
      c.save(); c.fillStyle = hot ? '#ff4d4d' : '#19c3c3'; c.strokeStyle = '#0b2b2b'; c.lineWidth = 1; c.beginPath();
      const dir = (v) => { const L = Math.hypot(v.x, v.y) || 1; return { x: v.x / L, y: -v.y / L }; }; // y màn hình hướng xuống
      if (g.k === 'str' || ((g.k === 'ag' || g.k === 'cp') && g.dir)) { const u = dir(g.dir || { x: 1, y: 0 }); const n = { x: -u.y, y: u.x }; c.moveTo(s.x + u.x * 7, s.y + u.y * 7); c.lineTo(s.x - u.x * 5 + n.x * 5, s.y - u.y * 5 + n.y * 5); c.lineTo(s.x - u.x * 5 - n.x * 5, s.y - u.y * 5 - n.y * 5); c.closePath(); }
      else if (g.k === 'al') { const u = dir(g.dir || { x: 1, y: 0 }), n = { x: -u.y, y: u.x }; [[-6, 0], [6, 0], [6, -5], [0, -11], [-6, -5]].forEach(([a, b], i) => { const x = s.x + u.x * a + n.x * b, y = s.y + u.y * a + n.y * b; if (i) c.lineTo(x, y); else c.moveTo(x, y); }); c.closePath(); } // ngũ giác: đáy dọc theo hướng căn, như AutoCAD
      else if (g.k === 'rot') c.arc(s.x, s.y, 5, 0, Math.PI * 2);
      else if (g.k === 'xy' || g.k === 'pol' || g.k === 'ag') c.rect(s.x - 4.5, s.y - 4.5, 9, 9);
      else if (g.k === 'vis' || g.k === 'look' || g.k === 'cpt') { c.moveTo(s.x - 6, s.y - 3); c.lineTo(s.x + 6, s.y - 3); c.lineTo(s.x, s.y + 5); c.closePath(); }
      else if (g.k === 'flip' || g.k === 'agf') { const u = dir(g.dir || { x: 1, y: 0 }); const n = { x: -u.y, y: u.x }; const P = (a, b) => [s.x + u.x * a + n.x * b, s.y + u.y * a + n.y * b];
        [[8, 0], [3, 5], [3, 2], [-3, 2], [-3, 5], [-8, 0], [-3, -5], [-3, -2], [3, -2], [3, -5]].forEach(([a, b], i) => { const q = P(a, b); if (i) c.lineTo(q[0], q[1]); else c.moveTo(q[0], q[1]); }); c.closePath(); }
      c.fill(); c.stroke(); c.restore();
    }
    drawSnapMark(m) {
      const c = this.ctx; const s = this.toScreen(m.pt); const r = this.ui0.snap;
      c.strokeStyle = this.ui0.snapCol; c.lineWidth = 2; c.setLineDash([]); c.beginPath();
      if (this.ui0.mark) switch (m.type) {
        case 'end': c.rect(s.x - r, s.y - r, 2 * r, 2 * r); break;
        case 'mid': c.moveTo(s.x, s.y - r); c.lineTo(s.x + r, s.y + r * 0.8); c.lineTo(s.x - r, s.y + r * 0.8); c.closePath(); break;
        case 'cen': c.arc(s.x, s.y, r, 0, Math.PI * 2); break;
        case 'gce': for (let k = 0; k < 24; k++) { const t = k * Math.PI / 12, q = k % 4 < 3 ? r : r * 0.55; if (k) c.lineTo(s.x + q * Math.cos(t), s.y + q * Math.sin(t)); else c.moveTo(s.x + q, s.y); } c.closePath(); break; // hoa thị như AutoCAD
        case 'qua': c.moveTo(s.x, s.y - r); c.lineTo(s.x + r, s.y); c.lineTo(s.x, s.y + r); c.lineTo(s.x - r, s.y); c.closePath(); break;
        case 'int': c.moveTo(s.x - r, s.y - r); c.lineTo(s.x + r, s.y + r); c.moveTo(s.x + r, s.y - r); c.lineTo(s.x - r, s.y + r); break;
        case 'per': c.moveTo(s.x - r, s.y - r); c.lineTo(s.x - r, s.y + r); c.lineTo(s.x + r, s.y + r); c.moveTo(s.x - r, s.y); c.lineTo(s.x, s.y); c.lineTo(s.x, s.y + r); break;
        case 'tan': c.arc(s.x, s.y, r * 0.7, 0, Math.PI * 2); c.moveTo(s.x - r, s.y - r); c.lineTo(s.x + r, s.y - r); break;
        case 'nea': c.moveTo(s.x - r, s.y - r); c.lineTo(s.x + r, s.y - r); c.lineTo(s.x - r, s.y + r); c.lineTo(s.x + r, s.y + r); c.closePath(); break;
        case 'node': c.arc(s.x, s.y, r, 0, Math.PI * 2); c.moveTo(s.x - r * 0.7, s.y - r * 0.7); c.lineTo(s.x + r * 0.7, s.y + r * 0.7); c.moveTo(s.x + r * 0.7, s.y - r * 0.7); c.lineTo(s.x - r * 0.7, s.y + r * 0.7); break;
        case 'ins': c.rect(s.x - r, s.y - r, r, r); c.rect(s.x, s.y, r, r); break;
        default: c.rect(s.x - r, s.y - r, 2 * r, 2 * r);
      }
      c.stroke(); if (!this.ui0.tip) return;
      const names = { end: 'Điểm cuối', mid: 'Trung điểm', cen: 'Tâm', gce: 'Tâm hình học', qua: 'Góc phần tư', int: 'Giao điểm', per: 'Vuông góc', tan: 'Tiếp tuyến', nea: 'Gần nhất', node: 'Nút', ins: 'Điểm chèn', ext: 'Kéo dài' };
      const label = CAD.t(names[m.type] || m.type);
      c.font = '11px ' + FONT; const tw = c.measureText(label).width;
      c.fillStyle = 'rgba(30,30,30,0.85)'; c.fillRect(s.x + 12, s.y + 10, tw + 8, 16);
      c.fillStyle = this.ui0.snapCol; c.fillText(label, s.x + 16, s.y + 22);
    }
    drawCursor(p) {
      const c = this.ctx; const s = this.toScreen(p); const x = Math.round(s.x) + 0.5, y = Math.round(s.y) + 0.5;
      const pb = this.ui0.pick; c.strokeStyle = this.ui0.crossCol || this.ink; c.lineWidth = 1; c.setLineDash([]);
      c.beginPath();
      if (this.cursorMode === 'pick') { c.rect(x - pb, y - pb, 2 * pb, 2 * pb); }
      else {
        const full = this.ui0.cross >= 100, L = this.cursorMode === 'cross' ? (full ? 10000 : Math.max(8, (Math.max(this.w, this.h) * this.ui0.cross) / 200)) : 40;
        const ang = (this.rot || 0) + CAD.UCS.cur(this.doc).a, ux = Math.cos(ang), uy = -Math.sin(ang); // trục X mô hình trên màn hình (khung nhìn xoay: con trỏ xoay theo)
        for (const [dx, dy] of [[ux, uy], [-uy, ux]]) { c.moveTo(x - L * dx, y - L * dy); c.lineTo(x - 6 * dx, y - 6 * dy); c.moveTo(x + 6 * dx, y + 6 * dy); c.lineTo(x + L * dx, y + L * dy); }
        if (this.cursorMode !== 'point' && pb > 0) c.rect(x - pb, y - pb, 2 * pb, 2 * pb);
      }
      c.stroke();
    }

    /* ---------- Xuất ảnh ---------- */
    /** opts.pad: lề quanh vùng (mô hình); opts.mono: in đen trắng. Mô hình có onlyBox: chỉ xuất đối tượng chạm vùng, cắt theo vùng */
    toSVG(onlyBox, layoutName, opts = {}) {
      if (layoutName !== undefined && layoutName !== null) { // xuất một layout bất kỳ (in hàng loạt) — không đổi tab đang mở
        const d = this.doc; const s0 = d.space, v0 = d.vpId; d.space = layoutName || 'MODEL'; d.vpId = null;
        try { return this.toSVG(onlyBox, null, opts); } finally { d.space = s0; d.vpId = v0; }
      }
      const d = this.doc; const LO = d.curLayout();
      const b = LO ? (opts.at && onlyBox ? Object.assign({}, onlyBox, { k: opts.at }) : CAD.Layout.sheet(LO)) : onlyBox || d.extents(); // layout: đúng tờ giấy (in theo cửa sổ của AutoCAD: giấy quanh vùng in)
      if (!G.bboxValid(b)) return '<svg xmlns="http://www.w3.org/2000/svg"/>';
      const pad = LO ? 0 : opts.pad != null ? opts.pad : Math.max(b.maxx - b.minx, b.maxy - b.miny) * 0.02 + 1;
      let gradN = 0, clipN = 0;
      const RV = !LO && onlyBox && onlyBox.tw ? onlyBox : null, rc = RV ? Math.cos(RV.tw) : 1, rs = RV ? Math.sin(RV.tw) : 0; // in khung nhìn đặt tên có góc xoay
      let T = RV ? (p) => { const x = p.x - RV.tg.x, y = p.y - RV.tg.y; return { x: rc * x - rs * y, y: rs * x + rc * y }; } : null, K = 1, TW = RV ? RV.tw : 0; // biến đổi mô hình → giấy khi xuất nội dung khung nhìn (TW: góc xoay khung nhìn)
      const W = b.maxx - b.minx + 2 * pad, H = b.maxy - b.miny + 2 * pad;
      const tx = (p0) => { const p = T ? T(p0) : p0; return `${G.fmt(p.x - b.minx + pad, 4)},${G.fmt(b.maxy + pad - p.y, 4)}`; };
      const out = [`<svg xmlns="http://www.w3.org/2000/svg" width="${G.fmt(LO ? LO.w : W, 3)}mm" height="${G.fmt(LO ? LO.h : H, 3)}mm" viewBox="0 0 ${G.fmt(W, 4)} ${G.fmt(H, 4)}"><rect width="100%" height="100%" fill="white"/>`];
      // bề dày nét tính bằng mm trên giấy: U = số đơn vị hình cho 1 mm giấy (mô hình: 1/tỉ lệ in; layout: đơn vị layout mỗi mm)
      const U = LO ? (b.k || 1) * (opts.lwk > 0 ? opts.lwk : 1) : opts.unit > 0 ? opts.unit : 1, PS = CAD.PStyle, T0 = opts.ctb || null, um = (v) => G.fmt(v * U, 5);
      const pens = PS.pens(d, T0), penOf = (e) => { // màu in + bề dày, kiểu nét, đầu nét theo bảng .ctb / .stb
        const P = pens(e);
        return opts.mono && P.col !== '#000000' ? Object.assign({}, P, { col: '#000000' }) : P;
      };
      const plotColor = (e) => penOf(e).col;
      const lwMM = (e, w) => { const p = penOf(e); return p.lw != null ? Math.max(0.05, p.lw) : opts.noLw ? 0.05 : Math.max(0.05, w == null ? (e.layer ? d.lwOf(e) : 0) : w); };
      const swOf = (e, w) => um(lwMM(e, w));
      const dashOf = (p) => (p.dash && p.dash.length ? ` stroke-dasharray="${p.dash.map((v) => um(Math.max(v, 0.01))).join(' ')}"` : ''); // kiểu nét của bảng: mm trên giấy
      // vùng tô theo mẫu của bảng nét: nét vector cắt theo hình (mẫu tô <pattern> bị Chromium đổi thành ảnh 72 dpi khi in PDF).
      // Ô 8/600 inch, gạch cách 1/2 inch như bản in AutoCAD; vùng quá lớn thì nới ô cho tệp in khỏi phình
      const fillPath = (p, q, rule) => {
        const ru = rule ? ' fill-rule="evenodd"' : ''; if (!p.fill) return `<path${ru} fill="${p.col}" d="${q}"/>`;
        const N = (q.match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/g) || []).map(Number); let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = 0; i + 1 < N.length; i += 2) { x0 = Math.min(x0, N[i]); x1 = Math.max(x1, N[i]); y0 = Math.min(y0, N[i + 1]); y1 = Math.max(y1, N[i + 1]); }
        x0 = Math.max(x0, 0); y0 = Math.max(y0, 0); x1 = Math.min(x1, W); y1 = Math.min(y1, H); if (!(x1 > x0 && y1 > y0)) return '';
        const t = 25.4 / 600, big = [66, 68, 69, 70, 72].includes(p.fill), n = (v) => G.fmt(v, 5), id = 'cqf' + (clipN++); let z = (big ? 12.7 : 8 * t) * U; while (((x1 - x0) / z) * ((y1 - y0) / z) > 40000) z *= 2;
        const i0 = Math.floor(x0 / z), i1 = Math.ceil(x1 / z), j0 = Math.floor(y0 / z), j1 = Math.ceil(y1 / z), X0 = i0 * z, X1 = i1 * z, Y0 = j0 * z, Y1 = j1 * z, out = []; let w = big ? 0.05 * U : z / 8, dash = '';
        const hor = (o) => { for (let j = j0; j < j1; j++) out.push(`M${n(X0)} ${n((j + o) * z)}H${n(X1)}`); }, ver = () => { for (let i = i0; i < i1; i++) out.push(`M${n((i + 0.5) * z)} ${n(Y0)}V${n(Y1)}`); };
        const dia = (up) => { const hh = Y1 - Y0; for (let i = i0 - (j1 - j0); i < i1; i++) out.push(up ? `M${n(i * z)} ${n(Y1)}L${n(i * z + hh)} ${n(Y0)}` : `M${n(i * z)} ${n(Y0)}L${n(i * z + hh)} ${n(Y1)}`); };
        if (p.fill === 65) { w = z / 2; dash = ` stroke-dasharray="${n(z / 2)}"`; for (let j = j0; j < j1; j++) out.push(`M${n(X0)} ${n((j + 0.25) * z)}H${n(X1)}M${n(X0 - z / 2)} ${n((j + 0.75) * z)}H${n(X1)}`); }
        else if (p.fill === 71) { w = z / 2; dash = ` stroke-dasharray="${n(z / 2)}"`; for (let j = j0; j < j1; j++) out.push(`M${n(X0 + z / 4)} ${n((j + 0.5) * z)}H${n(X1)}`); }
        else { if (p.fill === 66 || p.fill === 68) hor(0.5); if (p.fill === 66 || p.fill === 72) ver(); if (p.fill === 67 || p.fill === 69) dia(false); if (p.fill === 67 || p.fill === 70) dia(true); }
        return `<clipPath id="${id}"><path d="${q}"${rule ? ' clip-rule="evenodd"' : ''}/></clipPath><path clip-path="url(#${id})" fill="none" stroke="${p.col}" stroke-width="${n(w)}"${dash} d="${out.join('')}"/>`;
      };
      const ptsPath = (P) => 'M' + P.map(tx).join(' L') + ' Z';
      const textSvg = (t, col) => {
        const lwT = t.pw || lwMM(t);
        const R = (t.mt || t.sk) && CAD.MText ? CAD.MText.parts(t, d) : null;
        if (R) { const pc = (q) => (q.col == null ? col : plotColor({ type: 'text', layer: t.layer, id: t.id, color: q.col === 'BYBLOCK' ? t.color : q.col })), M = CAD.MText.mask(t, d);
          return (M ? `<path fill="${M.col == null ? '#ffffff' : d.colorOf({ type: 'text', layer: t.layer, id: t.id, color: M.col === 'BYBLOCK' ? t.color : M.col })}"${M.al < 1 ? ` fill-opacity="${G.fmt(M.al, 3)}"` : ''} d="${M.polys.map((p) => 'M' + p.map(tx).join(' L') + ' Z').join(' ')}"/>` : '') + R.texts.map((q) => textSvg(Object.assign({ layer: t.layer, lw: t.lw, pw: lwT }, q), pc(q))).join('') + R.lines.map((l) => `<polyline points="${tx(l.a)} ${tx(l.b)}" fill="none" stroke="${pc(l)}" stroke-width="${um(lwT)}"/>`).join(''); }
        const SX = CAD.SHX && CAD.SHX.strokes(t, d);
        if (SX) return SX.length ? `<path fill="none" stroke="${col}" stroke-width="${um(lwT)}" stroke-linecap="round" stroke-linejoin="round" d="${SX.map((P) => { let s = 'M' + tx({ x: P[0], y: P[1] }); for (let i = 2; i < P.length; i += 2) s += ' L' + tx({ x: P[i], y: P[i + 1] }); return s; }).join(' ')}"/>` : ''; // phông nét SHX
        const L = E.textLayout(t); const p = t.p; const ob = CAD.SHX ? CAD.SHX.obliqueOf(t, d) : 0, FA = CAD.Fonts.of(t, d), FS = FA ? `font-family="'${FA.cn.replace(/[&<>'"]/g, '')}', Arial"${FA.wt === 700 ? ' font-weight="bold"' : FA.wt === 400 ? '' : ` font-weight="${FA.wt}"`}${FA.i ? ' font-style="italic"' : ''}` : 'font-family="Arial"';
        const s = L.lines.map((l) => {
          const q = G.add(p, G.rot({ x: l.x, y: l.y }, { x: 0, y: 0 }, t.rot || 0));
          const esc = l.s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
          return `<text x="0" y="0" transform="translate(${tx(q)}) rotate(${G.fmt(-G.deg((t.rot || 0) + TW), 3)})${ob ? ` skewX(${G.fmt(-ob, 4)})` : ''}${t.wf && t.wf !== 1 ? ` scale(${G.fmt(t.wf, 4)},1)` : ''}" ${FS} font-size="${G.fmt(t.h * (FA ? FA.k : FONT_K) * K, 4)}" fill="${col}">${esc}</text>`;
        });
        return s.join('');
      };
      let inTr = false; // đang trong nhóm có độ trong suốt
      let infB = onlyBox && !LO ? CAD.Views.world(b) : b; // vùng cần in, hệ toạ độ của đối tượng: cắt đường vô hạn
      const emit = (e) => {
        if (e.inf) { const q = CAD.Xline.plot(e, infB, d); if (q) emit(q); return; }
        if (CAD.Leader.split(e)) { const P = CAD.Leader.parts(e, d); if (P) { P.forEach(emit); return; } }
        if (!d.isVisible(e) || d.layerOf(e).plot === false) return;
        if (e.clipFr && CAD.XClip.frameOf(d) !== 1) return; // khung XCLIP: chỉ in khi XCLIPFRAME = 1
        if (e.clipP) { // chữ, mặt cắt… vắt qua đường cắt XCLIP
          let end = ''; const b = E.bbox(e, d), far = 10 * Math.max(b.maxx - b.minx, b.maxy - b.miny, 1);
          for (const R of e.clipP) {
            const id = 'cqx' + (clipN++); const pl = [R.P]; if (R.inv) { const u = R.P.reduce((a, p) => G.bboxAdd(a, p), { minx: b.minx, miny: b.miny, maxx: b.maxx, maxy: b.maxy }) || b; pl.unshift([{ x: u.minx - far, y: u.miny - far }, { x: u.maxx + far, y: u.miny - far }, { x: u.maxx + far, y: u.maxy + far }, { x: u.minx - far, y: u.maxy + far }]); }
            out.push(`<clipPath id="${id}"><path clip-rule="evenodd" d="${pl.map((p) => 'M' + p.map(tx).join(' L') + ' Z').join(' ')}"/></clipPath><g clip-path="url(#${id})">`); end += '</g>';
          }
          const c = Object.assign({}, e); delete c.clipP; emit(c); out.push(end); return;
        }
        if (e.type === 'insert') { const t = e.ole && !inTr && !opts.noTr ? d.trOf(e) : 0; if (t) { inTr = true; out.push(`<g opacity="${G.fmt(1 - t / 100, 3)}">`); } try { CAD.Blocks.expand(e, d).forEach(emit); } finally { if (t) { inTr = false; out.push('</g>'); } } return; } // OLE trong suốt: pha cả nhóm
        { const t = inTr || opts.noTr || e.wipe ? 0 : d.trOf(e); if (t) { inTr = true; out.push(`<g opacity="${G.fmt(1 - t / 100, 3)}">`); try { emit(e); } finally { inTr = false; } out.push('</g>'); return; } }
        const pn = penOf(e), col = pn.col, sw = swOf(e);
        const L = CAD.LINETYPES[d.ltOf(e)]; const k = d.ltscale * (e.lts || 1);
        const dash = pn.dash ? dashOf(pn) : L && L.pat.length ? ` stroke-dasharray="${L.pat.map((v) => G.fmt(Math.max(Math.abs(v) * k, 0.1), 3)).join(' ')}"` : '';
        const st = `fill="none" stroke="${col}" stroke-width="${sw}" stroke-linecap="${pn.cap || 'round'}" stroke-linejoin="${pn.join || 'round'}"${dash}`;
        if (e.type === 'text') { out.push(textSvg(e, col)); return; }
        if (e.type === 'attdef') { out.push(textSvg(E.attdefText(e), col)); return; }
        const thinFill = d.fillmode === 0 ? `fill="none" stroke="${col}" stroke-width="${um(0.13)}"` : `fill="${col}"`; // FILL tắt: chỉ in viền
        if (e.type === 'solid') { out.push(pn.fill && d.fillmode !== 0 ? fillPath(pn, ptsPath(E.solidPts(e))) : `<polygon points="${E.solidPts(e).map(tx).join(' ')}" ${thinFill}/>`); return; }
        if (e.type === 'hatch' && e.wipe) { // vùng che: tô trắng (giấy), khung chỉ in khi WIPEOUTFRAME = 1
          out.push(`<path fill="#ffffff" ${d.wipeFrame === 1 || d.wipeFrame == null ? `stroke="${col}" stroke-width="${sw}"` : ''} d="${e.loops.map((pl) => 'M' + pl.map(tx).join(' L') + ' Z').join(' ')}"/>`);
          return;
        }
        if (e.type === 'hatch') {
          const dPath = () => CAD.Hatch.polys(e).map((pl) => 'M' + pl.map(tx).join(' L') + ' Z').join(' ');
          const gs = e.grad ? CAD.Hatch.gradSpec(e) : null;
          if (gs) {
            const id = 'cqg' + (gradN++); const xy = (p) => tx(p).split(',');
            const stops = gs.stops.map(([t, c]) => `<stop offset="${G.fmt(t, 4)}" stop-color="${c}"/>`).join('');
            let def;
            if (gs.kind === 'lin') { const [x1, y1] = xy(gs.p0), [x2, y2] = xy(gs.p1); def = `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${stops}</linearGradient>`; }
            else { const [cx, cy] = xy(gs.c); def = `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${cx}" cy="${cy}" r="${G.fmt(gs.r * K, 4)}">${stops}</radialGradient>`; }
            out.push(`<defs>${def}</defs><path fill-rule="evenodd" fill="url(#${id})" d="${dPath()}"/>`);
            return;
          }
          if (CAD.Hatch.hasBg(e) && d.fillmode !== 0) out.push(fillPath(penOf(CAD.Hatch.bgEnt(e)), CAD.Hatch.polys(e).map(ptsPath).join(' '), true)); // màu nền của mẫu
          if ((e.pat || '').toUpperCase() === 'SOLID') out.push(fillPath(pn, CAD.Hatch.polys(e).map(ptsPath).join(' '), true));
          else out.push(`<path fill="none" stroke="${col}" stroke-width="${sw}" d="${CAD.Hatch.segments(e).map(([a, b]) => 'M' + tx(a) + ' L' + tx(b)).join(' ')}"/>`);
          return;
        }
        if (e.type === 'image') {
          const I = CAD.Image, r = I.get(e, d), on = e.fl == null || e.fl & 1, url = !on ? null : e.pg == null ? I.urlOf(r, col) : r.st === 'ok' && r.pdf, fr = `<path fill="none" stroke="${col}" stroke-width="${sw}" d="M${I.outline(e).map(tx).join(' L')} Z"/>`;
          if (url && e.pg != null) {
            const id = 'cqi' + (clipN++), q = (x, y) => tx(I.at(e, x, y)).split(',').map(Number), O = q(0, 0), A = q(e.px.x, 0), B = q(0, e.px.y), W1 = e.px.x, H1 = e.px.y, f = I.pdfFilter(e, '#ffffff'), op = (1 - (e.fd || 0) / 100) * (1 - d.trOf(e) / 100);
            out.push(`<clipPath id="${id}"><path clip-rule="evenodd" d="${I.polys(e).map((p) => 'M' + p.map(tx).join(' L') + ' Z').join(' ')}"/></clipPath><g clip-path="url(#${id})"${op < 1 ? ` opacity="${G.fmt(op, 3)}"` : ''}${f ? ` style="filter:${f}"` : ''}><g transform="matrix(${[(A[0] - O[0]) / W1, (A[1] - O[1]) / W1, (B[0] - O[0]) / H1, (B[1] - O[1]) / H1, O[0], O[1]].map((v) => +v.toPrecision(9)).join(' ')})">${I.pdfSvg(e, r, id)}</g></g>`);
          } else if (url) {
            const id = 'cqi' + (clipN++), q = (x, y) => tx(I.at(e, x, y)).split(',').map(Number), W1 = e.px.x, H1 = e.px.y, A = q(0, H1), B = q(W1, H1), C = q(0, 0), f = r.bi ? '' : I.filterOf(e), n9 = (v) => +v.toPrecision(9);
            if (I.solidBg(e, r) && !d.trOf(e)) out.push(`<path fill="#ffffff" fill-rule="evenodd" d="${I.polys(e).map((p) => 'M' + p.map(tx).join(' L') + ' Z').join(' ')}"/>`);
            out.push(`<clipPath id="${id}"><path clip-rule="evenodd" d="${I.polys(e).map((p) => 'M' + p.map(tx).join(' L') + ' Z').join(' ')}"/></clipPath><g clip-path="url(#${id})"${e.fd > 0 && !r.bi ? ` opacity="${G.fmt(1 - e.fd / 100, 3)}"` : ''}><image href="${url}" width="${W1}" height="${H1}" preserveAspectRatio="none" transform="matrix(${[(B[0] - A[0]) / W1, (B[1] - A[1]) / W1, (C[0] - A[0]) / H1, (C[1] - A[1]) / H1, A[0], A[1]].map(n9).join(' ')})"${f ? ` style="filter:${f}"` : ''}/></g>`);
          }
          if (!url || I.frameOf(d) === 1) out.push(fr); return;
        }
        if (e.type === 'vport') return; // viền khung nhìn không in
        if (e.type === 'tblock') {
          const g = CAD.Layout.tblockGeom(e, d);
          for (const th of [true, false]) out.push(`<path fill="none" stroke="${col}" stroke-width="${um(pn.lw != null ? Math.max(0.05, pn.lw) : th ? 0.5 : 0.18)}" d="${g.lines.filter((l) => !!l.thick === th).map(([a, c]) => 'M' + tx(a) + ' L' + tx(c)).join(' ')}"/>`);
          g.texts.forEach((t) => out.push(textSvg({ p: t.p, rot: t.rot, text: t.s, h: t.h, ha: t.ha, va: t.va, wf: t.wf, style: t.style, pw: pn.lw != null ? Math.max(0.05, pn.lw) : 0.18 }, col)));
          return;
        }
        if (e.type === 'dim' || e.type === 'fcf') {
          for (const g of E.dimGroups(e, e.type === 'fcf' ? CAD.Tol.fcfGeom(e) : E.dimGeom(e, E.dimSt(d, e)), null, null)) { const own = col, thinF = thinFill; { const col = g.col == null ? own : plotColor({ type: 'dim', layer: e.layer, color: g.col, id: e.id }), thinFill = g.col == null ? thinF : thinF.split(own).join(col); const s2 = `fill="none" stroke="${col}" stroke-width="${g.col == null ? sw : swOf({ type: 'dim', layer: e.layer, color: g.col, id: e.id }, d.lwOf(e))}"${pn.dash ? dashOf(pn) : ''}`;
          g.lines.forEach((l) => out.push(`<polyline points="${l.map(tx).join(' ')}" ${s2}/>`));
          g.arcs.forEach((a) => out.push(`<polyline points="${E.arcPts(a.c, a.r, a.a1, a.a2).map(tx).join(' ')}" ${s2}/>`));
          g.arrows.forEach((a) => out.push(`<polygon points="${(a.pts || E.arcPts(a.c, a.r, 0, 0, true)).map(tx).join(' ')}" ${thinFill}/>`));
          if (g.fill) { const k = E.dimFillCol(g.fill); out.push(`<path fill="${k == null ? '#ffffff' : d.colorOf({ type: 'dim', layer: e.layer, id: e.id, color: k === 'BYBLOCK' ? e.color : k })}" d="M${g.fill.pts.map(tx).join(' L')} Z"/>`); }
          g.texts.forEach((t) => out.push(textSvg({ p: t.p, rot: t.rot, text: t.s, h: t.h, ha: t.ha, va: t.va, wf: t.wf, style: t.style, pw: lwMM(e) }, col))); } }
          return;
        }
        if (d.fillmode === 0 && E.PW.has(e)) { out.push(`<path ${thinFill} d="${E.PW.outline(e).map(([p, q]) => 'M' + tx(p) + ' L' + tx(q)).join(' ')}"/>`); return; }
        if (E.PW.has(e)) { // đa tuyến có bề rộng: phần tô (nét đứt đã cắt sẵn), chỗ bề rộng 0 vẫn có nét mảnh
          out.push(fillPath(pn, E.PW.polys(e, L && L.pat.length ? L.pat.map((v) => Math.max(Math.abs(v) * k, 0.1)) : null).map(ptsPath).join(' ')));
          const n = e.closed ? e.pts.length : e.pts.length - 1; let thin = false; for (let i = 0; i < n; i++) { const [a, b] = E.PW.of(e.pts[i]); if (!(a > 0) || !(b > 0)) thin = true; }
          if (thin) for (const pl of E.tess(e, d)) out.push(`<polyline points="${pl.map(tx).join(' ')}" fill="none" stroke="${col}" stroke-width="${um(0.13)}"${dash}/>`); return;
        }
        for (const pl of E.tess(e, d)) out.push(`<polyline points="${pl.map(tx).join(' ')}" ${st}/>`);
      };
      if (LO) {
        let n = 0;
        for (const v of d.entities) {
          if (v.type !== 'vport' || !d.isVisible(v)) continue;
          const r = E.bbox(v, d); const win = CAD.Layout.vportWindow(v); const id = 'vp' + (n++);
          const ol = CAD.Layout.vportOutline(v).map((q) => tx(q)).join(" ");
          out.push(`<clipPath id="${id}"><polygon points="${ol}"/></clipPath><g clip-path="url(#${id})">`);
          T = (p) => CAD.Layout.modelToPaper(v, p); K = v.scale; TW = CAD.Layout.twistOf(v);
          const fz0 = d._vpFrz, ov0 = d._vpOv; d._vpFrz = v.frz && v.frz.length ? v.frz : null; d._vpOv = v.lov || null;
          try {
            const ins = d.model.filter((e) => { const bb = E.bbox(e, d); return G.bboxValid(bb) && !(bb.maxx < win.minx || bb.minx > win.maxx || bb.maxy < win.miny || bb.miny > win.maxy); });
            infB = win; ins.forEach(emit); infB = b; // theo đúng thứ tự vẽ
          } finally { d._vpFrz = fz0; d._vpOv = ov0; }
          T = null; K = 1; TW = 0; out.push('</g>');
        }
      }
      let list = d.entities;
      if (!LO && onlyBox) { // in một vùng mô hình: bỏ đối tượng ngoài vùng (bản vẽ lớn: SVG cả trăm MB), cắt phần thò ra
        const wb = CAD.Views.world(b); list = list.filter((e) => { const bb = E.bbox(e, d); return G.bboxValid(bb) && !(bb.maxx < wb.minx || bb.minx > wb.maxx || bb.maxy < wb.miny || bb.miny > wb.maxy); });
        out.push(`<clipPath id="cqbox"><rect x="${G.fmt(pad, 4)}" y="${G.fmt(pad, 4)}" width="${G.fmt(b.maxx - b.minx, 4)}" height="${G.fmt(b.maxy - b.miny, 4)}"/></clipPath><g clip-path="url(#cqbox)">`);
      }
      list.forEach(emit);
      if (!LO && onlyBox) out.push('</g>');
      out.push('</svg>');
      return out.join('\n');
    }
  }

  CAD.View = View;
})(globalThis.CAD = globalThis.CAD || {});
