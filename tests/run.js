/* Kiểm thử lõi CAD (chạy: npm test) — hình học, lệnh, đọc/ghi DXF */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ctx = { console, TextDecoder, globalThis: null }; ctx.globalThis = ctx; vm.createContext(ctx);
for (const f of ['i18n', 'lang-en', 'geom', 'entities', 'curves', 'rtree', 'gl', 'hatch', 'blocks', 'symbols', 'tolerance', 'layout', 'doc', 'dxf', 'dxf2018', 'view', 'snap', 'commands']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f + '.js'), 'utf8'), ctx, { filename: f + '.js' });
const CAD = ctx.CAD, G = CAD.G, E = CAD.E;
let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log('  ✗', msg); } };
const near = (a, b, msg, tol = 1e-6) => ok(Math.abs(a - b) <= tol, `${msg}: ${a} ≠ ${b}`);

/* Chạy lệnh bằng chuỗi đầu vào giả lập */
function run(doc, name, inputs, preSel) {
  const sel = new Set(preSel || []); const printed = [];
  const cad = { doc, print: (m) => printed.push(m), prec: 4, commit: (l, fn) => { doc.checkpoint(l); const r = fn(); CAD.Hatch.updateAssoc(doc); doc.emit('change'); return r; }, undo: () => doc.undo(), setHighlight() {}, ui: {}, view: {} };
  const gen = CAD.Commands.COMMANDS[CAD.Commands.ALIASES[name]].fn(cad);
  let r = gen.next(); let i = 0; let usedPre = false;
  while (!r.done) {
    const q = r.value; let v;
    if (q.type === 'select' && !usedPre && sel.size) { v = [...sel]; usedPre = true; }
    else { v = inputs[i++]; if (v === undefined) v = null; if (q.type === 'entity' && v && v.id) v = { e: doc.get(v.id), pt: v.pt }; }
    r = gen.next(v);
  }
  return printed;
}

console.log('— Hình học');
{
  const a = G.bulgeArc({ x: 0, y: 0 }, { x: 2, y: 0 }, 1); near(a.r, 1, 'bulge r'); near(a.c.x, 1, 'bulge cx'); near(a.c.y, 0, 'bulge cy');
  const x = G.lineLine({ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 10, y: 0 }); near(x.pt.x, 5, 'giao đường');
  const c = G.circleCircle({ x: 0, y: 0 }, 5, { x: 8, y: 0 }, 5); ok(c.length === 2, 'giao 2 tròn'); near(c[0].x, 4, 'giao tròn x');
  const arc = G.arc3P({ x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }); near(arc.r, 1, 'arc3P r'); near(G.sweep(arc.a1, arc.a2), Math.PI, 'arc3P sweep');
  const pl = { type: 'pline', pts: [{ x: 0, y: 0, b: 0 }, { x: 10, y: 0, b: 0 }, { x: 10, y: 10, b: 0 }, { x: 0, y: 10, b: 0 }], closed: true };
  near(E.area(pl), 100, 'diện tích hình vuông'); near(E.length(pl), 40, 'chu vi');
  const slot = { type: 'pline', pts: [{ x: 0, y: 0, b: 0 }, { x: 10, y: 0, b: 1 }, { x: 10, y: 10, b: 0 }, { x: 0, y: 10, b: 1 }], closed: true };
  near(E.area(slot), 100 + Math.PI * 25, 'diện tích rãnh có cung', 1e-6);
}

console.log('— Lệnh vẽ & hiệu chỉnh');
{
  const d = new CAD.Doc();
  run(d, 'L', [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 50 }, 'Close']);
  ok(d.entities.length === 3, 'LINE + Close tạo 3 đoạn');
  run(d, 'C', [{ x: 50, y: 25 }, 'Diameter', 20]); const circ = d.entities[3]; near(circ.r, 10, 'CIRCLE theo đường kính');
  // TRIM: cắt phần đường tròn
  const before = d.entities.length;
  run(d, 'REC', [{ x: 200, y: 0 }, { x: 260, y: 40 }]); const rec = d.entities[d.entities.length - 1]; near(E.area(rec), 2400, 'RECTANG diện tích');
  run(d, 'O', [5, rec, { x: 230, y: 20 }, null].map((v) => v === rec ? { id: rec.id, pt: { x: 200, y: 20 } } : v));
  const off = d.entities[d.entities.length - 1]; near(E.area(off), 50 * 30, 'OFFSET vào trong 5');
  ok(d.entities.length === before + 2, 'số đối tượng sau REC+OFFSET');
  // FILLET 2 đoạn vuông góc
  const d2 = new CAD.Doc();
  const l1 = d2.add({ type: 'line', p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 } }); const l2 = d2.add({ type: 'line', p1: { x: 100, y: -10 }, p2: { x: 100, y: 80 } });
  run(d2, 'F', ['Radius', 10, { id: l1.id, pt: { x: 50, y: 0 } }, { id: l2.id, pt: { x: 100, y: 40 } }]);
  const arc = d2.entities.find((e) => e.type === 'arc'); ok(!!arc, 'FILLET tạo cung'); near(arc.r, 10, 'FILLET bán kính'); near(arc.c.x, 90, 'FILLET tâm x'); near(arc.c.y, 10, 'FILLET tâm y');
  near(l1.p2.x, 90, 'FILLET cắt đoạn 1'); near(l2.p2.y, 10, 'FILLET cắt đoạn 2'); near(l2.p1.y, 80, 'FILLET giữ đầu xa đoạn 2');
  // ARC: mọi cách dựng
  {
    const last = (dd) => dd.entities[dd.entities.length - 1];
    const chk = (e, cx, cy, r, a1, a2, msg) => ok(e && e.type === 'arc' && G.eq(e.c, { x: cx, y: cy }, 1e-6) && Math.abs(e.r - r) < 1e-6 && Math.abs(G.normAng(e.a1) - G.normAng(G.rad(a1))) < 1e-6 && Math.abs(G.normAng(e.a2) - G.normAng(G.rad(a2))) < 1e-6, msg + ': ' + JSON.stringify(e && { c: e.c, r: e.r, a1: G.deg(e.a1), a2: G.deg(e.a2) }));
    let dd = new CAD.Doc();
    run(dd, 'A', [{ x: 10, y: 0 }, { x: 0, y: 10 }, { x: -10, y: 0 }]); chk(last(dd), 0, 0, 10, 0, 180, 'ARC 3 điểm (ngược chiều kim)');
    dd = new CAD.Doc(); run(dd, 'A', [{ x: -10, y: 0 }, { x: 0, y: 10 }, { x: 10, y: 0 }]); chk(last(dd), 0, 0, 10, 0, 180, 'ARC 3 điểm (cùng chiều kim)');
    dd = new CAD.Doc(); const pr = run(dd, 'A', [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 10, y: 0 }]); ok(!dd.entities.length && pr.some((x) => /thẳng hàng/.test(x)), 'ARC 3 điểm thẳng hàng: báo lỗi');
    dd = new CAD.Doc(); run(dd, 'A', ['Center', { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }]); chk(last(dd), 0, 0, 10, 0, 90, 'ARC tâm-đầu-cuối');
    dd = new CAD.Doc(); run(dd, 'A', ['Center', { x: 0, y: 0 }, { x: 10, y: 0 }, 'Angle', -90]); chk(last(dd), 0, 0, 10, 270, 0, 'ARC góc âm = cùng chiều kim (cung 90°)');
    dd = new CAD.Doc(); run(dd, 'A', [{ x: 10, y: 0 }, 'Center', { x: 0, y: 0 }, 'chord Length', 10 * Math.SQRT2]); chk(last(dd), 0, 0, 10, 0, 90, 'ARC đầu-tâm-dây cung');
    dd = new CAD.Doc(); run(dd, 'A', [{ x: 10, y: 0 }, 'Center', { x: 0, y: 0 }, 'chord Length', -10 * Math.SQRT2]); chk(last(dd), 0, 0, 10, 0, 270, 'ARC dây cung âm = cung lớn');
    dd = new CAD.Doc(); run(dd, 'A', [{ x: 10, y: 0 }, 'End', { x: -10, y: 0 }, 'Angle', 180]); chk(last(dd), 0, 0, 10, 0, 180, 'ARC đầu-cuối-góc');
    dd = new CAD.Doc(); run(dd, 'A', [{ x: 10, y: 0 }, 'End', { x: 0, y: 10 }, 'Radius', 10]); chk(last(dd), 0, 0, 10, 0, 90, 'ARC đầu-cuối-bán kính (cung nhỏ)');
    dd = new CAD.Doc(); run(dd, 'A', [{ x: 10, y: 0 }, 'End', { x: 0, y: 10 }, 'Radius', -10]); chk(last(dd), 10, 10, 10, 270, 180, 'ARC bán kính âm = cung lớn (quét 270°)');
    dd = new CAD.Doc(); run(dd, 'A', [{ x: 10, y: 0 }, 'End', { x: -10, y: 0 }, 'Direction', 90]); chk(last(dd), 0, 0, 10, 0, 180, 'ARC đầu-cuối-hướng tiếp tuyến');
    dd = new CAD.Doc(); run(dd, 'A', [{ x: 10, y: 0 }, 'End', { x: -10, y: 0 }, 'Direction', 270]); chk(last(dd), 0, 0, 10, 180, 0, 'ARC hướng tiếp tuyến ngược → cung phía dưới');
    dd = new CAD.Doc(); run(dd, 'A', [{ x: 10, y: 0 }, 'End', { x: -10, y: 0 }, { x: 0, y: 0 }]); chk(last(dd), 0, 0, 10, 0, 180, 'ARC đầu-cuối-tâm');
    dd = new CAD.Doc(); dd.add({ type: 'line', p1: { x: -10, y: 0 }, p2: { x: 0, y: 0 } }); run(dd, 'A', ['Continue', { x: 10, y: 10 }]); chk(last(dd), 0, 10, 10, 270, 0, 'ARC tiếp nối tiếp tuyến với đoạn thẳng');
    dd = new CAD.Doc(); run(dd, 'A', [{ x: 10, y: 0 }, 'End', { x: 0, y: 10 }, 'Radius', 3]); ok(!dd.entities.length, 'ARC bán kính quá nhỏ: không vẽ');
  }
  // FILLET / CHAMFER trên cạnh đa tuyến (hình chữ nhật)
  {
    const R4 = () => { const dd = new CAD.Doc(); run(dd, 'REC', [{ x: 0, y: 0 }, { x: 100, y: 60 }]); return [dd, dd.entities[dd.entities.length - 1]]; };
    let [dd, rc] = R4();
    run(dd, 'F', ['Radius', 10, { id: rc.id, pt: { x: 50, y: 0 } }, { id: rc.id, pt: { x: 100, y: 30 } }]);
    ok(dd.entities.length === 1 && rc.pts.length === 5, 'FILLET góc hình chữ nhật: vẫn 1 đa tuyến, thêm 1 đỉnh');
    near(E.area(rc), 6000 - (100 - 25 * Math.PI), 'FILLET hình chữ nhật: diện tích (cung lõm đúng chiều)', 1e-6);
    const ar = E.plineSegs(rc).find((q) => q.k === 'A'); ok(ar && Math.abs(ar.r - 10) < 1e-9 && G.eq(ar.c, { x: 90, y: 10 }, 1e-9), 'FILLET hình chữ nhật: cung R10 tâm (90,10)');
    [dd, rc] = R4();
    run(dd, 'CHA', ['Distance', 10, 20, { id: rc.id, pt: { x: 50, y: 0 } }, { id: rc.id, pt: { x: 100, y: 30 } }]);
    near(E.area(rc), 5900, 'CHAMFER hình chữ nhật: diện tích');
    ok(rc.pts.some((q) => G.eq(q, { x: 90, y: 0 }, 1e-9)) && rc.pts.some((q) => G.eq(q, { x: 100, y: 20 }, 1e-9)), 'CHAMFER: D1 trên cạnh chọn trước, D2 trên cạnh sau');
    [dd, rc] = R4();
    run(dd, 'CHA', ['Distance', 10, 20, { id: rc.id, pt: { x: 100, y: 30 } }, { id: rc.id, pt: { x: 50, y: 0 } }]);
    ok(rc.pts.some((q) => G.eq(q, { x: 100, y: 10 }, 1e-9)) && rc.pts.some((q) => G.eq(q, { x: 80, y: 0 }, 1e-9)), 'CHAMFER: đảo thứ tự chọn thì đảo D1/D2');
    [dd, rc] = R4();
    run(dd, 'F', ['Radius', 5, 'Polyline', { id: rc.id, pt: { x: 50, y: 0 } }]);
    ok(rc.pts.length === 8, 'FILLET Polyline: bo cả 4 góc'); near(E.area(rc), 6000 - 4 * (25 - 25 * Math.PI / 4), 'FILLET Polyline: diện tích', 1e-6);
    [dd, rc] = R4();
    run(dd, 'F', ['Radius', 70, { id: rc.id, pt: { x: 50, y: 0 } }, { id: rc.id, pt: { x: 100, y: 30 } }]);
    ok(rc.pts.length === 4 && E.area(rc) === 6000, 'FILLET bán kính quá lớn: không đổi hình');
    // góc cạnh 1 và cạnh cuối (qua đỉnh đầu của đa tuyến kín)
    [dd, rc] = R4();
    run(dd, 'F', ['Radius', 10, { id: rc.id, pt: { x: 0, y: 30 } }, { id: rc.id, pt: { x: 50, y: 0 } }]);
    near(E.area(rc), 6000 - (100 - 25 * Math.PI), 'FILLET góc tại đỉnh đầu của đa tuyến kín', 1e-6);
    // đa tuyến hở + đoạn thẳng (bo R0 = kéo dài/cắt cho gặp nhau)
    const d5 = new CAD.Doc(); const op = d5.add({ type: 'pline', pts: [{ x: 0, y: 50, b: 0 }, { x: 0, y: 0, b: 0 }, { x: 40, y: 0, b: 0 }], closed: false });
    const ln = d5.add({ type: 'line', p1: { x: 60, y: -10 }, p2: { x: 60, y: 40 } });
    run(d5, 'F', ['Radius', 0, { id: op.id, pt: { x: 20, y: 0 } }, { id: ln.id, pt: { x: 60, y: 30 } }]);
    ok(G.eq(op.pts[2], { x: 60, y: 0 }, 1e-9) && (G.eq(ln.p1, { x: 60, y: 0 }, 1e-9) || G.eq(ln.p2, { x: 60, y: 0 }, 1e-9)), 'FILLET R0: cạnh cuối đa tuyến hở + đoạn thẳng gặp nhau');
    // cạnh là cung: báo lỗi, không sửa
    const d6 = new CAD.Doc(); const sl = d6.add({ type: 'pline', pts: [{ x: 0, y: 0, b: 0 }, { x: 10, y: 0, b: 1 }, { x: 10, y: 10, b: 0 }, { x: 0, y: 10, b: 1 }], closed: true });
    const pr = run(d6, 'F', [{ id: sl.id, pt: { x: 15, y: 5 } }, null]); ok(sl.pts.length === 4 && pr.some((x) => /cung tròn/.test(x)), 'FILLET cạnh cung: báo lỗi');
  }
  // TRIM đoạn thẳng
  const d3 = new CAD.Doc();
  const h = d3.add({ type: 'line', p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 } }); d3.add({ type: 'line', p1: { x: 30, y: -10 }, p2: { x: 30, y: 10 } }); d3.add({ type: 'line', p1: { x: 70, y: -10 }, p2: { x: 70, y: 10 } });
  run(d3, 'TR', [{ id: h.id, pt: { x: 50, y: 0 } }]);
  const hs = d3.entities.filter((e) => e.type === 'line' && Math.abs(e.p1.y) < 1e-9 && Math.abs(e.p2.y) < 1e-9);
  ok(hs.length === 2, 'TRIM tách đoạn giữa'); near(hs.reduce((s, e) => s + G.dist(e.p1, e.p2), 0), 60, 'TRIM tổng chiều dài còn lại');
  // TRIM đường tròn → cung
  const d4 = new CAD.Doc(); const cc = d4.add({ type: 'circle', c: { x: 0, y: 0 }, r: 10 }); d4.add({ type: 'line', p1: { x: -20, y: 0 }, p2: { x: 20, y: 0 } });
  run(d4, 'TR', [{ id: cc.id, pt: { x: 0, y: 10 } }]); const a4 = d4.entities.find((e) => e.type === 'arc'); ok(a4 && Math.abs(G.sweep(a4.a1, a4.a2) - Math.PI) < 1e-9 && G.polar(a4.c, a4.a1 + 0.1, 10).y < 0, 'TRIM tròn còn nửa dưới');
  // EXTEND
  const d5 = new CAD.Doc(); const ln = d5.add({ type: 'line', p1: { x: 0, y: 0 }, p2: { x: 10, y: 0 } }); d5.add({ type: 'line', p1: { x: 50, y: -5 }, p2: { x: 50, y: 5 } });
  run(d5, 'EX', [{ id: ln.id, pt: { x: 9, y: 0 } }]); near(ln.p2.x, 50, 'EXTEND tới biên');
  // MOVE / ROTATE / MIRROR / SCALE
  const d6 = new CAD.Doc(); const L = d6.add({ type: 'line', p1: { x: 0, y: 0 }, p2: { x: 10, y: 0 } });
  run(d6, 'M', [{ x: 0, y: 0 }, { x: 5, y: 5 }], [L.id]); near(L.p1.x, 5, 'MOVE');
  run(d6, 'RO', [{ x: 5, y: 5 }, 90], [L.id]); near(L.p2.x, 5, 'ROTATE x'); near(L.p2.y, 15, 'ROTATE y');
  run(d6, 'SC', [{ x: 5, y: 5 }, 2], [L.id]); near(G.dist(L.p1, L.p2), 20, 'SCALE');
  run(d6, 'MI', [{ x: 0, y: 0 }, { x: 0, y: 1 }, 'No'], [L.id]); ok(d6.entities.length === 2 && Math.abs(d6.entities[1].p2.x + 5) < 1e-9, 'MIRROR');
  run(d6, 'AR', ['Rectangular', 3, 4, 10, 20], [L.id]); ok(d6.entities.length === 2 + 11, 'ARRAY 3×4');
  // Undo
  const n = d6.entities.length; d6.undo(); ok(d6.entities.length === n - 11, 'UNDO'); d6.redo(); ok(d6.entities.length === n, 'REDO');
  // DIM
  const d7 = new CAD.Doc(); run(d7, 'DLI', [{ x: 0, y: 0 }, { x: 125.5, y: 30 }, { x: 60, y: -20 }]); near(E.dimValue(d7.entities[0]), 125.5, 'DIMLINEAR ngang');
  run(d7, 'DLI', [{ x: 0, y: 0 }, { x: 125.5, y: 30 }, { x: 150, y: 10 }]); near(E.dimValue(d7.entities[1]), 30, 'DIMLINEAR đứng');
  // PLINE có cung + JOIN
  const d8 = new CAD.Doc(); run(d8, 'PL', [{ x: 0, y: 0 }, { x: 10, y: 0 }, 'Arc', { x: 10, y: 10 }, 'Line', { x: 0, y: 10 }, 'Close']);
  const p8 = d8.entities[0]; ok(p8.closed && p8.pts.length === 4, 'PLINE kín'); near(p8.pts[1].b, 1, 'PLINE bulge nửa tròn');
  near(E.area(p8), 100 + Math.PI * 25 / 2, 'PLINE diện tích');
  const d9 = new CAD.Doc(); const ids = [d9.add({ type: 'line', p1: { x: 0, y: 0 }, p2: { x: 10, y: 0 } }), d9.add({ type: 'line', p1: { x: 10, y: 10 }, p2: { x: 10, y: 0 } }), d9.add({ type: 'line', p1: { x: 10, y: 10 }, p2: { x: 0, y: 0 } })].map((e) => e.id);
  run(d9, 'J', [], ids); ok(d9.entities.length === 1 && d9.entities[0].closed, 'JOIN thành đa tuyến kín'); near(E.area(d9.entities[0]), 50, 'JOIN diện tích');
}

