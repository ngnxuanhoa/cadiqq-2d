/* Kiểm thử lõi CAD (chạy: npm test) — hình học, lệnh, đọc/ghi DXF */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ctx = { console, TextDecoder, globalThis: null }; ctx.globalThis = ctx; vm.createContext(ctx);
for (const f of ['i18n', 'lang-en', 'geom', 'entities', 'hatch', 'blocks', 'tolerance', 'layout', 'doc', 'dxf', 'dxf2018', 'view', 'snap', 'commands']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f + '.js'), 'utf8'), ctx, { filename: f + '.js' });
const CAD = ctx.CAD, G = CAD.G, E = CAD.E;
let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log('  ✗', msg); } };
const near = (a, b, msg, tol = 1e-6) => ok(Math.abs(a - b) <= tol, `${msg}: ${a} ≠ ${b}`);

/* Chạy lệnh bằng chuỗi đầu vào giả lập */
function run(doc, name, inputs, preSel) {
  const sel = new Set(preSel || []); const printed = [];
  const cad = { doc, print: (m) => printed.push(m), prec: 4, commit: (l, fn) => { doc.checkpoint(l); const r = fn(); doc.emit('change'); return r; }, undo: () => doc.undo(), setHighlight() {}, ui: {}, view: {} };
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

console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
