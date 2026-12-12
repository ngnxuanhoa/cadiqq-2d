/* CADIQQ - Mô hình bản vẽ: đối tượng, layer, hoàn tác/làm lại */
(function (CAD) {
  'use strict';
  const G = CAD.G, E = CAD.E;

  class Doc {
    constructor() { this.listeners = []; this.reset(); if (!CAD.curDoc) CAD.curDoc = this; }

    reset() {
      this.model = []; this.layouts = []; this.space = 'MODEL'; this.vpId = null;
      this.blocks = {}; this.blockVer = 0; this.edit = null;
      this.layers = [{ name: '0', color: 7, lt: 'CONTINUOUS', lw: 0.25, on: true, frozen: false, locked: false, plot: true }];
      this.curLayer = '0';
      this.curColor = 'BYLAYER'; this.curLt = 'BYLAYER'; this.curLw = -1;
      this.dimStyle = Object.assign({}, CAD.DEFAULT_DIMSTYLE);
      this.ltscale = 1;
      this.textH = 2.5;
      this.nextId = 1;
      this.undoStack = []; this.redoStack = [];
      this.dirty = false;
      this.fileName = null; this.filePath = null; this.dxfVersion = 'R2018'; this.fileFormat = 'DXF'; this.dwgVer = 'ACAD2018';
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
      let b = G.bboxEmpty();
      for (const e of this.model) { if (onlyVisible && !this.isVisible(e)) continue; const eb = E.bbox(e, this); if (G.bboxValid(eb)) b = G.bboxUnion(b, eb); }
      return b;
    }

    on(fn) { this.listeners.push(fn); }
    emit(kind) { this.rev = (this.rev || 0) + 1; for (const f of this.listeners) f(kind, this); } // rev: phiên bản để chỉ mục không gian tự đồng bộ

    /* ----- Layer ----- */
    layer(name) { // tra theo bảng (gọi rất nhiều lần khi vẽ); dựng lại khi danh sách layer đổi hoặc tra trượt
      const k = String(name).toUpperCase(), L = this.layers;
      if (this._lmap && this._lsrc === L && this._llen === L.length) { const l = this._lmap.get(k); if (l && l.name.toUpperCase() === k) return l; }
      const m = new Map(); for (const l of L) { const u = l.name.toUpperCase(); if (!m.has(u)) m.set(u, l); }
      this._lmap = m; this._lsrc = L; this._llen = L.length;
      return m.get(k);
    }
    ensureLayer(name, props) {
      let l = this.layer(name);
      if (!l) { l = Object.assign({ name, color: 7, lt: 'CONTINUOUS', lw: -3, on: true, frozen: false, locked: false, plot: true }, props || {}); this.layers.push(l); }
      return l;
    }
    layerOf(e) { return this.layer(e.layer) || this.layers[0]; }
    isVisible(e) { const l = this.layerOf(e); return l.on && !l.frozen; }
    isEditable(e) { const l = this.layerOf(e); return l.on && !l.frozen && !l.locked && !this.isLockedByEdit(e); }
    /** REFEDIT: đối tượng ngoài tập làm việc bị khoá */
    isLockedByEdit(e) {
      const ed = this.edit; if (!ed || ed.kind !== 'REFEDIT' || e.id == null) return false;
      if (this._othSrc !== ed.others) { this._othSrc = ed.others; this._oth = new Set(ed.others); }
      return this._oth.has(e.id);
    }
    /** Hiển thị mờ: ngoài tập REFEDIT, hoặc bị ẩn ở trạng thái hiển thị đang sửa (Block Editor) */
    isDimmed(e) {
      const ed = this.edit; if (!ed || e.id == null) return false;
      if (ed.kind === 'REFEDIT') return this.isLockedByEdit(e);
      const st = CAD.Blocks && CAD.Blocks.editVis(this); return !!(st && e.bk && st.hide && st.hide.includes(e.bk));
    }
    colorOf(e) {
      if (this.edit && this.isDimmed(e)) return '#4b525c';
      let c = e.color;
      if (c === 'BYLAYER' || c == null) c = this.layerOf(e).color;
      if (typeof c === 'string' && c[0] === '#') return c;
      return CAD.ACI[Math.abs(c) || 7] || '#ffffff';
    }
    aciOf(e) { const c = e.color; return (c === 'BYLAYER' || c == null) ? Math.abs(this.layerOf(e).color) : c; }
    ltOf(e) { const t = e.lt && e.lt !== 'BYLAYER' ? e.lt : this.layerOf(e).lt; return (t || 'CONTINUOUS').toUpperCase(); }
    lwOf(e) { let w = e.lw == null || e.lw === -1 ? this.layerOf(e).lw : e.lw; if (w == null || w < 0) w = 0.25; return w; }

    /* ----- Đối tượng ----- */
    get(id) { return this.index.get(id); }
    add(e, silent) {
      if (!e.id) e.id = this.nextId++;
      if (!e.layer) e.layer = this.curLayer;
      if (e.color === undefined) e.color = this.curColor;
      if (e.lt === undefined) e.lt = this.curLt;
      if (e.lw === undefined) e.lw = this.curLw;
      this.ensureLayer(e.layer);
      this.entities.push(e); this.index.set(e.id, e);
      this.dirty = true;
      if (!silent) this.emit('change');
      return e;
    }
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
    rebuildIndex() { this.index = new Map(this.entities.map((e) => [e.id, e])); }

    /* ----- Hoàn tác ----- */
    state() {
      return JSON.stringify({ model: this.model, layouts: this.layouts, space: this.space, blocks: this.blocks, layers: this.layers, curLayer: this.curLayer, dimStyle: this.dimStyle, ltscale: this.ltscale, nextId: this.nextId, textH: this.textH, edit: this.edit });
    }
    load(json) {
      const s = typeof json === 'string' ? JSON.parse(json) : json;
      this.model = s.model || s.entities || []; this.layouts = s.layouts || []; this.space = s.space && this.layouts.some((l) => l.name === s.space) ? s.space : 'MODEL'; this.layers = s.layers; this.blocks = s.blocks || {}; this.blockVer = (this.blockVer || 0) + 1; this.curLayer = s.curLayer;
      this.dimStyle = Object.assign({}, CAD.DEFAULT_DIMSTYLE, s.dimStyle || {}); this.ltscale = s.ltscale || 1;
      this.nextId = s.nextId || (this.allEntities().reduce((m, e) => Math.max(m, e.id || 0), 0) + 1);
      this.textH = s.textH || 2.5; this.edit = s.edit || null;
      this.rebuildIndex();
    }
    /** Ghi điểm khôi phục trước mỗi thay đổi */
    checkpoint(label) {
      this.undoStack.push({ label, s: this.state() });
      if (this.undoStack.length > 200) this.undoStack.shift();
      this.redoStack = [];
    }
    undo() {
      const u = this.undoStack.pop(); if (!u) return null;
      this.redoStack.push({ label: u.label, s: this.state() });
      this.load(u.s); this.dirty = true; this.emit('change'); this.emit('layers'); return u.label;
    }
    redo() {
      const r = this.redoStack.pop(); if (!r) return null;
      this.undoStack.push({ label: r.label, s: this.state() });
      this.load(r.s); this.dirty = true; this.emit('change'); this.emit('layers'); return r.label;
    }

    extents(onlyVisible = true) {
      let b = G.bboxEmpty();
      const L = this.curLayout(); if (L && !this.vpId) b = { minx: 0, miny: 0, maxx: L.w, maxy: L.h };
      for (const e of this.entities) { if (onlyVisible && !this.isVisible(e)) continue; const eb = E.bbox(e, this); if (G.bboxValid(eb)) b = G.bboxUnion(b, eb); }
      return b;
    }
  }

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
})(globalThis.CAD = globalThis.CAD || {});