console.log('— DXF đọc/ghi');
{
  const d = new CAD.Doc(); d.ensureLayer('CENTER', { color: 1, lt: 'CENTER' });
  d.add({ type: 'line', p1: { x: 0, y: 0 }, p2: { x: 100, y: 50 }, layer: 'CENTER' });
  d.add({ type: 'circle', c: { x: 10, y: 20 }, r: 7.5, color: 3 });
  d.add({ type: 'arc', c: { x: 0, y: 0 }, r: 5, a1: 0.1, a2: 2 });
  d.add({ type: 'pline', pts: [{ x: 0, y: 0, b: 0.5 }, { x: 10, y: 0, b: 0 }, { x: 10, y: 10, b: 0 }], closed: true });
  d.add({ type: 'text', p: { x: 1, y: 2 }, h: 3.5, rot: 0.5, text: 'Bản vẽ Ø20 ±0.01', ha: 1, va: 0 });
  d.add({ type: 'dim', dt: 'linear', p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 }, p3: { x: 50, y: -10 }, rot: 0 });
  d.add({ type: 'dim', dt: 'radius', c: { x: 10, y: 20 }, r: 7.5, tp: { x: 30, y: 30 } });
  const txt = CAD.DXF.save(d, { version: 'R12' });
  ok(txt.includes('AC1009') && txt.trim().endsWith('EOF'), 'DXF có header & EOF');
  const d2 = new CAD.Doc(); const st = CAD.DXF.load(d2, txt);
  ok(st.count === 7, 'DXF đọc lại đủ 7 đối tượng (được ' + st.count + ')');
  const types = d2.entities.map((e) => e.type).join(','); ok(types === 'line,circle,arc,pline,text,dim,dim', 'thứ tự loại: ' + types);
  ok(d2.entities[0].layer === 'CENTER' && d2.layer('CENTER').lt === 'CENTER' && d2.layer('CENTER').color === 1, 'layer & linetype giữ nguyên');
  near(d2.entities[1].r, 7.5, 'bán kính'); ok(d2.entities[1].color === 3, 'màu ACI');
  near(d2.entities[2].a2, 2, 'góc cung', 1e-9); near(d2.entities[3].pts[0].b, 0.5, 'bulge');
  ok(d2.entities[4].text === 'Bản vẽ Ø20 ±0.01', 'chữ Unicode: ' + d2.entities[4].text); near(d2.entities[4].rot, 0.5, 'góc chữ', 1e-9);
  near(E.dimValue(d2.entities[5]), 100, 'dim tuyến tính'); near(E.dimValue(d2.entities[6]), 7.5, 'dim bán kính');
  // LWPOLYLINE + MTEXT + INSERT + OCS (định dạng R2000+)
  const pairs = (a) => a.map(([c, v]) => `${c}\n${v}`).join('\n');
  const dxf = pairs([[0, 'SECTION'], [2, 'BLOCKS'], [0, 'BLOCK'], [2, 'BOLT'], [10, 0], [20, 0], [0, 'CIRCLE'], [8, '0'], [10, 0], [20, 0], [40, 3], [0, 'LINE'], [8, '0'], [10, -5], [20, 0], [11, 5], [21, 0], [0, 'ENDBLK'], [0, 'ENDSEC'],
    [0, 'SECTION'], [2, 'ENTITIES'],
    [0, 'LWPOLYLINE'], [8, 'A'], [90, 3], [70, 1], [10, 0], [20, 0], [10, 20], [20, 0], [42, 1], [10, 20], [20, 20],
    [0, 'MTEXT'], [8, 'T'], [10, 5], [20, 5], [40, 2.5], [71, 1], [1, '{\\fArial|b1;Dòng 1}\\PDòng 2'],
    [0, 'INSERT'], [8, 'BOLTS'], [2, 'BOLT'], [10, 100], [20, 50], [41, 2], [42, 2], [50, 90],
    [0, 'ARC'], [8, 'M'], [10, 10], [20, 0], [40, 5], [50, 0], [51, 90], [210, 0], [220, 0], [230, -1],
    [0, 'HATCH'], [8, 'H'],
    [0, 'ENDSEC'], [0, 'EOF']]);
  const d3 = new CAD.Doc(); const s3 = CAD.DXF.load(d3, dxf);
  ok(s3.count === 4, 'R2000: 4 đối tượng (được ' + s3.count + ')'); ok(s3.unsupported['HATCH (rỗng)'] === 1, 'báo HATCH rỗng');
  const ins = d3.entities.find((e) => e.type === 'insert'); ok(ins && ins.name === 'BOLT' && d3.blocks.BOLT.ents.length === 2, 'INSERT giữ khối');
  const ex3 = CAD.Blocks.expand(ins, d3);
  ok(d3.entities[1].text === 'Dòng 1\nDòng 2', 'MTEXT bỏ định dạng: ' + JSON.stringify(d3.entities[1].text));
  const bc = ex3.find((e) => e.type === 'circle'); near(bc.c.x, 100, 'INSERT vị trí'); near(bc.r, 6, 'INSERT tỉ lệ'); ok(bc.layer === 'BOLTS', 'INSERT kế thừa layer 0→BOLTS');
  const bl = ex3.find((e) => e.type === 'line'); near(bl.p1.y, 40, 'INSERT xoay 90°', 1e-9);
  const oa = d3.entities.find((e) => e.type === 'arc'); near(oa.c.x, -10, 'OCS lật tâm'); near(G.deg(oa.a1), 90, 'OCS góc đầu', 1e-9); near(G.deg(oa.a2), 180, 'OCS góc cuối', 1e-9);
}

console.log('— HATCH');
{
  const d = new CAD.Doc(); const H = CAD.Hatch;
  // Hình chữ nhật 4 đoạn + lỗ tròn + một đường chéo cắt góc
  [[0, 0, 100, 0], [100, 0, 100, 60], [100, 60, 0, 60], [0, 60, 0, 0], [70, 60, 100, 30]].forEach(([a, b, c, e]) => d.add({ type: 'line', p1: { x: a, y: b }, p2: { x: c, y: e } }));
  d.add({ type: 'circle', c: { x: 40, y: 30 }, r: 10 });
  d.add({ type: 'line', p1: { x: -20, y: -20 }, p2: { x: -10, y: -10 } }); // đường lẻ không ảnh hưởng
  const r = H.findBoundary(d, { x: 10, y: 10 }, d.entities);
  ok(r && r.loops.length === 2, 'tìm thấy biên ngoài + 1 đảo (được ' + (r && r.loops.length) + ')');
  near(r.area, 6000 - 450 - Math.PI * 100, 'diện tích vùng (trừ góc vát & lỗ)', 1e-6);
  const r2 = H.findBoundary(d, { x: 95, y: 55 }, d.entities); near(r2.area, 450, 'vùng tam giác ở góc');
  const r3 = H.findBoundary(d, { x: 40, y: 30 }, d.entities); near(r3.area, Math.PI * 100, 'vùng trong lỗ tròn', 1e-6);
  ok(H.findBoundary(d, { x: 200, y: 200 }, d.entities) === null, 'điểm ngoài: không có biên');
  // Vùng có cung (đa tuyến bo góc) + giao cắt cung/đoạn
  const d2 = new CAD.Doc(); d2.add({ type: 'pline', pts: [{ x: 0, y: 0, b: 0 }, { x: 20, y: 0, b: 1 }, { x: 20, y: 20, b: 0 }, { x: 0, y: 20, b: 0 }], closed: true });
  d2.add({ type: 'line', p1: { x: 10, y: -5 }, p2: { x: 10, y: 25 } });
  const r4 = H.findBoundary(d2, { x: 15, y: 10 }, d2.entities); near(r4.area, 200 + Math.PI * 50, 'vùng có nửa tròn', 1e-6);
  // Lệnh HATCH
  run(d, 'H', ['Pattern', 'ANSI37', 'Scale', 2, { x: 10, y: 10 }, null]);
  const h = d.entities.find((e) => e.type === 'hatch'); ok(h && h.pat === 'ANSI37' && h.scale === 2 && h.loops.length === 2, 'lệnh HATCH tạo mặt cắt');
  near(E.area(h), 6000 - 450 - Math.PI * 100, 'diện tích mặt cắt', 1e-6);
  const segs = H.segments(h); ok(segs.length > 30 && segs.every(([a, b]) => H.inside(H.polys(h), G.mid(a, b))), 'sinh đường mẫu nằm trong vùng: ' + segs.length);
  const tz = H.trapezoids(Object.assign({}, h, { pat: 'SOLID' })); ok(tz.length > 10, 'chia hình thang tô đặc');
  // DXF: ghi R12 (khối *X + XDATA) → đọc lại được mặt cắt
  const txt = CAD.DXF.save(d, { version: 'R12' }); ok(txt.includes('*X') && txt.includes('CADIQQ'), 'DXF có khối *X + XDATA');
  const dd = new CAD.Doc(); CAD.DXF.load(dd, txt); const h2 = dd.entities.find((e) => e.type === 'hatch');
  ok(h2 && h2.pat === 'ANSI37' && h2.loops.length === 2, 'đọc lại mặt cắt'); near(E.area(h2), E.area(h), 'diện tích sau đọc lại', 1e-6);
  ok(Object.keys(dd.blocks).length === 0, 'không giữ khối *X thừa');
  // HATCH R2000: biên đa tuyến + biên cạnh (đoạn + cung)
  const pairs = (a) => a.map(([c, v]) => `${c}\n${v}`).join('\n');
  const hx = pairs([[0, 'SECTION'], [2, 'ENTITIES'],
    [0, 'HATCH'], [8, 'H'], [10, 0], [20, 0], [30, 0], [210, 0], [220, 0], [230, 1], [2, 'ANSI31'], [70, 0], [71, 0], [91, 2],
    [92, 7], [72, 0], [73, 1], [93, 4], [10, 0], [20, 0], [10, 50], [20, 0], [10, 50], [20, 40], [10, 0], [20, 40], [97, 0],
    [92, 1], [93, 2], [72, 2], [10, 25], [20, 20], [40, 10], [50, 0], [51, 180], [73, 1], [72, 1], [10, 15], [20, 20], [11, 35], [21, 20], [97, 0],
    [75, 0], [76, 1], [52, 0], [41, 1], [77, 0], [78, 1], [53, 45], [43, 0], [44, 0], [45, -2.2], [46, 2.2], [79, 0], [98, 0],
    [0, 'ENDSEC'], [0, 'EOF']]);
  const d4 = new CAD.Doc(); CAD.DXF.load(d4, hx); const h4 = d4.entities[0];
  ok(h4 && h4.type === 'hatch' && h4.loops.length === 2, 'đọc HATCH R2000'); near(E.area(h4), 2000 - Math.PI * 50, 'diện tích HATCH R2000', 0.5);
  // Biến đổi
  E.transform(h4, CAD.M.rotate({ x: 0, y: 0 }, Math.PI / 2)); near(E.area(h4), 2000 - Math.PI * 50, 'xoay giữ diện tích', 0.5);
}

console.log('— BLOCK / INSERT');
{
  const d = new CAD.Doc();
  const a = d.add({ type: 'circle', c: { x: 110, y: 10 }, r: 5, layer: '0' });
  const b = d.add({ type: 'line', p1: { x: 100, y: 10 }, p2: { x: 120, y: 10 }, layer: '0', color: 'BYBLOCK' });
  run(d, 'B', ['BULONG', { x: 110, y: 10 }], [a.id, b.id]);
  ok(d.blocks.BULONG && d.blocks.BULONG.ents.length === 2, 'BLOCK tạo định nghĩa'); ok(d.entities.length === 1 && d.entities[0].type === 'insert', 'BLOCK thay bằng tham chiếu');
  near(d.blocks.BULONG.ents[0].c.x, 0, 'gốc khối = điểm cơ sở');
  d.ensureLayer('BOLTS', { color: 1 });
  d.curLayer = 'BOLTS'; d.curColor = 3;
  run(d, 'I', ['BULONG', { x: 0, y: 0 }, 2, 90]);
  const ins = d.entities[1]; ok(ins.type === 'insert' && ins.sx === 2, 'INSERT tỉ lệ');
  const ex = CAD.Blocks.expand(ins, d); const c = ex.find((e) => e.type === 'circle'), l = ex.find((e) => e.type === 'line');
  near(c.r, 10, 'bán kính sau tỉ lệ'); near(l.p1.y, -20, 'xoay 90°', 1e-9); ok(c.layer === 'BOLTS' && l.color === 3, 'kế thừa layer 0 & màu BYBLOCK');
  near(E.bbox(ins, d).maxy, 20, 'bao của khối', 1e-9);
  // Bắt điểm trong khối & TRIM theo cạnh trong khối
  ok(E.snapPts(ins, d).cen.some((p) => G.eq(p, { x: 0, y: 0 })), 'bắt tâm trong khối');
  const t = d.add({ type: 'line', p1: { x: -30, y: 0 }, p2: { x: 30, y: 0 } });
  run(d, 'TR', [{ id: t.id, pt: { x: 5, y: 0 } }]);
  near(d.entities.filter((e) => e.type === 'line').reduce((s, e) => s + G.dist(e.p1, e.p2), 0), 50, 'TRIM theo cạnh trong khối');
  // Đối xứng & xoay
  E.transform(ins, CAD.M.mirror({ x: 50, y: 0 }, { x: 50, y: 1 })); const ex2 = CAD.Blocks.expand(ins, d);
  near(ex2.find((e) => e.type === 'circle').c.x, 100, 'MIRROR khối', 1e-9); near(ex2.find((e) => e.type === 'line').p1.y, -20, 'MIRROR giữ hướng', 1e-9);
  // EXPLODE
  run(d, 'X', [], [ins.id]); ok(!d.entities.some((e) => e.id === ins.id) && d.entities.filter((e) => e.type === 'circle').length === 1, 'EXPLODE khối');
  // Thư viện + lồng khối + DXF
  run(d, 'I', ['A-COT-400', { x: 1000, y: 0 }, 1, 0]);
  ok(d.blocks['A-COT-400'] && d.entities.some((e) => e.type === 'insert' && e.name === 'A-COT-400'), 'chèn từ thư viện');
  CAD.Blocks.define(d, 'NHOM', { x: 0, y: 0 }, [{ type: 'insert', name: 'BULONG', p: { x: 0, y: 0 }, sx: 1, sy: 1, rot: 0, layer: '0', color: 'BYBLOCK' }, { type: 'insert', name: 'BULONG', p: { x: 50, y: 0 }, sx: 1, sy: 1, rot: 0, layer: '0', color: 'BYBLOCK' }]);
  d.add({ type: 'insert', name: 'NHOM', p: { x: 0, y: 500 }, sx: 1, sy: 1, rot: 0 });
  ok(CAD.Blocks.expand(d.entities[d.entities.length - 1], d).length === 4, 'khối lồng nhau');
  const txt = CAD.DXF.save(d, { version: 'R12' }); const d2 = new CAD.Doc(); const st = CAD.DXF.load(d2, txt);
  ok(st.count === d.entities.length, `DXF giữ số đối tượng (${st.count}/${d.entities.length})`);
  ok(d2.blocks.NHOM && d2.blocks.BULONG && d2.blocks['A-COT-400'], 'DXF giữ định nghĩa khối');
  ok(d2.blocks['A-COT-400'].ents.some((e) => e.type === 'hatch'), 'mặt cắt trong khối');
  const nb = d2.entities.find((e) => e.name === 'NHOM'); near(E.bbox(nb, d2).maxx, 60, 'khối lồng sau đọc lại', 1e-6);
  run(d, 'PURGE', []); ok(!d.blocks.NHOM === false, 'PURGE giữ khối đang dùng');
  d.remove([d.entities.find((e) => e.name === 'NHOM').id]); run(d, 'PURGE', []); ok(!d.blocks.NHOM, 'PURGE xoá khối không dùng');
  d.undo(); ok(!!d.blocks.NHOM, 'UNDO khôi phục khối');
}

console.log('— DUNG SAI CƠ KHÍ');
{
  const I = CAD.ISO286; const dv = (c, D) => { const r = I.deviations(c, D); return r ? [r.up, r.lo] : null; };
  const eq = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg}: ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);
  eq(dv('H7', 25), [21, 0], 'H7 Ø25'); eq(dv('g6', 25), [-7, -20], 'g6 Ø25'); eq(dv('f7', 25), [-20, -41], 'f7 Ø25');
  eq(dv('k6', 25), [15, 2], 'k6 Ø25'); eq(dv('n6', 25), [28, 15], 'n6 Ø25'); eq(dv('p6', 25), [35, 22], 'p6 Ø25');
  eq(dv('K7', 25), [6, -15], 'K7 Ø25'); eq(dv('K6', 25), [2, -11], 'K6 Ø25'); eq(dv('M7', 25), [0, -21], 'M7 Ø25');
  eq(dv('N7', 25), [-7, -28], 'N7 Ø25'); eq(dv('P7', 25), [-14, -35], 'P7 Ø25'); eq(dv('s6', 50), [59, 43], 's6 Ø50');
  eq(dv('u6', 100), [146, 124], 'u6 Ø100'); eq(dv('JS7', 10), [7.5, -7.5], 'JS7 Ø10'); eq(dv('e8', 10), [-25, -47], 'e8 Ø10');
  eq(dv('C11', 25), [240, 110], 'C11 Ø25'); eq(dv('k6', 3), [6, 0], 'k6 Ø3'); eq(dv('N7', 3), [-4, -14], 'N7 Ø3');
  ok(dv('t6', 20) === null && dv('H7', 600) === null && dv('X7', 10) === null, 'ngoài bảng → null');
  const f = I.fit('H7/g6', 25); ok(f.type === 'clearance' && f.maxClearance === 41 && f.minClearance === 7, 'H7/g6 lắp lỏng 41/7');
  ok(I.fit('H7/k6', 25).type === 'transition', 'H7/k6 trung gian'); ok(I.fit('H7/s6', 50).type === 'interference', 'H7/s6 chặt');

  const d = new CAD.Doc();
  const a = d.add({ type: 'dim', dt: 'linear', p1: { x: 0, y: 0 }, p2: { x: 25, y: 0 }, p3: { x: 12.5, y: 10 }, rot: 0 });
  const b = d.add({ type: 'dim', dt: 'diameter', c: { x: 60, y: 0 }, r: 10, tp: { x: 75, y: 10 } });
  run(d, 'DTOL', ['Fit', 'H7', 'Yes'], [a.id]);
  ok(a.tol && a.tol.mode === 'fit' && a.tol.fit === 'H7' && a.tol.showDev, 'DIMTOL lắp ghép');
  let tx = E.dimGeom(a, d.dimStyle).texts.map((t) => t.s); ok(tx.includes('25H7') && tx.includes('+0.021') && tx.includes('0'), 'chữ H7 kèm sai lệch: ' + tx.join(' '));
  run(d, 'DTOL', ['Deviation', 0.05, -0.02], [b.id]);
  tx = E.dimGeom(b, d.dimStyle).texts.map((t) => t.s); ok(tx.includes('Ø20') && tx.includes('+0.050') && tx.includes('-0.020'), 'chữ sai lệch xếp chồng: ' + tx.join(' '));
  const dd = CAD.Tol.dimDeviation(b); near(dd.up - dd.lo, 0.07, 'miền dung sai');
  const c = d.add({ type: 'dim', dt: 'linear', p1: { x: 0, y: 30 }, p2: { x: 40, y: 30 }, p3: { x: 20, y: 40 }, rot: 0 });
  run(d, 'DTOL', ['Limits', 0.1, -0.1], [c.id]); tx = E.dimGeom(c, d.dimStyle).texts.map((t) => t.s); ok(tx.includes('40.100') && tx.includes('39.900'), 'kích thước giới hạn');
  run(d, 'DTOL', ['Basic'], [c.id]); ok(E.dimGeom(c, d.dimStyle).lines.length >= E.dimGeom(Object.assign({}, c, { tol: null }), d.dimStyle).lines.length + 4, 'khung kích thước lý thuyết');
  run(d, 'DTOL', ['Symmetric', 0.2], [c.id]); ok(/^40(.0+)? ±0.200$/.test(E.dimGeom(c, d.dimStyle).texts[0].s), 'dung sai ±');
  // GD&T
  run(d, 'TOL', ['Position', 'Ø0.05', 'MMC', 'a, b', 'Yes', 'Flatness', '0.01', 'None', 'No', { x: 50, y: 50 }]);
  const fc = d.entities.find((e) => e.type === 'fcf');
  ok(fc && fc.rows.length === 2 && fc.rows[0].dia && fc.rows[0].tol === '0.05' && fc.rows[0].mod === 'M' && fc.rows[0].datums.join() === 'A,B' && fc.rows[1].sym === 'flatness', 'lệnh TOLERANCE');
  const g = CAD.Tol.fcfGeom(fc); ok(g.texts.some((t) => t.s === 'Ø0.05') && g.texts.some((t) => t.s === 'A') && g.arcs.length >= 2, 'hình khung GD&T');
  ok(E.hitDist(fc, G.add(fc.p, { x: 3, y: 0 }), d) === 0 && G.bboxValid(E.bbox(fc, d)), 'chọn/khung bao khung GD&T');
  const ac = CAD.Tol.toAcadTol(fc.rows); ok(ac.startsWith('{\\Fgdt;j}%%v{\\Fgdt;n}0.05{\\Fgdt;m}%%vA%%vB^J{\\Fgdt;c}'), 'chuỗi TOLERANCE AutoCAD: ' + ac);
  ok(JSON.stringify(CAD.Tol.parseAcadTol(ac)) === JSON.stringify(fc.rows), 'đọc chuỗi TOLERANCE');
  const cp = JSON.parse(JSON.stringify(fc)); E.transform(cp, CAD.M.rotate({ x: 0, y: 0 }, Math.PI / 2)); near(cp.rot, Math.PI / 2, 'xoay khung');
  ok(E.explode(fc, d).filter((e) => e.type === 'text').length >= 5, 'phá khung');
  // DXF
  const txt = CAD.DXF.save(d, { version: 'R12' }); const d2 = new CAD.Doc(); CAD.DXF.load(d2, txt);
  const a2 = d2.entities.find((e) => e.type === 'dim' && e.dt === 'linear' && e.p2.x === 25);
  ok(a2 && a2.tol && a2.tol.fit === 'H7' && !a2.txt, 'đọc lại dung sai kích thước');
  const f2 = d2.entities.find((e) => e.type === 'fcf'); ok(f2 && JSON.stringify(f2.rows) === JSON.stringify(fc.rows), 'đọc lại khung GD&T');
  ok(txt.includes('<>\\S+0.050^-0.020;') && txt.includes('<>H7'), 'chữ thay thế kiểu AutoCAD');
  const raw = txt.replace(/1001\r?\nCADIQQ\r?\n1000\r?\n\{"t":"tol"[^\n]*\n/g, '');
  const d3 = new CAD.Doc(); CAD.DXF.load(d3, raw); const b3 = d3.entities.find((e) => e.type === 'dim' && e.dt === 'diameter');
  ok(b3 && b3.tol && b3.tol.mode === 'dev' && b3.tol.up === 0.05 && b3.tol.lo === -0.02, 'nhận dung sai từ chữ AutoCAD');
  const r2k = ['0', 'SECTION', '2', 'ENTITIES', '0', 'TOLERANCE', '8', '0', '3', 'Standard', '10', '5', '20', '5', '11', '1', '21', '0', '1', '{\\Fgdt;b}%%v0.02%%vA', '0', 'ENDSEC', '0', 'EOF'].join('\n');
  const d4 = new CAD.Doc(); CAD.DXF.load(d4, r2k); const f4 = d4.entities[0];
  ok(f4 && f4.type === 'fcf' && f4.rows[0].sym === 'perpendicularity' && f4.rows[0].tol === '0.02' && f4.rows[0].datums[0] === 'A', 'đọc TOLERANCE R2000');
  const out = run(new CAD.Doc(), 'FIT', ['H7/g6', 25]); ok(out.some((m) => /Lắp lỏng/.test(m) && /độ hở lớn nhất 41/.test(m)), 'lệnh ISOFIT');
}

