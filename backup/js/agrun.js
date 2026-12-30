/* CADIQQ - Đánh giá đồ thị khối động bản JavaScript (tới 1.6.86), phần số nay ở rust/glkern/src/dynb.rs. Chỉ để đối chiếu trong tests/run.js. */
(function (CAD) {
  'use strict';
  const G = CAD.G, E = CAD.E, M = CAD.M, { agParam, agDefault, agValid, xyN, stretchAs, stretchEnt } = CAD.Blocks._;
  function agOrder(A) {
    const acts = A.acts; const pin = new Map(), ain = new Map(), outP = new Map(), outA = new Map();
    for (const P of A.params) { pin.set(P.id, 0); outP.set(P.id, []); }
    acts.forEach((a) => { const src = [...new Set([a.pid, ...(a.dep && a.bpid != null && a.bpid !== a.pid ? [a.bpid] : [])])].filter((id) => outP.has(id)); ain.set(a, src.length); for (const id of src) outP.get(id).push(a);
      const dps = [...new Set([...(a.prm || []), ...(a.pp || []).map((q) => q[0])])].filter((id) => id !== a.pid && pin.has(id)); outA.set(a, dps); for (const id of dps) pin.set(id, pin.get(id) + 1); });
    const out = [], doneP = new Set(), doneA = new Set();
    const visitA = (a) => { if (doneA.has(a)) return; doneA.add(a); out.push(a); for (const id of outA.get(a)) { pin.set(id, pin.get(id) - 1); if (pin.get(id) <= 0) visitP(id); } };
    const visitP = (id) => { if (doneP.has(id)) return; doneP.add(id); for (const a of outP.get(id)) { ain.set(a, ain.get(a) - 1); if (ain.get(a) <= 0) visitA(a); } };
    for (const P of A.params) if (pin.get(P.id) <= 0) visitP(P.id);
    // vòng (các điểm kéo theo lẫn nhau): theo thứ tự gốc, nhưng tham số điểm chạy sau cùng — nó dời cả hình nên vị trí của nó gồm cả phần do bề rộng, chiều dài kéo theo
    const pt = new Set(A.params.filter((P) => P.t === 'pt').map((P) => P.id)), rest = acts.filter((a) => !doneA.has(a)); out.push(...rest.filter((a) => !pt.has(a.pid)), ...rest.filter((a) => pt.has(a.pid)));
    return out;
  }
  function agRun(blk, e, doc, list, st) {
    const D = blk.dyn, A = D.ag; const gv = (e && e.dyn && e.dyn.gv) || {};
    const pos = {}; for (const P of A.params) pos[P.id] = { p1: G.copy(P.p1), p2: P.p2 ? G.copy(P.p2) : null };
    const vals = {}, dl = {}; const ord = agOrder(A), ran = new Set();
    // vị trí đã lưu là vị trí cuối: lật / xoay chưa chạy mà có kéo theo tham số này thì phải tính ngược lại trước khi suy giá trị
    const undo = (P, p) => { if (!p) return p; for (let i = ord.length - 1; i >= 0; i--) { const a = ord[i], Q = a.pid !== P.id && !ran.has(a) && (a.prm || []).includes(P.id) ? agParam(D, a.pid) : null; if (!Q) continue; if (a.t === 'flip' && st[Q.id] && st[Q.id].flip) p = M.apply(M.mirror(Q.p1, Q.p2), p); else if (a.t === 'rot' && Q.t === 'rot' && !(P.t === 'rot' && (ord.some((b) => b.pid === P.id && (b.prm || []).includes(Q.id)))) && st[Q.id]) p = M.apply(M.rotate(Q.p1, agDefault(Q) - own(Q)), p); } return p; };
    const base = (k) => String(k).replace(/#\d+$/, ''); let om = null; const org = () => om || (om = new Map((blk.ents || []).filter((x) => x.bk).map((x) => [x.bk, x])));
    const bmv = new Map(), bAt = (a, c) => { let p = G.add(a.dep ? (pos[a.bpid] || c).p1 : (a.bp || { x: 0, y: 0 }), a.off || { x: 0, y: 0 }); if (!a.dep && a.k) for (const m of bmv.get(a.k) || []) p = M.apply(m, p); return p; }; // điểm gốc độc lập của Scale / Rotate đi theo hành động có chọn cả hành động đó (a.ka)
    // tham số đã bị lật theo: giá trị góc / XY tính trong hệ của chính nó như AutoCAD (lật xong giá trị không đổi) — ax: góc của các trục đối xứng đã qua
    const ax = {}, wv = (P, q) => { for (const a of ax[P.id] || []) q = M.apply(M.mirror({ x: 0, y: 0 }, G.polar({ x: 0, y: 0 }, a, 1)), q); return q; }, lv = (P, q) => { for (const a of (ax[P.id] || []).slice().reverse()) q = M.apply(M.mirror({ x: 0, y: 0 }, G.polar({ x: 0, y: 0 }, a, 1)), q); return q; };
    const own = (P) => {
      if (P.id in vals) return vals[P.id];
      const c = pos[P.id]; let v;
      if (st && st[P.id]) { const s = { p1: undo(P, st[P.id].p1), p2: undo(P, st[P.id].p2), flip: st[P.id].flip };
        if (P.t === 'flip') v = !!s.flip;
        else if (P.t === 'pt') v = s.p1 ? G.sub(s.p1, c.p1) : null;
        else if (s.p1 && s.p2) { if (P.t === 'lin') { const u = G.norm(G.sub(c.p2, c.p1)); v = G.dot(G.sub(s.p2, s.p1), u); } else if (P.t === 'xy') v = lv(P, G.sub(s.p2, s.p1)); else if (P.t === 'rot') v = G.normAng(G.ang({ x: 0, y: 0 }, lv(P, G.sub(s.p2, s.p1)))); else if (P.t === 'pol') { const w = lv(P, G.sub(s.p2, s.p1)); v = { d: G.len(w), a: G.normAng(G.ang({ x: 0, y: 0 }, w)) }; } }
      } else v = gv[P.id];
      if (v == null || !agValid(P, v)) v = agDefault(P);
      return (vals[P.id] = v);
    };
    // độ thay đổi riêng của tham số (tính một lần, lúc hành động đầu tiên của nó chạy) và cập nhật vị trí điểm của nó
    const delta = (P) => {
      if (P.id in dl) return dl[P.id];
      const v = own(P), c = pos[P.id]; let d = null;
      if (P.t === 'lin') { // gốc giữa (mid): hai đầu dời đối xứng
        const u = G.norm(G.sub(c.p2, c.p1)); const dL = v - G.dist(c.p1, c.p2);
        d = P.mid ? { e: G.mul(u, dL / 2), b: G.mul(u, -dL / 2) } : { e: G.mul(u, dL), b: { x: 0, y: 0 } }; c.p1 = G.add(c.p1, d.b); c.p2 = G.add(c.p2, d.e);
      }
      else if (P.t === 'pt') { d = { e: { x: v.x, y: v.y }, b: { x: v.x, y: v.y } }; c.p1 = G.add(c.p1, d.e); }
      else if (P.t === 'xy') { d = { e: G.sub(wv(P, v), G.sub(c.p2, c.p1)), b: { x: 0, y: 0 } }; c.p2 = G.add(c.p2, d.e); }
      else if (P.t === 'rot') { d = G.normAng((ax[P.id] ? G.ang({ x: 0, y: 0 }, wv(P, G.polar({ x: 0, y: 0 }, v, 1))) : v) - G.ang(c.p1, c.p2)); if (d > Math.PI) d -= 2 * Math.PI; c.p2 = M.apply(M.rotate(c.p1, d), c.p2); }
      else if (P.t === 'flip') d = !!v;
      else if (P.t === 'pol') { // cực: quay quanh gốc theo góc đổi rồi dời theo hướng mới phần khoảng cách đổi (m); đối tượng chỉ quay: rm
        const w = wv(P, G.polar({ x: 0, y: 0 }, v.a, v.d)), d0 = G.dist(c.p1, c.p2), a0 = G.ang(c.p1, c.p2), a1 = G.ang({ x: 0, y: 0 }, w), rm = M.rotate(c.p1, a1 - a0);
        d = Math.abs(v.d - d0) < 1e-12 && Math.abs(Math.sin((a1 - a0) / 2)) < 1e-12 ? null : { rm, m: M.mul(M.translate(Math.cos(a1) * (v.d - d0), Math.sin(a1) * (v.d - d0)), rm) }; c.p2 = G.add(c.p1, w);
      }
      return (dl[P.id] = d);
    };
    // hành động lật / dời nguyên cả tham số thì khung kéo giãn của tham số đó đi theo (AutoCAD nhớ theo đỉnh của đối tượng, không theo vị trí khung)
    const frm = new Map(), frameOf = (a) => frm.get(a) || a.frame; const moveFrames = (a, m) => { const ps = new Set(a.prm || []); for (const b of ord) if (b.t === 'stretch' && b.frame && b !== a && !ran.has(b) && b.pid !== a.pid && ps.has(b.pid)) { const f = frameOf(b), q = [[f.minx, f.miny], [f.maxx, f.miny], [f.maxx, f.maxy], [f.minx, f.maxy]].map(([x, y]) => M.apply(m, { x, y })); frm.set(b, { minx: Math.min(...q.map((p) => p.x)), maxx: Math.max(...q.map((p) => p.x)), miny: Math.min(...q.map((p) => p.y)), maxy: Math.max(...q.map((p) => p.y)) }); } };
    const movePrm = (a, m) => { for (const id of a.prm || []) { const c = pos[id]; if (!c || id === a.pid) continue; c.p1 = M.apply(m, c.p1); if (c.p2) c.p2 = M.apply(m, c.p2); } };
    const xform = (a, m) => { for (const k of a.ka || []) { if (!bmv.has(k)) bmv.set(k, []); bmv.get(k).push(m); } const ks = new Set(a.keys || []); list = list.map((x) => (x.bk && ks.has(base(x.bk)) ? E.transform(E.clone(x), m) : x)); movePrm(a, m); };
    for (const a of ord) {
      const P = agParam(D, a.pid); if (!P) continue; const d = delta(P); ran.add(a); const c = pos[P.id];
      if (a.t === 'stretch' || a.t === 'move') {
        if (!d || typeof d !== 'object') continue;
        const dx = /^Base/i.test(a.px || '') ? d.b : d.e, dy = /^Base/i.test(a.py || '') ? d.b : d.e;
        let dd = { x: /X/i.test(a.px || 'X') ? dx.x : 0, y: /Y/i.test(a.py || 'Y') ? dy.y : 0 };
        if (a.mul != null && a.mul !== 1) dd = G.mul(dd, a.mul); if (a.ang) dd = G.rot(dd, { x: 0, y: 0 }, a.ang);
        if (Math.abs(dd.x) < 1e-12 && Math.abs(dd.y) < 1e-12) continue;
        const m = M.translate(dd.x, dd.y);
        if (a.t === 'move') { xform(a, m); moveFrames(a, m); }
        else {
          const sel = a.sel ? new Set(a.sel) : null;
          if (a.frame) list = list.map((x) => { if (sel && !(x.bk && sel.has(base(x.bk)))) return x; const o = x.bk && org().get(x.bk); return (o && stretchAs(E.clone(x), o, a.frame, dd, doc)) || stretchEnt(E.clone(x), frameOf(a), dd, doc); });
          for (const [id, idx] of a.pp || []) { const q = pos[id]; if (!q || id === a.pid) continue; for (const i of idx) { if (i === 0) q.p1 = G.add(q.p1, dd); else if (i === 1 && q.p2) q.p2 = G.add(q.p2, dd); } }
          movePrm(Object.assign({}, a, { prm: (a.prm || []).filter((id) => !(a.pp || []).some((q) => q[0] === id)) }), m);
        }
      } else if (a.t === 'scale') {
        const v = own(P); let sx = 1, sy = 1;
        if (P.t === 'lin') { const L0 = G.dist(P.p1, P.p2); if (!(L0 > 1e-12)) continue; sx = sy = v / L0; } else if (P.t === 'xy') { const v0 = G.sub(P.p2, P.p1); sx = Math.abs(v0.x) > 1e-12 ? v.x / v0.x : 1; sy = Math.abs(v0.y) > 1e-12 ? v.y / v0.y : 1; } else continue;
        if (Math.abs(sx - 1) < 1e-12 && Math.abs(sy - 1) < 1e-12) continue;
        const b = bAt(a, c);
        xform(a, [sx, 0, 0, sy, b.x - sx * b.x, b.y - sy * b.y]);
      } else if (a.t === 'rot') {
        if (typeof d !== 'number' || Math.abs(d) < 1e-12) continue;
        const b = bAt(a, c);
        xform(a, M.rotate(b, d));
      } else if (a.t === 'flip') {
        if (d !== true || G.dist(c.p1, c.p2) < 1e-12) continue;
        const fm = M.mirror(c.p1, c.p2), fa = G.ang(c.p1, c.p2); xform(a, fm); for (const id of a.prm || []) if (id !== a.pid) (ax[id] || (ax[id] = [])).push(fa); moveFrames(a, fm);
      } else if (a.t === 'pstretch') {
        if (!d || !d.m) continue; const ks = new Set(a.keys || []), sel = a.sel ? new Set(a.sel) : null;
        list = list.map((x) => (x.bk && ks.has(base(x.bk)) ? E.transform(E.clone(x), d.rm) : a.frame && (!sel || (x.bk && sel.has(base(x.bk)))) ? stretchEnt(E.clone(x), frameOf(a), d.m, doc, d.rm) : x)); movePrm(a, d.m);
      } else if (a.t === 'array') {
        const v = own(P); const ks = new Set(a.keys || []); const src = list.filter((x) => x.bk && ks.has(x.bk)); const add = [];
        if (P.t === 'lin' && a.gap > 1e-12) { const n = Math.max(1, Math.min(10000, Math.floor(Math.abs(v) / a.gap + 1e-9))); const u = wv(P, G.norm(G.sub(P.p2, P.p1)));
          for (let k = 1; k < n; k++) { const m = M.translate(u.x * a.gap * k, u.y * a.gap * k); for (const x of src) { const cl = E.transform(E.clone(x), m); cl.bk = x.bk + '#' + k; add.push(cl); } } }
        else if (P.t === 'xy' && a.gx > 1e-12 && a.gy > 1e-12) { const { nx, ny } = xyN(v, a); const sx = v.x < 0 ? -1 : 1, sy = v.y < 0 ? -1 : 1;
          for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { if (!i && !j) continue; const t = wv(P, { x: sx * a.gx * i, y: sy * a.gy * j }), m = M.translate(t.x, t.y); for (const x of src) { const cl = E.transform(E.clone(x), m); cl.bk = x.bk + '#' + (j * nx + i); add.push(cl); } } }
        list = list.concat(add);
      }
    }
    for (const P of A.params) { own(P); delta(P); } // tham số không có hành động: vẫn có giá trị / vị trí grip
    // Base Point nằm trong tập chọn của hành động: điểm gốc đi theo hình → hình tính lại sao cho điểm gốc vẫn ở điểm chèn
    const bp = A.params.find((P) => P.t === 'bp'), sh = bp ? G.sub(pos[bp.id].p1, bp.p1) : { x: 0, y: 0 };
    if (Math.abs(sh.x) > 1e-12 || Math.abs(sh.y) > 1e-12) { const m = M.translate(-sh.x, -sh.y); list = list.map((x) => E.transform(E.clone(x), m)); for (const c of Object.values(pos)) { c.p1 = M.apply(m, c.p1); if (c.p2) c.p2 = M.apply(m, c.p2); } }
    const bases = {}; for (const a of A.acts) if (a.k && !a.dep) bases[a.k] = G.sub(bAt(a, {}), sh); // tâm độc lập đã đi theo các hành động khác
    return { list, pos, vals, sh, bases, loc: lv, glb: wv };
  }
  CAD.AgRun = { agRun, agOrder };
})(globalThis.CAD);
