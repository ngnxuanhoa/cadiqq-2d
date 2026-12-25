/* CADIQQ — Sửa phần động của khối (tham số, hành động, ràng buộc kích thước, bảng thuộc tính) ngay khi REFEDIT.
   Các lệnh đó viết cho Block Editor: hình ở toạ độ khối, phần động ở doc.edit.dyn. Khi REFEDIT, hình nằm ở chỗ của tham chiếu
   (xoay, lật, phóng), nên lệnh chạy trên một "bản nháp" ở toạ độ khối; điểm người dùng chọn được đổi về toạ độ khối, còn mỗi lần
   lệnh chốt thay đổi thì kết quả được đưa về bản vẽ thật. Định nghĩa khối chỉ đổi khi REFCLOSE lưu. */
(function (CAD) {
  'use strict';
  const E = CAD.E, M = CAD.M, G = CAD.G, B = CAD.Blocks, C = CAD.Cons;
  const RT = CAD.Curves.affineRT; // tham chiếu phóng lệch: đường tròn của khối là elip trên bản vẽ
  const isPt = (p) => !!p && typeof p === 'object' && typeof p.x === 'number' && typeof p.y === 'number';
  const body = (e) => { const c = Object.assign({}, e); delete c.bk; return JSON.stringify(c); };

  /** Bản nháp ở toạ độ khối của phần đang sửa; null: tham chiếu có tỉ lệ 0 */
  function open(doc) {
    const ed = doc.edit, inv = B.minv(ed.m); if (!inv) return null;
    const work = B.refWorking(doc); B.ensureKeys(work);
    const s = Object.create(doc), D = B.editDyn(doc);
    Object.assign(s, { listeners: [], space: 'MODEL', vpId: null, _ixs: null, _spatial: null, undo_: null, cons: null, cp: null,
      model: work.map((e) => Object.assign(RT(E.clone(e), inv, true), { id: e.id, bk: e.bk })), nextId: doc.nextId });
    const st = B.editVis(doc), all = D && D.vis && D.vis.states;
    s.edit = { kind: 'BEDIT', name: ed.name, dyn: D ? B.lookIds(E.clone(D)) : {}, vis: st ? st.name : all && all.length ? all[0].name : null };
    s.rebuildIndex(); s.toBlock = inv;
    const key = new Map(work.map((e) => [e.bk, e.id])), own = new Map(work.map((e) => [e.id, e.id]));
    s.cons = [...C.transformCons(C.remap(doc.cons || [], own), inv), ...C.remap(ed.off || [], key)];
    s._was = new Map(s.model.map((e) => [e.id, body(e)])); s._vis = s.edit.vis; return s;
  }

  /** Đưa kết quả của bản nháp về bản vẽ đang REFEDIT (gọi trong một bước chốt thay đổi) */
  function sync(doc, s, label) {
    const ed = doc.edit, m = ed.m; B.ensureKeys(s.model); const now = new Set(s.model.map((e) => e.id)), old = new Set(B.refWorking(doc).map((e) => e.id));
    const gone = [...old].filter((id) => !now.has(id)); if (gone.length) doc.remove(gone);
    for (const e of s.model) {
      const j = body(e), w = doc.get(e.id);
      if (w && s._was.get(e.id) === j) { if (w.bk !== e.bk) { doc.touch(w); w.bk = e.bk; } continue; }
      const n = Object.assign(RT(E.clone(e), m), { id: e.id, bk: e.bk }); if (w) doc.replace(e.id, n); else doc.add(n, true); s._was.set(e.id, j);
    }
    s._was = new Map([...s._was].filter(([id]) => now.has(id))); doc.nextId = Math.max(doc.nextId, s.nextId);
    // ràng buộc: tỉ lệ X, Y khác nhau thì giữ tất cả ở toạ độ khối, như lúc mở REFEDIT
    const work = B.refWorking(doc), ents = new Map(work.map((e) => [e.id, e])), src = C.settle(s.cons || [], new Map(s.model.map((e) => [e.id, e]))), all = C.transformCons(src, m), fit = new Set(C.uneven(m) ? [] : C.settle(all, ents, true));
    const off = C.remap(src.filter((c, i) => !fit.has(all[i])), new Map(work.map((e) => [e.id, e.bk]))); if (off.length) ed.off = off; else delete ed.off;
    C.setCons(doc, [...(doc.cons || []).filter((c) => !c.r.every((r) => old.has(r[0]))), ...fit]);
    ed.tdyn = E.clone(s.edit.dyn || {}); const has = ed.tdyn.vis && ed.tdyn.vis.states && ed.tdyn.vis.states.length;
    if (!has) delete ed.vis; else if (s.edit.vis !== s._vis || /^BV/.test(label)) ed.vis = s._vis = s.edit.vis;
  }

  /** Chạy lệnh viết cho Block Editor trên bản nháp của phiên REFEDIT đang mở */
  const told = new WeakMap(); // bản vẽ → tham chiếu đã báo đơn vị (mỗi phiên REFEDIT một lần)
  function* run(cad, fn, quiet) {
    const doc = cad.doc, m = doc.edit.m, inv = B.minv(m), s = open(doc); if (!s) { cad.print('Tham chiếu có tỉ lệ 0, không thể lưu.', 'err'); return; }
    const out = (p) => M.apply(m, p), into = (p) => M.apply(inv, p), k = Math.sqrt(Math.abs(M.det(m)));
    const commit = (label, f) => cad.commit(label, () => { const r = f(); sync(doc, s, label); return r; });
    let ui; const c2 = new Proxy(cad, { get: (t, n) => { if (n === 'doc') return s; if (n === 'commit') return commit; if (n === 'ui') return ui; const v = t[n]; return typeof v === 'function' ? v.bind(t) : v; }, set: (t, n, v) => { t[n] = v; return true; } });
    ui = cad.ui ? Object.create(cad.ui, { app: { value: c2, writable: true } }) : cad.ui;
    const ask = (q) => {
      const o = Object.assign({}, q), pv = q.preview;
      if (q.base) { o.base = out(q.base); if (q.type === 'dist') o.toDist = (p) => G.dist(q.base, into(p)); }
      if (q.rect) { const a = q.rect; delete o.rect; o.preview = (p) => { const b = into(p); return [{ type: 'pline', layer: '0', closed: true, _c: '#9fc5ff', pts: [[a.x, a.y], [b.x, a.y], [b.x, b.y], [a.x, b.y]].map(([x, y]) => Object.assign(out({ x, y }), { b: 0 })) }]; }; } // khung theo trục của khối
      else if (pv) o.preview = (p) => (pv(into(p)) || []).map((e) => Object.assign(CAD.Curves.affine(e, m), e._c ? { _c: e._c } : {}));
      if (q.type === 'entity' || q.type === 'select') o.filter = (e) => s.get(e.id) != null && (!q.filter || q.filter(s.get(e.id)));
      return o;
    };
    const back = (q, a) => {
      if (q.type === 'entity') { if (!a || typeof a !== 'object') return a; const id = a.e ? a.e.id : a.id, e = s.get(id); return e ? Object.assign({}, a, { id, e }, isPt(a.pt) ? { pt: into(a.pt) } : {}) : null; }
      if (q.type === 'select') return Array.isArray(a) ? a.filter((id) => s.get(id)) : a;
      return q.type === 'point' && isPt(a) ? into(a) : a;
    };
    const kx = Math.hypot(m[0], m[1]), ky = Math.hypot(m[2], m[3]), un = Math.abs(kx - ky) > 1e-9 * (kx + ky); if (!quiet && (un || Math.abs(k - 1) > 1e-9) && told.get(doc) !== doc.edit.others) { told.set(doc, doc.edit.others); cad.print(CAD.t(`Giá trị tính theo đơn vị của khối (tham chiếu này đang phóng ${un ? `X ${G.fmt(kx, 4)}, Y ${G.fmt(ky, 4)}` : G.fmt(k, 4)} lần).`)); }
    const g = fn(c2); let r = g.next(); try { while (!r.done) { const q = r.value; r = g.next(back(q, yield ask(q))); } } finally { if (!r.done) g.return(); } return r.value;
  }

  /** Đổi hoặc xoá một ràng buộc c của khối (bấm vào nhãn, ký hiệu) trên bản nháp: phần động của khối đổi cùng lúc */
  function withDim(cad, label, c, fn) {
    const g = run(cad, function* (c2) { const q = (c2.doc.cons || []).find((x) => x.k === c.k && (C.isDim(x) ? x.n === c.n : JSON.stringify(x.r) === JSON.stringify(c.r))); if (q) c2.commit(label, () => fn(c2.doc, label === 'DCCONVERT' ? [q] : q)); }, true); while (!g.next().done);
  }

  const L = CAD.Commands.COMMANDS;
  for (const n of ['BPARAMETER', 'BVSTATE', 'BVHIDE', 'BVSHOW', 'BTABLE', 'DCLINEAR', 'DCALIGNED', 'DCRADIUS', 'DCDIAMETER', 'DCANGULAR', 'DIMCONSTRAINT', 'DCCONVERT', 'PARAMETERS', '-PARAMETERS']) {
    const f = L[n].fn; L[n].fn = function* (cad) { const ed = cad.doc.edit; return yield* (ed && ed.kind === 'REFEDIT' ? run(cad, f, /^BV/.test(n)) : f(cad)); };
  }
  // ràng buộc hình học khi tham chiếu phóng lệch: chọn trên hình của khối (đường tròn là đường tròn, không phải elip như đang thấy)
  for (const n of Object.keys(L).filter((k) => k === 'GEOMCONSTRAINT' || /^GC[A-Z]+$/.test(k))) { const f = L[n].fn; L[n].fn = function* (cad) { return yield* (C.live(cad.doc) ? run(cad, f, true) : f(cad)); }; }
  CAD.InPlace = { open, sync, run, withDim };
})(globalThis.CAD = globalThis.CAD || {});