console.log('— LAYOUT & KHUNG TÊN');
{
  const LY = CAD.Layout; const d = new CAD.Doc();
  d.add({ type: 'line', p1: { x: 0, y: 0 }, p2: { x: 2000, y: 0 } }); d.add({ type: 'circle', c: { x: 1000, y: 500 }, r: 400 });
  ok(LY.parseScale('1:50') === 0.02 && LY.parseScale('2:1') === 2 && LY.scaleLabel(0.01) === '1:100' && LY.scaleLabel(5) === '5:1', 'tỉ lệ');
  run(d, 'LO', ['New', 'Layout1', 'A3', 'Landscape', 'Mechanical']);
  ok(d.space === 'Layout1' && d.layouts.length === 1 && d.entities.length === 2, 'tạo layout');
  const L = d.curLayout(); ok(L.w === 420 && L.h === 297, 'khổ A3 ngang');
  const vp = d.entities.find((e) => e.type === 'vport'), tb = d.entities.find((e) => e.type === 'tblock');
  ok(vp && vp.scale === 0.1, 'khung nhìn tự chọn tỉ lệ 1:10: ' + (vp && LY.scaleLabel(vp.scale)));
  ok(d.model.length === 2 && d.get(vp.id) === vp && !d.get(1), 'chỉ mục theo không gian');
  near(LY.modelToPaper(vp, vp.vc).x, vp.p.x, 'tâm khung nhìn'); const q = LY.paperToModel(vp, LY.modelToPaper(vp, { x: 3, y: 7 })); near(q.y, 7, 'đổi toạ độ giấy↔mô hình');
  const g = LY.tblockGeom(tb, d); const tx = g.texts.map((t) => t.s);
  ok(tx.includes('1:10') && tx.includes('1/1') && tx.includes('Vật liệu') && g.lines.some((l) => l.thick), 'khung tên tự điền tỉ lệ & số tờ');
  const f = LY.innerFrame(tb); ok(f.minx === 25 && f.miny === 10 && f.maxx === 410 && f.maxy === 287, 'lề khung bản vẽ');
  ok(g.texts.every((t) => t.p.x >= f.minx && t.p.x <= f.maxx && t.p.y >= f.miny && t.p.y <= f.maxy), 'chữ nằm trong khung');
  run(d, 'VS', ['1:20'], [vp.id]); ok(vp.scale === 0.05 && LY.tblockGeom(tb, d).texts.some((t) => t.s === '1:20'), 'VPSCALE');
  run(d, 'MV', [{ x: 30, y: 70 }, { x: 130, y: 140 }]); const v2 = d.entities.filter((e) => e.type === 'vport')[1];
  ok(v2 && v2.w === 100 && v2.h === 70 && v2.scale === 1 / 25, 'MVIEW tự căn: ' + (v2 && LY.scaleLabel(v2.scale)));
  ok(LY.tblockGeom(tb, d).texts.some((t) => t.s === '1:20, 1:25'), 'nhiều tỉ lệ trong khung tên');
  E.moveGrip(v2, 2, { x: 150, y: 150 }); near(v2.w, 120, 'kéo góc khung nhìn'); near(v2.h, 80, 'kéo góc khung nhìn h');
  run(d, 'TB', ['Building', 'MẶT BẰNG TẦNG 1']); const tb2 = d.entities.find((e) => e.type === 'tblock');
  ok(d.entities.filter((e) => e.type === 'tblock').length === 1 && tb2.style === 'XD' && tb2.f.title === 'MẶT BẰNG TẦNG 1', 'TITLEBLOCK thay khung tên');
  ok(E.explode(tb2, d).length > 40 && E.explode(vp, d) === null, 'phá khung tên / không phá khung nhìn');
  run(d, 'PSETUP', ['A1', 'Portrait']); ok(L.w === 594 && L.h === 841 && tb2.w === 594, 'PAGESETUP');
  // Undo giữ layout
  d.undo(); ok(d.curLayout().w === 420, 'hoàn tác khổ giấy');
  run(d, 'LO', ['New', 'B2', 'A4', 'Portrait', 'None']); ok(d.space === 'B2' && d.entities.length === 0 && d.curLayout().w === 210, 'layout không khung tên');
  d.undo(); ok(d.layouts.length === 1 && d.space === 'Layout1', 'hoàn tác tạo layout');
  run(d, 'LO', ['Rename', 'Layout1', 'BV-01']); ok(d.space === 'BV-01', 'đổi tên layout');
  run(d, 'MODEL', []); ok(d.space === 'MODEL' && d.entities.length === 2, 'về Model');
  ok(d.allEntities().length === 2 + 3, 'tổng đối tượng');
  // Mở / lưu DXF
  d.setSpace('BV-01'); const txt = CAD.DXF.save(d, { version: 'R12' });
  ok(/67\r?\n\s*1\r?\n/.test(txt) && txt.includes('VIEWPORT') && txt.includes('MVIEW') && txt.includes('$PLIMMAX'), 'ghi không gian giấy R12');
  const d2 = new CAD.Doc(); CAD.DXF.load(d2, txt);
  ok(d2.model.length === 2 && d2.layouts.length === 1, 'đọc lại: mô hình & layout');
  const L2 = d2.layouts[0]; const vps = L2.ents.filter((e) => e.type === 'vport');
  ok(L2.name === 'BV-01' && L2.w === 420 && L2.h === 297, 'đọc lại khổ giấy & tên: ' + L2.name + ' ' + L2.w);
  ok(vps.length === 2 && Math.abs(vps[0].scale - 0.05) < 1e-9 && Math.abs(vps[1].vc.x - v2.vc.x) < 1e-6, 'đọc lại khung nhìn');
  const tb3 = L2.ents.find((e) => e.type === 'tblock'); ok(tb3 && tb3.f.title === 'MẶT BẰNG TẦNG 1' && tb3.style === 'XD', 'đọc lại khung tên');
  // VIEWPORT kiểu AutoCAD (không có XDATA CADIQQ)
  const raw = txt.replace(/1001\r?\nCADIQQ\r?\n1000\r?\n\{"t":"vport"[^\n]*\n/g, '');
  const d3 = new CAD.Doc(); CAD.DXF.load(d3, raw); const v3 = d3.layouts[0].ents.filter((e) => e.type === 'vport');
  ok(v3.length === 2 && Math.abs(v3[0].scale - 0.05) < 1e-6 && Math.abs(v3[0].vc.x - vp.vc.x) < 1e-6, 'đọc VIEWPORT theo XDATA ACAD MVIEW');
  const r2k = ['0', 'SECTION', '2', 'ENTITIES', '0', 'VIEWPORT', '8', '0', '67', '1', '10', '148.5', '20', '105', '40', '297', '41', '210', '69', '1',
    '0', 'VIEWPORT', '8', '0', '67', '1', '10', '100', '20', '80', '40', '120', '41', '90', '12', '500', '22', '300', '45', '900', '69', '2',
    '0', 'LINE', '8', '0', '67', '1', '10', '0', '20', '0', '11', '10', '21', '0', '0', 'ENDSEC', '0', 'EOF'].join('\n');
  const d4 = new CAD.Doc(); CAD.DXF.load(d4, r2k); const L4 = d4.layouts[0]; const v4 = L4 && L4.ents.find((e) => e.type === 'vport');
  ok(L4 && L4.ents.length === 2 && v4 && Math.abs(v4.scale - 0.1) < 1e-9 && v4.vc.x === 500, 'đọc VIEWPORT R2000');
  ok(L4 && L4.paper === 'A4' && L4.w === 297, 'nhận khổ giấy từ khung nhìn tổng: ' + (L4 && L4.paper));
}

console.log('— SỬA TRONG KHUNG NHÌN');
{
  const LY = CAD.Layout; const d = new CAD.Doc();
  d.add({ type: 'circle', c: { x: 50, y: 50 }, r: 40 });
  run(d, 'LO', ['New', 'L1', 'A3', 'Landscape', 'Mechanical']); const L = d.curLayout(); const vp = L.ents.find((e) => e.type === 'vport');
  run(d, 'MS', []); ok(d.vpId === vp.id && d.inVport() && d.entities === d.model && d.isPaper(), 'MS vào khung nhìn');
  run(d, 'L', [{ x: 0, y: 0 }, { x: 100, y: 0 }, null]);
  ok(d.model.length === 2 && L.ents.length === 2 && d.get(d.model[1].id), 'vẽ trong khung nhìn → vào mô hình');
  ok(G.bboxValid(d.extents()) && d.extents().maxx === 100, 'phạm vi = mô hình khi đang trong khung nhìn');
  run(d, 'VS', ['1:2']); ok(vp.scale === 0.5, 'VPSCALE cho khung nhìn đang sửa');
  run(d, 'PS', []); ok(!d.vpId && d.entities === L.ents, 'PS về giấy');
  d.setVport(vp.id); d.undo(); ok(d.vpId && d.inVport() && d.activeVp().scale !== 0.5, 'hoàn tác khi đang trong khung nhìn');
  d.setVport(null);
  // Toạ độ màn hình: mô hình ↔ giấy
  const V = Object.create(CAD.View.prototype); Object.assign(V, { doc: d, scale: 2, ox: 100, oy: 700, w: 1000, h: 700, history: [], bbc: new WeakMap() });
  const v = d.curLayout().ents.find((e) => e.type === 'vport'); d.setVport(v.id); V.enterVport();
  const pf = { ...V.paperFrame }; const scrP = (P) => ({ x: P.x * pf.s + pf.ox, y: -P.y * pf.s + pf.oy });
  const m = { x: 37, y: 12 }; let a = V.toScreen(m), b = scrP(LY.modelToPaper(v, m));
  ok(Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9, 'toạ độ màn hình khớp qua khung nhìn');
  const s0 = v.scale, vc0 = { ...v.vc };
  V.pan(30, -20); V.zoomAt(400, 300, 1.5);
  a = V.toScreen(m); b = scrP(LY.modelToPaper(v, m));
  ok(Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6 && Math.abs(v.scale - s0 * 1.5) < 1e-12 && v.vc.x !== vc0.x && V.paperFrame.s === pf.s, 'thu phóng/kéo đổi vùng nhìn của khung nhìn, giữ tờ giấy');
  V.zoomBox({ minx: 0, miny: -10, maxx: 100, maxy: 90 }, 0);
  near(v.vc.x, 50, 'ZOOM vừa khung nhìn: tâm'); near(v.scale, Math.min(v.w / 100, v.h / 100), 'ZOOM vừa khung nhìn: tỉ lệ');
  v.locked = true; const s1 = v.scale; V.zoomAt(400, 300, 2); ok(v.scale === s1 && Math.abs(V.paperFrame.s - pf.s * 2) < 1e-9, 'khung nhìn khoá: thu phóng tờ giấy');
  a = V.toScreen(m); const pf2 = V.paperFrame; const P2 = LY.modelToPaper(v, m);
  ok(Math.abs(a.x - (P2.x * pf2.s + pf2.ox)) < 1e-6, 'khoá: toạ độ vẫn khớp');
  V.exitVport(); ok(V.scale === pf2.s && V.paperFrame === null, 'thoát khung nhìn trả lại khung giấy');
}

console.log('— DXF R2018');
{
  const d = new CAD.Doc();
  d.ensureLayer('VIỀN', { color: '#ff8800', lw: 0.5 });
  d.add({ type: 'line', p1: { x: 0, y: 0 }, p2: { x: 80, y: 0 }, layer: 'VIỀN', color: '#12ab34', lw: 0.35 });
  d.add({ type: 'pline', pts: [{ x: 0, y: 0, b: 0 }, { x: 50, y: 0, b: 0.4 }, { x: 50, y: 30, b: 0 }], closed: true });
  d.add({ type: 'text', p: { x: 0, y: 40 }, h: 3.5, text: 'Chi tiết Ø20' });
  d.add({ type: 'text', p: { x: 0, y: 50 }, h: 2.5, text: 'Dòng 1\nDòng 2' });
  d.add({ type: 'hatch', loops: [[{ x: 0, y: 0, b: 0 }, { x: 30, y: 0, b: 0 }, { x: 30, y: 20, b: 0 }, { x: 0, y: 20, b: 0 }]], pat: 'ANSI31', scale: 2, ang: 0.2 });
  d.add({ type: 'dim', dt: 'linear', p1: { x: 0, y: 0 }, p2: { x: 80, y: 0 }, p3: { x: 40, y: -10 }, rot: 0, tol: { mode: 'dev', up: 0.05, lo: -0.02 } });
  d.add({ type: 'fcf', p: { x: 0, y: 90 }, rot: 0, h: 2.5, rows: [{ sym: 'position', dia: true, tol: '0.05', mod: 'M', datums: ['A', 'B'] }] });
  CAD.Layout.newLayout(d, 'Tờ 1', { paper: 'A3', style: 'CK' });
  CAD.Layout.newLayout(d, 'Tờ 2', { paper: 'A4', orient: 'P', style: 'XD' });
  d.setSpace('Tờ 2');
  const txt = CAD.DXF.save(d);
  ok(txt.includes('AC1032') && txt.includes('OBJECTS') && txt.includes('BLOCK_RECORD'), 'mặc định ghi R2018 (AC1032)');
  ok(/\n\s*0\r\nLWPOLYLINE/.test(txt) && /\n\s*0\r\nHATCH/.test(txt) && /\n\s*0\r\nMTEXT/.test(txt) && /\n\s*0\r\nTOLERANCE/.test(txt), 'đối tượng gốc LWPOLYLINE/HATCH/MTEXT/TOLERANCE');
  ok(/\r\n420\r\n1223476\r\n/.test(txt) && /\r\n370\r\n35\r\n/.test(txt), 'màu thật (420) và bề dày nét (370)');
  const hs = []; const lines = txt.split('\r\n'); for (let i = 0; i < lines.length - 1; i += 2) if (lines[i].trim() === '5' || lines[i].trim() === '105') hs.push(lines[i + 1]);
  ok(hs.length > 50 && new Set(hs).size === hs.length, 'handle duy nhất');
  const seed = parseInt(/\$HANDSEED\r\n\s*5\r\n(\w+)/.exec(txt)[1], 16); ok(hs.slice(1).every((x) => parseInt(x, 16) < seed), '$HANDSEED lớn hơn mọi handle');
  const d2 = new CAD.Doc(); const st = CAD.DXF.load(d2, txt);
  ok(st.version === 'AC1032' && d2.dxfVersion === 'R2018' && !Object.keys(st.unsupported).length, 'đọc lại R2018 không bỏ sót');
  ok(d2.layouts.map((l) => `${l.name}/${l.paper}/${l.orient}`).join() === 'Tờ 1/A3/L,Tờ 2/A4/P' && d2.space === 'Tờ 2', 'giữ cả 2 layout, khổ giấy, hướng và tab đang mở');
  ok(d2.layouts.every((l) => l.ents.some((e) => e.type === 'vport') && l.ents.some((e) => e.type === 'tblock')), 'khung nhìn + khung tên trong từng layout');
  const L2 = d2.layers.find((l) => l.name === 'VIỀN'); ok(L2 && L2.color === '#ff8800' && L2.lw === 0.5, 'layer: tên Unicode, màu RGB, bề dày nét');
  const ln = d2.model.find((e) => e.type === 'line'); ok(ln.color === '#12ab34' && ln.lw === 0.35, 'đối tượng: màu RGB, bề dày nét');
  const pl = d2.model.find((e) => e.type === 'pline'); ok(pl.closed && Math.abs(pl.pts[1].b - 0.4) < 1e-9, 'LWPOLYLINE giữ bulge');
  const ht = d2.model.find((e) => e.type === 'hatch'); ok(ht && ht.pat === 'ANSI31' && Math.abs(ht.scale - 2) < 1e-9 && Math.abs(ht.ang - 0.2) < 1e-9, 'HATCH gốc: mẫu, tỉ lệ, góc');
  ok(Math.abs(CAD.E.area(ht) - 600) < 1e-6, 'HATCH: diện tích');
  const dm = d2.model.find((e) => e.type === 'dim'); ok(dm.tol && dm.tol.mode === 'dev' && dm.tol.up === 0.05 && dm.tol.lo === -0.02, 'kích thước giữ dung sai');
  const fc = d2.model.find((e) => e.type === 'fcf'); ok(fc && fc.rows[0].sym === 'position' && fc.rows[0].datums.join() === 'A,B', 'TOLERANCE → khung dung sai');
  ok(d2.model.filter((e) => e.type === 'text').map((e) => e.text).sort().join('|') === 'Chi tiết Ø20|Dòng 1\nDòng 2', 'TEXT/MTEXT Unicode nhiều dòng');
  const r12 = CAD.DXF.save(d, { version: 'R12' }); ok(r12.includes('AC1009') && CAD.DXF.lastWarnings.length === 1, 'vẫn chọn được R12 (cảnh báo 1 layout)');
  const d3 = new CAD.Doc(); CAD.DXF.load(d3, r12); ok(d3.dxfVersion === 'R12', 'mở file R12 → lưu lại R12');
}

console.log('— KHUNG NHÌN CHỮ L (chừa góc khung tên)');
{
  const LY = CAD.Layout; const d = new CAD.Doc();
  d.add({ type: 'line', p1: { x: 0, y: 0 }, p2: { x: 1000, y: 0 } }); d.add({ type: 'circle', c: { x: 500, y: 300 }, r: 200 });
  const L = LY.newLayout(d, 'A3', { paper: 'A3', style: 'CK' });
  const vp = L.ents.find((e) => e.type === 'vport'), tb = L.ents.find((e) => e.type === 'tblock'); const fr = LY.innerFrame(tb);
  ok(vp.cut && Math.abs(vp.cut.w - 185) < 1e-9 && Math.abs(vp.cut.h - 50) < 1e-9, 'layout mới: khung nhìn có chỗ khuyết 185×50');
  near(vp.p.x - vp.w / 2, fr.minx + 5, 'khung nhìn sát lề trái'); near(vp.p.y - vp.h / 2, fr.miny + 5, 'khung nhìn xuống tới đáy vùng vẽ');
  ok(LY.vportOutline(vp).length === 6, 'đường bao chữ L 6 đỉnh');
  ok(LY.inVport(vp, { x: fr.minx + 20, y: fr.miny + 20 }), 'vùng trái khung tên thuộc khung nhìn');
  ok(!LY.inVport(vp, { x: fr.maxx - 20, y: fr.miny + 20 }), 'ô khung tên không thuộc khung nhìn');
  near(CAD.E.area(vp), vp.w * vp.h - 185 * 50, 'diện tích trừ chỗ khuyết');
  const mb = d.modelExtents(); const lo = LY.modelToPaper(vp, { x: mb.minx, y: mb.miny });
  ok(lo.y >= fr.miny + 5 + 50 - 1e-6, 'căn bản vẽ: hình nằm trên khung tên, không bị che');
  for (const v of ['R2018', 'R12']) {
    const d2 = new CAD.Doc(); CAD.DXF.load(d2, CAD.DXF.save(d, { version: v })); const L2 = d2.layouts[0];
    const v2 = L2.ents.find((e) => e.type === 'vport');
    ok(v2 && v2.cut && Math.abs(v2.cut.w - 185) < 1e-6 && !L2.ents.some((e) => e.type === 'pline'), `DXF ${v}: giữ chỗ khuyết, không sinh đa tuyến thừa`);
  }
  const t18 = CAD.DXF.save(d, { version: 'R2018' }); ok(/\r\n 90\r\n65536\r\n340\r\n/.test(t18) || /\n\s*90\r\n65536\r\n\s*340\r\n/.test(t18), 'R2018: khung nhìn cắt theo đường bao (AutoCAD)');
  // VPFULL: khung nhìn cũ (chỉ phía trên khung tên) → mở rộng, hình giữ nguyên chỗ trên giấy
  const d3 = new CAD.Doc(); d3.add({ type: 'line', p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 } });
  const L3 = LY.newLayout(d3, 'Cũ', { paper: 'A3', style: 'CK' }); const v3 = L3.ents.find((e) => e.type === 'vport');
  delete v3.cut; v3.h -= 50; v3.p.y += 25; d3.setSpace('Cũ');
  const before = LY.modelToPaper(v3, { x: 0, y: 0 });
  run(d3, 'VPFULL', []); const after = LY.modelToPaper(v3, { x: 0, y: 0 });
  ok(v3.cut && v3.cut.w > 0, 'VPFULL: có chỗ khuyết'); near(after.x, before.x, 'VPFULL giữ vị trí hình X'); near(after.y, before.y, 'VPFULL giữ vị trí hình Y');
}

