/* CADIQQ 2D - Nhiều bản vẽ cùng lúc: mỗi bản vẽ một thẻ (như AutoCAD).
   app.tabs = [{ doc, no, v (khung nhìn), spaceViews, sel, lastPt, lazy, needZoom, xrefBad, shxGen }], app.cur = thẻ đang hiện; app.doc = app.cur.doc.
   Thẻ "lazy": bản vẽ của lần trước, chưa đọc tệp; đọc khi bấm vào. */
(function (CAD) {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const native = window.cadNative || null;
  const { E, G, M } = CAD; const U = (x) => String(x == null ? '' : x).toUpperCase();
  const win = !native || native.platform !== 'linux'; // Linux phân biệt chữ hoa/thường trong đường dẫn
  const samePath = (a, b) => !!a && !!b && (win ? a.replace(/\//g, '\\').toLowerCase() === b.replace(/\//g, '\\').toLowerCase() : a === b);
  const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }, del(k) { try { localStorage.removeItem(k); } catch (e) { /* bỏ qua */ } } };
  const asKey = (d) => d.filePath || 'unsaved-' + d.asId;
  const readAs = async (k) => { if (native && native.autosaveRead) return native.autosaveRead(k); return store.get('cadiqq.as.' + k); };

  Object.assign(CAD.App.prototype, {
    /* ---------- Thẻ ---------- */
    initTabs() { this.freshDoc(this.doc); this.tabs = []; this._docNo = 0; this.cur = this.makeTab(this.doc); this.tabs.push(this.cur); this.bindDoc(this.doc); },
    makeTab(doc, o) { return Object.assign({ doc, no: doc.fileName ? 0 : ++this._docNo }, o); },
    bindDoc(d) { d.on((kind) => { if (this.doc === d && (kind === 'change' || kind === 'layers' || kind === 'reset')) this.onDocChange(); }); },
    tabOf(d) { return this.tabs.find((t) => t.doc === d) || null; },
    tabByPath(p) { return p ? this.tabs.find((t) => samePath(t.doc.filePath, p)) || null : null; },
    /** Tên hiển thị của bản vẽ: tên tệp, hoặc "Drawing2.dxf" khi chưa lưu */
    docName(d) { d = d || this.doc; if (d.fileName) return d.fileName; const t = this.tabOf(d); if (t && !t.no) t.no = ++this._docNo; return `Drawing${t ? t.no : 1}.dxf`; },
    /** Có thay đổi chưa lưu đáng hỏi trước khi đóng */
    hasWork(d) { return !!d.dirty && !!(d.filePath || d.allEntities().length); },
    /** Bản vẽ mới tinh: mở tệp thì dùng luôn thẻ này */
    isBlank(t) { const d = t.doc; return !t.lazy && !d.filePath && !d.fileName && !d.dirty && !d.edit && !d.allEntities().length && !d.undoStack.length; },

    /** Cất trạng thái làm việc của thẻ đang hiện */
    stashTab() {
      const t = this.cur, v = this.view; if (!t) return;
      if (this._asPending) { clearTimeout(this._asT); this.autosave(); }
      t.v = { scale: v.scale, ox: v.ox, oy: v.oy, rot: v.rot, paperFrame: v.paperFrame, history: v.history }; t.spaceViews = this.spaceViews; t.sel = [...this.selection]; t.lastPt = this.lastPt;
    },
    /** Đưa thẻ t lên màn hình */
    showTab(t) {
      if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); // ô đang gõ dở: chốt vào đúng bản vẽ cũ
      if (this.cmd) this.cancel(true);
      $('#modal').classList.add('hidden'); document.querySelectorAll('.pickMenu').forEach((m) => m.remove());
      if (this.cur !== t) this.stashTab();
      const v = this.view, d = t.doc; this.cur = t; this.doc = d; CAD.curDoc = d; v.setDoc(d);
      this.selection.clear(); this.win = null; this.lastPt = t.lastPt || null; this.spaceViews = t.spaceViews || {};
      Object.assign(v, { temp: [], snapMark: null, snapCens: null, rubber: null, selRect: null, hoverGrip: null }); v.highlight.clear();
      Object.assign(v, t.v || { scale: 2, ox: v.w / 2, oy: v.h / 2, rot: CAD.UCS.twist(d), paperFrame: null, history: [] });
      for (const id of t.sel || []) if (d.get(id)) this.selection.add(id);
      if (CAD.GL && CAD.GL.reset) CAD.GL.reset(); // hình GPU dựng theo bản vẽ trước
      if (t.shxGen !== this._shxGen) { t.shxGen = this._shxGen; v.refreshGeometry(); } else v.invalidate();
      if (CAD.SHX && !t.lazy) CAD.SHX.prefetch(d);
      if (t.needZoom && !t.lazy) { t.needZoom = false; v.syncRot(); v.zoomExtents(); }
      this.ui.refreshAll(); this.ui.refreshSpaceTabs(); if (this.ui.refreshEditBar) this.ui.refreshEditBar();
      this.updateTitle(); if (!t.lazy) this.primeUndoLater();
    },
    /** Chuyển sang thẻ t (đọc tệp nếu thẻ chưa nạp). Trả về Promise xong khi bản vẽ đã hiện */
    activateTab(t) {
      if (!t || !this.tabs.includes(t)) return Promise.resolve();
      if (this.loading) { this.print(CAD.t(`Đang mở "${this.loading.name}", chờ xong hoặc bấm Huỷ.`), 'err'); return Promise.resolve(); }
      if (t !== this.cur) this.showTab(t);
      if (t.lazy) return this.enqueue(async () => {
        if (!t.lazy || !this.tabs.includes(t)) return;
        const r = native && native.openFile ? await native.openFile(t.lazy) : null;
        const st = r && !r.needOda && !r.error ? await this.loadDXF(r.data, r.name, r.path, !!r.dwg, { oda: !!r.dwg, tab: t }) : null;
        if (!st) { if (r && r.error) this.print(`Không mở được "${t.doc.fileName}": ${r.error}`, 'err'); this.dropTab(t); }
      });
      this.showXrefBad(); return Promise.resolve();
    },
    showXrefBad() { const t = this.cur; if (t.xrefBad && !this._queued) { const b = t.xrefBad; t.xrefBad = null; this.ui.xrefDialog(b); } },
    stepTab(k) { const n = this.tabs.length; if (n > 1) this.activateTab(this.tabs[(this.tabs.indexOf(this.cur) + k + n) % n]); },
    /** Đặt bản vẽ vừa đọc vào thẻ: thẻ chỉ định, thẻ trống đang hiện, hoặc thẻ mới */
    adoptDoc(d, tab) {
      let t = tab && this.tabs.includes(tab) ? tab : this.isBlank(this.cur) ? this.cur : null;
      this.bindDoc(d);
      if (t) { if (t !== this.cur) this.stashTab(); Object.assign(t, { doc: d, v: null, spaceViews: null, sel: null, lastPt: null, lazy: null, needZoom: false, xrefBad: null }); this.cur = t; }
      else { t = this.makeTab(d, { no: 0 }); this.tabs.splice(this.tabs.indexOf(this.cur) + 1, 0, t); }
      this.showTab(t); return t;
    },
    newTab() { const d = this.freshDoc(new CAD.Doc()); this.bindDoc(d); const t = this.makeTab(d); this.tabs.push(t); this.showTab(t); return t; },
    /** Bản vẽ mới: định dạng lưu, bảng nét in mặc định trong OPTIONS */
    freshDoc(d) { const o = this.opt; if (!o) return d; if (/^DWG:/.test(o.saveFmt)) { d.fileFormat = 'DWG'; d.dwgVer = o.saveFmt.slice(4); } else d.dxfVersion = o.saveFmt; if (o.ctb) d.msPlot = { ctb: o.ctb }; return d; },
    /** Bỏ thẻ, không hỏi */
    dropTab(t) {
      const i = this.tabs.indexOf(t); if (i < 0) return;
      if (t === this.cur) { clearTimeout(this._asT); this._asPending = false; if (this.tabs.length === 1) this.newTab(); else this.showTab(this.tabs[i + 1] || this.tabs[i - 1]); }
      this.tabs.splice(this.tabs.indexOf(t), 1); this.updateTitle();
      if (this.cur.lazy) this.activateTab(this.cur);
    },
    /** Đóng thẻ; bản vẽ chưa lưu thì hỏi. then(): gọi khi đã đóng */
    closeTab(t, then) {
      t = t || this.cur; if (!this.tabs.includes(t)) return;
      if (this.loading || this.saving) { this.print('Đang mở hoặc lưu bản vẽ, chờ xong rồi đóng.', 'err'); return; }
      const fin = () => { this.dropTab(t); if (then) then(); };
      if (t.lazy || !this.hasWork(t.doc)) { fin(); return; }
      if (t !== this.cur) this.showTab(t);
      this.ui.closeDialog(this.docName(t.doc), () => fin(), async () => { const d = t.doc; await this.fileSave(false); if (!d.dirty && this.tabs.includes(t)) fin(); });
    },
    closeAllTabs() { const next = () => { if (this.tabs.length > 1 || !this.isBlank(this.cur)) this.closeTab(this.cur, next); }; next(); },
    /** Vẽ lại hàng thẻ (chỉ khi có gì đổi) và ghi danh sách bản vẽ đang mở */
    renderTabs() {
      const root = $('#docTabs'); if (!root || !this.tabs) return;
      const L = this.tabs.map((t) => ({ t, n: this.docName(t.doc), dirty: !!t.doc.dirty, on: t === this.cur, p: t.doc.filePath || '' }));
      const sig = JSON.stringify(L.map((x) => [x.n, x.dirty, x.on, x.p])); if (sig === this._tabSig && root.children.length) return; this._tabSig = sig;
      root.innerHTML = '';
      const mk = (tag, cls, txt) => { const e = document.createElement(tag); e.className = cls; if (txt != null) e.textContent = txt; return e; };
      for (const x of L) {
        const b = mk('div', 'dtab' + (x.on ? ' active' : '')); b.title = x.p || x.n; b.setAttribute('data-noi18n', '');
        const c = mk('button', 'dtabX', '×'); c.title = CAD.t('Đóng bản vẽ (Ctrl+W)'); c.addEventListener('click', (ev) => { ev.stopPropagation(); this.closeTab(x.t); });
        b.append(mk('span', 'dtabN', x.n + (x.dirty ? ' *' : '')), c);
        b.addEventListener('click', () => { this.activateTab(x.t); this.focusCanvas(); });
        b.addEventListener('mousedown', (ev) => { if (ev.button === 1) ev.preventDefault(); });
        b.addEventListener('auxclick', (ev) => { if (ev.button === 1) { ev.preventDefault(); this.closeTab(x.t); } });
        root.append(b);
      }
      const add = mk('button', 'dtabAdd', '+'); add.title = CAD.t('Bản vẽ mới'); add.setAttribute('data-noi18n', ''); add.addEventListener('click', () => { this.runCommand('NEW'); this.focusCanvas(); }); root.append(add);
      const on = root.querySelector('.active'); if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      this.saveSession();
    },

    /* ---------- Mở tệp lần lượt ---------- */
    /** Chạy việc mở tệp nối đuôi nhau: nhiều tệp tới cùng lúc không chen nhau */
    enqueue(fn) {
      this._queued = (this._queued || 0) + 1;
      const p = (this._queue || Promise.resolve()).then(async () => { this.xrefJob = null; try { await fn(); if (this.xrefJob) await this.xrefJob; } catch (e) { console.error(e); this.print(String((e && e.message) || e), 'err'); } finally { if (--this._queued === 0) this.showXrefBad(); } });
      this._queue = p; return p;
    },
    openPaths(paths) { let p = Promise.resolve(); for (const x of paths) p = this.enqueue(() => this.gotoOpen(x) ? null : this.openNative(x)); return p; },
    openFiles(files) {
      let p = Promise.resolve();
      for (const f of files) p = this.enqueue(async () => { const path = native && native.pathOf ? native.pathOf(f) : null; if (this.gotoOpen(path)) return; await this.loadDXF(await f.arrayBuffer(), f.name, path); });
      return p;
    },
    /** Tệp đang mở sẵn ở một thẻ: chuyển tới thẻ đó */
    gotoOpen(p) {
      const t = this.tabByPath(p); if (!t) return false;
      if (t !== this.cur) this.showTab(t);
      if (t.lazy) this.activateTab(t); else this.print(`"${this.docName(t.doc)}" đang mở sẵn.`);
      return true;
    },

    /* ---------- Tự lưu và khôi phục ---------- */
    saveSession() {
      if (!this._sessOk) return;
      const L = this.tabs.filter((t) => !this.isBlank(t)); const keys = L.map((t) => asKey(t.doc));
      store.set('cadiqq.session', JSON.stringify({ active: L.indexOf(this.cur), keys }));
      if (!native) try { const last = store.get('cadiqq.asLast'); for (const k of Object.keys(localStorage)) if (k.startsWith('cadiqq.as.') && !keys.includes(k.slice(10)) && k.slice(10) !== last) store.del(k); } catch (e) { /* bỏ qua */ }
    },
    autosave() {
      this._asPending = false; const d = this.doc;
      if (this.loading || !this.cur || this.cur.lazy || this.isBlank(this.cur)) return; // đang nạp file: afterLoad hẹn lại
      const key = asKey(d);
      // bản vẽ mở từ file, chưa sửa: file trên đĩa chính là bản lưu → chỉ ghi đường dẫn (khởi động lại thì mở lại file).
      // Ghi cả bản vẽ thì phải JSON hoá hàng chục MB trên luồng chính ngay sau khi mở file (khựng ~0,5 s khi đang phóng/kéo)
      if (!d.dirty && d.filePath && native && native.autosave && native.openFile) { native.autosave(key, JSON.stringify({ name: d.fileName, path: d.filePath, ref: 1, t: Date.now() })).catch(() => { /* bỏ qua */ }); this.saveSession(); return; }
      if (d.allEntities().length >= 200000) return;
      if (this.opt && !this.opt.asOn) { this.saveSession(); return; } // OPTIONS tắt tự lưu
      let json; try { json = JSON.stringify({ name: d.fileName, path: d.filePath, id: d.asId, s: d.state(), dirty: d.dirty, fmt: [d.fileFormat, d.dwgVer, d.dxfVersion], t: Date.now() }); } catch (e) { return; }
      if (native && native.autosave) native.autosave(key, json).catch(() => { /* bỏ qua */ });
      else if (store.set('cadiqq.as.' + key, json)) store.set('cadiqq.asLast', key);
      this.saveSession();
    },
    /** Dựng thẻ (chưa hiện) từ một bản tự lưu; null: không có gì để khôi phục */
    tabFromSave(raw) {
      let a, s; try { a = JSON.parse(raw); } catch (e) { return null; } if (!a || this.tabByPath(a.path)) return null;
      const d = new CAD.Doc(); let t;
      if (a.ref) { if (!native || !native.openFile || !a.path) return null; d.fileName = a.name; d.filePath = a.path; t = this.makeTab(d, { lazy: a.path }); }
      else {
        try { s = JSON.parse(a.s); } catch (e) { return null; }
        if (!((s.model || s.entities || []).length + (s.layouts || []).length)) return null;
        if (a.id && this.tabs.some((x) => x.doc.asId === a.id)) return null;
        try { d.load(s); } catch (e) { return null; }
        d.fileName = a.name; d.filePath = a.path; d.dirty = !!a.dirty; if (a.id) d.asId = a.id; if (a.fmt) [d.fileFormat, d.dwgVer, d.dxfVersion] = a.fmt;
        else if (/\.dwg$/i.test(a.path || '')) d.fileFormat = 'DWG';
        t = this.makeTab(d, { needZoom: true });
        this.print(`Đã khôi phục bản tự lưu "${a.name || 'Drawing' + t.no + '.dxf'}" (${d.model.length} đối tượng).`, 'ok');
      }
      this.bindDoc(d); return t;
    },
    /** Khôi phục các bản vẽ của lần trước lúc khởi động. force (lệnh RECOVER): lấy lại bản có thay đổi chưa lưu */
    async restoreAutosave(force) {
      if (!this._oldSess) { try { this._oldSess = JSON.parse(store.get('cadiqq.session') || 'null'); } catch (e) { /* bỏ qua */ } this._oldSess = this._oldSess || { active: -1, keys: null }; }
      const done = () => { this._sessOk = true; this._tabSig = null; this.renderTabs(); };
      // Khởi động lại sau khi trang bị dừng đột ngột: không tự khôi phục (có thể chính bản tự lưu làm dừng)
      if (!force && /[?&]safe=1/.test(location.search)) {
        this.print('CADIQQ vừa bị dừng đột ngột và đã khởi động lại. Bản tự lưu vẫn được giữ: gõ RECOVER để khôi phục.', 'err');
        const why = (/[?&]why=([^&]*)/.exec(location.search) || [])[1];
        const W = { oom: 'hết bộ nhớ', gone: 'giao diện đã dừng khi cửa sổ bị ẩn', crashed: 'lỗi trong trang', 'abnormal-exit': 'thoát bất thường', killed: 'bị hệ thống dừng', 'launch-failed': 'không khởi động được' };
        if (why) this.print(`Lý do: ${CAD.t(W[why] || decodeURIComponent(why))}. Chi tiết ghi trong crash.log (thư mục dữ liệu CADIQQ).`, 'err');
        done(); return;
      }
      const withFile = !force && /[?&]open=1/.test(location.search); // mở kèm file: chỉ lấy lại bản có thay đổi chưa lưu, không chiếm màn hình
      if (!force) await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))); // cửa sổ hiện ngay, bản tự lưu nạp sau
      const old = this._oldSess; const got = []; let act = null;
      const latest = async () => { try { return (native && native.autosaveLatest ? await native.autosaveLatest() : store.get('cadiqq.as.' + store.get('cadiqq.asLast'))) || store.get('cadiqq.autosave'); } catch (e) { return null; } };
      const add = (raw, i) => {
        if (!raw) return; const isRef = /"ref":1[,}]/.test(raw.slice(-60)); if (isRef && (force || withFile || (this.opt && !this.opt.restore))) return;
        const t = this.tabFromSave(raw); if (!t) return; this.tabs.push(t); got.push(t); if (i === old.active) act = t;
      };
      for (const [i, k] of (old.keys || []).entries()) { let raw = null; try { raw = await readAs(k); } catch (e) { /* bỏ qua */ } add(raw, i); }
      if (!got.length && (force || !old.keys)) add(await latest(), old.active); // bản cũ chưa có danh sách phiên, hoặc RECOVER sau khi đóng nhầm
      if (!force) done(); else { this._tabSig = null; this.renderTabs(); }
      if (!got.length) { if (force) this.print('Không có thay đổi chưa lưu để khôi phục.', 'err'); return; }
      if (withFile) return;
      const c = this.cur; if (force) { await this.activateTab(got[0]); return; }
      if (!this.isBlank(c) || this.loading || this._queued) return; // đã mở / vẽ gì đó trong lúc chờ
      this.tabs.splice(this.tabs.indexOf(c), 1); this._tabSig = null; await this.activateTab(act || got[0]);
    },

    /* ---------- Sao chép giữa các bản vẽ ---------- */
    /** at: điểm gốc (COPYBASE); không có thì góc dưới trái của khung bao */
    copyClip(at) {
      const ids = [...this.selection]; if (!ids.length) return; const d = this.doc;
      const ents = ids.map((id) => CAD.Curves.unaf(E.clone(d.get(id))));
      let b = G.bboxEmpty(); ents.forEach((e) => { b = G.bboxUnion(b, E.bbox(e, d)); });
      const sel = new Set(ids); this.clip = { ents, ids, cons: CAD.Cons.worldCons(d).filter((c) => c.r.every((r) => sel.has(r[0]))), base: at ? G.copy(at) : { x: b.minx, y: b.miny }, from: d, u: CAD.Units.here(d), defs: clipDefs(d, ents) };
      this.print(`Đã sao chép ${ents.length} đối tượng vào bộ nhớ tạm.`);
    },
    /** Đối tượng để dán vào bản vẽ hiện hành; dán sang bản vẽ khác: thêm khối, layer, kiểu còn thiếu (bản đích giữ định nghĩa trùng tên) */
    clipEnts(clip) {
      if (clip.from === this.doc) return clip.ents; const d = this.doc; clipImport(d, clip.defs);
      return clip.ents.map((e) => { const x = E.clone(e); delete x.assoc; if (x.type === 'dim' && !x.dst && clip.defs.dimCur) x.dst = clip.defs.dimCur; return x; });
    },
  });

  function clipDefs(d, ents) {
    const blocks = {}, lay = new Set();
    const visit = (list) => { for (const e of list) { if (e.layer) lay.add(U(e.layer)); if (e.type === 'dim' && e.ov) for (const f of ['dimblk', 'dimblk1', 'dimblk2']) { const k = U(e.ov[f]), b = d.blocks[k]; if (b && !blocks[k]) { blocks[k] = JSON.parse(JSON.stringify(b)); visit(b.ents || []); } } if (e.type === 'insert') { const k = U(e.name), b = d.blocks[k]; if (b && !blocks[k]) { blocks[k] = JSON.parse(JSON.stringify(b)); if (b.dynOf && d.blocks[U(b.dynOf)] && !blocks[U(b.dynOf)]) { blocks[U(b.dynOf)] = JSON.parse(JSON.stringify(d.blocks[U(b.dynOf)])); visit(b.ents.concat(d.blocks[U(b.dynOf)].ents)); } else visit(b.ents || []); } } } };
    visit(ents); const S = d.syms, used = [ents, ...Object.values(blocks).map((b) => b.ents || [])].flat();
    const pick = (L, ty, f) => { const n = new Set(used.filter((e) => ty.includes(e.type) && e[f]).map((e) => U(e[f]))); return JSON.parse(JSON.stringify((L || []).filter((x) => n.has(U(x.n))))); };
    const dims = used.some((e) => e.type === 'dim'); const DL = dims ? CAD.Syms.dimList(d) : null;
    return { u: CAD.Units.of(d), blocks, layers: JSON.parse(JSON.stringify(d.layers.filter((l) => lay.has(U(l.name))))), ts: pick(S && S.ts, ['text', 'attdef'], 'style'),
      ds: dims ? JSON.parse(JSON.stringify(DL.list.filter((x) => U(x.n) === U(DL.cur) || used.some((e) => e.type === 'dim' && U(e.dst) === U(x.n))).map((x) => Object.assign({ g: [] }, (S && S.ds || []).find((y) => U(y.n) === U(x.n)), { n: x.n, p: x.p })))) : [], dimCur: dims ? DL.cur : null };
  }
  function clipImport(d, D) {
    for (const [k, b] of Object.entries(D.blocks)) if (!d.blocks[k]) d.blocks[k] = CAD.Units.stamp(d, JSON.parse(JSON.stringify(b)), D.u == null ? CAD.Units.of(d) : D.u);
    for (const l of D.layers) if (!d.layer(l.name)) d.layers.push(Object.assign({}, l));
    const add = (f, L) => { if (!L.length) return; const S = CAD.Syms.ensure(d); for (const x of L) if (!S[f].some((y) => U(y.n) === U(x.n))) S[f].push(JSON.parse(JSON.stringify(x))); };
    add('ts', D.ts); if (D.ds.length > 1 || (D.ds[0] && U(D.ds[0].n) !== 'STANDARD') || d.syms) add('ds', D.ds);
    d.blockVer = (d.blockVer || 0) + 1;
  }
  CAD.Clip = { defs: clipDefs, import: clipImport };
  void M;
})(globalThis.CAD = globalThis.CAD || {});
