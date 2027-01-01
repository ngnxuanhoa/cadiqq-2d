/* CADIQQ 2D — Thiết lập trang (PAGESETUP) như AutoCAD: máy in, khổ giấy, vùng in, tỉ lệ, gốc in, bảng nét, cờ in.
   Mỗi layout giữ ở L.plot (+ L.ctb, L.pf); mô hình ở doc.msPlot.plot; thiết lập có tên ở doc.pageSetups.
   Bản ghi S đúng dạng AcDbPlotSettings của DXF:
     n tên | dev máy in | med tên khổ | vw khung nhìn đặt tên | w, h khổ giấy chưa xoay (mm) | m lề máy in chưa xoay [trái, dưới, phải, trên]
     rot xoay 0–3 | u đơn vị (0 inch, 1 mm) | t vùng in (0 màn hình, 1 phạm vi, 2 giới hạn, 3 khung nhìn, 4 cửa sổ, 5 layout) | win [x0, y0, x1, y1]
     ox, oy gốc in theo khổ chưa xoay | num:den tỉ lệ | std số tỉ lệ chuẩn (0 = vừa khổ) | sf hệ số | fl cờ | ctb | sh [tô bóng, chất lượng, dpi] | tr in độ trong suốt */
(function (CAD) {
  'use strict';
  const LY = CAD.Layout, G = CAD.G, E = CAD.E;
  const F = { styles: 2, center: 4, hide: 8, std: 16, plotStyles: 32, scaleLw: 64, lw: 128, vpFirst: 512, model: 1024 };
  const KEEP = 226; // cờ nằm ở pf của layout: hiện kiểu in, in theo bảng nét, co bề dày, in bề dày
  /** Khổ giấy ngoài dãy A (mm, đặt ngang): [rộng, cao, chữ của tên khổ ANSI] */
  const EXTRA = { Letter: [279.4, 215.9, 'A'], Tabloid: [431.8, 279.4, 'B'], 'ANSI C': [558.8, 431.8, 'C'], 'ANSI D': [863.6, 558.8, 'D'], 'ANSI E': [1117.6, 863.6, 'E'], Legal: [355.6, 215.9], B4: [364, 257], B5: [257, 182] };
  /* ---------- Khung nhìn đặt tên ----------
     doc.views = [{ n tên, ps (1: của tờ giấy), c tâm, w, h rộng, cao (trong hệ của màn hình đã xoay), tw góc xoay (rad), tg điểm ngắm, x mã khác của bản ghi VIEW }] */
  const num0 = (v) => { const x = parseFloat(v); return isFinite(x) ? x : 0; };
  const Views = {
    find: (doc, n) => (doc.views || []).find((v) => v.n.toUpperCase() === String(n || '').trim().toUpperCase()) || null,
    list: (doc, ps) => (doc.views || []).filter((v) => !!v.ps === !!ps).sort((a, b) => a.n.localeCompare(b.n)),
    okName: (n) => !!n && n.length <= 255 && !/[<>\/\\":;?*|,=`]/.test(n),
    /** Nhìn thẳng từ trên xuống: mới in, mở lại được trong bản vẽ 2D */
    flat: (v) => { const a = (v.x || []).filter((q) => q[0] === 11 || q[0] === 21 || q[0] === 31), g = (c, d) => { const q = a.find((y) => y[0] === c); return q ? q[1] : d; }; return Math.abs(g(11, 0)) < 1e-9 && Math.abs(g(21, 0)) < 1e-9 && g(31, 1) > 0; },
    /** Khung in: hộp trong hệ đã xoay, tw và tg để đổi toạ độ bản vẽ sang hệ đó */
    frame: (v) => { const b = { minx: v.c.x - v.w / 2, miny: v.c.y - v.h / 2, maxx: v.c.x + v.w / 2, maxy: v.c.y + v.h / 2 }, t = v.tg || { x: 0, y: 0 }; if (!v.tw) return { minx: b.minx + t.x, miny: b.miny + t.y, maxx: b.maxx + t.x, maxy: b.maxy + t.y }; b.tw = v.tw; b.tg = t; return b; },
    /** Hộp thẳng trong bản vẽ chứa hết khung f */
    world: (f) => { if (!f.tw) return f; const c = Math.cos(f.tw), s = Math.sin(f.tw); let b = G.bboxEmpty(); for (const [x, y] of [[f.minx, f.miny], [f.maxx, f.miny], [f.maxx, f.maxy], [f.minx, f.maxy]]) { const X = c * x + s * y + f.tg.x, Y = -s * x + c * y + f.tg.y; b = G.bboxUnion(b, { minx: X, miny: Y, maxx: X, maxy: Y }); } return b; },
    save(doc, n, b, ps) { const v = { n, c: { x: (b.minx + b.maxx) / 2, y: (b.miny + b.maxy) / 2 }, w: b.maxx - b.minx, h: b.maxy - b.miny }; if (ps) v.ps = 1; doc.views = (doc.views || []).filter((q) => q.n.toUpperCase() !== n.toUpperCase()).concat(v); return v; },
    remove(doc, n) { const v = Views.find(doc, n); if (!v) return false; doc.views = doc.views.filter((q) => q !== v); if (!doc.views.length) delete doc.views; return true; },
    /** Đổi tên, kèm các thiết lập trang đang trỏ tới */
    rename(doc, n, to) { const v = Views.find(doc, n), o = Views.find(doc, to); if (!v || (o && o !== v)) return false; doc.views = doc.views.map((q) => (q === v ? Object.assign({}, v, { n: to }) : q)); for (const S of [...doc.layouts.map((L) => L.plot), doc.msPlot && doc.msPlot.plot, ...(doc.pageSetups || [])]) if (S && S.vw && S.vw.toUpperCase() === v.n.toUpperCase()) S.vw = to; return true; },
    load(doc, recs) {
      const L = []; for (const r of recs || []) {
        if (r.type !== 'VIEW') continue; const g = (c, d = 0) => { const q = r.g.find((y) => +y[0] === c); return q ? num0(q[1]) : d; }, nm = (r.g.find((y) => +y[0] === 2) || [])[1], n = String(nm == null ? '' : nm).trim(); if (!n || n.includes('|') || !(g(40) > 0 && g(41) > 0)) continue;
        const v = { n, c: { x: g(10), y: g(20) }, w: g(41), h: g(40) }; if (g(70) & 1) v.ps = 1; const tw = (g(50) * Math.PI) / 180; if (Math.abs(tw) > 1e-9) v.tw = tw; if (g(12) || g(22)) v.tg = { x: g(12), y: g(22) };
        const x = [[11, 0], [21, 0], [31, 1], [32, 0], [42, 50], [43, 0], [44, 0], [71, 0], [281, 0]].map(([c, d]) => [c, g(c, d), d]); if (x.some((q) => q[1] !== q[2])) v.x = x.map((q) => [q[0], q[1]]); L.push(v);
      }
      if (L.length) doc.views = L; else delete doc.views;
    },
    /** Cặp mã DXF của bản ghi VIEW (sau tên và cờ) */
    codes(v) { const x = (c, d) => { const q = (v.x || []).find((y) => y[0] === c); return q ? q[1] : d; }, t = v.tg || { x: 0, y: 0 }; return [[40, v.h], [10, v.c.x], [20, v.c.y], [41, v.w], [11, x(11, 0)], [21, x(21, 0)], [31, x(31, 1)], [12, t.x], [22, t.y], [32, x(32, 0)], [42, x(42, 50)], [43, x(43, 0)], [44, x(44, 0)], [50, ((v.tw || 0) * 180) / Math.PI], [71, x(71, 0)], [281, x(281, 0)], [72, 0]]; },
    /** 23 số của sheetFromPlot: vùng in theo khung nhìn n đổi thành cửa sổ cùng chỗ */
    win(doc, ps, n) { const v = ps && ps[8] === 3 && Views.find(doc, n); if (!v) return ps; const f = Views.world(Views.frame(v)), q = ps.slice(); q[8] = 4; q[9] = f.minx; q[10] = f.miny; q[11] = f.maxx; q[12] = f.maxy; return q; }
  };
  CAD.Views = Views;
  const papers = () => Object.assign({}, LY.PAPERS, EXTRA);
  /** Số tỉ lệ chuẩn của AutoCAD (mã 75) → giấy : bản vẽ */
  const STD = { 16: [1, 1], 17: [1, 2], 18: [1, 4], 19: [1, 8], 20: [1, 10], 21: [1, 16], 22: [1, 20], 23: [1, 30], 24: [1, 40], 25: [1, 50], 26: [1, 100], 27: [2, 1], 28: [4, 1], 29: [8, 1], 30: [10, 1], 31: [100, 1], 32: [1000, 1] };
  const NONE = 'none_device', PDF = 'DWG To PDF.pc3';
  const cp = (o) => JSON.parse(JSON.stringify(o));
  const nz = (v, d = 0) => (typeof v === 'number' && isFinite(v) ? v : d);
  const odd = (S) => (S.rot & 1) === 1;

  /** Bộ đọc DWG/DXF → S (null khi thiếu) */
  function from(lo) {
    if (!lo || !lo.ps || !lo.plt) return null; const p = lo.ps, q = lo.plt;
    const S = { n: q[0] || '', dev: q[1] || NONE, med: q[2] || '', w: nz(lo.w), h: nz(lo.h), m: [1, 2, 3, 4].map((i) => Math.max(0, nz(p[i]))), rot: ((Math.round(nz(lo.rot)) % 4) + 4) % 4, u: nz(p[7]), t: nz(p[8]), ox: nz(p[5]), oy: nz(p[6]), num: nz(p[13], 1), den: nz(p[14], 1), std: nz(q[4]), sf: nz(q[5], 1), fl: nz(p[0]), ctb: lo.ctb || '', sh: [nz(q[8]), nz(q[9], 2), nz(q[10], 300)] };
    if (p[9] !== p[11] || p[10] !== p[12]) S.win = [p[9], p[10], p[11], p[12]].map((v) => nz(v));
    if (q[3]) S.vw = q[3]; if (q[6] || q[7]) S.io = [nz(q[6]), nz(q[7])]; if (q[11] >= 0) S.tr = q[11] ? 1 : 0;
    if (S.t === 2) S.lim = [p[15], p[16], p[17], p[18]].map((v) => nz(v));
    return S;
  }
  /** Phần thiết lập in do chính CADIQQ ghi cho layout chưa đặt gì: không coi là thiết lập trang */
  const blank = (S) => !S || (S.dev === NONE && !S.n && !(S.w > 0 && S.h > 0 && (S.t !== 1 || S.m.some((v) => v > 0) || !/^(ISO_full_bleed_|$)/.test(S.med))));
  /** Bỏ phần đã giữ riêng ở layout (bảng nét, cờ pf) */
  const strip = (S) => { const o = cp(S); delete o.ctb; return o; };

  const mediaOf = (dev, key, w, h) => {
    if (dev !== NONE && !/\.pc3$/i.test(dev)) return key && key !== 'CUSTOM' ? key : `${+w.toFixed(1)} x ${+h.toFixed(1)} mm`;
    if (LY.PAPERS[key]) return `ISO_full_bleed_${key}_(${w.toFixed(2)}_x_${h.toFixed(2)}_MM)`;
    if (EXTRA[key] && EXTRA[key][2]) return `ANSI_full_bleed_${EXTRA[key][2]}_(${(w / 25.4).toFixed(2)}_x_${(h / 25.4).toFixed(2)}_Inches)`;
    return `UserDefinedMetric (${w.toFixed(2)} x ${h.toFixed(2)}MM)`;
  };
  /** Tên khổ (A3, Letter…) theo kích thước; '' khi là khổ riêng */
  function paperKey(w, h, tol = 2) { const a = Math.max(w, h), b = Math.min(w, h); for (const [k, [x, y]] of Object.entries(papers())) if (Math.abs(a - x) < tol && Math.abs(b - y) < tol) return k; return ''; }

  /** Khổ giấy, lề, gốc in theo hướng bản vẽ */
  const dims = (S) => (odd(S) ? { w: S.h, h: S.w } : { w: S.w, h: S.h });
  const margins = (S) => { const M = S.m || [0, 0, 0, 0]; return S.rot === 1 ? [M[3], M[0], M[1], M[2]] : S.rot === 2 ? [M[2], M[3], M[0], M[1]] : S.rot === 3 ? [M[1], M[2], M[3], M[0]] : M.slice(); };
  const offset = (S) => (odd(S) ? { x: nz(S.oy), y: nz(S.ox) } : { x: nz(S.ox), y: nz(S.oy) });
  const setOffset = (S, x, y) => { if (odd(S)) { S.ox = y; S.oy = x; } else { S.ox = x; S.oy = y; } };
  const isFit = (S) => !!(S.fl & F.std) && !S.std;
  /** mm giấy cho 1 đơn vị bản vẽ */
  const ratio = (S) => { const r = (S.num > 0 ? S.num : 1) / (S.den > 0 ? S.den : 1); return S.u === 0 ? r * 25.4 : r; };
  /** Đặt tỉ lệ num:den; trùng tỉ lệ chuẩn thì ghi số chuẩn */
  function setScale(S, num, den) {
    if (!(num > 0 && den > 0 && isFinite(num) && isFinite(den))) return false;
    S.num = num; S.den = den; S.sf = num / den; const k = Object.keys(STD).find((q) => Math.abs((STD[q][0] / STD[q][1] / S.sf) - 1) < 1e-9);
    if (k) { S.std = +k; S.fl |= F.std; } else { S.std = 0; S.fl &= ~F.std; }
    return true;
  }
  const orient = (S) => { const d = dims(S); return d.w >= d.h ? 'L' : 'P'; };
  /** Hướng giấy, in lộn ngược → số lần xoay */
  function setOrient(S, o, flip) { const o0 = S.w >= S.h ? 'L' : 'P', c = offset(S); S.rot = (o === o0 ? 0 : 1) + (flip ? 2 : 0); setOffset(S, c.x, c.y); }
  /** Đổi khổ giấy, giữ hướng. key: A3, Letter… hoặc CUSTOM với w, h */
  function setPaper(S, key, w, h) {
    const o = orient(S), flip = S.rot > 1, win = S.dev !== NONE && !/\.pc3$/i.test(S.dev); let a, b;
    if (papers()[key]) [a, b] = papers()[key]; else { key = 'CUSTOM'; a = Math.max(w, h); b = Math.min(w, h); } if (!(a > 0 && b > 0)) return false;
    if (win || o === 'P') { S.w = b; S.h = a; } else { S.w = a; S.h = b; } // máy in Windows: khổ luôn khai đứng rồi xoay
    S.med = mediaOf(S.dev, key, S.w, S.h); setOrient(S, o, flip); return true;
  }
  function setDevice(S, dev) {
    if (S.dev === dev) return; const was = (d) => d === NONE || /\.pc3$/i.test(d); const o = was(S.dev) !== was(dev); S.dev = dev;
    if (o) setPaper(S, paperKey(S.w, S.h) || 'CUSTOM', S.w, S.h);
  }

  /** Thiết lập hiện có của layout L (null: mô hình), đầy đủ; layout chưa đặt thì suy ra từ khổ giấy */
  function of(doc, L) {
    const q = L || doc.msPlot || {}, pf = q.pf == null ? 160 : q.pf & KEEP; let S = q.plot ? cp(q.plot) : null;
    if (!S) { const w = L ? L.w : 420, h = L ? L.h : 297; S = { n: '', dev: NONE, med: mediaOf(NONE, paperKey(w, h) || 'CUSTOM', w, h), w, h, m: L ? [0, 0, 0, 0] : [5, 5, 5, 5], rot: 0, u: 1, t: L ? 5 : 0, ox: 0, oy: 0, num: 1, den: 1, std: L ? 16 : 0, sf: 1, fl: F.std | F.vpFirst | (L ? 0 : F.model | F.center), sh: [0, 2, 300] }; }
    S.fl = (S.fl & ~KEEP) | pf; S.ctb = q.ctb || ''; return S;
  }
  /** 23 số của LY.sheetFromPlot */
  const ps23 = (S, B) => { const w = S.win || [0, 0, 0, 0], l = S.lim || [0, 0, 0, 0], x = B && G.bboxValid(B) ? [B.minx, B.miny, B.maxx, B.maxy] : [0, 0, 0, 0]; return [S.fl, ...S.m, S.ox, S.oy, S.u, S.t, ...w, S.num, S.den, ...l, ...x]; };
  function extents(doc, L) {
    if (L) { let b = G.bboxEmpty(); for (const e of L.ents) { const q = E.bbox(e, doc); if (q && G.bboxValid(q)) b = G.bboxUnion(b, q); } return b; }
    const s0 = doc.space, v0 = doc.vpId; doc.space = 'MODEL'; doc.vpId = null; try { return doc.extents(); } finally { doc.space = s0; doc.vpId = v0; }
  }
  /** Vùng in (đơn vị bản vẽ); null: cả tờ giấy của layout. vb: vùng đang thấy trên màn hình */
  function area(doc, L, S, vb) {
    if (S.t === 3) { const v = Views.find(doc, S.vw); if (v && !v.ps === !L && Views.flat(v)) return Views.frame(v); }
    const B = (a) => ({ minx: Math.min(a[0], a[2]), miny: Math.min(a[1], a[3]), maxx: Math.max(a[0], a[2]), maxy: Math.max(a[1], a[3]) });
    if (S.t === 4 && S.win) return B(S.win); if (S.t === 2 && S.lim && S.lim[2] > S.lim[0]) return B(S.lim); if (S.t === 5 && L) return null;
    if (S.t === 0 && vb && G.bboxValid(vb)) return vb; return extents(doc, L);
  }
  /** Tính lại tỉ lệ khi chọn "vừa khổ giấy" */
  function refit(S, box) {
    if (!isFit(S) || !box) return; const d = dims(S), M = margins(S), bw = Math.max(box.maxx - box.minx, 1e-9), bh = Math.max(box.maxy - box.miny, 1e-9); const s = Math.min((d.w - M[0] - M[2]) / bw, (d.h - M[1] - M[3]) / bh);
    if (s > 0 && isFinite(s)) { S.num = 1; S.den = (S.u === 0 ? 25.4 : 1) / s; S.sf = 1 / S.den; }
  }
  /** Tờ giấy của layout theo S: { minx, miny, maxx, maxy, k } trong toạ độ layout */
  function sheet(doc, L, S) { const d = dims(S), r = LY.sheetFromPlot(Views.win(doc, ps23(S, extents(doc, L)), S.vw), d.w, d.h, S.rot, null) || {}; return Object.assign(LY.sheet({ w: d.w, h: d.h, sx: r.sx, sy: r.sy, pk: r.pk }), { at: r }); }

  /** Ghi S vào layout (L) hoặc mô hình (null). Khung tên của CADIQQ co theo khổ mới */
  function put(doc, L, S0, vb) {
    const S = cp(S0); if (S.t !== 5 || !L) refit(S, area(doc, L, S, vb));
    if (L && S.t === 5 && isFit(S)) setScale(S, 1, 1); // in theo layout: AutoCAD không cho "vừa khổ giấy"
    S.fl = L ? S.fl & ~F.model : S.fl | F.model; const pf = S.fl & KEEP, plot = strip(S), o = L || (doc.msPlot = Object.assign({}, doc.msPlot));
    if (S.ctb) o.ctb = S.ctb; else delete o.ctb; if (pf !== 160) o.pf = pf; else delete o.pf; o.plot = plot; if (!L) return;
    const d = dims(S), tb = L.ents.some((e) => e.type === 'tblock'), ut = !tb && LY.userTB.find(L), snap = LY.snapLayout(L), same = Math.abs(L.w - d.w) < 1e-6 && Math.abs(L.h - d.h) < 1e-6;
    L.w = d.w; L.h = d.h; L.orient = d.w >= d.h ? 'L' : 'P'; const key = paperKey(d.w, d.h); L.paper = LY.PAPERS[key] ? key : key || 'CUSTOM';
    if (!same && tb) { for (const e of L.ents) if (e.type === 'tblock') { e.w = d.w; e.h = d.h; e.p = { x: 0, y: 0 }; } LY.fitToSheet(L, snap); }
    else if (!same && ut) LY.userTB.place(doc, L, ut.name);
    const at = sheet(doc, L, S).at; for (const k of ['sx', 'sy', 'pk']) if (at[k] != null && at[k] !== (k === 'pk' ? 1 : 0)) L[k] = at[k]; else delete L[k];
  }
  /** Khổ giấy của layout vừa đổi ở nơi khác (hộp thoại khung tên, lệnh): khổ trong thiết lập in đi theo */
  function follow(L) {
    const S = L.plot; if (!S) return; const d = dims(S); if (Math.abs(d.w - L.w) < 0.01 && Math.abs(d.h - L.h) < 0.01) return;
    const f = S.rot > 1; S.w = L.w; S.h = L.h; S.rot = 0; setPaper(S, paperKey(L.w, L.h) || 'CUSTOM', L.w, L.h); setOrient(S, L.w >= L.h ? 'L' : 'P', f); S.m = [0, 0, 0, 0]; S.n = '';
    if (L.sx || L.sy || (L.pk && L.pk !== 1)) return; S.t = 5; S.ox = S.oy = 0; S.fl &= ~F.center; setScale(S, 1, 1); delete S.win; // giấy ở gốc toạ độ: in theo layout 1:1
  }

  /* ---------- Thiết lập có tên ---------- */
  const named = (doc, model) => (doc.pageSetups || []).filter((S) => !!(S.fl & F.model) === !!model);
  const find = (doc, n, model) => named(doc, model).find((S) => S.n.toUpperCase() === String(n).toUpperCase()) || null;
  const users = (doc, n, model) => (model ? [doc.msPlot].filter(Boolean) : doc.layouts).filter((o) => o.plot && o.plot.n && o.plot.n.toUpperCase() === String(n).toUpperCase());
  /** Lưu / thay thiết lập có tên; layout đang dùng tên đó đổi theo */
  function save(doc, S0, vb) {
    const S = cp(S0), model = !!(S.fl & F.model), L = (doc.pageSetups || []).slice(), i = L.findIndex((q) => !!(q.fl & F.model) === model && q.n.toUpperCase() === S.n.toUpperCase());
    if (i >= 0) L[i] = S; else L.push(S); doc.pageSetups = L; const us = users(doc, S.n, model); for (const o of us) put(doc, model ? null : o, S, vb); return us.length;
  }
  function remove(doc, n, model) { const S = find(doc, n, model); if (!S) return false; doc.pageSetups = doc.pageSetups.filter((q) => q !== S); if (!doc.pageSetups.length) delete doc.pageSetups; for (const o of users(doc, n, model)) o.plot.n = ''; return true; }
  function rename(doc, n, to, model) { const S = find(doc, n, model); if (!S || !to || (find(doc, to, model) && to.toUpperCase() !== n.toUpperCase())) return false; const us = users(doc, n, model); doc.pageSetups = doc.pageSetups.map((q) => (q === S ? Object.assign(cp(S), { n: to }) : q)); for (const o of us) o.plot.n = to; return true; }
  /** Áp dụng thiết lập có tên cho layout / mô hình */
  function assign(doc, L, n, vb) { const S = find(doc, n, !L); if (!S) return false; put(doc, L, S, vb); return true; }

  /* ---------- Sang thiết lập của hộp thoại in ---------- */
  const printerOf = (dev) => (dev === NONE || !dev || /Default Windows System Printer\.pc3$/i.test(dev) ? '' : /\.pc3$/i.test(dev) ? (/pdf/i.test(dev) ? '#PDF' : '') : dev);
  const deviceOf = (pr) => (pr === '#PDF' ? PDF : pr || NONE);
  const AREA = ['display', 'extents', 'limits', 'view', 'window', 'layout'];
  /** S → cfg của App.plotPage */
  function toCfg(doc, L, S) {
    const d = dims(S), o = offset(S), c = { printer: printerOf(S.dev), n: S.n || '', area: AREA[S.t] || 'extents', pw: d.w, ph: d.h, paper: L ? 'layout' : LY.PAPERS[paperKey(d.w, d.h)] ? paperKey(d.w, d.h) : 'setup', orient: orient(S), flip: S.rot > 1, m: margins(S), ox: o.x, oy: o.y, center: !!(S.fl & F.center), scale: isFit(S) ? 'fit' : String(ratio(S)), ctb: S.ctb || '', pf: S.fl & KEEP, noTr: S.tr === 0 };
    if (S.t === 4 && S.win) c.win = area(doc, L, S); if (S.t === 3) { if (Views.find(doc, S.vw)) c.view = S.vw; else c.area = L ? 'layout' : 'extents'; } if (S.t === 2) c.lim = area(doc, L, S); if (c.area === 'layout' && !L) c.area = 'extents'; if (c.area === 'window' && !c.win) c.area = L ? 'layout' : 'extents';
    if (!isFit(S)) { const q = LY.SCALES.find((s) => Math.abs(s / ratio(S) - 1) < 1e-9); if (q) c.scale = LY.scaleLabel(q); }
    return c;
  }
  /** cfg của hộp thoại in → S (để "Lưu vào layout", "Thêm thiết lập") */
  function fromCfg(doc, L, c, vb) {
    const S = of(doc, L); S.n = c.n || ''; setDevice(S, deviceOf(c.printer));
    if (!(L && c.paper === 'layout') && c.paper !== 'setup' && LY.PAPERS[c.paper]) { const d = dims(S), p = LY.PAPERS[c.paper]; if (Math.abs(Math.max(d.w, d.h) - p[0]) > 2 || Math.abs(Math.min(d.w, d.h) - p[1]) > 2) setPaper(S, c.paper); }
    setOrient(S, L && c.paper === 'layout' ? orient(S) : c.orient, c.flip); S.t = Math.max(0, AREA.indexOf(c.area)); if (S.t === 3) S.vw = c.view || ''; else delete S.vw; if (c.win) S.win = [c.win.minx, c.win.miny, c.win.maxx, c.win.maxy]; if (!L || S.t !== 5) { S.fl = c.center !== false ? S.fl | F.center : S.fl & ~F.center; setOffset(S, nz(+c.ox), nz(+c.oy)); }
    if (c.scale === 'fit' || !LY.parseScale(c.scale)) { S.std = 0; S.fl |= F.std; } else { const r = LY.parseScale(c.scale); if (Math.abs(r / ratio(S) - 1) > 1e-9 || isFit(S)) { S.u = 1; if (r >= 1) setScale(S, r, 1); else setScale(S, 1, 1 / r); } }
    S.ctb = c.ctb || ''; S.fl = (S.fl & ~KEEP) | (c.pf & KEEP); if (c.noTr) S.tr = 0; else if (S.tr === 0) S.tr = 1; refit(S, area(doc, L, S, vb)); return S;
  }

  /* ---------- Ghi DXF (mã nhóm sau AcDbPlotSettings) ---------- */
  function codes(S, model) {
    const w = S.win || [0, 0, 0, 0], io = S.io || [0, 0], sh = S.sh || [0, 2, 300]; let fl = S.fl; if (model != null) fl = model ? fl | F.model : fl & ~F.model;
    return [[1, S.n || ''], [2, S.dev || NONE], [4, S.med || ''], [6, S.vw || ''], [40, S.m[0]], [41, S.m[1]], [42, S.m[2]], [43, S.m[3]], [44, S.w], [45, S.h], [46, S.ox], [47, S.oy], [48, w[0]], [49, w[1]], [140, w[2]], [141, w[3]], [142, S.num], [143, S.den],
      [70, fl], [72, S.u], [73, S.rot], [74, S.t], [7, S.ctb || ''], [75, S.std], [76, sh[0]], [77, sh[1]], [78, sh[2]], [147, S.sf], [148, io[0]], [149, io[1]]];
  }
  const label = (S) => { const d = dims(S), k = paperKey(S.w, S.h); return `${k ? k + ' — ' : ''}${G.fmt(d.w, 1)} × ${G.fmt(d.h, 1)} mm`; };

  /** Thiết lập trang có tên trong dữ liệu một tệp DWG / DXF */
  function readNamed(u8) { const u = u8 instanceof Uint8Array ? u8 : new Uint8Array(u8), dwg = u[0] === 65 && u[1] === 67 && u[2] > 47 && u[2] < 58, r = dwg ? CAD.DWG.parse(u) : CAD.DXF.parse(u); return r.layoutObjs.filter((x) => x.tab === -1).map(from).filter((S) => S && S.n && S.w > 0 && S.h > 0); }

  CAD.PageSetup = { F, KEEP, EXTRA, STD, NONE, PDF, papers, from, blank, strip, dims, margins, offset, setOffset, isFit, ratio, setScale, orient, setOrient, setPaper, setDevice, paperKey, mediaOf, of, area, refit, sheet, put, follow, named, find, users, save, remove, rename, assign, printerOf, deviceOf, toCfg, fromCfg, codes, label, readNamed, okName: (n) => !!n && !/[<>\/\\":;?*|,=\x60]/.test(n), copy: cp };
})(globalThis.CAD = globalThis.CAD || {});