console.log('— KHUNG TÊN DỌC BÊN PHẢI (xây dựng)');
{
  const LY = CAD.Layout; const d = new CAD.Doc(); d.add({ type: 'line', p1: { x: 0, y: 0 }, p2: { x: 1000, y: 500 } });
  for (const [paper, orient, wExp] of [['A3', 'L', 60], ['A4', 'L', 60], ['A4', 'P', 60], ['A1', 'L', 120]]) {
    const L = LY.newLayout(d, paper + orient, { paper, orient, style: 'XDD', fields: { title: 'MẶT BẰNG MÓNG', project: 'Nhà ở', number: 'KC-01' } });
    const tb = L.ents.find((e) => e.type === 'tblock'), vp = L.ents.find((e) => e.type === 'vport'); const A = LY.tbArea(tb), fr = LY.innerFrame(tb);
    near(A.w, wExp, `${paper} ${orient}: dải rộng ${wExp} mm`); near(A.h, fr.maxy - fr.miny, `${paper} ${orient}: dải cao bằng khung`);
    ok(A.cells.every((c) => c.r[0] >= -1e-9 && c.r[2] <= A.w + 1e-9 && c.r[1] >= -1e-9 && c.r[3] <= A.h + 1e-9 && c.r[3] > c.r[1]), `${paper} ${orient}: mọi ô nằm trong dải`);
    ok(!vp.cut && vp.p.x + vp.w / 2 <= A.x - 5 + 1e-9 && vp.p.x - vp.w / 2 >= fr.minx, `${paper} ${orient}: khung nhìn chữ nhật bên trái dải`);
    const g = LY.tblockGeom(tb, d); const tx = g.texts.map((t) => t.s);
    ok(['MẶT BẰNG MÓNG', 'Nhà ở', 'KC-01', 'Chủ trì', 'Ghi chú'].every((x) => tx.includes(x)), `${paper} ${orient}: có tên bản vẽ, công trình, ký hiệu, người ký`);
    ok(g.texts.every((t) => t.p.x >= A.x - 1e-9 || t.s === undefined), `${paper} ${orient}: chữ khung tên nằm trong dải`);
    ok(CAD.E.hitDist(tb, { x: A.x + A.w / 2, y: A.y + A.h / 2 }, d) === 0, `${paper} ${orient}: bấm trong dải chọn được khung tên`);
  }
  const d2 = new CAD.Doc(); CAD.DXF.load(d2, CAD.DXF.save(d, { version: 'R2018' }));
  ok(d2.layouts.length === 4 && d2.layouts.every((L) => L.ents.some((e) => e.type === 'tblock' && e.style === 'XDD')), 'DXF: giữ kiểu khung tên dọc');
  const d3 = new CAD.Doc(); d3.add({ type: 'line', p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 } }); LY.newLayout(d3, 'X', { paper: 'A3', style: 'CK' }); d3.setSpace('X');
  run(d3, 'TITLEBLOCK', ['Vertical', 'Mặt bằng']); const tb3 = d3.entities.find((e) => e.type === 'tblock');
  ok(tb3 && tb3.style === 'XDD' && tb3.f.title === 'Mặt bằng', 'TITLEBLOCK → Vertical');
  run(d3, 'VPFULL', []); const v3 = d3.entities.find((e) => e.type === 'vport');
  ok(!v3.cut && v3.p.x + v3.w / 2 <= LY.tbArea(tb3).x, 'VPFULL với khung tên dọc: khung nhìn chữ nhật, không khuyết');
}

console.log('— ĐỔI KHỔ GIẤY: khung nhìn đi theo');
{
  const LY = CAD.Layout; const d = new CAD.Doc(); d.add({ type: 'pline', pts: [{ x: 0, y: 0 }, { x: 1300, y: 0 }, { x: 1300, y: 600 }, { x: 0, y: 600 }], closed: true });
  const inside = (L) => { const v = L.ents.find((e) => e.type === 'vport'), tb = L.ents.find((e) => e.type === 'tblock'); const f = LY.innerFrame(tb);
    return v.p.x - v.w / 2 >= f.minx - 1e-9 && v.p.x + v.w / 2 <= f.maxx + 1e-9 && v.p.y - v.h / 2 >= f.miny - 1e-9 && v.p.y + v.h / 2 <= f.maxy + 1e-9; };
  for (const [sty, from, to] of [['CK', 'A1', 'A3'], ['CK', 'A3', 'A4'], ['XDD', 'A2', 'A4'], ['XD', 'A4', 'A1']]) {
    const L = LY.newLayout(d, sty + from + to, { paper: from, style: sty }); const v = L.ents.find((e) => e.type === 'vport');
    const sc = v.scale; const vis = (vv) => { const k = LY.vportCut(vv); return { x: vv.p.x, y: vv.p.y + (k ? k.h / 2 : 0) }; };
    const c0 = LY.paperToModel(v, vis(v));
    const s0 = LY.snapLayout(L); LY.setPaper(L, to, 'L'); LY.fitToSheet(L, s0);
    ok(inside(L), `${sty} ${from}→${to}: khung nhìn nằm trong khung mới`); near(v.scale, sc, `${sty} ${from}→${to}: giữ tỉ lệ`);
    const c1 = LY.paperToModel(v, vis(v)); near(c1.x, c0.x, `${sty} ${from}→${to}: giữ tâm hình X`); near(c1.y, c0.y, `${sty} ${from}→${to}: giữ tâm hình Y`);
    ok(!!LY.vportCut(v) === !LY.STYLES[sty].vert, `${sty} ${from}→${to}: khuyết góc đúng kiểu khung tên`);
  }
  // chỉ sửa nội dung, không đổi khổ → không động vào khung nhìn người dùng đã chỉnh
  const L = LY.newLayout(d, 'giữ', { paper: 'A3', style: 'CK' }); const v = L.ents.find((e) => e.type === 'vport'); v.w = 100; v.h = 80; v.p = { x: 100, y: 150 };
  const s1 = LY.snapLayout(L); LY.setPaper(L, 'A3', 'L'); LY.fitToSheet(L, s1); ok(v.w === 100 && v.h === 80 && v.p.x === 100, 'không đổi khổ: giữ nguyên khung nhìn');
  // nhiều khung nhìn: co giãn theo vùng vẽ
  const L2 = LY.newLayout(d, 'hai', { paper: 'A1', style: 'CK' }); const vA = L2.ents.find((e) => e.type === 'vport'); delete vA.cut; vA.w = 300; vA.h = 200; vA.p = { x: 200, y: 400 };
  L2.ents.push({ type: 'vport', id: d.nextId++, layer: '0', p: { x: 600, y: 400 }, w: 300, h: 200, vc: { x: 0, y: 0 }, scale: 0.1 });
  const s2 = LY.snapLayout(L2); LY.setPaper(L2, 'A3', 'L'); LY.fitToSheet(L2, s2);
  ok(L2.ents.filter((e) => e.type === 'vport').every((x) => x.p.x + x.w / 2 <= 420 && x.p.y + x.h / 2 <= 297 && x.p.x - x.w / 2 >= 0), 'nhiều khung nhìn: co vào khổ mới');
  // tỉ lệ tuỳ ý
  for (const [t, v2] of [['1:30', 1 / 30], ['1/75', 1 / 75], ['3:1', 3], ['1:33.3', 1 / 33.3], ['0.04', 0.04]]) near(LY.parseScale(t), v2, 'tỉ lệ tuỳ ý ' + t);
  ok(LY.parseScale('abc') === null && LY.parseScale('1:0') === null, 'tỉ lệ sai → từ chối');
  ok(['1:15', '1:30', '1:40', '1:150', '1:300'].every((x) => LY.SCALES.map(LY.scaleLabel).includes(x)), 'thêm tỉ lệ chuẩn xây dựng 1:15/30/40/150/300');
}

console.log('— ĐO GÓC (DIMANGULAR) với mọi loại cạnh');
{
  const deg = (dd) => { const s = G.sweep(dd.a1, dd.a2); return s * 180 / Math.PI; };
  const lastDim = (dd) => dd.entities.filter((e) => e.type === 'dim' && e.dt === 'angular').pop();
  // hình chữ nhật (đa tuyến kín): hai cạnh kề → 90°
  let d = new CAD.Doc(); const rc = d.add({ type: 'pline', closed: true, pts: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 50 }, { x: 0, y: 50 }] });
  run(d, 'DAN', [{ id: rc.id, pt: { x: 50, y: 0 } }, { id: rc.id, pt: { x: 0, y: 25 } }, { x: 10, y: 10 }]);
  let dm = lastDim(d); ok(dm && Math.abs(deg(dm) - 90) < 1e-6 && G.dist(dm.c, { x: 0, y: 0 }) < 1e-9, 'cạnh hình chữ nhật: 90° tại góc');
  // lục giác đều: góc trong 120°
  d = new CAD.Doc(); const hx = []; for (let i = 0; i < 6; i++) hx.push({ x: 50 * Math.cos(i * Math.PI / 3), y: 50 * Math.sin(i * Math.PI / 3) });
  const hg = d.add({ type: 'pline', closed: true, pts: hx });
  const m01 = G.mid(hx[0], hx[1]), m12 = G.mid(hx[1], hx[2]);
  run(d, 'DAN', [{ id: hg.id, pt: m01 }, { id: hg.id, pt: m12 }, G.lerp ? G.lerp(hx[1], { x: 0, y: 0 }, 0.3) : { x: hx[1].x * 0.7, y: hx[1].y * 0.7 }]);
  dm = lastDim(d); ok(dm && Math.abs(deg(dm) - 120) < 1e-6, 'cạnh lục giác: góc trong 120°');
  // đoạn thẳng + cạnh đa tuyến
  d = new CAD.Doc(); const ln = d.add({ type: 'line', p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 } });
  const pl = d.add({ type: 'pline', pts: [{ x: 0, y: 0 }, { x: 100, y: 100 }, { x: 200, y: 100 }] });
  run(d, 'DAN', [{ id: ln.id, pt: { x: 50, y: 0 } }, { id: pl.id, pt: { x: 50, y: 50 } }, { x: 40, y: 10 }]);
  dm = lastDim(d); ok(dm && Math.abs(deg(dm) - 45) < 1e-6, 'đoạn thẳng + cạnh đa tuyến: 45°');
  // cạnh bên trong block
  d = new CAD.Doc(); d.blocks.KHUNG = { name: 'KHUNG', base: { x: 0, y: 0 }, ents: [{ type: 'pline', layer: '0', closed: true, pts: [{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 20 }, { x: 0, y: 20 }] }] };
  const ins = d.add({ type: 'insert', name: 'KHUNG', p: { x: 100, y: 100 }, sx: 1, sy: 1, rot: Math.PI / 6 });
  const tr = (x, y) => ({ x: 100 + x * Math.cos(Math.PI / 6) - y * Math.sin(Math.PI / 6), y: 100 + x * Math.sin(Math.PI / 6) + y * Math.cos(Math.PI / 6) });
  run(d, 'DAN', [{ id: ins.id, pt: tr(20, 0) }, { id: ins.id, pt: tr(0, 10) }, tr(5, 5)]);
  dm = lastDim(d); ok(dm && Math.abs(deg(dm) - 90) < 1e-6 && G.dist(dm.c, { x: 100, y: 100 }) < 1e-6, 'cạnh trong block (xoay 30°): 90°');
  // cung 270°: đo đúng góc của cung (lớn hơn 180°)
  d = new CAD.Doc(); const ac = d.add({ type: 'arc', c: { x: 0, y: 0 }, r: 10, a1: 0, a2: 1.5 * Math.PI });
  run(d, 'DAN', [{ id: ac.id, pt: { x: -10, y: 0 } }, { x: -15, y: 0 }]);
  dm = lastDim(d); ok(dm && Math.abs(deg(dm) - 270) < 1e-6, 'cung 270°');
  // đường tròn: điểm chọn + điểm thứ hai
  d = new CAD.Doc(); const ci = d.add({ type: 'circle', c: { x: 0, y: 0 }, r: 10 });
  run(d, 'DAN', [{ id: ci.id, pt: { x: 10, y: 0 } }, { x: 0, y: 10 }, { x: 5, y: 5 }]);
  dm = lastDim(d); ok(dm && Math.abs(deg(dm) - 90) < 1e-6, 'đường tròn: 90°');
  // 3 điểm (Enter = đỉnh): góc trong và góc ngoài theo vị trí đặt
  d = new CAD.Doc(); run(d, 'DAN', ['Vertex', { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }, { x: 3, y: 3 }]);
  dm = lastDim(d); ok(dm && Math.abs(deg(dm) - 90) < 1e-6, '3 điểm: góc trong 90°');
  d = new CAD.Doc(); run(d, 'DAN', ['Vertex', { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }, { x: -3, y: -3 }]);
  dm = lastDim(d); ok(dm && Math.abs(deg(dm) - 270) < 1e-6, '3 điểm: đặt phía ngoài → 270°');
  // song song → báo lỗi
  d = new CAD.Doc(); const l1 = d.add({ type: 'line', p1: { x: 0, y: 0 }, p2: { x: 10, y: 0 } }), l2 = d.add({ type: 'line', p1: { x: 0, y: 5 }, p2: { x: 10, y: 5 } });
  const pr = run(d, 'DAN', [{ id: l1.id, pt: { x: 5, y: 0 } }, { id: l2.id, pt: { x: 5, y: 5 } }]); ok(!lastDim(d) && pr.some((x) => /song song/.test(x)), 'hai cạnh song song: báo lỗi');
  // hai đoạn thẳng như cũ vẫn đúng
  d = new CAD.Doc(); const a1 = d.add({ type: 'line', p1: { x: 0, y: 0 }, p2: { x: 10, y: 0 } }), a2 = d.add({ type: 'line', p1: { x: 0, y: 0 }, p2: { x: 10, y: 10 } });
  run(d, 'DAN', [{ id: a1.id, pt: { x: 5, y: 0 } }, { id: a2.id, pt: { x: 5, y: 5 } }, { x: 8, y: 2 }]); dm = lastDim(d); ok(dm && Math.abs(deg(dm) - 45) < 1e-6 && dm.q1 && dm.q2, 'hai đoạn thẳng: 45°, có đường gióng');
}

console.log('— SONG NGỮ (VI / EN)');
{
  const I = CAD.I18N, t = CAD.t;
  ok(I && I.lang === 'vi' && t('Trang chủ') === 'Trang chủ', 'mặc định tiếng Việt, không dịch');
  I.setLang('en');
  ok(t('Trang chủ') === 'Home' && t('Lệnh:') === 'Command:' && t('Lệnh') === 'Commands', 'dịch chính xác');
  ok(t('Chỉ định điểm đầu') === 'Specify first point' && t('  Hoàn tác  ') === '  Undo  ', 'bỏ dấu ":" và giữ khoảng trắng');
  ok(t('Đã chọn 12 đối tượng.') === '12 object(s) selected.', 'mẫu có tham số');
  ok(t('Đã nối 5 đoạn thành 1 đa tuyến, 2 đoạn không liền bị bỏ qua.') === 'Joined 5 segments into 1 polyline, 2 unconnected segments skipped.', 'mẫu lồng nhau');
  ok(t('A3 ngang — nhấp đúp: đổi tên, nhấp phải: thiết lập trang') === 'A3 landscape — double-click: rename, right-click: page setup', 'dịch cả giá trị chèn');
  ok(t('Line  Layer: 0  Màu: 1  Kiểu đường: BYLAYER\n   Từ (0, 0) đến (1, 0)  Dài = 1  Góc = 0°') === 'Line  Layer: 0  Color: 1  Linetype: BYLAYER\n   From (0, 0) to (1, 0)  Length = 1  Angle = 0°', 'dịch từng dòng');
  ok(t('Chữ người dùng gõ tự do') === 'Chữ người dùng gõ tự do' && t('12.5') === '12.5', 'chuỗi lạ giữ nguyên');
  const D = CAD.LANG_EN; const ph = (s) => (s.match(/\{\d*\}/g) || []).length;
  ok(Object.entries(D).every(([k, v]) => v && ph(k) === ph(v)), 'mọi mục có bản dịch, đủ số chỗ {}');
  const VI = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđÀÁẠẢÃÂẦẤẬẨẪĂẰẮẶẲẴÈÉẸẺẼÊỀẾỆỂỄÌÍỊỈĨÒÓỌỎÕÔỒỐỘỔỖƠỜỚỢỞỠÙÚỤỦŨƯỪỨỰỬỮỲÝỴỶỸĐ]/;
  const miss = (arr) => arr.filter((s) => VI.test(t(s)));
  const cmdMiss = miss(Object.values(CAD.Commands.COMMANDS).map((c) => c.desc));
  ok(!cmdMiss.length, 'mô tả của mọi lệnh đã dịch' + (cmdMiss.length ? ': ' + cmdMiss.join(' | ') : ''));
  const lists = [
    ...Object.values(CAD.Hatch.PATTERNS).map((p) => p.d), ...Object.values(CAD.Tol.GDT).flatMap((g) => [g.n, g.kind]), ...Object.values(CAD.Tol.MODS), ...Object.values(CAD.Tol.TOL_MODES),
    ...CAD.ISO286.COMMON_FITS.map((f) => f[1]), ...Object.values(CAD.Layout.FIELDS), ...Object.values(CAD.Layout.STYLES).map((s) => s.name),
    ...Object.values(CAD.Blocks.LIBRARY).flatMap((b) => [b.group, b.d]), ...Object.values(CAD.LAYER_TEMPLATES).map((x) => x.name), ...Object.values(CAD.LINETYPES).map((l) => l.desc),
    ...Object.values(CAD.E.TYPE_NAMES || {}),
  ].filter((s) => typeof s === 'string');
  const lm = miss(lists); ok(!lm.length, 'danh mục (mẫu hatch, GD&T, lắp ghép, khung tên, thư viện khối, kiểu đường) đã dịch' + (lm.length ? ': ' + lm.join(' | ') : ''));
  I.setLang('vi'); ok(t('Trang chủ') === 'Trang chủ', 'chuyển lại tiếng Việt');
}


