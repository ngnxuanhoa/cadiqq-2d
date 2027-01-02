/* CADIQQ - Bộ điều khiển chính: chạy lệnh, chuột/bàn phím, chọn đối tượng, tệp tin */
(function (CAD) {
  'use strict';
  const G = CAD.G, E = CAD.E, M = CAD.M, C = CAD.Commands;
  const $ = (s) => document.querySelector(s);
  const native = window.cadNative || null; // cầu nối Electron (preload.js)
  /** Đời DWG mã riêng ghi được → mã phiên bản truyền cho CAD.DWG.write */
  const DWG_OWN = { ACAD2000: 'AC1015', ACAD2004: 'AC1018', ACAD2007: 'AC1021', ACAD2010: 'AC1024', ACAD2013: 'AC1027', ACAD2018: 'AC1032' };
  /** Mở DWG đời nào thì lưu lại đời nào (R13/R14 → 2000: đời gần nhất mà mã riêng ghi được) */
  const DWG_SAVE = { AC1012: 'ACAD2000', AC1014: 'ACAD2000', AC1015: 'ACAD2000', AC1018: 'ACAD2004', AC1021: 'ACAD2007', AC1024: 'ACAD2010', AC1027: 'ACAD2013', AC1032: 'ACAD2018' };

  const dxfName = (v) => `AutoCAD ${v === 'R12' ? v : String(v || 'R2018').slice(1)} DXF`;

  class App {
    constructor() {
      this.doc = new CAD.Doc(); CAD.curDoc = this.doc;
      this.view = new CAD.View($('#canvas'), this.doc); this.setupShx(); this.fontsReady = this.scanFonts(); this.setupImages();
      this.selection = this.view.selection;
      CAD.Spatial.onLate = (ix) => { if (ix.doc === this.doc) this.view.invalidate(); }; // rà soát nền tìm thấy thay đổi chưa được báo: vẽ lại
      this.ui = new CAD.UI(this);
      this.view.onVportView = () => { this.updateTitle(); clearTimeout(this._vpT); this._vpT = setTimeout(() => this.ui.refreshProps(), 120); };
      this.cmd = null; this.req = null; this.lastCmd = null; this.lastPt = null;
      this.prec = 4; this.snapSpacing = 10; this.polarInc = 15;
      this.tog = { grid: true, snap: false, ortho: false, polar: true, osnap: true, lwt: false, dyn: true, infer: false };
      this.osnapModes = new Set(['end', 'mid', 'cen', 'qua', 'int', 'per', 'node', 'ins']);
      this.cmdHist = []; this.histIdx = -1;
      this.clip = null;
      this.mouse = { sx: 0, sy: 0, w: { x: 0, y: 0 }, eff: { x: 0, y: 0 } };
      this.opt = CAD.Options.clean({}); this.loadSettings(); CAD.Options.apply(this);
      this._shxGen = 0; this.initTabs();
      this.bindEvents();
      this.ui.init();
      this.initLang();
      this.applyToggles();
      this.setPrompt();
      this.restoreAutosave();
      setTimeout(() => this.warmWorker(), 3000);
      this.print('CADIQQ 2D sẵn sàng. Gõ lệnh (vd: L, C, REC, TR, DLI) hoặc HELP để xem danh sách lệnh.', 'ok');
    }

    /** Song ngữ: nút VI/EN, menu Electron, vẽ lại canvas */
    initLang() {
      const I = CAD.I18N; if (!I) return;
      const btn = $('#langBtn'); const mark = () => { if (btn) btn.dataset.lang = I.lang; };
      if (btn) btn.addEventListener('click', () => { this.setLang(I.lang === 'en' ? 'vi' : 'en'); this.focusCanvas(); });
      I.onChange(() => { mark(); this.syncKeys(); if (native && native.setLang) native.setLang(I.lang); this.ui.refreshAll(); this.setPrompt(); this.view.render(); });
      mark(); if (native && native.setLang) native.setLang(I.lang);
      this.firstRunOda();
    }
    /** Lần đầu chạy bản cài đặt: mời đặt CADIQQ làm ứng dụng mặc định cho DWG/DXF (DWG đã đọc/ghi bằng mã riêng, ODA chỉ là dự phòng) */
    async firstRunOda() {
      if (!native || !native.odaStatus) return;
      let asked = null; try { asked = localStorage.getItem('cadiqq.odaAsked'); } catch (e) { /* bỏ qua */ }
      if (asked) return;
      try { localStorage.setItem('cadiqq.odaAsked', '1'); } catch (e) { /* bỏ qua */ }
      if (native.assocStatus) { const a = await native.assocStatus(); if (a.supported && a.packaged && !a.isDefault) this.ui.assocDialog(a); }
    }
    setLang(l) {
      const I = CAD.I18N; if (!I) return; I.setLang(l);
      this.print(I.lang === 'en' ? 'Đã chuyển sang tiếng Anh.' : 'Đã chuyển sang tiếng Việt.', 'ok');
    }

    /* ================= API cho lệnh ================= */
    /** Chuyển không gian Model ↔ Layout (nhớ khung nhìn màn hình riêng cho từng không gian) */
    /** Bắt đầu sửa mô hình trong khung nhìn vp (đang ở layout) */
    enterVport(vp) {
      const d = this.doc; if (!d.isPaper() || !vp || vp.type !== 'vport') return;
      if (d.vpId) this.exitVport(true);
      this.selection.clear(); d.setVport(vp.id); this.view.enterVport();
      this.ui.refreshAll(); this.view.redraw();
      this.print(`Sửa trong khung nhìn ${CAD.Layout.scaleLabel(vp.scale)}${vp.locked ? ' (khoá: lăn chuột thu phóng tờ giấy)' : ' (lăn chuột/kéo giữa đổi vùng nhìn; khoá khung nhìn để giữ tỉ lệ)'}. Nhấp đúp ra ngoài khung hoặc gõ PS để về giấy.`, 'ok');
    }
    exitVport(quiet) {
      const d = this.doc; if (!d.vpId && !this.view.paperFrame) return;
      this.selection.clear(); d.setVport(null); this.view.exitVport(); this.ui.refreshAll();
      if (!quiet) this.print('Về không gian giấy.');
    }
    setSpace(name) {
      const d = this.doc, v = this.view; this.spaceViews = this.spaceViews || {};
      if (d.vpId || v.paperFrame) this.exitVport(true);
      this.spaceViews[d.space] = { s: v.scale, ox: v.ox, oy: v.oy, r: v.rot };
      this.selection.clear(); d.setSpace(name); v.rot = CAD.UCS.twist(d);
      if (d.isPaper()) CAD.Commands.vars.lastLayout = d.space;
      const sv = this.spaceViews[d.space];
      if (sv && (sv.r || 0) === v.rot) { v.scale = sv.s; v.ox = sv.ox; v.oy = sv.oy; v.invalidate(); } else v.zoomExtents();
      this.ui.refreshSpaceTabs(); this.ui.refreshAll(); this.updateTitle();
    }
    /** Phần của các kiểu chữ quyết định hình chữ đã vẽ (phông, góc nghiêng, viết dọc): đổi thì phải dựng lại hình dù đối tượng không đổi */
    textSig() { return ((this.doc.syms && this.doc.syms.ts) || []).map((t) => [t.n, t.f, t.b, t.ob, (t.fl || 0) & 4, t.fam ? [t.fam.n, +!!t.fam.b, +!!t.fam.i].join(':') : ''].join('|')).join('\n'); }
    restyled(sig) { if (this.textSig() === sig) return; if (CAD.SHX) CAD.SHX.prefetch(this.doc); this.view.refreshGeometry(); }
    commit(label, fn) {
      const ts = this.textSig(), cs = CAD.Cons.before(this.doc), bv = this.doc.blockVer, lb = CAD.Leader ? CAD.Leader.before(this.doc) : null, inf = CAD.Infer.before(this.doc, label, this.tog.infer);
      this.doc.checkpoint(label); this.doc.touch(this.selection); const r = fn(); CAD.Xline.tidy(this.doc); this.doc.touch(this.selection); if (lb) CAD.Leader.after(this.doc, lb); // đối tượng đang chọn: báo chỉ mục xét lại
      const q = CAD.Cons.after(this.doc, cs, label); if (this.doc.blockVer !== bv) { const n = CAD.Cons.refresh(this.doc); if (n) this.print(CAD.t(`${n} ràng buộc hình học đã bỏ (đối tượng bị xoá hoặc đổi cấu trúc).`)); }
      if (q && q.failed) this.print('Không giải được ràng buộc hình học với thay đổi này: hình được trả về như trước.', 'err');
      if (q && q.dropped) this.print(CAD.t(`${q.dropped} ràng buộc hình học đã bỏ (đối tượng bị xoá hoặc đổi cấu trúc).`));
      if (inf) { const n = CAD.Infer.after(this.doc, inf, label); if (n && CAD.vars.consBar === false) this.print(CAD.t(`Đã tự gắn ${n} ràng buộc.`)); }
      const a = CAD.Hatch.updateAssoc(this.doc); if (a.dropped) this.print(CAD.t(`${a.dropped} mặt cắt đã bỏ liên kết (không dò lại được đường bao).`));
      this.restyled(ts); this.doc.dirty = true; this.doc.emit('change'); return r;
    }
    /** Nạp mẫu mặt cắt từ (các) file .pat */
    loadPatFiles(files) {
      for (const f of files) f.text().then((txt) => {
        const added = CAD.Hatch.addPatterns(CAD.Hatch.parsePat(txt), f.name);
        if (added.length) this.print(CAD.t(`Đã nạp ${added.length} mẫu từ ${f.name}: ${added.slice(0, 40).join(', ')}${added.length > 40 ? '…' : ''}`));
        else this.print(CAD.t(`Không có mẫu mới nào trong ${f.name}.`), 'err');
        this.ui.refreshAll();
      });
    }
    /** Ảnh gắn ngoài: nạp nền theo đường dẫn; xong thì vẽ lại. Tệp thiếu báo một lần cho mỗi bản vẽ */
    setupImages() {
      if (!CAD.Image) return;
      CAD.Image.setLoader(async (p, doc) => (native && native.imageRead ? native.imageRead(p, doc.filePath || '') : null), (r, doc) => {
        clearTimeout(this._imgT); this._imgT = setTimeout(() => { if (this.doc === doc) this.view.refreshGeometry(); this.reportImages(doc); }, 30);
      }, () => { if (!this._pdfT) this._pdfT = requestAnimationFrame(() => { this._pdfT = 0; if (this.view) { this.view.rev++; this.view.redraw(); } }); });
    }
    loadImages(d) { if (!CAD.Image) return; const L = CAD.Image.list(d); for (const q of L) CAD.Image.get(q.es[0], d); if (L.length) this.reportImages(d); }
    reportImages(d) {
      const L = CAD.Image.list(d).map((q) => [q, CAD.Image.get(q.es[0], d)]); if (L.some(([, r]) => r.st === 'wait')) return; const key = L.map(([q, r]) => q.path + r.st + (r.pass && !r.skip ? '?' : '')).join('|'); if (d._imgRep === key) return; Object.defineProperty(d, '_imgRep', { value: key, writable: true, configurable: true, enumerable: false });
      const miss = L.filter(([, r]) => r.st === 'miss').map(([q]) => CAD.Image.nameOf(q.path)), lock = L.filter(([, r]) => r.pass && !r.skip), bad = L.filter(([, r]) => r.st === 'bad' && !r.pass).map(([q]) => CAD.Image.nameOf(q.path));
      if (miss.length) this.print(`Không tìm thấy tệp ảnh: ${miss.join(', ')}. Chép ảnh vào cùng thư mục với bản vẽ, hoặc dùng lệnh IMAGERELOAD để chỉ tới tệp.`, 'err'); if (bad.length) this.print(`Không giải mã được ảnh: ${bad.join(', ')} (chỉ hiện khung).`, 'err');
      if (lock.length) this.unlockPdfs(lock.map(([q, r]) => [CAD.Image.nameOf(q.path), r]), d).then((l) => { if (l.length) this.print(`PDF có mật khẩu, chưa mở: ${l.join(', ')}. Dùng lệnh IMAGERELOAD để nhập lại mật khẩu.`, 'err'); });
    }
    /** Hỏi mật khẩu từng PDF đang khoá; mật khẩu đúng được thử luôn cho các tệp còn lại → tên các tệp chưa mở */
    async unlockPdfs(L, d) {
      const I = CAD.Image, left = []; let n = 0; if (this._askPass) { this._askMore = true; return left; } this._askPass = true; // tệp nạp xong trong lúc đang hỏi: hỏi tiếp sau
      try { for (const [name, r] of L) { if (await I.unlock(r)) { n++; continue; } let bad = false, pw; while (this.doc === d && (pw = await this.ui.pdfPassDialog(name, bad))) { if (await I.unlock(r, pw)) { n++; break; } bad = true; } if (r.pass) { r.skip = true; left.push(name); } } } finally { this._askPass = false; if (this._askMore) { this._askMore = false; d._imgRep = null; setTimeout(() => this.reportImages(this.doc), 0); } }
      if (this.doc !== d) d._imgRep = null; else if (n) { for (const q of I.list(d)) I.get(q.es[0], d); this.view.refreshGeometry(); } return left;
    }
    /** Chọn tệp ảnh. each: gắn ảnh mới; không: bổ sung tệp thiếu (khớp theo tên) */
    pickImages(attach) {
      const inp = document.createElement('input'); inp.type = 'file'; inp.accept = attach === 'pdf' ? '.pdf' : attach ? 'image/*,.tif,.tiff,.bmp' : 'image/*,.tif,.tiff,.bmp,.pdf'; inp.multiple = !attach;
      inp.addEventListener('change', () => { if (!inp.files.length) return; if (attach) this.attachImage(inp.files[0]); else this.relinkImages([...inp.files]); }); inp.click();
    }
    async attachImage(f) {
      const d = this.doc, I = CAD.Image, u8 = new Uint8Array(await f.arrayBuffer()), at = (native && native.pathOf && native.pathOf(f)) || '', info = I.sizeOf(u8);
      if (I.isPdf(u8)) { // PDF gắn ngoài
        const p = CAD.Xref.relPath(d.filePath, at) || at || f.name, r = await I.put(p, d, { data: u8, name: f.name, path: at }); if (this.doc !== d) return; if (r.pass) { await this.unlockPdfs([[f.name, r]], d); if (this.doc !== d) return; if (r.pass) { this.print(`Tệp PDF "${f.name}" có mật khẩu, chưa gắn.`, 'err'); return; } } if (r.st !== 'ok') { this.print(`Không đọc được tệp PDF "${f.name}".`, 'err'); return; }
        this.pdffile = { path: p, pdf: r.pdf }; this.runCommand('PDFATTACH'); this.focusCanvas(); return;
      }
      if (!info || !(info.w > 0 && info.h > 0)) { this.print(`Không đọc được ảnh "${f.name}".`, 'err'); return; } const rel = CAD.Xref.relPath(d.filePath, at), path = rel || at || f.name; await I.put(path, d, { data: u8, name: f.name, path: at }); if (this.doc !== d) return;
      this.imgfile = { path, info }; this.runCommand('IMAGEATTACH'); this.focusCanvas();
    }
    async relinkImages(files) {
      const d = this.doc, I = CAD.Image, U = (s) => I.nameOf(s).toUpperCase(), L = I.list(d), need = L.filter((q) => I.get(q.es[0], d).st !== 'ok'); let n = 0; const ch = [];
      for (const f of files) {
        let t = L.filter((q) => U(q.path) === U(f.name)); if (!t.length && files.length === 1 && need.length === 1) t = need; const u8 = new Uint8Array(await f.arrayBuffer()), at = (native && native.pathOf && native.pathOf(f)) || '';
        for (const q of t) { const p = at ? CAD.Xref.relPath(d.filePath, at) || at : q.path; await I.put(p, d, { data: u8, name: f.name, path: at }); if (p !== q.path) ch.push([q, p]); n++; }
      }
      if (this.doc !== d) return; d._imgRep = null; if (ch.length) this.commit('IMAGERELOAD', () => { for (const [q, p] of ch) for (const e of q.es) e.path = p; d.blockVer = (d.blockVer || 0) + 1; }); this.view.refreshGeometry();
      if (n) this.print(`Đã nạp ${n} ảnh.`, 'ok'); else this.print(`Tệp đã chọn không khớp tên ảnh nào: ${L.map((q) => I.nameOf(q.path)).join(', ')}.`, 'err'); this.reportImages(d);
    }
    /** Phông nét SHX: nạp tệp theo tên khi cần vẽ (bản cài đặt: tìm ở thư mục bản vẽ, thư mục phông CADIQQ, AutoCAD); xong thì dựng lại hình chữ */
    setupShx() {
      if (!CAD.SHX) return;
      CAD.SHX.setLoader(async (file) => {
        if (!native || !native.shxRead) return null;
        const r = await native.shxRead(file, (this.loading ? this.loading.path : this.doc.filePath) || ''); return r ? new Uint8Array(r) : null;
      }, (any) => { if (any) { this._shxGen++; if (this.loading && this.loading.old === this.doc) { this.loading.shx = true; return; } /* phông cho bản vẽ đang mở: bản vẽ cũ dựng lại khi quay về */ if (this.cur) this.cur.shxGen = this._shxGen; this.view.refreshGeometry(); } this.reportShx(); });
    }
    /** Lập danh sách phông có trên máy (bản cài đặt). Kiểu chữ của bản vẽ nhờ đó tìm ra phông thì dựng lại hình chữ */
    async scanFonts() {
      if (!CAD.Fonts || !native || !native.fontList) return false; let r = null; try { r = await native.fontList((this.doc && this.doc.filePath) || ''); } catch (e) { /* không đọc được: dùng bảng viết sẵn */ } if (!r) return false;
      const sig = JSON.stringify([r.tt, r.shx]); if (sig === this._fontSig) return true; this._fontSig = sig;
      const key = () => CAD.Syms.textList(this.doc).map((t) => { const F = CAD.Fonts.of({ style: t.n }, this.doc); return F ? F.key : ''; }).join('\n'), old = key(); CAD.Fonts.setTable(r.tt, r.shx);
      if (key() !== old) { this._shxGen++; if (this.loading && this.loading.old === this.doc) this.loading.shx = true; else { if (this.cur) this.cur.shxGen = this._shxGen; this.view.refreshGeometry(); } } return true;
    }
    /** Báo một lần cho mỗi bản vẽ: phông nét đã dùng / không tìm thấy */
    reportShx() {
      const st = CAD.SHX.status(this.doc); if (!st.length || st.some((x) => x.wait)) return;
      const key = (this.doc.filePath || this.doc.fileName || '') + '|' + st.map((x) => x.n + x.ok).join(); if (this._shxRep === key) return; this._shxRep = key;
      const ok = st.filter((x) => x.ok).map((x) => x.n), miss = st.filter((x) => !x.ok).map((x) => x.n + '.shx');
      if (ok.length) this.print(CAD.t(`Phông nét SHX: ${ok.join(', ')}.`));
      if (miss.length) this.print(CAD.t(`Không tìm thấy phông ${miss.join(', ')} — chữ dùng phông hệ thống. Nạp tệp phông bằng lệnh SHXLOAD.`));
    }
    /** Nạp tệp phông .shx (chọn / kéo thả): dùng ngay; bản cài đặt chép vào thư mục phông của CADIQQ để lần sau tự tìm */
    loadShxFiles(files) {
      Promise.all(files.map((f) => f.arrayBuffer().then(async (b) => {
        const u = new Uint8Array(b); const F = CAD.SHX.register(f.name, u);
        if (!F) { this.print(CAD.t(`${f.name}: không phải tệp phông SHX.`), 'err'); return null; }
        if (native && native.shxSave) { try { await native.shxSave(f.name, u); } catch (e) { /* bỏ qua */ } }
        return f.name;
      }))).then((names) => {
        const ok = names.filter(Boolean); if (!ok.length) return;
        this.print(CAD.t(`Đã nạp phông: ${ok.join(', ')}.`)); this._shxRep = null; this._shxGen++; this.cur.shxGen = this._shxGen; this.view.refreshGeometry();
      });
    }
    pickShxFiles() {
      const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.shx,.SHX'; inp.multiple = true;
      inp.addEventListener('change', () => this.loadShxFiles([...inp.files]));
      inp.click();
    }
    /** Nạp bản vẽ tham chiếu ngoài (xref). files: tệp người dùng chọn (khớp theo tên tệp); first: vừa mở bản vẽ */
    async loadXrefs(files, first, names) {
      const d = this.doc, X = CAD.Xref; const pick = new Map((files || []).map((f) => [X.fileOf(f.name).toUpperCase(), f])); const same = () => !!this.tabOf(d);
      const read = async (p, base) => {
        const f = pick.get(X.fileOf(p).toUpperCase());
        if (f) return { name: f.name, path: (native && native.pathOf && native.pathOf(f)) || '', data: new Uint8Array(await f.arrayBuffer()), picked: true };
        return native && native.xrefRead ? native.xrefRead(p, base || '') : null;
      };
      let only = names ? new Set(names.map((n) => n.toUpperCase())) : null;
      if (files) { // một tệp cho một tham chiếu thiếu: nhận cả khi khác tên
        only = new Set(); const L = X.names(d); const need = L.filter((b) => b.xref.st !== 'ok' && !b.xref.ul);
        for (const b of L) if (pick.has(X.fileOf(b.xref.path).toUpperCase())) only.add(b.name.toUpperCase());
        if (!only.size && files.length === 1 && need.length === 1) { pick.set(X.fileOf(need[0].xref.path).toUpperCase(), files[0]); only.add(need[0].name.toUpperCase()); }
        if (!only.size) { this.print(`Tệp đã chọn không khớp tên tham chiếu nào: ${L.map((b) => X.fileOf(b.xref.path)).join(', ')}.`, 'err'); return []; }
      }
      const was = d.filePath; const rows = await X.resolve(d, read, d.filePath || '', only);
      if (!same() || d.filePath !== was || !rows.length) return rows;
      if (files && native) for (const r of rows) { // chỉ tới tệp ở nơi khác: ghi nhớ đường dẫn mới vào bản vẽ
        const b = d.blocks[r.name.toUpperCase()]; if (r.st === 'ok' && r.at && b && b.xref && b.xref.path !== r.at && pick.has(X.fileOf(b.xref.path).toUpperCase())) { b.xref.path = r.at; d.dirty = true; if (d.undo_) d.undo_.close(); }
      }
      const good = rows.filter((r) => r.st === 'ok'), bad = rows.filter((r) => r.st !== 'ok');
      if (good.length) {
        if (this.doc === d) { this.view.refreshGeometry(); if (first) this.view.zoomExtents(); this.updateTitle(); this.ui.refreshAll(); } else { const t = this.tabOf(d); t.shxGen = -1; if (first) t.needZoom = true; }
        if (CAD.SHX) { this._shxRep = null; CAD.SHX.prefetch(d); }
        this.print(`Đã nạp bản vẽ tham chiếu: ${good.map((r) => r.name).join(', ')}.`, 'ok');
      }
      if (bad.length) { this.print(`Thiếu bản vẽ tham chiếu: ${bad.map((r) => `${r.name} (${r.path})`).join('; ')}. Dùng lệnh XREF để nạp.`, 'err'); if (this._queued || this.doc !== d) this.tabOf(d).xrefBad = bad; else this.ui.xrefDialog(bad); } // đang mở nhiều tệp: báo khi thẻ đó hiện
      return rows;
    }
    pickXrefFiles() {
      const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.dwg,.dxf,.DWG,.DXF'; inp.multiple = true;
      inp.addEventListener('change', () => { if (inp.files.length) this.loadXrefs([...inp.files]); });
      inp.click();
    }
    /** Gắn bản vẽ tham chiếu (XATTACH): chọn tệp → đọc → hộp thoại tên, kiểu, đường dẫn → lệnh hỏi điểm chèn */
    pickXrefAttach(ins) {
      const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.dwg,.dxf,.DWG,.DXF';
      inp.addEventListener('change', () => { if (inp.files.length) this.attachXref(inp.files[0], ins); }); inp.click();
    }
    /** Chọn tệp Excel → fn({ path, name, time, data }) */
    pickExcel(fn) {
      const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.xlsx,.xlsm,.xls';
      inp.addEventListener('change', async () => { const f = inp.files[0]; if (!f) return; let data; try { data = new Uint8Array(await f.arrayBuffer()); await CAD.Media.ready(); } catch (e) { this.print('Không đọc được tệp Excel này (hỏng hoặc có mật khẩu).', 'err'); return; } fn({ path: (native && native.pathOf && native.pathOf(f)) || f.name, name: f.name, time: f.lastModified, data }); }); inp.click();
    }
    /** Lấy số liệu mới từ Excel cho các bảng có liên kết (ids: bảng chọn, null: tất cả; name: chỉ liên kết này) */
    async dataLinkUpdate(ids, name) {
      const d = this.doc, DL = CAD.DataLink, U = (s) => String(s || '').toUpperCase(), L = DL.tables(d, name).filter(([e]) => (!ids || ids.includes(e.id)) && d.isEditable(e)); if (!L.length) { this.print('Không có bảng nào liên kết với Excel.'); return null; }
      await CAD.Media.ready(); const D = new Map(), names = [...new Set(L.flatMap(([, B]) => B.map((b) => b.n)))]; if (!native || !native.excelRead) { this.print('Bản chạy trên trình duyệt không tự mở được tệp: vào DATALINK, chọn lại tệp Excel để cập nhật.', 'err'); return null; }
      for (const n of names) {
        const q = DL.find(d, n), i = q && DL.info(q); if (!i || !i.excel || !i.path) { this.print(CAD.t(`Liên kết "${n}" không phải Excel, bỏ qua.`), 'err'); continue; }
        let r = null; try { r = await native.excelRead(i.path, d.filePath || ''); } catch (e) { r = null; } if (!r || r.net) { this.print(r ? CAD.t(`Không tự mở tệp trên máy chủ mạng: ${i.path}`) : CAD.t(`Không tìm thấy tệp Excel: ${i.path}`) + '. ' + CAD.t('Dùng DATALINK để chỉ lại tệp.'), 'err'); continue; }
        const X = DL.parse(r.data, i.sheet, i.range); if (X.err) { this.print(`${r.name}: ${CAD.t(DL.why(X.err))}`, 'err'); continue; } D.set(U(n), { X, t: new Date(r.time) });
      }
      if (!D.size || this.doc !== d) return null; const E = L.map(([e]) => e.id); let o = null; this.commit('DATALINKUPDATE', () => { o = DL.refresh(d, D, E); }); this.ui.refreshAll();
      this.print(o.cells ? CAD.t(`Đã cập nhật ${o.cells} ô của ${o.tables} bảng từ Excel.`) : CAD.t('Số liệu trong bảng đã khớp với Excel.'), 'ok'); if (o.bad) this.print(CAD.t(`${o.bad} vùng không cập nhật được.`), 'err'); return o;
    }
    /** ins: chèn bản vẽ thành khối (INSERT) thay vì gắn tham chiếu */
    async attachXref(f, ins) {
      const d = this.doc, X = CAD.Xref, U = (s) => String(s || '').toUpperCase(); const at = (native && native.pathOf && native.pathOf(f)) || '';
      if (d.edit) { this.print('Hãy đóng phiên sửa khối (BCLOSE / REFCLOSE) trước.', 'err'); return; }
      if (!ins && at && U(at) === U(d.filePath)) { this.print('Không gắn được bản vẽ vào chính nó.', 'err'); return; }
      const go = (o) => { if (this.doc !== d) return; if (ins) { this.insfile = o; this.runCommand('INSERT'); this.focusCanvas(); return; } this.xattach = o; this.runCommand('XATTACH'); this.focusCanvas(); };
      const old = ins ? null : X.sameFile(d, at); if (old) { this.print(`"${old.name}" đã gắn vào bản vẽ: chèn thêm một chỗ nữa.`); go({ name: old.name }); return; }
      let xd, sub;
      try {
        xd = new CAD.Doc(); CAD.DXF.load(xd, new Uint8Array(await f.arrayBuffer()));
        sub = await X.resolve(xd, async (p, base) => (native && native.xrefRead ? native.xrefRead(p, base || '') : null), at, null, [ins ? '' : U(d.filePath), U(at)].filter(Boolean));
      } catch (e) { this.print(`Không đọc được "${f.name}": ${e.message}`, 'err'); return; } finally { CAD.curDoc = this.doc; }
      if (this.doc !== d) return;
      const bad = sub.filter((r) => r.st !== 'ok'); if (bad.length) this.print(`Tham chiếu bên trong "${f.name}" chưa nạp được: ${bad.map((r) => r.name).join(', ')}.`, 'err');
      if (ins) { go({ name: X.fileOf(f.name).replace(/\.\w+$/, '').replace(/[<>/\\":;?*|,=`]/g, '_').trim().slice(0, 240) || 'Block', at, xd }); return; }
      this.ui.xattachDialog({ name: X.freeName(d, f.name), file: at || f.name, full: at, rel: X.relPath(d.filePath, at) }, (o) => go(Object.assign(o, { at, xd })));
    }
    pickPatFiles() {
      const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.pat,.PAT'; inp.multiple = true;
      inp.addEventListener('change', () => this.loadPatFiles([...inp.files]));
      inp.click();
    }
    print(msg, cls) {
      const h = $('#cmdHistory'); const d = document.createElement('div'); if (cls) d.className = cls; d.textContent = msg; h.append(d);
      while (h.childNodes.length > 500) h.removeChild(h.firstChild);
      h.scrollTop = h.scrollHeight;
    }
    undo() { const ts = this.textSig(), l = this.doc.undo(); this.reordered(); this.restyled(ts); this.selection.clear(); this.print(l ? `Hoàn tác: ${l}` : 'Không còn gì để hoàn tác.'); }
    reordered() { if (this.doc._reord) { this.doc._reord = false; this.view.refreshGeometry(); } } // hoàn tác đổi thứ tự vẽ: dựng lại hình
    redo() { const ts = this.textSig(), l = this.doc.redo(); this.reordered(); this.restyled(ts); this.selection.clear(); this.print(l ? `Làm lại: ${l}` : 'Không còn gì để làm lại.'); }
    setHighlight(ids) { this.view.highlight = new Set(ids); this.view.redraw(); }
    selectAll() { this.doc.entities.forEach((e) => { if (this.doc.isEditable(e)) this.selection.add(e.id); }); this.onSelChange(); }
    focusCanvas() { if (!this.ui.isModalOpen()) $('#cmdInput').focus(); }

    onDocChange() {
      this.dropHover();
      if (this.view.paperFrame) { if (!this.doc.activeVp()) { this.doc.vpId = null; this.doc.rebuildIndex(); this.view.exitVport(); } else this.view.setModelFrame(); } else this.view.syncRot();
      for (const id of [...this.selection]) if (!this.doc.get(id)) this.selection.delete(id);
      this.view.invalidate();
      clearTimeout(this._uiT); this._uiT = setTimeout(() => { this.ui.refreshAll(); this.ui.refreshSpaceTabs(); if (this.ui.refreshEditBar) this.ui.refreshEditBar(); }, 30);
      this.updateTitle();
      this.doc._chg = (this.doc._chg || 0) + 1;
      clearTimeout(this._asT); this._asPending = true; this._asT = setTimeout(() => this.autosave(), this.opt.asSec * 1000);
    }
    asCancel() { clearTimeout(this._asT); this._asPending = false; }
    onSelChange() { this.view.redraw(); clearTimeout(this._uiT); this._uiT = setTimeout(() => this.ui.refreshAll(), 10); }
    updateTitle() {
      const n = this.docName() + (this.doc.dirty ? ' *' : '');
      $('#docTitle').textContent = n; document.title = n + ' — CADIQQ 2D';
      if (native) native.setDirty(this.tabs.filter((t) => t.doc.dirty).map((t) => this.docName(t.doc)));
      this.renderTabs();
    }

    /* ================= Bộ chạy lệnh ================= */
    runScript(s) { const parts = s.split(/\s+/); this.runCommand(parts[0]); for (const p of parts.slice(1)) this.submit(p); }
    runCommand(name) {
      const key = String(name).trim().toUpperCase(); const real = C.ALIASES[key];
      if (!real) { this.print(`Lệnh không xác định "${name}". Gõ HELP để xem danh sách.`, 'err'); return; }
      if (this.cmd) this.cancel(true);
      const def = C.COMMANDS[real];
      this.print(`Lệnh: ${real}`, 'cmd'); this.crumb('lệnh ' + real);
      if (!['UNDO', 'REDO', 'HELP', 'ZOOM', 'PAN', 'REGEN'].includes(real)) this.lastCmd = real;
      this.startGen(real, def.fn(this));
    }
    startGen(name, gen) {
      this.cmd = { name, gen, preUsed: false }; CAD.Infer.begin();
      this.step(undefined);
    }
    step(val) {
      const c = this.cmd; if (!c) return;
      let r;
      for (;;) {
        try { r = c.gen.next(val); } catch (err) { console.error(err); this.print('Lỗi: ' + err.message, 'err'); this.end(); return; }
        if (r.done) { this.end(); return; }
        const q = r.value;
        if (q.type === 'select' && !q.noPre && !c.preUsed && this.selection.size) {
          c.preUsed = true; val = [...this.selection].filter((id) => this.doc.get(id)); this.selection.clear(); this.onSelChange(); continue;
        }
        if (q.type === 'select' && q.noPre) { this.selection.clear(); this.onSelChange(); }
        c.preUsed = true;
        break;
      }
      this.req = r.value;
      if (this.req.base) this.lastPt = this.req.base;
      this.setPrompt(); this.updateCursor();
    }
    provide(v) {
      if (!this.cmd) return;
      if (C.isPt(v)) this.lastPt = v;
      this.hov = null; this.view.temp = []; this.view.rubber = null; this.view.selRect = null;
      this.step(v);
    }
    end() {
      this.cmd = null; this.req = null; this.hov = null; this.view.temp = []; this.view.rubber = null; this.view.selRect = null; this.view.highlight = new Set();
      this.win = null; this.setPrompt(); this.updateCursor(); this.view.redraw(); this.ui.refreshAll();
    }
    cancel(silent) {
      if (!this.cmd) return; const g = this.cmd.gen; this.cmd = null;
      try { g.return(); } catch (e) { /* bỏ qua */ }
      if (!silent) this.print('*Huỷ*');
      this.end();
    }
    setPrompt() {
      const p = $('#cmdPrompt'); p.innerHTML = '';
      if (!this.req) { p.textContent = 'Lệnh:'; return; }
      const q = this.req; p.append(document.createTextNode(q.prompt.replace(/:$/, '') + ' '));
      if (q.keywords && q.keywords.length) {
        p.append('[');
        q.keywords.forEach((k, i) => {
          const s = document.createElement('span'); s.className = 'kw'; s.textContent = k;
          s.addEventListener('mousedown', (ev) => { ev.preventDefault(); this.provide(k); });
          p.append(s); if (i < q.keywords.length - 1) p.append('/');
        });
        p.append('] ');
      }
      if (q.def !== undefined && q.def !== null) p.append(`<${typeof q.def === 'number' ? G.fmt(q.abs ? +(q.def - G.deg(CAD.UCS.cur(this.doc).a)).toFixed(9) : q.def, this.prec) : q.def}> `);
      p.append(':');
    }

    /* ----- Phân tích chuỗi nhập ----- */
    parsePoint(s) {
      s = s.trim().replace(/\s+/g, '');
      const base = this.lastPt || { x: 0, y: 0 }, abs = s.startsWith('*') || /^@\*/.test(s), u = abs ? { w: true, a: 0, cs: 1, sn: 0, o: { x: 0, y: 0 } } : CAD.UCS.cur(this.doc), W = (p) => G.copy(CAD.UCS.toW(u, p)); if (abs) s = s.replace('*', ''); // *x,y: theo hệ gốc của bản vẽ
      let m;
      if ((m = /^@(-?[\d.]+(?:e-?\d+)?)<(-?[\d.]+)$/i.exec(s))) return G.polar(base, G.rad(+m[2]) + u.a, +m[1]);
      if ((m = /^(-?[\d.]+(?:e-?\d+)?)<(-?[\d.]+)$/i.exec(s))) return W(G.polar({ x: 0, y: 0 }, G.rad(+m[2]), +m[1]));
      if ((m = /^@(-?[\d.]+(?:e-?\d+)?),(-?[\d.]+(?:e-?\d+)?)$/i.exec(s))) { const v = CAD.UCS.vw(u, { x: +m[1], y: +m[2] }); return { x: base.x + v.x, y: base.y + v.y }; }
      if (s === '@') return G.copy(base);
      if ((m = /^#?(-?[\d.]+(?:e-?\d+)?),(-?[\d.]+(?:e-?\d+)?)$/i.exec(s))) return W({ x: +m[1], y: +m[2] });
      return null;
    }
    /** Toạ độ theo UCS đang dùng */
    xy(p, sep = ', ') { const q = CAD.UCS.toL(CAD.UCS.cur(this.doc), p); return G.fmt(q.x, this.prec) + sep + G.fmt(q.y, this.prec); }
    matchKeyword(s, kws) {
      if (!kws) return null; const u = s.toUpperCase();
      // khớp đúng tên, rồi chữ hoa viết tắt kiểu AutoCAD (vd. 'chord Length' → L), rồi phần đầu tên
      return kws.find((k) => k.toUpperCase() === u) || kws.find((k) => k.replace(/[^A-Z]/g, '') === u && /[a-z]/.test(k[0])) || kws.find((k) => k.replace(/[^A-Z]/g, '') === u) || kws.find((k) => k.toUpperCase().startsWith(u)) || null;
    }
    submit(raw) {
      const s = String(raw).trim();
      if (!this.cmd) {
        if (!s) { if (this.lastCmd) this.runCommand(this.lastCmd); return; }
        this.cmdHist.push(s); this.histIdx = -1;
        if (/^-?[A-Z0-9?]+$/i.test(s)) this.runCommand(s); else this.print(`Lệnh không xác định "${s}".`, 'err');
        return;
      }
      const q = this.req;
      if (q.type === 'text') { this.print(`${CAD.t(q.prompt)} ${s}`); this.provide(s || (q.def != null ? q.def : null)); return; }
      if (s) this.print(`${CAD.t(q.prompt.replace(/:$/, ''))}: ${s}`);
      if (!s) {
        if (q.type === 'select') { const ids = [...this.selection]; this.selection.clear(); this.onSelChange(); this.provide(ids); return; }
        this.provide(q.def !== undefined ? q.def : null); return;
      }
      const kw = this.matchKeyword(s, q.keywords);
      if (kw && !/^-?[\d.]/.test(s)) { this.provide(kw); return; }
      const num = /^-?[\d.]+(?:e-?\d+)?$/i.test(s) ? parseFloat(s) : NaN;
      switch (q.type) {
        case 'point': {
          const p = q.absolute ? this.parsePoint(s.replace(/^@/, '')) : this.parsePoint(s);
          if (p) { this.provide(p); return; }
          if (isFinite(num) && q.base) { const dir = G.norm(G.sub(this.mouse.eff, q.base)); const d = G.len(dir) ? dir : { x: 1, y: 0 }; this.provide(G.add(q.base, G.mul(d, num))); return; }
          break;
        }
        case 'dist': if (isFinite(num)) { this.provide(num); return; } { const p = this.parsePoint(s); if (p && q.base) { this.provide(G.dist(q.base, p)); return; } } break;
        case 'angle': if (isFinite(num)) { this.provide(q.abs ? num + G.deg(CAD.UCS.cur(this.doc).a) : num); return; } break;
        case 'number': if (isFinite(num)) { this.provide(num); return; } break;
        case 'keyword': break;
        case 'select': if (/^ALL$/i.test(s)) { this.selectAll(); this.print(`Đã chọn ${this.selection.size} đối tượng.`); return; } break;
        case 'entity': break;
      }
      this.print('Giá trị không hợp lệ. Hãy nhập lại.', 'err');
    }

    /* ================= Chuột ================= */
    /** nest(x, điểm): lệnh đo chọn thẳng đối tượng trong khối → this.pickSub là đối tượng con được chọn */
    pick(sx, sy, filter, nest) {
      this.pickSub = null; let sub = null;
      const w = this.view.toWorld(sx, sy); const tol = (this.opt.pick + 1) / this.view.scale; let best = null, bd = tol;
      const av = this.view.paperFrame && this.doc.activeVp(); // chỉ chọn trong khung nhìn đang sửa
      if (av && !CAD.Layout.inVport(av, CAD.Layout.modelToPaper(av, w))) return null;
      const fz = av && av.frz && av.frz.length ? av.frz : null; // layer đóng băng trong khung nhìn đang sửa
      for (const e of CAD.Spatial.query(this.doc, this.doc.entities, { minx: w.x, miny: w.y, maxx: w.x, maxy: w.y }, tol)) { // chỉ mục không gian: chỉ xét đối tượng gần con trỏ
        if (!this.doc.isVisible(e) || (fz && fz.includes(this.doc.layerOf(e).name))) continue; if (filter && !filter(e)) continue;
        const b = this.view.bb(e); if (w.x < b.minx - tol || w.x > b.maxx + tol || w.y < b.miny - tol || w.y > b.maxy + tol) continue;
        if (nest) {
          let s = null, dn; if (e.type === 'insert') { const n = CAD.Blocks.nearChild(e, w, this.doc, nest, bd); if (!n) continue; s = n.x; dn = n.d; } else { dn = E.hitDist(e, w, this.doc); if (dn > bd || !nest(e, w)) continue; }
          bd = dn; best = e; sub = s; continue;
        }
        const d = E.hitDist(e, w, this.doc) + (e.type === 'hatch' ? tol * 0.6 : 0); if (d <= bd) { bd = d; best = e; }
      }
      this.pickSub = sub; if (nest) return best;
      if (best) this.doc.touch(best); // đối tượng vừa chỉ vào thường là đối tượng lệnh sẽ sửa (TRIM, EXTEND, FILLET...)
      return best;
    }
    gripAt(sx, sy) {
      if (this.selection.size > 400 || !this.opt.grips) return null; const gz = this.opt.grip + 2;
      for (const id of this.selection) {
        const e = this.doc.get(id); if (!e || !this.doc.isEditable(e)) continue;
        const gs = E.grips(e, this.doc);
        if (e.type === 'dim' || e.type === 'insert') { // grip có thể sát hoặc trùng nhau: lấy cái gần nhất, trùng nhau thì lấy chữ kích thước / grip của tham số (căn, kéo giãn) thay cho điểm chèn
          let b = null; gs.forEach((p, i) => { const s = this.view.toScreen(p), x = Math.abs(s.x - sx), y = Math.abs(s.y - sy); if (x <= gz && y <= gz && (!b || x + y <= b.v + 1e-6)) b = { v: x + y, g: { id, i, pt: p } }; }); if (b) return b.g; continue;
        }
        for (let i = 0; i < gs.length; i++) { const s = this.view.toScreen(gs[i]); if (Math.abs(s.x - sx) <= gz && Math.abs(s.y - sy) <= gz) return { id, i, pt: gs[i] }; }
      }
      return null;
    }
    wantsPoint() { const q = this.req; return q && (q.type === 'point' || ((q.type === 'dist' || q.type === 'angle') && q.base)); }
    /** move: đang di chuột (không khựng: khối chưa bung thì bung dần lúc rảnh; điểm bắt ở xa chỉ hiện dấu, con trỏ không nhảy theo). Khi bấm: lấy đúng điểm */
    computeEff(sx, sy, shift, move) {
      const v = this.view; const w = v.toWorld(sx, sy); let eff = w; let snap = null; let polarAng = null;
      if (this.wantsPoint() || this.gripDrag) {
        const base = this.req && this.req.base;
        if (this.tog.osnap !== !!shift && this.osnapModes.size && !(this.req && this.req.nosnap)) {
          const key = [this.doc.rev, this.doc.space, this.doc.vpId].join('|'); if (this._cenKey !== key || this._cenDoc !== this.doc) { this._cenKey = key; this._cenDoc = this.doc; v.snapCens = []; }
          const o = { far: this.opt.far && !(this.req && this.req.nofar), memo: v.snapCens || (v.snapCens = []), cens: [], until: move ? Date.now() + 5 : 0, see: (p) => { const s = v.toScreen(p); return s.x >= 0 && s.y >= 0 && s.x <= v.w && s.y <= v.h; } };
          snap = CAD.Snap.findAll(v, this.doc, { x: sx, y: sy }, this.osnapModes, base, this.opt.aper, o);
          for (const p of o.cens) { const L = v.snapCens, i = L.findIndex((q) => G.eq(q, p, 1e-9)); if (i >= 0) L.splice(i, 1); L.push({ x: p.x, y: p.y, ...(p.gce ? { gce: true } : {}) }); if (L.length > 8) L.shift(); }
          if (o.wait) this.snapLater();
        }
        this.mouse.lim = '';
        if (snap && !(move && snap.far)) eff = snap.pt;
        else {
          const uc = CAD.UCS.cur(this.doc); if (this.tog.snap) { const l = CAD.UCS.toL(uc, w), k = this.snapSpacing; eff = CAD.UCS.toW(uc, { x: Math.round(l.x / k) * k, y: Math.round(l.y / k) * k }); }
          if (base) { const r = CAD.UCS.constrain(uc, base, eff, this.tog.ortho, this.tog.polar, this.polarInc); if (r.pt) { eff = r.pt; polarAng = r.polarAng; } else eff = r; }
          // ghi lại chế độ đang kéo điểm đi (hiện trong ô cạnh con trỏ)
          const lim = []; if (this.tog.snap) lim.push('SNAP'); if (base && this.tog.ortho) lim.push('ORTHO');
          this.mouse.lim = lim.length && G.dist(eff, w) * v.scale > 0.5 ? lim.join('+') : '';
        }
      }
      else v.snapCens = null;
      v.snapMark = snap;
      return { w, eff, polarAng };
    }
    /** Khối lớn chưa bung xong: làm tiếp lúc rảnh, xong thì tìm lại điểm bắt ở chỗ con trỏ đang đứng */
    snapLater() {
      if (this._snapT) return; const ric = typeof requestIdleCallback === 'function' ? (f) => requestIdleCallback(f, { timeout: 60 }) : (f) => setTimeout(() => f({ timeRemaining: () => 8 }), 16);
      const go = (dl) => {
        this._snapT = null; if (!this.wantsPoint() && !this.gripDrag) return;
        if (!CAD.Blocks.kidsWork(Math.max(5, Math.min(12, dl.timeRemaining() - 1)))) { this._snapT = ric(go); return; }
        const m = this.mouse; if (m.cx != null) this.onMouseMove({ clientX: m.cx, clientY: m.cy, shiftKey: m.shift });
      };
      this._snapT = ric(go);
    }
    updateCursor() {
      const q = this.req; const v = this.view;
      v.cursorMode = !q ? 'cross' : (q.type === 'entity' || q.type === 'select') ? 'pick' : 'point';
      v.redraw();
    }
    /** Bộ lọc khi bấm chọn. any: cả đối tượng trên layer khoá (LAYULK) */
    pickFilter(q, shift) { const f = this.entFilter(q, shift); return (x) => (q.any ? this.doc.isVisible(x) : this.doc.isEditable(x)) && (!f || f(x)); }
    /** Kết quả của lệnh nếu bấm vào đối tượng dưới con trỏ (TRIM, EXTEND): q.hover chỉ tính, không sửa bản vẽ */
    hoverAt(q, e, pt, shift) { try { const r = e ? q.hover({ e, pt, shift: !!shift, ms: 8 }) : null; if (r === undefined) this.hoverLater(); return r || null; } catch (err) { console.warn(err); return null; } }
    /** Chưa tính xong hình xem trước trong 8 ms: tính tiếp lúc rảnh ở chỗ con trỏ đang đứng */
    hoverLater() {
      if (this._hovT) return; const go = () => { this._hovT = null; const m = this.mouse; if (this.req && this.req.hover && m.cx != null && !this.panning) this.onMouseMove({ clientX: m.cx, clientY: m.cy, shiftKey: m.shift }); };
      this._hovT = typeof requestIdleCallback === 'function' ? requestIdleCallback(go, { timeout: 60 }) : setTimeout(go, 16);
    }
    dropHover() { if (this.hov) { this.hov = null; this.view.temp = []; this.view.redraw(); } }
    refreshPreview() {
      const q = this.req; const v = this.view; const eff = this.mouse.eff;
      v.temp = q && q.mark ? q.mark(v.scale) : []; v.rubber = null; // mark: dấu chỉ đỉnh đang xét (PEDIT, SPLINEDIT)
      if (q && q.hover && this.hov) v.temp = v.temp.concat(this.hov.cut ? Object.assign(this.hov.cut, { _look: 'cut' }) : Object.assign(this.hov.add, { _look: 'add' }));
      if (q && this.wantsPoint()) {
        try { if (q.preview) v.temp = v.temp.concat(q.preview(eff) || []); } catch (e) { console.warn(e); v.temp = []; }
        if (q.base && (!q.preview || q.type !== 'point')) v.rubber = [q.base, eff];
        if (q.rect) v.selRect = [q.rect, eff];
      }
      // Tooltip nhập động
      const tip = $('#dynTip');
      if (this.tog.dyn && q && this.wantsPoint()) {
        let t = '';
        if (q.base) { const d = G.sub(eff, q.base); t = `${G.fmt(G.len(d), this.prec)} < ${G.fmt(+G.deg(G.normAng(Math.atan2(d.y, d.x) - CAD.UCS.cur(this.doc).a)).toFixed(2) % 360, 2)}°`; }
        else t = this.xy(eff);
        const inp = $('#cmdInput').value; if (inp) t += `  ▸ ${inp}`;
        if (this.mouse.lim) t += '   ' + CAD.Keys.tip(this.opt.keys, `[đang bật ${this.mouse.lim} — F9/F8 để tắt]`);
        tip.textContent = t; tip.style.left = (this.mouse.sx + 22) + 'px'; tip.style.top = (this.mouse.sy + 22) + 'px'; tip.classList.remove('hidden');
      } else if (q && q.swap && this.mouse.shift) { tip.textContent = q.swap.tip; tip.style.left = (this.mouse.sx + 22) + 'px'; tip.style.top = (this.mouse.sy + 22) + 'px'; tip.classList.remove('hidden'); } else tip.classList.add('hidden');
    }
    /** Bộ lọc đối tượng của yêu cầu chọn; swap: giữ Shift thì làm việc khác (TRIM ⇄ EXTEND) */
    entFilter(q, shift) { return q.swap && shift ? q.swap.filter : q.filter; }
    /** Nhấn, nhả Shift khi chuột đứng yên: tô sáng và gợi ý đổi theo ngay */
    onShift(on) { const q = this.req, m = this.mouse; if (!q || !q.swap || m.cx == null || !!m.shift === on) return; this.onMouseMove({ clientX: m.cx, clientY: m.cy, shiftKey: on }); }

    onMouseMove(ev) {
      const r = this.view.canvas.getBoundingClientRect(); const sx = ev.clientX - r.left, sy = ev.clientY - r.top;
      if (this.panning) { this.view.pan(sx - this.panning.x, sy - this.panning.y); this.panning = { x: sx, y: sy }; }
      const { w, eff } = this.computeEff(sx, sy, ev.shiftKey, true);
      Object.assign(this.mouse, { sx, sy, w, eff, cx: ev.clientX, cy: ev.clientY, shift: !!ev.shiftKey });
      this.view.cursor = eff;
      $('#coords').textContent = this.xy(eff) + (CAD.UCS.cur(this.doc).w ? '' : ' (UCS)');
      if (this.win) this.view.selRect = [this.win.a, w];
      if (!this.cmd || (this.req && (this.req.type === 'select' || this.req.type === 'entity'))) {
        const g = !this.cmd ? this.gripAt(sx, sy) : null; this.view.hoverGrip = g;
        const hc = this.view.hotCons = !this.cmd && !g && !this.win ? CAD.Cons.barAt(this.view, sx, sy) : null;
        if (hc) this.view.highlight = new Set(hc.r.map((r) => r[0]));
        else if (!g && !this.win) { const q = this.req, e = this.pick(sx, sy, q && (q.hover ? this.pickFilter(q, ev.shiftKey) : this.entFilter(q, ev.shiftKey)), q && q.nest); this.hov = q && q.hover ? this.hoverAt(q, e, w, ev.shiftKey) : null; this.view.highlight = new Set(e && !this.hov && !this.pickSub && this.opt.hover ? [e.id] : []); this.view.setSub(this.pickSub); } // lệnh đo: chỉ sáng đối tượng con sẽ đo
      } else if (this.view.highlight.size && !(this.cmd && this.cmd.name === 'STRETCH')) this.view.highlight = new Set();
      this.refreshPreview();
      this.view.redraw();
    }
    onMouseDown(ev) {
      const r = this.view.canvas.getBoundingClientRect(); const sx = ev.clientX - r.left, sy = ev.clientY - r.top;
      $('#cmdSuggest').classList.add('hidden');
      if (ev.button === 1) { ev.preventDefault(); this.panning = { x: sx, y: sy }; this.view.canvas.style.cursor = 'grabbing'; return; }
      if (ev.button === 2) { ev.preventDefault(); if (this.opt.rclick === 'cancel') { if (this.cmd) this.cancel(); return; } this.submit($('#cmdInput').value); $('#cmdInput').value = ''; return; }
      if (ev.button !== 0) return;
      const q = this.req; const { w, eff } = this.computeEff(sx, sy, ev.shiftKey);
      if (q && this.wantsPoint()) { if (this.tog.infer) CAD.Infer.note(eff, this.view.snapMark); this.print(`${CAD.t(q.prompt.replace(/:$/, ''))}: ${this.xy(eff, ',')}`); this.provide(this.pointValue(eff)); $('#cmdInput').value = ''; return; }
      if (q && q.type === 'entity') {
        const e = this.pick(sx, sy, this.pickFilter(q, ev.shiftKey), q.nest); const sub = this.pickSub; this.view.setSub(null);
        if (e) this.provide(Object.assign({ e, pt: w }, sub ? { sub } : null, q.swap && ev.shiftKey ? { shift: true } : null)); else if (q.blank) { this.blankAt = { sx, sy }; this.provide({ blank: w, shift: !!ev.shiftKey }); } else this.print('Không chọn được đối tượng phù hợp.', 'err');
        return;
      }
      if (q && q.type !== 'select') return;
      // Chọn (rảnh hoặc yêu cầu chọn)
      if (this.win) { this.finishWindow(w, ev.shiftKey); return; }
      if (!this.cmd) { const g = this.gripAt(sx, sy); if (g) { this.startGrip(g); return; } }
      const hc = !this.cmd && CAD.Cons.barAt(this.view, sx, sy); // ký hiệu ràng buộc: xem tên, xoá
      if (hc) { const nm = CAD.t(CAD.Cons.NAMES[hc.k]), rf = CAD.Cons.isOff(this.doc, hc) || (CAD.Cons.isDim(hc) && CAD.Cons.inRef(this.doc, hc)); this.ui.pickMenu(sx, sy, [...(CAD.Cons.isDim(hc) && (rf || CAD.Cons.cpOf(this.doc)) ? [{ label: CAD.t('Sửa giá trị…'), act: () => { CAD.Commands.vars.parPick = hc.n; this.runCommand('PARAMETERS'); } }, { label: CAD.t('Đổi thành kích thước thường'), act: () => { if (rf) CAD.InPlace.withDim(this, 'DCCONVERT', hc, CAD.Cons.dimsOut); else this.commit('DCCONVERT', () => CAD.Cons.dimsOut(this.doc, [hc])); this.view.hotCons = null; } }] : []), { label: CAD.t(`Xoá ràng buộc: ${nm}`), act: () => { if (rf) CAD.InPlace.withDim(this, 'DELCONSTRAINT', hc, CAD.Cons.remove); else this.commit('DELCONSTRAINT', () => CAD.Cons.remove(this.doc, hc)); this.view.hotCons = null; } }]); return; }
      const e = this.pick(sx, sy);
      if (e) {
        if (!this.opt.pickadd && !ev.shiftKey) this.selection.clear();
        for (const id of this.grpIds([e.id])) { if (!this.opt.pickadd && ev.shiftKey && !this.selection.has(e.id)) { this.grpIds([e.id]).forEach((x) => this.selection.add(x)); break; } if (ev.shiftKey) this.selection.delete(id); else this.selection.add(id); }
        this.onSelChange(); return;
      }
      this.win = { a: w, sx, sy, shift: ev.shiftKey, t: performance.now() };
    }
    onMouseUp(ev) {
      if (ev.button === 1 && this.panning) { this.panning = null; this.view.canvas.style.cursor = ''; return; }
      if (ev.button === 0 && this.blankAt) { const b = this.blankAt, q = this.req, r = this.view.canvas.getBoundingClientRect(), sx = ev.clientX - r.left, sy = ev.clientY - r.top; this.blankAt = null; if (q && q.drag && Math.hypot(sx - b.sx, sy - b.sy) > 5) { this.mouse.shift = !!ev.shiftKey; this.provide(this.view.toWorld(sx, sy)); return; } } // bấm giữ, kéo rồi thả: xong đường rào hai điểm
      if (ev.button !== 0 || !this.win) return;
      const r = this.view.canvas.getBoundingClientRect(); const sx = ev.clientX - r.left, sy = ev.clientY - r.top;
      if (Math.hypot(sx - this.win.sx, sy - this.win.sy) > 5) this.finishWindow(this.view.toWorld(sx, sy), ev.shiftKey);
    }
    finishWindow(b, shift) {
      const a = this.win.a; this.win = null; this.view.selRect = null;
      const S = E.selWindow(a, b, this.view.rot, this.doc), crossing = S.left, R = S.box; // khung nhìn xoay: cửa sổ theo màn hình
      let n = 0; const hit = [];
      const av = this.view.paperFrame && this.doc.activeVp(); const fz = av && av.frz && av.frz.length ? av.frz : null;
      for (const e of CAD.Spatial.query(this.doc, this.doc.entities, R)) {
        if (!this.doc.isVisible(e) || (fz && fz.includes(this.doc.layerOf(e).name))) continue;
        const bb = this.view.bb(e); if (bb.maxx < R.minx || bb.minx > R.maxx || bb.maxy < R.miny || bb.miny > R.maxy) continue;
        if (crossing ? S.cross(e) : S.inside(e)) { hit.push(e.id); n++; }
      }
      if (!this.opt.pickadd) { if (!shift) this.selection.clear(); shift = false; }
      for (const id of this.grpIds(hit)) { if (shift) this.selection.delete(id); else this.selection.add(id); }
      if (this.cmd) this.print(`Tìm thấy ${n}, tổng cộng ${this.selection.size}.`);
      this.onSelChange();
    }
    pointValue(p) {
      const q = this.req;
      if (q.type === 'dist') return q.toDist ? q.toDist(p) : (q.base ? G.dist(q.base, p) : null);
      if (q.type === 'angle') return G.deg(G.normAng(G.ang(q.base, p) - (q.rel ? CAD.UCS.cur(this.doc).a : 0)));
      return G.copy(p);
    }
    startGrip(g) {
      const app = this; const e0 = this.doc.get(g.id); const d = this.doc; const B0 = CAD.Blocks, eL = e0.type === 'insert' ? B0.linkRef(E.clone(e0), d) : e0; // eL: tham chiếu qua khối *U xem như trỏ thẳng vào định nghĩa
      B0.setAlignTol(() => 14 / app.view.scale);
      // Grip bấm là xong của khối động: lật ⇄ / trạng thái hiển thị ▼
      const ck = E.gripClick && E.gripClick(e0, g.i, d);
      if (ck === 'vis' && this.ui && this.ui.pickMenu) {
        const blk = d.blocks[String(eL.name).toUpperCase()]; const cur = B0.visState(blk, eL); const s = this.view.toScreen(g.pt);
        this.ui.pickMenu(s.x, s.y, blk.dyn.vis.states.map((st) => ({ label: st.name, on: st === cur, act: () => { app.commit('GRIP', () => { d.touch(e0); B0.linkRef(e0, d); e0.dyn = Object.assign({}, e0.dyn || {}, { vis: st.name }); }); app.print(CAD.t(`Trạng thái hiển thị: ${st.name}`)); } })));
        return;
      }
      if (ck === 'look' && this.ui && this.ui.pickMenu) { // bảng tra: chọn một dòng
        const blk = d.blocks[String(eL.name).toUpperCase()]; const T = B0.gripInfo(eL, d)[g.i].T, cur = B0.lookupRow(blk, eL, T); const s = this.view.toScreen(g.pt);
        this.ui.pickMenu(s.x, s.y, T.rows.map((r) => ({ label: r.label, on: r === cur, act: () => { app.commit('GRIP', () => { d.touch(e0); B0.linkRef(e0, d); B0.keepPlace(e0, d, () => B0.applyLookup(e0, r)); }); app.print(CAD.t(`Bảng tra: ${r.label}`)); } })));
        return;
      }
      if (ck === 'cpt' && this.ui && this.ui.pickMenu) { // bảng thuộc tính: chọn một dòng
        const B = CAD.Blocks, R = B.cpRef(e0, d), T = R.def.dyn.cp.table, cur = B.cpRow(R, e0), s = this.view.toScreen(g.pt);
        this.ui.pickMenu(s.x, s.y, T.rows.map((r, i) => ({ label: r.map(B.cellText).join(' · '), on: i === cur, act: () => { let er = null; app.commit('GRIP', () => { er = B.setCp(e0, d, Object.fromEntries(T.cols.map((n, k) => [n, r[k]]))); }); if (er) app.print(CAD.t(er), 'err'); } })));
        return;
      }
      if (ck) { app.commit('GRIP', () => { E.moveGrip(e0, g.i, g.pt, d); }); if (ck === 'vis') app.print(CAD.t(`Trạng thái hiển thị: ${(e0.dyn && e0.dyn.vis) || ''}`)); return; }
      const info = E.gripInfo && E.gripInfo(e0, d); const gk = info && info[g.i] ? info[g.i].k : null;
      const msg = { str: '** KÉO GIÃN (khối động) **', cp: '** ĐỔI KÍCH THƯỚC (khối động) **', rot: '** XOAY (khối động) **', att: '** DỜI THUỘC TÍNH **', al: '** CĂN THEO ĐỐI TƯỢNG (khối động) **', xy: '** KÉO GIÃN XY (khối động) **', pol: '** KÉO GIÃN CỰC (khối động) **' }[gk] || '** KÉO GRIP **';
      this.print(CAD.t(msg) + ' ' + CAD.t('(Esc để huỷ, gõ toạ độ hoặc khoảng cách)'), 'cmd');
      const gen = (function* () {
        const p = yield C.P('Chỉ định điểm kéo giãn', { base: g.pt, preview: (c) => { const L = CAD.Cons.preview(d, e0, E.moveGrip(E.clone(e0), g.i, c, d)); for (const x of L) x._c = '#9fc5ff'; return L; } });
        if (!C.isPt(p)) return;
        app.commit('GRIP', () => { E.moveGrip(app.doc.get(g.id), g.i, p, app.doc); });
      })();
      this.startGen('GRIP', gen);
    }
    /** Hệ số phóng của một nấc con lăn */
    wheelK(ev) { return Math.pow(1 + 0.0015 * (this.opt.zoomK / 60), -ev.deltaY * (ev.deltaMode === 1 ? 33 : 1) * (this.opt.zoomRev ? -1 : 1)); }
    onWheel(ev) {
      ev.preventDefault();
      const r = this.view.canvas.getBoundingClientRect();
      this.view.zoomAt(ev.clientX - r.left, ev.clientY - r.top, this.wheelK(ev));
      this.onMouseMove(ev);
    }

    /* ================= Bàn phím ================= */
    onKeyDown(ev) {
      if (this.ui.isModalOpen()) return;
      const inp = $('#cmdInput'); const t = ev.target;
      const inOther = (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA') && t !== inp;
      const k = ev.key; const ctrl = ev.ctrlKey || ev.metaKey;
      const combo = CAD.Keys.of(ev), act = combo && CAD.Keys.get(this.opt.keys, combo);
      if (act && (!inOther || /^(Shift\+)?F\d/.test(combo))) { ev.preventDefault(); if (!ev.repeat || /^(UNDO|REDO|PASTECLIP|@tab.)$/.test(act)) this.runKey(act); return; }
      if (inOther || ctrl) return;
      if (k === 'Escape') { ev.preventDefault(); inp.value = ''; $('#cmdSuggest').classList.add('hidden'); this.win = null; this.view.selRect = null; if (this.cmd) this.cancel(); else { this.selection.clear(); this.onSelChange(); } return; }
      const sug = $('#cmdSuggest');
      if (!sug.classList.contains('hidden') && (k === 'ArrowDown' || k === 'ArrowUp' || k === 'Tab')) {
        ev.preventDefault(); const items = [...sug.children]; let i = items.findIndex((x) => x.classList.contains('act'));
        items.forEach((x) => x.classList.remove('act')); i = (i + (k === 'ArrowUp' ? -1 : 1) + items.length) % items.length; items[i].classList.add('act');
        items[i].scrollIntoView({ block: 'nearest' }); return;
      }
      if (k === 'Enter' || (k === ' ' && !(this.req && this.req.type === 'text'))) {
        ev.preventDefault();
        const act = sug.querySelector('.act'); let v = inp.value;
        if (!sug.classList.contains('hidden') && act && !this.cmd) v = act.dataset.cmd;
        sug.classList.add('hidden');
        inp.value = ''; this.submit(v); this.refreshPreview(); return;
      }
      if ((k === 'ArrowUp' || k === 'ArrowDown') && !this.cmd && this.cmdHist.length) {
        ev.preventDefault(); if (this.histIdx < 0) this.histIdx = this.cmdHist.length;
        this.histIdx = Math.max(0, Math.min(this.cmdHist.length - 1, this.histIdx + (k === 'ArrowUp' ? -1 : 1))); inp.value = this.cmdHist[this.histIdx]; return;
      }
      if (k === 'Delete' && !this.cmd && this.selection.size && !inp.value) { ev.preventDefault(); this.runCommand('ERASE'); return; }
      if (t !== inp && k.length === 1) inp.focus();
    }
    /** Làm việc gắn với phím tắt (bảng phím: keys.js) */
    runKey(a) {
      if (a === '@hist') { const h = $('#cmdHistory'); h.style.height = h.style.height === '260px' ? '' : '260px'; return; }
      if (a === '@tab+' || a === '@tab-') { this.stepTab(a === '@tab+' ? 1 : -1); return; }
      if (a[0] === '@') { this.toggle(a.slice(1)); return; }
      if (a === 'CLOSE') { this.closeTab(); return; } if (a === 'COPYCLIP') { this.copyClip(); return; }
      if (this.cmd) this.cancel(true); $('#cmdInput').value = ''; $('#cmdSuggest').classList.add('hidden');
      const own = { UNDO: () => this.undo(), REDO: () => this.redo(), SAVE: () => this.fileSave(false), SAVEAS: () => this.fileSave(true), OPEN: () => this.fileOpen(), SELECTALL: () => this.selectAll(), PASTECLIP: () => this.pasteClip(), PLOT: () => this.plot() }[a];
      if (own) own(); else if (a[0] === '!') this.runScript(a.slice(1)); else this.ui.run(a);
    }
    /** Lời nhắc của các nút trạng thái ghi đúng phím đang dùng */
    syncKeys() { document.querySelectorAll('.tog').forEach((b) => { if (!b.dataset.tip) { b.dataset.tip = b.title; b.setAttribute('data-noi18n', ''); } b.title = CAD.Keys.tip(this.opt.keys, b.dataset.tip); }); }
    onInput() {
      const inp = $('#cmdInput'); const s = inp.value.trim().toUpperCase(); const sug = $('#cmdSuggest');
      this.refreshPreview(); this.view.redraw();
      if (this.cmd || !s || !/^[A-Z]/.test(s)) { sug.classList.add('hidden'); return; }
      const items = [];
      for (const [a, n] of Object.entries(C.ALIASES)) if (a.startsWith(s)) items.push([a, n]);
      items.sort((x, y) => (x[0] === s ? -1 : y[0] === s ? 1 : x[0].length - y[0].length || x[0].localeCompare(y[0])));
      sug.innerHTML = '';
      items.slice(0, 12).forEach(([a, n], i) => {
        const d = document.createElement('div'); d.dataset.cmd = a; if (i === 0) d.className = 'act';
        d.innerHTML = `<b>${a}</b>${a !== n ? ' → ' + n : ''}<small>${C.COMMANDS[n].desc}</small>`;
        d.addEventListener('mousedown', (ev) => { ev.preventDefault(); inp.value = ''; sug.classList.add('hidden'); this.runCommand(a); });
        sug.append(d);
      });
      sug.classList.toggle('hidden', !items.length);
    }

    toggle(k) { this.tog[k] = !this.tog[k]; if (k === 'ortho' && this.tog.ortho) this.tog.polar = false; if (k === 'polar' && this.tog.polar) this.tog.ortho = false; this.applyToggles(); this.print(`<${k.toUpperCase()} ${this.tog[k] ? 'bật' : 'tắt'}>`); if (k === 'snap' && this.tog.snap) this.print(CAD.Keys.tip(this.opt.keys, 'SNAP: con trỏ nhảy theo từng bước lưới. Muốn bắt vào đầu mút, trung điểm, tâm… của đối tượng thì dùng OSNAP (F3).')); this.saveSettings(); }
    applyToggles() {
      document.querySelectorAll('.tog').forEach((b) => b.classList.toggle('on', !!this.tog[b.dataset.tog]));
      this.view.showGrid = this.tog.grid; this.view.showLwt = this.tog.lwt; this.view.gridSpacing = this.snapSpacing; this.view.redraw();
    }

    bindEvents() {
      const cv = this.view.canvas;
      cv.addEventListener('mousemove', (e) => this.onMouseMove(e));
      cv.addEventListener('mousedown', (e) => this.onMouseDown(e));
      window.addEventListener('mouseup', (e) => this.onMouseUp(e));
      cv.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
      cv.addEventListener('contextmenu', (e) => e.preventDefault());
      cv.addEventListener('auxclick', (e) => { if (e.button === 1) e.preventDefault(); });
      cv.addEventListener('dblclick', (e) => {
        if (this.cmd) return;
        const r = cv.getBoundingClientRect(); const sx = e.clientX - r.left, sy = e.clientY - r.top;
        const d = this.doc; const L = d.curLayout();
        if (L && !d.vpId) { // nhấp đúp vào ô của khung tên dạng khối: sửa / thêm chữ ngay tại ô
          const X = CAD.Layout.TBT, w = this.view.toWorld(sx, sy), fe = X.find(d, L);
          if (fe && !X.deny(d, fe)) {
            const o = X.hit(d, fe, w, 2 / this.view.scale); if (o) { this.ui.tbCellDialog(fe, o); return; }
            if (!L.ents.some((v) => v.type === 'vport' && d.isVisible(v) && CAD.Layout.inVport(v, w, 0)) && X.isSmall(d, fe, X.cell(d, fe, w))) { this.ui.tbCellDialog(fe, null, X.spot(d, fe, w)); return; }
          }
        }
        if (L) { // vào/ra khung nhìn
          const av = this.view.paperFrame && d.activeVp(); const w = this.view.toWorld(sx, sy);
          const pp = av ? CAD.Layout.modelToPaper(av, w) : w; const tol = 6 / (av ? this.view.scale / av.scale : this.view.scale);
          const inside = (v) => CAD.Layout.inVport(v, pp, tol);
          const hit = [...L.ents].reverse().find((v) => v.type === 'vport' && d.isVisible(v) && inside(v));
          if (av) { if (!hit) { this.exitVport(); return; } if (hit.id !== av.id) { this.enterVport(hit); return; } }
          else if (hit) { const ent = this.pick(sx, sy); if (!ent || ent.type === 'vport' || ent.type === 'tblock') { this.enterVport(hit); return; } }
        }
        if (!this.opt.dbl) return;
        const ent = this.pick(sx, sy);
        if (ent && ent.tb && this.doc.isEditable(ent) && CAD.TblEdit.is(ent, this.doc)) { this.ui.tableDialog(ent, CAD.TblEdit.at(this.doc, ent, this.view.toWorld(sx, sy))); return; } // nhấp đúp bảng: sửa ô
        if (ent && ent.type === 'insert' && this.doc.isEditable(ent) && CAD.Blocks.attDefs(this.doc.blocks[String(ent.name).toUpperCase()]).some((a) => !a.constant)) { this.ui.attEditDialog(ent); return; } // nhấp đúp khối có thuộc tính: sửa giá trị
        if (ent && ent.type === 'mleader' && ent.tx && this.doc.isEditable(ent)) { this.ui.mleaderText(ent); return; }
        if (ent && ent.type === 'text' && this.doc.isEditable(ent)) { this.ui.mtextDialog({ e: ent }); return; } // nhấp đúp chữ: soạn nội dung
        if (ent) { this.selection.clear(); this.selection.add(ent.id); this.ui.toggleProps(true); this.onSelChange(); }
      });
      cv.addEventListener('mousedown', (e) => { if (e.button === 1) { const now = performance.now(); if (now - (this._mmT || 0) < 350) this.view.zoomExtents(); this._mmT = now; } });
      cv.addEventListener('mouseleave', () => { this.view.cursor = null; this.mouse.cx = null; this.view.snapMark = null; this.dropHover(); $('#dynTip').classList.add('hidden'); this.view.redraw(); });
      window.addEventListener('resize', () => this.view.resize());
      new ResizeObserver(() => this.view.resize()).observe($('#canvasWrap'));
      window.addEventListener('keydown', (e) => this.onKeyDown(e)); for (const n of ['keydown', 'keyup']) window.addEventListener(n, (e) => { if (e.key === 'Shift') this.onShift(n === 'keydown'); });
      $('#cmdInput').addEventListener('input', () => this.onInput());
      document.querySelectorAll('.tog').forEach((b) => {
        b.addEventListener('click', () => { this.toggle(b.dataset.tog); this.focusCanvas(); });
        b.addEventListener('contextmenu', (e) => { e.preventDefault(); if (b.dataset.tog === 'infer') this.ui.consSetDialog(); else this.ui.osnapDialog(); });
      });
      $('#fileInput').addEventListener('change', (e) => { this.openFiles([...e.target.files]); e.target.value = ''; });
      window.addEventListener('beforeunload', (e) => { if (!native && this.tabs.some((t) => this.hasWork(t.doc))) { e.preventDefault(); e.returnValue = ''; } });
      // Kéo thả file DXF
      window.addEventListener('dragover', (e) => e.preventDefault());
      window.addEventListener('drop', (e) => {
        e.preventDefault(); const pats = [...e.dataTransfer.files].filter((x) => /\.pat$/i.test(x.name)); if (pats.length) { this.loadPatFiles(pats); return; }
        const ctb = [...e.dataTransfer.files].filter((x) => /\.[cs]tb$/i.test(x.name)); if (ctb.length) { this.loadCtbFiles(ctb); return; }
        const shx = [...e.dataTransfer.files].filter((x) => /\.shx$/i.test(x.name)); if (shx.length) { this.loadShxFiles(shx); return; }
        this.openFiles([...e.dataTransfer.files].filter((f) => /\.(dxf|dwg)$/i.test(f.name)));
      });
      if (native) native.onMenu((cmd) => { if (cmd.startsWith('!')) this.runScript(cmd.slice(1)); else this.runCommand(cmd); this.focusCanvas(); });
      if (native && native.onOpenPath) native.onOpenPath((r) => this.enqueue(() => this.openResult(r)));
      if (native && native.onWhatsNew) native.onWhatsNew((r) => this.ui.whatsNewDialog(r));
      if (native && native.onUpdateOffer) native.onUpdateOffer((st) => this.ui.whatsNewDialog({ offer: st, install: () => native.updateAction() }));
    }

    /* ================= Clipboard ================= */
    /** how: 'orig' dán đúng toạ độ cũ, 'block' dán thành một khối, không ghi: hỏi điểm chèn */
    pasteClip(how, inner) {
      if (!this.clip) return; const clip = this.clip; const app = this;
      this.print(`Lệnh: ${how === 'orig' ? 'PASTEORIG' : how === 'block' ? 'PASTEBLOCK' : 'PASTECLIP'}`, 'cmd');
      const f = clip.from === this.doc ? 1 : CAD.Units.factor(clip.u, CAD.Units.here(this.doc)), at = (c) => M.mul(M.translate(c.x, c.y), M.mul([f, 0, 0, f, 0, 0], M.translate(-clip.base.x, -clip.base.y))); // dán sang bản vẽ khác đơn vị: đổi tỉ lệ
      if (f !== 1) this.print(CAD.t(`Đổi đơn vị ${CAD.t(CAD.Units.name(clip.u))} → ${CAD.t(CAD.Units.name(CAD.Units.here(this.doc)))}: nhân tỉ lệ ${G.fmt(f, 6)}.`));
      const gen = (function* () {
        const p = how === 'orig' ? { x: clip.base.x * f, y: clip.base.y * f } : yield C.P('Chỉ định điểm chèn', { preview: (c) => clip.ents.slice(0, 300).map((e) => Object.assign(E.transform(E.clone(e), at(c)), { _c: '#9fc5ff' })) });
        if (!C.isPt(p)) return;
        if (how === 'block') { app.commit('PASTE', () => { const I = { x: 0, y: 0 }, L = app.clipEnts(clip).map((e) => { const x = E.transform(E.clone(e), at(I)); for (const k of ['id', 'assoc', 'xd', 'xk']) delete x[k]; CAD.Tbl.free(x); return x; }), n = CAD.Commands.freeBlock(app.doc); CAD.Blocks.define(app.doc, n, I, L); app.doc.add({ type: 'insert', name: n, p: G.copy(p), sx: 1, sy: 1, rot: 0 }); }); return; }
        app.commit('PASTE', () => { const to = new Map(); let n = 0; app.selection.clear(); for (const e of app.clipEnts(clip)) { const i = clip.ents.indexOf(e), x = E.transform(E.clone(e), at(p)); delete x.id; if (x.xd && clip.from !== app.doc) x.xd = CAD.Keep.xfree(x.xd); if (x.xk && clip.from !== app.doc) x.xk = CAD.Keep.xkfree(x.xk); if (clip.from !== app.doc) CAD.Tbl.free(x); app.doc.add(x, true); app.selection.add(x.id); to.set(clip.ids[i < 0 ? n : i], x.id); n++; } CAD.Cons.copy(app.doc, to, at(p), clip.cons || []); });
      })();
      if (inner) return gen; this.startGen('PASTECLIP', gen);
    }

    /* ================= Tệp tin ================= */
    *fileNew() { this.newTab(); this.doc.emit('change'); this.doc.emit('layers'); this.print('Bản vẽ mới.'); }
    async fileOpen() {
      if (this.cmd) this.cancel(true);
      if (native && native.pickFiles) { const L = await native.pickFiles(); if (L && L.length) await this.openPaths(L); } else if (native) this.openNative(null);
      else $('#fileInput').click();
    }
    /** Mở qua Electron. DWG đọc bằng mã riêng; opts.oda: buộc dùng ODA File Converter (dự phòng khi mã riêng không đọc được) */
    async openNative(p, opts) {
      if (opts && opts.oda) this.print('Đang chuyển DWG sang DXF bằng ODA File Converter…');
      const r = await native.openFile(p, opts); if (r && opts && opts.tab) { if (r.error || r.needOda) return this.openResult(r); return this.loadDXF(r.data, r.name, r.path, !!r.dwg, { oda: true, tab: opts.tab }); }
      return this.openResult(r);
    }
    /** Mở kết quả đọc file (trả về Promise: xong khi bản vẽ đã nạp) */
    openResult(r) {
      if (!r) return Promise.resolve(null);
      if (r.needOda) { this.ui.odaDialog({ file: r.name }, () => this.openNative(r.path, { oda: true })); return Promise.resolve(null); }
      if (r.error) { this.print('Không mở được "' + r.name + '": ' + r.error, 'err'); return Promise.resolve(null); }
      if (this.gotoOpen(r.path)) return Promise.resolve(null);
      return this.loadDXF(r.data, r.name, r.path, !!r.dwg, { oda: !!r.dwg, tab: r.tab });
    }
    /** Đọc DXF (hoặc DXF do ODA chuyển từ DWG). File lớn đọc ở luồng nền (Web Worker): giao diện vẫn phản hồi, có tiến độ và nút Huỷ.
     *  opts.worker: true/false ép dùng / không dùng luồng nền. Trả về Promise kết quả đọc (null nếu lỗi / huỷ). */
    /** Báo tiến trình chính việc đang làm (ghi vào crash.log nếu trang bị dừng) */
    crumb(s) { if (native && native.crumb) try { native.crumb(`${s} | bản vẽ: ${this.doc.fileName || '(mới)'}, ${this.doc.model.length} đối tượng`); } catch (e) { /* bỏ qua */ } }
    loadDXF(data, name, path, fromDwg, opts = {}) {
      const u8 = data instanceof Uint8Array ? data : new Uint8Array(data);
      this.crumb(`mở ${name} (${(u8.length / 1048576).toFixed(1)} MB)`);
      const own = CAD.DWG && CAD.DWG.isDwg(u8); if (own) fromDwg = true; // DWG: đọc bằng mã riêng
      /** Mã riêng không đọc được DWG (file lỗi/lạ): bản cài đặt chuyển sang ODA File Converter */
      const fail = (msg) => {
        if (own && native && path && !opts.oda) { this.print(`Không đọc trực tiếp được "${name}" (${msg}). Thử lại bằng ODA File Converter…`); return this.openNative(path, opts.tab ? { oda: true, tab: opts.tab } : { oda: true }); }
        this.print((own ? 'Không đọc được file DWG: ' : 'Không đọc được file DXF: ') + msg + (own && !native ? ' — hãy dùng bản cài đặt CADIQQ (có ODA dự phòng) hoặc chuyển sang DXF.' : ''), 'err'); return null;
      };
      if (this.loading) { this.print(CAD.t(`Đang mở "${this.loading.name}", chờ xong hoặc bấm Huỷ.`), 'err'); return Promise.resolve(null); }
      const t0 = performance.now(); this._peekView = null;
      const bg = opts.worker != null ? opts.worker : u8.length >= (own ? App.WORKER_DWG : App.WORKER_MIN) && typeof Worker !== 'undefined';
      const done = (st) => { this.afterLoad(st, name, path, fromDwg, t0); return st; };
      const sync = () => {
        const d = new CAD.Doc(), was = CAD.curDoc; CAD.curDoc = d; let st;
        try { st = CAD.DXF.load(d, u8); } catch (err) { CAD.curDoc = was; console.error(err); return fail(err.message); } // hỏng: bản vẽ đang mở còn nguyên
        this.adoptDoc(d, opts.tab); return done(st);
      };
      if (!bg) return Promise.resolve(sync());
      return this.loadInWorker(u8, name, opts.tab, path).then(done, (err) => {
        if (err && err.cancel) { this.print(CAD.t(`Đã huỷ mở "${name}".`)); return null; }
        if (err && err.parse) return fail(err.message);
        console.warn('Luồng nền:', err); return sync(); // không tạo được luồng nền (vd. môi trường chặn Worker): đọc trực tiếp
      });
    }
    /** Tạo sẵn một luồng nền đọc file lúc rảnh (nạp script + dịch WebAssembly mất ~0,5 s): lần mở file sau dùng ngay */
    warmWorker() {
      if (this._spare || typeof Worker === 'undefined') return;
      try { this._spare = new Worker('js/dxfworker.js'); this._spare.onerror = (ev) => { ev.preventDefault(); this._spare = null; }; } catch (e) { this._spare = null; }
    }
    /** Đọc trong Web Worker, nhận kết quả theo khúc rồi nạp vào bản vẽ hiện tại */
    loadInWorker(u8, name, tab, path) {
      return new Promise((resolve, reject) => {
        let w = this._spare; this._spare = null; if (w) w.onerror = null;
        if (!w) try { w = new Worker('js/dxfworker.js'); } catch (e) { reject(e); return; }
        setTimeout(() => this.warmWorker(), 4000); // luồng dự phòng cho lần mở sau
        const box = this.ui.loadingBox ? this.ui.loadingBox(name, () => { finish(); this._peekView = null; reject({ cancel: true }); }) : null;
        let geo = CAD.Geo && !CAD.Geo.off ? new CAD.Geo.Pair(w) : null; // dựng hình bao, đỉnh GPU cùng luồng đọc tệp
        let pre = null; // hình sơ bộ hiện dần trong lúc đọc
        const ah = CAD.Geo && !this.noAhead ? new CAD.Geo.Ahead() : null; if (geo) geo.ahead = ah; // đối tượng gửi trước: mở gói, tính hình bao trong lúc luồng nền còn đang chuyển phần sau
        const unpack = CAD.Pack.receiver(); let ahOn = false; const ahGo = () => { if (ahOn || !geo) return; ahOn = true; const f = () => { ahOn = false; if (ah.stop) return; try { if (ah.work(12)) ahGo(); else if (ah.t < ah.T.length) setTimeout(ahGo, 30); } catch (e) { console.warn('Hình bao tính trước:', e); ah.stop = true; } }; setTimeout(f, 0); };
        this._peekView = null; const finish = () => { if (ah) ah.stop = true; if (pre) { this._peekView = pre.view(); pre.close(); } if (geo) geo.kill(); if (this.loading && this.loading.shx && this.loading.old === this.doc) { if (this.cur) this.cur.shxGen = this._shxGen; this.view.refreshGeometry(); } try { w.terminate(); } catch (e) { /* bỏ qua */ } this.loading = null; if (box) box.close(); if (this.view.hold) { this.view.hold = false; this.view.redraw(); } };
        this.loading = { name, worker: w, path: path || '', old: this.doc };
        const parts = { meta: null, blocks: {}, model: [] }; let started = false;
        const stage = { read: 'Đọc file', convert: 'Chuyển đối tượng', send: 'Nạp vào bản vẽ' };
        w.onmessage = (ev) => {
          const m = ev.data; started = true;
          try {
            if (m.t === 'pre') { if (!pre && box && box.host && CAD.Peek && !this.noPeek) pre = new CAD.Peek.Painter(box.host, this.view.bg, this.view.lightBg, { paperBg: this.view.bgPaper, wheel: (e) => this.wheelK(e) }); if (pre) pre.add(m.F, m.o, m.P, m.X); }
            else if (m.t === 'progress') { if (box) box.set(m.p, CAD.t(stage[m.s] || m.s)); }
            else if (m.t === 'early') { ah.add(unpack(m), m); ahGo(); }
            else if (m.t === 'meta') { parts.meta = JSON.parse(m.json); if (ah) ah.meta(parts.meta); if (geo) geo.begin(parts.meta); }
            else if (m.t === 'blocks') unpack(m).forEach((b, i) => { parts.blocks[m.names[i]] = b; });
            else if (m.t === 'ents') { const a = unpack(m); for (let i = 0; i < a.length; i++) parts.model.push(a[i]); if (box) box.set(0.92 + 0.08 * (parts.model.length + (ah ? ah.L.length : 0)) / Math.max(1, parts.meta.nModel), CAD.t(stage.send)); }
            else if (m.t === 'done') {
              if (ah) ah.stop = true; if (m.ord) { const o = m.ord, R = parts.model, A = ah.L, M = new Array(o.length); let r = 0; for (let i = 0; i < o.length; i++) M[i] = o[i] >= 0 ? A[o[i]] : R[r++]; parts.model = M; } // ghép lại đúng thứ tự bản vẽ
              this.view.hold = true; const st = this.applyLoaded(parts, tab); if (geo) geo.join(this.doc, m.ord); if (!geo) try { w.terminate(); } catch (e) { /* bỏ qua */ }
              // dựng chỉ mục không gian từng lát (giao diện vẫn phản hồi), rồi mới vẽ lần đầu
              const d = this.doc, tw = performance.now(); let sp = null;
              let gpu = undefined; // dựng sẵn hình GPU theo lát (hộp tiến độ vẫn hiện, giao diện vẫn phản hồi)
              // lát 40 ms, nhường luồng bằng MessageChannel: setTimeout(0) lồng nhau bị trình duyệt giữ ≥ 4 ms mỗi lần
              // (lát 12 ms + chờ + vẽ khung làm bước này chậm gần gấp đôi), giao diện vẫn phản hồi
              const mc = typeof MessageChannel === 'function' ? new MessageChannel() : null; if (mc) mc.port1.onmessage = () => step();
              const next = () => { if (mc) mc.port2.postMessage(0); else setTimeout(step, 0); };
              let mg, spg = null; const wait = () => { geo.wake = next; setTimeout(() => { if (geo && geo.wake === next) { if (geo.late()) geo.fail('quá lâu'); else { geo.wake = null; next(); } } }, 1000); };
              /** Dựng cùng luồng nền. false: chưa xong (đã hẹn chạy tiếp); true: xong; null: bỏ, tự dựng */
              const useGeo = () => {
                if (geo.dead || geo.n !== d.model.length || (spg && (d._spatial !== spg || geo.shx !== CAD.SHX.ver()))) return null; const st = geo.st;
                if (st === 'fonts' || st === 'box') { if (box) box.set(0.97, CAD.t('Dựng chỉ mục không gian')); if (geo.work(d, 16)) next(); else wait(); return false; }
                const ix = CAD.Spatial.lazyIndex(d, d.model); if (!spg) { spg = d._spatial; ix.pre = geo.bb; }
                if (st === 'boxed') { const q = this.view.planGL(() => geo.extents(d)); if (q) geo.bake(d, q.g, q.scale); else geo.st = 'skip'; }
                if (!ix.prime(40)) { next(); return false; } if (geo.st === 'skip') return true;
                if (geo.st !== 'done') { if (box) box.set(0.985, CAD.t('Dựng hình')); if (geo.work(d, 16)) next(); else if (geo.st !== 'done') wait(); else next(); return false; }
                if (!mg) mg = geo.finisher(d, ix); if (mg(40)) return true; next(); return false;
              };
              const step = () => {
                if (!this.loading) { if (mc) mc.port1.close(); return; }
                // phông nét SHX còn đang đọc: chờ (tối đa 1,5 s) — phông tới giữa chừng thì hình bao chữ đổi, chỉ mục và hình GPU phải làm lại từ đầu
                if (CAD.SHX && !CAD.SHX.off && CAD.SHX.pending(d) && performance.now() - tw < 1500) { setTimeout(step, 10); return; }
                if (geo) { let r = null; try { r = useGeo(); } catch (e) { console.warn('Dựng hình ở luồng nền:', e); } if (r === false) return; if (r) { if (mc) mc.port1.close(); finish(); resolve(st); return; } geo.kill(); geo = null; const q = CAD.GL && CAD.GL.layer(); if (q) q.cancelJob(); if (d._spatial) { const ix = CAD.Spatial.lazyIndex(d, d.model); if (ix.pre) d._spatial = new WeakMap(); } }
                if (gpu !== undefined && d._spatial !== sp) gpu = undefined; // phông tới muộn: dựng lại theo chỉ mục mới
                const ix = d.model.length >= CAD.Spatial.MIN ? CAD.Spatial.lazyIndex(d, d.model) : null;
                if (ix && !ix.prime(40)) { if (box) box.set(0.97, CAD.t('Dựng chỉ mục không gian')); next(); return; }
                if (gpu === undefined) { sp = d._spatial; try { gpu = this.view.prebuildGL(); } catch (e) { gpu = null; } }
                if (gpu) { let ok = true; try { ok = gpu(40); } catch (e) { ok = true; } if (!ok) { if (box) box.set(0.985, CAD.t('Dựng hình')); next(); return; } }
                if (mc) mc.port1.close();
                finish(); resolve(st);
              };
              step();
            }
            else if (m.t === 'error') { finish(); reject({ parse: true, message: m.msg }); }
            else if (geo) geo.on(m);
          } catch (err) { finish(); reject({ parse: true, message: err.message }); }
        };
        w.onerror = (ev) => { ev.preventDefault(); finish(); reject(started ? { parse: true, message: ev.message || 'Worker' } : new Error(ev.message || 'Worker')); };
        w.postMessage({ buf: u8, peek: !this.noPeek, ahead: !!ah, tt: CAD.Fonts.table() }); // sao chép (không chuyển quyền): còn dữ liệu để đọc trực tiếp nếu luồng nền hỏng
      });
    }
    /** Nạp kết quả từ luồng nền vào bản vẽ (giống phần cuối của CAD.DXF.load) */
    applyLoaded(parts, tab) {
      const M = parts.meta, d = CAD.docOf(parts);
      d.dirty = false; d.clearUndo(); this.adoptDoc(d, tab); d.emit('change'); d.emit('layers');
      return M.st;
    }
    afterLoad(st, name, path, fromDwg, t0) {
      this.doc.fileName = name; this.doc.filePath = path || null; this.doc.dirty = false;
      if (CAD.SHX) { CAD.SHX.retry(); this._shxRep = null; CAD.SHX.prefetch(this.doc); } // phông chưa thấy: tìm lại (thư mục bản vẽ mới)
      this.loadImages(this.doc);
      this.doc.fileFormat = fromDwg ? 'DWG' : 'DXF';
      this.crumb('đã mở ' + name);
      this.selection.clear(); this.view.rot = CAD.UCS.twist(this.doc); this.view.zoomExtents(); { const p = this._peekView, V = this.view; this._peekView = null; if (p && !V.rot) { V.pushView(); V.scale = p.s; V.ox = p.ox; V.oy = p.oy; V.afterViewChange(); V.redraw(); } } this.updateTitle(); this.ui.refreshAll();
      clearTimeout(this._asT); this._asPending = true; this._asT = setTimeout(() => this.autosave(), 1500); // ghi tham chiếu file (khởi động lại thì mở lại)
      if (fromDwg) {
        const DV = { AC1012: 'R13', AC1014: 'R14', AC1015: '2000', AC1018: '2004', AC1021: '2007', AC1024: '2010', AC1027: '2013', AC1032: '2018' };
        this.doc.dwgVer = DWG_SAVE[st.version] || 'ACAD2000'; // lưu lại: giữ đời gần nhất mà mã riêng ghi được
        this.print(`Đã mở "${name}" (${st.dwg ? 'DWG ' + (DV[st.version] || st.version) : 'DWG, qua ODA File Converter'}): ${st.count} đối tượng, ${this.doc.layers.length} layer, ${Math.round(performance.now() - t0)} ms.`, 'ok');
      }
      else this.print(`Đã mở "${name}" (DXF ${st.version}): ${st.count} đối tượng, ${this.doc.layers.length} layer, ${Math.round(performance.now() - t0)} ms.`, 'ok');
      const un = Object.entries(st.unsupported); if (un.length) this.print('Bỏ qua (chưa hỗ trợ): ' + un.map(([k, v]) => `${k}×${v}`).join(', '), 'err');
      this.doc.dropped = un.length ? st.unsupported : null;
      if (CAD.Xref.names(this.doc).length) this.xrefJob = this.loadXrefs(null, true);
      this.primeUndoLater();
    }
    /** Dựng bản nền hoàn tác từng phần lúc rảnh (bản vẽ lớn: lệnh đầu tiên khỏi phải chờ) */
    primeUndoLater() {
      const d = this.doc; clearTimeout(this._primeT);
      const step = () => { if (this.doc !== d || this.loading) return; if (this.view.glBusy()) { this._primeT = setTimeout(step, 200); return; } /* đang dựng hình GPU lần đầu: nhường */ if (!d.primeUndo(12)) this._primeT = setTimeout(step, 30); };
      this._primeT = setTimeout(step, 400);
    }
    /** Định dạng lưu hiện tại: R2018 | R2013 | R2010 | R2007 | R2004 | R2000 | R12 | DWG:ACAD2000/2004/2007/2010/2013/2018 (mã riêng) */
    saveFormat() { const d = this.doc; if (d.fileFormat !== 'DWG') return d.dxfVersion || 'R2018'; return 'DWG:' + (d.dwgVer && (native || DWG_OWN[d.dwgVer]) ? d.dwgVer : 'ACAD2000'); }
    async fileSave(as, format, opts = {}) {
      if (this.cmd) this.cancel(true);
      const d = this.doc;
      if (d.edit) { this.print(`Đang sửa khối "${d.edit.name}". Hãy đóng phiên sửa (${d.edit.kind === 'BEDIT' ? 'BCLOSE' : 'REFCLOSE'}) trước khi lưu.`, 'err'); return; }
      if (as && !format && this.ui.saveAsDialog) { this.ui.saveAsDialog(this.saveFormat(), (v) => this.fileSave(true, v), !!(native && native.odaStatus)); return; }
      const prevFmt = this.saveFormat();
      if (format) { if (format.startsWith('DWG:')) { d.fileFormat = 'DWG'; d.dwgVer = format.slice(4); } else { d.fileFormat = 'DXF'; d.dxfVersion = format; } }
      const dwg = d.fileFormat === 'DWG';
      if (dwg && (!d.dwgVer || (!native && !DWG_OWN[d.dwgVer]))) d.dwgVer = 'ACAD2000';
      const own = dwg && !!DWG_OWN[d.dwgVer]; // DWG 2000/2004/2007/2010/2013/2018: ghi bằng mã riêng (Rust); đời khác (nếu có) qua ODA
      const ver = dwg ? 'R2018' : (d.dxfVersion || 'R2018');
      if (dwg && !own) {
        const st = native.odaStatus ? await native.odaStatus() : { found: false };
        if (!st.found) { this.ui.odaDialog({ save: true }, () => this.fileSave(as, format)); return; }
      }
      const base = this.docName(d).replace(/\.\w+$/, '');
      const ext = dwg ? '.dwg' : '.dxf';
      const keepPath = !as && d.filePath && d.filePath.toLowerCase().endsWith(ext) && prevFmt === this.saveFormat() ? d.filePath : null;
      // Lưu đè lên file gốc có đối tượng chưa hỗ trợ: các đối tượng đó sẽ mất → hỏi trước
      if (native && keepPath && d.dropped && !opts.dropOk) {
        const list = Object.entries(d.dropped).map(([k, v]) => `${k} ×${v}`).join(', ');
        this.ui.confirmDrop(d.fileName, list, (c) => { if (c === 'as') this.fileSave(true); else if (c === 'over') this.fileSave(false, format, { dropOk: true }); });
        return;
      }
      if (this.saving) { this.print('Đang lưu, chờ xong rồi lưu lại.', 'err'); return; }
      this.saving = true; const id0 = d.asId; let xOld = null; // đường dẫn tương đối của tham chiếu trước khi tính lại (lưu hỏng thì trả lại)
      const filters = dwg ? [{ name: 'AutoCAD ' + d.dwgVer.replace('ACAD', '') + ' DWG', extensions: ['dwg'] }] : [{ name: dxfName(ver), extensions: ['dxf'] }], busy = () => this.tabs.filter((t) => t.doc !== d && t.doc.filePath).map((t) => t.doc.filePath);
      let chg0 = d._chg || 0;
      try {
        let to = keepPath;
        if (native && !to && native.savePath && (CAD.Xref.names(d).some((b) => CAD.Xref.isRel(b.xref.path)) || CAD.Image.list(d).some((q) => CAD.Xref.isRel(q.path)))) { // có tham chiếu theo đường dẫn tương đối: hỏi chỗ lưu trước để ghi đúng ngay
          const w = await native.savePath({ name: base + ext, filters, busy: busy() }); if (!w) return; if (w.error) { this.print(`Không lưu: "${w.name}" đang mở ở một thẻ khác. Hãy chọn tên khác.`, 'err'); return; }
          let io = []; to = w.path; const o = CAD.Xref.names(d).map((b) => [b.xref, b.xref.path]); if (d.filePath !== to && [CAD.Xref.rebase(d, to), ...(io = CAD.Image.rebase(d, to))].some(Boolean)) { xOld = [...o, ...io.map(([e, p]) => [e, p])]; if (d.undo_) d.undo_.close(); d._chg = (d._chg || 0) + 1; }
          chg0 = d._chg || 0;
        }
        // Ghi (và đọc lại kiểm tra DWG) — bản vẽ lớn chạy ở luồng nền từ một bản chụp trạng thái: giao diện không đứng
        let res;
        try { res = await this.writeDrawing(d, own ? DWG_OWN[d.dwgVer] : null, ver); } catch (err) { console.error(err); this.print(`Không ghi được file: ${err.message}`, 'err'); return; }
        const txt = res.data;
        if (own && res.bad.length) { console.warn('DWG verify:', res.bad); this.print(`Không lưu: file DWG vừa ghi đọc lại không khớp bản vẽ (${res.bad.slice(0, 3).join('; ')}). File cũ vẫn giữ nguyên, hãy lưu thành DXF (SAVEAS).`, 'err'); return; }
        const same = () => !!this.tabOf(d) && d.asId === id0; // bản vẽ chưa bị đóng trong lúc lưu
        if (native) {
          if (dwg && !own) this.print('Đang chuyển sang DWG bằng ODA File Converter…');
          const r = await native.saveFile({ path: to, name: base + ext, data: txt, filters, dwgVer: d.dwgVer, raw: own, busy: busy(), bak: this.opt.bak });
          if (!r) return;
          if (r.error === 'BUSY') { this.print(`Không lưu: "${r.name}" đang mở ở một thẻ khác. Hãy chọn tên khác.`, 'err'); return; }
          if (r.error) { if (r.error === 'NO_ODA') this.ui.odaDialog({ save: true }, () => this.fileSave(as, format)); else this.print(`Không lưu được file (file cũ vẫn giữ nguyên): ${r.error}`, 'err'); return; }
          xOld = null; if (!same()) { this.print(`Đã lưu ${r.name}`, 'ok'); return; }
          { const f0 = d.filePath; d.filePath = r.path; if (f0 !== r.path) CAD.Image.moved(d, f0); } d.fileName = r.name; d.dropped = null; this._bak = r.bak || null;
        } else { this.download(txt, base + ext, dwg ? 'application/acad' : 'application/dxf'); if (!same()) return; d.fileName = base + ext; }
        if ((d._chg || 0) === chg0) d.dirty = false; // có sửa trong lúc đang lưu: vẫn còn thay đổi chưa lưu
        this.updateTitle();
        CAD.DXF.lastWarnings = res.warnings || CAD.DXF.lastWarnings;
        const what = dwg ? `DWG ${d.dwgVer.replace('ACAD', '')}` : `DXF ${ver} / ${{ R12: 'AC1009', R2000: 'AC1015', R2004: 'AC1018', R2007: 'AC1021', R2010: 'AC1024', R2013: 'AC1027' }[ver] || 'AC1032'}`;
        this.print(`Đã lưu ${d.fileName} (${what})`, 'ok'); if (native && this._bak) this.print(`Bản trước khi lưu được giữ ở ${this._bak.split(/[\\/]/).pop()}`); this._bak = null; if (!dwg) (CAD.DXF.lastWarnings || []).forEach((m) => this.print(m, 'err'));
      } finally { this.saving = false; if (xOld) { for (const [X, p] of xOld) X.path = p; d.blockVer = (d.blockVer || 0) + 1; if (d.undo_) d.undo_.close(); } }
    }
    /** Ghi bản vẽ thành nội dung file: { data, bad (chỗ lệch khi đọc lại DWG), warnings }.
     *  dwgVer: 'AC1015' | 'AC1018' | 'AC1021' | 'AC1024' | 'AC1027' | 'AC1032' (mã riêng) hoặc null (DXF phiên bản ver). Bản vẽ lớn: luồng nền. */
    writeDrawing(d, dwgVer, ver) {
      const sync = () => {
        if (dwgVer) { const data = CAD.DWG.write(d, { version: dwgVer }); return { data, bad: CAD.DWG.verify(d, data) }; }
        const data = CAD.DXF.save(d, { version: ver }); return { data, bad: [], warnings: CAD.DXF.lastWarnings || [] };
      };
      let n = d.allEntities().length; for (const b of Object.values(d.blocks)) n += (b.ents || []).length;
      if (n < App.SAVE_WORKER_MIN || typeof Worker === 'undefined') return Promise.resolve(sync());
      return new Promise((resolve, reject) => {
        let w; try { w = new Worker('js/saveworker.js'); } catch (e) { resolve(sync()); return; }
        const done = () => { try { w.terminate(); } catch (e) { /* bỏ qua */ } };
        const lts = {}; for (const [k, v] of Object.entries(CAD.LINETYPES)) lts[k] = v;
        w.onmessage = (ev) => { const m = ev.data; done(); if (m.error) reject(new Error(m.error)); else resolve({ data: m.data, bad: m.bad || [], warnings: m.warnings }); };
        w.onerror = (ev) => { ev.preventDefault(); done(); console.warn('Luồng nền lưu file:', ev.message); try { resolve(sync()); } catch (e) { reject(e); } }; // không chạy được luồng nền: ghi trực tiếp
        this.print('Đang lưu…');
        w.postMessage({ state: d.state(), lts: JSON.stringify(lts), dwgVer, ver, tt: CAD.Fonts.table(), fonts: CAD.SHX && (dwgVer || ver !== 'R2018') ? CAD.SHX.needed(d).map((n) => [n, CAD.SHX.raw.get(n)]).filter(([, u]) => u) : [] }); // phông nét: để tính điểm chèn của chữ có căn lề
      });
    }
    /** Ghi một file DXF phụ (WBLOCK): bản desktop mở hộp thoại lưu của hệ điều hành, bản web tải xuống */
    async saveText(name, txt, ver, full) { // full(): nội dung DXF 2018 đầy đủ, để ghi DWG
      if (native) { // chọn đuôi .dwg trong hộp thoại → chuyển sang DWG (ODA File Converter)
        const dv = this.doc.dwgVer || 'ACAD2000'; const dwgFirst = this.doc.fileFormat === 'DWG';
        let dwgData = null; if (ver !== 'R12' && DWG_OWN[dv]) { try { dwgData = CAD.DWG.write(null, { dxf: full ? full() : txt, version: DWG_OWN[dv] }); } catch (e) { dwgData = null; } } // chọn đuôi .dwg: ghi bằng mã riêng
        const fx = { name: dxfName(ver), extensions: ['dxf'] }, fw = { name: 'AutoCAD ' + dv.replace('ACAD', '') + ' DWG', extensions: ['dwg'] };
        const r = await native.saveFile({ name: dwgFirst ? name.replace(/\.dxf$/i, '.dwg') : name, data: txt, filters: dwgFirst ? [fw, fx] : [fx, fw], dwgVer: dv, dwgData });
        if (!r) { this.print('Đã huỷ ghi file.'); return null; }
        if (r.error === 'NO_ODA') { this.print('Ghi DWG cần ODA File Converter (miễn phí). Hãy cài ODA hoặc chọn đuôi .dxf.', 'err'); return null; }
        if (r.error) { this.print('Không ghi được file: ' + r.error, 'err'); return null; }
        this.print('Đã ghi ' + r.path, 'ok'); return r;
      }
      this.download(txt, name, 'application/dxf'); this.print('Đã tải xuống ' + name, 'ok'); return { name };
    }
    /** Ghi file chữ: CSV (trích xuất thuộc tính), kết quả MASSPROP */
    async saveCsv(name, txt, filters) {
      if (native) {
        const r = await native.saveFile({ name, data: txt, filters: filters || [{ name: 'CSV (Excel)', extensions: ['csv'] }] });
        if (!r) { this.print('Đã huỷ ghi file.'); return null; }
        if (r.error) { this.print('Không ghi được file: ' + r.error, 'err'); return null; }
        this.print('Đã ghi ' + r.path, 'ok'); return r;
      }
      this.download(txt, name, (filters ? 'text/plain' : 'text/csv') + ';charset=utf-8'); this.print('Đã tải xuống ' + name, 'ok'); return { name };
    }
    download(data, name, mime) {
      const a = document.createElement('a'); const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type: mime }));
      a.href = url; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
    }
    async exportSVG() {
      const svg = this.view.toSVG(); const nm = (this.doc.fileName || 'Drawing1').replace(/\.\w+$/, '') + '.svg';
      if (native) { const r = await native.saveFile({ name: nm, data: svg, filters: [{ name: 'SVG', extensions: ['svg'] }] }); if (r) this.print('Đã xuất ' + r.name, 'ok'); }
      else { this.download(svg, nm, 'image/svg+xml'); this.print('Đã xuất ' + nm, 'ok'); }
    }
    async exportPNG() {
      const bx = this.doc.isPaper() ? null : this.doc.extents(); const svg = this.view.toSVG(null, null, bx && G.bboxValid(bx) ? { unit: Math.max(bx.maxx - bx.minx, bx.maxy - bx.miny) / 420 } : {}); const img = new Image(); const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
      img.onload = async () => {
        const ext = this.doc.isPaper() ? { minx: 0, miny: 0, maxx: this.doc.curLayout().w - 1, maxy: this.doc.curLayout().h - 1 } : this.doc.extents(); const W = 3000; const ratio = G.bboxValid(ext) ? (ext.maxy - ext.miny + 1) / (ext.maxx - ext.minx + 1) : 0.7;
        const cv = document.createElement('canvas'); cv.width = W; cv.height = Math.max(1, Math.round(W * ratio));
        const c = cv.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, cv.width, cv.height); c.drawImage(img, 0, 0, cv.width, cv.height); URL.revokeObjectURL(url);
        const nm = (this.doc.fileName || 'Drawing1').replace(/\.\w+$/, '') + '.png';
        cv.toBlob(async (blob) => {
          if (native) { const r = await native.saveFile({ name: nm, data: new Uint8Array(await blob.arrayBuffer()), filters: [{ name: 'PNG', extensions: ['png'] }] }); if (r) this.print('Đã xuất ' + r.name, 'ok'); }
          else { this.download(blob, nm); this.print('Đã xuất ' + nm, 'ok'); }
        }, 'image/png');
      };
      img.src = url;
    }
    /** In hàng loạt: names = tên layout ('' = Model). o.separate: mỗi layout một file. Trả về kết quả ghi file */
    async publish(names, o = {}) {
      const TB = new Map(); for (const n of names) TB.set(n, await this.plotTable(CAD.PStyle.nameOf(this.doc, n ? this.doc.layoutByName(n) : null)));
      const d = this.doc; const LY = CAD.Layout; const base = (d.fileName || 'Drawing1').replace(/\.\w+$/, '');
      const page = (n) => { const L = n ? d.layoutByName(n) : null, PS = CAD.PageSetup, q = L || d.msPlot;
        if (q && q.plot && !(L && q.plot.t === 5)) { const c = PS.toCfg(d, L, PS.of(d, L)), pg = c.area === 'display' && !(L ? d.space === L.name : d.space === 'MODEL') ? null : this.plotPage(c, TB.get(n), L); if (pg) return { name: n || 'Model', svg: this.pageSvg(pg, c.flip), w: pg.w, h: pg.h }; } // có thiết lập trang: in đúng vùng, khổ, tỉ lệ đã đặt
        const po = this.plotOpts(L || d.msPlot, TB.get(n));
        if (!L) { const s0 = d.space; d.space = 'MODEL'; const b = d.extents(); d.space = s0; if ( G.bboxValid(b)) { const q = Math.max(b.maxx - b.minx, b.maxy - b.miny) * 0.04 + 2; po.unit = Math.max((b.maxx - b.minx + q) / 420, (b.maxy - b.miny + q) / 297); } }
        return { name: n || 'Model', svg: this.view.toSVG(null, L ? L.name : '', po), w: L ? L.w : 0, h: L ? L.h : 0 }; };
      const pages = names.map(page);
      const one = pages.map((pg) => LY.publishHTML([pg]));
      const docs = o.separate ? pages.map((pg, i) => ({ name: LY.fileSafe(base + '-' + pg.name), pages: [one[i]] })) : [{ name: LY.fileSafe(base), pages: one }];
      if (native && native.printPdf) {
        this.print(CAD.t(`Đang in ${pages.length} trang ra PDF…`));
        const r = await native.printPdf({ docs, separate: !!o.separate, path: o.path, dir: o.dir });
        if (!r) { this.print('Đã huỷ ghi file.'); return null; }
        if (r.error) { this.print('Không ghi được file: ' + r.error, 'err'); return r; }
        this.print(CAD.t(`Đã in ${pages.length} trang ra ${r.paths.length} file PDF: ${r.paths.join(', ')}`), 'ok'); return r;
      }
      // bản web: hộp thoại in của trình duyệt (chọn "Lưu dưới dạng PDF"), mọi trang trong một lần in
      const fr = document.createElement('iframe'); fr.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0'; document.body.append(fr);
      const w = fr.contentDocument; w.open(); w.write(LY.publishHTML(pages)); w.close();
      setTimeout(() => { fr.contentWindow.focus(); fr.contentWindow.print(); setTimeout(() => fr.remove(), 1000); }, 300);
      this.print(CAD.t(`Mở hộp thoại in ${pages.length} trang — chọn "Lưu dưới dạng PDF".`), 'ok'); return { pages: pages.length };
    }
    /** PLOT / Ctrl+P: hộp thoại Plot (máy in, khổ giấy, vùng in, tỉ lệ); không có giao diện thì in ngay theo thiết lập */
    plot() { if (this.ui && this.ui.plotDialog) { this.ui.plotDialog(); return; } return this.plotRun(this.plotCfg()); }
    /** Thiết lập in (nhớ trong phiên làm việc, riêng cho mô hình / layout) */
    plotCfg() {
      const L = this.doc.curLayout(); this._plot = this._plot || {};
      const key = L ? 'L' : 'M', o = this.opt, sp = () => (this.cur ? this.cur.pid || (this.cur.pid = ++App._pid) : 0) + '|' + (L ? L.name : '');
      if (!this._plot[key]) this._plot[key] = L ? { area: 'layout', paper: 'layout', orient: L.w >= L.h ? 'L' : 'P', scale: '1:1', copies: 1, mono: false, printer: o.printer } : { area: 'display', paper: o.paper, orient: 'L', scale: 'fit', copies: 1, mono: false, printer: o.printer, ox: 0, oy: 0, center: true };
      if (this._plotPrinter != null) this._plot[key].printer = this._plotPrinter;
      const c = this._plot[key], id = sp(); // bảng nét, cờ in: theo từng bản vẽ, từng layout
      if (c.sp !== id) { // bản vẽ, layout khác: lấy thiết lập trang của nó
        const q = L || this.doc.msPlot || {}, had = c.own; c.sp = id; for (const k of ['m', 'pw', 'ph', 'lim', 'n', 'own', 'win', 'view']) delete c[k]; if (had || L) Object.assign(c, L ? { area: 'layout', paper: 'layout', orient: L.w >= L.h ? 'L' : 'P', scale: '1:1', ox: 0, oy: 0, flip: false } : { area: 'display', paper: o.paper, orient: 'L', scale: 'fit', ox: 0, oy: 0, center: true, flip: false }); if (had) c.printer = o.printer;
        c.ctb = q.ctb || ''; c.pf = q.pf == null ? 160 : q.pf; if (q.plot) this.plotUse(c, CAD.PageSetup.of(this.doc, L));
      }
      return c;
    }
    /** Thiết lập trang vừa đổi: hộp thoại in lấy lại từ bản vẽ */
    _plotSync() { for (const k of ['L', 'M']) if (this._plot && this._plot[k]) this._plot[k].sp = null; }
    /** Đưa thiết lập trang S vào thiết lập của hộp thoại in */
    plotUse(c, S) { const q = CAD.PageSetup.toCfg(this.doc, this.doc.curLayout(), S), pr = c.printer; delete c.win; delete c.lim; Object.assign(c, q, { own: true }); if (S.dev === CAD.PageSetup.NONE) c.printer = pr; return c; }
    /** Nạp tệp .ctb vào CADIQQ; trả về tên bảng nạp được sau cùng */
    async loadCtbFiles(files) {
      const P = CAD.PStyle; let last = null; const have = new Set((await P.list()).filter((o) => o.src === 'user').map((o) => o.name.toUpperCase()));
      for (const f of files) {
        if (have.has(f.name.toUpperCase()) && !confirm(CAD.t(`Đã có bảng nét "${f.name}". Thay bằng bảng này?`))) continue;
        try { const T = await P.parse(new Uint8Array(await f.arrayBuffer()), f.name); if (!(await P.save(T))) throw new Error('không ghi được tệp'); last = f.name; this.print(CAD.t(`Đã nạp bảng nét "${f.name}".`), 'ok'); }
        catch (e) { this.print(CAD.t(`Không đọc được bảng nét "${f.name}"`) + ': ' + CAD.t(String(e.message || e)), 'err'); }
      }
      return last;
    }
    /** Tuỳ chọn vẽ khi in: q.pf = cờ in của layout / mô hình (32 in theo bảng nét, 64 co bề dày theo tỉ lệ, 128 in bề dày nét); T: bảng nét đã nạp */
    plotOpts(q, T) { const f = !q || q.pf == null ? 160 : q.pf, st = !!(f & 32); return { ctb: st ? T : null, noLw: !st && !(f & 128) }; }
    /** Nạp bảng nét theo tên; không có thì báo và in không kèm bảng nét */
    async plotTable(name) {
      if (!name) return null; let T = null, why = '';
      try { T = await CAD.PStyle.load(name); } catch (e) { why = CAD.t(String(e.message || e)); }
      if (T && !CAD.PStyle.fits(this.doc, name)) { this.print(CAD.t(this.doc.pst ? `Bảng nét "${name}" theo màu, bản vẽ dùng kiểu theo tên: in theo màu đối tượng. Lệnh CONVERTPSTYLES đổi cách dùng kiểu của bản vẽ.` : `Bảng nét "${name}" theo tên, bản vẽ dùng kiểu theo màu: in theo màu đối tượng. Lệnh CONVERTPSTYLES đổi cách dùng kiểu của bản vẽ.`), 'err'); return null; }
      if (!T) this.print(CAD.t(`Không có bảng nét in "${name}"${why ? ` (${why})` : ''}: in theo màu đối tượng.`), 'err');
      return T;
    }
    /** Tên các kiểu nét in dùng được: trong bảng của các layout, mô hình và tên đang có trong bản vẽ */
    pstNames() {
      const d = this.doc, P = CAD.PStyle, m = new Map([['NORMAL', 'Normal']]), add = (n) => { const k = String(n || '').replace(/_/g, ' ').toUpperCase(); if (n && k !== 'BYBLOCK' && !m.has(k)) m.set(k, n); };
      for (const q of [...d.layouts, d.msPlot]) { const T = q && q.ctb && P.fits(d, q.ctb) ? P.peek(q.ctb) : null; if (T) for (const s of T.st) add(s.name); } for (const l of d.layers) add(l.pst); if (d.pst) add(d.pst.cur); return [...m.values()];
    }
    /** Nạp bảng của các layout rồi gọi lại fn (danh sách tên kiểu đủ hơn) */
    pstReady(fn) { const d = this.doc, P = CAD.PStyle, L = [...new Set([...d.layouts, d.msPlot].map((q) => q && q.ctb).filter((n) => n && P.fits(d, n) && P.peek(n) === undefined))]; if (L.length) Promise.all(L.map((n) => P.load(n).catch(() => null))).then((r) => { if (this.doc === d && r.some(Boolean)) fn(); }); }
    /** Ghi bảng nét, cờ in vào layout / mô hình (lưu cùng bản vẽ) */
    plotApply(cfg) {
      const d = this.doc, L = d.curLayout(), q = L || d.msPlot || {}, pf = cfg.pf & 226, PS = CAD.PageSetup, vb = this.view && this.view.viewBox ? this.view.viewBox() : null;
      { const S0 = PS.of(d, L), S = PS.fromCfg(d, L, cfg, vb), key = (s) => JSON.stringify([s.n, s.dev, s.med, s.w, s.h, s.rot, s.t, s.t === 4 ? s.win : s.t === 3 ? s.vw : 0, s.ox, s.oy, s.num, s.den, s.std, s.fl, s.ctb, s.tr == null ? 1 : s.tr]); if (q.plot && key(S0) === key(S)) return false; if (q.plot || key(S0) !== key(Object.assign({}, S, { ctb: S0.ctb, fl: (S.fl & ~226) | (S0.fl & 226) }))) { this.commit('PAGESETUP', () => PS.put(d, L, S, vb)); return true; } }
      if ((q.ctb || '') === (cfg.ctb || '') && (q.pf == null ? 160 : q.pf) === pf) return false;
      this.commit('PAGESETUP', () => { const o = L || Object.assign({}, d.msPlot); if (cfg.ctb) o.ctb = cfg.ctb; else delete o.ctb; if (pf !== 160) o.pf = pf; else delete o.pf; if (!L) { if (Object.keys(o).length) d.msPlot = o; else delete d.msPlot; } });
      return true;
    }
    /** Khổ trang in [rộng, cao] mm theo thiết lập */
    plotSize(cfg, L = this.doc.curLayout()) {
      const P = CAD.Layout.PAPERS, turn = ([a, c]) => (cfg.orient === 'P' ? [Math.min(a, c), Math.max(a, c)] : [Math.max(a, c), Math.min(a, c)]);
      if (L && cfg.area === 'layout' && !cfg.sheet) return cfg.paper && cfg.paper !== 'layout' && P[cfg.paper] ? turn(P[cfg.paper]) : [L.w, L.h];
      return turn(L && cfg.paper === 'layout' ? [cfg.pw || L.w, cfg.ph || L.h] : cfg.paper === 'setup' && cfg.pw > 0 ? [cfg.pw, cfg.ph] : P[cfg.paper] || P.A3);
    }
    /** Lề thật của máy in pr cho giấy w × h mm: { m, ml, n }, { miss } khi máy không có khổ đó, null khi không hỏi được */
    async printerCaps(pr, w, h) { if (!native || !native.printerCaps || pr === '#PDF') return null; try { return await native.printerCaps(pr || '', w, h); } catch (e) { return null; } }
    /** Hỏi lề thật rồi ghi vào cfg.rc cho plotPage; gọi trước khi dựng trang in */
    async plotReal(cfg, L = this.doc.curLayout()) { const [w, h] = this.plotSize(cfg, L), pr = cfg.printer, C = await this.printerCaps(pr, w, h), q = this.plotSize(cfg, L); if (cfg.printer !== pr || q[0] !== w || q[1] !== h) return cfg.rc; if (C) cfg.rc = C; else delete cfg.rc; return C; }
    /** Trang in: { html, w, h, s } — HTML một trang đúng khổ giấy (mm), hình căn giữa */
    plotPage(cfg, T = null, L = this.doc.curLayout()) {
      const d = this.doc, LY = CAD.Layout;
      const [pw, ph] = this.plotSize(cfg, L); let svg, sw, sh, s = 1, x = null, y = 0; const po = Object.assign(this.plotOpts(cfg, T), { mono: cfg.mono, noTr: cfg.noTr });
      if (L && cfg.area === 'layout' && !cfg.sheet) {
        sw = L.w; sh = L.h;
        if (cfg.paper && cfg.paper !== 'layout' && LY.PAPERS[cfg.paper]) { s = Math.min(pw / L.w, ph / L.h); sw = L.w * s; sh = L.h * s; }
        po.lwk = (cfg.pf == null ? 160 : cfg.pf) & 64 ? 1 / (L.pk > 0 ? L.pk : 1) : 1 / s; // bề dày nét giữ đúng mm trên giấy, trừ khi chọn co theo tỉ lệ
        svg = this.view.toSVG(null, L.name, po);
      } else {
        const SH = L && cfg.area === 'layout' ? cfg.sheet : null, box = SH || (cfg.area === 'window' && cfg.win ? cfg.win : cfg.area === 'view' ? CAD.PageSetup.area(d, L, { t: 3, vw: cfg.view }) : cfg.area === 'limits' && cfg.lim ? cfg.lim : cfg.area !== 'display' || !this.view.viewBox ? CAD.PageSetup.area(d, L, { t: 1 }) : this.view.frameBox ? this.view.frameBox() : this.view.viewBox());
        if (!box || !G.bboxValid(box)) return null;
        const bw = Math.max(box.maxx - box.minx, 1e-9), bh = Math.max(box.maxy - box.miny, 1e-9), m = SH ? [0, 0, 0, 0] : cfg.rc && cfg.rc.m ? CAD.PageSetup.realM(cfg.rc, pw > ph, cfg.flip) : cfg.m || [5, 5, 5, 5]; // lề in: của máy in, không hỏi được thì của thiết lập trang, không có nữa thì 5 mm
        s = SH ? 1 / SH.k : cfg.scale === 'fit' || !LY.parseScale(cfg.scale) ? Math.min((pw - m[0] - m[2]) / bw, (ph - m[1] - m[3]) / bh) : LY.parseScale(cfg.scale); if (!(s > 0)) return null;
        sw = bw * s; sh = bh * s; if (L && cfg.pf & 64) po.lwk = s; svg = this.view.toSVG(box, L ? L.name : '', Object.assign(po, { pad: 0, unit: 1 / s, at: 1 / s }));
        if (cfg.center === false || SH) { x = m[0] + (SH ? 0 : +cfg.ox || 0); y = m[1] + (SH ? 0 : +cfg.oy || 0); } else if (m[0] !== m[2] || m[1] !== m[3]) { x = m[0] + (pw - m[0] - m[2] - sw) / 2; y = m[1] + (ph - m[1] - m[3] - sh) / 2; } // canh giữa vùng in được
      }
      svg = svg.replace(/^<svg([^>]*?) width="[^"]+" height="[^"]+"/, `<svg$1 width="${G.fmt(sw, 3)}mm" height="${G.fmt(sh, 3)}mm"`);
      const off = x != null; // gốc in: tính từ góc dưới trái vùng in được
      const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>@page{size:${G.fmt(pw, 3)}mm ${G.fmt(ph, 3)}mm;margin:0}html,body{margin:0;padding:0}body{width:${G.fmt(pw, 3)}mm;height:${G.fmt(ph, 3)}mm;${off ? 'position:relative' : 'display:flex;align-items:center;justify-content:center'};overflow:hidden${cfg.flip ? ';transform:rotate(180deg)' : ''}}svg{display:block;flex:none${off ? `;position:absolute;left:${G.fmt(x, 3)}mm;bottom:${G.fmt(y, 3)}mm` : ''}}</style></head><body>${svg}</body></html>`;
      return { html, w: pw, h: ph, s, svg, sw, sh, off, x: off ? x : (pw - sw) / 2, y: off ? y : (ph - sh) / 2 };
    }
    /** Trang in thành một hình SVG đúng khổ giấy (in hàng loạt) */
    pageSvg(pg, flip) { const f = (v) => G.fmt(v, 4), one = pg.svg.replace(/^<svg([^>]*?) width="[^"]+" height="[^"]+"/, `<svg$1 x="${f(pg.x)}" y="${f(pg.h - pg.y - pg.sh)}" width="${f(pg.sw)}" height="${f(pg.sh)}"`); return `<svg xmlns="http://www.w3.org/2000/svg" width="${f(pg.w)}mm" height="${f(pg.h)}mm" viewBox="0 0 ${f(pg.w)} ${f(pg.h)}">${flip ? `<g transform="rotate(180 ${f(pg.w / 2)} ${f(pg.h / 2)})">` : ''}${one}${flip ? '</g>' : ''}</svg>`; }
    /** In theo thiết lập: máy in (silent), '#PDF' (ghi file PDF), hoặc cfg.dialog (hộp thoại in của Windows) */
    async plotRun(cfg, ready) {
      if (!ready) await this.plotReal(cfg);
      const pg = ready || this.plotPage(cfg, cfg.ctb && (cfg.pf == null || cfg.pf & 32) ? await this.plotTable(cfg.ctb) : null); if (!pg) { this.print('Không có gì để in.', 'err'); return null; }
      const name = (this.doc.fileName || 'Drawing1').replace(/\.\w+$/, '');
      if (native && cfg.printer === '#PDF' && native.printPdf) {
        const r = await native.printPdf({ docs: [{ name: CAD.Layout.fileSafe(name), pages: [pg.html] }] });
        if (!r) { this.print('Đã huỷ ghi file.'); return null; }
        if (r.error) { this.print('Không ghi được file: ' + r.error, 'err'); return r; }
        this.print(CAD.t(`Đã in ra PDF: ${r.paths.join(', ')}`), 'ok'); return r;
      }
      if (native && native.printHtml) {
        this.print(CAD.t(`Đang gửi bản in tới ${cfg.dialog ? 'hộp thoại in' : cfg.printer || 'máy in mặc định'}…`));
        if (cfg.dialog) this.print(`Hộp thoại in của Windows mở theo khổ giấy mặc định của máy in: hãy chọn khổ ${CAD.PageSetup.paperKey(pg.w, pg.h) || `${G.fmt(pg.w, 0)}×${G.fmt(pg.h, 0)} mm`} trong Preferences.`);
        const r = await native.printHtml({ html: pg.html, page: { w: pg.w, h: pg.h }, deviceName: cfg.printer || '', copies: cfg.copies, dialog: !!cfg.dialog, color: !cfg.mono });
        if (r && r.ok) this.print(CAD.t(`Đã gửi bản in (${G.fmt(pg.w, 0)}×${G.fmt(pg.h, 0)} mm, ${cfg.copies > 1 ? cfg.copies + ' bản' : '1 bản'}).`), 'ok');
        else if (r && /cancel/i.test(r.reason)) this.print('Đã huỷ in.');
        else this.print(CAD.t(`Không in được: ${(r && r.reason) || 'lỗi không rõ'}`), 'err');
        return r;
      }
      const fr = document.createElement('iframe'); fr.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0'; document.body.append(fr);
      const w = fr.contentDocument; w.open(); w.write(pg.html); w.close();
      setTimeout(() => { fr.contentWindow.focus(); fr.contentWindow.print(); setTimeout(() => fr.remove(), 1000); }, 200);
      return { ok: true };
    }

    applyTemplate(k) {
      const t = CAD.LAYER_TEMPLATES[k]; if (!t) return;
      this.commit('TEMPLATE', () => {
        for (const l of t.layers) { const ex = this.doc.layer(l.name); if (ex) Object.assign(ex, l); else this.doc.ensureLayer(l.name, l); }
        if (k === 'ARCH') { this.doc.dimStyle.dimblk = 'tick'; this.doc.dimStyle.dimtsz = +(this.doc.dimStyle.dimasz / 2).toPrecision(9); } else this.doc.dimStyle.dimblk = 'closed';
      });
      this.print(`Đã nạp bộ layer: ${t.name} (${t.layers.length} layer).`, 'ok');
    }

    /* ================= Lưu trữ ================= */
    /** Tự lưu. Bản cài đặt: ghi ra đĩa (thư mục dữ liệu của ứng dụng), mỗi bản vẽ một file, ghi an toàn ở tiến trình chính;
     *  bản web: localStorage (một chỗ). */
    /** Chọn theo nhóm (PICKSTYLE): thêm mọi đối tượng cùng nhóm chọn được */
    grpIds(ids) { return this.pickGroup === false || !ids.length ? ids : CAD.Syms.expand(this.doc, ids).filter((id) => { const e = this.doc.get(id); return !e || !e.hid; }); }
    saveSettings() { try { localStorage.setItem('cadiqq.settings', JSON.stringify({ tbFit: C.vars.tbFit, cset: C.vars.cset, isoKeep: C.vars.isoKeep ? 1 : 0, tog: this.tog, os: [...this.osnapModes], snap: this.snapSpacing, polar: this.polarInc, prec: this.prec, opt: this.opt, pickGroup: this.pickGroup !== false })); } catch (e) { /* */ } }
    loadSettings() {
      try {
        const s = JSON.parse(localStorage.getItem('cadiqq.settings') || 'null'); if (!s) return;
        if (s.tbFit) C.vars.tbFit = s.tbFit; if (s.cset) C.vars.cset = CAD.Cons.cleanSet(s.cset); if (s.isoKeep) C.vars.isoKeep = 1; Object.assign(this.tog, s.tog || {}); if (s.os) this.osnapModes = new Set(s.os); this.snapSpacing = s.snap || 10; this.polarInc = s.polar || 15; this.prec = s.prec ?? 4; if (s.pickGroup === false) this.pickGroup = false; if (s.opt) this.opt = CAD.Options.clean(s.opt);
      } catch (e) { /* */ }
    }
  }

  App._pid = 0;
  App.WORKER_MIN = 1024 * 1024; App.WORKER_DWG = 512 * 1024; // DXF từ 1 MB, DWG từ 0,5 MB đọc ở luồng nền: có hình sơ bộ cho tới khi hình thật dựng xong, giao diện không đứng
  App.SAVE_WORKER_MIN = 3000; // bản vẽ từ 3.000 đối tượng (kể cả trong khối) lưu ở luồng nền
  CAD.App = App;
  window.addEventListener('DOMContentLoaded', () => { CAD.app = new App(); CAD.app.focusCanvas(); });
})(globalThis.CAD = globalThis.CAD || {});
