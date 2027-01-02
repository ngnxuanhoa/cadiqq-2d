/* CADIQQ - Mô hình bản vẽ: đối tượng, layer, hoàn tác/làm lại */
(function (CAD) {
  'use strict';
  const G = CAD.G, E = CAD.E;

  /* ----- Đơn vị bản vẽ (INSUNITS): doc.units (không có: mm); đơn vị của khối: blk.u (không có: theo bản vẽ) ----- */
  const UM = [0, 0.0254, 0.3048, 1609.344, 0.001, 0.01, 1, 1000, 0.0254e-6, 0.0254e-3, 0.9144, 1e-10, 1e-9, 1e-6, 0.1, 10, 100, 1e9, 149597870700, 9460730472580800, 30856775814913673, 1200 / 3937, 100 / 3937, 3600 / 3937, 5280 * 1200 / 3937]; // mét trên một đơn vị
  const UN = { Unitless: 0, MIllimeters: 4, CEntimeters: 5, MEters: 6, Kilometers: 7, Inches: 1, Feet: 2, Yards: 10, MILes: 3 }; // các đơn vị chọn bằng lệnh
  const UNAME = ['không đơn vị', 'inch', 'foot', 'dặm', 'mm', 'cm', 'm', 'km', 'microinch', 'mil', 'yard', 'angstrom', 'nm', 'micromet', 'dm', 'dam', 'hm', 'Gm', 'đơn vị thiên văn', 'năm ánh sáng', 'parsec', 'US survey foot', 'US survey inch', 'US survey yard', 'US survey mile'];
  const uOf = (d) => (d && typeof d.units === 'number' ? d.units : 4);
  CAD.Units = {
    list: UN, of: uOf, valid: (u) => Number.isInteger(u) && u >= 0 && u < UM.length, name: (u) => UNAME[u] || UNAME[0],
    /** Hệ số đổi hình theo đơn vị a sang đơn vị b (1 khi một bên không có đơn vị) */
    factor(a, b) { const x = UM[a], y = UM[b]; if (!(x > 0) || !(y > 0) || a === b) return 1; const f = x / y, r = +f.toPrecision(12); return r; },
    ofBlock: (d, b) => (b && typeof b.u === 'number' ? b.u : uOf(d)),
    /** Đơn vị nơi đang vẽ: trong Block Editor là đơn vị của khối đang sửa */
    here(d) { const ed = d.edit; return ed && ed.kind === 'BEDIT' ? CAD.Units.ofBlock(d, d.blocks[String(ed.name).toUpperCase()]) : uOf(d); },
    /** Hệ số tự nhân khi chèn khối b vào bản vẽ d */
    insert: (d, b) => CAD.Units.factor(CAD.Units.ofBlock(d, b), CAD.Units.here(d)),
    /** Ghi đơn vị (tính từ đơn vị chung của nguồn) cho khối đưa vào bản vẽ d */
    stamp(d, b, src) { const u = typeof b.u === 'number' ? b.u : src; if (u === uOf(d)) delete b.u; else b.u = u; return b; },
    /** Đổi đơn vị bản vẽ: khối đang có giữ đơn vị cũ của nó, hình không đổi */
    set(d, u) { if (u === uOf(d)) return; const old = uOf(d); d.units = u; for (const b of Object.values(d.blocks)) CAD.Units.stamp(d, b, old); if (u === 4) delete d.units; d.blockVer = (d.blockVer || 0) + 1; },
  };

  /* ----- Khung bao cả bản vẽ: gửi hình của từng đối tượng cho Rust (rust/glkern/src/ext.rs) -----
     Đoạn, tròn, cung, đa tuyến, chữ, kích thước, mặt cắt gửi thẳng số liệu; loại khác gửi khung E.bbox đã tính. */
  /** Bộ đổi đối tượng ra số liệu hình (mã: ext.rs). o.A: vùng đệm, o.n: số đã ghi; rot: loại chỉ có khung thì gửi đủ bốn góc */
  function encoder(doc, rot) {
    let A = new Float64Array(1 << 16), n = 0;
    const room = (k) => { if (n + k > A.length) { const B = new Float64Array(Math.max(2 * A.length, n + k)); B.set(A); A = B; } };
    const pts = (P) => { room(2 + 2 * P.length); A[n++] = 1; A[n++] = P.length; for (const p of P) { A[n++] = p.x; A[n++] = p.y; } };
    const verts = (P) => { for (const p of P) { A[n++] = p.x; A[n++] = p.y; A[n++] = p.b || 0; } };
    const arc = (a, full) => { room(7); A[n++] = 5; A[n++] = a.c.x; A[n++] = a.c.y; A[n++] = a.r; A[n++] = full ? 0 : a.a1; A[n++] = full ? 0 : a.a2; A[n++] = full ? 1 : 0; };
    const one = (e) => {
      if (e.inf) { CAD.Xline.seen = true; return; } // đường vô hạn: không tính vào khung bản vẽ
      if (!e.af && !e.ldr) switch (e.type) { // e.af, e.ldr: mô-đun khác vẽ khác đi
        case 'line': room(6); A[n++] = 1; A[n++] = 2; A[n++] = e.p1.x; A[n++] = e.p1.y; A[n++] = e.p2.x; A[n++] = e.p2.y; return;
        case 'circle': room(4); A[n++] = 4; A[n++] = e.c.x; A[n++] = e.c.y; A[n++] = e.r; return;
        case 'arc': room(6); A[n++] = 3; A[n++] = e.c.x; A[n++] = e.c.y; A[n++] = e.r; A[n++] = e.a1; A[n++] = e.a2; return;
        case 'pline': if (!e.pts || E.PW.has(e)) break; room(3 + 3 * e.pts.length); A[n++] = 2; A[n++] = e.pts.length; A[n++] = e.closed ? 1 : 0; verts(e.pts); return;
        case 'text': pts(E.textBox(e)); return;
        case 'hatch': for (const L of CAD.Hatch.fillLoops(e)) { room(2 + 3 * L.length); A[n++] = 6; A[n++] = L.length; verts(L); } return;
        case 'dim': { // như E.tess
          const q = E.dimGeom(e, E.dimSt(doc, e)); for (const l of q.lines) pts(l); for (const a of q.arcs) arc(a); for (const a of q.arrows) if (a.pts) pts(a.pts); else arc(a, true);
          for (const t of q.texts) pts(E.textCorners({ p: t.p, rot: t.rot, text: t.s, h: t.h, ha: t.ha, va: t.va })); return;
        }
      }
      const b = E.bbox(e, doc); if (!G.bboxValid(b) || CAD.Xline.big(b)) return; if (rot) { pts([{ x: b.minx, y: b.miny }, { x: b.maxx, y: b.miny }, { x: b.maxx, y: b.maxy }, { x: b.minx, y: b.maxy }]); return; } room(6); A[n++] = 1; A[n++] = 2; A[n++] = b.minx; A[n++] = b.miny; A[n++] = b.maxx; A[n++] = b.maxy;
    };
    return { one, num(x) { room(1); A[n++] = x; }, rec(k, tag, len) { room(3); A[n++] = k; A[n++] = tag; A[n++] = len; }, set(i, x) { A[i] = x; }, get n() { return n; }, set n(v) { n = v; },
      send(X) { const at = X.glk_inp(n); new Float64Array(X.memory.buffer, at, n).set(A.subarray(0, n)); n = 0; } };
  }
  const boxOut = (X) => { const [minx, miny, maxx, maxy] = new Float64Array(X.memory.buffer, X.glk_out(), 4); return { minx, miny, maxx, maxy }; };

  /* ----- Kho hình học trong Rust (rust/glkern/src/sto.rs): hình của cả danh sách nằm sẵn bên Rust, chỉ gửi phần đổi -----
     Đối tượng JavaScript vẫn là bản gốc. Gắn vào chỉ mục không gian của danh sách (ix.geo) và theo nhật ký thay đổi của nó.
     giữ JS: chỉ gom số liệu gửi đi, không tính hình. */
  const GONE = typeof FinalizationRegistry === 'function' ? new FinalizationRegistry(({ X, h }) => { try { X.sto_free(h); } catch (e) { /* lõi đã hỏng */ } }) : null; // đóng bản vẽ: trả bộ nhớ cho kho sau
  class GeoStore {
    constructor(ix, X) { this.X = X; this.h = X.sto_new(); this.next = 0; this.free = []; this.dead = []; this.lay = new Map(); this.ver = null; this.stats = { full: 0, sent: 0 }; if (GONE) GONE.register(ix, { X, h: this.h }, this); }
    drop() { if (GONE) GONE.unregister(this); this.X.sto_free(this.h); this.h = -1; }
    /** Chỉ mục báo mục en vừa bị gỡ khỏi danh sách */
    gone(en) { if (this.ver !== null && en.gs !== undefined) this.dead.push(en.gs); }
    bytes() { return this.X.sto_bytes(this.h); }
    /** Gửi phần đổi từ lần trước. exact: kể cả đối tượng bị sửa mà không báo (rà cả danh sách, chậm hơn). false: Rust không nhận */
    sync(ix, exact) {
      const X = this.X, ch = this.ver === null ? null : ix.changesSince(this.ver, exact); if (!ch) ix.sync(exact);
      const Q = this.enc || (this.enc = encoder(ix.doc, 1)), L = ch || ix.map.values(); this.stats.sent = 0;
      if (!ch) { this.stats.full++; this.next = this.free.length = this.dead.length = 0; this.lay.clear(); X.sto_clear(this.h); }
      const flush = () => { Q.send(X); return X.sto_put(this.h) === 1; }; Q.n = 0; let nm, l = -1; for (const k of this.dead) { Q.rec(k, -1, 0); this.free.push(k); } this.dead.length = 0;
      for (const x of L) {
        const en = ch ? ix.map.get(x) : x; if (!en) continue; const e = en.e; this.stats.sent++; let k = ch ? en.gs : undefined;
        if (k === undefined) k = en.gs = this.free.length ? this.free.pop() : this.next++;
        if (e.layer !== nm || l < 0) { nm = e.layer; l = this.lay.get(nm); if (l === undefined) this.lay.set(nm, l = this.lay.size); }
        const at = Q.n; Q.rec(k, 4 * l + (e.type === 'hatch' && !e.wipe ? 2 : 0) + (e.hid ? 1 : 0), 0); Q.one(e); Q.set(at + 2, Q.n - at - 3);
        if (Q.n > 60000 && !flush()) return false;
      }
      if (Q.n && !flush()) return false; this.ver = ix.ver; return true;
    }
    extents(ix, onlyVisible, rot) {
      const X = this.X, d = ix.doc, Q = this.enc, F = d._vpFrz; Q.n = 0; Q.rec(rot, onlyVisible ? 1 : 0, d.fillmode === 0 ? 1 : 0);
      for (const nm of this.lay.keys()) { const l = d.layer(nm) || d.layers[0]; Q.num(l.on && !l.frozen && !(F && F.length && F.includes(l.name)) ? 1 : 0); }
      Q.send(X); return X.sto_ext(this.h) === 4 ? boxOut(X) : null;
    }
  }
  /** Kho của danh sách ents, đã đồng bộ. null: danh sách nhỏ, hoặc chưa có chỉ mục (đang mở tệp, luồng nền): người gọi tự chép */
  function storeOf(doc, ents, X, exact) {
    const S = CAD.Spatial, ix = S && X.sto_new && ents.length >= S.MIN && doc._spatial && doc._spatial.get(ents); if (!ix || ix.rev === -1) return null; if (exact && ix.sync().unver) return null; // chưa rà xong thay đổi không báo: rà ngay tốn hơn chép
    let T = ix.geo; if (T && T.X !== X) { T.drop(); T = null; } if (!T) T = ix.geo = new GeoStore(ix, X);
    if (T.sync(ix, exact)) return [T, ix]; T.drop(); ix.geo = null; return null;
  }

  /* rot: tính khung trong hệ của màn hình đã xoay góc này (PLAN). Bản vẽ lớn lấy từ kho, còn lại chép hình sang một lượt */
  function extentsRS(doc, onlyVisible, rot = 0, ents = doc.model) {
    const g = CAD.GL && CAD.GL.GLK, X = g && g.ex; if (!X || !g.use || !X.ext_run) return null;
    const T = storeOf(doc, ents, X, !rot); if (T) { const r = T[0].extents(T[1], onlyVisible, rot); if (r) return r; } // xoay màn hình: như extents(), không rà cả danh sách
    const Q = encoder(doc, rot); if (rot) { Q.num(7); Q.num(rot); }
    for (const e of ents) { if (onlyVisible && !doc.isVisible(e)) continue; Q.one(e); Q.num(0); }
    Q.send(X); return X.ext_run() === 4 ? boxOut(X) : null;
  }

  class Doc {
    constructor() { this.listeners = []; this.reset(); if (!CAD.curDoc) CAD.curDoc = this; }

    reset() {
      this.model = []; this.layouts = []; this.space = 'MODEL'; this.vpId = null;
      this.blocks = {}; this.blockVer = 0; this.edit = null; delete this.attMode; delete this.syms; delete this.cons; delete this.pst; delete this.keep; delete this.cp; delete this.units; delete this.xclipFrame; delete this.wipeFrame; delete this.imageFrame; delete this.mls; delete this.msPlot; delete this.pageSetups; delete this.views; delete this.cmls; delete this.fillmode; delete this.splframe; delete this.hpOrg; delete this.mirrtext; delete this.mirrhatch; delete this.dimOv;
      this.dropped = null; // đối tượng của file gốc bị bỏ qua khi mở (chưa hỗ trợ): lưu đè sẽ mất
      this.asId = Date.now().toString(36) + Math.random().toString(36).slice(2, 6); // khoá tự lưu của bản vẽ chưa có tên file
      this.layers = [{ name: '0', color: 7, lt: 'CONTINUOUS', lw: 0.25, on: true, frozen: false, locked: false, plot: true }];
      this.curLayer = '0';
      this.curColor = 'BYLAYER'; this.curLt = 'BYLAYER'; this.curLw = -1;
      this.dimStyle = Object.assign({}, CAD.DEFAULT_DIMSTYLE);
      this.ltscale = 1;
      this.textH = 2.5;
      this.nextId = 1;
      this.clearUndo();
      this.dirty = false;
      this.fileName = null; this.filePath = null; this.dxfVersion = 'R2018'; this.fileFormat = 'DXF'; this.dwgVer = 'ACAD2000';
      this.index = new Map();
      this.emit('reset');
    }

    /* ----- Không gian mô hình / giấy (layout) ----- */
    // Khi đang sửa trong khung nhìn (vpId), "entities" là không gian mô hình dù đang ở layout
    get entities() { const L = this.curLayout(); return L && !this.vpId ? L.ents : this.model; }
    set entities(v) { const L = this.curLayout(); if (L && !this.vpId) L.ents = v; else this.model = v; }
    activeVp() { const L = this.curLayout(); return L && this.vpId ? (L.ents.find((e) => e.type === 'vport' && e.id === this.vpId) || null) : null; }
    inVport() { return !!this.activeVp(); }
    setVport(id) { this.vpId = id || null; this.rebuildIndex(); this.emit('change'); }
    curLayout() { return this.space === 'MODEL' ? null : (this.layouts.find((l) => l.name === this.space) || null); }
    isPaper() { return !!this.curLayout(); }
    layoutByName(n) { return this.layouts.find((l) => l.name.toUpperCase() === String(n).toUpperCase()) || null; }
    setSpace(name) {
      if (this.edit) return; // đang sửa khối: giữ nguyên không gian
      const L = name && String(name).toUpperCase() !== 'MODEL' ? this.layoutByName(name) : null;
      this.space = L ? L.name : 'MODEL'; this.vpId = null; this.rebuildIndex(); this.emit('space'); this.emit('change');
    }
    allEntities() { return [this.model, ...this.layouts.map((l) => l.ents)].flat(); }
    modelExtents(onlyVisible = true) {
      const r = extentsRS(this, onlyVisible); if (r) return r; // chưa nạp được WebAssembly: hợp khung từng đối tượng
      let b = G.bboxEmpty();
      for (const e of this.model) { if (onlyVisible && !this.isVisible(e)) continue; const eb = E.bbox(e, this); if (G.bboxValid(eb) && !CAD.Xline.big(eb)) b = G.bboxUnion(b, eb); }
      return b;
    }

    on(fn) { this.listeners.push(fn); }
    emit(kind) { this.rev = (this.rev || 0) + 1; for (const f of this.listeners) f(kind, this); } // rev: phiên bản để chỉ mục không gian tự đồng bộ

    /* ----- Layer ----- */
    layer(name) { // tra theo bảng (gọi rất nhiều lần khi vẽ); dựng lại khi danh sách layer đổi hoặc tra trượt
      const L = this.layers; const ok = this._lmap && this._lsrc === L && this._llen === L.length;
      // bảng phụ theo đúng tên đối tượng ghi (không phải đổi chữ hoa mỗi lần): mục còn đúng khi layer chưa đổi tên
      if (ok) { const r = this._lraw.get(name); if (r !== undefined && r.l.name === r.n) return r.l; }
      const k = String(name).toUpperCase();
      if (ok) { const l = this._lmap.get(k); if (l && l.name.toUpperCase() === k) { this._lraw.set(name, { l, n: l.name }); return l; } }
      const m = new Map(); for (const l of L) { const u = l.name.toUpperCase(); if (!m.has(u)) m.set(u, l); }
      this._lmap = m; this._lsrc = L; this._llen = L.length; this._lraw = new Map();
      const l = m.get(k); if (l) this._lraw.set(name, { l, n: l.name });
      return l;
    }
    ensureLayer(name, props) {
      let l = this.layer(name);
      if (!l) { l = Object.assign({ name, color: 7, lt: 'CONTINUOUS', lw: -3, on: true, frozen: false, locked: false, plot: !/^defpoints$/i.test(name) }, props || {}); this.layers.push(l); }
      return l;
    }
    /** Có đối tượng đang bị HIDEOBJECTS ẩn trong không gian hiện hành (nhớ theo lần thay đổi) */
    anyHid() { const L = this.entities, c = this._hidc; if (c && c.L === L && c.rev === this.rev && c.n === L.length) return c.v; const v = L.some((e) => e.hid); this._hidc = { L, rev: this.rev, n: L.length, v }; return v; }
    layerOf(e) { return this.layer(e.layer) || this.layers[0]; }
    isVisible(e) { if (e.hid) return false; /* HIDEOBJECTS, ISOLATEOBJECTS */ if (this.fillmode === 0 && e.type === 'hatch' && !e.wipe) return false; /* FILL tắt: mặt cắt không hiện */ const l = this.layerOf(e); if (!l.on || l.frozen) return false; const f = this._vpFrz; return !(f && f.length && f.includes(l.name)); }
    /** Layer đóng băng trong khung nhìn đang sửa (áp cho đối tượng mô hình khi chọn / bắt điểm) */
    vpFrozen() { const v = this.activeVp(); return v && v.frz && v.frz.length ? v.frz : null; }
    isEditable(e) { if (e.hid) return false; const l = this.layerOf(e); return l.on && !l.frozen && !l.locked && !this.isLockedByEdit(e); }
    /** REFEDIT: đối tượng ngoài tập làm việc bị khoá */
    isLockedByEdit(e) {
      const ed = this.edit; if (!ed || ed.kind !== 'REFEDIT' || e.id == null) return false;
      if (this._othSrc !== ed.others) { this._othSrc = ed.others; this._oth = new Set(ed.others); }
      return this._oth.has(e.id);
    }
    /** Hiển thị mờ: ngoài tập REFEDIT, hoặc bị ẩn ở trạng thái hiển thị đang sửa (Block Editor) */
    isDimmed(e) {
      const ed = this.edit; if (!ed || e.id == null) return false;
      if (ed.kind === 'REFEDIT' && (ed.vis == null || this.isLockedByEdit(e))) return this.isLockedByEdit(e);
      const st = CAD.Blocks && CAD.Blocks.editVis(this); return !!(st && e.bk && st.hide && st.hide.includes(e.bk));
    }
    colorOf(e) {
      if (this.edit && this.isDimmed(e)) return '#4b525c'; if (this._ps) return this._ps.col(e);
      let c = e.color;
      if (c === 'BYLAYER' || c == null) { const l = this.layerOf(e); const o = this._vpOv && this._vpOv[l.name]; c = o && o.color != null ? o.color : l.color; }
      if (typeof c === 'string' && c[0] === '#') return c;
      return CAD.ACI[Math.abs(c) || 7] || '#ffffff';
    }
    /** Độ trong suốt (0–90 %) của đối tượng: e.tr = số | 'BYBLOCK' | không có (theo layer) */
    trOf(e) { if (this._noTr) return 0; let t = e.tr; if (t == null) { const l = this.layerOf(e), o = this._vpOv && this._vpOv[l.name]; t = o && o.tr != null ? o.tr : l.tr; } return t > 0 ? Math.min(90, t) : 0; }
    /** Màu để vẽ: #rrggbb, kèm độ đục (#rrggbbaa) khi đối tượng trong suốt */
    paintOf(e) { const c = this.colorOf(e), t = this.trOf(e); return t && c.length === 7 && !(this.edit && this.isDimmed(e)) ? c + Math.round(255 * (1 - t / 100)).toString(16).padStart(2, '0') : c; }
    /** Tên kiểu nét in của đối tượng (bản vẽ dùng kiểu theo tên): riêng, không thì theo layer */
    pstOf(e) { let n = e.pst; if (n === 'BYBLOCK') return 'Normal'; if (!n) n = this.layerOf(e).pst; return n || 'Normal'; }
    /** Ghi đè thuộc tính layer của khung nhìn đang vẽ (vport.lov[LAYER] = { color, lt, lw, tr }) — như AutoCAD VP Color/Linetype/Lineweight */
    vpOvOf(l) { const o = this._vpOv; return o ? o[l.name] || null : null; }
    aciOf(e) { const c = e.color; if (c !== 'BYLAYER' && c != null) return c; const l = this.layerOf(e); const o = this.vpOvOf(l); return Math.abs(o && o.color != null ? o.color : l.color); }
    ltOf(e) { if (this._ps) { const q = this._ps.lt(e); if (q) return q; } let t = e.lt; if (!t || t === 'BYLAYER') { const l = this.layerOf(e); const o = this.vpOvOf(l); t = o && o.lt ? o.lt : l.lt; } return (t || 'CONTINUOUS').toUpperCase(); }
    lwOf(e) { if (this._ps) { const q = this._ps.lw(e); if (q != null) return q; } let w = e.lw; if (w == null || w === -1) { const l = this.layerOf(e); const o = this.vpOvOf(l); w = o && o.lw != null ? o.lw : l.lw; } if (w == null || w < 0) w = 0.25; return w; }

    /* ----- Đối tượng ----- */
    get(id) { return this.index.get(id); }
    add(e, silent) {
      if (!e.id) e.id = this.nextId++;
      if (e.type === 'dim' && !e.dst && this.syms) { const dn = Syms.newDimName(this); if (dn) e.dst = dn; } // kiểu kích thước hiện hành
      if (!e.layer) e.layer = this.curLayer;
      if (e.color === undefined) { e.color = this.curColor; if (this.pst && this.pst.cur && !e.pst) e.pst = this.pst.cur; }
      if (e.lt === undefined) e.lt = this.curLt;
      if (e.lw === undefined) e.lw = this.curLw;
      this.ensureLayer(e.layer);
      this.entities.push(e); this.index.set(e.id, e);
      this.dirty = true;
      if (!silent) this.emit('change');
      return e;
    }
    /** Thêm vào giữa thứ tự vẽ, trước vị trí i của danh sách (i ngoài danh sách: trên cùng) */
    addAt(e, i) { this.add(e, true); const L = this.entities; if (i >= 0 && i < L.length - 1) { L.pop(); L.splice(i, 0, e); } this.emit('change'); return e; }
    remove(ids) {
      const set = new Set(ids);
      const L = this.entities; let j = 0; // xoá tại chỗ: giữ nguyên mảng (chỉ mục không gian gắn với mảng)
      for (let i = 0; i < L.length; i++) if (!set.has(L[i].id)) L[j++] = L[i];
      L.length = j;
      for (const id of set) this.index.delete(id);
      this.dirty = true; this.emit('change');
    }
    replace(id, e) {
      const i = this.entities.findIndex((x) => x.id === id);
      if (i >= 0) { e.id = id; this.entities[i] = e; this.index.set(id, e); this.dirty = true; }
    }
    /** Báo các đối tượng (hoặc id, mảng/Set) đã/sẽ đổi tại chỗ để chỉ mục không gian chỉ xét lại chúng thay vì băm cả bản vẽ.
     *  Thiếu báo vẫn đúng: chỉ mục rà soát nền và rà đủ trước khi hoàn tác chốt bước. */
    touch(x) {
      const L = this._ixs; if (!L || !L.length || x == null) return;
      const one = (e) => { if (typeof e === 'number') e = this.index.get(e); if (e) for (const ix of L) if (ix.map.has(e)) ix.pend.add(e); };
      if (typeof x === 'object' && typeof x[Symbol.iterator] === 'function') { for (const e of x) one(e); } else one(x);
    }
    rebuildIndex() { this.index = new Map(this.entities.map((e) => [e.id, e])); }

    /* ----- Hoàn tác ----- */
    state() {
      return JSON.stringify({ model: this.model, layouts: this.layouts, space: this.space, blocks: this.blocks, layers: this.layers, curLayer: this.curLayer, dimStyle: this.dimStyle, dimOv: this.dimOv, ltscale: this.ltscale, nextId: this.nextId, textH: this.textH, edit: this.edit, attMode: this.attMode, xclipFrame: this.xclipFrame, wipeFrame: this.wipeFrame, imageFrame: this.imageFrame, mls: this.mls, cmls: this.cmls, msPlot: this.msPlot, pageSetups: this.pageSetups, views: this.views, fillmode: this.fillmode, splframe: this.splframe, hpOrg: this.hpOrg, pst: this.pst, keep: this.keep, mirrtext: this.mirrtext, mirrhatch: this.mirrhatch, syms: this.syms, cons: this.cons, cp: this.cp, units: this.units, cur: [this.curColor, this.curLt, this.curLw] });
    }
    load(json) {
      const s = typeof json === 'string' ? JSON.parse(json) : json;
      this.model = s.model || s.entities || []; this.layouts = s.layouts || []; this.space = s.space && this.layouts.some((l) => l.name === s.space) ? s.space : 'MODEL'; this.layers = s.layers; this.blocks = s.blocks || {}; this.blockVer = (this.blockVer || 0) + 1; this.curLayer = s.curLayer;
      this.dimStyle = Object.assign({}, CAD.DEFAULT_DIMSTYLE, s.dimStyle || {}); this.ltscale = s.ltscale || 1;
      this.nextId = s.nextId || (this.allEntities().reduce((m, e) => Math.max(m, e.id || 0), 0) + 1);
      this.textH = s.textH || 2.5; this.edit = s.edit || null; if (s.attMode) this.attMode = s.attMode; else delete this.attMode; if (s.xclipFrame != null) this.xclipFrame = s.xclipFrame; else delete this.xclipFrame; for (const k of ['wipeFrame', 'imageFrame', 'mls', 'cmls', 'msPlot', 'pageSetups', 'views', 'hpOrg', 'pst', 'keep', 'mirrtext', 'mirrhatch', 'dimOv']) if (s[k] != null) this[k] = s[k]; else delete this[k]; if (s.fillmode === 0) this.fillmode = 0; else delete this.fillmode; if (s.splframe) this.splframe = 1; else delete this.splframe;
      if (s.syms) this.syms = s.syms; else delete this.syms; // kiểu chữ, kiểu kích thước có tên, nhóm
      if (s.cons && s.cons.length) this.cons = s.cons; else delete this.cons; // ràng buộc hình học (constraint.js)
      if (s.cp && s.cp.vars && s.cp.vars.length) this.cp = s.cp; else delete this.cp; if (typeof s.units === 'number') this.units = s.units; else delete this.units; // tham số kích thước, đơn vị
      if (s.cur) [this.curColor, this.curLt, this.curLw] = s.cur;
      this.rebuildIndex(); if (this.undo_) this.undo_.base = null;
    }

    /* ----- Hoàn tác theo phần thay đổi (xem UndoLog) ----- */
    clearUndo() { this.undo_ = new UndoLog(this); }
    get undoStack() { return this.undo_.stack; }
    get redoStack() { return this.undo_.redo; }
    /** Ghi điểm khôi phục trước mỗi thay đổi: chốt phần thay đổi của bước trước, mở bước mới */
    checkpoint(label) { this.undo_.open(label); }
    /** Bỏ bước vừa mở (thao tác thất bại, không đổi gì) */
    cancelCheckpoint() { this.undo_.cancel(); }
    /** Dựng sẵn bản nền (chạy lúc rảnh sau khi mở file lớn); trả về true khi xong */
    primeUndo(budgetMs) { return this.undo_.prime(budgetMs); }
    undo() { const l = this.undo_.step(true); if (l != null) { this.dirty = true; this.emit('change'); this.emit('layers'); } this.undo_.settle(); return l; }
    redo() { const l = this.undo_.step(false); if (l != null) { this.dirty = true; this.emit('change'); this.emit('layers'); } this.undo_.settle(); return l; }

    extents(onlyVisible = true) {
      let b = G.bboxEmpty();
      const L = this.curLayout(); if (L && !this.vpId) { const P = CAD.Layout.sheet(L); b = { minx: P.minx, miny: P.miny, maxx: P.maxx, maxy: P.maxy }; }
      // bản vẽ lớn: dùng khung bao đã lưu trong chỉ mục không gian thay vì tính lại từng đối tượng — mọi layer đang hiện thì
      // lấy luôn khung gốc của cây, có layer tắt thì gộp khung đã lưu của đối tượng đang hiện
      // (đồng bộ theo đối tượng thay đổi: rẻ; chưa có chỉ mục — đang mở file — thì không dựng ở đây)
      const S = CAD.Spatial, all = !CAD.Xline.seen && (!onlyVisible || (this.layers.every((l) => l.on !== false && !l.frozen) && !this.anyHid()));
      const ix0 = S && this.entities.length >= S.MIN && this._spatial && this._spatial.get(this.entities);
      const ix = ix0 && ix0.tree.size ? ix0.sync() : null;
      if (ix && ix.tree.size) {
        if (all) { const r = ix.tree.data; return G.bboxUnion(b, { minx: r.minx, miny: r.miny, maxx: r.maxx, maxy: r.maxy }); }
        for (const en of ix.map.values()) {
          if (!en.ok || !isFinite(en.maxx) || CAD.Xline.big(en) || (onlyVisible && !this.isVisible(en.e))) continue;
          b.minx = Math.min(b.minx, en.minx); b.miny = Math.min(b.miny, en.miny); b.maxx = Math.max(b.maxx, en.maxx); b.maxy = Math.max(b.maxy, en.maxy);
        }
        return b;
      }
      for (const e of this.entities) { if (onlyVisible && !this.isVisible(e)) continue; const eb = E.bbox(e, this); if (G.bboxValid(eb) && !CAD.Xline.big(eb)) b = G.bboxUnion(b, eb); }
      return b;
    }
  }

  CAD.extentsRS = extentsRS; CAD.GeoStore = GeoStore;
  /** Dựng Doc từ kết quả luồng đọc tệp: { meta, blocks: { tên: khối }, model } */
  CAD.docOf = (parts) => {
    const M = parts.meta, d = new CAD.Doc(); for (const [k, v] of Object.entries(M.lts || {})) if (!CAD.LINETYPES[k]) CAD.LINETYPES[k] = v;
    const blocks = {}; for (const n of M.blockNames) if (parts.blocks[n]) blocks[n] = parts.blocks[n];
    d.load(Object.assign({}, M, { model: parts.model, blocks, edit: null })); d.dxfVersion = M.dxfVersion; return d;
  };

  /* ======================= Nhật ký hoàn tác theo phần thay đổi =======================
     Thay cho việc chụp JSON cả bản vẽ trước mỗi lệnh: giữ một "bản nền" (JSON + chữ ký băm của từng đối tượng mô hình,
     từng khối, các layout và phần thông số nhỏ). Khi chốt một bước, so chữ ký với bản nền để tìm phần đổi, chỉ lưu
     JSON trước/sau của đối tượng đổi, vị trí đối tượng thêm/xoá (hoặc cả thứ tự khi bị sắp lại), khối đổi.
     Danh sách mô hình lớn dùng nhật ký của chỉ mục không gian (CAD.Spatial) để khỏi băm lại toàn bộ. */
  const SIG = (o) => CAD.Spatial.sigOf(o);
  const MAX_STEPS = 200, MAX_BYTES = 192 * 1024 * 1024;
  const metaOf = (d) => JSON.stringify({ layers: d.layers, curLayer: d.curLayer, dimStyle: d.dimStyle, dimOv: d.dimOv, ltscale: d.ltscale, textH: d.textH, edit: d.edit, attMode: d.attMode == null ? null : d.attMode, xclipFrame: d.xclipFrame, wipeFrame: d.wipeFrame, imageFrame: d.imageFrame, mls: d.mls, cmls: d.cmls, msPlot: d.msPlot, pageSetups: d.pageSetups, views: d.views, fillmode: d.fillmode, splframe: d.splframe, hpOrg: d.hpOrg, pst: d.pst, keep: d.keep, mirrtext: d.mirrtext, mirrhatch: d.mirrhatch, space: d.space, syms: d.syms || null, cons: d.cons || null, cp: d.cp || null, units: d.units == null ? null : d.units });
  class UndoLog {
    constructor(doc) { this.doc = doc; this.stack = []; this.redo = []; this.cur = null; this.base = null; this.bytes = 0; this.primeAt = 0; }
    /** Bản nền: m = id → {o, s, j} (đối tượng, chữ ký, JSON); ids = thứ tự mô hình */
    prime(budgetMs = Infinity) {
      const d = this.doc, L = d.model;
      if (this.base && this.base.list === L && this.base.ready) return true;
      if (!this.base || this.base.list !== L) {
        const blocks = new Map(); for (const n of Object.keys(d.blocks)) { const j = JSON.stringify(d.blocks[n]); blocks.set(n, { s: SIG(d.blocks[n]), j, o: d.blocks[n] }); }
        this.base = { list: L, m: new Map(), ids: [], i: 0, ready: false, meta: metaOf(d), nid: d.nextId, bkeys: Object.keys(d.blocks).join('\n'), lay: JSON.stringify(d.layouts), laySig: SIG(d.layouts), blocks, ixVer: null, bver: d.blockVer || 0, sv: null };
        this.markIndex(false); // mốc chỉ mục lúc bắt đầu dựng: thay đổi trong lúc dựng dần nằm trong nhật ký chỉ mục từ mốc này
      }
      const b = this.base, t0 = Date.now();
      for (; b.i < L.length; b.i++) {
        const e = L[b.i]; b.m.set(e.id, { o: e, s: SIG(e), j: JSON.stringify(e) }); b.ids.push(e.id);
        if ((b.i & 1023) === 1023 && Date.now() - t0 > budgetMs) { b.i++; return false; }
      }
      // phần mô hình đã đổi trong lúc dựng dần: lần chốt đầu xét nhật ký chỉ mục từ mốc lúc bắt đầu; không có mốc (chỉ mục chưa đồng bộ) thì đối chiếu toàn bộ
      b.ready = true; b.full = b.ixVer == null; if (b.full) this.markIndex(true); return true;
    }
    /** Ghi phiên bản nhật ký của chỉ mục không gian (không ép đồng bộ: thay đổi sau mốc này sẽ được đối chiếu ở lần chốt sau) */
    markIndex(sync) {
      const d = this.doc, L = d.model, S = CAD.Spatial; let ix = null;
      if (S && L.length >= S.MIN) ix = sync ? S.indexOf(d, L) : (d._spatial && d._spatial.get(L)) || null;
      this.base.ixVer = ix ? ix.ver : null; this.base.sv = ix ? ix.sv : null; this.base.ix = ix;
    }
    /** Lúc rảnh, sau khi chỉ mục rà soát xong: đổi sẵn ra JSON các đối tượng vừa sửa để lần chốt bước sau chỉ còn ghép lại.
     *  Không chốt bước, không đổi bản nền; đối tượng sửa tiếp thì chữ ký khác và JSON được làm lại. Trả về true khi xong */
    ahead(ix, ms) {
      const b = this.base; if (!b || !b.ready || b.full || b.ixVer == null || b.ix !== ix || b.list !== ix.list || ix.unver || ix.rev !== this.doc.rev) return true;
      let q = b.pre; if (!q || q.ver !== ix.ver || q.from !== b.ixVer) { const L = ix.changesSince(b.ixVer); if (!L) return true; q = b.pre = { ver: ix.ver, from: b.ixVer, L, i: 0, m: q ? q.m : new Map() }; }
      const t0 = Date.now();
      for (; q.i < q.L.length; q.i++) {
        const e = q.L[q.i], en = ix.map.get(e); if (!en || en.sig === null) continue; const o = q.m.get(e); if (!o || o.s !== en.sig) q.m.set(e, { s: en.sig, j: JSON.stringify(e) });
        if ((q.i & 255) === 255 && Date.now() - t0 > ms) { q.i++; return false; }
      }
      return true;
    }
    open(label) {
      if (CAD.Spatial) CAD.Spatial.fillSigs(this.doc); // chỉ mục vừa dựng còn mục chưa băm: băm trước khi lệnh sửa
      this.close(); this.prime();
      this.cur = { label }; if (this.redo.length) { for (const r of this.redo) this.bytes -= r.bytes || 0; this.redo = []; }
    }
    cancel() { const c = this.cur; if (!c) return; this.cur = null; const r = this.diff(); if (r) { r.label = c.label; this.push(r); } }
    /** Chốt bước đang mở: so với bản nền, lưu phần khác, cập nhật bản nền */
    close() {
      const c = this.cur; if (!c) { if (this.base && this.base.ready) this.diff(); return; } // thay đổi ngoài lệnh: nhập vào bản nền
      this.cur = null; const r = this.diff(); if (r) { r.label = c.label; this.push(r); }
    }
    push(r) {
      this.stack.push(r); this.bytes += r.bytes;
      while (this.stack.length > MAX_STEPS || (this.bytes > MAX_BYTES && this.stack.length > 1)) this.bytes -= this.stack.shift().bytes;
    }
    /** Phần khác giữa bản nền và hiện tại (null nếu không đổi); cập nhật bản nền theo hiện tại */
    diff() {
      const d = this.doc, b = this.base; if (!b || !b.ready) return null;
      const L = d.model; const r = { mod: new Map(), rem: null, add: null, order: null, meta: null, lay: null, blocks: null, bytes: 0 };
      if (b.list !== L) { b.list = L; b.full = true; }
      // 1. Thành phần & thứ tự (chỉ mục không gian đã đồng bộ chính xác mà không đổi thành phần → bỏ qua vòng so id)
      const S = CAD.Spatial; let cand = null, ix = null;
      if (!b.full && b.ixVer != null && S && L.length >= S.MIN) { ix = S.indexOf(d, L); cand = ix.changesSince(b.ixVer); }
      const ids = b.ids; let same = ids.length === L.length;
      const known = same && cand && ix === b.ix && b.sv != null && ix.sv === b.sv;
      if (same && !known) for (let i = 0; i < L.length; i++) if (L[i].id !== ids[i]) { same = false; break; }
      const nowIds = same ? ids : L.map((e) => e.id);
      if (!same) {
        let rem = [], add = [], ok = false;
        // nhánh nhanh: chỉ xoá (giữ thứ tự) rồi thêm vào cuối — trường hợp của hầu hết lệnh vẽ / xoá
        { let i = 0, j = 0; const n = ids.length, m = nowIds.length;
          while (i < n && j < m) { if (ids[i] === nowIds[j]) { i++; j++; } else { rem.push([i, ids[i]]); i++; } }
          for (; i < n; i++) rem.push([i, ids[i]]);
          for (; j < m; j++) add.push([j, nowIds[j]]);
          // hợp lệ khi không có id vừa bị "xoá" vừa được "thêm" (tức là bị dời chỗ)
          ok = true; if (rem.length && add.length) { const ad = new Set(add.map((x) => x[1])); for (const [, id] of rem) if (ad.has(id)) { ok = false; break; } } }
        if (!ok) {
          const now = new Set(nowIds), old = new Set(ids); rem = []; add = [];
          for (let i = 0; i < ids.length; i++) if (!now.has(ids[i])) rem.push([i, ids[i]]);
          for (let i = 0; i < nowIds.length; i++) if (!old.has(nowIds[i])) add.push([i, nowIds[i]]);
          // thứ tự tương đối của phần chung có giữ không
          ok = true; { let j = 0; for (let i = 0; i < ids.length && ok; i++) { if (!now.has(ids[i])) continue; while (j < nowIds.length && !old.has(nowIds[j])) j++; if (nowIds[j] !== ids[i]) ok = false; j++; } }
        }
        if (ok) { r.rem = rem; r.add = add; } else { r.order = [ids, nowIds]; r.bytes += (ids.length + nowIds.length) * 8; }
        for (const [, id] of rem) { const en = b.m.get(id); r.mod.set(id, [en.j, null]); b.m.delete(id); }
      }
      // 2. Đối tượng đổi nội dung / đổi đối tượng (replace)
      // chữ ký lấy lại của chỉ mục (vừa rà đủ, khỏi băm lần nữa); JSON lấy bản chuẩn bị lúc rảnh (ahead) nếu chữ ký còn khớp
      const pre = b.pre; b.pre = null; const known2 = cand && ix && !ix.unver ? ix.map : null;
      const sg = (e) => { const q = known2 && known2.get(e); return q && q.sig !== null ? q.sig : SIG(e); }, js = (e, s) => { const q = pre && pre.m.get(e); return q && q.s === s ? q.j : JSON.stringify(e); };
      const check = (e) => {
        const en = b.m.get(e.id), s = sg(e);
        if (!en) { const j = js(e, s); r.mod.set(e.id, [null, j]); b.m.set(e.id, { o: e, s, j }); return; }
        if (en.o === e && s === en.s) return;
        const j = js(e, s); if (j !== en.j) r.mod.set(e.id, [en.j, j]);
        en.o = e; en.s = s; en.j = j;
      };
      if (cand) { for (const e of cand) if (ix.map.has(e)) check(e); } // chỉ đối tượng còn trong danh sách (đối tượng bị thay/xoá nằm ở phần thành phần)
      else for (const e of L) check(e);
      // đối tượng thêm vào phải có mặt trong cand (chỉ mục ghi đối tượng mới) — bảo hiểm: thêm mà chưa có JSON
      if (r.add) for (const [i, id] of r.add) if (!r.mod.has(id)) check(L[i]);
      if (r.order) for (let i = 0; i < L.length; i++) if (!b.m.has(L[i].id)) check(L[i]);
      if (r.order) { const now = new Set(nowIds); for (const id of ids) if (!now.has(id) && b.m.has(id)) { const en = b.m.get(id); r.mod.set(id, [en.j, null]); b.m.delete(id); } }
      b.ids = nowIds === ids ? ids : nowIds.slice(); b.full = false;
      // 3. Layout (cả khối), khối (từng khối), thông số nhỏ
      const ls = SIG(d.layouts); if (ls !== b.laySig) { const j = JSON.stringify(d.layouts); if (j !== b.lay) { r.lay = [b.lay, j]; b.lay = j; } b.laySig = ls; }
      // khối: chỉ băm lại khi blockVer đổi (mọi thao tác sửa định nghĩa khối đều tăng nó), danh sách khối đổi, hoặc đối tượng khối bị thay
      const bk = Object.keys(d.blocks).join('\n'); const bver = d.blockVer || 0; const allB = bver !== b.bver || bk !== b.bkeys;
      const names = new Set([...Object.keys(d.blocks), ...b.blocks.keys()]);
      for (const n of names) {
        const blk = Object.prototype.hasOwnProperty.call(d.blocks, n) ? d.blocks[n] : null, old = b.blocks.get(n) || null;
        if (!blk) { if (old) { (r.blocks = r.blocks || {})[n] = [old.j, null]; b.blocks.delete(n); } continue; }
        if (!allB && old && old.o === blk) continue;
        const s = SIG(blk); if (old && old.s === s) { old.o = blk; continue; }
        const j = JSON.stringify(blk); if (!old || old.j !== j) (r.blocks = r.blocks || {})[n] = [old ? old.j : null, j];
        b.blocks.set(n, { s, j, o: blk });
      }
      b.bver = bver;
      if (bk !== b.bkeys) { r.bkeys = [b.bkeys, bk]; b.bkeys = bk; } // thứ tự khối
      const meta = metaOf(d); if (meta !== b.meta) { r.meta = [b.meta, meta]; b.meta = meta; }
      if (d.nextId !== b.nid) { r.nid = [b.nid, d.nextId]; b.nid = d.nextId; }
      this.markIndex();
      if (!r.mod.size && !r.order && !(r.rem && r.rem.length) && !(r.add && r.add.length) && !r.lay && !r.blocks && !r.bkeys && !r.meta && !r.nid) return null;
      for (const [a, c] of r.mod.values()) r.bytes += (a ? a.length : 0) + (c ? c.length : 0);
      if (r.lay) r.bytes += r.lay[0].length + r.lay[1].length;
      if (r.meta) r.bytes += r.meta[0].length + r.meta[1].length;
      if (r.blocks) for (const [a, c] of Object.values(r.blocks)) r.bytes += (a ? a.length : 0) + (c ? c.length : 0);
      r.bytes += 64; return r;
    }
    /** Hoàn tác (back=true) hoặc làm lại một bước; trả về nhãn hoặc null */
    step(back) {
      this.close(); this.prime();
      const from = back ? this.stack : this.redo, to = back ? this.redo : this.stack;
      const r = from.pop(); if (!r) return null;
      if (back) this.bytes -= r.bytes;
      this.apply(r, back ? 0 : 1);
      if (back) to.push(r); else this.push(r);
      return r.label;
    }
    /** Sau hoàn tác/làm lại: đồng bộ chỉ mục ngay (thay đổi đã biết hết nên không cần rà soát), rồi bỏ cờ tin cậy */
    settle() {
      const d = this.doc, ix = d._spatial && d._spatial.get(d.model); if (!ix || !ix.trustNext) return;
      ix.sync(); ix.trustNext = false;
    }
    apply(r, k) {
      const d = this.doc, b = this.base, L = d.model;
      // chỉ mục đang chính xác (vừa rà đủ khi chốt bước) + mọi thay đổi dưới đây đều là thay đối tượng mới (nhận ra bằng so địa chỉ) → lần đồng bộ sau không cần rà soát lại
      { const ix = d._spatial && d._spatial.get(L); if (ix) { ix.hint = new Map(); this._hint = ix.hint; } else this._hint = null; if (ix) ix.trustNext = !ix.unver && ix.rev === d.rev && ix.len === L.length; }
      const mk = (id) => { const j = r.mod.get(id)[k]; const o = JSON.parse(j), s = SIG(o); b.m.set(id, { o, s, j }); if (H) H.set(o, s); return o; }, H = this._hint;
      if (r.order) {
        d._reord = true; const cur = new Map(L.map((e) => [e.id, e])); const target = r.order[k]; L.length = 0;
        for (const id of target) L.push(r.mod.has(id) && r.mod.get(id)[k] != null ? mk(id) : cur.get(id));
        for (const [id, v] of r.mod) if (v[k] == null) b.m.delete(id);
      } else {
        const out = k === 0 ? r.add : r.rem, inn = k === 0 ? r.rem : r.add; // bỏ những gì bước này thêm (hoặc xoá lại khi làm lại)
        if (out && out.length) { const del = new Set(out.map((x) => x[1])); let j = 0; for (let i = 0; i < L.length; i++) if (!del.has(L[i].id)) L[j++] = L[i]; L.length = j; for (const id of del) b.m.delete(id); }
        if (inn && inn.length) {
          const ins = inn.slice().sort((x, y) => x[0] - y[0]); const n0 = L.length, n1 = n0 + ins.length;
          let ok = true; for (let q = 0; q < ins.length; q++) if (ins[q][0] >= n1 || (q && ins[q][0] === ins[q - 1][0])) { ok = false; break; }
          if (ok && ins.length > 8) { // trộn một lượt từ cuối (vị trí là chỉ số trong danh sách sau khi chèn) thay vì splice từng cái
            const objs = ins.map(([i, id]) => [i, mk(id)]); for (let q = 0; q < objs.length; q++) L.push(null);
            let src = n0 - 1, q = objs.length - 1;
            for (let p = n1 - 1; p >= 0 && q >= 0; p--) { if (objs[q][0] === p) { L[p] = objs[q][1]; q--; } else L[p] = L[src--]; }
          } else for (const [i, id] of ins) L.splice(Math.min(i, L.length), 0, mk(id));
        }
        const pos = new Map(); let need = 0; for (const [id, v] of r.mod) if (v[0] != null && v[1] != null) need++;
        if (need) {
          // ít đối tượng, chỉ mục không gian đã khớp danh sách: tìm vị trí bằng tìm nhị phân theo thứ tự vẽ (ord tăng dần) thay vì duyệt cả danh sách
          const S = CAD.Spatial, ix = !(out && out.length) && !(inn && inn.length) && need < 5000 && S && d._spatial && d._spatial.get(L);
          let fast = !!(ix && ix.rev === d.rev && ix.len === L.length && ix.list === L);
          if (fast) for (const [id, v] of r.mod) {
            if (v[0] == null || v[1] == null) continue;
            const en0 = b.m.get(id), o = en0 && en0.o, en = o && ix.map.get(o); if (!en) { fast = false; break; }
            let lo = 0, hi = L.length - 1, at = -1;
            while (lo <= hi) { const mid = (lo + hi) >> 1, m = ix.map.get(L[mid]); if (!m) break; if (m.ord === en.ord) { at = mid; break; } if (m.ord < en.ord) lo = mid + 1; else hi = mid - 1; }
            if (at < 0 || L[at] !== o) { fast = false; break; }
            pos.set(id, at);
          }
          if (!fast) { pos.clear(); for (let i = 0; i < L.length; i++) if (r.mod.has(L[i].id)) pos.set(L[i].id, i); }
          for (const [id, v] of r.mod) if (v[0] != null && v[1] != null && pos.has(id)) L[pos.get(id)] = mk(id);
        }
      }
      if (r.blocks) {
        for (const n of Object.keys(r.blocks)) { const j = r.blocks[n][k]; if (j == null) { delete d.blocks[n]; b.blocks.delete(n); } else { const o = JSON.parse(j); d.blocks[n] = o; b.blocks.set(n, { s: SIG(o), j, o }); } }
        d.blockVer = (d.blockVer || 0) + 1; b.bver = d.blockVer;
      }
      if (r.bkeys) { const nb = {}; for (const n of r.bkeys[k] ? r.bkeys[k].split('\n') : []) if (Object.prototype.hasOwnProperty.call(d.blocks, n)) nb[n] = d.blocks[n]; for (const n of Object.keys(d.blocks)) if (!(n in nb)) nb[n] = d.blocks[n]; d.blocks = nb; b.bkeys = Object.keys(nb).join('\n'); }
      if (r.nid) { d.nextId = r.nid[k]; b.nid = d.nextId; }
      if (r.lay) { d.layouts = JSON.parse(r.lay[k]); b.lay = r.lay[k]; b.laySig = SIG(d.layouts); }
      if (r.meta) {
        const s = JSON.parse(r.meta[k]); b.meta = r.meta[k];
        d.layers = s.layers; d.curLayer = s.curLayer; d.dimStyle = Object.assign({}, CAD.DEFAULT_DIMSTYLE, s.dimStyle || {}); d.ltscale = s.ltscale || 1;
        d.textH = s.textH || 2.5; d.edit = s.edit || null; if (s.attMode != null) d.attMode = s.attMode; else delete d.attMode; if (s.splframe) d.splframe = 1; else delete d.splframe; if ((s.xclipFrame == null ? 2 : s.xclipFrame) !== (d.xclipFrame == null ? 2 : d.xclipFrame)) d.blockVer = (d.blockVer || 0) + 1; if (s.xclipFrame != null) d.xclipFrame = s.xclipFrame; else delete d.xclipFrame; for (const k of ['wipeFrame', 'imageFrame', 'mls', 'cmls', 'msPlot', 'pageSetups', 'views', 'hpOrg', 'pst', 'keep', 'mirrtext', 'mirrhatch', 'dimOv']) if (s[k] != null) d[k] = s[k]; else delete d[k]; if ((s.fillmode === 0) !== (d.fillmode === 0)) { d.blockVer = (d.blockVer || 0) + 1; if (s.fillmode === 0) d.fillmode = 0; else delete d.fillmode; }
        if (s.syms) d.syms = s.syms; else delete d.syms; if (s.cons) d.cons = s.cons; else delete d.cons; if (s.cp) d.cp = s.cp; else delete d.cp; if (s.units != null) d.units = s.units; else delete d.units;
        d.space = s.space && d.layouts.some((l) => l.name === s.space) ? s.space : 'MODEL';
        b.meta = metaOf(d);
      } else if (r.lay && d.space !== 'MODEL' && !d.layouts.some((l) => l.name === d.space)) d.space = 'MODEL';
      if (r.order || (r.rem && r.rem.length) || (r.add && r.add.length) || b.ids.length !== L.length) b.ids = L.map((e) => e.id); // chỉ thay đối tượng tại chỗ: thứ tự id không đổi
      this.markIndex(false);
      // chỉ mục id: cập nhật phần đổi khi đang làm việc trên mô hình; còn lại dựng lại (danh sách layout nhỏ)
      if (d.entities === L && !r.order && !r.lay && d.index) { const ix = d.index; for (const [id] of r.mod) ix.delete(id); for (const [id, v] of r.mod) if (v[k] != null) { const en = b.m.get(id); if (en) ix.set(id, en.o); } }
      else d.rebuildIndex();
    }
  }
  CAD.UndoLog = UndoLog;

  /** Bộ layer mẫu theo chuyên ngành */
  CAD.LAYER_TEMPLATES = {
    MECH: {
      name: 'Cơ khí (ISO 128)', layers: [
        { name: 'OUTLINE', color: 7, lt: 'CONTINUOUS', lw: 0.5 },
        { name: 'THIN', color: 3, lt: 'CONTINUOUS', lw: 0.25 },
        { name: 'HIDDEN', color: 6, lt: 'HIDDEN', lw: 0.25 },
        { name: 'CENTER', color: 1, lt: 'CENTER', lw: 0.18 },
        { name: 'PHANTOM', color: 8, lt: 'PHANTOM', lw: 0.18 },
        { name: 'DIM', color: 2, lt: 'CONTINUOUS', lw: 0.18 },
        { name: 'HATCH', color: 8, lt: 'CONTINUOUS', lw: 0.18 },
        { name: 'TEXT', color: 4, lt: 'CONTINUOUS', lw: 0.25 },
        { name: 'TITLE', color: 7, lt: 'CONTINUOUS', lw: 0.5 },
      ],
    },
    ARCH: {
      name: 'Xây dựng / Kiến trúc (AIA)', layers: [
        { name: 'A-GRID', color: 1, lt: 'CENTER', lw: 0.18 },
        { name: 'A-WALL', color: 7, lt: 'CONTINUOUS', lw: 0.5 },
        { name: 'S-COLS', color: 5, lt: 'CONTINUOUS', lw: 0.5 },
        { name: 'S-BEAM', color: 4, lt: 'HIDDEN', lw: 0.35 },
        { name: 'A-DOOR', color: 3, lt: 'CONTINUOUS', lw: 0.25 },
        { name: 'A-GLAZ', color: 4, lt: 'CONTINUOUS', lw: 0.25 },
        { name: 'A-FURN', color: 8, lt: 'CONTINUOUS', lw: 0.18 },
        { name: 'A-HATC', color: 8, lt: 'CONTINUOUS', lw: 0.13 },
        { name: 'A-DIMS', color: 2, lt: 'CONTINUOUS', lw: 0.18 },
        { name: 'A-ANNO', color: 6, lt: 'CONTINUOUS', lw: 0.25 },
      ],
    },
    ELEC: {
      name: 'Điện (IEC 60617)', layers: [
        { name: 'E-POWR', color: 1, lt: 'CONTINUOUS', lw: 0.35 },
        { name: 'E-LITE', color: 2, lt: 'CONTINUOUS', lw: 0.35 },
        { name: 'E-CABL', color: 3, lt: 'DASHED', lw: 0.25 },
        { name: 'E-GRND', color: 3, lt: 'DASHDOT', lw: 0.25 },
        { name: 'E-CTRL', color: 5, lt: 'CONTINUOUS', lw: 0.25 },
        { name: 'E-SYMB', color: 4, lt: 'CONTINUOUS', lw: 0.25 },
        { name: 'E-PANL', color: 6, lt: 'CONTINUOUS', lw: 0.5 },
        { name: 'E-ANNO', color: 7, lt: 'CONTINUOUS', lw: 0.18 },
        { name: 'E-DIMS', color: 2, lt: 'CONTINUOUS', lw: 0.18 },
      ],
    },
  };

  CAD.Doc = Doc;

  /* ======================= Kiểu chữ, kiểu kích thước có tên, nhóm (doc.syms) =======================
     doc.syms (xem dxf.js loadSyms) chỉ có khi bản vẽ dùng hơn kiểu mặc định hoặc có nhóm; các hàm dưới tạo khi cần. */
  const UP = (x) => String(x == null ? '' : x).toUpperCase();
  const Syms = {
    ensure(d) {
      if (!d.syms) d.syms = { ts: [{ n: 'Standard', f: 'arial.ttf', b: '', h: 0, wf: 1, ob: 0, fl: 0, gen: 0 }], cts: 'Standard', ds: [{ n: 'Standard', p: Object.assign({}, d.dimStyle), g: [] }], cds: 'Standard', gr: [] };
      const S = d.syms; S.ts = S.ts || []; S.ds = S.ds || []; S.gr = S.gr || [];
      if (!S.ts.some((t) => UP(t.n) === 'STANDARD')) S.ts.unshift({ n: 'Standard', f: 'arial.ttf', b: '', h: 0, wf: 1, ob: 0, fl: 0, gen: 0 });
      if (!S.ds.some((x) => UP(x.n) === UP(S.cds || 'Standard'))) S.ds.unshift({ n: S.cds || 'Standard', p: Object.assign({}, d.dimStyle), g: [] });
      return S;
    },
    /** Danh sách kiểu kích thước [{ n, p }] (kiểu hiện hành mang biến hiện hành doc.dimStyle) và tên kiểu hiện hành */
    dimList(d) {
      const S = d.syms; if (!S || !S.ds || !S.ds.length) return { list: [{ n: 'Standard', p: Object.assign({}, d.dimStyle) }], cur: 'Standard' };
      const cur = S.cds || 'Standard';
      const list = S.ds.map((x) => ({ n: x.n, p: Object.assign({}, CAD.DEFAULT_DIMSTYLE, UP(x.n) === UP(cur) ? d.dimStyle : x.p) }));
      if (!list.some((x) => UP(x.n) === UP(cur))) list.unshift({ n: cur, p: Object.assign({}, d.dimStyle) });
      return { list, cur };
    },
    /** Ghi danh sách kiểu kích thước (từ hộp thoại) và đặt kiểu hiện hành; kích thước chưa có kiểu giữ kiểu hiện hành cũ */
    setDims(d, list, cur) {
      delete d.dimOv; // đặt kiểu hiện hành thì bỏ các biến hiện hành khác kiểu, như AutoCAD
      if (!d.syms && list.length === 1 && UP(list[0].n) === 'STANDARD') { const q = d.dimStyle.dimblk; d.dimStyle = Object.assign({}, list[0].p); if (q !== d.dimStyle.dimblk) { delete d.dimStyle.dimblk1; delete d.dimStyle.dimblk2; } CAD.E.Arrows.define(d, d.dimStyle.dimblk); return; }
      const S = Syms.ensure(d), old = S.cds || 'Standard';
      const ds = list.map((x) => {
        const o = S.ds.find((y) => UP(y.n) === UP(x.n)); const r = Object.assign({ g: [] }, o || {}, { n: x.n, p: Object.assign({}, x.p) });
        const op = o && (UP(o.n) === UP(old) ? d.dimStyle : o.p); // đổi kiểu mũi tên trong hộp thoại: bỏ khối mũi tên riêng (DIMBLK…) của bản vẽ
        if (op && op.dimblk !== r.p.dimblk) { delete r.p.dimblk1; delete r.p.dimblk2; }
        CAD.E.Arrows.define(d, r.p.dimblk); if (r.bk && op && op.dimblk !== r.p.dimblk) { r.bk = Object.assign({}, r.bk); delete r.bk[342]; delete r.bk[343]; delete r.bk[344]; r.g = r.g.filter(([c]) => c !== 173); }
        return r;
      });
      S.ds = ds;
      if (UP(cur) !== UP(old)) for (const e of Syms.allEnts(d)) if (e.type === 'dim' && !e.dst) e.dst = old;
      S.cds = (ds.find((x) => UP(x.n) === UP(cur)) || ds[0]).n;
      d.dimStyle = Object.assign({}, CAD.DEFAULT_DIMSTYLE, ds.find((x) => x.n === S.cds).p);
    },
    /** Kiểu kích thước cho kích thước mới: tên kiểu hiện hành khi bản vẽ có kiểu có tên */
    newDimName(d) { return d.syms && d.syms.ds && d.syms.ds.length > 1 ? d.syms.cds || 'Standard' : null; },
    /** Đổi tên layer ở mọi nơi: mô hình, layout, khối, đối tượng ẩn */
    renameLayer(d, l, to) {
      const k = UP(l.name); let blk = false; const go = (L, inB) => { for (const e of L || []) if (UP(e.layer) === k) { if (!inB) d.touch(e); else blk = true; e.layer = to; } };
      go(d.model); for (const L of d.layouts) go(L.ents); for (const b of Object.values(d.blocks)) go(b.ents, true); CAD.Keep.Inv.edit(d, (L) => go(L, true)); if (blk) d.blockVer = (d.blockVer || 0) + 1;
      for (const L of d.layouts) for (const v of L.ents) { if (v.frz) v.frz = v.frz.map((n) => (UP(n) === k ? to : n)); if (v.lov) for (const n of Object.keys(v.lov)) if (UP(n) === k && n !== to) { v.lov[to] = v.lov[n]; delete v.lov[n]; } }
      if (d.curLayer === l.name) d.curLayer = to; l.name = to;
    },
    /** Layer còn đối tượng nào dùng không, kể cả trong layout, khối, đối tượng ẩn */
    layerUsed(d, name) { const k = UP(name); let u = Syms.allEnts(d).some((e) => UP(e.layer) === k); if (!u) CAD.Keep.Inv.edit(d, (L) => { u = u || L.some((e) => UP(e.layer) === k); }); return u; },
    allEnts(d) { const out = [...d.model]; for (const L of d.layouts) out.push(...L.ents); for (const b of Object.values(d.blocks)) if (b.ents) out.push(...b.ents); return out; },
    /* ----- kiểu chữ ----- */
    textList(d) { return d.syms && d.syms.ts && d.syms.ts.length ? d.syms.ts : [{ n: 'Standard', f: 'arial.ttf', b: '', h: 0, wf: 1, ob: 0, fl: 0, gen: 0 }]; },
    curText(d) { const L = Syms.textList(d), c = UP(d.syms && d.syms.cts); return L.find((t) => UP(t.n) === c) || L[0]; },
    /** Duyệt mọi chỗ ghi tên kiểu chữ: f(tên) → tên mới (giữ nguyên thì trả lại chính nó). hit(e, trong khối): đối tượng vừa đổi */
    eachTextName(d, f, hit) {
      const one = (o, k) => { const v = o && o[k]; if (!v) return false; const w = f(v); if (w === v) return false; if (UP(w) === 'STANDARD') delete o[k]; else o[k] = w; return true; };
      const go = (L, inB) => { for (const e of L || []) {
        const same = e.type === 'dim' && e.bg && e.bsig === CAD.E.dimSig(e); let c = one(e, 'style'); for (const x of e.xatts || []) c = one(x, 'style') || c;
        if (e.type === 'dim') { if (e.bg) for (const t of e.bg.texts || []) c = one(t, 'style') || c; if (c && same) e.bsig = CAD.E.dimSig(e); } else if (e.type === 'mleader') { c = one(e, 'ts') || c; c = one(e.tx, 'st') || c; }
        if (c && hit) hit(e, inB);
      } };
      go(d.model, false); for (const L of d.layouts) go(L.ents, false); for (const b of Object.values(d.blocks)) go(b.ents, true); if (CAD.Keep) CAD.Keep.Inv.edit(d, (L) => go(L, true));
      for (const s of (d.syms && d.syms.ds) || []) one(s, 'tsn'); for (const s of d.mls || []) one(s, 'ts');
    },
    /** Tên (chữ hoa) các kiểu chữ đang được dùng */
    usedTexts(d) { const S = new Set(['STANDARD', UP(Syms.curText(d).n)]); Syms.eachTextName(d, (n) => { S.add(UP(n)); return n; }); return S; },
    /** Đổi tên kiểu chữ: M = Map(tên cũ viết hoa → tên mới), đổi cùng lúc ở mọi đối tượng, kiểu kích thước, kiểu đường dẫn */
    renameTexts(d, M) {
      if (!M.size) return; let blk = false; const f = (n) => (M.has(UP(n)) ? M.get(UP(n)) : n); Syms.eachTextName(d, f, (e, inB) => { if (inB) blk = true; else d.touch(e); }); if (blk) d.blockVer = (d.blockVer || 0) + 1;
      const S = d.syms; if (S) { S.ts = (S.ts || []).map((t) => (M.has(UP(t.n)) ? Object.assign({}, t, { n: f(t.n) }) : t)); if (S.cts) S.cts = f(S.cts); }
    },
    /** Cờ sinh chữ (71) của kiểu tên n */
    genOf(d, n) { const t = d && d.syms && d.syms.ts && d.syms.ts.find((x) => UP(x.n) === UP(n || 'Standard')); return (t && t.gen) || 0; },
    setTexts(d, list, cur) {
      const add = new Map(); for (const t of list) { const g = (t.gen || 0) & ~Syms.genOf(d, t.n); if (g) add.set(UP(t.n), g); } // kiểu được thêm soi gương, lộn ngược: chữ một dòng đang dùng kiểu đổi theo; bỏ cờ thì chữ đã viết giữ nguyên (AutoCAD)
      if (add.size) { let blk = false; const go = (L, inB) => { for (const e of L || []) { if ((e.type !== 'text' && e.type !== 'attdef') || e.mt || e.ml || /\n/.test(e.text || '')) continue; const g = add.get(UP(e.style || 'Standard')); if (!g) continue; if (!inB) d.touch(e); CAD.E.setGen(e, CAD.E.genOf(e) | g); blk = blk || inB; } }; go(d.model); for (const L of d.layouts) go(L.ents); for (const b of Object.values(d.blocks)) go(b.ents, true); if (blk) d.blockVer = (d.blockVer || 0) + 1; }
      if (!d.syms && list.length === 1 && UP(list[0].n) === 'STANDARD' && UP(cur) === 'STANDARD') { const a = Syms.textList(d)[0], b = list[0]; if (Object.keys(a).every((k) => k === 'n' || b[k] === undefined || b[k] === a[k])) return; } // chưa đổi gì
      const S = Syms.ensure(d); S.ts = list.map((t) => Object.assign({ f: 'arial.ttf', b: '', h: 0, wf: 1, ob: 0, fl: 0, gen: 0 }, t));
      S.cts = (S.ts.find((t) => UP(t.n) === UP(cur)) || S.ts[0]).n;
    },
    /** Đổi kiểu của chữ có sẵn: hệ số rộng, góc nghiêng, soi gương, lộn ngược lấy theo kiểu mới (như AutoCAD) */
    setStyle(d, e, n) {
      const t = Syms.textList(d).find((x) => UP(x.n) === UP(n)); if (!t) return e;
      if (UP(t.n) === 'STANDARD') delete e.style; else e.style = t.n; if (t.wf && t.wf !== 1) e.wf = t.wf; else delete e.wf; if (+t.ob) e.ob = +t.ob; else delete e.ob;
      if (!e.mt && !/\n/.test(e.text || '')) CAD.E.setGen(e, t.gen || 0); return e;
    },
    /** Gán kiểu chữ hiện hành cho chữ mới (tên, hệ số rộng, góc nghiêng). one: chữ một dòng, thuộc tính — theo cả soi gương, lộn ngược của kiểu (chữ nhiều dòng thì không, như AutoCAD) */
    applyText(d, e, one) { const t = Syms.curText(d); if (!t) return e; if (UP(t.n) !== 'STANDARD') e.style = t.n; if (one && t.gen) CAD.E.setGen(e, t.gen); if (t.wf && t.wf !== 1 && !(e.wf && e.wf !== 1)) e.wf = t.wf; if (+t.ob && e.ob == null) e.ob = +t.ob; return e; },
    /* ----- nhóm ----- */
    groups(d) { return (d.syms && d.syms.gr) || []; },
    /** Thêm nhóm: name rỗng → nhóm không tên (*A) */
    addGroup(d, name, ids, desc, sel = true) {
      const S = Syms.ensure(d); const g = { n: name || '*A' + (S.gr.filter((x) => x.un).length + 1), d: desc || '', sel: sel !== false, ids: [...new Set(ids)] }; if (!name) g.un = true;
      S.gr.push(g); return g;
    },
    groupOf(d, name) { return Syms.groups(d).find((g) => UP(g.n) === UP(name)) || null; },
    /** Các nhóm chứa đối tượng id */
    groupsWith(d, id) { return Syms.groups(d).filter((g) => g.ids.includes(id)); },
    removeGroup(d, g) { const S = d.syms; if (!S || !S.gr) return; S.gr = S.gr.filter((x) => x !== g); },
    /** Bỏ id không còn trong bản vẽ và nhóm rỗng */
    prune(d) {
      const S = d.syms; if (!S || !S.gr || !S.gr.length) return;
      const live = new Set(); for (const e of d.model) live.add(e.id); for (const L of d.layouts) for (const e of L.ents) live.add(e.id);
      S.gr = S.gr.map((g) => Object.assign(g, { ids: g.ids.filter((i) => live.has(i)) })).filter((g) => g.ids.length);
    },
    /** Mở rộng danh sách chọn theo nhóm chọn được (PICKSTYLE) */
    expand(d, ids) {
      const G = Syms.groups(d); if (!G.length) return ids;
      const out = new Set(ids); for (const g of G) if (g.sel !== false && g.ids.some((i) => out.has(i))) for (const i of g.ids) if (d.index.has(i)) out.add(i);
      return [...out];
    },
  };
  CAD.Syms = Syms;
})(globalThis.CAD = globalThis.CAD || {});