console.log('— SỬA KHỐI: BEDIT / BCLOSE / REFEDIT / REFCLOSE');
{
  const B = CAD.Blocks;
  const d = new CAD.Doc(); CAD.curDoc = d;
  const c = d.add({ type: 'circle', c: { x: 0, y: 0 }, r: 5, layer: '0' }); const l = d.add({ type: 'line', p1: { x: -5, y: 0 }, p2: { x: 5, y: 0 }, layer: '0' });
  run(d, 'BLOCK', ['BU', { x: 0, y: 0 }], [c.id, l.id]);
  run(d, 'INSERT', ['BU', { x: 100, y: 0 }, 2, 90]);
  ok(d.entities.length === 2 && d.entities.every((e) => e.type === 'insert'), 'hai tham chiếu khối BU');
  run(d, 'BEDIT', ['BU']);
  ok(d.edit && d.edit.kind === 'BEDIT' && d.entities.length === 2 && d.entities.some((e) => e.type === 'circle'), 'BEDIT mở nội dung khối');
  run(d, 'C', [{ x: 0, y: 0 }, 2]);
  run(d, 'BCLOSE', ['Save']);
  ok(!d.edit && d.blocks.BU.ents.length === 3 && d.entities.length === 2, 'BCLOSE lưu: khối có 3 đối tượng, bản vẽ trở lại');
  ok(d.entities.every((e) => B.expand(e, d).length === 3), 'mọi tham chiếu cập nhật theo khối');
  const ins2 = d.entities[1]; const small = B.expand(ins2, d).find((x) => x.type === 'circle' && Math.abs(x.r - 4) < 1e-9);
  ok(small && Math.abs(small.c.x - 100) < 1e-9, 'tham chiếu tỉ lệ 2 thấy đường tròn mới R4');
  d.undo(); ok(d.edit && d.edit.kind === 'BEDIT' && d.entities.length === 3, 'hoàn tác BCLOSE: quay lại Block Editor');
  d.undo(); d.undo(); ok(!d.edit && d.blocks.BU.ents.length === 2 && d.entities.length === 2, 'hoàn tác hết: khối như cũ');
  d.redo(); ok(d.edit && d.edit.kind === 'BEDIT', 'làm lại BEDIT');
  d.undo();
  run(d, 'BEDIT', ['BU']); d.remove([d.entities[0].id]); run(d, 'BCLOSE', ['Discard']);
  ok(!d.edit && d.blocks.BU.ents.length === 2, 'BCLOSE huỷ: khối không đổi');
  run(d, 'BEDIT', ['BU']); run(d, 'INSERT', ['BU', { x: 30, y: 0 }, 1, 0]); const pr = run(d, 'BCLOSE', ['Save']);
  ok(d.edit && pr.some((m) => /chứa chính nó/.test(m)), 'BCLOSE từ chối khối chứa chính nó');
  run(d, 'BCLOSE', ['Discard']); ok(!d.edit, 'đóng sau khi huỷ');
  run(d, 'BEDIT', ['MOI']); ok(d.edit && d.blocks.MOI && d.entities.length === 0, 'BEDIT tên mới tạo khối rỗng');
  run(d, 'L', [{ x: 0, y: 0 }, { x: 10, y: 0 }, null]); run(d, 'BCLOSE', ['Save']); ok(d.blocks.MOI.ents.length === 1, 'lưu khối mới từ Block Editor');
  run(d, 'BEDIT', ['KHAC']); run(d, 'BCLOSE', ['Discard']); ok(!d.blocks.KHAC, 'khối mới bị huỷ thì không giữ lại');
  ok(run(d, 'BCLOSE', ['Save']).some((m) => /Không có phiên/.test(m)), 'BCLOSE khi không sửa: báo lỗi');

  // REFEDIT: sửa tham chiếu xoay 90°, tỉ lệ 2
  const ref = d.entities[1]; const other = d.entities[0];
  run(d, 'REFEDIT', [{ id: ref.id, pt: { x: 100, y: 0 } }]);
  ok(d.edit && d.edit.kind === 'REFEDIT' && !d.get(ref.id), 'REFEDIT mở tập làm việc, ẩn tham chiếu');
  ok(!d.isEditable(d.get(other.id)) && d.isDimmed(d.get(other.id)), 'đối tượng ngoài tập làm việc bị khoá & làm mờ');
  const wc = d.entities.find((e) => e.type === 'circle'); ok(wc && Math.abs(wc.c.x - 100) < 1e-9 && Math.abs(wc.r - 10) < 1e-9, 'tập làm việc ở toạ độ thế giới');
  ok(run(d, 'ERASE', [], [other.id]).length === 0 && d.get(other.id), 'không xoá được đối tượng bị khoá');
  run(d, 'L', [{ x: 100, y: 0 }, { x: 100, y: 20 }, null]);
  run(d, 'REFCLOSE', ['Save']);
  const nl = d.blocks.BU.ents.find((e) => e.type === 'line' && Math.abs(e.p2.x - 10) < 1e-9);
  ok(!d.edit && d.get(ref.id) && d.entities.length === 2 && nl && Math.abs(nl.p1.x) < 1e-9 && Math.abs(nl.p2.y) < 1e-9, 'REFCLOSE lưu: đoạn mới đổi về toạ độ khối (0,0)-(10,0)');
  const oexp = B.expand(other, d).filter((x) => x.type === 'line'); ok(oexp.length === 2 && oexp.some((x) => Math.abs(x.p2.x - 10) < 1e-9), 'tham chiếu khác cũng thấy đoạn mới');
  ok(d.entities[1] === d.get(ref.id), 'tham chiếu trở lại đúng vị trí trong danh sách');
  d.undo(); ok(d.edit && d.edit.kind === 'REFEDIT', 'hoàn tác REFCLOSE: quay lại REFEDIT');
  run(d, 'REFCLOSE', ['Discard']); ok(!d.edit && d.blocks.BU.ents.length === 2 && d.entities.length === 2, 'REFCLOSE huỷ: khối như trước REFEDIT');
  ok(run(d, 'PURGE', []).length && run(d, 'WBLOCK', ['Block', 'BU']).length, 'PURGE/WBLOCK chạy được');
  run(d, 'REFEDIT', [{ id: ref.id, pt: { x: 100, y: 0 } }]); ok(run(d, 'PURGE', []).some((m) => /BCLOSE/.test(m)), 'PURGE bị chặn khi đang sửa khối'); run(d, 'REFCLOSE', ['Discard']);
}

console.log('— WBLOCK');
{
  const d = new CAD.Doc(); CAD.curDoc = d; const V = CAD.Commands.vars;
  d.ensureLayer('VIEN', { color: 3 });
  d.blocks.TRONG = { name: 'TRONG', base: { x: 0, y: 0 }, ents: [{ type: 'circle', c: { x: 0, y: 0 }, r: 1, layer: '0', color: 'BYBLOCK', lt: 'BYLAYER', lw: -1 }] };
  d.blocks.NGOAI = { name: 'NGOAI', base: { x: 5, y: 5 }, ents: [{ type: 'line', p1: { x: 5, y: 5 }, p2: { x: 15, y: 5 }, layer: 'VIEN' }, { type: 'insert', name: 'TRONG', p: { x: 10, y: 10 }, sx: 1, sy: 1, rot: 0, layer: '0' }] };
  d.blocks.THUA = { name: 'THUA', base: { x: 0, y: 0 }, ents: [] };
  const a = d.add({ type: 'insert', name: 'NGOAI', p: { x: 0, y: 0 }, sx: 1, sy: 1, rot: 0 });
  const b = d.add({ type: 'line', p1: { x: 20, y: 20 }, p2: { x: 30, y: 20 } });
  run(d, 'WBLOCK', ['Block', 'NGOAI']);
  ok(V.lastWblock && V.lastWblock.name === 'NGOAI.dxf', 'WBLOCK khối: tên file theo tên khối');
  let w = new CAD.Doc(); CAD.DXF.load(w, V.lastWblock.txt); CAD.curDoc = d;
  ok(w.model.length === 2 && w.blocks.TRONG && !w.blocks.THUA && !w.blocks.NGOAI, 'file khối: nội dung khối + khối lồng, không có khối thừa');
  const wl = w.model.find((e) => e.type === 'line'); ok(wl && Math.abs(wl.p1.x) < 1e-9 && Math.abs(wl.p1.y) < 1e-9 && wl.layer === 'VIEN' && w.layer('VIEN'), 'gốc khối về 0,0, giữ layer');
  run(d, 'WBLOCK', ['Objects', b.id, { x: 20, y: 20 }].map((v) => (v === b.id ? [b.id] : v)));
  w = new CAD.Doc(); CAD.DXF.load(w, V.lastWblock.txt); CAD.curDoc = d;
  ok(w.model.length === 1 && Math.abs(w.model[0].p2.x - 10) < 1e-9 && Math.abs(w.model[0].p2.y) < 1e-9, 'WBLOCK đối tượng: dời theo điểm gốc');
  d.dxfVersion = 'R12'; run(d, 'WBLOCK', ['Entire']); ok(/AC1009/.test(V.lastWblock.txt) && V.lastWblock.n === 2, 'WBLOCK cả bản vẽ, theo phiên bản DXF hiện tại');
  ok(d.model.length === 2 && d.model[0] === a, 'bản vẽ gốc không đổi');
  let saved = null; const cad2 = { doc: d, print() {}, prec: 4, commit: (l, fn) => fn(), setHighlight() {}, ui: {}, view: {}, saveText: (n, t) => { saved = { n, t }; } };
  const g = CAD.Commands.COMMANDS.WBLOCK.fn(cad2); g.next(); g.next('Block'); g.next('TRONG');
  ok(saved && saved.n === 'TRONG.dxf' && /\nCIRCLE\r?\n/.test(saved.t), 'WBLOCK gọi hàm lưu file của ứng dụng (hộp thoại lưu / tải xuống)');
}

console.log('— THUỘC TÍNH KHỐI: ATTDEF / INSERT / ATTEDIT / DXF');
{
  const B = CAD.Blocks;
  const d = new CAD.Doc(); CAD.curDoc = d;
  const c = d.add({ type: 'circle', c: { x: 0, y: 0 }, r: 10, layer: '0' });
  run(d, '-ATTDEF', ['SO_HIEU', 'Số hiệu', 'A1', { x: -3, y: 0 }]);
  run(d, '-ATTDEF', ['ghi chu', 'Ghi chú', '', 'Invisible', 'Height', 1.5, { x: 0, y: -12 }]);
  const a1 = d.entities.find((e) => e.type === 'attdef' && e.tag === 'SO_HIEU'), a2 = d.entities.find((e) => e.type === 'attdef' && e.tag === 'GHI_CHU');
  ok(a1 && a1.prompt === 'Số hiệu' && a1.def === 'A1' && !a1.hidden, 'ATTDEF tạo định nghĩa thuộc tính');
  ok(a2 && a2.hidden && a2.h === 1.5, 'ATTDEF ẩn + chiều cao, tag viết hoa');
  ok(E.bbox(a1, d).maxx > a1.p.x && E.hitDist(a1, a1.p, d) === 0 && E.grips(a1, d).length === 1, 'ATTDEF chọn/bao/grip như chữ');
  run(d, 'BLOCK', ['THIETBI', { x: 0, y: 0 }], [c.id, a1.id, a2.id]);
  const i0 = d.entities[0]; ok(i0.type === 'insert' && i0.atts && i0.atts.SO_HIEU === 'A1' && i0.atts.GHI_CHU === '', 'BLOCK: tham chiếu nhận giá trị mặc định');
  run(d, 'INSERT', ['THIETBI', { x: 50, y: 0 }, 1, 0, 'B7', 'ghi chú 1']);
  const i1 = d.entities[1]; ok(i1.atts.SO_HIEU === 'B7' && i1.atts.GHI_CHU === 'ghi chú 1', 'INSERT hỏi giá trị thuộc tính');
  const tx = B.expand(i1, d).filter((x) => x.type === 'text'); ok(tx.length === 1 && tx[0].text === 'B7' && Math.abs(tx[0].p.x - 47) < 1e-9, 'thuộc tính hiện ở đúng vị trí, thuộc tính ẩn không vẽ');
  run(d, 'INSERT', ['THIETBI', { x: 100, y: 0 }, 1, 0, null, null]); ok(d.entities[2].atts.SO_HIEU === 'A1', 'Enter = giá trị mặc định');
  run(d, '-ATTEDIT', [{ id: i1.id, pt: { x: 50, y: 10 } }, 'C9', 'xyz']); ok(i1.atts.SO_HIEU === 'C9' && i1.atts.GHI_CHU === 'xyz', 'ATTEDIT sửa giá trị');
  d.undo(); ok(d.get(i1.id).atts.SO_HIEU === 'B7', 'hoàn tác ATTEDIT');
  const i1b = d.get(i1.id);
  ok(E.explode(i1b, d).some((x) => x.type === 'text' && x.text === 'B7'), 'EXPLODE giữ giá trị thuộc tính thành chữ');
  // BEDIT sửa vị trí thuộc tính → mọi tham chiếu cập nhật, giữ giá trị
  run(d, 'BEDIT', ['THIETBI']); const ad = d.entities.find((e) => e.type === 'attdef' && e.tag === 'SO_HIEU'); ad.p = { x: 5, y: 5 }; run(d, 'BCLOSE', ['Save']);
  const tx2 = B.expand(d.get(i1.id), d).find((x) => x.type === 'text'); ok(tx2 && tx2.text === 'B7' && Math.abs(tx2.p.x - 55) < 1e-9, 'sửa vị trí thuộc tính trong BEDIT, giữ giá trị');
  for (const ver of ['R12', 'R2018']) {
    const txt = CAD.DXF.save(d, { version: ver });
    ok(/\r\nATTDEF\r\n/.test(txt) && /\r\nATTRIB\r\n/.test(txt) && /\r\nSEQEND\r\n/.test(txt), `${ver}: ghi ATTDEF, ATTRIB, SEQEND`);
    const d2 = new CAD.Doc(); const st = CAD.DXF.load(d2, txt); CAD.curDoc = d;
    const bl = d2.blocks.THIETBI; const ds = B.attDefs(bl);
    ok(ds.length === 2 && ds.find((x) => x.tag === 'GHI_CHU').hidden && ds.find((x) => x.tag === 'SO_HIEU').prompt === 'Số hiệu' && ds.find((x) => x.tag === 'SO_HIEU').def === 'A1', `${ver}: đọc lại ATTDEF (tag, lời nhắc, mặc định, ẩn)`);
    const r1 = d2.model.find((e) => e.type === 'insert' && Math.abs(e.p.x - 50) < 1e-9);
    ok(r1 && r1.atts && r1.atts.SO_HIEU === 'B7' && r1.atts.GHI_CHU === 'ghi chú 1' && d2.model.length === 3, `${ver}: đọc lại giá trị ATTRIB của tham chiếu`);
    ok(!st.unsupported.SEQEND && !st.unsupported.ATTRIB && !d2.model.some((e) => e.type === 'text'), `${ver}: ATTRIB không thành chữ rời, không báo SEQEND`);
  }
  // DXF kiểu AutoCAD (R12): INSERT 66=1 + ATTRIB + SEQEND, ATTDEF căn giữa
  const P = (a) => a.map(([c, v]) => `${c}\n${v}`).join('\n') + '\n';
  const acad = P([[0, 'SECTION'], [2, 'BLOCKS'], [0, 'BLOCK'], [8, '0'], [2, 'TAG1'], [70, 2], [10, 0], [20, 0], [0, 'CIRCLE'], [8, '0'], [10, 0], [20, 0], [40, 5],
    [0, 'ATTDEF'], [8, '0'], [10, 0], [20, 0], [40, 2], [1, 'X'], [3, 'Nhập mã'], [2, 'MA'], [70, 0], [72, 1], [11, 0], [21, 7], [74, 2], [0, 'ENDBLK'], [0, 'ENDSEC'],
    [0, 'SECTION'], [2, 'ENTITIES'], [0, 'INSERT'], [8, 'TB'], [66, 1], [2, 'TAG1'], [10, 10], [20, 10], [0, 'ATTRIB'], [8, 'TB'], [10, 10], [20, 17], [40, 2], [1, 'P-101'], [2, 'MA'], [70, 0], [0, 'SEQEND'], [8, 'TB'],
    [0, 'LINE'], [8, '0'], [10, 0], [20, 0], [11, 1], [21, 1], [0, 'ENDSEC'], [0, 'EOF']]);
  const d3 = new CAD.Doc(); const s3 = CAD.DXF.load(d3, acad); CAD.curDoc = d3;
  const ia = d3.model.find((e) => e.type === 'insert'); const ad3 = B.attDefs(d3.blocks.TAG1)[0];
  ok(d3.model.length === 2 && ia.atts.MA === 'P-101' && ad3.ha === 1 && ad3.va === 2 && Math.abs(ad3.p.y - 7) < 1e-9 && !s3.unsupported.SEQEND, 'đọc INSERT + ATTRIB kiểu AutoCAD');
  const t3 = B.expand(ia, d3).find((x) => x.type === 'text'); ok(t3 && t3.text === 'P-101' && t3.layer === 'TB', 'thuộc tính hiển thị giá trị, layer 0 → layer tham chiếu');
  CAD.curDoc = d;
}

console.log('— KHỐI ĐỘNG (hiển thị / lật / kéo giãn)');
{
  const B = CAD.Blocks;
  const d = new CAD.Doc(); CAD.curDoc = d;
  run(d, 'BEDIT', ['CUA']);
  run(d, 'REC', [{ x: 0, y: 0 }, { x: 10, y: 5 }]); run(d, 'C', [{ x: 8, y: 2.5 }, 1]);
  const circ = d.entities.find((e) => e.type === 'circle');
  ok(run(d, 'BVSTATE', []).some((m) => /chưa có tham số/.test(m)), 'BVSTATE cần tham số hiển thị');
  run(d, 'BPARAMETER', ['Visibility']); run(d, 'BVSTATE', ['New', 'Dong']); run(d, 'BVHIDE', [], [circ.id]);
  ok(d.edit.vis === 'Dong' && d.isDimmed(d.get(circ.id)), 'BVHIDE: đối tượng mờ ở trạng thái hiện hành');
  run(d, 'BVSTATE', ['Set', 'VisibilityState0']); ok(!d.isDimmed(d.get(circ.id)), 'đổi trạng thái hiện hành');
  run(d, 'BPARAMETER', ['Flip', { x: 0, y: 0 }, { x: 0, y: 10 }]);
  run(d, 'BPARAMETER', ['Linear', { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: -1 }, { x: 11, y: 6 }]);
  run(d, 'BCLOSE', ['Save']);
  const blk = d.blocks.CUA;
  ok(B.isDyn(blk) && blk.dyn.vis.states.length === 2 && blk.dyn.flip && blk.dyn.stretch && blk.dyn.vis.states[1].hide.length === 1, 'BCLOSE lưu tham số động');
  ok(run(d, 'BPARAMETER', []).some((m) => /Block Editor/.test(m)), 'BPARAMETER chỉ dùng trong Block Editor');
  run(d, 'INSERT', ['CUA', { x: 100, y: 0 }, 1, 0]); const ins = d.entities[0];
  ok(ins.dyn && ins.dyn.vis === 'VisibilityState0' && B.expand(ins, d).length === 2, 'chèn: trạng thái mặc định, hiện đủ');
  run(d, 'DYNPROP', [{ id: ins.id, pt: { x: 100, y: 0 } }, 'Visibility', 'Dong']); ok(B.expand(ins, d).length === 1 && B.expand(ins, d)[0].type === 'pline', 'trạng thái "Dong": ẩn đường tròn');
  run(d, 'DYNPROP', [{ id: ins.id, pt: { x: 100, y: 0 } }, 'Stretch', 20]);
  const pl = B.expand(ins, d)[0]; ok(Math.abs(Math.max(...pl.pts.map((p) => p.x)) - 120) < 1e-9 && Math.abs(Math.min(...pl.pts.map((p) => p.x)) - 100) < 1e-9, 'kéo giãn: dài 10 → 20');
  run(d, 'DYNPROP', [{ id: ins.id, pt: { x: 100, y: 0 } }, 'Flip']);
  const pf = B.expand(ins, d)[0]; ok(Math.abs(Math.min(...pf.pts.map((p) => p.x)) - 80) < 1e-9 && ins.dyn.flip, 'lật qua đường trục khối');
  d.undo(); ok(!d.get(ins.id).dyn.flip, 'hoàn tác tham số động');
  d.redo(); const ins2 = d.get(ins.id);
  for (const ver of ['R12', 'R2018']) {
    const txt = CAD.DXF.save(d, { version: ver });
    const d2 = new CAD.Doc(); CAD.DXF.load(d2, txt); CAD.curDoc = d;
    const b2 = d2.blocks.CUA; const r2 = d2.model.find((e) => e.type === 'insert');
    ok(b2 && B.isDyn(b2) && b2.dyn.vis.states.length === 2 && b2.ents.length === 2 && r2 && r2.name === 'CUA' && r2.dyn.vis === 'Dong' && r2.dyn.dist === 20 && r2.dyn.flip, `${ver}: đọc lại khối động & tham số tham chiếu`);
    ok(JSON.stringify(B.expand(r2, d2).map((x) => x.pts)) === JSON.stringify(B.expand(ins2, d).map((x) => x.pts)), `${ver}: hình thể hiện giống trước khi lưu`);
    ok(!Object.keys(d2.blocks).some((k) => k.startsWith('*U')), `${ver}: bỏ khối *U thể hiện khi đọc lại bằng CADIQQ`);
    // phần mềm khác (bỏ qua XDATA): INSERT trỏ tới *U chứa đúng hình đang hiển thị
    const plain = txt.replace(/\r\n1001\r\nCADIQQ\r\n(1000\r\n[^\r\n]*\r\n)+/g, '\r\n');
    const d3 = new CAD.Doc(); CAD.DXF.load(d3, plain); CAD.curDoc = d;
    const r3 = d3.model.find((e) => e.type === 'insert'); const e3 = B.expand(r3, d3);
    ok(r3 && r3.name.startsWith('*U') && e3.length === 1 && Math.abs(Math.min(...e3[0].pts.map((p) => p.x)) - 80) < 1e-9, `${ver}: AutoCAD/phần mềm khác thấy hình thể hiện (*U)`);
    ok(d3.blocks.CUA && d3.blocks.CUA.ents.length === 2, `${ver}: điểm ẩn mang định nghĩa không hiện ở phần mềm khác`);
  }
  // Khối động của AutoCAD: *U là hình thể hiện, BLOCKVISIBILITYPARAMETER chứa các trạng thái
  const P = (a) => a.map(([c, v]) => `${c}\n${v}`).join('\n') + '\n';
  const acad = P([[0, 'SECTION'], [2, 'HEADER'], [9, '$ACADVER'], [1, 'AC1032'], [0, 'ENDSEC'],
    [0, 'SECTION'], [2, 'TABLES'], [0, 'TABLE'], [2, 'BLOCK_RECORD'], [0, 'BLOCK_RECORD'], [5, 'A1'], [100, 'AcDbSymbolTableRecord'], [2, 'DOOR'],
    [0, 'BLOCK_RECORD'], [5, 'B1'], [2, '*U5'], [1001, 'AcDbBlockRepBTag'], [1070, 1], [1005, 'A1'], [0, 'ENDTAB'], [0, 'ENDSEC'],
    [0, 'SECTION'], [2, 'BLOCKS'], [0, 'BLOCK'], [5, 'A2'], [8, '0'], [2, 'DOOR'], [70, 0], [10, 0], [20, 0],
    [0, 'LINE'], [5, 'L1'], [8, '0'], [10, 0], [20, 0], [11, 9], [21, 0], [0, 'ARC'], [5, 'C1'], [8, '0'], [10, 0], [20, 0], [40, 9], [50, 0], [51, 90], [0, 'ENDBLK'],
    [0, 'BLOCK'], [8, '0'], [2, '*U5'], [70, 1], [10, 0], [20, 0], [0, 'LINE'], [8, '0'], [10, 0], [20, 0], [11, 9], [21, 0], [0, 'ENDBLK'], [0, 'ENDSEC'],
    [0, 'SECTION'], [2, 'ENTITIES'], [0, 'INSERT'], [8, '0'], [2, '*U5'], [10, 50], [20, 50], [0, 'ENDSEC'],
    [0, 'SECTION'], [2, 'OBJECTS'], [0, 'BLOCKVISIBILITYPARAMETER'], [5, 'V1'], [100, 'AcDbBlockVisibilityParameter'], [281, 1], [301, 'Visibility1'], [302, ''], [91, 0],
    [93, 2], [331, 'L1'], [331, 'C1'], [92, 2], [303, 'Open'], [94, 2], [331, 'L1'], [331, 'C1'], [95, 0], [303, 'Closed'], [94, 1], [331, 'L1'], [95, 0], [0, 'ENDSEC'], [0, 'EOF']]);
  const d4 = new CAD.Doc(); CAD.DXF.load(d4, acad); CAD.curDoc = d4;
  const r4 = d4.model[0];
  ok(r4 && r4.name === '*U5' && B.expand(r4, d4).length === 1 && d4.blocks['*U5'].dynOf === 'DOOR', 'AutoCAD: hiển thị hình thể hiện *U của khối động, biết tên khối gốc');
  const dd = d4.blocks.DOOR; ok(dd && dd.dyn && dd.dyn.vis.states.map((s) => s.name).join() === 'Open,Closed' && dd.dyn.vis.states[1].hide.length === 1, 'AutoCAD: đọc trạng thái hiển thị (BLOCKVISIBILITYPARAMETER)');
  const i5 = { type: 'insert', name: 'DOOR', p: { x: 0, y: 0 }, sx: 1, sy: 1, rot: 0, layer: '0', dyn: { vis: 'Closed' } };
  ok(B.expand(i5, d4).length === 1 && B.expand(Object.assign({}, i5, { dyn: { vis: 'Open' } }), d4).length === 2, 'AutoCAD: chèn khối động gốc theo trạng thái');
  CAD.curDoc = d;
}


console.log('— KHỐI: lời nhắc & thông báo mới đều có bản dịch');
{
  const VI = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđĐ]/;
  const seen = new Set();
  const runRec = (doc, name, inputs, pre) => {
    const cad = { doc, print: (m) => seen.add(m), prec: 4, commit: (l, fn) => { doc.checkpoint(l); const r = fn(); return r; }, setHighlight() {}, ui: {}, view: {} };
    const gen = CAD.Commands.COMMANDS[CAD.Commands.ALIASES[name]].fn(cad); let r = gen.next(); let i = 0, used = false;
    while (!r.done) { const q = r.value; seen.add(q.prompt); let v; if (q.type === 'select' && pre && !used) { v = pre; used = true; } else { v = inputs[i++]; if (v === undefined) v = null; if (q.type === 'entity' && v && v.id) v = { e: doc.get(v.id), pt: v.pt }; } r = gen.next(v); }
  };
  const d = new CAD.Doc(); CAD.curDoc = d;
  runRec(d, 'BCLOSE', []); runRec(d, 'BPARAMETER', []); runRec(d, 'DYNPROP', [null]);
  runRec(d, 'BEDIT', ['?', 'XB']); runRec(d, 'BEDIT', ['XB']);
  runRec(d, 'L', [{ x: 0, y: 0 }, { x: 10, y: 0 }, null]); const ln = d.entities[0];
  runRec(d, '-ATTDEF', ['TG', 'PR', 'D', 'Invisible', 'Invisible', 'Constant', 'Constant', 'Height', 2, { x: 0, y: 3 }]);
  runRec(d, 'BVSTATE', []); runRec(d, 'BVHIDE', []);
  runRec(d, 'BPARAMETER', ['Visibility']); runRec(d, 'BPARAMETER', ['Visibility']);
  runRec(d, 'BVSTATE', ['New', 'S2']); runRec(d, 'BVSTATE', ['New', 'S2']); runRec(d, 'BVSTATE', ['Set', 'ZZ']); runRec(d, 'BVSTATE', ['Rename', 'S3']);
  runRec(d, 'BVHIDE', [], [ln.id]); runRec(d, 'BVSHOW', [], [ln.id]);
  runRec(d, 'BPARAMETER', ['Flip', { x: 0, y: 0 }, { x: 0, y: 1 }]); runRec(d, 'BPARAMETER', ['Linear', { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: -1 }, { x: 11, y: 1 }]);
  runRec(d, 'BPARAMETER', ['Remove', 'Linear']); runRec(d, 'BVSTATE', ['Delete']);
  runRec(d, 'WBLOCK', []); runRec(d, 'PURGE', []); runRec(d, 'BCLOSE', ['Save']);
  runRec(d, 'INSERT', ['XB', { x: 0, y: 0 }, 1, 0, 'V']); const ins = d.entities[0];
  runRec(d, 'DYNPROP', [{ id: ins.id, pt: { x: 0, y: 0 } }, 'Visibility', 'QQ']); runRec(d, 'DYNPROP', [{ id: ins.id, pt: { x: 0, y: 0 } }, 'Flip']);
  runRec(d, '-ATTEDIT', [{ id: ins.id, pt: { x: 0, y: 0 } }, 'W']);
  runRec(d, 'REFEDIT', [{ id: ins.id, pt: { x: 0, y: 0 } }]); runRec(d, 'REFEDIT', []); runRec(d, 'REFCLOSE', ['Save']);
  runRec(d, 'WBLOCK', ['Block', '?', 'NOPE', 'XB']); runRec(d, 'WBLOCK', ['Objects', { x: 0, y: 0 }], [ins.id]);
  CAD.I18N.setLang('en');
  const miss = [...seen].filter((m) => typeof m === 'string' && VI.test(CAD.t(m)));
  CAD.I18N.setLang('vi');
  ok(seen.size > 40 && !miss.length, `mọi lời nhắc/thông báo của BEDIT/REFEDIT/WBLOCK/ATTDEF/khối động đã dịch (${seen.size})` + (miss.length ? ': ' + miss.join(' | ') : ''));
}

console.log('— HIỆU NĂNG (bộ đệm layer, khối)');
{
  const d = new CAD.Doc(); d.ensureLayer('Tuong', { color: 1 });
  ok(d.layer('TUONG') && d.layer('tuong').name === 'Tuong', 'tra layer không phân biệt hoa thường');
  d.layer('Tuong').name = 'Wall'; ok(!d.layer('Tuong') && d.layer('WALL') && d.layer('wall').color === 1, 'tra layer đúng sau khi đổi tên');
  d.layers = d.layers.filter((l) => l.name !== 'Wall'); ok(!d.layer('Wall'), 'tra layer đúng sau khi xoá');
  // khối lồng nhau: khung bao, chọn, bung
  d.blocks.IN = { name: 'IN', base: { x: 0, y: 0 }, ents: [{ type: 'line', p1: { x: 0, y: 0 }, p2: { x: 10, y: 0 }, layer: '0', color: 'BYBLOCK', lt: 'BYLAYER', lw: -1 }] };
  d.blocks.OUT = { name: 'OUT', base: { x: 0, y: 0 }, ents: [] };
  for (let i = 0; i < 100; i++) d.blocks.OUT.ents.push({ type: 'insert', name: 'IN', p: { x: 0, y: i * 5 }, sx: 1, sy: 1, rot: 0, layer: '0', color: 'BYBLOCK', lt: 'BYLAYER', lw: -1 });
  const ins = d.add({ type: 'insert', name: 'OUT', p: { x: 100, y: 0 }, sx: 2, sy: 2, rot: 0, layer: '0', color: 3 });
  const ch = CAD.Blocks.expand(ins, d);
  ok(ch.length === 100 && ch.every((x) => x.type === 'line' && x.color === 3), 'bung khối lồng nhau, màu BYBLOCK theo khối ngoài');
  const bb = CAD.E.bbox(ins, d); near(bb.minx, 100, 'khung bao khối lồng nhau minx'); near(bb.maxx, 120, 'maxx'); near(bb.maxy, 990, 'maxy');
  ok(CAD.E.bbox(ins, d) === bb, 'khung bao khối được lưu sẵn');
  near(CAD.E.hitDist(ins, { x: 110, y: 501 }, d), 1, 'khoảng cách tới khối (bỏ qua nét con ở xa)');
  ok(CAD.E.crossRect(ins, { minx: 105, maxx: 106, miny: 499, maxy: 501 }, d) && !CAD.E.crossRect(ins, { minx: 105, maxx: 106, miny: 501, maxy: 503 }, d), 'chọn cắt qua khối');
  const ex = CAD.E.explode(ins, d); ex[0].p.x = -999; ok(CAD.Blocks.expand(ins, d, false)[0].p.x !== -999 && CAD.Blocks.expand(ins, d)[0].p1.x !== -999, 'phá khối không làm hỏng bộ đệm');
  ins.p = { x: 0, y: 0 }; near(CAD.E.bbox(ins, d).minx, 0, 'khung bao cập nhật khi dời khối');
  // bắt điểm xuyên khung nhìn khi đang ở giấy
  const d2 = new CAD.Doc(); d2.add({ type: 'line', p1: { x: -40, y: 10 }, p2: { x: 40, y: 10 }, layer: '0' });
  d2.layouts.push({ name: 'P1', w: 420, h: 297, ents: [{ type: 'vport', id: 9001, p: { x: 100, y: 100 }, w: 100, h: 80, vc: { x: 0, y: 0 }, scale: 0.5, layer: '0' }] });
  d2.setSpace('P1');
  const pv = { scale: 1, toWorld: (sx, sy) => ({ x: sx, y: -sy }), bb: (e) => CAD.E.bbox(e, d2) };
  const sn = CAD.Snap.findAll(pv, d2, { x: 101, y: -105.3 }, new Set(['end', 'mid']));
  ok(sn && sn.type === 'mid' && Math.abs(sn.pt.x - 100) < 1e-9 && Math.abs(sn.pt.y - 105) < 1e-9, 'bắt điểm qua khung nhìn trên giấy: ' + JSON.stringify(sn));
  ok(!CAD.Snap.findAll(pv, d2, { x: 300, y: -105 }, new Set(['end', 'mid'])), 'không bắt ngoài khung nhìn');
}

{
  // Lưu bản vẽ có block rất lớn (như bơm trong Chiller.dwg): không được tràn ngăn xếp
  const d = new CAD.Doc(); const ents = [];
  for (let i = 0; i < 150000; i++) ents.push({ type: 'line', layer: '0', p1: { x: i % 500, y: Math.floor(i / 500) }, p2: { x: i % 500 + 0.5, y: Math.floor(i / 500) } });
  d.blocks.BOM = { name: 'BOM', base: { x: 0, y: 0 }, ents };
  d.add({ type: 'insert', layer: '0', name: 'BOM', p: { x: 0, y: 0 }, sx: 1, sy: 1, rot: 0 });
  for (const v of ['R2018', 'R12']) {
    let txt = null, err = '';
    try { txt = CAD.DXF.save(d, { version: v }); } catch (e) { err = e.message; }
    ok(txt, `lưu DXF ${v} có block 150.000 đối tượng` + (err ? ': ' + err : ''));
    if (txt) { const d2 = new CAD.Doc(); CAD.DXF.load(d2, txt); ok(d2.blocks.BOM && d2.blocks.BOM.ents.length === 150000, `đọc lại block lớn (${v})`); }
  }
  d.blocks.THUVIEN = { name: 'THUVIEN', base: { x: 0, y: 0 }, ents: [{ type: 'insert', layer: '0', name: '*U7', p: { x: 0, y: 0 }, sx: 1, sy: 1, rot: 0 }] };
  d.blocks['*U7'] = { name: '*U7', base: { x: 0, y: 0 }, ents: [{ type: 'circle', layer: '0', c: { x: 0, y: 0 }, r: 1 }] };
  d.blocks['*U9'] = { name: '*U9', base: { x: 0, y: 0 }, ents: [{ type: 'circle', layer: '0', c: { x: 0, y: 0 }, r: 2 }] };
  for (const v of ['R2018', 'R12']) { const d3 = new CAD.Doc(); CAD.DXF.load(d3, CAD.DXF.save(d, { version: v })); ok(d3.blocks.THUVIEN && d3.blocks.THUVIEN.ents.length === 1 && d3.blocks['*U7'] && !d3.blocks['*U9'], `giữ block có tên chưa chèn, bỏ block vô danh thừa (${v})`); }
  let n = 0; try { n = CAD.Blocks.expand(d.entities[0], d).length; } catch (e) { /* */ } ok(n === 150000, 'mở rộng block lớn');
}

console.log('— MẶT CẮT LIÊN KẾT, GRADIENT, MẪU .PAT');
{
  const HT = CAD.Hatch; const V = CAD.Commands.vars;
  const rect = (x, y, w, h) => ({ type: 'pline', closed: true, pts: [{ x, y, b: 0 }, { x: x + w, y, b: 0 }, { x: x + w, y: y + h, b: 0 }, { x, y: y + h, b: 0 }] });
  const mk = () => { const d = new CAD.Doc(); const R = d.add(rect(0, 0, 100, 60)); const C = d.add({ type: 'circle', c: { x: 70, y: 30 }, r: 10 }); return { d, R, C }; };
  const hatchOf = (d) => d.entities.find((e) => e.type === 'hatch');
  const A0 = 6000 - Math.PI * 100;
  // 1. Tạo mặt cắt liên kết (chọn điểm, có đảo)
  let { d, R, C } = mk();
  run(d, 'H', [{ x: 20, y: 30 }, null]); let h = hatchOf(d);
  ok(h && h.assoc && h.assoc.src.includes(R.id) && h.assoc.src.includes(C.id) && h.assoc.seeds.length === 1, 'HATCH: mặt cắt liên kết, biên = hình chữ nhật + đảo tròn');
  near(E.area(h), A0, 'HATCH liên kết: diện tích', 1e-6);
  // 2. Sửa đỉnh hình chữ nhật → mặt cắt cập nhật
  d.checkpoint('GRIP'); R.pts[1].x = 140; R.pts[2].x = 140; HT.updateAssoc(d);
  near(E.area(h), 8400 - Math.PI * 100, 'Kéo cạnh phải 100→140: diện tích mặt cắt cập nhật', 1e-6); ok(!!h.assoc, 'vẫn liên kết sau khi sửa biên');
  d.undo(); h = hatchOf(d); near(E.area(h), A0, 'UNDO: mặt cắt trở lại', 1e-6); ok(!!h.assoc, 'UNDO: vẫn liên kết');
  R = d.entities.find((e) => e.type === 'pline'); C = d.entities.find((e) => e.type === 'circle');
  // 3. Dời đảo tròn bên trong
  run(d, 'M', [{ x: 70, y: 30 }, { x: 30, y: 30 }], [C.id]); h = hatchOf(d);
  ok(h.assoc && h.loops.length === 2 && HT.polys(h)[1].every((p) => Math.abs(G.dist(p, { x: 30, y: 30 }) - 10) < 1e-6), 'Dời đảo tròn: lỗ mặt cắt đi theo');
  // 4. Dời cả biên + mặt cắt
  run(d, 'M', [{ x: 0, y: 0 }, { x: 500, y: 200 }], [R.id, C.id, h.id]); h = hatchOf(d);
  ok(h.assoc && G.eq(HT.bboxOf(h), { minx: 500, miny: 200 }, 1e-6) || (h.assoc && Math.abs(HT.bboxOf(h).minx - 500) < 1e-6 && Math.abs(HT.bboxOf(h).miny - 200) < 1e-6), 'Dời biên + mặt cắt: vẫn liên kết, đúng vị trí');
  near(E.area(h), A0, 'Dời biên + mặt cắt: diện tích giữ nguyên', 1e-6);
  // 5. Chỉ dời biên (điểm chọn cũ nằm ngoài) → ánh xạ theo khung bao
  run(d, 'M', [{ x: 0, y: 0 }, { x: -1000, y: 0 }], [R.id, C.id]); h = hatchOf(d);
  ok(h.assoc && Math.abs(HT.bboxOf(h).minx + 500) < 1e-6, 'Chỉ dời biên: mặt cắt đi theo biên'); near(E.area(h), A0, 'Chỉ dời biên: diện tích', 1e-6);
  // 6. SCALE biên → mặt cắt theo
  run(d, 'SC', [{ x: -500, y: 200 }, 2], [R.id, C.id]); h = hatchOf(d); near(E.area(h), 4 * A0, 'SCALE biên ×2: diện tích ×4', 1e-6);
  // 7. COPY biên + mặt cắt: bản gốc vẫn liên kết, bản sao bỏ liên kết
  const n0 = d.entities.length; run(d, 'CO', [{ x: 0, y: 0 }, { x: 0, y: 1000 }, null], [R.id, C.id, h.id]);
  const hs = d.entities.filter((e) => e.type === 'hatch'); ok(d.entities.length === n0 + 3 && hs.length === 2 && !!hs[0].assoc && !hs[1].assoc, 'COPY: mặt cắt gốc giữ liên kết, bản sao không');
  // 8. Dời riêng mặt cắt → bỏ liên kết
  run(d, 'M', [{ x: 0, y: 0 }, { x: 5, y: 0 }], [hs[0].id]); ok(!hs[0].assoc, 'Dời riêng mặt cắt: bỏ liên kết');
  // 9. Xoá biên → bỏ liên kết, vẫn giữ mặt cắt
  ({ d, R, C } = mk()); run(d, 'H', [{ x: 20, y: 30 }, null]); run(d, 'E', [], [C.id]); h = hatchOf(d);
  ok(h && !h.assoc && h.loops.length === 2, 'Xoá đảo: mặt cắt còn nguyên, bỏ liên kết');
  // 10. Chọn đối tượng (Select) + tuỳ chọn tắt liên kết
  ({ d, R, C } = mk()); run(d, 'H', ['Select', [C.id], null]); h = hatchOf(d);
  ok(h.assoc && h.assoc.sel[0] === C.id, 'HATCH Select: liên kết theo đối tượng chọn');
  run(d, 'SC', [{ x: 70, y: 30 }, 0.5], [C.id]); near(E.area(h), Math.PI * 25, 'SCALE đường tròn ×0.5: mặt cắt theo', 1e-6);
  ({ d, R, C } = mk()); run(d, 'H', ['Associative', { x: 20, y: 30 }, null]); ok(!hatchOf(d).assoc, 'Tắt Associative: mặt cắt không liên kết'); V.hatchAssoc = true;
  // 11. DXF R2018: giữ liên kết qua handle
  ({ d, R, C } = mk()); run(d, 'H', [{ x: 20, y: 30 }, null]);
  { const t = CAD.DXF.save(d, { version: 'R2018' }); ok(/"t":"hx"/.test(t.replace(/\r?\n\s*1000\r?\n/g, '')), 'R2018: ghi XDATA liên kết');
    const d2 = new CAD.Doc(); CAD.DXF.load(d2, t); const h2 = hatchOf(d2); const R2 = d2.entities.find((e) => e.type === 'pline'), C2 = d2.entities.find((e) => e.type === 'circle');
    ok(h2 && h2.assoc && h2.assoc.src.includes(R2.id) && h2.assoc.src.includes(C2.id), 'R2018 đọc lại: liên kết trỏ đúng đối tượng biên');
    run(d2, 'M', [{ x: 70, y: 30 }, { x: 30, y: 30 }], [C2.id]); ok(HT.polys(hatchOf(d2))[1].every((p) => Math.abs(G.dist(p, { x: 30, y: 30 }) - 10) < 1e-6), 'R2018 đọc lại: sửa biên → mặt cắt cập nhật'); }
  // 12. GRADIENT
  ({ d, R, C } = mk());
  run(d, 'GD', ['Type', 'SPHERICAL', 'Color', '#ff0000', '5', 'Angle', 30, { x: 20, y: 30 }, null]); h = hatchOf(d);
  ok(h && h.grad && h.grad.name === 'SPHERICAL' && h.grad.c1 === '#ff0000' && h.grad.c2 === CAD.ACI[5] && Math.abs(h.ang - G.rad(30)) < 1e-9 && h.pat === 'SOLID' && h.assoc, 'GRADIENT: kiểu, 2 màu, góc, liên kết');
  near(E.area(h), A0, 'GRADIENT: diện tích', 1e-6);
  const gsp = HT.gradSpec(h); ok(gsp.kind === 'rad' && gsp.stops.length === 2 && gsp.stops[0][1] === CAD.ACI[5], 'GRADIENT cầu: tâm sáng màu 2');
  h.grad.name = 'LINEAR'; h.ang = 0; const gl = HT.gradSpec(h); ok(gl.kind === 'lin' && Math.abs(gl.p0.x) < 1e-9 && Math.abs(gl.p1.x - 100) < 1e-9, 'GRADIENT tuyến tính 0°: từ trái sang phải');
  h.grad.name = 'INVCYLINDER'; ok(HT.gradSpec(h).stops[0][1] === h.grad.c2 && HT.gradSpec(h).stops[1][1] === h.grad.c1, 'GRADIENT trụ ngược: đảo màu');
  h.grad.name = 'HEMISPHERICAL'; h.ang = G.rad(30);
  for (const ver of ['R2018', 'R12']) {
    const t = CAD.DXF.save(d, { version: ver }); const d2 = new CAD.Doc(); CAD.DXF.load(d2, t); const h2 = hatchOf(d2);
    ok(h2 && h2.grad && h2.grad.name === 'HEMISPHERICAL' && h2.grad.c1 === '#ff0000' && h2.grad.c2 === CAD.ACI[5] && Math.abs(h2.ang - G.rad(30)) < 1e-9, ver + ': giữ gradient');
    near(E.area(h2), A0, ver + ': diện tích gradient', 1e-6);
  }
  { const t = CAD.DXF.save(d, { version: 'R2018' }); ok(/\n\s*450\r?\n1\r?\n/.test(t) && /\n\s*470\r?\nHEMISPHERICAL\r?\n/.test(t), 'R2018: mã gradient chuẩn (450/470) cho AutoCAD'); }
  // 13. Mẫu .pat
  const pat = `;; Thử
*TILE45, Gạch lát 45°
45, 0,0, 0,5
135, 0,0, 0,5, 3,-2
*EMPTY, rỗng
*ANSI31, ghi đè (bỏ qua)
45, 0,0, 0,1
;%TYPE=MODEL
*DASHY,Nét đứt
0, 0,0, 0,4, 6,-2,0,-2
`;
  const pm = HT.parsePat(pat); ok(Object.keys(pm).join() === 'TILE45,ANSI31,DASHY' && pm.TILE45.d === 'Gạch lát 45°' && pm.TILE45.f[1].join() === '135,0,0,0,5,3,-2' && pm.DASHY.f[0].length === 9, 'parsePat: đọc tên, mô tả, dòng mẫu, bỏ chú thích & mẫu rỗng');
  const added = HT.addPatterns(pm, 'thu.pat', false); ok(added.join() === 'TILE45,DASHY' && HT.PATTERNS.ANSI31.d !== 'ghi đè (bỏ qua)', 'addPatterns: không ghi đè mẫu gốc');
  ({ d, R, C } = mk()); run(d, 'H', ['Pattern', 'tile45', 'Scale', 2, 'Angle', 15, { x: 20, y: 30 }, null]); h = hatchOf(d);
  ok(h.pat === 'TILE45' && h.pdef && h.pdef.length === 2, 'HATCH mẫu .pat: mặt cắt mang định nghĩa mẫu');
  const nseg = HT.segments(h).length; ok(nseg > 50, 'Mẫu .pat sinh đường (' + nseg + ')');
  const t18 = CAD.DXF.save(d, { version: 'R2018' }), t12 = CAD.DXF.save(d, { version: 'R12' });
  ok(HT.clearUserPatterns() === 2 && !HT.PATTERNS.TILE45, 'Xoá mẫu đã nạp');
  near(HT.segments(h).length, nseg, 'Mẫu đã xoá khỏi thư viện: mặt cắt vẫn vẽ theo định nghĩa kèm theo', 0);
  for (const [ver, t] of [['R2018', t18], ['R12', t12]]) { const d2 = new CAD.Doc(); CAD.DXF.load(d2, t); const h2 = hatchOf(d2); ok(h2 && h2.pat === 'TILE45' && h2.pdef && HT.segments(h2).length === nseg, ver + ': giữ mẫu .pat (' + (h2 && HT.segments(h2).length) + ')'); }
  // HATCH do AutoCAD ghi (không có XDATA CADIQQ): dựng lại mẫu từ 78 đường
  { const L = t18.split(/\r?\n/); const out = []; let type = null, skip = false;
    for (let k = 0; k + 1 < L.length; k += 2) { const c = +L[k], v = L[k + 1]; if (c === 0) { type = v.trim(); skip = false; } if (type === 'HATCH' && c === 1001) skip = v.trim() === 'CADIQQ'; else if (c >= 1000 && skip) continue; if (skip && c === 1001) continue; if (!(type === 'HATCH' && skip)) out.push(L[k], v); }
    const d2 = new CAD.Doc(); CAD.DXF.load(d2, out.join('\r\n')); const h2 = hatchOf(d2);
    ok(h2 && !h2.assoc && h2.pdef && h2.pdef.length === 2, 'HATCH không XDATA: dựng lại định nghĩa mẫu từ DXF');
    ok(h2 && h2.pdef.every((f, i) => f.length === h.pdef[i].length && f.every((v, j) => Math.abs(v - h.pdef[i][j]) < 1e-6)), 'HATCH không XDATA: định nghĩa mẫu khớp file .pat: ' + JSON.stringify(h2 && h2.pdef));
  }
}

console.log('— ELIP & SPLINE GỐC');
{
  const CV = CAD.Curves; const M = CAD.M;
  const only = (d, t) => d.entities.filter((e) => e.type === t);
  // 1. ELLIPSE: hai đầu trục / tâm / cung
  let d = new CAD.Doc(); run(d, 'EL', [{ x: 0, y: 0 }, { x: 40, y: 0 }, 10]);
  let el = only(d, 'ellipse')[0]; ok(el && G.eq(el.c, { x: 20, y: 0 }) && Math.abs(G.len(el.maj) - 20) < 1e-12 && Math.abs(el.ratio - 0.5) < 1e-12 && CV.eFull(el), 'ELLIPSE 2 đầu trục: thực thể elip gốc');
  near(E.area(el), Math.PI * 200, 'ELLIPSE diện tích πab', 1e-9);
  run(d, 'EL', ['Center', { x: 100, y: 0 }, { x: 100, y: 30 }, 50]); el = only(d, 'ellipse')[1];
  ok(Math.abs(G.len(el.maj) - 50) < 1e-9 && Math.abs(el.ratio - 0.6) < 1e-12 && Math.abs(Math.abs(el.maj.x) - 50) < 1e-9, 'ELLIPSE Center: trục thứ hai dài hơn → đổi trục lớn');
  run(d, 'EL', ['Arc', { x: 20, y: 100 }, { x: -20, y: 100 }, 10, { x: 20, y: 100 }, { x: -20, y: 100 }]); el = only(d, 'ellipse')[2];
  ok(el && !CV.eFull(el) && Math.abs(el.t1) < 1e-9 && Math.abs(el.t2 - Math.PI) < 1e-9, 'ELLIPSE Arc: nửa trên (0 → π)');
  ok(G.eq(CV.ePt(el, Math.PI / 2), { x: 0, y: 110 }, 1e-9), 'cung elip: đỉnh trên (0,110)');
  const sp0 = E.snapPts(only(d, 'ellipse')[0], d); ok(sp0.cen.length === 1 && sp0.qua.length === 4 && sp0.qua.some((q) => G.eq(q, { x: 20, y: 10 }, 1e-9)), 'Bắt điểm elip: tâm + 4 góc phần tư');
  const sa = E.snapPts(el, d); ok(sa.end.length === 2 && sa.qua.length === 3, 'Bắt điểm cung elip: 2 đầu, 3 góc phần tư');
  // 2. Biến đổi chính xác (xoay, tỉ lệ, đối xứng) & khối co giãn không đều
  d = new CAD.Doc(); const e0 = d.add({ type: 'ellipse', c: { x: 10, y: 5 }, maj: { x: 30, y: 10 }, ratio: 0.4, t1: 0.5, t2: 4 });
  const ref = [0.5, 2, 4].map((t) => CV.ePt(e0, t));
  run(d, 'RO', [{ x: 0, y: 0 }, 30], [e0.id]); run(d, 'SC', [{ x: 0, y: 0 }, 1.5], [e0.id]); run(d, 'MI', [{ x: 0, y: 0 }, { x: 1, y: 2 }, 'Yes'], [e0.id]);
  const m = M.mul(M.mirror({ x: 0, y: 0 }, { x: 1, y: 2 }), M.mul(M.scale({ x: 0, y: 0 }, 1.5), M.rotate({ x: 0, y: 0 }, G.rad(30))));
  const e1 = only(d, 'ellipse')[0]; ok(ref.every((q) => E.hitDist(e1, M.apply(m, q)) < 1e-9), 'Xoay + tỉ lệ + đối xứng: elip đúng tuyệt đối');
  ok(G.eq(CV.ePt(e1, e1.t1), M.apply(m, ref[2]), 1e-9) && G.eq(CV.ePt(e1, e1.t2), M.apply(m, ref[0]), 1e-9), 'Đối xứng: hai đầu cung đổi chỗ đúng');
  { const d2 = new CAD.Doc(); d2.blocks.EL = { name: 'EL', base: { x: 0, y: 0 }, ents: [{ type: 'ellipse', c: { x: 0, y: 0 }, maj: { x: 10, y: 0 }, ratio: 1, t1: 0, t2: G.TAU, layer: '0' }] };
    const ins = d2.add({ type: 'insert', name: 'EL', p: { x: 0, y: 0 }, sx: 3, sy: 1, rot: G.rad(45) }); const x = CAD.Blocks.expand(ins, d2)[0];
    const q = M.apply(M.mul(M.rotate({ x: 0, y: 0 }, G.rad(45)), [3, 0, 0, 1, 0, 0]), { x: 0, y: 10 });
    ok(x.type === 'ellipse' && Math.abs(G.len(x.maj) - 30) < 1e-9 && Math.abs(x.ratio - 1 / 3) < 1e-9 && E.hitDist(x, q) < 1e-9, 'Khối co giãn không đều: đường tròn → elip đúng'); }
  // 3. SPLINE qua điểm / theo đỉnh điều khiển / kín
  d = new CAD.Doc(); const P = [{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 20, y: 0 }, { x: 30, y: 10 }, { x: 40, y: 0 }];
  run(d, 'SPL', [...P, null]); let sp = only(d, 'spline')[0];
  ok(sp && sp.deg === 3 && sp.fit.length === 5 && P.every((q) => E.hitDist(sp, q) < 1e-6), 'SPLINE Fit: đi qua mọi điểm');
  const [u0, u1] = CV.sDom(sp); ok(G.eq(CV.sPt(sp, u0), P[0], 1e-9) && G.eq(CV.sPt(sp, u1), P[4], 1e-9), 'SPLINE: đúng hai đầu');
  run(d, 'SPL', ['Method', 'CV', ...P, null]); const cv = only(d, 'spline')[1]; CAD.Commands.vars.splMethod = 'Fit';
  ok(cv && !cv.fit && cv.ctrl.length === 5 && G.eq(CV.sPt(cv, CV.sDom(cv)[0]), P[0], 1e-12), 'SPLINE CV: đỉnh điều khiển, kẹp đầu');
  run(d, 'SPL', [{ x: 0, y: 50 }, { x: 20, y: 50 }, { x: 20, y: 70 }, { x: 0, y: 70 }, 'Close']); const cl = only(d, 'spline')[2];
  ok(cl && cl.periodic && CV.sClosedGeom(cl) && [{ x: 20, y: 50 }, { x: 0, y: 70 }].every((q) => E.hitDist(cl, q) < 1e-6), 'SPLINE Close: spline kín tuần hoàn');
  ok(E.area(cl) > 400 && E.area(cl) < 700, 'Spline kín có diện tích: ' + E.area(cl).toFixed(2));
  // grip điểm đi qua → dựng lại vẫn đi qua điểm mới
  d.checkpoint('G'); E.moveGrip(sp, 2, { x: 20, y: -10 }); ok(E.hitDist(sp, { x: 20, y: -10 }) < 1e-6 && E.hitDist(sp, P[1]) < 1e-6, 'Grip điểm đi qua: spline dựng lại qua điểm mới');
  // 4. TRIM / BREAK / OFFSET / STRETCH
  d = new CAD.Doc(); const eT = d.add({ type: 'ellipse', c: { x: 0, y: 0 }, maj: { x: 40, y: 0 }, ratio: 0.5, t1: 0, t2: G.TAU }); d.add({ type: 'line', p1: { x: -60, y: 0 }, p2: { x: 60, y: 0 } });
  run(d, 'TR', [{ id: eT.id, pt: { x: 0, y: 20 } }, null]); let tr = only(d, 'ellipse');
  ok(tr.length === 1 && !CV.eFull(tr[0]) && G.eq(CV.ePt(tr[0], tr[0].t1), { x: -40, y: 0 }, 1e-6) && G.eq(CV.ePt(tr[0], tr[0].t2), { x: 40, y: 0 }, 1e-6) && E.hitDist(tr[0], { x: 0, y: -20 }) < 1e-9, 'TRIM elip: bỏ nửa trên, còn cung dưới');
  d = new CAD.Doc(); const sT = d.add(Object.assign({ type: 'spline' }, CV.fitSpline(P))); d.add({ type: 'line', p1: { x: 15, y: -5 }, p2: { x: 15, y: 20 } });
  run(d, 'TR', [{ id: sT.id, pt: { x: 30, y: 10 } }, null]); tr = only(d, 'spline');
  const X = CV.sPt(sT, CV.sParam(sT, { x: 15, y: 5 }));
  ok(tr.length === 1 && G.eq(CV.sPt(tr[0], CV.sDom(tr[0])[0]), P[0], 1e-6) && Math.abs(CV.sPt(tr[0], CV.sDom(tr[0])[1]).x - 15) < 1e-4 && E.hitDist(tr[0], P[1]) < 1e-6, 'TRIM spline: phần trái giữ nguyên hình, dừng tại x=15');
  d = new CAD.Doc(); const sB = d.add(Object.assign({ type: 'spline' }, CV.fitSpline(P)));
  run(d, 'BR', [{ id: sB.id, pt: CV.sPt(sB, 0.3) }, CV.sPt(sB, 0.6)]); tr = only(d, 'spline');
  ok(tr.length === 2 && E.hitDist(tr[0], CV.sPt(sB, 0.1)) < 1e-9 && E.hitDist(tr[1], CV.sPt(sB, 0.8)) < 1e-9 && E.hitDist(tr[0], CV.sPt(sB, 0.45)) > 0.1 && E.hitDist(tr[1], CV.sPt(sB, 0.45)) > 0.1, 'BREAK spline: bỏ đoạn giữa, hai phần còn đúng hình');
  d = new CAD.Doc(); const eO = d.add({ type: 'ellipse', c: { x: 0, y: 0 }, maj: { x: 40, y: 0 }, ratio: 0.5, t1: 0, t2: G.TAU });
  run(d, 'O', [5, { id: eO.id, pt: { x: 40, y: 0 } }, { x: 60, y: 0 }, null]); const of = only(d, 'spline')[0];
  let worst = 0; for (let i = 0; i < 200; i++) { const q = CV.sPt(of, CV.sDom(of)[0] + (CV.sDom(of)[1] - CV.sDom(of)[0]) * i / 200); worst = Math.max(worst, Math.abs(E.hitDist(eO, q) - 5)); }
  ok(of && CV.sClosedGeom(of) && worst < 0.02, 'OFFSET elip 5 → spline kín cách đều (sai lệch lớn nhất ' + worst.toExponential(2) + ')');
  d = new CAD.Doc(); const sS = d.add(Object.assign({ type: 'spline' }, CV.fitSpline(P)));
  run(d, 'S', [{ x: 35, y: -5 }, { x: 45, y: 5 }, { x: 0, y: 0 }, { x: 0, y: 10 }]);
  ok(E.hitDist(sS, { x: 40, y: 10 }) < 1e-6 && E.hitDist(sS, P[1]) < 1e-6, 'STRETCH spline: dời điểm đi qua trong cửa sổ');
  // 5. Mặt cắt trong elip / spline kín
  d = new CAD.Doc(); d.add({ type: 'ellipse', c: { x: 0, y: 0 }, maj: { x: 40, y: 0 }, ratio: 0.5, t1: 0, t2: G.TAU });
  run(d, 'H', [{ x: 1, y: 1 }, null]); let hh = d.entities.find((e) => e.type === 'hatch'); ok(hh && Math.abs(E.area(hh) / (Math.PI * 800) - 1) < 1e-4, 'HATCH trong elip: diện tích ≈ πab');
  const elx = d.entities[0]; run(d, 'SC', [{ x: 0, y: 0 }, 2], [elx.id]); hh = d.entities.find((e) => e.type === 'hatch'); ok(hh.assoc && Math.abs(E.area(hh) / (Math.PI * 3200) - 1) < 1e-4, 'HATCH liên kết theo elip khi SCALE');
  // 6. DXF R2018 / R12
  d = new CAD.Doc();
  const dE = d.add({ type: 'ellipse', c: { x: 5, y: 6 }, maj: { x: 20, y: 20 }, ratio: 0.3, t1: 1, t2: 5, color: 3, lt: 'DASHED' });
  const dF = d.add(Object.assign({ type: 'spline' }, CV.fitSpline(P)));
  const dC = d.add(Object.assign({ type: 'spline' }, CV.fitSpline([{ x: 0, y: 50 }, { x: 20, y: 50 }, { x: 20, y: 70 }, { x: 0, y: 70 }], true)));
  const dR = d.add({ type: 'spline', deg: 2, knots: [0, 0, 0, 1, 1, 1], ctrl: [{ x: 50, y: 0 }, { x: 50, y: 10 }, { x: 60, y: 10 }], w: [1, Math.SQRT1_2, 1] }); // cung 90° chính xác
  ok(Math.abs(G.dist(CV.sPt(dR, 0.37), { x: 60, y: 0 }) - 10) < 1e-12, 'NURBS hữu tỉ: cung tròn chính xác');
  const same = (a, b) => [0, 0.13, 0.5, 0.77, 1].every((f) => { const A = CV.sDom(a), B = CV.sDom(b); return G.eq(CV.sPt(a, A[0] + (A[1] - A[0]) * f), CV.sPt(b, B[0] + (B[1] - B[0]) * f), 1e-6) || E.hitDist(b, CV.sPt(a, A[0] + (A[1] - A[0]) * f)) < 1e-6; });
  for (const ver of ['R2018', 'R12']) {
    const t = CAD.DXF.save(d, { version: ver }); const d2 = new CAD.Doc(); CAD.DXF.load(d2, t);
    const E2 = only(d2, 'ellipse')[0], S2 = only(d2, 'spline');
    ok(E2 && [1, 2.5, 5].every((tt) => E.hitDist(E2, CV.ePt(dE, tt)) < 1e-9) && G.eq(CV.ePt(E2, E2.t1), CV.ePt(dE, 1), 1e-9) && G.eq(CV.ePt(E2, E2.t2), CV.ePt(dE, 5), 1e-9) && E2.color === 3 && E2.lt === 'DASHED', ver + ': giữ cung elip, màu, kiểu đường');
    ok(S2.length === 3 && same(dF, S2[0]) && S2[0].fit && S2[0].fit.length === 5, ver + ': giữ spline qua điểm (cả điểm đi qua)');
    ok(S2[1] && S2[1].periodic && same(dC, S2[1]), ver + ': giữ spline kín tuần hoàn');
    ok(S2[2] && S2[2].w && same(dR, S2[2]), ver + ': giữ NURBS hữu tỉ');
  }
  { const t = CAD.DXF.save(d, { version: 'R2018' }); ok(/\n\s*0\r?\nELLIPSE\r?\n/.test(t) && (t.match(/\n\s*0\r?\nSPLINE\r?\n/g) || []).length === 3 && !/\n\s*0\r?\nPOLYLINE\r?\n/.test(t), 'R2018: ghi ELLIPSE/SPLINE gốc'); }
  // ELLIPSE AutoCAD có pháp tuyến âm (0,0,-1): tham số chạy ngược
  const pairs = (a) => a.map(([c, v]) => `${c}\n${v}`).join('\n');
  const dx = pairs([[0, 'SECTION'], [2, 'ENTITIES'], [0, 'ELLIPSE'], [8, '0'], [10, 0], [20, 0], [30, 0], [11, 10], [21, 0], [31, 0], [210, 0], [220, 0], [230, -1], [40, 0.5], [41, 0], [42, Math.PI / 2],
    [0, 'SPLINE'], [8, '0'], [70, 8], [71, 3], [72, 8], [73, 4], [74, 0], [40, 0], [40, 0], [40, 0], [40, 0], [40, 1], [40, 1], [40, 1], [40, 1], [10, 0], [20, 0], [10, 1], [20, 2], [10, 3], [20, 2], [10, 4], [20, 0],
    [0, 'ENDSEC'], [0, 'EOF']]);
  const d4 = new CAD.Doc(); CAD.DXF.load(d4, dx); const ea = only(d4, 'ellipse')[0], sb = only(d4, 'spline')[0];
  ok(ea && E.hitDist(ea, { x: 10, y: 0 }) < 1e-9 && E.hitDist(ea, { x: 0, y: -5 }) < 1e-9 && E.hitDist(ea, { x: 0, y: 5 }) > 1, 'ELLIPSE pháp tuyến âm: cung từ (10,0) xuống (0,-5)');
  ok(sb && sb.deg === 3 && G.eq(CV.sPt(sb, 0.5), { x: 2, y: 1.5 }, 1e-12), 'SPLINE AutoCAD (Bézier bậc 3): điểm giữa đúng');
}

console.log('— THƯ VIỆN KÝ HIỆU (IEC 60617, ISO, KIẾN TRÚC)');
{
  const B = CAD.Blocks, LIB = B.LIBRARY;
  const keys = Object.keys(LIB); ok(keys.length >= 200, 'thư viện có ' + keys.length + ' ký hiệu');
  const bad = keys.filter((k) => { const v = LIB[k]; const b = G.bboxEmpty(); for (const e of v.ents) { const x = E.bbox(e); if (G.bboxValid(x)) { G.bboxAdd(b, { x: x.minx, y: x.miny }); G.bboxAdd(b, { x: x.maxx, y: x.maxy }); } } return !G.bboxValid(b) || !v.group || !v.d; });
  ok(!bad.length, 'mọi ký hiệu có hình, nhóm và mô tả' + (bad.length ? ': ' + bad.join(', ') : ''));
  const visBad = keys.filter((k) => { const V = LIB[k].dyn && LIB[k].dyn.vis; if (!V) return false; return V.states.some((st) => !B.dynEnts(LIB[k], { dyn: { vis: st.name } }).length) || LIB[k].ents.some((e) => !e.bk); });
  ok(!visBad.length, 'khối có trạng thái hiển thị: trạng thái nào cũng có hình' + (visBad.length ? ': ' + visBad.join(', ') : ''));
  ok(['E-DIENTRO', 'E-TRANSISTOR-NPN', 'E-DONGCO-3P', 'E-NUTNHAN-NO', 'E-OCAM-TIEPDIA', 'M-BULONG-M3', 'M-BULONG-M36', 'M-DAIOC-M20', 'M-LONGDEN-M8', 'M-VIT-M6', 'M-OBI-6205', 'M-OBI-6310', 'M-OBI-6000', 'A-CUA-800', 'A-CUA2-1600', 'A-CUATRUOT-2000', 'A-CUASO-T220', 'A-COT-300X400', 'A-COT-D500', 'A-COT-H300'].every((k) => LIB[k]), 'có đủ các nhóm ký hiệu tiêu biểu');
  // Kích thước ISO: M10 s=16, k=6.4; vòng đệm M10 Ø21×Ø10.5×2 (thực tế 20×10.5×2 theo ISO 7089)
  const d = new CAD.Doc(); B.fromLibrary(d, 'M-BULONG-M10'); const bb = d.blocks['M-BULONG-M10'];
  const ins = d.add({ type: 'insert', name: 'M-BULONG-M10', p: { x: 0, y: 0 }, sx: 1, sy: 1, rot: 0, dyn: { vis: 'Nhìn từ đầu' } });
  const hx = CAD.Blocks.expand(ins, d).find((e) => e.type === 'pline'); const xs = hx.pts.map((q) => q.y); near(Math.max(...xs) - Math.min(...xs), 16, 'M10 nhìn từ đầu: hai mặt lục giác s = 16', 1e-9);
  ins.dyn = { vis: 'Nhìn đứng' }; const box = (e) => { const b = G.bboxEmpty(); for (const x of CAD.Blocks.expand(e, d)) { const q = E.bbox(x); if (x.lt !== 'CENTER') { G.bboxAdd(b, { x: q.minx, y: q.miny }); G.bboxAdd(b, { x: q.maxx, y: q.maxy }); } } return b; };
  let b1 = box(ins); near(b1.maxy, 6.4, 'M10 nhìn đứng: cao đầu k = 6.4', 1e-9); near(b1.miny, -50, 'M10: chiều dài mặc định 50', 1e-9);
  ins.dyn = { vis: 'Nhìn đứng', dist: 80 }; b1 = box(ins); near(b1.miny, -80, 'kéo giãn chiều dài bulông → 80', 1e-9);
  const thr = CAD.Blocks.expand(ins, d).filter((e) => e.type === 'line' && Math.abs(e.p1.y - e.p2.y) < 1e-9 && Math.abs(Math.abs(e.p1.x - e.p2.x) - 10) < 1e-9 && e.p1.y < 0 && e.p1.y > -79);
  ok(thr.length === 1 && Math.abs(thr[0].p1.y - (-80 + 26)) < 1e-9, 'chiều dài ren b = 2d+6 = 26 giữ nguyên khi kéo giãn');
  // Ổ bi 6205: d25 D52 B15; vành trong: diện tích = chữ nhật − hình viên phân (rãnh bi lõm vào)
  const ob = LIB['M-OBI-6205']; const rings = ob.ents.filter((e) => e.type === 'pline');
  const Dw = 0.3 * 27, dm = 38.5, yi = dm / 2 - 0.3 * Dw, r = Dw / 2, th = 2 * Math.atan2(0.4 * Dw, 0.3 * Dw);
  near(E.area(rings[0]), 15 * (yi - 12.5) - r * r / 2 * (th - Math.sin(th)), 'ổ bi: rãnh bi lõm đúng chiều (diện tích vành trong)', 1e-6);
  const bb5 = G.bboxEmpty(); for (const e of B.dynEnts(ob, { dyn: { vis: 'Mặt cắt' } })) if (e.type !== 'line') { const q = E.bbox(e); G.bboxAdd(bb5, { x: q.minx, y: q.miny }); G.bboxAdd(bb5, { x: q.maxx, y: q.maxy }); }
  ok(Math.abs(bb5.maxy - 26) < 1e-9 && Math.abs(bb5.miny + 26) < 1e-9 && Math.abs(bb5.maxx - 7.5) < 1e-9, 'ổ bi 6205 mặt cắt: D = 52, B = 15');
  const hb = ob.ents.filter((e) => e.type === 'hatch'); ok(hb.length === 4 && hb.every((h) => E.area(h) > 0), 'ổ bi: 4 miền mặt cắt (vành trong/ngoài, trên/dưới)');
  // Cửa: lật hướng mở; cửa sổ: kéo giãn bề rộng
  const d2 = new CAD.Doc(); B.fromLibrary(d2, 'A-CUA-900'); B.fromLibrary(d2, 'A-CUASO-T220');
  const door = d2.add({ type: 'insert', name: 'A-CUA-900', p: { x: 0, y: 0 }, sx: 1, sy: 1, rot: 0, dyn: { flip: true } });
  const arc = CAD.Blocks.expand(door, d2).find((e) => e.type === 'arc'); ok(arc && G.eq(arc.c, { x: 900, y: 0 }, 1e-9), 'cửa đi: lật → bản lề sang phía bên kia');
  const win = d2.add({ type: 'insert', name: 'A-CUASO-T220', p: { x: 0, y: 0 }, sx: 1, sy: 1, rot: 0, dyn: { dist: 1800 } });
  const wb = G.bboxEmpty(); for (const x of CAD.Blocks.expand(win, d2)) { const q = E.bbox(x); G.bboxAdd(wb, { x: q.minx, y: q.miny }); G.bboxAdd(wb, { x: q.maxx, y: q.maxy }); }
  near(wb.maxx - wb.minx, 1800, 'cửa sổ kéo giãn bề rộng 1200 → 1800', 1e-9);
  // INSERT từ thư viện: khối động kèm theo, ghi/đọc DXF R2018 giữ trạng thái & chiều dài
  const d3 = new CAD.Doc(); run(d3, 'I', ['M-VIT-M8', { x: 10, y: 10 }]); const iv = d3.entities.find((e) => e.type === 'insert');
  ok(iv && d3.blocks['M-VIT-M8'].dyn && d3.blocks['M-VIT-M8'].dyn.vis.states.length === 2 && iv.dyn.vis === 'Nhìn đứng', 'INSERT từ thư viện: khối động có 2 trạng thái hiển thị');
  iv.dyn = { vis: 'Nhìn đứng', dist: 70 };
  for (const ver of ['R2018', 'R12']) {
    const d4 = new CAD.Doc(); CAD.DXF.load(d4, CAD.DXF.save(d3, { version: ver })); const i4 = d4.entities.find((e) => e.type === 'insert');
    const yb = G.bboxEmpty(); for (const x of CAD.Blocks.expand(i4, d4)) { const q = E.bbox(x); if (x.lt !== 'CENTER') G.bboxAdd(yb, { x: q.minx, y: q.miny }); }
    ok(i4 && d4.blocks['M-VIT-M8'] && d4.blocks['M-VIT-M8'].dyn && Math.abs(yb.miny - (10 - 70)) < 1e-6, ver + ': giữ khối động thư viện (chiều dài 70)');
  }
  // EN: trạng thái hiển thị & nhóm được dịch
  const I = CAD.I18N; I.setLang('en'); ok(I.t('Nhìn đứng') === 'Side view' && I.t('Ổ bi đỡ 6205 (d25×D52×B15)') === 'Deep groove ball bearing 6205 (d25×D52×B15)', 'EN: tên ký hiệu & trạng thái hiển thị'); I.setLang('vi');
}

console.log('— ĐIỆN CÔNG NGHIỆP');
{
  const B = CAD.Blocks, LIB = B.LIBRARY;
  const ind = Object.entries(LIB).filter(([, v]) => v.group.startsWith('Điện công nghiệp'));
  ok(ind.length >= 75, 'nhóm điện công nghiệp có ' + ind.length + ' ký hiệu');
  const noTag = ind.filter(([k, v]) => k !== 'E-THANHCAI' && !v.ents.some((e) => e.type === 'attdef' && e.tag === 'TAG' && /^-[A-Z]\d+$/.test(e.def)));
  ok(!noTag.length, 'mọi thiết bị có thuộc tính TAG (tên theo IEC 81346)' + (noTag.length ? ': ' + noTag.map((x) => x[0]).join(', ') : ''));
  const ends = (v) => v.ents.filter((e) => e.type === 'line').flatMap((e) => [e.p1, e.p2]);
  const has = (v, p) => ends(v).some((q) => G.eq(q, p, 1e-9));
  ok(['E-TD-NO', 'E-TD-NC', 'E-NN-NO', 'E-DUNGKHAN', 'E-CUONDAY-K', 'E-DENBAO-D', 'E-CB-TIEMCAN', 'E-TD-TON-NO'].every((k) => has(LIB[k], { x: 0, y: 0 }) && has(LIB[k], { x: 0, y: -10 })), 'ký hiệu điều khiển dọc: chân (0,0) và (0,-10)');
  ok(['E-APTOMAT-3P', 'E-CONTACTOR-3P', 'E-CAUDAO-3P', 'E-ROLENHIET-3P'].every((k) => [0, 10, 20].every((x) => has(LIB[k], { x, y: 0 }) && has(LIB[k], { x, y: -10 }))), 'thiết bị 3 cực: cực cách nhau 10 mm');
  const blade = LIB['E-TD-NO'].ents.find((e) => e.type === 'line' && Math.abs(e.p1.x - e.p2.x) > 1); ok(blade && Math.min(blade.p1.x, blade.p2.x) < -2, 'lưỡi tiếp điểm nghiêng sang trái (cơ cấu tác động bên trái)');
  // Chèn kèm tên thiết bị, ghi R12/R2018 giữ tên và elip của RCBO
  const d = new CAD.Doc(); run(d, 'I', ['E-CONTACTOR-3P', { x: 0, y: 0 }, null, null, '-KM1']); run(d, 'I', ['E-RCBO-4P', { x: 50, y: 0 }, null, null, null]);
  const k1 = d.entities[0]; ok(k1.atts && k1.atts.TAG === '-KM1', 'INSERT hỏi tên thiết bị → -KM1');
  ok(d.entities[1].atts.TAG === '-Q1', 'Enter = tên mặc định -Q1');
  for (const ver of ['R2018', 'R12']) {
    const d2 = new CAD.Doc(); CAD.DXF.load(d2, CAD.DXF.save(d, { version: ver }));
    const i2 = d2.entities.filter((e) => e.type === 'insert'); const ex = CAD.Blocks.expand(i2[1], d2);
    ok(i2[0].atts && i2[0].atts.TAG === '-KM1' && ex.some((e) => e.type === 'ellipse'), ver + ': giữ tên thiết bị và vòng biến dòng rò (elip)');
  }
  { const d5 = new CAD.Doc(); d5.add({ type: 'line', p1: { x: 0, y: 0 }, p2: { x: 10, y: 0 }, lt: 'DASHED', lts: 0.1 });
    { const d6 = new CAD.Doc(); CAD.DXF.load(d6, CAD.DXF.save(d5, { version: 'R2018' })); ok(d6.entities[0].lts === 0.1, 'R2018: giữ tỉ lệ nét riêng (mã 48)'); } }
  const I = CAD.I18N; I.setLang('en'); ok(I.t('Tên thiết bị <-K1>:') === 'Device tag <-K1>:' && I.t('Công tắc tơ 3 cực (tiếp điểm chính)') === 'Contactor 3-pole (main contacts)', 'EN: lời nhắc tên thiết bị và tên ký hiệu'); I.setLang('vi');
}

console.log('— CHỈ MỤC KHÔNG GIAN (R-TREE)');
{
  let seed = 7; const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const T = new CAD.RTree(9); const items = [];
  for (let i = 0; i < 5000; i++) { const x = R() * 1000, y = R() * 1000, w = R() * 20, h = R() * 20; items.push({ minx: x, miny: y, maxx: x + w, maxy: y + h, i }); }
  T.load(items.slice(0, 3000)); for (const it of items.slice(3000)) T.insert(it);
  const brute = (b, arr) => arr.filter((a) => a.minx <= b.maxx && a.maxx >= b.minx && a.miny <= b.maxy && a.maxy >= b.miny).map((a) => a.i).sort((p, q) => p - q);
  let okq = true; for (let k = 0; k < 200; k++) { const x = R() * 1000, y = R() * 1000, b = { minx: x, miny: y, maxx: x + R() * 120, maxy: y + R() * 120 }; const r = T.search(b).map((a) => a.i).sort((p, q) => p - q); if (r.join() !== brute(b, items).join()) { okq = false; break; } }
  ok(okq && T.size === 5000, 'R-tree: nạp hàng loạt + chèn, 200 truy vấn khớp duyệt tuần tự');
  const keep = items.filter((_, i) => i % 3); for (const it of items) if (!(it.i % 3)) T.remove(it);
  let okr = T.size === keep.length; for (let k = 0; k < 200 && okr; k++) { const x = R() * 1000, y = R() * 1000, b = { minx: x, miny: y, maxx: x + R() * 200, maxy: y + R() * 200 }; okr = T.search(b).map((a) => a.i).sort((p, q) => p - q).join() === brute(b, keep).join(); }
  ok(okr, 'R-tree: xoá 1/3 phần tử, truy vấn vẫn đúng');
  ok(T.all().length === keep.length, 'R-tree: duyệt toàn bộ đủ phần tử');
  // Chỉ mục của bản vẽ: tự đồng bộ khi thêm / sửa / xoá / hoàn tác
  const d = new CAD.Doc(); for (let i = 0; i < 1000; i++) d.add({ type: 'line', p1: { x: i * 10, y: 0 }, p2: { x: i * 10 + 5, y: 5 } }, true); d.emit('change');
  const S = CAD.Spatial; const box = { minx: 99, miny: -1, maxx: 131, maxy: 6 };
  ok(S.query(d, d.entities, box).map((e) => e.p1.x).join() === '100,110,120,130', 'chỉ mục bản vẽ: tìm đúng 4 đoạn trong khung');
  run(d, 'M', [{ x: 0, y: 0 }, { x: 0, y: 100 }], [d.entities[11].id]);
  ok(S.query(d, d.entities, box).map((e) => e.p1.x).join() === '100,120,130' && S.query(d, d.entities, { minx: 109, miny: 99, maxx: 111, maxy: 101 }).length === 1, 'sau MOVE: chỉ mục cập nhật vị trí mới');
  run(d, 'E', [], [d.entities[12].id]); ok(S.query(d, d.entities, box).map((e) => e.p1.x).join() === '100,130', 'sau ERASE: bỏ đối tượng khỏi chỉ mục');
  d.undo(); d.undo(); ok(S.query(d, d.entities, box).map((e) => e.p1.x).join() === '100,110,120,130', 'sau UNDO hai lần: chỉ mục khớp lại');
  const ix = S.indexOf(d, d.entities); const v0 = ix.ver; d.entities[5].color = 1; d.emit('change');
  const ch = ix.changesSince(v0); ok(ch && ch.length === 1 && ch[0] === d.entities[5], 'đổi màu (hình bao không đổi): nhật ký thay đổi ghi đúng 1 đối tượng');
  // chọn / bắt điểm qua chỉ mục trên bản vẽ lớn
  const big = new CAD.Doc(); for (let i = 0; i < 20000; i++) big.add({ type: 'circle', c: { x: (i % 200) * 10, y: Math.floor(i / 200) * 10 }, r: 2 }, true); big.emit('change');
  const view = { scale: 10, toWorld: (x, y) => ({ x: x / 10, y: -y / 10 }), bb: (e) => E.bbox(e, big) };
  const t0 = Date.now(); let sn; for (let k = 0; k < 200; k++) sn = CAD.Snap.find(view, big, { x: 500 + 20, y: -500 }, new Set(['qua', 'cen'])); const ms = (Date.now() - t0) / 200;
  ok(sn && G.eq(sn.pt, { x: 52, y: 50 }, 1e-9) && ms < 5, `bắt điểm trên 20 000 đối tượng qua chỉ mục: ${ms.toFixed(2)} ms/lần`);
}
{
  // Chia nhỏ hình cho lớp GPU: sai số dây cung ≤ tol, nối liền đúng đầu–cuối
  const GL = CAD.GL; const tol = 0.01;
  const maxErr = (polys, f) => { let m = 0; for (const P of polys) for (let i = 0; i + 3 < P.length; i += 2) m = Math.max(m, f((P[i] + P[i + 2]) / 2, (P[i + 1] + P[i + 3]) / 2)); return m; };
  const c = GL.tess({ type: 'circle', c: { x: 5, y: 5 }, r: 10 }, tol);
  ok(c.length === 1 && Math.abs(maxErr(c, (x, y) => 10 - Math.hypot(x - 5, y - 5))) <= tol && G.eq({ x: c[0][0], y: c[0][1] }, { x: c[0][c[0].length - 2], y: c[0][c[0].length - 1] }, 1e-9), 'GPU: đường tròn khép kín, sai số dây cung ≤ tol');
  const ar = GL.tess({ type: 'arc', c: { x: 0, y: 0 }, r: 5, a1: 0, a2: Math.PI / 2 }, tol)[0];
  ok(G.eq({ x: ar[0], y: ar[1] }, { x: 5, y: 0 }, 1e-9) && G.eq({ x: ar[ar.length - 2], y: ar[ar.length - 1] }, { x: 0, y: 5 }, 1e-9), 'GPU: cung đúng điểm đầu/cuối');
  const pl = { type: 'pline', closed: false, pts: [{ x: 0, y: 0, b: 0 }, { x: 10, y: 0, b: 1 }, { x: 10, y: 10, b: 0 }, { x: 0, y: 10, b: 0 }] };
  const pp = GL.tess(pl, tol);
  const ends = pp.length === 1 && G.eq({ x: pp[0][0], y: pp[0][1] }, { x: 0, y: 0 }, 1e-9) && G.eq({ x: pp[0][pp[0].length - 2], y: pp[0][pp[0].length - 1] }, { x: 0, y: 10 }, 1e-9);
  const onBulge = pp[0].some((v, i) => i % 2 === 0 && v > 14.99); // chỗ phình (b = 1: nửa tròn bán kính 5 tâm (10,5)) ra tới x = 15
  ok(ends && onBulge, 'GPU: đa tuyến có cung lồi đi liền một nét, cung phình đúng phía');
  const L = GL.tess({ type: 'line', p1: { x: 1, y: 2 }, p2: { x: 3, y: 4 } }, tol);
  ok(L.length === 1 && L[0].join() === '1,2,3,4', 'GPU: đoạn thẳng giữ nguyên');
  ok(GL.layer() === null, 'GPU: không có WebGL (node) → lớp GPU null, vẽ bằng Canvas2D');
}

console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
