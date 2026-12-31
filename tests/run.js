/* Kiểm thử lõi CAD (chạy: npm test) — hình học, lệnh, đọc/ghi DXF */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ctx = { console, TextDecoder, TextEncoder, WebAssembly, Buffer, performance, globalThis: null }; ctx.globalThis = ctx; vm.createContext(ctx);
for (const f of ['i18n', 'lang-en', 'geom', 'entities', 'shx', 'fonts', 'mtext', 'curves', 'rtree', 'ole', 'glk-wasm', 'gl', 'hatch', 'pack', 'geo', 'peek', 'blocks', 'xclip', 'symbols', 'tolerance', 'image', 'layout', 'pagesetup', 'plotstyle', 'options', 'doc', 'constraint', 'xref', 'acis', 'region', 'mtedit', 'leader', 'mleader', 'mltools', 'dimbreak', 'dxf', 'dxf2018', 'dwg', 'dwgw', 'dwgrs-wasm', 'dwgrs', '../backup/js/dwg-reader-js', '../backup/js/dxf-reader-js', '../backup/js/dwgw-js', 'view', 'snap', '../backup/js/ploffset', '../backup/js/crvoffset', 'offset', 'along', 'overkill', 'widepath', 'commands', 'inplace']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f + '.js'), 'utf8'), ctx, { filename: f + '.js' });
const CAD = ctx.CAD, G = CAD.G, E = CAD.E;
let pass = 0, fail = 0; const pendingAsync = [];
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log('  ✗', msg); } };
/** Bộ ghi DXF 2018 bản JS cũ (backup/js/dxf2018.js), chỉ để đối chiếu */
let oldX = null; const oldDxf = () => { if (!oldX) { const box = { CAD: Object.assign(Object.create(CAD), { DXF: Object.assign({}, CAD.DXF) }) }; new Function('globalThis', fs.readFileSync(path.join(__dirname, '../backup/js/dxf2018.js'), 'utf8'))(box); oldX = box.CAD.DXF; } return oldX; };
/** Ghi DWG hoàn toàn bằng bản JS cũ (dựng băng: backup/js/dxf2018.js, mã hoá: backup/js/dwgw-js.js) */
const jsDwg = (d, v) => { const s = CAD.DXF.save2018; CAD.DXF.save2018 = oldDxf().save2018; try { return CAD.DWGJS.write(d, { version: v }); } finally { CAD.DXF.save2018 = s; } };
/** Bộ ghi JS cũ đặt điểm chèn của chữ có căn lề trùng điểm căn (AutoCAD hiện lệch): khi so từng byte thì cho bộ ghi mới làm như cũ; điểm chèn đúng được thử ở khối 1.6.99 */
const rsDwg = (d, v) => { const s = CAD.E.textStart; CAD.E.textStart = (e) => e.p; try { return CAD.DWG.write(d, { version: v }); } finally { CAD.E.textStart = s; } };
const near = (a, b, msg, tol = 1e-6) => ok(Math.abs(a - b) <= tol, `${msg}: ${a} ≠ ${b}`);

/* Chạy lệnh bằng chuỗi đầu vào giả lập */
function run(doc, name, inputs, preSel) {
  const sel = new Set(preSel || []); const printed = [];
  const cad = { doc, print: (m) => printed.push(m), prec: 4, commit: (l, fn) => { const cs = CAD.Cons.before(doc); doc.checkpoint(l); const r = fn(); CAD.Cons.after(doc, cs, l); CAD.Hatch.updateAssoc(doc); doc.emit('change'); return r; }, undo: () => doc.undo(), setHighlight() {}, ui: {}, view: {} };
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


console.log('— Khung tên dạng khối: sửa nội dung các ô');
{
  const LY = CAD.Layout, X = LY.TBT, B = CAD.Blocks, d = new CAD.Doc(); CAD.curDoc = d;
  const ln = (a, b, c, e) => ({ type: 'line', p1: { x: a, y: b }, p2: { x: c, y: e }, layer: '0' }), tx = (x, y, s, o) => Object.assign({ type: 'text', p: { x, y }, h: 5, rot: 0, text: s, ha: 0, va: 0, layer: '0', color: 'BYLAYER', lt: 'BYLAYER', lw: -1 }, o);
  // dải khung tên 840×60: ô 1 (0–200) có chữ, ô 2 (200–400) trống, ô 3 có chữ nằm trong khối lồng (tỉ lệ 2)
  B.define(d, 'LONG_T', { x: 0, y: 0 }, [tx(5, 5, 'TÊN BẢN VẼ', { h: 2.5 }), { type: 'circle', c: { x: 40, y: 8 }, r: 3, layer: '0' }]);
  B.define(d, 'KT_SUA', { x: 0, y: 0 }, [ln(0, 0, 840, 0), ln(840, 0, 840, 594), ln(840, 594, 0, 594), ln(0, 594, 0, 0), ln(0, 60, 840, 60), ln(200, 0, 200, 60), ln(400, 0, 400, 60), tx(10, 40, 'DỰ ÁN\\nPROJECT'.replace('\\n', '\n'), { va: 3 }), tx(10, 10, 'DATE :'),
    { type: 'insert', name: 'LONG_T', p: { x: 410, y: 10 }, sx: 2, sy: 2, rot: 0, layer: '0' }]);
  const src = d.add({ type: 'insert', name: 'KT_SUA', p: { x: 1000, y: 0 }, sx: 1, sy: 1, rot: 0 }); run(d, 'TBSAVE', [[src.id], 'Sua']);
  for (const n of ['A', 'B']) run(d, 'LAYOUT', ['New', n, 'A3', 'Landscape', 'Sua']);
  const LA = d.layoutByName('A'), LB = d.layoutByName('B'); d.setSpace('A'); const ea = LY.userTB.find(LA).e, eb = LY.userTB.find(LB).e, k = ea.sx;
  const W = (x, y) => CAD.M.apply(B.insMatrix(ea, d.blocks.KT_SUA), { x, y }); const vis = (e) => B.expand(e, d).filter((t) => t.type === 'text').map((t) => t.text).sort().join('|'); const v0 = vis(ea);
  const pos = (e) => B.expand(e, d).filter((t) => t.type === 'text').map((t) => [t.p.x, t.p.y, t.h, t.rot || 0].map((v) => +v.toFixed(6)).join()).sort().join('|'), p0 = pos(ea), nx = B.expand(ea, d).length;
  ok(X.items(d, ea).length === 3 && X.find(d, LA) === ea, 'liệt kê mọi chữ, kể cả trong khối lồng');
  run(d, 'TBEDIT', [W(12, 12), 'DATE : 24/12', null]);
  ok(vis(ea).includes('DATE : 24/12') && vis(eb) === v0, 'sửa chữ ở một layout, layout khác giữ nguyên'); ok(pos(ea) === p0, 'chữ sửa không đổi chỗ, cỡ');
  const it = X.items(d, ea).find((o) => o.text === 'TÊN BẢN VẼ'); run(d, 'TBEDIT', [{ x: (it.box.minx + it.box.maxx) / 2, y: (it.box.miny + it.box.maxy) / 2 }, 'MẶT BẰNG', null]);
  ok(vis(ea).includes('MẶT BẰNG') && !vis(ea).includes('TÊN BẢN VẼ') && vis(eb) === v0 && pos(ea) === p0 && pos(eb) === p0 && B.expand(ea, d).length === nx && d.blocks.LONG_T.ents.length === 2, 'sửa chữ trong khối lồng: hình không đổi, khối lồng còn nguyên');
  run(d, 'TBEDIT', [W(300, 30), 'BV-01', null]); const nw = B.expand(ea, d).find((t) => t.text === 'BV-01');
  ok(nw && Math.abs(nw.p.y - W(0, 30).y) < 1e-6 && nw.p.x > W(200, 0).x && nw.p.x < W(230, 0).x && Math.abs(nw.h - 5 * k) < 1e-6 && vis(eb) === v0, 'thêm chữ vào ô trống: đầu ô, giữa chiều cao, layout khác không hiện');
  { const s = X.spot(d, ea, W(150, 21)); ok(Math.abs(s.p.x - Math.min(...X.items(d, ea).filter((o) => o.box.maxx < W(200, 0).x).map((o) => o.box.minx))) < 1e-6 && Math.abs(s.p.y - W(0, 21).y) < 1e-6, 'thêm chữ ở hàng trống của ô: thẳng lề với nhãn'); }
  run(d, 'TBEDIT', [W(12, 12), '.', null]); ok(!vis(ea).includes('DATE') && vis(eb).includes('DATE :'), 'để trống một ô');
  ok(Object.keys(ea.atts).sort().join() === 'DATE,DU_AN,TEN_BAN_VE' || Object.keys(ea.atts).length === 3, 'tag đặt theo nhãn: ' + Object.keys(ea.atts));
  { const c = X.cell(d, ea, W(300, 30)); ok(c && Math.abs(c.minx - W(200, 0).x) < 1e-6 && Math.abs(c.maxy - W(0, 60).y) < 1e-6 && X.isSmall(d, ea, c) && !X.isSmall(d, ea, X.cell(d, ea, W(300, 300))), 'dò ô: ô khung tên, không nhận vùng vẽ'); }
  ok(B.attDefs(LY.userTB.get('Sua').blocks.KT_SUA).length === 3, 'mẫu đã lưu có sẵn các ô sửa được'); { const q = new CAD.Doc(); run(q, 'LAYOUT', ['New', 'M', 'A3', 'Landscape', 'Sua']); CAD.curDoc = q; const e = LY.userTB.find(q.layoutByName('M')).e; ok(B.expand(e, q).filter((t) => t.type === 'text').map((t) => t.text).sort().join('|') === v0, 'mẫu ở bản vẽ mới: nội dung gốc'); CAD.curDoc = d; }
  const after = vis(ea); { const s = LY.snapLayout(LA); LY.setPaper(LA, 'A2', 'L'); LY.userTB.place(d, LA, 'Sua'); d.rebuildIndex(); ok(vis(LY.userTB.find(LA).e) === after, 'đổi khổ giấy giữ nội dung ô'); }
  const all = (q) => { CAD.curDoc = q; const r = q.layouts.map((l) => vis2(q, l)).join(' / '); CAD.curDoc = d; return r; }, vis2 = (q, l) => B.expand(l.ents.find((e) => e.type === 'insert'), q).filter((t) => t.type === 'text').map((t) => t.text).sort().join('|'); const k0 = all(d);
  for (const v of ['R2018']) { const q = new CAD.Doc(); CAD.DXF.load(q, CAD.DXF.save(d, { version: v })); ok(all(q) === k0, 'DXF ' + v + ' giữ nội dung từng layout'); }
  if (CAD.DWGRS && CAD.DWGRS.available) for (const v of ['AC1015', 'AC1032']) { const q = new CAD.Doc(); CAD.DXF.load(q, CAD.DWG.write(d, { version: v })); ok(all(q) === k0, 'DWG ' + v + ' giữ nội dung từng layout'); }
  d.undo(); run(d, 'TBDELETE', ['Sua']); CAD.curDoc = null;
}

console.log('— Khung tên: chữ dài hơn ô');
{
  const LY = CAD.Layout, X = LY.TBT, B = CAD.Blocks, d = new CAD.Doc(), V = CAD.Commands.vars, f0 = V.tbFit; CAD.curDoc = d;
  const ln = (a, b, c, e) => ({ type: 'line', p1: { x: a, y: b }, p2: { x: c, y: e }, layer: '0' }), tx = (x, y, s, o) => Object.assign({ type: 'text', p: { x, y }, h: 5, rot: 0, text: s, ha: 0, va: 0, layer: '0', color: 'BYLAYER', lt: 'BYLAYER', lw: -1 }, o);
  B.define(d, 'KT_FIT', { x: 0, y: 0 }, [ln(0, 0, 840, 0), ln(840, 0, 840, 594), ln(840, 594, 0, 594), ln(0, 594, 0, 0), ln(0, 60, 840, 60), ln(100, 0, 100, 60), ln(200, 0, 200, 60), ln(300, 0, 300, 60), tx(5, 45, 'NHAN'), tx(5, 20, 'NGAN'), tx(150, 25, 'GIUA', { ha: 1 })]);
  const src = d.add({ type: 'insert', name: 'KT_FIT', p: { x: 1000, y: 0 }, sx: 1, sy: 1, rot: 0 }); run(d, 'TBSAVE', [[src.id], 'Fit']); run(d, 'LAYOUT', ['New', 'A', 'A3', 'Landscape', 'Fit']); d.setSpace('A');
  const L = d.layoutByName('A'), e = LY.userTB.find(L).e, W = (x, y) => CAD.M.apply(B.insMatrix(e, d.blocks.KT_FIT), { x, y }), k = e.sx, long = 'CONG TRINH NHA XUONG SO HAI KHU CONG NGHIEP', it = (re) => X.items(d, e).find((o) => re.test(o.text));
  const inCell = (o, a, b) => o.box.minx >= W(a, 0).x - 1e-6 && o.box.maxx <= W(b, 0).x + 1e-6 && o.box.miny >= W(0, 0).y - 1e-6 && o.box.maxy <= W(0, 60).y + 1e-6;
  V.tbFit = 's'; X.set(d, e, [[it(/NGAN/), long]]); let o = it(/CONG/); ok(inCell(o, 0, 100) && o.t.wf < 1 && o.text === long, 'tự co: chữ nằm gọn trong ô, nội dung giữ nguyên'); ok(Math.abs(it(/GIUA/).t.h - 5 * k) < 1e-9 && !it(/GIUA/).t.wf, 'ô khác giữ cỡ chữ');
  ok(o.t.wf >= 0.7 - 1e-9 || o.t.h < 5 * k, 'tự co: bề rộng chữ không dưới 0,7'); X.set(d, e, [[o, 'NGAN']]); ok(!e.attFit && Math.abs(it(/NGAN/).t.h - 5 * k) < 1e-9, 'chữ ngắn lại: về cỡ cũ');
  X.set(d, e, [[it(/GIUA/), long]]); ok(inCell(it(/CONG/), 100, 200), 'tự co chữ căn giữa'); X.set(d, e, [[it(/CONG/), 'GIUA']]);
  V.tbFit = 'w'; X.set(d, e, [[it(/NGAN/), long]]); o = it(/CONG/); ok(o.text.includes('\n') && o.text.replace(/\n/g, ' ') === long && inCell(o, 0, 100), 'xuống dòng: đủ chữ, nằm trong ô'); ok(o.box.maxy <= it(/NHAN/).box.miny + 0.5, 'xuống dòng: không đè lên nhãn');
  const key = (q) => { CAD.curDoc = q; const f = q.layoutByName('A').ents.find((x) => x.type === 'insert'); const r = B.expand(f, q).filter((t) => t.type === 'text').map((t) => [t.text, t.h.toFixed(4), (t.wf || 1).toFixed(4), t.p.x.toFixed(3), t.p.y.toFixed(3)].join()).sort().join('|'); CAD.curDoc = d; return r; };
  V.tbFit = 's'; X.set(d, e, [[it(/GIUA/), long]]); const k0 = key(d); { const q = new CAD.Doc(); CAD.DXF.load(q, CAD.DXF.save(d, { version: 'R2018' })); ok(key(q) === k0, 'DXF 2018 giữ cỡ chữ riêng'); }
  if (CAD.DWGRS && CAD.DWGRS.available) for (const v of ['AC1015', 'AC1032']) { const q = new CAD.Doc(); CAD.DXF.load(q, CAD.DWG.write(d, { version: v })); ok(key(q) === k0, 'DWG ' + v + ' giữ cỡ chữ riêng'); }
  { // ATTRIB nhiều dòng AutoCAD lưu lại neo góc trên trái: chữ không nhảy dòng khi mở lại
    const q = new CAD.Doc(); CAD.curDoc = q; B.define(q, 'KD', { x: 0, y: 0 }, [{ type: 'attdef', tag: 'A', def: '', p: { x: 5, y: 20 }, h: 5, rot: 0, layer: '0' }]); q.add({ type: 'insert', name: 'KD', p: { x: 0, y: 0 }, sx: 1, sy: 1, rot: 0, atts: { A: 'MOT\nHAI' } });
    const s0 = CAD.DXF.save(q, { version: 'R2018' }).replace(/\r/g, ''), i = s0.lastIndexOf('Embedded Object'), z = 5 + 5 * E.TEXT_LS, s1 = s0.slice(0, i) + s0.slice(i).replace('\n20\n20', '\n20\n' + (20 + z)).replace(/\n( *)20\n20\.0/, '\n$120\n' + (20 + z)).replace(/\n( *)71\n( *)7\n/, '\n$171\n$21\n');
    const q2 = new CAD.Doc(); CAD.DXF.load(q2, s1); const u = B.expand(q2.model[0], q2)[0]; ok(s1 !== s0 && Math.abs(u.p.y - 20) < 1e-6 && u.text === 'MOT\nHAI', 'ATTRIB nhiều dòng neo góc trên trái: chữ đứng yên'); CAD.curDoc = d; }
  run(d, 'TBFIT', ['None']); ok(X.mode() === 'n', 'TBFIT None'); X.set(d, e, [[it(/^NHAN/), long + ' X']]); ok(!inCell(it(/ X$/), 0, 100), 'giữ nguyên: không co'); V.tbFit = f0; run(d, 'TBDELETE', ['Fit']); CAD.curDoc = null;
}

console.log('— Cửa sổ chọn khi khung nhìn xoay');
{
  const d = new CAD.Doc(), r = G.rad(30), P = (x, y) => G.rot({ x, y }, { x: 0, y: 0 }, -r); CAD.curDoc = d; // P: toạ độ màn hình (đã xoay) → mô hình
  const a = d.add({ type: 'line', p1: P(0, 0), p2: P(10, 0) }), c = d.add({ type: 'circle', c: P(30, 5), r: 4 }), t = d.add({ type: 'line', p1: P(8, 20), p2: P(8, -20) });
  const S = E.selWindow(P(-1, -1), P(12, 3), r, d); ok(!S.left && S.inside(a) && !S.inside(t) && S.cross(t) && !S.cross(c), 'trái → phải theo màn hình, xét đúng cửa sổ nghiêng');
  ok(E.selWindow(P(40, 12), P(24, -2), r, d).left && E.selWindow(P(25, 0), P(35, 10), r, d).inside(c) && !E.selWindow(P(25, 0), P(33, 10), r, d).inside(c), 'đường tròn: trong và vắt qua cửa sổ nghiêng');
  near(E.selWindow(P(-1, -1), P(12, 3), r, d).w, 13, 'bề rộng cửa sổ theo màn hình (ZOOM)');
  const n = E.selWindow({ x: 0, y: 0 }, { x: 5, y: 5 }, 0, d); ok(n.box.maxx === 5 && !n.left, 'khung nhìn không xoay: như cũ'); ok(JSON.stringify(a.p1) === JSON.stringify(P(0, 0)), 'xét chọn không đổi đối tượng'); CAD.curDoc = null;
}

console.log('— Độ trong suốt');
{
  const d = new CAD.Doc(), B = CAD.Blocks; CAD.curDoc = d; const ln = (y, o) => d.add(Object.assign({ type: 'line', p1: { x: 0, y }, p2: { x: 50, y }, layer: 'KINH' }, o));
  const a = ln(0), b = ln(10, { tr: 50 }), c = ln(20, { tr: 0 }); d.layer('KINH').tr = 40;
  ok(d.trOf(a) === 40 && d.trOf(b) === 50 && d.trOf(c) === 0, 'theo layer, riêng, đục hẳn'); ok(d.paintOf(a) === d.colorOf(a) + '99' && d.paintOf(c) === d.colorOf(c), 'màu vẽ kèm độ đục');
  d._vpOv = { KINH: { tr: 80 } }; ok(d.trOf(a) === 80 && d.trOf(b) === 50, 'ghi đè theo khung nhìn'); d._vpOv = null;
  B.define(d, 'KB', { x: 0, y: 0 }, [{ type: 'circle', c: { x: 0, y: 0 }, r: 5, layer: '0', color: 'BYBLOCK', tr: 'BYBLOCK', lt: 'BYLAYER', lw: -1 }, { type: 'circle', c: { x: 0, y: 0 }, r: 3, layer: '0', color: 1, lt: 'BYLAYER', lw: -1 }]);
  const i = d.add({ type: 'insert', name: 'KB', p: { x: 80, y: 0 }, sx: 1, sy: 1, rot: 0, layer: 'KINH', tr: 20 }); const x = B.expand(i, d); ok(d.trOf(x[0]) === 20 && d.trOf(x[1]) === 40, 'trong khối: ByBlock theo tham chiếu, ByLayer theo layer'); i.tr = 70; ok(d.trOf(B.expand(i, d)[0]) === 70, 'đổi trên tham chiếu: khối dựng lại');
  const h = d.add({ type: 'hatch', loops: [[{ x: 0, y: 30, b: 0 }, { x: 40, y: 30, b: 0 }, { x: 40, y: 60, b: 0 }]], pat: 'SOLID', scale: 1, ang: 0, layer: '0', color: '#12a0ff', tr: 60 });
  run(d, 'TRANSPARENCY', ['25'], [c.id]); ok(d.get(c.id).tr === 25, 'lệnh TRANSPARENCY'); run(d, 'TRANSPARENCY', ['ByLayer'], [c.id]); ok(d.get(c.id).tr === undefined, 'trở về theo layer'); run(d, 'TRANSPARENCY', ['Layer', 'KINH', '45']); ok(d.layer('KINH').tr === 45, 'đặt cho layer'); run(d, 'TRANSPARENCY', ['95'], [c.id]); ok(d.get(c.id).tr === undefined, 'từ chối số quá 90');
  ok(E.explode({ type: 'pline', pts: [{ x: 0, y: 0, b: 0 }, { x: 5, y: 0, b: 0 }, { x: 5, y: 5, b: 0 }], tr: 30, layer: '0' }, d).every((q) => q.tr === 30), 'phá khối, đa tuyến giữ độ trong suốt');
  const key = (q) => JSON.stringify([q.layers.map((l) => [l.name, l.tr]), q.model.map((e) => [e.type, e.tr]), q.blocks.KB.ents.map((e) => e.tr)]), k0 = key(d);
  const txt = CAD.DXF.save(d, { version: 'R2018' }); { const q = new CAD.Doc(); CAD.DXF.load(q, txt); ok(key(q) === k0, 'DXF 2018 ghi → đọc lại'); } ok(/\n\s*440\r?\n\s*33554559\r?\n/.test(txt) && /AcCmTransparency\r?\n\s*1071\r?\n\s*33554572\r?\n/.test(txt), 'mã 440 và XDATA của layer đúng như AutoCAD (50 % → 127, 45 % → 140)');
  if (CAD.DWGRS && CAD.DWGRS.available) { for (const v of ['AC1018', 'AC1024', 'AC1027', 'AC1032']) { const q = new CAD.Doc(); CAD.DXF.load(q, CAD.DWG.write(d, { version: v })); ok(key(q) === k0, 'DWG ' + v + ' ghi → đọc lại'); } const q = new CAD.Doc(); CAD.DXF.load(q, CAD.DWG.write(d, { version: 'AC1015' })); ok(q.layer('KINH').tr === 45 && q.model.length === d.model.length, 'DWG 2000: giữ độ trong suốt của layer'); }
  CAD.curDoc = null;
}

console.log('— Ràng buộc hình học');
{
  const X = CAD.Cons, P = (x, y) => ({ x, y }), ln = (d, a, b) => d.add({ type: 'line', p1: P(...a), p2: P(...b) }), ci = (d, c, r) => d.add({ type: 'circle', c: P(...c), r }), at = (e, x, y) => ({ id: e.id, pt: P(x, y) });
  const len = (e) => G.dist(e.p1, e.p2), dir = (e) => G.ang(e.p1, e.p2); const good = (d, m) => near(X.error(d), 0, m, 1e-6);
  let d = new CAD.Doc(); let a = ln(d, [0, 0], [100, 30]); run(d, 'GCHORIZONTAL', [at(a, 50, 15)]); near(a.p2.y, 0, 'ngang'); near(len(a), Math.hypot(100, 30), 'ngang giữ độ dài'); near(a.p1.x, 0, 'ngang giữ điểm đầu');
  let b = ln(d, [120, 5], [130, 80]); run(d, 'GCCOINCIDENT', [at(a, 104, 0), at(b, 120, 5)]); ok(G.eq(a.p2, b.p1, 1e-6), 'trùng điểm'); near(a.p2.x, Math.hypot(100, 30), 'điểm thứ nhất đứng yên', 1e-2);
  run(d, 'GCPERPENDICULAR', [at(a, 50, 0), at(b, 125, 40)]); near(Math.cos(dir(b) - dir(a)), 0, 'vuông góc'); good(d, 'cụm 3 ràng buộc'); ok(d.cons.length === 3, 'số ràng buộc');
  // sửa: dời b → a dài ra (như AutoCAD), giữ vuông góc
  const x0 = a.p1.x, bx = b.p1.x, bl = len(b); run(d, 'MOVE', [P(0, 0), P(20, 0)], [b.id]); near(a.p2.x, bx + 20, 'dời b: a kéo dài', 1e-3); near(a.p1.x, x0, 'đầu kia của a đứng yên', 1e-3); near(len(b), bl, 'b giữ độ dài', 1e-3); good(d, 'sau dời');
  d.undo(); near(d.get(a.id).p2.x, d.get(b.id).p1.x, 'hoàn tác', 1e-6); ok(d.cons.length === 3, 'hoàn tác giữ ràng buộc'); a = d.get(a.id); b = d.get(b.id);
  run(d, 'ROTATE', [P(0, 0), 30], [a.id]); good(d, 'xoay a: giải lại'); ok(len(a) > 50, 'xoay không làm co a'); d.undo(); a = d.get(a.id); b = d.get(b.id);
  // thừa / mâu thuẫn
  let msg = run(d, 'GCVERTICAL', [at(b, (b.p1.x + b.p2.x) / 2, 30)]).join(); ok(/Không cần thêm/.test(msg) && d.cons.length === 3, 'ràng buộc thừa bị từ chối'); const s0 = JSON.stringify(d.model);
  msg = run(d, 'GCPARALLEL', [at(a, 50, 0), at(b, b.p1.x, 30)]).join(); ok(/Không thêm được/.test(msg) && JSON.stringify(d.model) === s0, 'ràng buộc mâu thuẫn: hình giữ nguyên');
  run(d, 'E', [], [b.id]); ok(d.cons.length === 1, 'xoá đối tượng bỏ ràng buộc của nó'); d.undo(); ok(d.cons.length === 3, 'hoàn tác xoá: ràng buộc trở lại');
  run(d, 'DELCONSTRAINT', [], [a.id]); ok(!d.cons, 'DELCONSTRAINT');
  // tròn: đồng tâm, bằng nhau, tiếp tuyến, thẳng hàng, song song
  d = new CAD.Doc(); const c1 = ci(d, [0, 0], 20), c2 = ci(d, [70, 10], 30), l1 = ln(d, [-50, 45], [120, 60]), c3 = ci(d, [3, 4], 8); run(d, 'GCCONCENTRIC', [at(c1, 20, 0), at(c3, 11, 4)]); ok(G.eq(c1.c, c3.c, 1e-6) && Math.abs(c3.r - 8) < 1e-6, 'đồng tâm giữ bán kính');
  run(d, 'GCEQUAL', [at(c1, 20, 0), at(c2, 100, 10)]); near(c2.r, 20, 'bằng bán kính', 1e-2); run(d, 'GCTANGENT', [at(l1, 0, 50), at(c2, 70, 30)]); good(d, 'tiếp tuyến'); run(d, 'GCTANGENT', [at(c1, 0, -20), at(l1, 0, 50)]); good(d, 'hai đường tròn cùng tiếp xúc một đường');
  const l2 = ln(d, [0, 200], [50, 220]), l3 = ln(d, [100, 260], [150, 250]); run(d, 'GCCOLLINEAR', [at(l2, 25, 210), at(l3, 120, 256)]); const u = G.sub(l2.p2, l2.p1); for (const p of [l3.p1, l3.p2]) near((u.x * (p.y - l2.p1.y) - u.y * (p.x - l2.p1.x)) / Math.hypot(u.x, u.y), 0, 'thẳng hàng'); near(len(l3), Math.hypot(50, 10), 'thẳng hàng giữ độ dài', 1e-3);
  run(d, 'GCEQUAL', [at(l2, 25, 210), at(l3, 125, 250)]); near(len(l3), Math.hypot(50, 20), 'bằng độ dài', 1e-2);
  // đối xứng, điểm trên nét, cố định
  d = new CAD.Doc(); const ax = ln(d, [0, 0], [0, 100]), sa = ln(d, [-40, 10], [-20, 80]), sb = ln(d, [50, 0], [35, 90]); run(d, 'GCSYMMETRIC', [at(sa, -30, 45), at(sb, 42, 45), at(ax, 0, 50)]); good(d, 'đối xứng'); near(ax.p1.x, 0, 'trục đứng yên', 1e-2); near(G.normAng(dir(sa) + dir(sb)), Math.PI, 'góc đối xứng', 1e-6);
  run(d, 'GCFIX', ['Object', at(ax, 0, 50)]); run(d, 'MOVE', [P(0, 0), P(15, 0)], [ax.id]); near(ax.p1.x, 0, 'cố định: dời không đi', 1e-2);
  const q = ci(d, [30, 130], 4); run(d, 'GCCOINCIDENT', ['Object', at(ax, 0, 50), at(q, 34, 130)]); near(q.c.x, ax.p1.x, 'tâm nằm trên trục', 1e-6);
  // đa tuyến: hình bình hành → chữ nhật; kéo một đỉnh vẫn là chữ nhật
  d = new CAD.Doc(); const pl = d.add({ type: 'pline', closed: true, pts: [[0, 0], [100, 6], [95, 60], [2, 52]].map(([x, y]) => ({ x, y, b: 0 })) }); run(d, 'GCHORIZONTAL', [at(pl, 50, 3)]); run(d, 'GCHORIZONTAL', [at(pl, 50, 56)]); run(d, 'GCVERTICAL', [at(pl, 98, 30)]); run(d, 'GCVERTICAL', [at(pl, 1, 30)]); good(d, 'đa tuyến thành chữ nhật'); near(E.area(pl), Math.abs((pl.pts[1].x - pl.pts[0].x) * (pl.pts[2].y - pl.pts[1].y)), 'diện tích chữ nhật', 1e-3); near(X.dof(d, pl.id), 4, 'chữ nhật còn 4 bậc tự do');
  const pv = X.preview(d, pl, E.moveGrip(E.clone(pl), 2, P(150, 90)))[0]; ok(G.dist(pv.pts[2], P(150, 90)) < 1e-2 && Math.abs(pv.pts[1].x - 150) < 1e-2 && Math.abs(pv.pts[3].y - 90) < 1e-2, 'xem trước kéo đỉnh'); ok(Math.abs(pl.pts[2].x - 150) > 1, 'xem trước không đổi bản vẽ');
  ok(d.cons.length === 4, 'đủ 4 ràng buộc');
  // cung nối trơn hai đoạn thẳng (như FILLET): tiếp tuyến ngay tại đầu nét
  d = new CAD.Doc(); const f1 = ln(d, [0, 0], [80, 0]), fa = d.add({ type: 'arc', c: P(80, 20), r: 20, a1: Math.PI * 1.5, a2: 0 }), f2 = ln(d, [100, 20], [100, 90]); run(d, 'AUTOCONSTRAIN', [], [f1.id, fa.id, f2.id]); ok(d.cons.filter((c) => c.k === 'tan').length === 2, 'góc bo: 2 tiếp tuyến'); run(d, 'MOVE', [P(0, 0), P(30, 10)], [f2.id]); good(d, 'góc bo sau khi dời'); near(Math.abs(f2.p1.x - fa.c.x), fa.r, 'góc bo vẫn tiếp xúc', 1e-6); near(fa.c.y - f1.p1.y, fa.r, 'góc bo tiếp xúc đường ngang', 1e-6);
  // cách giải khi sửa giống AutoCAD 2027 (kết quả đo bằng accoreconsole)
  { const pts = (dd) => dd.model.flatMap((e) => (e.type === 'line' ? [e.p1.x, e.p1.y, e.p2.x, e.p2.y] : [e.c.x, e.c.y, e.r])); const same = (dd, want, m) => { const v = pts(dd); ok(want.every((w, i) => Math.abs(w - v[i]) < 1e-3), m + ' — ' + v.map((q) => +q.toFixed(3)).join()); };
    const rect = () => { const dd = new CAD.Doc(), p = [[0, 0], [100, 0], [100, 60], [0, 60]]; p.forEach((q, i) => ln(dd, q, p[(i + 1) % 4])); X.auto(dd, dd.model); return dd; };
    d = rect(); run(d, 'MOVE', [P(0, 0), P(20, 0)], [d.model[1].id]); same(d, [0, 0, 120, 0, 120, 0, 120, 60, 120, 60, 0, 60, 0, 60, 0, 0], 'dời một cạnh theo phương ngang: chữ nhật rộng ra');
    d = rect(); run(d, 'MOVE', [P(0, 0), P(20, 7)], [d.model[1].id]); same(d, [20, 7, 120, 7, 120, 7, 120, 67, 120, 67, 20, 67, 20, 67, 20, 7], 'dời một cạnh chéo: cả chữ nhật tịnh tiến');
    d = new CAD.Doc(); const a1 = ln(d, [0, 0], [100, 0]), b1 = ln(d, [100, 0], [100, 60]); X.add(d, { k: 'co', r: [[a1.id, 'b'], [b1.id, 'a']] }); X.add(d, { k: 'per', r: [[a1.id, 'c'], [b1.id, 'c']] }); run(d, 'ROTATE', [P(0, 0), 30], [a1.id]); same(d, [0, 0, 86.6025, 50, 86.6025, 50, 56.6025, 101.9615], 'xoay: nét vuông góc xoay theo, giữ độ dài');
    d = new CAD.Doc(); const a2 = ln(d, [0, 0], [100, 0]), b2 = ci(d, [50, 20], 20); X.add(d, { k: 'tan', r: [[a2.id, 'c'], [b2.id, 'c']] }); run(d, 'MOVE', [P(0, 0), P(5, 10)], [a2.id]); same(d, [5, 10, 105, 10, 50, 30, 20], 'dời đường: đường tròn tiếp xúc giữ bán kính'); }
  // khoá layer: đối tượng khoá đứng yên
  d = new CAD.Doc(); const k1 = ln(d, [0, 0], [100, 0]), k2 = ln(d, [0, 20], [100, 40]); d.ensureLayer('KHOA').locked = true; k2.layer = 'KHOA'; ok(X.add(d, { k: 'par', r: [[k1.id, 'c'], [k2.id, 'c']] }) === null && k2.p2.y === 40, 'layer khoá: đối tượng kia xoay theo'); good(d, 'song song với layer khoá');
  // tự gắn
  d = new CAD.Doc(); const r1 = ln(d, [0, 0], [100, 0.01]), r2 = ln(d, [100, 0], [100.02, 60]), r3 = ln(d, [100, 60], [0, 60.01]), r4 = ln(d, [0, 60], [0, 0]), rc = ci(d, [50, 30], 10), rr = ci(d, [50, 30.01], 20); run(d, 'AUTOCONSTRAIN', [], [r1, r2, r3, r4, rc, rr].map((e) => e.id)); good(d, 'tự gắn: mọi ràng buộc thoả');
  const nk = (k) => d.cons.filter((c) => c.k === k).length; ok(nk('co') === 4 && nk('conc') === 1 && nk('par') + nk('per') + nk('hor') + nk('ver') === 4, 'tự gắn: 4 trùng điểm, 1 đồng tâm, 4 phương — ' + d.cons.map((c) => c.k).join()); near(X.dof(d, r1.id), 4, 'chữ nhật 4 nét: 4 bậc tự do');
  ok(CAD.Cons.auto(d, d.model).n === 0, 'tự gắn lần hai: không thêm');
  // cắt nét: không kéo đối tượng khác theo
  d = new CAD.Doc(); const t1 = ln(d, [0, 0], [100, 0]), t2 = ln(d, [100, 0], [100, 50]), t3 = ln(d, [60, -20], [60, 20]); X.add(d, { k: 'co', r: [[t1.id, 'b'], [t2.id, 'a']] }); X.add(d, { k: 'hor', r: [[t1.id, 'c']] }); run(d, 'TRIM', [at(t1, 80, 0)], [t3.id]); const T1 = d.get(t1.id); ok(T1 && Math.abs(T1.p2.x - 60) < 1e-6 && t2.p1.x === 100 && d.cons.length === 1, 'TRIM bỏ trùng điểm, giữ ngang');
  // lưu và đọc lại
  d = new CAD.Doc(); { const L = ln(d, [0, 0], [100, 0]), M = ln(d, [100, 0], [100, 60]), A = d.add({ type: 'arc', c: P(200, 0), r: 20, a1: 0.2, a2: 2.5 }), C = ci(d, [200, 0], 30), R = d.add({ type: 'pline', closed: true, pts: [[0, 100], [50, 100], [50, 140], [0, 140]].map(([x, y]) => ({ x, y, b: 0 })) }), Q = ln(d, [300, 0], [300, 50]), V = ln(d, [280, 0], [270, 50]), W = ln(d, [320, 0], [330, 50]);
    const T = (k, ...r) => ok(X.add(d, { k, r }) === null, 'thêm ' + k); T('co', [L.id, 'b'], [M.id, 'a']); T('per', [L.id, 'c'], [M.id, 'c']); T('hor', [L.id, 'c']); T('conc', [A.id, 'c'], [C.id, 'c']); T('fix', [L.id, 'a']); T('par', [L.id, 'c'], [R.id, 's0']); T('ver', [R.id, 'v1'], [R.id, 'v2']); T('eq', [R.id, 's0'], [M.id, 'c']); T('sym', [V.id, 'c'], [W.id, 'c'], [Q.id, 'c']); T('pc', [Q.id, 'a'], [L.id, 'c']); T('co', [M.id, 'm'], [R.id, 'v1']); }
  const key = (dd) => JSON.stringify(dd.cons.map((c) => [c.k, c.r.map(([id, s]) => dd.model.findIndex((e) => e.id === id) + s)])); const k0 = key(d);
  { const e = new CAD.Doc(); e.load(d.state()); ok(key(e) === k0, 'state() giữ ràng buộc'); }
  { const e = new CAD.Doc(); CAD.DXF.load(e, CAD.DXF.save(d)); ok(e.cons && key(e) === k0, 'DXF 2018 giữ ràng buộc'); good(e, 'DXF: hình khớp ràng buộc'); }
  for (const v of ['AC1015', 'AC1018', 'AC1024', 'AC1027', 'AC1032']) { const e = new CAD.Doc(); CAD.DXF.load(e, CAD.DWG.write(d, { version: v })); ok(e.cons && key(e) === k0, 'DWG ' + v + ' giữ ràng buộc — ' + (e.cons ? key(e) + ' ≠ ' + k0 : 'mất')); }
  CAD.DXF.save(d, { version: 'R12' }); ok(CAD.DXF.lastWarnings.some((w) => /ràng buộc/.test(w)), 'R12: báo không lưu được ràng buộc');
}

console.log('— Ràng buộc kích thước trong khối, đổi tham số ở tham chiếu');
{
  const X = CAD.Cons, B = CAD.Blocks, P = (x, y) => ({ x, y }), at = (e, x, y) => ({ id: e.id, pt: P(x, y) }), size = (e, d) => { const b = CAD.E.bbox(e, d); return [b.maxx - b.minx, b.maxy - b.miny].map((v) => +v.toFixed(6)).join('x'); };
  const V = (m) => (n) => m[n]; ok(X.evalExpr('2*(a+3)^2/-4', V({ A: 1 })) === -8 && Math.abs(X.evalExpr('sin(30)+sqrt(4)', V({})) - 2.5) < 1e-12 && X.evalExpr('a+', V({ A: 1 })) === null && X.evalExpr('b', V({})) === null, 'biểu thức tham số');
  ok(X.varValues({ vars: [{ n: 'a', x: 'b', v: 1 }, { n: 'b', x: 'A', v: 1 }] }) === null, 'biến gọi vòng bị từ chối');
  const d = new CAD.Doc(); CAD.curDoc = d; const ids = [[0, 0, 100, 0], [100, 0, 100, 60], [100, 60, 0, 60], [0, 60, 0, 0]].map(([a, b, c, e]) => d.add({ type: 'line', p1: P(a, b), p2: P(c, e) }).id); const ci = d.add({ type: 'circle', c: P(50, 30), r: 10 }).id;
  run(d, 'AUTOCONSTRAIN', [], ids); run(d, 'BLOCK', ['KT', P(0, 0)], [...ids, ci]); ok(/BEDIT hoặc REFEDIT/.test(run(d, 'BTABLE', []).join()), 'ngoài phiên sửa khối: báo dùng BEDIT hoặc REFEDIT');
  run(d, 'BEDIT', ['KT']); const [a, b, c, e, k] = d.model; let ms = run(d, 'DCLINEAR', [at(a, 1, 0), at(a, 99, 0), 'Rong=120', 'Yes']).join(); ok(/Đã thêm kích thước Rong/.test(ms), 'DCLINEAR — ' + ms); near(d.get(a.id).p2.x, 120, 'kích thước ngang kéo hình tới 120', 1e-6);
  run(d, 'DCLINEAR', [at(e, 0, 59), at(e, 0, 1), 'Cao = Rong/2', 'No']); near(Math.abs(d.get(e.id).p1.y - d.get(e.id).p2.y), 60, 'chiều cao theo biểu thức', 1e-6); ms = run(d, 'DCRADIUS', [at(k, 60, 30), '', 'Yes']).join(); ok(X.cpOf(d).vars.length === 3 && X.cpOf(d).vars[2].n === 'rad1', 'tên tự đặt rad1 — ' + ms);
  ok(/đã xác định/.test(run(d, 'DCALIGNED', [at(c, 1, 60), at(c, 119, 60), 'z=5', 'Yes']).join()), 'kích thước thừa bị từ chối'); run(d, 'PARAMETERS', ['Rong', 'Value', '160']); near(d.get(a.id).p2.x - d.get(a.id).p1.x, 160, 'PARAMETERS đổi giá trị', 1e-6); near(X.cpOf(d).vars[1].v, 80, 'biểu thức tính lại');
  d.undo(); near(d.get(a.id).p2.x - d.get(a.id).p1.x, 120, 'hoàn tác đổi giá trị', 1e-6); d.redo(); run(d, 'PARAMETERS', ['Rong', 'Rename', 'W']); ok(X.cpOf(d).vars[0].n === 'W' && X.cpOf(d).vars[1].x === 'W/2' && d.cons.some((q) => q.n === 'W'), 'đổi tên cập nhật biểu thức'); ok(/vòng/.test(run(d, 'PARAMETERS', ['W', 'Value', 'Cao*2']).join()), 'biểu thức vòng bị từ chối'); run(d, 'PARAMETERS', ['W', 'List', '100; 160; 200']);
  run(d, 'BCLOSE', ['Save']); const K = d.blocks.KT; ok(K.dyn.cp.vars.map((q) => q.n + (q.id == null ? '-' : '+')).join() === 'W+,Cao-,rad1+' && B.isDyn(K), 'lưu tham số vào khối');
  const e1 = d.model.find((x) => x.type === 'insert'), e2 = d.add({ type: 'insert', name: 'KT', p: P(500, 0), sx: 1, sy: 1, rot: 0 }); run(d, 'DYNPROP', [at(e2, 500, 0), 'Dimension', 'W', 200], [e2.id]); ok(size(e2, d) === '200x100' && size(e1, d) === '160x80', 'DYNPROP: chỉ tham chiếu này đổi, chiều cao theo biểu thức — ' + size(e2, d) + ' ' + size(e1, d));
  ok(/danh sách/.test(B.setCp(e2, d, { W: 130 })) && /Không có/.test(B.setCp(e2, d, { Cao: 5 })) && B.setCp(e2, d, { rad1: 25 }) === null && size(e2, d) === '200x100', 'chỉ nhận giá trị trong danh sách, tham số ẩn không đổi được'); ok(B.setCp(e2, d, { rad1: -3 }) !== null && e2.dyn.cv.rad1 === 25, 'giá trị không giải được: giữ nguyên');
  const both = (x, tag) => { const q = new CAD.Doc(); CAD.curDoc = q; CAD.DXF.load(q, x); const L = q.model.filter((z) => z.type === 'insert'); ok(L.length === 2 && size(L[0], q) === '160x80' && size(L[1], q) === '200x100' && q.blocks.KT.dyn.cp.vars[1].x === 'W/2' && q.blocks.KT.cons.length === K.cons.length && B.cpVals(B.cpRef(L[1], q), L[1]).get('RAD1') === 25, tag + ': đọc lại tham số và ràng buộc'); ok(B.setCp(L[1], q, { W: 100, rad1: 10 }) === null && size(L[1], q) === '100x50', tag + ': đổi tiếp được'); CAD.curDoc = d; return q; };
  const x18 = CAD.DXF.save(d); both(x18, 'DXF 2018'); both(CAD.DXF.save(d, { version: 'R12' }), 'DXF R12'); for (const v of ['AC1015', 'AC1021', 'AC1032']) both(CAD.DWG.write(d, { version: v }), 'DWG ' + v);
  ok(/BLOCKHORIZONTALCONSTRAINTPARAMETER/.test(x18) && /BLOCKRADIALCONSTRAINTPARAMETER/.test(x18) && (x18.match(/\nACDBASSOC2DCONSTRAINTGROUP\r?\n *5\r?\n/g) || []).length === 2, 'ghi nút tham số và mạng của cả khối *U');
  { // như tệp do AutoCAD lưu: bỏ XDATA của CADIQQ, tham chiếu nằm ở khối *U
    const raw = x18.replace(/1001\r?\nCADIQQ\r?\n(1000\r?\n.*\r?\n)+/g, ''), q = new CAD.Doc(); CAD.curDoc = q; CAD.DXF.load(q, raw); const L = q.model.filter((z) => z.type === 'insert'), u = L.find((z) => z.name[0] === '*'); ok(u && B.cpRef(u, q) && B.cpRef(u, q).cv.W === 200, 'khối *U: nhận ra giá trị tham số'); const g0 = q.blocks.KT.xg;
    ok(u && B.setCp(u, q, { W: 100, rad1: 10 }) === null && u.name === 'KT' && size(u, q) === '100x50', 'khối *U: đổi giá trị thì giải lại từ định nghĩa'); const y = CAD.DXF.save(q), z = new CAD.Doc(); CAD.curDoc = z; CAD.DXF.load(z, y); const M = z.model.filter((s) => s.type === 'insert').find((s) => B.cpRef(s, z) && B.cpRef(s, z).cv.W === 100); ok(!!g0 && M && size(M, z) === '100x50', 'ghi lại giá trị mới vào đồ thị giữ nguyên'); CAD.curDoc = d;
  }
  run(d, 'X', [], [e2.id]); ok(!(d.cons || []).some(X.isDim), 'phá vỡ khối bỏ ràng buộc kích thước'); d.undo(); run(d, 'BEDIT', ['KT']); run(d, 'E', [], [d.model[4].id]); run(d, 'BCLOSE', ['Save']); ok(d.blocks.KT.dyn.cp.vars.length === 2, 'xoá đường tròn: bỏ tham số của nó');
  { // hành động kéo giãn của khối động kéo theo đối tượng có ràng buộc hình học
    const q = new CAD.Doc(); CAD.curDoc = q; q.blocks.KG = { name: 'KG', base: P(0, 0), ents: [{ type: 'line', bk: 'a', p1: P(0, 0), p2: P(100, 0), layer: '0' }, { type: 'line', bk: 'b', p1: P(100, 0), p2: P(100, 50), layer: '0' }], cons: [{ k: 'co', r: [['a', 'b'], ['b', 'a']] }, { k: 'ver', r: [['b', 'c']] }], dyn: { stretch: { p1: P(0, 0), p2: P(100, 0), frame: { minx: 90, maxx: 110, miny: -5, maxy: 5 }, sel: ['a'] } } };
    const z = q.add({ type: 'insert', name: 'KG', p: P(0, 0), sx: 1, sy: 1, rot: 0, dyn: { dist: 150 } }), L = B.dynEnts(q.blocks.KG, z, q); near(L[0].p2.x, 150, 'kéo giãn tham số'); near(L[1].p1.x, 150, 'ràng buộc giải lại: cạnh đứng đi theo', 1e-6); near(L[1].p2.x, 150, 'cạnh đứng vẫn thẳng đứng', 1e-6); CAD.curDoc = d;
  }
}
/* ---------- Khối: grip tham số kích thước, bảng thuộc tính (BTABLE), sửa định nghĩa giữ tham chiếu *U ---------- */
{
  const X = CAD.Cons, B = CAD.Blocks, d = new CAD.Doc(); CAD.curDoc = d; const P = (x, y) => ({ x, y }); d.blocks.KG = { name: 'KG', base: P(0, 0), ents: [] }; B.beginBedit(d, 'KG');
  const L = (a, b, c, e) => d.add({ type: 'line', layer: '0', p1: P(a, b), p2: P(c, e) }).id, a = L(0, 0, 100, 0), b = L(100, 0, 100, 60), c = L(100, 60, 0, 60), e = L(0, 60, 0, 0), o = d.add({ type: 'circle', layer: '0', c: P(50, 30), r: 10 }).id;
  for (const [k, ...r] of [['co', [a, 'b'], [b, 'a']], ['co', [b, 'b'], [c, 'a']], ['co', [c, 'b'], [e, 'a']], ['co', [e, 'b'], [a, 'a']], ['hor', [a, 'c']], ['ver', [b, 'c']], ['hor', [c, 'c']], ['ver', [e, 'c']]]) X.add(d, { k, r });
  ok(X.addDim(d, { k: 'dh', r: [[a, 'a'], [a, 'b']] }, { n: 'Rong', x: '100' }) === null && X.addDim(d, { k: 'dv', r: [[e, 'b'], [e, 'a']] }, { n: 'Cao', x: '60' }) === null && X.addDim(d, { k: 'dr', r: [[o, 'c']] }, { n: 'Bk', x: '10' }) === null, 'đặt ba kích thước'); ok(X.cpOf(d).vars.every((q) => q.g === 2), 'kích thước hiện ở tham chiếu có grip cuối');
  run(d, 'PARAMETERS', ['Rong', 'Grip', 'Both']); ok(X.cpOf(d).vars[0].g === 3, 'PARAMETERS Grip Both'); ok(X.addText(d, 'Ten', 'A') === null && /đã có/.test(X.addText(d, 'ten', 'A')), 'thêm tham số chữ');
  ok(/trùng/.test(X.setTable(d, { cols: ['Rong', 'Rong'], rows: [[1, 2]] })) && /phải là số/.test(X.setTable(d, { cols: ['Rong'], rows: [['x']] })) && /dòng trùng/.test(X.setTable(d, { cols: ['Rong'], rows: [[5], ['5']] })) && /không phải tham số/.test(X.setTable(d, { cols: ['Zz'], rows: [[5]] })), 'bảng sai bị từ chối'); ok(X.checkTable(d, { cols: ['Rong'], rows: [[100], [-5]] }).bad.join() === '2', 'báo dòng không giải được');
  run(d, 'BTABLE', [P(0, -20), 'Yes', 'Ten; Rong; Cao', 'A;100;60', 'B;150;80', 'C;200;90', '']); const T0 = X.cpOf(d).table; ok(T0 && T0.rows.length === 3 && T0.rows[1][1] === 150 && T0.gp.y === -20, 'BTABLE tạo bảng');
  run(d, 'PARAMETERS', ['Rong', 'Rename', 'W']); ok(X.cpOf(d).table.cols.join() === 'Ten,W,Cao', 'đổi tên tham số cập nhật cột của bảng'); B.endEdit(d, true);
  const i1 = d.add({ type: 'insert', layer: '0', name: 'KG', p: P(0, 0), sx: 1, sy: 1, rot: 0 }), i2 = d.add({ type: 'insert', layer: '0', name: 'KG', p: P(500, 0), sx: 2, sy: 2, rot: 0 }), G1 = (x) => E.gripInfo(x, d), at = (x, n, end) => G1(x).findIndex((q) => q.k === 'cp' && q.g.q.n === n && q.g.end === end), w = (x) => { const q = E.bbox(x, d); return [q.minx, q.maxx, q.maxy - q.miny]; };
  ok(G1(i1).filter((q) => q.k === 'cp').length === 4 && G1(i1).some((q) => q.k === 'cpt'), 'tham chiếu có 4 grip kích thước và grip bảng'); E.moveGrip(i1, at(i1, 'W', true), P(140, 5), d); near(w(i1)[1], 150, 'kéo grip cuối: nhận giá trị gần nhất trong bảng', 1e-6); near(w(i1)[2], 80, 'cả dòng của bảng đổi theo', 1e-6);
  E.moveGrip(i2, at(i2, 'W', false), P(290, 0), d); near(w(i2)[1], 700, 'kéo grip đầu: điểm cuối đứng yên', 1e-6); near(w(i2)[0], 300, 'kéo grip đầu: điểm đầu đi theo', 1e-6); E.moveGrip(i1, at(i1, 'Bk', true), P(50, 46), d); near(B.cpVals(B.cpRef(i1, d), i1).get('BK'), 16, 'kéo grip bán kính', 1e-6);
  ok(E.gripClick(i1, G1(i1).findIndex((q) => q.k === 'cpt'), d) === 'cpt', 'grip bảng bấm là chọn'); const vals = (doc) => doc.model.map((x) => { const R = B.cpRef(x, doc); return B.cpRow(R, x) + ':' + E.gripInfo(x, doc).filter((q) => /^cp/.test(q.k)).length; }).join(' ');
  const dx = CAD.DXF.save(d), v0 = vals(d); { const r = new CAD.Doc(); CAD.DXF.load(r, dx); CAD.curDoc = r; ok(vals(r) === v0, 'DXF giữ grip, bảng: ' + vals(r)); const q = r.blocks.KG.dyn.cp; ok(q.table.gp && q.vars.find((z) => z.n === 'W').g === 3, 'DXF đọc lại grip hai đầu và vị trí bảng'); }
  { // khối *U có đối tượng riêng: ràng buộc của *U không được trỏ vào hình của định nghĩa
    const R = []; let c = null; const T = dx.split(/\r?\n/); for (let i = 0; i + 1 < T.length; i += 2) { if (+T[i] === 0) R.push((c = { t: T[i + 1], g: [] })); else if (c) c.g.push([+T[i], T[i + 1]]); } const seen = new Map(); let bad = 0, n = 0;
    for (const r of R) if (r.t === 'ACDBASSOCGEOMDEPENDENCY') { n++; const own = r.g.find((q) => q[0] === 330)[1], ent = r.g.filter((q) => q[0] === 330)[1][1]; if (seen.has(ent) && seen.get(ent) !== own) bad++; seen.set(ent, own); } ok(n > 9 && !bad, 'mỗi mạng ràng buộc có đối tượng riêng');
    ok(R.filter((r) => r.t === 'BLOCKLINEARGRIP').length === 4 && R.filter((r) => r.t === 'BLOCKPROPERTIESTABLEGRIP').length === 1 && R.filter((r) => r.t === 'BLOCKPROPERTIESTABLE').length === 1, 'DXF có bản ghi grip và bảng'); }
  { // tệp mở lại: tham chiếu là khối *U; sửa định nghĩa thì theo hình mới, giữ giá trị
    const r = new CAD.Doc(); CAD.DXF.load(r, dx); CAD.curDoc = r; const q = r.model[1]; for (const x of r.model) delete r.blocks.KG.xg; B.beginBedit(r, 'KG'); r.add({ type: 'line', layer: '0', p1: P(0, 200), p2: P(100, 200) }); B.endEdit(r, true); ok(vals(r) === v0, 'sửa định nghĩa: tham chiếu giữ dòng của bảng'); near(E.bbox(q, r).maxy, 400, 'tham chiếu theo hình mới', 1e-6); }
  CAD.curDoc = d;
}
console.log('— Ràng buộc trong định nghĩa khối');
{
  const X = CAD.Cons, P = (x, y) => ({ x, y }), at = (e, x, y) => ({ id: e.id, pt: P(x, y) }); const ang = (e) => G.ang(e.p1, e.p2), ks = (o) => (o.cons || []).map((c) => c.k).join();
  const mk = () => { // L vuông góc có góc trùng điểm + đường tròn, thêm một đoạn ngoài khối
    const d = new CAD.Doc(); CAD.curDoc = d; const a = d.add({ type: 'line', p1: P(0, 0), p2: P(100, 0) }), b = d.add({ type: 'line', p1: P(100, 0), p2: P(100, 60) }), c = d.add({ type: 'circle', c: P(50, 30), r: 10 }), o = d.add({ type: 'line', p1: P(0, 200), p2: P(80, 200) });
    X.add(d, { k: 'hor', r: [[a.id, 'c']] }); X.add(d, { k: 'co', r: [[a.id, 'b'], [b.id, 'a']] }); X.add(d, { k: 'per', r: [[a.id, 'c'], [b.id, 'c']] }); X.add(d, { k: 'hor', r: [[o.id, 'c']] }); return { d, a, b, c, o };
  };
  { // BLOCK: ràng buộc đi theo vào khối
    const { d, a, b, c, o } = mk(); run(d, 'BLOCK', ['KC', P(0, 0)], [a.id, b.id, c.id]); ok(ks(d.blocks.KC) === 'hor,co,per' && ks(d) === 'hor' && d.cons[0].r[0][0] === o.id, 'BLOCK: ràng buộc vào khối — ' + ks(d.blocks.KC) + ' / ' + ks(d));
    ok(d.blocks.KC.cons.every((q) => q.r.every((r) => d.blocks.KC.ents.some((e) => e.bk === r[0]))), 'ràng buộc trỏ theo khoá bk'); d.undo(); ok(ks(d) === 'hor,co,per,hor' && !d.blocks.KC, 'hoàn tác BLOCK'); d.redo(); ok(ks(d.blocks.KC) === 'hor,co,per', 'làm lại BLOCK');
    // BEDIT: sửa thì giải lại, thêm ràng buộc, lưu
    run(d, 'BEDIT', ['KC']); ok(ks(d) === 'hor,co,per' && near(X.error(d), 0, 'mở BEDIT: ràng buộc của khối') === undefined, 'BEDIT thấy ràng buộc của khối'); const [A, B0, C0] = d.model;
    run(d, 'MOVE', [P(0, 0), P(25, 0)], [B0.id]); near(d.get(A.id).p2.x, 125, 'BEDIT: dời cạnh, cạnh kia kéo dài'); near(X.error(d), 0, 'BEDIT: thoả ràng buộc', 1e-6);
    run(d, 'GCTANGENT', [at(A, 50, 0), at(C0, 50, 20)]); ok(ks(d) === 'hor,co,per,tan', 'BEDIT: thêm tiếp tuyến'); near(d.get(C0.id).c.y, d.get(C0.id).r, 'BEDIT: đường tròn tiếp xúc', 1e-6);
    d.undo(); ok(ks(d) === 'hor,co,per' && d.edit, 'hoàn tác trong BEDIT'); d.redo(); ok(ks(d) === 'hor,co,per,tan', 'làm lại trong BEDIT');
    const ms = run(d, 'BCLOSE', ['Save']).join(); ok(/Đã lưu/.test(ms) && !/huỷ|đã bỏ/.test(ms), 'BCLOSE chỉ báo đã lưu — ' + ms); ok(ks(d.blocks.KC) === 'hor,co,per,tan' && ks(d) === 'hor' && d.cons[0].r[0][0] === o.id && !d.edit, 'BCLOSE: lưu vào khối, bản vẽ giữ ràng buộc riêng'); near(d.blocks.KC.ents[0].p2.x, 125, 'hình khối đã sửa');
    d.undo(); ok(d.edit && ks(d) === 'hor,co,per,tan', 'hoàn tác BCLOSE: trở lại phiên sửa'); ok(/Đã huỷ/.test(run(d, 'BCLOSE', ['Discard']).join()), 'BCLOSE báo đã huỷ'); ok(ks(d.blocks.KC) === 'hor,co,per' && ks(d) === 'hor', 'huỷ: khối như cũ');
    run(d, 'BEDIT', ['KC']); run(d, 'E', [], [d.model[1].id]); run(d, 'BCLOSE', ['Save']); ok(ks(d.blocks.KC) === 'hor', 'xoá đối tượng trong khối bỏ ràng buộc của nó');
    run(d, 'BEDIT', ['KC']); run(d, 'DELCONSTRAINT', [], [d.model[0].id]); run(d, 'BCLOSE', ['Save']); ok(!d.blocks.KC.cons, 'DELCONSTRAINT trong khối'); run(d, 'BEDIT', ['KC']); run(d, 'AUTOCONSTRAIN', [], d.model.map((e) => e.id)); run(d, 'BCLOSE', ['Save']); ok(ks(d.blocks.KC).includes('hor'), 'AUTOCONSTRAIN trong khối');
  }
  const ins = (o) => { const q = mk(); run(q.d, 'BLOCK', ['KC', P(0, 0)], [q.a.id, q.b.id, q.c.id]); const e = q.d.model.find((x) => x.type === 'insert'); Object.assign(e, o); return Object.assign(q, { e }); };
  { // phá vỡ khối xoay 30°: ngang theo hệ trục của khối, như AutoCAD
    const { d, e } = ins({ p: P(300, 0), rot: Math.PI / 6 }); run(d, 'X', [], [e.id]); ok(ks(d) === 'hor,hor,co,per', 'EXPLODE chép ràng buộc — ' + ks(d)); near(d.cons[1].a, Math.PI / 6, 'ngang theo hệ trục xoay 30°'); near(X.error(d), 0, 'phá vỡ: thoả ràng buộc', 1e-6);
    const L = d.get(d.cons[1].r[0][0]), b = d.get(d.cons[3].r[1][0]); run(d, 'MOVE', [P(0, 0), P(10, 0)], [b.id]); near(ang(d.get(L.id)), Math.PI / 6, 'kéo cạnh: vẫn giữ phương 30°'); near(X.error(d), 0, 'kéo cạnh: thoả', 1e-6);
    const q = new CAD.Doc(); CAD.DXF.load(q, CAD.DXF.save(d)); ok(ks(q) === ks(d), 'DXF giữ ràng buộc hệ trục xoay'); near(q.cons[1].a, Math.PI / 6, 'DXF giữ góc hệ trục', 1e-8);
    const z = ins({ rot: Math.PI / 2 }); run(z.d, 'X', [], [z.e.id]); ok(ks(z.d) === 'hor,ver,co,per' && z.d.cons[1].a == null, 'xoay 90°: ngang thành đứng');
    const y = ins({ sx: 2, rot: 0.3 }); run(y.d, 'X', [], [y.e.id]); near(X.error(y.d), 0, 'tỉ lệ lệch: chỉ giữ ràng buộc còn đúng', 1e-6);
  }
  { // REFEDIT ở tham chiếu xoay, lật
    const { d, e, o } = ins({ p: P(300, 0), rot: Math.PI / 6, sx: -1 }); run(d, 'REFEDIT', [at(e, 300, 0)]); ok(ks(d) === 'hor,hor,co,per', 'REFEDIT: có ràng buộc của khối — ' + ks(d)); near(X.error(d), 0, 'REFEDIT: thoả', 1e-6); const w = CAD.Blocks.refWorking(d);
    const s0 = ks(d), m = run(d, 'GCPARALLEL', [at(o, 40, 200), at(w[0], 0, 0)]).join(); ok(/đang sửa/.test(m) && ks(d) === s0, 'REFEDIT: không nối với đối tượng ngoài khối');
    run(d, 'MOVE', [P(0, 0), P(30, 5)], [w[1].id]); near(X.error(d), 0, 'REFEDIT: sửa thì giải lại', 1e-6); run(d, 'REFCLOSE', ['Save']); const K = d.blocks.KC; ok(ks(K) === 'hor,co,per' && K.cons[0].a == null && ks(d) === 'hor', 'REFCLOSE: về hệ trục của khối — ' + JSON.stringify(K.cons)); near(K.ents[0].p2.y, K.ents[0].p1.y, 'cạnh vẫn ngang trong khối');
    const u = ins({ sx: 2, rot: 0.2 }); run(u.d, 'REFEDIT', [at(u.e, 0, 0)]); run(u.d, 'REFCLOSE', ['Save']); ok(ks(u.d.blocks.KC).split(',').sort().join() === 'co,hor,per', 'tỉ lệ lệch: không sửa thì không mất ràng buộc — ' + ks(u.d.blocks.KC));
  }
  { // WBLOCK, lưu và đọc lại
    const { d, a, b, o } = mk(); const w1 = CAD.Blocks.wblockDoc(d, { ents: [a, b], base: P(5, 5) }); ok(ks(w1) === 'hor,co,per' && X.error(w1) < 1e-6, 'WBLOCK đối tượng: kèm ràng buộc');
    run(d, 'BLOCK', ['KC', P(0, 0)], [a.id, b.id]); d.blocks.KC.ents.push({ type: 'pline', closed: true, layer: '0', bk: 'pp', pts: [[0, 0], [10, 0], [10, 8], [0, 8]].map(([x, y]) => ({ x, y, b: 0 })) }); d.blocks.KC.cons.push({ k: 'par', r: [['pp', 's0'], ['pp', 's2']] });
    const w2 = CAD.Blocks.wblockDoc(d, { block: 'KC' }); ok(ks(w2) === 'hor,co,per,par', 'WBLOCK khối: kèm ràng buộc');
    d.blocks.KV = E.clone(d.blocks.KC); d.blocks.KV.name = 'KV'; d.blocks.KV.dyn = { flip: { p1: P(0, 0), p2: P(0, 50) } }; d.blocks.KU = E.clone(d.blocks.KC); d.blocks.KU.name = 'KU'; d.blocks.KU.dyn = { user: [{ name: 'Rong', t: 'dist', v: 12.5 }] };
    const key = (B0) => JSON.stringify(B0.cons.map((c) => [c.k, c.r.map(([k, s]) => B0.ents.findIndex((e) => e.bk === k) + s)])), k0 = key(d.blocks.KC); d.add({ type: 'insert', name: 'KV', p: P(0, 300), sx: 1, sy: 1, rot: 0, dyn: { flip: true } });
    for (const v of ['DXF', 'AC1015', 'AC1021', 'AC1032']) { const e = new CAD.Doc(); CAD.DXF.load(e, v === 'DXF' ? CAD.DXF.save(d) : CAD.DWG.write(d, { version: v })); for (const n of ['KC', 'KV', 'KU']) ok(e.blocks[n].cons && key(e.blocks[n]) === k0, v + ' giữ ràng buộc trong khối ' + n); ok(ks(e) === 'hor', v + ': ràng buộc của bản vẽ'); }
    CAD.DXF.save(d, { version: 'R12' }); ok(CAD.DXF.lastWarnings.some((x) => /ràng buộc.*\(13\)/.test(x)), 'R12: báo cả ràng buộc trong khối — ' + CAD.DXF.lastWarnings.join());
    const g = CAD.Blocks.geomSig(d.blocks.KC); d.blocks.KC.cons.pop(); ok(CAD.Blocks.geomSig(d.blocks.KC) !== g, 'đổi ràng buộc: dấu vết định nghĩa đổi');
  }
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
    ok(d5.model.length === 1 && op.pts.length === 4 && G.eq(op.pts[2], { x: 60, y: 0 }, 1e-9) && G.eq(op.pts[3], ln.p2, 1e-9), 'FILLET R0: cạnh cuối đa tuyến hở + đoạn thẳng thành một đa tuyến (như AutoCAD 2027)');
    // cạnh là cung nửa đường tròn nối trơn: báo lỗi, không sửa
    const d6 = new CAD.Doc(); const sl = d6.add({ type: 'pline', pts: [{ x: 0, y: 0, b: 0 }, { x: 10, y: 0, b: 1 }, { x: 10, y: 10, b: 0 }, { x: 0, y: 10, b: 1 }], closed: true });
    const pr = run(d6, 'F', ['Radius', 2, { id: sl.id, pt: { x: 15, y: 5 } }, { id: sl.id, pt: { x: 5, y: 0 } }]); ok(sl.pts.length === 4 && pr.some((x) => /nối trơn/.test(x)), 'FILLET chỗ nối trơn: báo lỗi');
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
  { // MLINE (đường đôi, kiểu qua 340 → MLINESTYLE trong OBJECTS) và WIPEOUT (vùng che, khung ảnh 1×1, y đường cắt lật)
    const dx = pairs([[0, 'SECTION'], [2, 'HEADER'], [0, 'ENDSEC'], [0, 'SECTION'], [2, 'ENTITIES'],
      [0, 'MLINE'], [5, 'A1'], [8, 'W'], [2, 'T'], [340, 'B1'], [40, 2], [70, 1], [71, 1], [72, 2], [73, 2], [10, 0], [20, 0],
      [11, 0], [21, 0], [12, 1], [22, 0], [13, 0], [23, 1], [74, 2], [41, 1], [41, 0], [75, 0], [74, 2], [41, -1], [41, 0], [75, 0],
      [11, 10], [21, 0], [12, 1], [22, 0], [13, 0], [23, 1], [74, 2], [41, 1], [41, 0], [75, 0], [74, 2], [41, -1], [41, 0], [75, 0],
      [0, 'WIPEOUT'], [5, 'A2'], [8, 'W'], [10, 0], [20, 0], [11, 4], [21, 0], [12, 0], [22, 2], [13, 1], [23, 1], [71, 2], [91, 5],
      [14, -0.5], [24, 0.5], [14, 0.5], [24, 0.5], [14, 0.5], [24, 0], [14, -0.5], [24, 0], [14, -0.5], [24, 0.5],
      [0, 'ENDSEC'], [0, 'SECTION'], [2, 'OBJECTS'],
      [0, 'MLINESTYLE'], [5, 'B1'], [2, 'T'], [70, 272], [62, 256], [51, 90], [52, 90], [71, 2], [49, 0.5], [62, 1], [6, 'BYLAYER'], [49, -0.5], [62, 256], [6, 'HIDDEN'],
      [0, 'WIPEOUTVARIABLES'], [5, 'B2'], [70, 0], [0, 'ENDSEC'], [0, 'EOF']]);
    const dm = new CAD.Doc(); const sm = CAD.DXF.load(dm, dx);
    const mi = dm.entities.find((e) => e.type === 'insert'); const B = mi && dm.blocks[mi.name];
    const pl = B ? B.ents.filter((e) => e.type === 'pline') : [];
    ok(!sm.unsupported.MLINE && pl.length === 2 && Math.abs(pl[0].pts[0].y - 1) < 1e-9 && Math.abs(pl[1].pts[1].x - 10) < 1e-9 && pl[0].color === 1 && pl[1].lt === 'HIDDEN', 'MLINE → khối: 2 đường lệch ±1, màu/nét theo kiểu');
    ok(B && B.ents.filter((e) => e.type === 'line').length === 2, 'MLINE: nắp vuông đầu và cuối (cờ 16 + 256)');
    const wp = dm.entities.find((e) => e.wipe);
    ok(!sm.unsupported.WIPEOUT && wp && wp.loops[0].length === 4 && Math.abs(Math.max(...wp.loops[0].map((q) => q.x)) - 4) < 1e-9 && Math.abs(Math.min(...wp.loops[0].map((q) => q.y)) - 0) < 1e-9 && Math.abs(Math.max(...wp.loops[0].map((q) => q.y)) - 1) < 1e-9, 'WIPEOUT → vùng che: góc ảnh, y lật, bỏ đỉnh lặp');
    ok(dm.wipeFrame === 0, 'WIPEOUTVARIABLES 70 → khung vùng che');
    const out = CAD.DXF.save2018(dm); ok(typeof out === 'string' && /MLINE|INSERT/.test(out) && !/\nHATCH\r?\n/.test(out), 'lưu DXF: vùng che không thành mặt cắt đặc');
  }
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
  // Dò biên bằng Rust (hb.rs) trùng từng bit bản JS; dò theo khung quanh điểm trùng kết quả dò cả bản vẽ; quá nhiều nét thì dừng
  if (CAD.GL.GLK.ex && CAD.GL.GLK.ex.hb_find) {
    let seed = 7; const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 2147483648);
    const dr = new CAD.Doc();
    for (let gx = 0; gx < 6; gx++) for (let gy = 0; gy < 6; gy++) { // ô lưới: khung + đường cắt + tròn/cung/đa tuyến bo ngẫu nhiên
      const x0 = gx * 100, y0 = gy * 100, R = () => ({ x: x0 + rnd() * 100, y: y0 + rnd() * 100 });
      dr.add({ type: 'pline', pts: [{ x: x0, y: y0, b: 0 }, { x: x0 + 100, y: y0, b: 0 }, { x: x0 + 100, y: y0 + 100, b: 0 }, { x: x0, y: y0 + 100, b: 0 }], closed: true });
      for (let k = 0; k < 3; k++) dr.add({ type: 'line', p1: R(), p2: R() });
      dr.add({ type: 'circle', c: R(), r: 5 + rnd() * 30 });
      const c = R(); dr.add({ type: 'arc', c, r: 10 + rnd() * 30, a1: rnd() * 6, a2: rnd() * 6 });
      dr.add({ type: 'pline', pts: [R(), R(), R()].map((p) => ({ x: p.x, y: p.y, b: rnd() - 0.5 })), closed: rnd() < 0.5 });
    }
    dr.add({ type: 'line', p1: { x: -50, y: 300 }, p2: { x: 650, y: 310 } }); // đường dài cắt qua nhiều ô
    const HB = H.findBoundary, key = (r) => (r ? JSON.stringify([r.loops, r.src, r.outer, r.area]) : 'null');
    let same = 0, found = 0, win = 0; const N = 60;
    for (let i = 0; i < N; i++) {
      const p = { x: rnd() * 600, y: rnd() * 600 };
      HB.noWindow = true; HB.rs = false; const a = HB(dr, p, dr.entities);
      HB.rs = true; const b = HB(dr, p, dr.entities); HB.noWindow = false; const c = HB(dr, p, dr.entities);
      if (key(a) === key(b)) same++; if (key(a) === key(c)) win++; if (a) found++;
      if (a && i < 6) { const o = HB(dr, p, dr.entities, { outer: a.outer }); HB.rs = false; const o2 = HB(dr, p, dr.entities, { outer: a.outer }); HB.rs = true; ok(key(o) === key(o2), 'dò biên Rust có đối tượng bao ngoài cũ: như JS'); }
    }
    ok(same === N && found > 30, `dò biên Rust trùng JS từng bit: ${same}/${N} (có vùng: ${found})`);
    ok(win === N, `dò theo khung quanh điểm = dò cả bản vẽ: ${win}/${N}`);
    const M = [HB.MAXP, HB.MAXP_RS]; HB.MAXP = HB.MAXP_RS = 50; ok(HB(dr, { x: 50, y: 50 }, dr.entities) === null && HB.tooBig > 50, 'quá nhiều nét: dừng và báo số nét'); [HB.MAXP, HB.MAXP_RS] = M;
  }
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
  ok(dv('t6', 20) === null && dv('H7', 4000) === null && dv('A11', 600) === null && dv('v6', 10) === null && dv('cd7', 12) === null && dv('Q7', 10) === null && dv('Za7', 10) === null, 'ngoài bảng / không định nghĩa → null');
  // Mở rộng đến 3150 mm và các miền a, b, cd, v…zc (đối chiếu bảng ISO 286-2:1988)
  eq(dv('D9', 600), [435, 260], 'D9 Ø600'); eq(dv('E8', 3000), [620, 290], 'E8 Ø3000'); eq(dv('A11', 100), [600, 380], 'A11 Ø100');
  eq(dv('B12', 450), [1390, 760], 'B12 Ø450'); eq(dv('C13', 40), [510, 120], 'C13 Ø40'); eq(dv('CD7', 5), [58, 46], 'CD7 Ø5');
  eq(dv('a11', 100), [-380, -600], 'a11 Ø100'); eq(dv('h7', 3150), [0, -210], 'h7 Ø3150'); eq(dv('H11', 1100), [660, 0], 'H11 Ø1100');
  eq(dv('s6', 600), [354, 310], 's6 Ø600'); eq(dv('M7', 700), [-30, -110], 'M7 Ø700 (không Δ)'); eq(dv('K7', 1000), [0, -90], 'K7 Ø1000');
  eq(dv('k6', 900), [56, 0], 'k6 Ø900'); eq(dv('zc8', 50), [364, 325], 'zc8 Ø50'); eq(dv('ZC8', 50), [-325, -364], 'ZC8 Ø50');
  eq(dv('X7', 10), [-28, -43], 'X7 Ø10 (có Δ)'); eq(dv('js6', 2000), [46, -46], 'js6 Ø2000');
  ok(I.fit('H7/s6', 600).type === 'interference' && I.fit('H7/g6', 1500).type === 'clearance', 'lắp ghép trên 500 mm');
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
  // khung nhìn xoay: màn hình xoay theo, vẫn khớp toạ độ giấy
  v.locked = false; v.twist = G.rad(30); V.enterVport(); const pf3 = { ...V.paperFrame }; const scr3 = (P) => ({ x: P.x * pf3.s + pf3.ox, y: -P.y * pf3.s + pf3.oy });
  a = V.toScreen(m); b = scr3(LY.modelToPaper(v, m)); ok(Math.abs(V.rot - G.rad(30)) < 1e-12 && Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9, 'khung nhìn xoay 30°: toạ độ màn hình khớp');
  const w0 = V.toWorld(a.x, a.y); ok(Math.abs(w0.x - m.x) < 1e-9 && Math.abs(w0.y - m.y) < 1e-9, 'khung nhìn xoay: toWorld ngược toScreen');
  V.pan(30, -20); V.zoomAt(400, 300, 1.5); a = V.toScreen(m); b = scr3(LY.modelToPaper(v, m));
  ok(Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6 && V.paperFrame.s === pf3.s, 'khung nhìn xoay: thu phóng/kéo đổi vùng nhìn, tờ giấy đứng yên');
  const q0 = V.toWorld(400, 300); V.zoomAt(400, 300, 2); const q1 = V.toWorld(400, 300); ok(Math.abs(q0.x - q1.x) < 1e-9 && Math.abs(q0.y - q1.y) < 1e-9, 'khung nhìn xoay: thu phóng giữ điểm dưới con trỏ');
  v.locked = true; V.zoomAt(400, 300, 2); a = V.toScreen(m); const P3 = LY.modelToPaper(v, m), pf4 = V.paperFrame;
  ok(Math.abs(a.x - (P3.x * pf4.s + pf4.ox)) < 1e-6 && Math.abs(a.y - (-P3.y * pf4.s + pf4.oy)) < 1e-6, 'khung nhìn xoay, khoá: toạ độ vẫn khớp');
  const vb = V.viewBox(); const cs = [V.toWorld(0, 0), V.toWorld(1000, 0), V.toWorld(1000, 700), V.toWorld(0, 700)]; ok(cs.every((q) => q.x >= vb.minx - 1e-9 && q.x <= vb.maxx + 1e-9 && q.y >= vb.miny - 1e-9 && q.y <= vb.maxy + 1e-9), 'khung nhìn xoay: viewBox bao 4 góc màn hình');
  V.exitVport(); ok(V.rot === 0, 'thoát khung nhìn xoay: màn hình hết xoay'); v.locked = false;
  d.setVport(null); run(d, 'MS', []); ok(d.vpId === vp.id, 'MS vào khung nhìn xoay được'); run(d, 'PS', []); delete v.twist;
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
  ok(run(d, 'BPARAMETER', []).some((m) => /BEDIT hoặc REFEDIT/.test(m)), 'BPARAMETER chỉ dùng khi đang sửa khối');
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
    ok(r3 && (r3.name.startsWith('*U') || (ver === 'R2018' && r3.name === 'CUA')) && e3.length === 1 && Math.abs(Math.min(...e3[0].pts.map((p) => p.x)) - 80) < 1e-9, `${ver}: AutoCAD/phần mềm khác thấy hình thể hiện (*U)`);
    if (ver === 'R2018') ok(r3.name === 'CUA' && ((D3) => (D3.ag ? ((V) => D3.ag.params.every((p) => (p.t === 'lin' ? Math.abs(V[p.id] - 20) < 1e-9 : p.t !== 'flip' || V[p.id] === true)))(r3.dyn.gv || {}) : r3.dyn.dist === 20 && r3.dyn.flip))(d3.blocks.CUA.dyn) && r3.dyn.vis === 'Dong', 'R2018: đồ thị ACAD_ENHANCEDBLOCK đọc lại được tham số (không cần XDATA CADIQQ)');
    ok(d3.blocks.CUA && d3.blocks.CUA.ents.length === 2, `${ver}: điểm ẩn mang định nghĩa không hiện ở phần mềm khác`);
  }
  // DWG: đồ thị khối động ghi theo bit, đọc lại được tham số
  if (CAD.DWGRS && CAD.DWGRS.dwgWrite) for (const v of ['AC1015', 'AC1032']) {
    const u = CAD.DWG.write(d, { version: v }); const d5 = new CAD.Doc(); CAD.DXF.load(d5, u); CAD.curDoc = d;
    const r5 = d5.model.find((e) => e.type === 'insert');
    ok(r5 && r5.name === 'CUA' && r5.dyn.dist === 20 && r5.dyn.flip && r5.dyn.vis === 'Dong' && JSON.stringify(B.expand(r5, d5).map((x) => x.pts)) === JSON.stringify(B.expand(ins2, d).map((x) => x.pts)), `DWG ${v}: đồ thị khối động đọc lại được tham số`);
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

console.log('— HOÀN TÁC THEO PHẦN THAY ĐỔI');
{
  const commitTo = (d) => (l, fn) => { d.checkpoint(l); const r = fn(); d.emit('change'); return r; };
  for (const N of [30, 3000]) {
    const d = new CAD.Doc(); CAD.curDoc = d; const C = commitTo(d);
    let seed = 7; const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff);
    for (let i = 0; i < N; i++) d.add({ type: 'line', p1: { x: i, y: 0 }, p2: { x: i, y: 10 } }, true);
    d.add({ type: 'hatch', pat: 'ANSI31', scale: 1, ang: 0, loops: [{ edges: [{ t: 'poly', pts: [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 5 }] }] }] }, true);
    if (N > 400) CAD.Spatial.indexOf(d, d.model); // nhánh dùng nhật ký chỉ mục không gian
    const snaps = [d.state()]; const ops = [
      () => C('ADD', () => { d.add({ type: 'circle', c: { x: rnd() * 100, y: 5 }, r: 2 }, true); }),
      () => C('MOVE', () => { const e = d.model[Math.floor(rnd() * d.model.length)]; if (e.p1) e.p1.x += 1; else if (e.c) e.c.x += 1; }),
      () => C('ERASE', () => { const ids = [d.model[Math.floor(rnd() * d.model.length)].id, d.model[Math.floor(rnd() * d.model.length)].id]; d.remove(ids); }),
      () => C('REPLACE', () => { const e = d.model[Math.floor(rnd() * d.model.length)]; d.replace(e.id, { type: 'point', p: { x: 1, y: 2 }, layer: '0', color: 1 }); }),
      () => C('ORDER', () => { const L = d.model; const i = Math.floor(rnd() * L.length); const [e] = L.splice(i, 1); L.unshift(e); }),
      () => C('LAYER', () => { d.ensureLayer('L' + Math.floor(rnd() * 5)).color = 1 + Math.floor(rnd() * 6); d.curLayer = d.layers[d.layers.length - 1].name; }),
      () => C('DEEP', () => { const h = d.model.find((e) => e.type === 'hatch'); if (h) h.loops[0].edges[0].pts[1].x += 0.5; }),
      () => C('BLOCK', () => { d.blocks['B' + Math.floor(rnd() * 3)] = { name: 'B', base: { x: 0, y: 0 }, ents: [{ type: 'line', p1: { x: 0, y: 0 }, p2: { x: rnd(), y: 1 } }] }; }),
      () => C('UNBLOCK', () => { const k = Object.keys(d.blocks)[0]; if (k) delete d.blocks[k]; }),
      () => C('LAYOUT', () => { if (!d.layouts.length) CAD.Layout.newLayout(d, 'P' + Math.floor(rnd() * 9), { paper: 'A4', titleBlock: false }); else d.layouts[0].ents.push({ id: d.nextId++, type: 'line', p1: { x: 0, y: 0 }, p2: { x: 9, y: 9 }, layer: '0' }); }),
      () => C('NOOP', () => {}),
    ];
    for (let s = 0; s < 60; s++) { ops[Math.floor(rnd() * ops.length)](); snaps.push(d.state()); }
    let okU = true, okR = true;
    for (let s = 59; s >= 0; s--) { d.undo(); if (d.state() !== snaps[s] && !(snaps[s] === snaps[s + 1])) okU = false; }
    // các bước NOOP không tạo bản ghi → số bước hoàn tác ít hơn: hoàn tác đến hết rồi so trạng thái đầu
    while (d.undo() != null);
    ok(d.state() === snaps[0], `N=${N}: hoàn tác hết → đúng trạng thái đầu`);
    while (d.redo() != null);
    ok(d.state() === snaps[snaps.length - 1], `N=${N}: làm lại hết → đúng trạng thái cuối`);
    void okU; void okR;
    // từng bước: hoàn tác một bước khớp ảnh chụp ngay trước bước đó
    let good = true; const uniq = snaps.filter((x, i) => i === 0 || x !== snaps[i - 1]);
    for (let s = uniq.length - 2; s >= 0; s--) { const lb = d.undo(); if (d.state() !== uniq[s]) { good = false; if (process.env.UDBG) { const x = d.state(), y = uniq[s]; let k = 0; while (x[k] === y[k]) k++; console.log('step', s, lb, uniq.length, d.undoStack.length, x.slice(k - 80, k + 120), '\n VS ', y.slice(k - 80, k + 120)); } break; } }
    ok(good, `N=${N}: từng bước hoàn tác khớp ảnh chụp`);
    for (let s = 1; s < uniq.length; s++) { d.redo(); if (d.state() !== uniq[s]) { good = false; break; } }
    ok(good, `N=${N}: từng bước làm lại khớp ảnh chụp`);
    ok(d.get(d.model[5].id) === d.model[5], `N=${N}: chỉ mục id đồng bộ sau hoàn tác`);
    // dung lượng: sửa 1 đối tượng chỉ lưu đối tượng đó
    C('MOVE1', () => { d.model[3].p1.x += 2; }); d.checkpoint('X'); d.cancelCheckpoint();
    const top = d.undoStack[d.undoStack.length - 1];
    ok(top.label === 'MOVE1' && top.mod.size === 1 && top.bytes < 600, `N=${N}: bước sửa 1 đối tượng chỉ lưu ${top.bytes} byte`);
    C('ADD1', () => { d.add({ type: 'line', p1: { x: 0, y: 0 }, p2: { x: 1, y: 1 } }, true); }); d.checkpoint('X'); d.cancelCheckpoint();
    const t2 = d.undoStack[d.undoStack.length - 1]; ok(t2.add.length === 1 && t2.mod.size === 1 && !t2.order && t2.bytes < 600, `N=${N}: bước thêm 1 đối tượng: ${t2.bytes} byte`);
    const n0 = d.undoStack.length; d.checkpoint('EMPTY'); d.checkpoint('EMPTY2'); d.cancelCheckpoint(); ok(d.undoStack.length === n0, 'bước không đổi gì không tạo bản ghi');
    d.undo(); ok(!d.model.some((e) => e.p2 && e.p2.x === 1 && e.p2.y === 1 && e.p1.x === 0 && e.p1.y === 0 && e.type === 'line' && d.model.indexOf(e) === d.model.length - 1), 'hoàn tác bước thêm');
    d.checkpoint('NEW'); d.add({ type: 'point', p: { x: 0, y: 0 } }, true); ok(d.redoStack.length === 0, 'lệnh mới xoá chồng làm lại');
  }
  // thay đổi ngoài lệnh (không checkpoint) được nhập vào bước kế tiếp như cách cũ
  const d = new CAD.Doc(); CAD.curDoc = d; const C = commitTo(d);
  C('A', () => d.add({ type: 'point', p: { x: 0, y: 0 } }, true)); const s1 = d.state();
  d.model[0].p.x = 5; C('B', () => d.add({ type: 'point', p: { x: 1, y: 0 } }, true));
  d.undo(); ok(d.state() !== s1 && d.model[0].p.x === 5 && d.model.length === 1, 'thay đổi ngoài lệnh giữ lại khi hoàn tác bước sau');
  d.undo(); ok(d.model.length === 0, 'hoàn tác bước đầu');
}

console.log('— KHUNG NHÌN ĐA GIÁC / XOAY, ĐÓNG BĂNG LAYER THEO KHUNG NHÌN, IN HÀNG LOẠT');
{
  const LY = CAD.Layout; const V = CAD.Commands.vars;
  const mkDoc = () => {
    const d = new CAD.Doc(); CAD.curDoc = d; d.ensureLayer('DIM'); d.ensureLayer('TEXT');
    d.add({ type: 'line', p1: { x: 0, y: 0 }, p2: { x: 1000, y: 0 } }); d.add({ type: 'line', p1: { x: 0, y: 0 }, p2: { x: 0, y: 600 } });
    d.add({ type: 'circle', c: { x: 500, y: 300 }, r: 100, layer: 'DIM' });
    LY.newLayout(d, 'Layout1', { paper: 'A3', titleBlock: false }); LY.newLayout(d, 'Layout2', { paper: 'A4', titleBlock: false });
    const L = d.layoutByName('Layout1'); const v = LY.makeVport(d, { minx: 20, miny: 20, maxx: 220, maxy: 140 }, 1 / 10); v.vc = { x: 500, y: 300 }; v.id = d.nextId++; v.layer = '0'; L.ents.push(v);
    const v2 = LY.makeVport(d, { minx: 240, miny: 20, maxx: 400, maxy: 140 }, 1 / 10); v2.vc = { x: 500, y: 300 }; v2.id = d.nextId++; v2.layer = '0'; L.ents.push(v2);
    d.setSpace('Layout1'); return { d, L, v, v2 };
  };
  // 1. Đổi toạ độ có góc xoay, ma trận khớp
  {
    const v = { p: { x: 100, y: 80 }, w: 100, h: 60, vc: { x: 500, y: 300 }, scale: 0.1, twist: G.rad(30) };
    const q = { x: 620, y: 340 }; const pp = LY.modelToPaper(v, q); const back = LY.paperToModel(v, pp);
    ok(G.eq(back, q, 1e-9), 'khung nhìn xoay: giấy ↔ mô hình là phép nghịch đảo');
    const M = LY.vportMatrix(v); ok(G.eq({ x: M[0] * q.x + M[2] * q.y + M[4], y: M[1] * q.x + M[3] * q.y + M[5] }, pp, 1e-9), 'ma trận vẽ khớp phép đổi toạ độ');
    ok(G.eq(pp, { x: 100 + 12 * Math.cos(G.rad(30)) - 4 * Math.sin(G.rad(30)), y: 80 + 12 * Math.sin(G.rad(30)) + 4 * Math.cos(G.rad(30)) }, 1e-9), 'xoay 30°: hình quay ngược chiều kim đồng hồ trên giấy');
    const w = LY.vportWindow(v); ok(w.maxx - w.minx > 1000 && w.maxy - w.miny > 600, 'cửa sổ mô hình của khung xoay là khung bao lớn hơn');
  }
  // 2. MVIEW Polygonal (hình chữ U lõm)
  {
    const { d, L } = mkDoc(); const n0 = L.ents.length;
    const U = [{ x: 20, y: 160 }, { x: 120, y: 160 }, { x: 120, y: 260 }, { x: 90, y: 260 }, { x: 90, y: 190 }, { x: 50, y: 190 }, { x: 50, y: 260 }, { x: 20, y: 260 }];
    run(d, 'MVIEW', ['Polygonal', ...U, null]); const v = L.ents[L.ents.length - 1];
    ok(L.ents.length === n0 + 1 && v.type === 'vport' && v.clip.length === 8 && Math.abs(v.w - 100) < 1e-9 && Math.abs(v.h - 100) < 1e-9 && G.eq(v.p, { x: 70, y: 210 }, 1e-9), 'MVIEW Polygonal: khung nhìn đa giác 8 đỉnh, khung bao 100×100');
    ok(LY.inVport(v, { x: 30, y: 250 }) && !LY.inVport(v, { x: 70, y: 230 }) && LY.inVport(v, { x: 70, y: 175 }), 'đa giác lõm: điểm trong / ngoài chỗ lõm');
    near(E.area(v), 100 * 100 - 40 * 70, 'diện tích khung nhìn đa giác');
    ok(E.grips(v, d).length === 9, 'grip: 8 đỉnh + tâm');
    const keep = LY.modelToPaper(v, { x: 600, y: 350 }); E.moveGrip(v, 1, { x: 140, y: 150 }, d);
    ok(G.eq(v.clip[1], { x: 140, y: 150 }, 1e-9) && G.eq(LY.modelToPaper(v, { x: 600, y: 350 }), keep, 1e-9), 'kéo đỉnh đường cắt: hình giữ nguyên chỗ trên giấy');
  }
  // 3. MVIEW Object: đường tròn trên giấy thành khung nhìn tròn
  {
    const { d, L } = mkDoc(); const c = d.add({ type: 'circle', c: { x: 300, y: 220 }, r: 50 });
    run(d, 'MVIEW', ['Object', { id: c.id, pt: { x: 350, y: 220 } }]); const v = L.ents[L.ents.length - 1];
    ok(v.type === 'vport' && v.clip.length >= 32 && !L.ents.includes(c) && Math.abs(v.w - 100) < 0.5, 'MVIEW Object: đường tròn → khung nhìn tròn (đối tượng thành viền)');
    ok(LY.inVport(v, { x: 300, y: 220 }) && !LY.inVport(v, { x: 345, y: 265 }), 'khung nhìn tròn: góc khung bao nằm ngoài');
  }
  // 3b. INSERTVIEW: chọn vùng trong model (cửa sổ), tỉ lệ 1:10, đặt tâm trên giấy → khung nhìn đúng kích thước, nhìn đúng vùng; quay lại layout
  {
    const { d, L } = mkDoc(); const n0 = L.ents.length;
    run(d, 'INSERTVIEW', ['Window', { x: 100, y: 200 }, { x: 500, y: 400 }, '1:10', { x: 150, y: 120 }]); const v = L.ents[L.ents.length - 1];
    ok(d.space === 'Layout1' && L.ents.length === n0 + 1 && v.type === 'vport' && Math.abs(v.w - 40) < 1e-9 && Math.abs(v.h - 20) < 1e-9 && G.eq(v.vc, { x: 300, y: 300 }, 1e-9) && G.eq(v.p, { x: 150, y: 120 }, 1e-9) && Math.abs(v.scale - 0.1) < 1e-12, 'INSERTVIEW: vùng model 400×200 tỉ lệ 1:10 → khung nhìn 40×20 mm');
    run(d, 'INSERTVIEW', ['Extents', '', { x: 200, y: 150 }]); const v2 = L.ents[L.ents.length - 1];
    ok(v2 !== v && v2.type === 'vport' && v2.scale > 0 && d.space === 'Layout1', 'INSERTVIEW Extents: tỉ lệ tự chọn vừa khổ giấy');
    run(d, 'VPLOCK', ['ON', [v.id]]); ok(v.locked && !v2.locked, 'VPLOCK ON: khoá khung nhìn được chọn');
    run(d, 'VPLOCK', ['OFF', []]); ok(!v.locked && !v2.locked, 'VPLOCK OFF: Enter = mọi khung nhìn');
  }
  // 3c. Mẫu khung tên riêng: TBSAVE lưu khối (kèm khối lồng) → chọn ở TITLEBLOCK / LAYOUT New, co vừa khổ giấy
  {
    const { d, L } = mkDoc();
    CAD.Blocks.define(d, 'LOGO_T', { x: 0, y: 0 }, [{ type: 'circle', c: { x: 0, y: 0 }, r: 5, layer: 'LOGO' }]); d.ensureLayer('LOGO', { color: 3 });
    CAD.Blocks.define(d, 'KHUNG_T', { x: 0, y: 0 }, [{ type: 'pline', pts: [{ x: 0, y: 0 }, { x: 840, y: 0 }, { x: 840, y: 594 }, { x: 0, y: 594 }], closed: true, layer: '0' }, { type: 'insert', name: 'LOGO_T', p: { x: 20, y: 20 }, sx: 1, sy: 1, rot: 0, layer: '0' }]);
    const ins = d.add({ type: 'insert', name: 'KHUNG_T', p: { x: 1000, y: 0 }, sx: 1, sy: 1, rot: 0 });
    run(d, 'TBSAVE', [[ins.id], 'Mau A']);
    const users = LY.userTB.list(); ok(users.includes('Mau_A') && Object.keys(LY.userTB.get('Mau_A').blocks).length === 2, 'TBSAVE: lưu mẫu (dấu cách → _) kèm khối lồng');
    d.remove([ins.id]); run(d, 'TITLEBLOCK', ['Mau_A']);
    const u = LY.userTB.find(L); const bb = u && E.bbox(u.e, d);
    ok(u && !L.ents.some((e) => e.type === 'tblock') && Math.abs(bb.maxx - bb.minx - L.w) < 1e-6 && bb.miny > -1e-6 && bb.maxy < L.h + 1e-6, 'TITLEBLOCK mẫu riêng: thay khung tên cũ, co vừa khổ giấy');
    run(d, 'TITLEBLOCK', ['Mechanical', 'X']); ok(!LY.userTB.find(L) && L.ents.some((e) => e.type === 'tblock'), 'đổi lại khung có sẵn: bỏ mẫu riêng');
    const d2 = new CAD.Doc(); run(d2, 'LAYOUT', ['New', 'K1', 'A4', 'Portrait', 'Mau_A']); const L2 = d2.layoutByName('K1');
    ok(L2 && LY.userTB.find(L2) && d2.blocks.KHUNG_T && d2.blocks.LOGO_T && d2.layer('LOGO') && d2.layer('LOGO').color === 3 && L2.ents.some((e) => e.type === 'vport'), 'LAYOUT New mẫu riêng: chép khối, layer sang bản vẽ khác, có khung nhìn');
    // ô Kiểu của bảng thuộc tính: đổi qua lại kiểu có sẵn ↔ mẫu riêng (setTBStyle)
    ok(LY.tbStyleOptions().some(([k]) => k === 'U:Mau_A'), 'danh sách Kiểu có mẫu riêng ★');
    const v2 = L2.ents.find((e) => e.type === 'vport'); const c2 = LY.paperToModel(v2, v2.p);
    const tb2 = LY.setTBStyle(d2, L2, 'XD'); ok(tb2 && tb2.type === 'tblock' && tb2.style === 'XD' && !LY.userTB.find(L2) && L2.ents.filter((e) => e.type === 'tblock').length === 1, 'mẫu riêng → kiểu có sẵn: thay khối mẫu bằng khung tên');
    const r2 = LY.fullVportRect(tb2).r; ok(Math.abs(v2.w - (r2.maxx - r2.minx)) < 1e-6 && Math.abs(v2.h - (r2.maxy - r2.miny)) < 1e-6, 'khung nhìn phủ vùng vẽ của kiểu mới');
    tb2.f = { title: 'GIU' }; const b2 = LY.setTBStyle(d2, L2, 'CK'); ok(b2 === tb2 && tb2.style === 'CK' && tb2.f.title === 'GIU', 'đổi giữa kiểu có sẵn: giữ nội dung ô');
    const u2 = LY.setTBStyle(d2, L2, 'U:Mau_A'); ok(u2 && u2.type === 'insert' && !L2.ents.some((e) => e.type === 'tblock') && LY.userTB.find(L2).e === u2, 'kiểu có sẵn → mẫu riêng');
    run(d2, 'TBDELETE', ['Mau_A']); ok(!LY.userTB.list().includes('Mau_A'), 'TBDELETE: xoá mẫu');
    // TBSAVE nhận nét/chữ rời (khung tên đã explode): gom tạm thành khối để lưu, bản vẽ không đổi
    const d3 = new CAD.Doc(); const nb = Object.keys(d3.blocks).length;
    const loose = [d3.add({ type: 'pline', pts: [{ x: 100, y: 50 }, { x: 940, y: 50 }, { x: 940, y: 644 }, { x: 100, y: 644 }], closed: true }),
      d3.add({ type: 'line', p1: { x: 100, y: 90 }, p2: { x: 940, y: 90 } }), d3.add({ type: 'text', p: { x: 110, y: 60 }, h: 5, text: 'FUKOKU', rot: 0 })];
    const n0 = d3.model.length; run(d3, 'TBSAVE', [loose.map((e) => e.id), 'Roi']);
    const t3 = LY.userTB.get('Roi'); ok(t3 && Math.abs(t3.box.minx) < 1e-9 && Math.abs(t3.box.maxx - 840) < 1e-6 && t3.blocks[t3.root].ents.length === 3, 'TBSAVE nét rời: lưu mẫu, gốc ở góc dưới trái');
    ok(d3.model.length === n0 && Object.keys(d3.blocks).length === nb, 'TBSAVE nét rời: bản vẽ giữ nguyên (không thêm khối)');
    ok(t3.area && Math.abs(t3.area.miny - 40) < 1e-6, 'vùng vẽ nằm trên dải khung tên');
    const p3 = run(d3, 'TBSAVE', [[loose[1].id], 'X1']); ok(!LY.userTB.get('X1'), 'một nét đơn lẻ: không lưu');
    run(d3, 'TBDELETE', ['Roi']);
  }
  // 4. VPCLIP / Delete
  {
    const { d, v } = mkDoc(); const q = { x: 530, y: 320 }; const pq = LY.modelToPaper(v, q);
    run(d, 'VPCLIP', [{ id: v.id, pt: v.p }, 'Polygonal', { x: 30, y: 30 }, { x: 200, y: 40 }, { x: 120, y: 130 }, null]);
    ok(v.clip && v.clip.length === 3 && G.eq(LY.modelToPaper(v, q), pq, 1e-9), 'VPCLIP: cắt tam giác, hình không xê dịch');
    run(d, 'VPCLIP', [{ id: v.id, pt: v.p }, 'Delete']); ok(!v.clip && Math.abs(v.w - 170) < 1e-9 && Math.abs(v.h - 100) < 1e-9 && G.eq(LY.modelToPaper(v, q), pq, 1e-9), 'VPCLIP Delete: khung chữ nhật bao đường cắt cũ');
  }
  // 5. VPROTATE và ROTATE khung nhìn
  {
    const { d, v } = mkDoc(); const c = LY.paperToModel(v, v.p);
    run(d, 'VPROTATE', [{ id: v.id, pt: v.p }, 30]); ok(Math.abs(v.twist - G.rad(30)) < 1e-12 && G.eq(LY.paperToModel(v, v.p), c, 1e-9), 'VPROTATE 30°: xoay quanh tâm khung');
    run(d, 'VPROTATE', [{ id: v.id, pt: v.p }, 0]); ok(!v.twist, 'VPROTATE 0: bỏ góc xoay');
    const q = { x: 560, y: 330 }; const pq = LY.modelToPaper(v, q);
    run(d, 'RO', [v.p, 90], [v.id]);
    ok(v.clip && v.clip.length === 4 && Math.abs(v.twist - Math.PI / 2) < 1e-12 && Math.abs(v.w - 120) < 1e-9 && Math.abs(v.h - 200) < 1e-9, 'ROTATE khung nhìn 90°: khung thành đa giác, hình xoay theo');
    ok(G.eq(LY.modelToPaper(v, q), G.rot(pq, v.p, Math.PI / 2), 1e-9), 'ROTATE khung nhìn: điểm mô hình quay đúng 90° trên giấy');
  }
  // 6. VPLAYER + hiển thị / in
  {
    const { d, L, v, v2 } = mkDoc();
    run(d, 'VPLAYER', ['Freeze', 'd*', 'Select'], [v.id]); ok(JSON.stringify(v.frz) === '["DIM"]' && !v2.frz, 'VPLAYER Freeze (mẫu d*): chỉ khung nhìn đã chọn');
    const circ = d.model.find((e) => e.type === 'circle'); d._vpFrz = v.frz; ok(!d.isVisible(circ), 'layer đóng băng trong khung nhìn: không hiện'); d._vpFrz = null; ok(d.isVisible(circ), 'ngoài khung nhìn đó: vẫn hiện');
    const View = Object.create(CAD.View.prototype); Object.assign(View, { doc: d, scale: 2, ox: 0, oy: 0, w: 800, h: 600, history: [], bbc: new WeakMap() });
    d.setSpace('Layout2'); const svg = View.toSVG(null, 'Layout1'); ok(d.space === 'Layout2', 'toSVG(layout): không đổi tab đang mở');
    const groups = svg.split('<clipPath').slice(1); const circleIn = (g) => g.split('</g>')[0].split('<polyline').length - 1;
    ok(groups.length === 2 && circleIn(groups[0]) === circleIn(groups[1]) - 1, 'SVG: khung nhìn 1 bỏ đường tròn layer DIM, khung nhìn 2 vẫn in: ' + groups.map(circleIn));
    d.setSpace('Layout1');
    run(d, 'VPLAYER', ['Thaw', 'DIM', 'All']); ok(!v.frz, 'VPLAYER Thaw All');
    run(d, 'VPLAYER', ['Freeze', 'DIM,TEXT', 'All']); ok(v.frz.length === 2 && v2.frz.length === 2, 'VPLAYER Freeze nhiều layer, mọi khung nhìn');
    run(d, 'VPLAYER', ['Reset', 'Select'], [v2.id]); ok(!v2.frz && v.frz.length === 2, 'VPLAYER Reset');
    d.setVport(v.id); ok(JSON.stringify(d.vpFrozen()) === JSON.stringify(v.frz), 'đang sửa trong khung nhìn: biết layer đóng băng'); d.setVport(null);
    // DXF
    LY.setClip(v, [{ x: 20, y: 20 }, { x: 220, y: 20 }, { x: 220, y: 140 }, { x: 120, y: 140 }]); v.twist = G.rad(30);
    const q = { x: 540, y: 310 }; const pq = LY.modelToPaper(v, q);
    for (const ver of ['R12', 'R2018']) {
      const t = CAD.DXF.save(d, { version: ver }); const d2 = new CAD.Doc(); CAD.DXF.load(d2, t); CAD.curDoc = d;
      const w2 = d2.layoutByName('Layout1').ents.filter((e) => e.type === 'vport').find((e) => e.clip);
      ok(w2 && w2.clip.length === 4 && Math.abs(w2.twist - G.rad(30)) < 1e-9 && JSON.stringify(w2.frz) === JSON.stringify(v.frz) && G.eq(LY.modelToPaper(w2, q), pq, 1e-6), ver + ': giữ đường cắt, góc xoay, layer đóng băng');
    }
    // file kiểu AutoCAD (bỏ XDATA CADIQQ): 51 / 331 / 340
    const t = CAD.DXF.save(d, { version: 'R2018' }); const plain = t.replace(/\r\n1001\r\nCADIQQ\r\n(1000\r\n[^\r\n]*\r\n)+/g, '\r\n');
    ok(/\n\s*51\r?\n30(\.0+)?\r?\n/.test(t) && /\n\s*331\r?\n/.test(t), 'R2018: VIEWPORT mã 51 = 30°, 331 trỏ layer đóng băng');
    const d3 = new CAD.Doc(); CAD.DXF.load(d3, plain); CAD.curDoc = d; const L3 = d3.layoutByName('Layout1');
    const w3 = L3.ents.filter((e) => e.type === 'vport').find((e) => e.clip);
    ok(w3 && w3.clip.length === 4 && Math.abs(w3.twist - G.rad(30)) < 1e-9 && G.eq(LY.modelToPaper(w3, q), pq, 1e-6), 'Đọc VIEWPORT của AutoCAD: góc xoay (51, tâm DCS), đường cắt (340)');
    ok(w3 && JSON.stringify([...w3.frz].sort()) === '["DIM","TEXT"]', 'Đọc VIEWPORT của AutoCAD: layer đóng băng (331 → tên layer)');
    ok(!L3.ents.some((e) => e.type === 'pline'), 'Đọc VIEWPORT của AutoCAD: đường bao cắt thành viền khung nhìn, không còn đa tuyến rời');
  }
  // 6b. Ghi đè màu / nét / độ dày layer theo khung nhìn (VPLAYER Color / Ltype / LWeight / TRansparency)
  {
    const { d, v, v2 } = mkDoc(); const circ = d.model.find((e) => e.type === 'circle'); circ.color = 'BYLAYER'; circ.lt = 'BYLAYER'; circ.lw = -1;
    run(d, 'VPLAYER', ['Color', '1', 'DIM', 'Select'], [v.id]); ok(v.lov && v.lov.DIM.color === 1 && !v2.lov, 'VPLAYER Color: chỉ khung nhìn đã chọn');
    run(d, 'VPLAYER', ['Ltype', 'HIDDEN', 'DIM', 'All']); run(d, 'VPLAYER', ['LWeight', 0.5, 'DIM', 'Select'], [v2.id]); run(d, 'VPLAYER', ['TRansparency', 40, 'DIM', 'Select'], [v2.id]);
    ok(v.lov.DIM.lt === 'HIDDEN' && v2.lov.DIM.lt === 'HIDDEN' && v2.lov.DIM.lw === 0.5 && v2.lov.DIM.tr === 40 && v2.lov.DIM.color == null, 'VPLAYER Ltype / LWeight / TRansparency');
    d._vpOv = v.lov; ok(d.colorOf(circ) === CAD.ACI[1] && d.ltOf(circ) === 'HIDDEN' && d.aciOf(circ) === 1, 'ghi đè: màu / nét theo khung nhìn đang vẽ');
    d._vpOv = v2.lov; ok(d.lwOf(circ) === 0.5 && d.colorOf(circ) === CAD.ACI[7], 'ghi đè: độ dày nét, màu layer gốc'); d._vpOv = null; ok(d.ltOf(circ) === 'CONTINUOUS', 'ngoài khung nhìn: thuộc tính layer gốc');
    const View = Object.create(CAD.View.prototype); Object.assign(View, { doc: d, scale: 2, ox: 0, oy: 0, w: 800, h: 600, history: [], bbc: new WeakMap() });
    const svg = View.toSVG(null, 'Layout1'); const g = svg.split('<clipPath').slice(1); ok(g.length === 2 && /stroke="#ff0000"/i.test(g[0].split('</g>')[0]) && !/stroke="#ff0000"/i.test(g[1].split('</g>')[0]), 'SVG: khung nhìn 1 in màu đỏ, khung nhìn 2 không');
    const p = run(d, 'VPLAYER', ['?', { id: v2.id, pt: v2.p }]); ok(p.some((m) => /Ghi đè layer: DIM \(nét HIDDEN, độ dày 0.5mm, trong suốt 40%\)/.test(m)), 'VPLAYER ?: liệt kê ghi đè');
    const same = (d2, msg) => { const w = d2.layoutByName('Layout1').ents.filter((e) => e.type === 'vport'); ok(w.length === 2 && JSON.stringify(w[0].lov) === JSON.stringify(v.lov) && JSON.stringify(w[1].lov) === JSON.stringify(v2.lov), msg + ': giữ ghi đè layer theo khung nhìn ' + JSON.stringify(w.map((x) => x.lov))); };
    const norm = (o) => { for (const x of [v, v2]) for (const k in x.lov) x.lov[k] = Object.fromEntries(Object.entries(x.lov[k]).sort()); };
    norm();
    for (const ver of ['R12', 'R2018']) { const d2 = new CAD.Doc(); CAD.DXF.load(d2, CAD.DXF.save(d, { version: ver })); CAD.curDoc = d; for (const w of d2.layoutByName('Layout1').ents) if (w.lov) for (const k in w.lov) w.lov[k] = Object.fromEntries(Object.entries(w.lov[k]).sort()); same(d2, 'DXF ' + ver); }
    { const t = CAD.DXF.save(d, { version: 'R2018' }); ok(/ADSK_XREC_LAYER_COLOR_OVR/.test(t) && /ADSK_XREC_LAYER_LINEWT_OVR/.test(t) && !/"lov"/.test(t), 'R2018: ghi như AutoCAD (từ điển mở rộng layer, không dùng XDATA)'); }
    for (const ver of ['AC1015', 'AC1032']) { const u = CAD.DWG.write(d, { version: ver }); const d2 = new CAD.Doc(); CAD.DXF.load(d2, u); CAD.curDoc = d; for (const w of d2.layoutByName('Layout1').ents) if (w.lov) for (const k in w.lov) w.lov[k] = Object.fromEntries(Object.entries(w.lov[k]).sort()); same(d2, 'DWG ' + ver); }
    run(d, 'VPLAYER', ['reMoveoverrides', 'DIM', 'All']); ok(!v.lov && !v2.lov, 'VPLAYER reMoveoverrides');
  }
  // 7. In hàng loạt
  {
    const html = CAD.Layout.publishHTML([{ svg: '<svg width="420mm" height="297mm"></svg>', w: 420, h: 297 }, { svg: '<svg width="210mm" height="297mm"></svg>', w: 210, h: 297 }, { svg: '<svg width="999mm" height="5mm"></svg>', w: 0, h: 0 }]);
    ok(/@page p0\{size:420mm 297mm;margin:0\}/.test(html) && /@page p1\{size:210mm 297mm;margin:0\}/.test(html) && /@page p2\{size:420mm 297mm/.test(html), 'publishHTML: mỗi trang một khổ giấy (@page có tên), Model vừa A3');
    ok(/@page\{size:210mm 297mm;margin:0\}/.test(CAD.Layout.publishHTML([{ svg: '<svg></svg>', w: 210, h: 297 }])) && !/page:p0/.test(CAD.Layout.publishHTML([{ svg: '<svg></svg>', w: 210, h: 297 }])), 'publishHTML một trang: @page thường');
    ok((html.match(/class="pg pg\d"/g) || []).length === 3 && /width="100%" height="100%" preserveAspectRatio/.test(html), 'publishHTML: 3 trang, trang Model co vừa khổ');
    const { d } = mkDoc();
    run(d, 'PUBLISH', ['Select', '2, Model', 'Separate']); ok(JSON.stringify(V.lastPublish) === JSON.stringify({ names: ['Layout2', ''], separate: true }), 'PUBLISH Select: theo số thứ tự và Model, mỗi trang một file');
    run(d, 'PUBLISH', ['All', 'Single']); ok(V.lastPublish.names.join() === 'Layout1,Layout2' && !V.lastPublish.separate, 'PUBLISH All: mọi layout, một file');
    ok(CAD.Layout.fileSafe('Bản vẽ: A/B?') === 'Bản vẽ_ A_B_', 'tên file an toàn');
  }
}

console.log('— KHỐI: GRIP ĐỘNG, XOAY, MẢNG, VỊ TRÍ THUỘC TÍNH, ATTDISP, TRÍCH XUẤT');
{
  const B = CAD.Blocks;
  const d = new CAD.Doc(); CAD.curDoc = d;
  // Bàn dài 100 có ghế cách 40 (mảng theo kéo giãn), tay nắm xoay quanh (60,10)
  run(d, 'BEDIT', ['BAN']);
  run(d, 'REC', [{ x: 0, y: 0 }, { x: 100, y: 20 }]);
  run(d, 'C', [{ x: 10, y: 30 }, 4]); const chair = d.entities.find((e) => e.type === 'circle');
  run(d, 'L', [{ x: 60, y: 10 }, { x: 68, y: 10 }, null]); const knob = d.entities.find((e) => e.type === 'line');
  d.add({ type: 'attdef', tag: 'MA', prompt: 'Mã', def: 'B1', p: { x: 5, y: 5 }, h: 2.5, rot: 0, ha: 0, va: 0 });
  d.add({ type: 'attdef', tag: 'GHICHU', prompt: 'Ghi chú', def: 'x', p: { x: 5, y: -5 }, h: 2.5, rot: 0, ha: 0, va: 0, hidden: true });
  ok(run(d, 'BPARAMETER', ['Array']).some((m) => /Linear/.test(m)), 'Mảng cần tham số kéo giãn');
  run(d, 'BPARAMETER', ['Linear', { x: 0, y: 0 }, { x: 100, y: 0 }, { x: 95, y: -1 }, { x: 101, y: 21 }]);
  run(d, 'BPARAMETER', ['Array', 40], [chair.id]);
  run(d, 'BPARAMETER', ['Rotation', { x: 60, y: 10 }, { x: 68, y: 10 }], [knob.id]);
  run(d, 'BCLOSE', ['Save']);
  const blk = d.blocks.BAN;
  ok(blk.dyn.array && blk.dyn.array.gap === 40 && blk.dyn.array.keys.length === 1 && blk.dyn.rot && Math.abs(blk.dyn.rot.r - 8) < 1e-9 && blk.dyn.rot.keys.length === 1, 'BPARAMETER: mảng (cách 40) + xoay (bán kính 8)');
  run(d, 'INSERT', ['BAN', { x: 0, y: 0 }, 1, 0, 'B7']); const ins = d.entities.find((e) => e.type === 'insert');
  const circles = () => B.expand(ins, d).filter((x) => x.type === 'circle');
  ok(circles().length === 2 && B.arrayCount(blk.dyn, ins) === 2, 'mảng: dài 100 / 40 → 2 ghế');
  // grip
  const gi = () => E.gripInfo(ins, d); const kinds = gi().map((g) => g.k).join(',');
  ok(kinds === 'ins,att,str,rot', 'grip: điểm chèn, thuộc tính (ẩn không có grip), kéo giãn, xoay: ' + kinds);
  const iStr = gi().findIndex((g) => g.k === 'str'); ok(G.eq(gi()[iStr].p, { x: 100, y: 0 }, 1e-9), 'grip kéo giãn ở cuối tham số');
  E.moveGrip(ins, iStr, { x: 170, y: 33 }, d); near(ins.dyn.dist, 170, 'kéo grip: chiều dài = hình chiếu lên hướng tham số');
  ok(circles().length === 4 && circles().map((c) => c.c.x).sort((a, b) => a - b).join() === '10,50,90,130', 'mảng: dài 170 → 4 ghế cách 40');
  const iRot = gi().findIndex((g) => g.k === 'rot'); E.moveGrip(ins, iRot, { x: 60, y: 30 }, d); near(ins.dyn.ang, Math.PI / 2, 'grip xoay: góc 90°');
  const kn = B.expand(ins, d).find((x) => x.type === 'line'); ok(G.eq(kn.p2, { x: 60, y: 18 }, 1e-9), 'xoay: tay nắm quay quanh tâm tham số: ' + JSON.stringify([kn.p1, kn.p2]));
  // tham chiếu bị xoay + tỉ lệ: grip vẫn đúng hệ toạ độ khối
  const r2 = Object.assign(E.clone(ins), { p: { x: 500, y: 0 }, rot: Math.PI / 2, sx: 2, sy: 2 }); delete r2.id; d.add(r2);
  const g2 = E.gripInfo(r2, d); const s2 = g2.findIndex((g) => g.k === 'str'); ok(G.eq(g2[s2].p, { x: 500, y: 340 }, 1e-9), 'grip kéo giãn của tham chiếu xoay 90°, tỉ lệ 2');
  E.moveGrip(r2, s2, { x: 480, y: 400 }, d); near(r2.dyn.dist, 200, 'kéo grip tham chiếu xoay: chiều dài theo toạ độ khối');
  // dời thuộc tính bằng grip → vị trí riêng, đi theo tham chiếu
  const iAtt = gi().findIndex((g) => g.k === 'att'); E.moveGrip(ins, iAtt, { x: 40, y: -20 }, d);
  ok(ins.attPos && G.eq(ins.attPos.MA, { x: 40, y: -20 }, 1e-9), 'grip thuộc tính: lưu vị trí riêng (toạ độ khối)');
  const tx = () => B.expand(ins, d).find((x) => x.type === 'text' && x.text === 'B7'); ok(G.eq(tx().p, { x: 40, y: -20 }, 1e-9), 'thuộc tính hiện ở vị trí mới');
  run(d, 'M', [{ x: 0, y: 0 }, { x: 10, y: 10 }], [ins.id]); ok(G.eq(tx().p, { x: 50, y: -10 }, 1e-9), 'dời tham chiếu: thuộc tính đi theo');
  // lật / hiển thị: grip bấm
  const dv = new CAD.Doc(); CAD.curDoc = dv;
  run(dv, 'BEDIT', ['VAN']); run(dv, 'REC', [{ x: 0, y: 0 }, { x: 10, y: 5 }]); run(dv, 'C', [{ x: 8, y: 2.5 }, 1]); const cc = dv.entities.find((e) => e.type === 'circle');
  run(dv, 'BPARAMETER', ['Visibility']); run(dv, 'BVSTATE', ['New', 'Dong']); run(dv, 'BVHIDE', [], [cc.id]); run(dv, 'BPARAMETER', ['Flip', { x: 0, y: 0 }, { x: 0, y: 10 }]); run(dv, 'BCLOSE', ['Save']);
  run(dv, 'INSERT', ['VAN', { x: 0, y: 0 }, 1, 0]); const iv = dv.entities[0];
  const gv = E.gripInfo(iv, dv); const iF = gv.findIndex((g) => g.k === 'flip'), iV = gv.findIndex((g) => g.k === 'vis');
  ok(iF > 0 && iV > 0 && E.gripClick(iv, iF, dv) === 'flip' && E.gripClick(iv, iV, dv) === 'vis' && !E.gripClick(iv, 0, dv), 'grip lật / hiển thị là grip bấm');
  E.moveGrip(iv, iF, gv[iF].p, dv); ok(iv.dyn.flip, 'bấm grip lật: lật'); E.moveGrip(iv, iV, gv[iV].p, dv); ok(iv.dyn.vis === 'Dong', 'bấm grip hiển thị: sang trạng thái kế');
  CAD.curDoc = d;
  // DYNPROP xoay
  run(d, 'DYNPROP', [{ id: ins.id, pt: ins.p }, 'Rotation', 45]); near(ins.dyn.ang, Math.PI / 4, 'DYNPROP: góc xoay tham số');
  // ATTDISP
  const nTxt = () => B.expand(ins, d).filter((x) => x.type === 'text').length;
  ok(nTxt() === 1, 'ATTDISP Normal: thuộc tính ẩn không hiện');
  run(d, 'ATTDISP', ['On']); ok(d.attMode === 'ON' && nTxt() === 2, 'ATTDISP On: hiện cả thuộc tính ẩn');
  run(d, 'ATTDISP', ['Off']); ok(nTxt() === 0, 'ATTDISP Off: ẩn hết'); d.undo(); ok(d.attMode === 'ON' && nTxt() === 2, 'ATTDISP: hoàn tác');
  run(d, 'ATTDISP', ['Off']);
  // DXF: vị trí thuộc tính riêng, $ATTMODE, tham số xoay/mảng
  for (const ver of ['R12', 'R2018']) {
    const t = CAD.DXF.save(d, { version: ver }); const d2 = new CAD.Doc(); CAD.DXF.load(d2, t); CAD.curDoc = d;
    const i2 = d2.model.find((e) => e.type === 'insert' && Math.abs(e.p.x - 10) < 1e-9);
    ok(d2.attMode === 'OFF', ver + ': $ATTMODE = 0 (ẩn thuộc tính)');
    ok(i2 && i2.attPos && G.eq(i2.attPos.MA, { x: 40, y: -20 }, 1e-6) && !i2.attPos.GHICHU, ver + ': giữ vị trí riêng của thuộc tính đã dời: ' + JSON.stringify(i2 && i2.attPos));
    ok(i2 && d2.blocks.BAN.dyn.rot && d2.blocks.BAN.dyn.array && Math.abs(i2.dyn.ang - Math.PI / 4) < 1e-9 && i2.dyn.dist === 170, ver + ': giữ tham số xoay / mảng');
    // phần mềm khác thấy hình thể hiện: 4 ghế
    const plain = t.replace(/\r\n1001\r\nCADIQQ\r\n(1000\r\n[^\r\n]*\r\n)+/g, '\r\n'); const d3 = new CAD.Doc(); CAD.DXF.load(d3, plain); CAD.curDoc = d;
    const i3 = d3.model.find((e) => e.type === 'insert' && Math.abs(e.p.x - 10) < 1e-9);
    ok(i3 && B.expand(i3, d3).filter((x) => x.type === 'circle').length === 4, ver + ': phần mềm khác thấy mảng 4 ghế (*U)');
  }
  // Đọc ATTRIB đã dời trong file AutoCAD (không có XDATA): so với ATTDEF
  {
    const dd = new CAD.Doc(); CAD.curDoc = dd; dd.blocks.TAG = { name: 'TAG', base: { x: 0, y: 0 }, ents: [{ type: 'circle', c: { x: 0, y: 0 }, r: 5 }, { type: 'attdef', tag: 'SO', prompt: 'Số', def: '1', p: { x: 6, y: 0 }, h: 2, rot: 0, ha: 0, va: 0 }] };
    dd.add({ type: 'insert', name: 'TAG', p: { x: 100, y: 50 }, sx: 1, sy: 1, rot: 0, atts: { SO: '7' } });
    dd.add({ type: 'insert', name: 'TAG', p: { x: 200, y: 50 }, sx: 2, sy: 2, rot: Math.PI / 2, atts: { SO: '8' }, attPos: { SO: { x: 0, y: 10 } } });
    const t = CAD.DXF.save(dd, { version: 'R2018' }).replace(/\r\n1001\r\nCADIQQ\r\n(1000\r\n[^\r\n]*\r\n)+/g, '\r\n');
    const d2 = new CAD.Doc(); CAD.DXF.load(d2, t); const [a1, a2] = d2.model.filter((e) => e.type === 'insert');
    ok(!a1.attPos && a2.attPos && G.eq(a2.attPos.SO, { x: 0, y: 10 }, 1e-6), 'Đọc ATTRIB: đúng vị trí ATTDEF → không lưu riêng; đã dời → vị trí riêng (tham chiếu xoay, tỉ lệ 2)');
    CAD.curDoc = d;
  }
  // Trích xuất thuộc tính
  {
    const dx = new CAD.Doc(); CAD.curDoc = dx;
    dx.blocks.CB = { name: 'CB', base: { x: 0, y: 0 }, ents: [{ type: 'circle', c: { x: 0, y: 0 }, r: 2 }, { type: 'attdef', tag: 'TEN', def: 'Q', p: { x: 0, y: 3 }, h: 2 }, { type: 'attdef', tag: 'DONG', def: '10A', p: { x: 0, y: -3 }, h: 2 }] };
    dx.blocks.DEN = { name: 'DEN', base: { x: 0, y: 0 }, ents: [{ type: 'circle', c: { x: 0, y: 0 }, r: 2 }, { type: 'attdef', tag: 'TEN', def: 'H', p: { x: 0, y: 3 }, h: 2 }, { type: 'attdef', tag: 'CS', def: '18W', p: { x: 0, y: -3 }, h: 2 }] };
    const I = (n, x, atts) => dx.add({ type: 'insert', name: n, p: { x, y: 0 }, sx: 1, sy: 1, rot: 0, atts });
    I('CB', 0, { TEN: 'Q1', DONG: '16A' }); I('CB', 10, { TEN: 'Q2', DONG: '16A' }); I('CB', 20, { TEN: 'Q2', DONG: '16A' }); I('DEN', 30, { TEN: 'H1', CS: '18W' }); I('DEN', 40, { TEN: 'H1', CS: '36W' });
    dx.add({ type: 'line', p1: { x: 0, y: 0 }, p2: { x: 1, y: 1 } });
    const t1 = B.extract(dx, dx.model, { combine: true });
    ok(t1.cols.join() === 'Khối,Số lượng,TEN,DONG,CS' && t1.rows.length === 4 && t1.n === 5, 'Trích xuất gộp: cột Khối, Số lượng, các tag; 4 dòng: ' + JSON.stringify(t1));
    ok(JSON.stringify(t1.rows[1]) === JSON.stringify(['CB', '2', 'Q2', '16A', '']), 'Trích xuất gộp: Q2 ×2, cột thiếu để trống');
    I('CB', 50, { TEN: 'Q10', DONG: '16A' }); const t3 = B.extract(dx, dx.model, { combine: true });
    ok(t3.rows.filter((r) => r[0] === 'CB').map((r) => r[2]).join() === 'Q1,Q2,Q10', 'Trích xuất gộp: sắp theo giá trị tự nhiên, không theo số lượng'); dx.remove([dx.model[dx.model.length - 1].id]);
    const t2 = B.extract(dx, dx.model, { combine: false, prec: 2 });
    ok(t2.rows.length === 5 && t2.cols.slice(-4).join() === 'Layer,X,Y,Góc' && t2.rows[4][5] === '40', 'Trích xuất từng tham chiếu: có Layer, X, Y, Góc: ' + JSON.stringify(t2.rows[4]));
    const csv = B.toCSV({ cols: ['A', 'B'], rows: [['x,y', 'say "hi"'], ['Điện', '']] });
    ok(csv === '﻿A,B\r\n"x,y","say ""hi"""\r\nĐiện,\r\n', 'CSV: BOM UTF-8, trích dẫn dấu phẩy / nháy kép');
    const out = run(dx, 'ATTEXT', [null, 'Yes', 'Table', { x: 0, y: -50 }]);
    const lines = dx.model.filter((e) => e.type === 'line').length - 1, texts = dx.model.filter((e) => e.type === 'text');
    ok(CAD.Commands.vars.lastExtract.rows.length === 4 && lines === (5 + 1) + (5 + 1) && texts.some((x) => x.text === 'Số lượng'), 'ATTEXT: bảng 5 hàng × 5 cột lên bản vẽ: ' + out.join(' / '));
    run(dx, 'ATTEXT', [null, 'No', 'Csv']); ok(/^﻿Khối,TEN,DONG,CS,Layer,X,Y,Góc\r\n/.test(CAD.Commands.vars.lastCsv.txt), 'ATTEXT CSV: tiêu đề cột');
    CAD.curDoc = d;
  }
}

console.log('— Mặt cắt liên kết với khối, HATCHEDIT, tách vùng');
{
  const H = CAD.Hatch, P = (x, y) => ({ x, y }), Ln = (a, b, c, e) => ({ type: 'line', layer: '0', p1: P(a, b), p2: P(c, e) }), hats = (d) => d.entities.filter((e) => e.type === 'hatch'), box = (h) => { const b = H.bboxOf(h); return [b.minx, b.miny, b.maxx, b.maxy].map((v) => +v.toFixed(4)).join(); };
  const rect = (x, y, w, h) => ({ type: 'pline', closed: true, pts: [P(x, y), P(x + w, y), P(x + w, y + h), P(x, y + h)].map((p) => ({ ...p, b: 0 })) }), C1 = 3000 - Math.PI * 100;
  const mk = () => { const d = new CAD.Doc(); CAD.curDoc = d; d.blocks.KA = { name: 'KA', base: P(0, 0), ents: [Ln(0, 0, 100, 0), Ln(100, 0, 100, 60), Ln(100, 60, 0, 60), Ln(0, 60, 0, 0), Ln(50, 0, 50, 60), { type: 'circle', layer: '0', c: P(25, 30), r: 10 }] }; const i = d.add({ type: 'insert', name: 'KA', p: P(0, 0), sx: 1, sy: 1, rot: 0 }); return { d, i }; };
  let { d, i } = mk(); run(d, 'H', [P(5, 5), null]); let h = hats(d)[0]; ok(h.assoc && h.assoc.src.join() === String(i.id), 'biên trong khối: liên kết với tham chiếu');
  run(d, 'M', [P(0, 0), P(-50, 0)], [i.id]); ok(h.assoc && box(h) === '-50,0,0,60', 'dời khối: mặt cắt theo đúng ô, không nhảy sang ô bên — ' + box(h)); near(E.area(h), C1, 'dời khối: giữ đảo', 1e-6);
  run(d, 'RO', [P(-50, 0), 90], [i.id]); ok(h.assoc && box(h) === '-110,0,-50,50', 'xoay khối — ' + box(h)); run(d, 'SC', [P(-50, 0), 2], [i.id]); near(E.area(h), 4 * C1, 'co giãn khối', 1e-6);
  run(d, 'M', [P(0, 0), P(7, 9)], [i.id, h.id]); ok(h.assoc && box(h) === '-163,9,-43,109', 'dời khối cùng mặt cắt: không dời hai lần — ' + box(h));
  run(d, 'BEDIT', ['KA']); const ci = d.model.find((e) => e.type === 'circle'); ci.r = 20; run(d, 'BCLOSE', ['Save']); h = hats(d)[0]; near(E.area(h), 4 * (3000 - Math.PI * 400), 'sửa định nghĩa khối: mặt cắt cập nhật', 1e-6);
  run(d, 'E', [], [i.id]); ok(!hats(d)[0].assoc, 'xoá khối: bỏ liên kết');
  { // khối ghép với nét ngoài khối; khối lồng
    const q = new CAD.Doc(); CAD.curDoc = q; q.blocks.KD = { name: 'KD', base: P(0, 0), ents: [Ln(0, 0, 0, 60)] }; q.blocks.KN = { name: 'KN', base: P(0, 0), ents: [{ type: 'insert', name: 'KD', layer: '0', p: P(0, 0), sx: 1, sy: 1, rot: 0 }] };
    const L3 = [Ln(-20, 0, 100, 0), Ln(100, 0, 100, 60), Ln(100, 60, -20, 60)].map((e) => q.add(e)), n = q.add({ type: 'insert', name: 'KN', p: P(0, 0), sx: 1, sy: 1, rot: 0 }); run(q, 'H', [P(50, 30), null]); const k = hats(q)[0]; ok(k.assoc && k.assoc.src.length === 4, 'biên gồm khối và nét rời'); run(q, 'M', [P(0, 0), P(-20, 0)], [n.id]); near(E.area(k), 7200, 'dời khối làm một cạnh: vùng nới ra', 1e-6);
    q.checkpoint('x'); q.blocks.KD.ents = [Ln(10, 0, 10, 60)]; q.blockVer = (q.blockVer || 0) + 1; H.updateAssoc(q); near(E.area(k), 6600, 'sửa khối lồng bên trong: mặt cắt cập nhật', 1e-6); L3[0].p1.y = 5; H.updateAssoc(q); ok(k.assoc === undefined || E.area(k) !== 6600, 'sửa nét ngoài: vùng cập nhật hoặc bỏ liên kết');
  }
  ({ d, i } = mk()); run(d, 'H', ['Select', [i.id], null]); h = hats(d)[0]; ok(h && h.assoc && h.assoc.sel.join() === String(i.id) && h.loops.length === 2, 'HATCH Select khối: đường bao ngoài và vòng tròn'); near(E.area(h), 6000 - Math.PI * 100, 'HATCH Select khối: diện tích', 1e-6); run(d, 'M', [P(0, 0), P(0, 5)], [i.id]); ok(h.assoc && box(h) === '0,5,100,65', 'HATCH Select khối: đi theo khối');
  for (const [tag, get] of [['DXF 2018', (x) => CAD.DXF.save(x)], ['DWG 2018', (x) => CAD.DWG.write(x, { version: 'AC1032' })], ['DWG 2000', (x) => CAD.DWG.write(x, { version: 'AC1015' })]]) for (const bare of tag === 'DXF 2018' ? [0, 1] : [0]) {
    ({ d, i } = mk()); run(d, 'H', [P(5, 5), null]); let s = get(d); if (bare) s = s.replace(/1001\r?\nCADIQQ\r?\n(1000\r?\n.*\r?\n)+/g, ''); const z = new CAD.Doc(); CAD.curDoc = z; CAD.DXF.load(z, s); const k = hats(z)[0], j = z.entities.find((e) => e.type === 'insert');
    ok(k && k.assoc && k.assoc.src.join() === String(j.id), tag + (bare ? ' (chỉ liên kết gốc AutoCAD)' : '') + ': đọc lại liên kết với khối'); run(z, 'M', [P(0, 0), P(-50, 0)], [j.id]); ok(k.assoc && box(k) === '-50,0,0,60', tag + ': dời khối sau khi đọc — ' + box(k));
  }
  { // tệp CADIQQ được AutoCAD dời khối rồi lưu: hình mới, XDATA cũ
    ({ d, i } = mk()); run(d, 'H', [P(5, 5), null]); const k0 = hats(d)[0]; k0.loops = k0.loops.map((l) => l.map((p) => ({ ...p, x: p.x - 50 }))); i.p = P(-50, 0); const z = new CAD.Doc(); CAD.curDoc = z; CAD.DXF.load(z, CAD.DXF.save(d)); const k = hats(z)[0], j = z.entities.find((e) => e.type === 'insert'); ok(k.assoc && H.inside(H.polys(k), k.assoc.seeds[0]), 'điểm chọn cũ nằm ngoài vùng: lấy theo liên kết gốc'); run(z, 'M', [P(0, 0), P(1, 0)], [j.id]); ok(box(k) === '-49,0,1,60', 'dời tiếp: đúng ô — ' + box(k));
    ({ d, i } = mk()); run(d, 'H', [P(5, 5), null]); i.p = P(70, 0); const y = CAD.DXF.save(d).replace(/(\n *71\r?\n *)1(\r?\n *91\r?\n)/, '$10$2').replace(/(\n *97\r?\n *)1\r?\n *330\r?\n.*(\r?\n)/g, '$10$2'); const w = new CAD.Doc(); CAD.curDoc = w; CAD.DXF.load(w, y); ok(hats(w).length === 1 && !hats(w)[0].assoc, 'AutoCAD đã bỏ liên kết: không gắn lại');
  }
  { // HATCHEDIT
    CAD.Commands.vars.hpIsl = 0; const q = new CAD.Doc(); CAD.curDoc = q; const [a, b, c, e, f] = [rect(0, 0, 100, 100), rect(20, 20, 60, 60), rect(40, 40, 20, 20), rect(200, 0, 50, 50), rect(300, 0, 10, 10)].map((x) => q.add(x)); run(q, 'H', ['Select', [a.id, b.id, c.id, e.id], null]); const top = q.add(Ln(0, 0, 9, 9)); let k = hats(q)[0]; near(E.area(k), 10000 - 3600 + 400 + 2500, 'mặt cắt hai vùng, đảo lồng');
    run(q, 'HATCHEDIT', ['separate Hatches'], [k.id]); let L = hats(q); ok(L.length === 2 && L[0] === k && L[0].loops.length === 3 && L[1].loops.length === 1 && L[0].assoc.sel.length === 3 && L[1].assoc.sel.join() === String(e.id) && q.entities.indexOf(L[1]) === q.entities.indexOf(k) + 1 && q.entities[q.entities.length - 1] === top, 'tách vùng: hai mặt cắt, giữ liên kết và thứ tự vẽ'); near(E.area(L[1]), 2500, 'vùng tách ra');
    run(q, 'M', [P(0, 0), P(0, 10)], [e.id]); ok(box(L[1]) === '200,10,250,60' && box(k) === '0,0,100,100', 'mỗi mặt cắt theo biên của mình'); ok(/một vùng/.test(run(q, 'HE', ['separate Hatches'], [k.id]).join()), 'một vùng: không tách'); q.undo(); q.undo(); ok(hats(q).length === 1 && hats(q)[0].loops.length === 4 && hats(q)[0].assoc, 'hoàn tác tách vùng'); q.redo(); L = hats(q); k = L[0]; ok(L.length === 2, 'làm lại');
    run(q, 'HE', ['Remove', P(41, 50)], [k.id]); near(E.area(k), 6400, 'bỏ đảo lồng trong cùng'); ok(k.assoc && k.assoc.sel.length === 2, 'bỏ đảo: vẫn liên kết với biên còn lại'); run(q, 'HE', ['ADd', 'Select', [f.id], null], [k.id]); near(E.area(k), 6500, 'thêm đường bao'); ok(k.assoc && k.assoc.sel.includes(f.id), 'thêm đường bao: liên kết');
    run(q, 'HE', ['Remove', P(20, 50)], [k.id]); near(E.area(k), 10100, 'bỏ đảo: vùng kín lại'); run(q, 'HE', ['Remove', P(0, 50)], [k.id]); ok(box(k) === '300,0,310,10' && /ít nhất/.test(run(q, 'HE', ['Remove', P(300, 5)], [k.id]).join()), 'bỏ cả vùng, không cho bỏ vòng cuối');
    run(q, 'HE', ['ASsociate', [a.id, b.id]], [k.id]); near(E.area(k), 6400, 'ASsociate: đổi hẳn đường bao'); run(q, 'HE', ['New boundary', P(50, 50), null], [k.id]); near(E.area(k), 400, 'New boundary: chọn điểm'); ok(k.assoc && k.assoc.src.join() === String(c.id), 'New boundary: liên kết'); ok(/đã được tô/.test(run(q, 'HE', ['ADd', P(50, 50), null], [k.id]).join()), 'ADd vào vùng đã tô: báo');
    run(q, 'HE', ['DIsassociate'], [k.id]); ok(!k.assoc, 'DIsassociate'); const n0 = q.entities.length; run(q, 'HE', ['recreate Boundary', 'Yes'], [k.id]); const w = q.entities[q.entities.length - 1]; ok(q.entities.length === n0 + 1 && w.type === 'pline' && k.assoc.sel.join() === String(w.id), 'recreate Boundary: đa tuyến mới, liên kết'); run(q, 'M', [P(0, 0), P(5, 5)], [w.id]); ok(box(k) === '45,45,65,65', 'theo đường bao mới');
    run(q, 'HE', ['Pattern', 'SOLID', 'Scale', 3, 'ANgle', 30], [k.id]); ok(k.pat === 'SOLID' && k.scale === 3 && Math.abs(k.ang - G.rad(30)) < 1e-12, 'mẫu, tỉ lệ, góc'); CAD.Commands.vars.hpIsl = 1;
  }
  ({ d, i } = mk()); run(d, 'H', [P(5, 5), null]); h = hats(d)[0]; run(d, 'HE', ['ADd', P(25, 30), null], [h.id]); ok(h.loops.length === 1 && Math.abs(E.area(h) - 3000) < 1e-6, 'tô thêm vào đảo của chính mặt cắt: lỗ được lấp'); ok(!h.assoc || (() => { run(d, 'M', [P(0, 0), P(3, 0)], [i.id]); return Math.abs(E.area(h) - 3000) < 1e-6; })(), 'lấp đảo trong khối: không quay lại sau khi dời');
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
  { // danh sách lớn: tập mặt cắt liên kết giữ theo nhật ký chỉ mục (không duyệt cả danh sách) — vẫn cập nhật đúng qua sửa / hoàn tác / thêm mới
    const g = mk(); const D = g.d; for (let i = 0; i < 1200; i++) D.add({ type: 'line', p1: { x: 500 + i, y: 0 }, p2: { x: 500 + i, y: 5 } }, true); D.emit('change');
    run(D, 'H', [{ x: 20, y: 30 }, null]); const H1 = hatchOf(D);
    const step = (fn) => { D.checkpoint('t'); fn(); HT.updateAssoc(D); D.emit('change'); };
    step(() => { g.R.pts[1].x = 140; g.R.pts[2].x = 140; }); near(E.area(H1), 8400 - Math.PI * 100, 'DS lớn: kéo biên → mặt cắt liên kết cập nhật', 1e-6);
    D.undo(); const H2 = hatchOf(D); const R2 = D.get(g.R.id); near(E.area(H2), A0, 'DS lớn: hoàn tác → diện tích cũ', 1e-6);
    step(() => { R2.pts[2].y = 80; R2.pts[3].y = 80; }); near(E.area(hatchOf(D)), 8000 - Math.PI * 100, 'DS lớn: sau hoàn tác (đối tượng mới) vẫn liên kết, cập nhật đúng', 1e-6);
    D.add(rect(300, 0, 50, 50)); run(D, 'H', [{ x: 320, y: 20 }, null]); const H3 = D.entities.filter((e) => e.type === 'hatch').pop(); const R3 = D.entities.find((e) => e.type === 'pline' && e.pts[0].x === 300);
    step(() => { R3.pts[1].x = 400; R3.pts[2].x = 400; }); near(E.area(H3), 5000, 'DS lớn: mặt cắt thêm sau cũng được theo dõi', 1e-6);
  }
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
  const hs = d.entities.filter((e) => e.type === 'hatch'); ok(d.entities.length === n0 + 3 && hs.length === 2 && !!hs[0].assoc && !!hs[1].assoc && [...hs[1].assoc.src, ...hs[1].assoc.sel].every((i) => ![R.id, C.id].includes(i)), 'COPY cả biên: bản sao liên kết với biên bản sao');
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
  // 12b. Gradient một màu (452 = 1, 462 = độ sáng)
  ({ d, R, C } = mk()); V.grad = { name: 'LINEAR', c1: '#0000ff', c2: '#ffff00', shift: 0 };
  run(d, 'GD', ['One', 'Color', '#336699', 0.25, { x: 20, y: 30 }, null]); h = hatchOf(d); V.grad.one = false;
  ok(h.grad.one && Math.abs(h.grad.tint - 0.25) < 1e-12 && HT.gradColors(h.grad)[1] === HT.mix('#336699', '#000000', 0.5), 'GRADIENT một màu: màu 2 = màu 1 pha đen theo độ sáng');
  ok(HT.gradSpec(h).stops[1][1] === HT.gradColors(h.grad)[1], 'GRADIENT một màu: vẽ theo màu pha');
  for (const ver of ['R2018', 'R12']) { const t = CAD.DXF.save(d, { version: ver }); const d2 = new CAD.Doc(); CAD.DXF.load(d2, t); const g2 = hatchOf(d2).grad;
    ok(g2.one && Math.abs(g2.tint - 0.25) < 1e-9 && g2.c1 === '#336699', ver + ': giữ gradient một màu'); }
  { const t = CAD.DXF.save(d, { version: 'R2018' }); ok(/\n\s*452\r?\n\s*1\r?\n\s*462\r?\n0\.25\r?\n/.test(t), 'R2018: mã 452 = 1, 462 = 0.25 cho AutoCAD'); }
  // 12c. Liên kết gốc AutoCAD: 71 = 1, mỗi vòng 97 + 330, đối tượng biên có {ACAD_REACTORS
  {
    const strip = (t) => { const L = t.split(/\r?\n/); const out = []; let type = null, skip = false; // bỏ XDATA CADIQQ của HATCH (giống file AutoCAD ghi)
      for (let k = 0; k + 1 < L.length; k += 2) { const c = +L[k], v = L[k + 1]; if (c === 0) { type = v.trim(); skip = false; } if (type === 'HATCH' && c === 1001) skip = v.trim() === 'CADIQQ'; else if (c >= 1000 && skip) continue; if (skip && c === 1001) continue; if (!(type === 'HATCH' && skip)) out.push(L[k], v); }
      return out.join('\r\n'); };
    const recs = (t, type) => { const L = t.split(/\r?\n/); const out = []; let cur = null; for (let k = 0; k + 1 < L.length; k += 2) { const c = +L[k], v = L[k + 1].trim(); if (c === 0) { cur = v === type ? [] : null; if (cur) out.push(cur); } if (cur) cur.push([c, v]); } return out; };
    const d = new CAD.Doc(); const ln = [[0, 0, 100, 0], [100, 0, 100, 60], [100, 60, 0, 60], [0, 60, 0, 0]].map(([a, b, c2, e2]) => d.add({ type: 'line', p1: { x: a, y: b }, p2: { x: c2, y: e2 } }));
    const ci = d.add({ type: 'circle', c: { x: 70, y: 30 }, r: 10 }); const pl = d.add(rect(200, 0, 50, 40));
    run(d, 'H', [{ x: 20, y: 30 }, { x: 220, y: 20 }, null]); const h = hatchOf(d);
    ok(h.assoc && h.loops.length === 3, 'HATCH liên kết: 4 đoạn + đảo tròn + hình chữ nhật đa tuyến');
    const t = CAD.DXF.save(d, { version: 'R2018' }); const H0 = recs(t, 'HATCH')[0];
    const hh = H0.find((x) => x[0] === 5)[1];
    ok(H0.some((x) => x[0] === 71 && x[1] === '1'), 'R2018: HATCH mã 71 = 1 (liên kết)');
    const n97 = H0.filter((x) => x[0] === 97).map((x) => +x[1]); const lines = recs(t, 'LINE'), circ = recs(t, 'CIRCLE')[0], lw = recs(t, 'LWPOLYLINE')[0];
    ok(JSON.stringify(n97) === '[4,1,1]', 'R2018: mỗi vòng ghi số đối tượng nguồn (97): ' + JSON.stringify(n97));
    const hOf = (r) => r.find((x) => x[0] === 5)[1]; const src330 = H0.filter((x) => x[0] === 330).map((x) => x[1]);
    ok([...lines.map(hOf), hOf(circ), hOf(lw)].every((x) => src330.includes(x)), 'R2018: 330 trỏ đúng handle 4 đoạn, đường tròn, đa tuyến');
    const react = (r) => { const k = r.findIndex((x) => x[0] === 102 && x[1] === '{ACAD_REACTORS'); return k >= 0 && r[k + 1][0] === 330 && r[k + 1][1] === hh && r[k + 2][1] === '}' && k < r.findIndex((x, q) => q > k + 2 && x[0] === 100); };
    ok([...lines, circ, lw].every(react), 'R2018: đối tượng biên có {ACAD_REACTORS trỏ về mặt cắt, trước AcDbEntity');
    const nEdge = H0.filter((x) => x[0] === 72).length; ok(H0.filter((x) => x[0] === 92).map((x) => +x[1]).join() === '5,20,7' && nEdge >= 6, 'R2018: vòng nhiều đối tượng ghi dạng cạnh (92 = 5, đảo 20), đa tuyến một nguồn ghi dạng đa tuyến (92 = 7)');
    // đọc lại file kiểu AutoCAD (không có XDATA CADIQQ): dựng liên kết từ 330 và điểm chọn 98
    const d2 = new CAD.Doc(); CAD.DXF.load(d2, strip(t)); const h2 = hatchOf(d2);
    ok(h2 && h2.assoc && h2.assoc.sel.length === 1 && h2.assoc.seeds.length === 1 && h2.assoc.src.length === 5, 'Đọc liên kết gốc: đa tuyến + đường tròn (chọn đối tượng), 4 đoạn (chọn điểm): ' + JSON.stringify(h2 && h2.assoc && { sel: h2.assoc.sel, seeds: h2.assoc.seeds, src: h2.assoc.src, outer: h2.assoc.outer }));
    near(E.area(h2), 6000 - Math.PI * 100 + 2000, 'Đọc liên kết gốc: diện tích', 1e-6);
    const C2 = d2.entities.find((e) => e.type === 'circle'); run(d2, 'M', [{ x: 70, y: 30 }, { x: 40, y: 30 }], [C2.id]);
    ok(hatchOf(d2).assoc && HT.polys(hatchOf(d2)).some((P) => P.every((p) => Math.abs(G.dist(p, { x: 40, y: 30 }) - 10) < 1e-6)), 'Đọc liên kết gốc: dời đảo → mặt cắt cập nhật');
    const L2 = d2.entities.find((e) => e.type === 'line' && e.p1.x === 100 && e.p2.x === 100);
    const P2 = d2.entities.find((e) => e.type === 'pline'); run(d2, 'SC', [{ x: 200, y: 0 }, 2], [P2.id]);
    near(E.area(hatchOf(d2)), 6000 - Math.PI * 100 + 8000, 'Đọc liên kết gốc: phóng to đa tuyến ×2 → mặt cắt theo', 1e-6);
    ok(!!L2, 'đoạn biên vẫn còn');
    // edgesOf: cung ngược chiều kim đồng hồ ghi góc âm, đọc lại đúng
    const dq = new CAD.Doc(); const q = dq.add({ type: 'pline', closed: true, pts: [{ x: 0, y: 0, b: 0 }, { x: 40, y: 0, b: -0.6 }, { x: 40, y: 30, b: 0 }, { x: 0, y: 30, b: 0.4 }] });
    const lq = dq.add({ type: 'line', p1: { x: -50, y: -50 }, p2: { x: -40, y: -50 } }); // để vòng có 2 nguồn → buộc ghi dạng cạnh
    dq.add({ type: 'hatch', loops: [HT.loopFromEntity(q)], pat: 'SOLID', scale: 1, ang: 0, org: { x: 0, y: 0 }, assoc: { seeds: [], outer: [], src: [lq.id], sel: [q.id] } });
    const tq = CAD.DXF.save(dq, { version: 'R2018' }); const dq2 = new CAD.Doc(); CAD.DXF.load(dq2, strip(tq.replace(/(\n\s*92\r?\n\s*)6(\r?\n)/, '$15$2')));
    near(E.area(hatchOf(dq2)), E.area(hatchOf(dq)), 'Cung lồi/lõm trong vòng: diện tích giữ nguyên qua DXF', 1e-6);
  }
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
    ok(h2 && h2.pdef && h2.pdef.length === 2 && (!hatchOf(d).assoc || !!h2.assoc), 'HATCH không XDATA: dựng lại định nghĩa mẫu (và liên kết gốc) từ DXF');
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
  ok(cl && cl.closed && CV.sClosedGeom(cl) && [{ x: 20, y: 50 }, { x: 0, y: 70 }].every((q) => E.hitDist(cl, q) < 1e-6), 'SPLINE Close: spline kín qua mọi điểm');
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
  const elx = d.entities.find((e) => e.type === 'ellipse'); run(d, 'SC', [{ x: 0, y: 0 }, 2], [elx.id]); hh = d.entities.find((e) => e.type === 'hatch'); ok(hh.assoc && Math.abs(E.area(hh) / (Math.PI * 3200) - 1) < 1e-4, 'HATCH liên kết theo elip khi SCALE');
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

console.log('— CẤP THOÁT NƯỚC');
{
  const B = CAD.Blocks, LIB = B.LIBRARY;
  const W = Object.entries(LIB).filter(([, v]) => v.group.startsWith('Cấp thoát nước'));
  ok(W.length >= 60 && new Set(W.map(([, v]) => v.group)).size === 3, 'thư viện cấp thoát nước: ' + W.length + ' ký hiệu, 3 nhóm');
  const ends = (v) => v.ents.filter((e) => e.type === 'line').flatMap((e) => [e.p1, e.p2]);
  const has = (v, p) => ends(v).some((q) => G.eq(q, p, 1e-9));
  const inline = ['W-VAN-CONG', 'W-VAN-CAU', 'W-VAN-BI', 'W-VAN-BUOM', 'W-VAN-1CHIEU', 'W-VAN-GIAMAP', 'W-VAN-3NGA', 'W-VAN-DIENTU', 'W-VAN-DONGCO', 'W-YLOC', 'W-DONGHO-NUOC', 'W-KHOP-MEM', 'W-MATBICH', 'W-RACCO', 'W-CONTHU', 'W-BOM'];
  const bad = inline.filter((k) => !(has(LIB[k], { x: 0, y: 0 }) && has(LIB[k], { x: 10, y: 0 })));
  ok(!bad.length, 'van / phụ kiện trên ống: đầu vào (0,0), đầu ra (10,0)' + (bad.length ? ': ' + bad.join(', ') : ''));
  ok(['W-VAN-GOC', 'W-VAN-ANTOAN', 'W-VAN-3NGA'].every((k) => has(LIB[k], { x: 5, y: -5 })), 'van góc / an toàn / ba ngả: nhánh ra tại (5,-5)');
  const bb = (k) => { const b = G.bboxEmpty(); for (const e of LIB[k].ents) { const q = CAD.E.bbox(e); if (G.bboxValid(q)) { G.bboxAdd(b, { x: q.minx, y: q.miny }); G.bboxAdd(b, { x: q.maxx, y: q.maxy }); } } return b; };
  const fx = { 'W-XI-BET': [500, 700], 'W-XI-XOM': [430, 560], 'W-LAVABO': [550, 450], 'W-BONTAM-1700': [1700, 750], 'W-KHAYTAM-900': [900, 900], 'W-CHAUBEP-2': [1200, 500], 'W-TIEU-NAM': [360, 350] };
  ok(Object.entries(fx).every(([k, [w, h]]) => { const b = bb(k); return Math.abs(b.maxx - b.minx - w) < 1e-6 && Math.abs(b.maxy - h) < 1e-6 && Math.abs(b.miny) < 1e-6 && Math.abs(b.minx + b.maxx) < 1e-6; }), 'thiết bị vệ sinh: kích thước thật, điểm chèn giữa cạnh áp tường');
  const d = new CAD.Doc(); run(d, 'I', ['W-ONGDUNG-TX', { x: 0, y: 0 }, null, null, 'TX3']); run(d, 'I', ['W-DODOC', { x: 50, y: 0 }, null, null, null]);
  ok(d.entities[0].atts.TAG === 'TX3' && d.entities[1].atts.DOC === 'i = 2%', 'chèn ống đứng hỏi số hiệu (TX3); độ dốc mặc định i = 2%');
  run(d, 'I', ['W-LAVABO-BAN', { x: 0, y: 1000 }, null, null]); const lv = d.entities[2]; lv.dyn = { dist: 1600 };
  const xb = G.bboxEmpty(); for (const e of B.expand(lv, d)) { const q = CAD.E.bbox(e, d); if (G.bboxValid(q)) { G.bboxAdd(xb, { x: q.minx, y: q.miny }); G.bboxAdd(xb, { x: q.maxx, y: q.maxy }); } }
  ok(Math.abs(xb.maxx - xb.minx - 1600) < 1e-6, 'bàn đá lavabo kéo giãn 1200 → 1600');
  const d2 = new CAD.Doc(); CAD.DXF.load(d2, CAD.DXF.save(d, { version: 'R2018' }));
  ok(d2.entities[0].atts.TAG === 'TX3' && B.expand(d2.entities[2], d2).some((e) => e.type === 'ellipse'), 'R2018: giữ số hiệu ống đứng và elip của chậu');
  const I = CAD.I18N; I.setLang('en'); ok(I.t('Bồn cầu bệt 380×700') === 'Close-coupled WC 380×700' && I.t('Van bướm') === 'Butterfly valve', 'EN: tên ký hiệu cấp thoát nước'); I.setLang('vi');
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
  { // nạp hàng loạt bằng Rust (rt_order) dựng cây giống hệt bản JS: ngẫu nhiên, trùng toạ độ, lưới, miny NaN, nhiều cỡ
    const shape = (t) => { const o = []; const w = (n) => { if (n.leaf) { o.push('[' + n.children.map((c) => c.i).join(',') + ']'); return; } o.push('('); n.children.forEach(w); o.push(')'); }; w(t.data); return o.join(''); };
    const sets = [];
    for (const n of [2000, 2001, 9 * 9 * 9 * 9, 20000, 70000]) { const a = []; for (let i = 0; i < n; i++) { const x = R() * 1000, y = R() * 1000; a.push({ minx: x, miny: y, maxx: x + 1, maxy: y + 1, i }); } sets.push(a); }
    { const a = []; for (let i = 0; i < 30000; i++) { const x = Math.floor(R() * 40), y = Math.floor(R() * 25); a.push({ minx: x, miny: y, maxx: x + 1, maxy: y + 1, i }); } sets.push(a); } // nhiều phần tử bằng nhau
    { const a = []; for (let i = 0; i < 12000; i++) a.push({ minx: i % 100, miny: i % 7 === 0 ? NaN : Math.floor(i / 100), maxx: i % 100 + 1, maxy: 5, i }); sets.push(a); }
    let same = 0; const why = [];
    for (const a of sets) {
      CAD.RTree.RS.use = false; const tj = new CAD.RTree(9).load(a); CAD.RTree.RS.use = true; const tr = new CAD.RTree(9).load(a);
      if (shape(tj) === shape(tr) && tj.data.height === tr.data.height) same++; else why.push(a.length);
    }
    ok(CAD.GL.GLK.ex && CAD.GL.GLK.ex.rt_order && same === sets.length, 'R-tree: nạp hàng loạt bằng Rust dựng cây giống hệt bản JS (' + same + '/' + sets.length + ' bộ' + (why.length ? ', khác: ' + why.join(' ') : '') + ')');
  }
  { // khung bao lối nhanh (đoạn, đa tuyến không cung) = khung bao từ E.tess như trước
    const viaTess = (e) => { const b = CAD.G.bboxEmpty(); for (const pl of CAD.E.tess(e)) for (const p of pl) CAD.G.bboxAdd(b, p); return b; };
    const es = [{ type: 'pline', pts: [] }, { type: 'pline', pts: [{ x: 3, y: 4 }] }, { type: 'pline', pts: [{ x: 1, y: 1 }, { x: 1, y: 1 + 1e-13 }] }, { type: 'line', p1: { x: 5, y: -1 }, p2: { x: -2, y: 7 } }];
    for (let t = 0; t < 300; t++) {
      const n = 1 + Math.floor(R() * 8), pts = []; for (let i = 0; i < n; i++) { const dup = i && R() < 0.3; pts.push(dup ? { x: pts[i - 1].x + (R() < 0.5 ? 1e-13 : 0), y: pts[i - 1].y } : { x: R() * 100, y: R() * 100, b: t % 5 === 0 && R() < 0.3 ? 0.5 : 0 }); }
      es.push({ type: 'pline', pts, closed: t % 2 === 0 });
    }
    const bad = es.filter((e) => { const a = CAD.E.bbox(e), b = viaTess(e); return !['minx', 'miny', 'maxx', 'maxy'].every((k) => Object.is(a[k], b[k])); }).length;
    ok(!bad, 'khung bao nhanh của đoạn / đa tuyến trùng khung bao qua E.tess (' + es.length + ' đối tượng)');
  }
  { // chỉ mục dựng theo lát lúc mở file (prime): chữ ký băm sau — sửa có báo, sửa không báo, đổi màu trong lệnh vẫn hoàn tác được
    const d2 = new CAD.Doc(); for (let i = 0; i < 25000; i++) d2.add({ type: 'line', p1: { x: i, y: 0 }, p2: { x: i + 0.5, y: 1 }, layer: '0', color: 'BYLAYER' }, true); d2.emit('change');
    const S = CAD.Spatial, ix = S.lazyIndex(d2, d2.model); let k = 0; while (!ix.prime(5) && k < 1e4) k++;
    const q = (x) => S.query(d2, d2.model, { minx: x - 0.1, miny: 0.4, maxx: x + 0.1, maxy: 0.6 }).map((e) => e.p1.x).join();
    ok(k > 0 && ix.unsig === 25000 && q(100) === '100' && q(24999) === '24999', 'chỉ mục dựng theo lát: đúng, chữ ký chưa băm (' + k + ' lát)');
    const a = d2.model[100]; a.p1 = { x: 5000.2, y: 0 }; a.p2 = { x: 5000.7, y: 1 }; d2.touch(a); d2.emit('change');
    ok(q(100) === '' && q(5000.3).split(',').length === 2 && ix.unsig === 24999, 'chỉ mục dựng theo lát: sửa có báo (touch) → cập nhật ngay');
    const b = d2.model[200]; b.p1 = { x: 7000.2, y: 0 }; b.p2 = { x: 7000.7, y: 1 }; d2.emit('change'); ix.audit(Infinity);
    ok(q(200) === '' && q(7000.3).split(',').length === 2 && ix.unsig === 0, 'chỉ mục dựng theo lát: sửa không báo → rà soát nền tìm ra (hình bao đổi)');
    const ix2 = S.lazyIndex(d2, d2.model); ix2.rev = -1; ix2.map.clear(); ix2.tree.clear(); k = 0; while (!ix2.prime(1e9) && k < 10) k++;
    const v0 = ix2.ver; d2.checkpoint('màu'); const c = d2.model[300]; c.color = 3; d2.emit('change'); // đổi màu không báo, trong lệnh
    const ch = ix2.changesSince(v0); d2.checkpoint('x'); const und = d2.undo();
    ok(ix2.unsig === 0 && ch && ch.includes(c) && d2.model[300].color === 'BYLAYER', 'chỉ mục dựng theo lát: đổi màu không báo trong lệnh vẫn được ghi và hoàn tác (' + und + ')');
  }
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
  // Đồng bộ chỉ mục theo đối tượng thay đổi (bản vẽ lớn): không băm lại cả bản vẽ, thay đổi không báo được rà soát tìm ra
  const S = CAD.Spatial; const N = S.QUICK + 5000; const old = CAD.curDoc;
  const d = new CAD.Doc(); CAD.curDoc = d;
  for (let i = 0; i < N; i++) d.add({ type: 'line', p1: { x: (i % 500) * 10, y: Math.floor(i / 500) * 10 }, p2: { x: (i % 500) * 10 + 5, y: Math.floor(i / 500) * 10 + 5 } }, true);
  d.emit('change'); d.primeUndo();
  const ix = S.indexOf(d, d.model); const q0 = ix.stats.quick;
  const at = (x, y) => S.query(d, d.model, { minx: x - 0.1, miny: y - 0.1, maxx: x + 0.1, maxy: y + 0.1 });
  // thêm (ở cuối) — nhánh nhanh
  let t0 = Date.now(); const ne = d.add({ type: 'circle', c: { x: -100, y: -100 }, r: 1 }); const tAdd = Date.now() - t0;
  ok(at(-100, -99).includes(ne) && ix.stats.quick === q0 + 1, `thêm đối tượng: đồng bộ nhanh (${ix.stats.last} ms), tìm thấy ngay`);
  // sửa tại chỗ có báo (E.transform tự báo)
  const e1 = d.model[123]; E.transform(e1, CAD.M.translate(0, -1000)); d.emit('change');
  ok(at(e1.p1.x, e1.p1.y).includes(e1) && ix.unver, 'sửa có báo: chỉ mục cập nhật ngay, còn chờ rà soát nền');
  // sửa tại chỗ KHÔNG báo: rà soát tìm ra; hoàn tác vẫn đúng
  d.checkpoint('sửa ngầm'); const e2 = d.model[456]; const p0 = Object.assign({}, e2.p1); e2.p1 = { x: -500, y: -500 }; d.emit('change'); S.indexOf(d, d.model);
  const vq = ix.ver; ok(ix.audit(Infinity) && ix.ver === vq + 1 && at(-500, -500).includes(e2), 'sửa không báo: rà soát tìm ra, ghi phiên bản mới');
  d.checkpoint('x'); d.undo();
  const e2b = d.model[456]; ok(e2b.p1.x === p0.x && e2b.p1.y === p0.y && at(p0.x, p0.y).includes(e2b), 'hoàn tác thay đổi không báo: khôi phục đúng, chỉ mục khớp');
  // không báo + chốt hoàn tác trước khi rà soát nền chạy: changesSince chính xác rà ngay
  d.checkpoint('ngầm 2'); const e3 = d.model[789]; const c3 = e3.p2.x; e3.p2 = { x: 9999, y: 9999 }; d.emit('change'); S.indexOf(d, d.model);
  ok(ix.unver, 'trước rà soát: chỉ mục chưa kiểm hết');
  d.undo(); ok(d.model[789].p2.x === c3, 'hoàn tác ngay (chưa rà nền): vẫn khôi phục đúng');
  // xoá giữa danh sách
  const gone = d.model[1000]; d.remove([gone.id]);
  ok(!at(gone.p1.x, gone.p1.y).includes(gone) && d.model.every((e, i) => i === 0 || ix.map.get(e).ord > ix.map.get(d.model[i - 1]).ord), 'xoá giữa danh sách: bỏ khỏi chỉ mục, thứ tự vẽ cập nhật');
  // chèn giữa (hoàn tác xoá) và đổi thứ tự vẽ: thứ tự trong kết quả truy vấn theo đúng danh sách
  d.checkpoint('xoá'); d.remove([d.model[2000].id, d.model[2001].id]); d.checkpoint('y'); d.undo(); S.indexOf(d, d.model);
  const mv = d.model.splice(10, 1)[0]; d.model.splice(5000, 0, mv); d.emit('change'); S.indexOf(d, d.model);
  ok(d.model.every((e, i) => i === 0 || ix.map.get(e).ord > ix.map.get(d.model[i - 1]).ord) && ix.map.size === d.model.length, 'chèn giữa / dời thứ tự: thứ tự vẽ vẫn tăng dần, đủ phần tử');
  { // sửa trong lúc nền hoàn tác đang dựng dần: lần chốt đầu chỉ xét nhật ký chỉ mục, vẫn không lẫn vào bước hoàn tác
    const D2 = new CAD.Doc(); CAD.curDoc = D2; for (let i = 0; i < N; i++) D2.add({ type: 'line', p1: { x: i, y: 0 }, p2: { x: i, y: 1 } }, true); D2.emit('change'); S.indexOf(D2, D2.model);
    ok(D2.primeUndo(0) === false, 'nền hoàn tác dựng dần (chưa xong sau một lát)');
    D2.model[3].p1 = { x: -7, y: -7 }; D2.model[N - 2].p2 = { x: 9, y: 9 }; D2.add({ type: 'circle', c: { x: 0, y: 0 }, r: 1 });
    while (!D2.primeUndo(5)); const ixx = S.indexOf(D2, D2.model);
    ok(!D2.undo_.base.full, 'dựng xong: không phải đối chiếu toàn bộ ở lần chốt đầu');
    D2.checkpoint('X'); D2.model[100].p1 = { x: 5, y: 5 }; D2.emit('change'); D2.checkpoint('Y'); D2.undo();
    ok(D2.model[100].p1.x === 100 && D2.model[3].p1.x === -7 && D2.model[N - 2].p2.x === 9 && D2.model.length === N + 1 && D2.undoStack.length === 0, 'hoàn tác chỉ trả bước X; sửa trong lúc dựng nền giữ nguyên');
    CAD.curDoc = d;
  }
  { // hoàn tác/làm lại: thay đổi đã biết hết → chỉ mục vẫn chính xác, bước kế không phải rà soát; sửa ngầm sau đó vẫn bị phát hiện
    CAD.curDoc = d; const ixd = S.indexOf(d, d.model); ixd.audit(Infinity);
    d.checkpoint('a'); E.transform(d.model[50], CAD.M.translate(2, 0)); d.emit('change'); d.checkpoint('b'); E.transform(d.model[60], CAD.M.translate(2, 0)); d.emit('change');
    S.indexOf(d, d.model); ixd.audit(Infinity); const x60 = d.model[60].p1.x;
    d.undo(); ok(!ixd.unver, 'sau hoàn tác: chỉ mục vẫn chính xác (không cần rà soát)');
    const e70 = d.model[70]; e70.p1 = { x: -333, y: -333 }; d.emit('change'); S.indexOf(d, d.model);
    ok(ixd.unver, 'sửa ngầm sau hoàn tác: chỉ mục chờ rà soát (không tin nhầm)');
    d.redo(); ok(d.model[60].p1.x === x60 && d.model[70].p1.x === -333, 'làm lại: đúng; sửa ngầm giữ nguyên');
    d.undo(); ok(d.model[70].p1.x === -333 && d.model[60].p1.x === x60 - 2, 'hoàn tác lại: chỉ trả bước của nó');
  }
  { // hoàn tác xoá nhiều đối tượng rải rác: chèn lại một lượt, đúng thứ tự
    const ids0 = d.model.map((e) => e.id).join(); const del = []; for (let i = 7; i < d.model.length; i += 997) del.push(d.model[i].id); del.push(d.model[0].id, d.model[d.model.length - 1].id);
    d.checkpoint('erase'); d.remove(del); d.checkpoint('z'); const n1 = d.model.length;
    let t0 = Date.now(); d.undo(); const tu = Date.now() - t0;
    ok(d.model.map((e) => e.id).join() === ids0 && del.every((id) => d.get(id) && d.get(id) === d.model.find((e) => e.id === id)), `hoàn tác xoá ${del.length} đối tượng rải rác: thứ tự và bảng id đúng (${tu} ms)`);
    d.redo(); ok(d.model.length === n1 && del.every((id) => !d.get(id)), 'làm lại xoá: đúng'); d.undo(); ok(d.model.map((e) => e.id).join() === ids0, 'hoàn tác lần nữa: đúng thứ tự');
    const ixe = S.indexOf(d, d.model); ok(d.model.every((e, i) => i === 0 || ixe.map.get(e).ord > ixe.map.get(d.model[i - 1]).ord), 'chỉ mục: thứ tự vẽ khớp sau chèn lại');
  }
  { // dời nhiều đối tượng (trên 25 %): dựng lại cây một lượt, truy vấn vẫn đúng
    const many = d.model.slice(0, Math.floor(d.model.length * 0.3)); const rb = S.indexOf(d, d.model).stats.rebuilds;
    for (const e of many) E.transform(e, CAD.M.translate(0, 100000)); d.emit('change'); const ixm = S.indexOf(d, d.model);
    const e0 = many[17], e1 = d.model[d.model.length - 5];
    ok(ixm.stats.rebuilds === rb + 1 && at(e0.p1.x, e0.p1.y).includes(e0) && at(e1.p1.x, e1.p1.y).includes(e1) && ixm.tree.size === d.model.length - d.model.filter((e) => !ixm.map.get(e).ok).length, 'dời 30 % đối tượng: dựng lại cây một lượt, truy vấn đúng');
    for (const e of many) E.transform(e, CAD.M.translate(0, -100000)); d.emit('change'); S.indexOf(d, d.model);
  }
  // đo: đồng bộ nhanh so với đồng bộ đầy đủ
  t0 = Date.now(); for (let k = 0; k < 20; k++) { const e = d.model[k * 7]; E.transform(e, CAD.M.translate(1, 0)); d.emit('change'); S.indexOf(d, d.model); } const tq = (Date.now() - t0) / 20;
  t0 = Date.now(); for (let k = 0; k < 5; k++) { ix.pendAll = true; d.model[k].color = k + 1; d.emit('change'); S.indexOf(d, d.model); } const tf = (Date.now() - t0) / 5;
  ok(tq < tf, `đồng bộ nhanh ${tq.toFixed(2)} ms/lần so với đầy đủ ${tf.toFixed(2)} ms/lần (${N} đối tượng; thêm ${tAdd} ms)`);
  CAD.curDoc = old;
}
{
  // Chia nhỏ hình cho lớp GPU: sai số dây cung ≤ tol, nối liền đúng đầu–cuối
  const GL = CAD.GL; const tol = 0.01;
  const maxErr = (polys, f) => { let m = 0; for (const P of polys) for (let i = 0; i + 3 < P.length; i += 2) m = Math.max(m, f((P[i] + P[i + 2]) / 2, (P[i + 1] + P[i + 3]) / 2)); return m; };
  const c = GL.tess({ type: 'circle', c: { x: 5, y: 5 }, r: 10 }, tol);
  ok(c.length === 1 && Math.abs(maxErr(c, (x, y) => 10 - Math.hypot(x - 5, y - 5))) <= tol && G.eq({ x: c[0][0], y: c[0][1] }, { x: c[0][c[0].length - 2], y: c[0][c[0].length - 1] }, 1e-9), 'GPU: đường tròn khép kín, sai số dây cung ≤ tol');
  const ar = GL.tess({ type: 'arc', c: { x: 0, y: 0 }, r: 5, a1: 0, a2: Math.PI / 2 }, tol)[0];
  ok(G.eq({ x: ar[0], y: ar[1] }, { x: 5, y: 0 }, 1e-9) && G.eq({ x: ar[ar.length - 2], y: ar[ar.length - 1] }, { x: 0, y: 5 }, 1e-9), 'GPU: cung đúng điểm đầu/cuối');
  { // nét đứt như AutoCAD: mỗi cạnh đa tuyến là một đoạn riêng (chu kỳ bắt đầu lại ở đỉnh), trừ khi bật PLINEGEN
    const sq = { type: 'pline', closed: true, pts: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }] };
    const a1 = GL.tess(sq, tol), a2 = GL.tess(Object.assign({ ltgen: true }, sq), tol);
    ok(a1.length === 4 && a1.every((P) => P.length === 4) && a2.length === 1 && a2[0].length === 10, 'GPU: cạnh đa tuyến tách riêng cho nét đứt (PLINEGEN thì liền)');
    const P = (x) => x.map(([c, v]) => `${c}\n${v}`).join('\n') + '\n';
    const dg = new CAD.Doc(); CAD.DXF.load(dg, P([[0, 'SECTION'], [2, 'ENTITIES'], [0, 'LWPOLYLINE'], [8, '0'], [90, 2], [70, 129], [10, 0], [20, 0], [10, 5], [20, 0], [0, 'ENDSEC'], [0, 'EOF']]));
    const pg = dg.model[0]; ok(pg && pg.ltgen && pg.closed, 'DXF: đọc cờ PLINEGEN (70 & 128)');
    const back = new CAD.Doc(); CAD.DXF.load(back, CAD.DXF.save(dg, { version: 'R2018' })); ok(back.model[0] && back.model[0].ltgen, 'DXF: ghi lại giữ PLINEGEN');
  }
  { // mặt cắt cho GPU: quét dải y / cắt mẫu theo cạnh — khớp các hàm gốc của CAD.Hatch
    const Hh = CAD.Hatch; const triArea = (T) => { let A = 0; for (let i = 0; i < T.length; i += 6) A += Math.abs((T[i + 2] - T[i]) * (T[i + 5] - T[i + 1]) - (T[i + 4] - T[i]) * (T[i + 3] - T[i + 1])) / 2; return A; };
    const segLen = (S) => { let L = 0; for (let i = 0; i < S.length; i += 4) L += Math.hypot(S[i + 2] - S[i], S[i + 3] - S[i + 1]); return L; };
    const outer = [{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 30, b: 0.4 }, { x: 0, y: 30 }], hole = [{ x: 10, y: 8 }, { x: 25, y: 8, b: 1 }, { x: 25, y: 20 }, { x: 10, y: 20 }];
    const tri = [{ x: 50, y: 0 }, { x: 80, y: 5 }, { x: 60, y: 25 }];
    let okA = true, okS = true, msg = '';
    for (const pat of ['ANSI31', 'ANSI32', 'ANSI33', 'ANSI37', 'ANSI38', 'NET', 'DOTS', 'BRICK', 'EARTH', 'CROSS']) {
      if (!Hh.PATTERNS[pat]) continue;
      const h = { type: 'hatch', loops: [outer, hole, tri], pat, scale: 0.7, ang: 0.3 };
      const ta = triArea(GL.fillTris(Hh.polys(h))), ha = Math.abs(Hh.areaOf(h)) + Math.abs(Hh.loopArea(tri)) * 0; // tam giác rời: areaOf tính cả
      const ref = Hh.trapezoids(h).reduce((q, [a1, b1, c1, d1]) => q + ((b1.x - a1.x) + (d1.x - c1.x)) / 2 * (c1.y - a1.y), 0);
      if (Math.abs(ta - ref) > 1e-6 * ref) { okA = false; msg += ` ${pat}:diện tích ${ta}≠${ref}`; }
      const s1 = segLen(GL.patSegs(h, Hh.polys(h))), s2 = Hh.segments(h).reduce((q, [p1, p2]) => q + G.dist(p1, p2), 0);
      if (Math.abs(s1 - s2) > 1e-6 * Math.max(1, s2)) { okS = false; msg += ` ${pat}:mẫu ${s1.toFixed(4)}≠${s2.toFixed(4)}`; }
    }
    ok(okA, 'GPU mặt cắt: tam giác phủ đúng diện tích vùng chẵn–lẻ (có lỗ, cung)' + msg);
    ok(okS, 'GPU mặt cắt: đoạn mẫu cắt theo vùng khớp CAD.Hatch.segments (kể cả nét đứt)' + msg);
    { // OLE nhúng: WMF → nét, vùng tô, chữ trong khung (gốc dưới trái, y lật)
      const recs = []; const R = (fn, ws) => recs.push([fn, ws]);
      R(0x020b, [0, 0]); R(0x020c, [100, 200]); // gốc cửa sổ (0,0), cỡ 200×100 (thứ tự y, x)
      R(0x02fa, [0, 1, 0, 0, 0]); R(0x012d, [0]); // bút đen → đối tượng 0
      R(0x02fc, [0, 0x00ff, 0, 0]); R(0x012d, [1]); // chổi đỏ (0x0000FF = R) → đối tượng 1
      R(0x0214, [0, 0]); R(0x0213, [100, 200]); // nét chéo từ trên trái xuống dưới phải
      R(0x041b, [50, 100, 10, 20]); // hình chữ nhật l=20 t=10 r=100 b=50: tô đỏ + viền
      const lf = new Array(25).fill(0); lf[0] = -20 & 0xffff; lf[9] = 'A'.charCodeAt(0) | ('r'.charCodeAt(0) << 8); R(0x02fb, lf); R(0x012d, [2]);
      R(0x012e, [24]); R(0x0a32, [60, 40, 2, 0, 'H'.charCodeAt(0) | ('i'.charCodeAt(0) << 8)]); // chữ "Hi" tại (40,60), căn đường chân chữ
      R(0x0000, []);
      const words = [1, 9, 0x300, 0, 0, 0, 0, 0, 0];
      for (const [fn, ws] of recs) words.push((3 + ws.length) & 0xffff, (3 + ws.length) >> 16, fn, ...ws);
      const w = new Uint8Array(words.length * 2); words.forEach((v, i) => { w[i * 2] = v & 255; w[i * 2 + 1] = (v >> 8) & 255; });
      const E = CAD.OLE.wmfToEnts(w, 20, 10, { layer: 'L' });
      const ln = E.find((e) => e.type === 'line'), ha = E.find((e) => e.type === 'hatch'), tx = E.find((e) => e.type === 'text');
      ok(ln && ln.color === 7 && Math.abs(ln.p1.y - 10) < 1e-9 && Math.abs(ln.p2.x - 20) < 1e-9 && Math.abs(ln.p2.y) < 1e-9, 'OLE: nét WMF đổi toạ độ (y lật), đen → màu 7');
      ok(ha && ha.color === '#ff0000' && Math.abs(Math.min(...ha.loops[0].map((q) => q.x)) - 2) < 1e-9 && Math.abs(Math.max(...ha.loops[0].map((q) => q.y)) - 9) < 1e-9, 'OLE: hình chữ nhật tô → hatch SOLID đúng màu, đúng chỗ');
      ok(tx && tx.text === 'Hi' && tx.layer === 'L' && Math.abs(tx.p.x - 4) < 1e-9 && Math.abs(tx.p.y - 4) < 1e-9 && tx.h > 0.9 && tx.h < 1.6, 'OLE: chữ ExtTextOut giữ nội dung, vị trí, cỡ');
      ok(CAD.OLE.toEnts(new Uint8Array(10)) === null, 'OLE: dữ liệu hỏng → null, không lỗi');
    }
    // nhân Rust (rust/glkern) cho kết quả trùng từng bit với bản JS, kể cả khi vượt giới hạn (null)
    ok(!!GL.GLK.ex, 'GPU mặt cắt: nạp được nhân Rust/WebAssembly (js/glk-wasm.js)');
    { // SDF atlas chữ: Rust trùng từng byte với JS (ảnh rỗng, đặc, ngẫu nhiên, đĩa mềm, nét mảnh)
      let seed = 7; const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
      const imgs = [];
      const mk = (w, h, fa) => { const img = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) img[(y * w + x) * 4 + 3] = fa(x, y); imgs.push([img, w, h]); };
      mk(40, 30, () => 0); mk(17, 23, () => 255); mk(64, 85, () => Math.floor(rnd() * 256));
      mk(70, 86, (x, y) => Math.max(0, Math.min(255, Math.round(255 * (14 - Math.hypot(x - 35, y - 43)))))); mk(33, 86, (x, y) => (x === 16 ? 200 : x === 17 ? 90 : 0)); mk(1400, 700, (x, y) => ((x * 7 + y * 13) % 255)); // ảnh lớn: bộ nhớ WASM phải lớn lên giữa chừng
      let bad = 0;
      for (const [img, w, h] of imgs) { GL.GLK.use = true; const r = GL.sdfRGBA(img, w, h); GL.GLK.use = false; const j = GL.sdfRGBA(img, w, h); GL.GLK.use = true; if (r.length !== j.length || r.some((v, i) => v !== j[i])) bad++; }
      ok(!bad, 'GPU chữ: SDF bằng Rust trùng từng byte với JS (6 ảnh, có ảnh làm bộ nhớ WASM lớn lên)');
    }
    { // chia nét spline: Rust trùng từng bit với JS (bậc 1–3, có/không trọng số, nút lặp, nhiều mức sai số, spline trong file mẫu)
      let seed = 11; const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
      const sps = [];
      for (let t = 0; t < 60; t++) {
        const deg = 1 + (t % 3), n = deg + 1 + Math.floor(rnd() * 9); const ctrl = []; for (let i = 0; i < n; i++) ctrl.push({ x: rnd() * 200 - 100, y: rnd() * 120 - 60 });
        const knots = []; for (let i = 0; i <= deg; i++) knots.push(0); let u = 0; for (let i = 0; i < n - deg - 1; i++) { u += t % 5 === 0 && i === 1 ? 0 : 0.2 + rnd(); knots.push(u); } u += 1; for (let i = 0; i <= deg; i++) knots.push(u);
        const sp = { type: 'spline', deg, ctrl, knots }; if (t % 4 === 1) sp.w = ctrl.map(() => 0.3 + rnd() * 2); sps.push(sp);
      }
      for (const f of ['sample_r2018.ref.dxf', 'sample.dxf']) { const d0 = new CAD.Doc(); CAD.DXF.load(d0, fs.readFileSync(path.join(__dirname, 'dwg', f), 'latin1')); for (const e of d0.model) if (e.type === 'spline') sps.push(e); }
      let bad = 0, cnt = 0;
      for (const sp of sps) for (const tol of [5, 0.5, 0.01, 1e-5]) { GL.GLK.use = true; const r = JSON.stringify(GL.tess(sp, tol)); GL.GLK.use = false; const j = JSON.stringify(GL.tess(sp, tol)); GL.GLK.use = true; cnt++; if (r !== j) bad++; }
      ok(!bad && cnt >= 240, 'GPU spline: chia nét bằng Rust trùng từng bit với JS (' + cnt + ' trường hợp' + (bad ? ', ' + bad + ' khác' : '') + ')');
    }
    { // tam giác hoá vùng tô: Rust trùng từng bit với JS (đa giác ngẫu nhiên, nhiều đỉnh cùng tung độ, lỗ, mặt cắt trong file mẫu)
      let seed = 7; const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
      const cases = [];
      for (let t = 0; t < 80; t++) {
        const nl = 1 + (t % 3), pls = [];
        for (let l = 0; l < nl; l++) { const n = 3 + Math.floor(rnd() * 30), P = []; for (let i = 0; i < n; i++) P.push(t % 4 === 0 ? { x: Math.round(rnd() * 10), y: Math.round(rnd() * 6) } : { x: rnd() * 100 - 50, y: rnd() * 80 - 40 }); pls.push(P); }
        cases.push(pls);
      }
      cases.push([outer, hole, tri].map((L) => Hh.polys({ type: 'hatch', loops: [L] })[0]).filter(Boolean));
      for (const f of ['sample_r2018.ref.dxf', 'sample.dxf']) { const d0 = new CAD.Doc(); CAD.DXF.load(d0, fs.readFileSync(path.join(__dirname, 'dwg', f), 'latin1')); for (const e of d0.model) if (e.type === 'hatch' && e.loops) cases.push(Hh.polys(e)); }
      let bad = 0, nt = 0;
      for (const pls of cases) { const r = GL.fillTrisRS(pls), j = GL.fillTrisJS(pls); nt += j.length; if (!r || r.length !== j.length || j.some((v, i) => !Object.is(v, r[i]))) bad++; }
      const nan = GL.fillTrisRS([[{ x: 0, y: 0 }, { x: NaN, y: 1 }, { x: 1, y: 1 }]]);
      ok(!bad && cases.length >= 81 && nt > 1000 && nan === null, 'GPU vùng tô: tam giác hoá bằng Rust trùng từng bit với JS (' + cases.length + ' vùng' + (bad ? ', ' + bad + ' khác' : '') + '; số không hữu hạn → JS)');
    }
    let same = true, nCmp = 0, why = '';
    const both = (h, pls, ml, lim) => { GL.GLK.use = true; const r = GL.patSegs(h, pls, ml, lim); GL.GLK.use = false; const j = GL.patSegs(h, pls, ml, lim); GL.GLK.use = true; return [r, j]; };
    const cmp = (lbl, r, j) => {
      nCmp++;
      if ((r === null) !== (j === null)) { same = false; why += ` ${lbl}:null`; return; } if (r === null) return;
      if (r.length !== j.length) { same = false; why += ` ${lbl}:${r.length}≠${j.length}`; return; }
      for (let i = 0; i < r.length; i++) if (!Object.is(r[i], j[i]) && r[i] !== j[i]) { same = false; why += ` ${lbl}@${i}`; return; }
    };
    for (const pat of Object.keys(Hh.PATTERNS).slice(0, 40)) for (const [sc, ang] of [[0.7, 0.3], [2.5, -1.1], [0.05, 0]]) {
      const h = { type: 'hatch', loops: [outer, hole, tri], pat, scale: sc, ang, org: { x: 1.5, y: -2 } };
      const pls = Hh.polys(h); const [r, j] = both(h, pls); cmp(pat + '/' + sc, r, j);
    }
    { const h = { type: 'hatch', loops: [outer], pat: 'ANSI31', scale: 0.01, ang: 0 }; const pls = Hh.polys(h); const a = both(h, pls, 100); cmp('maxLines', ...a); const b = both(h, pls, 20000, 50); cmp('limit', ...b); ok(a[0] === null && b[0] === null, 'GPU mặt cắt (Rust): quá số đường / số đoạn → null như JS'); }
    ok(same && nCmp > 30, `GPU mặt cắt: nhân Rust trùng từng bit với JS (${nCmp} trường hợp)` + why);
  }
  const pl = { type: 'pline', closed: false, ltgen: true, pts: [{ x: 0, y: 0, b: 0 }, { x: 10, y: 0, b: 1 }, { x: 10, y: 10, b: 0 }, { x: 0, y: 10, b: 0 }] };
  const pp = GL.tess(pl, tol); // PLINEGEN: một nét liền (tắt PLINEGEN thì mỗi cạnh một đoạn — xem test nét đứt)
  { const p3 = GL.tess(Object.assign({}, pl, { ltgen: false }), tol); ok(p3.length === 3 && p3[1].some((v, i) => i % 2 === 0 && v > 14.99), 'GPU: tắt PLINEGEN — ba cạnh ba đoạn, cung phình đúng phía'); }
  const ends = pp.length === 1 && G.eq({ x: pp[0][0], y: pp[0][1] }, { x: 0, y: 0 }, 1e-9) && G.eq({ x: pp[0][pp[0].length - 2], y: pp[0][pp[0].length - 1] }, { x: 0, y: 10 }, 1e-9);
  const onBulge = pp[0].some((v, i) => i % 2 === 0 && v > 14.99); // chỗ phình (b = 1: nửa tròn bán kính 5 tâm (10,5)) ra tới x = 15
  ok(ends && onBulge, 'GPU: đa tuyến có cung lồi đi liền một nét, cung phình đúng phía');
  const L = GL.tess({ type: 'line', p1: { x: 1, y: 2 }, p2: { x: 3, y: 4 } }, tol);
  ok(L.length === 1 && L[0].join() === '1,2,3,4', 'GPU: đoạn thẳng giữ nguyên');
  ok(GL.layer() === null, 'GPU: không có WebGL (node) → lớp GPU null, vẽ bằng Canvas2D');
}

{
  // Lớp GPU cập nhật từng phần: ngữ cảnh WebGL giả ghi lại nội dung bộ đệm; so với bản dựng lại từ đầu sau mỗi lần sửa
  const mockGL = () => {
    let cur = null; const calls = { data: 0, sub: 0 };
    const o = {
      ARRAY_BUFFER: 1, STATIC_DRAW: 2, DYNAMIC_DRAW: 3, calls,
      createBuffer: () => ({ f: new Float32Array(0) }), deleteBuffer(b) { b.deleted = true; }, bindBuffer(t, b) { cur = b; },
      bufferData(t, d) { calls.data++; cur.f = typeof d === 'number' ? new Float32Array(d / 4) : new Float32Array(d); },
      bufferSubData(t, off, d) { calls.sub++; if (off % 4 || off / 4 + d.length > cur.f.length) throw new Error('bufferSubData ngoài bộ đệm'); cur.f.set(d, off / 4); },
      createShader: () => ({}), createProgram: () => ({}), getShaderParameter: () => true, getProgramParameter: () => true,
      getAttribLocation: () => 0, getUniformLocation: () => ({}), getExtension: () => null,
    };
    return new Proxy(o, { get: (t, k) => (k in t ? t[k] : () => {}) });
  };
  const GLL = CAD.GL.GLLayer;
  // nội dung đang hiển thị: mỗi hình (đoạn / tam giác) một chuỗi, theo lô; bỏ đỉnh đã tắt; bỏ số thứ tự mặt cắt (so riêng)
  const content = (g) => {
    const out = [];
    for (const b of [...g.batches, ...g.tbatches]) {
      const st = b.stride || 3, k = b.kind === 'f' || b.kind === 'a' || b.kind === 't' ? 3 : 2;
      for (const sg of b.segs) {
        if (sg.buf.deleted) out.push('XÓA');
        const f = sg.buf.f; ok(sg.n <= sg.cap && sg.n * st <= f.length, 'GPU từng phần: số đỉnh trong khúc ≤ dung lượng');
        for (let v = 0; v + k <= sg.n; v += k) {
          if (f[v * st] > 1e29) continue; let s = b.key + ':';
          for (let j = 0; j < k; j++) s += [f[(v + j) * st], f[(v + j) * st + 1], f[(v + j) * st + 2]].join(',') + ';';
          out.push(s);
        }
      }
    }
    return out.sort().join('\n');
  };
  const hatchOrder = (g, list) => { // số thứ tự vẽ tăng dần theo bản vẽ, không chồng lấn; đỉnh trong bộ đệm mang đúng số của chủ
    let z = 0; if (g.zOf.size !== list.length) return false; for (const e of list) { const q = g.zOf.get(e); if (!q || q[0] < z) return false; z = q[0] + q[1]; } if (z > g.built.zn + 1) return false;
    for (const [e, r] of g.baked) { const [z0, n] = g.zOf.get(e); for (const [sg, off, cnt, b] of r) if (b.kind !== 'tex') for (const v of [off, off + cnt - 1]) { const q = sg.buf.f[(v + 1) * b.stride - 1]; if (!(q >= z0 && q < z0 + n)) return false; } }
    return true;
  };
  const d = new CAD.Doc(); const old = CAD.curDoc; CAD.curDoc = d;
  d.blocks.BG = { name: 'BG', base: { x: 0, y: 0 }, ents: [
    { type: 'circle', c: { x: 0, y: 0 }, r: 3, layer: '0', color: 'BYBLOCK' }, { type: 'line', p1: { x: -4, y: 0 }, p2: { x: 4, y: 0 }, layer: '0' },
    { type: 'hatch', loops: [[{ x: -2, y: -2 }, { x: 2, y: -2 }, { x: 2, y: 2 }, { x: -2, y: 2 }]], pat: 'ANSI31', scale: 0.5, ang: 0, layer: '0' }] };
  d.add({ type: 'line', p1: { x: -1000, y: -1000 }, p2: { x: -999, y: -1000 } }); d.add({ type: 'line', p1: { x: 1000, y: 1000 }, p2: { x: 999, y: 1000 } }); // khung bao cố định → cùng gốc toạ độ
  for (let i = 0; i < 40; i++) for (let j = 0; j < 20; j++) {
    const x = i * 20 - 400, y = j * 20 - 200, k = i * 20 + j;
    d.add({ type: 'line', p1: { x, y }, p2: { x: x + 15, y: y + 5 } });
    if (k % 3 === 0) d.add({ type: 'circle', c: { x: x + 8, y: y + 8 }, r: 4 + (k % 5) });
    if (k % 5 === 0) d.add({ type: 'arc', c: { x: x + 8, y: y + 8 }, r: 6, a1: 0.3, a2: 2 });
    if (k % 7 === 0) d.add({ type: 'pline', closed: k % 2 === 0, pts: [{ x, y, b: 0 }, { x: x + 10, y, b: 0.5 }, { x: x + 10, y: y + 10, b: 0 }] });
    if (k % 11 === 0) d.add({ type: 'insert', name: 'BG', p: { x: x + 5, y: y + 5 }, sx: 1, sy: 1, rot: 0.2 * k, color: 1 + (k % 3) });
    if (k % 37 === 0) d.add({ type: 'hatch', loops: [[{ x, y }, { x: x + 12, y }, { x: x + 12, y: y + 12 }, { x, y: y + 12 }]], pat: k % 2 ? 'SOLID' : 'ANSI31', scale: 1, ang: 0 });
  }
  const A = new GLL(mockGL()); A.sync(d, d.model, 2); let B0 = A.built;
  const fresh = () => { A.release(); A.sync(d, d.model, 2); B0 = A.built; }; // dựng lại trước bước cần đo
  const check = (label, expectPatch = true) => {
    A.sync(d, d.model, 2); const B = new GLL(mockGL()); B.sync(d, d.model, 2); const ix = CAD.Spatial.indexOf(d, d.model);
    if (expectPatch) ok(A.built === B0, `GPU từng phần (${label}): cập nhật từng phần, không dựng lại`);
    ok(content(A) === content(B), `GPU từng phần (${label}): hình trên GPU khớp bản dựng lại từ đầu`);
    ok(A.others(ix).length === B.others(ix).length && [...A.baked.keys()].every((e) => ix.map.has(e)) && A.baked.size === B.baked.size, `GPU từng phần (${label}): cùng tập đối tượng trên GPU / Canvas2D`);
    ok(hatchOrder(A, d.model), `GPU từng phần (${label}): thứ tự vẽ theo thứ tự bản vẽ`);
    B0 = A.built;
  };
  const step = (label, fn) => { d.checkpoint(label); fn(); CAD.Hatch.updateAssoc(d); d.emit('change'); };
  const L = d.model;
  step('MOVE', () => { for (let i = 2; i < L.length; i += 2) CAD.E.transform(L[i], CAD.M.translate(3, -2)); }); // ~50 % đối tượng, có khối & mặt cắt
  check('di chuyển nửa bản vẽ');
  fresh(); const g0 = A.gl.calls.sub; let nc = 0; step('COLOR', () => { for (let i = 300; i < 1200; i++) { L[i].color = 5; d.touch(L[i]); nc++; } }); // lô màu mới, đối tượng liền nhau
  check('đổi màu hàng loạt'); ok(A.gl.calls.sub - g0 < nc / 20, `GPU từng phần: gom khoảng liền nhau — ${A.gl.calls.sub - g0} lần bufferSubData cho ${nc} đối tượng`);
  step('COLOR', () => { for (let i = 3; i < L.length; i += 3) { L[i].color = 3; d.touch(L[i]); } }); check('đổi màu xen kẽ');
  step('PEDIT', () => { for (const e of L) if (e.type === 'pline') { e.pts.push({ x: e.pts[0].x - 5, y: e.pts[0].y + 15, b: 0 }); d.touch(e); } }); // số đỉnh đổi
  check('thêm đỉnh đa tuyến');
  fresh(); step('ERASE', () => d.remove(L.filter((e, i) => i > 2 && i % 4 === 1).map((e) => e.id)));
  check('xoá');
  step('COPY', () => { for (const e of L.slice(2, 600)) { const c = CAD.E.transform(CAD.E.clone(e), CAD.M.translate(1, 1)); delete c.id; d.add(c, true); } });
  check('sao chép (thêm cuối, mặt cắt mới nằm trên)');
  ok([...A.batches, ...A.tbatches].some((b) => b.segs.length > 1), 'GPU từng phần: lô hết chỗ → thêm khúc bộ đệm mới');
  d.undo(); check('hoàn tác sao chép'); d.undo(); check('hoàn tác xoá (mặt cắt trả lại đúng thứ tự chồng)'); fresh(); d.undo(); d.undo(); check('hoàn tác đa tuyến + màu');
  fresh(); d.redo(); check('làm lại đổi màu'); d.undo(); d.undo(); d.undo(); check('hoàn tác di chuyển (có thể dựng lại)', false);
  { // ghi đè tại chỗ: di chuyển / hoàn tác nhiều lần không sinh đỉnh tắt, không thêm khúc, không tốn thêm ngân sách mặt cắt
    fresh(); const v0 = A.totalVerts(), h0 = A.stats.hsegs, sg0 = A.batches.reduce((n, b) => n + b.segs.length, 0); let same = true;
    for (let r = 0; r < 12; r++) { step('MOVE', () => { for (let i = 2; i < L.length; i += 2) CAD.E.transform(L[i], CAD.M.translate(r % 2 ? -1 : 1, 0)); }); A.sync(d, d.model, 2); same = same && A.built === B0; }
    ok(same && A.dead < v0 * 0.01 && A.batches.reduce((n, b) => n + b.segs.length, 0) <= sg0 + A.batches.length, 'GPU tại chỗ: di chuyển 12 lần không dựng lại, gần như không sinh đỉnh tắt (chỉ mẫu mặt cắt đổi số đoạn: ' + A.dead + ', ' + A.totalVerts() + '/' + v0 + ')');
    ok(A.stats.hsegs === h0, 'GPU tại chỗ: ngân sách đoạn mẫu mặt cắt không phình (' + h0 + ' → ' + A.stats.hsegs + ')'); check('ghi đè tại chỗ');
    const dd = A.dead; d.undo(); check('hoàn tác ghi đè tại chỗ'); ok(A.dead - dd < v0 * 0.01, 'GPU tại chỗ: hoàn tác (đối tượng mới cùng id) dùng lại chỗ cũ'); for (let r = 0; r < 11; r++) d.undo(); check('hoàn tác hết');
    // di chuyển lẫn đổi màu: một phần tại chỗ, một phần ghi cuối
    step('MIX', () => { for (let i = 2; i < 500; i++) { if (i % 3) CAD.E.transform(L[i], CAD.M.translate(2, 1)); else L[i].color = 6; } }); check('lẫn di chuyển và đổi màu'); ok(A.dead > 0 && A.stats.inPlace > 0, 'GPU tại chỗ: lẫn hai kiểu cập nhật'); d.undo(); check('hoàn tác lẫn');
  }
  { // đổi layer: chỉ đối tượng thuộc layer đó
    d.blocks.BL = { name: 'BL', base: { x: 0, y: 0 }, ents: [{ type: 'line', p1: { x: 0, y: 0 }, p2: { x: 4, y: 0 }, layer: 'PHU' }, { type: 'line', p1: { x: 0, y: 0 }, p2: { x: 0, y: 4 }, layer: '0' }] };
    d.blocks.BN = { name: 'BN', base: { x: 0, y: 0 }, ents: [{ type: 'insert', name: 'BL', p: { x: 1, y: 1 }, sx: 1, sy: 1, rot: 0, layer: '0' }] }; d.blockVer = (d.blockVer || 0) + 1;
    step('LAY', () => { d.ensureLayer('PHU'); d.ensureLayer('KHAC'); for (let i = 100; i < 400; i++) if (i % 2) L[i].layer = 'PHU'; for (let i = 0; i < 9; i++) d.add({ type: 'insert', name: i % 2 ? 'BL' : 'BN', p: { x: i * 9, y: 50 }, sx: 1, sy: i % 3 ? 1 : 2, rot: 0, layer: '0' }, true); });
    A.sync(d, d.model, 2); fresh();
    const lay = (n, p) => () => Object.assign(d.layer(n), p);
    step('LA', lay('PHU', { color: 2 })); check('đổi màu layer (có khối lồng chứa layer đó)');
    ok(A.stats.patched < L.length / 2, 'GPU theo layer: chỉ xét đối tượng của layer (' + A.stats.patched + '/' + L.length + ')');
    step('LA', lay('PHU', { on: false })); check('tắt layer'); step('LA', lay('PHU', { on: true })); check('bật lại layer (mặt cắt về đúng thứ tự chồng)');
    step('LA', lay('PHU', { lt: 'HIDDEN', lw: 0.5 })); check('đổi dạng đường, bề dày layer');
    const p0 = A.stats.patched; step('LTS', () => { d.ltscale = 3; }); check('LTSCALE'); ok(A.stats.patched === p0, 'GPU theo layer: LTSCALE không chia nét lại đối tượng nào');
    step('LK', lay('PHU', { locked: true })); d.ensureLayer('MOI'); d.emit('change'); check('khoá layer, thêm layer mới'); ok(A.stats.patched === p0, 'GPU theo layer: khoá / thêm layer không chia nét lại');
    step('LA2', () => { d.layer('PHU').frozen = true; for (let i = 500; i < 520; i++) { CAD.E.transform(L[i], CAD.M.translate(1, 1)); } }); check('đóng băng layer cùng lúc sửa đối tượng');
    d.undo(); check('hoàn tác đóng băng');
    step('DS', () => { d.dimStyle = Object.assign({}, d.dimStyle, { h: (d.dimStyle.h || 2.5) * 2 }); }); check('đổi kiểu kích thước');
    { // khối lồng, kiểu kích thước có tên: chỉ đối tượng dùng nó cập nhật
      const mk = (y, st) => d.add({ type: 'dim', kind: 'linear', p1: { x: 0, y }, p2: { x: 30, y }, pos: { x: 15, y: y + 8 }, rot: 0, layer: '0', ...(st ? { st } : {}) }, true);
      step('DIMS', () => { for (let i = 0; i < 6; i++) mk(300 + i * 20); }); A.sync(d, d.model, 2); fresh();
      step('DS2', () => { d.dimStyle = Object.assign({}, d.dimStyle, { h: d.dimStyle.h * 1.5 }); }); check('đổi kiểu kích thước, có kích thước');
      const n0 = A.stats.patched; step('BLK', () => { d.blocks.BL.ents = [...d.blocks.BL.ents, { type: 'line', p1: { x: 0, y: 0 }, p2: { x: 9, y: 9 }, layer: '0' }]; d.blockVer++; });
      check('đổi định nghĩa khối lồng'); ok(A.stats.patched - n0 <= 9, 'GPU: đổi khối chỉ cập nhật bản chèn dùng nó (' + (A.stats.patched - n0) + ')');
      { const ix = CAD.Spatial.indexOf(d, d.model); ok(d.model.filter((e) => e.type === 'insert').every((e) => { const q = ix.map.get(e), b = E.bbox(e, d); return Math.abs(q.maxx - b.maxx) < 1e-6 && Math.abs(q.maxy - b.maxy) < 1e-6; }), 'chỉ mục: khung bao bản chèn theo định nghĩa khối mới'); }
      d.undo(); check('hoàn tác đổi khối'); d.redo(); check('làm lại đổi khối');
      // vùng che: giữ khoảng đỉnh của nó và của các con đứng sau
      step('WIPE', () => { d.add({ type: 'hatch', wipe: 1, pat: 'SOLID', loops: [[{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 20 }, { x: 0, y: 20 }]], layer: '0' }, true); d.add({ type: 'point', p: { x: 5, y: 5 }, layer: '0' }, true); d.add({ type: 'solid', pts: [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 0, y: 5 }], layer: '0' }, true); });
      check('vùng che, điểm, SOLID'); const wp = L.find((e) => e.wipe); ok(A.baked.get(wp).some((x) => x[3].kind === 'f' && x[3].color === 'bg') && A.baked.get(wp).length === 2 && !A.others(CAD.Spatial.indexOf(d, L)).some((e) => e.type !== 'dim'), 'GPU: vùng che, điểm, SOLID đều nằm trên GPU');
      { const z = (e) => A.zOf.get(e)[0], i = L.indexOf(wp); ok(z(L[i - 1]) < z(wp) && z(wp) < z(L[i + 1]) && z(L[i + 1]) < z(L[i + 2]), 'GPU: vùng che nằm trên những gì trước nó, dưới những gì sau nó'); }
      step('MV', () => CAD.E.transform(wp, CAD.M.translate(4, 4))); check('di chuyển vùng che'); { const x = A.baked.get(wp).find((q) => q[3].kind === 'f'); ok(Math.abs(x[0].buf.f[x[1] * 4] + A.built.ox - 4) < 1e-3 || Math.abs(x[0].buf.f[x[1] * 4] + A.built.ox - 24) < 1e-3, 'GPU: di chuyển vùng che → vùng mới'); } d.undo(); d.undo(); check('hoàn tác vùng che'); ok(!A.batches.some((b) => b.color === 'bg' && b.n > b.dead), 'GPU: hết vùng che');
      // chuẩn bị ghi hoàn tác lúc rảnh, rồi sửa tiếp: hoàn tác vẫn đúng
      const ix = CAD.Spatial.indexOf(d, d.model), snap = () => JSON.stringify(L.map((e) => [e.id, e.type, e.p1, e.color])), s0 = snap(); d.checkpoint('A1'); for (const e of L) if (e.type === 'line') { e.p1 = { x: e.p1.x + 1, y: e.p1.y }; d.touch(e); } d.emit('change');
      for (let i = 0; i < 200 && !ix.idle(5); i++); const l0 = L.find((e) => e.type === 'line'); l0.p1 = { x: 77, y: 77 }; const s1 = snap(); d.checkpoint('A2'); l0.color = 4; d.emit('change'); d.undo(); const okA = snap() === s1; d.undo(); const okB = snap() === s0; d.redo(); ok(okA && okB && snap() === s1, 'hoàn tác chuẩn bị lúc rảnh, sửa thêm sau đó: đúng từng bước'); d.undo(); fresh(); check('sau hoàn tác chuẩn bị lúc rảnh');
    }
    while (d.undoStack.length && d.undoStack[d.undoStack.length - 1].label !== 'LAY') d.undo(); d.undo(); A.sync(d, d.model, 2); fresh();
  }
  { // bộ tô mặt cắt: câu loại điểm ảnh không được nằm trong chú thích (tô hai lượt đặc / mờ)
    const src = []; const g0 = mockGL(); new GLL(new Proxy(g0, { get: (t, k) => k === 'shaderSource' ? (sh, x) => src.push(x) : t[k] }));
    ok(src.some((x) => /u_op/.test(x) && x.split('\n').some((l) => /discard/.test(l.replace(/\/\/.*/, '')))), 'GPU mặt cắt: bộ tô có bỏ điểm ảnh theo lượt đặc / mờ');
  }
  // chèn mặt cắt mới vào giữa thứ tự vẽ: lấy số trống giữa hai đối tượng, khỏi dựng lại; hết chỗ trống thì dựng lại, vẫn đúng
  const h = { type: 'hatch', id: d.nextId++, loops: [[{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 30 }]], pat: 'SOLID', scale: 1, ang: 0, layer: '0' };
  d.checkpoint('MID'); L.splice(5, 0, h); d.index.set(h.id, h); d.emit('change');
  A.sync(d, d.model, 2); ok(A.built === B0, 'GPU từng phần: mặt cắt mới chen giữa thứ tự vẽ, không dựng lại'); check('mặt cắt chen giữa');
  for (let i = 0; i < 40; i++) { const q = { ...h, id: d.nextId++, loops: [h.loops[0].map((p) => ({ x: p.x + i, y: p.y }))] }; L.splice(5, 0, q); d.index.set(q.id, q); d.emit('change'); A.sync(d, d.model, 2); } check('chen giữa nhiều lần cùng một chỗ', false);
  // sửa lặp lại cả bản vẽ: đỉnh đã tắt quá nửa → dựng lại (thu hồi bộ nhớ), vẫn đúng
  let rebuilt = false; const B1 = A.built;
  for (let r = 0; r < 6 && !rebuilt; r++) { step('COLOR', () => { for (const e of L) e.color = 1 + r % 6; }); A.sync(d, d.model, 2); rebuilt = A.built !== B1; }
  ok(rebuilt && A.dead === 0, 'GPU từng phần: đỉnh đã tắt quá nửa → dựng lại'); check('sau khi dựng lại', false);
  { // chèn khối theo bản chia nét chung (CAD.GL.INST) ↔ chia nét từng bản chèn: cùng hình (độ dài nét, số ký tự, diện tích mặt cắt theo lô)
    const d2 = new CAD.Doc(); CAD.curDoc = d2; d2.addLayer && d2.addLayer('L1'); d2.layers.L1 = d2.layers.L1 || { name: 'L1', color: '#ff0000', lt: 'CONTINUOUS', lw: -3, on: true, frozen: false, locked: false };
    d2.blocks.K = { name: 'K', base: { x: 1, y: 2 }, ents: [
      { type: 'circle', c: { x: 0, y: 0 }, r: 3, layer: '0', color: 'BYBLOCK', lt: 'BYLAYER', lw: -1 }, { type: 'line', p1: { x: -4, y: 0 }, p2: { x: 4, y: 1 }, layer: 'L1', color: 'BYLAYER', lt: 'DASHED', lw: -1 },
      { type: 'arc', c: { x: 2, y: 2 }, r: 5, a1: 0.2, a2: 2.5, layer: '0', color: 'BYLAYER', lt: 'BYLAYER', lw: -1 },
      { type: 'pline', closed: true, pts: [{ x: 0, y: 0, b: 0 }, { x: 6, y: 0, b: 0.4 }, { x: 6, y: 4, b: 0 }], layer: '0', color: 3, lt: 'BYLAYER', lw: -1 },
      { type: 'ellipse', c: { x: 0, y: -5 }, maj: { x: 3, y: 1 }, ratio: 0.4, t1: 0, t2: 5, layer: '0', color: 'BYBLOCK', lt: 'BYLAYER', lw: -1 }, // (chữ: Node không có atlas)
      { type: 'hatch', loops: [[{ x: -2, y: -2 }, { x: 2, y: -2 }, { x: 2, y: 2 }, { x: -2, y: 2 }]], pat: 'ANSI31', scale: 0.3, ang: 0, layer: '0', color: 'BYBLOCK', lt: 'BYLAYER', lw: -1 }] };
    for (const [sx, sy, rot] of [[1, 1, 0], [2.5, 2.5, 0.7], [-1, 1, 0.3], [0.5, -0.5, 2], [3, 3, -1.2]]) for (let i = 0; i < 3; i++)
      d2.add({ type: 'insert', name: 'K', p: { x: i * 40 + sx * 3, y: rot * 20 }, sx, sy, rot, layer: i ? 'L1' : '0', color: i === 2 ? 5 : 'BYLAYER', lt: 'BYLAYER', lw: -1 });
    const sumOf = (g) => { const o = {}; for (const b of [...g.batches, ...g.tbatches]) { const k = b.key.split('\x02')[0], st = b.stride || 3; let v = 0;
      for (const sg of b.segs) { const f = sg.buf.f;
        if (b.kind === 'f') for (let i = 0; i + 2 < sg.n; i += 3) v += Math.abs((f[(i + 1) * st] - f[i * st]) * (f[(i + 2) * st + 1] - f[i * st + 1]) - (f[(i + 2) * st] - f[i * st]) * (f[(i + 1) * st + 1] - f[i * st + 1])) / 2;
        else if (b.kind === 't') v += sg.n; else for (let i = 0; i + 1 < sg.n; i += 2) v += Math.hypot(f[(i + 1) * st] - f[i * st], f[(i + 1) * st + 1] - f[i * st + 1]); }
      o[k] = (o[k] || 0) + v; } return o; };
    CAD.GL.INST = true; const GA = new GLL(mockGL()); GA.sync(d2, d2.model, 8); CAD.GL.INST = false; const GB = new GLL(mockGL()); GB.sync(d2, d2.model, 8); CAD.GL.INST = true;
    const sa = sumOf(GA), sb = sumOf(GB); let okI = Object.keys(sa).sort().join() === Object.keys(sb).sort().join(), why = okI ? '' : ' khoá ' + Object.keys(sa).sort().join() + ' ≠ ' + Object.keys(sb).sort().join();
    for (const k in sa) if (!(Math.abs(sa[k] - sb[k]) <= 2e-3 * Math.max(1, sb[k]))) { okI = false; why += ` ${k}: ${sa[k]}≠${sb[k]}`; }
    ok(okI && GA.baked.size === 15 && GB.baked.size === 15, 'GPU chèn khối dùng chung bản chia nét: cùng hình với chia nét từng bản chèn (xoay, lật, co giãn, BYBLOCK, lớp 0)' + why + ` ${GA.baked.size}/${GB.baked.size}`);
    // thẻ layer: lô của đối tượng gốc / nét con trên layer bị đóng băng trong khung nhìn bị bỏ qua khi vẽ
    const lys = new Set(GA.batches.map((b) => b.ly && b.ly.join('/'))); ok(lys.has('0/0') && lys.has('L1/L1') && lys.has('0/L1'), 'GPU: lô mang thẻ layer [gốc, nét con] ' + [...lys].join(','));
    GA.canvas = { width: 0, height: 0 }; let drawn = 0; const gl0 = GA.gl; const cnt0 = () => { drawn = 0; }; GA.gl = new Proxy(gl0, { get: (t, k) => (k === 'drawArrays' || k === 'drawArraysInstancedANGLE' ? () => { drawn++; } : t[k]) });
    const V0 = { base: { width: 200, height: 100 }, dpr: 1, scale: 8, ox: 0, oy: 0, showLwt: false };
    cnt0(); GA.draw(V0, d2, { s: 8, ox: 0, oy: 0, ltk: 1, frz: null }); const nAll = drawn; cnt0(); GA.draw(V0, d2, { s: 8, ox: 0, oy: 0, ltk: 1, frz: ['L1'] }); const nFz = drawn;
    const nL1 = [...GA.batches, ...GA.tbatches].filter((b) => b.ly && (b.ly[0] === 'L1' || b.ly[1] === 'L1')).reduce((q, b) => q + (b.pat ? 0 : b.segs.length), 0); // nền mẫu dày: chỉ vẽ khi mẫu quá dày
    ok(nAll > nFz && nAll - nFz === nL1, `GPU khung nhìn đóng băng layer L1: bỏ đúng ${nL1} lần vẽ (${nAll} → ${nFz})`); GA.gl = gl0;
    // phóng ngoài mức chi tiết trong khung nhìn (lazy): vẫn dùng bộ đệm cũ, hẹn dựng lại ngầm (không dựng ngay)
    const T = []; ctx.setTimeout = (f) => { T.push(f); return T.length; }; ctx.clearTimeout = () => {}; let built = 0; GA.onBuilt = () => built++; GA.stats.build = 100; /* bản vẽ dựng lâu */
    const Bb = GA.built; GA.sync(d2, d2.model, 8 * 64, true); ok(GA.built === Bb && !!GA._job, 'GPU phóng ngoài mức chi tiết: giữ bộ đệm cũ, hẹn dựng lại ngầm');
    GA.sync(d2, d2.model, 8 * 60, true); const nT = T.length; // tỉ lệ gần đúng: không hẹn thêm
    for (let i = 0; i < T.length && i < 1000; i++) T[i]();
    ok(nT === 1 && built === 1 && GA.built !== Bb && GA.built.scale === 512 && !GA._job && GA.stats.why === 'lod', `GPU dựng lại ngầm theo lát: xong thì thay bộ đệm và vẽ lại (${T.length} lát)`);
    delete ctx.setTimeout; delete ctx.clearTimeout; GA.onBuilt = null;
    const B2 = GA.built; GA.stats.build = 100; GA.sync(d2, d2.model, 8); ok(GA.built !== B2 && GA.built.scale === 8, 'GPU (không lazy): ngoài mức chi tiết → dựng lại ngay');
  }
  CAD.curDoc = old;
}

console.log('— CHUỖI KÍCH THƯỚC (STACK-UP)');
{
  const T = CAD.Tol; const near = (a, b, e = 1e-9) => Math.abs(a - b) <= e;
  // Trục dài 50 ±0,1 chứa bạc 20 ±0,05 và chi tiết 29,8 (0/−0,1): khe hở A0 = 50 − 20 − 29,8
  const r = T.stack([{ nom: 50, up: 0.1, lo: -0.1, dir: 1 }, { nom: 20, up: 0.05, lo: -0.05, dir: -1 }, { nom: 29.8, up: 0, lo: -0.1, dir: -1 }], { spec: { min: 0.05, max: 0.5 } });
  ok(near(r.wc.nom, 0.2, 1e-12) && near(r.wc.up, 0.25) && near(r.wc.lo, -0.15) && near(r.wc.T, 0.4), 'cực đại–cực tiểu: A0 = 0,2 +0,25/−0,15, T0 = 0,4');
  ok(near(r.rss.T, Math.sqrt(0.04 + 0.01 + 0.01)) && near(r.rss.mean, 0.25) && near(r.rss.sigma, r.rss.T / 6), 'xác suất: T0 = √ΣT², trung bình theo tâm miền dung sai');
  ok(r.spec.wcOk && r.spec.rssOk && r.spec.yield > 0.99999, 'kiểm tra yêu cầu 0,05…0,5: đạt cả hai phương pháp');
  ok(near(r.links[0].pWC, 50) && near(r.links[0].pRSS, 400 / 6), 'tỉ lệ đóng góp từng khâu');
  const r2 = T.stack([{ nom: 50, up: 0.1, lo: -0.1, dir: 1 }, { nom: 49.9, up: 0.1, lo: -0.1, dir: -1 }], { spec: { min: 0 } });
  ok(!r2.spec.wcOk && r2.spec.rssOk === false && near(r2.spec.yield, T.Phi(0.1 / (Math.sqrt(0.08) / 6)), 1e-9), 'không đạt: tỉ lệ đạt theo phân bố chuẩn');
  ok(near(T.Phi(0), 0.5, 1e-7) && near(T.Phi(3) - T.Phi(-3), 0.9973, 1e-4), 'hàm phân phối chuẩn Φ');
  ok(near(T.stack([{ nom: 10, up: 0.2, lo: 0, dir: 1 }, { nom: 4, up: 0.1, lo: 0, dir: 1 }], { k: 1.5 }).rss.T, 1.5 * Math.sqrt(0.05)), 'RSS hiệu chỉnh (k = 1,5)');
  // Lệnh STACKUP trên kích thước có dung sai (±, sai lệch, ISO 286)
  const d = new CAD.Doc();
  const a = d.add({ type: 'dim', dt: 'linear', p1: { x: 0, y: 0 }, p2: { x: 50, y: 0 }, p3: { x: 25, y: -20 }, rot: 0, tol: { mode: 'sym', up: 0.1 } });
  const b = d.add({ type: 'dim', dt: 'linear', p1: { x: 0, y: 0 }, p2: { x: 20, y: 0 }, p3: { x: 10, y: 10 }, rot: 0, tol: { mode: 'fit', fit: 'h9' } });
  const c = d.add({ type: 'dim', dt: 'linear', p1: { x: 20, y: 0 }, p2: { x: 49.8, y: 0 }, p3: { x: 35, y: 10 }, rot: 0, tol: { mode: 'dev', up: 0, lo: -0.1 } });
  const n0 = d.entities.length;
  const out = run(d, 'STACKUP', ['Increase', 'Decrease', 'Decrease', '0.05, 0.5', 'Yes', { x: 0, y: 60 }], [a.id, b.id, c.id]);
  const L = CAD.Commands.vars.lastStack;
  ok(L && near(L.wc.nom, 0.2, 1e-9) && near(L.wc.up, 0.1 + 0.052 + 0.1) && near(L.wc.lo, -0.1), 'STACKUP: lấy dung sai ±, h9 (0/−0,052) và sai lệch từ kích thước');
  ok(out.some((m) => /ĐẠT/.test(m)) && out.some((m) => /Khâu ảnh hưởng nhiều nhất/.test(m)), 'STACKUP: in báo cáo, khâu ảnh hưởng nhiều nhất');
  const added = d.entities.slice(n0);
  ok(added.some((e) => e.type === 'text' && e.text === 'A0') && added.filter((e) => e.type === 'line').length > 10 && added.some((e) => e.type === 'text' && /Đạt|Không đạt/.test(e.text)), 'STACKUP: ghi bảng kết quả lên bản vẽ');
  const lk = T.linkFromDim(b); ok(lk.name === '20 h9' && lk.hasTol && near(lk.lo, -0.052), 'khâu từ kích thước có miền ISO');
}

/* ---------- DWG: đọc bằng mã riêng (R14…2018) và ghi DWG 2000 ---------- */
{
  console.log('— DWG (ĐỌC / GHI KHÔNG CẦN PHẦN MỀM NGOÀI)');
  const dir = path.join(__dirname, 'dwg');
  const r4 = (v) => (typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v);
  const sum = (d) => {
    const ent = (e) => JSON.stringify(e, (k, v) => (k === 'id' || k === 'assoc' || (k === 'wf' && v === 1) ? undefined : r4(v))).replace(/"\*([A-Z])\d+"/g, '"*$1"');
    return { layers: d.layers.map((l) => l.name).sort().join(), model: d.model.map(ent).sort(),
      blocks: Object.values(d.blocks).map((b) => b.name.replace(/^\*([A-Z])\d+$/, '*$1') + ':' + (b.ents || []).length).sort().join(), layouts: d.layouts.map((l) => l.name + ':' + (l.ents || []).length).join() };
  };
  const load = (buf) => { const d = new CAD.Doc(); ctx.CAD.curDoc = d; const st = CAD.DXF.load(d, new Uint8Array(buf)); return { d, st }; };
  const same = (a, b) => { const A = sum(a), B = sum(b); return A.layers === B.layers && A.blocks === B.blocks && A.layouts === B.layouts && A.model.length === B.model.length && A.model.every((x, i) => x === B.model[i]); };
  for (const v of ['r14', 'r2000', 'r2004', 'r2007', 'r2010', 'r2013', 'r2018']) {
    const buf = fs.readFileSync(path.join(dir, `sample_${v}.dwg`)); ok(CAD.DWG.isDwg(new Uint8Array(buf)), `${v}: nhận ra file DWG`);
    const a = load(buf), ref = load(fs.readFileSync(path.join(dir, `sample_${v}.ref.dxf`)));
    ok(a.st.dwg && a.st.count > 0, `${v}: đọc DWG (${a.st.version}, ${a.st.count} đối tượng)`);
    if (v === 'r14') { const A = sum(a.d), B = sum(ref.d); ok(A.layers === B.layers && A.blocks === B.blocks && A.model.length === B.model.length, 'r14: khớp bản DXF tham chiếu (trừ bề dày nét R14 không lưu)'); }
    else ok(same(a.d, ref.d), `${v}: khớp bản DXF tham chiếu (ODA)`);
  }
  // ghi DWG 2000 rồi đọc lại
  const src = load(fs.readFileSync(path.join(dir, 'sample.dxf'))).d;
  const out = CAD.DWG.write(src);
  ok(String.fromCharCode(...out.subarray(0, 6)) === 'AC1015', 'ghi DWG: phiên bản AC1015 (AutoCAD 2000)');
  const back = load(out); ok(back.st.dwg && back.st.version === 'AC1015', 'đọc lại DWG vừa ghi');
  ok(same(src, back.d), 'DWG 2000: ghi → đọc lại khớp bản gốc (layer, khối, layout, mọi đối tượng)');
  // bản vẽ không có layout giấy: vẫn sinh *Paper_Space (DWG bắt buộc)
  const d0 = new CAD.Doc(); d0.add({ type: 'line', p1: { x: 0, y: 0 }, p2: { x: 10, y: 5 } }); d0.layouts.length = 0;
  const b0 = load(CAD.DWG.write(d0)); ok(b0.d.model.length === 1, 'bản vẽ trống layout: vẫn ghi/đọc được DWG');
  // chữ Unicode ngoài bảng mã và màu thật
  const d1 = new CAD.Doc(); d1.add({ type: 'text', p: { x: 0, y: 0 }, h: 2.5, text: 'Tiếng Việt 日本 ✓', color: '#12ab34' });
  const t1 = load(CAD.DWG.write(d1)).d.model[0]; ok(t1 && t1.text === 'Tiếng Việt 日本 ✓' && t1.color === '#12ab34', 'DWG: chữ Unicode (\\U+XXXX) và màu thật');
  // ghi DWG 2004 / 2018 (vỏ chia trang, nén; 2018: chữ UTF-16, luồng riêng) rồi đọc lại
  for (const [ver, name] of [['AC1018', '2004'], ['AC1024', '2010'], ['AC1027', '2013'], ['AC1032', '2018']]) {
    const o = CAD.DWG.write(src, { version: ver });
    ok(String.fromCharCode(...o.subarray(0, 6)) === ver, `ghi DWG ${name}: phiên bản ${ver}`);
    const bk = load(o); ok(bk.st.dwg && bk.st.version === ver && same(src, bk.d), `DWG ${name}: ghi → đọc lại khớp bản gốc`);
    const t = load(CAD.DWG.write(d1, { version: ver })).d.model[0]; ok(t && t.text === 'Tiếng Việt 日本 ✓' && t.color === '#12ab34', `DWG ${name}: chữ Unicode và màu thật`);
    ok(load(CAD.DWG.write(d0, { version: ver })).d.model.length === 1, `DWG ${name}: bản vẽ trống layout`);
  }
  // bộ ghi Rust (CAD.DWG.write) trùng từng byte với bộ ghi JS cũ (backup/js/dwgw-js.js) ở cả 5 đời
  {
    const fix = () => { CAD.DWG.FIX_NOW = Date.UTC(2026, 0, 2, 3, 4, 5); let sd = 7; CAD.DWG.FIX_RAND = () => { sd = (sd * 1103515245 + 12345) % 2147483648; return sd / 2147483648; }; };
    const eq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
    for (const f of ['sample.dxf', 'sample_r2000.dwg', 'sample_r2013.dwg', 'sample_r2018.dwg']) {
      const dd = load(fs.readFileSync(path.join(dir, f))).d; delete dd.mls; // bản ghi JS cũ không biết MLEADERSTYLE
      for (const v of ['AC1015', 'AC1018', 'AC1024', 'AC1027', 'AC1032']) { fix(); const a = jsDwg(dd, v); fix(); const b = rsDwg(dd, v); ok(eq(a, b), `DWG Rust = JS từng byte: ${f} ${v}`); }
    }
    for (const v of ['AC1015', 'AC1024']) { fix(); const a = jsDwg(d1, v); fix(); ok(eq(a, rsDwg(d1, v)), `DWG Rust = JS từng byte: chữ Unicode, màu thật ${v}`); }
    delete CAD.DWG.FIX_NOW; delete CAD.DWG.FIX_RAND;
  }
  // những điều AutoCAD đòi (ODA không đòi) — kiểm bằng AutoCAD 2027 AUDIT: thiếu là AutoCAD không mở được / báo lỗi
  {
    const rl = (a, p) => (a[p] | (a[p + 1] << 8) | (a[p + 2] << 16) | (a[p + 3] << 24)) >>> 0;
    for (const ver of ['AC1018', 'AC1024', 'AC1027', 'AC1032']) {
      const u = CAD.DWG.write(src, { version: ver }); const C = CAD.DWG.container18(u);
      // mỗi trang nén giải ra đủ cỡ trang (đệm 0)
      const o = C.secs['AcDb:Template']; const pg = o.pages[0];
      const at = (() => { let a = 0x100; const hd = new Uint8Array(0x6c); let sd = 1; for (let k = 0; k < 0x6c; k++) { sd = (Math.imul(sd, 0x343fd) + 0x269ec3) >>> 0; hd[k] = u[0x80 + k] ^ ((sd >>> 16) & 0xff); }
        const pmAt = rl(hd, 0x54) + 0x100; const pm = CAD.DWG.decompress(u, pmAt + 20, rl(u, pmAt + 8), rl(u, pmAt + 4));
        for (let p = 0; p + 8 <= pm.length; p += 8) { if (rl(pm, p) === pg.id) return a; a += rl(pm, p + 4); } return -1; })();
      const mask = (0x4164536b ^ at) >>> 0; const csize = (rl(u, at + 8) ^ mask) >>> 0;
      CAD.DWG.decompress(u, at + 32, csize, 0x10000); ok(CAD.DWG.decompress.outLen === 0x7400, `DWG ${ver}: trang nén giải ra đủ 0x7400 byte`);
      const cl = C.secs['AcDb:Classes'], cls = C.read('AcDb:Classes'); const sz = rl(cls, 16);
      ok(cls.length - (16 + 4 + sz + 2 + 16) >= 8 && cl.size === cls.length, `DWG ${ver}: phần Classes có 8 byte 0 sau sentinel`);
      if (ver === 'AC1018') ok(C.secs['AcDb:RevHistory'].size === 12 && !C.secs['AcDb:RevHistory'].pages.length, 'DWG 2004: RevHistory khai 12 byte, không trang');
    }
    // khối ẩn danh: BLOCK_HEADER lưu "*D", "*U" (không số); đọc lại vẫn ra tên đủ từ BLOCK
    const u = CAD.DWG.write(src); const C = CAD.DWG.container15(u); const hm = CAD.DWG.readHandles(C.handles); const names = [];
    for (const off of hm.values()) { let o = null; try { o = CAD.DWG.readObject({ u: C.objects, ver: CAD.DWG.R2000, cp: 30, classes: new Map() }, off); } catch (e) { o = null; } if (o && o.type === 'BLOCK_HEADER') names.push(o.name); }
    ok(names.includes('*D') && names.includes('*U') && !names.some((n) => /^\*[A-Z]\d+$/.test(n)), 'DWG: tên khối ẩn danh trong BLOCK_HEADER không kèm số (' + names.join(',') + ')');
    ok(Object.keys(CAD.DWG.parse(u, null, { engine: 'js' }).blocks).some((n) => /^\*D\d+$/.test(n)) && Object.keys(CAD.DWG.parse(u, null, { engine: 'rs' }).blocks).some((n) => /^\*D\d+$/.test(n)), 'DWG: đọc lại (JS và Rust) vẫn có tên khối ẩn danh đủ số');
  }
  // nén R2004: giải nén lại đúng dữ liệu (ngẫu nhiên + lặp dài + khoảng cách xa)
  {
    let bad = 0; let seed = 7; const rnd = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296;
    for (let k = 0; k < 60; k++) {
      const n = 1 + Math.floor(rnd() * 40000); const a = new Uint8Array(n); const alpha = 1 + Math.floor(rnd() * 255);
      for (let i = 0; i < n; i++) a[i] = i > 20 && rnd() < 0.6 ? a[i - 1 - Math.floor(rnd() * Math.min(i - 1, 30000))] : Math.floor(rnd() * alpha);
      const c = CAD.DWGJS.compress18(a); const b = CAD.DWG.decompress(c, 0, c.length, n); if (b.length !== n || b.some((x, i) => x !== a[i])) bad++;
    }
    ok(!bad, 'DWG 2004+: nén LZ → giải nén khớp (60 mẫu)');
  }
}

console.log('— BỘ ĐỌC DWG VIẾT BẰNG RUST (WebAssembly): kết quả phải giống hệt bộ đọc JS');
{
  ok(CAD.DWGRS && CAD.DWGRS.available, 'nạp được bộ đọc Rust (WebAssembly)');
  const canon = (x) => JSON.stringify(x, (k, v) => (v instanceof Uint8Array ? Array.from(v) : typeof v === 'number' && !isFinite(v) ? String(v) : k === 'engine' || k === 'plt' ? undefined : v));
  const both = (u8, name) => {
    const a = CAD.DWG.parse(u8, null, { engine: 'js' }); let b = null, err = '';
    try { b = CAD.DWG.parse(u8, null, { engine: 'rs' }); } catch (e) { err = e.message; }
    ok(b && b.dwg.engine === 'rs', name + ': đọc bằng Rust' + (err ? ' (' + err + ')' : ''));
    if (b) { // phần chỉ bộ đọc Rust có: bảng kiểu/nhóm thô, tên kiểu hiện hành, tên kiểu của kích thước
      delete b.tblObjs; delete b.header.$TEXTSTYLE; delete b.header.$DIMSTYLE; delete b.header.$INSBASE; delete b.header.$CMLEADERSTYLE; delete b.header.$MEASUREMENT; delete b.dwg.hv.INSBASE; delete b.xrefs;
      for (const L of [b.entities, ...Object.values(b.blocks).map((x) => x.entities)]) for (const r of L) if (r.type === 'DIMENSION' || r.type === 'LEADER') r.g = r.g.filter((x) => x[0] !== 3);
    }
    ok(b && canon(a) === canon(b), name + ': Rust và JS cho kết quả giống hệt');
  };
  const dir = path.join(__dirname, 'dwg');
  for (const v of ['r14', 'r2000', 'r2004', 'r2007', 'r2010', 'r2013', 'r2018']) both(new Uint8Array(fs.readFileSync(path.join(dir, `sample_${v}.dwg`))), v);
  // chữ ANSI ngoài ASCII (Rust nhờ JS giải mã theo bảng mã), \U+XXXX, tên khối/layer tiếng Việt, ghi 2000/2004/2018
  const d = new CAD.Doc(); d.ensureLayer('Tường bê tông'); d.ensureLayer('Café');
  d.add({ type: 'text', p: { x: 0, y: 0 }, h: 2.5, text: 'Café é ü Tiếng Việt 日本 ✓', layer: 'Café' });
  d.add({ type: 'line', p1: { x: 0, y: 0 }, p2: { x: 10, y: 5 }, layer: 'Tường bê tông', color: '#12ab34' });
  d.add(Object.assign({ type: 'spline' }, CAD.Curves.fitSpline([{ x: 0, y: 0 }, { x: 5, y: 3 }, { x: 9, y: -1 }, { x: 14, y: 2 }])));
  for (const ver of ['AC1015', 'AC1018', 'AC1024', 'AC1027', 'AC1032']) both(CAD.DWG.write(d, { version: ver }), 'ghi ' + ver);
  // LWPOLYLINE có bề rộng (43) và cao độ (38): JS đọc đủ các trường tuỳ chọn như Rust, đỉnh không lệch
  {
    const dl = new CAD.Doc(); dl.add({ type: 'pline', closed: true, pts: [{ x: 0, y: 0, b: 0 }, { x: 10, y: 0, b: 0 }, { x: 10, y: 5, b: 0 }] });
    let lw = CAD.DXF.save(dl, { version: 'R2018' }); const m = lw.match(/AcDbPolyline\r?\n\s*90\r?\n\s*\d+\r?\n\s*70\r?\n\s*\d+/); lw = lw.replace(m[0], m[0] + '\n 43\n2.5\n 38\n7');
    const u = CAD.DWG.write(null, { dxf: lw, version: 'AC1032' }); both(u, 'LWPOLYLINE bề rộng + cao độ');
    const e = CAD.DWG.parse(u, null, { engine: 'js' }).entities.find((x) => x.type === 'LWPOLYLINE');
    ok(e && !e.err && e.g.filter((x) => x[0] === 10).map((x) => x[1]).join(',') === '0,10,10', 'DWG (JS): LWPOLYLINE có bề rộng đọc đúng đỉnh');
  }
  // file hỏng: Rust báo lỗi, parse mặc định vẫn trả lỗi như bộ đọc JS (không treo)
  const bad = new Uint8Array(fs.readFileSync(path.join(dir, 'sample_r2018.dwg'))); bad.fill(0x55, 0x80, 0x200);
  let e1 = '', e2 = ''; try { CAD.DWG.parse(bad, null, { engine: 'js' }); } catch (e) { e1 = e.message; }
  try { CAD.DWG.parse(bad); } catch (e) { e2 = e.message; }
  ok(e1 && e1 === e2, 'DWG hỏng: báo lỗi giống bộ đọc JS (' + e2 + ')');
}

console.log('— BỘ ĐỌC DXF VIẾT BẰNG RUST: kết quả phải giống bộ đọc JS (mã số trả về dạng số)');
{
  const NUM = (c) => (c >= 10 && c <= 99) || (c >= 110 && c <= 179) || (c >= 210 && c <= 239) || (c >= 270 && c <= 299) || (c >= 370 && c <= 389) || (c >= 400 && c <= 409) || (c >= 420 && c <= 429) || (c >= 440 && c <= 469) || (c >= 1010 && c <= 1071);
  const norm = (r) => { r.g = r.g.map(([c, v]) => [c, NUM(c) ? parseFloat(v) : v]); (r.vertices || []).forEach(norm); (r.attribs || []).forEach(norm); };
  const canon = (x) => JSON.stringify(x, (k, v) => (k === 'plt' ? undefined : typeof v === 'number' && !isFinite(v) ? String(v) : v));
  const docOf = (u, eng) => { CAD.DXF.engine = eng; try { const d = new CAD.Doc(); CAD.DXF.load(d, u); return canon({ m: d.model, l: d.layouts.map((L) => [L.name, L.ents, L.w, L.h]), b: Object.keys(d.blocks).map((k) => [k, d.blocks[k].ents]), ly: d.layers }).replace(/"id":\d+,?/g, ''); } finally { CAD.DXF.engine = undefined; } };
  const both = (u, name) => {
    const a = CAD.DXF.parse(u, null, { engine: 'js' }); let b = null, err = '';
    try { b = CAD.DXF.parse(u, null, { engine: 'rs' }); } catch (e) { err = e.message; }
    if (b) { delete b.tblObjs; delete b.header.$CMLEADERSTYLE; } // bảng kiểu/nhóm thô, kiểu đường dẫn hiện hành: chỉ bộ đọc Rust có
    a.entities.forEach(norm); for (const k in a.blocks) a.blocks[k].entities.forEach(norm);
    ok(b && canon(a) === canon(b), 'DXF ' + name + ': bản ghi Rust = JS' + (err ? ' (' + err + ')' : ''));
    ok(docOf(u, 'js') === docOf(u, 'rs'), 'DXF ' + name + ': bản vẽ sau khi nạp giống nhau');
  };
  ok(CAD.DWGRS && CAD.DWGRS.readDxf && CAD.DXF.parse('  0\nEOF\n') && CAD.DXF.lastEngine === 'rs', 'DXF: mặc định đọc bằng Rust');
  const dir = path.join(__dirname, 'dwg');
  for (const f of ['sample.dxf', 'sample_r14.ref.dxf', 'sample_r2000.ref.dxf', 'sample_r2018.ref.dxf']) if (fs.existsSync(path.join(dir, f))) both(new Uint8Array(fs.readFileSync(path.join(dir, f))), f);
  const d = new CAD.Doc(); d.ensureLayer('Tường bê tông');
  d.add({ type: 'text', p: { x: 0, y: 0 }, h: 2.5, text: 'Café Tiếng Việt 日本 ✓', layer: 'Tường bê tông' });
  d.add({ type: 'pline', pts: [{ x: 0, y: 0, b: 0.4 }, { x: 10, y: 0, b: 0 }, { x: 10, y: 5, b: 0 }], closed: true, layer: '0', color: '#12ab34' });
  d.add({ type: 'hatch', loops: [[{ x: 0, y: 0, b: 0 }, { x: 5, y: 0, b: 0 }, { x: 5, y: 5, b: 0 }]], pat: 'ANSI31', scale: 1, ang: 0, layer: '0' });
  const enc = (s) => new TextEncoder().encode(s);
  both(enc(CAD.DXF.save2018(d)), 'ghi R2018'); both(enc(CAD.DXF.save(d)), 'ghi R12');
  // trường hợp biên: \r đơn, \r\n, BOM, dòng mã hỏng, biến header lặp, số dạng 1e3 / .5 / -0
  const raw = ['  0', 'SECTION', '  2', 'HEADER', '  9', '$LTSCALE', ' 40', '2', '  9', '$LTSCALE', ' 40', '3', 'xx', '  0', 'ENDSEC', '  0', 'SECTION', '  2', 'ENTITIES',
    '  0', 'LINE', '  8', ' L1 ', ' 10', '1e3', ' 20', '.5', ' 11', '-0', ' 21', '  7.25abc', '  0', 'ENDSEC', '  0', 'EOF'];
  both(enc(raw.join('\r')), '\\r đơn'); both(enc(raw.join('\r\n') + '\r\n'), '\\r\\n');
  both(new Uint8Array([0xef, 0xbb, 0xbf, ...enc(raw.join('\n'))]), 'BOM');
  // bảng mã Windows-1258 (không phải UTF-8): Rust nhờ JS giải mã rồi đọc
  const cp = ['  0', 'SECTION', '  2', 'HEADER', '  9', '$DWGCODEPAGE', '  3', 'ANSI_1258', '  0', 'ENDSEC', '  0', 'SECTION', '  2', 'ENTITIES', '  0', 'TEXT', '  8', '0', ' 10', '0', ' 20', '0', ' 40', '1', '  1', 'B\u00e0n', '  0', 'ENDSEC', '  0', 'EOF'].join('\n');
  const u1258 = Uint8Array.from(cp, (ch) => ch.charCodeAt(0)); both(u1258, 'Windows-1258');
  const r = CAD.DXF.parse(u1258); ok(CAD.DXF.lastEngine === 'rs' && r.entities[0].g.find((x) => x[0] === 1)[1] === 'Bàn', 'DXF Windows-1258: Rust đọc đúng chữ tiếng Việt');
}

console.log('— DWG: màu sổ màu (DBCOLOR) và số lượng rác do đọc lệch');
{
  const rd = (w, ver) => { const r = new CAD.DWG.Bits(w.u, 0); r.ver = ver; return r; };
  // ENC 2004+: cờ 0xC0 (sổ màu) — RGB nằm ở đối tượng DBCOLOR, phần dữ liệu không có; ngay sau là bề rộng nét (BD)
  let w = new CAD.DWGJS.BW(); w.bs(0xc0fe); w.bd(2.5); let r = rd(w, CAD.DWG.R2018); let c = r.enc();
  ok(c.idx === 0xfe && c.rgb == null && r.bd() === 2.5, 'ENC cờ 0x40: không đọc RGB trong dữ liệu (không lệch các trường sau)');
  w = new CAD.DWGJS.BW(); w.bs(0x80fe); w.bl(0xc2123456 | 0); w.bd(2.5); r = rd(w, CAD.DWG.R2018); c = r.enc();
  ok(c.rgb === 0xc2123456 && r.bd() === 2.5, 'ENC cờ 0x80: màu thật RGB đọc trong dữ liệu');
  // số lượng vượt phần dữ liệu còn lại → báo lỗi (không cấp phát hàng triệu phần tử)
  r = rd(new CAD.DWGJS.BW(), CAD.DWG.R2018); r.lim = 1000; let err = '';
  try { r.need(10000000, 128, 'HATCH'); } catch (e) { err = e.message; }
  ok(/HATCH: số lượng không hợp lệ/.test(err) && r.need(5, 128, 'HATCH') === 5 && r.need(-1, 128, 'HATCH') === -1, 'số lượng rác (đọc lệch) bị chặn, số hợp lệ vẫn qua');
}

console.log('— GIẢI NÉN DWG 2004+: tham chiếu xa (mã 0x18–0x1F) và byte đệm cuối trang');
{
  const N = 0x9000; const lits = new Uint8Array(N); { let x = 12345; for (let k = 0; k < N; k++) { x = (Math.imul(x, 1103515245) + 12345) >>> 0; lits[k] = x >>> 24; } } // không lặp chu kỳ: phân biệt được khoảng cách sai
  const head = [0x00]; let left = N - 3 - 0x0f; while (left > 0xff) { head.push(0); left -= 0xff; } head.push(left); // độ dài chuỗi chữ dài
  const val = 0x100; // khoảng cách = 0x4000 + 0x4000 (bit 3) + val + 1
  const tail = [0x1a, (val & 0x3f) << 2, val >> 6, 0x11, 0, 0, 0xab, 0xcd]; // 0x1A: độ dài 2+2, xa; rồi kết thúc 0x11; rồi byte đệm
  const src = new Uint8Array(head.length + N + tail.length); src.set(head); src.set(lits, head.length); src.set(tail, head.length + N);
  const out = CAD.DWG.decompress(src, 0, src.length, N + 4);
  const at = N - (val + 0x8000);
  ok(out.length === N + 4 && out[N] === lits[at] && out[N + 1] === lits[at + 1] && out[N + 3] === lits[at + 3], 'giải nén mã 0x1A: khoảng cách > 32 KB');
  const pad = new Uint8Array(head.length + N + 3); pad.set(head); pad.set(lits, head.length); pad.set([0, 0, 0], head.length + N);
  let threw = false; try { ok(CAD.DWG.decompress(pad, 0, pad.length, N).length === N, 'giải nén đủ thì dừng'); } catch (e) { threw = true; }
  ok(!threw, 'byte đệm sau dữ liệu không làm lỗi');
}

console.log('— LƯU AN TOÀN (kiểm tra DWG, ghi file tạm + .bak)');
{
  const fx = path.join(__dirname, 'dwg');
  for (const f of ['sample_r2000.dwg', 'sample_r2018.dwg', 'sample.dxf']) {
    const d = new CAD.Doc(); CAD.DXF.load(d, new Uint8Array(fs.readFileSync(path.join(fx, f))));
    for (const v of ['AC1015', 'AC1018', 'AC1024', 'AC1027', 'AC1032']) { const u = CAD.DWG.write(d, { version: v }); const r = CAD.DWG.verify(d, u); ok(r.length === 0, `verify ${f} ${v}: ${r.join('; ')}`); }
    const u = CAD.DWG.write(d, { version: 'AC1032' });
    ok(CAD.DWG.verify(d, u.slice(0, u.length >> 1)).length > 0, `verify ${f}: file cụt bị phát hiện`);
    const d2 = new CAD.Doc(); CAD.DXF.load(d2, u); d2.model.pop();
    ok(CAD.DWG.verify(d, CAD.DWG.write(d2, { version: 'AC1032' })).some((m) => /Model/.test(m)), `verify ${f}: thiếu đối tượng bị phát hiện`);
    const d3 = new CAD.Doc(); CAD.DXF.load(d3, u); const e3 = d3.model.find((e) => e.p1 || e.c || e.p);
    if (e3) { const q = e3.p1 || e3.c || e3.p; q.x += 1; ok(CAD.DWG.verify(d, CAD.DWG.write(d3, { version: 'AC1032' })).some((m) => /toạ độ/.test(m)), `verify ${f}: lệch toạ độ bị phát hiện`); }
  }
  { // ATTRIB không có ATTDEF trong khối ("mồ côi"): đọc, vẽ, ghi lại; kiểm tra sau ghi bắt được mất giá trị thuộc tính
    const d = new CAD.Doc(); d.blocks.KHUNG = { name: 'KHUNG', base: { x: 0, y: 0 }, ents: [{ type: 'line', p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 }, layer: '0', color: 'BYBLOCK', lt: 'BYLAYER', lw: -1 }] };
    d.add({ type: 'insert', name: 'KHUNG', p: { x: 1000, y: 500 }, sx: 2, sy: 2, rot: 0, layer: '0', color: 'BYLAYER', atts: { TEN: 'Mặt bằng' }, xatts: [{ tag: 'TEN', p: { x: 10, y: 5 }, h: 3, rot: 0, layer: '0', color: 'BYLAYER', lt: 'BYLAYER', lw: -1 }] });
    const shown = CAD.Blocks.expand(d.model[0], d).filter((x) => x.type === 'text');
    ok(shown.length === 1 && shown[0].text === 'Mặt bằng' && Math.abs(shown[0].p.x - 1020) < 1e-9 && Math.abs(shown[0].h - 6) < 1e-9, 'thuộc tính mồ côi được vẽ đúng chỗ, đúng cỡ');
    ok(CAD.E.bbox(d.model[0], d).maxy > 510, 'khung bao gồm thuộc tính mồ côi');
    const chk = (d2, how) => { const e = d2.model.find((x) => x.type === 'insert'); ok(e && e.atts && e.atts.TEN === 'Mặt bằng' && e.xatts && e.xatts.length === 1 && Math.abs(e.xatts[0].p.x - 10) < 1e-6 && Math.abs(e.xatts[0].h - 3) < 1e-6, 'thuộc tính mồ côi giữ khi ' + how); };
    { const d2 = new CAD.Doc(); CAD.DXF.load(d2, CAD.DXF.save(d, { version: 'R2018' })); chk(d2, 'lưu DXF'); }
    for (const v of ['AC1015', 'AC1018', 'AC1024', 'AC1027', 'AC1032']) { const u = CAD.DWG.write(d, { version: v }); const d2 = new CAD.Doc(); CAD.DXF.load(d2, u); chk(d2, 'lưu DWG ' + v); ok(CAD.DWG.verify(d, u).length === 0, 'verify thuộc tính mồ côi ' + v); }
    const d3 = new CAD.Doc(); CAD.DXF.load(d3, CAD.DWG.write(d, { version: 'AC1032' })); delete d3.model[0].xatts;
    ok(CAD.DWG.verify(d, CAD.DWG.write(d3, { version: 'AC1032' })).some((m) => /thuộc tính/.test(m)), 'verify bắt được mất giá trị thuộc tính');
  }
  console.log('— GHI DXF/DWG (giai đoạn 6): văn bản Rust, bộ mã hoá bit, vùng che');
  {
    const L0 = { layer: '0', color: 'BYLAYER', lt: 'BYLAYER', lw: -1 };
    // văn bản DXF ghép bằng Rust = bản JS từng byte, kể cả số khó (nửa đơn vị 1e-10 rơi đúng 2048, âm, rất nhỏ/lớn, nguyên lớn)
    const d = new CAD.Doc(); ctx.CAD.curDoc = d;
    const vals = [1e30, -1.5e300, 1e21 + 2 ** 20, 0, -0, 1, -1, 0.5, 1 / 2048, 3 / 2048, -5 / 2048, 1e-11, -1e-11, 4.9999999999e-11, 5e-11, -5e-11, 1e-12, 123456789.123456789, 1e15 + 0.5, 2 ** 53, 1e20, 1e21, 1e22, -1e21, 0.1 + 0.2, 5e-324, 1.7976931348623157e308, 12345.00000000005, 7.00000000015, 99999.99999999995];
    let sd = 7; const rnd = () => ((sd = (Math.imul(sd, 1103515245) + 12345) >>> 0) / 4294967296);
    for (let k = 0; k < 400; k++) vals.push(k & 1 ? Math.round((rnd() - 0.5) * 2e7) / 2048 : (rnd() - 0.5) * 10 ** Math.floor(rnd() * 30 - 12));
    vals.forEach((v, i) => d.add(Object.assign({ type: 'line', p1: { x: v, y: i }, p2: { x: -v, y: v * 3 } }, L0)));
    d.add(Object.assign({ type: 'text', p: { x: 1, y: 2 }, h: 2.5, rot: 0, text: 'Tiếng Việt 日本 ✓ \u{1F600}' }, L0));
    ok(CAD.DWGRS.dxfText, 'có hàm ghép văn bản DXF bằng Rust');
    const rs = CAD.DXF.save(d, { version: 'R2018' }); const js = oldDxf().save2018(d, { noRS: true });
    ok(rs === js, `DXF 2018: văn bản Rust trùng bản JS (${rs.length} ký tự)`);
    ok(/\$ACADMAINTVER\r\n 90\r\n/.test(rs) && rs.includes('*Paper_Space') && rs.includes('Layout1'), 'DXF 2018: $ACADMAINTVER mã 90; chưa có layout giấy → thêm Layout1 rỗng (AutoCAD bắt buộc)');
    ok(/\r\n122\r\n1(\.0)?\r\n/.test(rs), 'DXF 2018: VPORT *Active có trục Y của UCS = (0, 1, 0)');

    // bộ mã hoá bit: đường nhanh (nguyên byte) = ghi từng bit
    const ref = new CAD.DWGJS.BW(), fast = new CAD.DWGJS.BW(); const f64 = new DataView(new ArrayBuffer(8));
    const rc = (x) => { for (let k = 7; k >= 0; k--) ref.b((x >> k) & 1); };
    for (let n = 0; n < 3000; n++) {
      const op = Math.floor(rnd() * 6);
      if (op === 0) { const b = rnd() < 0.5 ? 1 : 0; ref.b(b); fast.b(b); }
      else if (op === 1) { const a = Array.from({ length: Math.floor(rnd() * 20) }, () => Math.floor(rnd() * 256)); for (const x of a) rc(x); fast.bytes(a); }
      else if (op === 2) { const v = (rnd() - 0.5) * 10 ** Math.floor(rnd() * 20 - 5); f64.setFloat64(0, v, true); for (let k = 0; k < 8; k++) rc(f64.getUint8(k)); fast.rd(v); }
      else if (op === 3) { const c = Math.floor(rnd() * 16), v = Math.floor(rnd() * 2 ** (rnd() * 48)); const bs = []; let x = v; while (x > 0) { bs.unshift(x % 256); x = Math.floor(x / 256); } rc((c << 4) | bs.length); for (const y of bs) rc(y); fast.h(c, v); }
      else if (op === 4) { const w = new CAD.DWGJS.BW(); const nb = Math.floor(rnd() * 70); for (let k = 0; k < nb; k++) w.b(rnd() < 0.5 ? 1 : 0); for (let k = 0; k < w.pos; k++) ref.b((w.u[k >> 3] >> (7 - (k & 7))) & 1); fast.cat(w); }
      else { const x = Math.floor(rnd() * 256); rc(x); fast.rc(x); }
    }
    const A = ref.done(), B = fast.done();
    ok(ref.pos === fast.pos && A.length === B.length && A.every((x, i) => x === B[i]), `BW: byte/số thực/handle/ghép nhanh trùng ghi từng bit (${A.length} byte)`);

    // vùng che (WIPEOUT): ghi DXF 2018 và DWG, đọc lại đủ đỉnh, khung vùng che giữ nguyên
    const wd = new CAD.Doc(); ctx.CAD.curDoc = wd; wd.wipeFrame = 2;
    const poly = [{ x: 10, y: 20 }, { x: 40, y: 20 }, { x: 40, y: 35 }, { x: 10, y: 35 }, { x: 5, y: 28 }];
    const wipe = () => Object.assign({ type: 'hatch', wipe: true, loops: [poly.map((p) => ({ x: p.x, y: p.y, b: 0 }))], pat: 'SOLID', scale: 1, ang: 0 }, L0);
    wd.add(wipe()); wd.blocks.KV = { name: 'KV', base: { x: 0, y: 0 }, ents: [wipe()] };
    wd.add(Object.assign({ type: 'insert', name: 'KV', p: { x: 100, y: 0 }, sx: 1, sy: 1, rot: 0 }, L0));
    wd.add(Object.assign({ type: 'hatch', loops: [[{ x: 0, y: 0, b: 0 }, { x: 9, y: 0, b: 0 }, { x: 9, y: 9, b: 0 }]], pat: 'ANSI31', scale: 1, ang: 0 }, L0));
    const wt = CAD.DXF.save(wd, { version: 'R2018' });
    ok(/\r\n  0\r\nWIPEOUT\r\n/.test(wt) && /CLASS\r\n  1\r\nWIPEOUT\r\n/.test(wt) && wt.includes('ACAD_WIPEOUT_VARS') && /WIPEOUTVARIABLES[\s\S]*?\r\n 70\r\n2\r\n/.test(wt), 'DXF 2018: ghi WIPEOUT + lớp + WIPEOUTVARIABLES');
    { const hs = wt.slice(wt.indexOf('AcDbHatch')); ok(!/\r\n 47\r\n/.test(hs.slice(0, hs.indexOf('\r\n  0\r\n'))), 'DXF 2018: HATCH không có vòng dò ra thì không ghi 47 (AutoCAD đòi 98 ngay sau mẫu)'); }
    const wips = (doc) => [...doc.model, ...((doc.blocks.KV || {}).ents || [])].filter((e) => e.wipe);
    const sameLoop = (e, tol) => e && e.loops[0].length === poly.length && e.loops[0].every((p, i) => Math.abs(p.x - poly[i].x) < tol && Math.abs(p.y - poly[i].y) < tol);
    { const d2 = new CAD.Doc(); CAD.DXF.load(d2, wt); const w2 = wips(d2); ok(w2.length === 2 && w2.every((e) => sameLoop(e, 1e-7)) && d2.wipeFrame === 2, 'DXF 2018: đọc lại đủ vùng che, đúng đỉnh và khung'); }
    for (const v of ['AC1015', 'AC1018', 'AC1024', 'AC1027', 'AC1032']) {
      const u = CAD.DWG.write(wd, { version: v }); const r = CAD.DWG.verify(wd, u); ok(r.length === 0, `DWG ${v}: vùng che ghi đủ (${r.join('; ')})`);
      const d2 = new CAD.Doc(); CAD.DXF.load(d2, u); const w2 = wips(d2); ok(w2.length === 2 && w2.every((e) => sameLoop(e, 1e-9)) && d2.wipeFrame === 2, `DWG ${v}: đọc lại đủ vùng che, đúng đỉnh và khung`);
    }
    // khối ẩn danh: DWG chỉ giữ tiền tố, so theo kích thước; mất hình trong khối ẩn danh vẫn bị phát hiện
    const ad = new CAD.Doc(); ctx.CAD.curDoc = ad; ad.blocks['*U7'] = { name: '*U7', base: { x: 0, y: 0 }, ents: [Object.assign({ type: 'line', p1: { x: 0, y: 0 }, p2: { x: 1, y: 1 } }, L0), Object.assign({ type: 'circle', c: { x: 0, y: 0 }, r: 1 }, L0)] };
    ad.add(Object.assign({ type: 'insert', name: '*U7', p: { x: 0, y: 0 }, sx: 1, sy: 1, rot: 0 }, L0));
    const au = CAD.DWG.write(ad, { version: 'AC1032' }); ok(CAD.DWG.verify(ad, au).length === 0, 'verify: khối ẩn danh đánh số lại vẫn khớp');
    const ad2 = new CAD.Doc(); CAD.DXF.load(ad2, au); const ak = Object.keys(ad2.blocks).find((k) => /^\*U/.test(k)); if (ak) ad2.blocks[ak].ents.pop();
    ok(ak && CAD.DWG.verify(ad, CAD.DWG.write(ad2, { version: 'AC1032' })).some((m) => /ẩn danh/.test(m)), 'verify: mất hình trong khối ẩn danh bị phát hiện');
  }
  console.log('— OFFSET / TRIM / EXTEND / BREAK đa tuyến (giai đoạn 7)');
  { const T7 = Date.now();
    const PL = (a, closed = false) => ({ type: 'pline', closed, layer: '0', pts: a.map(([x, y, b]) => ({ x, y, b: b || 0 })) });
    const segsOf = (e) => E.plineSegs(e);
    const farEnough = (orig, o, d) => { // mọi điểm mẫu của o cách đường gốc ≥ d (lưới băm của PlOffset)
      const NI = CAD.PlOffset.nearIndex(CAD.PlOffset.segsOf(orig), d); const lim = d * (1 - 1e-6);
      for (const S of segsOf(o)) for (let k = 0; k <= 4; k++) { const t = k / 4; const p = S.k === 'L' ? G.lerp(S.a, S.b, t) : G.polar(S.c, G.ang(S.c, S.p) + 4 * Math.atan(S.b) * t, S.r); if (NI.near(p, lim)) return false; }
      return true;
    };
    const selfX = (o) => { const S = segsOf(o); const P = S.map((x) => Object.assign(x.k === 'L' ? { k: 'L', a: x.a, b: x.b } : { k: 'A', c: x.c, r: x.r, s0: G.ang(x.c, x.p), sw: 4 * Math.atan(x.b), a: x.p, b: x.q }, { i: x.i }));
      let c = 0; CAD.PlOffset.pairs(P, (i, j) => { if (Math.abs(i - j) < 2 || (o.closed && Math.min(i, j) === 0 && Math.max(i, j) === S.length - 1)) return; c += E.primInt(S[i], S[j]).length; }); return c; };
    // OFFSET hình đơn giản: diện tích đúng, góc vuông kéo dài như AutoCAD
    const rect = PL([[0, 0], [100, 0], [100, 50], [0, 50]], true);
    let os = E.offsetAll(rect, 5, { x: 50, y: 25 }); ok(os.length === 1 && os[0].closed && os[0].pts.length === 4 && Math.abs(E.area(os[0]) - 3600) < 1e-9, 'OFFSET chữ nhật vào trong');
    os = E.offsetAll(rect, 5, { x: 50, y: 80 }); ok(os.length === 1 && os[0].pts.length === 4 && Math.abs(E.area(os[0]) - 6600) < 1e-9, 'OFFSET chữ nhật ra ngoài: góc kéo dài');
    ok(E.offsetAll(rect, 30, { x: 50, y: 25 }).length === 0, 'OFFSET vào quá sâu: không còn gì');
    const slot = PL([[0, 0], [10, 0, 1], [10, 10], [0, 10, 1]], true);
    os = E.offsetAll(slot, 2, { x: 5, y: 30 }); ok(os.length === 1 && Math.abs(E.area(os[0]) - (140 + Math.PI * 49)) < 1e-9, 'OFFSET rãnh có cung ra ngoài');
    os = E.offsetAll(slot, 2, { x: 5, y: 5 }); ok(os.length === 1 && Math.abs(E.area(os[0]) - (60 + Math.PI * 9)) < 1e-9, 'OFFSET rãnh có cung vào trong');
    const dumb = PL([[0, 0], [40, 0], [40, 18], [60, 18], [60, 0], [100, 0], [100, 40], [60, 40], [60, 22], [40, 22], [40, 40], [0, 40]], true);
    os = E.offsetAll(dumb, 5, { x: 20, y: 20 }); ok(os.length === 2 && os.every((o) => o.closed && Math.abs(E.area(o) - 900) < 1, 'OFFSET quả tạ vào trong: tách hai vòng kín'));
    const spike = PL([[0, 0], [10, 0], [11, 3], [12, 0], [22, 0]]);
    os = E.offsetAll(spike, 1, { x: 5, y: -5 }); ok(os.length === 1 && os[0].pts.length === 5 && farEnough(spike, os[0], 1) && selfX(os[0]) === 0, 'OFFSET gai nhọn phía lõm: cắt bỏ vòng tự cắt');
    // đường sóng dài: một mảnh, không gần hơn d, không tự cắt
    const wave = []; for (let i = 0; i < 1500; i++) wave.push([i * 2, 10 * Math.sin(i * 0.3) + (i % 7 === 0 ? 3 : 0), i % 5 === 0 ? 0.3 : 0]);
    const W = PL(wave);
    for (const [d, y] of [[0.5, 100], [4, 100], [4, -100], [12, -100]]) {
      const t0 = Date.now(); const r = E.offsetAll(W, d, { x: 10, y }); const ms = Date.now() - t0;
      ok(r.length === 1 && farEnough(W, r[0], d) && selfX(r[0]) === 0, `OFFSET sóng 1500 đỉnh d=${d} ${y > 0 ? 'trên' : 'dưới'}: 1 mảnh, đủ xa, không tự cắt (${ms} ms)`);
    }
    // TRIM đa tuyến: cắt qua các đỉnh tới giao điểm gần nhất (kiểu AutoCAD)
    const T = (e, pick, edges) => CAD.PlCut.trimPline({ doc: new CAD.Doc() }, e, pick, edges);
    const LN = (x1, y1, x2, y2) => ({ type: 'line', p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 } });
    const U = PL([[0, 10], [0, 0], [10, 0], [10, 10]]); const ptsS = (o) => o.pts.map((p) => +p.x.toFixed(6) + ',' + +p.y.toFixed(6)).join(' ');
    let r = T(U, { x: 5, y: 0 }, [LN(-5, 5, 15, 5)]); ok(r.length === 2 && ptsS(r[0]) === '0,10 0,5' && ptsS(r[1]) === '10,5 10,10', 'TRIM đa tuyến: bỏ đoạn giữa hai giao điểm, qua đỉnh');
    r = T(U, { x: 5, y: 0 }, [LN(-5, -5, 5, 5)]); ok(r.length === 1 && ptsS(r[0]) === '0,10 0,0', 'TRIM đa tuyến: cạnh cắt qua đỉnh');
    const Q = PL([[0, 0], [10, 0], [10, 10], [0, 10]], true);
    r = T(Q, { x: 10, y: 5 }, [LN(3, -5, 3, 15), LN(7, -5, 7, 15)]); ok(r.length === 1 && !r[0].closed && ptsS(r[0]) === '7,10 0,10 0,0 7,0', 'TRIM đa tuyến kín: còn một đa tuyến hở');
    r = T(PL([[0, 0], [10, 0], [10, 10], [5, -5]]), { x: 10, y: 5 }, []); ok(r.length === 2 && ptsS(r[0]) === '0,0 6.666667,0' && ptsS(r[1]) === '6.666667,0 5,-5', 'TRIM đa tuyến tự cắt');
    r = T(PL([[0, 0, 1], [10, 0]]), { x: 1.46, y: -3.5 }, [LN(5, -10, 5, 10)]); ok(r.length === 1 && ptsS(r[0]) === '5,-5 10,0' && Math.abs(r[0].pts[0].b - Math.tan(Math.PI / 8)) < 1e-9, 'TRIM đa tuyến có cung: giữ đúng cung còn lại');
    { const big = []; for (let i = 0; i < 20000; i++) big.push([i * 2, 10 * Math.sin(i * 0.3), i % 5 === 0 ? 0.3 : 0]);
      const t0 = Date.now(); r = T(PL(big), { x: 15000, y: 10 * Math.sin(7500 * 0.3) }, [LN(10000, -50, 10000, 50), LN(20000, -50, 20000, 50)]); const ms = Date.now() - t0;
      ok(r.length === 2 && Math.abs(r[0].pts[r[0].pts.length - 1].x - 10000) < 1e-9 && Math.abs(r[1].pts[0].x - 20000) < 1e-9 && ms < 5000, `TRIM đa tuyến 20 000 đỉnh (${ms} ms)`); }
    { // lệnh TR trong bản vẽ
      const dd = new CAD.Doc(); const p = dd.add(PL([[0, 10], [0, 0], [10, 0], [10, 10]])); dd.add(LN(-5, 5, 15, 5));
      run(dd, 'TR', [{ id: p.id, pt: { x: 5, y: 0 } }]); ok(dd.entities.filter((e) => e.type === 'pline').length === 2, 'lệnh TRIM trên đa tuyến');
    }
    // EXTEND đa tuyến: cạnh cuối thẳng / cung, biên tìm qua chỉ mục
    { const dd = new CAD.Doc(); const p = dd.add(PL([[0, 0], [10, 0], [10, 10]])); dd.add(LN(-5, 30, 15, 30)); dd.add(LN(-20, -5, -20, 5));
      run(dd, 'EX', [{ id: p.id, pt: { x: 10, y: 9 } }]); ok(G.eq(p.pts[2], { x: 10, y: 30 }, 1e-9), 'EXTEND đa tuyến: cạnh cuối thẳng');
      run(dd, 'EX', [{ id: p.id, pt: { x: 1, y: 0 } }]); ok(G.eq(p.pts[0], { x: -20, y: 0 }, 1e-9), 'EXTEND đa tuyến: cạnh đầu');
      const a = dd.add(PL([[0, -50], [10, -50, Math.tan(Math.PI / 8)], [20, -60]])); dd.add(LN(0, -55, 40, -55)); // cung 90° tâm (20,-50) r 10, kéo dài tới y=-55
      run(dd, 'EX', [{ id: a.id, pt: { x: 20, y: -60 } }]);
      ok(G.eq(a.pts[2], { x: 20 + 10 * Math.cos(Math.PI / 6), y: -55 }, 1e-9) && Math.abs(a.pts[1].b - Math.tan(150 / 4 * Math.PI / 180)) < 1e-9, 'EXTEND đa tuyến: cạnh cuối cung'); }
    { const dd = new CAD.Doc(); const ln = dd.add(LN(0, 0, 1, 1)); for (let i = 0; i < 3000; i++) dd.add(LN(1000 + i, 5000 + i, 1001 + i, 5000 + i)); dd.add(LN(400, 300, 400, 500));
      const t0 = Date.now(); run(dd, 'EX', [{ id: ln.id, pt: { x: 0.9, y: 0.9 } }]); ok(G.eq(ln.p2, { x: 400, y: 400 }, 1e-9), `EXTEND đoạn thẳng tìm biên qua chỉ mục (${Date.now() - t0} ms)`); }
    // BREAK đa tuyến
    const B = (e, a, b) => CAD.PlCut.breakPline({ doc: new CAD.Doc() }, e, a, b);
    r = B(U, { x: 3, y: 0 }, { x: 7, y: 0.1 }); ok(r.length === 2 && ptsS(r[0]) === '0,10 0,0 3,0' && ptsS(r[1]) === '7,0 10,0 10,10', 'BREAK đa tuyến hở');
    r = B(U, { x: 0, y: 4 }, { x: 0, y: 4 }); ok(r.length === 2 && ptsS(r[0]) === '0,10 0,4' && ptsS(r[1]) === '0,4 0,0 10,0 10,10', 'BREAK đa tuyến tại một điểm');
    r = B(Q, { x: 3, y: 0 }, { x: 10, y: 5 }); ok(r.length === 1 && ptsS(r[0]) === '10,5 10,10 0,10 0,0 3,0', 'BREAK đa tuyến kín: bỏ theo chiều đa tuyến');
    { const dd = new CAD.Doc(); const p = dd.add(PL([[0, 10], [0, 0], [10, 0], [10, 10]])); run(dd, 'BR', [{ id: p.id, pt: { x: 3, y: 0 } }, { x: 7, y: 0 }]); ok(dd.entities.filter((e) => e.type === 'pline').length === 2, 'lệnh BREAK trên đa tuyến'); }
    if (Date.now() - T7 > 20000) console.log('  (giai đoạn 7 chạy lâu: ' + (Date.now() - T7) + ' ms)');
  }

  console.log('— Hiển thị như AutoCAD: kiểu chữ, kích thước từ khối *D, mẫu tô nhúng, công cụ layer');
  {
    const P = (a) => a.map(([c, v]) => `${c}\n${v}`).join('\n') + '\n';
    const dx = P([[0, 'SECTION'], [2, 'HEADER'], [9, '$ACADVER'], [1, 'AC1032'], [0, 'ENDSEC'],
      [0, 'SECTION'], [2, 'TABLES'], [0, 'TABLE'], [2, 'STYLE'], [0, 'STYLE'], [2, 'Narrow'], [70, 0], [40, 0], [41, 0.6], [50, 15], [3, 'arial.ttf'], [0, 'ENDTAB'], [0, 'ENDSEC'],
      [0, 'SECTION'], [2, 'BLOCKS'], [0, 'BLOCK'], [8, '0'], [2, '*D7'], [70, 1], [10, 0], [20, 0],
      [0, 'LINE'], [8, '0'], [10, 0], [20, 0], [11, 0], [21, 12], [0, 'LINE'], [8, '0'], [10, 100], [20, 0], [11, 100], [21, 12],
      [0, 'LINE'], [8, '0'], [10, 0], [20, 10], [11, 100], [21, 10], [0, 'SOLID'], [8, '0'], [10, 0], [20, 10], [11, 5], [21, 11], [12, 5], [22, 9], [13, 5], [23, 9],
      [0, 'MTEXT'], [8, '0'], [10, 50], [20, 11], [40, 3], [71, 8], [1, '100'], [0, 'ENDBLK'], [0, 'ENDSEC'],
      [0, 'SECTION'], [2, 'ENTITIES'],
      [0, 'MTEXT'], [8, '0'], [7, 'Narrow'], [10, 0], [20, 0], [40, 5], [71, 1], [1, 'abc'],
      [0, 'MTEXT'], [8, '0'], [7, 'Narrow'], [10, 0], [20, 20], [40, 5], [71, 1], [1, '\\W0.8;xyz'],
      [0, 'TEXT'], [8, '0'], [7, 'Narrow'], [10, 0], [20, 40], [40, 5], [41, 0.6], [1, 'def'],
      [0, 'DIMENSION'], [8, '0'], [2, '*D7'], [10, 100], [20, 10], [11, 50], [21, 11], [70, 32], [1, ''], [13, 0], [23, 0], [14, 100], [24, 0], [3, 'Standard'],
      [0, 'ENDSEC'], [0, 'EOF']]);
    const dd = new CAD.Doc(); CAD.DXF.load(dd, dx);
    const [m1, m2, t1, dm] = dd.model;
    ok(m1 && m1.type === 'text' && m1.style === 'Narrow' && Math.abs(m1.wf - 0.6) < 1e-12, 'MTEXT lấy hệ số rộng của kiểu chữ');
    ok(m2 && Math.abs(m2.wf - 0.8) < 1e-12, 'MTEXT: mã \\W đầu chuỗi thắng hệ số rộng của kiểu');
    ok(t1 && t1.style === 'Narrow' && Math.abs(t1.wf - 0.6) < 1e-12, 'TEXT giữ tên kiểu chữ');
    ok(dm && dm.type === 'dim' && dm.bg && dm.bg.lines.length === 3 && dm.bg.texts.length === 1 && dm.bg.texts[0].s === '100', 'kích thước hiển thị từ khối *D (như AutoCAD)');
    ok(E.dimGeom(dm, dd) === dm.bg, 'dimGeom dùng hình khối *D khi kích thước chưa sửa');
    E.transform(dm, CAD.M.translate(10, 5)); const g1 = E.dimGeom(dm, dd);
    ok(g1 === dm.bg && Math.abs(g1.lines[0][0].x - 10) < 1e-9 && Math.abs(g1.lines[0][0].y - 5) < 1e-9, 'dời kích thước: hình khối *D dời theo');
    E.transform(dm, CAD.M.scale({ x: 10, y: 5 }, 2)); ok(E.dimGeom(dm, dd) === dm.bg && Math.abs(dm.bg.texts[0].h - 6) < 1e-9, 'co giãn kích thước: hình khối *D co theo');
    dm.p2 = { x: dm.p2.x + 40, y: dm.p2.y }; const g2 = E.dimGeom(dm, dd);
    ok(g2 !== dm.bg && g2.lines.length > 0, 'sửa điểm kích thước: vẽ lại theo kiểu kích thước');
    // bộ đọc DXF Rust và JS cho cùng bảng kiểu chữ
    const Rr = CAD.DXF.parse(dx, null, { engine: 'rs' }), Rj = CAD.DXF.parse(dx, null, { engine: 'js' });
    ok(JSON.stringify(Rr.styles) === JSON.stringify(Rj.styles) && Rj.styles.NARROW && Math.abs(Rj.styles.NARROW[0] - 0.6) < 1e-12 && Math.abs(Rj.styles.NARROW[2] - Math.PI / 12) < 1e-12, 'DXF Rust = JS: bảng kiểu chữ');
    // Mẫu tô nhúng trong HATCH được ưu tiên (acad.pat theo inch khác acadiso.pat cùng tên)
    const hx = P([[0, 'SECTION'], [2, 'ENTITIES'], [0, 'HATCH'], [8, '0'], [10, 0], [20, 0], [30, 0], [2, 'ANSI31'], [70, 0], [71, 0], [91, 1],
      [92, 7], [72, 0], [73, 1], [93, 4], [10, 0], [20, 0], [10, 50], [20, 0], [10, 50], [20, 40], [10, 0], [20, 40], [97, 0],
      [75, 0], [76, 1], [52, 0], [41, 1], [77, 0], [78, 1], [53, 45], [43, 0], [44, 0], [45, -0.5], [46, 0.5], [79, 0], [98, 0], [0, 'ENDSEC'], [0, 'EOF']]);
    const dh = new CAD.Doc(); CAD.DXF.load(dh, hx); const hh = dh.model[0];
    const n1 = CAD.Hatch.segments(hh).length, n0 = CAD.Hatch.segments(Object.assign({}, hh, { pdef: null })).length;
    ok(hh.pdef && hh.pdef.length === 1 && n1 > n0 * 3, `HATCH dùng mẫu nhúng trong bản vẽ (${n1} nét so với ${n0})`);
    // REGION: hình ACIS (SAT văn bản đã mã hoá trong mã 1 của DXF cũ) → đường bao đa tuyến kín
    {
      const sat = ['700 0 1 0', '@33 Open Design Alliance ACIS Builder @12 ACIS 218.00 NT @24 Thu Apr 17 04:03:38 2025', '1 9.9999999999999995e-07 1e-10',
        'body $-1 -1 $-1 $-1 $-1 $-1 #', 'point $-1 -1 $-1 0 0 0 #', 'point $-1 -1 $-1 10 0 0 #', 'point $-1 -1 $-1 10 10 0 #', 'point $-1 -1 $-1 0 10 0 #',
        'vertex $-1 -1 $-1 $-1 $1 #', 'vertex $-1 -1 $-1 $-1 $2 #', 'vertex $-1 -1 $-1 $-1 $3 #', 'vertex $-1 -1 $-1 $-1 $4 #',
        'straight-curve $-1 -1 $-1 0 0 0 1 0 0 I I #',
        'edge $-1 -1 $-1 $5 0 $6 10 $-1 $9 forward @7 unknown #', 'edge $-1 -1 $-1 $7 0 $6 10 $-1 $9 forward @7 unknown #',
        'edge $-1 -1 $-1 $7 0 $8 10 $-1 $9 forward @7 unknown #', 'edge $-1 -1 $-1 $8 0 $5 10 $-1 $9 forward @7 unknown #',
        'point $-1 -1 $-1 7 5 0 #', 'vertex $-1 -1 $-1 $-1 $14 #', 'ellipse-curve $-1 -1 $-1 5 5 0 0 0 1 2 0 0 1 I I #',
        'edge $-1 -1 $-1 $15 0 $15 6.283185307179586 $-1 $16 forward @7 unknown #', 'End-of-ACIS-data #'];
      const enc = (t) => [...t].map((c) => (c === ' ' ? ' ' : c === 'A' ? '^ ' : String.fromCharCode(159 - c.charCodeAt(0)))).join('');
      const L = CAD.ACIS.regionLoops(CAD.ACIS.decodeSat(sat.map(enc)));
      const sq = L && L.find((l) => l.pts.length === 4), ci = L && L.find((l) => l.pts.length === 2);
      ok(L && L.length === 2 && sq && sq.closed && Math.abs(E.area({ type: 'pline', closed: true, pts: sq.pts })) === 100, 'REGION (SAT): vòng vuông 4 cạnh, nối cả cạnh ngược chiều');
      ok(ci && ci.closed && ci.pts.every((q) => Math.abs(Math.abs(q.b) - 1) < 1e-12) && Math.abs(Math.abs(E.area({ type: 'pline', closed: true, pts: ci.pts })) - Math.PI * 4) < 1e-9, 'REGION (SAT): lỗ tròn thành hai cung phình');
      // ACIS cũ (bản 400, DWG 2000): bản ghi không có số lịch sử, cạnh không ghi tham số → suy từ đỉnh và chiều cạnh
      for (const [sv, ev, sn] of [[6, 5, 'forward'], [5, 6, 'reversed']]) {
        const old = ['400 0 1 0', '@9 Autodesk @11 ACIS 4.00 @24 Thu Apr 17 04:03:38 2025', '1 9.9999999999999995e-07 1e-10',
          'body $-1 $-1 $-1 $-1 #', 'straight-curve $-1 0 0 0 1 0 0 I I #', 'ellipse-curve $-1 5 0 0 0 0 1 5 0 0 1 I I #',
          'point $-1 0 0 0 #', 'point $-1 10 0 0 #', 'vertex $-1 $-1 $3 #', 'vertex $-1 $-1 $4 #',
          'edge $-1 $5 $6 $-1 $1 forward #', 'edge $-1 $' + sv + ' $' + ev + ' $-1 $2 ' + sn + ' #', 'End-of-ACIS-data #'];
        const LO = CAD.ACIS.regionLoops(old.join('\n')); const pl = LO && LO[0] && { type: 'pline', closed: true, pts: LO[0].pts }; const bb = pl && E.bbox(pl);
        ok(LO && LO.length === 1 && Math.abs(Math.abs(E.area(pl)) - 12.5 * Math.PI) < 1e-9 && Math.abs(bb.maxy - 5) < 1e-9 && Math.abs(bb.miny) < 1e-9, 'REGION (ACIS 400): cung nửa tròn phía trên, cạnh ' + sn);
      }
      const P2 = (x) => x.map(([c, v]) => `${c}\n${v}`).join('\n') + '\n';
      const dr = new CAD.Doc(); const sr = CAD.DXF.load(dr, P2([[0, 'SECTION'], [2, 'ENTITIES'], [0, 'REGION'], [5, 'AB'], [8, 'R'], [100, 'AcDbModelerGeometry'], [70, 1], ...sat.map((t) => [1, enc(t)]), [0, 'ENDSEC'], [0, 'EOF']]));
      const rg = dr.model[0]; const rArea = 100 - 4 * Math.PI;
      ok(!sr.unsupported.REGION && dr.model.length === 1 && rg.type === 'region' && rg.layer === 'R' && rg.loops.length === 2 && Math.abs(E.area(rg) - rArea) < 1e-9, 'DXF: REGION là đối tượng vùng thật (2 đường bao, diện tích trừ lỗ)');
      ok(Math.abs(E.length(rg) - (40 + 4 * Math.PI)) < 1e-9 && E.regionPls(rg).length === 2 && E.explode(rg).length === 6, 'REGION: chu vi gồm cả lỗ; phá vỡ thành 4 đoạn + 2 cung');
      ok(E.hitDist(rg, { x: 5, y: 0 }) < 1e-9 && E.hitDist(rg, { x: 2, y: 2 }) > 1.9, 'REGION: chọn theo đường bao');
      // ghi lại: DXF 2018 (SAB trong ACDSDATA), đọc lại đúng hình; biến đổi thì bỏ hình ACIS cũ, dựng lại từ đường bao
      const r2 = new CAD.Doc(); r2.add(JSON.parse(JSON.stringify(rg))); const mv = JSON.parse(JSON.stringify(rg)); mv.acis = { sab: 'XX' };
      E.transform(mv, CAD.M.mirror({ x: 50, y: 0 }, { x: 50, y: 1 })); r2.add(mv);
      ok(!mv.acis && Math.abs(E.area(mv) - rArea) < 1e-9, 'REGION: biến đổi bỏ hình ACIS cũ, giữ diện tích');
      const t18 = CAD.DXF.save2018(r2); const r3 = new CAD.Doc(); CAD.DXF.load(r3, t18);
      ok(/ACDSDATA/.test(t18) && (t18.match(/320\r?\n/g) || []).length >= 2 && r3.model.length === 2 && r3.model.every((e) => e.type === 'region' && e.acis && Math.abs(E.area(e) - rArea) < 1e-6), 'DXF 2018: REGION ghi kèm SAB (ACDSDATA), đọc lại đủ 2 vùng');
      // dựng hình ACIS từ đường bao: cả ba dạng (ASM 2013+, ACIS BinaryFile 2004–2010, SAT 400) đọc lại cùng diện tích
      for (const fm of ['asm', 'acis', 'sat']) {
        const raw = CAD.ACIS.fromLoops(rg.loops, fm); const back = CAD.ACIS.regionLoops(raw) || [];
        const tmp = { type: 'region', loops: back.map((l) => l.pts) };
        ok(back.length === 2 && Math.abs(E.area(tmp) - rArea) < 1e-6, `ACIS dựng từ đường bao (${fm}) đọc lại đúng`);
      }
      // DWG 2000/2004/2010/2013/2018: ghi REGION rồi đọc lại bằng JS và Rust
      for (const v of ['AC1015', 'AC1018', 'AC1024', 'AC1027', 'AC1032']) {
        const u = CAD.DWG.write(r2, { version: v });
        const d4 = new CAD.Doc(); CAD.DXF.load(d4, u); const rr = d4.model.filter((e) => e.type === 'region');
        ok(rr.length === 2 && rr.every((e) => (v === 'AC1015' || e.acis) && Math.abs(E.area(e) - rArea) < 1e-6), `DWG ${v}: REGION ghi và đọc lại đúng hình`);
        const nR = (eng) => CAD.DWG.parse(u, null, { engine: eng }).entities.filter((x) => x.type === 'REGION').length;
        ok(nR('js') === 2 && nR('rs') === 2, `DWG ${v}: bộ đọc JS và Rust cùng thấy 2 REGION`);
      }
      // lệnh REGION: đường tròn và đa tuyến kín thành vùng, đoạn thẳng giữ nguyên
      const dc = new CAD.Doc(); const c1 = dc.add({ type: 'circle', layer: '0', c: { x: 0, y: 0 }, r: 2 });
      const p1 = dc.add({ type: 'pline', layer: '0', closed: true, pts: [{ x: 10, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 5 }] }); const l1 = dc.add({ type: 'line', layer: '0', a: { x: 0, y: 9 }, b: { x: 5, y: 9 } });
      run(dc, 'REGION', [[c1.id, p1.id, l1.id]]); const made = dc.model.filter((e) => e.type === 'region');
      ok(made.length === 2 && dc.model.length === 3 && dc.model.some((e) => e.type === 'line') && Math.abs(made.reduce((t, e) => t + E.area(e), 0) - (4 * Math.PI + 25)) < 1e-9, 'Lệnh REGION: đối tượng kín thành vùng, bỏ qua đoạn hở');
      // HATCH có vòng chỉ một đoạn thẳng (diện tích 0): giữ lại, không tô (như AutoCAD)
      const hz = P2([[0, 'SECTION'], [2, 'ENTITIES'], [0, 'HATCH'], [8, '0'], [2, 'ANSI31'], [70, 0], [71, 0], [91, 1], [92, 1], [93, 1], [72, 1], [10, 0], [20, 0], [11, 5], [21, 0], [97, 0],
        [75, 1], [76, 1], [52, 0], [41, 1], [77, 0], [78, 0], [98, 0], [0, 'ENDSEC'], [0, 'EOF']]);
      const dz = new CAD.Doc(); const sz = CAD.DXF.load(dz, hz);
      ok(!sz.unsupported['HATCH (rỗng)'] && dz.model.length === 1 && dz.model[0].loops[0].length === 2 && CAD.Hatch.segments(dz.model[0]).length === 0, 'HATCH vòng một đoạn: giữ đối tượng, không tô');
    }
    // Công cụ layer nhanh
    const dl = new CAD.Doc(); dl.addLayer ? dl.addLayer('A') : dl.layers.push({ name: 'A', color: 1, lt: 'CONTINUOUS', lw: -1, on: true, frozen: false, locked: false, plot: true });
    if (!dl.layers.find((l) => l.name === 'B')) dl.layers.push(Object.assign({}, dl.layers.find((l) => l.name === 'A'), { name: 'B' }));
    const la = dl.add({ type: 'line', layer: 'A', a: { x: 0, y: 0 }, b: { x: 1, y: 0 } }), lb = dl.add({ type: 'line', layer: 'B', a: { x: 0, y: 1 }, b: { x: 1, y: 1 } });
    const L = (n) => dl.layers.find((l) => l.name === n);
    run(dl, 'LAYISO', [[la.id]]); ok(L('A').on && !L('B').on && !L('0').on && dl.curLayer === 'A', 'LAYISO: chỉ giữ layer được chọn');
    run(dl, 'LAYUNISO', []); ok(L('A').on && L('B').on && L('0').on, 'LAYUNISO: trả lại các layer');
    run(dl, 'LAYOFF', [[lb.id]]); ok(!L('B').on, 'LAYOFF tắt layer của đối tượng'); run(dl, 'LAYON', []); ok(L('B').on, 'LAYON bật mọi layer');
    run(dl, 'LAYFRZ', [[lb.id]]); ok(L('B').frozen, 'LAYFRZ đóng băng layer'); run(dl, 'LAYTHW', []); ok(!L('B').frozen, 'LAYTHW rã băng');
    run(dl, 'LAYLCK', [{ id: lb.id, pt: { x: 0, y: 1 } }]); ok(L('B').locked, 'LAYLCK khoá layer'); run(dl, 'LAYULK', [{ id: lb.id, pt: { x: 0, y: 1 } }]); ok(!L('B').locked, 'LAYULK mở khoá');
    run(dl, 'LAYMCH', [[lb.id], { id: la.id, pt: { x: 0, y: 0 } }]); ok(dl.get(lb.id).layer === 'A', 'LAYMCH chuyển đối tượng sang layer mẫu');
    run(dl, 'LAYMCUR', [{ id: la.id, pt: { x: 0, y: 0 } }]); ok(dl.curLayer === 'A', 'LAYMCUR đặt layer hiện hành');
  }

  console.log('— Thuộc tính nhiều dòng, ATTSYNC / BATTMAN');
  {
    const B = CAD.Blocks; const d = new CAD.Doc();
    d.blocks.TB = { name: 'TB', base: { x: 0, y: 0 }, ents: [
      { type: 'line', p1: { x: 0, y: 0 }, p2: { x: 10, y: 0 }, layer: '0', color: 'BYBLOCK', lt: 'BYLAYER', lw: -1 },
      { type: 'attdef', tag: 'A', prompt: 'A?', def: 'a0', p: { x: 0, y: -5 }, h: 2.5, rot: 0, ha: 0, va: 0, layer: '0', color: 'BYLAYER', lt: 'BYLAYER', lw: -1 },
      { type: 'attdef', tag: 'GHICHU', prompt: 'Ghi chú', def: 'Dòng 1\nDòng 2', ml: true, p: { x: 0, y: 10 }, h: 2, rot: 0, ha: 0, va: 3, layer: '0', color: 'BYLAYER', lt: 'BYLAYER', lw: -1 }] };
    const i1 = d.add({ type: 'insert', name: 'TB', p: { x: 100, y: 0 }, sx: 1, sy: 1, rot: 0.5, layer: '0', color: 'BYLAYER', lt: 'BYLAYER', lw: -1, atts: { A: 'x', GHICHU: 'Một\nHai\nBa' } });
    const t = B.attribs(i1, d).find((q) => q.a.tag === 'GHICHU').t; ok(t.text === 'Một\nHai\nBa' && E.textLines(t).length === 3, 'thuộc tính nhiều dòng: 3 dòng');
    ok(B.mlOut('a\nb') === 'a\\Pb' && B.mlIn('a\\pb') === 'a\nb', 'thuộc tính nhiều dòng: \\P ↔ xuống dòng');
    const chk = (dd, msg) => { const b = dd.blocks.TB; const g = b.ents.find((x) => x.tag === 'GHICHU'); const e = dd.model.find((x) => x.type === 'insert');
      ok(g && g.ml && g.def === 'Dòng 1\nDòng 2' && e && e.atts.GHICHU === 'Một\nHai\nBa' && e.atts.A === 'x' && !e.attPos, msg + ': giữ thuộc tính nhiều dòng'); };
    { const s2 = CAD.DXF.save(d); ok(/Embedded Object/.test(s2), 'DXF 2018: MTEXT nhúng'); const d2 = new CAD.Doc(); CAD.DXF.load(d2, new TextEncoder().encode(s2)); chk(d2, 'DXF 2018'); }
    { const s2 = CAD.DXF.save(d, { version: 'R12' }); const d2 = new CAD.Doc(); CAD.DXF.load(d2, new TextEncoder().encode(s2)); chk(d2, 'DXF R12'); }
    for (const v of ['AC1015', 'AC1032']) { const u = CAD.DWG.write(d, { version: v }); const d2 = new CAD.Doc(); CAD.DXF.load(d2, u); chk(d2, 'DWG ' + v); ok(!CAD.DWG.verify(d, u).length, 'DWG ' + v + ': kiểm tra đọc lại'); }
    // ATTSYNC: thêm tag mới, bỏ tag đã xoá, đưa vị trí về định nghĩa, đổi tên giữ giá trị
    i1.attPos = { A: { x: 3, y: 3 } }; i1.xatts = [{ tag: 'CU', p: { x: 0, y: 0 }, h: 1 }];
    d.blocks.TB.ents.push({ type: 'attdef', tag: 'MOI', def: 'm0', p: { x: 0, y: -10 }, h: 2.5, rot: 0, ha: 0, va: 0, layer: '0' });
    d.blocks.TB.ents = d.blocks.TB.ents.filter((x) => x.tag !== 'A');
    ok(B.attSync(d, 'TB') === 1 && JSON.stringify(i1.atts) === JSON.stringify({ GHICHU: 'Một\nHai\nBa', MOI: 'm0' }) && !i1.attPos && !i1.xatts, 'ATTSYNC: thêm/bỏ tag, bỏ vị trí riêng');
    d.blocks.TB.ents.find((x) => x.tag === 'MOI').tag = 'MOI2'; i1.atts.MOI = 'giữ';
    B.attSync(d, 'TB', { MOI: 'MOI2' }); ok(i1.atts.MOI2 === 'giữ' && !('MOI' in i1.atts), 'ATTSYNC: đổi tên tag giữ giá trị');
    const p = run(d, 'ATTSYNC', ['Name', 'TB']); ok(p.some((m) => /ATTSYNC: đã cập nhật thuộc tính của 1 tham chiếu/.test(m)), 'lệnh ATTSYNC');
  }

  console.log('— Khối động: tham số XY, cực, bảng tra');
  {
    const B = CAD.Blocks; const d = new CAD.Doc(); CAD.curDoc = d;
    run(d, 'BEDIT', ['TU']); run(d, 'REC', [{ x: 0, y: 0 }, { x: 20, y: 10 }]); run(d, 'C', [{ x: 5, y: 5 }, 1]); const circ = d.entities.find((e) => e.type === 'circle');
    run(d, 'BPARAMETER', ['XY', { x: 0, y: 0 }, { x: 20, y: 10 }, { x: 15, y: -1 }, { x: 21, y: 11 }]);
    run(d, 'BPARAMETER', ['Array', 10, 10], [circ.id]);
    run(d, 'BPARAMETER', ['Lookup', 'Nho', '20,10', 'Lon', '40,30', '']);
    run(d, 'BCLOSE', ['Save']); const blk = d.blocks.TU;
    ok(blk.dyn.xy && blk.dyn.xy.frame && blk.dyn.xy.array.gx === 10 && blk.dyn.lookup.rows.length === 2 && B.isDyn(blk), 'BPARAMETER XY + mảng XY + bảng tra');
    run(d, 'INSERT', ['TU', { x: 100, y: 0 }, 1, 0]); const ins = d.model.find((e) => e.type === 'insert');
    const cs = () => B.expand(ins, d).filter((x) => x.type === 'circle'); const pl = () => B.expand(ins, d).find((x) => x.type === 'pline');
    ok(cs().length === 2 && B.lookupRow(blk, ins).label === 'Nho', 'XY mặc định 20×10: 2 cột × 1 hàng, bảng tra "Nho"');
    const gi = () => E.gripInfo(ins, d); ok(gi().map((g) => g.k).join() === 'ins,xy,look', 'grip: chèn, XY, bảng tra: ' + gi().map((g) => g.k).join());
    const ix = gi().findIndex((g) => g.k === 'xy'); ok(G.eq(gi()[ix].p, { x: 120, y: 10 }, 1e-9), 'grip XY ở góc tham số');
    E.moveGrip(ins, ix, { x: 140, y: 30 }, d);
    ok(ins.dyn.xy.x === 40 && ins.dyn.xy.y === 30 && pl().pts.some((p) => G.eq(p, { x: 140, y: 30 }, 1e-9)) && pl().pts.some((p) => G.eq(p, { x: 140, y: 20 }, 1e-9)) && pl().pts.some((p) => G.eq(p, { x: 100, y: 10 }, 1e-9)), 'kéo grip XY: điểm trong khung dời (20, 20)');
    ok(cs().length === 12 && B.xyCount(blk.dyn, ins).nx === 4 && B.xyCount(blk.dyn, ins).ny === 3, 'mảng XY: 40×30 → 4 cột × 3 hàng');
    ok(B.lookupRow(blk, ins).label === 'Lon', 'bảng tra nhận ra dòng "Lon"');
    const il = gi().findIndex((g) => g.k === 'look'); ok(E.gripClick(ins, il, d) === 'look', 'grip bảng tra bấm là chọn');
    E.moveGrip(ins, il, gi()[il].p, d); ok(B.lookupRow(blk, ins).label === 'Nho' && ins.dyn.xy.x === 20, 'grip bảng tra: sang dòng kế');
    run(d, 'DYNPROP', [{ id: ins.id, pt: ins.p }, 'XY', -30, 10]); ok(ins.dyn.xy.x === -30 && !B.lookupRow(blk, ins) && cs().length === 3 && cs().every((c) => c.c.x <= 105), 'DYNPROP XY âm: mảng sang trái, bảng tra "tuỳ chỉnh"');
    run(d, 'DYNPROP', [{ id: ins.id, pt: ins.p }, 'Lookup', 'lon']); ok(ins.dyn.xy.x === 40 && ins.dyn.xy.y === 30, 'DYNPROP Lookup');
    // cực
    run(d, 'BEDIT', ['CAN']); run(d, 'L', [{ x: 0, y: 0 }, { x: 10, y: 0 }, null]); run(d, 'C', [{ x: 10, y: 0 }, 0.5]); run(d, 'L', [{ x: 0, y: -2 }, { x: 3, y: -2 }, null]);
    const tick = d.entities.filter((e) => e.type === 'line')[1];
    run(d, 'BPARAMETER', ['Polar', { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 9, y: -1 }, { x: 11, y: 1 }, [tick.id]]);
    run(d, 'BCLOSE', ['Save']); const cb = d.blocks.CAN;
    ok(cb.dyn.polar && cb.dyn.polar.frame && cb.dyn.polar.keys.length === 1, 'BPARAMETER Polar: khung + đối tượng chỉ xoay');
    run(d, 'INSERT', ['CAN', { x: 0, y: 50 }, 1, 0]); const ic = d.model.filter((e) => e.type === 'insert')[1];
    run(d, 'DYNPROP', [{ id: ic.id, pt: ic.p }, 'Polar', 20, 90]);
    const ex = B.expand(ic, d); const ln = ex.filter((x) => x.type === 'line'); const cc = ex.find((x) => x.type === 'circle');
    ok(G.eq(ln[0].p2, { x: 0, y: 70 }, 1e-9) && G.eq(ln[0].p1, { x: 0, y: 50 }, 1e-9) && G.eq(cc.c, { x: 0, y: 70 }, 1e-9), 'cực 20<90°: đầu kéo giãn quay + dài ra');
    ok(G.eq(ln[1].p2, { x: 2, y: 53 }, 1e-9), 'cực: đối tượng chỉ xoay quay quanh gốc 90°');
    const ip = E.gripInfo(ic, d).findIndex((g) => g.k === 'pol'); ok(G.eq(E.gripInfo(ic, d)[ip].p, { x: 0, y: 70 }, 1e-9), 'grip cực ở đầu tham số');
    E.moveGrip(ic, ip, { x: -5, y: 50 }, d); ok(Math.abs(ic.dyn.polar.d - 5) < 1e-9 && Math.abs(ic.dyn.polar.a - Math.PI) < 1e-9, 'kéo grip cực: khoảng cách 5, góc 180°');
    // lưu / đọc
    const same = (d2, msg) => { const b2 = d2.blocks.TU, c2 = d2.blocks.CAN; const i2 = d2.model.filter((e) => e.type === 'insert');
      ok(b2 && c2 && JSON.stringify(b2.dyn) === JSON.stringify(blk.dyn) && JSON.stringify(c2.dyn) === JSON.stringify(cb.dyn) && i2.length === 2 && JSON.stringify(i2[0].dyn) === JSON.stringify(ins.dyn) && JSON.stringify(i2[1].dyn) === JSON.stringify(ic.dyn), msg + ': giữ tham số XY / cực / bảng tra');
      ok(B.expand(i2[0], d2).length === B.expand(ins, d).length, msg + ': hình mảng XY giống'); };
    for (const ver of ['R12', 'R2018']) { const d2 = new CAD.Doc(); CAD.DXF.load(d2, CAD.DXF.save(d, { version: ver })); CAD.curDoc = d; same(d2, 'DXF ' + ver); }
    for (const ver of ['AC1015', 'AC1032']) { const d2 = new CAD.Doc(); CAD.DXF.load(d2, CAD.DWG.write(d, { version: ver })); CAD.curDoc = d; same(d2, 'DWG ' + ver); }
  }

  console.log('— Khối động gốc AutoCAD (ACAD_ENHANCEDBLOCK) → tham số CADIQQ');
  {
    const B = CAD.Blocks;
    const mk = (uLen, val, extra = []) => { const P = (a) => a.map(([c, v]) => `${c}\n${v}`).join('\n') + '\n'; return P([[0, 'SECTION'], [2, 'HEADER'], [9, '$ACADVER'], [1, 'AC1032'], [0, 'ENDSEC'],
      [0, 'SECTION'], [2, 'TABLES'], [0, 'TABLE'], [2, 'BLOCK_RECORD'], [0, 'BLOCK_RECORD'], [5, 'A1'], [102, '{ACAD_XDICTIONARY'], [360, 'D1'], [102, '}'], [100, 'AcDbSymbolTableRecord'], [2, 'BAR'],
      [0, 'BLOCK_RECORD'], [5, 'B1'], [2, '*U5'], [1001, 'AcDbBlockRepBTag'], [1070, 1], [1005, 'A1'], [0, 'ENDTAB'], [0, 'ENDSEC'],
      [0, 'SECTION'], [2, 'BLOCKS'], [0, 'BLOCK'], [5, 'A2'], [8, '0'], [2, 'BAR'], [70, 0], [10, 0], [20, 0],
      [0, 'LINE'], [5, 'L1'], [8, '0'], [10, 0], [20, 0], [11, 10], [21, 0], [0, 'CIRCLE'], [5, 'C1'], [8, '0'], [10, 5], [20, 5], [40, 1], [0, 'ENDBLK'],
      [0, 'BLOCK'], [8, '0'], [2, '*U5'], [70, 1], [10, 0], [20, 0], [0, 'LINE'], [8, '0'], [10, 0], [20, 0], [11, uLen], [21, 0], [0, 'CIRCLE'], [8, '0'], [10, 5], [20, 5], [40, 1], [0, 'ENDBLK'], [0, 'ENDSEC'],
      [0, 'SECTION'], [2, 'ENTITIES'], [0, 'INSERT'], [5, 'I1'], [102, '{ACAD_XDICTIONARY'], [360, 'X1'], [102, '}'], [8, '0'], [2, '*U5'], [10, 50], [20, 50], [0, 'ENDSEC'],
      [0, 'SECTION'], [2, 'OBJECTS'], [0, 'DICTIONARY'], [5, 'D1'], [330, 'A1'], [100, 'AcDbDictionary'], [3, 'ACAD_ENHANCEDBLOCK'], [360, 'GR'],
      [0, 'ACAD_EVALUATION_GRAPH'], [5, 'GR'], [330, 'D1'], [100, 'AcDbEvalGraph'], [96, 2], [97, 2], [91, 0], [93, 32], [95, 1], [360, 'P1'], [91, 1], [93, 32], [95, 2], [360, 'S1'], ...extra.map((h) => [360, h]),
      [0, 'BLOCKLINEARPARAMETER'], [5, 'P1'], [330, 'GR'], [100, 'AcDbEvalExpr'], [90, 1], [98, 33], [99, 427], [100, 'AcDbBlockElement'], [300, 'Length'], [100, 'AcDbBlockParameter'], [280, 1], [281, 0],
      [100, 'AcDbBlock2PtParameter'], [1010, 0], [1020, 0], [1030, 0], [1011, 10], [1021, 0], [1031, 0], [100, 'AcDbBlockLinearParameter'], [305, 'Length'],
      [0, 'BLOCKSTRETCHACTION'], [5, 'S1'], [330, 'GR'], [100, 'AcDbEvalExpr'], [90, 2], [98, 33], [99, 427], [100, 'AcDbBlockElement'], [300, 'Stretch'], [100, 'AcDbBlockAction'], [70, 0], [71, 1], [330, 'L1'], [1010, 12], [1020, 0], [1030, 0],
      [100, 'AcDbBlockStretchAction'], [92, 1], [301, 'EndXDelta'], [93, 1], [302, 'EndYDelta'], [72, 2], [1011, 9], [1021, -1], [1011, 11], [1021, 1], [73, 1], [331, 'L1'], [74, 1], [94, 1], [75, 0], [140, 1], [141, 0], [280, 0],
      [0, 'BLOCKSCALEACTION'], [5, 'SC'], [330, 'GR'], [100, 'AcDbEvalExpr'], [90, 3],
      [0, 'DICTIONARY'], [5, 'X1'], [330, 'I1'], [100, 'AcDbDictionary'], [3, 'AcDbBlockRepresentation'], [360, 'X2'], [0, 'DICTIONARY'], [5, 'X2'], [330, 'X1'], [100, 'AcDbDictionary'], [3, 'AppDataCache'], [360, 'X3'],
      [0, 'DICTIONARY'], [5, 'X3'], [330, 'X2'], [100, 'AcDbDictionary'], [3, 'ACAD_ENHANCEDBLOCKDATA'], [360, 'X4'], [0, 'DICTIONARY'], [5, 'X4'], [330, 'X3'], [100, 'AcDbDictionary'], [3, '1'], [360, 'XR'],
      [0, 'XRECORD'], [5, 'XR'], [330, 'X4'], [100, 'AcDbXrecord'], [280, 1], [1071, 1], [1071, 2], [70, 25], [70, 104], [10, 0], [20, 0], [30, 0], [10, val], [20, 0], [30, 0], [10, 0], [20, 0], [30, -1], [0, 'ENDSEC'], [0, 'EOF']]); };
    { const d = new CAD.Doc(); CAD.DXF.load(d, mk(20, 20)); const e = d.model.find((x) => x.type === 'insert'); const blk = d.blocks.BAR; CAD.curDoc = d;
      ok(blk.dyn && blk.dyn.stretch && blk.dyn.stretch.frame.minx === 9 && JSON.stringify(blk.dyn.stretch.sel) === '["hL1"]', 'đồ thị AutoCAD: Linear + Stretch → tham số kéo giãn (khung, đối tượng kéo)');
      ok(e && e.name === 'BAR' && e.dyn && Math.abs(e.dyn.dist - 20) < 1e-9, 'tham chiếu *U → khối gốc + khoảng cách 20 (ACAD_ENHANCEDBLOCKDATA)');
      const ln = B.expand(e, d).find((x) => x.type === 'line'), cc = B.expand(e, d).find((x) => x.type === 'circle'); ok(ln && Math.abs(ln.p2.x - 70) < 1e-9 && G.eq(cc.c, { x: 55, y: 55 }, 1e-9), 'hình tính lại trùng hình thể hiện, đường tròn ngoài "sel" không bị kéo');
      ok(E.gripInfo(e, d).some((g) => g.k === 'str'), 'có grip kéo giãn như AutoCAD'); }
    { const d = new CAD.Doc(); CAD.DXF.load(d, mk(25, 20)); const e = d.model.find((x) => x.type === 'insert'); CAD.curDoc = d; ok(e && e.name === '*U5' && !e.dyn, 'hình tính lại lệch hình *U → giữ *U (an toàn)'); }
    { const d = new CAD.Doc(); CAD.DXF.load(d, mk(20, 20, ['SC'])); const e = d.model.find((x) => x.type === 'insert'); CAD.curDoc = d; ok(e && e.name === '*U5' && !d.blocks.BAR.dyn, 'nút chưa hỗ trợ (Scale) → giữ *U'); }
  }

  console.log('— Đồ thị bảng tra, cực, tham số người dùng, ràng buộc (không dựa vào XDATA)');
  {
    const B = CAD.Blocks; const L = (a, b, c, e, bk) => ({ type: 'line', p1: { x: a, y: b }, p2: { x: c, y: e }, layer: '0', bk });
    const strip = (s) => s.replace(/1001\r?\nCADIQQ\r?\n(?:1\d\d\d\r?\n.*\r?\n)*/g, '');
    const near = (a, b) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 1e-6 : a && b && typeof a === 'object' ? Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => near(a[k], b[k])) : a === b);
    // mọi đường ghi → đọc lại, đã bỏ XDATA của CADIQQ
    const trips = (d, fn) => { CAD.curDoc = d; const s = strip(CAD.DXF.save(d, { version: 'R2018' })); const out = [['DXF', s]]; for (const v of ['AC1015', 'AC1024', 'AC1032']) { CAD.curDoc = d; out.push([v, CAD.DWG.write(d, { version: v, dxf: strip(CAD.DXF.save2018(d, { mlFlat: v !== 'AC1032', vidRt: v === 'AC1015' })) })]); }
      for (const [v, data] of out) { const q = new CAD.Doc(); CAD.DXF.load(q, data); CAD.curDoc = q; fn(q, v); } };
    const ins = (d) => d.model.filter((e) => e.type === 'insert');
    { // cực + bảng tra
      const d = new CAD.Doc(); CAD.curDoc = d;
      d.blocks.POL = { name: 'POL', base: { x: 0, y: 0 }, ents: [L(0, 0, 10, 0, 'a'), L(0, 2, 3, 2, 'b')], dyn: { polar: { p1: { x: 0, y: 0 }, p2: { x: 10, y: 0 }, frame: { minx: 9, maxx: 11, miny: -1, maxy: 1 }, keys: ['b'] },
        lookup: { rows: [{ label: 'Ngắn', v: { polar: { d: 10, a: 0 } } }, { label: 'Dài', v: { polar: { d: 20, a: 0.5 } } }] } } };
      d.add({ type: 'insert', name: 'POL', p: { x: 0, y: 0 }, layer: '0' }); d.add({ type: 'insert', name: 'POL', p: { x: 50, y: 0 }, layer: '0', dyn: { polar: { d: 20, a: 0.5 } } });
      const want = B.expand(ins(d)[1], d).filter((x) => x.type === 'line').map((x) => x.p2);
      trips(d, (q, v) => { const D = q.blocks.POL && q.blocks.POL.dyn, i = ins(q)[1]; ok(D && D.polar && D.polar.frame && D.polar.keys.length === 1 && D.lookup && D.lookup.rows.length === 2 && near(D.lookup.rows[1].v.polar, { d: 20, a: 0.5 }) && D.lookup.rows[1].label === 'Dài', v + ': đồ thị cực + bảng tra đọc lại đủ');
        ok(i.name === 'POL' && i.dyn && near(i.dyn.polar, { d: 20, a: 0.5 }) && (B.lookupRow(q.blocks.POL, i) || {}).label === 'Dài' && near(B.expand(i, q).filter((x) => x.type === 'line').map((x) => x.p2), want), v + ': giá trị cực theo tham chiếu, dòng bảng tra, hình đúng'); });
    }
    const U = [{ name: 'Len', t: 'dist', v: 12 }, { name: 'S', t: 'area', v: 100 }, { name: 'V', t: 'vol', v: 7.5 }, { name: 'K', t: 'real', v: 1.25 }, { name: 'Goc', t: 'ang', v: 0.5 }, { name: 'Ma', t: 'text', v: 'A-1' }];
    { // tham số người dùng
      const d = new CAD.Doc(); CAD.curDoc = d; d.blocks.USR = { name: 'USR', base: { x: 0, y: 0 }, ents: [L(0, 0, 10, 0, 'a')], dyn: { user: U } };
      d.add({ type: 'insert', name: 'USR', p: { x: 0, y: 0 }, layer: '0' }); d.add({ type: 'insert', name: 'USR', p: { x: 50, y: 0 }, layer: '0', dyn: { user: { Len: 20, Goc: 1, Ma: 'B-2' } } });
      ok(B.isDyn(d.blocks.USR) && B.userVal(U[0], ins(d)[1]) === 20 && B.userVal(U[1], ins(d)[1]) === 100 && B.userVal(U[0], { dyn: { user: { Len: 'x' } } }) === 12, 'tham số người dùng: giá trị riêng, mặc định, giá trị sai kiểu bị bỏ qua');
      ok(B.userNameOk('Chiều_dài2') && !B.userNameOk('2a') && !B.userNameOk('a b') && !B.userNameOk('__proto__'), 'tên tham số người dùng: kiểm hợp lệ');
      const s = CAD.DXF.save(d, { version: 'R2018' }); ok(/\n *1\r?\nS\r?\n *1\r?\n100\r?\n *1\r?\nAcDbCalc:1\.0\r?\n *1\r?\n *\r?\n *40\r?\n100\.0\r?\n/.test(s), 'DXF: số thực của biến có dấu chấm (AutoCAD hiểu "100" là số nguyên)');
      trips(d, (q, v) => { const D = q.blocks.USR.dyn; ok(D && near(D.user, U) && !q.blocks.USR.xg, v + ': 6 kiểu tham số người dùng đọc lại đủ'); ok(ins(q)[0].name === 'USR' && ins(q)[1].name === 'USR' && near(ins(q)[1].dyn, { user: { Len: 20, Goc: 1, Ma: 'B-2' } }), v + ': giá trị riêng của tham chiếu'); });
      // lệnh
      const c = new CAD.Doc(); CAD.curDoc = c; c.blocks.BX = { name: 'BX', base: { x: 0, y: 0 }, ents: [L(0, 0, 5, 0, 'a')] };
      const i = c.add({ type: 'insert', name: 'BX', p: { x: 0, y: 0 }, layer: '0' }); run(c, 'BEDIT', ['BX']); run(c, 'BPARAMETER', ['User', 'Ma', 'String', 'M1']); run(c, 'BPARAMETER', ['User', '9x']); run(c, 'BPARAMETER', ['User', 'Dai', 'Distance', 8]); run(c, 'BCLOSE', ['Save']);
      ok(near(c.blocks.BX.dyn && c.blocks.BX.dyn.user, [{ name: 'Ma', t: 'text', v: 'M1' }, { name: 'Dai', t: 'dist', v: 8 }]), 'BPARAMETER User: thêm hai tham số, từ chối tên sai');
      const e = c.model.find((x) => x.type === 'insert'); run(c, 'DYNPROP', [{ id: e.id, pt: e.p }, 'User', 'dai', 9.5]); ok(near(e.dyn && e.dyn.user, { Dai: 9.5 }), 'DYNPROP User: đổi giá trị theo tham chiếu');
    }
    { // ràng buộc: CADIQQ không hiểu nhưng giữ nguyên để ghi lại (dữ liệu dựng tay)
      const d = new CAD.Doc(); CAD.curDoc = d; d.blocks.CST = { name: 'CST', base: { x: 0, y: 0 }, ents: [L(0, 0, 10, 0, 'a')], dyn: { user: [U[0]] } }; d.add({ type: 'insert', name: 'CST', p: { x: 0, y: 0 }, layer: '0' });
      const t = strip(CAD.DXF.save(d, { version: 'R2018' })).split(/\r?\n/); const recs = []; for (let i = 0; i + 1 < t.length; i += 2) { if (+t[i] === 0) recs.push([]); recs[recs.length - 1].push([+t[i], t[i + 1]]); }
      const net = recs.find((r) => r[0][1] === 'ACDBASSOCNETWORK' && r.some((q) => q[0] === 360 && q[1] !== '0')); const nh = net.find((q) => q[0] === 5)[1]; const lh = recs.find((r) => r[0][1] === 'LINE').find((q) => q[0] === 5)[1];
      const at = net.length - 1 - [...net].reverse().findIndex((q) => q[0] === 360); net.splice(at + 1, 0, [360, 'FF01']); net[at - 1][1] = '2'; const z = (n) => Array.from({ length: n }, () => [90, 0]);
      const act = (o, k, deps) => [[330, o], [100, 'AcDbAssocAction'], [90, 2], [90, 0], [330, nh], [360, 0], [90, k], [90, deps.length], ...deps.map((h) => [360, h]), ...z(5)];
      const P3 = (c, x, y) => [[c, x], [c + 10, y], [c + 20, 0]];
      recs.splice(recs.indexOf(net) + 1, 0,
        [[0, 'ACDBASSOC2DCONSTRAINTGROUP'], [5, 'FF01'], ...act(nh, 2, []), [90, 2], [70, 0], ...P3(10, 0, 0), ...P3(10, 1, 0), ...P3(10, 0, 1), [360, 0], [90, 1], [360, 'FF02'], [90, 2], [90, 0], [90, 0], [290, 0], [90, 2], [1, 'AcConstrainedBoundedLine'], [90, 1], [1, 'AcHorizontalConstraint'], [90, 2],
          [90, 1], [90, 1], [90, 2], [70, 0], [330, 'FF02'], [90, 0], ...P3(10, 0, 0), ...P3(10, 1, 0), [290, 0], ...P3(10, 0, 0), ...P3(11, 10, 0), [90, 2], [90, 1], [90, 1], [70, 0], [90, 0], [290, 0], [290, 1], [90, -1]],
        [[0, 'ACDBASSOCGEOMDEPENDENCY'], [5, 'FF02'], [330, 'FF01'], [100, 'AcDbAssocDependency'], [90, 2], [90, 0], [290, 1], [290, 1], [290, 1], [290, 1], [90, -10000], [330, lh], [290, 0], [330, 0], [330, 0], [360, 0], [90, 1], [100, 'AcDbAssocGeomDependency'], [90, 0], [290, 1], [1, 'AcDbAssocSingleEdgePersSubentId'], [290, 0]]);
      const src = recs.flat().map(([c, v]) => c + '\n' + v).join('\n') + '\n';
      const a = new CAD.Doc(); CAD.DXF.load(a, src); const X = a.blocks.CST.xg; ok(X && !a.blocks.CST.dyn && X.recs.some((r) => r[0] === 'ACDBASSOC2DCONSTRAINTGROUP'), 'khối có ràng buộc: giữ nguyên đồ thị AutoCAD');
      const norm = (xg) => xg && xg.recs.filter((r) => /ASSOC|USERPARAM/.test(r[0])).map((r) => r[0] + ':' + r[1].map((v) => (typeof v === 'string' ? (/^E/.test(v) ? 'E' : v.trim() !== '' && isFinite(+v) ? +v : v) : v)).join(',')).join('|');
      if (X) trips(a, (q, v) => { const Y = q.blocks.CST.xg; ok(!!Y && norm(Y) === norm(X), v + ': ràng buộc ghi ra và đọc lại giống hệt'); });
      CAD.curDoc = a; a.blocks.CST.ents[0].p2.x = 12; const s2 = CAD.DXF.save(a, { version: 'R2018' }); ok(!/BLOCKUSERPARAMETER/.test(s2) && CAD.DXF.lastWarnings.some((w) => /CST/.test(w)), 'sửa hình định nghĩa: bỏ đồ thị cũ và báo cho người dùng'); { const q = new CAD.Doc(); CAD.DXF.load(q, s2); ok(q.blocks.CST.cons && q.blocks.CST.cons.length === 1 && q.blocks.CST.cons[0].k === 'hor', 'sửa hình định nghĩa: ràng buộc hình học vẫn được ghi lại'); }
    }
  }

  console.log('— Phông nét SHX, chữ nghiêng, mũi tên khối riêng của kiểu kích thước');
  {
    // phông unifont tự tạo: 'I' = nét đứng cao 8 (chiều cao phông 8) rồi dời 4; 'L' = đứng xuống + ngang; '中' không có → '?'
    const hd = Array.from('AutoCAD-86 unifont 1.0\r\n\x1a', (c) => c.charCodeAt(0));
    const u16 = (v) => [v & 255, v >> 8], u32 = (v) => [v & 255, (v >> 8) & 255, (v >> 16) & 255, v >>> 24];
    const info = [84, 0, 8, 2, 0, 0, 0, 0]; // tên "T", trên 8, dưới 2
    const sh = (code, body) => [...u16(code), ...u16(body.length + 2), 65, 0, ...body];
    const I = [2, 0x20, 1, 0x84, 2, 0x8c, 0x40, 0], L = [1, 0x84, 2, 0x8c, 1, 0x40, 2, 0x20, 0], Q = [1, 0x84, 0x40, 0x8c, 0x48, 2, 0x40, 0], SP = [2, 0x40, 0];
    const bytes = new Uint8Array([...hd, ...u32(5), ...u16(info.length), ...info, ...sh(73, I), ...sh(76, L), ...sh(63, Q), ...sh(32, SP)]);
    const F = CAD.SHX.parse(bytes); ok(F.kind === 'unifont' && F.above === 8 && F.defs.size === 4, 'SHX: đọc phông unifont');
    const gI = CAD.SHX.glyph(F, 73); ok(gI.polys.length === 1 && gI.polys[0].join() === '2,0,2,8' && gI.adv === 6, 'SHX: nét ký tự (nhấc bút, vectơ, dời)');
    CAD.SHX.register('thu.shx', bytes);
    const d = new CAD.Doc(); CAD.curDoc = d; d.syms = { ts: [{ n: 'Standard', f: 'arial.ttf', b: '', h: 0, wf: 1, ob: 0 }, { n: 'NET', f: 'THU', b: '', h: 0, wf: 1, ob: 30 }], cts: 'Standard', ds: [], cds: 'Standard', gr: [] };
    const t = { type: 'text', p: { x: 10, y: 0 }, h: 4, rot: 0, text: 'IL中', style: 'NET', layer: '0' };
    near(E.textLayout(t).w, (6 + 6 + 4) * 0.5, 'SHX: độ rộng chữ theo bước ký tự của phông ("?" thay ký tự thiếu)');
    const S = CAD.SHX.strokes(t, d); const tn = Math.tan(Math.PI / 6);
    ok(S && S.length === 4 && Math.abs(S[0][2] - (10 + 1 + 4 * tn)) < 1e-9 && Math.abs(S[0][3] - 4) < 1e-9, 'SHX: nét chữ theo toạ độ bản vẽ, nghiêng theo kiểu chữ (30°)');
    t.ob = 0; ok(Math.abs(CAD.SHX.strokes(t, d)[0][2] - 11) < 1e-9, 'SHX: góc nghiêng riêng của dòng chữ (TEXT mã 51) thay kiểu chữ');
    ok(!CAD.SHX.strokes(Object.assign({}, t, { style: undefined }), d), 'phông TrueType: không vẽ bằng nét');
    // góc nghiêng ghi / đọc lại (DXF 2018, R12, DWG)
    const d2 = new CAD.Doc(); CAD.curDoc = d2; d2.syms = { ts: [{ n: 'Standard', f: 'txt', b: '', h: 0, wf: 1, ob: 0 }, { n: 'NG', f: 'romans.shx', b: 'gbcbig.shx', h: 0, wf: 1, ob: 15 }], cts: 'Standard', ds: [], cds: 'Standard', gr: [] };
    d2.add({ type: 'text', p: { x: 0, y: 0 }, h: 2.5, rot: 0, text: 'Nghiêng', style: 'NG', ob: 15, layer: '0' }); d2.add({ type: 'text', p: { x: 0, y: 5 }, h: 2.5, rot: 0, text: 'Thẳng', style: 'NG', ob: 0, layer: '0' });
    d2.add({ type: 'text', p: { x: 0, y: 10 }, h: 2.5, rot: 0, text: 'Hai\ndòng', style: 'NG', layer: '0' });
    const back = (x) => { const r = new CAD.Doc(); CAD.DXF.load(r, x); return r; };
    for (const [nm, r] of [['R2018', back(CAD.DXF.save(d2, { version: 'R2018' }))], ['R12', back(CAD.DXF.save(d2, { version: 'R12' }))], ['DWG', back(CAD.DWG.write(d2, { version: 'AC1032' }))], ['DWG 2000', back(CAD.DWG.write(d2, { version: 'AC1015' }))]]) {
      const T = r.model.filter((e) => e.type === 'text'); CAD.curDoc = r;
      ok(T.length === (nm === 'R12' ? 4 : 3) && CAD.SHX.obliqueOf(T[0], r) === 15 && CAD.SHX.obliqueOf(T[1], r) === 0 && T.slice(2).every((x) => CAD.SHX.obliqueOf(x, r) === 15), `${nm}: góc nghiêng chữ (riêng TEXT, MTEXT theo kiểu)`);
      if (nm !== 'R12') ok(r.syms && r.syms.ts.some((x) => x.f === 'romans.shx' && x.b === 'gbcbig.shx'), `${nm}: giữ phông nét và bigfont của kiểu chữ`);
    }
    // mũi tên khối riêng (DIMBLK…): đọc tên khối, kiểu vẽ tương ứng, ghi lại
    const d3 = new CAD.Doc(); CAD.curDoc = d3; const L0 = { layer: '0' };
    d3.blocks._ARCHTICK = { name: '_ArchTick', base: { x: 0, y: 0 }, ents: [Object.assign({ type: 'line', p1: { x: -0.5, y: -0.5 }, p2: { x: 0.5, y: 0.5 } }, L0)] };
    d3.blocks.MUITEN = { name: 'MuiTen', base: { x: 0, y: 0 }, ents: [Object.assign({ type: 'circle', c: { x: 0, y: 0 }, r: 0.5 }, L0)] };
    d3.syms = { ts: [], cts: 'Standard', ds: [{ n: 'Standard', p: Object.assign({}, CAD.DEFAULT_DIMSTYLE), g: [] }, { n: 'KT', p: Object.assign({}, CAD.DEFAULT_DIMSTYLE, { dimblk: '_ArchTick' }), g: [], bk: { 342: '_ArchTick', 341: 'MuiTen' } }], cds: 'Standard', gr: [] };
    d3.add({ type: 'line', p1: { x: 0, y: 0 }, p2: { x: 10, y: 0 }, layer: '0' });
    for (const [nm, r] of [['R2018', back(CAD.DXF.save(d3, { version: 'R2018' }))], ['DWG', back(CAD.DWG.write(d3, { version: 'AC1032' }))], ['R12', back(CAD.DXF.save(d3, { version: 'R12' }))]]) {
      const k = r.syms && r.syms.ds.find((x) => x.n.toUpperCase() === 'KT');
      ok(k && k.bk && k.bk[342] === '_ArchTick' && (nm === 'R12' || k.bk[341] === 'MuiTen') && String(k.p.dimblk).toUpperCase() === '_ARCHTICK', `${nm}: giữ khối mũi tên riêng của kiểu kích thước (DIMBLK, DIMLDRBLK)`);
    }
    const Y = CAD.Syms; CAD.curDoc = d3; const li = Y.dimList(d3).list; li[1].p.dimblk = 'closed'; Y.setDims(d3, li, 'Standard');
    ok(!d3.syms.ds[1].bk[342] && d3.syms.ds[1].bk[341] === 'MuiTen', 'đổi kiểu mũi tên trong hộp thoại: bỏ khối mũi tên riêng (giữ mũi tên đường dẫn)');
    // bigfont mở rộng: nét con đặt vào ô (x, y, rộng, cao), co riêng từng chiều, bút về chỗ cũ (phông tự tạo)
    { const hb = Array.from('AutoCAD-86 bigfont 1.0\r\n\x1a', (c) => c.charCodeAt(0)); const D = [[0, [66, 0, 15, 0, 2, 14, 0]], [0x0101, [66, 0, 8, 14, 15, 0]], [0x8140, [66, 0, 7, 0, 1, 1, 2, 3, 7, 5, 2, 8, 18, 0, 0]]];
      let off = hb.length + 6 + 4 + D.length * 8; const ix = [], bd = []; for (const [c, b] of D) { ix.push(...u16(c), ...u16(b.length), ...u32(off)); bd.push(...b); off += b.length; }
      const B = CAD.SHX.parse(new Uint8Array([...hb, 8, 0, ...u16(D.length), ...u16(1), ...u16(0x81), ...u16(0x9f), ...ix, ...bd])); const g = CAD.SHX.glyph(B, 0x8140);
      ok(B.width === 14 && B.above === 15 && g && g.polys.length === 1 && g.polys[0].map((v) => +v.toFixed(9)).join() === '2,3,9,8' && g.adv === 18, 'SHX: bigfont mở rộng đặt nét con đúng ô, đúng bước chữ'); }
    // hình khối mũi tên: số đo theo AutoCAD 2027 (cỡ mũi tên 2.5)
    { const q = new CAD.Doc(); CAD.curDoc = q; const st = (o) => Object.assign({}, CAD.DEFAULT_DIMSTYLE, o); const P = (x, y) => ({ x, y }); const dim = (w) => ({ type: 'dim', dt: 'linear', p1: P(0, 0), p2: P(w, 0), p3: P(w / 2, 10), rot: 0, layer: '0' });
      const has = (g, a, b, c, e) => g.lines.some((l) => [[l[0], l[1]], [l[1], l[0]]].some(([u, v]) => Math.hypot(u.x - a, u.y - b) + Math.hypot(v.x - c, v.y - e) < 1e-6)); const geo = (w, o) => E.dimGeom(dim(w), st(o));
      let g = geo(50, { dimblk: '_Open90' }); ok(has(g, 2.5, 10, 47.5, 10) && has(g, 0, 10, 1.25, 11.25) && has(g, 50, 10, 48.75, 8.75) && !g.arrows.length, 'mũi tên _Open90: hai nét 45°, đường kích thước cắt ngắn cỡ mũi tên');
      g = geo(50, { dimblk: '_DotSmall' }); ok(has(g, 0, 10, 50, 10) && g.arrows.length === 2 && g.arrows.every((a) => a.dot && Math.abs(a.r - 0.78125) < 1e-9), 'mũi tên _DotSmall: chấm đặc, đường kích thước liền');
      g = geo(4, { dimblk: '_Dot', dimtofl: 0 }); ok(has(g, -2.5, 10, -5, 10) && has(g, 6.5, 10, 9, 10) && !has(g, 0, 10, 4, 10), 'chỗ hẹp: mũi tên khối lật ra ngoài');
      g = geo(4, { dimblk: '_ArchTick' }); ok(has(g, 0, 10, 4, 10) && g.arrows.length === 4, 'chỗ hẹp: gạch kiến trúc không lật');
      ok(E.Arrows.list.every(([n]) => { const x = geo(50, { dimblk: n }); return x.lines.concat(x.arcs.map((a) => [a.c])).flat().every((p) => isFinite(p.x) && isFinite(p.y)); }), 'mọi mũi tên chuẩn dựng được hình');
      q.blocks.RIENG = { name: 'Rieng', base: P(1, 0), ents: [{ type: 'line', p1: P(1, 0), p2: P(0, 1), layer: '0' }, { type: 'solid', pts: [P(1, 0), P(0, 0), P(0, -1), P(0, -1)], layer: '0' }] };
      g = geo(50, { dimblk: 'Rieng' }); ok(has(g, 50, 10, 47.5, 12.5) && has(g, 0, 10, 2.5, 7.5) && g.arrows.length === 2, 'mũi tên là khối riêng của bản vẽ (điểm gốc, xoay hai đầu)');
      const DL = Y.dimList(q).list; Y.setDims(q, [DL[0], { n: 'MO', p: st({ dimblk: '_Open30' }) }, { n: 'RI', p: st({ dimblk: 'Rieng' }) }], 'RI'); q.syms.ds.push({ n: 'HAI', p: st({ dimblk1: '_Dot', dimblk2: 'Rieng' }), g: [] }); E.Arrows.define(q, '_Dot');
      ok(q.blocks._OPEN30 && q.blocks._OPEN30.ents.length === 3 && CAD.Blocks.usedNames(q).has('RIENG'), 'chọn mũi tên chuẩn: thêm khối; khối đang làm mũi tên không bị PURGE');
      for (const n of ['MO', 'RI', 'HAI']) q.add(Object.assign(dim(50), { dst: n }));
      for (const v of ['AC1015', 'AC1024', 'AC1032']) { const fx = () => { CAD.DWG.FIX_NOW = Date.UTC(2026, 0, 2); let sd = 7; CAD.DWG.FIX_RAND = () => { sd = (sd * 1103515245 + 12345) % 2147483648; return sd / 2147483648; }; }; fx(); const a = jsDwg(q, v); fx(); const b = rsDwg(q, v); delete CAD.DWG.FIX_NOW; delete CAD.DWG.FIX_RAND; ok(a.length === b.length && a.every((x, i) => x === b[i]), `DWG Rust = JS từng byte: mũi tên khối ${v}`); }
      for (const [nm, r] of [['R2018', back(CAD.DXF.save(q, { version: 'R2018' }))], ['DWG', back(CAD.DWG.write(q, { version: 'AC1032' }))], ['DWG 2000', back(CAD.DWG.write(q, { version: 'AC1015' }))], ['R12', back(CAD.DXF.save(q, { version: 'R12' }))]]) {
        const S2 = (n) => r.syms.ds.find((x) => x.n.toUpperCase() === n).p, U = (x) => String(x).toUpperCase(); ok(U(S2('MO').dimblk) === '_OPEN30' && U(S2('RI').dimblk) === 'RIENG' && U(S2('HAI').dimblk1) === '_DOT' && U(S2('HAI').dimblk2) === 'RIENG' && U(r.dimStyle.dimblk) === 'RIENG', `${nm}: DIMBLK, DIMBLK1/2, mũi tên hiện hành đọc lại đúng`); }
      const x = E.explode(Object.assign(dim(50), { ds: st({ dimblk: '_Dot' }) }), q); ok(x.filter((e) => e.type === 'solid').length === 14 && !x.some((e) => e.type === 'circle'), 'EXPLODE: chấm đặc thành SOLID'); }
    CAD.curDoc = null;
  }

  console.log('— Kiểu chữ, kiểu kích thước theo bản vẽ, nhóm (GROUP)');
  {
    const Y = CAD.Syms; const d = new CAD.Doc(); CAD.curDoc = d;
    const l1 = d.add({ type: 'line', p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 } }), l2 = d.add({ type: 'line', p1: { x: 0, y: 10 }, p2: { x: 100, y: 10 } }), c1 = d.add({ type: 'circle', c: { x: 50, y: 50 }, r: 10 });
    const dimA = d.add({ type: 'dim', dt: 'linear', p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 }, p3: { x: 50, y: -20 }, rot: 0, txt: '' }); // kích thước cũ (chưa có kiểu)
    ok(!d.syms && E.dimSt(d, dimA) === d.dimStyle, 'bản vẽ mới: chưa có doc.syms, kích thước dùng kiểu hiện hành');
    run(d, '-STYLE', ['RS', 'romans.shx', 2.5, 0.7, 0, 'No', 'No', 'No']); run(d, '-STYLE', ['VN', 'arial.ttf', 0, 0.8, 15, 'No', 'No']);
    ok(d.syms && d.syms.ts.map((t) => t.n).join() === 'Standard,RS,VN' && d.syms.cts === 'VN' && Y.curText(d).ob === 15, '-STYLE: tạo kiểu chữ, kiểu vừa tạo hiện hành');
    run(d, 'TEXT', [{ x: 0, y: 20 }, 5, 0, 'Xin chao', '']);
    run(d, 'TEXT', ['Style', 'rs', { x: 0, y: 30 }, 0, 'Romans', '']);
    const tx = d.model.filter((e) => e.type === 'text');
    ok(tx[0].style === 'VN' && tx[0].wf === 0.8 && tx[1].style === 'RS' && tx[1].h === 2.5 && d.syms.cts === 'RS', 'TEXT: dùng kiểu hiện hành (hệ số rộng, chiều cao cố định), tuỳ chọn Style đổi kiểu');
    d.dimStyle.dimscale = 100; d.dimStyle.dimtxt = 3.5; d.dimStyle.dimdec = 1;
    run(d, '-DIMSTYLE', ['Save', 'KT100']);
    ok(d.syms.ds.map((x) => x.n).join() === 'Standard,KT100' && d.syms.cds === 'KT100' && dimA.dst === 'Standard' && Y.dimList(d).list[0].p.dimscale === 1, '-DIMSTYLE Save: kiểu mới hiện hành, Standard giữ biến cũ, kích thước cũ gắn Standard');
    const dimB = d.add({ type: 'dim', dt: 'linear', p1: { x: 0, y: 10 }, p2: { x: 100, y: 10 }, p3: { x: 50, y: 30 }, rot: 0, txt: '' });
    ok(dimB.dst === 'KT100' && E.dimSt(d, dimB).dimscale === 100 && E.dimSt(d, dimA).dimscale === 1, 'kích thước mới mang kiểu hiện hành; mỗi kích thước vẽ theo kiểu của nó');
    ok(Math.abs(E.dimGeom(dimB, E.dimSt(d, dimB)).texts[0].h - 350) < 1e-9 && Math.abs(E.dimGeom(dimA, E.dimSt(d, dimA)).texts[0].h - 2.5) < 1e-9, 'cỡ chữ kích thước theo kiểu có tên (3.5×100 và 2.5)');
    run(d, 'GROUP', ['G1'], [l1.id, l2.id]); run(d, 'GROUP', [''], [c1.id]);
    ok(Y.groups(d).length === 2 && Y.groupOf(d, 'G1').ids.length === 2 && Y.groups(d)[1].un, 'GROUP: nhóm có tên và nhóm không tên');
    ok(Y.expand(d, [l1.id]).sort().join() === [l1.id, l2.id].sort().join(), 'chọn một đối tượng → cả nhóm (PICKSTYLE)');
    Y.groupOf(d, 'G1').d = 'Mo ta';
    const sum = (x) => JSON.stringify({ ts: x.syms.ts.map((t) => [t.n.toUpperCase(), t.f, t.h, t.wf, Math.round(t.ob * 1e6) / 1e6]), cts: x.syms.cts.toUpperCase(), ds: x.syms.ds.map((q) => [q.n.toUpperCase(), q.p.dimscale, q.p.dimtxt, q.p.dimdec]), cds: x.syms.cds.toUpperCase(),
      gr: x.syms.gr.map((g) => [g.un ? '*' : g.n, g.un ? '' : g.d, g.ids.length]), dims: x.model.filter((e) => e.type === 'dim').map((e) => String(e.dst).toUpperCase()), tx: x.model.filter((e) => e.type === 'text').map((e) => String(e.style).toUpperCase()) });
    const a = sum(d);
    const dx = CAD.DXF.save(d, { version: 'R2018' }); const d2 = new CAD.Doc(); CAD.DXF.load(d2, dx);
    ok(d2.syms && sum(d2) === a, 'DXF 2018: giữ kiểu chữ, kiểu kích thước, kiểu hiện hành, nhóm (+ mô tả)');
    ok(/\n\s*0\r?\nGROUP\r?\n/.test(dx) && /ACAD_REACTORS/.test(dx), 'DXF 2018: đối tượng GROUP, thực thể có reactor trỏ về nhóm');
    for (const v of ['AC1015', 'AC1024', 'AC1032']) { const d3 = new CAD.Doc(); CAD.DXF.load(d3, CAD.DWG.write(d, { version: v })); ok(d3.syms && sum(d3) === a, `DWG ${v}: giữ kiểu chữ, kiểu kích thước, nhóm`); }
    const d12 = new CAD.Doc(); CAD.DXF.load(d12, CAD.DXF.save(d, { version: 'R12' }));
    ok(d12.syms && d12.syms.cts.toUpperCase() === 'RS' && d12.syms.cds === 'KT100' && d12.syms.ds.length === 2 && d12.model.filter((e) => e.type === 'dim').map((e) => String(e.dst).toUpperCase()).join() === 'STANDARD,KT100' && !d12.syms.gr.length, 'DXF R12: kiểu chữ, kiểu kích thước (R12 không có nhóm)');
    run(d, '-DIMSTYLE', ['Restore', 'standard']); ok(d.syms.cds === 'Standard' && d.dimStyle.dimscale === 1 && Y.dimList(d).list[1].p.dimscale === 100, '-DIMSTYLE Restore: đổi kiểu hiện hành, biến kiểu cũ được giữ');
    d.undo(); ok(d.syms.cds === 'KT100' && d.dimStyle.dimscale === 100, 'hoàn tác đổi kiểu kích thước');
    run(d, 'UNGROUP', [], [l2.id]); ok(Y.groups(d).length === 1 && !Y.groupOf(d, 'G1'), 'UNGROUP: rã nhóm chứa đối tượng đã chọn');
    d.undo(); ok(Y.groupOf(d, 'G1'), 'hoàn tác UNGROUP');
    d.remove([c1.id]); Y.prune(d); ok(Y.groups(d).length === 1, 'xoá đối tượng: nhóm rỗng bị bỏ');
    const d4 = new CAD.Doc(); CAD.DXF.load(d4, CAD.DXF.save(new CAD.Doc(), { version: 'R2018' })); ok(!d4.syms, 'bản vẽ không có kiểu riêng/nhóm: không tạo doc.syms');
  }

  console.log('— Bản vẽ tham chiếu ngoài (xref)');
  {
    const X = CAD.Xref, ln = (x1, y1, x2, y2, o) => Object.assign({ type: 'line', p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 }, layer: '0' }, o);
    // bản vẽ lồng ← mặt bằng ← bản vẽ chủ
    const sub = new CAD.Doc(); CAD.curDoc = sub; sub.ensureLayer('S1'); sub.add(ln(0, 0, 7, 7, { layer: 'S1' }));
    const plan = new CAD.Doc(); CAD.curDoc = plan; plan.ensureLayer('TUONG'); plan.layer('TUONG').color = 3;
    plan.blocks.CUA = { name: 'CUA', base: { x: 0, y: 0 }, ents: [ln(0, 0, 5, 0, { layer: 'TUONG' })] };
    plan.blocks.SUB = { name: 'SUB', base: { x: 0, y: 0 }, ents: [], xref: { path: 'sub.dwg', ov: false } };
    plan.blocks.OV = { name: 'OV', base: { x: 0, y: 0 }, ents: [], xref: { path: 'ov.dwg', ov: true } };
    run(plan, '-STYLE', ['RS', 'romans.shx', 0, 0.7, 0, 'No', 'No', 'No']);
    plan.add(ln(0, 0, 100, 0, { layer: 'TUONG' })); plan.add({ type: 'text', p: { x: 1, y: 1 }, h: 5, rot: 0, text: 'PHONG', style: 'RS', layer: '0' });
    plan.add({ type: 'insert', name: 'CUA', p: { x: 10, y: 0 }, sx: 1, sy: 1, rot: 0, layer: '0' }); plan.add({ type: 'insert', name: 'SUB', p: { x: 0, y: 50 }, sx: 1, sy: 1, rot: 0, layer: '0' });
    plan.add({ type: 'insert', name: 'OV', p: { x: 0, y: 0 }, sx: 1, sy: 1, rot: 0, layer: '0' });
    plan.dimStyle.dimscale = 10; plan.add({ type: 'dim', dt: 'linear', p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 }, p3: { x: 50, y: -20 }, rot: 0, txt: '' });
    const host = new CAD.Doc(); CAD.curDoc = host;
    for (const [n, p, ov] of [['Xref-Plan', 'E:\\Du an\\Xref-Plan.dwg', false], ['Khung', '.\\Khung.dwg', true]]) host.blocks[n.toUpperCase()] = { name: n, base: { x: 0, y: 0 }, ents: [], xref: { path: p, ov } };
    host.layers.push(Object.assign({}, host.layers[0], { name: 'Xref-Plan|TUONG', color: 1, lt: 'XREF-PLAN|TIM' })); CAD.LINETYPES['XREF-PLAN|TIM'] = { desc: 'tim', pat: [10, -2] };
    host.add(ln(0, 0, 1, 1)); for (const n of ['Xref-Plan', 'Khung']) host.add({ type: 'insert', name: n, p: { x: 0, y: 0 }, sx: 1, sy: 1, rot: 0, layer: '0' });
    const files = {}; for (const [n, d] of [['sub.dwg', sub], ['Xref-Plan.dwg', plan]]) files[n] = CAD.DWG.write(d, { version: 'AC1024' });
    const asked = []; const read = async (p, base) => { const n = X.fileOf(p); asked.push(n + '<' + X.fileOf(base)); return files[n] ? { path: 'D:\\x\\' + n, data: files[n] } : null; };
    const sig = (d) => ['XREF-PLAN', 'KHUNG'].map((k) => { const b = d.blocks[k]; return b && b.xref ? `${b.name}:${b.xref.path}:${b.xref.ov}:${b.ents.length}` : '-'; }).join();
    const want = 'Xref-Plan:E:\\Du an\\Xref-Plan.dwg:false:0,Khung:.\\Khung.dwg:true:0';
    const formats = [['DXF 2018', (d) => CAD.DXF.save(d, { version: 'R2018' })], ['DXF R12', (d) => CAD.DXF.save(d, { version: 'R12' })], ...['AC1015', 'AC1018', 'AC1024', 'AC1032'].map((v) => ['DWG ' + v, (d) => CAD.DWG.write(d, { version: v })])];
    const reopen = (data) => { const d = new CAD.Doc(); CAD.DXF.load(d, data); return d; };
    for (const [n, f] of formats) { const d = reopen(f(host)); ok(sig(d).toUpperCase() === want.toUpperCase(), `${n}: giữ liên kết tham chiếu (gắn/chồng, đường dẫn): ${sig(d)}`); }
    const flags = (txt, t) => { const L = txt.split(/\r?\n/), o = {}; for (let i = 0; i + 1 < L.length; i += 2) if (+L[i] === 0 && L[i + 1].trim() === t) { let n, f; for (let j = i + 2; j + 1 < L.length && +L[j] !== 0; j += 2) { if (+L[j] === 2) n = L[j + 1]; else if (+L[j] === 70) f = +L[j + 1]; } o[n] = f; } return o; };
    for (const v of ['R2018', 'R12']) { const t = CAD.DXF.save(host, { version: v }); ok(flags(t, 'LAYER')['Xref-Plan|TUONG'] === 16 && flags(t, 'LTYPE')['XREF-PLAN|TIM'] === 16 && flags(t, 'LAYER')['0'] === 0, `DXF ${v}: layer, kiểu đường của tham chiếu có cờ 16`); }
    pendingAsync.push(async () => {
      CAD.curDoc = host; host.dirty = false; host.clearUndo(); host.primeUndo();
      const rows = await X.resolve(host, read, 'D:\\x\\host.dwg'); const b = host.blocks['XREF-PLAN'];
      ok(rows.map((r) => r.name + ':' + r.st).join() === 'Xref-Plan|SUB:ok,Xref-Plan:ok,Khung:miss', 'nạp tham chiếu, kể cả lồng nhau; tệp thiếu được báo: ' + rows.map((r) => r.name + ':' + r.st).join());
      ok(!asked.some((x) => x.startsWith('ov.dwg')), 'tham chiếu chồng bên trong tệp khác: không nạp');
      ok(asked.includes('sub.dwg<Xref-Plan.dwg'), 'tham chiếu lồng: tìm theo thư mục của tệp chứa nó');
      ok(b.ents.length === 6 && b.ents[0].layer === 'Xref-Plan|TUONG' && host.layer('Xref-Plan|TUONG').color === 1, 'nội dung vào khối, layer mang tên tham chiếu, giữ thiết lập của bản vẽ chủ');
      const tx = b.ents.find((e) => e.type === 'text'); ok(tx.style === 'Xref-Plan|RS' && host.syms.ts.some((t) => t.n === tx.style && /romans/.test(t.f)), 'kiểu chữ của tham chiếu');
      const dm = b.ents.find((e) => e.type === 'dim'); ok(E.dimSt(host, dm).dimscale === 10 && host.dimStyle.dimscale === 1, 'kiểu kích thước của tham chiếu');
      ok(host.blocks['XREF-PLAN|CUA'] && host.blocks['XREF-PLAN|SUB'].ents.length === 1, 'khối trong tham chiếu, tham chiếu lồng');
      near(E.bbox(host.model[1], host).maxx, 100, 'khung bao tham chiếu theo nội dung đã nạp', 15);
      ok(E.explode(host.model[1], host) === null, 'EXPLODE không phá vỡ tham chiếu');
      ok(!host.dirty && !host.undoStack.length, 'nạp tham chiếu không phải là thay đổi của bản vẽ');
      run(host, 'M', [{ x: 0, y: 0 }, { x: 5, y: 5 }], [host.model[0].id]); host.undo(); ok(host.blocks['XREF-PLAN'].ents.length === 6 && Math.abs(host.model[0].p1.x) < 1e-9, 'hoàn tác: nội dung tham chiếu còn nguyên');
      for (const [n, f] of formats) { const data = f(host); const d = reopen(data); ok(sig(d).toUpperCase() === want.toUpperCase() && !Object.keys(d.blocks).some((k) => k.includes('|')) && d.model.length === 3, `${n}: lưu sau khi nạp chỉ ghi liên kết`); if (data instanceof Uint8Array || n[0] === 'D' && n[1] === 'W') ok(CAD.DWG.verify(host, data).length === 0, n + ': kiểm tra sau khi ghi'); }
      ok(host.blocks['XREF-PLAN'].ents.length === 6, 'lưu không làm mất nội dung đang hiện');
      await X.resolve(host, read, 'D:\\x\\host.dwg'); ok(host.blocks['XREF-PLAN'].ents.length === 6 && host.syms.ts.filter((t) => t.n === 'Xref-Plan|RS').length === 1, 'nạp lại: không nhân đôi');
      await X.resolve(host, async () => null, ''); ok(host.blocks['XREF-PLAN'].ents.length === 6 && host.blocks['XREF-PLAN'].xref.st === 'ok', 'nạp lại không thấy tệp: giữ nội dung đang có');
      // tham chiếu vòng
      const cyc = new CAD.Doc(); cyc.blocks.A = { name: 'A', base: { x: 0, y: 0 }, ents: [], xref: { path: 'a.dwg', ov: false } }; cyc.add({ type: 'insert', name: 'A', p: { x: 0, y: 0 }, sx: 1, sy: 1, rot: 0, layer: '0' });
      const cd = CAD.DWG.write(cyc, { version: 'AC1024' }); const r2 = await X.resolve(cyc, async () => ({ path: 'D:\\a.dwg', data: cd }), 'D:\\a.dwg'); ok(r2.length === 1 && r2[0].st === 'cyc', 'tham chiếu vòng: dừng');
      // tên "A|B" không còn tham chiếu: đổi thành A$0$B
      const o = new CAD.Doc(); o.ensureLayer('Q|L1'); o.add(ln(0, 0, 1, 1, { layer: 'Q|L1' })); ok(reopen(CAD.DWG.write(o, { version: 'AC1024' })).model[0].layer === 'Q$0$L1', 'layer của tham chiếu đã mất: ghi tên hợp lệ');
      const { xrefFind } = require('../electron/xreffind'); const td = fs.mkdtempSync(path.join(require('os').tmpdir(), 'cadiqq-xr-'));
      try {
        fs.mkdirSync(path.join(td, 'con')); fs.writeFileSync(path.join(td, 'A.dwg'), 'x'); fs.writeFileSync(path.join(td, 'con', 'B.dwg'), 'x'); fs.writeFileSync(path.join(td, 'bi-mat.txt'), 'x'); const hs = path.join(td, 'chu.dwg');
        ok((xrefFind('Q:\\khong co\\A.dwg', hs) || {}).path === path.join(td, 'A.dwg'), 'tìm tệp: đường dẫn hỏng → cùng thư mục bản vẽ');
        ok((xrefFind('.\\con\\B.dwg', hs) || {}).path === path.join(td, 'con', 'B.dwg') && !xrefFind('B.dwg', hs), 'tìm tệp: đường dẫn tương đối');
        ok(xrefFind('bi-mat.txt', hs) === null, 'chỉ đọc .dwg/.dxf'); ok((xrefFind('\\\\may-la\\chung\\Z.dwg', hs) || {}).net === true || process.platform !== 'win32', 'không tự kết nối máy chủ lạ');
      } finally { fs.rmSync(td, { recursive: true, force: true }); }
      if (process.env.XROUT) { for (const [n, d] of Object.entries(files)) fs.writeFileSync(path.join(process.env.XROUT, n), d); for (const v of ['AC1015', 'AC1018', 'AC1024', 'AC1027', 'AC1032']) fs.writeFileSync(path.join(process.env.XROUT, `host-${v}.dwg`), CAD.DWG.write(host, { version: v })); fs.writeFileSync(path.join(process.env.XROUT, 'host-r18.dxf'), CAD.DXF.save(host, { version: 'R2018' })); fs.writeFileSync(path.join(process.env.XROUT, 'host-r12.dxf'), CAD.DXF.save(host, { version: 'R12' })); }
      CAD.curDoc = null;
    });
  }

  console.log('— Cắt vùng hiện (XCLIP), gắn, gỡ, nhập hẳn tham chiếu');
  {
    const X = CAD.Xref, XC = CAD.XClip, ln = (x1, y1, x2, y2, o) => Object.assign({ type: 'line', p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 }, layer: '0' }, o); const J = JSON.stringify;
    const sq = (a, b, c, d) => [{ x: a, y: b }, { x: c, y: b }, { x: c, y: d }, { x: a, y: d }];
    const R = { P: sq(0, 0, 10, 10), inv: false }, I = { P: R.P, inv: true }; const cut = (e, r) => XC.clipEnt(e, r, null, E.bbox(e, new CAD.Doc())); const len = (L) => L.reduce((s, e) => s + E.length(e), 0);
    const L1 = ln(-5, 5, 15, 5); ok(cut(L1, R).length === 1 && Math.abs(len(cut(L1, R)) - 10) < 1e-9, 'đoạn cắt đúng ở hai cạnh'); ok(cut(L1, I).length === 2 && Math.abs(len(cut(L1, I)) - 10) < 1e-9, 'cắt đảo: còn hai đầu');
    ok(cut(ln(20, 0, 30, 0), R).length === 0 && cut(ln(1, 1, 2, 2), R).length === 1 && cut(ln(1, 1, 2, 2), I).length === 0, 'nằm ngoài: bỏ; nằm trong: giữ');
    ok(Math.abs(len(cut(ln(-5, 0, 15, 0), R)) - 10) < 1e-9, 'đoạn nằm trùng cạnh vùng cắt vẫn hiện');
    const C = { type: 'circle', c: { x: 0, y: 0 }, r: 5, layer: '0' }; const ca = cut(C, R); ok(ca.length === 1 && ca[0].type === 'arc' && Math.abs(len(ca) - Math.PI * 2.5) < 1e-9, 'đường tròn → cung phần tư'); ok(cut(C, I).length === 1 && Math.abs(len(cut(C, I)) - Math.PI * 7.5) < 1e-9, 'cắt đảo đường tròn: một cung ba phần tư, không đứt ở góc 0');
    const PL = { type: 'pline', closed: true, layer: '0', pts: [{ x: 5, y: 5, b: 1 }, { x: 15, y: 5, b: 0 }, { x: 5, y: -5, b: 0 }] }; const whole = E.length(PL); ok(Math.abs(len(cut(PL, R)) + len(cut(PL, I)) - whole) < 1e-9, 'đa tuyến có cung: phần trong + phần ngoài = cả đường');
    { const U1 = { P: [{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 30 }, { x: 20, y: 30 }, { x: 20, y: 10 }, { x: 10, y: 10 }, { x: 10, y: 30 }, { x: 0, y: 30 }], inv: false }; const q = cut(ln(-5, 20, 35, 20), U1); ok(q.length === 2 && Math.abs(len(q) - 20) < 1e-9, 'vùng cắt lõm (chữ U): hai đoạn');
      const area = (T, st) => { let s = 0; for (let i = 0; i + 3 * st <= T.length; i += 3 * st) s += Math.abs((T[i + st] - T[i]) * (T[i + 2 * st + 1] - T[i + 1]) - (T[i + st + 1] - T[i + 1]) * (T[i + 2 * st] - T[i])) / 2; return s; };
      const T = [-5, -5, 0, 35, -5, 1, 35, 35, 2, -5, -5, 0, 35, 35, 2, -5, 35, 1]; near(area(XC.clipTris([U1], T, 3), 3), 700, 'tam giác GPU cắt theo vùng lõm: diện tích', 1e-6); near(area(XC.clipTris([{ P: U1.P, inv: true }], T, 3), 3), 900, 'tam giác GPU, cắt đảo', 1e-6); }
    // lệnh XCLIP trên khối có gốc lệch, xoay, tỉ lệ
    const d = new CAD.Doc(); CAD.curDoc = d;
    d.blocks.K = { name: 'K', base: { x: 10, y: 5 }, ents: [ln(0, 0, 100, 0), ln(0, 50, 100, 50), { type: 'text', p: { x: 40, y: 20 }, h: 5, rot: 0, text: 'ABCDEFGH', layer: '0' }] };
    const ins = d.add({ type: 'insert', name: 'K', p: { x: 0, y: 0 }, sx: 2, sy: 2, rot: Math.PI / 2 }); d.clearUndo(); d.primeUndo();
    run(d, 'XCLIP', ['New', 'Rectangular', { x: -40, y: 0 }, { x: 50, y: 80 }], [ins.id]); let e = d.get(ins.id);
    ok(e.clip && e.clip.pts.length === 4 && !e.clip.inv, 'XCLIP hình chữ nhật'); { const z = CAD.Blocks.expand(e, d), t = z.find((x) => x.type === 'text'); ok(z.filter((x) => x.type === 'line').length === 1 && t && t.clipP && z.some((x) => x.clipFr), 'đường ngoài vùng bị bỏ, chữ vắt qua mang vùng cắt, có khung');
      ok(E.hitDist(e, { x: 10, y: 150 }, d) > 50 && E.hitDist(e, { x: 10, y: 40 }, d) < 1e-6, 'chỉ chọn được phần còn hiện'); const s = E.snapPts(e, d); ok(!s.end.some((p) => p.y > 80.001), 'bắt điểm chỉ ở phần còn hiện'); }
    const P0 = XC.region(e.clip, CAD.Blocks.insMatrix(e, d.blocks.K)).P; run(d, 'M', [{ x: 0, y: 0 }, { x: 7, y: 9 }], [ins.id]); e = d.get(ins.id); { const P1 = XC.region(e.clip, CAD.Blocks.insMatrix(e, d.blocks.K)).P; ok(P1.every((p, i) => G.dist(p, { x: P0[i].x + 7, y: P0[i].y + 9 }) < 1e-9), 'dời khối: vùng cắt đi theo'); }
    run(d, 'MI', [{ x: 0, y: 0 }, { x: 0, y: 1 }, 'Yes'], [ins.id]); ok(d.model.length === 1 && d.model[0].clip, 'lật khối: giữ vùng cắt'); d.undo(); d.undo(); d.undo(); ok(!d.get(ins.id).clip, 'hoàn tác XCLIP'); d.redo(); ok(!!d.get(ins.id).clip, 'làm lại XCLIP');
    run(d, 'XCLIP', ['OFF'], [ins.id]); ok(d.get(ins.id).clip.off && CAD.Blocks.expand(d.get(ins.id), d).length === 3, 'XCLIP OFF: hiện đủ, còn nhớ đường cắt'); run(d, 'XCLIP', ['ON'], [ins.id]); ok(!d.get(ins.id).clip.off, 'XCLIP ON');
    run(d, 'XCLIP', ['Polyline'], [ins.id]); ok(d.model.length === 2 && d.model[1].type === 'pline' && d.model[1].closed && Math.abs(E.bbox(d.model[1], d).maxx - 50) < 1e-9, 'XCLIP Polyline: vẽ lại đường cắt'); d.remove([d.model[1].id]);
    run(d, 'XCLIPFRAME', [0]); ok(!CAD.Blocks.expand(d.get(ins.id), d).some((x) => x.clipFr), 'XCLIPFRAME 0: không hiện khung');
    ok(/tự cắt/.test(run(d, 'XCLIP', ['New', 'Polygonal', { x: 0, y: 0 }, { x: 10, y: 10 }, { x: 10, y: 0 }, { x: 0, y: 10 }, null], [ins.id]).join()), 'đường cắt tự cắt nhau: báo lỗi');
    const ex = E.explode(d.get(ins.id), d); ok(ex.length === 3 && !ex.some((x) => x.clipP), 'phá vỡ khối đang cắt: trả về đủ hình');
    // ghi / đọc mọi định dạng
    const inv = d.add({ type: 'insert', name: 'K', p: { x: 300, y: 0 }, sx: 1, sy: -1, rot: 0.3, clip: { pts: [{ x: 5, y: -3 }, { x: 60, y: 4 }, { x: 30, y: 40 }], inv: true, off: true } }); void inv;
    for (const [n, f] of [['DXF 2018', (x) => CAD.DXF.save(x, { version: 'R2018' })], ['DXF R12', (x) => CAD.DXF.save(x, { version: 'R12' })], ...['AC1015', 'AC1018', 'AC1024', 'AC1027', 'AC1032'].map((v) => ['DWG ' + v, (x) => CAD.DWG.write(x, { version: v })])]) {
      const b = new CAD.Doc(); CAD.DXF.load(b, f(d)); const A = d.model.map((x) => x.clip), B = b.model.map((x) => x.clip);
      ok(B.length === 2 && A.every((a, i) => B[i] && !!a.inv === !!B[i].inv && !!a.off === !!B[i].off && a.pts.length === B[i].pts.length && a.pts.every((p, k) => G.dist(p, B[i].pts[k]) < 1e-6)), `${n}: giữ vùng cắt, đảo, tắt: ${J(B).slice(0, 160)}`);
      if (/2018|AC10(18|2|3)/.test(n)) ok(b.xclipFrame === 0, `${n}: giữ XCLIPFRAME`);
    }
    // gắn → gỡ → nhập hẳn
    ok(X.relPath('D:\\A\\B\\c.dwg', 'd:\\a\\X\\y.dwg') === '..\\X\\y.dwg' && X.relPath('D:\\A\\c.dwg', 'D:\\A\\y.dwg') === '.\\y.dwg' && X.relPath('D:\\A\\c.dwg', 'E:\\y.dwg') === null && X.relPath('\\\\m1\\s\\a.dwg', '\\\\m2\\s\\b.dwg') === null && X.relPath('/u/a/c.dwg', '/u/b.dwg') === '../b.dwg', 'đường dẫn tương đối');
    const mkX = () => { const x = new CAD.Doc(); x.ensureLayer('TUONG'); x.ensureLayer('TRUC'); x.blocks.CUA = { name: 'CUA', base: { x: 0, y: 0 }, ents: [ln(0, 0, 5, 0, { layer: 'TUONG' })] }; x.blocks.MB = { name: 'MB', base: { x: 0, y: 0 }, ents: [ln(0, 0, 1, 0)] }; x.blocks.OV = { name: 'OV', base: { x: 0, y: 0 }, ents: [], xref: { path: 'ov.dwg', ov: true } };
      run(x, '-STYLE', ['RS', 'romans.shx', 0, 0.7, 0, 'No', 'No', 'No']); x.add(ln(0, 0, 100, 0, { layer: 'TUONG' })); x.add({ type: 'text', p: { x: 1, y: 1 }, h: 5, rot: 0, text: 'A', style: 'RS', layer: 'TRUC' }); for (const n of ['CUA', 'MB', 'OV']) x.add({ type: 'insert', name: n, p: { x: 0, y: 0 }, sx: 1, sy: 1, rot: 0, layer: '0' }); x.add({ type: 'dim', dt: 'linear', p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 }, p3: { x: 50, y: -20 }, rot: 0, txt: '', layer: '0' }); return x; };
    const attach = (doc) => { const sel = new Set(); const cad = { doc, print: () => {}, prec: 4, selection: sel, commit: (l, fn) => { doc.checkpoint(l); const r = fn(); doc.emit('change'); return r; }, xattach: { name: 'MB', path: '.\\MB.dwg', at: 'D:\\A\\MB.dwg', ov: false, xd: mkX() } }; const g = CAD.Commands.COMMANDS.XATTACH.fn(cad); g.next(); g.next({ x: 20, y: 0 }); };
    const host = () => { const h = new CAD.Doc(); CAD.curDoc = h; h.ensureLayer('TUONG'); h.layer('TUONG').color = 5; h.blocks.CUA = { name: 'CUA', base: { x: 0, y: 0 }, ents: [ln(0, 0, 9, 9), ln(0, 0, 9, 0)] }; h.add(ln(0, 0, 1, 1)); h.clearUndo(); h.primeUndo(); return h; };
    const clean = (h) => !/MB\|/i.test(h.state());
    const h1 = host(), s0 = h1.state().replace(/"nextId":\d+/, ''); attach(h1); ok(h1.model.length === 2 && h1.blocks.MB.xref.path === '.\\MB.dwg' && h1.blocks.MB.ents.length === 6 && h1.layer('MB|TUONG') && E.bbox(h1.model[1], h1).maxx > 119, 'XATTACH: khối, nội dung, layer, chỗ chèn');
    const s1 = h1.state(); h1.undo(); ok(h1.model.length === 1 && clean(h1), 'hoàn tác gắn'); h1.redo(); ok(h1.state() === s1, 'làm lại gắn');
    run(h1, 'XDETACH', ['mb']); ok(h1.model.length === 1 && !h1.blocks.MB && clean(h1), 'XDETACH: không còn dấu vết'); h1.undo(); ok(h1.state() === s1, 'hoàn tác gỡ: trở lại nguyên vẹn'); void s0;
    run(h1, 'XBIND', ['MB', 'Bind']); { const b = h1.blocks.MB; ok(clean(h1) && !b.xref && b.ents[0].layer === 'MB$0$TUONG' && h1.layer('MB$0$TUONG') && h1.blocks['MB$0$CUA'].ents.length === 1 && b.ents.some((x) => x.style === 'MB$0$RS') && h1.syms.ts.some((t) => t.n === 'MB$0$RS' && !t.xm), 'Bind: tên thành MB$0$…'); ok(!b.ents.some((x) => /OV/.test(x.name || '')), 'Bind: tham chiếu chồng bên trong bị bỏ');
      const dm = b.ents.find((x) => x.type === 'dim'); ok(E.dimSt(h1, dm) && /^MB\$0\$/.test(dm.dst) && h1.syms.ds.some((t) => t.n === dm.dst && !t.xm), 'Bind: kiểu kích thước');
      const r = new CAD.Doc(); CAD.DXF.load(r, CAD.DWG.write(h1, { version: 'AC1032' })); ok(r.blocks.MB.ents.length === 5 && !r.blocks.MB.xref && r.layer('MB$0$TUONG'), 'Bind rồi lưu DWG: nội dung nằm trong tệp'); }
    h1.undo(); ok(h1.state() === s1, 'hoàn tác Bind');
    run(h1, 'XBIND', ['MB', 'Insert']); { const b = h1.blocks.MB; ok(clean(h1) && b.ents[0].layer === 'TUONG' && h1.layer('TUONG').color === 5 && h1.blocks.CUA.ents.length === 2 && h1.layer('TRUC'), 'Insert: bỏ tiền tố, tên trùng theo bản vẽ chủ'); ok(b.ents.filter((x) => x.type === 'insert').map((x) => x.name).join() === 'CUA,MB$0$MB' && !CAD.Blocks.contains(h1, b.ents, 'MB'), 'Insert: khối trùng tên tham chiếu không tạo vòng lặp'); }
    { const h = host(); attach(h); h.ensureLayer('MB$0$TUONG'); run(h, 'XBIND', ['*', 'Bind']); ok(h.layer('MB$1$TUONG') && h.blocks.MB.ents[0].layer === 'MB$1$TUONG', 'Bind: số tăng khi tên đã có'); }
    { const h = host(); attach(h); X.rebase(h, 'D:\\B\\h.dwg'); ok(h.blocks.MB.xref.path === '..\\A\\MB.dwg', 'lưu sang thư mục khác: tính lại đường dẫn tương đối'); }
    CAD.curDoc = null;
  }

  console.log('— Bề rộng đa tuyến, chữ kích thước đặt ra ngoài');
  {
    const PW = E.PW, pl = (L, c) => ({ type: 'pline', layer: '0', closed: !!c, pts: L.map(([x, y, s, w, b]) => PW.set({ x, y, b: b || 0 }, s, w)) });
    const area = (P) => { let a = 0; P.forEach((p, i) => { const q = P[(i + 1) % P.length]; a += p.x * q.y - q.x * p.y; }); return a / 2; }, sum = (e, d) => PW.polys(e, d).reduce((a, P) => a + area(P), 0); const nr = (a, b, t) => Math.abs(a - b) < (t || 1e-6);
    // hình vuông kín bề rộng 6: góc vát mép, đúng vành 46² − 34²
    const sq = pl([[0, 0, 6, 6], [40, 0, 6, 6], [40, 40, 6, 6], [0, 40, 6, 6]], 1); ok(nr(sum(sq), 46 * 46 - 34 * 34) && PW.global(sq) === 6, 'đa tuyến kín có bề rộng: góc vát mép');
    ok(nr(sum(pl([[0, 0, 6, 0], [40, 0]])), 120) && nr(sum(pl([[0, 0, 4, 4], [40, 0]])), 160), 'thuôn về 0: tam giác');
    { const ac = pl([[0, 0, 2, 2, 1], [20, 0]]); ok(nr(sum(ac), Math.PI / 2 * (121 - 81), 0.02), 'cạnh cung: vành khuyên'); const b = E.bbox(ac); ok(nr(b.miny, -11, 0.01) && nr(b.minx, -1, 0.01), 'khung bao gồm cả bề rộng'); }
    { const f = (deg) => { const t = deg * Math.PI / 180; return PW.polys(pl([[0, 0, 6, 6], [40, 0, 6, 6], [40 - 40 * Math.cos(t), 40 * Math.sin(t)]]))[0].some((p) => Math.abs(p.y) < 3 + 1e-9 && p.x > 40.5); }; ok(f(30) && f(90) && !f(28) && !f(20), 'góc nhọn ≤ 28° không vát (như AutoCAD)'); }
    ok(PW.polys(pl([[0, 0, 4, 4], [40, 0]]), [6, 2]).length === 5 && nr(sum(pl([[0, 0, 4, 4], [40, 0]]), [6, 2]), 120), 'nét đứt: mỗi nét một hình chữ nhật');
    ok(PW.polys(sq).every((P) => area(P) > 0), 'các đa giác cùng chiều');
    ok(E.hitDist(sq, { x: 20, y: 2.9 }) === 0 && nr(E.hitDist(sq, { x: 20, y: 20 }), 17) && E.crossRect(sq, { minx: 19, miny: 1, maxx: 20, maxy: 2 }), 'chọn bằng cách bấm vào phần tô');
    { const m = E.transform(E.clone(sq), CAD.M.scale({ x: 0, y: 0 }, 2)); ok(PW.global(m) === 12, 'thu phóng nhân cả bề rộng'); }
    { const t = pl([[0, 0, 2, 6, 0.5], [40, 0, 6, 1], [40, 30]]); const r = E.clone(t); CAD.reversePline(r); ok(nr(sum(r), sum(t)) && nr(r.pts[0].sw, 1) && nr(r.pts[1].ew, 2) && nr(r.pts[1].b, -0.5), 'đảo chiều giữ nguyên hình'); }
    // lệnh sửa giữ bề rộng
    { const W2 = (e) => e.pts.map((p) => [p.sw || 0, p.ew || 0].map((v) => +v.toFixed(3)).join('/')).join(' '), nd = (...L) => { const q = new CAD.Doc(); CAD.curDoc = q; return [q, ...L.map((e) => q.add(e))]; }; const at = (e, x, y) => ({ id: e.id || e, pt: { x, y } });
      const ln = (a, b, c, e) => ({ type: 'line', layer: '0', p1: { x: a, y: b }, p2: { x: c, y: e } });
      { const [q] = nd(); run(q, 'PLINE', [{ x: 0, y: 0 }, 'Width', 2, 4, { x: 10, y: 0 }, { x: 20, y: 0 }, 'Undo', 'Halfwidth', 1, 1, { x: 20, y: 5 }, null]); ok(W2(q.model[0]) === '2/4 2/2 0/0', 'PLINE Width, Halfwidth, Undo: ' + W2(q.model[0])); }
      { const [q] = nd(); run(q, 'RECTANG', ['Width', 3, { x: 0, y: 0 }, { x: 10, y: 8 }]); ok(PW.global(q.model[0]) === 3, 'RECTANG Width'); run(q, 'RECTANG', ['Width', 0, { x: 0, y: 0 }, { x: 5, y: 5 }]); ok(!PW.has(q.model[1]), 'RECTANG Width 0'); }
      { const [q, e] = nd(pl([[0, 0, 2, 6], [40, 0, 6, 6], [40, 30]])); run(q, 'OFFSET', [5, at(e, 20, 0), { x: 20, y: 10 }]); const o = q.model[1]; ok(o && W2(o).startsWith('2/5.5 6/6') , 'OFFSET giữ bề rộng: ' + (o && W2(o))); }
      { const [q, e, c] = nd(pl([[0, 0, 2, 6], [40, 0]]), ln(10, -9, 10, 9)); run(q, 'TRIM', [at(e, 30, 0)], [c.id || c]); const o = q.model.find((x) => x.type === 'pline'); ok(o && W2(o).startsWith('2/3'), 'TRIM: bề rộng lấy đúng chỗ cắt: ' + (o && W2(o))); }
      { const [q, e] = nd(pl([[0, 0, 4, 4], [40, 0, 4, 4], [40, 30]])); run(q, 'FILLET', ['Radius', 5, at(e, 30, 0), at(e, 40, 10)]); const o = q.model.find((x) => x.type === 'pline'); ok(o && o.pts.length === 4 && W2(o) === '4/4 4/4 4/4 0/0', 'FILLET giữ bề rộng: ' + (o && W2(o))); }
      { const [q, a, b] = nd(pl([[0, 0, 1, 2], [10, 0]]), pl([[20, 5, 3, 4], [10, 0]])); run(q, 'JOIN', [], [a.id || a, b.id || b]); const o = q.model[0]; ok(q.model.length === 1 && [ '1/2 4/3 0/0', '3/4 2/1 0/0' ].includes(W2(o)), 'JOIN đảo chiều cả bề rộng: ' + W2(o)); }
    }
    // đọc / ghi mọi định dạng
    const d = new CAD.Doc(); CAD.curDoc = d; d.add(sq); d.add(pl([[0, 100, 2, 6, 0.5], [40, 100], [40, 130, 0, 3], [80, 130]])); const key = (x) => JSON.stringify(x.model.map((e) => e.pts.map((p) => [p.x, p.y, p.b || 0, p.sw || 0, p.ew || 0].map((v) => +v.toFixed(6))))); const k0 = key(d);
    for (const v of ['R12', 'R2018']) { const q = new CAD.Doc(); CAD.DXF.load(q, CAD.DXF.save(d, { version: v })); ok(key(q) === k0, 'DXF ' + v + ' giữ bề rộng'); }
    if (CAD.DWGRS && CAD.DWGRS.available) for (const v of ['AC1015', 'AC1018', 'AC1024', 'AC1027', 'AC1032']) {
      CAD.curDoc = d; const u = CAD.DWG.write(d, { version: v }), j = CAD.DWG.parse(u, null, { engine: 'js' }), g = (x) => JSON.stringify(x.entities.filter((r) => r.type === 'LWPOLYLINE').map((r) => r.g.filter((c) => c[0] !== 91))); ok(g(j) === g(CAD.DWG.parse(u, null, { engine: 'rs' })), 'DWG ' + v + ': hai bộ đọc như nhau');
      const q = new CAD.Doc(); CAD.DXF.load(q, u); ok(key(q) === k0, 'DWG ' + v + ' giữ bề rộng');
    }
    // chữ và mũi tên khi chật: số đo theo AutoCAD 2027
    const P = (x, y) => ({ x, y }), D = (w, o, x) => E.dimGeom(Object.assign({ type: 'dim', dt: 'linear', p1: P(0, 0), p2: P(w, 0), p3: P(w / 2, 10), rot: 0, layer: '0', txt: '123.45' }, x), Object.assign({}, CAD.DEFAULT_DIMSTYLE, o));
    const W = CAD.measureText('123.45', 2.5) + 1.25, has = (g, a, b) => g.lines.some((l) => nr(l[0].y, 10) && nr(l[1].y, 10) && nr(Math.min(l[0].x, l[1].x), a) && nr(Math.max(l[0].x, l[1].x), b)), tx = (g) => g.texts[0].p.x;
    let g = D(W + 1); ok(nr(tx(g), (W + 1) / 2) && g.arrows[0].pts, 'đủ chỗ: chữ ở giữa');
    g = D(W - 1); ok(nr(tx(g), W - 1 + 2.5 + W / 2) && has(g, W - 1, W - 1 + 2.5 + W), 'chữ không vừa: ra ngoài đường gióng thứ hai, đường kích thước kéo tới hết chữ');
    g = D(4); ok(nr(tx(g), 4 + 5 + W / 2) && has(g, 4, 9 + W) && has(g, -5, 0) && has(g, 0, 4), 'cả chữ và mũi tên ra ngoài'); g = D(4, { dimtofl: 0 }); ok(!has(g, 0, 4), 'DIMTOFL 0: không có nét giữa');
    g = D(W - 1, { dimtix: 1 }); ok(nr(tx(g), (W - 1) / 2) && has(g, -5, 0), 'DIMTIX: chữ ở trong, mũi tên ra ngoài'); g = D(4, { dimtix: 1, dimsoxd: 1 }); ok(!g.arrows.length && has(g, 0, 4), 'DIMSOXD: bỏ mũi tên');
    g = D(4, { dimtmove: 2 }); ok(nr(tx(g), 2) && !has(g, 6.5, 9 + W), 'DIMTMOVE 2: chữ nằm trên'); g = D(4, { dimtad: 0 }); ok(g.texts[0].va === 2 && nr(g.texts[0].p.y, 10) && has(g, 4, 9), 'DIMTAD 0: chữ ngang hàng đường kích thước');
    g = D(4, null, { tp: P(2, 10) }); ok(nr(g.texts[0].p.y, 10.625) && nr(tx(g), 2) && g.tu, 'chữ đặt tay giữ nguyên chỗ, nằm trên đường kích thước');
    { const an = E.dimGeom({ type: 'dim', dt: 'angular', c: P(0, 0), r: 9, a1: 0, a2: 0.6, layer: '0', txt: '123.45' }, Object.assign({}, CAD.DEFAULT_DIMSTYLE)); ok(an.texts[0].p.y < -2 && an.lines.length >= 1, 'kích thước góc chật: chữ ra ngoài theo tiếp tuyến'); }
    { // chữ nằm ngang (DIMTIH, DIMTOH) của kích thước thẳng, góc: số đo theo AutoCAD 2027
      const H = { dimtih: 1, dimtoh: 1 }, A = (deg, w, o, s = 1) => { const a = deg * Math.PI / 180, u = P(Math.cos(a), Math.sin(a)), q = E.dimGeom({ type: 'dim', dt: 'aligned', p1: P(0, 0), p2: P(w * u.x, w * u.y), p3: P(w / 2 * u.x - 10 * s * u.y, w / 2 * u.y + 10 * s * u.x), layer: '0', txt: '123.45' }, Object.assign({}, CAD.DEFAULT_DIMSTYLE, o));
        const L = (p) => P(p.x * u.x + p.y * u.y, -p.x * u.y + p.y * u.x); return { g: q, t: L(q.texts[0].p), rot: q.texts[0].rot, has: (x0, x1, y = 10) => q.lines.some((l) => { const m = L(l[0]), n = L(l[1]); return nr(m.y, y) && nr(n.y, y) && nr(Math.min(m.x, n.x), x0) && nr(Math.max(m.x, n.x), x1); }) }; };
      const HH = 1.022 * 2.5 + 1.25; let q = A(90, 30, H); ok(q.rot === 0 && nr(q.t.x, 15) && nr(q.t.y, 10) && q.has(2.5 * 0, 15 - HH / 2), 'DIMTIH: kích thước đứng, chữ ngang ngắt đường kích thước');
      q = A(0, 30, H); ok(q.rot === 0 && nr(q.t.y, 10.625) && q.has(0, 30), 'đường kích thước nằm ngang: chữ vẫn nằm trên đường'); q = A(90, 30, { dimtoh: 1 }); ok(nr(q.rot, Math.PI / 2), 'chỉ DIMTOH: chữ ở trong vẫn dọc theo đường');
      q = A(30, 8, H); { const k = P(10.5, 10), c = Math.cos(Math.PI / 6), s = 0.5; ok(q.rot === 0 && nr(q.t.x, k.x + W / 2 * c + 0.625 * s) && nr(q.t.y, k.y - W / 2 * s + 0.625 * c) && q.has(8, 10.5), 'DIMTOH: chữ ngang trên đoạn ngang ở ngoài'); }
      q = A(90, 5, H); ok(q.rot === 0 && nr(q.t.x, 2.5) && q.has(-5, 0) && q.has(0, 2.5 - HH / 2), 'kích thước đứng ngắn: chữ ngang vẫn lọt, mũi tên ra ngoài'); q = A(90, 5, { dimtih: 1, dimtad: 0, dimtxt: 5 }); ok(q.t.x > 5, 'chữ cao quá: ra ngoài');
      q = A(30, 7, Object.assign({ dimtmove: 2 }, H)); { const d = 1.25 + 0.3125 + 1.022 * 2.5; ok(q.rot === 0 && nr(q.t.x, 3.5) && nr(q.t.y, 10 + d), 'DIMTMOVE 2: chữ ngang phía trên'); q = A(30, 7, Object.assign({ dimtmove: 2 }, H), -1); ok(nr(q.t.y, -10 - d - 1.022 * 2.5), 'DIMTMOVE 2: con trỏ phía dưới thì chữ ở phía dưới'); }
      const N = (a1, r, o) => E.dimGeom({ type: 'dim', dt: 'angular', c: P(0, 0), r, a1, a2: a1 + 0.6, layer: '0', txt: '123.45' }, Object.assign({}, CAD.DEFAULT_DIMSTYLE, o)); let n = N(0, 40, H); const m = G.polar(P(0, 0), 0.3, 40);
      ok(n.texts[0].rot === 0 && G.dist(n.texts[0].p, m) < 1e-6 && n.arcs.length === 2 && nr(40 * Math.sin(n.arcs[0].a2), m.y - HH / 2), 'kích thước góc: chữ ngang ngắt cung');
      n = N(0.5, 7, H); { const a0 = 0.5 - 2 * Math.asin(2.5 / 7), k = G.polar(P(0, 0), a0, 7); ok(n.texts[0].rot === 0 && nr(n.texts[0].p.x, k.x + 2.5 + W / 2) && nr(n.texts[0].p.y, k.y + 0.625), 'kích thước góc chật: chữ ngang sau đoạn ngang'); }
      n = N(5.12, 15); { const a0 = 5.12 - 2 * Math.asin(1.25 / 15) * 1; ok(Math.cos(n.texts[0].rot) > 0 && G.dot(G.sub(n.texts[0].p, G.polar(P(0, 0), a0, 15)), G.polar(P(0, 0), a0, 1)) < 0, 'cung ở nửa dưới: chữ ngoài quay lại, nằm phía trong cung'); }
      const q0 = new CAD.Doc(); CAD.curDoc = q0; q0.dimStyle = Object.assign({}, q0.dimStyle, H); q0.add({ type: 'dim', dt: 'aligned', p1: P(0, 0), p2: P(20, 30), p3: P(0, 30), layer: '0' });
      const back = [CAD.DXF.save(q0, { version: 'R12' }), CAD.DXF.save(q0, { version: 'R2018' })]; if (CAD.DWGRS && CAD.DWGRS.available) back.push(CAD.DWG.write(q0, { version: 'AC1032' })); ok(/\$DIMZIN\s+70\s+8\s/.test(back[1]) && (back[1].match(/\n *78\r?\n *8\r?\n/g) || []).length > 0, 'DXF 2018 ghi DIMZIN: AutoCAD không thêm số 0 cuối'); ok(back.every((u) => { const z = new CAD.Doc(); CAD.DXF.load(z, u); const x = z.model[0], zt = E.dimSt(z, x); delete x.bg; return E.dimGeom(x, zt).texts[0].rot === 0; }), 'ghi rồi đọc lại: chữ vẫn nằm ngang'); CAD.curDoc = d;
    }
    { // bán kính, đường kính: số đo theo AutoCAD 2027
      const R = (dt, r, dd, o, a = 0) => E.dimGeom({ type: 'dim', dt, c: P(0, 0), r, tp: G.polar(P(0, 0), a, dd), layer: '0', txt: '123.45' }, Object.assign({}, CAD.DEFAULT_DIMSTYLE, o));
      const L = (g, a, b) => g.lines.some((l) => nr(l[0].y, 0) && nr(l[1].y, 0) && nr(Math.min(l[0].x, l[1].x), a) && nr(Math.max(l[0].x, l[1].x), b)), T = (g) => g.texts[0].p.x, H = { dimtih: 1, dimtoh: 1 };
      let q = R('radius', 20, 8); ok(nr(T(q), 8) && nr(q.texts[0].p.y, 0.625) && L(q, 8 - W / 2, 20) && q.arrows.length === 1, 'bán kính, con trỏ ở trong: chữ theo con trỏ, nằm trên đường kích thước');
      q = R('radius', 20, 18); ok(nr(T(q), 15 - W / 2), 'bán kính: chữ lùi vào, chừa chỗ mũi tên'); q = R('radius', 4, 3); ok(nr(T(q), -1 - W / 2), 'vòng nhỏ: chữ lùi qua bên kia tâm');
      q = R('radius', 9, 12); ok(nr(T(q), 14 + W / 2) && L(q, 9, 14 + W) && L(q, 0, 9) && nr(q.arrows[0].pts[1].x, 11.5), 'con trỏ ở ngoài: mũi tên lật ra, chữ sau mũi tên'); q = R('radius', 9, 40); ok(nr(T(q), 40), 'con trỏ xa: chữ theo con trỏ');
      q = R('diameter', 9, 12); ok(q.arrows.length === 2 && L(q, -14, -9) && L(q, -9, 9), 'đường kính: hai mũi tên ở ngoài'); q = R('diameter', 9, 12, { dimtofl: 0 }); ok(q.arrows.length === 1 && !L(q, -9, 9), 'DIMTOFL 0: một mũi tên, không có nét trong đường tròn');
      q = R('diameter', 20, 35, { dimatfit: 1 }); ok(nr(T(q), 0) && q.arrows.length === 2 && L(q, -20, 20), 'DIMATFIT 1, đủ chỗ: chữ ở giữa'); q = R('radius', 9, 3, { dimatfit: 2 }); ok(nr(T(q), 11.5 + W / 2) && nr(q.arrows[0].pts[1].x, 6.5), 'DIMATFIT 2, chật: chữ ra ngoài, mũi tên ở trong');
      q = R('radius', 9, 3, { dimatfit: 0 }); ok(nr(T(q), 14 + W / 2) && nr(q.arrows[0].pts[1].x, 11.5), 'DIMATFIT 0, chật: cả hai ra ngoài'); q = R('radius', 4, 14, { dimatfit: 0, dimtix: 1 }); ok(nr(T(q), 2) && nr(q.arrows[0].pts[1].x, 6.5), 'DIMTIX: chữ ở trong');
      q = R('radius', 20, 8, { dimtad: 0 }); ok(q.texts[0].va === 2 && L(q, 8 + W / 2, 20), 'DIMTAD 0: chữ ngang hàng đường kích thước');
      q = R('radius', 9, 24, H, 0.5); { const k = G.polar(P(0, 0), 0.5, 24); ok(q.texts[0].rot === 0 && nr(T(q), k.x + W / 2) && nr(q.texts[0].p.y, k.y + 0.625), 'DIMTOH: chữ ngang trên đoạn ngang'); }
      q = R('radius', 20, 8, H, 0.5); { const k = G.polar(P(0, 0), 0.5, 8); ok(q.texts[0].rot === 0 && nr(T(q), k.x - 2.5 - W / 2) && nr(q.texts[0].p.y, k.y), 'DIMTIH: chữ ngang ở trong'); }
      ok(nr(R('radius', 9, 12, null, 2.5).texts[0].rot, 2.5 - Math.PI + 2 * Math.PI) || nr(R('radius', 9, 12, null, 2.5).texts[0].rot, 2.5 - Math.PI), 'hướng trái: chữ quay lại để đọc xuôi');
      // qua tệp: chữ giữ nguyên chỗ, kể cả sau khi bỏ hình khối đọc từ tệp
      for (const o of [{}, H]) for (const [dt, r, dd, a] of [['radius', 20, 8, 0.5], ['radius', 9, 24, 2.5], ['diameter', 9, 12, 4], ['diameter', 20, 18, 5.5]]) {
        const D0 = new CAD.Doc(); CAD.curDoc = D0; Object.assign(D0.dimStyle, o); const e = D0.add({ type: 'dim', dt, c: P(5, 5), r, tp: G.polar(P(5, 5), a, dd), layer: '0', txt: '' }), m0 = E.dimTextMid(e, D0.dimStyle);
        const F = [CAD.DXF.save(D0, { version: 'R12' }), CAD.DXF.save(D0, { version: 'R2018' })]; if (CAD.DWGRS && CAD.DWGRS.available) F.push(CAD.DWG.write(D0, { version: 'AC1032' }));
        const res = F.map((u) => { const q2 = new CAD.Doc(); CAD.DXF.load(q2, u); const x = q2.model[0], st = E.dimSt(q2, x); delete x.bg; return G.dist(E.dimTextMid(x, st), m0) < 0.05 && !!+st.dimtih === !!o.dimtih && !!+st.dimtoh === !!o.dimtoh; }); CAD.curDoc = d; ok(res.every(Boolean), `${dt} r${r}${o.dimtih ? ' ngang' : ''}: giữ chỗ chữ qua DXF, DWG ` + res);
      }
      { const D0 = new CAD.Doc(); CAD.curDoc = D0; for (const [r, dd] of [[20, 8], [9, 12], [9, 40]]) D0.add({ type: 'dim', dt: 'radius', c: P(0, 0), r, tp: P(dd, 0), layer: '0', txt: '123.45' }); const u = CAD.DXF.save(D0, { version: 'R2018' }).split(/\r?\n/), F = []; let c = null; for (let i = 0; i + 1 < u.length; i += 2) { const k = +u[i]; if (k === 0) { c = u[i + 1] === 'DIMENSION' ? {} : null; if (c) F.push(c); } else if (c && c[k] == null) c[k] = +u[i + 1]; } CAD.curDoc = d;
        ok(F.map((x) => x[70]).join() === '164,36,164' && F.every((x) => nr(x[21], 0) && x[40] === 0) && nr(F[0][11], 8), 'tệp: mã 11 nằm trên đường kích thước, cờ 128 khi chữ do người dùng đặt'); }
      { const std = ['0', 'SECTION', '2', 'TABLES', '0', 'TABLE', '2', 'DIMSTYLE', '70', '1', '0', 'DIMSTYLE', '105', '27', '100', 'AcDbSymbolTableRecord', '100', 'AcDbDimStyleTableRecord', '2', 'Standard', '70', '0', '0', 'ENDTAB', '0', 'ENDSEC', '0', 'EOF', ''].join('\n'); const q2 = new CAD.Doc(); CAD.DXF.load(q2, std); ok(+q2.dimStyle.dimtih === 1 && +q2.dimStyle.dimtoh === 1, 'DIMSTYLE của AutoCAD không ghi mã 73, 74: chữ nằm ngang'); }
    }
    // cách xếp chữ của kiểu kích thước đi qua tệp
    { const q = new CAD.Doc(); CAD.curDoc = q; Object.assign(q.dimStyle, { dimtad: 0, dimatfit: 1, dimtix: 1, dimtmove: 2, dimtofl: 0 }); q.add({ type: 'dim', dt: 'linear', p1: P(0, 0), p2: P(4, 0), p3: P(2, 10), rot: 0, layer: '0' });
      const T = (u) => { const r = new CAD.Doc(); CAD.DXF.load(r, u); const s = r.dimStyle; CAD.curDoc = q; return [s.dimtad, s.dimatfit, s.dimtix, s.dimtmove, s.dimtofl].map((v) => +v).join(); };
      ok(T(CAD.DXF.save(q, { version: 'R2018' })) === '0,1,1,2,0', 'DXF giữ DIMTAD, DIMATFIT, DIMTIX, DIMTMOVE, DIMTOFL: ' + T(CAD.DXF.save(q, { version: 'R2018' })));
      if (CAD.DWGRS && CAD.DWGRS.available) for (const v of ['AC1015', 'AC1032']) { const t = T(CAD.DWG.write(q, { version: v })); ok(t === '0,1,1,2,0', 'DWG ' + v + ' giữ cách xếp chữ: ' + t); } }
    CAD.curDoc = null;
  }

  console.log('— Vị trí chữ kích thước (DIMJUST, kéo chữ), biến ghi đè riêng');
  {
    const P = (x, y) => ({ x, y }), nr = (a, b, t) => Math.abs(a - b) < (t || 1e-6), W = CAD.measureText('123.45', 2.5) + 1.25, TH = 0.51 * 2.5 + 0.625;
    const S = (o) => Object.assign({}, CAD.DEFAULT_DIMSTYLE, o), L = (w, x) => Object.assign({ type: 'dim', dt: 'linear', p1: P(0, 0), p2: P(w, 0), p3: P(w / 2, 10), rot: 0, layer: '0', txt: '123.45' }, x), mid = (e, o) => E.dimTextMid(e, S(o));
    const has = (g, a, b, y = 10) => g.lines.some((l) => nr(l[0].y, y) && nr(l[1].y, y) && nr(Math.min(l[0].x, l[1].x), a, 1e-4) && nr(Math.max(l[0].x, l[1].x), b, 1e-4));
    const at = (p, x, y) => nr(p.x, x, 0.01) && nr(p.y, y, 0.01), tr = (g) => G.deg(g.texts[0].rot || 0) % 180;
    // DIMJUST: số đo theo AutoCAD 2027
    ok(at(mid(L(40), { dimjust: 1 }), 3.125 + W / 2, 10 + TH) && at(mid(L(40), { dimjust: 2 }), 40 - 3.125 - W / 2, 10 + TH), 'DIMJUST 1, 2: cạnh đường gióng thứ nhất, thứ hai');
    ok(at(mid(L(W + 5), { dimjust: 1 }), (W + 5) / 2, 10 + TH), 'DIMJUST 1: khoảng hẹp thì chữ ở giữa');
    { const g = E.dimGeom(L(8), S({ dimjust: 1 })); ok(at(mid(L(8), { dimjust: 1 }), -2.5 - W / 2, 10 + TH) && has(g, -2.5 - W, 0), 'DIMJUST 1 khi chật: chữ ra ngoài phía đường gióng thứ nhất'); }
    { const g = E.dimGeom(L(8), S({ dimjust: 3 })), h = E.dimGeom(L(8), S({ dimjust: 4 })); ok(nr(tr(g), 90) && at(mid(L(8), { dimjust: 3 }), -TH, 11.25 + W / 2) && at(mid(L(8), { dimjust: 4 }), 8 - TH, 11.25 + W / 2) && h.lines.some((l) => nr(l[0].x, 8) && nr(l[1].y, 11.25 + W)), 'DIMJUST 3, 4: chữ dọc đường gióng, đường gióng kéo hết chữ'); }
    const A = (x) => Object.assign({ type: 'dim', dt: 'angular', c: P(0, 0), r: 40, a1: 0.5, a2: 1.7, q1: P(3 * Math.cos(0.5), 3 * Math.sin(0.5)), q2: P(3 * Math.cos(1.7), 3 * Math.sin(1.7)), layer: '0', txt: '123.45' }, x);
    { const a = (j) => { const m = mid(A(), { dimjust: j }); return Math.atan2(m.y, m.x); }; const d = 2 * Math.asin(1.25 / 40) + 2 * Math.asin(W / 4 / 40); ok(nr(a(1), 1.7 - d, 1e-4) && nr(a(2), 0.5 + d, 1e-4) && nr(a(0), 1.1, 1e-6), 'DIMJUST của kích thước góc'); }
    // chữ đặt tay
    { const e = L(40); E.dimPlace(e, S(), P(8, 22)); ok(at(mid(e), 8, 22 + TH) && has(E.dimGeom(e, S()), 2.5, 37.5, 22) === false && nr(E.dimGeom(e, S()).defPts[1].y, 22), 'DIMTMOVE 0: đường kích thước đi theo chữ'); }
    { const e = L(40, { tp: P(60, 10) }); ok(has(E.dimGeom(e, S()), 40, 60 + W / 2) && at(mid(L(40, { tp: P(44, 10) })), 42.5 + W / 2, 10 + TH), 'chữ ở ngoài: đường kích thước kéo tới chữ, chữ không lấn mũi tên'); }
    { const e = L(40); E.dimPlace(e, S({ dimtmove: 1 }), P(36, 20)); const g = E.dimGeom(e, S({ dimtmove: 1 })); ok(nr(e.p3.y, 10) && at(mid(e, { dimtmove: 1 }), 36 - 0.625 + W / 2, 20 + TH) && g.lines.some((l) => nr(l[0].x, 20) && nr(l[1].x, 35.375) && nr(l[1].y, 20)), 'DIMTMOVE 1: chữ rời đường kích thước có đường dẫn'); }
    { const e = L(40); E.dimPlace(e, S({ dimtmove: 2 }), P(15, 25)); ok(nr(e.p3.y, 10) && at(mid(e, { dimtmove: 2 }), 15, 25), 'DIMTMOVE 2: chữ để tự do'); }
    { const e = A(); E.dimPlace(e, S(), P(20, 30)); ok(nr(e.r, Math.hypot(20, 30)) && nr(Math.atan2(mid(e).y, mid(e).x), Math.atan2(30, 20), 1e-6), 'kích thước góc: cung đi theo chữ'); }
    // grip chữ
    const d = new CAD.Doc(); CAD.curDoc = d; const e1 = d.add(L(40)), gs = E.grips(d.get(e1.id), d); ok(gs.length === 4 && at(gs[3], 20, 10 + TH), 'kích thước thẳng có grip ở tâm chữ');
    { const x = E.clone(d.get(e1.id)); E.moveGrip(x, 3, P(gs[3].x - 7, gs[3].y + 5), d); const m = E.grips(x, d)[3]; ok(at(m, 13, 15 + TH) && nr(x.p3.y, 15), 'kéo grip: chữ theo đúng con trỏ'); E.moveGrip(x, 2, P(3, 30), d); ok(at(E.grips(x, d)[3], 13, 30 + TH), 'kéo đường kích thước: chữ đi theo'); }
    { const x = L(40, { ov: { dimtmove: 1 } }); E.moveGrip(x, 3, P(27, 26), d); ok(at(E.grips(x, d)[3], 27, 26) && nr(x.p3.y, 10), 'kéo grip DIMTMOVE 1: chữ theo đúng con trỏ, có đường dẫn'); }
    // lệnh DIMTEDIT, DIMOVERRIDE
    const ed = (id) => d.get(id); run(d, 'DIMTEDIT', [{ e: ed(e1.id), pt: P(20, 10) }, P(30, 18)]); ok(ed(e1.id).tp && nr(ed(e1.id).p3.y, 18), 'DIMTEDIT đặt chữ tại điểm');
    run(d, 'DIMTEDIT', [{ e: ed(e1.id), pt: P(20, 10) }, 'Right']); ok(!ed(e1.id).tp && ed(e1.id).ov.dimjust === 2, 'DIMTEDIT Right: DIMJUST 2 riêng'); run(d, 'DIMTEDIT', [{ e: ed(e1.id), pt: P(20, 10) }, 'Home']); ok(!ed(e1.id).ov && !ed(e1.id).tp, 'DIMTEDIT Home: về chỗ mặc định');
    const e2 = d.add(L(40, { p1: P(0, 50), p2: P(40, 50), p3: P(20, 60), txt: '' })); run(d, 'DIMOVERRIDE', ['DIMTXT', '5', 'dimblk', 'open30', 'zzz', 'dimjust', '9', 'dimdec', '3', '', [e2.id]], [e2.id]);
    ok(JSON.stringify(ed(e2.id).ov) === '{"dimtxt":5,"dimblk":"_Open30","dimdec":3}' && d.blocks._OPEN30, 'DIMOVERRIDE đặt biến riêng, bỏ biến và giá trị sai: ' + JSON.stringify(ed(e2.id).ov)); ok(E.dimGeom(ed(e2.id), E.dimSt(d, ed(e2.id))).texts[0].h === 5 && E.dimGeom(ed(e1.id), E.dimSt(d, ed(e1.id))).texts[0].h === 2.5, 'biến riêng chỉ đổi một kích thước');
    ok(CAD.dimVarOf(d, 'txt', '0') === null && CAD.dimVarOf(d, 'dimtih', 'on').v === 1 && CAD.dimVarOf(d, 'dimtsz', '2').v === 'tick', 'đọc giá trị biến');
    // qua tệp
    E.dimPlace(ed(e1.id), E.dimSt(d, ed(e1.id)), P(12, 20)); ed(e2.id).ovx = [[141, 1040, 1.5]]; d.add(A({ tp: P(20, 34), r: Math.hypot(20, 34) })); d.dimStyle.dimjust = 2;
    const key = (q) => q.model.filter((x) => x.type === 'dim').map((x) => [x.dt, x.tp ? [x.tp.x.toFixed(4), x.tp.y.toFixed(4)] : 0, Object.entries(x.ov || {}).sort().join('|').toUpperCase(), JSON.stringify(x.ovx || 0)]).join(' / ') + ' j' + q.dimStyle.dimjust, k0 = key(d);
    const rd = (u) => { const q = new CAD.Doc(); CAD.DXF.load(q, u); CAD.curDoc = d; return q; };
    ok(key(rd(CAD.DXF.save(d, { version: 'R2018' }))) === k0, 'DXF 2018 giữ chữ đặt tay, biến riêng, DIMJUST: ' + key(rd(CAD.DXF.save(d, { version: 'R2018' })))); ok(key(rd(CAD.DXF.save(d))).replace(/ j\d$/, '') === k0.replace(/ j\d$/, ''), 'DXF R12 giữ chữ đặt tay, biến riêng: ' + key(rd(CAD.DXF.save(d))));
    if (CAD.DWGRS && CAD.DWGRS.available) for (const v of ['AC1015', 'AC1018', 'AC1024', 'AC1027', 'AC1032']) { ed(e2.id).color = '#123456'; const u = CAD.DWG.write(d, { version: v }), k = key(rd(u)); ok(k === k0, 'DWG ' + v + ' giữ chữ đặt tay, biến riêng: ' + k); CAD.curDoc = d; }
    // đọc từ tệp rồi sửa: cỡ chữ, mũi tên giữ nguyên
    { const q = rd(CAD.DXF.save(d, { version: 'R2018' })); CAD.curDoc = q; const x = q.model.find((y) => y.ov && y.ov.dimtxt); ok(x.bg && x.bsig === E.dimSig(x), 'biến riêng đọc từ tệp: vẫn dùng hình của tệp'); E.setDimVar(q, x, 'dimtad', 0); const g = E.dimGeom(x, E.dimSt(q, x)); ok(!x.bg && !x.ds && nr(g.texts[0].h, 5) && x.ov.dimblk === '_Open30', 'sửa biến riêng: giữ các biến khác'); E.clearDimVars(x); ok(nr(E.dimGeom(x, E.dimSt(q, x)).texts[0].h, 2.5), 'bỏ ghi đè: theo kiểu'); ok(CAD.Blocks.usedNames(d).has('_OPEN30'), 'khối mũi tên của biến riêng được tính là đang dùng'); }
    CAD.curDoc = null;
  }

/* ---------- Khối động: Alignment, Base Point, hành động cùng tham số kích thước ---------- */
console.log('— Tham số Alignment, Base Point; hành động cùng tham số kích thước');
{
  const B = CAD.Blocks, X = CAD.Cons, P = (x, y) => ({ x, y }), d = new CAD.Doc(); CAD.curDoc = d; B.setAlignTol(() => 10);
  const line = (q, a, b, c, e) => q.add({ type: 'line', layer: '0', p1: P(a, b), p2: P(c, e) }), ins = (q, name, x, y, o) => q.add(Object.assign({ type: 'insert', layer: '0', name, p: P(x, y), sx: 1, sy: 1, rot: 0 }, o)), at = (q, e, k, id) => E.gripInfo(e, q).findIndex((g) => g.k === k && (id == null || g.id === id)), deg = (e) => +(((e.rot * 180 / Math.PI) % 360 + 360) % 360).toFixed(6) % 360, box = (e, q) => { const b = E.bbox(e, q || d); return [b.minx, b.miny, b.maxx, b.maxy].map((v) => +v.toFixed(4) + 0).join(' '); };
  // thân khối ở phía −Y của hướng căn
  const mkBlk = (name, tan) => { B.beginBedit(d, name); line(d, 0, 0, 40, 0); line(d, 0, 0, 0, -20); run(d, 'BPARAMETER', tan ? ['alIgnment', 'Type', 'Tangent', P(0, 0), P(10, 0)] : ['alIgnment', P(0, 0), P(10, 0)]); run(d, 'BCLOSE', ['Save']); return d.blocks[name]; };
  const K = mkBlk('CAN'); ok(K.dyn.al.length === 1 && !K.dyn.al[0].tan && B.isDyn(K), 'BPARAMETER alIgnment'); ok(mkBlk('CANT', true).dyn.al[0].tan === true, 'kiểu Tangent');
  line(d, 1000, 0, 1000, 500); d.add({ type: 'arc', layer: '0', c: P(3000, 0), r: 100, a1: 0, a2: Math.PI }); d.add({ type: 'ellipse', layer: '0', c: P(5000, 0), maj: P(200, 0), ratio: 0.5, t1: 0, t2: 2 * Math.PI });
  const e = ins(d, 'CAN', 0, 0), g = at(d, e, 'al'); ok(g > 0, 'tham chiếu có grip căn');
  E.moveGrip(e, g, P(500, 100), d); ok(e.p.x === 500 && e.p.y === 100 && e.rot === 0, 'không có đối tượng gần: chỉ dời');
  E.moveGrip(e, g, P(1005, 200), d); near(e.p.x, 1000, 'grip nằm trên đối tượng'); near(deg(e), 90, 'nằm dọc theo đường đứng, thân ở phía con trỏ (phải)'); near(E.bbox(e, d).maxx, 1020, 'thân ở bên phải đường');
  E.moveGrip(e, g, P(995, 200), d); near(deg(e), 270, 'con trỏ bên trái: lật sang bên kia'); near(E.bbox(e, d).minx, 980, 'thân ở bên trái đường'); E.moveGrip(e, g, P(1000, 300), d); near(deg(e), 270, 'điểm nằm đúng trên đường: giữ phía hiện tại');
  const a45 = Math.SQRT1_2; E.moveGrip(e, g, P(3000 + 104 * a45, 104 * a45), d); near(deg(e), 135, 'căn theo cung: dọc tiếp tuyến'); near(G.dist(e.p, P(3000, 0)), 100, 'điểm căn nằm trên cung');
  E.moveGrip(e, g, P(5000, 104), d); near(Math.sin(e.rot), 0, 'căn theo elip', 1e-6); near(e.p.y, 100, 'điểm căn nằm trên elip', 1e-6);
  const t = ins(d, 'CANT', 0, 0); E.moveGrip(t, at(d, t, 'al'), P(1003, 100), d); near(deg(t), 90, 'Tangent: cũng nằm dọc theo đối tượng, thân ở phía con trỏ (như AutoCAD 2027)'); E.moveGrip(t, at(d, t, 'al'), P(997, 100), d); near(deg(t), 270, 'Tangent: đổi phía theo con trỏ');
  const m = ins(d, 'CAN', 0, 0, { sy: -1 }); E.moveGrip(m, at(d, m, 'al'), P(1005, 200), d); near(E.bbox(m, d).maxx, 1020, 'tham chiếu lật gương: thân vẫn ở phía con trỏ'); d.remove([m.id, t.id, e.id]);
  run(d, 'INSERT', ['CAN', P(1004, 50), '', '']); const n = d.model[d.model.length - 1]; near(deg(n), 90, 'INSERT: tự căn theo đối tượng gần điểm chèn ' + JSON.stringify(n)); near(n.p.x, 1000, 'INSERT: điểm chèn nằm trên đối tượng'); d.remove([n.id]);
  // Base Point
  const kb = mkBlk('GOC'), r0 = ins(d, 'GOC', 100, 100), b0 = box(r0); run(d, 'BEDIT', ['GOC']); run(d, 'BPARAMETER', ['Base', P(40, 0)]); ok(!!B.basePt(d.edit.dyn), 'BPARAMETER Base'); run(d, 'BCLOSE', ['Save']); ok(d.blocks.GOC.base.x === 40 && b0 === '100 80 140 100' && box(r0) === '60 80 100 100', 'điểm chèn là điểm gốc mới');
  run(d, 'BEDIT', ['GOC']); run(d, 'BPARAMETER', ['Remove', 'alIgnment']); run(d, 'BPARAMETER', ['Remove', 'Base']); run(d, 'BCLOSE', ['Save']); ok(!d.blocks.GOC.dyn && d.blocks.GOC.base.x === 40, 'bỏ tham số căn, điểm gốc');
  // đồ thị tổng quát: điểm gốc nằm trong tập chọn của hành động lật và kéo giãn
  d.blocks.CUA = { name: 'CUA', base: P(0, 0), ents: [{ type: 'line', layer: '0', bk: 'a', p1: P(0, 0), p2: P(100, 0) }, { type: 'line', layer: '0', bk: 'b', p1: P(0, 0), p2: P(0, 60) }], dyn: { ag: { params: [{ id: 1, t: 'lin', p1: P(0, 0), p2: P(100, 0), name: 'Rong', label: 'Rong' }, { id: 2, t: 'flip', p1: P(50, 0), p2: P(50, 10), name: 'Lat', label: 'Lat' }, { id: 3, t: 'al', p1: P(0, 0), p2: P(10, 0), name: 'Can' }, { id: 4, t: 'bp', p1: P(0, 0), name: 'Goc' }], acts: [{ t: 'stretch', pid: 1, px: 'EndXDelta', py: 'EndYDelta', frame: { minx: 90, maxx: 110, miny: -10, maxy: 10 }, sel: ['a'], prm: [] }, { t: 'flip', pid: 2, keys: ['a', 'b'], prm: [1, 3, 4] }] } } }; d.blockVer++;
  const c1 = ins(d, 'CUA', 0, 0), c2 = ins(d, 'CUA', 500, 0), c3 = ins(d, 'CUA', 900, 0); ok(E.gripInfo(c1, d).map((q) => q.k).join() === 'ins,ag,agf,al', 'điểm gốc không có grip');
  E.moveGrip(c2, at(d, c2, 'agf', 2), P(0, 0), d); ok(box(c2) === '500 0 600 60' && Math.abs(c2.p.x - 600) < 1e-9, 'lật: hình giữ chỗ, điểm chèn theo điểm gốc'); near(E.gripInfo(c2, d)[at(d, c2, 'al')].p.x, 600, 'grip căn lật theo');
  const ls = E.gripInfo(c2, d)[at(d, c2, 'ag', 1)]; near(ls.p.x, 500, 'grip kéo giãn sang bên trái'); E.moveGrip(c2, at(d, c2, 'ag', 1), P(450, 0), d); ok(box(c2) === '450 0 600 60', 'kéo giãn sau khi lật: đúng đầu — ' + box(c2));
  run(d, 'DYNPROP', [{ id: c3.id, pt: P(900, 0) }, 'Parameter', 'Rong', 140]); ok(box(c3) === '900 0 1040 60', 'DYNPROP: tham số theo tên');
  // tham số kích thước cùng hành động lật, căn
  d.blocks.SO = { name: 'SO', base: P(0, 0), ents: [] }; B.beginBedit(d, 'SO'); { const a = line(d, 0, 0, 0, 20).id, b = line(d, 100, 0, 100, 20).id, c = line(d, 0, 10, 100, 10).id; X.add(d, { k: 'ver', r: [[a, 'c']] }); X.add(d, { k: 'ver', r: [[b, 'c']] }); X.add(d, { k: 'hor', r: [[c, 'c']] }); X.add(d, { k: 'fix', r: [[a, 'a']] }); X.addDim(d, { k: 'dh', r: [[a, 'a'], [b, 'a']] }, { n: 'Rong', x: '100' }); X.addDim(d, { k: 'dh', r: [[c, 'a'], [c, 'b']] }, { n: 'r2', x: 'Rong' }); }
  run(d, 'BPARAMETER', ['Flip', P(0, 0), P(0, 10)]); run(d, 'BPARAMETER', ['alIgnment', P(0, 0), P(10, 0)]); run(d, 'BPARAMETER', ['Base', P(0, 0)]); B.endEdit(d, true);
  const s1 = ins(d, 'SO', 0, 1000), s2 = ins(d, 'SO', 500, 1000); ok(B.setCp(s2, d, { Rong: 150 }) === null, 'đổi tham số kích thước'); E.moveGrip(s2, at(d, s2, 'flip'), P(0, 0), d); ok(box(s2) === '350 1000 500 1020' && box(s1) === '0 1000 100 1020', 'lật cùng tham số kích thước — ' + box(s2));
  const list = [c1, c2, c3, s1, s2, ins(d, 'CAN', 0, 2000)], want = list.map((q) => box(q)), kinds = list.map((q) => E.gripInfo(q, d).map((z) => z.k).sort().join());
  const chk = (raw, tag, kk) => { const q = new CAD.Doc(); CAD.curDoc = q; CAD.DXF.load(q, raw); const L = q.model.filter((z) => z.type === 'insert' && q.blocks[z.name.toUpperCase()]).slice(-list.length - 1), M = list.map((o) => L[d.model.filter((z) => z.type === 'insert').slice(-list.length - 1).indexOf(o)]); ok(M.every((z, i) => box(z, q) === want[i]), tag + ': hình giữ nguyên — ' + M.map((z) => box(z, q)).join(' | ')); const kn = M.map((z) => E.gripInfo(z, q).map((y) => y.k).sort().join()); ok(kn.every((z, i) => (kk || kinds)[i] === z), tag + ': đủ grip — ' + kn.join(' | ')); CAD.curDoc = d; return [q, M]; };
  const x = CAD.DXF.save(d), strip = (s) => s.replace(/1001\r?\nCADIQQ\r?\n(1000\r?\n.*\r?\n)+/g, ''); chk(x, 'DXF 2018'); chk(CAD.DXF.save(d, { version: 'R12' }), 'DXF R12'); for (const v of ['AC1015', 'AC1032']) chk(CAD.DWG.write(d, { version: v }), 'DWG ' + v);
  ok((x.match(/\nBLOCKALIGNMENTPARAMETER\r?\n *5\r?\n/g) || []).length === 4 && (x.match(/\nBLOCKALIGNMENTGRIP\r?\n *5\r?\n/g) || []).length === 4 && (x.match(/\nBLOCKBASEPOINTPARAMETER\r?\n *5\r?\n/g) || []).length === 2 && !CAD.DXF.lastWarnings.some((w) => /Khối động/.test(w)), 'ghi nút Alignment, Base Point');
  { // như tệp của AutoCAD: đọc từ đồ thị gốc, đổi giá trị, ghi lại, đọc lại
    const ks = kinds.map((k) => k.replace('flip', 'agf').split(',').sort().join()), [q, M] = chk(strip(x), 'chỉ có đồ thị AutoCAD', ks); CAD.curDoc = q; ok(q.blocks.SO.xg && q.blocks.SO.dyn.ag && q.blocks.SO.dyn.cp && B.basePt(q.blocks.CUA.dyn) && !q.blocks.CANT.dyn.ag.params[0].tan === false, 'giữ đồ thị gốc và hiểu tham số');
    const z = M[4]; ok(z.name[0] === '*' && B.cpRef(z, q) && B.cpRef(z, q).cv.Rong === 150 && Object.values(B.cpRef(z, q).gv).join() === 'true', 'khối *U: nhận ra kích thước và lật'); const h0 = box(z, q); E.moveGrip(z, at(q, z, 'agf'), P(0, 0), q); ok(z.name === 'SO' && box(z, q) === '500 1000 650 1020' && h0 !== box(z, q), 'khối *U: lật lại — ' + box(z, q)); ok(B.setCp(z, q, { Rong: 80 }) === null && box(z, q) === '500 1000 580 1020', 'rồi đổi kích thước — ' + box(z, q) + JSON.stringify(z.dyn));
    E.moveGrip(M[3], at(q, M[3], 'agf'), P(0, 0), q); ok(box(M[3], q) === '-100 1000 0 1020', 'lật tham chiếu mặc định'); const ex = M.map((y) => box(y, q)), y1 = CAD.DXF.save(q); ok(!CAD.DXF.lastWarnings.some((w) => /Khối động/.test(w)), 'ghi lại không báo mất đồ thị');
    for (const [raw, tag] of [[strip(y1), 'DXF'], [CAD.DWG.write(q, { version: 'AC1024' }), 'DWG']]) { const r = new CAD.Doc(); CAD.curDoc = r; CAD.DXF.load(r, raw); const N = r.model.filter((w) => w.type === 'insert').slice(-list.length); ok(M.every((w, i) => { const j = q.model.filter((v) => v.type === 'insert').slice(-list.length).indexOf(w); return j < 0 || box(N[j], r) === ex[i]; }), tag + ': đọc lại sau khi đổi'); CAD.curDoc = q; }
    B.beginBedit(q, 'SO'); line(q, 0, 30, 5, 30); B.endEdit(q, true); const y2 = CAD.DXF.save(q); ok(/BLOCKALIGNMENTPARAMETER/.test(y2) && /AcDbBlockAction\r?\n *70\r?\n *[1-9]/.test(y2) && box(M[3], q) === '-100 1000 5 1030', 'sửa định nghĩa: dựng lại đồ thị, còn đủ tham số — ' + box(M[3], q)); CAD.curDoc = d;
  }
  B.setAlignTol(null);
}
{ // khối chỉ có Rotation + Base Point (Base Point ngoài tập chọn): đọc từ đồ thị gốc, ghi lại không mất góc
  const B = CAD.Blocks, P = (x, y) => ({ x, y }), d = new CAD.Doc(); CAD.curDoc = d; d.blocks.VOI = { name: 'VOI', base: P(0, 0), ents: [{ type: 'line', layer: '0', bk: 'a', p1: P(0, 0), p2: P(100, 20) }], dyn: { rot: { c: P(0, 0), r: 50, a0: 0, keys: ['a'] }, bp: P(0, 0) } };
  d.add({ type: 'insert', layer: '0', name: 'VOI', p: P(10, 10), sx: 1, sy: 1, rot: 0, dyn: { ang: Math.PI / 2 } }); const strip = (s) => s.replace(/1001\r?\nCADIQQ\r?\n(1000\r?\n.*\r?\n)+/g, ''), bx = (q) => { const b = E.bbox(q.model[0], q); return [b.minx, b.miny, b.maxx, b.maxy].map((v) => +v.toFixed(4)).join(' '); }, b0 = bx(d);
  let q = d; for (let i = 0; i < 3; i++) { const x = i === 1 ? CAD.DWG.write(q, { version: 'AC1032' }) : strip(CAD.DXF.save(q)); q = new CAD.Doc(); CAD.curDoc = q; CAD.DXF.load(q, x); ok(b0 === '-10 10 10 110' && bx(q) === b0 && !!B.basePt(q.blocks.VOI.dyn) && q.model[0].name === 'VOI', 'xoay + điểm gốc, lần ghi ' + (i + 1) + ': ' + bx(q)); }
  CAD.curDoc = null;
}
/* ---------- Khối động: dữ liệu ghi ra phải đủ để AutoCAD tính lại (đã đối chiếu trực tiếp với AutoCAD 2027) ---------- */
console.log('— Khối động ghi cho AutoCAD: thẻ đối tượng, nút trung gian, mã nút, lật, đơn vị khối');
{
  const B = CAD.Blocks, X = CAD.Cons, P = (x, y) => ({ x, y }), d = new CAD.Doc(); CAD.curDoc = d; const line = (a, b, c, e, o) => d.add(Object.assign({ type: 'line', layer: '0', p1: P(a, b), p2: P(c, e) }, o)), ins = (name, x, y, o) => d.add(Object.assign({ type: 'insert', layer: '0', name, p: P(x, y), sx: 1, sy: 1, rot: 0 }, o));
  const recs = (s) => { const L = s.split(/\r?\n/), R = []; let c = null; for (let i = 0; i + 1 < L.length; i += 2) { if (+L[i] === 0) { c = [[0, L[i + 1]]]; R.push(c); } else if (c) c.push([+L[i], L[i + 1].trim()]); } return R; };
  const inBlk = (R, f) => { const o = []; let on = false; for (const r of R) { if (r[0][1] === 'BLOCK') { on = f(r.find((q) => q[0] === 2)[1]); if (on) o.push([]); } else if (r[0][1] === 'ENDBLK') on = false; else if (on) o[o.length - 1].push(r); } return o; };
  const tag = (r) => { const i = r.findIndex((q) => q[0] === 1001 && q[1] === 'AcDbBlockRepETag'); return i < 0 ? -1 : +r.slice(i).find((q) => q[0] === 1071)[1]; }, box = (e, q) => { const b = E.bbox(e, q || d); return [b.minx, b.miny, b.maxx, b.maxy].map((v) => +v.toFixed(4) + 0).join(' '); };
  // tham số kích thước + một kích thước thường trong định nghĩa
  B.beginBedit(d, 'KT'); { const a = line(0, 0, 0, 20).id, b = line(100, 0, 100, 20).id; X.add(d, { k: 'ver', r: [[a, 'c']] }); X.add(d, { k: 'ver', r: [[b, 'c']] }); X.add(d, { k: 'fix', r: [[a, 'a']] }); X.addDim(d, { k: 'dh', r: [[a, 'a'], [b, 'a']] }, { n: 'Rong', x: '100' }); } B.endEdit(d, true);
  // trạng thái hiển thị (đối tượng ẩn) và hành động mảng
  d.blocks.HT = { name: 'HT', base: P(0, 0), ents: [{ type: 'line', layer: '0', bk: 'a', p1: P(0, 0), p2: P(10, 0) }, { type: 'line', layer: '0', bk: 'b', p1: P(0, 5), p2: P(30, 5) }], dyn: { vis: { label: 'Kieu', states: [{ name: 'A', hide: ['b'] }, { name: 'B', hide: ['a'] }] } } };
  d.blocks.MA = { name: 'MA', base: P(0, 0), ents: [{ type: 'line', layer: '0', bk: 'a', p1: P(0, 0), p2: P(0, 5) }], dyn: { ag: { params: [{ id: 1, t: 'lin', p1: P(0, 0), p2: P(40, 0), name: 'Dai', label: 'Dai' }], acts: [{ t: 'array', pid: 1, px: 'EndXDelta', py: 'EndYDelta', gap: 10, gx: 10, sel: ['a'], keys: ['a'], prm: [] }] } } };
  // lật kéo theo tham số dài
  d.blocks.LA = { name: 'LA', base: P(0, 0), ents: [{ type: 'line', layer: '0', bk: 'a', p1: P(0, 0), p2: P(100, 0) }], dyn: { ag: { params: [{ id: 1, t: 'lin', p1: P(0, 0), p2: P(100, 0), name: 'Rong', label: 'Rong' }, { id: 2, t: 'flip', p1: P(0, 0), p2: P(0, 10), name: 'Lat', label: 'Lat' }], acts: [{ t: 'stretch', pid: 1, px: 'EndXDelta', py: 'EndYDelta', frame: { minx: 90, maxx: 110, miny: -10, maxy: 10 }, sel: ['a'], prm: [] }, { t: 'flip', pid: 2, keys: ['a'], prm: [1] }] } } }; d.blockVer++;
  const k1 = ins('KT', 0, 0), k2 = ins('KT', 300, 0), h1 = ins('HT', 0, 100, { dyn: { vis: 'B' } }), m1 = ins('MA', 0, 200), l1 = ins('LA', 0, 300, { dyn: { gv: { 1: 150, 2: true } } }); ok(B.setCp(k2, d, { Rong: 160 }) === null, 'đổi tham số của một tham chiếu');
  const all = [k1, k2, h1, m1, l1], want = all.map((z) => box(z)); ok(want[4] === '-150 300 0 300', 'lật kéo theo tham số dài: ' + want[4]);
  const x = CAD.DXF.save(d), R = recs(x), cnt = (t) => R.filter((r) => r[0][1] === t).length, own = inBlk(R, (n) => /^(KT|HT|MA|LA)$/.test(n)), anon = inBlk(R, (n) => /^\*U\d/.test(n));
  ok(own.length === 4 && own.every((L) => L.length && L.every((r) => tag(r) >= 0) && new Set(L.map(tag)).size === L.length), 'mọi đối tượng trong định nghĩa đều có thẻ AcDbBlockRepETag, không trùng số — ' + own.map((L) => L.map((r) => r[0][1] + tag(r)).join()).join(' | '));
  ok(anon.length >= 3 && anon.every((L) => L.every((r) => tag(r) >= 0)), 'đối tượng trong *U mang số của đối tượng gốc'); ok(cnt('ACDB_DYNAMICBLOCKPROXYNODE') >= 1, 'có nút trung gian cho khối có tham số kích thước');
  const hid = anon.find((L) => L.length === 2 && L.filter((r) => r.some((q) => q[0] === 60 && +q[1] === 1)).length === 1); ok(!!hid, '*U giữ cả đối tượng đang ẩn');
  ok(/AcDbBlockArrayActionTag/.test(x) || m1.dyn == null, 'thẻ mảng');
  { const br = R.filter((r) => r[0][1] === 'BLOCK_RECORD'), u = (n) => +br.find((r) => r.some((q) => q[0] === 2 && q[1] === n)).find((q) => q[0] === 70)[1]; ok(u('KT') === 4 && u('LA') === 4 && u('*Model_Space') === 0, 'đơn vị khối trùng $INSUNITS: AutoCAD chèn không nhân tỉ lệ'); }
  const groups = (RR) => RR.filter((r) => r[0][1] === 'ACDBASSOC2DCONSTRAINTGROUP').map((r) => { const o = []; r.forEach((q, i) => { if (q[0] === 1 && /^Ac/.test(q[1])) o.push(+r[i + 1][1]); }); return o; });
  { const G1 = groups(R); ok(G1.length >= 2 && G1.every((o) => o.length > 3 && o.every((v, i) => !i || v > o[i - 1])), 'mã nút của mạng ràng buộc tăng dần'); }
  // đọc lại dữ liệu AutoCAD (bỏ dữ liệu riêng của CADIQQ), đổi rồi ghi: vẫn đúng hình, mã nút vẫn tăng dần
  const strip = (s) => s.replace(/1001\r?\nCADIQQ\r?\n(1000\r?\n.*\r?\n)+/g, ''), q = new CAD.Doc(); CAD.curDoc = q; CAD.DXF.load(q, strip(x)); const M = q.model.filter((z) => z.type === 'insert'); ok(M.every((z, i) => box(z, q) === want[i]), 'đọc theo dữ liệu AutoCAD: đủ hình — ' + M.map((z) => box(z, q)).join(' | ') + ' / ' + want.join(' | '));
  ok(B.setCp(M[1], q, { Rong: 130 }) === null && box(M[1], q) === '300 0 430 20', 'đổi tham số trên khối *U'); ok(q.blocks.KT.xg, 'còn đồ thị gốc'); const y = CAD.DXF.save(q), G2 = groups(recs(y)); ok(G2.length >= 2 && G2.every((o) => o.every((v, i) => !i || v > o[i - 1])), 'ghi lại: mã nút tăng dần');
  { const r = new CAD.Doc(); CAD.curDoc = r; CAD.DXF.load(r, strip(y)); const N = r.model.filter((z) => z.type === 'insert'); ok(N.every((z, i) => box(z, r) === (i === 1 ? '300 0 430 20' : want[i])), 'đọc lại lần hai — ' + N.map((z) => box(z, r)).join(' | ')); }
  CAD.curDoc = d;
}

/* ---------- Khối có nhiều bảng tra; đơn vị bản vẽ và khối ---------- */
{
  const P = (x, y) => ({ x, y }), B = CAD.Blocks, U = CAD.Units, L = (p, q, o) => Object.assign({ type: 'line', p1: P(...p), p2: P(...q), layer: '0', color: 'BYLAYER', lt: 'BYLAYER', lw: -1 }, o);
  const mkT = () => {
    const d = new CAD.Doc(); CAD.curDoc = d; d.blocks.HB = { name: 'HB', base: P(0, 0), ents: [L([0, 0], [10, 0], { bk: 'a' }), L([10, 0], [10, 5], { bk: 'b' })] };
    d.blocks.HB.dyn = { stretch: { p1: P(0, 0), p2: P(10, 0), sel: ['a', 'b'], frame: { minx: 8, maxx: 12, miny: -1, maxy: 6 } }, rot: { c: P(0, 0), r: 5, a0: 0, keys: ['a', 'b'] } };
    const dy = d.blocks.HB.dyn; dy.lookup = { name: 'Cỡ', rows: [{ label: 'S', v: { dist: 10 } }, { label: 'L', v: { dist: 30 } }] }; dy.lookups = [{ name: 'Hướng', at: P(0, 5), rows: [{ label: 'Ngang', v: { ang: 0 } }, { label: 'Dọc', v: { ang: Math.PI / 2 } }] }];
    const e = d.add({ type: 'insert', name: 'HB', p: P(100, 0), sx: 1, sy: 1, rot: 0 }); return [d, e];
  };
  { const [d, e] = mkT(), blk = d.blocks.HB, LT = B.lookTables(blk.dyn); ok(LT.length === 2 && B.lookupRow(blk, e, LT[0]).label === 'S' && B.lookupRow(blk, e, LT[1]).label === 'Ngang', 'khối có hai bảng tra: mỗi bảng một dòng hiện hành');
    const g = B.gripInfo(e, d).filter((x) => x.k === 'look'); ok(g.length === 2 && g[1].T === LT[1] && Math.abs(g[1].p.x - 100) < 1e-9 && Math.abs(g[1].p.y - 5) < 1e-9, 'mỗi bảng tra một grip, đúng vị trí đã đặt');
    B.applyLookup(e, LT[0].rows[1]); B.applyLookup(e, LT[1].rows[1]); ok(e.dyn.dist === 30 && Math.abs(e.dyn.ang - Math.PI / 2) < 1e-12 && B.lookupRow(blk, e, LT[0]).label === 'L' && B.lookupRow(blk, e, LT[1]).label === 'Dọc', 'chọn dòng ở bảng này không làm đổi bảng kia');
    run(d, 'DYNPROP', [{ id: e.id, pt: e.p }, 'Lookup', 'Hướng', 'Ngang']); ok(e.dyn.ang === 0 && e.dyn.dist === 30, 'DYNPROP hỏi bảng tra khi khối có nhiều bảng');
    for (const [nm, rd] of [['DXF', (x) => { const o = new CAD.Doc(); CAD.DXF.load(o, CAD.DXF.save(x)); return o; }], ['DWG', (x) => { const o = new CAD.Doc(); CAD.DXF.load(o, CAD.DWG.write(x, { version: 'AC1032' })); return o; }]]) {
      const o = rd(d), q = B.lookTables(o.blocks.HB.dyn), x = B.linkRef(CAD.E.clone(o.model.find((y) => y.type === 'insert')), o); ok(q.length === 2 && q.map((y) => y.name).join() === 'Cỡ,Hướng' && B.lookupRow(o.blocks.HB, x, q[0]).label === 'L' && B.lookupRow(o.blocks.HB, x, q[1]).label === 'Ngang', nm + ': lưu và đọc lại hai bảng tra');
      const s = CAD.DXF.save(d).replace(/"t":"dyndefp?"/g, '"t":"bo"'), o2 = new CAD.Doc(); CAD.DXF.load(o2, s); const q2 = B.lookTables(o2.blocks.HB.dyn); ok(q2.length === 2 && q2.map((y) => y.name).join() === 'Cỡ,Hướng' && q2[1].rows.length === 2 && Math.abs(q2[1].at.y - 5) < 1e-9, nm + ': đọc hai bảng tra từ đồ thị kiểu AutoCAD'); }
    run(d, 'BEDIT', ['HB']); run(d, 'BPARAMETER', ['Lookup', 'Lookup9', 'Rotation', 'Xéo', 45, '']); let T3 = B.lookTables(d.edit.dyn); ok(T3.length === 3 && T3[2].name === 'Lookup9' && Object.keys(T3[2].rows[0].v).join() === 'ang', 'BPARAMETER Lookup: thêm bảng mới, chọn tham số thuộc bảng');
    run(d, 'BPARAMETER', ['Remove', 'Lookup', 'Cỡ']); T3 = B.lookTables(d.edit.dyn); ok(T3.length === 2 && T3[0].name === 'Hướng', 'BPARAMETER Remove: bỏ một bảng theo tên');
    run(d, 'BPARAMETER', ['Remove', 'Rotation']); ok(!B.lookTables(d.edit.dyn).length, 'bỏ tham số: các bảng không còn cột cũng bỏ theo'); }

  // Đơn vị
  near(U.factor(1, 4), 25.4, 'inch → mm'); near(U.factor(6, 4), 1000, 'm → mm'); near(U.factor(4, 1), 1 / 25.4, 'mm → inch', 1e-9); ok(U.factor(0, 4) === 1 && U.factor(4, 0) === 1, 'không đơn vị: không đổi tỉ lệ'); near(U.factor(2, 1), 12, 'foot → inch'); near(U.factor(24, 21), 5280, 'US survey mile → foot', 1e-6);
  const d = new CAD.Doc(); CAD.curDoc = d; d.blocks.IN = { name: 'IN', base: P(0, 0), ents: [L([0, 0], [1, 0])], u: 1 }; d.blocks.MM = { name: 'MM', base: P(0, 0), ents: [L([0, 0], [1, 0])] };
  run(d, 'INSERT', ['IN', P(0, 0), 2, 0]); near(d.model[0].sx, 50.8, 'INSERT khối inch vào bản vẽ mm: nhân 25,4 cùng tỉ lệ đã nhập'); run(d, 'INSERT', ['MM', P(0, 0), 2, 0]); near(d.model[1].sx, 2, 'khối cùng đơn vị: giữ tỉ lệ');
  run(d, 'INSUNITS', ['Meters']); ok(d.units === 6 && d.blocks.IN.u === 1 && d.blocks.MM.u === 4, 'INSUNITS: khối đang có giữ đơn vị của nó'); run(d, 'INSERT', ['MM', P(0, 0), 1, 0]); near(d.model[2].sx, 0.001, 'khối mm vào bản vẽ mét');
  const back = (x, f) => { const o = new CAD.Doc(); CAD.DXF.load(o, f === 'DXF' ? CAD.DXF.save(x) : CAD.DWG.write(x, { version: f })); return o; };
  for (const f of ['DXF', 'AC1032', 'AC1024']) { const o = back(d, f); ok(o.units === 6 && o.blocks.IN.u === 1 && o.blocks.MM.u === 4, f + ': lưu và đọc đơn vị của bản vẽ và của từng khối'); } ok(back(d, 'AC1015').units === 6 && back(d, 'AC1018').units === 6, 'DWG 2000, 2004: đơn vị của bản vẽ');
  d.undo(); d.undo(); ok(d.units == null && d.blocks.MM.u == null, 'hoàn tác INSUNITS'); { const x = new CAD.Doc(); x.load(JSON.parse(JSON.stringify(JSON.parse((d.units = 1, d.state()))))); ok(x.units === 1, 'đơn vị nằm trong bản tự lưu'); delete d.units; }
  // dán giữa hai bản vẽ; tệp thành khối; tham chiếu ngoài
  { const s = new CAD.Doc(); s.units = 1; s.blocks.K = { name: 'K', base: P(0, 0), ents: [L([0, 0], [1, 0])] }; const e = s.add({ type: 'insert', name: 'K', p: P(3, 0), sx: 1, sy: 1, rot: 0 }), t = new CAD.Doc(); if (!CAD.Clip) { ctx.window = ctx.window || {}; ctx.localStorage = null; CAD.App = CAD.App || class {}; vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/tabs.js'), 'utf8'), ctx); } CAD.Clip.import(t, CAD.Clip.defs(s, [e])); ok(t.blocks.K.u === 1, 'dán sang bản vẽ khác đơn vị: khối nhớ đơn vị gốc');
    const x = new CAD.Doc(); CAD.Xref.importBlock(t, 'TEP', s); ok(t.blocks.TEP.u === 1 && t.blocks.TEP.ents.length === 1 && t.blocks.TEP.ents[0].name === 'K' && !t.blocks.TEP.xref && Object.keys(t.blocks).sort().join() === 'K,TEP', 'chèn cả bản vẽ thành khối: khối trùng tên theo bản vẽ này');
    CAD.curDoc = t; run(t, 'INSERT', ['TEP', P(0, 0), 1, 0]); near(CAD.E.bbox(t.model[0], t).maxx, 4 * 25.4, 'khối từ tệp inch: hình đúng cỡ mm');
    const s2 = new CAD.Doc(); s2.blocks.TEP = { name: 'TEP', base: P(0, 0), ents: [L([0, 0], [7, 0])] }; s2.add({ type: 'insert', name: 'TEP', p: P(0, 0), sx: 1, sy: 1, rot: 0 }); const b = CAD.Xref.importBlock(t, 'TEP', s2); ok(b === t.blocks.TEP && b.u == null && b.ents[0].name === 'TEP_1' && t.blocks.TEP_1.ents.length === 1 && !B.contains(t, b.ents, 'TEP'), 'nạp lại khối cùng tên: thay nội dung, không tự chứa chính nó');
    const xb = CAD.Xref.attach(x, { name: 'X', path: 'x.dwg' }, (() => { const q = new CAD.Doc(); q.units = 6; q.add(L([0, 0], [1, 0])); return q; })()); near(U.insert(x, xb), 1000, 'tham chiếu ngoài theo mét gắn vào bản vẽ mm'); ok(B.wblockDoc(d, { block: 'IN' }).units === 1, 'WBLOCK: bản vẽ mới theo đơn vị của khối'); }
}

/* ---------- Ràng buộc trên bản vẽ: kích thước, elip, spline, chữ, khối, làm trơn, sao chép ---------- */
console.log('— Ràng buộc trên bản vẽ: kích thước, elip, spline, chữ, khối, làm trơn, sao chép');
{
  const X = CAD.Cons, L0 = { layer: '0', color: 'BYLAYER', lt: 'BYLAYER', lw: -1 }, P = (x, y) => ({ x, y }), at = (e, x, y) => ({ id: e.id, pt: P(x, y) });
  const mk = () => { const d = new CAD.Doc(); CAD.curDoc = d; return d; }, ad = (d, o) => d.add(Object.assign({}, L0, o)), ln = (d, a, b, c, e) => ad(d, { type: 'line', p1: P(a, b), p2: P(c, e) }), ci = (d, x, y, r) => ad(d, { type: 'circle', c: P(x, y), r });
  const good = (d, m) => { const e = X.error(d); ok(e < 1e-6, `${m} (sai số ${e})`); }, dir = (e) => Math.atan2(e.p2.y - e.p1.y, e.p2.x - e.p1.x), CV = CAD.Curves;
  // kích thước ngoài khối
  let d = mk(); const a = ln(d, 0, 0, 90, 0), b = ln(d, 90, 0, 90, 40), c = ci(d, 200, 0, 20); run(d, 'AUTOCONSTRAIN', [], [a.id, b.id]);
  run(d, 'DCLINEAR', [at(a, 0, 0), at(a, 90, 0), 'w = 120']); near(a.p2.x - a.p1.x, 120, 'DCLINEAR ngoài khối'); near(b.p1.x, a.p2.x, 'nét nối đi theo'); ok(d.cp && d.cp.vars.length === 1 && d.cp.vars[0].n === 'w' && d.cp.vars[0].id == null && !d.edit, 'biến của bản vẽ');
  run(d, 'DCLINEAR', [at(b, 90, 0), at(b, 90, 40), 'h = w/2']); near(b.p2.y - b.p1.y, 60, 'biểu thức'); run(d, 'DCDIAMETER', [at(c, 220, 0), 'k = h']); near(c.r, 30, 'đường kính theo biến khác');
  run(d, 'PARAMETERS', ['w', 'Value', '200']); near(a.p2.x - a.p1.x, 200, 'đổi giá trị'); near(b.p2.y - b.p1.y, 100, 'giá trị phụ thuộc'); near(c.r, 50, 'tròn theo biến'); good(d, 'kích thước ngoài khối');
  d.undo(); near(d.get(c.id).r, 30, 'hoàn tác đổi giá trị'); near(d.cp.vars[0].v, 120, 'hoàn tác biến'); d.redo(); near(d.cp.vars[0].v, 200, 'làm lại biến');
  run(d, 'DELCONSTRAINT', [], [c.id]); ok(!d.cp.vars.some((q) => q.n === 'k'), 'xoá kích thước thì bỏ biến');
  { const d2 = new CAD.Doc(); d2.load(JSON.parse(d.state ? d.state() : JSON.stringify(d))); ok(d2.cp && d2.cp.vars.length === d.cp.vars.length, 'biến lưu cùng bản vẽ'); }
  // COPY chép ràng buộc và kích thước với tên mới
  { const s = [a.id, b.id], n0 = d.model.length, k0 = d.cons.length; run(d, 'COPY', [P(0, 0), P(0, 500), null], s); const a2 = d.model[n0], b2 = d.model[n0 + 1]; ok(d.cons.length === k0 * 2 && d.cp.vars.length === 4, `COPY chép ràng buộc: ${d.cons.length}/${k0}, biến ${d.cp.vars.map((q) => q.n)}`); near(d.get(a.id).p2.x, 200, 'bản gốc giữ nguyên');
    const w2 = d.cp.vars.find((q) => /^w\d/.test(q.n)); ok(w2 && w2.x === '' && w2.v === 200, 'biến mới mang giá trị số'); run(d, 'PARAMETERS', [w2.n, 'Value', '50']); near(d.get(a2.id).p2.x - d.get(a2.id).p1.x, 50, 'bản sao đổi riêng'); near(d.get(a.id).p2.x - d.get(a.id).p1.x, 200, 'bản gốc không đổi'); near(d.get(b2.id).p1.x, d.get(a2.id).p2.x, 'bản sao vẫn nối nhau');
    run(d, 'SCALE', [P(0, 0), 'Copy', 2], s); good(d, 'SCALE Copy'); ok(d.cp.vars.some((q) => Math.abs(q.v - 400) < 1e-9), 'bản sao phóng to: giá trị nhân theo'); const n1 = d.cons.length; run(d, 'ROTATE', [P(0, 0), 'Copy', 30], s); good(d, 'ROTATE Copy 30°'); ok(d.cons.length > n1 && d.cons.slice(n1).every((q) => !/^(hor|ver)$/.test(q.k)), 'bản sao xoay: bỏ ngang/đứng'); run(d, 'MIRROR', [P(0, 0), P(0, 10), 'No'], s); good(d, 'MIRROR'); run(d, 'ARRAYRECT', [2, 2, 1000, 1000], s); good(d, 'mảng chữ nhật'); }
  // BLOCK mang theo kích thước, EXPLODE trả lại
  d = mk(); { const l = ln(d, 0, 0, 100, 0), q = ci(d, 50, 50, 10); run(d, 'DCALIGNED', [at(l, 0, 0), at(l, 100, 0), 'len = 100']); run(d, 'DCRADIUS', [at(q, 60, 50), 'r = len/10']); run(d, 'BLOCK', ['KB', P(0, 0)], [l.id, q.id]); const k = d.blocks.KB; ok(k.dyn && k.dyn.cp.vars.length === 2 && k.cons.length === 2 && !d.cons && !d.cp, 'BLOCK: kích thước vào khối');
    run(d, 'EXPLODE', [], [d.model[0].id]); ok(!(d.cons || []).some(CAD.Cons.isDim), 'EXPLODE: bỏ kích thước ràng buộc như AutoCAD'); good(d, 'sau EXPLODE'); }
  // elip: đồng tâm, tiếp tuyến với đường, với tròn, trục song song, điểm trên elip
  d = mk(); { const e = ad(d, { type: 'ellipse', c: P(0, 0), maj: P(100, 0), ratio: 0.4, t1: 0, t2: Math.PI * 2 }), q = ci(d, 300, 100, 30), l = ln(d, -50, 80, 60, 95), l2 = ln(d, 200, -100, 260, -40);
    run(d, 'GCTANGENT', [at(e, 0, 40), at(l, 0, 87)]); good(d, 'elip – đường tiếp tuyến'); { const n = Math.hypot(100 * Math.sin(dir(l)), 40 * Math.cos(dir(l))), h = Math.abs(Math.sin(dir(l)) * l.p1.x - Math.cos(dir(l)) * l.p1.y); near(h, n, 'khoảng cách tiếp xúc elip', 1e-6); }
    run(d, 'GCTANGENT', [at(e, 100, 0), at(q, 270, 100)]); good(d, 'elip – tròn tiếp tuyến'); near(CV.ePts(e, 20000).reduce((m, p) => Math.min(m, G.dist(p, q.c)), 1e9), q.r, 'tròn chạm elip', 1e-4);
    run(d, 'GCPARALLEL', [at(l2, 230, -70), at(e, 60, 0)]); good(d, 'trục elip song song đường'); near(Math.atan2(e.maj.y, e.maj.x), dir(l2), 'trục lớn theo đường', 1e-6); good(d, 'vẫn tiếp xúc');
    const p = ln(d, 0, 200, 10, 300); run(d, 'GCCOINCIDENT', ['Object', at(e, 0, 40), at(p, 0, 200)]); good(d, 'điểm trên elip'); near(G.dist(CV.ePt(e, CV.eParam(e, p.p1)), p.p1), 0, 'đầu đường nằm trên elip', 1e-6); const k = ci(d, 500, 500, 5); run(d, 'GCCONCENTRIC', [at(e, 0, 40), at(k, 505, 500)]); near(G.dist(k.c, e.c), 0, 'tròn đồng tâm elip', 1e-6); }
  // hai elip tiếp xúc, cung elip: đầu cung trùng đường
  d = mk(); { const e = ad(d, { type: 'ellipse', c: P(0, 0), maj: P(100, 0), ratio: 0.4, t1: 0, t2: Math.PI * 2 }), f = ad(d, { type: 'ellipse', c: P(60, 120), maj: P(40, 40), ratio: 0.5, t1: 0, t2: Math.PI * 2 }); run(d, 'GCTANGENT', [at(e, 0, 40), at(f, 60, 100)]); good(d, 'hai elip tiếp xúc'); const A = CV.ePts(e, 3000), B = CV.ePts(f, 3000); let m = 1e9; for (let i = 0; i < 3000; i += 3) for (let j = 0; j < 3000; j += 3) m = Math.min(m, G.dist(A[i], B[j])); near(m, 0, 'hai elip chạm nhau', 0.5);
    const g = ad(d, { type: 'ellipse', c: P(700, 0), maj: P(100, 0), ratio: 0.4, t1: 0, t2: 1.8 }), l = ln(d, 850, 0, 900, 50); run(d, 'GCCOINCIDENT', [at(g, 800, 0), at(l, 850, 0)]); near(G.dist(l.p1, P(800, 0)), 0, 'đầu cung elip', 1e-6); run(d, 'GCTANGENT', [at(g, 800, 1), at(l, 870, 20)]); good(d, 'cung elip – đường tiếp tuyến tại đầu chung'); near(Math.abs(Math.cos(dir(l))), 0, 'đường vuông góc trục tại đỉnh elip', 1e-6); }
  // làm trơn spline với đường, cung, đa tuyến, spline
  const fit = (d, F) => ad(d, Object.assign({ type: 'spline' }, CV.fitSpline(F.map((q) => P(...q)), false)));
  const curv = (s, end) => { const [u0, u1] = CV.sDom(s), h = (u1 - u0) * 1e-3, u = end ? u1 - h : u0 + h, A = CV.sPt(s, u - h), B = CV.sPt(s, u), C = CV.sPt(s, u + h), x1 = (C.x - A.x) / 2, y1 = (C.y - A.y) / 2, x2 = C.x - 2 * B.x + A.x, y2 = C.y - 2 * B.y + A.y; return (x1 * y2 - y1 * x2) / Math.hypot(x1, y1) ** 3; };
  d = mk(); { const s = fit(d, [[0, 0], [50, 40], [100, 0], [150, 50]]), l = ln(d, -20, -10, -90, 20); run(d, 'GCSMOOTH', [at(s, 1, 1), at(l, -20, -10)]); good(d, 'làm trơn spline – đường'); ok(d.cons && d.cons.length === 1 && d.cons[0].k === 'smo', 'ràng buộc làm trơn'); near(G.dist(l.p1, s.ctrl[0]), 0, 'nối đầu', 1e-6); const t = Math.atan2(s.ctrl[1].y - s.ctrl[0].y, s.ctrl[1].x - s.ctrl[0].x); near(Math.cos(t - dir(l)), -1, 'đường đi thẳng ra từ spline', 1e-9);
    const r = ad(d, { type: 'arc', c: P(200, 100), r: 60, a1: 3, a2: 5 }); run(d, 'GCSMOOTH', [at(s, 149, 49), at(r, 200 + 60 * Math.cos(3), 100 + 60 * Math.sin(3))]); good(d, 'làm trơn spline – cung'); near(Math.abs(curv(s, 1)), 1 / r.r, 'cùng độ cong', 0.05 / r.r); const u = fit(d, [[400, 0], [450, 30], [500, 0]]), v = fit(d, [[600, 0], [650, -20], [700, 40]]); run(d, 'GCSMOOTH', [at(u, 499, 0), at(v, 601, 0)]); good(d, 'làm trơn hai spline'); const w = ad(d, { type: 'pline', closed: false, pts: [[800, 0], [850, 20], [900, 0]].map(([x, y]) => ({ x, y, b: 0 })) }); run(d, 'GCSMOOTH', [at(v, 699, 39), at(w, 802, 1)]); good(d, 'làm trơn spline – đa tuyến'); ok(d.cons.length === 4, 'bốn ràng buộc làm trơn');
    run(d, 'MOVE', [P(0, 0), P(0, 30)], [l.id]); good(d, 'dời đường: spline đi theo'); }
  // chữ và khối: điểm chèn, phương, đối tượng bên trong
  d = mk(); { const t = ad(d, { type: 'text', p: P(0, 0), h: 5, rot: 0, text: 'ABC', ha: 0, va: 0 }), l = ln(d, 50, 50, 100, 80); run(d, 'GCPARALLEL', [at(l, 75, 65), at(t, 3, 2)]); near(t.rot, dir(l), 'chữ xoay theo đường', 1e-9); run(d, 'GCCOINCIDENT', [at(l, 50, 50), at(t, 0, 0)]); near(G.dist(t.p, l.p1), 0, 'điểm chèn chữ', 1e-6); good(d, 'chữ');
    CAD.Blocks.define(d, 'KQ', P(0, 0), [Object.assign({}, L0, { type: 'line', p1: P(0, 0), p2: P(20, 0) }), Object.assign({}, L0, { type: 'circle', c: P(30, 0), r: 5 })]); const i = ad(d, { type: 'insert', name: 'KQ', p: P(200, 0), sx: 2, sy: 2, rot: 0 }), q = ci(d, 300, 200, 8);
    run(d, 'GCPARALLEL', [at(l, 75, 65), at(i, 220, 0)]); near(i.rot, dir(l), 'khối xoay để đoạn bên trong song song', 1e-9); const W = () => CAD.Blocks.expand(i, d); run(d, 'GCCONCENTRIC', [at(i, W()[1].c.x + 10, W()[1].c.y), at(q, 308, 200)]); near(G.dist(q.c, W()[1].c), 0, 'đồng tâm với tròn trong khối', 1e-6); good(d, 'khối');
    run(d, 'MOVE', [P(0, 0), P(40, 25)], [i.id]); near(G.dist(q.c, W()[1].c), 0, 'dời khối: tròn đi theo', 1e-6); run(d, 'SCALE', [i.p, 1.5], [i.id]); near(G.dist(q.c, W()[1].c), 0, 'phóng khối: tròn đi theo', 1e-6); run(d, 'DCALIGNED', [at(l, 50, 50), at(i, W()[0].p2.x, W()[0].p2.y), 'g = 400']); good(d, 'kích thước tới điểm trong khối');
    const n = d.cons.length; run(d, 'COPY', [P(0, 0), P(0, 900), null], [i.id, q.id, l.id, t.id]); ok(d.cons.length === 2 * n, 'COPY cả khối và chữ'); good(d, 'sau COPY'); }
}
{ // Đọc/ghi gốc của AutoCAD: đủ loại ràng buộc ngoài khối, trong DXF và mọi đời DWG
  const K = CAD.Cons, d = new CAD.Doc(); CAD.curDoc = d; const P = (x, y) => ({ x, y }), add = (e) => d.add(Object.assign({ layer: '0' }, e), true).id;
  const l1 = add({ type: 'line', p1: P(0, 0), p2: P(100, 3) }), l2 = add({ type: 'line', p1: P(101, 2), p2: P(120, 80) }), c1 = add({ type: 'circle', c: P(300, 300), r: 40 }), c2 = add({ type: 'circle', c: P(420, 300), r: 25 }), el = add({ type: 'ellipse', c: P(300, 0), maj: P(90, 5), ratio: 0.45, t1: 0, t2: Math.PI * 2 }), ea = add({ type: 'ellipse', c: P(600, 0), maj: P(80, 0), ratio: 0.5, t1: 0.3, t2: 2.5 });
  const sp = add({ type: 'spline', deg: 3, knots: [0, 0, 0, 0, 1, 2, 2, 2, 2], ctrl: [P(0, 200), P(30, 260), P(70, 170), P(110, 240), P(150, 210)] }), l3 = add({ type: 'line', p1: P(150, 211), p2: P(230, 230) }), ar = add({ type: 'arc', c: P(0, 150), r: 50, a1: Math.PI / 2, a2: Math.PI }), tx = add({ type: 'text', p: P(0, 400), h: 10, rot: 0.2, text: 'CHU' }), pl = add({ type: 'pline', closed: true, pts: [P(700, 200), P(800, 200), P(800, 260), P(700, 260)].map((p) => Object.assign(p, { b: 0 })) });
  CAD.Blocks.define(d, 'KB', P(0, 0), [{ type: 'line', layer: '0', p1: P(0, 0), p2: P(40, 0) }, { type: 'pline', layer: '0', closed: true, pts: [P(0, 10), P(40, 10), P(40, 30), P(0, 30)].map((p) => Object.assign(p, { b: 0 })) }, { type: 'circle', layer: '0', c: P(20, 50), r: 8 }]);
  const b1 = add({ type: 'insert', name: 'KB', p: P(200, 500), sx: 1, sy: 1, rot: 0.4 }), b2 = add({ type: 'insert', name: 'KB', p: P(400, 500), sx: 1, sy: 1, rot: 0 }), l5 = add({ type: 'line', p1: P(240, 600), p2: P(300, 650) }); K.use(d);
  const N = (id, k) => { const n = K.nestOf(d.model.find((x) => x.id === id)); return 'n' + n.keyOf(n.list[k]) + ':'; }, gc = (c) => { const r = K.add(d, c); ok(!(typeof r === 'string' || (r && r.err)), 'đặt được ' + c.k + ' ' + JSON.stringify(r)); }, dc = (c, o) => { const r = K.addDim(d, c, o); ok(!r, 'đặt được ' + c.k + ' ' + r); };
  gc({ k: 'co', r: [[l1, 'b'], [l2, 'a']] }); gc({ k: 'hor', r: [[l1, 'c']] }); dc({ k: 'da', r: [[l1, 'a'], [l1, 'b']] }); dc({ k: 'an', r: [[l1, 'c'], [l2, 'c']], s: 1 }); dc({ k: 'dr', r: [[c1, 'c']] }); dc({ k: 'dd', r: [[c2, 'c']] }); dc({ k: 'dh', r: [[c1, 'o'], [c2, 'o']] }, { x: d.cp.vars[0].n + '*2' }); dc({ k: 'dv', r: [[l1, 'a'], [c1, 'o']] }); gc({ k: 'hor', r: [[el, 'p']] }); gc({ k: 'tan', r: [[l2, 'c'], [ea, 'c']] }); gc({ k: 'smo', r: [[sp, 'b'], [l3, 'a']] }); gc({ k: 'smo', r: [[sp, 'a'], [ar, 'a']] }); dc({ k: 'dv', r: [[sp, 'k2'], [sp, 'a']] });
  gc({ k: 'ver', r: [[tx, 'c']] }); gc({ k: 'co', r: [[tx, 'i'], [pl, 'v3']] }); gc({ k: 'fix', r: [[b2, 'c']] }); gc({ k: 'co', r: [[l5, 'a'], [b1, N(b1, 1) + 'v2']] }); gc({ k: 'par', r: [[b1, N(b1, 1) + 's0'], [l3, 'c']] }); dc({ k: 'da', r: [[b1, 'i'], [b2, N(b2, 2) + 'o']] }); gc({ k: 'per', r: [[ea, 'q'], [l1, 'c']] }); d.cons.find((c) => c.k === 'dr').tp = [60, 25];
  d.cp.vars.push({ n: 'RONG', x: '', v: 12.5, u: 1 }, { n: 'TEN', x: '', v: 'A1', t: 'text', u: 1 }); const all = (q) => [...q.model, ...q.layouts.flatMap((l) => l.ents)];
  const key = (q) => { const ix = new Map(all(q).map((e, i) => [e.id, e.type + i])); return JSON.stringify([(q.cons || []).map((c) => [c.k, c.n || '', c.v == null ? '' : +c.v.toFixed(6), c.s || 0, c.h || 0, c.a ? +c.a.toFixed(6) : 0, c.tp ? c.tp.map((v) => +v.toFixed(5)) : 0, c.r.map((r) => ix.get(r[0]) + '.' + r[1].replace(/^n[^:]*/, 'n'))].join()).sort(), (q.cp ? q.cp.vars : []).map((v) => [v.n, v.x, typeof v.v === 'number' ? +v.v.toFixed(6) : v.v, v.u || 0, v.t || ''].join()).sort()]); }, k0 = key(d);
  ok(d.cons.length === 20, 'đủ 20 ràng buộc'); const x = CAD.DXF.save(d), re = (y, tag) => { const q = new CAD.Doc(); CAD.DXF.load(q, y); ok(key(q) === k0, tag + ': giữ đủ ràng buộc, tham số, chỗ chữ'); CAD.curDoc = q; near(K.error(q), 0, tag + ': hình thoả ràng buộc', 1e-5); ok(!q.model.some((e) => e.type === 'dim'), tag + ': kích thước ràng buộc không thành kích thước thường'); CAD.curDoc = d; return q; }; const q18 = re(x, 'DXF 2018'); re(CAD.DXF.save(q18), 'DXF ghi lần hai');
  if (CAD.DWGRS && CAD.DWGRS.available) for (const v of ['AC1015', 'AC1018', 'AC1024', 'AC1027', 'AC1032']) re(CAD.DWG.write(d, { version: v }), 'DWG ' + v);
  const L = x.split(/\r?\n/), R = []; let cur = null; for (let i = 0; i + 1 < L.length; i += 2) { if (+L[i] === 0) R.push((cur = [])); if (cur) cur.push([+L[i], L[i + 1]]); } const T = (t) => R.filter((r) => r[0][1] === t), dims = T('DIMENSION'), v1 = (r, c) => (r.find((q) => q[0] === c) || [])[1];
  ok(dims.length === 8 && dims.every((r) => v1(r, 8) === '*ADSK_CONSTRAINTS'), 'mỗi kích thước một DIMENSION ở layer của AutoCAD'); ok(T('ASSOCDIMDEPENDENCYBODY').map((r) => v1(r, 1)).sort().join() === dims.map((r) => v1(r, 1)).sort().join(), 'chữ ở DIMENSION trùng thân phụ thuộc');
  { const a = dims.find((r) => /^ang/.test(v1(r, 1))), e = d.model.find((q) => q.id === l2), f = d.model.find((q) => q.id === l1); near(+v1(a, 13), e.p1.x, 'góc: đường thứ hai ghi trước', 1e-6); near(+v1(a, 14), e.p2.x, 'góc: cuối đường thứ hai', 1e-6); near(+v1(a, 10), f.p2.x, 'góc: đường thứ nhất ghi sau', 1e-6); }
  { const g = T('ACDBASSOC2DCONSTRAINTGROUP')[0], u = d.model.find((e) => e.id === sp).ctrl[2].x; ok(g.some((q) => q[0] === 10 && Math.abs(+q[1] - u) < 1e-13 * Math.abs(u)), 'nhóm ràng buộc ghi đủ chữ số'); } ok(T('ACDBASSOCGEOMDEPENDENCY').filter((r) => r.some((q) => q[0] === 1 && q[1] === 'AcDbImpBlockRefPathObjectId')).length === 5, 'đường dẫn tới đối tượng trong khối');
  { const q = new CAD.Doc(); CAD.DXF.load(q, x); CAD.curDoc = q; run(q, 'PARAMETERS', [d.cp.vars[0].n, 'Value', '150']); ok(q.cons.some((c) => c.k === 'dh' && Math.abs(c.v - 300) < 1e-6), 'mở lại rồi đổi tham số: kích thước theo biểu thức đổi theo'); near(K.error(q), 0, 'mở lại rồi đổi tham số: hình vẫn thoả', 1e-5); CAD.curDoc = d; }
}
{ // không gian giấy có tham số riêng; khối động trong ràng buộc; chỉ có tham số người dùng
  const K = CAD.Cons, d = new CAD.Doc(); CAD.curDoc = d; const P = (x, y) => ({ x, y }); const a = d.add({ type: 'line', layer: '0', p1: P(0, 0), p2: P(80, 0) }, true); K.addDim(d, { k: 'da', r: [[a.id, 'a'], [a.id, 'b']] }, { n: 'dm' });
  const LO = { name: 'Layout1', paper: 'A3', orient: 'L', w: 420, h: 297, ents: [] }; d.layouts.push(LO); d.space = 'Layout1'; const b = d.add({ type: 'line', layer: '0', p1: P(10, 10), p2: P(60, 10) }, true); d.space = 'MODEL'; d.reindex && d.reindex(); K.addDim(d, { k: 'dh', r: [[b.id, 'a'], [b.id, 'b']] }, { n: 'dp' });
  for (const [tag, y] of [['DXF', CAD.DXF.save(d)], ['DWG', CAD.DWGRS && CAD.DWGRS.available ? CAD.DWG.write(d, { version: 'AC1032' }) : null]]) { if (!y) continue; const q = new CAD.Doc(); CAD.DXF.load(q, y); ok(q.cons && q.cons.map((c) => c.k + c.n).sort().join() === 'dadm,dhdp' && q.cp.vars.length === 2, tag + ': kích thước ràng buộc ở mô hình và ở giấy'); }
  const u = new CAD.Doc(); u.cp = { vars: [{ n: 'K1', x: '', v: 7, u: 1 }] }; const q = new CAD.Doc(); CAD.DXF.load(q, CAD.DXF.save(u)); ok(q.cp && q.cp.vars[0].n === 'K1' && q.cp.vars[0].v === 7 && q.cp.vars[0].u, 'bản vẽ chỉ có tham số người dùng'); CAD.curDoc = null;
}

/* ---------- Khối động có tham số điểm kéo theo lẫn nhau (khối đường của AutoCAD) ---------- */
console.log('— Khối động có tham số điểm kéo theo lẫn nhau');
{
  const B = CAD.Blocks, E = CAD.E, P = (x, y) => ({ x, y }), L0 = { layer: '0', color: 'BYLAYER', lt: 'BYLAYER', lw: -1 }, d = new CAD.Doc(); CAD.curDoc = d;
  const l = (bk, a, b, c, e) => Object.assign({ type: 'line', bk, p1: P(a, b), p2: P(c, e) }, L0), st = (pid, sel, x0, y0, x1, y1, o) => Object.assign({ t: 'stretch', pid, px: 'EndXDelta', py: 'EndYDelta', frame: { minx: x0, maxx: x1, miny: y0, maxy: y1 }, sel, prm: [] }, o);
  // rộng 80, dài 50; điểm A ở góc: rộng, dài kéo A đi, còn A lại dời cả hình
  d.blocks.DUONG = { name: 'DUONG', base: P(0, 0), ents: [l('a', 0, 40, 50, 40), l('b', 0, -40, 50, -40), l('c', 0, 0, 50, 0)], dyn: { ag: { params: [{ id: 1, t: 'lin', p1: P(0, -40), p2: P(0, 40), name: 'Rong', label: 'Rong' }, { id: 2, t: 'lin', p1: P(0, 0), p2: P(50, 0), name: 'Dai', label: 'Dai' }, { id: 3, t: 'pt', p1: P(50, 40), name: 'A', label: 'A' }], acts: [
    { t: 'move', pid: 3, px: 'XDelta', py: 'YDelta', keys: ['a', 'b', 'c'], prm: [1, 2] }, st(1, ['a'], -10, 30, 60, 50, { prm: [3], pp: [[3, [0]]] }), st(2, ['a', 'b', 'c'], 40, -50, 60, 50, { prm: [3], pp: [[3, [0]]] })] } } };
  // tâm phóng độc lập của Scale đi theo Move có chọn cả hành động Scale
  d.blocks.PHONG = { name: 'PHONG', base: P(0, 0), ents: [Object.assign({ type: 'circle', bk: 's', c: P(100, 0), r: 5 }, L0)], dyn: { ag: { params: [{ id: 4, t: 'lin', p1: P(0, 0), p2: P(50, 0), name: 'Xa', label: 'Xa' }, { id: 5, t: 'lin', p1: P(0, 50), p2: P(10, 50), name: 'To', label: 'To' }], acts: [
    { t: 'move', pid: 4, px: 'EndXDelta', py: 'EndYDelta', keys: ['s'], ka: ['ks'], prm: [] }, { t: 'scale', pid: 5, keys: ['s'], k: 'ks', dep: false, bp: P(100, 0), prm: [] }] } } }; d.blockVer++;
  const ins = (name, x, gv) => d.add(Object.assign({ type: 'insert', name, p: P(x, 0), sx: 1, sy: 1, rot: 0 }, L0, gv ? { dyn: { gv } } : {})), box = (e, q) => { const b = E.bbox(e, q || d); return [b.minx, b.miny, b.maxx, b.maxy].map((v) => +v.toFixed(4) || 0).join(' '); }, segs = (e, q) => B.resolvedEnts(e, q).map((x) => [x.p1.x, x.p1.y, x.p2.x, x.p2.y].map((v) => +v.toFixed(4) || 0).join(' ')).sort().join(' | ');
  const a = ins('DUONG', 0), b = ins('DUONG', 1000, { 1: 180, 2: 90 }), c = ins('PHONG', 2000, { 4: 80, 5: 20 });
  ok(segs(b, d) === '0 -40 90 -40 | 0 0 90 0 | 0 140 90 140', 'rộng đẩy nét ra ngoài khung của Dài, Dài vẫn kéo đủ ba nét — ' + segs(b, d)); ok(box(c) === '2120 -10 2140 10', 'tâm phóng đi theo Move — ' + box(c));
  { const g = B.agDiff(d.blocks.DUONG, { 1: { p1: P(0, -40), p2: P(0, 140) }, 2: { p1: P(0, 0), p2: P(90, 0) }, 3: { p1: P(90, 140) } }, d); near(g[1], 180, 'vị trí AutoCAD lưu → Rộng'); near(g[2], 90, 'vị trí AutoCAD lưu → Dài'); ok(!g[3], 'điểm A đi theo Rộng, Dài: không phải người dùng dời — ' + JSON.stringify(g)); }
  const same = (raw, tag) => { const q = new CAD.Doc(); CAD.curDoc = q; CAD.DXF.load(q, raw); const I = q.model.filter((e) => e.type === 'insert'); [a, b, c].forEach((o, i) => { CAD.curDoc = d; const w = box(o); CAD.curDoc = q; ok(box(I[i], q) === w, `${tag}: hình ${i} — ${box(I[i], q)} / ${w}`); }); CAD.curDoc = q; return [q, I]; };
  const raw = CAD.DXF.save(d), only = raw.replace(/1001\r?\nCADIQQ\r?\n(1000\r?\n.*\r?\n)+/g, '');
  for (const [src, tag] of [[raw, 'DXF'], [CAD.DWG.write(d, { version: 'AC1032' }), 'DWG'], [only, 'chỉ có đồ thị AutoCAD']]) {
    const [q, I] = same(src, tag), e = I[1]; B.linkRef(e, q); const D = q.blocks[e.name.toUpperCase()].dyn, id = (n) => D.ag.params.find((p) => p.label === n).id; near(e.dyn.gv[id('Rong')], 180, tag + ': đọc lại Rộng'); near(e.dyn.gv[id('Dai')], 90, tag + ': đọc lại Dài');
    run(q, 'DYNPROP', [{ id: e.id, pt: P(1000, 0) }, 'Parameter', 'Rong', 100]); ok(box(e, q) === '1000 -40 1090 60', tag + ': đổi tiếp Rộng — ' + box(e, q)); CAD.curDoc = d;
  }
  { const q = new CAD.Doc(); CAD.curDoc = q; CAD.DXF.load(q, only); const A = q.blocks.PHONG.dyn.ag.acts, m = A.find((x) => x.t === 'move'), s = A.find((x) => x.t === 'scale'); ok(m.ka && m.ka[0] === s.k && !m.prm.length, 'ghi và đọc lại: Move kéo theo tâm phóng'); near((s.bp ? s.bp.x : 0) + (s.off ? s.off.x : 0), 100, 'tâm phóng độc lập'); CAD.curDoc = d; }
  // khối *U có nét lệch bên trong dù khung bao vẫn vậy: giữ hình của AutoCAD, không nhận giá trị
  { const t = only.replace(/\r/g, ''), n = t.split(/\n *10\n0(?:\.0)?\n *20\n0(?:\.0)?\n *30\n0(?:\.0)?\n *11\n90(?:\.0)?\n *21\n0(?:\.0)?\n/).length - 1; ok(n >= 1, 'tìm thấy nét giữa trong *U ' + n);
    const q = new CAD.Doc(); CAD.curDoc = q; CAD.DXF.load(q, t.replace(/(\n *10\n0(?:\.0)?\n *20\n)0(?:\.0)?(\n *30\n0(?:\.0)?\n *11\n90(?:\.0)?\n *21\n)0(?:\.0)?\n/g, '$17.0$27.0\n')); const e = q.model.filter((x) => x.type === 'insert')[1]; ok(e.name[0] === '*' && segs(e, q).includes('0 7 90 7'), 'nét bên trong lệch: giữ khối *U — ' + e.name + ' ' + segs(e, q)); }
  CAD.curDoc = null;
}

/* ---------- Đo bán kính, đường kính, góc của đối tượng trong khối; khối rất lớn vẽ bằng GPU ---------- */
console.log('— Đo kích thước trong khối; khối lớn');
{
  const P = (x, y) => ({ x, y }), d = new CAD.Doc(); CAD.curDoc = d; const L0 = { layer: '0', color: 'BYLAYER', lt: 'BYLAYER', lw: -1 };
  d.blocks.TRONG = { name: 'TRONG', base: P(0, 0), ents: [Object.assign({ type: 'circle', c: P(0, 0), r: 4 }, L0)] };
  d.blocks.MAY = { name: 'MAY', base: P(0, 0), ents: [Object.assign({ type: 'circle', c: P(0, 0), r: 10 }, L0), Object.assign({ type: 'arc', c: P(50, 0), r: 5, a1: 0, a2: Math.PI }, L0), Object.assign({ type: 'line', p1: P(-20, -30), p2: P(80, -30) }, L0), Object.assign({ type: 'line', p1: P(-20, -30), p2: P(30, 20) }, L0),
    Object.assign({ type: 'ellipse', c: P(100, 0), maj: P(8, 0), ratio: 1 - 1e-9, t1: 0, t2: 2 * Math.PI }, L0), Object.assign({ type: 'ellipse', c: P(130, 0), maj: P(8, 0), ratio: 0.5, t1: 0, t2: 2 * Math.PI }, L0),
    Object.assign({ type: 'pline', pts: [{ x: 0, y: 50, b: 0 }, { x: 20, y: 50, b: 1 }, { x: 20, y: 62, b: 0 }, { x: 0, y: 62, b: 0 }], closed: false }, L0), Object.assign({ type: 'insert', name: 'TRONG', p: P(0, 0), sx: 1, sy: 1, rot: 0 }, L0)] }; d.blockVer++;
  const e = d.add({ type: 'insert', layer: '0', name: 'MAY', p: P(1000, 0), sx: 2, sy: 2, rot: Math.PI / 2 }); const W = (x, y) => P(1000 - 2 * y, 2 * x); // điểm trong khối → bản vẽ
  const last = () => d.model[d.model.length - 1], dim = (cmd, x, y) => { const n = d.model.length; run(d, cmd, [{ id: e.id, pt: W(x, y) }, W(x + 30, y + 30)]); return d.model.length > n ? last() : null; };
  let k = dim('DIMRADIUS', 10, 0); ok(k && k.dt === 'radius', 'DIMRADIUS: đường tròn trong khối'); near(k.r, 20, 'bán kính theo tỉ lệ khối'); near(k.c.x, 1000, 'tâm');
  k = dim('DIMDIAMETER', 50, 5); near(E.dimValue(k), 20, 'DIMDIAMETER: cung trong khối'); near(k.c.y, 100, 'tâm cung');
  k = dim('DIMRADIUS', 4, 0); near(k.r, 8, 'đường tròn trong khối lồng'); k = dim('DIMDIAMETER', 108, 0); near(E.dimValue(k), 32, 'elip tròn', 1e-6);
  k = dim('DIMRADIUS', 26, 56); near(k.r, 12, 'đoạn cung của đa tuyến'); k = dim('DIMRADIUS', 138, 0); ok(!k || G.dist(k.c, W(130, 0)) > 1, 'elip dẹt: không phải đường tròn');
  { const n = d.model.length; run(d, 'DIMANGULAR', [{ id: e.id, pt: W(60, -30) }, { id: e.id, pt: W(20, 10) }, W(20, -20)]); ok(d.model.length === n + 1 && last().dt === 'angular', 'DIMANGULAR: hai cạnh của cùng một khối'); near(E.dimValue(last()), 45, 'góc 45°', 1e-6); }
  { const n = d.model.length; run(d, 'DIMANGULAR', [{ id: e.id, pt: W(50, 5) }, W(50, 20)]); near(d.model.length > n ? E.dimValue(last()) : 0, 180, 'góc của cung trong khối', 1e-6); }
  { const n = d.model.length; run(d, 'DIMLINEAR', ['Object', { id: e.id, pt: W(60, -30) }, P(1200, 50)]); near(d.model.length > n ? E.dimValue(last()) : 0, 200, 'DIMLINEAR Object: đoạn thẳng trong khối'); }
  ok(CAD.Blocks.nearChild(e, W(10.2, 0), d, (x) => x.type === 'circle', 1).x.r === 20 && !CAD.Blocks.nearChild(e, W(14, 3), d, (x) => x.type === 'circle', 1), 'chọn đối tượng con trong dung sai');
  const sp = (r0, n) => { const ctrl = []; for (let i = 0; i <= n; i++) { const a = Math.PI * i / n; ctrl.push(P(r0 * Math.cos(a), r0 * Math.sin(a))); } return { type: 'spline', deg: 1, ctrl, knots: [0, ...Array.from({ length: n + 1 }, (_, i) => i), n] }; };
  const cs = CAD.Curves.asCircle(sp(10, 200)); ok(cs && Math.abs(cs.r - 10) < 0.01 && Math.abs(G.sweep(cs.a1, cs.a2) - Math.PI) < 1e-3, 'spline nằm trên đường tròn'); ok(!CAD.Curves.asCircle({ type: 'spline', deg: 1, ctrl: [P(0, 0), P(5, 1), P(9, 7), P(20, 0)], knots: [0, 0, 1, 2, 3, 3] }), 'spline tự do: không phải');
  // khối lớn: tính theo số nét trong khối
  const big = { name: 'BIG', base: P(0, 0), ents: [] }; for (let i = 0; i < 300; i++) big.ents.push(Object.assign({ type: 'line', p1: P(i, 0), p2: P(i, 9) }, L0)); big.ents.push(Object.assign({ type: 'point', p: P(5, 5) }, L0)); d.blocks.BIG = big; d.blockVer++;
  const b1 = d.add({ type: 'insert', layer: '0', name: 'BIG', p: P(0, 0), sx: 1, sy: 1, rot: 0 }); ok(CAD.GL.weight(d, [b1, e], 1e9) === 309 && CAD.GL.weight(d, [b1, b1, b1], 400) >= 400 && CAD.GL.heavy(d, d.model), 'số nét của khối, kể cả khối lồng');
  { const bk = new CAD.GL.GLLayer().baker(d, 0.1, 0, 0, () => 0, 0); ok(bk.one(b1) && bk.part.get(b1).length === 1 && bk.part.get(b1)[0].type === 'point' && bk.rec.get(b1).reduce((a, x) => a + x[2], 0) === 600, 'khối lớn: GPU nhận phần vẽ được, chỉ để lại đối tượng không vẽ được'); }
  { const g = new CAD.GL.GLLayer(), tot = (k) => [...k.bk.styles.values()].reduce((q, v) => q + v.n, 0), ix = CAD.Spatial.indexOf(d, d.model); for (let i = 0; i < 3000; i++) big.ents.push(Object.assign({ type: 'line', p1: P(i, 20), p2: P(i, 29) }, L0)); d.blockVer++;
    const A = g.beginBuild(d, d.model, 1, ix); g.stepBuild(A, Infinity); const B = g.beginBuild(d, d.model, 1, ix); let n = 0; const D = vm.runInContext('Date', ctx), now = D.now; let clk = 0; D.now = () => (clk += 1); try { while (!g.stepBuild(B, 3) && n < 1e4) n++; } finally { D.now = now; }
    ok(n > 10 && n < 1e4 && tot(A) === tot(B) && A.rest.length === B.rest.length && B.bk.part.get(b1).length === 1, 'dựng ngầm chia lát trong khối lớn: đủ nét như dựng một lần — ' + n); }
  CAD.curDoc = null;
}
{ // khối mẫu của Autodesk: đường phụ ẩn trong ràng buộc (Hex Head Bolt), bảng thuộc tính lái tham số XY có mảng (Parking)
  const P = (x, y) => ({ x, y }), B = CAD.Blocks, X = CAD.Cons, E = CAD.E, d = new CAD.Doc(); CAD.curDoc = d; const L = (bk, a, b, o) => Object.assign({ type: 'line', layer: '0', bk, p1: P(...a), p2: P(...b) }, o);
  const strip = (s) => s.replace(/1001\r?\nCADIQQ\r?\n(1000\r?\n.*\r?\n)+/g, ''), box = (e, q) => { const b = E.bbox(e, q); return [b.minx, b.miny, b.maxx, b.maxy].map((v) => +v.toFixed(3) + 0).join(' '); };
  // bulông: thân nằm ngang nhờ song song với trục phụ ẩn (mang số thẻ 54)
  d.blocks.BL = { name: 'BL', base: P(0, 0), ents: [L('a', [0, 0], [50, 0])], cg: [L('h2AD9', [-10, 3], [60, 3], { et: 54 })], cons: [{ k: 'par', r: [['a', 'c'], ['h2AD9', 'c']] }, { k: 'fix', r: [['a', 'a']] }, { k: 'fix', r: [['h2AD9', 'c']] }, { k: 'da', r: [['a', 'a'], ['a', 'b']], n: 'Dai', pos: P(25, 10) }],
    dyn: { cp: { vars: [{ n: 'Dai', x: '', v: 50, id: 1, t: 'dist', g: 2 }] } } };
  // ô đỗ: mảng theo tham số XY (điểm cuối ở phía Y âm), bảng nhãn + bề rộng, không bắt buộc khớp dòng
  d.blocks.OD = { name: 'OD', base: P(0, 0), ents: [L('a', [0, 0], [0, -5]), L('b', [3, 0], [3, -5])], dyn: { ag: { params: [{ id: 1, t: 'xy', p1: P(0, 0), p2: P(3, -5), name: 'XY', label: 'XY', lx: 'Rong', ly: 'Sau' }], acts: [{ t: 'array', pid: 1, px: 'EndXDelta', py: 'EndYDelta', gx: 3, gy: 5, sel: ['a', 'b'], keys: ['a', 'b'], prm: [] }] },
    cp: { vars: [{ n: 'SoO', x: '', v: '1 o', id: 26, t: 'text', u: 1 }], table: { cols: ['SoO', '@1.x'], rows: [['1 o', 3], ['2 o', 6], ['3 o', 9]], free: 1, name: 'Block Table1', gp: P(0, 0) } } }, cons: [{ k: 'ver', r: [['a', 'c']] }, { k: 'ver', r: [['b', 'c']] }] }; d.blockVer++;
  const e = d.add({ type: 'insert', layer: '0', name: 'BL', p: P(0, 0), sx: 1, sy: 1, rot: 0 }), o = d.add({ type: 'insert', layer: '0', name: 'OD', p: P(100, 0), sx: 1, sy: 1, rot: 0 }), row = (r, i) => { const R = B.cpRef(r, CAD.curDoc), T = R.def.dyn.cp.table; return B.setCp(r, CAD.curDoc, Object.fromEntries(T.cols.map((n, k) => [n, T.rows[i][k]]))); };
  ok(B.setCp(e, d, { Dai: 80 }) === null && box(e, d) === '0 0 80 0', 'giải theo đường phụ ẩn: ' + box(e, d)); ok(!B.dynEnts(d.blocks.BL, e, d).some((x) => x.bk === 'h2AD9') && E.prims(e, d).length === 1, 'đường phụ không hiện');
  { const hid = new Set(), A = B.resolvedEnts(e, d, hid); ok(A.length === 2 && hid.size === 1 && [...hid][0].et === 54, 'khối *U mang theo đường phụ ẩn'); }
  ok(row(o, 2) === null && box(o, d) === '100 -5 109 0' && B.cpRow(B.cpRef(o, d), o) === 2, 'chọn 3 ô: ' + box(o, d)); ok(B.colName(d.blocks.OD, '@1.x') === 'Rong' && B.colVals(B.cpRef(o, d), o)[1] === 9 && B.xySign(d.blocks.OD.dyn.ag.params[0], 'y') === -1, 'tên và giá trị cột lái tham số XY');
  B.keepPlace(o, d, () => { o.dyn = Object.assign({}, o.dyn, { gv: { 1: { x: 9, y: -11 } } }); }); ok(box(o, d) === '100 -10 109 0' && B.cpRow(B.cpRef(o, d), o) === 2, 'đổi chiều sâu: hai hàng, vẫn khớp dòng');
  B.keepPlace(o, d, () => { o.dyn = Object.assign({}, o.dyn, { gv: { 1: { x: 10, y: -11 } } }); }); ok(o.dyn.cv.SoO === 'Custom' && B.cpRow(B.cpRef(o, d), o) === -1 && box(o, d) === '100 -10 109 0', 'đổi lẻ bề rộng: nhãn thành Custom');
  { const q = E.clone(o); q.dyn = { gv: { 1: { x: 9, y: -3 } } }; ok(B.dynEnts(d.blocks.OD, q, d).length === 2, 'một chiều ngắn hơn bước: không lặp chiều nào (như AutoCAD)'); }
  ok(row(o, 1) === null, 'về dòng 2'); const want = [box(e, d), box(o, d)]; ok(want[1] === '100 -10 106 0', '2 cột × 2 hàng');
  // ghi rồi đọc lại: theo dữ liệu CADIQQ và chỉ theo dữ liệu AutoCAD
  const x = CAD.DXF.save(d, { version: 'AC1032' }), fs2 = [['DXF', x], ['DXF, đồ thị AutoCAD', strip(x)], ['DXF R12', CAD.DXF.save(d, { version: 'AC1009' })], ['DWG', CAD.DWG.write(d, { version: 'AC1032' })]];
  ok(/ACAD_BCONSTRUCTION\r?\n1070\r?\n1\r?\n/.test(x) && /UpdatedDistanceX/.test(x) && /305\r?\nSau\r?\n306\r?\nRong/.test(x.replace(/^ +/gm, '')), 'DXF: đánh dấu hình dựng, cột UpdatedDistanceX, nhãn hai trục');
  for (const [nm, s] of fs2) { const q = new CAD.Doc(); CAD.curDoc = q; CAD.DXF.load(q, s); const M = q.model.filter((z) => z.type === 'insert'), R = M.map((z) => B.cpRef(z, q)); ok(M.length === 2 && M.every((z, i) => box(z, q) === want[i]), nm + ': đúng hình — ' + M.map((z) => box(z, q)).join(' | '));
    ok(R.every(Boolean) && (R[0].def.cg || []).length === 1 && B.cpRow(R[1], M[1]) === 1, nm + ': còn đường phụ ẩn và bảng'); if (!R.every(Boolean)) continue;
    ok(B.setCp(M[0], q, { Dai: 65 }) === null && box(M[0], q) === '0 0 65 0' && row(M[1], 2) === null && box(M[1], q) === '100 -10 109 0', nm + ': đổi tiếp được — ' + box(M[0], q) + ' | ' + box(M[1], q)); }
  CAD.curDoc = d;
  // Block Editor: đường phụ hiện ra để sửa, lưu lại thì ẩn như cũ
  run(d, 'BEDIT', ['BL']); { const g = d.model.filter((z) => z.cst); ok(d.model.length === 2 && g.length === 1 && g[0].lt === 'DASHED', 'BEDIT hiện đường phụ'); } run(d, 'BCLOSE', ['Save']); ok(d.blocks.BL.ents.length === 1 && d.blocks.BL.cg.length === 1 && d.blocks.BL.cg[0].et === 54 && !('cst' in d.blocks.BL.cg[0]) && d.blocks.BL.cg[0].lt !== 'DASHED' && d.blocks.BL.cons.length === 4, 'lưu: đường phụ lại ẩn, còn đủ ràng buộc');
  run(d, 'BEDIT', ['OD']); run(d, 'BCLOSE', ['Save']); ok(d.blocks.OD.dyn.cp.table && d.blocks.OD.dyn.cp.table.cols.join() === 'SoO,@1.x', 'sửa khối: giữ cột lái tham số XY');
  run(d, 'BEDIT', ['BL']); d.remove(d.model.filter((z) => z.cst).map((z) => z.id)); run(d, 'BCLOSE', ['Save']); ok(!d.blocks.BL.cg && !d.blocks.BL.cons.some((c) => c.k === 'par'), 'xoá đường phụ: bỏ ràng buộc theo nó'); CAD.curDoc = null;
}
console.log('— PEDIT sửa đỉnh, Fit/Spline; FILL; FILLET với đường cong; SPLINEDIT');
{ // số đối chiếu lấy từ AutoCAD 2027 (accoreconsole)
  const CV = CAD.Curves, pts = (...L) => L.map(([x, y, b]) => ({ x, y, b: b || 0 })), A = () => pts([0, 0], [10, 5], [20, 0], [30, 12], [35, -3]), V = CAD.Commands.vars;
  const same = (P, T, msg, tol = 1e-8) => ok(P.length === T.length && P.every((p, i) => Math.abs(p.x - T[i][0]) < tol && Math.abs(p.y - T[i][1]) < tol && Math.abs((p.b || 0) - (T[i][2] || 0)) < tol), msg + ' ' + JSON.stringify(P.map((p) => [p.x, p.y, p.b])).slice(0, 200));
  const mkd = () => { const d = new CAD.Doc(); CAD.curDoc = d; return d; }, add = (d, P, o) => d.add(Object.assign({ type: 'pline', pts: P, closed: false }, o));
  const FO = [[0, 0, -0.1164338215], [4.442814491, 3.707867917, -0.1181407662], [10, 5, -0.2401593185], [15.103739375, 2.35508047, 0.255975096], [20, 0, 0.4660823065], [24.887525727, 6.487715002, -0.5298212161], [30, 12, -0.2815058983], [36.989222126, 6.110231762, -0.2749969793], [35, -3, 0]];
  const FC = [[0, 0, -0.0468732893], [5.979459179, 3.726579401, -0.0786188441], [10, 5, -0.3029361866], [14.868790024, 2.716908916, 0.27666001], [20, 0, 0.4768685779], [24.82639457, 6.647512393, -0.56617684], [30, 12, -0.2609631775], [35.574415615, 6.925313362, -0.1920916436], [35, -3, -0.3145299064], [5.777469895, -19.885749022, -0.6860042157]];
  let d = mkd(), e = add(d, A()); run(d, 'PEDIT', [[e.id], 'Fit', 'eXit']); same(e.pts, FO, 'PEDIT Fit đường hở như AutoCAD'); ok(CV.frameOf(e) && CV.frameOf(e).pts.length === 5, 'Fit giữ khung gốc');
  run(d, 'PEDIT', [[e.id], 'Close', 'eXit']); same(e.pts, FC, 'Fit đường kín như AutoCAD'); run(d, 'PEDIT', [[e.id], 'Decurve', 'eXit']); ok(!e.crv && e.closed && e.pts.length === 5 && e.pts.every((p) => !p.b), 'Decurve trả lại khung');
  e = add(d, pts([0, 0], [10, 0], [20, 0], [20, 10])); run(d, 'PEDIT', [[e.id], 'Fit', 'eXit']); same(e.pts, [[0, 0, 0], [10, 0, 0], [20, 0, 0.4142135624], [22.928932188, 2.928932188, 0.1989123674], [20, 10, 0]], 'Fit: đoạn thẳng hàng giữ thẳng');
  // Spline bậc 3 và bậc 2, bề rộng, khung 3 đỉnh
  e = add(d, pts([0, 0], [10, 5], [20, 0])); run(d, 'PEDIT', [[e.id], 'Spline', 'eXit']); ok(e.pts.length === 9, 'Spline: 8 đoạn mỗi nhịp'); near(e.pts[1].x, 3.3203125, 'spline 3 đỉnh x'); near(e.pts[1].y, 1.640625, 'spline 3 đỉnh y'); near(e.pts[4].y, 3.75, 'spline 3 đỉnh giữa');
  e = add(d, [{ x: 0, y: 0, b: 0, sw: 1, ew: 2 }, { x: 10, y: 0, b: 0, sw: 2, ew: 2 }, { x: 10, y: 10, b: 0 }], { closed: true }); run(d, 'PEDIT', [[e.id], 'Spline', 'eXit']); ok(e.pts.length === 24, 'Spline kín'); near(e.pts[0].x, 8.333333333, 'spline kín x'); near(e.pts[0].ew, 0.9520705747, 'bề rộng theo chiều dài', 1e-8); near(e.pts[12].sw, 0.4760352873, 'bề rộng giữa', 1e-8);
  V.splType = 5; e = add(d, A()); run(d, 'PEDIT', [[e.id], 'Spline', 'eXit']); ok(e.pts.length === 25 && e.crv.t === 5, 'SPLINETYPE 5'); V.splType = 6;
  // grip của đường làm cong nằm ở khung; dời grip dựng lại; biến đổi giữ khung; sửa kiểu khác thì khung mất hiệu lực
  ok(E.grips(e, d).length === 5, 'grip ở đỉnh khung'); E.moveGrip(e, 1, { x: 10, y: 9 }, d); ok(CV.frameOf(e).pts[1].y === 9 && e.pts.length === 25, 'dời đỉnh khung');
  { const q = E.transform(E.clone(e), CAD.M.mirror({ x: 0, y: 0 }, { x: 3, y: 5 })); ok(CV.frameOf(q), 'lật gương giữ khung'); q.pts[3].x += 1; ok(!CV.frameOf(q), 'sửa điểm của đường cong: khung không còn dùng'); }
  // tiếp tuyến tại đỉnh rồi Fit
  e = add(d, A()); run(d, 'PEDIT', [[e.id], 'Edit', 'Next', 'Tangent', 90, 'eXit', 'Fit', 'eXit']); near(e.pts[0].b, -0.307522515, 'tiếp tuyến đỉnh 2', 1e-9); near(e.pts[1].x, 6.273220038, 'điểm nối hai cung', 1e-8); near(e.pts[2].b, -1.0257717791, 'cung sau đỉnh 2', 1e-8);
  // sửa từng đỉnh
  e = add(d, A()); run(d, 'PEDIT', [[e.id], 'Edit', 'Next', 'Insert', { x: 15, y: 9 }, 'Move', { x: 9, y: 6 }, 'Width', 1, 2, 'eXit', 'eXit']); ok(e.pts.length === 6 && e.pts[1].x === 9 && e.pts[2].x === 15 && e.pts[1].sw === 1 && e.pts[1].ew === 2 && !e.pts[0].sw, 'Edit vertex: thêm, dời, bề rộng');
  run(d, 'PEDIT', [[e.id], 'Edit', 'Next', 'Straighten', 'Next', 'Next', 'Go', 'eXit', 'eXit']); ok(e.pts.length === 5 && e.pts[2].x === 20, 'Straighten bỏ đỉnh ở giữa');
  { const n = d.model.length; e = add(d, A()); run(d, 'PEDIT', [[e.id], 'Edit', 'Next', 'Break', 'Next', 'Next', 'Go', 'eXit', 'eXit']); const o = d.model[d.model.length - 1]; ok(d.model.length === n + 2 && e.pts.length === 2 && o.pts.length === 2 && o.pts[0].x === 30, 'Break giữa hai đỉnh'); }
  { e = add(d, A(), { closed: true }); run(d, 'PEDIT', [[e.id], 'Edit', 'Next', 'Next', 'Break', 'Go', 'eXit', 'eXit']); const o = d.model[d.model.length - 1]; ok(!e.closed && e.pts.length === 3 && o.pts.length === 4 && o.pts[3].x === 0, 'Break đường kín'); }
  // SPLINE có tiếp tuyến
  const Q = pts([0, 0], [10, 5], [20, 0], [30, 12]);
  d = mkd(); run(d, 'SPLINE', [Q[0], 'Tangency', { x: 0, y: 5 }, Q[1], Q[2], Q[3], 'Tangency', { x: 35, y: 12 }]); let s = d.model[0]; ok(s && s.t0.y === -1 && s.t1.x === 1, 'SPLINE: hướng tiếp tuyến');
  const cmp = (L, T, msg) => ok(L.length === T.length && L.every((p, i) => Math.abs(p.x - T[i][0]) < 1e-8 && Math.abs(p.y - T[i][1]) < 1e-8), msg);
  const TAN = [[0, 0], [0, -3.726779962], [11.171699761, 11.897312074], [22.186757363, -8.426343009], [24.793166883, 12], [30, 12]]; cmp(s.ctrl, TAN, 'SPLINE có tiếp tuyến như AutoCAD'); near(s.knots[5], 22.360679775, 'nút theo dây cung', 1e-9);
  run(d, 'SPLINEDIT', [{ id: s.id, pt: Q[1] }, 'Reverse', 'eXit']); cmp(s.ctrl, TAN.slice().reverse(), 'SPLINEDIT Reverse'); ok(s.t0.x === -1 && s.t1.y === 1, 'Reverse đổi tiếp tuyến');
  run(d, 'SPLINEDIT', [{ id: s.id, pt: Q[1] }, 'Reverse', 'Fit', 'Tangents', { x: 5, y: 0 }, { x: 30, y: 7 }, 'eXit', 'eXit']); cmp(s.ctrl, [[0, 0], [-3.726779962, 0], [13.307876522, 10.599556966], [19.767793568, -9.441311083], [30, 17.206833117], [30, 12]], 'SPLINEDIT Tangents như AutoCAD');
  run(d, 'SPLINEDIT', [{ id: s.id, pt: Q[1] }, 'Fit', 'Tangents', null, null, 'eXit', 'Close', 'eXit']); cmp(s.ctrl, [[0, 0], [1.00707042817, 1.17127620251], [11.192943354, 9.412522646], [20.389170185, -6.569057444], [43.394845717, 28.135182294], [-2.910416114, -3.384967961], [0, 0]], 'SPLINEDIT Close như AutoCAD');
  run(d, 'SPLINEDIT', [{ id: s.id, pt: Q[1] }, 'Open', 'Fit', 'Add', Q[3], { x: 35, y: -3 }, null, 'eXit', 'eXit']); cmp(s.ctrl, [[0, 0], [3.294764517, 2.914147961], [9.884293551, 8.742443883], [21.863211667, -6.784998843], [31.074182911, 21.199893152], [33.686106813, 5.099224699], [35, -3]], 'SPLINEDIT Add như AutoCAD');
  run(d, 'SPLINEDIT', [{ id: s.id, pt: Q[1] }, 'Fit', 'Move', Q[2], { x: 21, y: 1 }, 'Delete', Q[1], 'eXit', 'eXit']); ok(s.fit.length === 4 && s.fit[1].x === 21, 'SPLINEDIT Move, Delete');
  { const a = CV.sPt(s, 17); run(d, 'SPLINEDIT', [{ id: s.id, pt: Q[1] }, 'Edit', 'Add', { x: 15, y: 3 }, 'eXit', 'eXit']); ok(!s.fit && G.eq(a, CV.sPt(s, 17), 1e-9) && s.knots.length === s.ctrl.length + 4, 'thêm đỉnh điều khiển: hình không đổi'); const n = s.ctrl.length; run(d, 'SPLINEDIT', [{ id: s.id, pt: Q[1] }, 'Edit', 'Weight', s.ctrl[2], 3, 'Delete', s.ctrl[3], 'eXit', 'eXit']); ok(s.w && s.w[2] === 3 && s.ctrl.length === n - 1 && s.w.length === n - 1 && s.knots.length === n + 3 && isFinite(CV.sPt(s, 17).x), 'trọng số, bỏ đỉnh điều khiển'); }
  run(d, 'SPLINEDIT', [{ id: s.id, pt: Q[1] }, 'Polyline', 10]); ok(d.model.length === 1 && d.model[0].type === 'pline' && d.model[0].pts.length > 20, 'SPLINEDIT Polyline');
  { e = add(d, A()); run(d, 'PEDIT', [[e.id], 'Spline', 'eXit']); const P = e.pts; run(d, 'SPLINE', ['Object', { id: e.id, pt: Q[1] }]); const o = d.model[d.model.length - 1]; ok(o.type === 'spline' && P.every((p) => E.hitDist(o, p) < 1e-7), 'SPLINE Object: đường làm cong thành spline thật'); }
  // FILLET với đường cong
  const sp = (...L) => Object.assign({ type: 'spline' }, CV.fitAcad(pts(...L), {})), ln = (a, b, c, g) => ({ type: 'line', p1: { x: a, y: b }, p2: { x: c, y: g } }), el = (a, b) => ({ type: 'ellipse', c: { x: 0, y: 0 }, maj: { x: 20, y: 0 }, ratio: 0.5, t1: a, t2: b });
  const fil = (R, a, pa, b, pb) => { const q = mkd(); q.add(a); q.add(b); V.filletR = R; const m = run(q, 'FILLET', [{ id: a.id, pt: { x: pa[0], y: pa[1] } }, { id: b.id, pt: { x: pb[0], y: pb[1] } }]); V.filletR = 0; return { q, a, b, arc: q.model.find((x) => x.type === 'arc' && x !== a && x !== b), m }; };
  { const r = fil(1.5, sp([0, 0], [10, 5], [20, 0], [30, 12]), [10, 5], ln(15, -10, 15, 20), [15, 15]); near(r.arc.c.x, 13.5, 'FILLET spline–đường: tâm', 1e-8); near(r.arc.c.y, 5.246747863, 'tâm y', 1e-8); near(r.arc.a1, 4.2096286314, 'góc đầu', 1e-8); near(r.b.p1.y, 5.246747863, 'đường được cắt', 1e-8); cmp(r.a.ctrl, [[0, 0], [3.281206981, 2.795040789], [7.440125713, 6.33774552], [11.850274856, 4.442089827], [12.777230785, 3.932364105]], 'spline được cắt như AutoCAD'); ok(!r.a.fit && r.a.kp === undefined, 'cắt xong bỏ điểm đi qua'); }
  { const r = fil(1.5, sp([0, 0], [10, 5], [20, 0], [30, 12]), [10, 5], sp([15, -10], [14, 3], [17, 20]), [17, 20]); near(r.arc.c.x, 12.663476818, 'FILLET hai spline', 1e-8); near(r.arc.a2, 6.1924471382, 'góc cuối', 1e-8); }
  { const r = fil(3, sp([0, 0], [10, 5], [20, 0]), [10, 5], ln(30, -10, 30, 20), [30, 15]); near(r.arc.c.x, 27, 'FILLET kéo dài spline', 1e-8); near(r.arc.c.y, -1.5, 'kéo dài y', 1e-8); near(r.a.knots[r.a.knots.length - 1], 28.1744565165, 'nút phần kéo dài', 1e-8); }
  { const r = fil(0, sp([0, 0], [10, 5], [20, 0], [30, 12]), [10, 5], ln(15, -10, 15, 20), [15, 15]); ok(!r.arc, 'R = 0 không có cung'); near(r.b.p1.y, 2.557788432, 'R = 0: cắt tới giao điểm', 1e-8); }
  { const r = fil(0, el(1.2, 3), [0, 10], ln(15, 8, 15, 20), [15, 15]); near(r.a.t1, 0.7227342478, 'R = 0: kéo dài cung elip', 1e-8); near(r.b.p1.y, 6.614378278, 'kéo dài đường', 1e-8); }
  { const r = fil(2, el(0, Math.PI), [-10, 8.66], ln(5, 15, 5, 30), [5, 20]); near(r.a.t1, 1.4275019113, 'FILLET elip–đường', 1e-8); near(r.arc.c.y, 11.892324914, 'tâm', 1e-8); }
  { const r = fil(2, { type: 'arc', c: { x: 0, y: 0 }, r: 10, a1: 0, a2: Math.PI }, [-7.07, 7.07], ln(5, -20, 5, 30), [5, 20]); near(r.a.a1, 1.3181160717, 'FILLET cung–đường', 1e-8); near(r.arc.c.y, 11.618950039, 'tâm', 1e-8); }
  { const r = fil(2, { type: 'circle', c: { x: 0, y: 0 }, r: 10 }, [-7.07, 7.07], ln(5, -20, 5, 30), [5, 20]); ok(r.a.type === 'circle' && r.arc, 'đường tròn giữ nguyên'); near(r.b.p1.y, 11.618950039, 'đường được cắt', 1e-8); }
  { const r = fil(1.5, { type: 'pline', closed: false, pts: pts([15, 20], [15, -10]) }, [15, 15], sp([0, 0], [10, 5], [20, 0], [30, 12]), [10, 5]); near(r.a.pts[1].y, 5.246747863, 'FILLET đa tuyến–spline', 1e-8); }
  { const r = fil(0, ln(0, 0, 10, 0), [5, 0], { type: 'circle', c: { x: 0, y: 50 }, r: 5 }, [5, 50]); ok(!r.arc && r.m.join().includes('Không bo được'), 'không có giao: báo lỗi, giữ nguyên'); }
  // ghi / đọc: DXF R12, DXF 2018, DWG
  d = mkd(); const o1 = add(d, [{ x: 0, y: 0, b: 0, sw: 1, ew: 2 }, { x: 10, y: 5, b: 0, sw: 2, ew: 2, tn: Math.PI / 2 }, { x: 20, y: 0, b: 0 }, { x: 30, y: 12, b: 0 }], { color: 3 }), o2 = add(d, A(), { closed: true }), o3 = add(d, A()); run(d, 'PEDIT', [[o1.id, o2.id], 'Fit', 'eXit']); run(d, 'PEDIT', [[o3.id], 'Spline', 'eXit']);
  d.add(Object.assign({ type: 'spline' }, CV.fitAcad(Q, { t0: { x: 0, y: -1 }, t1: { x: 1, y: 0 } }))); d.add(Object.assign({ type: 'spline' }, CV.fitAcad(Q, { kp: 1 }))); d.add(Object.assign({ type: 'spline' }, CV.fitAcad(Q, { closed: true }))); run(d, 'FILL', ['OFF']); ok(d.fillmode === 0 && !d.isVisible({ type: 'hatch', layer: '0' }) && d.isVisible({ type: 'hatch', wipe: true, layer: '0' }), 'FILL OFF: mặt cắt ẩn, vùng che vẫn hiện');
  const chk = (raw, tag) => { const q = new CAD.Doc(); CAD.DXF.load(q, raw); const M = q.model; const c = M.map((x) => (x.type === 'pline' ? CV.frameOf(x) : null));
    ok(q.fillmode === 0, tag + ': FILLMODE'); ok(M.length === 6 && c[0] && c[0].k === 'fit' && c[0].pts.length === 4 && Math.abs(c[0].pts[1].tn - Math.PI / 2) < 1e-9 && c[0].pts[0].ew === 2 && M[0].color === 3 && c[1] && M[1].closed && c[2] && c[2].k === 'spl' && c[2].pts.length === 5, tag + ': giữ khung Fit/Spline ' + JSON.stringify(c.map((x) => x && x.k)));
    ok(M[3] && M[3].t0 && Math.abs(M[3].t0.y + 1) < 1e-9 && M[3].kp === 0 && M[4].kp === 1 && M[4].fit && M[5].closed && M[5].fit.length === 4 && M[5].kp === 0, tag + ': tiếp tuyến, cách chia tham số của spline ' + JSON.stringify([M[3], M[4], M[5]].map((x) => x && [x.kp, x.t0, x.closed, x.fit && x.fit.length])));
    ok(M.every((x, i) => x.type !== 'spline' || x.ctrl.every((p, j) => G.dist(p, d.model[i].ctrl[j]) < 1e-6)), tag + ': hình spline không đổi'); };
  chk(CAD.DXF.save(d), 'DXF R12'); chk(CAD.DXF.save(d, { version: 'R2018' }), 'DXF 2018'); for (const v of ['AC1015', 'AC1018', 'AC1024', 'AC1027', 'AC1032']) { const q = v < 'AC1027' ? 1 : 0; if (!q) chk(CAD.DWG.write(d, { version: v }), 'DWG ' + v); else { const z = new CAD.Doc(); CAD.DXF.load(z, CAD.DWG.write(d, { version: v })); ok(z.fillmode === 0 && [0, 1, 2].every((i) => CV.frameOf(z.model[i])) && z.model[3].t0 && z.model.length === 6, 'DWG ' + v + ': khung, tiếp tuyến'); } }
  run(d, 'FILL', ['ON']); ok(d.fillmode === undefined, 'FILL ON');
}

console.log('— JOIN thành spline, BLEND, PEDIT Join, SPLFRAME');
{ // số đối chiếu lấy từ AutoCAD 2027 (accoreconsole)
  const CV = CAD.Curves, P = (L) => L.map(([x, y, b]) => ({ x, y, b: b || 0 })), sp = (...L) => ({ type: 'spline', ...CV.fitAcad(P(L), {}) }), ln = (a, b, c, g) => ({ type: 'line', p1: { x: a, y: b }, p2: { x: c, y: g } }), pl = (...L) => ({ type: 'pline', pts: P(L), closed: false }), arc = (x, y, r, a, b) => ({ type: 'arc', c: { x, y }, r, a1: a, a2: b }), PI = Math.PI;
  const el = (cx, a, b) => ({ type: 'ellipse', c: { x: cx, y: 0 }, maj: { x: 10, y: 0 }, ratio: 0.5, t1: a, t2: b }), mk = (...L) => { const d = new CAD.Doc(); CAD.curDoc = d; L.forEach((e) => d.add(e)); return d; }, ids = (d) => d.model.map((e) => e.id);
  const xy = (L, T, msg, tol = 1e-8) => ok(L.length === T.length && L.every((p, i) => Math.abs(p.x - T[i][0]) < tol && Math.abs(p.y - T[i][1]) < tol), msg + ' ' + JSON.stringify(L).slice(0, 160)), join = (...L) => { const d = mk(...L); const m = run(d, 'JOIN', [], ids(d)); return { d, e: d.model[0], n: d.model.length, m }; }, S = () => sp([0, 0], [10, 5], [20, 0]);
  { const { e, n, d, m } = join(S(), sp([35, -3], [30, 12], [20, 0])); ok(n === 1 && e.type === 'spline' && !e.fit && !e.w, 'JOIN hai spline (cái sau ngược chiều)'); ok(m.includes('Đã nối 2 đối tượng thành 0 đa tuyến, 1 spline.'), 'thông báo có số lượng ' + m.join('|')); xy(e.ctrl, [[0, 0], [3.333333333, 2.5], [10, 7.5], [16.666666667, 2.5], [20, 0], [23.752469358, 6.221336082], [31.303264798, 18.74003554], [33.762775981, 4.2759591], [35, -3]], 'đỉnh điều khiển như AutoCAD'); near(e.knots[12], 53.7925674277, 'nút cuối', 1e-9); d.undo(); ok(d.model.length === 2 && d.model.every((x) => x.fit), 'Undo JOIN'); }
  { const { e } = join(S(), arc(15, 0, 5, 0, 100 * PI / 180)); ok(e.ctrl.length === 11 && e.knots.length === 15, 'spline + cung 100° chia 2 đoạn'); near(e.w[5], 0.9375385247, 'trọng số', 1e-9); near(e.ctrl[7].x, 18.213938048, 'đỉnh giữa cung', 1e-8); near(e.knots[14], 24.106009027, 'nút theo góc', 1e-8); ok([10, 40, 70, 99].every((g) => E.hitDist(e, G.polar({ x: 15, y: 0 }, g * PI / 180, 5)) < 1e-9), 'hình cung giữ đúng'); }
  { const { e } = join(S(), el(30, 0, PI)); xy(e.ctrl.slice(5), [[20, 2.928932188], [24.142135624, 5], [30, 5], [35.857864376, 5], [40, 2.928932188], [40, 0]], 'spline + cung elip'); }
  { const { e } = join(S(), pl([20, 0], [30, 0, 1], [30, 10]), ln(0, 0, -9, 2)); ok(e.ctrl.length === 17 && e.ctrl[0].x === -9 && e.ctrl[16].y === 10, 'nối cả hai đầu, giữ chiều đối tượng đầu'); near(e.knots[4], 1, 'đoạn thẳng dài 1 đơn vị tham số'); }
  { const a = S(), b = ln(30, 5, 40, 15), c = CV.blend(CV.endInfo(a, { x: 20, y: 0 }), CV.endInfo(b, { x: 31, y: 6 }), true); const { e, n } = join(a, c, b); ok(n === 1 && e.deg === 5 && e.ctrl.length === 19 && e.knots.length === 25, 'nâng lên bậc 5'); xy(e.ctrl.slice(1, 6), [[2, 1.5], [4, 3], [6, 4.25], [10, 5.75], [14, 4.25]], 'đỉnh sau nâng bậc'); ok([[3, 0], [15, 0]].every(([u]) => G.eq(CV.sPt(e, u), CV.sPt(S(), u), 1e-9)), 'nâng bậc không đổi hình'); }
  { const { e, n } = join(S(), sp([20, 0], [10, -8], [0, 0])); ok(n === 1 && CV.sClosedGeom(e), 'JOIN thành spline kín'); }
  { const { n, m } = join(S(), ln(20.1, 0, 30, 0)); ok(n === 2 && m.join().includes('PEDIT Join'), 'hở: không nối, có gợi ý'); }
  { const { e, n } = join(ln(0, 0, 10, 0), ln(15, 0, 25, 0), ln(40, 0, 30, 0)); ok(n === 1 && e.type === 'line' && e.p1.x === 0 && e.p2.x === 40, 'đoạn thẳng hàng: gộp, lấp khoảng hở'); }
  { const { e, n } = join(arc(0, 0, 10, PI, 1.5 * PI), arc(0, 0, 10, 0, PI / 2)); ok(n === 1 && e.type === 'arc', 'hai cung cùng đường tròn'); near(e.a1, PI, 'góc đầu của cung chọn trước'); near(e.a2, PI / 2, 'góc cuối'); const r = join(arc(0, 0, 10, 0, PI), arc(0, 0, 10, PI, 0)); ok(r.n === 1 && r.e.type === 'circle', 'hai nửa vòng thành đường tròn'); }
  { const a = el(0, 0, 1), { e, n } = join(a, el(0, 2, 3)); ok(n === 1 && e.type === 'ellipse' && e.t1 === 0 && Math.abs(e.t2 - 3) < 1e-12, 'hai cung elip'); const d = mk(arc(0, 0, 5, 0, 1)); run(d, 'JOIN', ['cLose'], ids(d)); ok(d.model[0].type === 'circle', 'JOIN Close: cung thành đường tròn'); }
  { const { e, n } = join(ln(0, 0, 10, 0), ln(0, 0, -5, 3), arc(15, 0, 5, 0, PI)); ok(n === 1 && e.type === 'pline' && e.pts.map((p) => p.x).join() === '-5,0,10,20' && Math.abs(e.pts[2].b + 1) < 1e-12, 'đoạn, cung: đa tuyến đúng thứ tự'); const r = join(ln(0, 0, 10, 0), ln(10, 0, 10, 9), ln(50, 0, 60, 0), ln(60, 0, 60, 9), ln(90, 0, 99, 5)); ok(r.n === 3 && r.d.model.filter((x) => x.type === 'pline').length === 2, 'hai chuỗi rời: hai đa tuyến, đoạn lẻ giữ nguyên'); }
  // BLEND
  const V = CAD.Commands.vars, blend = (con, a, pa, b, pb) => { const d = mk(a, b); V.blendCon = 'Tangent'; run(d, 'BLEND', ['CONtinuity', con, { id: a.id, pt: { x: pa[0], y: pa[1] } }, { id: b.id, pt: { x: pb[0], y: pb[1] } }]); return d.model[2]; };
  { const e = blend('Tangent', ln(0, 0, 10, 0), [9, 0], ln(20, 5, 30, 15), [21, 6]); xy(e.ctrl, [[10, 0], [13.726779962, 0], [17.364768617, 2.364768617], [20, 5]], 'BLEND Tangent'); near(e.knots[7], 11.1803398875, 'nút = khoảng cách', 1e-9); }
  { const e = blend('Smooth', arc(5, 0, 5, 0, PI), [9.9, 1], ln(20, 5, 30, 15), [21, 6]); ok(e.deg === 5, 'Smooth bậc 5'); xy(e.ctrl, [[10, 0], [10, -2.236067977], [8.75, -2.116826857], [15.35772336, 0.35772336], [18.41886117, 3.41886117], [20, 5]], 'BLEND Smooth nối cung'); const [a, b] = CV.sD12(e, 0); near(Math.abs(a.x * b.y - a.y * b.x) / Math.hypot(a.x, a.y) ** 3, 0.2, 'độ cong liền với cung', 1e-9); }
  { const e = blend('Smooth', { type: 'ellipse', c: { x: 0, y: 0 }, maj: { x: 20, y: 0 }, ratio: 0.5, t1: 1, t2: 3 }, [-19.8, 1.4], ln(-30, -10, -40, -10), [-31, -10]); xy(e.ctrl.slice(1, 4), [[-20.639108354, -1.532604813], [-19.669586083, -5.963936785], [-23.495427267, -10]], 'BLEND Smooth nối cung elip'); }
  { const e = blend('Tangent', pl([0, 0], [10, 0], [10, 10]), [10, 9], ln(20, 25, 30, 25), [21, 25]); xy(e.ctrl.slice(1, 3), [[10, 16.009252126], [13.990747874, 25]], 'BLEND nối đa tuyến'); const s = S(), d = mk(s); V.blendCon = 'Tangent'; run(d, 'BLEND', [{ id: s.id, pt: { x: 0.5, y: 0.4 } }, { id: s.id, pt: { x: 19.5, y: 0.4 } }]); xy(d.model[1].ctrl.slice(1, 3), [[-5.333333333, -4], [25.333333333, -4]], 'BLEND hai đầu của cùng một spline'); }
  { const a = ln(0, 0, 10, 0), b = ln(10, 0, 20, 5), d = mk(a, b); const m = run(d, 'BLEND', [{ id: a.id, pt: { x: 9, y: 0 } }, { id: b.id, pt: { x: 11, y: 0.5 } }]); ok(d.model.length === 2 && m.join().includes('JOIN'), 'hai đầu trùng nhau: báo'); }
  { const r = S(); r.w = r.ctrl.map((_, i) => 1 + i * 0.3); const [a, b] = CV.sD12(r, 7), h = 1e-4, f = (u) => CV.sPt(r, u); near(a.x, (f(7 + h).x - f(7 - h).x) / 2 / h, 'đạo hàm NURBS', 1e-6); near(b.y, (f(7 + h).y - 2 * f(7).y + f(7 - h).y) / h / h, 'đạo hàm bậc hai NURBS', 1e-5); const q = CV.elevate(r); ok(q.deg === 4 && [1, 7, 15, 22].every((u) => G.eq(CV.sPt(q, u), f(u), 1e-9)), 'nâng bậc NURBS'); }
  // PEDIT Join
  const pj = (type, fz, ...L) => { const d = mk(...L); V.joinType = 'Extend'; const m = run(d, 'PEDIT', ['Yes', 'Join', 'Jointype', type, fz, 'eXit'], ids(d)); return { d, e: d.model[0], n: d.model.length, m }; }, A = () => ln(0, 0, 10, 0), B = () => ln(11, 1, 20, 5);
  { const { e, n } = pj('Extend', 2.5, A(), B()); ok(n === 1, 'PEDIT Join Extend'); xy(e.pts, [[0, 0], [8.75, 0], [20, 5]], 'tới giao điểm'); ok(pj('Extend', 2, A(), B()).n === 2, 'vượt dung sai: không nối'); }
  { const { e, n } = pj('Both', 2, A(), B()); ok(n === 1, 'Both: thêm đoạn khi không kéo dài được'); xy(e.pts, [[0, 0], [10, 0], [11, 1], [20, 5]], 'Both'); xy(pj('Add', 2, A(), ln(9, -1, 9, 10)).e.pts, [[0, 0], [10, 0], [9, -1], [9, 10]], 'Add'); }
  { const { e } = pj('Extend', 3, A(), CV && arc(8.291666667, 5.833333333, 1, 0, 1)); ok(e.type === 'pline', 'đổi cung thành đa tuyến'); const a = arc(15.5, 0.5, Math.hypot(4.5, 0.5), Math.atan2(0.5, 4.5), PI - Math.atan2(0.5, 4.5)), r = pj('Extend', 3, A(), a); ok(r.n === 1 && r.e.pts.length === 3 && Math.abs(r.e.pts[1].y) < 1e-12 && Math.abs(r.e.pts[1].x - 11) < 1e-9 && Math.abs(r.e.pts[1].b + 1) < 1e-9, 'Extend với cung: kéo dài theo đường tròn ' + JSON.stringify(r.e.pts)); }
  { const { e, n } = pj('Extend', 2, A(), ln(10, 1, 10, 10), ln(9, 10, 0, 0.5)); ok(n === 1 && e.closed && e.pts.length === 3, 'khép vòng theo dung sai'); ok(e.pts.some((p) => Math.abs(p.y - 11.055555556) < 1e-8) && e.pts.some((p) => Math.abs(p.x + 0.473684211) < 1e-8), 'đỉnh ở các giao điểm'); }
  { const w = pl([0, 0], [10, 0]); E.PW.set(w.pts[0], 1, 1); V.joinFuzz = 0; const d = mk(w, pl([11, 1], [20, 5])); run(d, 'PEDIT', ['Join', 'Jointype', 'Add', 2, 'Undo', 'eXit'], ids(d)); ok(d.model.length === 2, 'Undo trong PEDIT trả lại hai đường'); run(d, 'PEDIT', ['Join', 2, 'eXit'], ids(d)); const q = d.model[0].pts; ok(d.model.length === 1 && q[1].sw === 1 && q[1].ew === 1 && !q[2].sw, 'đoạn nối giữ bề rộng'); }
  { const a = pl([0, 0], [10, 5], [20, 0]), b = ln(30, 0, 20, 0), d = mk(a, b); run(d, 'PEDIT', [[a.id], 'Spline', 'Join', [b.id], 'eXit']); xy(d.model[0].pts, [[0, 0], [10, 5], [20, 0], [30, 0]], 'Join vào đường làm cong: về khung như AutoCAD'); ok(d.model.length === 1 && !d.model[0].crv, 'bỏ làm cong'); }
  { const s = S(), d = mk(s); run(d, 'PEDIT', ['Yes', 2, 'Close', 'eXit'], [s.id]); ok(d.model[0].type === 'pline' && d.model[0].closed && d.model[0].pts.length === 7, 'PEDIT đổi spline thành đa tuyến'); }
  // SPLFRAME
  { const a = pl([0, 0], [10, 5], [20, 0]), d = mk(a); ok(!d.splframe, 'SPLFRAME mặc định 0'); run(d, 'SPLFRAME', [1]); ok(d.splframe === 1, 'SPLFRAME 1'); d.undo(); ok(!d.splframe, 'Undo SPLFRAME'); d.redo(); ok(d.splframe === 1, 'Redo');
    for (const [t, raw] of [['R12', CAD.DXF.save(d)], ['2018', CAD.DXF.save(d, { version: 'R2018' })], ...['AC1015', 'AC1018', 'AC1024', 'AC1027', 'AC1032'].map((v) => [v, CAD.DWG.write(d, { version: v })])]) { const q = new CAD.Doc(); CAD.DXF.load(q, raw); ok(q.splframe === 1 && q.fillmode === undefined, 'SPLFRAME qua ' + t); } run(d, 'SPLFRAME', [0]); const q = new CAD.Doc(); CAD.DXF.load(q, CAD.DWG.write(d, { version: 'AC1032' })); ok(!q.splframe, 'SPLFRAME 0 qua DWG'); const j = new CAD.Doc(); d.splframe = 1; j.load(JSON.parse(d.state())); ok(j.splframe === 1, 'lưu phiên'); }
}

console.log('— Lưu DWG: khung nhìn của layout khi có nhóm đối tượng');
{ // nhóm (GROUP) đặt trước handle cho đối tượng: khung nhìn cả tờ giấy vẫn phải đứng đầu, không lẫn với khung nhìn thật
  const d = new CAD.Doc(); CAD.curDoc = d; const mk = (n, x) => { const L = { name: n, paper: 'A3', orient: 'L', w: 420, h: 297, ents: [] }; L.ents = [{ type: 'line', p1: { x: 1, y: 1 }, p2: { x: 5, y: 5 }, layer: '0' }, { type: 'vport', p: { x, y: 100 }, w: 120, h: 80, vc: { x: 500, y: 300 }, scale: 0.1, layer: '0' }, { type: 'line', p1: { x: 2, y: 1 }, p2: { x: 5, y: 9 }, layer: '0' }].map((e) => ({ color: 'BYLAYER', lt: 'BYLAYER', lw: -1, ...e, id: d.nextId++ })); return L; };
  d.layouts = [mk('L1', 90), mk('L2', 140), mk('L3', 190)]; d.add({ type: 'line', p1: { x: 0, y: 0 }, p2: { x: 9, y: 9 } }); const all = d.layouts.flatMap((L) => L.ents); CAD.Syms.addGroup(d, 'NHOM', all.map((e) => e.id));
  for (const v of ['AC1015', 'AC1018', 'AC1024', 'AC1027', 'AC1032']) { const w = CAD.DWG.write(d, { version: v }), bad = CAD.DWG.verify(d, w); ok(!bad.length, v + ': đọc lại khớp ' + bad.join('; ')); const q = new CAD.Doc(); CAD.DXF.load(q, w); ok(q.layouts.map((L) => L.ents.filter((e) => e.type === 'vport').map((e) => Math.round(e.p.x)).join()).join('|') === '90|140|190', v + ': đúng khung nhìn thật'); if (v !== 'AC1015') ok(q.layouts.every((L) => L.ents.map((e) => e.type).join() === 'line,vport,line'), v + ': giữ thứ tự đối tượng'); }
}

console.log('— Chữ MTEXT theo từng đoạn, cao độ khi cắt trước/sau, màu và biến riêng của kích thước, mũi tên và đường cong LEADER');
{
  const P = (x, y) => ({ x, y }), nr = (a, b, t = 1e-6) => Math.abs(a - b) <= t, at = (p, x, y, t = 1e-3) => nr(p.x, x, t) && nr(p.y, y, t), std = { layer: '0', color: 'BYLAYER', lt: 'BYLAYER', lw: -1 };
  const VERS = ['AC1015', 'AC1018', 'AC1027', 'AC1032', 'dxf'], rt = (d, v) => { const q = new CAD.Doc(); CAD.DXF.load(q, v === 'dxf' ? CAD.DXF.save(d, { version: 'R2018' }) : v === 'R12' ? CAD.DXF.save(d) : CAD.DWG.write(d, { version: v })); CAD.curDoc = q; return q; };
  { // MTEXT
    const d = new CAD.Doc(); CAD.curDoc = d; const mk = (s, p, w = 0) => { return d.get(d.add(Object.assign({ type: 'text', p: P(0, 100), h: 3, rot: 0, ha: 0, va: 3, text: p, mt: { s, h: 3, w, a: 1, ls: 1, lsf: 1 } }, std)).id); };
    const pl = CAD.MText.parse('{\\C1;do} \\C3;xanh\\P\\H6;to\\A1;\\S1/2;', { h: 3, wf: 1, ob: 0, shx: 'x' }); ok(pl, 'đọc chuỗi định dạng');
    const e = mk('{\\C1;do} \\C3;xanh\\P\\H6;to', 'do xanh\nto'); const M = CAD.MText.of(e, d); ok(M, 'MTEXT có định dạng: xếp từng đoạn');
    if (M) { const q = CAD.MText.parts(e, d, true); const f = (s) => q.texts.find((t) => t.text.trim() === s); ok(f('do') && f('do').col === 1 && f('xanh').col === 3 && nr(f('to').h, 6) && nr(f('do').h, 3) && f('to').p.y < f('do').p.y && f('xanh').p.x > f('do').p.x, 'màu, cỡ chữ riêng từng đoạn: ' + JSON.stringify(q.texts.map((t) => [t.text, t.col, t.h])));
      const X = E.explode(e, d); ok(X.length === q.texts.length + q.lines.length && X.some((x) => x.type === 'text' && x.color === 1) && X.some((x) => nr(x.h || 0, 6)), 'phá vỡ MTEXT: từng đoạn giữ màu, cỡ'); }
    const s2 = mk('\\Lgach\\l \\S1/2;', 'gach 1/2'), M2 = CAD.MText.of(s2, d); ok(M2 && CAD.MText.parts(s2, d, true).lines.length === 2, 'gạch dưới và vạch phân số là nét');
    ok(CAD.MText.of(mk('chu thuong', 'chu thuong'), d) === null, 'MTEXT không định dạng: vẽ như cũ');
  }
  { // cao độ
    const d = new CAD.Doc(); CAD.curDoc = d; const S = CAD.Curves.fitAcad([P(0, 0), P(10, 8), P(20, 0)]);
    const Z = (o, z) => Object.assign(o, std, { zr: [z, z] }), sp = Z(Object.assign({ type: 'spline' }, S), 7), ha = Z({ type: 'hatch', pattern: 'SOLID', scale: 1, angle: 0, loops: [[P(30, 0), P(40, 0), P(40, 10), P(30, 10)]] }, -4), dm = Z({ type: 'dim', dt: 'linear', p1: P(50, 0), p2: P(90, 0), p3: P(70, 10), rot: 0, txt: '' }, 12), so = Z({ type: 'solid', pts: [P(0, 20), P(5, 20), P(0, 25), P(5, 25)] }, 3), ld = Z({ type: 'pline', closed: false, pts: [{ x: 0, y: 40, b: 0 }, { x: 20, y: 50, b: 0 }, { x: 30, y: 50, b: 0 }], ldr: { path: 0, ann: 3, arr: 1, hk: 0, xd: P(1, 0), io: P(0, 0), ep: P(0, 0), dst: 'Standard' } }, 9);
    d.blocks.B = { name: 'B', base: P(0, 0), ents: [sp, ha, dm, so, ld] }; const rc = [P(-100, -100), P(200, -100), P(200, 100), P(-100, 100)]; const I = d.add(Object.assign({ type: 'insert', name: 'B', p: P(0, 0), sx: 1, sy: 1, rot: 0, clip: { pts: rc, fb: [8, -1] } }, std));
    const seen = (q) => { const e = q.model.find((x) => x.type === 'insert'); return [...new Set(CAD.Blocks.expand(e, q).map((x) => x.type))].sort().join(); }; const k0 = seen(d); ok(k0 === 'pline,solid,spline', 'chỉ còn đối tượng trong khoảng cao độ (và khung cắt): ' + k0);
    for (const v of VERS) { const q = rt(d, v), z = q.blocks.B.ents.map((x) => x.type + (x.zr ? x.zr.map((y) => +y.toFixed(6)).join('/') : '-')).sort().join(' '); ok(z === 'dim12/12 hatch-4/-4 pline9/9 solid3/3 spline7/7' && seen(q) === k0, v + ': giữ cao độ của mặt cắt, spline, kích thước, đường dẫn: ' + z + ' ' + seen(q)); CAD.curDoc = d; }
    void I;
  }
  { // màu, đường gióng, hệ số đo
    const d = new CAD.Doc(); CAD.curDoc = d; const D = (o) => d.get(d.add(Object.assign({ type: 'dim', dt: 'linear', p1: P(0, 0), p2: P(40, 0), p3: P(20, 10), rot: 0, txt: '' }, std, o)).id), a = D(), b = D({ p1: P(0, 50), p2: P(40, 50), p3: P(20, 60) });
    const gr = (e, q = d) => E.dimGroups(e, E.dimGeom(e, E.dimSt(q, e)), q, q.paintOf(e)), sum = (e, q) => gr(e, q).map((g) => [g.col, g.lines.length, g.arrows.length, g.texts.length].join('/')).sort().join(' '); const n0 = E.dimGeom(a, E.dimSt(d, a)).lines.length; ok(gr(a).length === 1 && gr(a)[0].col === null, 'không màu riêng: một nhóm');
    run(d, 'DIMOVERRIDE', ['DIMCLRD', '1', 'dimclre', 'bylayer', 'DIMCLRT', '3', 'dimclrt', '999', 'dimse2', '1', 'dimlfac', '2.5', '', [a.id]], [a.id]); const A = d.get(a.id); ok(JSON.stringify(A.ov) === '{"dimclrd":1,"dimclre":256,"dimclrt":3,"dimse2":1,"dimlfac":2.5}', 'DIMOVERRIDE nhận màu, ẩn đường gióng, hệ số đo: ' + JSON.stringify(A.ov));
    const s0 = sum(A); ok(s0 === '1/1/2/0 3/0/0/1 BYLAYER/1/0/0' && n0 === 3, 'ba màu riêng, ẩn đường gióng thứ hai: ' + s0); ok(E.dimText(A, E.dimVars(A, E.dimSt(d, A))) === '100' && E.dimText(d.get(b.id), E.dimSt(d, b)) === '40', 'DIMLFAC nhân số đo của riêng kích thước đó'); ok(E.dimShown(A, { dimlfac: -3, dimrnd: 7 }) === 42, 'DIMLFAC âm chỉ dùng trên giấy; DIMRND làm tròn');
    const X = E.explode(A, d); ok(X.filter((x) => x.color === 1).length === 3 && X.find((x) => x.type === 'text').color === 3 && X.length === 5, 'phá vỡ kích thước: giữ màu'); { const c = d.model.map((e) => E.clone(e)); const svg = CAD.View && CAD.View.toSVG ? 1 : 0; void svg; void c; }
    for (const v of [...VERS, 'R12']) { const q = rt(d, v), x = q.model[0]; ok(E.dimValue(x) === 40 && JSON.stringify(Object.entries(x.ov).sort()) === JSON.stringify(Object.entries(A.ov).sort()) && (v === 'R12' || sum(x, q).replace(/^\//, 'BYLAYER/').split(' ').sort().join(' ') === s0), v + ': giữ màu, đường gióng, hệ số đo riêng: ' + JSON.stringify(x.ov) + ' ' + sum(x, q));
      if (v !== 'R12') { E.setDimVar(q, x, 'dimclrd', 5); ok(!x.bg && sum(x, q) === '3/0/0/1 5/1/2/0 BYLAYER/1/0/0', v + ': đổi màu sau khi đọc: ' + sum(x, q)); } CAD.curDoc = d; }
    d.dimStyle.dimclrt = 6; d.dimStyle.dimse1 = 1; d.dimStyle.dimlfac = 0.5; ok(sum(b) === '/2/2/0 6/0/0/1', 'theo kiểu kích thước: ' + sum(b)); for (const v of VERS) { const q = rt(d, v).dimStyle; ok(q.dimclrt === 6 && q.dimse1 === 1 && q.dimlfac === 0.5 && q.dimclrd === 0, v + ': kiểu kích thước giữ màu, đường gióng, hệ số đo'); CAD.curDoc = d; }
  }
  { // đường dẫn: số đo của AutoCAD 2027 (EXPLODE)
    const d = new CAD.Doc(); CAD.curDoc = d; const L = (pts, o = {}, e = {}) => d.get(d.add(Object.assign({ type: 'pline', closed: false, pts: pts.map(([x, y]) => ({ x, y, b: 0 })), ldr: Object.assign({ path: 0, ann: 3, arr: 1, hk: 0, xd: P(1, 0), io: P(0, 0), ep: P(0, 0), dst: 'Standard', ov: { dimasz: 10, dimscale: 1 } }, o) }, std, e)).id), pa = (e) => CAD.Leader.parts(e, d);
    const s1 = pa(L([[0, 0], [50, 30], [80, 30]])); ok(s1.length === 2 && at(s1[0].pts[0], 8.5749, 5.145) && s1[0].pts.length === 3 && at(s1[1].bg.arrows[0].pts[0], 0, 0) && s1[1].bg.arrows[0].pts.some((p) => at(p, 9.4324, 3.7158)) && s1[1].bg.arrows[0].pts.some((p) => at(p, 7.7174, 6.5741)), 'mũi tên ở đỉnh đầu, đường bắt đầu ở chân mũi tên');
    ok(pa(L([[0, 0], [19, 0], [60, 30]])).length === 1 && pa(L([[0, 0], [21, 0], [60, 30]])).length === 2, 'đoạn đầu ngắn hơn hai mũi tên: không vẽ mũi tên');
    const c = pa(L([[0, 0], [30, 40], [60, 0], [90, 40]], { path: 1 }))[0]; ok(c.type === 'spline' && [[6, 8], [14, 18.6667], [32, 68.0784], [60, -32.9412], [80, 26.6667], [90, 40]].every(([x, y], i) => at(c.ctrl[i], x, y)), 'đường cong đúng điểm điều khiển của AutoCAD: ' + JSON.stringify(c.ctrl.map((p) => [+p.x.toFixed(3), +p.y.toFixed(3)])));
    const c4 = pa(L([[0, 0], [9, 0], [60, 30]], { path: 1 })); ok(c4.length === 1 && [[0, 0], [3, 0], [26.1373, -1.5211], [43, 20], [60, 30]].every(([x, y], i) => at(c4[0].ctrl[i], x, y)), 'đường cong không mũi tên');
    ok(pa(L([[0, 0], [100, 30]], { lb: '_Dot' }))[0].pts[0].x > 9 && pa(L([[0, 0], [100, 30]], { lb: '_DotSmall' }))[0].pts[0].x === 0 && pa(L([[0, 0], [100, 30]], { lb: '_None' })).length === 1, 'mũi tên khối riêng (DIMLDRBLK)');
    const k = L([[0, 0], [50, 30]], { ov: { dimasz: 5, dimscale: 2, dimclrd: 1 } }); ok(pa(k).every((x) => x.color === 1), 'DIMCLRD của đường dẫn'); const X = E.explode(k, d); ok(X.length === 2 && X[0].type === 'pline' && !X[0].ldr && X[1].type === 'solid' && X.every((x) => x.color === 1), 'phá vỡ đường dẫn: đa tuyến và mũi tên');
    const n = L([[0, 0], [50, 30]], { arr: 0 }, {}); ok(E.bbox(n, d).miny === 0 && pa(n).length === 1, 'không mũi tên'); const w = L([[0, 0], [100, 0]]); ok(nr(E.bbox(w, d).maxy, 10 / 6) && E.hitDist(w, P(5, 0), d) < 1 && E.grips(w, d).length >= 2, 'khung bao, bắt chọn tính cả mũi tên');
    w.pts[1] = { x: 0, y: 100, b: 0 }; ok(at(pa(w)[0].pts[0], 0, 10), 'kéo đỉnh: mũi tên quay theo'); w.pts[1].b = 0.5; ok(pa(w) === null, 'có cung: đa tuyến thường');
    const q = rt(d, 'AC1032'), z = q.model.filter((e) => e.ldr); ok(z.length === d.model.filter((e) => CAD.Native.leader(e)).length && CAD.Leader.parts(z[3], q)[0].type === 'spline' && CAD.Leader.parts(z[0], q).length === 2, 'đọc lại DWG: vẽ mũi tên, đường cong');
  }
  CAD.curDoc = null;
}

console.log('— Nền che, cột, ô soạn của MTEXT; lệnh LEADER; cắt đúng chỗ đối tượng nghiêng theo Z');
{
  const nr = (a, b, t = 1e-6) => Math.abs(a - b) <= t, std = { layer: '0', color: 'BYLAYER', lt: 'BYLAYER', lw: -1 }, ME = CAD.MEdit, bx = (M) => M.polys.map((p) => [Math.min(...p.map((q) => q.x)), Math.max(...p.map((q) => q.x)), Math.min(...p.map((q) => q.y)), Math.max(...p.map((q) => q.y))]);
  const mk = (s, o = {}, mt = {}) => Object.assign({ type: 'text', p: { x: 0, y: 0 }, h: 5, rot: 0, ha: 0, va: 3, text: CAD.DXF.mtextPlain(s), mt: Object.assign({ s, w: 0, h: 5 }, mt) }, std, o);
  { // nền che: số đo từ AutoCAD 2027
    const d = new CAD.Doc(); CAD.curDoc = d; let e = mk('ABC', {}, { w: 60, bg: { f: 1, s: 1.5, c: 1 } }); let M = CAD.MText.mask(e, d), b = bx(M)[0];
    ok(nr(b[0], -2.5) && nr(b[1], 62.5) && nr(b[3], 2.5) && nr(b[2], -7.7, 0.1) && M.col === 1, 'nền che rộng bằng khung, lề (hệ số − 1) × cỡ chữ: ' + b); ok(CAD.MText.of(mk('ABC'), d) === null, 'không nền: vẽ như cũ');
    e = mk('A', {}, { w: 30, rh: 20, bg: { f: 1, s: 1.5, c: 1 } }); b = bx(CAD.MText.mask(e, d))[0]; ok(nr(b[2], -22.5), 'nền che cao theo khung chữ khai báo'); e = mk('ABC', { ha: 2, va: 1 }, { w: 60, bg: { f: 3, s: 1 } }); M = CAD.MText.mask(e, d); b = bx(M)[0]; ok(M.col === null && nr(b[0], -60) && nr(b[1], 0) && nr(b[2], 0), 'nền bằng màu bản vẽ, điểm căn dưới phải');
    e = mk('ABC', {}, { w: 60, bg: { f: 17, s: 1.5, c: 1 } }); ok(CAD.MText.parts(e, d).lines.length === 4 && CAD.MText.parts(e, d, true).lines.length === 0, 'khung quanh chữ: 4 cạnh, phá vỡ thì bỏ'); ok(E.bbox(e, d).maxx > 62.4, 'khung bao gồm cả nền'); d.add(e); const g = CAD.toSVG ? CAD.toSVG(d) : ''; if (g) ok(/<path fill="#ff0000"/i.test(g), 'SVG có nền che');
  }
  { // cột
    const d = new CAD.Doc(); CAD.curDoc = d; const T = 'a\\Pa\\Pa\\Pa\\Pa\\Pa', cnt = (o, s = T, mt = {}) => { const R = CAD.MText.of(mk(s, {}, Object.assign({ w: 100, col: Object.assign({ t: 1, n: 3, H: 20, w: 30, g: 5, a: 0, f: 0, h: [] }, o) }, mt)), d), m = new Map(); for (const t of R.T) m.set(Math.round(t.x), (m.get(Math.round(t.x)) || 0) + 1); return [...m].map((q) => q.join(':')).join(' '); };
    ok(cnt({ t: 2, a: 1, H: 13.4 }) === '0:1 35:1 70:1 105:1 140:1 175:1', 'cột động cao 13,4: mỗi cột một dòng, ' + cnt({ t: 2, a: 1, H: 13.4 })); ok(cnt({ t: 2, a: 1, H: 13.5 }) === '0:2 35:2 70:2', 'cột động cao 13,5: hai dòng'); ok(cnt({ t: 1, n: 2, H: 13.5 }) === '0:2 35:4', 'cột tĩnh: cột cuối nhận phần còn lại');
    ok(cnt({ t: 2, n: 3, h: [13.5, 5.1, 0] }) === '0:2 35:1 70:3', 'cột cao riêng'); ok(cnt({ H: 20, n: 2, f: 1 }, 'a\\Na') === '35:1 0:1', 'ngắt cột, chạy ngược'); ok(cnt({ H: 50 }, 'a\\Pa\\Na') === '0:2 35:1', 'ngắt cột \\N');
    const o = mk('a\\Na', {}, { w: 65, bg: { f: 17, s: 1.5, c: 2 }, col: { t: 1, n: 2, H: 20, w: 30, g: 5, a: 0, f: 0, h: [] } }), M = bx(CAD.MText.mask(o, d)); ok(M.length === 2 && nr(M[0][2], -22.5) && nr(M[1][0], 32.5), 'nền từng cột'); ok(CAD.MText.of(o, d).fr.length === 6, 'khung chung của các cột chạm nhau: ' + CAD.MText.of(o, d).fr.length);
  }
  { // ô soạn: chuỗi ↔ mô hình
    const d = new CAD.Doc(); CAD.curDoc = d; const b = { h: 5, wf: 1, ob: 0, shx: null }, S = ['{\\fArial|b1|i0|c0|p34;do} \\C3;xanh\\P\\H7;to \\S1/2; x', '\\pxi-3,l3,t3;1.^Imot\\Phai\\Nba', '{\\c255;\\Lgach\\l} \\Oa\\o\\Kb\\k \\W0.8;hep {\\Q15;ng}', 'a\\\\b \\{c\\} 5^ m\\~n', '\\A1;x{\\T1.5;gian}\\pqc;\\Pgiua'];
    const sig = (s) => JSON.stringify(ME.fromS(s, b).map((P) => [P.p, P.cb, P.ch.map((q) => [q.c, q.a, q.b, q.k, Object.assign({}, q.st, { raw: undefined, fnt: undefined, fk: undefined, nw: undefined }), q.st.raw && q.st.raw.split('|')[0]])])); for (const s of S) { const z = ME.toS(ME.fromS(s, b), b); ok(sig(s) === sig(z) && CAD.DXF.mtextPlain(s) === CAD.DXF.mtextPlain(z), 'soạn rồi ghi lại giữ nguyên định dạng: ' + s + ' → ' + z); }
    let M = ME.fromPlain('mot hai\nba', ME.state0(b)); M = ME.format(M, 4, 9, { col: 1 }); M = ME.format(M, 0, 3, { b: true, h: 8 }); ok(ME.toS(M, b) === '{\\fArial|b1|i0|c0|p34;\\H8;mot} {\\C1;hai}\\P{\\C1;b}a', 'đổi định dạng đoạn chọn qua hai dòng: ' + ME.toS(M, b));
    M = ME.stack(ME.fromPlain('x 3/4', ME.state0(b)), 2, 5); ok(M && ME.toS(M, b) === 'x \\S3/4;' && ME.toS(ME.stack(M, 2, 3), b) === 'x 3/4', 'phân số và bỏ phân số'); ok(ME.toS(ME.colBreak(ME.fromPlain('abcd', ME.state0(b)), 2), b) === 'ab\\Ncd', 'ngắt cột');
    const t = d.add(Object.assign({ type: 'text', p: { x: 10, y: 10 }, h: 5, rot: 0, text: 'chu' }, std)) || d.model[0], e = d.model[0]; ME.put(d, e, ME.fromPlain('chu moi', ME.state0(b))); ok(!e.mt && e.text === 'chu moi', 'chữ một dòng không định dạng: vẫn là TEXT'); ME.put(d, e, ME.format(ME.read(e, d), 0, 3, { u: true })); ok(e.mt && e.va === 3 && nr(e.p.y, 15) && e.mt.s === '{\\Lchu} moi', 'TEXT có định dạng thành MTEXT, đỉnh chữ giữ chỗ');
    ME.put(d, e, ME.read(e, d), { bg: { f: 1, s: 1.5, c: 2 }, col: { t: 1, n: 2, H: 20, w: 30, g: 5, a: 0, f: 0, h: [] } }); for (const v of ['R2000', 'R2018']) { const r = new CAD.Doc(); CAD.DXF.load(r, CAD.DXF.save(d, { version: v })); const q = r.model[0]; ok(q && q.mt && q.mt.s === e.mt.s && q.mt.bg && q.mt.bg.c === 2 && (v === 'R2000' || (q.mt.col && q.mt.col.n === 2 && nr(q.mt.w, 65))), v + ': MTEXT soạn trong CADIQQ lưu rồi mở lại'); }
  }
  { // lệnh
    const d = new CAD.Doc(); CAD.curDoc = d; d.dimStyle = Object.assign({}, d.dimStyle || CAD.DEFAULT_DIMSTYLE, { dimasz: 4, dimtxt: 5, dimgap: 1, dimtad: 0, dimscale: 1 });
    run(d, 'MT', [{ x: 0, y: 0 }, { x: 60, y: -30 }, 'dong 1', 'dong 2']); let e = d.model[0]; ok(e && e.mt && nr(e.mt.w, 60) && e.text === 'dong 1\ndong 2' && nr(e.p.y, 0), 'lệnh MTEXT'); run(d, 'ED', [{ id: e.id, pt: e.p }, 'khac']); ok(d.model[0].text === 'khac' && CAD.Native.mtext(d.model[0], d).s === 'khac', 'lệnh TEXTEDIT');
    run(d, 'LEADER', [{ x: 0, y: 100 }, { x: 100, y: 130 }, null, 'ABC']); let L = d.model.find((x) => x.ldr), t = d.model.find((x) => x.text === 'ABC'); ok(L && L.pts.length === 3 && nr(L.pts[1].x, 96) && nr(L.pts[1].y, 130) && t && nr(t.p.x, 101) && nr(t.p.y, 130) && t.va === 2 && t.ha === 0 && L.ldr.ann === 0 && L.ldr.hk === 0, 'LEADER sang phải: móc ngang, chữ giữa trái'); ok(CAD.Native.leaderAnn(L, d.model, d.index) === t, 'đường dẫn nối với chữ');
    d.dimStyle = Object.assign({}, d.dimStyle, { dimtad: 1 }); run(d, 'LE', [{ x: 0, y: 200 }, { x: -100, y: 202 }, null, 'DEF', 'GH']); L = d.model.filter((x) => x.ldr)[1]; t = d.model.find((x) => x.text === 'DEF\nGH'); ok(L.pts.length === 2 && nr(t.p.x, -101) && nr(t.p.y, 203) && t.ha === 2 && t.va === 1 && L.ldr.hk === 1, 'LEADER sang trái, gần ngang: không móc, chữ nằm trên');
    run(d, 'LEADER', [{ x: 0, y: 300 }, 'Format', 'Spline', { x: 50, y: 330 }, { x: 100, y: 300 }, null, null, 'None']); L = d.model.filter((x) => x.ldr)[2]; ok(L && L.ldr.path === 1 && L.ldr.ann === 3 && L.pts.length === 3 && CAD.Leader.parts(L, d)[0].type === 'spline', 'LEADER cong, không chú thích');
    const r = new CAD.Doc(); CAD.DXF.load(r, CAD.DXF.save(d, { version: 'R2018' })); ok(r.model.filter((x) => x.ldr).length === 3 && r.model.filter((x) => x.ldr && x.ldr.ad != null).length === 2, 'LEADER lưu rồi mở lại còn liên kết');
  }
  { // cắt đúng chỗ theo Z (số đo từ hình in của AutoCAD 2027)
    const d = new CAD.Doc(); CAD.curDoc = d; const V = (x, y) => ({ x, y, b: 0 }), sp = { type: 'spline', deg: 3, knots: [0, 0, 0, 0, 1, 1, 1, 1], ctrl: [{ x: 0, y: 40 }, { x: 30, y: 60 }, { x: 70, y: 60 }, { x: 100, y: 40 }], zr: [0, 30], zv: [0, 0, 30, 0] };
    d.blocks.Q = { name: 'Q', base: { x: 0, y: 0 }, ents: [{ type: 'line', p1: { x: 0, y: 10 }, p2: { x: 100, y: 10 }, zr: [0, 10] }, { type: 'pline', pts: [V(0, 20), V(50, 30), V(100, 20)], closed: false, zr: [0, 20], zv: [0, 20, 0] }, sp, { type: 'pline', pts: [V(0, 110), V(100, 110), V(100, 130), V(0, 130)], closed: true, zr: [0, 10], zv: [0, 10, 10, 0] }, { type: 'line', p1: { x: 0, y: 140 }, p2: { x: 100, y: 140 }, zr: [4, 4] }, { type: 'circle', c: { x: 50, y: 160 }, r: 5 }].map((x) => Object.assign({}, std, x)) };
    d.add(Object.assign({ type: 'insert', name: 'Q', p: { x: 0, y: 0 }, sx: 1, sy: 1, rot: 0, clip: { pts: [{ x: -10, y: -10 }, { x: 200, y: -10 }, { x: 200, y: 200 }, { x: -10, y: 200 }], fb: [6, 3] } }, std)); d.xclipFrame = 0;
    const chk = (D, nm) => { CAD.curDoc = D; const B = CAD.Blocks.expand(D.model.find((x) => x.type === 'insert'), D).map((x) => E.bbox(x, D)), W = [[30, 60, 10, 10], [7.5, 15, 21.5, 23], [85, 92.5, 21.5, 23], [19.5, 30.3, 49.75, 52.85], [92.75, 96.7, 42.05, 44.35], [30, 60, 110, 110], [30, 60, 130, 130], [0, 100, 140, 140]]; ok(B.length === W.length && W.every((w, i) => nr(B[i].minx, w[0], 0.1) && nr(B[i].maxx, w[1], 0.1) && nr(B[i].miny, w[2], 0.1) && nr(B[i].maxy, w[3], 0.1)), nm + ': cắt đúng chỗ như AutoCAD ' + B.map((b) => [b.minx, b.maxx, b.miny, b.maxy].map((v) => +v.toFixed(2))).join(' | ')); };
    chk(d, 'gốc'); { const r = new CAD.Doc(); CAD.DXF.load(r, CAD.DXF.save(d, { version: 'R2018' })); r.xclipFrame = 0; chk(r, 'DXF'); } for (const v of ['AC1015', 'AC1032']) { const r = new CAD.Doc(); CAD.DXF.load(r, new Uint8Array(CAD.DWG.write(d, { version: v }))); r.xclipFrame = 0; chk(r, v); }
    const D = CAD.XClip.depthCut, o = Object.assign({ type: 'pline', pts: [V(0, 0), V(50, 0), V(100, 0)], closed: false, zr: [0, 20], zv: [0, 10, 20], ldr: { path: 0, ann: 3, arr: 1, hk: 0, xd: { x: 1, y: 0 }, io: { x: 0, y: 0 }, ep: { x: 0, y: 0 } } }, std); let q = D({ fb: [15, 5] }, o, d); ok(q.length === 1 && nr(E.bbox(q[0], d).minx, 25) && nr(E.bbox(q[0], d).maxx, 75), 'đường dẫn nghiêng: mất mũi tên, nét cắt đúng chỗ'); q = D({ fb: [5, null] }, o, d); ok(q.some((x) => x.type === 'dim') && q.length === 2, 'mũi tên còn khi đỉnh đầu còn trong tầm');
    ok(D({ fb: [3, 1] }, { type: 'insert', zr: [2, 2] }, d).length === 1 && D({ fb: [3, 1] }, { type: 'insert', zr: [5, 5] }, d).length === 0, 'OLE theo cao độ của nó');
  }
}

console.log('— Lưu giữ nguyên loại đối tượng của AutoCAD: MTEXT, LEADER, MLINE, OLE2FRAME');
{
  const E = CAD.E, N = CAD.Native, near = (a, b, t) => Math.abs(a - b) < (t || 1e-6);
  const d = new CAD.Doc(); CAD.curDoc = d; const std = { layer: '0', color: 'BYLAYER', lt: 'BYLAYER', lw: -1 };
  const cfg = (s) => ({ s, w: 30, h: 2.5, ls: 2, lsf: 1.5 });
  const S1 = '{\\fArial|b1|i0|c0|p34;\\C1;Dam} thuong\\P\\H1.5x;to \\H4;bon \\S1/2; het', P1 = 'Dam thuong\nto bon 1/2 het';
  const t1 = d.add(Object.assign({ type: 'text', p: { x: 0, y: 0 }, h: 2.5, rot: 0, ha: 1, va: 2, text: P1, mt: Object.assign(cfg(S1), { bg: { f: 1, s: 1.3, c: 2 } }) }, std), true);
  const t2 = d.add(Object.assign({ type: 'text', p: { x: 0, y: 30 }, h: 2.5, rot: 0.5, ha: 0, va: 3, text: 'noi dung\nmoi', mt: Object.assign(cfg('{\\fArial|b1|i0|c0|p34;\\C1;Cu}'), { col: { t: 2, n: 2, H: 0, w: 12, g: 3, a: 0, f: 0, h: [9, 8] } }) }, std), true);
  const t3 = E.clone(t1); delete t3.id; E.transform(t3, [2, 0, 0, 2, 100, 0]); d.add(t3, true);
  ok(N.mtext(t1, d).s === S1 && N.mtext(t1, d).w === 30, 'MTEXT chưa sửa: chuỗi định dạng giữ nguyên');
  ok(/^\{\\fArial\|b1\|i0\|c0\|p34;\\C1;noi dung\\Pmoi\}$/.test(N.mtext(t2, d).s), 'MTEXT đã sửa chữ: giữ định dạng đầu chuỗi, thay nội dung');
  ok(near(t3.mt.w, 60) && t3.mt.s.includes('\\H8;') && t3.mt.s.includes('\\H1.5x;') && t1.mt.w === 30, 'phóng MTEXT: bề rộng khung, cỡ chữ tuyệt đối trong chuỗi phóng theo, bản gốc không đổi');
  // đường dẫn gắn với chú thích
  const L1 = d.add(Object.assign({ type: 'pline', pts: [{ x: -30, y: -20 }, { x: -20, y: -5 }, { x: -10, y: 0 }], closed: false, ldr: { path: 0, ann: 0, arr: 1, hk: 1, xd: { x: 1, y: 0 }, io: { x: 0, y: 0 }, ep: { x: 0, y: 0 }, dst: 'Standard', a: t1.id, ad: 10 } }, std), true);
  const L2 = E.clone(L1); delete L2.id; E.transform(L2, [0, 1, -1, 0, 400, 0]); d.add(L2, true); // chép riêng đường dẫn, xoay 90°
  const L3 = E.clone(L1); delete L3.id; L3.closed = true; d.add(L3, true); // đã khép kín: không còn là đường dẫn
  // đường đôi: 9 kiểu cờ, một cái chép xoay phóng, một cái lật gương
  const EL = [{ o: 1, c: 1, lt: 'BYLAYER' }, { o: 0, c: 3, lt: 'HIDDEN' }, { o: -1, c: 256, lt: 'BYBLOCK' }]; let nb = 500;
  const add = (st, y, o) => {
    const u = { x: 1, y: 0 }, m = { x: 0, y: 1 }, e = EL.map((x) => [x.o * 2, 0]);
    const M = { sc: 2, just: 1, oc: 1, st: Object.assign({ ds: 'mo ta', c: 30, a2: 60, els: EL }, st), v: [{ p: { x: 0, y }, d: u, m, e }, { p: { x: 30, y }, d: u, m, e }] };
    const name = '*U' + nb++; d.blocks[name] = { name, base: { x: 0, y: 0 }, ents: N.mlineEnts(M) }; return d.add(Object.assign({ type: 'insert', name, p: { x: 0, y: 0 }, sx: 1, sy: 1, rot: 0, mln: M }, std, o || {}), true);
  };
  const FL = [0, 1, 2, 16, 32, 64, 256, 512, 1024]; for (const f of FL) add({ n: 'K' + f, f }, 100 + f);
  add({ n: 'K0', f: 0 }, 50, { p: { x: 200, y: 50 }, rot: Math.PI / 2, sx: 3, sy: 3 }); add({ n: 'K0', f: 1 }, 60); add({ n: 'K0', f: 0 }, 70, { sx: -1 });
  const nBlk = Object.keys(d.blocks).length;
  const chk = (q, lb, o) => {
    const m = q.model, T = m.filter((e) => e.type === 'text'), L = m.filter((e) => e.ldr), M = m.filter((e) => e.mln);
    ok(T.length === 3 && T.every((e) => e.mt) && T[0].mt.s === S1 && T[0].text === P1 && T[0].ha === 1 && near(T[0].mt.lsf, 1.5) && T[0].mt.ls === 2 && near(T[1].rot, 0.5) && T[1].text === t2.text && near(T[2].mt.w, 60) && near(T[2].h, 5), lb + ': MTEXT giữ định dạng, khung, giãn dòng');
    if (o.bg) ok(T[0].mt.bg && T[0].mt.bg.f === 1 && near(T[0].mt.bg.s, 1.3) && T[0].mt.bg.c === 2, lb + ': nền che của MTEXT');
    if (o.col) ok(T[1].mt.col && T[1].mt.col.t === 2 && T[1].mt.col.n === 2 && near(T[1].mt.col.w, 12) && T[1].mt.col.h.join() === '9,8', lb + ': cột của MTEXT');
    ok(L.length === 2 && L[0].ldr.a === T[0].id && near(L[0].ldr.ad, 10) && L[0].ldr.hk === 1 && L[0].pts.length === 3 && L[1].ldr.a == null && L[1].ldr.ann === 3 && near(L[1].ldr.xd.x, 0) && near(L[1].ldr.xd.y, 1), lb + ': LEADER gắn chú thích; bản chép riêng xoay theo, bỏ liên kết');
    const f = (k) => M.find((e) => e.mln.st.n === 'K' + k && near(e.mln.v[0].p.y, 100 + k));
    ok(M.length === 11 && FL.every((k) => f(k) && f(k).mln.st.f === k && f(k).mln.st.ds === 'mo ta' && f(k).mln.st.a2 === 60 && f(k).mln.st.els.map((x) => x.c + x.lt.toUpperCase()).join() === '1BYLAYER,3HIDDEN,256BYBLOCK' && f(k).mln.st.c === 30), lb + ': MLINE giữ kiểu (cờ, màu, nét, mô tả, góc nắp)');
    const r = M[9].mln, z = M[10].mln; ok(near(r.sc, 6) && near(r.v[0].p.x, 50) && near(r.v[0].p.y, 50) && near(r.v[1].p.y, 140) && near(r.v[0].d.y, 1) && near(r.v[0].e[0][0], 6) && z.st.n === 'K0_2' && z.st.f === 1, lb + ': MLINE đã xoay, phóng ghi theo vị trí mới; kiểu trùng tên khác hình đổi tên');
    ok(m.filter((e) => e.type === 'insert' && !e.mln).length === 1 && Object.keys(q.blocks).length === nBlk, lb + ': MLINE lật gương ghi thành khối, không sinh khối thừa');
  };
  { const q = new CAD.Doc(); CAD.DXF.load(q, new TextEncoder().encode(CAD.DXF.save(d))); chk(q, 'DXF', { bg: 1, col: 1 }); }
  for (const v of ['AC1015', 'AC1018', 'AC1024', 'AC1027', 'AC1032']) {
    const u = CAD.DWG.write(d, { version: v }); ok(!CAD.DWG.verify(d, u).length, v + ': kiểm lại tệp vừa ghi khớp');
    const q = new CAD.Doc(); CAD.DXF.load(q, u); chk(q, v, { bg: v !== 'AC1015', col: v === 'AC1032' });
  }
  // bảng OLE: khung nằm trong 98 byte đầu
  const O = new Uint8Array(200), dv = new DataView(O.buffer); O[0] = 0x81; [[10, 40], [50, 40], [50, 20], [10, 20]].forEach((c, k) => { dv.setFloat64(2 + k * 24, c[0], true); dv.setFloat64(10 + k * 24, c[1], true); });
  const hex = [...O].map((x) => x.toString(16).toUpperCase().padStart(2, '0')).join('');
  const w = new CAD.Doc(); w.blocks['*U900'] = { name: '*U900', base: { x: 0, y: 0 }, ents: [Object.assign({ type: 'line', p1: { x: 0, y: 0 }, p2: { x: 40, y: 20 }, id: 1 }, std)] };
  const oe = Object.assign({ type: 'insert', name: '*U900', p: { x: 10, y: 20 }, sx: 1, sy: 1, rot: 0, ole: { hex, f: 2, m: 0, n: 1 } }, std);
  ok(N.ole(oe, w).hex === hex, 'OLE chưa đổi: dữ liệu nguyên từng byte');
  const o2 = N.ole(Object.assign({}, oe, { p: { x: 110, y: 20 }, sx: 2, sy: 2 }), w); ok(o2.a.x === 110 && o2.a.y === 60 && o2.b.x === 190 && o2.b.y === 20 && o2.hex.slice(196) === hex.slice(196) && o2.hex.slice(0, 4) === hex.slice(0, 4), 'OLE dời, phóng: chỉ đổi bốn góc khung');
  ok(N.ole(Object.assign({}, oe, { rot: 0.3 }), w) === null, 'OLE đã xoay: ghi thành khối');
}

  console.log('— Đổi kích thước ↔ ràng buộc (DCCONVERT), bảng tham số, mặt cắt trước/sau');
  {
    const ln = (a, b, c, d, o) => Object.assign({ type: 'line', p1: { x: a, y: b }, p2: { x: c, y: d }, layer: '0' }, o || {});
    const K = CAD.Cons, B = CAD.Blocks, XC = CAD.XClip, d = new CAD.Doc(); CAD.curDoc = d; const P = (x, y) => ({ x, y }), nr = (a, b, t) => Math.abs(a - b) < (t || 1e-6);
    const a = d.add(ln(0, 0, 100, 0)), b = d.add(ln(0, 50, 80, 90)), c = d.add({ type: 'circle', c: P(200, 50), r: 20, layer: '0' }), c2 = d.add({ type: 'circle', c: P(300, 50), r: 30, layer: '0' }), u = d.add(ln(0, 200, 100, 200)), v = d.add(ln(0, 200, 70, 270));
    const D = (o) => d.add(Object.assign({ type: 'dim', layer: '0', txt: '' }, o)); const dl = D({ dt: 'linear', p1: P(0, 0), p2: P(100, 0), p3: P(50, -20), rot: 0 }); const da = D({ dt: 'aligned', p1: P(0, 50), p2: P(80, 90), p3: P(40, 90) }), dr = D({ dt: 'radius', c: P(200, 50), r: 20, tp: P(240, 60) }), dd = D({ dt: 'diameter', c: P(300, 50), r: 30, tp: P(350, 60) });
    const an = D({ dt: 'angular', c: P(0, 200), r: 60, a1: 0, a2: Math.PI / 4, q1: P(100, 200), q2: P(70, 270) }), free = D({ dt: 'linear', p1: P(500, 0), p2: P(600, 0), p3: P(550, -20), rot: 0 }), dv = D({ dt: 'linear', p1: P(0, 50), p2: P(80, 90), p3: P(-20, 70), rot: Math.PI / 2 }); d.clearUndo(); d.primeUndo();
    const m1 = run(d, 'DCCONVERT', [], [dl.id, da.id, dr.id, dd.id, an.id, free.id]).join(); ok(/đổi 5 .*1 không/.test(m1) && d.cons.map((q) => q.k).join() === 'dh,da,dr,dd,an' && d.model.filter((e) => e.type === 'dim').length === 2, `DCCONVERT: năm loại kích thước, cái không bám vào hình giữ nguyên: ${m1}`);
    const val = (k) => d.cons.find((q) => q.k === k).v; ok(nr(val('dh'), 100) && nr(val('da'), Math.hypot(80, 40)) && nr(val('dr'), 20) && nr(val('dd'), 60) && nr(val('an'), 45), 'DCCONVERT: giá trị đúng'); near(K.error(d), 0, 'DCCONVERT: hình vẫn thoả', 1e-6);
    { const q = d.cons.find((x) => x.k === 'dh'), pl = K.dimPlace(q, K.finder(d, K.idsOf([q])), 2.5); ok(pl.t.y < -17 && pl.t.y > -23, 'DCCONVERT: nhãn ở chỗ đường kích thước cũ'); }
    d.undo(); ok(d.model.filter((e) => e.type === 'dim').length === 7 && !(d.cons || []).length, 'hoàn tác DCCONVERT'); d.redo(); run(d, 'DCCONVERT', ['Constraint'], [dv.id]); ok(d.cons.some((q) => q.k === 'dv' && nr(q.v, 40)), 'DCCONVERT: kích thước đứng');
    const n0 = d.cons.length; run(d, 'DCCONVERT', ['Dimension', '*']); const L = d.model.filter((e) => e.type === 'dim' && e.id !== free.id); ok(n0 === 6 && !(d.cons || []).length && L.length === 6 && !(d.cp && d.cp.vars.length), 'DCCONVERT Dimension: đổi ngược hết, không còn tham số');
    ok([100, Math.hypot(80, 40), 20, 60, 45, 40].every((x) => L.some((e) => nr(E.dimValue(e), x))), `đổi ngược: số đo giữ nguyên (${L.map((e) => G.fmt(E.dimValue(e), 3))})`); { const h = L.find((e) => e.dt === 'linear' && !e.rot); ok(h && nr(h.p3.y, -20, 3), 'đổi ngược: đường kích thước về chỗ cũ'); }
    // góc bù: kích thước đo phía tù
    { const q = new CAD.Doc(); CAD.curDoc = q; q.add(ln(0, 0, 100, 0)); q.add(ln(0, 0, 70, 70)); const z = q.add({ type: 'dim', dt: 'angular', c: P(0, 0), r: 30, a1: Math.PI / 4, a2: Math.PI, q1: P(70, 70), q2: null, txt: '', layer: '0' }); run(q, 'DCCONVERT', [], [z.id]); ok(q.cons && q.cons.length === 1 && nr(q.cons[0].v, 135), 'DCCONVERT: góc bù 135°'); run(q, 'DCCONVERT', ['Dimension', '*']); ok(nr(E.dimValue(q.model[2]), 135), 'góc bù đổi ngược'); CAD.curDoc = d; }
    // khung chữ nhật, kích thước xoay theo phương khác 0/90
    { const q = new CAD.Doc(); CAD.curDoc = q; const r = q.add({ type: 'pline', layer: '0', closed: true, pts: [[0, 0], [60, 0], [60, 40], [0, 40]].map(([x, y]) => ({ x, y, b: 0 })) }); const z = q.add({ type: 'dim', dt: 'linear', p1: P(0, 0), p2: P(60, 40), p3: P(30, -30), rot: Math.PI / 6, txt: '', layer: '0' }), w = E.dimValue(z); run(q, 'DCCONVERT', [], [z.id]); ok(q.cons && q.cons[0].k === 'dh' && nr(q.cons[0].v, w) && nr(q.cons[0].a, Math.PI / 6) && q.cons[0].r.every((x) => x[0] === r.id), 'DCCONVERT: kích thước nghiêng, đỉnh đa tuyến'); CAD.curDoc = d; }

    // bảng tham số
    const e = new CAD.Doc(); CAD.curDoc = e; const x1 = e.add(ln(0, 0, 100, 0)), y1 = e.add(ln(0, 0, 0, 50)); e.clearUndo(); e.primeUndo();
    ok(K.addDim(e, { k: 'dh', r: [[x1.id, 'a'], [x1.id, 'b']] }, { n: 'Rong' }) === null && K.addDim(e, { k: 'dv', r: [[y1.id, 'a'], [y1.id, 'b']] }, { n: 'Cao', x: 'Rong/2' }) === null, 'đặt hai ràng buộc');
    const rows = () => K.cpOf(e).vars.map((q) => { const x = q.x || String(q.v); return { o: q.n, n: q.n, x, x0: x }; }); let R = rows(); R[0].n = 'W'; R[0].x = 'He*20'; R.push({ o: null, n: 'He', x: '8' });
    const dry = K.setParams(e, R, true); ok(!dry.err && dry.vals.get('W') === 160 && dry.vals.get('CAO') === 80 && nr(e.get(x1.id).p2.x, 100), 'bảng tham số: kiểm thử không đổi bản vẽ');
    const len = (l) => { const z = e.get(l.id); return G.dist(z.p1, z.p2); }; let r = null; e.checkpoint('PARAMETERS'); r = K.setParams(e, R); e.emit('change'); ok(!r.err && nr(len(x1), 160) && nr(len(y1), 80) && e.cp.vars.find((q) => q.n === 'Cao').x === 'W/2' && e.cp.vars.find((q) => q.n === 'He').u === 1 && e.cons.some((q) => q.n === 'W'), `bảng tham số: đổi tên, biểu thức, tham số mới: ${r.err || ''}`);
    R = rows(); R[2].x = 'W'; ok(/vòng/.test(K.setParams(e, R).err), 'bảng: gọi vòng bị từ chối'); R = rows(); R[2].n = 'w'; ok(/đã có/.test(K.setParams(e, R).err), 'bảng: trùng tên'); R = rows(); R[2].n = '1a'; ok(/chữ cái/.test(K.setParams(e, R).err), 'bảng: tên sai'); R = rows().filter((q) => q.n !== 'He'); ok(/thiếu biến/.test(K.setParams(e, R).err), 'bảng: xoá tham số đang dùng bị từ chối'); R = rows(); R[0].x = ''; ok(/nhập giá trị/.test(K.setParams(e, R).err), 'bảng: bỏ trống'); ok(nr(len(x1), 160), 'lỗi thì hình giữ nguyên');
    for (const ver of ['AC1015', 'AC1032']) { const q = new CAD.Doc(); CAD.DXF.load(q, CAD.DWG.write(e, { version: ver })); ok(q.cp && q.cp.vars.length === 3 && q.cp.vars.some((z) => z.n === 'He' && z.u) && q.cons.length === 2, `${ver}: giữ tham số người dùng của bản vẽ`); CAD.curDoc = e; }
    R = rows().filter((q) => q.n !== 'Cao'); r = K.setParams(e, R); ok(!r.err && e.cons.length === 1 && e.cp.vars.length === 2, 'bảng: xoá tham số bỏ luôn ràng buộc'); e.undo();

    // mặt cắt trước/sau: tỉ lệ 2, cao độ trong khối −20, −5, 0, 5, 20 → −40, −10, 0, 10, 40 (kết quả đã đối chiếu AutoCAD)
    const f = new CAD.Doc(); CAD.curDoc = f; f.blocks.Q = { name: 'Q', base: P(0, 0), ents: [-20, -5, 0, 5, 20].map((z) => Object.assign(ln(0, 30 + z, 50, 30 + z), z ? { zr: [z, z] } : {})) };
    const ins = f.add({ type: 'insert', name: 'Q', p: P(0, 0), sx: 2, sy: 2, rot: 0, layer: '0' }); run(f, 'XCLIP', ['New', 'Rectangular', P(-10, -10), P(200, 200)], [ins.id]);
    const vis = (doc) => B.expand(doc.model[0], doc).filter((x) => x.type === 'line').map((x) => Math.round(x.p1.y - 60)).join(); ok(vis(f) === '-40,-10,0,10,40', 'chưa đặt mặt cắt: hiện đủ');
    const W = { '12,-12': '-10,0,10', '12,8': '10', '-8,-12': '-10', '60,-60': '-40,-10,0,10,40', '12,Remove': '-40,-10,0,10', 'Remove,-12': '-10,0,10,40' };
    for (const k in W) { run(f, 'XCLIP', ['Clipdepth', ...k.split(',').map((x) => (isNaN(+x) ? x : +x))], [ins.id]); ok(vis(f) === W[k], `Clipdepth ${k}: ${vis(f)}`); }
    run(f, 'XCLIP', ['Clipdepth', 12, 8], [ins.id]); ok(/không áp dụng/.test(run(f, 'XCLIP', ['Clipdepth', 8, 12], [ins.id]).join()) && vis(f) === '10', 'mặt trước nằm sau mặt sau: giữ như cũ');
    for (const ver of ['AC1015', 'AC1018', 'AC1032', 'dxf']) { const q = new CAD.Doc(); CAD.DXF.load(q, ver === 'dxf' ? CAD.DXF.save(f, { version: 'R2018' }) : CAD.DWG.write(f, { version: ver })); CAD.curDoc = q; ok(vis(q) === '10' && q.model[0].clip.fb[0] === 6 && q.model[0].clip.fb[1] === 4, `${ver}: giữ mặt cắt trước/sau và cao độ: ${vis(q)} ${JSON.stringify(q.model[0].clip.fb)}`); CAD.curDoc = f; }
    run(f, 'XCLIP', ['Clipdepth', 'Remove', 'Remove'], [ins.id]); ok(!f.model[0].clip.fb && vis(f) === '-40,-10,0,10,40', 'bỏ mặt cắt'); { const q = new CAD.Doc(); CAD.DXF.load(q, CAD.DWG.write(f, { version: 'AC1032' })); ok(!q.blocks.Q.ents.some((x) => x.zr), 'không có mặt cắt: nội dung khối vẫn ghi phẳng'); CAD.curDoc = f; }
    { const q = new CAD.Doc(); CAD.curDoc = q; q.blocks.N = { name: 'N', base: P(0, 0), ents: [Object.assign(ln(0, 0, 9, 0), { zr: [3, 3] })] }; q.blocks.M = { name: 'M', base: P(0, 0), ents: [{ type: 'insert', name: 'N', p: P(0, 0), sx: 2, sy: 2, rot: 0, layer: '0', zr: [10, 10] }] };
      const i = q.add({ type: 'insert', name: 'M', p: P(0, 0), sx: 1, sy: 1, rot: 0, layer: '0', clip: { pts: [P(-50, -50), P(50, -50), P(50, 50), P(-50, 50)], fb: [17, 15] } }); const n = () => B.expand(q.get(i.id), q).filter((x) => x.type === 'line').length; ok(n() === 1, 'khối lồng: cao độ 10 + 2 × 3 = 16'); q.get(i.id).clip = Object.assign({}, q.get(i.id).clip, { fb: [15, 0] }); ok(n() === 0, 'khối lồng ngoài mặt cắt trước'); void XC; }

    // gắn bản vẽ khác đơn vị: tự nhân tỉ lệ
    { const x = new CAD.Doc(); x.add(ln(0, 0, 2, 0)); x.units = 6; const h = new CAD.Doc(); CAD.curDoc = h; if (CAD.Units.of(x) === 6 && CAD.Units.of(h) === 4) {
      const cad = { doc: h, print: () => {}, prec: 4, selection: new Set(), commit: (l, fn) => { h.checkpoint(l); const o = fn(); h.emit('change'); return o; }, xattach: { name: 'MX', path: '.\\MX.dwg', at: 'D:\\A\\MX.dwg', ov: false, xd: x } }; const g = CAD.Commands.COMMANDS.XATTACH.fn(cad); g.next(); g.next(P(0, 0)); ok(h.model[0].sx === 1000 && nr(E.bbox(h.model[0], h).maxx, 2000), 'gắn tham chiếu mét vào bản vẽ mm: tỉ lệ 1000'); } else ok(false, 'biến đơn vị bản vẽ'); }
    CAD.curDoc = null;
  }

  // 1.6.40: ảnh gắn ngoài, cung nghiêng, đường dẫn theo chú thích, dung sai trong LEADER, MLEADER
  {
    console.log('— Ảnh (IMAGE), cung nghiêng, LEADER đi theo chú thích, MLEADER');
    const { G, E } = CAD, P = (x, y) => ({ x, y }), nr = (a, b, t = 1e-6) => Math.abs(a - b) < t, ML = CAD.MLeader;
    const run = (d, name, inp, pre) => { const out = [], cad = { doc: d, print: (m) => out.push(m), prec: 4, selection: new Set(pre || []), noDialog: true, commit: (l, fn) => { const lb = CAD.Leader.before(d); d.checkpoint(l); const o = fn(); CAD.Leader.after(d, lb); d.emit('change'); return o; } }; const g = CAD.Commands.COMMANDS[name].fn(cad); let r = g.next(), i = 0; while (!r.done && i < inp.length + 30) { const v = i < inp.length ? inp[i] : null; i++; r = g.next(v); } return out; };
    const back = (d, v) => { const q = new CAD.Doc(), st = CAD.DXF.load(q, /^AC/.test(v) ? CAD.DWG.write(d, { version: v }) : CAD.DXF.save(d, { version: v })); CAD.curDoc = d; return [q, st]; }, same = (a, b, skip = []) => { const o = []; const f = (x, y, p) => { if (typeof x === 'number' && typeof y === 'number') { if (Math.abs(x - y) > 1e-6 * Math.max(1, Math.abs(x))) o.push(p); return; } if (x && y && typeof x === 'object') { for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) if (!skip.includes(k)) f(x[k], y[k], p + '.' + k); return; } if (x !== y) o.push(p); }; f(a, b, ''); return o.join(' '); };
    const V5 = ['R2018', 'AC1015', 'AC1018', 'AC1024', 'AC1027', 'AC1032'];
    { // ảnh
      const d = new CAD.Doc(); CAD.curDoc = d; const im = d.add({ type: 'image', layer: '0', color: 'BYLAYER', p: P(10, 20), u: P(0.5, 0.2), v: P(-0.2, 0.5), px: P(200, 100), path: '.\\anh\\mat bang.png', ps: [1, 1], un: 0, br: 60, clip: [P(-0.5, -0.5), P(99.5, 49.5)], ct: 1, con: 1 });
      for (const v of V5) { const [q, st] = back(d, v), e = q.model[0]; ok(q.model.length === 1 && e.type === 'image' && e.path === im.path && nr(e.p.x, 10) && nr(e.u.y, 0.2) && nr(e.v.x, -0.2) && e.px.x === 200 && e.br === 60 && e.con && !st.unsupported.IMAGE, `ảnh giữ nguyên qua ${v}`); }
      const b = E.bbox(im, d), k = im.p.x; ok(G.bboxValid(b) && E.hitDist(im, P(im.p.x, im.p.y), d) < 1e3, 'ảnh có khung bao'); E.transform(im, [2, 0, 0, 2, 0, 0]); ok(nr(im.p.x, 2 * k) && nr(im.u.x, 1), 'ảnh: phóng tỉ lệ'); const s = CAD.DXF.save(d, { version: 'R12' }); ok(!/IMAGE/.test(s) && CAD.DXF.lastWarnings.some((x) => /ảnh|image/i.test(x)), 'R12: báo ảnh không lưu được');
    }
    { // cung, tròn, elip nằm trên mặt nghiêng: hình chiếu là elip
      const c = Math.SQRT1_2, dx = ['0', 'SECTION', '2', 'ENTITIES', '0', 'CIRCLE', '8', '0', '10', '10', '20', '0', '30', '0', '40', '5', '210', String(c), '220', '0', '230', String(c), '0', 'ARC', '8', '0', '10', '0', '20', '0', '30', '0', '40', '4', '50', '0', '51', '90', '210', '0', '220', String(-c), '230', String(c), '0', 'ENDSEC', '0', 'EOF'].join('\n'), d = new CAD.Doc(); CAD.DXF.load(d, dx); CAD.curDoc = d; const [e, a] = d.model;
      const be = E.bbox(e, d), ba = E.bbox(a, d); ok(e.type === 'ellipse' && nr(Math.min(be.maxx - be.minx, be.maxy - be.miny), 10 * c, 1e-3) && nr(Math.max(be.maxx - be.minx, be.maxy - be.miny), 10, 1e-3), `đường tròn nghiêng 45° chiếu thành elip: ${(be.maxx - be.minx).toFixed(3)} × ${(be.maxy - be.miny).toFixed(3)}`); ok(a.type === 'ellipse' && nr(ba.maxx - ba.minx, 4, 1e-3) && nr(ba.maxy - ba.miny, 4 * c, 1e-3), `cung nghiêng: ${(ba.maxx - ba.minx).toFixed(3)} × ${(ba.maxy - ba.miny).toFixed(3)}`);
      for (const v of ['R2018', 'AC1018', 'AC1032']) { const [q] = back(d, v); ok(q.model.length === 2 && same(E.bbox(q.model[0], q), be) === '' && same(E.bbox(q.model[1], q), ba) === '', `cung nghiêng giữ nguyên qua ${v}`); }
    }
    { // đường dẫn đi theo chú thích; dung sai trong LEADER
      const d = new CAD.Doc(); CAD.curDoc = d; run(d, 'LEADER', [P(0, 0), P(50, 30), null, 'ABC']); let L = d.model.find((x) => x.ldr), t = d.model.find((x) => x.type === 'text'); const p0 = L.pts.map((q) => P(q.x, q.y)); run(d, 'MOVE', [[t.id], P(0, 0), P(7, -4)]); L = d.get(L.id); const n = L.pts.length;
      ok(nr(L.pts[0].x, p0[0].x) && nr(L.pts[n - 1].x, p0[n - 1].x + 7) && nr(L.pts[n - 1].y, p0[n - 1].y - 4), 'dời chữ: cuối đường dẫn đi theo, đầu mũi tên đứng yên'); d.undo(); ok(nr(d.get(L.id).pts[n - 1].x, p0[n - 1].x), 'hoàn tác cả chữ và đường dẫn');
      const e = new CAD.Doc(); CAD.curDoc = e; run(e, 'LEADER', [P(0, 0), P(50, 30), null, null, 'Tolerance', 'Position', 'D0.05', 'None', 'A,B', 'No']); const f = e.model.find((x) => x.type === 'fcf'), l = e.model.find((x) => x.ldr); ok(f && l && l.ldr.ann === 1 && l.ldr.a === f.id && f.rows[0].tol === '0.05' && f.rows[0].dia, 'LEADER, Tolerance: khung dung sai gắn với đường dẫn'); const b = f && E.bbox(f, e); ok(b && nr((b.miny + b.maxy) / 2, 30, 0.01) && b.minx > 50, 'khung dung sai cạnh cuối đường dẫn');
    }
    { // MLEADER
      const d = new CAD.Doc(); CAD.curDoc = d; run(d, 'MLEADER', [P(0, 0), P(40, 30), 'Ong thep D50']); let e = d.model[0]; ok(e && e.type === 'mleader' && e.tx.s === 'Ong thep D50' && e.L.length === 1 && nr(e.L[0].p.x, 40) && nr(e.L[0].k, 8) && e.L[0].d.x === 1, 'MLEADER: chữ bên phải');
      const T = ML.textOf(e, d); ok(nr(T.p.x, 50) && nr(T.p.y, 32) && T.h === 4 && T.ha === 0 && T.va === 3, `chữ cách đoạn ngang một khe, giữa dòng đầu: ${T.p.x}, ${T.p.y}`); const Z = ML.pieces(e, d); ok(Z.filter((x) => x.type === 'line').length === 1 && Z.filter((x) => x.type === 'dim').length === 1 && Z.filter((x) => x.type === 'text').length === 1, 'MLEADER: đường, mũi tên, đoạn ngang, chữ');
      ok(E.hitDist(e, P(20, 15), d) < 0.01 && E.hitDist(e, P(44, 30), d) < 0.01 && nr(E.bbox(e, d).minx, 0), 'MLEADER: chọn được trên đường và đoạn ngang'); const cg = E.clone(e); E.moveGrip(cg, 0, P(-10, 5), d); ok(nr(cg.L[0].ln[0].pts[0].x, -10) && nr(cg.tx.p.x, 50), 'nắm đầu mũi tên: chỉ mũi tên dời'); const n = E.grips(cg, d).length; E.moveGrip(cg, n - 1, P(60, 42), d); ok(nr(cg.L[0].p.x, 50) && nr(cg.L[0].p.y, 40) && nr(cg.L[0].ln[0].pts[0].x, -10), 'nắm chữ: chữ và điểm nối dời, mũi tên đứng yên');
      run(d, 'MLEADEREDIT', [{ e, pt: P(20, 15) }, P(0, 60), P(120, 0), null]); e = d.get(e.id); ok(e.L.length === 2 && e.L[0].ln.length === 2 && e.L[1].d.x === -1 && e.L[1].ln.length === 1 && e.L[1].p.x > 60, 'MLEADEREDIT: thêm nhánh cùng phía và khác phía'); run(d, 'MLEADEREDIT', [{ e, pt: P(20, 15) }, 'Remove', P(1, 59), null]); e = d.get(e.id); ok(e.L[0].ln.length === 1 && nr(e.L[0].ln[0].pts[0].y, 0), 'MLEADEREDIT: bỏ đúng nhánh'); run(d, 'MLEADER', ['Leader', 'SPline', P(200, 0), P(160, 20), 'X\\Y']); ok(d.model[1].F[170] === 2 && ML.pieces(d.model[1], d)[0] && d.model[1].tx.s === 'X\\\\Y', 'MLEADER cong; dấu gạch chéo trong chữ được giữ');
      d.blocks.SO = { name: 'SO', base: P(0, 0), ents: [{ type: 'circle', c: P(0, 0), r: 5, layer: '0' }, { type: 'attdef', tag: 'N', prompt: 'So', def: '1', p: P(-1, -1), h: 3, rot: 0, ha: 0, va: 0, layer: '0' }] }; run(d, 'MLEADER', ['Content', 'Block', 'so', P(0, 200), P(-40, 230), '12']); const b = d.model[2]; ok(b && b.bk && b.bk.n === 'SO' && nr(b.bk.p.x, -53) && nr(b.bk.p.y, 230) && b.at[0].v === '12', `nội dung khối: mép khối chạm cuối đoạn ngang: ${b && b.bk && b.bk.p.x}`); ok(ML.parts(b, d).some((x) => x.text === '12') && ML.parts(b, d).some((x) => x.type === 'circle'), 'khối vẽ kèm giá trị thuộc tính');
      run(d, 'MLEADERSTYLE', ['Lon', 7, 5, 10, 3, 1]); ok(d.mls.length === 2 && d.cmls === 'Lon' && ML.find(d).F[45] === 7, 'MLEADERSTYLE: kiểu mới thành hiện hành'); run(d, 'MLEADER', [P(0, 300), P(40, 330), 'KIEU LON']); ok(d.model[3].sn === 'Lon' && d.model[3].C[41] === 7, 'đường dẫn mới dùng kiểu hiện hành'); ok(CAD.Blocks.usedNames(d).has('SO'), 'PURGE giữ khối dùng trong MLEADER');
      for (const v of V5) { const [q, st] = back(d, v), o = q.model.filter((x) => x.type === 'mleader'); ok(o.length === 4 && !st.unsupported.MULTILEADER && d.model.every((x, i) => { const w = JSON.parse(JSON.stringify(x)), z = JSON.parse(JSON.stringify(o[i])); const r = same(ML.pieces(w, d).map((y) => [y.type, y.p, y.pts, y.p1, y.p2, y.text, y.h]), ML.pieces(z, q).map((y) => [y.type, y.p, y.pts, y.p1, y.p2, y.text, y.h])); if (r) console.log(r); return !r; }) && q.mls.some((s) => s.n === 'Lon' && s.F[45] === 7), `MLEADER và kiểu giữ nguyên qua ${v}`); if (/^AC/.test(v)) ok(CAD.DWG.verify(d, CAD.DWG.write(d, { version: v })).length === 0, `${v}: kiểm lại tệp ghi`); }
      { const [q] = back(d, 'R12'); ok(q.model.filter((x) => x.type === 'mleader').length === 4 && nr(q.model[0].L[0].p.x, 40), 'R12: MLEADER đọc lại được'); }
      const m = E.clone(e), t0 = ML.textOf(e, d); E.transform(m, [-1, 0, 0, 1, 0, 0]); const t1 = ML.textOf(m, d), B0 = E.bbox(t0, d), B1 = E.bbox(t1, d); ok(nr(B1.minx, -B0.maxx, 0.01) && nr(B1.maxx, -B0.minx, 0.01) && nr(t1.rot, 0) && m.L[0].d.x === -1, 'lật gương: chữ vẫn đọc được, đúng chỗ đối xứng'); const k = E.clone(e); E.transform(k, [2, 0, 0, 2, 0, 0]); ok(nr(ML.textOf(k, d).h, 8) && nr(k.L[0].k, 16) && nr(ML.textOf(k, d).p.x, 100), 'phóng to: chữ, đoạn ngang theo tỉ lệ');
      const X = E.explode(b, d); ok(X.some((x) => x.type === 'insert' && x.name === 'SO') && X.some((x) => x.type === 'line') && !X.some((x) => x.type === 'mleader'), 'EXPLODE MLEADER'); const L2 = ML.list(d).map((s) => JSON.parse(JSON.stringify(s))); L2.find((s) => s.n === 'Lon').F[45] = 9; ML.setStyles(d, L2, 'Lon'); ok(d.model[3].C[41] === 9 && d.model[0].C[41] === 4, 'sửa kiểu: chỉ đường dẫn dùng kiểu đó đổi theo');
    }
    CAD.curDoc = null;
  }

  // 1.6.41: bảng thuộc tính lái xoay/lật/cực, kiểu đảo, gốc mẫu tô, mặt cắt liên kết trong khối
  {
    const B = CAD.Blocks, H = CAD.Hatch, C = CAD.Cons, V = CAD.Commands.vars, P = (x, y) => ({ x, y }), nr = (a, b, t = 1e-6) => Math.abs(a - b) <= t;
    const mkd = () => { const d = new CAD.Doc(); CAD.curDoc = d; d.on((k) => { if (k === 'change') H.updateAssoc(d); }); return d; };
    const run = (d, name, inp) => { CAD.curDoc = d; const out = [], cad = { doc: d, print: (m) => out.push(m), prec: 4, selection: new Set(), noDialog: true, commit: (l, fn) => { d.checkpoint(l); const o = fn(); d.emit('change'); return o; } }; const g = CAD.Commands.COMMANDS[name].fn(cad); let r = g.next(), i = 0; while (!r.done && i < inp.length + 30) { const v = i < inp.length ? inp[i] : null; i++; r = g.next(v); } return out; };
    V.hatchPat = 'ANSI31'; V.hatchScale = 1; V.hatchAng = 0;
    const rc = (x, y, w, h) => ({ type: 'pline', layer: '0', closed: true, pts: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(([a, b]) => ({ x: a, y: b, b: 0 })) });
    const forms = (d) => [['DXF', CAD.DXF.save(d)], ['DWG 2000', CAD.DWG.write(d, { version: 'AC1015' })], ['DWG 2018', CAD.DWG.write(d, { version: 'AC1032' })]].map(([n, u]) => { const z = new CAD.Doc(); if (typeof u === 'string') CAD.DXF.load(z, u); else CAD.DXF.load(z, CAD.DWG.toDXF ? CAD.DWG.toDXF(u) : u); CAD.curDoc = z; return [n, z]; });
    { // bảng thuộc tính
      const d = mkd(), bk = (o, k) => Object.assign(o, { bk: k }), ents = () => [bk(rc(0, 0, 20, 10), 'a'), { type: 'line', layer: '0', bk: 'b', p1: P(30, 0), p2: P(45, 0) }, { type: 'circle', layer: '0', bk: 'c', c: P(60, 0), r: 3 }];
      const cp = (cols) => ({ vars: [{ n: 'Ten', x: '', v: 'A', id: 40, t: 'text', u: 1 }], table: { cols: ['Ten', ...cols], rows: [['A', 0, false, 10, 0], ['B', 90, true, 20, 45], ['C', 200, false, 15, 300]], free: 1, name: 'Block Table1', at: P(0, -10), gp: P(0, -10) } });
      d.blocks.SM = { name: 'SM', base: P(0, 0), cons: [], ents: ents(), dyn: { rot: { c: P(30, 0), a0: 0, r: 15, keys: ['b'] }, flip: { p1: P(10, -5), p2: P(10, 15), keys: ['a'] }, polar: { p1: P(50, 0), p2: P(60, 0), frame: { minx: 55, miny: -5, maxx: 65, maxy: 5 }, sel: ['c'] }, cp: cp(['@4', '@2', '@5.d', '@5.a']) } };
      d.blocks.AG = { name: 'AG', base: P(0, 0), cons: [], ents: ents(), dyn: { ag: { params: [{ id: 11, t: 'rot', p1: P(30, 0), p2: P(45, 0), name: 'Angle1', label: 'Goc' }, { id: 12, t: 'flip', p1: P(10, -5), p2: P(10, 15), name: 'Flip1', label: 'Lat' }, { id: 13, t: 'pol', p1: P(50, 0), p2: P(60, 0), name: 'Polar1', label: 'Cuc' }], acts: [{ t: 'rot', pid: 11, keys: ['b'], dep: true, bpid: 11, prm: [] }, { t: 'flip', pid: 12, keys: ['a'], prm: [] }, { t: 'pstretch', pid: 13, frame: { minx: 55, miny: -5, maxx: 65, maxy: 5 }, sel: ['c'], keys: [], prm: [] }] }, cp: cp(['@11', '@12', '@13.d', '@13.a']) } };
      const row = (e, dd, k) => { const T = dd.blocks[e.name].dyn.cp.table; return B.setCp(e, dd, Object.fromEntries(T.cols.map((c, j) => [c, T.rows[k][j]]))); };
      for (const n of ['SM', 'AG']) for (let k = 0; k < 3; k++) { const e = d.add({ type: 'insert', layer: '0', name: n, p: P(k * 100, n === 'SM' ? 0 : 100), sx: 1, sy: 1, rot: 0 }), er = row(e, d, k), X = CAD.E.explode(e, d), l = X.find((x) => x.type === 'line'), c = X.find((x) => x.type === 'circle'), [, a, , r, g] = d.blocks[n].dyn.cp.table.rows[k];
        ok(!er && B.cpRow(B.cpRef(e, d), e) === k, `bảng lái ${n}: dòng ${k + 1} — ${er}`); ok(nr(G.normAng(G.ang(l.p1, l.p2) - G.rad(a)) % (2 * Math.PI), 0, 1e-6) || nr(Math.cos(G.ang(l.p1, l.p2) - G.rad(a)), 1), `bảng lái ${n}: góc xoay dòng ${k + 1}`);
        ok(G.dist(c.c, P(e.p.x + 50 + r * Math.cos(G.rad(g)), e.p.y + r * Math.sin(G.rad(g)))) < 1e-6, `bảng lái ${n}: vị trí cực dòng ${k + 1}`); }
      const free = d.add({ type: 'insert', layer: '0', name: 'SM', p: P(300, 0), sx: 1, sy: 1, rot: 0 }); row(free, d, 1); B.setDyn(free, d, { ang: 1 }); ok(B.cpRow(B.cpRef(free, d), free) === -1, 'đổi riêng một tham số: không còn khớp dòng nào');
      ok(C.checkTable(Object.assign(mkd(), { edit: { kind: 'BEDIT', dyn: d.blocks.SM.dyn } }), { cols: ['Ten', '@2'], rows: [['A', 'sai']], free: 1 }).err, 'ô cột lật nhập sai: báo');
      const x = CAD.DXF.save(d); ok(/\n *301\r?\nUpdatedFlip/.test(x) && /\n *170\r?\n *70\r?\n *171\r?\n *1\r?\n/.test(x), 'ghi ô lật: kiểu 70, giá trị mã 171'); ok(/\n *170\r?\n *1\r?\n *171\r?\n *-1\r?\n *300\r?\n\r?\n *301\r?\nUpdatedAngle/.test(x), 'cột góc cực: thuộc tính số 1 của tham số');
      for (const [n, z] of forms(d)) { const L = z.model.filter((e) => e.type === 'insert').slice(0, 6); ok(L.length === 6 && L.every((e, i) => B.cpRow(B.cpRef(e, z), e) === i % 3), `${n}: bảng và dòng của tham chiếu đọc lại đúng`); }
      { // khối của AutoCAD (không có XDATA của CADIQQ)
        const y = x.replace(/\n1001\r?\nCADIQQ\r?\n(1000\r?\n.*\r?\n)+/g, '\n'), z = mkd(); CAD.DXF.load(z, y); const b = z.blocks.AG, T = b && b.dyn && b.dyn.cp && b.dyn.cp.table; ok(!!T && T.rows.length === 3 && T.cols.length === 5 && T.rows[1].includes(true) && T.rows[1].some((v) => nr(v, 45)) && T.rows[1].some((v) => nr(v, 90)), 'đồ thị AutoCAD: bảng có cột xoay, lật, cực đọc được');
      }
    }
    { // kiểu đảo, chữ, gốc mẫu
      const d = mkd(); for (const q of [[0, 100], [10, 80], [20, 60], [30, 40]]) d.add(rc(q[0], q[0], q[1], q[1])); const t = d.add({ type: 'text', layer: '0', p: P(15, 3), text: 'Hx', h: 5, rot: 0 }), hs = () => d.model.filter((e) => e.type === 'hatch'), box = Math.abs(H.loopArea(H.textLoops(t, d)[0]));
      const S = [10000 - 6400 + 3600 - 1600, 3600, 10000], fillA = (h) => H.trapezoids(h).reduce((s, t) => s + Math.abs((t[1].x - t[0].x + t[3].x - t[2].x) * (t[2].y - t[0].y) / 2), 0), old = V.hpIsl; ok(old === 1, 'mặc định: Outer như AutoCAD');
      for (let k = 0; k < 3; k++) { V.hpIsl = k; run(d, 'HATCH', [P(5, 95), null]); const h = hs()[k]; ok((h.isl || 0) === k && nr(CAD.E.area(h), S[k]) && nr(fillA(h), S[k] - (k < 2 ? box : 0), 1e-6), `kiểu đảo ${k}: diện tích ${CAD.E.area(h)} (như AREA của AutoCAD, không trừ chữ), phần tô ${fillA(h)}`); ok(h.loops.length === 5 && h.assoc && h.assoc.opt.length === 3, 'giữ mọi vòng, chữ và đảo sâu là biên phụ'); }
      V.hpIsl = 1; run(d, 'HATCH', ['Origin', 'top Right', P(5, 95), P(25, 50), null]); const h4 = hs()[3]; ok(nr(CAD.E.area(h4), S[0]), 'Outer, chọn hai vùng lồng nhau'); run(d, 'HATCH', ['Origin', P(3, 7), 'No', P(5, 95), null]); const h5 = hs()[4]; ok(h5.org.x === 3 && h5.org.y === 7, 'gốc mẫu chọn điểm');
      for (const [n, z] of [...forms(d), ['R12', (() => { const z = new CAD.Doc(); CAD.DXF.load(z, CAD.DXF.save(d, 'R12')); return z; })()]]) { const L = z.model.filter((e) => e.type === 'hatch'); ok(L.length === 5 && L.every((h, i) => (h.isl || 0) === (hs()[i].isl || 0) && nr(CAD.E.area(h), CAD.E.area(hs()[i]), 1e-4)), `${n}: kiểu đảo và vùng tô giữ nguyên`); ok(L[4] && L[4].org && nr(L[4].org.x, 3) && nr(L[4].org.y, 7), `${n}: gốc mẫu giữ nguyên`); }
      run(d, 'HATCHEDIT', [[h4.id], 'Islands', 'Ignore']); ok(nr(CAD.E.area(h4), 10000) && h4.assoc, 'HATCHEDIT Islands'); run(d, 'HATCHEDIT', [[h4.id], 'Origin', 'bottom Left']); ok(h4.org.x === 0 && h4.org.y === 0, 'HATCHEDIT Origin theo góc khung');
      run(d, 'MOVE', [[t.id], P(0, 0), P(20, 0)]); ok(hs()[1].assoc && nr(fillA(hs()[1]), S[1] - box, 1e-6) && H.effLoops(hs()[1]).some((l) => H.isText(l) && l[0].x > 30), 'dời chữ: chỗ chừa đi theo'); run(d, 'ERASE', [[t.id]]); ok(hs()[1].assoc && nr(CAD.E.area(hs()[1]), 3600), 'xoá chữ: lấp lại, vẫn liên kết');
      const e2 = mkd(); e2.add(rc(0, 0, 50, 50)); run(e2, 'HPORIGIN', [P(4, 5)]); run(e2, 'HPISLANDDETECTION', ['Normal']); run(e2, 'HATCH', [P(5, 5), null]); const g = e2.model.find((e) => e.type === 'hatch'); ok(!g.isl && g.org.x === 4 && g.org.y === 5, 'HPORIGIN, HPISLANDDETECTION'); V.hpIsl = old;
    }
    { // mặt cắt liên kết trong khối
      const d = mkd(); d.add(rc(0, 0, 100, 50)); d.add({ type: 'circle', layer: '0', c: P(80, 25), r: 10 }); run(d, 'HATCH', [P(5, 5), null]); const all = d.model.slice(); B.define(d, 'KH', P(0, 0), all); d.remove(all.map((e) => e.id)); const blk = d.blocks.KH, hb = () => blk.ents.find((e) => e.type === 'hatch'), A0 = 5000 - Math.PI * 100;
      const ins = d.add({ type: 'insert', layer: '0', name: 'KH', p: P(200, 0), sx: 1, sy: 1, rot: 0 }), hi = (e, z) => CAD.E.explode(e, z).find((x) => x.type === 'hatch'); ok(hb().assoc && hb().assoc.src.every((k) => typeof k === 'string') && nr(CAD.E.area(hi(ins, d)), A0), 'BLOCK: mặt cắt giữ liên kết'); ok(hb().assoc.seeds[0].x === 5, 'bung khối không sửa định nghĩa');
      B.beginBedit(d, 'KH'); const c = d.model.find((e) => e.type === 'circle'), h = d.model.find((e) => e.type === 'hatch'); ok(h.assoc && h.assoc.src.includes(c.id), 'BEDIT: liên kết theo id'); run(d, 'MOVE', [[c.id], P(0, 0), P(-30, 0)]); B.endEdit(d, true); ok(hb().assoc && hb().loops[1].some((p) => p.x < 45), 'BEDIT: dời biên, mặt cắt theo và lưu vào khối');
      const k = Object.fromEntries(blk.ents.map((e) => [e.type, e.bk])); blk.dyn = { stretch: { p1: P(0, 0), p2: P(100, 0), frame: { minx: 40, miny: -5, maxx: 110, maxy: 60 }, sel: [k.pline, k.circle] } }; d.blockVer++; ins.dyn = { dist: 150 }; ok(nr(CAD.E.area(hi(ins, d)), A0 + 2500), 'khối động kéo giãn: mặt cắt dò lại theo biên');
      for (const [n, z] of forms(d)) { const q = z.blocks.KH && z.blocks.KH.ents.find((e) => e.type === 'hatch'); ok(q && q.assoc && nr(CAD.E.area(hi(z.model[0], z)), A0 + 2500, 1e-4), `${n}: mặt cắt trong khối đọc lại vẫn liên kết`); }
      run(d, 'EXPLODE', [[ins.id]]); const hx = d.model.find((e) => e.type === 'hatch'), cx = d.model.find((e) => e.type === 'circle'); ok(hx.assoc && hx.assoc.src.includes(cx.id), 'EXPLODE: mặt cắt liên kết với các mảnh'); ok(B.wblockDoc(d, { block: 'KH' }).model.find((e) => e.type === 'hatch').assoc, 'WBLOCK: giữ liên kết');
    }
    CAD.curDoc = null;
  }

  // 1.6.42: bảng kiểu nét in (.ctb), tuỳ chọn (OPTIONS)
  {
    const P = (x, y) => ({ x, y }), PS = CAD.PStyle, V = CAD.View, svgOf = (d, o, box, lay) => { CAD.curDoc = d; const v = Object.create(V.prototype); v.doc = d; v.bg = '#1e232b'; return v.toSVG(box || null, lay, o); };
    const ln = (d, y, o) => d.add(Object.assign({ type: 'line', layer: '0', p1: P(0, y), p2: P(100, y), color: 1 }, o)), tag = (s) => [...s.matchAll(/<(line|path|polyline)[^>]*stroke="(#\w+)"[^>]*>/g)].map((m) => m[0]);
    { // màu in: đo từ bản in PDF của AutoCAD
      const C = (c) => PS.aciPlot(c); ok(C(7) === '#000000' && C(8) === '#808080' && C(9) === '#dcdcdc' && C(1) === '#ff0000' && C(250) === '#545454' && C(255) === '#fafafa', 'CTB: màu in của ACI 1, 7–9, 250, 255');
      ok(C(13) === '#dd6e6e' && C(23) === '#dd8a6e', `CTB: màu in ACI 13, 23 như AutoCAD: ${C(13)} ${C(23)}`);
      const pen = (n, c) => PS.penOf(PS.BUILTIN[n](), c); ok(pen('monochrome.ctb', 30).col === '#000000' && pen('Grayscale.ctb', 1).col === '#4c4c4c' && pen('Screening 50%.ctb', 1).col === '#ff8080' && pen('acad.ctb', 5).col === '#0000ff', 'CTB có sẵn: đen, thang xám, độ đậm 50%');
      ok(pen('Fill Patterns.ctb', 2).fill === 65 && pen('Fill Patterns.ctb', 1).fill === 0 && pen('DWF Virtual Pens.ctb', 3).lw === 0, 'CTB có sẵn: kiểu tô, DWF Virtual Pens'); ok(PS.screen('#204060', 50) === '#90a0b0', 'CTB: độ đậm áp cả lên màu đặt riêng'); ok(PS.penOf(PS.make('a.ctb', () => ({ col: '#204060', pol: 3 })), 11).col === PS.aciPlot(11), 'CTB: màu riêng kèm thang xám in màu đối tượng, như AutoCAD');
    }
    const T = PS.make('Thu.ctb', (c) => (c === 1 ? { col: '#0000ff', lw: 14 } : c === 2 ? { lt: 1, end: 0, join: 0 } : c === 3 ? { fill: 65 } : null), 'mô tả');
    { // áp vào bản in
      const d = new CAD.Doc(); ln(d, 0); ln(d, 10, { color: 2, lw: 0.5 }); ln(d, 20, { color: '#ff0000', lw: 0.7 }); ln(d, 30, { color: 4 });
      const box = { minx: -10, miny: -10, maxx: 110, maxy: 50 }, s = tag(svgOf(d, { ctb: T, unit: 1, pad: 0 }, box));
      ok(/stroke="#0000ff" stroke-width="0.5"/.test(s[0]) && /stroke-width="0.5" stroke-linecap="butt" stroke-linejoin="miter" stroke-dasharray="3.81 2.54"/.test(s[1]), 'In theo CTB: màu, bề dày, kiểu nét, đầu nét: ' + s[0]);
      ok(/stroke="#ff0000" stroke-width="0.7"/.test(s[2]) && /stroke="#00ffff" stroke-width="0.25"/.test(s[3]), 'In theo CTB: màu RGB không theo bảng; bề dày mặc định 0,25');
      const k = tag(svgOf(d, { ctb: T, unit: 100, pad: 0 }, box)); ok(/stroke-width="50"/.test(k[0]) && /stroke-dasharray="381 254"/.test(k[1]), 'In 1:100: bề dày, kiểu nét đúng mm trên giấy');
      ok(/stroke-width="0.05"/.test(tag(svgOf(d, { unit: 1, pad: 0, noLw: true }, box))[1]), 'Không in bề dày nét'); ok(tag(svgOf(d, { ctb: T, unit: 1, pad: 0, mono: true }, box)).every((x) => /stroke="#000000"/.test(x)), 'In đen trắng thắng bảng nét');
      d.add({ type: 'solid', layer: '0', color: 3, pts: [P(0, 0), P(10, 0), P(0, 10), P(10, 10)] }); const f = svgOf(d, { ctb: T, unit: 1, pad: 0 }, box); ok(/<clipPath id="cqf0"><path d="M10,/.test(f) && /clip-path="url\(#cqf0\)" fill="none" stroke="#00ff00" stroke-width="0.169\d*" stroke-dasharray="0.169\d*"/.test(f) && !/<pattern/.test(f), 'CTB: kiểu tô ô cờ cho hình đặc, vẽ bằng nét');
    }
    { // lưu trong bản vẽ: DXF, DWG 2000 → 2018, bản tự lưu, hoàn tác
      const d = new CAD.Doc(); ln(d, 0); CAD.Layout.newLayout(d, 'A', { paper: 'A3' }); CAD.Layout.newLayout(d, 'B', { paper: 'A4' }); d.layouts[0].ctb = 'monochrome.ctb'; d.layouts[1].pf = 128 | 64; d.msPlot = { ctb: 'acad.ctb' };
      const chk = (z, n) => ok(z.layouts[0].ctb === 'monochrome.ctb' && z.layouts[0].pf == null && !z.layouts[1].ctb && z.layouts[1].pf === 192 && z.msPlot && z.msPlot.ctb === 'acad.ctb', `${n}: giữ bảng nét, cờ in của layout và mô hình ${JSON.stringify([z.layouts.map((l) => [l.ctb, l.pf]), z.msPlot])}`);
      const load = (u) => { const z = new CAD.Doc(); CAD.DXF.load(z, u); return z; }; chk(load(CAD.DXF.save(d)), 'DXF');
      for (const v of ['AC1015', 'AC1018', 'AC1024', 'AC1027', 'AC1032']) chk(load(CAD.DWG.toDXF ? CAD.DWG.toDXF(CAD.DWG.write(d, { version: v })) : CAD.DWG.write(d, { version: v })), 'DWG ' + v);
      const z = new CAD.Doc(); z.load(JSON.parse(d.state())); chk(z, 'Tự lưu'); d.checkpoint('x'); delete d.msPlot; d.layouts[0].ctb = ''; d.undo(); chk(d, 'Hoàn tác'); const e = new CAD.Doc(); ok(!load(CAD.DXF.save(e)).msPlot, 'Bản vẽ không đặt bảng nét: không sinh msPlot');
    }
    pendingAsync.push(async () => { // tệp .ctb
      for (const k of ['CompressionStream', 'DecompressionStream', 'Response', 'Blob']) ctx[k] = globalThis[k]; const u = await PS.write(T), dv = new DataView(u.buffer);
      ok(Buffer.from(u.subarray(0, 48)).toString('latin1') === 'PIAFILEVERSION_2.0,CTBVER1,compress\r\npmzlibcodec' && dv.getUint32(56, true) === u.length - 60, '.ctb: đầu tệp như AutoCAD'); const zl = require('zlib'), raw = zl.inflateSync(Buffer.from(u.subarray(60)));
      ok(raw.length === dv.getUint32(52, true) && /\n {2}color=-1040187137\n[^}]*color_policy=5\n/.test(raw.toString('latin1')), '.ctb: cỡ gốc, màu đặt riêng'); let a = 1, b = 0; for (const x of u.subarray(60)) { a = (a + x) % 65521; b = (b + a) % 65521; } ok(((b << 16) | a) >>> 0 === dv.getUint32(48, true), '.ctb: adler32 của phần nén');
      const q = await PS.parse(u, 'Thu.ctb'); ok(JSON.stringify(q.st) === JSON.stringify(T.st) && JSON.stringify(q.lws) === JSON.stringify(T.lws), '.ctb: ghi rồi đọc lại y nguyên'); const w = await PS.parse(await PS.write(PS.make('T.ctb', () => ({ col: '#ffffff' }))), 'T.ctb'); ok(w.st[0].col === '#ffffff', '.ctb: màu trắng đặt riêng');
      const bad = async (x) => { try { await PS.parse(x, 'a.ctb'); return ''; } catch (e) { return String(e.message); } }; ok(/\.stb/.test(await bad(Buffer.from('PIAFILEVERSION_2.0,STBVER1,compress\r\npmzlibcodec' + 'x'.repeat(40)))) && /không phải tệp/.test(await bad(Buffer.from('hello world'))) && !!(await bad(u.subarray(0, 400))), '.ctb: tệp theo tên, tệp lạ, tệp cụt → báo lỗi');
      ok((await PS.load('MONOCHROME.CTB')).st[5].col === '#000000' && (await PS.load('khong-co.ctb')) === null && (await PS.load('../x.ctb')) === null, 'Nạp bảng theo tên, không phân biệt hoa thường'); const L = await PS.list(); ok(L.length === 9 && L.every((o) => o.src === 'built'), 'Danh sách bảng có sẵn');
      // thư mục trên máy
      const N = require('../electron/plotstyles'), os = require('os'), t = fs.mkdtempSync(path.join(os.tmpdir(), 'cadiqq-ps-')); try {
        const mk = (y) => { const p = path.join(t, 'Autodesk', 'AutoCAD ' + y, 'R25', 'enu', 'Plotters', 'Plot Styles'); fs.mkdirSync(p, { recursive: true }); fs.writeFileSync(path.join(p, 'acad.ctb'), 'y' + y); return p; }; mk(2024); mk(2027); const u0 = path.join(t, 'user'); fs.mkdirSync(u0); fs.writeFileSync(path.join(u0, 'Rieng.CTB'), 'r'); fs.writeFileSync(path.join(u0, 'a.txt'), 'x');
        const A = N.acadDirs(t), W = [['user', u0], ...A.map((x) => ['acad', x])]; ok(A.length === 2 && /2027/.test(A[0]) && String(N.read(W, 'ACAD.CTB')) === 'y2027' && String(N.read(W, 'rieng.ctb')) === 'r' && N.read(W, '..\\a.ctb') === null && N.read(W, 'a.txt') === null, 'Tìm .ctb: đời AutoCAD mới trước, chặn đường dẫn'); ok(JSON.stringify(N.list(W)) === '[{"name":"Rieng.CTB","src":"user"},{"name":"acad.ctb","src":"acad"}]', 'Liệt kê .ctb'); ok(N.dirs(['x', path.join(t, 'a'), 5]).length === 1, 'Thư mục trong OPTIONS: chỉ nhận đường dẫn tuyệt đối');
        const { xrefFind } = require('../electron/xreffind'); fs.writeFileSync(path.join(u0, 'nen.dwg'), 'x'); ok((xrefFind('C:\\khong\\nen.dwg', path.join(t, 'chu.dwg'), undefined, [u0]) || {}).path === path.join(u0, 'nen.dwg') && !xrefFind('C:\\khong\\nen.dwg', path.join(t, 'chu.dwg')), 'Tham chiếu: tìm trong thư mục thêm');
      } finally { fs.rmSync(t, { recursive: true, force: true }); }
    });
    { // OPTIONS
      const O = CAD.Options, c = O.clean({ bg: 'red', cross: 500, pick: '7', grips: 0, saveFmt: 'X', dirCtb: ['a', 3, ''], la: 1, crossCol: '#ABCDEF', asSec: NaN }); ok(c.bg === '#1e232b' && c.cross === 100 && c.pick === 5 && c.grips === true && c.saveFmt === 'R2018' && c.dirCtb.length === 1 && !('la' in c) && c.crossCol === '#abcdef' && c.asSec === 1.5, 'OPTIONS: lọc giá trị sai'); ok(O.clean({}).dirCtb !== O.clean({}).dirCtb, 'OPTIONS: danh sách mặc định không dùng chung');
      const view = { ui0: {} }, app = { opt: O.clean({}), view, saveSettings() { this.sv = 1; }, print() {} }; for (const [n, v, k, w] of [['PICKBOX', 9, 'pick', 9], ['GRIPS', 0, 'grips', false], ['CURSORSIZE', 20, 'cross', 20], ['GRIPSIZE', 99, 'grip', 4], ['SAVETIME', 2, 'asSec', 120], ['ISAVEBAK', 0, 'bak', false]]) { const g = CAD.Commands.COMMANDS[n].fn(app); g.next(); g.next(v); ok(app.opt[k] === w, `${n} = ${v} → ${app.opt[k]}`); } ok(view.ui0.pick === 9 && view.ui0.grips === false && app.sv, 'Biến hệ thống áp vào khung nhìn và lưu lại');
      const A = Object.create(V.prototype); A.doc = { curLayout: () => null }; A.bg = '#ffffff'; ok(A.lightBg && A.ink === '#20252d', 'Nền sáng: con trỏ màu tối'); A.bg = '#1e232b'; ok(!A.lightBg && A.ink === '#e6edf3', 'Nền tối: con trỏ màu sáng'); for (const n of ['OPTIONS', 'STYLESMANAGER', 'PREVIEW']) ok(!!CAD.Commands.COMMANDS[n], 'Có lệnh ' + n);
      CAD.Layout.defCtb = 'acad.ctb'; const d = new CAD.Doc(); CAD.Layout.newLayout(d, 'A', {}); CAD.Layout.defCtb = ''; ok(d.layouts[0].ctb === 'acad.ctb', 'Layout mới lấy bảng nét mặc định');
    }
    CAD.curDoc = null;
  }

  // 1.6.44: canh, gom, ngắt đường dẫn nhiều nhánh; kiểu hiện hành lưu vào tệp (số liệu đo từ AutoCAD 2027)
  {
    console.log('— MLEADERALIGN, MLEADERCOLLECT, DIMBREAK, CMLEADERSTYLE');
    const { G, E } = CAD, ML = CAD.MLeader, P = (x, y) => ({ x, y }), nr = (a, b, t = 1e-6) => Math.abs(a - b) < t, V5 = ['R2018', 'AC1015', 'AC1018', 'AC1024', 'AC1027', 'AC1032'];
    const run = (d, name, inp) => { const out = [], cad = { doc: d, print: (m) => out.push(m), prec: 4, selection: new Set(), noDialog: true, commit: (l, fn) => { const lb = CAD.Leader.before(d); d.checkpoint(l); const o = fn(); CAD.Leader.after(d, lb); d.emit('change'); return o; } }; const g = CAD.Commands.COMMANDS[name].fn(cad); let r = g.next(), i = 0; while (!r.done && i < inp.length + 30) { const v = i < inp.length ? inp[i] : null; i++; r = g.next(v); } return out; };
    const mk = (d, pts, o) => { const e = ML.create(d, Object.assign({ pts }, o)); e.layer = '0'; e.color = 'BYLAYER'; return d.add(e); }, back = (d, v) => { const q = new CAD.Doc(); CAD.DXF.load(q, /^AC/.test(v) ? CAD.DWG.write(d, { version: v }) : CAD.DXF.save(d, { version: v })); CAD.curDoc = d; return q; };
    const mls = () => { const d = new CAD.Doc(); CAD.curDoc = d; mk(d, [P(0, 0), P(20, 30)], { s: 'AAA' }); mk(d, [P(5, -10), P(33, 12)], { s: 'BBB' }); mk(d, [P(-5, -20), P(41, -9)], { s: 'DDDDD' }); return d; }, at = (e, x, y, t = 1e-4) => nr(e.L[0].p.x, x, t) && nr(e.L[0].p.y, y, t);
    { // canh
      let d = mls(), m = d.model, ids = m.map((e) => e.id); run(d, 'MLEADERALIGN', [ids, { e: m[0] }, P(60, 60)]); ok(at(d.model[0], 20, 30) && at(d.model[2], 11.71726, 22.23493) && nr(d.model[1].tx.p.x - d.model[1].L[0].p.x, 10), 'canh theo hướng: chiếu vuông góc lên đường canh, đường dẫn mẫu đứng yên'); ok(d.model.every((e, i) => nr(e.L[0].ln[0].pts[0].x, [0, 5, -5][i])), 'canh: đầu mũi tên đứng yên'); d.undo(); ok(at(d.model[2], 41, -9), 'hoàn tác canh');
      run(d, 'MLEADERALIGN', [ids, 'Options', 'Parallel', { e: d.model[0] }]); ok(at(d.model[1], 24.75231, 19.62847) && at(d.model[2], 21.23562, 19.35343), 'canh song song: giữ độ dài đoạn dẫn');
      d = mls(); run(d, 'MLEADERALIGN', [d.model.map((e) => e.id), 'Options', 'Distribute', P(100, 50), P(100, -50)]); ok(at(d.model[0], 92, 50) && at(d.model[1], 92, 0) && at(d.model[2], 92, -50), 'chia đều giữa hai điểm');
      d = mls(); run(d, 'MLEADERALIGN', [d.model.map((e) => e.id), 'Options', 'Spacing', 10, { e: d.model[0] }, P(28, -50)]); ok(at(d.model[0], 20, 30) && at(d.model[1], 20, 16) && at(d.model[2], 20, 2), 'cách đều: khoảng trống 10 giữa các khung chữ'); run(d, 'MLEADERALIGN', [[], null]);
      d = mls(); d.touch(d.model[1]); d.model[1].L[0].ln[0].pts = [P(200, 0)]; run(d, 'MLEADERALIGN', [d.model.map((e) => e.id), 'Options', 'Current', { e: d.model[0] }, P(28, -50)]); const e = d.model[1], w = E.bbox(ML.textOf(e, d), d); ok(e.L[0].d.x === -1 && nr(w.minx, 30, 1e-3) && nr(e.L[0].p.x, w.maxx + 10, 1e-3), 'đầu mũi tên ở phía bên kia: đường dẫn nối sang mép phải');
    }
    { // gom
      const bl = () => { const d = new CAD.Doc(); CAD.curDoc = d; for (const [n, w, h] of [['A', 6, 10], ['B', 12, 4], ['C', 4, 4]]) d.blocks[n] = { name: n, base: P(0, 0), ents: [{ type: 'pline', layer: '0', closed: true, pts: [P(0, 0), P(w, 0), P(w, h), P(0, h)].map((q) => Object.assign(q, { b: 0 })) }] }; ['A', 'B', 'C'].forEach((n, i) => mk(d, [P(i * 10, -i * 10), P(30 + i * 10, 20 - i * 10)], { blk: n })); return d; };
      const go = (inp) => { const d = bl(); run(d, 'MLEADERCOLLECT', [d.model.map((e) => e.id), ...inp]); return d.model; }, b = (e, x, y) => nr(e.bk.p.x, x) && nr(e.bk.p.y, y);
      let m = go(['Horizontal', P(80, 60)]); ok(b(m[0], 80, 50) && b(m[1], 86, 56) && b(m[2], 98, 56) && at(m[0], 72, 55) && !m[1].L.length && !m[2].L.length && nr(m[0].L[0].ln[0].pts[0].x, 20), 'gom ngang: một đường dẫn, đầu mũi tên của cái chọn sau cùng');
      m = go(['Vertical', P(80, 60)]); ok(b(m[1], 80, 46) && b(m[2], 80, 42) && at(m[2], 72, 44) && !m[0].L.length, 'gom dọc: đường dẫn nối vào khối cuối'); m = go(['Wrap', 20, P(80, 60)]); ok(b(m[1], 86, 56) && b(m[2], 80, 46) && at(m[0], 72, 55), 'gom xuống dòng theo bề rộng');
      m = go(['Horizontal', P(-60, 60)]); ok(at(m[2], -60 + 22 + 8, 58) && m[2].L[0].d.x === -1, 'gom: đầu mũi tên bên phải thì nối mép phải'); const d = bl(); mk(d, [P(0, 100), P(20, 120)], { s: 'CHU' }); const o = run(d, 'MLEADERCOLLECT', [[d.model[3].id, d.model[0].id]]); ok(o.length === 2 && d.model.every((e) => e.L.length === 1), 'gom: bỏ qua đường dẫn chữ, thiếu khối thì báo');
      const D = bl(); run(D, 'MLEADERCOLLECT', [D.model.map((e) => e.id), 'Horizontal', P(80, 60)]); for (const v of V5) { const q = back(D, v); ok(q.model.length === 3 && q.model[0].L.length === 1 && !q.model[1].L.length && nr(q.model[2].bk.p.x, 98), `nhóm đã gom giữ nguyên qua ${v}`); }
    }
    { // ngắt
      const d = new CAD.Doc(); CAD.curDoc = d; const row = (y, x) => { const e = mk(d, [P(0, y), ...(x || []), P(100, y)], { s: 'R' }); return e.id; }, br = (id) => d.get(id).L[0].ln[0].br || [], is = (b, k, x0, x1) => b && b[0] === k && nr(b[1].x, x0, 1e-4) && nr(b[2].x, x1, 1e-4);
      const a = row(0), t = row(40), c = row(80), v = row(120, [P(50, 120)]), z = row(160); const L = (x, y) => d.add({ type: 'line', layer: '0', p1: P(x, y - 5), p2: P(x, y + 5) }); L(2, 0); const l2 = L(20, 0); L(22, 0); const near = L(99, 40), ci = d.add({ type: 'circle', layer: '0', c: P(50, 80), r: 10 }); L(50, 120); const dog = L(104, 160);
      for (const id of [a, t, c, v, z]) run(d, 'DIMBREAK', [{ e: d.get(id) }, 'Auto']);
      ok(br(a).length === 1 && is(br(a)[0], 0, 18.125, 23.875), 'khe gộp khi hai chỗ cắt sát nhau, bỏ chỗ cắt trong mũi tên'); ok(is(br(t)[0], 0, 97.125, 100), 'khe không tràn qua điểm nối'); ok(br(c).length === 2 && is(br(c)[0], 0, 38.125, 41.875) && is(br(c)[1], 0, 58.125, 61.875), 'đường tròn: hai khe'); ok(is(br(v)[0], 0, 48.125, 50) && is(br(v)[1], 1, 50, 51.875), 'cắt đúng đỉnh: khe chia hai đoạn'); ok(d.get(z).L[0].br.length === 1 && nr(d.get(z).L[0].br[0][0].x, 102.125) && !br(z).length, 'ngắt đoạn ngang');
      const S = (id) => ML.pieces(d.get(id), d).filter((x) => x.type === 'pline'); ok(S(c).length === 3 && nr(S(c)[0].pts[0].x, 4) && nr(S(c)[0].pts[1].x, 38.125) && nr(S(c)[2].pts[0].x, 61.875), 'vẽ thành các mảnh rời, bắt đầu ở chân mũi tên'); ok(E.explode(d.get(c), d).filter((x) => x.type === 'pline').length === 1, 'phá khối: đường liền như AutoCAD');
      for (const w of V5) { const q = back(d, w); ok(q.model.filter((e) => e.type === 'mleader').every((e, i) => { const o = d.get([a, t, c, v, z][i]), f = (x) => JSON.stringify([x.L[0].br, x.L[0].ln.map((n) => n.br)], (k, y) => (typeof y === 'number' ? +y.toFixed(6) : y)); return f(e) === f(o); }), `chỗ ngắt giữ nguyên qua ${w}`); if (w === 'AC1032') { const e = q.model.filter((x) => x.type === 'mleader')[2]; CAD.curDoc = q; const k = ML.link(e, q); ok(k && k.length === 1 && q.get(k[0]).type === 'circle', 'mở lại tệp: nhận ra đối tượng gây khe'); CAD.curDoc = d; } }
      run(d, 'MOVE', [[ci.id], P(0, 0), P(5, 0)]); ok(is(br(c)[0], 0, 43.125, 46.875), 'dời đối tượng: khe đi theo'); d.undo(); ok(is(br(c)[0], 0, 38.125, 41.875), 'hoàn tác'); run(d, 'MOVE', [[c], P(0, 0), P(0, 2)]); ok(is(br(c)[0], 0, 38.327041, 42.077041), 'dời đường dẫn: khe tính lại'); d.undo(); run(d, 'ERASE', [[ci.id]]); ok(!br(c).length, 'xoá đối tượng: đường liền lại'); d.undo();
      run(d, 'DIMBREAK', [{ e: d.get(c) }, 'Remove']); ok(!ML.hasBr(d.get(c)), 'bỏ chỗ ngắt'); run(d, 'DIMBREAK', [{ e: d.get(c) }, 'Manual', P(20, 85), P(30, 79)]); ok(br(c).length === 1 && is(br(c)[0], 0, 20, 30), 'ngắt giữa hai điểm'); run(d, 'MOVE', [[ci.id], P(0, 0), P(5, 0)]); ok(is(br(c)[0], 0, 20, 30), 'khe đặt tay đứng yên');
      run(d, 'DIMBREAK', [{ e: d.get(a) }, 'Remove']); run(d, 'DIMBREAK', [{ e: d.get(a) }, { e: l2 }, null]); ok(br(a).length === 1 && is(br(a)[0], 0, 18.125, 21.875), 'ngắt ở đối tượng được chọn'); { const g = br(a).length, o = run(d, 'DIMBREAK', [{ e: d.get(a) }, { e: near }, 'Remove']); ok(/không cắt qua/.test(o[0]) && g === 1 && !br(a).length, 'đối tượng không cắt qua: báo, rồi chọn tiếp được'); };
    }
    { // kiểu hiện hành
      const d = new CAD.Doc(); CAD.curDoc = d; run(d, 'MLEADERSTYLE', ['Kiểu 2', 7, 5, 10, 3, 1]); ok(ML.find(d).n === 'Kiểu 2', 'kiểu mới là hiện hành'); for (const v of V5) ok(back(d, v).cmls === 'Kiểu 2', `kiểu đường dẫn hiện hành giữ qua ${v}`); run(d, 'CMLEADERSTYLE', ['standard']); ok(d.cmls === 'Standard' && back(d, 'AC1032').cmls === 'Standard', 'CMLEADERSTYLE đổi kiểu hiện hành'); ok(/Không có kiểu/.test(run(d, 'CMLEADERSTYLE', ['xx'])[0]) && d.cmls === 'Standard', 'tên sai: báo');
    }
    CAD.curDoc = null;
  }

  // 1.6.45: cột bảng thuộc tính trỏ tới bảng tra, cột trạng thái hiển thị; sửa bảng khi REFEDIT
  {
    const B = CAD.Blocks, C = CAD.Cons, P = (x, y) => ({ x, y }), nr = (a, b, t = 1e-6) => Math.abs(a - b) <= t, cl = (o) => JSON.parse(JSON.stringify(o));
    const run = (d, name, inp) => { CAD.curDoc = d; const out = [], cad = { doc: d, print: (m) => out.push(m), prec: 4, selection: new Set(), noDialog: true, commit: (l, fn) => { d.checkpoint(l); const o = fn(); d.emit('change'); return o; } }; const g = CAD.Commands.COMMANDS[name].fn(cad); let r = g.next(), i = 0; while (!r.done && i < inp.length + 30) { const v = i < inp.length ? inp[i] : null; i++; r = g.next(v); } return out; };
    const rc = (k, x, y, w, h) => ({ type: 'pline', layer: '0', bk: k, closed: true, pts: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(([a, b]) => ({ x: a, y: b, b: 0 })) }), cir = (k, x) => ({ type: 'circle', layer: '0', bk: k, c: P(x, 0), r: 3 });
    const mk = () => {
      const d = new CAD.Doc(); CAD.curDoc = d; const base = { base: P(0, 0), cons: [], ents: [rc('a', 0, 0, 20, 10)], dyn: { ag: { params: [{ id: 11, t: 'lin', p1: P(0, 0), p2: P(20, 0), name: 'Distance1', label: 'Dai' }], acts: [{ t: 'stretch', pid: 11, frame: { minx: 15, miny: -5, maxx: 25, maxy: 15 }, sel: ['a'], keys: [], prm: [] }] }, lookup: { id: 20, name: 'Co', at: P(0, 15), rows: [['Ngan', 20], ['Vua', 35], ['Dai', 50]].map(([label, v]) => ({ label, v: { gv: { 11: v } } })) },
        cp: { vars: [{ n: 'Ten', x: '', v: 'A', id: 40, t: 'text', u: 1 }], table: { cols: ['Ten', '@t20'], rows: [['A', 'Ngan'], ['B', 'Vua'], ['C', 'Dai']], free: 1, name: 'Block Table1', at: P(0, -10), gp: P(0, -10) } } } };
      d.blocks.LK = Object.assign(cl(base), { name: 'LK' }); const c = d.blocks.LC = Object.assign(cl(base), { name: 'LC' }); c.dyn.cp.table.cols = ['Ten', '@t20', '@11']; c.dyn.cp.table.rows = [['A', 'Ngan', 20], ['B', 'Vua', 42], ['C', 'Dai', 50]];
      const v = d.blocks.LV = Object.assign(cl(base), { name: 'LV' }); v.ents.push(cir('c', -20), cir('e', -40)); v.dyn.vis = { states: [{ name: 'Mot', hide: ['e'] }, { name: 'Hai', hide: ['c'] }] }; v.dyn.lookup.rows.forEach((r, i) => { r.v.vis = i % 2 ? 'Hai' : 'Mot'; });
      const u = d.blocks.LU = cl(v); u.name = 'LU'; delete u.dyn.lookup; u.dyn.cp.table.cols = ['Ten', '@v', '@11']; u.dyn.cp.table.rows = [['A', 'Mot', 20], ['B', 'Hai', 35], ['C', 'Hai', 50]]; return d;
    };
    const wide = (e, d) => { const p = CAD.E.explode(e, d).find((x) => x.type === 'pline'); return G.dist(p.pts[0], p.pts[1]); }, vis = (e, d) => CAD.E.explode(e, d).filter((x) => x.type === 'circle').map((x) => Math.round(x.c.x - e.p.x)).join();
    const d = mk(), row = (e, k) => { const T = d.blocks[e.name].dyn.cp.table; return B.setCp(e, d, Object.fromEntries(T.cols.map((c, j) => [c, T.rows[k][j]]))); }, W = { LK: [20, 35, 50], LC: [20, 42, 50], LV: [20, 35, 50], LU: [20, 35, 50] }, VS = { LV: ['-20', '-40', '-20'], LU: ['-20', '-40', '-40'] };
    const N = Object.keys(W); N.forEach((n, i) => { for (let k = 0; k < 3; k++) { const e = d.add({ type: 'insert', layer: '0', name: n, p: P(k * 120, i * 100), sx: 1, sy: 1, rot: 0 }), er = row(e, k); ok(!er && B.cpRow(B.cpRef(e, d), e) === k && nr(wide(e, d), W[n][k]), `${n}: chọn dòng ${k + 1} lái đúng hình — ${er}`); if (VS[n]) ok(vis(e, d) === VS[n][k], `${n}: trạng thái hiển thị dòng ${k + 1}`); } });
    { const e = d.model[1]; ok(B.colVals(B.cpRef(e, d), e).join() === 'B,Vua' && B.colName(d.blocks.LK, '@t20') === 'Co' && B.agCols(d.blocks.LV.dyn).join() === '@11,@v,@t20', 'tên cột, giá trị cột bảng tra'); const s = cl(e); ok(/không có dòng/.test(B.setCp(e, d, { '@t20': 'khác' })) && JSON.stringify(s) === JSON.stringify(e), 'nhãn không có trong bảng tra: báo, giữ nguyên');
      B.keepPlace(e, d, () => B.applyLookup(e, d.blocks.LK.dyn.lookup.rows[2])); ok(nr(wide(e, d), 50) && B.cpVals(B.cpRef(e, d), e).get('TEN') === 'Custom' && B.cpRow(B.cpRef(e, d), e) === -1, 'đổi riêng bảng tra: nhãn dòng thành Custom như AutoCAD'); row(e, 1); }
    ok(JSON.stringify(B.flatTable(d.blocks.LV)) === JSON.stringify(Object.assign({}, d.blocks.LV.dyn.cp.table, { cols: ['Ten', '@11', '@v'], rows: [['A', 20, 'Mot'], ['B', 35, 'Hai'], ['C', 50, 'Mot']] })) && B.flatTable(d.blocks.LC).rows[1].join() === 'B,42', 'ghi cho AutoCAD: cột bảng tra thành cột tham số mà nó lái');
    { const x = CAD.DXF.save(d); ok(!/\n *301\r?\nlookupString/.test(x) && /\n *301\r?\nVisibilityState/.test(x), 'DXF: không có cột bảng tra (AutoCAD không nhận), có cột trạng thái');
      const y = x.replace(/\n1001\r?\nCADIQQ\r?\n(1000\r?\n.*\r?\n)+/g, '\n'), z = new CAD.Doc(); CAD.curDoc = z; CAD.DXF.load(z, y); const D = z.blocks.LV && z.blocks.LV.dyn, T = D && D.cp && D.cp.table; ok(!!T && T.cols.length === 3 && T.cols.includes('@v') && T.rows[1].includes('Hai') && T.rows[1].includes(35) && B.lookTables(D).length === 1, 'đồ thị AutoCAD: đọc được bảng có cột trạng thái hiển thị'); }
    for (const [n, u] of [['DXF', CAD.DXF.save(d)], ['DWG 2000', CAD.DWG.write(d, { version: 'AC1015' })], ['DWG 2018', CAD.DWG.write(d, { version: 'AC1032' })]]) { const z = new CAD.Doc(); CAD.DXF.load(z, typeof u === 'string' ? u : CAD.DWG.toDXF ? CAD.DWG.toDXF(u) : u); CAD.curDoc = z; const L = z.model.filter((e) => e.type === 'insert'); ok(L.length === 12 && L.every((e, i) => B.cpRow(B.cpRef(e, z), e) === i % 3 && nr(wide(e, z), W[N[Math.floor(i / 3)]][i % 3])) && z.blocks.LK.dyn.cp.table.cols[1] === '@t20', `${n}: cột bảng tra và dòng đang chọn giữ nguyên`); }
    { // BEDIT: nhập cột theo tên bảng tra; đổi bảng tra
      const q = mk(); q.edit = null; run(q, 'BEDIT', ['LK']); const m = run(q, 'BTABLE', ['Ten; Co', 'M; Vua', 'N; Dai', '']); ok(q.edit.dyn.cp.table.cols.join() === 'Ten,@t20' && q.edit.dyn.cp.table.rows.length === 2, 'BTABLE: gõ tên bảng tra làm cột — ' + m); ok(/nhãn/.test(run(q, 'BTABLE', ['Ten; Co', 'M; sai', '']).join()), 'BTABLE: nhãn lạ thì báo');
      const D = cl(q.edit.dyn); ok(!B.tabBad(D), 'bảng tra còn đủ dòng'); D.lookup.rows.pop(); ok(B.tabBad(D), 'bảng tra mất dòng đang dùng: nhận ra'); run(q, 'BCLOSE', ['Save']); ok(q.blocks.LK.dyn.cp.table.rows[0].join() === 'M,Vua', 'BCLOSE lưu bảng');
      const o = mk(); delete o.blocks.LK.dyn.lookup.id; delete o.blocks.LK.dyn.cp.table; run(o, 'BEDIT', ['LK']); ok(o.edit.dyn.lookup.id === 1 && B.agCols(o.edit.dyn).includes('@t1') && o.blocks.LK.dyn.lookup.id == null, 'bảng tra cũ chưa có số: được đánh số khi mở sửa'); }
    // REFEDIT
    ok(/đang sửa khối/.test(run(mk(), 'BTABLE', []).join()), 'ngoài phiên sửa: báo');
    { const q = mk(), e = q.add({ type: 'insert', layer: '0', name: 'LK', p: P(300, 50), sx: 2, sy: -2, rot: Math.PI / 6 }), e2 = q.add({ type: 'insert', layer: '0', name: 'LK', p: P(0, 0), sx: 1, sy: 1, rot: 0 }), s0 = JSON.stringify(q.blocks.LK);
      run(q, 'REFEDIT', [{ id: e.id, e, pt: P(300, 50) }]); ok(q.edit && q.edit.kind === 'REFEDIT', 'mở REFEDIT'); const n0 = q.model.length;
      run(q, 'BTABLE', ['Ten; Co', 'X; Dai', 'Y; Ngan', '']); ok(q.edit.tdyn && q.edit.tdyn.cp.table.rows.length === 2 && JSON.stringify(q.blocks.LK) === s0 && q.model.length === n0, 'REFEDIT: sửa bảng trong bản sao, định nghĩa chưa đổi'); q.undo(); ok(!q.edit.tdyn, 'hoàn tác trong phiên'); q.redo(); ok(!!q.edit.tdyn, 'làm lại');
      run(q, 'REFCLOSE', ['Save']); const T = q.blocks.LK.dyn.cp.table, r2 = q.model.find((x) => x.id === e2.id); ok(!q.edit && T.rows.map((r) => r.join('/')).join() === 'X/Dai,Y/Ngan' && q.blocks.LK.dyn.lookup.rows.length === 3 && q.blocks.LK.dyn.ag, 'REFCLOSE lưu: bảng mới vào định nghĩa, tham số còn nguyên'); ok(!B.setCp(r2, q, { Ten: 'X', '@t20': 'Dai' }) && nr(wide(r2, q), 50) && B.cpRow(B.cpRef(r2, q), r2) === 0, 'tham chiếu khác dùng ngay bảng mới');
      const s1 = JSON.stringify(q.blocks.LK), e3 = q.model.find((x) => x.type === 'insert' && x.sx === 2); run(q, 'REFEDIT', [{ id: e3.id, e: e3, pt: P(300, 50) }]); run(q, 'BTABLE', ['Ten; Co', '']); ok(q.edit.tdyn && !q.edit.tdyn.cp.table, 'REFEDIT: bỏ bảng'); run(q, 'REFCLOSE', ['Discard']); ok(!q.edit && JSON.stringify(q.blocks.LK) === s1, 'REFCLOSE huỷ: bảng cũ còn nguyên'); }
    { // khối có kích thước ràng buộc, chưa có bảng: tạo bảng khi REFEDIT, vị trí về toạ độ khối, kiểm dòng theo hình đang sửa
      const q = new CAD.Doc(); CAD.curDoc = q; q.blocks.KD = { name: 'KD', base: P(0, 0), ents: [{ type: 'line', layer: '0', bk: 'l', p1: P(0, 0), p2: P(40, 0) }], cons: [], dyn: { cp: { vars: [{ n: 'd1', x: '', v: 40, id: 1, g: 2 }] } } }; q.blocks.KD.cons = [{ k: 'dh', r: [['l', 'a'], ['l', 'b']], n: 'd1', v: 40, at: P(20, 8) }];
      const e = q.add({ type: 'insert', layer: '0', name: 'KD', p: P(100, 20), sx: 2, sy: 2, rot: Math.PI / 2 }); run(q, 'REFEDIT', [{ id: e.id, e, pt: P(100, 20) }]); const m = run(q, 'BTABLE', [P(100, 40), 'Yes', 'd1', '40', '65', '']); const T0 = q.edit && q.edit.tdyn && q.edit.tdyn.cp.table;
      ok(!!T0 && T0.rows.length === 2 && nr(T0.at.x, 10) && nr(T0.at.y, 0) && nr(T0.gp.x, 10), 'REFEDIT: tạo bảng, vị trí theo toạ độ khối — ' + m); ok(/nhất một cột|số/.test(run(q, 'BTABLE', ['d1', 'abc', '']).join()), 'REFEDIT: ô sai thì báo'); run(q, 'REFCLOSE', ['Save']); const K = q.blocks.KD, r = q.model[0]; ok(K.dyn.cp.table && K.cons.length === 1, 'lưu: bảng và ràng buộc còn'); ok(!B.setCp(r, q, { d1: 65 }) && nr(CAD.E.explode(r, q).reduce((a, x) => a + (x.type === 'line' ? G.dist(x.p1, x.p2) : 0), 0), 130), 'chọn dòng: hình theo kích thước');
      run(q, 'REFEDIT', [{ id: r.id, e: r, pt: P(100, 20) }]); run(q, 'REFCLOSE', ['Save']); ok(!!q.blocks.KD.dyn.cp.table, 'REFEDIT không đụng bảng: bảng giữ nguyên'); }
    CAD.curDoc = null;
  }

  // 1.6.46: tham số, hành động, ràng buộc kích thước khi REFEDIT; nhãn dòng "Custom" do AutoCAD ghi
  {
    const B = CAD.Blocks, C = CAD.Cons, M = CAD.M, P = (x, y) => ({ x, y }), nr = (a, b, t = 1e-6) => Math.abs(a - b) <= t, cl = (o) => JSON.parse(JSON.stringify(o));
    const run = (d, name, inp) => { CAD.curDoc = d; const out = [], cad = { doc: d, print: (m) => out.push(m), prec: 4, selection: new Set(), noDialog: true, commit: (l, fn) => { d.checkpoint(l); const o = fn(); d.emit('change'); return o; } }; const g = CAD.Commands.COMMANDS[name].fn(cad); let r = g.next(), i = 0; out.reqs = []; while (!r.done && i < inp.length + 30) { out.reqs.push(r.value); const v = i < inp.length ? inp[i] : null; i++; r = g.next(v); } return out; };
    const L = (k, a, b) => ({ type: 'line', layer: '0', bk: k, p1: P(...a), p2: P(...b) }), rc = (k, x, y, w, h) => ({ type: 'pline', layer: '0', bk: k, closed: true, pts: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(([a, b]) => ({ x: a, y: b, b: 0 })) });
    const mk = (o = {}) => { const d = new CAD.Doc(); CAD.curDoc = d; d.add(L(undefined, [-500, -500], [-400, -500])); d.blocks.KR = { name: 'KR', base: P(0, 0), ents: [rc('a', 0, 0, 40, 10), L('b', [60, 0], [80, 0]), { type: 'circle', layer: '0', bk: 'c', c: P(20, 30), r: 5 }] }; const e = d.add(Object.assign({ type: 'insert', layer: '0', name: 'KR', p: P(300, 100), sx: 2, sy: -2, rot: Math.PI / 6 }, o)), m = B.insMatrix(e, d.blocks.KR); return { d, e, w: (x, y) => M.apply(m, P(x, y)) }; };
    const open = (q) => run(q.d, 'REFEDIT', [{ id: q.e.id, e: q.e, pt: q.e.p }]), of = (d, k) => d.model.find((x) => x.bk === k), K = (d) => d.blocks.KR, geo = (d) => cl(B.refWorking(d));
    const sameGeo = (A, Z) => A.length === Z.length && A.every((a, i) => { const x = CAD.E.bbox(a), y = CAD.E.bbox(Z[i]); return ['minx', 'miny', 'maxx', 'maxy'].every((k) => nr(x[k], y[k])); });
    { // tham chiếu xoay, lật, phóng: điểm chọn trên bản vẽ → toạ độ khối
      const q = mk(), { d, w } = q; open(q); const g0 = geo(d), k0 = JSON.stringify(K(d)); const o = run(d, 'BPARAMETER', ['Linear', w(0, 0), w(40, 0), w(35, -5), w(45, 15)]); const S = d.edit.tdyn && d.edit.tdyn.stretch;
      ok(!!S && nr(S.p1.x, 0) && nr(S.p2.x, 40) && nr(S.p2.y, 0) && nr(S.frame.minx, 35) && nr(S.frame.maxx, 45) && nr(S.frame.miny, -5) && nr(S.frame.maxy, 15), 'REFEDIT: thêm tham số kéo giãn, điểm về toạ độ khối — ' + o); ok(o.some((x) => /đơn vị của khối/.test(x)), 'tham chiếu phóng: báo đơn vị');
      const rq = o.reqs[4], gh = rq.preview && rq.preview(w(45, 15))[0]; ok(!rq.rect && gh && gh.pts.length === 4 && G.dist(gh.pts[2], w(45, 15)) < 1e-6 && G.dist(gh.pts[1], w(45, -5)) < 1e-6, 'khung xem trước nằm theo trục của khối'); ok(G.dist(o.reqs[2].base, w(0, 0)) < 1e-6, 'điểm gốc của lời nhắc ở toạ độ bản vẽ');
      run(d, 'BPARAMETER', ['Rotation', w(60, 0), w(80, 0), [of(d, 'b').id, d.model[0].id]]); ok(d.edit.tdyn.rot && d.edit.tdyn.rot.keys.join() === 'b' && nr(d.edit.tdyn.rot.r, 20) && nr(d.edit.tdyn.rot.a0, 0), 'thêm tham số xoay; đối tượng ngoài khối không vào tập chọn'); ok(d.edit.tdyn.stretch, 'tham số trước còn nguyên');
      run(d, 'BPARAMETER', ['Lookup', 'Ngan', 40, 0, 'Dai', 70, 90, '']); ok(B.lookTables(d.edit.tdyn).length === 1 && d.edit.tdyn.lookup.rows[1].v.dist === 70, 'bảng tra'); run(d, 'BTABLE', [w(0, -10), 'Yes', 'Ten; Lookup', 'A; Ngan', 'B; Dai', '']); ok(d.edit.tdyn.cp && d.edit.tdyn.cp.table && nr(d.edit.tdyn.cp.table.at.y, -10), 'bảng thuộc tính sau bảng tra');
      ok(sameGeo(g0, geo(d)) && JSON.stringify(K(d)) === k0, 'hình đứng yên, định nghĩa chưa đổi'); d.undo(); ok(!(d.edit.tdyn.cp && d.edit.tdyn.cp.table) && d.edit.tdyn.lookup, 'hoàn tác từng bước'); d.redo(); run(d, 'REFCLOSE', ['Save']);
      const e = d.model.find((x) => x.type === 'insert'); ok(!d.edit && K(d).dyn.stretch && K(d).dyn.rot && K(d).dyn.cp.table && !B.setCp(e, d, { Ten: 'B', '@t1': 'Dai' }), 'REFCLOSE: tham số vào định nghĩa, tham chiếu dùng được ngay'); const X = CAD.E.explode(e, d), a = X.find((x) => x.type === 'pline'), l = X.find((x) => x.type === 'line'); ok(nr(G.dist(a.pts[0], a.pts[1]), 140) && nr(G.dist(l.p2, w(60, 20)), 0, 1e-6), 'chọn dòng: kéo giãn và xoay đúng'); }
    { // huỷ thì không còn gì
      const q = mk(), { d, w } = q, k0 = JSON.stringify(K(d)); open(q); run(d, 'BPARAMETER', ['Flip', w(0, 0), w(0, 10)]); ok(d.edit.tdyn.flip, 'thêm tham số lật'); run(d, 'REFCLOSE', ['Discard']); ok(JSON.stringify(K(d)) === k0, 'REFCLOSE huỷ: khối như cũ'); open(q); run(d, 'BPARAMETER', ['Flip', w(0, 0), w(0, 10)]); run(d, 'BPARAMETER', ['Remove', 'Flip']); run(d, 'REFCLOSE', ['Save']); ok(!K(d).dyn, 'bỏ tham số cuối: khối thường'); }
    { // trạng thái hiển thị
      const q = mk({ sx: 1, sy: 1 }), { d } = q; open(q); ok(!B.editVis(d), 'chưa có trạng thái'); run(d, 'BPARAMETER', ['Visibility']); run(d, 'BVSTATE', ['New', 'Hai']); run(d, 'BVHIDE', [[of(d, 'c').id]]); const c = of(d, 'c'); ok(B.editVis(d).name === 'Hai' && d.isDimmed(c) && !d.isDimmed(of(d, 'a')) && d.isDimmed(d.model[0]), 'REFEDIT: ẩn đối tượng ở trạng thái đang chọn'); run(d, 'BVSTATE', ['Set', 'VisibilityState0']); ok(!d.isDimmed(of(d, 'c')), 'đổi trạng thái thì hiện lại'); run(d, 'REFCLOSE', ['Save']); const V = K(d).dyn.vis; ok(V.states.length === 2 && V.states[1].hide.join() === 'c' && K(d).ents.length === 3, 'lưu trạng thái, không mất đối tượng');
      const e = d.model.find((x) => x.type === 'insert'); q.e = e; open(q); ok(!B.editVis(d) && !d.isDimmed(of(d, 'c')), 'mở lại: hiện mọi đối tượng'); run(d, 'REFCLOSE', ['Save']); ok(JSON.stringify(K(d).dyn.vis) === JSON.stringify(V), 'không sửa: giữ nguyên'); }
    { // ràng buộc kích thước: đặt, đổi giá trị thì hình trên bản vẽ đổi theo tỉ lệ của tham chiếu
      const q = mk(), { d, w } = q; open(q); const b = () => of(d, 'b'), other = JSON.stringify(d.model[0]); let o = run(d, 'DCLINEAR', [{ e: b(), id: b().id, pt: w(60, 0) }, { e: b(), id: b().id, pt: w(80, 0) }, 'd1 = 25', 'Yes']); ok(d.edit.tdyn && d.edit.tdyn.cp && d.edit.tdyn.cp.vars[0].v === 25, 'REFEDIT: đặt kích thước, giá trị theo đơn vị khối — ' + o); ok(nr(G.dist(b().p1, b().p2), 50), 'hình trên bản vẽ theo giá trị × tỉ lệ'); ok(d.cons.length === 1 && nr(d.cons[0].v, 50) && JSON.stringify(d.model[0]) === other, 'ràng buộc có trên bản vẽ, đối tượng ngoài đứng yên');
      o = run(d, '-PARAMETERS', ['Value', '30']); ok(nr(G.dist(b().p1, b().p2), 60) && d.edit.tdyn.cp.vars[0].v === 30, 'đổi giá trị — ' + o); const c = of(d, 'c'); run(d, 'DCRADIUS', [{ e: c, id: c.id, pt: M.apply(B.insMatrix(q.e, K(d)), P(25, 30)) }, 'r1 = d1/3', 'No']); ok(nr(of(d, 'c').r, 20) && d.edit.tdyn.cp.vars.length === 2, 'biểu thức giữa hai kích thước'); d.undo(); ok(nr(of(d, 'c').r, 10) && d.edit.tdyn.cp.vars.length === 1, 'hoàn tác kích thước'); d.redo();
      run(d, 'BTABLE', [w(0, -10), 'No', 'd1', '30', '45', '']); run(d, 'REFCLOSE', ['Save']); const D = K(d).dyn; ok(D && D.cp.vars.length === 2 && D.cp.table.rows.length === 2 && K(d).cons.length === 2 && nr(K(d).cons.find((x) => x.k === 'dh').v, 30) && nr(G.dist(K(d).ents[1].p1, K(d).ents[1].p2), 30), 'REFCLOSE: định nghĩa theo đơn vị khối'); const e = d.model.find((x) => x.type === 'insert'); ok(!d.cons && !B.setCp(e, d, { d1: 45 }) && nr(CAD.E.explode(e, d).find((x) => x.type === 'circle').r, 30), 'tham chiếu đổi được kích thước');
      delete e.dyn; q.e = e; open(q); ok(nr(d.cons.find((x) => x.k === 'dh').v, 60), 'mở lại REFEDIT'); run(d, 'DCCONVERT', ['Dimension', 'r1']); ok(d.model.some((x) => x.type === 'dim' && x.dt === 'radius' && nr(x.r, 20)) && d.cons.length === 1, 'DCCONVERT: ràng buộc thành kích thước thường trên bản vẽ'); run(d, 'DCCONVERT', ['Constraint', d.model.filter((x) => x.type === 'dim').map((x) => x.id)]); ok(!d.model.some((x) => x.type === 'dim') && d.cons.length === 2, 'DCCONVERT: ngược lại'); run(d, 'REFCLOSE', ['Save']); ok(K(d).cons.length === 2 && K(d).ents.length === 3, 'lưu lại đủ'); }
    { // tỉ lệ lệch: ràng buộc kích thước xiên cất lại, lưu không mất
      const q = mk({ sx: 3, sy: 1, rot: 0 }), { d, w } = q; K(d).ents.push(L('x', [0, 50], [30, 90])); open(q); const x = () => of(d, 'x'); run(d, 'DCALIGNED', [{ e: x(), id: x().id, pt: w(0, 50) }, { e: x(), id: x().id, pt: w(30, 90) }, 'd1 = 100', 'Yes']); ok(d.edit.off && d.edit.off.length === 1 && nr(x().p2.x - x().p1.x, 180) && nr(x().p2.y - x().p1.y, 80), 'tỉ lệ lệch: hình đúng, ràng buộc cất lại'); run(d, '-PARAMETERS', ['Value', '50']); ok(nr(x().p2.x - x().p1.x, 90) && d.edit.off.length === 1, 'sửa tiếp được giá trị'); run(d, 'REFCLOSE', ['Save']); ok(K(d).cons && K(d).cons.length === 1 && K(d).dyn.cp.vars[0].v === 50, 'lưu: còn ràng buộc'); }
    { // điểm gốc: tham chiếu đang sửa đứng yên
      const q = mk(), { d, w } = q, b0 = cl(CAD.E.explode(q.e, d)); open(q); run(d, 'BPARAMETER', ['Base', w(40, 10)]); run(d, 'REFCLOSE', ['Save']); const e = d.model.find((x) => x.type === 'insert'), b1 = CAD.E.explode(e, d); ok(nr(K(d).base.x, 40) && nr(K(d).base.y, 10) && G.dist(e.p, w(40, 10)) < 1e-6 && sameGeo(b0, b1), 'đổi điểm gốc: hình tại chỗ không dịch'); }
    { const q = mk(), n = run(q.d, 'BPARAMETER', []); ok(/BEDIT hoặc REFEDIT/.test(n.join()), 'ngoài phiên sửa: báo'); run(q.d, 'BEDIT', ['KR']); run(q.d, 'BPARAMETER', ['Flip', P(0, 0), P(0, 10)]); ok(q.d.edit.dyn.flip && nr(q.d.edit.dyn.flip.p2.y, 10), 'BEDIT như cũ'); }
    { // nhãn dòng: giá trị AutoCAD ghi ở dữ liệu thể hiện của tham chiếu
      const d = new CAD.Doc(); CAD.curDoc = d; d.blocks.AG = { name: 'AG', base: P(0, 0), cons: [], ents: [rc('a', 0, 0, 20, 10)], dyn: { ag: { params: [{ id: 11, t: 'lin', p1: P(0, 0), p2: P(20, 0), name: 'Distance1', label: 'Dai' }], acts: [{ t: 'stretch', pid: 11, frame: { minx: 15, miny: -5, maxx: 25, maxy: 15 }, sel: ['a'], keys: [], prm: [] }] }, cp: { vars: [{ n: 'Ten', x: '', v: 'A', id: 40, t: 'text', u: 1 }], table: { cols: ['Ten', '@11'], rows: [['A', 20], ['B', 35], ['C', 35]], free: 1, name: 'Block Table1', at: P(0, -10), gp: P(0, -10) } } } };
      const val = [['B', 35], ['C', 35], ['Custom', 35], ['Custom', 41]]; val.forEach(([t, v], i) => d.add({ type: 'insert', layer: '0', name: 'AG', p: P(i * 100, 0), sx: 1, sy: 1, rot: 0, dyn: { gv: { 11: v }, cv: { Ten: t } } }));
      const strip = (x) => x.replace(/\n1001\r?\nCADIQQ\r?\n(1000\r?\n.*\r?\n)+/g, '\n'), tv = (z) => z.model.map((e) => { const R = B.cpRef(e, z); return R ? B.cpVals(R, e).get('TEN') + B.cpRow(R, e) : '?'; }).join();
      for (const [n, f] of [['DXF', (x) => x], ['DXF không có dữ liệu CADIQQ', strip]]) { const z = new CAD.Doc(); CAD.curDoc = z; CAD.DXF.load(z, f(CAD.DXF.save(d))); ok(tv(z) === 'B1,C2,Custom-1,Custom-1', `${n}: nhãn dòng đúng như tệp ghi — ${tv(z)}`); }
      for (const v of ['AC1015', 'AC1032']) { const z = new CAD.Doc(), u = CAD.DWG.write(d, { version: v }); CAD.DXF.load(z, CAD.DWG.toDXF ? CAD.DWG.toDXF(u) : u); CAD.curDoc = z; ok(tv(z) === 'B1,C2,Custom-1,Custom-1', `DWG ${v}: nhãn dòng — ${tv(z)}`); } }
    { // 1.6.47: nhãn kích thước khi REFEDIT theo đơn vị của khối
      const q = mk(), { d, w } = q; const o1 = d.model[0]; C.use(d); C.addDim(d, { k: 'dh', r: [[o1.id, 'a'], [o1.id, 'b']] }, { n: 'ngoai' }); const lb = () => C.layoutBars({ doc: d, w: 1e5, h: 1e5, toScreen: (p) => P(p.x + 5000, p.y + 5000) }).filter((x) => x.t).map((x) => x.t).sort().join('; ');
      open(q); const b = of(d, 'b'); run(d, 'DCLINEAR', [{ e: b, id: b.id, pt: w(60, 0) }, { e: b, id: b.id, pt: w(80, 0) }, 'd1 = 30', 'Yes']); ok(lb() === 'd1 = 30; ngoai = 100', 'REFEDIT tham chiếu phóng 2: nhãn theo khối, kích thước ngoài khối giữ nguyên — ' + lb());
      const x = of(d, 'b'), y = of(d, 'a'); run(d, 'DCANGULAR', [{ e: x, id: x.id, pt: w(75, 0) }, { e: y, id: y.id, pt: w(40, 7) }, 'g1 = 90', 'No']); ok(/g1 = 90°/.test(lb()), 'góc không chia tỉ lệ — ' + lb());
      const c1 = d.cons.find((z) => z.n === 'd1'), cad = { doc: d, print() {}, commit: (l, f) => { d.checkpoint(l); return f(); } }; ok(C.inRef(d, c1) && !C.inRef(d, d.cons.find((z) => z.n === 'ngoai')), 'phân biệt kích thước trong và ngoài khối');
      CAD.curDoc = d; CAD.InPlace.withDim(cad, 'DCCONVERT', c1, C.dimsOut); ok(d.model.some((z) => z.type === 'dim' && z.dt === 'linear') && !d.cons.some((z) => z.n === 'd1'), 'bấm nhãn: đổi thành kích thước thường'); d.undo(); ok(d.cons.some((z) => z.n === 'd1') && !d.model.some((z) => z.type === 'dim'), 'hoàn tác');
      CAD.InPlace.withDim(cad, 'DELCONSTRAINT', d.cons.find((z) => z.n === 'd1'), C.remove); ok(!/d1/.test(lb()) && /ngoai = 100/.test(lb()), 'bấm nhãn: xoá'); run(d, 'REFCLOSE', ['Save']); ok(!(K(d).cons || []).some((z) => z.n === 'd1') && lb() === 'ngoai = 100', 'lưu: không còn d1'); }
    { // 1.6.48, 1.6.52: tỉ lệ X, Y khác nhau: ràng buộc giữ ở toạ độ khối, hiện đủ, bấm được
      const mk3 = () => { const q = mk({ sx: 3, sy: 1, rot: 0.3 }); K(q.d).ents = [L('p', [0, 0], [30, 40]), L('n', [0, 0], [-40, 30]), L('h', [0, 60], [40, 60])]; K(q.d).cons = [{ k: 'per', r: [['p', 'e0'], ['n', 'e0']] }, { k: 'da', r: [['p', 'a'], ['p', 'b']], n: 'd1', v: 50, tp: [10, -5] }, { k: 'hor', r: [['h', 'e0']] }]; const s0 = K(q.d).ents[0], seg = C.curveRef(Object.assign({ id: 'p' }, s0), P(15, 20), 'line')[1]; K(q.d).cons[0].r = [['p', seg], ['n', seg]]; K(q.d).cons[2].r = [['h', seg]]; K(q.d).dyn = { cp: { vars: [{ n: 'd1', x: '', v: 50, id: 1, g: 2 }] } }; q.d.blockVer++; return q; };
      const bars = (d) => C.layoutBars({ doc: d, w: 1e5, h: 1e5, toScreen: (p) => P(p.x + 5000, p.y + 5000) }), cad = (d) => ({ doc: d, print() {}, commit: (l, f) => { d.checkpoint(l); return f(); } });
      let q = mk3(), { d, w } = q; const o = open(q), c0 = JSON.stringify(K(d).cons); ok(d.edit.off && d.edit.off.length === 3 && !d.cons, 'mọi ràng buộc giữ ở toạ độ khối — ' + JSON.stringify(d.edit.off)); ok(o.some((x) => /phóng X, Y khác nhau: 3 /.test(x)), 'REFEDIT báo số ràng buộc');
      const A = bars(d), t = A.find((x) => x.t), at = w(25, 15); ok(A.length === 4 && !A.some((x) => x.off) && t && t.t === 'd1 = 50', 'hiện đủ, nhãn theo đơn vị khối — ' + JSON.stringify(A.map((x) => [x.c.k, !!x.off, x.t]))); ok(nr(t.x + t.w / 2, at.x + 5000, 1e-3) && nr(t.y + 9, at.y + 5000, 1e-3), 'nhãn đúng chỗ theo toạ độ khối'); ok(bars(d).find((x) => x.t).c === t.c && C.isOff(d, t.c), 'cùng một ràng buộc qua các lần vẽ');
      run(d, 'REFCLOSE', ['Save']); ok(JSON.stringify(K(d).cons.map((x) => x.k).sort()) === JSON.stringify(JSON.parse(c0).map((x) => x.k).sort()) && !bars(d).length, 'lưu: đủ ràng buộc, không còn ký hiệu');
      q = mk3(); d = q.d; open(q); CAD.InPlace.withDim(cad(d), 'DELCONSTRAINT', bars(d).find((x) => x.c.k === 'per').c, C.remove); ok(d.edit.off.length === 2 && !bars(d).some((x) => x.c.k === 'per'), 'xoá ràng buộc hình học'); d.undo(); ok(d.edit.off.length === 3 && bars(d).length === 4, 'hoàn tác');
      CAD.InPlace.withDim(cad(d), 'DELCONSTRAINT', bars(d).find((x) => x.t).c, C.remove); ok(d.edit.off.length === 2 && !bars(d).some((x) => x.t), 'xoá kích thước'); run(d, 'DELCONSTRAINT', [[of(d, 'n').id]]); ok(d.edit.off.length === 1 && bars(d).length === 1, 'DELCONSTRAINT bỏ ràng buộc của khối'); run(d, 'REFCLOSE', ['Save']); ok(K(d).cons.length === 1 && K(d).cons[0].k === 'hor' && !(K(d).dyn && K(d).dyn.cp), 'lưu đúng phần còn lại');
      q = mk3(); d = q.d; open(q); CAD.InPlace.withDim(cad(d), 'DCCONVERT', bars(d).find((x) => x.t).c, C.dimsOut); ok(d.model.some((x) => x.type === 'dim') && d.edit.off.length === 2, 'kích thước ràng buộc thành kích thước thường'); ok(run(d, 'DIMCONSTRAINT', []).some((x) => /phóng X 3, Y 1 lần/.test(x)), 'báo đúng tỉ lệ X, Y'); }
    CAD.curDoc = null;
  }

  // 1.6.49: chữ vắt qua biên, gốc mẫu lưu vào tệp, dung sai khe hở (số liệu đo từ AutoCAD 2027)
  {
    console.log('— HATCH: chữ vắt qua biên, HPORIGIN, HPGAPTOL');
    const { G, E } = CAD, H = CAD.Hatch, P = (x, y) => ({ x, y }), nr = (a, b, t = 1e-6) => Math.abs(a - b) < t, V5 = ['R2018', 'AC1015', 'AC1018', 'AC1024', 'AC1027', 'AC1032'];
    const run = (d, name, inp, opt) => { const out = [], cad = { doc: d, opt, view: { invalidate() {}, ui0: {} }, saveSettings() {}, candidates: () => d.current, print: (m) => out.push(CAD.t(m)), prec: 4, selection: new Set(), noDialog: true, commit: (l, fn) => { d.checkpoint(l); const o = fn(); d.emit('change'); return o; } }; const g = CAD.Commands.COMMANDS[name].fn(cad); let r = g.next(), i = 0; while (!r.done && i < inp.length + 30) { const v = i < inp.length ? inp[i] : null; i++; r = g.next(v); } return out; };
    const back = (d, v) => { const q = new CAD.Doc(); CAD.DXF.load(q, /^AC/.test(v) ? CAD.DWG.write(d, { version: v }) : CAD.DXF.save(d, { version: v })); CAD.curDoc = d; return q; };
    const ln = (d, ...a) => { for (let i = 0; i + 3 < a.length; i += 2) d.add({ type: 'line', layer: '0', p1: P(a[i], a[i + 1]), p2: P(a[i + 2], a[i + 3]) }); }, doc0 = () => { const d = new CAD.Doc(); CAD.curDoc = d; return d; };
    const rect = (d, x, y, w, h) => d.add({ type: 'pline', layer: '0', closed: true, pts: [P(x, y), P(x + w, y), P(x + w, y + h), P(x, y + h)].map((p) => ({ ...p, b: 0 })) });
    const lenOf = (h) => H.segments(h).reduce((s, [a, b]) => s + G.dist(a, b), 0);
    const mid = (h, p) => H.inside(H.polys(h), p);
    { // chữ vắt qua biên, qua đảo, chồng nhau
      const d = doc0(); rect(d, 0, 0, 100, 60); d.add({ type: 'circle', layer: '0', c: P(30, 30), r: 15 }); const tx = (x, y, t) => d.add({ type: 'text', layer: '0', p: P(x, y), h: 6, rot: 0, text: t });
      tx(88, 10, 'VATQUA'); tx(38, 28, 'DAO'); tx(60, 45, 'CHONG'); tx(70, 47, 'NHAU'); const z = tx(120, 45, 'NGOAI');
      const r = H.findRegion(d, P(5, 5), d.model.filter((e) => e.type !== 'text'), null, d.model.filter((e) => e.type === 'text')), T = r.all.filter(H.isText); ok(T.length === 4 && T.filter((l) => l[0].f & 1).length === 1 && T.every((l) => l.length === 4), 'chữ vắt qua biên, qua đảo, chồng nhau: mỗi chữ một khung nguyên vẹn; chữ ở ngoài không lấy');
      const h = d.add({ type: 'hatch', layer: '0', loops: r.all, pat: 'SOLID', scale: 1, ang: 0 }); let bad = 0, n = 0; const bx = T.map((l) => ({ minx: l[0].x, miny: l[0].y, maxx: l[2].x, maxy: l[2].y }));
      const want = (x, y) => x > 0 && x < 100 && y > 0 && y < 60 && Math.hypot(x - 30, y - 30) > 15 && !bx.some((q) => x > q.minx && x < q.maxx && y > q.miny && y < q.maxy); for (let x = -5.03; x < 130; x += 1.37) for (let y = -4.01; y < 66; y += 1.19) { if (Math.abs(Math.hypot(x - 30, y - 30) - 15) < 0.3) continue; n++; if (want(x, y) !== mid(h, P(x, y))) bad++; } ok(n > 4000 && bad === 0, 'phần tô = vùng trừ mọi khung chữ', bad);
      ok(nr(E.area(h), 6000 - Math.PI * 225, 1e-6), 'diện tích không trừ khung chữ (như AREA của AutoCAD)', E.area(h)); const tz = H.trapezoids(h); ok(tz.every((t) => { const c = P((t[0].x + t[1].x + t[2].x + t[3].x) / 4, (t[0].y + t[2].y) / 2); return want(c.x, c.y) || Math.abs(Math.hypot(c.x - 30, c.y - 30) - 15) < 0.3; }), 'hình thang tô đặc tránh khung chữ');
      h.pat = 'ANSI31'; h.scale = 1; d.touch(h); const sg = H.segments(h); ok(sg.length > 20 && sg.every(([p, q]) => { const m = G.mid(p, q); return want(m.x, m.y) || Math.abs(Math.hypot(m.x - 30, m.y - 30) - 15) < 0.3; }), 'nét mẫu ngắt ở mọi khung chữ');
      for (const v of V5) { const q = back(d, v).model.find((e) => e.type === 'hatch'); ok(q && q.loops.filter(H.isText).length === 4 && q.loops.filter((l) => H.isText(l) && l[0].f & 1).length === 1 && nr(lenOf(q), lenOf(h), 1e-3 * lenOf(h)), `đọc lại ${v}: khung chữ còn nguyên`); }
      const L0 = lenOf(h), hN = Object.assign({}, h, { loops: h.loops.map((l) => l.map((p) => ({ ...p }))) }); H.setIsl(hN, 2); ok(lenOf(hN) > L0, 'kiểu Ignore: tô cả đảo và chữ'); ok(z && !mid(h, P(125, 47)), 'ngoài vùng không tô');
    }
    { // liên kết: kéo biên thì khung chữ theo
      const d = doc0(), R = rect(d, 0, 0, 100, 60); d.add({ type: 'text', layer: '0', p: P(90, 20), h: 6, rot: 0, text: 'ABCDEFGH' }); run(d, 'HATCH', [P(10, 10), null]); let h = d.model.find((e) => e.type === 'hatch'); ok(h && h.loops.length === 2 && h.loops[1][0].f === 9 && h.assoc, 'HATCH: chữ vắt qua biên thành khung chừa');
      if (h && h.assoc) { const R2 = JSON.parse(JSON.stringify(R)); R2.pts[1].x = R2.pts[2].x = 200; Object.assign(R, R2); d.touch(R); const L = H.rebuildLoops(h, new Map(d.model.map((e) => [e.id, e])), d); ok(L && L.length === 2 && H.isText(L[1]) && !(L[1][0].f & 1), 'kéo biên qua khỏi chữ: khung chữ thành nằm trong'); }
    }
    { // gốc mẫu lưu vào tệp
      const d = doc0(); rect(d, 0, 0, 10, 10); run(d, 'HPORIGIN', [P(4.25, 5.75)]); ok(d.hpOrg && d.hpOrg.x === 4.25, 'HPORIGIN đặt gốc'); d.undo(); ok(!d.hpOrg, 'hoàn tác HPORIGIN'); d.redo(); ok(d.hpOrg && d.hpOrg.y === 5.75, 'làm lại HPORIGIN');
      for (const v of V5) { const q = back(d, v).hpOrg; ok(q && nr(q.x, 4.25) && nr(q.y, 5.75), `gốc mẫu qua ${v}`); } ok(/HPORIGIN[\s\S]*DICTIONARYVAR[\s\S]*4\.250000;5\.750000/.test(CAD.DXF.save(d, { version: 'R2018' })), 'ghi đúng dạng biến của AutoCAD');
      const q = new CAD.Doc(); q.load(JSON.parse(d.state())); ok(q.hpOrg && q.hpOrg.x === 4.25, 'bản chụp giữ gốc mẫu'); q.reset(); ok(!q.hpOrg, 'bản vẽ mới: gốc 0,0'); run(d, 'HPORIGIN', ['World zero']); ok(!d.hpOrg && !back(d, 'R2018').hpOrg, 'gốc 0,0 không ghi');
    }
    { // dung sai khe hở = 5
      const area = (f, tol = 5, s = P(10, 40)) => { const d = doc0(); f(d); const r = H.findRegion(d, s, d.model, { gap: tol }, []); return r ? H.areaOf({ loops: r.loops }) : 0; }, top = (d, x = 0) => ln(d, x, 0, 100, 0, 100, 60, 0, 60), T = [];
      for (const v of [3, 5, 8, 9, 9.9]) T.push([`đầu nét cách góc ${v}`, (d) => { top(d); ln(d, 0, 60, 0, v); }, 6000]); T.push(['đầu nét cách góc 12', (d) => { top(d); ln(d, 0, 60, 0, 12); }, 0]);
      for (const v of [2, 4]) T.push([`cả hai nét thiếu ${v}`, (d) => { top(d, v); ln(d, 0, 60, 0, v); }, 6000]); for (const v of [6, 8]) T.push([`cả hai nét thiếu ${v}`, (d) => { top(d, v); ln(d, 0, 60, 0, v); }, 0]);
      for (const v of [4, 6, 9]) T.push([`chữ T cách ${v}`, (d) => { top(d); ln(d, 0, 60, 0, v); ln(d, -50, 0, 0, 0); }, 6000]);
      T.push(['nét xiên 4', (d) => { top(d); ln(d, 0, 60, 20, 4); }, 6000 - 21.428571 * 30], ['nét xiên 8', (d) => { top(d); ln(d, 0, 60, 20, 8); }, 6000 - 23.076923 * 30]);
      for (const v of [4, 4.9]) T.push([`hở giữa cạnh ${v}`, (d) => { top(d); ln(d, 0, 60, 0, 30 + v / 2); ln(d, 0, 30 - v / 2, 0, 0); }, 6000]); for (const v of [7, 9]) T.push([`hở giữa cạnh ${v}`, (d) => { top(d); ln(d, 0, 60, 0, 30 + v / 2); ln(d, 0, 30 - v / 2, 0, 0); }, 0]);
      for (const v of [1, 3, 4.9]) T.push([`hai đầu lệch ngang ${v}`, (d) => { top(d, v); ln(d, 0, 60, 0, 30); ln(d, v, 30, v, 0); }, 6000 - v * 30]);
      T.push(['nhiều khe cùng lúc', (d) => { ln(d, 3, 0, 97, 0); ln(d, 100, 3, 100, 57); ln(d, 97, 60, 3, 60); ln(d, 0, 57, 0, 3); }, 6000], ['đa tuyến hở 3', (d) => d.add({ type: 'pline', layer: '0', pts: [P(0, 3), P(0, 60), P(100, 60), P(100, 0), P(0, 0)].map((p) => ({ ...p, b: 0 })) }), 6000]);
      T.push(['cung hở một mình', (d) => d.add({ type: 'arc', layer: '0', c: P(10, 40), r: 20, a1: 0, a2: G.TAU - 0.1 }), 0], ['vùng nhỏ hở trong vùng kín lớn', (d) => { rect(d, -50, -50, 200, 200); top(d); ln(d, 0, 60, 0, 3); }, 6000]);
      for (const [n, f, w] of T) { const a = area(f); ok(nr(a, w, 1e-3), 'khe hở 5: ' + n, a); }
      ok(area((d) => { top(d); ln(d, 0, 60, 0, 3); }, 0) === 0, 'dung sai 0: phải kín hẳn');
      { const d = doc0(); top(d); ln(d, 0, 60, 0, 3); const o = CAD.Options.clean({}); ok(o.gapTol === 0, 'mặc định 0'); let out = run(d, 'HATCH', [P(10, 40), null], o); ok(!d.model.some((e) => e.type === 'hatch') && out.length > 0, 'chưa đặt dung sai: báo và gợi ý');
        const app = { opt: o }; out = run(d, 'HATCH', ['Gap', 5, P(10, 40), null], app.opt); let h = d.model.find((e) => e.type === 'hatch'); if (!h) { run(d, 'HATCH', [P(10, 40), null], CAD.Options.clean({ gapTol: 5 })); h = d.model.find((e) => e.type === 'hatch'); }
        ok(h && nr(E.area(h), 6000, 1e-3) && h.assoc && h.assoc.gap === 5 && h.assoc.src.length === 4, 'HATCH với dung sai: tô và liên kết với bốn nét', h && JSON.stringify(h.assoc)); if (h) {
          for (const v of V5) { const q = back(d, v), k = q.model.find((e) => e.type === 'hatch'); ok(k && k.assoc && nr(k.assoc.gap, 5, 1e-6), `dung sai của liên kết qua ${v}`, k && JSON.stringify(k.assoc)); }
          const L = d.model.find((e) => e.type === 'line' && e.p1.x === 100 && e.p1.y === 0), t = d.model.find((e) => e.type === 'line' && e.p1.y === 60 && e.p1.x === 100), b = d.model.find((e) => e.type === 'line' && e.p1.y === 0 && e.p1.x === 0); L.p1.x = L.p2.x = t.p1.x = b.p2.x = 120; [L, t, b].forEach((e) => d.touch(e)); const R = H.rebuildLoops(h, new Map(d.model.map((e) => [e.id, e])), d); ok(R && nr(H.areaOf({ loops: R }), 7200, 1e-3), 'kéo biên có khe hở: mặt cắt theo'); }
      }
      { const o = { opt: CAD.Options.clean({}) }, V = CAD.Options.VARS.HPGAPTOL; ok(V && V[0] === 'gapTol' && CAD.Commands.COMMANDS.HPGAPTOL && CAD.Options.clean({ gapTol: 9999 }).gapTol === 5000 && o.opt.gapTol === 0, 'biến HPGAPTOL 0–5000'); }
    }
  }
  // 1.6.50: LENGTHEN, DIVIDE, MEASURE; OFFSET elip, spline giữ góc nhọn (số liệu đo từ AutoCAD 2027)
  {
    console.log('— LENGTHEN, DIVIDE, MEASURE, OFFSET spline');
    const { G, E } = CAD, CV = CAD.Curves, W = CAD.Along, P = (x, y) => ({ x, y }), nr = (a, b, t = 1e-6) => Math.abs(a - b) < t, eq = (p, x, y, t = 1e-3) => !!p && G.dist(p, P(x, y)) < t;
    const run = (d, name, inp) => { const out = [], cad = { doc: d, print: (m) => out.push(CAD.t(m)), prec: 4, selection: new Set(), noDialog: true, undo: () => d.undo(), commit: (l, fn) => { d.checkpoint(l); const o = fn(); d.emit('change'); return o; } }; const g = CAD.Commands.COMMANDS[name].fn(cad); let r = g.next(), i = 0; while (!r.done && i < inp.length + 20) { const v = i < inp.length ? inp[i] : null; i++; r = g.next(v); } return out; };
    const doc0 = () => { const d = new CAD.Doc(); CAD.curDoc = d; return d; }, SP = (a, closed) => Object.assign({ type: 'spline', layer: '0' }, CV.fitAcad(a.map((q) => P(...q)), { closed })), EL = (x, a, b, t1, t2) => ({ type: 'ellipse', layer: '0', c: P(x, 0), maj: P(a, 0), ratio: b, t1, t2 }), PL = (a, closed) => ({ type: 'pline', layer: '0', closed: !!closed, pts: a.map((q) => ({ x: q[0], y: q[1], b: q[2] || 0 })) });
    const s1 = SP([[600, 0], [620, 30], [650, -10], [680, 20]]), s2 = SP([[700, 0], [720, 30], [750, -10], [730, -30]], true), e1 = EL(400, 30, 0.5, 0, G.TAU), pk = PL([[800, 0], [840, 0, 0.5], [840, 30], [800, 30]], true);
    { // DIVIDE, MEASURE
      let A = W.divide(e1, 5); ok(A.length === 5 && eq(A[0].p, 430, 0) && eq(A[1].p, 407.248105, 14.555626, 1e-5) && eq(A[4].p, 407.248105, -14.555626, 1e-5), 'DIVIDE elip kín: 5 điểm, từ đầu trục lớn'); A = W.measure(e1, 25, P(370, 0)); ok(A.length === 5 && eq(A[4].p, 411.2598, -13.903389, 1e-5), 'MEASURE elip kín, bấm ở nửa sau: đi ngược từ cuối');
      const e2 = Object.assign(EL(500, 0, 0.4, 1, 4), { maj: P(20, 20) }); A = W.divide(e2, 4); ok(A.length === 3 && eq(A[1].p, 482.452155, -4.091251, 1e-5), 'DIVIDE cung elip'); A = W.measure(e2, 12, CV.ePt(e2, 3.8)); ok(A.length === 5 && eq(A[0].p, 502.5894, 16.622985, 1e-5), 'MEASURE cung elip từ đầu gần điểm chọn');
      A = W.divide(s1, 4); ok(A.length === 3 && eq(A[0].p, 616.082493, 28.901895) && eq(A[2].p, 660.580316, -6.978666), 'DIVIDE spline'); A = W.measure(s1, 25, P(680, 20)); ok(A.length === 5 && eq(A[0].p, 603.323584, 7.736526) && eq(A[4].p, 666.259807, -0.867531), 'MEASURE spline từ cuối'); A = W.divide(s2, 4); ok(A.length === 4 && eq(A[0].p, 700, 0) && eq(A[2].p, 750.087642, -1.018927), 'DIVIDE spline kín: có cả điểm đầu');
      A = W.divide(pk, 5); ok(A.length === 5 && eq(A[2].p, 847.492716, 15.522575, 1e-5), 'DIVIDE đa tuyến kín có cung'); A = W.measure(pk, 25, P(820, 30)); ok(A.length === 5 && eq(A[0].p, 819.773571, 0, 1e-5) && eq(A[4].p, 800, 25, 1e-5), 'MEASURE đa tuyến kín, bấm nửa sau'); ok(W.measure({ type: 'line', p1: P(0, 0), p2: P(100, 0) }, 25, P(10, 0)).length === 4, 'MEASURE chia hết: có điểm ở cuối');
      ok(nr(W.divide(s1, 3)[0].a - G.TAU, 5.394442 - 2 * G.TAU + 0, 1e-3) || nr(G.normAng(W.divide(s1, 3)[0].a), 5.394442, 1e-3), 'hướng tiếp tuyến tại điểm chia');
      const d = doc0(), L = d.add({ type: 'line', layer: '0', p1: P(0, 0), p2: P(100, 50) }); d.blocks.BB = { name: 'BB', base: P(0, 0), ents: [{ type: 'line', layer: '0', p1: P(-5, -5), p2: P(5, 5) }] };
      run(d, 'DIVIDE', [{ e: L, pt: P(90, 45) }, 'Block', 'bb', 'Yes', 3]); const I = d.model.filter((e) => e.type === 'insert'); ok(I.length === 2 && eq(I[0].p, 33.333333, 16.666667, 1e-5) && nr(I[0].rot, 0.463648, 1e-5) && I[0].name === 'BB', 'DIVIDE bằng khối, xoay theo đường'); d.undo(); ok(d.model.length === 1, 'hoàn tác một lần bỏ hết'); run(d, 'DIVIDE', [{ e: d.model[0], pt: P(0, 0) }, 'Block', 'BB', 'No', 3]); ok(d.model.filter((e) => e.type === 'insert').every((e) => e.rot === 0), 'không xoay khối'); d.undo();
      run(d, 'MEASURE', [{ e: d.model[0], pt: P(90, 45) }, 40]); ok(d.model.filter((e) => e.type === 'point').length === 2, 'MEASURE đặt điểm'); ok(run(d, 'DIVIDE', [{ e: d.model[0], pt: P(0, 0) }, 1]).length > 0 && d.model.length === 3, 'DIVIDE 1 phần: từ chối'); ok(W.measure(s1, 1e-4, P(0, 0)) === null, 'quá 32767 điểm: từ chối');
    }
    { // LENGTHEN
      const len = (e) => W.path(e).L, ea = EL(0, 30, 0.5, 0.5, 2.5), s0 = SP([[0, 0], [20, 30], [50, -10], [80, 20]]), L0 = len(s0); let o = W.toLength(ea, true, len(ea) + 10); ok(nr(o.t2, 3.060202, 1e-6) && o.t1 === 0.5, 'cung elip dài thêm 10'); o = W.toLength(ea, false, len(ea) * 1.5); ok(nr(G.normAng(o.t1), G.TAU - 0.93729, 1e-5), 'cung elip 150% ở đầu'); ok(W.toLength(ea, true, 145) && !W.toLength(ea, true, 150), 'cung elip không dài quá một vòng');
      o = W.toLength(s0, true, L0 - 10); ok(eq(CV.sPt(o, CV.sDom(o)[1]), 74.760691, 11.482591) && !o.fit && nr(len(o), L0 - 10, 1e-9), 'spline ngắn đi 10 ở cuối'); o = W.toLength(s0, false, 60); ok(eq(o.ctrl[0], 40.075728, 0.985915) && nr(len(o), 60, 1e-9), 'spline còn 60, giữ đầu cuối'); o = W.toLength(s0, true, L0 + 10); const p = W.path(o).at(L0 + 10), q = W.path(s0).at(L0); ok(nr(len(o), L0 + 10, 1e-8) && nr(G.dist(p.p, q.p), 10, 1e-8), 'spline kéo dài theo tiếp tuyến');
      const pc = PL([[0, 0], [40, 0, 0.5], [40, 30], [20, 30]]); o = W.toLength(pc, true, 60); ok(o.pts.length === 3 && nr(o.pts[1].b, 0.273173, 1e-5) && eq(o.pts[2], 47.318191, 17.604763, 1e-5), 'đa tuyến rút ngắn: dừng giữa cạnh cung'); o = W.toLength(pc, false, len(pc) + 10); ok(eq(o.pts[0], -10, 0, 1e-9) && nr(o.pts[1].b, 0.5, 1e-12) && o.pts.length === 4, 'đa tuyến kéo dài ở đầu, cung giữ nguyên'); const pw = PL([[0, 0], [40, 0]]); pw.pts[0].sw = 2; pw.pts[0].ew = 6; o = W.toLength(pw, true, 60); ok(nr(o.pts[0].ew, 8) && nr(W.toLength(o, true, 20).pts[0].ew, 4), 'bề rộng thuôn đi theo');
      const d = doc0(), a = d.add({ type: 'arc', layer: '0', c: P(0, 0), r: 20, a1: 0.5, a2: 2.5 }), s = d.add(E.clone(Object.assign({}, s0))), c = d.add({ type: 'circle', layer: '0', c: P(0, 0), r: 5 }), pt = (t) => G.polar(P(0, 0), t, 20);
      run(d, 'LENGTHEN', ['DElta', 'Angle', 30, { e: a, pt: pt(2.4) }]); ok(nr(d.model[0].a2, 2.5 + Math.PI / 6), 'LENGTHEN DElta Angle'); run(d, 'LENGTHEN', ['Total', 30, { e: d.model[0], pt: pt(0.6) }, 'Undo']); ok(nr(d.model[0].a1, 0.5), 'Undo trong LENGTHEN'); run(d, 'LENGTHEN', ['Percent', 50, { e: d.model[1], pt: P(80, 20) }]); ok(nr(E.length(d.model[1]), L0 / 2, 1e-9) && d.model[1].id === s.id, 'LENGTHEN Percent spline, giữ id'); d.undo(); ok(nr(E.length(d.model[1]), L0, 1e-9) && d.model[1].fit, 'hoàn tác về spline gốc');
      ok(run(d, 'LENGTHEN', ['Total', 30, { e: d.model[2], pt: P(5, 0) }]).length && d.model[2].r === 5 && c, 'đường kín: từ chối'); run(d, 'LENGTHEN', ['DYnamic', { e: d.model[0], pt: pt(3) }, P(0, 50)]); ok(nr(d.model[0].a2, Math.PI / 2), 'LENGTHEN DYnamic cung'); const at = W.path(s0).at(L0 / 3).p; ok(nr(W.dynLength(s0, true, at), L0 / 3, 1e-5) && nr(W.dynLength(ea, true, CV.ePt(ea, 3)), len(EL(0, 30, 0.5, 0.5, 3)), 1e-6), 'DYnamic theo spline, elip'); ok(W.toLength({ type: 'line', p1: P(0, 0), p2: P(9, 0) }, true, 0) === null, 'độ dài 0: từ chối');
    }
    { // OFFSET: [đường, khoảng, phía, số spline, số cung, tổng chiều dài đo từ AutoCAD]
      const U = SP([[0, 0], [10, 30], [20, 0]]), Wv = SP([[100, 0], [110, 30], [120, 0], [130, 30], [140, 0]]), Kn = SP([[200, 0], [240, 5], [260, 40], [240, 20], [200, 30]], true), ea = EL(500, 30, 0.5, G.TAU - 1, 1), cr = { type: 'spline', layer: '0', deg: 3, knots: [0, 0, 0, 0, 22.36068, 44.72136, 44.72136, 44.72136, 76.344136, 107.966913, 107.966913, 107.966913, 107.966913], ctrl: [[0, 0], [6.666667, 5], [20, 15], [33.333333, 5], [40, 0], [41.666667, 11.666667], [45, 35], [68.333333, 38.333333], [80, 40]].map((q) => P(...q)) };
      for (const [n, e, d, x, y, ns, na, L] of [['gập vào trong 2', U, 2, 10, 10, 2, 0, 58.7367], ['gập vào trong 6', U, 6, 10, 10, 2, 0, 36.0749], ['ra ngoài 6', U, 6, 10, 60, 1, 0, 80.6706], ['quá sâu', U, 12, 10, 10, 0, 0, 0], ['sóng phía trên', Wv, 5, 120, 60, 2, 0, 130.6609], ['sóng phía dưới', Wv, 5, 120, -60, 3, 0, 92.346], ['kín vào trong 6', Kn, 6, 220, 15, 2, 0, 102.7199], ['kín ra ngoài 6', Kn, 6, 300, 100, 1, 0, 228.6299], ['elip vào trong 5', e1, 5, 400, 0, 1, 0, 113.9103], ['elip vào trong 10', e1, 10, 400, 0, 2, 0, 81.2927], ['elip vào quá sâu', e1, 16, 400, 0, 0, 0, 0], ['cung elip vào trong 10', ea, 10, 505, 0, 2, 0, 13.9662], ['góc lồi: nối cung', cr, 5, 60, 0, 2, 1, 107.2757], ['góc lõm: nhọn', cr, 5, 20, 50, 2, 0, 106.1268]]) {
        const o = E.offsetAll(e, d, P(x, y)), T = o.reduce((s, z) => s + E.length(z), 0), S = W.path(e); let w = 0; const src = []; if (o.length) for (let i = 0; i <= 6000; i++) src.push(S.at(S.L * i / 6000).p); for (const z of o) { const Z = W.path(z); for (let i = 0; i <= 12; i++) { const q = Z.at(Z.L * i / 12).p; w = Math.max(w, Math.abs(Math.min(...src.map((r) => G.dist(r, q))) - d)); } }
        ok(o.filter((z) => z.type === 'spline').length === ns && o.filter((z) => z.type === 'arc').length === na && nr(T, L, 2e-3) && w < 1.2e-2, `OFFSET ${n}`, `${o.map((z) => z.type)} ${T} ${w}`);
      }
      const V = SP([[0, 0], [40, 0], [50, 30], [20, 40], [10, -30]]), vl = (x, y) => E.offsetAll(V, 5, P(x, y)).map((z) => E.length(z)).sort((a, b) => a - b), n3 = (a, b) => a.length === b.length && a.every((v, i) => nr(v, b[i], 2e-3)); ok(n3(vl(30, 20), [21.239969, 119.707586]) && n3(vl(70, 20), [2.258867, 25.84409, 162.854151]), 'spline tự cắt: các mảnh như AutoCAD');
      const o = E.offsetAll(cr, 5, P(20, 50)); ok(eq(o[0].ctrl[o[0].ctrl.length - 1], 36.2863, 8.8551) && eq(o[1].ctrl[0], 36.2863, 8.8551), 'góc nhọn đúng chỗ như AutoCAD'); ok(E.offsetAll(e1, 5, P(400, 0))[0].closed && E.offsetAll(Kn, 6, P(300, 100))[0].closed, 'đường kín trơn: vẫn kín');
      ok(nr(E.hitDist(EL(0, 30, 0.5, 0, G.TAU), P(12, 1)), Math.min(...Array.from({ length: 20000 }, (_, i) => G.dist(CV.ePt(EL(0, 30, 0.5, 0, G.TAU), i * G.TAU / 20000), P(12, 1)))), 1e-5), 'điểm gần nhất trên elip khi con trỏ gần tâm');
    }
  }
  // 1.6.51: OVERKILL (số liệu đo từ AutoCAD 2027), đa tuyến có bề rộng → đường bao
  {
    console.log('— OVERKILL, PLOUTLINE');
    const { G, E } = CAD, K = CAD.Overkill, P = (x, y) => ({ x, y }), nr = (a, b, t = 1e-6) => Math.abs(a - b) < t, LN = (a, b, c, d, x) => ({ type: 'line', layer: '0', p1: P(a, b), p2: P(c, d), ...x }), AR = (a, b, x) => ({ type: 'arc', layer: '0', c: P(0, 0), r: 10, a1: a, a2: b, ...x }), CI = { type: 'circle', layer: '0', c: P(0, 0), r: 10 }, PL = (cl, a, w, x) => ({ type: 'pline', layer: '0', closed: !!cl, pts: a.map((q) => E.PW.set({ x: q[0], y: q[1], b: q[2] || 0 }, w || 0, w || 0)), ...x });
    const f = (v) => String(Math.round(v * 1e4) / 1e4 + 0), pp = (p) => f(p.x) + ',' + f(p.y), sh = (e) => (e.type === 'line' ? 'L ' + [pp(e.p1), pp(e.p2)].sort().join(' ') : e.type === 'arc' ? `A ${f(e.a1)} ${f(e.a2)}` : e.type === 'pline' ? (e.closed ? 'PK ' : 'P ') + e.pts.map((p) => pp(p) + (p.b ? '~' + f(p.b) : '')).join(' ') : e.type), doc0 = (L) => { const d = new CAD.Doc(); CAD.curDoc = d; L.forEach((e) => d.add(E.clone(e))); return d; };
    const T = (m, L, want, o, lay) => { const d = doc0(L), r = K.run([...d.model], o, d); K.apply(d, r); const got = d.model.map((e) => sh(e) + (lay ? '@' + e.layer : '')).sort().join(' | '); ok(got === want.slice().sort().join(' | '), 'OVERKILL ' + m, got); return d; };
    const L1 = LN(0, 0, 10, 0), L2 = LN(5, 0, 20, 0), sq = [[0, 0], [10, 0], [10, 10], [0, 10]];
    T('trùng, vẽ ngược', [L1, LN(10, 0, 0, 0)], ['L 0,0 10,0']); T('chồng một phần', [L2, L1], ['L 0,0 20,0']); T('nằm trong', [LN(2, 0, 5, 0), L1], ['L 0,0 10,0']); T('nối tiếp', [LN(20, 0, 30, 0), L1, LN(10, 0, 20, 0)], ['L 0,0 30,0']); T('hở .001', [L1, LN(10.001, 0, 20, 0)], ['L 0,0 10,0', 'L 10.001,0 20,0']); T('hở .001 dung sai .01', [L1, LN(10.001, 0, 20, 0)], ['L 0,0 20,0'], { tol: 0.01 });
    T('khác layer', [{ ...L1, layer: 'A' }, { ...L2, layer: 'B' }], ['L 0,0 10,0@A', 'L 20,0 5,0@B'], {}, true); T('bỏ qua layer', [{ ...L1, layer: 'A' }, { ...L2, layer: 'B' }], ['L 0,0 20,0@A'], { ignore: ['LAyer'] }, true); T('không gộp chồng', [L1, L2, L1], ['L 0,0 10,0', 'L 20,0 5,0'], { part: false, end: false }); T('không gộp nối tiếp', [L1, LN(10, 0, 20, 0)], ['L 0,0 10,0', 'L 10,0 20,0'], { end: false }); T('góc vuông: giữ', [L1, LN(10, 0, 10, 10)], ['L 0,0 10,0', 'L 10,0 10,10']);
    T('cung chồng', [AR(0, 1), AR(0.5, 2)], ['A 0 2']); T('cung thành đường tròn', [AR(0, 4), AR(3, 1)], ['circle']); T('cung nối tiếp thành đường tròn', [AR(0, 2), AR(2, 4), AR(4, 0)], ['circle']); T('cung trên đường tròn', [AR(0, 1), CI, PL(1, [[-10, 0, 1], [10, 0, 1]])], ['circle']);
    T('đa tuyến: đỉnh trùng, thẳng hàng', [PL(0, [[0, 0], [5, 0], [5, 0], [10, 0], [10, 10]])], ['P 0,0 10,0 10,10']); T('đa tuyến gấp lại', [PL(0, [[0, 5], [0, 0], [10, 0], [5, 0], [5, 8]])], ['P 0,5 0,0 10,0', 'P 5,0 5,8']); T('đa tuyến kín, thẳng hàng ở đỉnh đầu', [PL(1, [[5, 0], [10, 0], [10, 10], [0, 10], [0, 0]])], ['PK 10,0 10,10 0,10 0,0']); T('đa tuyến kín trùng, khác đỉnh đầu, khác chiều', [PL(1, sq), PL(1, [[10, 10], [0, 10], [0, 0], [10, 0]]), PL(1, sq.slice().reverse())], ['PK 0,0 10,0 10,10 0,10']);
    T('đoạn trên đa tuyến', [LN(2, 0, 8, 0), PL(0, sq.slice(0, 3))], ['P 0,0 10,0 10,10']); T('đoạn dài hơn cạnh', [PL(0, sq.slice(0, 3)), LN(-5, 0, 8, 0)], ['P 10,0 10,10', 'L -5,0 10,0']); T('hai đa tuyến chung cạnh', [PL(0, sq.slice(0, 3)), PL(0, [[5, 0], [10, 0], [10, 20]])], ['P 0,0 10,0', 'P 10,0 10,20']); T('đoạn nối vào đa tuyến', [PL(0, [[0, 5], [0, 0], [10, 0]]), LN(10, 0, 20, 0)], ['P 0,5 0,0 20,0']); T('giữ nguyên đa tuyến', [PL(1, sq), LN(5, 0, 30, 0), LN(1, 0, 4, 0)], ['PK 0,0 10,0 10,10 0,10', 'L 30,0 5,0'], { keep: true }); T('hai cung liền trong đa tuyến', [PL(0, [[10, 0, 0.41421356237309503], [0, 10, 0.41421356237309503], [-10, 0], [-10, -5]])], ['P 10,0~1 -10,0 -10,-5']);
    T('bề rộng khác nhau: giữ', [PL(0, sq.slice(0, 2), 1), PL(0, sq.slice(0, 2), 2), L1], ['P 0,0 10,0', 'P 0,0 10,0', 'L 0,0 10,0']); T('bề rộng bằng nhau: gộp', [PL(0, sq.slice(0, 2), 1), PL(0, [[5, 0], [20, 0]], 1)], ['P 0,0 20,0']);
    { const t = { type: 'text', layer: '0', p: P(0, 0), h: 1, rot: 0, text: 'AB' }, L = []; for (let i = 0; i < 60; i++) L.push([100 * Math.cos(i * 0.02), 100 * Math.sin(i * 0.02)]); T('chữ, điểm trùng', [t, { ...t }, { ...t, text: 'AC' }, { type: 'point', layer: '0', p: P(1, 1) }, { type: 'point', layer: '0', p: P(1, 1) }], ['text', 'text', 'point']); const d = T('đường nhiều cạnh nhỏ không bị mòn', [PL(0, L)], [sh(PL(0, L))], { tol: 0.1 }); ok(d.model[0].pts.length === 60, 'còn đủ đỉnh'); }
    const run = (d, name, inp) => { const out = [], cad = { doc: d, print: (m) => out.push(CAD.t(m)), prec: 4, selection: new Set(), noDialog: true, commit: (l, fn) => { d.checkpoint(l); const o = fn(); d.emit('change'); return o; } }; const g = CAD.Commands.COMMANDS[name].fn(cad); let r = g.next(), i = 0; while (!r.done && i < inp.length + 20) { const v = i < inp.length ? inp[i] : null; i++; r = g.next(v); } return out; };
    { const d = doc0([PL(1, sq), PL(1, sq), LN(0, 0, 10, 0)]), a = d.model[1].id; const h = d.add({ type: 'hatch', layer: '0', pat: 'SOLID', loops: [sq.map((q) => ({ x: q[0], y: q[1], b: 0 }))], assoc: { src: [a], outer: [a], sel: [] } }); K.apply(d, K.run([...d.model], {}, d)); ok(d.model.length === 2 && d.get(a) && d.get(h.id), 'giữ biên đang liên kết với mặt cắt, bỏ bản kia'); }
    { const d = doc0([L1, L2, L1, LN(0, 5, 3, 5)]), ids = d.model.map((e) => e.id); run(d, 'OVERKILL', [ids, 'Done']); ok(d.model.length === 2, 'lệnh OVERKILL'); d.undo(); ok(d.model.length === 4, 'hoàn tác một lần'); run(d, 'OVERKILL', [ids, 'Endtoend', 'No', 'parTial', 'No', 'Ignore', 'Color', null, 'tOlerance', 0.001, 'Done']); ok(d.model.length === 3, 'đổi thiết lập trong lệnh'); d.undo(); run(d, 'OVERKILL', [ids, 'Endtoend', 'Yes', 'parTial', 'Yes', 'Ignore', 'None', 'tOlerance', 1e-6, 'Done']); ok(d.model.length === 2, 'thiết lập được nhớ, trả lại được'); }
    { // đường bao
      const O = CAD.WidePath.outline, ar = (e) => O(e).loops.map((l) => +E.area(l).toFixed(4)).join(' '), W1 = (cl, a) => ({ type: 'pline', layer: '0', closed: cl, pts: a.map((q) => E.PW.set({ x: q[0], y: q[1], b: q[2] || 0 }, q[3] || 0, q[4] || 0)) }); ok(ar(PL(1, [[0, 0], [20, 0], [20, 10], [0, 10]], 2)) === '264 144', 'khung chữ nhật rộng 2: hai vòng'); ok(ar(W1(false, [[0, 0, 0, 3, 0], [10, 0]])) === '15', 'mũi tên: tam giác');
      let r = O(PL(1, [[-5, 0, 1], [5, 0, 1]], 2)); ok(r.loops.length === 2 && r.loops.every((l) => l.pts.every((p) => nr(Math.abs(p.b), 1, 1e-9))) && nr(E.area(r.loops[0]), 36 * Math.PI) && nr(E.area(r.loops[1]), 16 * Math.PI), 'vành khăn: hai đường tròn bằng cung thật'); ok(O(PL(1, [[-5, 0, 1], [5, 0, 1]], 10)).loops.length === 1, 'đĩa đặc: một vòng'); r = O(W1(false, [[0, 0, 0, 2, 2], [10, 0], [20, 0, 0, 1, 1], [30, 0]])); ok(r.loops.length === 2 && r.thin.length === 1 && r.thin[0].pts.length === 2, 'cạnh bề rộng 0 giữ thành nét mảnh'); ok(ar(PL(0, [[0, 0], [20, 0], [20, 10], [10, 10], [10, -10]], 1)) === '140 81', 'tự cắt: hợp lại, có lỗ'); r = O(W1(false, [[0, 0, 0.5, 1, 4], [20, 0]])); ok(r.loops.length === 1 && nr(E.area(r.loops[0]), 57.956, 1e-3) && r.loops[0].pts.length < 60, 'cung thuôn'); ok(O(PL(0, sq)) === null, 'không có bề rộng: bỏ qua');
      const c = W1(false, [[0, 15, 0, 2.192, 0.0617], [20, 15, 0, 3.731, 0.9755], [10, 25]]), Q = E.PW.polys(c); ok(Q.every((q) => q.every((a, i) => { const b = q[(i + 1) % q.length], z = q[(i + 2) % q.length]; return G.cross(G.sub(b, a), G.sub(z, b)) > -1e-9; })) && O(c).loops.length === 1 && !O(c).bad, 'góc nối rất nhọn: các mảnh tô đều lồi');
      const d = doc0([PL(0, [[0, 0], [20, 0], [20, 10]], 2, { layer: 'T', color: '#FF0000' }), L1]); run(d, 'PLOUTLINE', [d.model.map((e) => e.id), 'Yes']); const z = d.model.find((e) => e.type === 'pline'); ok(d.model.length === 2 && z.closed && !E.PW.has(z) && z.layer === 'T' && nr(E.area(z), 60), 'lệnh PLOUTLINE'); d.undo(); run(d, 'PLOUTLINE', [d.model.map((e) => e.id), 'No']); ok(d.model.length === 3, 'giữ đa tuyến gốc');
    }
  }

  // 1.6.52: REFEDIT tham chiếu có tỉ lệ X, Y khác nhau: ràng buộc của khối giữ ngay khi kéo, giải ở toạ độ khối như trong BEDIT
  {
    console.log('— REFEDIT tỉ lệ lệch: giữ ràng buộc khi kéo');
    const B = CAD.Blocks, C = CAD.Cons, M = CAD.M, P = (x, y) => ({ x, y }), nr = (a, b, t = 1e-6) => Math.abs(a - b) <= t, cl = (o) => JSON.parse(JSON.stringify(o));
    const com = (d, l, fn) => { CAD.curDoc = d; const s = C.before(d); d.checkpoint(l); fn(); const r = C.after(d, s, l); d.emit('change'); return r; };
    const L = (k, a, b) => ({ type: 'line', layer: '0', bk: k, p1: P(...a), p2: P(...b) });
    const ents = () => [L('p', [0, 0], [30, 40]), L('n', [0, 0], [-40, 30]), L('h', [0, 60], [40, 60]), { type: 'circle', layer: '0', bk: 'c', c: P(80, 20), r: 10 }, { type: 'circle', layer: '0', bk: 'g', c: P(120, 20), r: 10 }, { type: 'pline', layer: '0', bk: 'r', closed: true, pts: [[0, -50], [40, -50], [40, -20], [0, -20]].map(([x, y]) => ({ x, y, b: 0 })) }];
    const cons = () => [{ k: 'per', r: [['p', 'c'], ['n', 'c']] }, { k: 'co', r: [['p', 'a'], ['n', 'a']] }, { k: 'da', r: [['p', 'a'], ['p', 'b']], n: 'd1', v: 50, tp: [10, -5] }, { k: 'eq', r: [['c', 'c'], ['g', 'c']] }, { k: 'hor', r: [['h', 'c']] }, { k: 'per', r: [['r', 's0'], ['r', 's1']] }, { k: 'par', r: [['r', 's0'], ['r', 's2']] }, { k: 'par', r: [['r', 's1'], ['r', 's3']] }];
    const mk = (o = {}) => { const d = new CAD.Doc(); CAD.curDoc = d; d.add(L(undefined, [-500, -500], [-400, -500])); d.blocks.KR = { name: 'KR', base: P(0, 0), ents: ents(), cons: cons(), dyn: { cp: { vars: [{ n: 'd1', x: '', v: 50, id: 1, g: 2 }] } } }; const e = d.add(Object.assign({ type: 'insert', layer: '0', name: 'KR', p: P(300, 100), sx: 3, sy: 1, rot: 0.3 }, o)); return { d, e, m: B.insMatrix(e, d.blocks.KR) }; };
    const K = (d) => d.blocks.KR, of = (d, k) => d.model.find((x) => x.bk === k), err = (d) => { const q = { cons: K(d).cons.map((c) => c), ents: K(d).ents }; const z = new CAD.Doc(); z.model = cl(q.ents).map((e, i) => Object.assign(e, { id: 9000 + i })); z.rebuildIndex(); z.cons = C.remap(q.cons, new Map(z.model.map((e) => [e.bk, e.id]))); const r = C.error(z); return r; };
    const refedit = (q) => com(q.d, 'REFEDIT', () => B.beginRefedit(q.d, q.e)), close = (d, s = true) => { let r; com(d, 'REFCLOSE', () => { r = B.endEdit(d, s); }); return r; };
    const same = (a, b, t = 1e-6) => a.length === b.length && a.every((x) => { const y = b.find((z) => z.bk === x.bk), u = C.varsOf(x), v = y && C.varsOf(y); return !!v && u.length === v.length && u.every((w, i) => nr(w, v[i], t)); });
    /** Cùng một thao tác ở toạ độ khối: trong BEDIT và trong REFEDIT của tham chiếu lệch → định nghĩa phải như nhau */
    const both = (o, act, name) => {
      const a = mk(o), b = mk(o); com(a.d, 'BEDIT', () => B.beginBedit(a.d, 'KR')); refedit(b); ok(!b.d.cons && b.d.edit.off.length === cons().length, 'mọi ràng buộc giữ ở toạ độ khối');
      const ra = com(a.d, 'GRIP_EDIT', () => act(a.d, (p) => p, [1, 0, 0, 1, 0, 0])), rb = com(b.d, 'GRIP_EDIT', () => act(b.d, (p) => M.apply(b.m, p), b.m)); const w = cl(B.refWorking(b.d)); close(a.d); const r = close(b.d);
      ok(same(K(a.d).ents, K(b.d).ents), `${name}: như trong BEDIT — ${JSON.stringify([ra, rb])}`); ok(r.ok && !r.lost && err(b.d) < 1e-6 && K(b.d).cons.length === cons().length, `${name}: lưu đủ ràng buộc, còn thoả — ${r.lost} ${err(b.d)}`);
      const inv = B.minv(b.m); ok(same(K(b.d).ents, w.map((e) => Object.assign(CAD.Curves.affineRT(e, inv), { bk: e.bk }))), `${name}: hình thấy trên bản vẽ là hình được lưu`); return b;
    };
    for (const [t, o] of [['3 × 1 xoay', {}], ['lật', { sx: -2, sy: 0.5, rot: 1.1 }], ['1 × 4', { sx: 1, sy: 4, rot: 0 }]]) {
      both(o, (d, w) => { of(d, 'p').p2 = w(P(50, 10)); }, `${t}: kéo đầu đoạn vuông góc`);
      both(o, (d, w) => { const e = of(d, 'r'); E.moveGrip(e, 2, w(P(55, -10)), d); }, `${t}: kéo đỉnh hình chữ nhật`);
      both(o, (d, w) => { of(d, 'h').p2 = w(P(45, 70)); }, `${t}: kéo đoạn ngang`);
      both(o, (d) => { const e = of(d, 'c'); if (e.type === 'circle') e.r = 17; else e.maj = G.mul(e.maj, 1.7); }, `${t}: đổi bán kính hai hình tròn bằng nhau`);
      both(o, (d, w, m) => { E.transform(of(d, 'n'), M.mul(m, M.mul(M.translate(7, 9), B.minv(m)))); }, `${t}: dời một đoạn`);
    }
    { // xem trước khớp kết quả
      const q = mk(); refedit(q); const e0 = of(q.d, 'p'), e1 = E.clone(e0), to = M.apply(q.m, P(50, 10)); e1.p2 = to; const pv = C.preview(q.d, e0, e1); ok(pv.length === 2 && pv.some((x) => x.id === of(q.d, 'n').id), 'xem trước: đoạn vuông góc đi theo — ' + pv.length); const h = cl(pv); com(q.d, 'GRIP_EDIT', () => { of(q.d, 'p').p2 = to; }); ok(h.every((x) => { const y = q.d.get(x.id); return G.dist(x.p1, y.p1) < 1e-6 && G.dist(x.p2, y.p2) < 1e-6; }), 'xem trước như kết quả');
      const p = E.transform(E.clone(of(q.d, 'p')), B.minv(q.m)), n = E.transform(E.clone(of(q.d, 'n')), B.minv(q.m)); ok(nr(G.dist(p.p1, p.p2), 50) && nr(G.dot(G.sub(p.p2, p.p1), G.sub(n.p2, n.p1)), 0, 1e-5) && Math.abs(G.dot(G.sub(of(q.d, 'p').p2, of(q.d, 'p').p1), G.sub(of(q.d, 'n').p2, of(q.d, 'n').p1))) > 1, 'vuông góc và dài 50 trong khối, xiên trên bản vẽ');
      const c0 = cl(C.preview(q.d, q.d.model[0], q.d.model[0])); ok(c0.length === 1, 'đối tượng ngoài khối: không ảnh hưởng'); q.d.undo(); ok(G.dist(of(q.d, 'p').p2, M.apply(q.m, P(30, 40))) < 1e-6 && q.d.edit.off.length === 8, 'hoàn tác'); q.d.redo(); ok(!close(q.d).lost, 'làm lại rồi lưu'); }
    { // thêm, bớt ràng buộc
      const q = mk(), { d, m } = q; delete K(d).cons; delete K(d).dyn; refedit(q); ok(!d.edit.off, 'khối chưa có ràng buộc'); let e = null; com(d, 'GEOMCONSTRAINT', () => { e = C.add(d, { k: 'per', r: [[of(d, 'h').id, 'c'], [of(d, 'p').id, 'c']] }); }); ok(e === null && d.edit.off.length === 1 && !d.cons, 'thêm vuông góc — ' + e); const inv = B.minv(m), bl = (k) => E.transform(E.clone(of(d, k)), inv); ok(nr(bl('p').p1.x, bl('p').p2.x), 'vuông góc theo toạ độ khối');
      ok(typeof C.add(d, { k: 'par', r: [[of(d, 'h').id, 'c'], [of(d, 'p').id, 'c']] }) === 'string' && d.edit.off.length === 1, 'mâu thuẫn: từ chối, giữ nguyên'); ok(C.dof(d, of(d, 'h').id) === 7, 'bậc tự do — ' + C.dof(d, of(d, 'h').id));
      ok(typeof C.add(d, { k: 'par', r: [[of(d, 'h').id, 'c'], [d.model.find((x) => !x.bk).id, 'c']] }) === 'string', 'đối tượng ngoài khối: từ chối'); ok(C.removeFor(d, [of(d, 'h').id]) === 1 && !d.edit.off, 'xoá');
      com(d, 'AUTOCONSTRAIN', () => { e = C.auto(d, [of(d, 'p'), of(d, 'n'), of(d, 'r')]); }); const ks = d.edit.off.map((c) => c.k); ok(e.n > 4 && ks.includes('par') && ks.includes('per'), 'tự gắn ràng buộc theo hình của khối — ' + ks);
      const n0 = d.edit.off.length; com(d, 'COPY', () => { const to = new Map(); for (const k of ['p', 'n']) { const c = E.transform(E.clone(of(d, k)), M.translate(500, 40)); delete c.id; delete c.bk; d.add(c, true); to.set(of(d, k).id, c.id); } C.copy(d, to, M.translate(500, 40)); }); ok(d.edit.off.length > n0, 'chép đối tượng: ràng buộc theo cùng — ' + (d.edit.off.length - n0));
      const n1 = d.edit.off.length; let r = com(d, 'ERASE', () => d.remove([of(d, 'r').id])); ok(r && r.dropped > 0 && d.edit.off.length === n1 - r.dropped, 'xoá đối tượng: bỏ ràng buộc của nó — ' + JSON.stringify(r)); ok(!close(d).lost && err(d) < 1e-6, 'lưu đủ'); }
    { // tỉ lệ đều: như cũ
      const q = mk({ sx: 2, sy: 2 }); refedit(q); ok(!q.d.edit.off && q.d.cons.length === 8, 'phóng đều: ràng buộc nằm trên bản vẽ'); }
    { // khoá layer: không giải được thì trả về như trước
      const q = mk(), { d } = q; d.layers.push(Object.assign({}, d.layers[0], { name: 'KH', locked: true })); K(d).ents[0].layer = 'KH'; K(d).ents[1].layer = '0'; refedit(q); const n0 = cl(of(d, 'n')); const r = com(d, 'GRIP_EDIT', () => { of(d, 'n').p1 = M.apply(q.m, P(20, 0)); }); ok(r.failed || G.dist(of(d, 'n').p1, n0.p1) < 1e-6, 'đối tượng nối vào layer khoá — ' + JSON.stringify(r)); ok(C.preview(d, of(d, 'n'), Object.assign(cl(of(d, 'n')), { p1: M.apply(q.m, P(20, 0)) })).length >= 1, 'xem trước không lỗi'); close(d); ok(err(d) < 1e-6, 'ràng buộc còn thoả'); }
    CAD.curDoc = null;
  }

  // 1.6.53: tham chiếu có tỉ lệ X, Y khác nhau: tròn, cung thành elip; đa tuyến có cung → đoạn thẳng, cung elip (số liệu đo từ AutoCAD 2027)
  {
    console.log('— Khối phóng lệch: tròn, cung thành elip');
    const B = CAD.Blocks, C = CAD.Cons, M = CAD.M, V = CAD.Curves, P = (x, y) => ({ x, y }), nr = (a, b, t = 1e-3) => Math.abs(a - b) <= t, cl = (o) => JSON.parse(JSON.stringify(o)), L0 = { layer: '0' };
    const pl = (closed, a, o) => ({ type: 'pline', ...L0, closed, pts: a.map(([x, y, b, sw, ew]) => Object.assign({ x, y, b: b || 0 }, sw ? { sw } : {}, ew ? { ew } : {})), ...o });
    const BL = { CI: [{ type: 'circle', ...L0, c: P(5, 3), r: 2 }], AR: [{ type: 'arc', ...L0, c: P(5, 3), r: 2, a1: 0.3, a2: 2.5 }], PL: [pl(true, [[0, 0], [10, 0, 1], [10, 6], [0, 6, 0.4]])], PW: [pl(false, [[0, 0, 0, 1, 1], [10, 0, 1, 1, 2], [10, 6]])], ST: [pl(true, [[0, 0], [10, 0], [10, 6]])] };
    const mk = (name, sx, sy, rot, more) => { const d = new CAD.Doc(); CAD.curDoc = d; for (const [k, ents] of Object.entries({ ...BL, ...more })) d.blocks[k] = { name: k, base: P(0, 0), ents: cl(ents) }; const e = d.add({ type: 'insert', ...L0, name, p: P(100, 50), sx, sy, rot }); return { d, e, m: B.insMatrix(e, d.blocks[name]) }; };
    const ell = (e, cx, cy, mx, my, k, t1, t2) => e.type === 'ellipse' && nr(e.c.x, cx) && nr(e.c.y, cy) && nr(G.len(e.maj), Math.hypot(mx, my)) && nr(Math.abs(G.cross(e.maj, P(mx, my))), 0, 0.02) && nr(e.ratio, k, 1e-5) && (t1 == null || nr(G.sweep(e.t1, e.t2), t2 - t1));
    const boom = (n, sx, sy, r) => { const q = mk(n, sx, sy, r); return E.explode(q.e, q.d); };
    { // phá vỡ như AutoCAD
      let X = boom('CI', 3, 1, 0.3); ok(X.length === 1 && ell(X[0], 113.443, 57.2988, 5.73202, 1.77312, 0.333333) && V.eFull(X[0]), 'đường tròn → elip — ' + JSON.stringify(X)); X = boom('AR', 3, 1, 0.3); ok(ell(X[0], 113.443, 57.2988, 5.73202, 1.77312, 0.333333, 0.3, 2.5), 'cung → cung elip');
      X = boom('PL', 3, 1, 0.3); ok(X.map((x) => x.type).join() === 'line,ellipse,line,ellipse' && nr(X[0].p2.x, 128.66) && nr(X[0].p2.y, 58.8656) && ell(X[1], 127.774, 61.7316, 8.59803, 2.65968, 0.333333, -Math.PI / 2, Math.PI / 2) && ell(X[3], 108.141, 55.6587, 12.4671, 3.85654, 0.333333, 2.38058, 3.90261), 'đa tuyến có cung → đoạn thẳng, cung elip — ' + X.map((x) => x.type)); ok(G.dist(V.ePt(X[1], X[1].t1), X[0].p2) < 1e-9 && G.dist(V.ePt(X[1], X[1].t2), X[2].p1) < 1e-9, 'các đoạn nối liền nhau');
      X = boom('PW', 3, 1, 0.3); ok(X.map((x) => x.type).join() === 'line,ellipse', 'đa tuyến có bề rộng: bỏ bề rộng'); X = boom('ST', 3, 1, 0.3); ok(X.length === 1 && X[0].type === 'pline', 'đa tuyến chỉ có cạnh thẳng: giữ nguyên');
      X = boom('CI', -2, 0.5, 0); ok(ell(X[0], 90, 51.5, 4, 0, 0.25), 'lật, phóng lệch'); X = boom('AR', -2, 0.5, 0); ok(ell(X[0], 90, 51.5, 4, 0, 0.25, 0.3, 2.5) && G.dist(V.ePt(X[0], X[0].t2), P(100 - 2 * (5 + 2 * Math.cos(0.3)), 50 + 0.5 * (3 + 2 * Math.sin(0.3)))) < 1e-9, 'cung lật: đúng chiều'); X = boom('PL', -2, 0.5, 0); ok(ell(X[3], 93.7, 51.5, 8.7, 0, 0.25, -0.761013, 0.761013), 'đa tuyến lật');
      ok(boom('CI', 2, 2, 0.3)[0].type === 'circle' && boom('CI', -2, 2, 0.3)[0].type === 'circle' && boom('PL', 2, -2, 0)[0].type === 'pline', 'phóng đều, lật: như cũ'); }
    /** Mọi điểm của hình vẽ nằm trên ảnh của hình gốc */
    const onImg = (q, src, tol) => { const inv = B.minv(q.m); let w = 0, n = 0; for (const x of B.expand(q.e, q.d)) for (const T of E.tess(x)) for (let i = 0; i + 1 < T.length; i += T[0].x == null ? 2 : 1) { const p = T[0].x == null ? P(T[i], T[i + 1]) : T[i]; w = Math.max(w, Math.abs(E.hitDist(src, M.apply(inv, p), q.d))); n++; if (T[0].x != null && i + 2 > T.length) break; } return n > 3 && w <= tol ? '' : `${n} điểm, lệch ${w}`; };
    for (const [sx, sy, r] of [[3, 1, 0.3], [-2, 0.5, 1], [0.2, 5, 0]]) { let q = mk('CI', sx, sy, r); let e = onImg(q, BL.CI[0], 1e-9); ok(!e, 'vẽ đường tròn: ' + e); q = mk('PL', sx, sy, r); e = onImg(q, BL.PL[0], 1e-9); ok(!e, 'vẽ đa tuyến: ' + e); ok(B.expand(q.e, q.d).every((x) => x.type !== 'pline'), 'mảnh: đoạn và cung elip'); }
    { // bề rộng, mặt cắt, vùng: cung chia nhỏ, vẫn là một đối tượng
      const q = mk('PW', 3, 1, 0.3), X = B.expand(q.e, q.d); ok(X.length === 1 && E.PW.has(X[0]) && X[0].pts.length > 20 && nr(X[0].pts[X[0].pts.length - 2].ew, 2 * Math.sqrt(3), 1e-9), 'đa tuyến có bề rộng vẫn là một, bề rộng đi đều'); const A = V.image(cl(pl(true, [[0, -3, 1], [0, 3, 1]], { type: 'region', loops: [[{ x: 0, y: -3, b: 1 }, { x: 0, y: 3, b: 1 }]] })), [4, 0, 0, 0.5, 0, 0])[0]; ok(nr(E.area(pl(true, A.loops[0].map((p) => [p.x, p.y, p.b]))), Math.PI * 9 * 2, 1e-2), 'diện tích vùng tròn → elip — ' + E.area(pl(true, A.loops[0].map((p) => [p.x, p.y, p.b])))); }
    { // khối con xoay trong khối phóng lệch
      const q = mk('NE', 3, 1, 0.3, { NE: [{ type: 'insert', ...L0, name: 'CI', p: P(1, 1), sx: 1, sy: 2, rot: 0.5 }, { type: 'insert', ...L0, name: 'ST', p: P(1, 1), sx: 1, sy: 1, rot: 0.5 }] }), X = B.expand(q.e, q.d), n = B.insMatrix({ p: P(1, 1), sx: 1, sy: 2, rot: 0.5 }, q.d.blocks.CI), f = M.mul(q.m, n); ok(X.length === 2 && [0, 1, 2, 3].every((i) => nr(V.eClosest(X[0], M.apply(f, G.polar(P(5, 3), i, 2))).d == null ? E.hitDist(X[0], M.apply(f, G.polar(P(5, 3), i, 2))) : V.eClosest(X[0], M.apply(f, G.polar(P(5, 3), i, 2))).d, 0, 1e-6)), 'khối con: elip đúng ảnh gộp'); const g = M.mul(q.m, B.insMatrix({ p: P(1, 1), sx: 1, sy: 1, rot: 0.5 }, q.d.blocks.ST)); ok(G.dist(X[1].pts[2], M.apply(g, P(10, 6))) < 1e-9, 'khối con xoay: đỉnh đúng chỗ');
      const b = E.bbox(q.e, q.d), t = E.bbox(X[0]); ok(b.maxx >= t.maxx - 1e-9 && b.miny <= t.miny + 1e-9, 'khung bao'); }
    { // chọn, bắt điểm
      const q = mk('CI', 3, 1, 0), s = E.snapPts(q.e, q.d); ok(s.qua.some((p) => G.dist(p, P(121, 53)) < 1e-9) && s.cen.some((p) => G.dist(p, P(115, 53)) < 1e-9), 'bắt điểm góc phần tư, tâm'); ok(E.hitDist(q.e, P(121, 53), q.d) < 1e-6 && E.hitDist(q.e, P(115, 55), q.d) < 1e-6, 'bấm chọn trên elip'); }
    { // REFEDIT: elip trên bản vẽ, tròn trong khối
      const cons = [{ k: 'eq', r: [['c', 'c'], ['g', 'c']] }, { k: 'dr', r: [['h', 'c']], n: 'r1', v: 4 }], ents = [{ type: 'circle', ...L0, bk: 'c', c: P(5, 3), r: 2 }, { type: 'circle', ...L0, bk: 'g', c: P(25, 3), r: 2 }, { type: 'arc', ...L0, bk: 'h', c: P(5, 30), r: 4, a1: 1, a2: 3 }, { type: 'circle', ...L0, bk: 'z', c: P(60, 0), r: 5 }, { type: 'line', ...L0, bk: 'l', p1: P(0, -10), p2: P(20, -12) }];
      const com = (d, l, fn) => { CAD.curDoc = d; const s = C.before(d); d.checkpoint(l); fn(); const r = C.after(d, s, l); d.emit('change'); return r; }, q = mk('RE', 3, 1, 0.3, { RE: ents }), { d, m } = q; d.blocks.RE.cons = cl(cons); d.blocks.RE.dyn = { cp: { vars: [{ n: 'r1', x: '', v: 4, id: 1, g: 2 }] } }; const of = (k) => d.model.find((x) => x.bk === k), K = () => d.blocks.RE;
      com(d, 'REFEDIT', () => B.beginRefedit(d, q.e)); ok(['c', 'g', 'h', 'z'].every((k) => of(k).type === 'ellipse') && d.edit.off.length === 2, 'REFEDIT: hiện elip'); com(d, 'REFCLOSE', () => B.endEdit(d, true)); ok(K().ents.every((x, i) => x.type === ents[i].type && C.varsOf(x).every((v, j) => nr(v, C.varsOf(ents[i])[j], 1e-9))) && K().cons.length === 2, 'lưu không sửa: vẫn đường tròn, cung như cũ');
      const again = () => { q.e = d.model.find((x) => x.type === 'insert'); com(d, 'REFEDIT', () => B.beginRefedit(d, q.e)); }; again(); const w0 = of('c'), a = V.eAxes(w0).a; const to = G.add(w0.c, G.mul(G.norm(w0.maj), a * 1.5)); const g1 = E.moveGrip(E.clone(w0), 1, to, d), pv = C.preview(d, w0, g1); ok(pv.length === 2 && pv.every((x) => x.type === 'ellipse' && nr(x.ratio, 1 / 3, 1e-9)), 'xem trước: cả hai elip bằng nhau');
      let r = com(d, 'GRIP_EDIT', () => E.moveGrip(of('c'), 1, to, d)); ok(!r.dropped && !r.failed && nr(V.eAxes(of('g')).a, a * 1.5, 1e-6) && nr(of('g').ratio, 1 / 3, 1e-9) && nr(of('c').ratio, 1 / 3, 1e-9), 'kéo một trục: trong khối vẫn tròn, hình bằng nhau đi theo — ' + JSON.stringify(r)); d.undo(); ok(nr(V.eAxes(of('g')).a, a, 1e-9), 'hoàn tác'); d.redo();
      r = com(d, 'GRIP_EDIT', () => E.moveGrip(of('h'), 1, G.add(of('h').c, G.mul(of('h').maj, 2)), d)); ok(!r.dropped && nr(V.eAxes(of('h')).a, 12, 1e-6), 'bán kính có kích thước: trở lại giá trị'); r = com(d, 'ROTATE', () => E.transform(of('c'), M.rotate(of('c').c, Math.PI / 2))); ok(!r.dropped && nr(of('c').ratio, 1 / 3, 1e-9) && nr(V.eAxes(of('c')).a, a * 1.5, 1e-6), 'xoay đường tròn có ràng buộc: vẫn tròn trong khối');
      com(d, 'GRIP_EDIT', () => E.moveGrip(of('z'), 1, G.add(of('z').c, G.mul(of('z').maj, 2)), d)); { const run = (name, inp) => { CAD.curDoc = d; const out = [], cad = { doc: d, print: (x) => out.push(x), prec: 4, selection: new Set(), commit: (l, fn) => { let o; com(d, l, () => { o = fn(); }); return o; } }, it = CAD.Commands.COMMANDS[name].fn(cad); let s = it.next(), i = 0; while (!s.done && i < inp.length + 5) { const v = inp[i++]; s = it.next(typeof v === 'string' && s.value.type === 'entity' && s.value.filter && of(v) ? (s.value.filter(of(v)) ? { e: of(v), id: of(v).id, pt: of(v).type === 'ellipse' ? V.ePt(of(v), of(v).t1 + 0.1) : G.mid(of(v).p1, of(v).p2) } : null) : v === undefined ? null : v); } return out; };
        let o = run('GCEQUAL', ['g', 'h']); ok(d.edit.off.length === 3, 'chọn elip đang thấy để đặt bằng nhau — ' + o); o = run('GCTANGENT', ['c', 'l']); ok(d.edit.off.length === 4 || /Không/.test(o), 'tiếp tuyến — ' + o); o = run('GCHORIZONTAL', ['l']); ok(nr(of('l').p1.y, of('l').p2.y, 1e-6), 'nằm ngang theo trục bản vẽ — ' + o); }
      const n = d.edit.off.length; let R; com(d, 'REFCLOSE', () => { R = B.endEdit(d, true); }); ok(R.ok && !R.lost && K().cons.length === n && K().ents.slice(0, 2).every((x) => x.type === 'circle') && K().ents[2].type === 'arc' && K().ents[3].type === 'ellipse', 'lưu: hình có ràng buộc vẫn tròn, hình tự do kéo méo thành elip — ' + JSON.stringify([R.lost, K().ents.map((x) => x.type)])); }
    for (const [sx, sy, r] of [[3, 1, 0.3], [-2, 0.5, 1]]) { // REFEDIT: đa tuyến có cung, mặt cắt, vùng hiện đúng hình thật, lưu lại vẫn là cung của khối
      const lp = [{ x: -4, y: 20, b: 1 }, { x: 4, y: 20, b: 0 }, { x: 0, y: 26, b: 0.3 }], ents = [Object.assign(cl(BL.PL[0]), { bk: 'p' }), Object.assign(cl(BL.PW[0]), { bk: 'w', pts: BL.PW[0].pts.map((p) => ({ ...p, x: p.x + 30 })) }), { type: 'hatch', ...L0, bk: 'h', pat: 'SOLID', loops: [cl(lp)] }, { type: 'region', ...L0, bk: 'r', loops: [lp.map((p) => ({ ...p, x: p.x + 30 }))] }];
      const q = mk('RP', sx, sy, r, { RP: ents }), { d } = q, X = B.expand(q.e, d), bx = (L) => L.reduce((b, x) => G.bboxUnion(b, E.bbox(x, d)), G.bboxEmpty()), of = (k) => d.model.find((x) => x.bk === k), eqB = (a, b, t) => ['minx', 'miny', 'maxx', 'maxy'].every((k) => nr(a[k], b[k], t)); B.beginRefedit(d, q.e);
      for (const k of ['p', 'w', 'h', 'r']) { const Y = X.filter((x) => x.bk === k), e = of(k); ok(e.type === ents.find((x) => x.bk === k).type && eqB(bx(Y), bx([e]), 1e-6), `REFEDIT ${k}: khung bao như khi chưa sửa — ${JSON.stringify([bx(Y), bx([e])])}`); }
      ok(X.filter((x) => x.bk === 'p').every((x) => E.hitDist(of('p'), x.type === 'ellipse' ? V.ePt(x, x.t1 + G.sweep(x.t1, x.t2) / 3) : G.mid(x.p1, x.p2), d) < 1e-6) && CAD.Leader.parts(of('p'), d).filter((x) => x.type === 'ellipse').length === 2, 'bấm chọn và vẽ theo cung elip'); ok(E.explode(of('p'), d).map((x) => x.type).join() === 'line,ellipse,line,ellipse', 'phá vỡ trong phiên'); ok(nr(E.area(of('p')), E.area(ents[0]) * Math.abs(sx * sy), 0.05), 'diện tích'); ok(E.snapPts(of('p'), d).end.length > 0 && E.grips(of('p'), d).every((g) => E.hitDist(of('p'), g, d) < 1e-6), 'điểm nắm nằm trên hình');
      const g0 = E.grips(of('p'), d); E.moveGrip(of('p'), 1, G.add(g0[1], P(3, 2)), d); ok(G.dist(E.grips(of('p'), d)[1], G.add(g0[1], P(3, 2))) < 1e-9 && of('p').af, 'kéo đỉnh'); E.moveGrip(of('p'), 1, g0[1], d); const nw = d.add({ ...cl(BL.PL[0]), closed: true }), nb = E.bbox(nw, d); B.endEdit(d, true); const Z = d.blocks.RP.ents;
      ok(ents.every((e, i) => { const z = Z[i], f = (o) => (o.pts ? [o.pts] : o.loops).flatMap((l) => l.flatMap((p) => [p.x, p.y, p.b || 0, p.sw || 0, p.ew || 0])); return z.type === e.type && !z.af && f(z).length === f(e).length && f(z).every((v, j) => nr(v, f(e)[j], 1e-9)); }), 'lưu: đúng các cung của khối'); const b2 = bx([V.image(cl(Z[4]), q.m)[0]].concat(V.image(cl(Z[4]), q.m))); ok(!Z[4].af && Z[4].type === 'pline' && eqB(b2, nb, 1e-2), 'đa tuyến có cung vẽ mới trong phiên: hình giữ nguyên sau khi lưu'); }
    { const d = new CAD.Doc(); CAD.curDoc = d; d.blocks.EL = { name: 'EL', base: P(0, 0), ents: [{ type: 'ellipse', ...L0, bk: 'e', c: P(0, 0), maj: P(6, 0), ratio: 0.5, t1: 0, t2: Math.PI * 2 }] }; const e = d.add({ type: 'insert', ...L0, name: 'EL', p: P(0, 0), sx: 1, sy: 2, rot: 0 }); B.beginRefedit(d, e); ok(d.model[0].type === 'circle' && nr(d.model[0].r, 6), 'elip của khối trông tròn'); B.endEdit(d, true); const x = d.blocks.EL.ents[0]; ok(x.type === 'ellipse' && nr(x.ratio, 0.5, 1e-12) && nr(G.len(x.maj), 6, 1e-9), 'lưu lại vẫn là elip'); }
    CAD.curDoc = null;
  }
  // 1.6.55: chữ giãn, nghiêng theo khối phóng lệch; chữ xoay, nghiêng trong ô khung tên; ảnh, OLE trong suốt
  {
    // 1.6.55: chữ trong tham chiếu khối phóng lệch — số đo từ AutoCAD 2027 (EXPLODE, ATTRIB)
    const d = new CAD.Doc(); CAD.curDoc = d; const E = CAD.E, B = CAD.Blocks, G = CAD.G, T = (o) => Object.assign({ type: 'text', layer: '0', color: 'BYLAYER', lt: 'BYLAYER', lw: -1, h: 2, rot: 0, ha: 0, va: 0 }, o);
    const W = (t) => E.textLayout({ type: 'text', h: 2, text: t }).w;
    d.blocks.KT = { name: 'KT', base: { x: 0, y: 0 }, ents: [T({ text: 'AAAA', p: { x: 0, y: 0 } }), T({ text: 'BBBB', p: { x: 10, y: 0 }, rot: 0.5 }), T({ text: 'CCCC', p: { x: 20, y: 0 }, rot: 0.5, wf: 0.8, ob: G.deg(0.2) }), T({ text: 'DDDD', p: { x: 30, y: 0 }, rot: 0.5, ha: 1, va: 3 }), T({ text: 'MM\nNN', p: { x: 0, y: 9 }, rot: 0.5, va: 3 })] };
    const I = (sx, sy, rot = 0, o) => Object.assign({ type: 'insert', name: 'KT', p: { x: 0, y: 0 }, sx, sy, rot, layer: '0', color: 'BYLAYER', lt: 'BYLAYER', lw: -1, id: d.nextId++ }, o);
    const x = E.explode(I(3, 1, G.rad(17)), d), near = (a, b, e = 1e-5) => Math.abs(a - b) < e;
    ok('chữ phóng lệch: chữ nằm ngang chỉ giãn', near(x[0].h, 2) && near(x[0].wf, 3) && !x[0].ob && near(x[0].rot, 0.296706));
    ok('chữ phóng lệch: chữ xoay, cao/rộng/nghiêng như AutoCAD', near(x[1].h, 2.242116) && near(x[1].wf, 2.38707) && near(x[1].ob, G.deg(5.440375 - 2 * Math.PI), 1e-3) && near(x[1].rot, 0.476833) && near(x[1].p.x, 28.689143) && near(x[1].p.y, 8.771151));
    ok('chữ phóng lệch: có sẵn hệ số rộng, góc nghiêng', near(x[2].wf, 1.909656) && near(x[2].ob, G.deg(5.715237 - 2 * Math.PI), 1e-3) && near(x[2].h, 2.242116));
    ok('chữ phóng lệch: giữ căn lề và điểm căn', x[3].ha === 1 && x[3].va === 3 && near(x[3].p.x, 86.067428) && near(x[3].p.y, 26.313453));
    ok('chữ nhiều dòng phóng lệch: phá vỡ thành từng dòng', x.length === 6 && x[4].text === 'MM' && x[5].text === 'NN' && near(x[5].wf, 2.38707));
    // khung chữ = đúng ảnh của khung chữ trong khối
    let bad = 0; for (const [a, b, r] of [[3, 1, 0.3], [0.5, 2, 1.2], [-2, 0.6, 0], [1, -2, 2]]) {
      const e = I(a, b, r), m = B.insMatrix(e, d.blocks.KT), y = B.expand(e, d); d.blocks.KT.ents.forEach((s, i) => {
        const c0 = E.textCorners(s).map((q) => CAD.M.apply(m, q)), c1 = E.textCorners(y[i]); if (a * b > 0) { if (c0.some((q, k) => G.dist(q, c1[k]) > 1e-9 * 100)) bad++; }
        const ar = (c) => Math.abs(G.cross(G.sub(c[1], c[0]), G.sub(c[3], c[0]))); if (Math.abs(ar(c0) - ar(c1)) > 1e-7 * ar(c0)) bad++;
        if (a * b > 0) { const P = CAD.MText.parts(y[i], d); if (s.rot && !P) bad++; if (P && i === 4) { const L = E.textLayout(s).lines; P.texts.forEach((t, k) => { const w = CAD.M.apply(m, G.add(s.p, G.rot({ x: L[k].x, y: L[k].y }, { x: 0, y: 0 }, s.rot))); if (G.dist(w, t.p) > 1e-9 * 100) bad++; }); } }
      });
      const w = B.expand(e, d)[1], c = E.textCorners(w); if (E.hitDist(w, G.mid(c[0], c[2]), d) !== 0 || !(E.hitDist(w, { x: 1e4, y: 0 }, d) > 1000)) bad++;
    }
    ok('chữ phóng lệch: khung chữ, từng dòng trùng ảnh của khối', bad === 0, bad);
    // đi và về giữa khối và bản vẽ (REFEDIT)
    let rt = 0; const MT = T({ text: 'AB\nCD', p: { x: 1, y: 2 }, rot: 0.7, va: 3, style: 'S1', mt: { s: '\\W0.9;AB\\PCD', w: 30, h: 2 }, wf: 0.9 });
    for (const s of [...d.blocks.KT.ents, MT]) for (const [a, b, r] of [[3, 1, 0.3], [0.5, 2, 1.2], [-2, 0.6, 0.1]]) { const m = B.insMatrix(I(a, b, r), d.blocks.KT), w = CAD.Curves.affineRT(E.clone(s), m), q = CAD.Curves.affineRT(E.clone(w), B.minv(m), true); if (!w.sk && s.rot) rt++; if (q.sk || Math.abs(q.h - s.h) > 1e-9 || q.wf !== s.wf || q.ob !== s.ob || G.dist(q.p, s.p) > 1e-9 || (s.mt && Math.abs(q.mt.w - 30) > 1e-9) || Math.abs(Math.sin((q.rot - s.rot) * (a * b > 0 ? 0.5 : 1))) > 1e-9) rt++; }
    ok('chữ phóng lệch: REFEDIT đi và về giữ nguyên chữ', rt === 0, rt);
    { const m = B.insMatrix(I(3, 1, 0), d.blocks.KT), n = CAD.Curves.affineRT(T({ text: 'moi', p: { x: 5, y: 5 }, rot: 0.5 }), B.minv(m), true), w = E.transform(E.clone(n), m), c = E.textCorners(w), c0 = E.textCorners(T({ text: 'moi', p: { x: 5, y: 5 }, rot: 0.5 }));
      ok('chữ mới viết khi REFEDIT phóng lệch: lưu vào khối rồi hiện lại đúng hình', !n.sk && n.ob && c.every((q, i) => G.dist(q, c0[i]) < 1e-6 || i > 1) && Math.abs(CAD.MText.parts(w, d) ? CAD.MText.parts(w, d).texts[0].ob : 0) < 1e-6); }
    // thuộc tính: ATTRIB như AutoCAD, đọc lại không sinh cỡ chữ riêng
    d.blocks.KA = { name: 'KA', base: { x: 0, y: 0 }, ents: [['TA', 0, 0, 1, 0, 0, 0], ['TB', 10, 0.5, 1, 0, 0, 0], ['TC', 20, 0.5, 0.8, 0.2, 1, 3]].map(([tag, X, rot, wf, ob, ha, va]) => ({ type: 'attdef', tag, prompt: tag, def: tag, p: { x: X, y: 0 }, h: 2, rot, wf, ob: G.deg(ob), ha, va, layer: '0', color: 'BYLAYER', lt: 'BYLAYER', lw: -1 })) };
    const ia = Object.assign(I(3, 1, 0), { name: 'KA', atts: { TA: 'TA', TB: 'TB', TC: 'TC' } }), A = B.attribs(ia, d).map((q) => q.t);
    ok('thuộc tính trong tham chiếu phóng lệch như ATTRIB của AutoCAD', near(A[0].wf, 3) && near(A[1].h, 2.242116) && near(A[1].wf, 2.38707) && near(A[2].wf, 1.909656) && near(A[2].ob, G.deg(5.715237 - 2 * Math.PI), 1e-3) && near(A[2].p.x, 60) && !A.some((t) => t.sk));
    d.model.push(ia, I(3, 1, 0.2)); for (const v of ['R12', 'R2018']) { const d2 = new CAD.Doc(); CAD.DXF.load(d2, CAD.DXF.save(d, { version: v })); const e2 = d2.model.find((e) => e.name === 'KA');
    ok(!!e2 && !e2.attFit && !e2.attPos, v + ': thuộc tính phóng lệch ghi, đọc lại không đổi — ' + JSON.stringify(e2 && [e2.attFit, e2.attPos])); }
    { const q = new CAD.Doc(); CAD.curDoc = q; q.blocks.KT = d.blocks.KT; for (const y of B.expand(I(3, 1, 0.2), d)) q.model.push(Object.assign(E.clone(y), { id: q.nextId++ })); const L = E.textCorners(q.model[1]); for (const v of ['R12', 'R2018']) { const z = new CAD.Doc(); CAD.DXF.load(z, CAD.DXF.save(q, { version: v })); const t = z.model.find((e) => e.text === 'BBBB'); ok(!!t && Math.abs(t.wf - 2.38707) < 1e-4 && Math.abs(Math.tan(t.ob * Math.PI / 180) + 1.12199) < 1e-3, v + ': chữ chép ra ngoài khối giữ độ giãn, nghiêng'); } }
  }
  { // 1.6.55: chữ xoay, chữ nghiêng trong ô khung tên tự co
    const X = CAD.Layout.TBT, V = CAD.Commands.vars, f0 = V.tbFit, E = CAD.E, B = CAD.Blocks, long = 'CONG TRINH NHA XUONG SO HAI KHU CONG NGHIEP PHIA NAM';
    const mk = (A, w = 100, h = 60) => { const d = new CAD.Doc(); CAD.curDoc = d; const L = (a, b, c, e) => ({ type: 'line', layer: '0', p1: { x: a, y: b }, p2: { x: c, y: e } }); B.define(d, 'KX', { x: 0, y: 0 }, [L(0, 0, w, 0), L(w, 0, w, h), L(w, h, 0, h), L(0, h, 0, 0), L(-300, -300, 400, -300), L(400, -300, 400, 400), L(400, 400, -300, 400), L(-300, 400, -300, -300), Object.assign({ type: 'attdef', tag: 'A', def: 'X', h: 5, rot: 0, ha: 0, va: 0, layer: '0' }, A)]); const e = d.add({ type: 'insert', name: 'KX', p: { x: 0, y: 0 }, sx: 1, sy: 1, rot: 0, atts: { A: 'X' } }); return [d, e]; };
    // góc thật của chữ, kể cả phần đầu chữ nghiêng thò ra
    const quad = (t, d) => { const L = E.textLayout(t), k = Math.tan((t.ob || 0) * Math.PI / 180), x0 = Math.min(...L.lines.map((l) => l.x)), x1 = Math.max(...L.lines.map((l) => l.x + l.w)), y = L.lines[0].y; return [[x0, y], [x1, y], [x1 + k * t.h, y + t.h], [x0 + k * t.h, y + t.h]].map(([a, b]) => CAD.G.add(t.p, CAD.G.rot({ x: a, y: b }, { x: 0, y: 0 }, t.rot || 0))); };
    const inside = (o, w = 100, h = 60) => quad(o.t).every((q) => q.x > -1e-6 && q.x < w + 1e-6 && q.y > -1e-6 && q.y < h + 1e-6);
    for (const [n, A, w, h] of [['dọc 90°', { p: { x: 50, y: 4 }, rot: Math.PI / 2 }], ['dọc 270°, căn giữa', { p: { x: 50, y: 30 }, rot: 1.5 * Math.PI, ha: 1, va: 2 }], ['ngược 180°, căn phải', { p: { x: 5, y: 30 }, rot: Math.PI, ha: 2 }], ['xoay 30°', { p: { x: 8, y: 8 }, rot: Math.PI / 6 }], ['xoay -20°, căn giữa', { p: { x: 50, y: 30 }, rot: -Math.PI / 9, ha: 1, va: 2 }], ['nghiêng 30°', { p: { x: 4, y: 20 }, ob: 30 }], ['nghiêng -30°, căn phải', { p: { x: 95, y: 20 }, ob: -30, ha: 2 }], ['nghiêng 40°, căn giữa', { p: { x: 50, y: 20 }, ob: 40, ha: 1 }], ['dọc, nghiêng 15°', { p: { x: 50, y: 4 }, rot: Math.PI / 2, ob: 15 }]]) {
      const [d, e] = mk(A); V.tbFit = 's'; X.set(d, e, [[X.items(d, e)[0], long]]); const o = X.items(d, e)[0]; ok(!!e.attFit && inside(o) && o.text === long, 'tự co chữ ' + n + ' — ' + JSON.stringify(e.attFit)); const len = E.textLayout(o.t).w; ok(len > 0.4 * (/dọc/.test(n) ? 60 : 80), 'chữ ' + n + ' vẫn dùng gần hết ô — ' + len.toFixed(1));
      X.set(d, e, [[o, 'AB']]); ok(!e.attFit, 'chữ ' + n + ' ngắn lại: về cỡ cũ');
    }
    { const [d, e] = mk({ p: { x: 40, y: 4 }, rot: Math.PI / 2 }); V.tbFit = 'w'; X.set(d, e, [[X.items(d, e)[0], long]]); const o = X.items(d, e)[0]; ok(o.text.includes('\n') && o.box.minx > -1e-6 && o.box.maxx < 100 && o.box.miny > -1e-6 && o.box.maxy < 60 + 1e-6, 'chữ dọc: xuống dòng, nằm trong ô'); }
    { const [d, e] = mk({ p: { x: 4, y: 40 }, ob: 20 }); V.tbFit = 'w'; X.set(d, e, [[X.items(d, e)[0], long]]); const o = X.items(d, e)[0]; ok(o.text.includes('\n') && E.textLayout(o.t).w + o.t.h * Math.tan(Math.PI / 9) < 96, 'chữ nghiêng: xuống dòng chừa phần đầu chữ thò ra'); }
    { const [d, e] = mk({ p: { x: 8, y: 8 }, rot: Math.PI / 6 }); V.tbFit = 'w'; X.set(d, e, [[X.items(d, e)[0], long]]); ok(!X.items(d, e)[0].text.includes('\n') && inside(X.items(d, e)[0]), 'chữ xoay góc bất kỳ: chỉ co, không xuống dòng'); }
    { const [d, e] = mk({ p: { x: 4, y: 20 }, rot: Math.PI / 2 }); d.blocks.KX.ents.push({ type: 'text', text: 'NHAN', p: { x: 1, y: 45 }, h: 4, rot: 0, layer: '0' }); V.tbFit = 's'; d.blockVer++; X.set(d, e, [[X.items(d, e).find((q) => q.tag), long]]); const o = X.items(d, e).find((q) => q.tag); ok(o.box.maxy < 45, 'chữ dọc không đè lên chữ khác trong ô'); }
    V.tbFit = f0; CAD.curDoc = null;
  }
  { // góc nghiêng âm: ghi 275…360 như AutoCAD, đọc về số âm; độ trong suốt của ảnh, OLE
    const d = new CAD.Doc(); CAD.curDoc = d; const E = CAD.E, L = { layer: '0', color: 'BYLAYER', lt: 'BYLAYER', lw: -1 }; d.add({ type: 'text', ...L, p: { x: 0, y: 0 }, h: 2, rot: 0, ha: 0, va: 0, text: 'NG', ob: -20 });
    for (const v of ['R12', 'R2018']) { const s = CAD.DXF.save(d, { version: v }), q = new CAD.Doc(); CAD.DXF.load(q, s); ok(/\n\s*51\r?\n\s*340/.test(s) && q.model[0].ob === -20, v + ': góc nghiêng âm ghi thành 340°, đọc lại -20°'); }
    if (CAD.DWGRS && CAD.DWGRS.available) { const q = new CAD.Doc(); CAD.DXF.load(q, CAD.DWG.write(d, { version: 'AC1032' })); ok(Math.abs(q.model[0].ob + 20) < 1e-6, 'DWG: góc nghiêng âm'); }
    const hx = (c, x, y, s) => ({ type: 'hatch', layer: '0', color: c, pat: 'SOLID', loops: [[[x, y], [x + s, y], [x + s, y + s], [x, y + s]].map(([a, b]) => ({ x: a, y: b, b: 0 }))] });
    d.blocks['*U1'] = { name: '*U1', base: { x: 0, y: 0 }, ents: [hx('#ffffff', 0, 0, 30), hx('#2050d0', 5, 5, 10)] }; d.blocks.VO = { name: 'VO', base: { x: 0, y: 0 }, ents: [{ type: 'insert', ...L, name: '*U1', p: { x: 0, y: 0 }, sx: 1, sy: 1, rot: 0, tr: 40, ole: { hex: '', n: 2 } }] }; d.blockVer = (d.blockVer || 0) + 1;
    const o = d.add({ type: 'insert', ...L, name: '*U1', p: { x: 50, y: 0 }, sx: 1, sy: 1, rot: 0, tr: 50, ole: { hex: '', n: 2 } }), im = d.add({ type: 'image', ...L, p: { x: 100, y: 0 }, u: { x: 1, y: 0 }, v: { x: 0, y: 1 }, px: { x: 10, y: 10 }, path: 'khong-co.png', fl: 7, br: 50, cn: 50, fd: 0, tr: 60 });
    const V = Object.create(CAD.View.prototype); V.doc = d; const g = (q) => (V.toSVG(null, null, q).match(/<g opacity="[\d.]+">/g) || []).join(); ok(g() === '<g opacity="0.5">,<g opacity="0.4">', 'in: OLE trong suốt pha một lần cho cả nhóm, ảnh theo đối tượng — ' + g()); ok(g({ noTr: true }) === '', 'in: tắt độ trong suốt');
    d._noTr = true; ok(d.trOf(o) === 0 && d.paintOf(o).length === 7, 'vẽ cả nhóm đục trước khi pha'); d._noTr = false; ok(d.trOf(o) === 50 && d.trOf(im) === 60, 'độ trong suốt của OLE, ảnh');
    ok(CAD.Blocks.expand({ type: 'insert', ...L, name: 'VO', p: { x: 0, y: 0 }, sx: 1, sy: 1, rot: 0 }, d).every((x) => x.tr === 40), 'OLE trong khối: nội dung theo độ trong suốt của OLE'); delete o.tr; d.layers[0].tr = 30; ok(d.trOf(o) === 30 && /opacity="0.7"/.test(g()), 'OLE, ảnh theo độ trong suốt của layer'); delete d.layers[0].tr;
    { const q = new CAD.Doc(); CAD.DXF.load(q, CAD.DXF.save(d, { version: 'R2018' })); ok(q.model.find((e) => e.type === 'image').tr === 60, 'DXF: giữ độ trong suốt của ảnh'); } CAD.curDoc = null;
  }
  // 1.6.54: lấp đảo nằm cùng khối với biên ngoài vẫn giữ liên kết; đổi nhiều mặt cắt cùng lúc
  {
    console.log('— Mặt cắt: lấp đảo của khối, đổi nhiều mặt cắt');
    const P = (x, y) => ({ x, y }), G = CAD.G, E = CAD.E, H = CAD.Hatch, hats = (d) => d.entities.filter((e) => e.type === 'hatch'), L0 = { layer: '0', color: 'BYLAYER', lt: 'BYLAYER', lw: -1 }, Ln = (a, b, c, d) => ({ type: 'line', ...L0, p1: P(a, b), p2: P(c, d) }), rect = (x, y, w, h) => ({ type: 'pline', ...L0, closed: true, pts: [P(x, y), P(x + w, y), P(x + w, y + h), P(x, y + h)] });

    const mk = (extra = []) => { CAD.Commands.vars.hpIsl = 0; CAD.Commands.vars.hatchAssoc = true; const d = new CAD.Doc(); CAD.curDoc = d; d.blocks.K = { name: 'K', base: P(0, 0), ents: [rect(0, 0, 100, 60), { type: 'circle', ...L0, c: P(30, 30), r: 10 }, rect(60, 20, 20, 20), rect(65, 25, 5, 5), ...extra] }; const i = d.add({ type: 'insert', name: 'K', p: P(0, 0), sx: 1, sy: 1, rot: 0 }); run(d, 'H', [P(5, 5), null]); return { d, i, h: hats(d)[0] }; };
    const C = Math.PI * 100, moved = (d, i, h, want, m) => { run(d, 'M', [P(0, 0), P(200, 30)], [i.id]); ok(h.assoc, m + ': dời khối vẫn liên kết'); near(E.area(h), want, m + ': dời khối', 1e-4); run(d, 'RO', [P(0, 0), 30], [i.id]); ok(h.assoc, m + ': xoay khối vẫn liên kết'); near(E.area(h), want, m + ': xoay khối', 1e-4); };
    let { d, i, h } = mk(); near(E.area(h), 6000 - C - 400 + 25, 'mặt cắt ban đầu', 1e-4); const out0 = run(d, 'HE', ['ADd', P(30, 30), null], [h.id]).join(); ok(h.assoc && !/không còn liên kết/.test(out0), 'ADd vào đảo tròn: vẫn liên kết'); near(E.area(h), 6000 - 400 + 25, 'đảo tròn đã tô', 1e-4); moved(d, i, h, 5625, 'lấp đảo tròn');
    { const z = new CAD.Doc(); CAD.DXF.load(z, CAD.DXF.save(d)); const k = hats(z)[0]; ok(k.assoc, 'DXF: giữ liên kết'); CAD.curDoc = z; run(z, 'M', [P(0, 0), P(7, 0)], [z.entities.find((e) => e.type === 'insert').id]); ok(k.assoc, 'DXF: dời tiếp'); near(E.area(k), 5625, 'DXF: vùng', 1e-3); CAD.curDoc = d; }
    d.checkpoint('x'); d.blocks.K.ents[1].r = 5; d.blockVer = (d.blockVer || 0) + 1; H.updateAssoc(d); near(E.area(h), 5625, 'đổi bán kính đảo đã lấp trong khối', 1e-4); d.blocks.K.ents.splice(1, 1); d.blockVer++; H.updateAssoc(d); ok(h.assoc, 'xoá đảo đã lấp khỏi khối'); near(E.area(h), 5625, 'xoá đảo đã lấp: vùng', 1e-4);
    ({ d, i, h } = mk()); run(d, 'HE', ['Remove', P(40, 30)], [h.id]); run(d, 'HE', ['Remove', P(60, 30)], [h.id]); ok(h.assoc && h.loops.length === 2, 'Remove hai đảo cùng khối: liên kết'); near(E.area(h), 6000 - 25, 'Remove: vùng', 1e-4); moved(d, i, h, 5975, 'bỏ hai đảo');
    for (const v of [1, 2]) { ({ d, i, h } = mk()); run(d, 'HE', ['ADd', P(30, 30), null], [h.id]); H.setIsl(h, v); const a = E.area(h); moved(d, i, h, a, 'kiểu đảo ' + v); H.setIsl(h, 0); near(E.area(h), 5625, `kiểu đảo ${v} rồi về Normal: đảo đã lấp không hiện lại`, 1e-4); moved(d, i, h, 5625, 'về Normal ' + v); }
    { // biên ngoài là nét rời ghép với khối, đảo nằm trong khối
      const q = new CAD.Doc(); CAD.curDoc = q; q.blocks.E = { name: 'E', base: P(0, 0), ents: [Ln(0, 0, 0, 60), { type: 'circle', ...L0, c: P(30, 30), r: 10 }] }; const L3 = [Ln(0, 0, 100, 0), Ln(100, 0, 100, 60), Ln(100, 60, 0, 60)].map((e) => q.add(e)), n = q.add({ type: 'insert', name: 'E', p: P(0, 0), sx: 1, sy: 1, rot: 0 }); run(q, 'H', [P(90, 5), null]); const k = hats(q)[0]; near(E.area(k), 6000 - C, 'biên ghép', 1e-4); run(q, 'HE', ['Remove', P(40, 30)], [k.id]); ok(k.assoc, 'biên ghép: bỏ đảo của khối vẫn liên kết'); run(q, 'M', [P(0, 0), P(20, 30)], [...L3.map((e) => e.id), n.id]); ok(k.assoc, 'biên ghép: dời cả'); near(E.area(k), 6000, 'biên ghép: vùng', 1e-4); }
    { // chỉ có liên kết gốc của AutoCAD (không có dữ liệu riêng của CADIQQ)
      ({ d, i, h } = mk()); run(d, 'HE', ['Remove', P(40, 30)], [h.id]); const na = (x) => (x.match(/AcDbHatch[\s\S]*?\n *71\r?\n *(\d)/) || [])[1]; ok(na(CAD.DXF.save(d)) === '0', 'đảo của khối đã lấp: với AutoCAD là mặt cắt không liên kết'); h.assoc.seeds = h.assoc.seeds.filter((p) => !p.rm); h.assoc.outer.length = h.assoc.seeds.length; const s = CAD.DXF.save(d).replace(/1001\r?\nCADIQQ\r?\n(1000\r?\n.*\r?\n)+/g, ''), z = new CAD.Doc(); CAD.curDoc = z; CAD.DXF.load(z, s); const k = hats(z)[0]; ok(k.assoc && k.assoc.seeds.filter((p) => p.rm).length === 1, 'liên kết gốc: nhớ đảo đã lấp'); moved(z, z.entities.find((e) => e.type === 'insert'), k, 5625, 'liên kết gốc'); }
    ({ d, i, h } = mk()); run(d, 'HE', ['Remove', P(40, 30)], [h.id]); d.undo(); near(E.area(hats(d)[0]), 6000 - C - 375, 'hoàn tác lấp đảo', 1e-4); d.redo(); ok(hats(d)[0].assoc, 'làm lại');
    { // nhiều mặt cắt
      Object.assign(CAD.Commands.vars, { hatchPat: 'ANSI31', hatchScale: 1, hatchAng: 0, hpIsl: 0 }); const q = new CAD.Doc(); CAD.curDoc = q; const R = [rect(0, 0, 10, 10), rect(3, 3, 4, 4), rect(100, 50, 10, 10), rect(103, 53, 4, 4), rect(200, 0, 10, 10)].map((e) => q.add(e)); run(q, 'H', ['Select', [R[0].id, R[1].id], null]); run(q, 'H', ['Select', [R[2].id, R[3].id], null]); run(q, 'H', ['Select', [R[4].id], null]); const L = hats(q), ids = L.map((e) => e.id), all = (f) => hats(q).every(f), n0 = q.undoStack.length;
      const o = run(q, 'HE', ['Pattern', 'ANSI37', 'Scale', 2, 'ANgle', 30, 'Origin', 'bottom Left', 'Islands', 'Ignore', null], ids).join(' '); ok(all((e) => e.pat === 'ANSI37' && e.scale === 2 && Math.abs(e.ang - Math.PI / 6) < 1e-12 && e.isl === 2 && e.assoc) && /Đã đổi 3 mặt cắt/.test(o) && /diện tích = 300/.test(o), 'HATCHEDIT: đổi ba mặt cắt — ' + o); ok(L.map((e) => [e.org.x, e.org.y].join()).join(' ') === '0,0 100,50 200,0', 'gốc mẫu theo góc khung biên của từng mặt cắt'); near(L.reduce((s, e) => s + E.area(e), 0), 300, 'Ignore: tô cả đảo'); ok(q.undoStack.length === n0 + 5, 'mỗi lần đổi là một bước hoàn tác');
      run(q, 'M', [P(0, 0), P(5, 0)], [R[0].id, R[1].id, R[2].id, R[3].id]); ok(all((e) => e.assoc && e.isl === 2), 'vẫn liên kết sau khi đổi'); run(q, 'HATCHSETORIGIN', [P(1, 2)], ids); ok(all((e) => e.org.x === 1 && e.org.y === 2), 'HATCHSETORIGIN');
      H.setMany(L, { org: { x: 9 }, isl: 0, assoc: false }, q); ok(all((e) => e.org.x === 9 && e.org.y === 2 && !e.isl && !e.assoc), 'setMany: chỉ đổi gốc X, kiểu đảo, bỏ liên kết'); near(L.reduce((s, e) => s + E.area(e), 0), 268, 'Normal: chừa đảo');
      const s = L[2]; H.setMany([s], { pat: 'ANSI31', scale: 3, ang: 0.5, org: P(7, 8) }, q); run(q, 'MATCHPROP', [{ e: s, pt: P(200, 0) }, [L[0].id]]); ok(L[0].pat === 'ANSI31' && L[0].scale === 3 && L[0].ang === 0.5 && L[0].org.x === 9, 'MATCHPROP: mẫu, tỉ lệ, góc; giữ gốc mẫu'); run(q, 'HE', ['Match', { e: s, pt: P(200, 0) }, null], [L[0].id, L[1].id]); ok(L[1].pat === 'ANSI31' && L[0].org.x === 7 && L[1].org.y === 8, 'HATCHEDIT Match: cả gốc mẫu');
      const g = H.setMany([s], { grad: { name: 'LINEAR', c1: '#ff0000', c2: '#0000ff' } }, q); H.matchTo(s, [L[0]], q); ok(L[0].grad && L[0].grad !== s.grad && L[0].pat === 'SOLID', 'lấy gradient'); H.setMany([L[0]], { pat: 'ANSI31' }, q); ok(!L[0].grad && L[0].pat === 'ANSI31' && s.grad, 'gradient về mẫu'); }
  }
  // 1.6.57: đúng thứ tự vẽ (DRAWORDER) khi vẽ, in, ghi tệp; HATCH nằm dưới đường bao; màu riêng của khung nhìn trên GPU
  {
    const P = (x, y) => ({ x, y }), L = { layer: '0', color: 'BYLAYER', lt: 'BYLAYER', lw: -1 }, sq = (x, y, w) => [P(x, y), P(x + w, y), P(x + w, y + w), P(x, y + w)].map((p) => ({ ...p, b: 0 }));
    const ln = (y, o) => ({ type: 'line', ...L, p1: P(0, y), p2: P(20, y), ...o }), hx = (x, y, w, o) => ({ type: 'hatch', ...L, pat: 'SOLID', scale: 1, ang: 0, loops: [sq(x, y, w)], ...o });
    const mk = () => { const d = new CAD.Doc(); CAD.curDoc = d; return d; }, types = (d) => d.model.map((e) => e.type + (e.type === 'hatch' ? e.color : '')).join();
    { const d = mk(); d.add(ln(5, { color: 1 })); d.add(hx(2, 2, 10, { color: 3 })); d.add(ln(6, { color: 5 })); d.add(hx(4, 4, 3, { color: 2 }));
      const V = Object.create(CAD.View.prototype); V.doc = d; const s = V.toSVG(null, null, {}), at = (c) => s.indexOf('"' + c.toLowerCase() + '"') < 0 ? s.toLowerCase().indexOf(c.toLowerCase()) : s.indexOf('"' + c.toLowerCase() + '"'), I = [1, 3, 5, 2].map((c) => at(CAD.ACI[c]));
      ok(I.every((v, i) => v > 0 && (!i || v > I[i - 1])), 'in: nét, mặt cắt đúng thứ tự vẽ ' + I);
      const o0 = types(d), q = mk(); CAD.DXF.load(q, CAD.DXF.save(d)); ok(types(q) === o0, 'DXF: giữ thứ tự vẽ ' + types(q)); if (CAD.DWGRS && CAD.DWGRS.available) { const w = mk(); CAD.DXF.load(w, CAD.DWG.write(d, { version: 'AC1032' })); ok(types(w) === o0, 'DWG: giữ thứ tự vẽ ' + types(w)); }
      CAD.curDoc = d; const ids = d.model.map((e) => e.id); run(d, 'DR', ['Above', [ids[1]]], [ids[0]]); ok(d.model.map((e) => e.id).join() === [ids[1], ids[0], ids[2], ids[3]].join(), 'DRAWORDER Above'); run(d, 'DR', ['Under', [ids[1]]], [ids[3]]); ok(d.model[0].id === ids[3] && d.model[1].id === ids[1], 'DRAWORDER Under');
      d.undo(); d.undo(); ok(d.model.map((e) => e.id).join() === ids.join(), 'DRAWORDER: hoàn tác'); run(d, 'HATCHTOBACK', []); ok(types(d) === 'hatch3,hatch2,line,line', 'HATCHTOBACK giữ thứ tự giữa các mặt cắt ' + types(d)); }
    { const d = mk(); d.add(ln(-5)); d.add({ type: 'pline', ...L, closed: true, pts: sq(0, 0, 10) }); d.add(ln(-6)); Object.assign(CAD.Commands.vars, { hatchPat: 'SOLID', hatchScale: 1, hatchAng: 0, hpIsl: 0, hatchAssoc: true }); run(d, 'HATCH', [P(5, 5), null]);
      ok(d.model.map((e) => e.type).join() === 'line,hatch,pline,line' && d.get(d.model[1].id) === d.model[1], 'HATCH: nằm ngay dưới đường bao'); d.undo(); ok(d.model.length === 3, 'hoàn tác'); d.redo(); ok(d.model[1].type === 'hatch', 'làm lại: đúng chỗ'); }
    { // bậc thứ tự trong khối, đường dẫn; màu riêng của khung nhìn
      const d = mk(); d.ensureLayer('A1'); d.blocks.V = { name: 'V', base: P(0, 0), ents: [ln(1), hx(0, 0, 5, { color: 3 }), ln(2), hx(100, 0, 5), hx(1, 1, 2, { color: 1 }), ln(3)] }; d.blockVer++;
      const a = d.add({ type: 'insert', ...L, name: 'V', p: P(0, 0), sx: 1, sy: 1, rot: 0 }), b = d.add({ type: 'insert', ...L, name: 'V', p: P(0, 0), sx: 1, sy: 2, rot: 0 }), z = []; const g = new CAD.GL.GLLayer(); g.fill = {}; const bk = g.baker(d, 0.1, 0, 0, (e, n) => { z.push(n); return z.length * 10; }, 0); ok(bk.one(a) && bk.one(b) && z.join() === '3,3', 'khối: số bậc thứ tự theo vùng tô chồng lên hình trước nó ' + z);
      for (const e of [a, b]) { const R = bk.rec.get(e).map((x) => x[4]); ok(Math.max(...R) - Math.min(...R) === 2, 'khối: vùng tô, nét nằm đúng bậc ' + R); }
      const x = d.add(ln(9, { layer: 'A1' })), y = d.add(ln(9, { layer: 'A1', color: 1, lt: 'CONTINUOUS' })), h = d.add(hx(0, 0, 3, { layer: 'A1' })); for (const e of [x, y, h]) bk.one(e); const S = (e) => bk.rec.get(e)[0][0], C = { doc: d, view: {}, ov: { A1: { color: '#ff00ff', lt: 'DASHED', lw: 0.7, tr: 50 } } }; d._vpOv = C.ov;
      try { for (const e of [x, y, h]) S(e).rgba = [1, 0, 0, 1]; const k = g.look(S(x), C), m = g.look(S(y), C), n = g.look(S(h), C), al = (q) => Math.abs(q.c[3] - 0.5) < 0.01; ok(k.c[0] === 1 && k.c[1] === 0 && k.c[2] === 1 && al(k) && k.lt === 'DASHED' && k.lw === 0.7, 'khung nhìn có màu riêng: nét theo layer'); ok(m.c[2] === 0 && al(m) && m.lt === 'CONTINUOUS' && m.lw === 0.7, 'khung nhìn có màu riêng: màu, dạng nét đặt riêng giữ nguyên'); ok(n.c[2] === 1 && al(n), 'khung nhìn có màu riêng: vùng tô'); } finally { d._vpOv = null; }
      ok(g.look(S(x), { ...C, ov: null }).lt === 'CONTINUOUS', 'khung nhìn không có màu riêng: như mô hình');
      const pen = g.baker(d, 0.1, 0, 0, () => 0, 0, { color: '#123456', mark: true }); ok(pen.one(h) && pen.one(a) && [...pen.styles.values()].every((s) => s.color.startsWith('#123456')) && [...pen.styles.values()].some((s) => s.color === '#1234562e'), 'tô sáng: một màu, vùng tô thành viền và lớp mờ'); }
  }
  // 1.6.58: DIMBREAK cho kích thước, liên kết khe (BREAKDATA); bảng chữ GPU hai kênh, dựng bộ đệm lần đầu ở nền
  {
    console.log('— DIMBREAK cho kích thước, liên kết khe trong tệp, dựng bộ đệm GPU ở nền');
    const { G, E } = CAD, ML = CAD.MLeader, DB = CAD.DimBreak, P = (x, y) => ({ x, y }), nr = (a, b, t = 1e-4) => Math.abs(a - b) < t, V6 = ['R2018', 'AC1015', 'AC1018', 'AC1024', 'AC1027', 'AC1032'];
    const run = (d, name, inp) => { const out = [], cad = { doc: d, print: (m) => out.push(m), prec: 4, selection: new Set(), noDialog: true, commit: (l, fn) => { const lb = CAD.Leader.before(d); d.checkpoint(l); const o = fn(); CAD.Leader.after(d, lb); d.emit('change'); return o; } }; const g = CAD.Commands.COMMANDS[name].fn(cad); let r = g.next(), i = 0; while (!r.done && i < inp.length + 30) { const v = i < inp.length ? inp[i] : null; i++; r = g.next(v); } return out; };
    const save = (d, v) => (/^AC/.test(v) ? CAD.DWG.write(d, { version: v }) : CAD.DXF.save(d, { version: v })), back = (d, v) => { const q = new CAD.Doc(); CAD.DXF.load(q, save(d, v)); CAD.curDoc = d; return q; };
    const f = (e) => JSON.stringify((e.brk || (e.L && e.L[0].ln[0].br) || []), (k, y) => (typeof y === 'number' ? +y.toFixed(5) : y));
    const scene = (o) => { const d = new CAD.Doc(); CAD.curDoc = d; Object.assign(d.dimStyle, o); const L = (a, b) => d.add({ type: 'line', layer: '0', p1: a, p2: b }).id, D = (q) => d.add(Object.assign({ type: 'dim', layer: '0', color: 'BYLAYER', txt: '' }, q)).id;
      const h = D({ dt: 'linear', p1: P(0, 0), p2: P(100, 0), p3: P(50, 30), rot: 0 }), l1 = L(P(30, 10), P(30, 50)), l2 = L(P(-10, 15), P(10, 15)), l3 = L(P(1, 25), P(1, 35));
      const an = D({ dt: 'angular', c: P(400, 0), r: 60, a1: 0, a2: Math.PI / 2, q1: P(430, 0), q2: P(400, 30) }), l4 = L(P(400, 0), P(480, 30)), l5 = L(P(390, 45), P(410, 45));
      const ra = D({ dt: 'radius', c: P(600, 0), r: 40, tp: P(670, 70) }), l6 = L(P(640, 60), P(660, 40)), m = D({ dt: 'aligned', p1: P(0, 100), p2: P(100, 100), p3: P(50, 130) });
      const ml = ML.create(d, { pts: [P(0, 200), P(100, 200)], s: 'R' }); ml.layer = '0'; ml.color = 'BYLAYER'; d.add(ml); const l7 = L(P(40, 190), P(40, 210)); const go = (id, ...a) => run(d, 'DIMBREAK', [{ e: d.get(id) }, ...a]); return { d, h, l1, l2, l3, an, l4, l5, ra, l6, m, ml: ml.id, l7, go }; };
    const mockGL58 = () => {
    let cur = null; const calls = { data: 0, sub: 0 };
    const o = {
      ARRAY_BUFFER: 1, STATIC_DRAW: 2, DYNAMIC_DRAW: 3, calls,
      createBuffer: () => ({ f: new Float32Array(0) }), deleteBuffer(b) { b.deleted = true; }, bindBuffer(t, b) { cur = b; },
      bufferData(t, d) { calls.data++; cur.f = typeof d === 'number' ? new Float32Array(d / 4) : new Float32Array(d); },
      bufferSubData(t, off, d) { calls.sub++; if (off % 4 || off / 4 + d.length > cur.f.length) throw new Error('bufferSubData ngoài bộ đệm'); cur.f.set(d, off / 4); },
      createShader: () => ({}), createProgram: () => ({}), getShaderParameter: () => true, getProgramParameter: () => true,
      getAttribLocation: () => 0, getUniformLocation: () => ({}), getExtension: () => null,
    };
    return new Proxy(o, { get: (t, k) => (k in t ? t[k] : () => {}) });
  };
    const S = scene(), { d, go } = S, brk = (id) => d.get(id).brk || [], is = (b, k, x0, y0, x1, y1) => b && b.k === k && nr(b.p.x, x0) && nr(b.p.y, y0) && nr(b.q.x, x1) && nr(b.q.y, y1); for (const id of [S.h, S.an, S.ra, S.ml]) go(id, 'Auto');
    const ln = (id) => E.dimGeom(d.get(id), d.dimStyle).lines, has = (id, a, b) => ln(id).some((l) => [[l[0], l[1]], [l[1], l[0]]].some(([p, q]) => G.dist(p, a) < 1e-3 && G.dist(q, b) < 1e-3));
    ok(brk(S.h).length === 2 && is(brk(S.h)[0], 0, 0, 13.125, 0, 16.875) && is(brk(S.h)[1], 3, 28.125, 30, 31.875, 30), 'ngắt đường gióng, đường kích thước; bỏ chỗ cắt trong mũi tên'); ok(has(S.h, P(0, 0.625), P(0, 13.125)) && has(S.h, P(0, 16.875), P(0, 31.25)) && has(S.h, P(0, 30), P(28.125, 30)), 'hình vẽ được cắt đúng khe');
    ok(brk(S.an).length === 2 && is(brk(S.an)[0], 1, 400, 43.125, 400, 46.875) && nr(G.dist(P(400, 0), brk(S.an)[1].p), 60) && nr((G.ang(P(400, 0), brk(S.an)[1].q) - G.ang(P(400, 0), brk(S.an)[1].p)) * 60, 3.75), 'kích thước góc: khe trên cung đo theo chiều dài cung'); ok(E.dimGeom(d.get(S.an), d.dimStyle).arcs.length === E.dimGeom(Object.assign({}, d.get(S.an), { brk: null }), d.dimStyle).arcs.length + 1, 'cung vẽ thành hai mảnh'); ok(brk(S.ra).length === 1 && nr(G.dist(brk(S.ra)[0].p, brk(S.ra)[0].q), 3.75), 'đường bán kính');
    { const c = Object.assign({}, d.get(S.h), { type: 'dim' }), st = Object.assign({}, d.dimStyle, { dimclre: 3 }), g = E.dimGeom(c, st); ok(g.cl.xl.length === 3 && g.cl.xl.every((i) => nr(g.lines[i][0].x, g.lines[i][1].x)), 'màu đường gióng giữ đúng nét sau khi cắt'); }
    go(S.m, 'Manual', P(20, 131), P(30, 128)); go(S.m, 'Manual', P(0, 110), P(1, 115)); ok(brk(S.m).length === 2 && is(brk(S.m)[0], 3, 20, 130, 30, 130) && is(brk(S.m)[1], 0, 0, 110, 0, 115) && brk(S.m).every((b) => b.m), 'khe đặt tay');
    for (const v of V6) { const q = back(d, v); ok([S.h, S.an, S.ra, S.m, S.ml].every((id) => f(d.get(id)) === f(q.model[d.model.indexOf(d.get(id))])), `khe và liên kết giữ nguyên qua ${v}`); const lq = q.model[d.model.indexOf(d.get(S.l1))]; CAD.curDoc = q; run(q, 'MOVE', [[lq.id], P(0, 0), P(5, 0)]); ok(is(q.model[d.model.indexOf(d.get(S.h))].brk[1], 3, 33.125, 30, 36.875, 30), `mở lại từ ${v}: khe vẫn đi theo`); CAD.curDoc = d; }
    { const x = save(d, 'R2018').split(/\r?\n/), n = (s) => x.filter((l) => l.trim() === s).length; ok(n('BREAKDATA') === 6 && n('ACAD_BREAKDATA') === 5 && n('AcDbBreakPointRef') === 8, 'DXF: mỗi đối tượng bị ngắt có BREAKDATA, khe theo đối tượng và khe đặt tay'); }
    run(d, 'MOVE', [[S.l1], P(0, 0), P(5, 0)]); ok(is(brk(S.h)[1], 3, 33.125, 30, 36.875, 30), 'dời vật cản: khe đi theo'); d.undo(); ok(is(brk(S.h)[1], 3, 28.125, 30, 31.875, 30), 'hoàn tác'); run(d, 'MOVE', [[S.h], P(0, 0), P(0, 5)]); ok(is(brk(S.h)[1], 3, 28.125, 35, 31.875, 35) && is(brk(S.h)[0], 0, 0, 13.125, 0, 16.875), 'dời kích thước: khe tính lại theo vật cản'); d.undo();
    run(d, 'MOVE', [[S.m], P(0, 0), P(7, 1)]); ok(is(brk(S.m)[0], 3, 27, 131, 37, 131), 'khe đặt tay đi cùng kích thước'); d.undo(); run(d, 'COPY', [[S.h], P(0, 0), P(0, 1000), null]); { const c = d.model[d.model.length - 1]; ok(c.type === 'dim' && !c.brk, 'chép riêng kích thước: bản chép liền nét'); } d.undo();
    run(d, 'ERASE', [[S.l1]]); ok(brk(S.h).length === 1, 'xoá vật cản: đường liền lại'); d.undo(); { const e = E.clone(d.get(S.an)); E.transform(e, CAD.M.mirror ? CAD.M.mirror(P(0, 0), P(1, 0)) : [1, 0, 0, -1, 0, 0]); const g = E.dimGeom(e, d.dimStyle), g0 = E.dimGeom(d.get(S.an), d.dimStyle); ok(g.arcs.length === g0.arcs.length && g.lines.length === g0.lines.length && nr(g.arcs.reduce((s, a) => s + G.sweep(a.a1, a.a2), 0), g0.arcs.reduce((s, a) => s + G.sweep(a.a1, a.a2), 0)), 'lật kích thước góc: khe lật theo'); }
    go(S.h, 'Remove'); ok(!brk(S.h).length && has(S.h, P(0, 0.625), P(0, 31.25)), 'bỏ chỗ ngắt'); go(S.h, { e: d.get(S.l1) }, null); ok(brk(S.h).length === 1 && is(brk(S.h)[0], 3, 28.125, 30, 31.875, 30), 'ngắt ở đối tượng được chọn');
    { const T = scene({ dimbreak: 8 }); T.go(T.h, 'Auto'); const b = T.d.get(T.h).brk; ok(nr(b[1].p.x, 26) && nr(b[1].q.x, 34), 'cỡ khe theo kiểu kích thước'); for (const v of V6) { const q = back(T.d, v); ok(q.dimStyle.dimbreak === 8 && f(q.model[0]) === f(T.d.model[0]), `cỡ khe giữ qua ${v}`); } }
    { // tệp của AutoCAD bỏ mã DIMSTYLE bằng mặc định gốc (hệ inch)
      const T = new CAD.Doc(); CAD.curDoc = T; let x = save(T, 'R2018').replace(/\r\n/g, '\n'); const i = x.indexOf('AcDbDimStyleTableRecord'), j = x.indexOf('ENDTAB', i); let r = x.slice(i, j); for (const c of [40, 41, 42, 44, 140, 147]) r = r.replace(new RegExp('\\n *' + c + '\\n[^\\n]*'), ''); x = x.slice(0, i) + r + x.slice(j);
      for (const [k, v] of [['DIMEXO', 0.0625], ['DIMEXE', 0.18], ['DIMGAP', 0.09]]) x = x.replace(new RegExp('(\\$' + k + '\\n *40\\n)[^\\n]*'), '$1' + v); x = x.replace(/(\$MEASUREMENT\n *70\n)[^\n]*/, '$1     0'); const q = new CAD.Doc(); CAD.DXF.load(q, x); const D = q.dimStyle; ok(D.dimexo === 0.0625 && D.dimexe === 0.18 && D.dimgap === 0.09 && D.dimbreak === 0.125, 'DIMSTYLE thiếu mã: mặc định của AutoCAD, khe 0.125'); CAD.curDoc = d;
    }
    pendingAsync.push(async () => { ctx.setTimeout = setTimeout; ctx.clearTimeout = clearTimeout; // dựng bộ đệm lần đầu ở nền
      const g = new CAD.GL.GLLayer(mockGL58()), D = new CAD.Doc(); CAD.curDoc = D; for (let i = 0; i < 6000; i++) D.add({ type: 'text', layer: '0', p: P(i % 100, Math.floor(i / 100)), h: 1, text: 'T' + i, rot: 0 }); g.bg = true; const sb = g.stepBuild; g.stepBuild = function (j, ms) { return sb.call(this, j, 0); }; let steps = 0, done = false; g.onStep = () => { steps++; }; const p = new Promise((r) => { g.onBuilt = () => { done = true; r(); }; });
      ok(g.sync(D, D.model, 2) === false && !g.built && g.progress() != null, 'bản vẽ lớn: lần dựng đầu không chặn, báo tiến độ'); const e = D.model[0]; D.touch(e); e.text = 'DOI'; D.emit('change'); await p; g.stepBuild = sb; ok(done && steps > 0 && g.progress() == null, 'dựng xong ở nền thì báo vẽ lại'); ok(g.sync(D, D.model, 2) === true && !!g.built, 'bộ đệm dùng được, kể cả khi bản vẽ đổi giữa chừng');
      const h = new CAD.GL.GLLayer(mockGL58()); h.sync(D, D.model, 2); ok(h.stats.texts === g.stats.texts && h.stats.verts === g.stats.verts, 'dựng ở nền và dựng ngay cho cùng kết quả'); g.bg = true; g.sync(D, D.model, 2); const q = new CAD.Doc(); g.first(q, q.model, 2, CAD.Spatial.indexOf(q, q.model), 0); ok(!g._job, 'bản vẽ nhỏ dựng xong ngay'); CAD.curDoc = d;
    });
  }

  // 1.6.59: chữ trong khối lật soi gương theo khối, MIRROR giữ chữ đọc được đúng chỗ, chữ kích thước trong khối phóng lệch (số liệu đo từ AutoCAD 2027)
  {
    console.log('— Chữ trong khối lật, chữ kích thước trong khối phóng lệch');
    const E = CAD.E, G = CAD.G, M = CAD.M, B = CAD.Blocks, D0 = CAD.curDoc, D2 = Math.PI / 180, pt = (x, y) => ({ x, y }), nr = (a, b, e) => Math.abs(a - b) <= e, at = (p, x, y, e) => Math.hypot(p.x - x, p.y - y) < (e || 1e-6), rot = (e, a) => Math.abs(Math.sin(((e.rot || 0) - a * D2) / 2)) < 1e-6;
    const T = (x, y, text, o) => Object.assign({ type: 'text', p: pt(x, y), h: 3, rot: 0, text, ha: 0, va: 0, layer: '0', color: 'BYLAYER' }, o), mt = (x, y, o) => T(x, y, 'MNO\nPQ', Object.assign({ va: 3, mt: { s: 'MNO\\PPQ', w: 30, h: 3 } }, o));
    const d = new CAD.Doc(); CAD.curDoc = d;
    // MIRROR (số đo từ AutoCAD 2027, MIRRTEXT = 0): chữ xuôi vẫn xuôi, khung chữ đứng yên
    const mx = M.mirror(pt(0, -60), pt(0, 300)), my = M.mirror(pt(0, -60), pt(300, -60));
    { const a = E.transform(mt(300, 14), mx), b = E.transform(mt(10, 14), my), c = E.transform(mt(0, 0, { rot: Math.PI / 2 }), my), e = E.transform(mt(0, 0, { rot: 200 * D2 }), my); ok(a.ha === 2 && a.va === 3 && at(a.p, -300, 14) && rot(a, 0), 'MIRROR qua trục đứng: chữ nhiều dòng đổi mép canh trái → phải'); ok(b.ha === 0 && b.va === 1 && at(b.p, 10, -134) && rot(b, 0), 'MIRROR qua trục ngang: đổi mép trên → dưới'); ok(rot(c, 90) && c.ha === 2 && c.va === 3, 'Chữ dọc 90° lật qua trục ngang vẫn đọc từ dưới lên'); ok(rot(e, 160) && e.ha === 0 && e.va === 1, 'Chữ đang ngược thì vẫn ngược'); }
    { const w = E.textLayout(T(0, 0, 'ABC')).lines[0].w, a = E.transform(T(0, 0, 'ABC'), mx), b = E.transform(T(0, 0, 'ABC'), M.mirror(pt(0, 0), pt(9, 0))), c = E.transform(T(45, 2, 'GH', { ha: 1, va: 2 }), mx); ok(a.ha === 0 && at(a.p, -w, 0) && rot(a, 0) && !a.sk, 'Chữ một dòng giữ căn lề, điểm đặt dời theo khung chữ'); ok(b.va === 0 && at(b.p, 0, -3), 'Lật qua đường chân chữ: chân chữ hạ xuống một cao chữ'); ok(at(c.p, -45, 2, 1e-6) && c.ha === 1 && c.va === 2, 'Chữ căn giữa đứng yên'); }
    { let bad = 0; for (let a = 0; a < 360; a += 17) for (let r = 5; r < 360; r += 31) for (const o of [T(7, 3, 'Abg', { rot: r * D2, ha: r % 3, va: r % 4 }), mt(4, 9, { rot: r * D2, ha: r % 3 }), T(2, 2, 'X', { rot: r * D2, sk: [-1, 0] })]) for (const f of [E.transform, E.place]) { const m = M.mirror(pt(1, 2), pt(1 + Math.cos(a * D2), 2 + Math.sin(a * D2))), z = f(f(E.clone(o), m), m); if (!at(z.p, o.p.x, o.p.y) || !rot(z, r) || E.backward(z) !== E.backward(o) || z.ha !== o.ha || z.va !== o.va) bad++; } ok(!bad, 'Lật hai lần trở về như cũ, mọi góc — sai ' + bad); }
    { const t = E.place(T(10, 5, 'ABC', { rot: 30 * D2 }), mx), c0 = E.textCorners(T(10, 5, 'ABC', { rot: 30 * D2 })), c1 = E.textCorners(t); ok(E.backward(t) && c0.every((p, i) => at(c1[i], -p.x, p.y)), 'E.place: khung chữ soi gương đúng từng góc'); }
    { const g = (n) => E.setGen(T(0, 0, 'A', { rot: 0.3 }), n); ok(E.backward(g(2)) && Math.abs(g(2).rot - 0.3) < 1e-12 && E.backward(g(4)) && Math.abs(g(4).rot - 0.3 - Math.PI) < 1e-12 && !E.backward(g(6)) && Math.abs(g(6).rot - 0.3 - Math.PI) < 1e-12, 'Mã 71: 2 soi gương, 4 lộn ngược, 6 quay 180°'); }

    // khối: chữ, kích thước, thuộc tính
    const dim = (dt, o) => Object.assign({ type: 'dim', dt, layer: '0', color: 'BYLAYER' }, o);
    d.blocks.K = { name: 'K', base: pt(0, 0), ents: [T(0, 0, 'ABC'), mt(0, 14), dim('linear', { p1: pt(0, 20), p2: pt(40, 20), p3: pt(0, 30), rot: 0 }), dim('radius', { c: pt(50, 25), r: 6, tp: pt(64, 35) })] }; d.blockVer = 1;
    const ins = (n, x, y, sx, sy, r, o) => Object.assign({ type: 'insert', name: n, p: pt(x, y), sx, sy, rot: r || 0, layer: '0', color: 'BYLAYER' }, o), tx = (L) => L.filter((e) => e.type === 'text');
    { const L = B.expand(ins('K', 300, 0, -1, 1), d); ok(tx(L).length >= 4 && tx(L).every((e) => E.backward(e)), 'Khối lật: mọi chữ, cả chữ kích thước, soi gương theo khối'); ok(tx(B.expand(ins('K', 300, 0, -1, -1), d)).every((e) => !E.backward(e)), 'Lật cả hai trục là xoay 180°: chữ không soi gương'); }
    { const L = B.expand(ins('K', 0, 0, 2, 1), d), n = tx(L).find((e) => /40/.test(e.text)), n0 = tx(E.explode(d.blocks.K.ents[2], d))[0]; ok(!L.some((e) => e.type === 'dim'), 'Khối phóng lệch: kích thước vẽ bằng ảnh của hình đã dựng'); ok(n && n.sk && Math.abs(n.sk[0] - 2) < 1e-9 && Math.abs(n.h - n0.h) < 1e-9 && at(n.p, 2 * n0.p.x, n0.p.y), 'Chữ kích thước giãn đúng 2 lần theo X, cao chữ giữ nguyên'); const u = tx(B.expand(ins('K', 0, 0, 1.5, 0.8, 0.5), d)).find((e) => /40/.test(e.text)), m = B.insMatrix(ins('K', 0, 0, 1.5, 0.8, 0.5), d.blocks.K), q0 = E.textCorners(n0), q1 = E.textCorners(u); ok(q0.every((p, i) => { const z = M.apply(m, p); return at(q1[i], z.x, z.y, 1e-6); }), 'Khung chữ kích thước trùng ảnh của khung trong khối'); }
    { const L = E.explode(ins('K', 300, 0, -1, 1), d), Y = E.explode(ins('K', 400, 100, 1, -1), d); ok(tx(L).every((e) => !E.backward(e)) && tx(L)[1].ha === 2 && at(tx(L)[1].p, 300, 14) && tx(Y)[1].va === 1 && at(tx(Y)[1].p, 400, 86) && at(tx(Y)[0].p, 400, 97), 'EXPLODE khối lật: chữ trở lại đọc được, đúng chỗ như AutoCAD'); const R = (sx, sy) => E.explode(ins('K', 0, 0, sx, sy), d).find((e) => e.dt === 'radius').r; ok(nr(R(2, 1), 10.37, 0.01) && nr(R(1, 2), 8.514, 0.002) && nr(R(1.5, 0.8), 7.837, 0.002), 'EXPLODE khối phóng lệch: bán kính đo lại như AutoCAD'); }

    // thuộc tính: MIRROR giữ đọc được (số đo từ AutoCAD 2027)
    const ad = (tag, x, y, o) => Object.assign({ type: 'attdef', tag, prompt: 'p', def: 'v', p: pt(x, y), h: 3, rot: 0, ha: 0, va: 0, layer: '0', color: 'BYLAYER' }, o);
    d.blocks.A = { name: 'A', base: pt(0, 0), ents: [T(0, 2, 'chu'), ad('TAG', 70, 0), ad('TAG2', 70, 10, { rot: 30 * D2, ha: 1, va: 2 }), ad('ML', 10, 20, { va: 3, ml: true })] }; const av = { TAG: 'XYZ', TAG2: 'UVW', ML: 'AAA\nBB' }; d.blockVer++;
    const A = (e, q) => B.attribs(e, q || d).map((z) => z.t);
    { const L = A(E.transform(ins('A', 0, 0, 1, 1, 0, { atts: av }), my)); ok(at(L[0].p, 70, -123) && rot(L[0], 0) && at(L[1].p, 70, -130) && rot(L[1], 330) && L.every((t) => !E.backward(t)), 'MIRROR tham chiếu: thuộc tính vẫn đọc được, chỗ như ATTRIB của AutoCAD'); const N = A(ins('A', 200, 0, -1, 1, 0, { atts: av })), Q = A(E.transform(ins('A', 200, 0, -1, 1, 0, { atts: av }), my)); ok(N.every((t) => E.backward(t)) && Q.every((t) => E.backward(t)) && at(Q[0].p, 130, -123), 'Chèn với tỉ lệ âm: thuộc tính soi gương; MIRROR lần nữa vẫn soi gương'); const Z = E.transform(E.transform(ins('A', 0, 0, 1, 1, 0.2, { atts: av }), mx), mx); ok(!Z.attPos, 'MIRROR hai lần: thuộc tính trở về chỗ của định nghĩa'); }
    { const e = E.transform(ins('A', 0, 0, 1, 1, 0, { atts: av }), my), i = B.attribs(e, d).findIndex((z) => z.a.tag === 'TAG'); d.add(e, true); const G0 = E.grips(e, d), t = A(e)[i], j = G0.findIndex((p) => at(p, t.p.x, t.p.y)); if (j >= 0) E.moveGrip(e, j, pt(80, -100), d); const u = A(e)[i]; ok(j >= 0 && at(u.p, 80, -100) && !E.backward(u) && rot(u, 0), 'Kéo grip thuộc tính giữ hướng riêng'); d.remove([e.id]); }

    // ghi, đọc lại
    d.add(T(0, 0, 'BW', { sk: [-1, 0] }), true); d.add(T(20, 0, 'BWR', { sk: [-1, 0], rot: 0.5, ha: 1, va: 2, ob: 15, wf: 0.8 }), true); d.add(mt(40, 0, { sk: [-1, 0], rot: 0.3 }), true);
    for (const e of [ins('A', 100, 0, 1, 1), ins('A', 200, 0, -1, 1, 0.3), ins('A', 300, 0, -2, 1), E.transform(ins('A', 400, 0, 1, 1, 0.2), mx), E.transform(ins('A', 500, 0, 2, 1), my)]) { e.atts = Object.assign({}, av); d.add(e, true); }
    const all = (q) => { CAD.curDoc = q; const L = q.model.flatMap((e) => (e.type === 'text' ? [e] : e.type === 'insert' ? A(e, q) : [])); CAD.curDoc = d; return L; }, S0 = all(d), one = (e) => !/\n/.test(e.text);
    const same = (a, b) => at(a.p, b.p.x, b.p.y, 1e-3) && Math.abs(Math.sin(((a.rot || 0) - (b.rot || 0)) / 2)) < 1e-5 && E.backward(a) === E.backward(b) && nr(a.wf || 1, b.wf || 1, 1e-4) && nr(a.ob || 0, b.ob || 0, 1e-3) && nr(a.h, b.h, 1e-4);
    const chk = (buf, n, r12) => { const q = new CAD.Doc(); CAD.DXF.load(q, buf); CAD.curDoc = d; const X = all(q), P = r12 ? S0.filter(one) : S0, Y = r12 ? X.filter((x) => P.some((p) => p.text === x.text)) : X; const bad = P.filter((p, i) => !Y[i] || !same(p, Y[i])); ok(P.length === Y.length && !bad.length, n + ' giữ chữ soi gương, hướng riêng của thuộc tính — sai ' + bad.length); };
    chk(CAD.DXF.save(d), 'DXF 2018'); chk(CAD.DXF.save(d, { version: 'R12' }), 'DXF R12', true);
    { const s = String(CAD.DXF.save(d)); ok(/\n\s*71\r?\n\s*2\r?\n/.test(s) && /\n\s*230\r?\n\s*-1/.test(s), 'DXF: TEXT soi gương ghi mã 71 = 2, MTEXT ghi pháp tuyến ngược'); }
    if (CAD.DWGRS && CAD.DWGRS.available) for (const v of ['AC1015', 'AC1018', 'AC1021', 'AC1024', 'AC1027', 'AC1032']) chk(CAD.DWG.write(d, { version: v }), 'DWG ' + v);

    // REFEDIT tham chiếu lật: chữ của khối không đổi sau khi lưu
    { const q = new CAD.Doc(); CAD.curDoc = q; q.blocks.K = { name: 'K', base: pt(0, 0), ents: [T(3, 4, 'ABC', { rot: 0.4 }), mt(0, 14)] }; q.blockVer = 1; const e = ins('K', 50, 0, -1, 1, 0.3); q.add(e, true); const k0 = JSON.stringify(q.blocks.K.ents.map((x) => [x.p.x.toFixed(6), x.p.y.toFixed(6), G.normAng(x.rot).toFixed(6), x.ha, x.va, E.backward(x)])); const r = B.beginRefedit(q, e); ok(tx(q.entities).length === 2 && tx(q.entities).every((x) => E.backward(x)), 'REFEDIT khối lật: chữ hiện soi gương như lúc chưa sửa'); B.endEdit(q, true); const k1 = JSON.stringify(q.blocks.K.ents.map((x) => [x.p.x.toFixed(6), x.p.y.toFixed(6), G.normAng(x.rot).toFixed(6), x.ha, x.va, E.backward(x)])); ok(k0 === k1, 'REFEDIT rồi lưu: chữ của khối như cũ'); }
    // khối động có tham số lật: chữ vẫn đọc được
    { const q = new CAD.Doc(); CAD.curDoc = q; q.blocks.F = { name: 'F', base: pt(0, 0), ents: [T(5, 5, 'ABC')], dyn: { flip: { p1: pt(0, 0), p2: pt(0, 10) } } }; q.blockVer = 1; const e = ins('F', 0, 0, 1, 1, 0, { dyn: { flip: true } }), g = ins('F', 0, 0, -1, 1, 0, { dyn: { flip: true } }); ok(!E.backward(tx(B.expand(e, q))[0]) && E.backward(tx(B.expand(g, q))[0]), 'Tham số lật của khối động giữ chữ đọc được; tham chiếu lật thì soi gương'); }
    CAD.curDoc = D0;
  }

  // 1.6.60: thiết lập trang (PAGESETUP)
  {
    console.log('— Thiết lập trang: PAGESETUP, thiết lập có tên, vùng in, tỉ lệ');
    const PS = CAD.PageSetup, LY = CAD.Layout, nr = (a, b, t = 1e-6) => Math.abs(a - b) <= t;
    const mk = () => { const d = new CAD.Doc(); run(d, 'RECTANG', [{ x: 0, y: 0 }, { x: 200, y: 120 }]); LY.newLayout(d, 'P1', { paper: 'A3' }); LY.newLayout(d, 'P2', { paper: 'A4', titleBlock: false }); d.setSpace('P2'); d.add({ type: 'line', p1: { x: 10, y: 10 }, p2: { x: 150, y: 90 }, layer: '0' }, true); d.setSpace('MODEL'); return d; };
    const named = (d, n, dev, k, f) => { const S = PS.of(d, d.layouts[0]); S.n = n; PS.setDevice(S, dev); PS.setPaper(S, k, 500, 300); if (f) f(S); PS.save(d, S); return S; };
    // tờ giấy khi in theo layout: số đo từ AutoCAD 2027 (lề 5, 17, 5, 17; tỉ lệ 1:2; gốc in 10, 3)
    const p5 = (rot, ox, oy, W, H) => LY.sheetFromPlot([688, 5, 17, 5, 17, ox, oy, 1, 5, 0, 0, 0, 0, 1, 2, 0, 0, 0, 0, 0, 0, 0, 0], W, H, rot, null);
    { const a = p5(0, 10, 3, 420, 297), b = p5(1, 3, 10, 420, 297); ok(a.sx === -30 && a.sy === -40 && a.pk === 2, 'in theo layout: gốc toạ độ ở góc vùng in được'); ok(b.sx === -54 && b.sy === -16, 'giấy xoay 90°: gốc in, lề đổi trục như AutoCAD'); ok(LY.sheetFromPlot([688, 0, 0, 0, 0, 0, 0, 1, 5, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0], 420, 297, 0, null) === null, 'không lề, 1:1: giấy ở gốc toạ độ'); }
    { const S = { rot: 1, m: [1, 2, 3, 4] }; ok(PS.margins(S).join() === '4,1,2,3', 'lề theo hướng bản vẽ, xoay 90°: cạnh dưới là cạnh trái tờ giấy'); const r = LY.sheetFromPlot([688, 1, 2, 3, 4, 0, 0, 1, 5, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0], 420, 297, 1, null); ok(r.sx === -4 && r.sy === -1, 'tờ giấy dùng cùng cách xoay lề'); }
    // khổ giấy, hướng, máy in
    { const d = mk(), S = PS.of(d, d.layouts[0]); ok(S.t === 5 && S.dev === PS.NONE && S.w === 420 && S.std === 16, 'layout chưa đặt: suy ra từ khổ giấy');
      PS.setPaper(S, 'A2'); ok(S.w === 594 && S.h === 420 && S.rot === 0 && /ISO_full_bleed_A2_\(594\.00_x_420\.00_MM\)/.test(S.med), 'A2 ngang'); PS.setDevice(S, 'May in 1'); ok(S.w === 420 && S.h === 594 && S.rot === 1 && S.med === 'A2' && PS.orient(S) === 'L', 'máy in Windows: khổ khai đứng rồi xoay');
      PS.setOrient(S, 'P', true); ok(S.rot === 2 && PS.dims(S).w === 420, 'đứng, in lộn ngược'); PS.setPaper(S, 'CUSTOM', 500, 300); ok(PS.dims(S).w === 300 && PS.dims(S).h === 500 && PS.paperKey(S.w, S.h) === '', 'khổ riêng giữ hướng'); PS.setPaper(S, 'Letter'); ok(nr(S.w, 215.9) && PS.paperKey(S.w, S.h) === 'Letter', 'khổ Letter');
      PS.setScale(S, 1, 50); ok(S.std === 25 && S.fl & PS.F.std && nr(PS.ratio(S), 0.02), 'tỉ lệ chuẩn 1:50'); PS.setScale(S, 1, 75); ok(S.std === 0 && !(S.fl & PS.F.std) && !PS.isFit(S), 'tỉ lệ tự đặt 1:75'); S.u = 0; ok(nr(PS.ratio(S), 25.4 / 75), 'đơn vị inch'); S.rot = 1; PS.setOffset(S, 10, 3); ok(S.ox === 3 && S.oy === 10 && PS.offset(S).x === 10, 'gốc in lưu theo khổ chưa xoay'); }
    // vừa khổ giấy, vùng in
    { const d = mk(), S = PS.of(d, d.layouts[1]); S.t = 4; S.win = [110, 60, 10, 10]; S.std = 0; S.fl |= PS.F.std | PS.F.center; S.m = [5, 5, 5, 5]; PS.put(d, d.layouts[1], S); const L = d.layouts[1]; ok(nr(1 / L.pk, 2.87) && nr(L.sx, 10 - 5 / 2.87) && nr((L.sy + L.sy + L.h * L.pk) / 2, 35), `cửa sổ in vừa khổ, canh giữa: tờ giấy quanh cửa sổ ${[L.sx, L.sy, L.pk]}`);
      const c = PS.toCfg(d, L, PS.of(d, L)); ok(c.area === 'window' && c.win.minx === 10 && c.scale === 'fit' && c.center && c.paper === 'layout' && c.pw === 297, 'sang hộp thoại in'); const R = PS.fromCfg(d, L, c); ok(R.t === 4 && PS.isFit(R) && nr(R.den, L.pk), 'từ hộp thoại in về thiết lập trang');
      S.t = 5; PS.put(d, L, S); ok(!PS.isFit(L.plot) && L.plot.den === 1, 'in theo layout: không có vừa khổ giấy'); }
    // thiết lập có tên: tạo, dùng, sửa, đổi tên, xoá, hoàn tác
    { const d = mk(); named(d, 'IN A2', PS.PDF, 'A2'); const M = PS.of(d, null); M.n = 'MO'; M.t = 1; PS.save(d, M); ok(PS.named(d, false).length === 1 && PS.named(d, true).length === 1 && !PS.find(d, 'MO', false), 'thiết lập của layout và của mô hình tách riêng');
      const L = d.layouts[0], tb = L.ents.find((e) => e.type === 'tblock'); d.checkpoint('x'); ok(PS.assign(d, L, 'in a2') && L.w === 594 && L.paper === 'A2' && tb.w === 594 && L.plot.n === 'IN A2' && !L.sx, 'dùng cho layout: khổ giấy, khung tên theo'); d.emit('change');
      d.undo(); ok(d.layouts[0].w === 420 && !d.layouts[0].plot, 'hoàn tác'); d.redo(); ok(d.layouts[0].w === 594, 'làm lại'); const L2 = d.layouts[0]; named(d, 'IN A2', PS.PDF, 'A1'); ok(L2.w === 841 && PS.named(d).length === 1, 'sửa thiết lập có tên: layout đang dùng đổi theo');
      ok(PS.rename(d, 'IN A2', 'IN A1') && L2.plot.n === 'IN A1' && !PS.rename(d, 'KHONG', 'X'), 'đổi tên'); LY.setPaper(L2, 'A4', 'P'); ok(L2.plot.n === '' && PS.dims(L2.plot).w === 210 && L2.plot.t === 5, 'đổi khổ ở hộp thoại khung tên: thiết lập trang theo'); PS.assign(d, L2, 'IN A1'); PS.remove(d, 'IN A1'); ok(L2.plot.n === '' && L2.w === 841 && PS.named(d).length === 0, 'xoá: layout giữ thiết lập, bỏ tên');
      PS.assign(d, null, 'MO'); ok(d.msPlot.plot.n === 'MO' && d.msPlot.plot.fl & PS.F.model, 'thiết lập của mô hình'); ok(PS.okName('IN A3-1') && !PS.okName('a/b') && !PS.okName(''), 'tên hợp lệ'); }
    // ghi, đọc DXF / DWG
    { const d = mk(); named(d, 'IN A2', PS.PDF, 'A2'); named(d, 'Win A3', 'May in 1', 'A3', (S) => { S.t = 4; S.win = [10, 10, 110, 60]; S.std = 0; S.fl |= PS.F.std | PS.F.center; S.ctb = 'monochrome.ctb'; S.tr = 1; S.m = [5, 17, 6, 18]; }); named(d, 'Rieng', PS.NONE, 'CUSTOM', (S) => { PS.setOrient(S, 'P', false); PS.setScale(S, 1, 2); PS.setOffset(S, 10, 3); S.m = [1, 2, 3, 4]; S.tr = 0; });
      const M = PS.of(d, null); M.n = 'MO'; M.t = 1; PS.setPaper(M, 'Letter'); PS.save(d, M); PS.assign(d, null, 'MO'); PS.assign(d, d.layouts[0], 'IN A2'); PS.assign(d, d.layouts[1], 'Win A3');
      const srt = (k, v) => (typeof v === 'number' ? +v.toFixed(6) : v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort((a, b) => (a[0] < b[0] ? -1 : 1))) : v), key = (z) => JSON.stringify([z.layouts.map((L) => [L.name, L.plot, L.ctb, L.pf, L.w, L.h, L.paper, L.orient, L.sx, L.sy, L.pk]), z.msPlot, z.pageSetups], srt), k0 = key(d), ld = (b) => { const z = new CAD.Doc(); CAD.DXF.load(z, b); return z; };
      const txt = CAD.DXF.save(d); ok(key(ld(txt)) === k0, 'DXF giữ thiết lập trang của layout, mô hình và thiết lập có tên'); ok(/ACAD_PLOTSETTINGS/.test(txt) && (txt.match(/\nPLOTSETTINGS\r?\n/g) || []).length === 5, 'DXF có từ điển ACAD_PLOTSETTINGS, 4 đối tượng, 1 lớp'); { const z = new CAD.Doc(); z.load(JSON.parse(d.state())); ok(key(z) === k0, 'tự lưu'); }
      ok(PS.readNamed(new TextEncoder().encode(txt)).length === 4, 'nhập từ tệp DXF'); if (CAD.DWGRS && CAD.DWGRS.available) for (const v of ['AC1015', 'AC1018', 'AC1024', 'AC1027', 'AC1032']) { const u = CAD.DWG.write(d, { version: v }); ok(key(ld(u)) === k0, 'DWG ' + v + ' giữ thiết lập trang'); if (v === 'AC1032') ok(PS.readNamed(u).map((S) => S.n).sort().join() === 'IN A2,MO,Rieng,Win A3', 'nhập từ tệp DWG'); } }
    { const d = mk(), t = CAD.DXF.save(d), z = new CAD.Doc(); CAD.DXF.load(z, t); ok(!/PLOTSETTINGS/.test(t) && !z.layouts[0].plot && !z.pageSetups && !z.msPlot, 'bản vẽ không đặt gì: tệp như trước, không sinh thiết lập'); }
  }
  // 1.6.61: dựng bộ đệm GPU lần đầu — khối nặng chia lát, đưa lên GPU theo lát
  {
    console.log('— Dựng bộ đệm GPU: khối nặng chia lát, kết quả như dựng một lần');
    const P = (x, y) => ({ x, y }), B = CAD.Blocks, SL = CAD.Slice, L0 = { layer: '0', color: 'BYLAYER' }, D0 = CAD.curDoc, d = new CAD.Doc(); CAD.curDoc = d;
    const mkgl = () => { let cur = null; const all = []; const o = { ARRAY_BUFFER: 1, STATIC_DRAW: 2, DYNAMIC_DRAW: 3, all, createBuffer: () => { const b = { f: new Float32Array(0) }; all.push(b); return b; }, deleteBuffer(b) { b.deleted = true; }, bindBuffer(t, b) { cur = b; }, bufferData(t, q) { cur.f = typeof q === 'number' ? new Float32Array(q / 4) : new Float32Array(q); }, bufferSubData(t, off, q) { if (off / 4 + q.length > cur.f.length) throw new Error('ngoài bộ đệm'); cur.f.set(q, off / 4); }, createShader: () => ({}), createProgram: () => ({}), getShaderParameter: () => true, getProgramParameter: () => true, getAttribLocation: () => 0, getUniformLocation: () => ({}), getExtension: () => null }; return new Proxy(o, { get: (t, k) => (k in t ? t[k] : () => {}) }); };
    const sub = [], big = []; for (let i = 0; i < 60; i++) sub.push({ ...L0, type: 'line', p1: P(i, 0), p2: P(i, 5) }, { ...L0, type: 'circle', c: P(i, 9), r: 2 });
    for (let i = 0; i < 400; i++) big.push({ ...L0, type: 'arc', c: P(i, 50), r: 3, a1: 0, a2: 2 }, { ...L0, type: 'pline', closed: i % 2 === 0, pts: [P(i, 60), P(i + 4, 60), P(i + 4, 60), P(i + 2, 64)] }, { ...L0, type: 'spline', deg: 2, ctrl: [P(i, 70), P(i + 2, 75), P(i + 5, 70)], knots: [0, 0, 0, 1, 1, 1] });
    for (let i = 0; i < 40; i++) big.push({ ...L0, type: 'hatch', pat: i % 2 ? 'ANSI31' : 'SOLID', scale: 1, ang: 0, loops: [[P(i * 9, 80), P(i * 9 + 7, 80), P(i * 9 + 7, 88), P(i * 9, 88)]] }, { ...L0, type: 'insert', name: 'CON', p: P(i * 70, 100), sx: 1, sy: 1, rot: i * 0.1 });
    d.blocks.CON = { name: 'CON', base: P(0, 0), ents: sub }; d.blocks.TO = { name: 'TO', base: P(0, 0), ents: big }; d.blockVer = (d.blockVer || 0) + 1;
    const ins = (o) => d.add({ ...L0, type: 'insert', name: 'TO', p: P(0, 0), sx: 1, sy: 1, rot: 0, ...o }), cut = { pts: [P(0, 0), P(300, 0), P(300, 90), P(0, 90)] };
    ins({}); ins({ p: P(900, 0), rot: 0.5 }); ins({ p: P(0, 900), sx: 2, sy: 1 }); ins({ p: P(900, 900), clip: cut }); ins({ p: P(0, 2000), cols: 2, rows: 1, dx: 500, dy: 1 }); for (let i = 0; i < 300; i++) d.add({ ...L0, type: 'line', p1: P(i, -5), p2: P(i, -9) }); d.add({ ...L0, type: 'pline', closed: true, pts: [P(0, -20), P(50, -20), P(50, -20), P(50, -40), P(0, -20)] }); d.add({ ...L0, type: 'pline', pts: [P(3, 3), P(3, 3)] }); d.emit('change');
    // bung theo lát = bung một mạch
    { const D = vm.runInContext('Date', ctx), now = D.now; let clk = 0, n = 0, r; for (const e of d.model.filter((x) => x.type === 'insert')) { const a = JSON.stringify(B.expand(e, d)), g = B.expandS(Object.assign({}, e), d); D.now = () => ++clk; try { do { SL.until = clk + 2; r = g.next(); n++; } while (!r.done); } finally { D.now = now; SL.until = 0; } if (JSON.stringify(r.value) !== a) { ok(false, 'bung theo lát khác bung một mạch'); break; } } ok(n > 500, 'bung khối theo lát: cùng kết quả — ' + n + ' lát'); }
    { SL.until = 5; const f = function* () { let n = 0; for (let i = 0; i < 9; i++) { if (SL.due()) yield; n++; } return n; }; const v = SL.drain(f()); ok(v === 9 && SL.until === 5, 'chạy một mạch bên trong một lát: không ngắt, giữ hạn'); SL.until = 0; }
    const dump = (g) => JSON.stringify([...g.batches, ...g.tbatches].map((b) => [b.key, b.segs.length, b.segs[0].n, [...b.segs[0].buf.f].map((v) => Math.fround(v))]).sort((a, b) => (a[0] < b[0] ? -1 : 1))), recs = (g) => JSON.stringify(d.model.map((e) => [g.baked.has(e) && g.baked.get(e).map((x) => [x[1], x[2], x[3].key, x[4], x[5], x[0] === x[3].seg]), g.zOf.get(e)]));
    const one = new CAD.GL.GLLayer(mkgl()); one.ok = true; one.build(d, d.model, 2, CAD.Spatial.indexOf(d, d.model)); ok(one.stats.verts > 20000 && one.rest.length < 3, 'dựng một lần: ' + one.stats.verts + ' đỉnh, còn lại ' + one.rest.length);
    const D = vm.runInContext('Date', ctx), now = D.now; for (const step of [1, 7, 60]) { const gl = mkgl(), g = new CAD.GL.GLLayer(gl); g.ok = true; let clk = 0, n = 0; const j = g.beginBuild(d, d.model, 2, CAD.Spatial.indexOf(d, d.model)); D.now = () => ++clk; try { while (!g.stepBuild(j, step) && n < 1e6) n++; } finally { D.now = now; } g.endBuild(j); ok(n > 20 && dump(g) === dump(one) && recs(g) === recs(one), `chia lát ${step}: từng đỉnh và sổ đối tượng như dựng một lần — ${n} lát`); ok(SL.until === 0, 'hết lát thì bỏ hạn'); }
    { const gl = mkgl(), g = new CAD.GL.GLLayer(gl); g.ok = true; const j = g.beginBuild(d, d.model, 2, CAD.Spatial.indexOf(d, d.model)); let clk = 0; D.now = () => ++clk; try { while (!(j.nu > 2) && !g.stepBuild(j, 1)); } finally { D.now = now; } const nb = gl.all.length; ctx.clearTimeout = clearTimeout; g._job = { run: j, timer: 0 }; g.cancelJob(); ok(nb > 2 && gl.all.every((b) => b.deleted), 'huỷ lần dựng dở: xoá bộ đệm đã nạp — ' + nb); }
    { // đa tuyến thẳng ghi thẳng từng cạnh: như chia nét chung
      const g = new CAD.GL.GLLayer(), seg = (e) => { const bk = g.baker(d, 0.1, 0, 0, () => 0, 0); bk.one(e); const o = []; for (const s of bk.styles.values()) for (const c of s.chunks) o.push(...c.f.subarray(0, c.n)); return o; }; const pl = (o) => ({ id: 1, ...L0, type: 'pline', ...o }), a = pl({ closed: true, pts: [P(0, 0), P(9, 0), P(9, 0), P(9, 5)] }), want = []; for (const Q of CAD.GL.tess ? CAD.GL.tess(a, 0.1) : []) want.push(Q);
      const v = seg(a); ok(v.length === 24 && v[2] === -9 && v[6] === 0 && v[8 + 2] === -5 && Math.abs(v[16 + 2] + Math.hypot(9, 5)) < 1e-6 && (!want.length || want.length === 3), 'đa tuyến thẳng khép kín: 3 cạnh, bỏ cạnh trùng điểm'); ok(seg(pl({ pts: [P(3, 3), P(3, 3)] })).length === 8, 'đa tuyến một điểm: vẫn có một đoạn để thấy'); ok(seg(pl({ ltgen: 1, pts: [P(0, 0), P(9, 0), P(9, 5)] }))[8 + 2] === 9, 'PLINEGEN: nét đứt chạy liền qua đỉnh'); }
    { const S = CAD.SHX, q = { syms: { ts: [{ n: 'A', f: 'thu161.shx' }] } }, F = S.fonts; F.set('thu161', 'wait'); ok(S.pending(q) === true, 'phông SHX đang đọc: chờ'); F.set('thu161', null); ok(S.pending(q) === false, 'không có phông: không chờ'); F.delete('thu161'); }
    CAD.curDoc = D0;
  }
  // 1.6.62: biến MIRRTEXT, bật tắt chữ soi gương, tự co chữ trong ô hình bất kỳ (số đo MIRROR từ AutoCAD 2027)
  {
    console.log('— MIRRTEXT, chữ soi gương; tự co chữ trong ô hình bất kỳ');
    const E = CAD.E, G = CAD.G, M = CAD.M, B = CAD.Blocks, D0 = CAD.curDoc, P = (x, y) => ({ x, y }), D2 = Math.PI / 180, L0 = { layer: '0', color: 'BYLAYER' }, at = (p, x, y, e) => Math.hypot(p.x - x, p.y - y) < (e || 1e-6), rot = (e, a) => Math.abs(Math.sin(((e.rot || 0) - a * D2) / 2)) < 1e-6;
    const T = (x, y, text, o) => Object.assign({ type: 'text', p: P(x, y), h: 3, rot: 0, text, ha: 0, va: 0, ...L0 }, o), mt = (x, y, o) => T(x, y, 'MNO\nPQ', { va: 3, mt: { s: 'MNO\\PPQ', w: 30, h: 3 }, ...o }), last = (d, n = 1) => d.model[d.model.length - n], box = (e, d) => { const b = E.bbox(e, d); return [b.minx, b.miny, b.maxx, b.maxy]; }, same = (a, b, e) => a.every((v, i) => Math.abs(v - b[i]) < (e || 1e-6));
    const d = new CAD.Doc(); CAD.curDoc = d; const mir = (e, x) => { run(d, 'MIRROR', x ? [[e.id], P(0, -60), P(300, -60), 'No'] : [[e.id], P(0, -60), P(0, 300), 'No']); return last(d); };
    { const e = d.add(T(20, 0, 'DEF', { rot: 30 * D2 })); ok(!d.mirrtext && !E.backward(mir(e)), 'MIRRTEXT mặc định 0: chữ vẫn đọc được'); run(d, 'MIRRTEXT', [2]); ok(!d.mirrtext, 'chỉ nhận 0, 1'); run(d, 'MIRRTEXT', [1]); ok(d.mirrtext === 1, 'MIRRTEXT 1'); d.undo(); ok(!d.mirrtext, 'hoàn tác MIRRTEXT'); d.redo(); ok(d.mirrtext === 1, 'làm lại');
      const a = mir(e), b = mir(e, 1); ok(E.backward(a) && at(a.p, -20, 0) && rot(a, 330), 'MIRRTEXT 1, trục đứng: chữ soi gương, điểm đặt và góc như AutoCAD'); ok(E.backward(b) && at(b.p, 20, -120) && rot(b, 150), 'MIRRTEXT 1, trục ngang: xoay 150° và soi gương như AutoCAD'); ok(!E.backward(mir(a)), 'lật lần nữa: chữ trở lại xuôi'); }
    { const a = mir(d.add(mt(0, 14))), b = mir(d.add(mt(50, 14, { ha: 2, va: 1, rot: 30 * D2 })), 1); ok(E.backward(a) && a.ha === 0 && a.va === 3 && at(a.p, 0, 14) && rot(a, 0), 'chữ nhiều dòng: soi gương, giữ canh lề'); ok(E.backward(b) && b.ha === 2 && b.va === 1 && at(b.p, 50, -134), 'chữ nhiều dòng xoay, trục ngang'); }
    { const e = d.add({ ...L0, type: 'dim', dt: 'linear', p1: P(0, 20), p2: P(40, 20), p3: P(0, 30), rot: 0 }), a = mir(e); ok(E.explode(a, d).filter((x) => x.type === 'text').every((t) => !E.backward(t)), 'chữ kích thước luôn đọc được'); }
    d.blocks.A = { name: 'A', base: P(0, 0), ents: [T(0, 2, 'chu'), { ...L0, type: 'attdef', tag: 'TAG', prompt: 'p', def: 'v', p: P(70, 0), h: 3, rot: 0, ha: 1, va: 2 }] }; d.blockVer++;
    const insA = d.add({ ...L0, type: 'insert', name: 'A', p: P(80, 0), sx: 1, sy: 1, rot: 0, atts: { TAG: 'XYZ' } }), at0 = (e, q) => B.attribs(e, q || d)[0].t;
    { const a = mir(insA), t = at0(a), b = mir(insA, 1); ok(E.backward(t) && at(t.p, -150, 0) && rot(t, 0) && !a.attPos, 'thuộc tính khối soi gương theo khối, đúng chỗ như AutoCAD'); ok(E.backward(at0(b)) && at(at0(b).p, 150, -120) && rot(at0(b), 180), 'thuộc tính, trục ngang');
      B.attBack(a, false, d); ok(!E.backward(at0(a)) && at(at0(a).p, -150, 0), 'tắt soi gương cho thuộc tính: điểm đặt đứng yên'); B.attBack(a, true, d); ok(E.backward(at0(a)) && at(at0(a).p, -150, 0), 'bật lại'); }
    { const e = CAD.MLeader.create(d, { pts: [P(10, 10), P(30, 20)], s: 'ABC' }); Object.assign(e, L0); d.add(e); const a = mir(e), t = CAD.MLeader.textOf(a, d), b0 = box(e, d), b1 = box(a, d); ok(E.backward(t) && a.tx.nz < 0 && at(a.tx.d, -1, 0) && same(b1, [-b0[2], b0[1], -b0[0], b0[3]]), 'MLEADER: chữ soi gương, hình đối xứng'); const a2 = mir(a); ok(!E.backward(CAD.MLeader.textOf(a2, d)) && same(box(a2, d), b0), 'MLEADER lật hai lần: như cũ'); CAD.MLeader.setBack(a, false, d); ok(!E.backward(CAD.MLeader.textOf(a, d)) && same(box(a, d), b1), 'MLEADER: tắt soi gương, khung chữ đứng yên'); CAD.MLeader.setBack(a, true, d);
      delete d.mirrtext; const c = mir(a), w = CAD.MLeader.textOf(c, d), m1 = box(c, d); ok(E.backward(w) && same(m1, b0, 1e-6), 'MIRRTEXT 0, chữ MLEADER đang soi gương: giữ kiểu, đúng chỗ — ' + m1.map((v) => v.toFixed(2)) + ' / ' + b0.map((v) => v.toFixed(2))); d.mirrtext = 1; }
    { const e = d.add({ ...L0, type: 'fcf', p: P(10, 60), rot: 0.3, h: 3, rows: [{ sym: 'position', dia: true, tol: '0.05', mod: 'M', datums: ['A', 'B'] }] }), a = mir(e), b0 = box(e, d), b1 = box(a, d); ok(a.bw && at(a.p, -10, 60) && same(b1, [-b0[2], b0[1], -b0[0], b0[3]]), 'khung dung sai soi gương'); const X = CAD.Leader.parts(a, d); ok(X.filter((x) => x.type === 'text').length === 4 && X.filter((x) => x.type === 'text').every((t) => E.backward(t)) && E.hitDist(a, P((b1[0] + b1[2]) / 2, (b1[1] + b1[3]) / 2), d) === 0, 'khung dung sai: vẽ, chọn'); CAD.Tol.setBack(a, false); ok(!a.bw && same(box(a, d), b1), 'tắt soi gương: khung đứng yên'); CAD.Tol.setBack(a, true); ok(a.bw && at(a.p, -10, 60), 'bật lại đúng chỗ cũ'); }
    { const t = T(5, 5, 'AB'); E.setBack(t, true); ok(E.backward(t) && at(t.p, 5, 5), 'chữ một dòng: bật soi gương, điểm đặt đứng yên'); E.setBack(t, false); ok(!t.sk, 'tắt'); const m = mt(5, 5, { rot: 0.4 }), c = G.mid(...[0, 2].map((i) => E.textCorners(m)[i])); E.setBack(m, true, true); const c1 = G.mid(...[0, 2].map((i) => E.textCorners(m)[i])); ok(E.backward(m) && at(c1, c.x, c.y), 'chữ nhiều dòng: khung đứng yên'); }
    { // ghi, đọc lại
      const q0 = d.model.filter((e) => /^(text|insert|mleader|fcf)$/.test(e.type)), sg = (e, q) => { const t = e.type === 'insert' ? at0(e, q) : e.type === 'mleader' ? CAD.MLeader.textOf(e, q) : e, b = E.bbox(e, q); return [e.type, e.type === 'fcf' ? !!e.bw : E.backward(t), ...[b.minx, b.miny, b.maxx, b.maxy].map((v) => Math.round(v * 100) / 100)]; }, W = q0.map((e) => sg(e, d));
      for (const [n, raw] of [['R12', CAD.DXF.save(d)], ['R2018', CAD.DXF.save(d, { version: 'R2018' })], ...['AC1015', 'AC1018', 'AC1021', 'AC1024', 'AC1027', 'AC1032'].map((v) => [v, CAD.DWG.write(d, { version: v })])]) {
        const q = new CAD.Doc(); CAD.DXF.load(q, raw); CAD.curDoc = q; const V = q.model.filter((e) => /^(text|insert|mleader|fcf)$/.test(e.type)).map((e) => sg(e, q)), bad = W.findIndex((w, i) => !V[i] || w[0] !== V[i][0] || w[1] !== V[i][1] || w.slice(2).some((v, k) => Math.abs(v - V[i][k + 2]) > 0.06)); ok(q.mirrtext === 1 && V.length === W.length && bad < 0, `${n}: giữ MIRRTEXT, chữ soi gương ${bad < 0 ? '' : JSON.stringify([W[bad], V[bad]])}`); CAD.curDoc = d;
      }
      const e0 = new CAD.Doc(), q = new CAD.Doc(); CAD.DXF.load(q, CAD.DWG.write(e0, { version: 'AC1032' })); ok(!q.mirrtext, 'mặc định: MIRRTEXT 0'); const j = new CAD.Doc(); j.load(JSON.parse(d.state())); ok(j.mirrtext === 1, 'tệp riêng giữ MIRRTEXT');
    }

    // ô khung tên hình bất kỳ
    const X = CAD.Layout.TBT, V = CAD.Commands.vars, f0 = V.tbFit, long = 'CONG TRINH NHA XUONG SO HAI KHU CONG NGHIEP PHIA NAM';
    const mk = (pts, A) => { const q = new CAD.Doc(); CAD.curDoc = q; B.define(q, 'KY', P(0, 0), [{ ...L0, type: 'pline', closed: true, pts: pts.map(([x, y, b]) => ({ x, y, b: b || 0 })) }, { ...L0, type: 'pline', closed: true, pts: [P(-300, -300), P(400, -300), P(400, 400), P(-300, 400)] }, { ...L0, type: 'attdef', tag: 'A', prompt: 'A', def: 'X', h: 5, rot: 0, ha: 0, va: 0, ...A }]); return [q, q.add({ ...L0, type: 'insert', name: 'KY', p: P(0, 0), sx: 1, sy: 1, rot: 0, atts: { A: 'X' } })]; };
    const pin = (R, p) => { let c = false; for (let i = 0, j = R.length - 1; i < R.length; j = i++) if ((R[i].y > p.y) !== (R[j].y > p.y) && p.x < (R[j].x - R[i].x) * (p.y - R[i].y) / (R[j].y - R[i].y) + R[i].x) c = !c; return c; };
    const inside = (q, o) => { const R = E.tess(q.blocks.KY.ents[0], q)[0]; const Ls = E.textLayout(o.t).lines; return Ls.every((l) => [[l.x, l.y], [l.x + l.w, l.y], [l.x + l.w, l.y + o.t.h], [l.x, l.y + o.t.h], [l.x + l.w / 2, l.y], [l.x + l.w / 2, l.y + o.t.h]].every(([a, b]) => pin(R, G.add(o.t.p, G.rot(P(a, b), P(0, 0), o.t.rot || 0))))); };
    const TRI = [[0, 0], [120, 0], [60, 80]], CIR = [[0, 30, 1], [80, 30, 1]], HBH = [[0, 0], [100, 0], [130, 40], [30, 40]], ELL = [[0, 0], [100, 0], [100, 25], [50, 25], [50, 60], [0, 60]], TRO = [[10, 0], [90, 0, Math.SQRT2 - 1], [100, 10], [100, 30, Math.SQRT2 - 1], [90, 40], [10, 40, Math.SQRT2 - 1], [0, 30], [0, 10, Math.SQRT2 - 1]];
    for (const [n, R, A, min] of [['tam giác, căn giữa', TRI, { p: P(60, 30), ha: 1, va: 2 }, 45], ['tam giác, căn trái', TRI, { p: P(25, 10) }, 55], ['tròn, căn giữa', CIR, { p: P(40, 45), ha: 1, va: 2 }, 50], ['bình hành, căn phải', HBH, { p: P(110, 20), ha: 2, va: 2 }, 70], ['chữ L, phần hẹp', ELL, { p: P(5, 40) }, 35], ['chữ L, phần rộng', ELL, { p: P(5, 8) }, 80], ['bo góc', TRO, { p: P(6, 3) }, 80], ['tam giác, chữ dọc', TRI, { p: P(60, 5), rot: Math.PI / 2, va: 2 }, 40], ['bình hành, chữ xoay', HBH, { p: P(20, 4), rot: 20 * D2 }, 40]]) {
      const [q, e] = mk(R, A); V.tbFit = 's'; X.set(q, e, [[X.items(q, e)[0], long]]); const o = X.items(q, e)[0], w = E.textLayout(o.t).w; ok(!!e.attFit && inside(q, o) && o.text === long, 'ô ' + n + ': tự co, nằm gọn — ' + JSON.stringify(e.attFit)); ok(w > min, 'ô ' + n + ': dùng gần hết chỗ — ' + w.toFixed(1)); X.set(q, e, [[o, 'AB']]); ok(!e.attFit, 'ô ' + n + ': chữ ngắn về cỡ cũ');
    }
    for (const [n, R, A] of [['tam giác', TRI, { p: P(60, 30), ha: 1, va: 2 }], ['tròn', CIR, { p: P(40, 45), ha: 1, va: 2 }], ['chữ L', ELL, { p: P(4, 50) }], ['bình hành', HBH, { p: P(65, 20), ha: 1, va: 2 }]]) { const [q, e] = mk(R, A); V.tbFit = 'w'; X.set(q, e, [[X.items(q, e)[0], long]]); const o = X.items(q, e)[0]; ok(o.text.includes('\n') && o.text.replace(/\n/g, ' ') === long && inside(q, o), `ô ${n}: xuống dòng, nằm gọn — ${o.text.split('\n').length} dòng, ${JSON.stringify(e.attFit || {})}`); }
    { const [q, e] = mk(TRI, { p: P(60, 30), ha: 1, va: 2 }), s = X.spot(q, e, P(60, 60)); ok(s.p.y > 0 && pin(E.tess(q.blocks.KY.ents[0], q)[0], s.p) && s.h <= 5, 'bấm vào ô tam giác để thêm chữ: điểm đặt nằm trong ô'); }
    { const [q, e] = mk([[0, 0], [100, 0], [100, 30], [0, 30]], { p: P(4, 10) }), o = X.items(q, e)[0]; ok(X.shape(q, e, o) === null, 'ô chữ nhật: vẫn dùng cách cũ'); }
    V.tbFit = f0; CAD.curDoc = D0;
  }
  // 1.6.63: MIRRHATCH, mẫu mặt cắt trong khối lật, kiểu chữ soi gương / lộn ngược
  {
    console.log('— 1.6.63: MIRRHATCH; kiểu chữ soi gương, lộn ngược cho chữ mới');
    const E = CAD.E, G = CAD.G; const doc0 = () => { const d = new CAD.Doc(); CAD.curDoc = d; return d; }, HT = CAD.Hatch, D2 = Math.PI / 180, nr = (a, b, t = 1e-4) => Math.abs(a - b) <= t;
    const hat = (d, x, y, pat, ang, o) => d.add(Object.assign({ type: 'hatch', layer: '0', color: 'BYLAYER', loops: [[[x, y], [x + 20, y], [x + 20, y + 15], [x, y + 15]].map(([a, b]) => ({ x: a, y: b, b: 0 }))], pat, scale: 1, ang: ang * D2, org: { x: 0, y: 0 } }, o));
    const mirCmd = (d, ids, a, b) => { const n = d.model.length; run(d, 'MIRROR', [ids, a, b, 'No']); return d.model.slice(n); };
    /** Các đường của mẫu như mã 53, 43–46 của DXF: góc, điểm gốc, bước */
    const fam = (h) => HT.patOf(h).f.map((f) => { const a = f[0] * D2 + (h.ang || 0), s = h.scale || 1, c = Math.cos(a), i = Math.sin(a), o = G.add(h.org || { x: 0, y: 0 }, G.rot({ x: f[1] * s, y: f[2] * s }, { x: 0, y: 0 }, h.ang || 0)); return [((a / D2) % 360 + 360) % 360, o.x, o.y, (f[3] * c - f[4] * i) * s, (f[3] * i + f[4] * c) * s]; });
    const same = (F, W, t = 2e-3) => F.length === W.length && F.every((f, i) => f.every((v, k) => nr(v, W[i][k], t * (1 + Math.abs(W[i][k])) || (!k && nr(Math.abs(v - W[i][k]), 360, 1e-3)))));
    const lineKey = (L) => L.map(([a, b]) => { const p = [a, b].map((q) => [q.x.toFixed(3) - 0, q.y.toFixed(3) - 0]).sort((u, v) => u[0] - v[0] || u[1] - v[1]); return p.join(); }).sort().join(';');
    { const d = doc0(), a = hat(d, 10, 0, 'ANSI31', 0), b = hat(d, 40, 0, 'ANSI32', 30), g = hat(d, 70, 0, 'SOLID', 28, { grad: { name: 'LINEAR', c1: '#ff0000', c2: '#0000ff', shift: 0 } }), o = hat(d, 100, 0, 'ANSI31', 0, { org: { x: 3, y: 34 } }), all = [a.id, b.id, g.id, o.id], A = { x: 0, y: 0 }, B = { x: 0, y: 50 };
      const F0 = [a, b, o].map(fam), m0 = mirCmd(d, all, A, B); ok(m0.length === 4 && same(fam(m0[0]), F0[0]) && same(fam(m0[1]), F0[1]) && same(fam(m0[3]), F0[2]) && nr(m0[0].loops[0][1].x, -30), 'MIRRHATCH 0: mẫu và gốc mẫu giữ nguyên, biên lật');
      run(d, 'MIRRHATCH', [2]); ok(!d.mirrhatch, 'chỉ nhận 0, 1'); run(d, 'MIRRHATCH', [1]); ok(d.mirrhatch === 1, 'MIRRHATCH 1'); d.undo(); ok(!d.mirrhatch, 'hoàn tác'); d.redo(); ok(d.mirrhatch === 1, 'làm lại');
      // số đo từ AutoCAD 2027 (MIRROR, MIRRHATCH = 1)
      const m1 = mirCmd(d, all, A, B); ok(same(fam(m1[0]), [[135, 0, 0, 2.2451, 2.2451]]) && nr(m1[0].ang, 0), 'lật qua trục đứng: ANSI31 như AutoCAD');
      ok(same(fam(m1[1]), [[105, 0, 0, 9.2004, 2.4653], [105, -3.8886, 2.2451, 9.2004, 2.4653]]) && nr(m1[1].ang, 30 * D2), 'ANSI32 góc 30° như AutoCAD'); ok(nr(m1[2].ang, g.ang) && !m1[2].pdef, 'chuyển màu: hướng không đổi như AutoCAD');
      const mo = mirCmd(d, [o.id], { x: -5, y: 0 }, { x: -5, y: 50 }); ok(same(fam(mo[0]), [[135, -13, 34, 2.2451, 2.2451]]), 'gốc mẫu lật theo');
      const m2 = mirCmd(d, all, { x: 0, y: -20 }, { x: 50, y: -20 }); ok(same(fam(m2[0]), [[315, 0, -40, -2.2451, -2.2451]]) && same(fam(m2[1]), [[285, 0, -40, -9.2004, -2.4653], [285, 3.8886, -42.245, -9.2004, -2.4653]]), 'lật qua trục ngang như AutoCAD');
      const m3 = mirCmd(d, all, A, { x: 50, y: 30 }); ok(same(fam(m3[0]), [[16.928, 0, 0, 0.92444, -3.0374]]) && same(fam(m3[1]), [[346.93, 0, 0, -2.1544, -9.2782], [346.93, 3.8109, 2.3746, -2.1544, -9.2782]]), 'lật qua trục xiên như AutoCAD');
      const M = CAD.M.mirror(A, { x: 50, y: 30 }), S1 = HT.segments(b).map((s) => s.map((p) => CAD.M.apply(M, p))); ok(S1.length > 4 && lineKey(S1) === lineKey(HT.segments(m3[1])), 'nét mẫu là đúng ảnh soi gương của nét gốc');
      const k = mirCmd(d, [m3[1].id], A, { x: 50, y: 30 })[0]; ok(!k.pdef && same(fam(k), fam(b)), 'lật hai lần: lại là mẫu gốc');
      for (const v of ['R2018', 'R2000']) { const q = new CAD.Doc(); CAD.DXF.load(q, CAD.DXF.save(d, { version: v })); const h = q.model.filter((e) => e.type === 'hatch'); ok(q.mirrhatch === 1 && h.length === d.model.length && h.every((e, i) => (e.grad ? true : same(fam(e), fam(d.model[i])))), `DXF ${v} giữ MIRRHATCH và mẫu lật`); }
      for (const v of ['AC1015', 'AC1024', 'AC1032']) { const q = new CAD.Doc(); CAD.DXF.load(q, CAD.DWG.write(d, { version: v })); const h = q.model.filter((e) => e.type === 'hatch'); ok(q.mirrhatch === 1 && h.length === d.model.length && h.every((e, i) => (e.grad ? true : same(fam(e), fam(d.model[i])))), `DWG ${v} giữ MIRRHATCH và mẫu lật`); }
      const q = new CAD.Doc(); q.load(JSON.parse(d.state())); ok(q.mirrhatch === 1, 'tệp riêng giữ MIRRHATCH'); q.reset(); ok(!q.mirrhatch, 'bản vẽ mới: 0'); CAD.DXF.load(q, CAD.DXF.save(doc0(), { version: 'R2018' })); ok(!q.mirrhatch, 'mặc định 0 không ghi'); }
    { // tham chiếu khối bị lật: hiện đúng ảnh soi gương, không phụ thuộc MIRRHATCH; phá vỡ theo MIRRHATCH
      const d = doc0(), a = hat(d, 10, 0, 'ANSI32', 30), g = hat(d, 40, 0, 'SOLID', 28, { grad: { name: 'LINEAR', c1: '#ff0000', c2: '#0000ff', shift: 0 } }), S0 = HT.segments(a); d.blocks.HB = { name: 'HB', base: { x: 0, y: 0 }, ents: [a, g].map((e) => JSON.parse(JSON.stringify(e))) }; d.model = [];
      const I = d.add({ type: 'insert', name: 'HB', layer: '0', color: 'BYLAYER', p: { x: 100, y: 7 }, sx: -2, sy: 2, rot: 30 * D2 }), m = CAD.Blocks.insMatrix(I, d.blocks.HB), W = lineKey(S0.map((s) => s.map((p) => CAD.M.apply(m, p))));
      const V = CAD.Blocks.expand(I, d); ok(lineKey(HT.segments(V[0])) === W, 'khối lật: mẫu mặt cắt soi gương như AutoCAD'); const sp = HT.gradSpec(V[1]), s0 = HT.gradSpec(d.blocks.HB.ents[1]), u = CAD.M.vec(m, G.sub(s0.p1, s0.p0)), w = G.sub(sp.p1, sp.p0); ok(Math.abs(G.cross(u, w)) < 1e-6 * G.len(u) * G.len(w) && G.dot(u, w) > 0, 'khối lật: chuyển màu soi gương');
      const x0 = E.explode(I, d)[0]; ok(!x0.pdef && nr(x0.ang, a.ang), 'phá vỡ, MIRRHATCH 0: giữ mẫu'); d.mirrhatch = 1; const x1 = E.explode(I, d)[0]; ok(lineKey(HT.segments(x1)) === W && nr(x1.scale, 2), 'phá vỡ, MIRRHATCH 1: mẫu lật theo');
      const B = CAD.Curves.affineRT(CAD.Curves.affineRT(E.clone(a), m), CAD.Blocks.minv(m), true); ok(same(fam(B), fam(a)) && !B.pdef && nr(B.org.x, 0, 1e-6), 'REFEDIT khối lật: mẫu về đúng cũ');
      d.blocks.TB = { name: 'TB', base: { x: 0, y: 0 }, ents: [{ type: 'text', layer: '0', color: 'BYLAYER', p: { x: 10, y: 5 }, h: 3, rot: 0, text: 'ABC', ha: 0, va: 0 }] }; const T = d.add({ type: 'insert', name: 'TB', layer: '0', color: 'BYLAYER', p: { x: 100, y: 7 }, sx: -1, sy: 1, rot: 0 });
      ok(!E.backward(E.explode(T, d)[0]), 'phá vỡ, MIRRTEXT 0: chữ đọc được'); d.mirrtext = 1; const t = E.explode(T, d)[0]; ok(E.backward(t) && nr(t.p.x, 90) && nr(t.p.y, 12), 'phá vỡ, MIRRTEXT 1: chữ soi gương như AutoCAD'); }
    { // mặt cắt pháp tuyến ngược (0,0,-1): mẫu ở toạ độ đối tượng — nét đo bằng EXPLODE trong AutoCAD
      const d = doc0(); hat(d, 10, 30, 'ANSI31', 0, { org: { x: 3, y: 34 } }); const L = CAD.DXF.save(d, { version: 'R2018' }).split(/\r?\n/); let t = ''; for (let i = 0; i + 1 < L.length; i += 2) { const c = L[i].trim(); if (c === '0') t = L[i + 1]; if (t === 'HATCH' && c === '230') L[i + 1] = '-1.0'; }
      const q = new CAD.Doc(); CAD.DXF.load(q, L.join('\r\n')); const h = q.model.find((e) => e.type === 'hatch'), K = lineKey(HT.segments(h)); const s = HT.segments(h).map(([p, r]) => (p.x > r.x ? [p, r] : [r, p])); ok(nr(h.loops[0][1].x, -30) && s.length === 7 && [[-10, 41, -14, 45], [-12.47, 30, -27.47, 45], [-25.94, 30, -30, 34.06]].every((w) => s.some(([p, r]) => [p.x, p.y, r.x, r.y].every((v, i) => nr(v, w[i], 0.011)))), 'pháp tuyến ngược: mẫu như AutoCAD ' + K.slice(0, 60)); }
    { // STYLE
      const d = doc0(); run(d, '-STYLE', ['SB', 'arial.ttf', 0, 1, 0, 'Yes', 'No']); const cur = () => CAD.Syms.curText(d); ok(cur().n === 'SB' && cur().gen === 2, '-STYLE hỏi soi gương, lộn ngược');
      const P = (x, y) => ({ x, y }), txt = (p, r = 0) => { run(d, 'TEXT', [p, 3, r, 'ABC', null]); return d.model[d.model.length - 1]; };
      const a = txt(P(10, 0)); ok(a.style === 'SB' && E.backward(a) && nr(a.rot, 0) && nr(a.p.x, 10), 'TEXT theo kiểu soi gương');
      run(d, 'MTEXT', [P(10, 20), P(40, 10), 'MNO', null]); const mt = d.model[d.model.length - 1]; ok(mt.mt && mt.style === 'SB' && !mt.sk, 'chữ nhiều dòng: luôn hiện thường');
      run(d, '-ATTDEF', ['TSB', 'p', 'v', P(100, 0)]); const at = d.model[d.model.length - 1]; ok(at.type === 'attdef' && at.style === 'SB' && E.backward(at), 'thuộc tính theo kiểu soi gương');
      run(d, '-STYLE', ['SU', 'arial.ttf', 0, 1, 0, 'No', 'Yes']); const b = txt(P(10, 30), 30); ok(cur().gen === 4 && E.backward(b) && nr(b.rot, 210 * D2), 'kiểu lộn ngược'); run(d, '-STYLE', ['SBU', 'arial.ttf', 0, 0.8, 10, 'Yes', 'Yes']); const c = txt(P(10, 60)); ok(!E.backward(c) && nr(c.rot, Math.PI) && c.wf === 0.8, 'cả hai: quay nửa vòng');
      const L = CAD.DXF.save(d, { version: 'R2018' }).split(/\r?\n/).map((s) => s.trim()), g71 = []; let t = '', sty = {}; for (let i = 0; i + 1 < L.length; i += 2) { if (L[i] === '0') { t = L[i + 1]; if (t === 'STYLE') sty = {}; } if (t === 'STYLE' && L[i] === '2') sty.n = L[i + 1]; if (t === 'STYLE' && L[i] === '71') g71.push(sty.n + L[i + 1]); } ok(['SB2', 'SU4', 'SBU6'].every((x) => g71.includes(x)), 'ghi mã 71 của kiểu chữ ' + g71);
      for (const [n, raw] of [['DXF', CAD.DXF.save(d, { version: 'R2018' })], ['DWG', CAD.DWG.write(d, { version: 'AC1032' })]]) { const q = new CAD.Doc(); CAD.DXF.load(q, raw); const T = q.model.filter((e) => e.type === 'text' && !e.mt), W = [a, b, c]; ok(T.length === 3 && T.every((e, i) => E.backward(e) === E.backward(W[i]) && nr(Math.cos(e.rot - W[i].rot), 1, 1e-6)) && ['SB', 'SU', 'SBU'].map((x) => CAD.Syms.textList(q).find((s) => s.n === x).gen).join() === '2,4,6', n + ' giữ kiểu và chữ'); }
      CAD.curDoc = d; const s = d.add({ type: 'text', layer: '0', color: 'BYLAYER', p: P(0, 90), h: 3, rot: 30 * D2, text: 'ABC', ha: 0, va: 0 }); CAD.Syms.setStyle(d, s, 'SBU'); ok(s.style === 'SBU' && s.wf === 0.8 && s.ob === 10 && !E.backward(s) && nr(s.rot, 210 * D2), 'đổi kiểu của chữ có sẵn như AutoCAD'); CAD.Syms.setStyle(d, s, 'SB'); ok(E.backward(s) && nr(s.rot, 30 * D2) && !s.wf, 'đổi sang kiểu chỉ soi gương'); CAD.Syms.setStyle(d, s, 'Standard'); ok(!s.sk && !s.style && nr(s.rot, 30 * D2), 'về Standard: chữ thường');
      run(d, '-STYLE', ['Standard', 'arial.ttf', 0, 0.9, 0, 'Yes', 'No']); const z = txt(P(0, 120)); ok(!z.style && z.wf === 0.9 && E.backward(z), 'kiểu Standard cũng áp dụng'); run(d, '-STYLE', ['SB', 'arial.ttf', 0, 1, 0, 'No', 'No']); ok(E.backward(a), 'bỏ cờ của kiểu: chữ đã viết giữ nguyên như AutoCAD');
      const y = d.add({ type: 'text', layer: '0', color: 'BYLAYER', p: P(0, 150), h: 3, rot: 0, text: 'ABC', ha: 0, va: 0, style: 'SB' }); run(d, '-STYLE', ['SB', 'arial.ttf', 0, 1, 0, 'Yes', 'Yes']); ok(E.genOf(d.get(y.id)) === 6 && nr(d.get(y.id).rot, Math.PI) && E.genOf(d.get(a.id)) === 6, 'thêm cờ cho kiểu: chữ đang dùng kiểu đổi theo'); d.undo(); ok(E.genOf(d.get(y.id)) === 0 && !d.get(y.id).rot && CAD.Syms.genOf(d, 'SB') === 0, 'hoàn tác'); }
    { // AutoCAD hiện chữ theo cờ của chữ HOẶC cờ của kiểu (đo bằng in ra ảnh từ AutoCAD 2027): đọc và ghi theo quy tắc đó
      const d = doc0(), L0 = { layer: '0', color: 'BYLAYER' }; CAD.Syms.setTexts(d, [{ n: 'Standard' }, { n: 'S0' }, { n: 'S2', gen: 2 }, { n: 'S4', gen: 4 }, { n: 'S6', gen: 6 }], 'Standard'); for (const s of [0, 2, 4, 6]) for (const g of [0, 2, 4, 6]) d.add({ ...L0, type: 'text', p: { x: g * 20, y: s * 10 }, h: 3, rot: 0.5, text: 'F' + s + g, ha: 0, va: 0, style: 'S' + s });
      const L = CAD.DXF.save(d, { version: 'R2018' }).split(/\r?\n/), out = []; let t = '', n = -1; for (let i = 0; i + 1 < L.length; i += 2) { const c = L[i].trim(); if (c === '0') { t = L[i + 1]; if (t === 'TEXT') n++; } if (t === 'TEXT' && c === '71') continue; if (t === 'TEXT' && c === '50') L[i + 1] = String(0.5 / D2); out.push(L[i], L[i + 1]); if (t === 'TEXT' && c === '7') out.push(' 71', String([0, 2, 4, 6][n % 4])); }
      const st = (e) => E.genOf(e), q = new CAD.Doc(); CAD.DXF.load(q, out.join('\r\n')); ok(q.model.length === 16 && q.model.every((e) => st(e) === (+e.text[1] | +e.text[2]) && nr(e.rot, 0.5 + (st(e) & 4 ? Math.PI : 0))), 'đọc: cờ của chữ hoặc của kiểu');
      // ghi: mọi trạng thái mà kiểu cho phép đều hiện lại đúng; chữ soi gương với kiểu có cả hai cờ thì AutoCAD không hiện được
      const w = doc0(); w.syms = JSON.parse(JSON.stringify(d.syms)); for (const s of [0, 2, 4, 6]) for (const b of [0, 1]) if (!(s === 6 && b)) w.add({ ...L0, type: 'text', p: { x: b * 20, y: s * 10 }, h: 3, rot: 0.5, text: 'x', ha: 0, va: 0, style: 'S' + s, ...(b ? { sk: [-1, 0] } : {}) });
      for (const [v, raw] of [['R2018', CAD.DXF.save(w, { version: 'R2018' })], ['R12', CAD.DXF.save(w, { version: 'R12' })], ['DWG', CAD.DWG.write(w, { version: 'AC1032' })]]) { const r = new CAD.Doc(); CAD.DXF.load(r, raw); ok(r.model.length === 7 && r.model.every((e, i) => E.backward(e) === E.backward(w.model[i]) && nr(Math.cos(e.rot - 0.5), 1, 1e-6)), 'ghi ' + v + ': chữ hiện như cũ với mọi kiểu'); } }
  }
  // 1.6.64: CHAMFER với đường cong, OVERKILL gộp cung elip, hộp thoại thiết lập
  {
    console.log('— 1.6.64: CHAMFER với cung, elip, spline; OVERKILL cung elip');
    const E = CAD.E, G = CAD.G, V = CAD.Curves, D2 = Math.PI / 180, TAU = 2 * Math.PI, P = (x, y) => ({ x, y }), nr = (a, b, t = 1e-6) => Math.abs(a - b) <= t, at = (p, q, t = 1e-6) => G.dist(p, q) <= t, L0 = { layer: '0', color: 'BYLAYER' };
    const ln = (a, b, c, d) => ({ ...L0, type: 'line', p1: P(a, b), p2: P(c, d) }), el = (t1, t2, o) => ({ ...L0, type: 'ellipse', c: P(0, 0), maj: P(20, 0), ratio: 0.5, t1: t1 * D2, t2: t2 * D2, ...o }), mk = (...L) => { const d = new CAD.Doc(); CAD.curDoc = d; for (const e of L) d.add(JSON.parse(JSON.stringify(e))); return d; };
    const sp = () => ({ ...L0, type: 'spline', deg: 3, knots: [0, 0, 0, 0, 1, 1, 1, 1], ctrl: [P(0, 0), P(10, 20), P(20, 20), P(30, 0)] });
    const cha = (d, d1, d2, p, q, i = 0, j = 1) => { run(d, 'CHAMFER', ['Distance', d1, d2, { e: d.model[i], pt: p }, { e: d.model[j], pt: q }]); return d.model; }, len = (e) => (e.type === 'line' ? G.dist(e.p1, e.p2) : e.type === 'ellipse' ? V.eLen(e) : e.type === 'spline' ? V.sLen(e) : e.r * G.sweep(e.a1, e.a2)), ends = (e) => { const q = V.endsOf(e); return q; };
    const hasEnd = (e, p) => { const q = e.type === 'line' ? [e.p1, e.p2] : e.type === 'arc' ? [G.polar(e.c, e.a1, e.r), G.polar(e.c, e.a2, e.r)] : e.type === 'ellipse' ? [V.ePt(e, e.t1), V.ePt(e, e.t2)] : [V.sPt(e, V.sDom(e)[0]), V.sPt(e, V.sDom(e)[1])]; return q.some((x) => at(x, p, 1e-6)); };
    { // hai đoạn thẳng: như cũ
      const M = cha(mk(ln(0, 0, 10, 0), ln(0, 0, 0, 10)), 3, 2, P(8, 0), P(0, 8)); ok(M.length === 3 && hasEnd(M[0], P(3, 0)) && hasEnd(M[1], P(0, 2)) && nr(len(M[2]), Math.hypot(3, 2)), 'hai đoạn thẳng: không đổi'); }
    { // cung elip + đoạn thẳng cắt nhau: mỗi bên bớt đúng chiều dài
      const line = ln(-10, 0, 30, 8), full = el(0, 90), a = 0.2, d = mk(full, line), X = (() => { let lo = 0, hi = Math.PI / 2; const f = (t) => { const p = V.ePt(full, t); return p.y - (p.x + 10) * a; }; for (let k = 0; k < 80; k++) { const m = (lo + hi) / 2; if (f(m) > 0) hi = m; else lo = m; } return (lo + hi) / 2; })(), C = V.ePt(full, X);
      const M = cha(d, 3, 2, V.ePt(full, 1.4), P(0, 2)); ok(M.length === 3 && nr(len(M[0]), V.eLen({ ...full, t1: X }) - 3, 1e-4) && nr(M[0].t2, Math.PI / 2) && nr(len(M[1]), G.dist(P(-10, 0), C) - 2) && hasEnd(M[0], M[2].p1) && hasEnd(M[1], M[2].p2), 'cung elip và đoạn thẳng: khoảng vát đo dọc theo đường'); d.undo(); ok(d.model.length === 2 && nr(d.model[0].t1, 0), 'hoàn tác một lần');
      const N = cha(d, 0, 0, V.ePt(full, 1.4), P(0, 2)); ok(N.length === 2 && hasEnd(N[0], C) && hasEnd(N[1], C), 'khoảng vát 0: nối thành góc nhọn'); }
    const fine = (e) => { const [a, b] = V.sDom(e), n = 20000; let l = 0, p = V.sPt(e, a); for (let i = 1; i <= n; i++) { const q = V.sPt(e, a + (b - a) * i / n); l += G.dist(p, q); p = q; } return l; }; // sLen đo theo dây cung thô hơn
    { // spline + đoạn thẳng
      const s = sp(), d = mk(s, ln(15, -5, 15, 30)), M = cha(d, 4, 2.5, V.sPt(s, 0.1), P(15, 0)); ok(M.length === 3 && nr(fine(M[0]), fine(s) / 2 - 4, 1e-6) && nr(len(M[1]), 17.5, 1e-6) && hasEnd(M[0], M[2].p1) && hasEnd(M[1], P(15, 12.5)), 'spline và đoạn thẳng ' + [fine(M[0]), fine(s) / 2 - 4]); }
    { // chưa chạm nhau: kéo dài tới giao điểm
      const s = sp(), d = mk(s, ln(35, 5, 60, 30)), M = cha(d, 1, 3, V.sPt(s, 0.7), P(50, 20)); ok(M.length === 3 && hasEnd(M[0], M[2].p1) && hasEnd(M[1], M[2].p2) && nr(G.dist(M[2].p1, M[2].p2) > 0 ? 1 : 0, 1), 'spline, đoạn thẳng chưa chạm: kéo dài rồi vát'); }
    { const d = mk({ ...L0, type: 'arc', c: P(0, 0), r: 20, a1: 0, a2: Math.PI / 2 }, ln(-10, 0, 40, 0 + 50 * 0.4)), M = cha(d, 5, 3, G.polar(P(0, 0), 1.4, 20), P(0, 4)); ok(M.length === 3 && M[0].type === 'arc' && hasEnd(M[0], M[2].p1) && hasEnd(M[0], P(0, 20)), 'cung tròn và đoạn thẳng'); }
    { const d = mk(el(0, 360, { t1: 0, t2: TAU }), ln(0, 0, 40, 0)), M = cha(d, 3, 4, P(14.142, 7.071), P(35, 0)); ok(M.length === 3 && V.eFull(M[0]) && nr(M[1].p1.x + M[1].p2.x, 24 + 40) && M[2].p1.y > 0 && nr(V.eLen(el(0, V.eClosest(el(0, 360, { t1: 0, t2: TAU }), M[2].p1).t / D2)), 3, 1e-3), 'elip kín giữ nguyên, chỉ cắt đoạn thẳng (như FILLET)'); }
    { const d = mk(el(0, 90), sp()), M = cha(d, 1, 1, P(0.5, 10), V.sPt(sp(), 0.9)); ok(M.length === 3 && M[0].type === 'ellipse' && M[1].type === 'spline', 'cung elip và spline'); }
    { const d = mk(el(0, 90), ln(-10, 0, 30, 8)), M = cha(d, 500, 2, P(0.5, 10), P(0, 2)); ok(M.length === 2 && nr(M[0].t1, 0), 'khoảng vát quá dài: không đổi gì'); const q = mk(el(0, 90), ln(100, 0, 100, 5)); cha(q, 1, 1, P(0.5, 10), P(100, 3)); ok(q.model.length === 2 && nr(q.model[0].t1, 0), 'không cắt nhau: không đổi gì'); }
    { // OVERKILL
      const K = CAD.Overkill, go = (L, o) => { const d = mk(...L), r = K.run([...d.model], o, d); K.apply(d, r); return d.model; }, pc = (e, a, b) => e.type === 'ellipse' && at(V.ePt(e, e.t1), V.ePt(el(0, 0), a * D2), 1e-5) && at(V.ePt(e, e.t2), V.ePt(el(0, 0), b * D2), 1e-5) && nr(V.eSweep(e), ((b - a + 720) % 360) * D2, 1e-5);
      let M = go([el(0, 90), el(45, 150)]); ok(M.length === 1 && pc(M[0], 0, 150), 'cung elip chồng một phần: gộp'); M = go([el(0, 90), el(90, 150)]); ok(M.length === 1 && pc(M[0], 0, 150), 'cung elip nối tiếp: gộp'); M = go([el(0, 90), el(90, 150)], { end: false }); ok(M.length === 2, 'tắt gộp nối tiếp'); M = go([el(0, 90), el(45, 150)], { part: false, end: false }); ok(M.length === 2, 'tắt gộp chồng một phần');
      M = go([el(0, 150), el(30, 90)]); ok(M.length === 1 && pc(M[0], 0, 150), 'cung nằm trọn: bỏ'); M = go([el(0, 200), el(180, 30)]); ok(M.length === 1 && V.eFull(M[0]), 'phủ kín vòng: elip'); M = go([el(0, 360, { t1: 0, t2: TAU }), el(30, 90)]); ok(M.length === 1 && V.eFull(M[0]), 'cung nằm trên elip kín: bỏ'); M = go([el(0, 90), el(0, 90)]); ok(M.length === 1, 'trùng hẳn');
      const op = (a, b) => el(a - 180, b - 180, { maj: P(-20, 0) }); M = go([el(0, 90), op(0, 90)]); ok(M.length === 1, 'cùng cung, trục lớn ngược chiều: trùng'); M = go([op(0, 90), el(45, 150)]); ok(M.length === 1 && pc(M[0], 0, 150) && M[0].maj.x < 0, 'trục ngược chiều vẫn gộp, giữ trục của cung được giữ'); M = go([el(300, 20), el(10, 80)]); ok(M.length === 1 && pc(M[0], 300, 80), 'cung vắt qua 0°');
      ok(go([el(0, 90), el(45, 150, { ratio: 0.6 })]).length === 2 && go([el(0, 90), el(45, 150, { c: P(1, 0) })]).length === 2 && go([el(0, 90), el(45, 150, { layer: 'A' })]).length === 2, 'khác hình, khác layer: giữ cả hai'); ok(go([el(0, 90), el(45, 150, { layer: 'A' })], { ignore: ['LAyer'] }).length === 1, 'bỏ qua layer thì gộp'); ok(go([el(0, 90), el(100, 150)]).length === 2, 'rời nhau: giữ cả hai');
      const r20 = 33 * D2, M2 = P(20 * Math.cos(r20), 20 * Math.sin(r20)); M = go([el(0, 90, { maj: M2, c: P(500, 300) }), el(45, 150, { maj: M2, c: P(500, 300) }), el(150, 200, { maj: M2, c: P(500, 300) })]); ok(M.length === 1 && nr(V.eSweep(M[0]), 200 * D2, 1e-5), 'elip xoay, ba cung'); 
      M = go([el(0, 90, { maj: P(1e-8, 20) }), el(-135, -30, { maj: P(-1e-8, -20) })]); ok(M.length === 1 && nr(V.eSweep(M[0]), 150 * D2, 1e-5), 'trục đứng, ngược chiều, lệch số lẻ: vẫn gộp');
      const d = mk(el(0, 90), el(45, 150)); run(d, '-OVERKILL', [d.model.map((e) => e.id), 'Done']); ok(d.model.length === 1, 'lệnh -OVERKILL'); d.undo(); ok(d.model.length === 2, 'hoàn tác'); }
  }
  // 1.6.65: EXTEND spline, cung elip; phần kéo dài ngầm của cạnh (EDGEMODE) trong TRIM, EXTEND
  {
    console.log('— 1.6.65: EXTEND spline, cung elip; EDGEMODE');
    const E = CAD.E, G = CAD.G, V = CAD.Curves, P = (x, y) => ({ x, y }), L0 = { layer: '0', color: 'BYLAYER' }, at = (p, x, y, t = 1e-7) => G.dist(p, P(x, y)) <= t, T4 = (c) => c.map((q) => P(...q));
    const ln = (a, b, c, d, x) => ({ ...L0, type: 'line', p1: P(a, b), p2: P(c, d), ...x }), sp = (c, x) => ({ ...L0, type: 'spline', deg: 3, knots: [0, 0, 0, 0, ...Array(c.length - 4).fill(0).map((_, i) => i + 1), ...Array(4).fill(c.length - 3)], ctrl: T4(c), ...x }), el = (x = 0) => ({ ...L0, type: 'ellipse', c: P(x, 0), maj: P(20, 0), ratio: 0.5, t1: 0, t2: Math.PI / 2 }), S1 = [[0, 0], [10, 20], [20, 20], [30, 0]];
    const go = (cmd, L, inp) => { const d = new CAD.Doc(); CAD.curDoc = d; for (const e of L) d.add(E.clone(e)); run(d, cmd, inp.map((q) => (Array.isArray(q) ? { e: d.model[q[0]], pt: P(q[1], q[2]) } : typeof q === 'function' ? q(d) : q))); return d; }, ON = ['Edge', 'Extend'], OFF = ['Edge', 'No extend'], ends = (s) => { const [a, b] = V.sDom(s); return [V.sPt(s, a), V.sPt(s, b)]; };
    const h = Math.sqrt(5 / 12) - 0.5; // 60t² − 60t = 10
    let d = go('EXTEND', [sp(S1), ln(-20, -10, 50, -10)], [[0, 27, 5.4], [0, 3, 5.4]]), s = d.model[0];
    ok(s.ctrl.length === 10 && at(s.ctrl[9], 30 + 30 * h, -10) && at(s.ctrl[0], -30 * h, -10) && at(s.ctrl[7], 30 + 10 * h, -20 * h) && Math.abs(s.knots[13] - s.knots[9] - h) < 1e-9, 'EXTEND spline hai đầu: parabol giữ độ cong, như AutoCAD'); ok(at(V.sPt(s, h + 0.3), 9, 12.6, 1e-9), 'phần gốc không đổi'); d.undo(); d.undo(); ok(d.model[0].ctrl.length === 4, 'hoàn tác');
    d = go('EXTEND', [sp([[0, 0], [10, 20], [20, -10], [24, 20], [30, 0], [40, 30]]), ln(0, 60, 80, 60)], [[0, 40, 30]]); s = d.model[0]; ok(at(s.ctrl[6], 42.5, 37.5) && at(s.ctrl[7], 45.4375, 47.5) && at(s.ctrl[8], 48.8125, 60), 'spline nhiều nhịp: ' + JSON.stringify(s.ctrl.slice(6)));
    { const f = V.fitAcad(T4([[0, 0], [10, 15], [20, 15], [30, 0]]), {}), q = Object.assign({ ...L0, type: 'spline' }, f); d = go('EXTEND', [q, ln(-20, -10, 50, -10)], [[0, 30, 0]]); s = d.model[0]; ok(Math.abs(ends(s)[1].x - 33.591565) < 1e-5 && Math.abs(ends(s)[1].y + 10) < 1e-8 && !s.fit, 'spline qua điểm: đầu mút không cong thì kéo thẳng ' + JSON.stringify(ends(s))); }
    { const f6 = { ...L0, type: 'spline', deg: 5, knots: [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1], ctrl: T4([[0, 0], [0, 20], [10, 30], [25, 30], [30, 10], [30, 0]]) }; d = go('EXTEND', [f6, ln(-20, -30, 60, -30)], [[0, 30, 0]]); ok(d.model[0].ctrl.length === 6, 'phần kéo dài quay lại trước khi chạm biên: không đổi'); d = go('EXTEND', [f6, ln(-20, -5, 60, -5)], [[0, 30, 0]]); s = d.model[0]; ok(s.ctrl.length === 11 && Math.abs(ends(s)[1].y + 5) < 1e-8, 'spline bậc 5 ' + s.ctrl.length + JSON.stringify(ends(s))); }
    { const N = V.toNurbs ? V.toNurbs({ type: 'arc', c: P(0, 0), r: 10, a1: 0, a2: Math.PI / 2 }) : null, R = N || { deg: 2, knots: [0, 0, 0, 1, 1, 1], ctrl: T4([[10, 0], [10, 10], [0, 10]]), w: [1, Math.SQRT1_2, 1] }; d = go('EXTEND', [{ ...L0, type: 'spline', ...R }, ln(-6, -20, -6, 20)], [[0, 0, 10]]); s = d.model[0]; const q = ends(s)[1]; ok(Math.abs(q.x + 6) < 1e-8 && q.y < 9 && q.y > 7.5 && s.w && at(V.sPt(s, V.sParam(s, P(Math.SQRT1_2 * 10, Math.SQRT1_2 * 10))), 10 * Math.SQRT1_2, 10 * Math.SQRT1_2, 1e-6), 'spline có trọng số: tiếp tục cong theo cung ' + JSON.stringify(q)); }
    d = go('EXTEND', [el(), ln(-10, -30, -10, 30), el(50), ln(60, -30, 60, 30)], [[0, 0, 10], [2, 70, 0]]); ok(Math.abs(d.model[0].t2 - 2 * Math.PI / 3) < 1e-9 && Math.abs(d.model[2].t1 - 5 * Math.PI / 3) < 1e-9, 'EXTEND cung elip hai đầu');
    ok(go('EXTEND', [sp(S1), ln(33, 20, 33, -2)], [...OFF, [1, 33, 0]]).model[1].p2.y === -2, 'Edge = No extend: không tính phần kéo dài');
    d = go('EXTEND', [sp(S1), ln(33, 20, 33, -2)], [...ON, [1, 33, 0]]); ok(at(d.model[1].p2, 33, -6.6), 'đoạn thẳng tới phần kéo dài của spline'); d = go('TRIM', [sp(S1), ln(33, 20, 33, -20)], [...ON, [1, 33, -15]]); ok(d.model.length === 2 && at(d.model[1].p2, 33, -6.6), 'TRIM bằng phần kéo dài của spline');
    d = go('TRIM', [sp(S1), ln(15, 30, 15, 20)], [...ON, 'cuTting edges', (q) => [q.model[1].id], [0, 27, 5.4]]); ok(d.model.length === 2 && at(ends(d.model[0])[1], 15, 15) && at(d.model[0].ctrl[1], 5, 10), 'TRIM spline bằng phần kéo dài của đoạn thẳng');
    d = go('TRIM', [el(), ln(-10, 30, -10, 0)], [...ON, [1, -10, 28]]); ok(d.model.length === 2 && at(d.model[1].p1, -10, 5 * Math.sqrt(3)), 'TRIM bằng phần kéo dài của cung elip');
    d = go('EXTEND', [sp(S1), ln(60, -10, 50, -10)], [...ON, [0, 27, 5.4]]); ok(at(ends(d.model[0])[1], 30 + 30 * h, -10), 'spline tới phần kéo dài của đoạn thẳng');
    d = go('EXTEND', [sp(S1), sp([[40, -20], [45, -10], [42, 0], [50, 10]])], [...ON, [1, 40, -20]]); { const p = ends(d.model[1])[0], t = p.x / 30; ok(Math.abs(p.y - 60 * t * (1 - t)) < 1e-7 && Math.abs(p.x - 38.6732) < 2e-3, 'hai spline cùng kéo dài: gặp đúng chỗ'); }
    d = go('EXTEND', [{ ...L0, type: 'pline', closed: false, pts: [{ x: 0, y: 0, b: 0 }, { x: 10, y: 0, b: 0 }] }, ln(20, 5, 20, 10), ln(15, -5, 15, 5)], [...ON, 'Boundary edges', (q) => [q.model[1].id], [0, 9, 0]]); ok(at(d.model[0].pts[1], 20, 0), 'chỉ tính cạnh biên đã chọn');
    d = go('TRIM', [ln(0, 0, 100, 0), ln(30, -5, 30, 5), ln(60, -5, 60, 5)], [...OFF, 'cuTting edges', (q) => [q.model[2].id], [0, 90, 0]]); ok(at(d.model[0].p2, 60, 0), 'cuTting edges'); d = go('TRIM', [ln(0, 0, 100, 0), ln(30, -5, 30, 5), ln(60, -5, 60, 5)], ['cuTting edges', (q) => [q.model[1].id], [0, 90, 0]]); ok(at(d.model[0].p2, 30, 0), 'cạnh không chọn thì bỏ qua');
    { const e = el(), x = 7.3, l = ln(x, -20, x, 20); d = go('TRIM', [l, e], [[0, x, 15]]); ok(at(d.model[0].p2, x, 10 * Math.sqrt(1 - x * x / 400), 1e-10), 'TRIM đoạn thẳng tại elip: đúng giao điểm, không theo dây cung'); }
    go('EDGEMODE', [], [0]);
  }
  // 1.6.66: giữ Shift trong TRIM, EXTEND để làm việc của lệnh kia
  {
    console.log('— 1.6.66: Shift đổi giữa TRIM và EXTEND');
    const E = CAD.E, P = (x, y) => ({ x, y }), L0 = { layer: '0', color: 'BYLAYER' }, ln = (a, b, c, d) => ({ ...L0, type: 'line', p1: P(a, b), p2: P(c, d) });
    const go = (cmd, L, inp) => { const d = new CAD.Doc(); CAD.curDoc = d; for (const e of L) d.add(E.clone(e)); const pr = run(d, cmd, inp.map((q) => (Array.isArray(q) ? { e: d.model[q[0]], pt: P(q[1], q[2]), ...(q[3] ? { shift: true } : {}) } : typeof q === 'function' ? q(d) : q))); return Object.assign(d, { pr }); }, S = [ln(0, 0, 50, 0), ln(30, -5, 30, 5), ln(80, -5, 80, 5)];
    let d = go('TRIM', S, [[0, 45, 0, 1]]); ok(d.model.length === 3 && d.model[0].p2.x === 80, 'TRIM + Shift: kéo dài'); d.undo(); ok(d.model[0].p2.x === 50, 'hoàn tác');
    d = go('EXTEND', S, [[0, 45, 0, 1]]); ok(d.model[0].p2.x === 30, 'EXTEND + Shift: cắt'); d = go('TRIM', S, [[0, 45, 0, 1], [0, 75, 0]]); ok(d.model[0].p2.x === 30, 'kéo dài rồi cắt trong cùng lệnh'); d = go('EXTEND', S, [[0, 45, 0, 1], [0, 25, 0]]); ok(d.model[0].p2.x === 80 || d.model[0].p2.x === 30, 'cắt rồi kéo dài');
    d = go('TRIM', S, ['cuTting edges', (q) => [q.model[1].id], [0, 45, 0, 1]]); ok(d.model[0].p2.x === 50 && /không giao/.test(d.pr[d.pr.length - 1]), 'Shift dùng chung các cạnh đã chọn'); d = go('EXTEND', S, ['Boundary edges', (q) => [q.model[2].id], [0, 45, 0, 1]]); ok(d.model[0].p2.x === 50, 'EXTEND + Shift: chỉ cắt bằng cạnh đã chọn'); d = go('TRIM', S, ['cuTting edges', (q) => [q.model[2].id], [0, 45, 0]]); ok(d.model.length === 3, 'TRIM: không giao cạnh đã chọn thì giữ nguyên'); d = go('TRIM', [S[0]], [[0, 45, 0]]); ok(d.model.length === 0, 'chế độ nhanh: không có cạnh cắt thì xoá');
    d = go('EXTEND', [ln(30, 20, 30, 30), ln(0, 0, 50, 0)], ['Edge', 'Extend', [1, 45, 0, 1], 'Edge', 'No extend']); ok(d.model[1].p2.x === 30, 'Shift cùng Edge = Extend');
    const q = CAD.Commands.COMMANDS.TRIM.fn({ doc: d, print() {}, ui: null }).next().value; ok(q.filter({ type: 'circle' }) && !q.swap.filter({ type: 'circle' }) && q.swap.filter(S[0]), 'giữ Shift trong TRIM: bỏ qua đường tròn, vì không kéo dài được');
  }
  // 1.6.67: TRIM, EXTEND nhiều đối tượng bằng đường rào, cửa sổ (số liệu đo từ AutoCAD 2027)
  {
    console.log('— 1.6.67: Fence, Crossing trong TRIM, EXTEND');
    const E = CAD.E, G = CAD.G, V = CAD.Curves, P = (x, y) => ({ x, y }), L0 = { layer: '0', color: 'BYLAYER' }, ln = (a, b, c, d, x) => ({ ...L0, type: 'line', p1: P(a, b), p2: P(c, d), ...x }), r4 = (v) => +v.toFixed(4);
    const sh = (e) => (e.type === 'line' ? [e.p1.x, e.p1.y, e.p2.x, e.p2.y] : e.type === 'arc' ? ['A', e.r, e.a1, e.a2] : [e.type]).map((v) => (typeof v === 'number' ? r4(v) : v)).join(' '), go = (cmd, L, inp, f) => { const d = new CAD.Doc(); CAD.curDoc = d; if (f) f(d); for (const e of L) d.add(E.clone(e)); d.pr = run(d, cmd, inp.map((q) => (typeof q === 'function' ? q(d) : q))); return d; };
    const T = (m, cmd, L, inp, want) => { const d = go(cmd, L, inp), got = d.model.map(sh).sort().join(' | '); ok(got === want.slice().sort().join(' | '), m + ': ' + got); return d; }, pick = (...i) => (d) => i.map((k) => d.model[k].id);
    const H = [10, 20, 30].map((y) => ln(0, y, 100, y)), K = [ln(30, 0, 30, 40), ln(60, 0, 60, 40)], KS = ['30 0 30 40', '60 0 60 40'], CE = ['cuTting edges', pick(3, 4)];
    let d = T('rào cắt hai hàng', 'TRIM', [...H, ...K], [...CE, 'Fence', P(45, 5), P(45, 25), null], ['0 10 30 10', '60 10 100 10', '0 20 30 20', '60 20 100 20', '0 30 100 30', ...KS]); d.undo(); ok(d.model.length === 5 && d.model[0].p2.x === 100 && d.model[1].p2.x === 100, 'hoàn tác cả lượt một lần');
    T('một hàng bị rào hai lần', 'TRIM', [...H, ...K], [...CE, 'Fence', P(10, 5), P(10, 15), P(80, 15), P(80, 5), null], ['30 10 60 10', '0 20 100 20', '0 30 100 30', ...KS]);
    T('bỏ điểm rào vừa đặt', 'TRIM', [...H, ...K], [...CE, 'Fence', P(45, 5), P(45, 35), 'Undo', P(45, 15), null], ['0 10 30 10', '60 10 100 10', '0 20 100 20', '0 30 100 30', ...KS]);
    T('cửa sổ giữa hai cạnh cắt', 'TRIM', [...H, ...K], [...CE, 'Crossing', P(40, 5), P(50, 25)], ['0 10 30 10', '60 10 100 10', '0 20 30 20', '60 20 100 20', '0 30 100 30', ...KS]); T('cửa sổ trùm qua cạnh cắt', 'TRIM', [...H, ...K], [...CE, 'Crossing', P(10, 5), P(50, 25)], ['60 10 100 10', '60 20 100 20', '0 30 100 30', ...KS]); T('cùng cửa sổ, bấm từ góc kia', 'TRIM', [H[0], ...K], ['cuTting edges', pick(1, 2), 'Crossing', P(50, 25), P(10, 5)], ['0 10 30 10', '60 10 100 10', ...KS]); T('cửa sổ kéo từ phải', 'TRIM', [H[0], ...K], ['cuTting edges', pick(1, 2), 'Crossing', P(70, 25), P(40, 5)], ['0 10 30 10', ...KS]); T('cửa sổ kéo từ trái', 'TRIM', [H[0], ...K], ['cuTting edges', pick(1, 2), 'Crossing', P(40, 5), P(70, 25)], ['0 10 30 10', '60 10 100 10', ...KS]); T('cửa sổ chứa đầu mút', 'TRIM', [...H, ...K], [...CE, 'Crossing', P(80, 15), P(110, 25)], ['0 10 100 10', '0 20 60 20', '0 30 100 30', ...KS]);
    T('chế độ nhanh, hai điểm ở chỗ trống', 'TRIM', [...H, ...K], [{ blank: P(10, 5) }, P(50, 25)], ['30 10 100 10', '0 20 30 20', '60 20 100 20', '0 30 100 30', '30 0 30 10', '30 20 30 40', '60 0 60 40']); T('chế độ nhanh: không giao thì xoá', 'TRIM', [ln(0, 10, 100, 10), ln(0, 20, 100, 20)], ['Crossing', P(40, 5), P(50, 15)], ['0 20 100 20']);
    T('đường tròn', 'TRIM', [{ ...L0, type: 'circle', c: P(50, 20), r: 15 }, { ...L0, type: 'circle', c: P(50, 20), r: 5 }, ln(0, 20, 100, 20)], ['cuTting edges', pick(2), 'Fence', P(50, 10), P(50, 38), null], ['A 15 3.1416 0', 'A 5 0 3.1416', '0 20 100 20'].map((s) => s));
    const X = [10, 20, 30].map((y) => ln(0, y, 50, y)), B = [ln(80, 0, 80, 40), ln(-20, 0, -20, 40)], BS = ['80 0 80 40', '-20 0 -20 40'], BE = ['Boundary edges', pick(3, 4)];
    d = T('rào kéo dài ba hàng', 'EXTEND', [...X, ...B], [...BE, 'Fence', P(45, 5), P(45, 35), null], ['0 10 80 10', '0 20 80 20', '0 30 80 30', ...BS]); d.undo(); ok(d.model.slice(0, 3).every((e) => e.p2.x === 50), 'hoàn tác kéo dài'); T('cửa sổ kéo dài', 'EXTEND', [...X, ...B], [...BE, 'Crossing', P(40, 5), P(45, 25)], ['0 10 80 10', '0 20 80 20', '0 30 50 30', ...BS]);
    d = T('cửa sổ chứa trọn: không cắt qua viền thì thôi', 'EXTEND', [...X, ...B], [...BE, 'Crossing', P(-5, 5), P(60, 25)], ['0 10 50 10', '0 20 50 20', '0 30 50 30', ...BS]); T('rào hai lần gần cùng đầu: kéo một lần', 'EXTEND', [ln(0, 10, 50, 10), ln(80, 0, 80, 40), ln(100, 0, 100, 40)], ['Fence', P(45, 5), P(45, 15), P(48, 15), P(48, 5), null], ['0 10 80 10', '80 0 80 40', '100 0 100 40']); T('rào hai đầu', 'EXTEND', [ln(0, 10, 50, 10), ...B], ['Fence', P(45, 5), P(45, 15), P(5, 15), P(5, 5), null], ['-20 10 80 10', ...BS]);
    T('Shift: rào trong TRIM thành kéo dài', 'TRIM', [...X, ...B], ['cuTting edges', pick(3, 4), { blank: P(45, 5), shift: true }, P(45, 25)], ['0 10 80 10', '0 20 80 20', '0 30 50 30', ...BS]);
    { const d = go('EXTEND', [X[0], ...B.map((e) => ({ ...e, p1: P(500, 0), p2: P(500, 1) }))], ['Fence', P(45, 5), P(45, 15), null]); const l = d.undo(); ok(d.model[0].p2.x === 50 && l == null, 'không kéo dài được gì thì không ghi bước hoàn tác'); }
    { const d = go('TRIM', [...H.slice(0, 2).map((e, i) => (i ? { ...e, layer: 'KHOA' } : e)), ...K], ['Fence', P(45, 5), P(45, 25), null], (q) => { q.ensureLayer('KHOA'); q.layer('KHOA').locked = true; q.layer('KHOA').lock = true; }); ok(d.model.filter((e) => e.layer === 'KHOA').length === 1 && d.model.find((e) => e.layer === 'KHOA').p2.x === 100 && d.model.length === 5, 'layer khoá: bỏ qua'); }
    { const s = { ...L0, type: 'spline', deg: 3, knots: [0, 0, 0, 0, 1, 1, 1, 1], ctrl: [P(0, 0), P(10, 20), P(20, 20), P(30, 0)] }, e = { ...L0, type: 'ellipse', c: P(60, 0), maj: P(20, 0), ratio: 0.5, t1: 0, t2: 2 * Math.PI }, d = go('TRIM', [s, e, ln(-10, 5, 100, 5)], ['cuTting edges', pick(2), 'Fence', P(15, 30), P(15, 7), P(60, 7), P(60, 30), null]); const a = d.model.find((x) => x.type === 'ellipse'), S2 = d.model.filter((x) => x.type === 'spline'); ok(S2.length === 2 && S2.every((x) => V.sSamples(x).pts.every((p) => p.y < 5 + 1e-6)) && a && !V.eFull(a) && V.ePts(a, 64).every((p) => p.y < 5 + 1e-6), 'spline, elip'); }
  }
  // 1.6.68: OVERKILL ghép spline nằm trên nhau (AutoCAD 2027 không gộp spline)
  {
    console.log('— 1.6.68: OVERKILL ghép spline');
    const E = CAD.E, G = CAD.G, V = CAD.Curves, K = CAD.Overkill, P = (x, y) => ({ x, y }), T4 = (c) => c.map((q) => P(...q)), L0 = { type: 'spline', layer: '0', color: 'BYLAYER' };
    const S0 = { ...L0, deg: 3, knots: [0, 0, 0, 0, 1, 2, 3, 3, 3, 3], ctrl: T4([[0, 0], [10, 20], [20, 20], [30, 0], [40, -20], [50, 0]]) }, sub = (s, a, b, x) => ({ ...L0, ...V.subSpline(s, a, b), ...x }), rev = (s) => V.reverseSpline(E.clone(s));
    const go = (L, o) => { const d = new CAD.Doc(); CAD.curDoc = d; for (const e of L) d.add(E.clone(e)); const r = K.run([...d.model], o, d); K.apply(d, r); d.r = r; return d; }, dev = (s, t) => { let m = 0; for (const [a, b] of [[s, t], [t, s]]) { const [u, v] = V.sDom(a); for (let i = 0; i <= 200; i++) { const p = V.sPt(a, u + (v - u) * i / 200); m = Math.max(m, G.dist(p, V.project(b, p))); } } return m; };
    const one = (m, L, ref, n, o) => { const d = go(L, o), s = d.model[0], e = d.model.length === 1 ? dev(s, ref) : 9; ok(d.model.length === 1 && e < 2e-6 && (n == null || s.ctrl.length === n), `${m}: còn ${d.model.length}, lệch ${e}, ${s.ctrl.length} đỉnh`); return d; };
    let d = one('chồng một phần: ra đúng đường gốc', [sub(S0, 0, 1.93), sub(S0, 0.9, 3)], S0, 6); ok(d.model[0].id === 1 && d.r.over === 1 && G.eq(d.model[0].ctrl[2], P(20, 20), 1e-5), 'giữ đối tượng đầu, đỉnh điều khiển như gốc');
    one('vẽ ngược chiều', [sub(S0, 0, 1.93), rev(sub(S0, 0.9, 3))], S0, 6); one('đối tượng sau nằm trước', [sub(S0, 0.9, 3), sub(S0, 0, 1.93)], S0, 6); one('nằm trọn', [sub(S0, 1.1, 1.8), S0], S0, 6); one('ba khúc', [sub(S0, 0, 1.2), sub(S0, 2.1, 3), sub(S0, 0.8, 2.4)], S0, 6);
    one('nối tiếp cùng đường', [sub(S0, 0, 1.55), sub(S0, 1.55, 3)], S0, 6); one('nối tiếp đúng chỗ có nút', [sub(S0, 0, 1), sub(S0, 1, 3)], S0, 6); ok(go([sub(S0, 0, 1.55), sub(S0, 1.55, 3)], { end: false }).model.length === 2, 'tắt gộp nối tiếp'); ok(go([sub(S0, 0, 1.93), sub(S0, 0.9, 3)], { part: false }).model.length === 2 && go([sub(S0, 1.1, 1.8), S0], { part: false }).model.length === 2, 'tắt gộp chồng một phần');
    { const s = E.clone(S0); s.knots = s.knots.map((x) => x * 7 + 3); one('tham số khác nhau', [sub(S0, 0, 1.93), sub(s, 3 + 7 * 0.9, 24)], S0, 6); }
    { const kinked = { ...L0, deg: 3, knots: [0, 0, 0, 0, 1, 1, 1, 1], ctrl: T4([[50, 0], [60, 20], [70, 0], [80, 5]]) }, corner = { ...kinked, ctrl: T4([[50, 0], [50, 30], [70, 0], [80, 5]]) }; ok(go([S0, kinked]).model.length === 2 && go([S0, corner]).model.length === 2, 'chạm đầu mà khác đường: giữ cả hai'); }
    ok(go([S0, { ...E.clone(S0), ctrl: S0.ctrl.map((q) => P(q.x, q.y + 0.01)) }]).model.length === 2 && go([S0, { ...E.clone(S0), ctrl: S0.ctrl.map((q) => P(q.x, q.y + 0.01)) }], { tol: 0.05 }).model.length === 1, 'lệch hơn dung sai thì giữ, trong dung sai thì gộp'); ok(go([sub(S0, 0, 1.93), sub(S0, 0.9, 3, { layer: 'A' })]).model.length === 2 && go([sub(S0, 0, 1.93), sub(S0, 0.9, 3, { layer: 'A' })], { ignore: ['LAyer'] }).model.length === 1, 'khác layer');
    { const R = { ...L0, deg: 2, knots: [0, 0, 0, 1, 1, 2, 2, 2], ctrl: T4([[10, 0], [10, 10], [0, 10], [-10, 10], [-10, 0]]), w: [1, Math.SQRT1_2, 1, Math.SQRT1_2, 1] }; one('có trọng số (nửa đường tròn)', [sub(R, 0, 1.4), sub(R, 0.7, 2)], R, 5); one('có trọng số, vẽ ngược', [rev(sub(R, 0, 1.4)), sub(R, 0.7, 2)], R); }
    { const C = { ...L0, deg: 3, knots: [0, 0, 0, 0, 1, 2, 3, 4, 4, 4, 4], ctrl: T4([[0, 0], [10, 10], [30, 10], [30, -20], [0, -20], [-10, -10], [0, 0]]) }; const x = go([sub(C, 0, 2.6), rev(sub(C, 1.7, 4))]); ok(x.model.length === 1 && dev(x.model[0], C) < 2e-6 && V.sClosedGeom(x.model[0]), 'hai khúc phủ kín vòng'); const y = go([sub(C, 0.5, 3.5), { ...L0, ...V.subSpline(C, 3.2, 4) }, { ...L0, ...V.subSpline(C, 0, 0.8) }]); ok(y.model.length === 1 && dev(y.model[0], C) < 2e-6, 'ba khúc quanh vòng: ' + y.model.length); }
    { const f = { ...L0, ...V.fitAcad(T4([[0, 0], [10, 15], [20, 15], [30, 0]]), {}) }, a = E.clone(f), [u, v] = V.sDom(f); one('spline qua điểm và khúc cắt ra', [f, sub(f, u + 5, v - 4)], f); const e = one('hai khúc của spline qua điểm', [sub(f, u, v * 0.7), sub(f, v * 0.4, v)], a); ok(!e.model[0].fit, 'không còn điểm đi qua cũ'); }
    { const d = new CAD.Doc(); CAD.curDoc = d; for (const e of [sub(S0, 0, 1.93), sub(S0, 0.9, 3)]) d.add(e); run(d, '-OVERKILL', [[1, 2], 'Done']); ok(d.model.length === 1, 'lệnh -OVERKILL'); d.undo(); ok(d.model.length === 2, 'hoàn tác'); }
    { let s = 5; const r = () => (s = s * 16807 % 2147483647) / 2147483647, L = []; for (let i = 0; i < 400; i++) { const x = r() * 300, y = r() * 300, q = { ...E.clone(S0), ctrl: S0.ctrl.map((c) => P(c.x + x, c.y + y)) }; L.push(sub(q, 0, 1.9), sub(q, 1.1, 3)); } const t = Date.now(), x = go(L); ok(x.model.length === 400 && Date.now() - t < 20000, `800 khúc đan nhau: ${x.model.length} đường, ${Date.now() - t} ms`); console.log('  ', Date.now() - t, 'ms'); }
  }
  // 1.6.69: dựng hình bao, đỉnh GPU cùng luồng đọc tệp
  {
    console.log('— 1.6.69: dựng hình GPU cùng luồng đọc tệp');
    const E = CAD.E, P = (x, y) => ({ x, y }), Geo = CAD.Geo, GL = CAD.GL, A = { layer: '0', color: 'BYLAYER', lt: 'BYLAYER', lw: -1 }, d = new CAD.Doc(); CAD.curDoc = d; const add = (o) => d.add({ ...A, ...o }), sq = (x, y, s) => [P(x, y), P(x + s, y), P(x + s, y + s), P(x, y + s)].map((p) => ({ ...p, b: 0 }));
    ctx.OffscreenCanvas = class { getContext() { return { measureText: (s) => ({ width: [...s].reduce((a, c) => a + 9 + c.charCodeAt(0) % 7, 0) }) }; } };
    d.layers.push({ name: 'TAT', color: 3, lt: 'CONTINUOUS', lw: -3, on: false, frozen: false, locked: false, plot: true }); d.blockVer = 1; d.blocks.B = { name: 'B', base: P(0, 0), ents: [{ ...A, type: 'line', p1: P(0, 0), p2: P(4, 3) }, { ...A, type: 'circle', c: P(1, 1), r: 2, color: 'BYBLOCK' }, { ...A, type: 'hatch', pat: 'SOLID', scale: 1, ang: 0, loops: [sq(0, 0, 3)] }, { ...A, type: 'text', p: P(0, 0), h: 1, rot: 0, text: 'kB' }] };
    for (let i = 0; i < 700; i++) {
      const x = (i % 30) * 12, y = Math.floor(i / 30) * 12, k = i % 10; if (k === 0) add({ type: 'line', p1: P(x, y), p2: P(x + 5, y + 3), layer: i % 3 ? '0' : 'TAT' }); else if (k === 1) add({ type: 'circle', c: P(x, y), r: 3, color: 1 + i % 5 }); else if (k === 2) add({ type: 'text', p: P(x, y), h: 2, rot: 0.1, text: 'Ab' + i }); else if (k === 3) add({ type: 'insert', name: 'B', p: P(x, y), sx: 1, sy: i % 20 === 3 ? 2 : 1, rot: 0.4 }); else if (k === 4) add({ type: 'hatch', pat: 'ANSI31', scale: 1, ang: 0, loops: [sq(x, y, 8)] });
      else if (k === 5) add({ type: 'hatch', pat: 'SOLID', scale: 1, ang: 0, loops: [sq(x, y, 8)], grad: { name: 'LINEAR', c1: '#ff0000', c2: '#0000ff', ang: 0 } }); else if (k === 6) add({ type: 'dim', dt: 'linear', p1: P(x, y), p2: P(x + 9, y), p3: P(x, y + 5), rot: 0 }); else if (k === 7) add({ type: 'image', path: 'a.png', p: P(x, y), u: P(0.1, 0), v: P(0, 0.1), px: P(50, 40), fl: 7 }); else if (k === 8) add({ type: 'pline', closed: true, pts: sq(x, y, 6).map((q, j) => ({ ...q, b: j ? 0 : 0.5, ...(i % 20 === 8 ? { w0: 1, w1: 0.5 } : {}) })) }); else add({ type: 'point', p: P(x, y) });
    }
    const cap = { fill: {}, img: {}, cross: {}, dashW: {}, txt: {} }, mk = () => { const g = new GL.GLLayer(null, true); Object.assign(g, cap, { ok: true, atlas: new GL.VAtlas(), finish: function* (j) { this.job = j; }, endBuild(j) { this.end = j; } }); for (const c of 'Abk0123456789.,B∅ØR°') g.atlas.glyph(c); return g; };
    const real = (g) => { const at = g.atlas; const f = at.glyph.bind(at); at.glyph = (c) => { const q = f(c); if (q && q.u1 > 2 && !q.real) { const k = q.u0 / 4; Object.assign(q, { u0: k / 512, v0: 0.25, u1: (k + 0.75) / 512, v1: 0.5, real: true }); } return q; }; for (const c of 'Abk0123456789.,B∅ØR°') { const q = at.map.get(c); const k = q.u0 / 4; Object.assign(q, { u0: k / 512, v0: 0.25, u1: (k + 0.75) / 512, v1: 0.5, real: true }); } return g; };
    const dump = (j) => { const o = {}; for (const s of [...j.bk.styles.values(), ...j.bk.tstyles.values()]) if (s.n) { const v = []; for (const c of s.chunks) for (let i = 0; i < c.n; i++) v.push(c.f[i]); o[s.key] = [s.n, s.stride, s.kind, s.color, s.x0, s.z, s.ly, s.run, s.src && s.src.key, s.src && typeof s.src.make, v]; } const at = new Map(j.arr.map((e, i) => [e, i])); return { o: JSON.stringify(o), rec: JSON.stringify(j.arr.map((e) => [(j.bk.rec.get(e) || []).map((x) => [x[0].key, x[1], x[2], x[4], x[5]]), j.zOf.get(e)])), rest: JSON.stringify(j.rest.map((e) => at.get(e))), cnt: JSON.stringify(Object.entries(j.bk.cnt).sort()), hz: j.hz, hs: j.bk.hsegOf(), v: Object.values(o).reduce((a, x) => a + x[0], 0) }; };
    CAD.Image.setLoader(() => new Promise(() => {}), null); const g1 = real(mk()), ix = CAD.Spatial.indexOf(d, d.model), j1 = g1.beginBuild(d, d.model, 2, ix); j1.fin = { next: () => ({ done: true }) }; g1.stepBuild(j1, Infinity); const D1 = dump(j1); ok(D1.v > 5000 && j1.bk.tstyles.size > 0 && [...j1.bk.styles.values()].some((s) => s.kind === 'tex'), 'dựng một mạch: ' + D1.v + ' đỉnh');
    const meta = JSON.stringify({ layers: d.layers, curLayer: '0', dimStyle: d.dimStyle, ltscale: 1, nextId: d.nextId, layouts: [], space: 'MODEL', syms: d.syms, blockNames: ['B'], lts: {}, nModel: d.model.length });
    /** Luồng nền giả: việc xếp hàng, dữ liệu chép qua structuredClone như giữa hai luồng thật. far: số việc luồng nền làm trước mỗi lát của luồng chính */
    const play = (far, near, hook) => {
      const q = [], back = [], srv = Geo.serve({ model: JSON.parse(JSON.stringify(d.model)), blocks: JSON.parse(JSON.stringify(d.blocks)) }, meta), p = new Geo.Pair({ postMessage: (m) => q.push(structuredClone(m)) }), g = real(mk()); CAD.curDoc = d; p.begin(JSON.parse(meta)); let n = 0, fin = null;
      while (n++ < 5000 && !p.dead) {
        const c0 = CAD.curDoc; for (let i = 0; i < far && q.length; i++) srv(q.shift(), (m, tr) => back.push(structuredClone(m, { transfer: tr || [] }))); CAD.curDoc = c0; while (back.length) p.on(back.shift()); if (hook) hook(p);
        if (p.st === 'boxed') p.bake(d, g, 2); if (p.st === 'done') { fin = fin || p.finisher(d, ix); if (fin(0)) break; } else if (near) p.work(d, 0);
      } return { p, g };
    };
    for (const [f, n, m] of [[1, 1, 'hai luồng cùng làm'], [50, 0, 'luồng nền làm hết'], [6, 1, 'luồng nền nhanh hơn']]) { const { p, g } = play(f, n), D2 = g.end && dump(g.end); ok(D2 && Object.keys(D1).every((k) => D1[k] === D2[k]), `${m}: ghép trùng từng đỉnh` + (D2 ? Object.keys(D1).filter((k) => D1[k] !== D2[k]) : ' hỏng ' + p.why)); ok(g.stats.far > 0 && (n ? g.stats.far < 1 : g.stats.far === 1), `${m}: phần của luồng nền ${g.stats.far}`); if (n && f === 1) { const bx = d.model.every((e, i) => { const b = E.bbox(e, d); return [b.minx, b.miny, b.maxx, b.maxy].every((x, k) => x === p.bb[i * 4 + k]); }); ok(bx, 'hình bao trùng'); const d2 = new CAD.Doc(); d2.model = d.model; d2.layers = d.layers; d2.blocks = d.blocks; const i2 = CAD.Spatial.lazyIndex(d2, d2.model); i2.pre = p.bb; const bb = E.bbox; let calls = 0; E.bbox = (...x) => { calls++; return bb(...x); }; try { i2.prime(Infinity); } finally { E.bbox = bb; } ok(calls === 0 && !i2.pre && JSON.stringify(i2.query({ minx: 0, miny: 0, maxx: 40, maxy: 40 }).map((e) => (e.e || e).id)) === JSON.stringify(ix.query({ minx: 0, miny: 0, maxx: 40, maxy: 40 }).map((e) => (e.e || e).id)), 'chỉ mục dùng hình bao tính sẵn'); } }
    { const w0 = console.warn; console.warn = () => {}; try { let a = play(1, 1, (p) => { if (p.st === 'bake' && p.left < 20) p.on({ t: 'gerr', msg: 'thử' }); }); ok(a.p.dead && a.p.why === 'thử' && !a.g.end, 'luồng nền lỗi: bỏ, không ghép dở'); a = play(1, 1, (p) => { if (p.g) p.g.atlas.glyph = () => null; }); ok(a.p.dead && !a.g.end, 'atlas chữ đầy: bỏ'); a = play(1, 1, (p) => { p.t -= 40000; }); ok(a.p.late() || a.g.end, 'nhận ra luồng nền treo'); } finally { console.warn = w0; } }
    CAD.Image.setLoader(null, null); CAD.SHX.setLoader(null, null); delete ctx.OffscreenCanvas;
  }
  // 1.6.70: rút ngắn khâu đọc tệp lớn
  {
    console.log('— 1.6.70: đọc tệp lớn nhanh hơn');
    const P = (x, y) => ({ x, y }), A = { layer: '0', color: 'BYLAYER', lt: 'BYLAYER', lw: -1 }, d = new CAD.Doc(); CAD.curDoc = d;
    const names = ['A', 'BC', 'DEF', 'GHIJ', 'KLMNO', 'PQRSTU', 'VWXYZ12', 'ĐƯỜNG_ỐNG'.slice(0, 8), 'LỚP DÀI 9', 'TÊN LỚP DÀI HƠN NHIỀU']; for (const n of names) d.layers.push({ name: n, color: 3, lt: 'CONTINUOUS', lw: -3, on: true, frozen: false, locked: false, plot: true });
    names.forEach((n, i) => { d.add({ ...A, type: 'line', p1: P(i, 0), p2: P(i, 5), layer: n, color: i % 2 ? 1 + i : '#1234ab', lw: i % 3 ? 0.25 : -1, ...(i % 4 ? {} : { lts: 2.5, tr: 40 }) }); d.add({ ...A, type: 'text', p: P(i, 9), h: 1, rot: 0, text: n, layer: n }); });
    d.blockVer = 1; d.blocks.CUA = { name: 'CUA', base: P(0, 0), ents: [{ ...A, type: 'line', p1: P(0, 0), p2: P(10, 0), bk: 'a' }, { ...A, type: 'line', p1: P(10, 0), p2: P(10, 5), bk: 'b' }], dyn: { vis: { name: 'Kiểu', states: [{ name: 'Đủ', hide: [] }, { name: 'Một', hide: ['b'] }] } } }; d.add({ ...A, type: 'insert', name: 'CUA', p: P(30, 0), sx: 1, sy: 1, rot: 0, dyn: { vis: 'Một' } });
    const by = new Uint8Array(CAD.DWG.write(d, { version: 'AC1032' })), C = CAD.DWG.container18(by), lazy = (k) => typeof (Object.getOwnPropertyDescriptor(C, k) || {}).get === 'function';
    ok(['header', 'classes', 'handles', 'objects'].every(lazy), 'mở vỏ tệp: chưa giải nén phần nào'); const ob = C.objects; ok(!lazy('objects') && lazy('header') && ob === C.objects && ob.length > 100 && Buffer.compare(Buffer.from(ob), Buffer.from(C.read('AcDb:AcDbObjects'))) === 0, 'giải nén phần được hỏi, một lần');
    const r = CAD.DWG.parse(by), O = new Map((r.dynObjs || []).map((o) => [o.g.find((q) => q[0] === 5)[1], o])), dic = [...O.values()].filter((o) => o.type === 'DICTIONARY'); ok(dic.length > 0, 'từ điển của khối động còn đủ: ' + dic.length);
    const root = dic.find((o) => /^0*$/.test(o.g.find((q) => q[0] === 330)[1])), rh = root && root.g.find((q) => q[0] === 5)[1]; ok(!root || dic.filter((o) => o.g.find((q) => q[0] === 330)[1] === rh).every((o) => o.g.some((q) => q[0] === 350 && O.has(q[1]))), 'từ điển chung không dẫn tới dữ liệu cần dùng: không chuyển sang');
    const e2 = new CAD.Doc(); CAD.curDoc = e2; CAD.DXF.load(e2, by); const L2 = e2.model.filter((e) => e.type === 'line'), T2 = e2.model.filter((e) => e.type === 'text'); ok(names.every((n, i) => L2[i].layer === n && T2[i].text === n), 'tên 1–21 ký tự đọc đúng'); ok(names.every((n, i) => L2[i].color === (i % 2 ? 1 + i : '#1234ab') && L2[i].lw === (i % 3 ? 0.25 : -1) && (L2[i].lts || 1) === (i % 4 ? 1 : 2.5) && (L2[i].tr || 0) === (i % 4 ? 0 : 40)), 'màu, bề dày, tỉ lệ nét, độ trong suốt đọc đúng');
    ok((e2.model.find((e) => e.type === 'insert').dyn || {}).vis === 'Một', 'giá trị khối động đọc đúng');
    // dò đường bao nhiều lần liên tiếp: nét của từng đối tượng chỉ tính một lần, kết quả như cũ
    const D = new CAD.Doc(); CAD.curDoc = D; D.blockVer = 1; D.blocks.K = { name: 'K', base: P(0, 0), ents: [{ ...A, type: 'line', p1: P(0, 0), p2: P(20, 0) }, { ...A, type: 'line', p1: P(20, 0), p2: P(20, 20) }, { ...A, type: 'line', p1: P(20, 20), p2: P(0, 20) }, { ...A, type: 'line', p1: P(0, 20), p2: P(0, 0) }, { ...A, type: 'circle', c: P(10, 10), r: 3 }] }; const ins = D.add({ ...A, type: 'insert', name: 'K', p: P(0, 0), sx: 1, sy: 1, rot: 0 });
    const h = { ...A, id: 999, type: 'hatch', pat: 'SOLID', scale: 1, ang: 0, loops: [[P(0, 0), P(20, 0), P(20, 20), P(0, 20)].map((p) => ({ ...p, b: 0 }))], assoc: { seeds: [P(3, 3)], outer: [[ins.id]], src: [ins.id], sel: [], gap: 0.5 } }, by1 = new Map([[ins.id, ins]]), pr = CAD.E.prims; let n = 0; CAD.E.prims = (e, ...x) => { if (e === ins) n++; return pr(e, ...x); };
    let k = false; try { k = CAD.Hatch.fillIslands(h, by1, D); } finally { CAD.E.prims = pr; } ok(k && h.assoc.seeds.some((q) => q.rm) && n <= 3, 'lấp đảo, nối khe: liên kết đúng, đối tượng biên bung ' + n + ' lần');
  }
  // 1.6.71: hiện dần bản vẽ trong lúc đọc
  {
    console.log('— 1.6.71: hiện dần bản vẽ trong lúc đọc');
    const P = (x, y) => ({ x, y }), A = { layer: '0', color: 'BYLAYER', lt: 'BYLAYER', lw: -1 }, d = new CAD.Doc(); CAD.curDoc = d; const lay = (name, color, o) => d.layers.push({ name, color, lt: 'CONTINUOUS', lw: -3, on: true, frozen: false, locked: false, plot: true, ...o }); lay('DO', 1); lay('TAT', 3, { on: false }); lay('BANG', 3, { frozen: true });
    const run = (L) => { const S = []; let o = null; const m = new CAD.Peek.Maker(d, (F, q) => { o = q; for (let i = 0; i < F.length; i += 5) S.push([F[i] + q.x, F[i + 1] + q.y, F[i + 2] + q.x, F[i + 3] + q.y, F[i + 4]]); }); for (const e of L) m.add(e); m.flush(); return S; }, near = (a, b) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < 1e-3);
    { const S = run([{ ...A, type: 'line', p1: P(5e6, 5e6), p2: P(5e6 + 3, 5e6 + 4), layer: 'DO' }, { ...A, type: 'line', p1: P(5e6 + 1, 5e6), p2: P(5e6 + 2, 5e6), color: '#102030' }, { ...A, type: 'line', p1: P(0, 0), p2: P(1, 1), layer: 'TAT' }, { ...A, type: 'line', p1: P(0, 0), p2: P(1, 1), layer: 'BANG' }]); ok(S.length === 2 && near(S[0], [5e6, 5e6, 5e6 + 3, 5e6 + 4, 0xff0000]) && near(S[1], [5e6 + 1, 5e6, 5e6 + 2, 5e6, 0x102030]), 'đoạn thẳng: toạ độ lớn vẫn đúng, màu theo layer, bỏ layer tắt và đóng băng'); }
    d.blockVer = 1; d.blocks.B = { name: 'B', base: P(1, 0), ents: [{ ...A, type: 'line', p1: P(1, 0), p2: P(2, 0) }, { ...A, type: 'line', p1: P(1, 0), p2: P(1, 1), color: 'BYBLOCK' }, { ...A, type: 'line', p1: P(1, 0), p2: P(3, 0), layer: 'DO' }, { ...A, type: 'line', p1: P(1, 0), p2: P(3, 0), layer: 'TAT' }] }; d.blocks.N = { name: 'N', base: P(0, 0), ents: [{ ...A, type: 'insert', name: 'B', p: P(10, 0), sx: 1, sy: 1, rot: 0, color: 5 }] };
    { const S = run([{ ...A, type: 'insert', name: 'B', p: P(100, 50), sx: 2, sy: 2, rot: Math.PI / 2, color: 3 }]); ok(S.length === 3 && near(S[0], [100, 50, 100, 52, 0xffffff]) && near(S[1], [100, 50, 98, 50, 0x00ff00]) && near(S[2], [100, 50, 100, 54, 0xff0000]), 'khối: đúng chỗ, xoay, tỉ lệ, màu theo khối và theo layer'); }
    { const S = run([{ ...A, type: 'insert', name: 'N', p: P(0, 7), sx: 1, sy: 1, rot: 0 }]); ok(S.length === 3 && near(S[1], [10, 7, 10, 8, 0x0000ff]), 'khối lồng khối'); }
    { d.blocks.VONG = { name: 'VONG', base: P(0, 0), ents: [{ ...A, type: 'insert', name: 'VONG', p: P(1, 0), sx: 1, sy: 1, rot: 0 }] }; ok(run([{ ...A, type: 'insert', name: 'VONG', p: P(0, 0), sx: 1, sy: 1, rot: 0 }, { ...A, type: 'insert', name: 'KHONGCO', p: P(0, 0), sx: 1, sy: 1, rot: 0 }]).length === 0, 'khối tự chứa nó, khối thiếu: bỏ qua'); }
    { const L = [{ ...A, type: 'circle', c: P(0, 0), r: 5 }, { ...A, type: 'arc', c: P(0, 0), r: 5, a1: 6, a2: 1 }, { ...A, type: 'ellipse', c: P(0, 0), maj: P(0, 5), ratio: 0.5, t1: 0, t2: Math.PI * 2 }], on = run(L).every((s) => Math.hypot(s[0], s[1]) < 5.001 && Math.hypot(s[2], s[3]) < 5.001); ok(on && near(run([L[1]])[0].slice(0, 2), [5 * Math.cos(6), 5 * Math.sin(6)]) && near(run([L[2]])[0].slice(0, 2), [0, 5]), 'đường tròn, cung, elip'); }
    { const pts = []; for (let i = 0; i <= 1000; i++) pts.push({ x: i, y: 0, b: 0 }); const S = run([{ ...A, type: 'pline', pts, closed: false }]); ok(S.length <= 201 && S[S.length - 1][2] === 1000 && run([{ ...A, type: 'line', p1: P(NaN, 0), p2: P(1, 1) }]).length === 0, 'đa tuyến nhiều đỉnh rút gọn tới đỉnh cuối; toạ độ hỏng bỏ qua'); }
    { for (let i = 0; i < 20; i++) d.add({ ...A, type: 'line', p1: P(i, 0), p2: P(i, 5) }); const by = CAD.DXF.save(d, { version: 'R2018' }), g = (tile) => { const e = new CAD.Doc(); CAD.curDoc = e; let n = 0; CAD.DXF.load(e, tile ? by : by.replace(/(\$TILEMODE\r\n\s*70\r\n\s*)1/, '$10'), { peek: { add: () => { n++; }, paper: () => {} } }); return [n, e.model.length]; }, a = g(true), b = g(false); ok(a[0] === 20 && a[1] === 20 && b[0] === 0 && b[1] === 20, 'đọc tệp: gọi cho từng đối tượng mô hình; bản vẽ mở ở trang in thì thôi ' + a + ' ' + b); }
  }
  // 1.6.72: phóng, kéo hình trong lúc mở; hiện dần bản vẽ ở trang in
  {
    console.log('— 1.6.72: phóng, kéo hình trong lúc mở; hiện dần trang in');
    const P = (x, y) => ({ x, y }), A = { layer: '0', color: 'BYLAYER', lt: 'BYLAYER', lw: -1 }, near = (a, b, t = 1e-3) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < t), LN = (x0, y0, x1, y1, o) => ({ ...A, type: 'line', p1: P(x0, y0), p2: P(x1, y1), ...o });
    const mk = () => { const d = new CAD.Doc(); CAD.curDoc = d; d.layers.push({ name: 'DO', color: 1, lt: 'CONTINUOUS', lw: -3, on: true, frozen: false, locked: false, plot: true }); return d; };
    const rec = (d, f) => { const S = []; let pap = null; const m = new CAD.Peek.Maker(d, (F, q, pp) => { if (pp) pap = pp; for (let i = 0; i < F.length; i += 5) S.push([F[i] + q.x, F[i + 1] + q.y, F[i + 2] + q.x, F[i + 3] + q.y, F[i + 4]]); }); f(m, S); m.flush(); return [S, pap]; };
    const VP = (o) => ({ ...A, type: 'vport', p: P(100, 100), w: 100, h: 50, vc: P(1e6, 2e6), scale: 0.01, locked: false, ...o });
    { const d = mk(), [S, pap] = rec(d, (m) => { m.paper({ minx: 0, miny: 0, maxx: 420, maxy: 297 }, [LN(1, 2, 3, 4), VP()]); m.add(LN(1e6, 2e6, 1e6 + 1000, 2e6)); m.add(LN(1e6 - 9000, 2e6, 1e6 + 9000, 2e6)); m.add(LN(1e6 + 6000, 2e6, 1e6 + 9000, 2e6)); }); ok(pap && pap.maxx === 420 && S.length === 3 && near(S[0].slice(0, 4), [1, 2, 3, 4]) && near(S[1].slice(0, 4), [100, 100, 110, 100]) && near(S[2].slice(0, 4), [50, 100, 150, 100]), 'trang in: đối tượng trên giấy, mô hình qua khung nhìn đúng chỗ, cắt theo khung, ngoài khung thì bỏ ' + JSON.stringify(S)); }
    { const d = mk(), [S] = rec(d, (m) => { m.paper({ minx: 0, miny: 0, maxx: 420, maxy: 297 }, [VP({ frz: ['do'] }), VP({ p: P(300, 100), twist: Math.PI / 2 })]); m.add(LN(1e6, 2e6, 1e6 + 1000, 2e6, { layer: 'DO' })); m.add(LN(1e6, 2e6, 1e6 + 1000, 2e6)); }); ok(S.length === 3 && near(S[0], [300, 100, 300, 110, 0xff0000]) && near(S[1].slice(0, 4), [100, 100, 110, 100]) && near(S[2].slice(0, 4), [300, 100, 300, 110]), 'hai khung nhìn: layer đóng băng riêng, khung nhìn xoay'); }
    { const d = mk(), [S, pap] = rec(d, (m) => m.paper({ minx: 0, miny: 0, maxx: 420, maxy: 297 }, [])); ok(S.length === 0 && pap && pap.maxy === 297, 'giấy trống vẫn gửi tờ giấy'); }
    { const d = mk(), sq = (x) => ({ ...A, type: 'region', loops: [[P(x, 0), P(x + 1, 0), P(x + 1, 1), P(x, 1)]] }); d.blocks.T = { name: 'T', base: P(0, 0), ents: [LN(7, 7, 8, 8, { color: 1 }), ...Array.from({ length: 200 }, (_, i) => sq(i))] }; const I = { ...A, type: 'insert', name: 'T', p: P(0, 0), sx: 1, sy: 1, rot: 0 }, has = (S) => S.some((q) => q[4] === 0xff0000), a = rec(d, (m) => m.add(I))[0], b = rec(d, (m) => m.paper({ minx: 0, miny: 0, maxx: 9, maxy: 9 }, [I]))[0]; ok(has(a) && has(b) && a.length <= 170 && b.length > a.length, 'khối nhiều hình: khối trên giấy được nhiều đoạn hơn ' + a.length + ' ' + b.length); }
    { const d = mk(); d.add(LN(0, 0, 1000, 0)); const L = CAD.Layout.newLayout ? CAD.Layout.newLayout(d, 'In') : null, Q = L || { name: 'In', paper: 'A3', orient: 'L', w: 420, h: 297, ents: [] }; if (!d.layouts.includes(Q)) d.layouts.push(Q); d.space = Q.name; d.add(LN(5, 5, 9, 9)); d.add(VP({ vc: P(500, 0), scale: 0.05 })); const by = CAD.DXF.save(d, { version: 'R2018' }), rd = (pk) => { const e = new CAD.Doc(); CAD.curDoc = e; CAD.DXF.load(e, by, pk ? { peek: pk } : undefined); return e; }; let pp = null, n = 0, at = -1; const e = rd({ add: () => { n++; }, paper: (q, l) => { pp = [q, l]; at = n; } }), f = rd(null), js = (z) => JSON.stringify([z.space, z.model, z.layouts]); ok(pp && at === 0 && n === 1 && pp[1].filter((x) => x.type === 'vport').length === e.curLayout().ents.filter((x) => x.type === 'vport').length && pp[1].some((x) => x.type === 'line') && Math.abs(pp[0].maxx - pp[0].minx - 420) < 1 && e.space === 'In', 'đọc tệp ở trang in: đưa giấy trước đối tượng mô hình ' + at + ' ' + n + ' ' + e.space + ' ' + JSON.stringify(pp && pp[0]) + (pp ? pp[1].map((x) => x.type) : '')); ok(js(e) === js(f), 'có hiện dần hay không: bản vẽ đọc ra như nhau'); }
    { // đối tượng trên giấy phải đổi ra khối ẩn (đường đôi): chuyển thử không để lại khối thừa
      const d = mk(), Q = CAD.Layout.newLayout(d, 'In'); d.space = Q.name; d.add(LN(5, 5, 9, 9)); const by = CAD.DXF.save(d, { version: 'R2018' }).replace(/\r\n/g, '\n'), ml = (pap, y) => [0, 'MLINE', 5, pap ? 'FFF1' : 'FFF2', ...(pap ? [67, 1] : []), 8, '0', 2, 'STANDARD', 40, 1, 70, 1, 71, 1, 72, 2, 73, 2, 10, 0, 20, y, 11, 0, 21, y, 12, 1, 22, 0, 13, 0, 23, 1, 74, 2, 41, 0.5, 41, 0, 75, 0, 74, 2, 41, -0.5, 41, 0, 75, 0, 11, 50, 21, y, 12, 1, 22, 0, 13, 0, 23, 1, 74, 2, 41, 0.5, 41, 0, 75, 0, 74, 2, 41, -0.5, 41, 0, 75, 0].join('\n') + '\n', tx = by.replace(/(\n *2\nENTITIES\n)/, (q) => q + ml(true, 3) + ml(false, 7)), rd = (pk) => { const e = new CAD.Doc(); CAD.curDoc = e; CAD.DXF.load(e, tx, pk ? { peek: pk } : undefined); return e; };
      let k = 0; const e = rd({ add: () => {}, paper: (q, l) => { k = l.filter((x) => x.type === 'insert').length; } }), f = rd(null), js = (z) => JSON.stringify([z.blocks, z.model, z.layouts]); ok(k === 1 && Object.keys(f.blocks).filter((n) => /^\*U/.test(n)).length === 2 && js(e) === js(f), 'chuyển thử trên giấy không để lại khối ẩn ' + k + ' ' + Object.keys(e.blocks) + ' / ' + Object.keys(f.blocks));
    }
    { // khung nhìn của hình tạm: phóng quanh con trỏ, đổi ra khung nhìn của phần mềm
      const g = () => new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } }), p = new CAD.Peek.Painter({ classList: { add() {}, remove() {} } }, '#000', false); p.ask = () => {}; p.r = 2; p.cv = { width: 800, height: 600, remove() {} }; p.c = g(); p.cF = g(); p.cI = g(); p.hit = new Uint8Array(480000);
      p.add(new Float32Array([0, 0, 100, 50, 0xffffff]), P(5e6, 7e6)); p.fit(); ok(p.view() === null && near([p.v.x + 50 * p.v.s, p.v.y - 25 * p.v.s], [400, 300]), 'căn vừa: hình ở giữa; chưa phóng, kéo thì không giữ khung nhìn');
      const w0 = [(120 - p.v.x) / p.v.s, (p.v.y - 80) / p.v.s]; p.zoomAt(120, 80, 3); const w1 = [(120 - p.v.x) / p.v.s, (p.v.y - 80) / p.v.s], v = p.view(); ok(near(w0, w1) && v && near([v.ox + (5e6 + w1[0]) * v.s, v.oy - (7e6 + w1[1]) * v.s], [60, 40], 1e-2), 'phóng giữ điểm dưới con trỏ; khung nhìn trả về theo toạ độ bản vẽ');
      const s = p.v.s; p.add(new Float32Array([0, 0, 9000, 9000, 1]), P(5e6, 7e6)); p.tf = -1e9; p.opt.Path = class { moveTo() {} lineTo() {} }; p.paint(50); ok(p.v.s === s && p.at === 2 && p.iv === p.v, 'đã phóng, kéo thì hình mới đến không tự căn lại'); p.close(); ok(p.dead && p.L.length === 0, 'đóng hình tạm');
    }
  }
  // 1.6.73: chữ thật, mặt cắt trong hình sơ bộ lúc đang mở
  {
    console.log('— 1.6.73: chữ thật, mặt cắt trong hình sơ bộ');
    const P = (x, y) => ({ x, y }), A = { layer: '0', color: 'BYLAYER', lt: 'BYLAYER', lw: -1 }, near = (a, b, t = 1e-3) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < t), sq = (x, y, w) => [P(x, y), P(x + w, y), P(x + w, y + w), P(x, y + w)], H = (o) => ({ ...A, type: 'hatch', pat: 'SOLID', scale: 1, ang: 0, loops: [sq(0, 0, 10)], ...o }), T = (o) => ({ ...A, type: 'text', p: P(5, 6), h: 2, rot: 0, text: 'AB', ...o });
    const mk = () => { const d = new CAD.Doc(); CAD.curDoc = d; d.layers.push({ name: 'DO', color: 1, lt: 'CONTINUOUS', lw: -3, on: true, frozen: false, locked: false, plot: true }); return d; };
    const run = (d, f) => { const R = { S: [], T: [], H: [], X: [] }, m = new CAD.Peek.Maker(d, (F, o, pp, X) => { for (let i = 0; i < F.length; i += 5) R.S.push([F[i] + o.x, F[i + 1] + o.y, F[i + 2] + o.x, F[i + 3] + o.y, F[i + 4]]); if (!X) return; R.X.push(X); X.S.forEach((s, i) => { const q = [...X.T.slice(i * 11, i * 11 + 11)]; q[4] += o.x; q[5] += o.y; R.T.push({ s, q, st: X.K[q[9]], mt: X.M[i] }); }); let p = 0; for (const z of X.R) { const L = []; for (let k = 2; k < z.length; k++) { const l = []; for (let j = 0; j < z[k]; j++, p += 2) l.push([X.H[p] + o.x, X.H[p + 1] + o.y]); L.push(l); } R.H.push({ c: z[0], a: z[1], L }); } }); f(m); m.flush(); return R; };
    { const d = mk(), R = run(d, (m) => { m.styles([{ n: 'KIEU', f: 'x.shx' }]); m.add(T({ rot: Math.PI / 2, layer: 'DO', style: 'KIEU', wf: 0.5, ha: 1, va: 2 })); m.add(T({ text: 'dài', mt: { s: 'dài', w: 9, h: 2 } })); m.add(T({ text: '' })); }); ok(R.T.length === 2 && R.T[0].s === 'AB' && R.T[0].st === 'KIEU' && near(R.T[0].q.slice(0, 9), [0, 1, -1, 0, 5, 6, 2, 0.5, 21]) && R.T[0].q[10] === 0xff0000 && R.T[1].mt.w === 9 && !R.T[0].mt && R.X[0].ts[0].n === 'KIEU' && R.S.length === 0, 'chữ: chỗ đặt, xoay, cao, căn, kiểu chữ, màu, định dạng MTEXT'); }
    { const d = mk(); d.blocks.C = { name: 'C', base: P(1, 0), ents: [T({ p: P(1, 0), color: 'BYBLOCK' }), H({ color: 'BYLAYER' })] }; d.blocks.N = { name: 'N', base: P(0, 0), ents: [{ ...A, type: 'insert', name: 'C', p: P(10, 0), sx: 1, sy: 1, rot: 0, color: 3 }] }; const R = run(d, (m) => { m.add({ ...A, type: 'insert', name: 'C', p: P(100, 50), sx: 2, sy: 2, rot: Math.PI / 2, color: 5, layer: 'DO' }); m.add({ ...A, type: 'insert', name: 'N', p: P(0, 7), sx: 1, sy: 1, rot: 0 }); }); ok(near(R.T[0].q.slice(0, 6), [0, 2, -2, 0, 100, 50]) && R.T[0].q[10] === 0x0000ff && near(R.T[1].q.slice(4, 6), [10, 7]) && R.T[1].q[10] === 0x00ff00, 'chữ trong khối, khối lồng khối'); ok(R.H.length === 2 && R.H[0].c === 0xff0000 && near(R.H[0].L[0][0], [100, 48]) && near(R.H[1].L[0][2], [19, 17]), 'mặt cắt trong khối: chỗ, màu theo layer của tham chiếu'); }
    { const d = mk(), R = run(d, (m) => { m.add(H({ loops: [sq(0, 0, 10), sq(3, 3, 2)] })); m.add(H({ tr: 40 })); m.add(H({ pat: 'ANSI31', scale: 1e-4 })); m.add(H({ wipe: true })); m.add({ ...A, type: 'solid', pts: [P(0, 0), P(1, 0), P(0, 1)] }); }); ok(R.H.length === 5 && R.H[0].L.length === 2 && R.H[0].a === 1 && Math.abs(R.H[1].a - 0.6) < 1e-9 && Math.abs(R.H[2].a - 0.3) < 1e-9 && R.H[3].c === -3 && R.S.length === 4 && R.H[4].L[0].length >= 3, 'tô đặc có đảo, trong suốt, mẫu quá dày tô mờ, vùng che màu nền có khung, SOLID'); }
    { const d = mk(), h = H({ pat: 'ANSI31', loops: [sq(0, 0, 40), sq(10, 10, 9)] }), h2 = H({ pat: 'ANSI33', ang: 0.3, loops: [sq(0, 0, 40)] }), len = (L) => { let s = 0; for (let i = 0; i < L.length; i += 4) s += Math.hypot(L[i] - L[i + 2], L[i + 1] - L[i + 3]); return s; }, ref = (q) => CAD.Hatch.segments(q).reduce((s, [a, b]) => s + Math.hypot(a.x - b.x, a.y - b.y), 0), my = (q) => len(CAD.Peek.lines(CAD.Hatch.patternLines(q, CAD.Hatch.bboxOf(q)), CAD.Hatch.polys(q), 1e6)); ok(ref(h) > 100 && Math.abs(my(h) - ref(h)) < 1e-6 * ref(h) && Math.abs(my(h2) - ref(h2)) < 1e-6 * ref(h2) && CAD.Peek.lines(null, [], 9) === null, 'nét mẫu tô: tổng độ dài như cách tính chính xác, chừa đảo, nét đứt'); const R = run(d, (m) => m.add(h)); ok(R.S.length > 10 && R.H.length === 0, 'mẫu thưa: vẽ nét, không tô mờ'); }
    { const d = mk(), v = { ...A, type: 'vport', p: P(100, 100), w: 20, h: 20, vc: P(0, 0), scale: 1, locked: false }, R = run(d, (m) => { m.paper({ minx: 0, miny: 0, maxx: 420, maxy: 297 }, [v]); m.add(H({ loops: [sq(5, 5, 50)] })); m.add(T({ p: P(1, 2) })); m.add(T({ p: P(50, 2) })); }); ok(R.H.length === 1 && R.H[0].L[0].every(([x, y]) => x >= 105 - 1e-3 && x <= 110.001 && y >= 105 - 1e-3 && y <= 110.001) && R.T.length === 1 && near(R.T[0].q.slice(4, 6), [101, 102]), 'qua khung nhìn: vùng tô cắt theo khung, chữ ngoài khung bỏ'); }
    { const d = mk(); d.add(T({})); d.syms = { ts: [{ n: 'STANDARD', f: 'txt.shx', b: '', h: 0, wf: 1, ob: 0, fl: 0, gen: 0 }, { n: 'K2', f: 'arial.ttf', b: '', h: 0, wf: 1, ob: 0, fl: 0, gen: 0 }], cts: 'K2', ds: [], cds: 'Standard', gr: [] }; const by = CAD.DXF.save(d, { version: 'R2018' }), e = new CAD.Doc(); CAD.curDoc = e; let ts = null, n = -1, k = 0; CAD.DXF.load(e, by, { peek: { styles: (q) => { ts = q; n = k; }, add: () => { k++; } } }); ok(ts && n === 0 && ts.some((q) => q.n === 'K2' && q.f === 'arial.ttf') && JSON.stringify(ts) === JSON.stringify(e.syms.ts), 'bảng kiểu chữ đưa sang trước đối tượng, đúng như bản vẽ đọc ra'); }
    { // vẽ chữ, vùng tô ở luồng chính
      const log = [], g = () => new Proxy({}, { get: (t, k) => (k in t ? t[k] : (...a) => { log.push([k, ...a]); }), set: (t, k, v) => { t[k] = v; return true; } }), p = new CAD.Peek.Painter({ classList: { add() {}, remove() {} } }, '#123456', false, { Path: class { moveTo() {} lineTo() {} } }); p.ask = () => {}; p.r = 1; p.cv = { width: 800, height: 600, remove() {} }; p.c = g(); p.cF = g(); p.cI = g(); p.hit = new Uint8Array(480000);
      const X = { T: Float32Array.from([1, 0, 0, 1, 10, 20, 5, 1, 0, 0, 0xff0000, 1, 0, 0, 1, 10, 60, 0.01, 1, 0, 0, 0xff0000]), S: ['AB', 'nho'], M: {}, K: [''], H: Float32Array.from([0, 0, 100, 0, 100, 80]), R: [[-3, 1, 3]], ts: [] }; p.add(new Float32Array(0), P(0, 0), null, X); ok(p.L.length === 2 && p.L[0].R && p.L[1].S && near(p.b, [0, 0, 100, 80]), 'vùng tô trước, chữ sau; phạm vi gồm cả vùng tô');
      const was = CAD.curDoc; p.paint(1000); const F = log.filter((q) => q[0] === 'fillText'), v = p.v, i = log.findIndex((q) => q[0] === 'fillText'), m = log.slice(0, i).reverse().find((q) => q[0] === 'setTransform'); ok(p.at === 2 && F.length === 1 && F[0][1] === 'AB' && Math.abs(m[5] - (v.x + 10 * v.s)) < 1e-6 && Math.abs(m[6] - (v.y - 20 * v.s)) < 1e-6 && Math.abs(m[1] - 0.05 * v.s) < 1e-6 && log.some((q) => q[0] === 'fillRect') && log.some((q) => q[0] === 'fill' && q[1] === 'evenodd') && p.ink(-3) === '#123456' && CAD.curDoc === was, 'chữ đúng chỗ, đúng cỡ; chữ quá nhỏ thành vệt; không đụng bản vẽ đang mở'); p.close();
    }
  }
  // 1.6.74: gửi dần đối tượng cho luồng chính trong lúc còn đang chuyển, gói nhị phân thay chuỗi JSON, hình bao và elip nhỏ tính nhanh hơn
  {
    console.log('— 1.6.74: gửi dần đối tượng, gói nhị phân');
    const J = JSON.stringify, was = CAD.curDoc, { encoder, decoder, sender, receiver } = CAD.Pack;
    { // gói → mở gói: như JSON.parse(JSON.stringify(x))
      const en = encoder(), de = decoder(), L1 = [{ a: 1, b: 'x', c: null, d: undefined, e: [1, 2.5, -3], f: { x: 1e300, y: -0 } }, { b: 'x', a: 1 }, { a: NaN, z: [], y: [1, 'a', null, undefined, [true, false], { q: 1 }], w: Infinity }, {}], L2 = [{ p: { x: 1, y: 2 }, q: { x: 1, y: 2, b: 0.5 }, r: [{ x: 3, y: 4 }, { x: 5, y: 6, b: 1 }], t: true, f: false, g: () => 1 }, { a: 1, b: 'mới', c: null }, { p: { x: 'chữ', y: 2 } }];
      const r1 = de(en(L1)), r2 = de(en(L2)); ok(J(r1) === J(L1) && J(r2) === J(L2), 'gói đối tượng: mở ra giống JSON (undefined, NaN, thứ tự khoá, mảng lẫn loại, nhiều lô)');
      ok(!('d' in r1[0]) && Object.is(r1[0].f.y, 0) && !('g' in r2[0]), 'gói đối tượng: bỏ undefined, hàm; -0 thành 0');
      const p = en([{ a: 1, b: 'x' }]); ok(p.S.length === 0 && p.I.BYTES_PER_ELEMENT === 4 && p.F.BYTES_PER_ELEMENT === 8, 'lô sau không gửi lại chuỗi đã có');
      const out = [], post = sender((m, tr) => out.push([m, tr])), rc = receiver(), odd = [{ k: { toJSON: () => 7 } }]; post('t', L1, { n: 5 }); post('t', odd); post('t', L2);
      ok(out[0][0].p && out[0][0].n === 5 && out[0][1].length === 2 && !out[1][0].p && !out[2][0].p && out.every(([m], i) => J(rc(m)) === J([L1, odd, L2][i])), 'dữ liệu lạ: lùi về chuỗi JSON, vẫn đúng');
    }
    { // hình bao đa tuyến có cung: đúng từng bit với các điểm chia
      const bb = (P) => { const b = G.bboxEmpty(); for (const q of P) for (const p of q) G.bboxAdd(b, p); return b; }; let bad = 0, sd = 7; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
      for (let k = 0; k < 300; k++) { const n = 2 + (k % 6), pts = []; for (let i = 0; i < n; i++) { const p = { x: rnd() * 100 - 50, y: rnd() * 100 - 50 }, t = rnd(); if (t < 0.6) p.b = (rnd() - 0.5) * 4; pts.push(p); if (t > 0.9) pts.push({ x: p.x, y: p.y, b: 1 }); } const e = { type: 'pline', pts, closed: k % 2 === 1 }; if (J(E.bbox(e)) !== J(bb(E.tess(e)))) bad++; }
      ok(bad === 0, 'hình bao đa tuyến có cung trùng từng bit với cách cũ');
    }
    { // elip nhỏ hơn sai số: hai đầu, giống hệt rút gọn đủ 720 điểm
      const T = CAD.GL.tess, CV = CAD.Curves; let same = true; for (const [t1, t2] of [[0, Math.PI * 2], [0.3, 2], [5, 1]]) { const e = { type: 'ellipse', c: { x: 1234.5, y: -77 }, maj: { x: 3, y: 1.7 }, ratio: 0.4, t1, t2 }, P = CV.ePts(e), a = P[0], b = P[P.length - 1]; for (const tol of [7, 50]) { const r = T(e, tol)[0]; if (J(r) !== J([a.x, a.y, b.x, b.y])) same = false; } if (T(e, 0.001)[0].length < 12) same = false; }
      ok(same, 'elip nhỏ hơn sai số vẽ: đúng hai điểm đầu, cuối; elip to vẫn chia đủ');
    }
    { // gửi trước → ghép lại đúng thứ tự, hình bao đúng, đối tượng đổi sau khi gửi thì gửi lại
      const d = new CAD.Doc(); CAD.curDoc = d; for (let i = 0; i < 5000; i++) d.add(i % 5 === 4 ? { type: 'point', p: { x: i, y: 1 }, layer: '0' } : i % 5 === 3 ? { type: 'text', p: { x: i, y: 2 }, h: 2.5, text: 'Chữ ' + i, layer: '0' } : i % 5 === 2 ? { type: 'arc', c: { x: i, y: 5 }, r: 3, a1: 1, a2: 4, layer: '0' } : { type: 'line', p1: { x: i, y: 0 }, p2: { x: i + 1, y: 3 }, layer: '0' }, true);
      const box = [], A = new CAD.Geo.Ahead(), rc = receiver(), sd = new CAD.Geo.Sender(sender((m) => box.push(m))); sd.styles([]); for (const e of d.model) sd.add(e); ok(box.length === 1 && box[0].t === 'early', 'gửi theo lô');
      d.model[1].them = 1; { const x = d.model[0]; d.model[0] = d.model[7]; d.model[7] = x; } // đổi thuộc tính, đổi thứ tự vẽ sau khi gửi
      const { ord, rest } = sd.end(d.model); for (const m of box) A.add(rc(m), m); while (A.work(5)); const h = A.had(); let r = 0; const M = Array.from(ord, (k) => (k >= 0 ? A.L[k] : rest[r++]));
      ok(J(M) === J(d.model) && r === rest.length && ord[1] === -1 && ord[0] >= 0, 'ghép lại đúng thứ tự bản vẽ; đối tượng đổi sau khi gửi được gửi lại');
      const want = CAD.Geo.boxes(d, d.model).bb; let good = 0, wrong = 0; ord.forEach((k, i) => { if (k < 0 || !h[k]) return; for (let j = 0; j < 4; j++) if (A.bb[k * 4 + j] !== want[i * 4 + j]) wrong++; good++; }); ok(good === 2047 && wrong === 0, 'hình bao tính trước trùng từng bit ' + good + ' ' + wrong);
      A.noText(); ok(A.had().reduce((a, b) => a + b, 0) < 2048 && A.L.every((e, k) => e.type !== 'text' || !A.had()[k]), 'bảng kiểu chữ khác: bỏ hình bao chữ, giữ phần nét');
      const e0 = new CAD.Geo.Sender(() => { throw new Error('không được gửi'); }); for (const e of d.model.slice(0, 50)) e0.add(e); ok(e0.end(d.model).ord === null && e0.end(d.model).rest === d.model, 'bản vẽ nhỏ: gửi một lượt như cũ');
    }
    CAD.curDoc = was;
  }
  // 1.6.75: tính bậc thứ tự trong khối, hình bao cung, tên phông nhanh hơn, kết quả như cũ
  {
    console.log('— 1.6.75: tối ưu khâu chia nét, kết quả như cũ');
    const was = CAD.curDoc, GL = CAD.GL, J = JSON.stringify, P = (x, y) => ({ x, y }), A0 = { layer: '0', color: 'BYLAYER', lt: 'BYLAYER', lw: -1 }, d = new CAD.Doc(); CAD.curDoc = d; d.blockVer = 1;
    const mk = () => { const g = new GL.GLLayer(null, true); Object.assign(g, { fill: {}, img: {}, cross: {}, dashW: {}, txt: null }); return g; };
    { // bậc thứ tự trong khối: vùng tô đè lên nét đứng trước
      const g2 = mk(), sq = (x) => [P(x, 0), P(x + 3, 0), P(x + 3, 3)].map((q) => ({ ...q, b: 0 })), H = (x) => ({ ...A0, type: 'hatch', pat: 'SOLID', scale: 1, ang: 0, loops: [sq(x)] }), Ln = (x) => ({ ...A0, type: 'line', p1: P(x, 1), p2: P(x + 2, 1) }), bk = g2.baker(d, 0.1, 0, 0, () => 0, 0);
      d.blocks.C = { name: 'C', base: P(0, 0), ents: [Ln(0), Ln(20), H(0), Ln(0), H(20), H(0), Ln(40)] }; d.blockVer++; ok(bk.levels({ ...A0, type: 'insert', name: 'C', p: P(0, 0), sx: 1, sy: 1, rot: 0 }) === 3, 'bậc thứ tự trong khối giữ nguyên');
    }
    { let bad = 0; for (let i = 0; i < 400; i++) { const a1 = (i * 0.37) % 6.283, a2 = (i * 1.91) % 6.283, e = { type: 'arc', c: P(i, -i), r: 1 + i % 7, a1, a2 }, b = G.bboxEmpty(); G.bboxAdd(b, G.polar(e.c, a1, e.r)); G.bboxAdd(b, G.polar(e.c, a2, e.r)); for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2; if (G.angOnArc(a, a1, a2)) G.bboxAdd(b, G.polar(e.c, a, e.r)); } if (J(b) !== J(CAD.E.bbox(e))) bad++; } ok(bad === 0, 'hình bao cung trùng từng bit với cách cũ'); }
    ok(CAD.SHX.isShx('C:\\Phong\\ROMANS.SHX') && CAD.SHX.isShx('txt') && !CAD.SHX.isShx('arial.ttf') && !CAD.SHX.isShx(''), 'nhận tên phông nét');
    CAD.curDoc = was;
  }
  // 1.6.76: đối tượng đơn giản do Rust dựng thẳng từ tệp, giống hệt bản JS
  {
    console.log('— 1.6.76: dựng đối tượng bằng Rust');
    let sd = 7; const rnd = () => (sd = (Math.imul(sd, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff, pick = (L) => L[Math.floor(rnd() * L.length)];
    const num = () => pick([() => (rnd() * 200 - 100).toFixed(6), () => String(Math.round(rnd() * 20 - 5)), () => '0', () => '-0.0', () => (rnd() * 1e7).toExponential(8)])();
    const TY = ['LINE', 'CIRCLE', 'ARC', 'LWPOLYLINE', 'POINT', 'SOLID', 'TRACE', '3DFACE', 'ELLIPSE', 'TEXT'];
    const make = (n) => {
      const o = ['0', 'SECTION', '2', 'TABLES', '0', 'TABLE', '2', 'STYLE'], w = (...a) => { for (const x of a) o.push(String(x)); };
      w(0, 'STYLE', 2, 'Standard', 40, 0, 41, 1, 50, 0, 71, 0, 0, 'STYLE', 2, 'Nghieng', 40, 0, 41, 0.8, 50, 15, 71, 0, 0, 'STYLE', 2, 'Guong', 40, 0, 41, 1, 50, 0, 71, 2, 0, 'ENDTAB', 0, 'ENDSEC');
      let h = 256; const ent = (ty) => {
        w(0, ty); if (rnd() < 0.95) w(5, pick(['', ' ']) + (h++).toString(16)); if (rnd() < 0.1) w(67, pick([0, 1])); w(100, 'AcDbEntity');
        if (rnd() < 0.9) w(8, pick(['0', 'Tường', ' A ', '', 'Dim'])); if (rnd() < 0.4) w(62, pick([0, 1, 256, -3, 7, 'x'])); if (rnd() < 0.2) w(420, pick([0, 255, 16711680, 1193046, -5]));
        if (rnd() < 0.3) w(6, pick(['ByLayer', 'Continuous', 'BYBLOCK', 'dashed', ' Hidden ', 'Nét'])); if (rnd() < 0.3) w(370, pick([-1, -3, 0, 25, 211])); if (rnd() < 0.2) w(440, pick([0, 16777216, 33554432, 33554559, 33554687, 50331775])); if (rnd() < 0.2) w(48, pick([1, 0.5, 0, -2]));
        if (rnd() < 0.04) w(60, pick([0, 1])); if (rnd() < 0.1) w(38, num());
        const pts = ty === 'LWPOLYLINE' ? Math.floor(rnd() * 6) : 0;
        if (pts || ty === 'LWPOLYLINE') { w(90, pts, 70, pick([0, 1, 128, 129])); if (rnd() < 0.2) w(43, pick([0, 2.5])); const id = rnd() < 0.3; for (let k = 0; k < pts; k++) { w(10, num(), 20, num()); if (rnd() < 0.3) w(40, pick([0, 1.5]), 41, pick([0, 3])); if (rnd() < 0.4) w(42, num()); if (id) w(91, k + 1); } }
        else for (const c of ({ LINE: [10, 11], CIRCLE: [10], ARC: [10], POINT: [10], ELLIPSE: [10, 11], TEXT: [10, 11] })[ty] || [10, 11, 12, 13]) if (rnd() < 0.96) { w(c, num(), c + 10, num()); if (rnd() < 0.4) w(c + 20, pick([0, num(), 5])); }
        if (ty === 'CIRCLE' || ty === 'ARC') w(40, Math.abs(num())); if (ty === 'ARC') { w(50, num()); if (rnd() < 0.95) w(51, num()); }
        if (ty === 'ELLIPSE') { w(40, pick([0.5, 1, 0.25, 2, 0])); if (rnd() < 0.8) w(41, pick([0, 1, -2]), 42, pick([6.283185307179586, 3, 0])); }
        if (ty === 'TEXT') { if (rnd() < 0.9) w(40, pick([2.5, 3, 7])); w(1, pick(['A', '', ' Bản vẽ ', '%%c50 %%P0.1 %%d', '%%uA%%U %%%', '\\U+00D8 \\U+01 %%%%c', '100%% x', '%%%%%%'])); if (rnd() < 0.4) w(50, num()); if (rnd() < 0.3) w(41, pick([0.8, 1])); if (rnd() < 0.3) w(51, pick([0, 15, 340, -15, 'z'])); if (rnd() < 0.6) w(7, pick(['Standard', 'Nghieng', 'guong', 'Khac', ' STANDARD '])); if (rnd() < 0.1) w(71, pick([0, 2, 4])); if (rnd() < 0.5) w(72, pick([0, 1, 2, 3, 4, 5]), 73, pick([0, 1, 2, 3])); }
        if (rnd() < 0.15) w(210, pick([0, 0, 0.6]), 220, 0, 230, pick([1, -1, 0.8]));
        if (rnd() < 0.08) w(1001, pick(['ACAD', 'CADIQQ']), 1000, 'x'); if (rnd() < 0.15) w(1001, 'AcDbBlockRepETag', 1070, 1, 1071, pick([0, 5, 12]), 1005, 'AB');
      };
      w(0, 'SECTION', 2, 'BLOCKS', 0, 'BLOCK', 2, 'K1', 10, 0, 20, 0); for (let k = 0; k < n / 4; k++) ent(pick(TY)); w(0, 'ENDBLK', 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES'); for (let k = 0; k < n; k++) ent(pick(TY)); w(0, 'ENDSEC', 0, 'EOF'); return o.join('\n') + '\n';
    };
    const dump = (d) => JSON.stringify([d.model, d.layouts, Object.fromEntries(Object.entries(d.blocks).map(([k, b]) => [k, b.ents]))], (k, v) => (typeof v === 'number' && !isFinite(v) ? String(v) : v));
    const both = (u) => [false, true].map((on) => { CAD.DXF.ENT_RS = on; try { const q = new CAD.Doc(); CAD.DXF.load(q, u); return q; } finally { delete CAD.DXF.ENT_RS; } });
    const txt = make(3000), [a, b] = both(txt), A = dump(a), B = dump(b); let i = 0; while (i < A.length && A[i] === B[i]) i++;
    ok(A === B && a.model.length > 2000, 'DXF ngẫu nhiên 3000 đối tượng: Rust dựng giống JS' + (A === B ? '' : ' — JS ' + A.slice(Math.max(0, i - 120), i + 60) + ' ## RS ' + B.slice(Math.max(0, i - 40), i + 60)));
    const r = CAD.DXF.parse(txt, null, { ents: true }), nE = r.entities.filter((x) => x.e).length; ok(nE > 1500 && new Set(r.entities.filter((x) => x.e).map((x) => x.type)).size === 9, 'Rust dựng đủ 9 loại (' + nE + '/3000)');
    ok(CAD.DXF.parse(txt).entities.every((x) => x.g && !x.e), 'đọc bản ghi thường (parse) không đổi');
    for (const v of ['AC1015', 'AC1032']) { const u = CAD.DWG.write(a, { version: v }), [p, q] = both(u); ok(dump(p) === dump(q) && p.model.length > 1500, 'DWG ' + v + ': Rust dựng giống JS'); ok(CAD.DWG.parse(u, null, { ents: true }).entities.some((x) => x.e), 'DWG ' + v + ': có đối tượng Rust dựng sẵn'); }
  }
  // 1.6.77: MTEXT, INSERT, SPLINE, HATCH do Rust dựng, giống hệt bản JS
  {
    console.log('— 1.6.77: dựng MTEXT, INSERT, SPLINE, HATCH bằng Rust');
    let sd = 11; const rnd = () => (sd = (Math.imul(sd, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff, ri = (n) => Math.floor(rnd() * n), pick = (L) => L[ri(L.length)], num = () => pick([() => (rnd() * 200 - 100).toFixed(5), () => String(ri(30) - 10), () => '0'])();
    const make = (n) => {
      const o = [], w = (...a) => { for (const x of a) o.push(String(x)); }; let h = 256; const old = [];
      w(0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'STYLE'); for (const [nm, wf, ob, g] of [['Standard', 1, 0, 0], ['Hep', 0.7, 0, 0], ['Nghieng', 1, 12, 0], ['Guong', 0.9, 0, 2], ['Khong', 0, 0, 0]]) w(0, 'STYLE', 2, nm, 40, 0, 41, wf, 50, ob, 71, g); w(0, 'ENDTAB', 0, 'ENDSEC');
      const vec = () => { if (rnd() < 0.15) w(230, pick([1, -1])); };
      const T = {
        MTEXT: () => {
          w(10, num(), 20, num()); if (rnd() < 0.3) w(30, num()); if (rnd() < 0.95) w(40, pick([2.5, 4])); if (rnd() < 0.8) w(41, num()); if (rnd() < 0.95) w(71, 1 + ri(9)); if (rnd() < 0.6) w(72, pick([1, 5])); if (rnd() < 0.1) w(3, 'Đoạn {đầu \\fArial|b0;');
          w(1, pick(['Chữ', 'A\\PB\\~C', '{\\fArial|b0|i0|c163|p34;Nét} \\H2.5x;to', '\\W0.8;hẹp', '{\\w1.2x;rộng}', '\\W1.2.3;x', '\\A1;%%c20 \\S+0.1^-0.2; x', '\\S1/2;\\S3#4; \\Sabc; \\S1^ ;', '\\\\ \\{a\\} \\L gạch\\l', '^I tab ^J ^x', '\\U+00D8 \\U+zz', '\\H3;\\C1', '\\pxi-3,l3;dòng\\N2', '%%uA%%u 50%', '\\', '{}', '', '\\S;a^b;', '\\Q15;\\T1.2;q;'])); if (rnd() < 0.5) w(7, pick(['Standard', 'hep', 'Nghieng', 'Guong', 'Khong', 'La', 'Tên']));
          if (rnd() < 0.4) w(11, num(), 21, num()); if (rnd() < 0.3) w(50, num()); if (rnd() < 0.4) w(73, pick([1, 2]), 44, pick([1, 0.8])); if (rnd() < 0.2) w(46, pick([0, 9.5])); if (rnd() < 0.1) w(90, pick([0, 1, 3]), 45, 1.5, 63, 2); vec();
          if (rnd() < 0.2) { w(101, 'Embedded Object', 70, 1, 10, 1, 20, 0, 30, pick([0, 3]), 11, 5, 21, 6, 40, 99, 41, 88, 42, 1, 71, pick([0, 2]), 72, 1, 44, 5, 45, 1, 73, 0, 74, 0, 46, 0); }
        },
        INSERT: () => { w(2, pick(['K1', 'k1', ' K1 ', 'Không', '*U7'])); w(10, num(), 20, num()); if (rnd() < 0.2) w(30, num()); if (rnd() < 0.6) w(41, pick([1, -1, 2.5]), 42, pick([1, -2])); if (rnd() < 0.6) w(50, num()); if (rnd() < 0.15) w(70, pick([0, 1, 3]), 71, pick([1, 2]), 44, 10, 45, 5); if (rnd() < 0.1) w(102, '{ACAD_XDICTIONARY', 360, 'FF1', 102, '}'); vec(); },
        SPLINE: () => {
          const deg = pick([1, 2, 3, 3, 3]), n = ri(6) + 1, fl = pick([8, 8, 11, 12, 9]), nk = fl & 2 ? n + 2 * deg + 1 : n + deg + 1, z = rnd() < 0.3, tilt = rnd() < 0.5; w(70, fl, 71, deg); for (let k = 0; k < nk - (rnd() < 0.05); k++) w(40, k);
          if (fl & 4) for (let k = 0; k < n; k++) w(41, pick([1, 2])); for (let k = 0; k < n; k++) { w(10, num(), 20, num()); if (z) w(30, tilt ? num() : 5); } if (rnd() < 0.2) for (let k = 0; k < 4; k++) w(11, num(), 21, num());
        },
        HATCH: () => {
          const solid = rnd() < 0.4, as = rnd() < 0.4; w(10, 0, 20, 0, 30, pick([0, 0, 7])); vec(); w(2, solid ? 'SOLID' : pick(['ANSI31', 'ansi37', 'LA', 'ANSI34']), 70, solid ? 1 : 0, 71, as ? 1 : 0); const nl = ri(4); w(91, nl);
          for (let l = 0; l < nl; l++) {
            const f = pick([1, 16, 0, 9, 8]); if (rnd() < 0.5) { const b = ri(2), nv = ri(6); w(92, f | 2, 72, b, 73, 1, 93, nv); for (let k = 0; k < nv; k++) { w(10, num(), 20, num()); if (b && rnd() < 0.8) w(42, pick([0, 0.5, -1])); } } else {
              const ne = ri(4); w(92, f, 93, ne); for (let k = 0; k < ne; k++) { const t = 1 + ri(4); w(72, t);
                if (t === 1) w(10, num(), 20, num(), 11, num(), 21, num()); else if (t === 2) w(10, num(), 20, num(), 40, 1 + ri(9), 50, num(), 51, pick([num(), 360]), 73, ri(2)); else if (t === 3) w(10, num(), 20, num(), 11, num(), 21, num(), 40, 0.5, 50, num(), 51, pick([num(), 360]), 73, ri(2));
                else { const r = ri(2), n = 2 + ri(5), d = pick([1, 2, 3]), bad = rnd() < 0.2, m = bad ? 1 : n + d + 1; w(94, d, 73, r, 74, 0, 95, m, 96, n); for (let q = 0; q < m; q++) w(40, q); for (let q = 0; q < n; q++) { w(10, num(), 20, num()); if (r) w(42, 1); } if (rnd() < 0.5) { const nf = pick([0, 3]); w(97, nf); for (let q = 0; q < nf; q++) w(11, num(), 21, num()); } } } }
            const s = as ? ri(3) : 0; w(97, s); for (let k = 0; k < s; k++) w(330, old.length ? pick(old) : '1F');
          }
          w(75, ri(3), 76, 1); if (!solid) { w(52, pick([0, 30, 45]), 41, pick([1, 2, 0]), 77, 0); const m = 1 + ri(2); w(78, m); for (let k = 0; k < m; k++) { const nd = ri(3); w(53, pick([45, 135, 0]), 43, num(), 44, num(), 45, num(), 46, num(), 79, nd); for (let q = 0; q < nd; q++) w(49, num()); } }
          w(98, 1, 10, num(), 20, num()); if (rnd() < 0.05) w(450, 1, 451, 0, 460, 0.5, 461, 0, 452, 0, 462, 0, 453, 2, 463, 0, 63, 5, 421, 255, 463, 1, 63, 2, 421, 16776960, 470, 'LINEAR');
        },
        LWPOLYLINE: () => { w(90, 3, 70, 1); for (let k = 0; k < 3; k++) w(10, num(), 20, num()); },
      };
      const ent = (ty) => { const H = (h++).toString(16).toUpperCase(); w(0, ty, 5, H, 100, 'AcDbEntity', 8, pick(['0', 'A'])); if (ty === 'LWPOLYLINE') old.push(H); if (rnd() < 0.05) w(67, 1); if (rnd() < 0.03) w(60, 1); if (rnd() < 0.2) w(62, ri(9)); T[ty](); if (rnd() < 0.05) w(1001, 'AcDbBlockRepETag', 1070, 1, 1071, 3, 1005, 'AB'); };
      const TY = ['MTEXT', 'INSERT', 'SPLINE', 'HATCH', 'HATCH', 'LWPOLYLINE'];
      w(0, 'SECTION', 2, 'BLOCKS', 0, 'BLOCK', 2, '*U7', 10, 0, 20, 0, 0, 'ENDBLK', 0, 'BLOCK', 2, 'K1', 10, 0, 20, 0); for (let k = 0; k < n / 4; k++) ent(pick(TY.filter((x) => x !== 'INSERT'))); w(0, 'ENDBLK', 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES'); for (let k = 0; k < n; k++) ent(pick(TY)); w(0, 'ENDSEC', 0, 'EOF'); return o.join('\n') + '\n';
    };
    const dump = (d) => JSON.stringify([d.model, d.layouts, Object.fromEntries(Object.entries(d.blocks).map(([k, b]) => [k, b.ents]))], (k, v) => (typeof v === 'number' && !isFinite(v) ? String(v) : v));
    const both = (u) => [false, true].map((on) => { CAD.DXF.ENT_RS = on; try { const q = new CAD.Doc(), st = CAD.DXF.load(q, u); return [q, dump(q) + JSON.stringify(st)]; } finally { delete CAD.DXF.ENT_RS; } });
    const txt = make(2400), [[a, A], [, B]] = both(txt); let i = 0; while (i < A.length && A[i] === B[i]) i++;
    ok(A === B && a.model.length > 1500, 'DXF ngẫu nhiên 2400 đối tượng: Rust dựng giống JS' + (A === B ? '' : ' — JS ' + A.slice(Math.max(0, i - 200), i + 80) + ' ## RS ' + B.slice(Math.max(0, i - 40), i + 80)));
    const cnt = {}; for (const x of CAD.DXF.parse(txt, null, { ents: true }).entities) if (x.e) cnt[x.type] = (cnt[x.type] || 0) + 1; ok(['MTEXT', 'INSERT', 'SPLINE', 'HATCH'].every((k) => cnt[k] > 80), 'Rust dựng đủ 4 loại mới ' + JSON.stringify(cnt));
    for (const v of ['AC1015', 'AC1032']) { const q = new CAD.Doc(); CAD.DXF.load(q, make(300)); const [[, x], [, y]] = both(CAD.DWG.write(q, { version: v })); ok(x === y && x.length > 10000, 'DWG ' + v + ': Rust dựng giống JS'); }
  }
  // 1.6.78: DIMENSION, LEADER, ATTDEF, INSERT có thuộc tính do Rust dựng, giống hệt bản JS
  {
    console.log('— 1.6.78: dựng DIMENSION, LEADER, ATTDEF, INSERT có thuộc tính bằng Rust');
    let sd = 23; const rnd = () => (sd = (Math.imul(sd, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff, ri = (n) => Math.floor(rnd() * n), pick = (L) => L[ri(L.length)], num = () => pick([() => (rnd() * 200 - 100).toFixed(5), () => String(ri(30) - 10), () => '0'])();
    const make = (n, nds, guong) => {
      const o = [], w = (...a) => { for (const x of a) o.push(String(x)); }; let h = 256; const ann = [];
      w(0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'STYLE'); for (const [nm, ob, g] of [['Standard', 0, 0], ['Hep', 0, 0], ['Nghieng', 12, 0], ['Guong', 0, 2]].slice(0, guong ? 4 : 2)) w(0, 'STYLE', 2, nm, 40, 0, 41, 1, 50, ob, 71, g);
      w(0, 'ENDTAB', 0, 'TABLE', 2, 'DIMSTYLE'); for (const [k, nm] of ['Standard', 'Kiểu Đo', 'iso-25'].slice(0, nds).entries()) w(0, 'DIMSTYLE', 105, 'D' + k, 2, nm, 70, 0, 40, k + 1, 140, 2.5, 41, 2.5); w(0, 'ENDTAB', 0, 'ENDSEC');
      const ov = () => { // biến ghi đè riêng
        if (rnd() < 0.6) return; w(1001, 'ACAD', 1000, 'DSTYLE', 1002, '{');
        for (let k = ri(5); k >= 0; k--) { const [c, g, v] = pick([[40, 1040, 2], [41, 1040, '3.5'], [140, 1040, 1.25], [77, 1070, 1], [271, 1070, 3], [176, 1070, 1], [142, 1040, pick([0, 1])], [173, 1070, pick([0, 1])], [3, 1000, pick(['<> mm', 'mm', '<>', 'Đ<>x<>y', ''])], [341, 1005, 'b1'], [342, 1005, pick(['B1', '0', 'FFF'])], [343, 1005, 'B1'], [344, 1005, '0'], [340, 1005, '11'], [69, 1070, 1], [4, 1000, '[<>]'], [45, 1040, 'x']]); w(1070, c, g, v); }
        if (rnd() < 0.9) w(1002, '}'); if (rnd() < 0.1) w(1001, 'KHAC', 1070, 40, 1040, 9);
      };
      const attr = (def) => {
        w(10, num(), 20, num()); if (rnd() < 0.9) w(40, pick([2.5, 4])); w(1, pick(['Chữ', 'A%%d', '', '%%c20', '\\U+00D8x', '  cách '])); if (def && rnd() < 0.8) w(3, pick(['Nhập giá trị', '%%p', ''])); w(2, pick(['TAG', 'tên', 'Số', ' x ', 'ß', '']));
        w(70, ri(16)); if (rnd() < 0.4) w(50, num()); if (rnd() < 0.3) w(41, pick([1, 0.8])); if (rnd() < 0.2) w(51, pick([0, 15, 350])); if (rnd() < 0.5) w(7, pick(['Standard', 'Hep', 'nghieng', 'Guong', 'La', 'Tên'])); if (rnd() < 0.1) w(71, pick([0, 2, 4]));
        if (rnd() < 0.5) w(72, ri(6), 74, ri(4)); if (rnd() < 0.5) w(11, num(), 21, num()); if (rnd() < 0.1) w(230, pick([1, -1])); if (rnd() < 0.08) w(101, 'Embedded Object', 70, 1, 10, 1, 20, 2, 40, 3, 41, 20, 71, 1 + ri(9), 1, 'dòng 1\\Pdòng 2', 11, 0, 21, 1);
        if (rnd() < 0.05) w(1001, 'CADIQQ', 1000, '{"t":"ml","v":"a\\nb"}');
      };
      const T = {
        DIMENSION: () => {
          const t = pick([0, 0, 1, 2, 3, 4, 5, 6]); if (rnd() < 0.7) w(2, pick(['*D1', '*d2', '*D3', '*D9'])); w(70, t | pick([0, 32, 160])); if (rnd() < 0.5) w(1, pick(['<>', 'Chữ', '%%c<>', '<> H7', '<>%%p0.1', '<>\\H0.7x;\\S+0.1^-0.2;', '', 'a\\Pb']));
          if (rnd() < 0.7) w(3, pick(['Standard', 'KIỂU ĐO', ' iso-25 ', 'ISO-25', 'La'])); for (const c of [10, 11, 13, 14, 15, 16]) if (rnd() < 0.93) w(c, num(), c + 10, num()); if (rnd() < 0.3) w(30, num()); if (rnd() < 0.5) w(50, pick([num(), 90])); if (rnd() < 0.3) w(40, pick([0, 5])); if (rnd() < 0.1) w(230, -1); ov();
        },
        LEADER: () => {
          if (rnd() < 0.8) w(3, pick(['Standard', 'kiểu đo', 'La'])); if (rnd() < 0.7) w(71, ri(2), 72, ri(2), 73, ri(4)); if (rnd() < 0.5) w(74, ri(2), 40, pick([0, 2.5]), 41, pick([0, 9])); const n = 1 + ri(4), z = rnd() < 0.3, tilt = rnd() < 0.5;
          for (let k = 0; k < n; k++) { w(10, num(), 20, num()); if (z) w(30, tilt ? num() : 4); } if (rnd() < 0.6) w(340, ann.length && rnd() < 0.8 ? pick(ann) : pick(['0', 'EEE'])); if (rnd() < 0.5) w(211, 1, 221, 0, 212, num(), 222, num(), 213, num(), 223, num()); if (rnd() < 0.1) w(230, -1); ov();
        },
        ATTDEF: () => attr(true),
        INSERT: () => { w(2, pick(['K1', 'k1', 'Không'])); if (rnd() < 0.9) w(66, 1); w(10, num(), 20, num()); if (rnd() < 0.2) w(30, num()); if (rnd() < 0.5) w(41, pick([1, -1, 2.5]), 42, pick([1, -2])); if (rnd() < 0.5) w(50, num()); if (rnd() < 0.1) w(70, 2, 71, 1, 44, 10); if (rnd() < 0.1) w(230, -1); },
        MTEXT: () => w(10, num(), 20, num(), 40, 2.5, 71, 1, 1, 'chú thích'),
      };
      const head = (ty) => { const H = (h++).toString(16).toUpperCase(); w(0, ty, 5, H, 100, 'AcDbEntity', 8, pick(['0', 'A'])); if (rnd() < 0.2) w(62, pick([0, 1, 256, 7])); if (rnd() < 0.1) w(370, 30); if (rnd() < 0.1) w(48, 2); if (rnd() < 0.1) w(6, 'hidden'); return H; };
      const ent = (ty) => { const H = head(ty); if (ty === 'MTEXT') ann.push(H); if (rnd() < 0.05) w(67, 1); if (rnd() < 0.03) w(60, 1); T[ty](); if (ty === 'INSERT') { for (let k = ri(4); k > 0; k--) { head('ATTRIB'); attr(false); } w(0, 'SEQEND', 5, (h++).toString(16)); } };
      const L = (a, b, c, d, col) => { w(0, 'LINE', 5, (h++).toString(16), 8, '0'); if (col) w(62, col); w(10, a, 20, b, 11, c, 21, d); };
      w(0, 'SECTION', 2, 'BLOCKS');
      w(0, 'BLOCK', 2, 'Mui', 10, 0, 20, 0); L(-1, -1, 1, 1); w(0, 'ENDBLK');
      w(0, 'BLOCK', 2, '*D1', 10, 0, 20, 0); L(0, 0, 0, 9, 3); L(0, 9, 20, 9); w(0, 'SOLID', 8, '0', 10, 0, 20, 9, 11, 2, 21, 9.3, 12, 2, 22, 8.7, 13, 2, 23, 8.7, 0, 'MTEXT', 8, '0', 62, 2, 10, 10, 20, 10, 40, 2.5, 71, 5, 1, '20', 0, 'ENDBLK');
      w(0, 'BLOCK', 2, '*D2', 10, 0, 20, 0); L(0, 0, 5, 5); for (const x of [0, 9]) w(0, 'INSERT', 8, '0', 2, x ? 'Mui' : '_Oblique', 10, x, 20, 0, 41, 3, 42, 3); w(0, 'INSERT', 8, '0', 2, 'Mui', 10, 5, 20, 0, 41, 3, 42, 3, 0, 'TEXT', 8, '0', 10, 1, 20, 1, 40, 2.5, 1, 'x', 0, 'ENDBLK');
      w(0, 'BLOCK', 2, '*D3', 10, 0, 20, 0, 0, 'POINT', 8, 'Defpoints', 10, 0, 20, 0, 0, 'ENDBLK', 0, 'BLOCK', 2, 'K1', 10, 0, 20, 0); for (let k = 0; k < n / 5; k++) ent(pick(['ATTDEF', 'DIMENSION', 'LEADER', 'MTEXT']));
      w(0, 'ENDBLK', 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES'); for (let k = 0; k < n; k++) ent(pick(['DIMENSION', 'DIMENSION', 'LEADER', 'INSERT', 'ATTDEF', 'MTEXT'])); w(0, 'ENDSEC', 0, 'EOF'); return o.join('\n') + '\n';
    };
    const dump = (d) => JSON.stringify([d.model, d.layouts, d.syms, Object.fromEntries(Object.entries(d.blocks).map(([k, b]) => [k, b.ents]))], (k, v) => (typeof v === 'number' && !isFinite(v) ? String(v) : v));
    const both = (u) => [false, true].map((on) => { CAD.DXF.ENT_RS = on; try { const q = new CAD.Doc(), st = CAD.DXF.load(q, u); return [q, dump(q) + JSON.stringify(st)]; } finally { delete CAD.DXF.ENT_RS; } });
    const cnt = {}; for (const [nds, guong] of [[1, false], [3, true]]) {
      const txt = make(1500, nds, guong), [[a, A], [, B]] = both(txt); let i = 0; while (i < A.length && A[i] === B[i]) i++;
      ok(A === B && a.model.length > 900, `DXF ngẫu nhiên 1500 đối tượng, ${nds} kiểu kích thước: Rust dựng giống JS` + (A === B ? '' : ' — JS ' + A.slice(Math.max(0, i - 300), i + 80) + ' ## RS ' + B.slice(Math.max(0, i - 40), i + 80)));
      for (const x of CAD.DXF.parse(txt, null, { ents: true }).entities) if (x.e) { const k = x.type === 'INSERT' ? (x.e._attW ? 'INSERT có thuộc tính' : '') : x.type === 'DIMENSION' ? x.e.dt : x.type; cnt[k] = (cnt[k] || 0) + 1; }
    }
    ok(['linear', 'aligned', 'angular', 'radius', 'diameter', 'LEADER', 'ATTDEF', 'INSERT có thuộc tính'].every((k) => cnt[k] > 40), 'Rust dựng đủ các loại mới ' + JSON.stringify(cnt));
    for (const v of ['AC1015', 'AC1032']) { const q = new CAD.Doc(); CAD.DXF.load(q, make(250, 3, false)); const [[, x], [, y]] = both(CAD.DWG.write(q, { version: v })); ok(x === y && x.length > 10000, 'DWG ' + v + ': Rust dựng giống JS'); }
  }
  // 1.6.79: OFFSET đa tuyến, elip, spline tính bằng Rust (off.rs, crv.rs), trùng từng bit với bản JS cũ (backup/js/ploffset.js, crvoffset.js)
  {
    console.log('— 1.6.79: OFFSET bằng Rust');
    let sd = 97; const rnd = () => (sd = (Math.imul(sd, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff, ri = (n) => Math.floor(rnd() * n), pick = (L) => L[ri(L.length)], CV = CAD.Curves, J = JSON.stringify;
    let np = 0, sp = 0, nc = 0, sc = 0, bad = ''; const side = () => ({ x: (rnd() - 0.2) * 100, y: (rnd() - 0.5) * 60 });
    for (let t = 0; t < 500; t++) {
      const n = 2 + ri(pick([4, 12, 40])), gr = rnd() < 0.4, pts = []; let x = 0, y = 0;
      for (let i = 0; i < n; i++) { x += (rnd() - 0.35) * 20; y += (rnd() - 0.5) * 20; if (gr) { x = Math.round(x / 5) * 5; y = Math.round(y / 5) * 5; } pts.push({ x, y, b: rnd() < 0.3 ? pick([1, -1, 0.5, (rnd() - 0.5) * 3, 1e-10]) : 0 }); }
      const e = { type: 'pline', layer: '0', pts, closed: rnd() < 0.5 }, d = pick([0.1, 1, 3, 8, 30]), s = side(), a = J(CAD.PlOffset.offsetPline(e, d, s)), b = J(E.offsetAll(e, d, s)); np++; if (a === b) sp++; else bad = bad || J({ e, d, s }).slice(0, 300);
    }
    for (let t = 0; t < 45; t++) {
      let c; if (t % 3 === 0) c = { type: 'ellipse', c: { x: 3, y: 5 }, maj: { x: 20 * rnd() + 1, y: rnd() * 20 }, ratio: pick([0.2, 0.5, 0.9, 1]), t1: rnd() < 0.5 ? 0 : rnd() * 6, t2: rnd() < 0.5 ? Math.PI * 2 : rnd() * 6 };
      else { const P = Array.from({ length: 4 + ri(8) }, (_, i) => ({ x: i * 8 + rnd() * 20, y: rnd() * 40 })), f = t % 3 === 1 ? CV.fitSpline(P, rnd() < 0.4) : CV.cvSpline(P, pick([1, 2, 3, 4]), rnd() < 0.3); if (!f) continue; c = Object.assign({ type: 'spline' }, f); if (rnd() < 0.3) c.w = c.ctrl.map(() => pick([1, 2, 0.7])); }
      c.layer = '0'; const d = pick([0.5, 2, 6]), s = side(), a = J(CV.offsetAll(c, d, s)), b = J(E.offsetAll(c, d, s)); nc++; if (a === b) sc++; else bad = bad || J({ c, d, s }).slice(0, 300);
    }
    ok(np === 500 && sp === np, `OFFSET đa tuyến ngẫu nhiên giống bản JS cũ ${sp}/${np} ${bad}`); ok(nc >= 40 && sc === nc, `OFFSET elip, spline ngẫu nhiên giống bản JS cũ ${sc}/${nc} ${bad}`);
    const W = { type: 'pline', layer: '0', closed: false, pts: Array.from({ length: 60000 }, (_, i) => ({ x: i * 2, y: 10 * Math.sin(i * 0.3), b: 0 })) }; { const r = E.offsetAll(W, 1, { x: 10, y: 99 }); ok(r.length === 1 && r[0].pts.length > 50000, 'OFFSET đa tuyến 60 000 đỉnh: bộ nhớ WASM lớn lên giữa chừng vẫn đúng'); }
    let err = 0; for (const pts of [[{ x: NaN, y: 0 }, { x: 1, y: 1 }], [{ x: 0, y: 0 }], [], [{ x: 0, y: 0 }, { x: 0, y: 0 }], [{ x: 1e300, y: 0, b: 1 }, { x: -1e300, y: 1e300 }, { x: 5, y: 5 }]]) for (const d of [1, 0, -1, Infinity, NaN, 1e200]) for (const closed of [true, false]) try { if (!Array.isArray(E.offsetAll({ type: 'pline', pts, closed }, d, { x: 3, y: 3 }))) err++; } catch (z) { err++; }
    ok(err === 0 && E.offsetAll(W, 0, { x: 0, y: 9 }).length === 0, 'OFFSET dữ liệu hỏng, khoảng cách lạ: không lỗi'); ok(CAD.Offset.ready() && CV.partsOf({ type: 'ellipse', c: { x: 0, y: 0 }, maj: { x: 2, y: 0 }, ratio: 0.5, t1: 0, t2: Math.PI * 2 })[0].br.length === 7, 'phần trơn của elip');
  }
  // 1.6.80: OVERKILL tính bằng Rust (ovk.rs), giống bản JS cũ (backup/js/overkill.js)
  {
    console.log('— 1.6.80: OVERKILL bằng Rust');
    const NEW = CAD.Overkill, box = { CAD: Object.assign({}, CAD, { E: Object.assign({}, CAD.E) }) }; for (const f of ['curves', 'overkill']) new Function('globalThis', fs.readFileSync(path.join(__dirname, '../backup/js/' + f + '.js'), 'utf8'))(box); const OLD = box.CAD.Overkill, P = (x, y) => ({ x, y });
    let sd = 80; const rnd = () => (sd = (Math.imul(sd, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff, ri = (n) => Math.floor(rnd() * n), pick = (L) => L[ri(L.length)];
    const can = (v) => (Array.isArray(v) ? v.map(can) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).filter((k) => v[k] != null && v[k] !== false && v[k] !== 0).sort().map((k) => [k, can(v[k])])) : v), S = (L) => L.map((x) => JSON.stringify(can(x))).sort(), J = (r) => JSON.stringify([r.dup, r.over, S(r.del), S(r.set), S(r.add)]);
    let n = 0, eq = 0, del = 0, set = 0, add = 0, touched = 0, bad = ''; const jit = () => (rnd() < 0.15 ? (rnd() - 0.5) * pick([1e-9, 1e-7, 3e-6, 1e-3]) : 0), an = () => ri(8) * Math.PI / 4 + jit() * 0.1;
    for (let t = 0; t < 400; t++) {
      const d = new CAD.Doc(), dir = pick([[1, 0], [0, 1], [3, 4], [0.6, -0.35]]), kinds = pick([[0], [1], [4], [3], [0, 4], [1, 4], [0, 1, 2, 3, 4, 5, 6]]), pt = () => { const s = ri(8) * pick([4, 4, 2]), o = ri(3) * 5; return P(s * dir[0] + o * dir[1] + jit(), s * dir[1] - o * dir[0] + jit()); };
      for (let i = 5 + ri(40); i--;) {
        const k = pick(kinds), a = { layer: pick(['0', '0', 'A']), color: pick(['BYLAYER', 'ByLayer', 1]), lt: 'BYLAYER', lw: -1, ...(rnd() < 0.05 ? { ltgen: true } : {}) }; let e;
        if (k === 0) e = { type: 'line', ...a, p1: pt(), p2: pt() }; else if (k === 1) e = { type: 'arc', ...a, c: P(ri(2) * 7 + jit(), jit()), r: pick([5, 8]) + jit(), a1: an(), a2: an() }; else if (k === 2) e = { type: 'circle', ...a, c: P(ri(2) * 7, 0), r: pick([5, 8]) };
        else if (k === 3) { const s = pick([1, -1]); e = { type: 'ellipse', ...a, c: P(ri(2) * 7, jit()), maj: P(s * 6, s * pick([0, 2])), ratio: pick([0.5, 0.3]), t1: an(), t2: an() }; }
        else if (k === 4) { const w = pick([0, 0, 2]); e = { type: 'pline', ...a, closed: rnd() < 0.3, pts: Array.from({ length: 2 + ri(6) }, () => ({ ...pt(), b: rnd() < 0.15 ? pick([1, -1]) : 0, ...(w ? { sw: w, ew: rnd() < 0.1 ? 1 : w } : {}) })) }; }
        else if (k === 5) e = { type: 'spline', ...a, ...CAD.Curves.cvSpline(Array.from({ length: 4 }, () => P(ri(3) * 4, ri(3) * 4)), 3, false) }; else e = { type: 'text', ...a, p: P(ri(2) * 5, 0), h: 2.5, text: pick(['a', 'b']), rot: 0 };
        d.add(e, true); if (rnd() < 0.12) d.add({ ...JSON.parse(JSON.stringify(e)), id: undefined }, true);
      }
      const L = [...d.model]; if (t % 4 === 0) Object.defineProperty(d, 'entities', { value: [...L, { type: 'hatch', assoc: { src: L.filter(() => rnd() < 0.25).map((e) => e.id) } }], configurable: true });
      const o = { tol: pick([1e-6, 0, 0.01, 0.5]), pl: rnd() < 0.85, part: rnd() < 0.85, end: rnd() < 0.85, keep: rnd() < 0.15, ignore: rnd() < 0.2 ? ['Color'] : [] }, z = JSON.stringify(L), b = NEW.run(L, o, d); if (JSON.stringify(L) !== z) touched++; n++; del += b.del.length; set += b.set.length; add += b.add.length; if (J(OLD.run(L, o, d)) === J(b)) eq++; else bad = bad || JSON.stringify(o);
    }
    ok(eq === n && del > 1000 && set > 300 && add > 50, `OVERKILL 400 bản vẽ ngẫu nhiên giống bản JS cũ: ${eq}/${n} (xoá ${del}, sửa ${set}, thêm ${add}) ${bad}`); ok(touched === 0, 'OVERKILL: không sửa đối tượng gốc khi tính');
    { let same = 0, cut = 0; for (let t = 0; t < 400; t++) { const w = pick([0, 0, 2]), e = { type: 'pline', layer: '0', closed: rnd() < 0.4, pts: Array.from({ length: 2 + ri(12) }, () => ({ x: ri(4) * 5 + jit(), y: ri(2) * 5, b: rnd() < 0.2 ? pick([1, -1, 0.4]) : 0, ...(w ? { sw: w, ew: w } : {}) })) }, a = OLD.cleanPline(e, 1e-6), b = NEW.cleanPline(e, 1e-6); if (b !== e) cut++; if ((a === e) === (b === e) && JSON.stringify(can(a)) === JSON.stringify(can(b))) same++; } ok(same === 400 && cut > 50, `dọn đa tuyến giống bản JS cũ ${same}/400 (${cut} có đổi)`); }
    const A = { layer: '0' }, G2 = []; for (let i = 0; i < 1000; i++) G2.push({ id: i + 1, type: 'line', ...A, p1: P(i * 10, 0), p2: P(i * 10, 9e4) }, { id: i + 5001, type: 'line', ...A, p1: P(0, i * 10), p2: P(9e4, i * 10) }); { const r = NEW.run(G2, {}, null); ok(!r.del.length && !r.set.length && !r.add.length, 'OVERKILL lưới 2.000 đường cắt nhau: không gộp nhầm'); }
    let err = 0; for (const e of [{ type: 'line', p1: P(NaN, 0), p2: P(1, 1) }, { type: 'line', p1: P(0, 0), p2: P(0, 0) }, { type: 'arc', c: P(0, 0), r: 0, a1: 0, a2: 1 }, { type: 'ellipse', c: P(0, 0), maj: P(0, 0), ratio: 0 }, { type: 'pline', pts: [] }, { type: 'pline', closed: true, pts: [P(1, 1), P(1, 1), P(1, 1)] }, { type: 'pline', pts: [P(1, 1), P(NaN, 1), P(3, 1)] }]) try { NEW.run([1, 2, 3].map((id) => ({ ...e, id, ...A })), {}, null); } catch (z) { err++; }
    { const X = CAD.GL.GLK.ex; CAD.GL.GLK.ex = null; try { if (NEW.ready() || NEW.run(G2, {}, null).del.length) err++; } catch (z) { err++; } CAD.GL.GLK.ex = X; } ok(err === 0 && NEW.ready(), 'OVERKILL dữ liệu hỏng, chưa nạp WebAssembly: không lỗi');
  }
  // 1.6.81: thuật toán spline tính bằng Rust (spl.rs), trùng từng bit với bản JS cũ (backup/js/curves.js)
  {
    console.log('— 1.6.81: spline bằng Rust');
    const NEW = CAD.Curves, box = { CAD: Object.assign({}, CAD, { E: Object.assign({}, CAD.E) }) }; for (const f of ['curves', 'overkill']) new Function('globalThis', fs.readFileSync(path.join(__dirname, '../backup/js/' + f + '.js'), 'utf8'))(box); const OLD = box.CAD.Curves, P = (x, y) => ({ x, y });
    let sd = 81; const rnd = () => (sd = (Math.imul(sd, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff, ri = (n) => Math.floor(rnd() * n), pick = (L) => L[ri(L.length)];
    const can = (v) => (Array.isArray(v) ? v.map(can) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).filter((k) => v[k] != null && v[k] !== false && v[k] !== 0).sort().map((k) => [k, can(v[k])])) : v), S = (v) => JSON.stringify(can(v));
    const n = {}, bad = {}, run = (k, f) => { n[k] = (n[k] || 0) + 1; if (S(f(OLD)) !== S(f(NEW))) bad[k] = (bad[k] || 0) + 1; }, pts = (m, o) => Array.from({ length: m }, (_, i) => P(o + i * 8 + rnd() * 20, rnd() * 40));
    for (let t = 0; t < 250; t++) {
      const o = pick([0, 0, 1e6]), s = t % 3 ? OLD.cvSpline(pts(2 + ri(10), o), 1 + ri(5), rnd() < 0.3) : OLD.fitSpline(pts(3 + ri(8), o), rnd() < 0.4); if (!s) continue; delete s.fit; if (rnd() < 0.3) s.w = s.ctrl.map(() => pick([1, 2, 0.7])); const [a, b] = OLD.sDom(s), at = () => a + (b - a) * rnd();
      const q = P(o + rnd() * 90 - 10, rnd() * 60 - 10), u = at(), v = at(), w = at(); run('tham số gần nhất', (V) => V.sParam(s, q)); if (u !== v) run('đoạn con', (V) => V.subSpline(s, Math.min(u, v), Math.max(u, v))); run('chèn nút', (V) => V.insertKnot(s, w)); run('nâng bậc', (V) => V.elevate(s));
      const F = pts(1 + ri(12), o), tn = () => (rnd() < 0.5 ? null : P(rnd() - 0.5, rnd() - 0.5)), t0 = tn(), t1 = tn(), kp = ri(3), closed = rnd() < 0.4; if (rnd() < 0.2) F.push({ ...F[0] }); if (rnd() < 0.2) F.splice(1, 0, { ...F[0] });
      run('qua điểm', (V) => V.fitSpline(F, closed)); run('tiếp tuyến', (V) => V.fitTangents(F, t0, t1, kp)); run('kiểu AutoCAD', (V) => V.fitAcad(F, { t0, t1, kp, closed }));
    }
    ok(!Object.keys(bad).length && Object.keys(n).length === 7, 'trùng từng bit với bản JS cũ ' + JSON.stringify(bad)); ok(n['nâng bậc'] > 200, 'đủ mẫu thử ' + JSON.stringify(n));
    let same = 0, del = 0, set = 0; const J = (r) => JSON.stringify([r.over, r.del.map(S).sort(), r.set.map(S).sort()]);
    for (let t = 0; t < 60; t++) {
      const d = new CAD.Doc(), base = OLD.cvSpline(Array.from({ length: 4 + ri(5) }, (_, i) => P(i * 9 + rnd() * 5, rnd() * 30)), pick([2, 3, 3, 5]), false); if (rnd() < 0.25) base.w = base.ctrl.map(() => pick([1, 1.5]));
      for (let i = 2 + ri(4); i--;) { let x = pick([0, 0.25, 0.5]), y = pick([0.6, 0.75, 1]); let s = OLD.subSpline(base, x, y); if (!s) continue; delete s.fit; if (rnd() < 0.4) OLD.reverseSpline(s); if (rnd() < 0.2) s = OLD.elevate(s) || s; d.add({ type: 'spline', layer: pick(['0', '0', 'A']), color: 'BYLAYER', lt: 'BYLAYER', lw: -1, ...s }, true); }
      const L = [...d.model], o = { tol: pick([1e-6, 1e-3]), part: rnd() < 0.85, end: rnd() < 0.85 }, r = CAD.Overkill.run(L, o, d); if (J(box.CAD.Overkill.run(L, o, d)) === J(r)) same++; del += r.del.length; set += r.set.length;
    }
    ok(same === 60 && del > 40 && set > 5, `OVERKILL ghép spline giống bản cũ ${same}/60, xoá ${del}, ghép ${set}`);
    const nap = ['../index.html', '../js/dxfworker.js', '../js/saveworker.js'].filter((f) => { const s = fs.readFileSync(path.join(__dirname, f), 'utf8'), at = (m) => s.search(new RegExp('[\'"/]' + m + '\\.js')); return !(at('curves') > 0 && at('glk-wasm') > 0 && at('gl') > at('glk-wasm')); });
    ok(!nap.length, 'chỗ nào nạp curves.js cũng nạp nhân Rust ' + nap);
    const s0 = NEW.cvSpline([P(0, 0), P(1, 2), P(3, 1), P(4, 4)], 3, false), odd = [{ ...s0, knots: [1, 2] }, { ...s0, ctrl: s0.ctrl.map(() => P(NaN, 0)) }, { ...s0, deg: 99 }, { ...s0, w: [0, 0, 0, 0] }]; let err = 0;
    for (const s of odd) for (const f of [() => NEW.subSpline(s, 0.2, 0.8), () => NEW.elevate(s), () => NEW.insertKnot(s, 0.5), () => NEW.uniteAll([{ s, key: 0 }, { s: s0, key: 0 }], 1e-6, true, true)]) try { f(); } catch (e) { err++; }
    ok(!err && NEW.fitSpline([P(NaN, 1), P(2, 2), P(3, 1)], true) === null && NEW.fitSpline([P(0, 0), P(1, 2), P(3, 1)], false).deg === 2, 'spline hỏng: không treo, không lỗi');
  }
  // 1.6.82: giao chính xác, FILLET / CHAMFER đường cong, kéo dài, PEDIT tính bằng Rust (cur.rs), trùng từng bit với bản JS cũ (backup/js/curves.js)
  {
    console.log('— 1.6.82: bo góc, vát, kéo dài, PEDIT bằng Rust');
    const NEW = CAD.Curves, box = { CAD: Object.assign({}, CAD, { E: Object.assign({}, CAD.E) }) }; new Function('globalThis', fs.readFileSync(path.join(__dirname, '../backup/js/curves.js'), 'utf8'))(box); const OLD = box.CAD.Curves, P = (x, y) => ({ x, y }), TAU = Math.PI * 2;
    let sd = 82; const rnd = () => (sd = (Math.imul(sd, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff, ri = (n) => Math.floor(rnd() * n), pick = (L) => L[ri(L.length)];
    const can = (v) => (Array.isArray(v) ? v.map(can) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).filter((k) => v[k] != null && v[k] !== false && v[k] !== 0).sort().map((k) => [k, can(v[k])])) : v), S = (v) => JSON.stringify(can(v));
    const n = {}, bad = {}, got = {}, run = (k, f) => { n[k] = (n[k] || 0) + 1; const a = f(OLD); if (S(a) !== S(f(NEW))) bad[k] = (bad[k] || 0) + 1; if (a && a !== 'LONG') got[k] = (got[k] || 0) + 1; }, pts = (m, w = 8) => Array.from({ length: m }, (_, i) => P(i * w + rnd() * 20, rnd() * 40)), an = () => pick([0, Math.PI / 2, rnd() * TAU]);
    const sp = (cl) => { const s = OLD.cvSpline(pts(3 + ri(5)), 1 + ri(4), rnd() < cl); if (rnd() < 0.25) s.w = s.ctrl.map(() => pick([1, 2, 0.7])); return { type: 'spline', ...s }; }, line = () => { const [a, b] = pts(2, pick([8, 50])); return { type: 'line', p1: a, p2: b }; };
    const el = () => { const f = rnd() < 0.3, a = rnd() * TAU, r = 5 + rnd() * 30; return { type: 'ellipse', c: P(rnd() * 60, rnd() * 40), maj: P(Math.cos(a) * r, Math.sin(a) * r), ratio: pick([1, 0.5, 0.1 + 0.9 * rnd()]), t1: f ? 0 : an(), t2: f ? TAU : an() }; }, arc = () => ({ type: 'arc', c: P(rnd() * 60, rnd() * 40), r: 3 + rnd() * 30, a1: an(), a2: an() });
    const pl = () => ({ type: 'pline', closed: false, pts: pts(2 + ri(5)).map((q) => ({ ...q, b: rnd() < 0.4 ? pick([1, -1, 0.4, -0.3]) : 0 })) }), key = (f) => f && f.T1 ? { T1: f.T1, T2: f.T2, arc: f.arc, k1: f.k1, k2: f.k2 } : f;
    for (let t = 0; t < 150; t++) {
      const e = el(), s = sp(0.2), c = pick([e, s]), q = P(rnd() * 90 - 10, rnd() * 70 - 15), l = line(), z = rnd() < 0.5, h = rnd() * pick([1, 20]), Q = pick([{ k: 'L', a: l.p1, b: l.p2 }, { k: 'A', c: P(20, 20), r: 15, a1: 0, a2: 1 }, el()]), u = OLD.sDom(s)[ri(2)];
      run('điểm gần nhất', (V) => V.eClosest(e, q)); const at = OLD.project(c, q); run('giao', (V) => V.exact(c, Q, at)); if (!Q.type && t % 3 === 0) run('chiếu', (V) => V.refineInt(c, Q, at)); run('đuôi', (V) => V.tailSpline(s, z, h * 30)); run('dài h', (V) => V.growSpline(s, z, h)); run('dài tới', (V) => V.extendSpline(s, q, z)); run('đạo hàm', (V) => V.sD12(s, u));
      const A = { e: pick([el, arc, line])(), pt: P(rnd() * 80, rnd() * 45) }, B = { e: pick([el, arc, line])(), pt: P(rnd() * 80, rnd() * 45) }, R = pick([0, 1, 3, rnd() * 20]), d = [rnd() * 15, pick([0, 2, 9])]; if (t % 10 === 0) A.e = s; run('bo góc', (V) => key(V.filletCurves(A, B, R))); run('vát', (V) => key(V.chamferCurves(A, B, ...d)));
      const F = pts(2 + ri(7)).map((p) => ({ ...p, ...(rnd() < 0.15 ? { tn: rnd() * 6 } : {}), ...(rnd() < 0.2 ? { sw: 1 + ri(2), ew: 2 } : {}) })), cl = rnd() < 0.4, k = pick([5, 6]); run('Fit', (V) => V.fitPline(F, cl)); run('Spline', (V) => V.splPline(F, cl, k, 8));
      const L = Array.from({ length: 1 + ri(3) }, () => ({ e: pick([line, arc, el, pl, () => sp(0)])(), rev: rnd() < 0.4 })); run('thành spline', (V) => V.joinToSpline(L)); run('NURBS', (V) => V.toNurbs(L[0].e));
      const g = () => P(ri(5) * 10 + (rnd() < 0.3 ? (rnd() - 0.5) * pick([1e-7, 0.5, 3]) : 0), ri(5) * 10), J = Array.from({ length: 1 + ri(10) }, () => ({ pts: Array.from({ length: 2 + ri(4) }, () => ({ ...g(), b: rnd() < 0.25 ? pick([1, -1, 0.4]) : 0, ...(rnd() < 0.2 ? { sw: ri(3), ew: ri(3) } : {}) })) })), m = pick(['add', 'ext', 'both']), f = pick([0, 0.5, 4, 12]); run('Join', (V) => V.joinPlines(JSON.parse(JSON.stringify(J)), m, f));
    }
    ok(!Object.keys(bad).length && Object.keys(n).length === 14, 'trùng từng bit với bản JS cũ ' + JSON.stringify(bad)); ok(got['bo góc'] > 60 && got['vát'] > 40 && got['NURBS'] > 100, 'đủ mẫu có kết quả ' + JSON.stringify(got));
    const big = Array.from({ length: 1500 }, (_, i) => ({ pts: [{ x: i, y: i % 7, b: 0 }, { x: i + 1, y: (i + 1) % 7, b: 0 }] })).sort((a, b) => (a.pts[0].x * 7919 % 1500) - (b.pts[0].x * 7919 % 1500)), one = NEW.joinPlines(big, 'both', 0); ok(one.length === 1 && one[0].pts.length === 1501 && one[0].from.length === 1500, 'nối 1.500 đoạn lộn xộn thành một đa tuyến');
    let err = 0; const s0 = sp(0), odd = [{ ...s0, ctrl: s0.ctrl.map(() => P(NaN, 0)) }, { ...el(), maj: P(0, 0) }, { type: 'line', p1: P(1, 1), p2: P(1, 1) }, { type: 'circle', c: P(0, 0), r: 0 }]; for (const a of odd) for (const b of odd) for (const f of [() => NEW.filletCurves({ e: a, pt: P(1, 1) }, { e: b, pt: P(2, 0) }, 1), () => NEW.chamferCurves({ e: a, pt: P(1, 1) }, { e: b, pt: P(2, 0) }, 1, 1), () => NEW.exact(a, b, P(1, 1))]) try { f(); } catch (x) { err++; } ok(!err, 'hình hỏng: không treo, không lỗi');
  }
  // 1.6.83: bộ ghi DXF 2018 / DWG: từng đối tượng do Rust viết ra cặp mã (entw.rs), trùng từng byte với bản JS cũ (backup/js/dxf2018.js)
  {
    console.log('— 1.6.83: ghi đối tượng DXF / DWG bằng Rust');
    const OLD = oldDxf(), P = (x, y) => ({ x, y }); let sd = 83; const rnd = () => (sd = (Math.imul(sd, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff, ri = (n) => Math.floor(rnd() * n), pick = (L) => L[ri(L.length)], on = (p) => rnd() < p, R = (a) => (rnd() - 0.5) * a, pt = () => P(R(1000), R(1000));
    const txt = () => pick(['a', 'Tiếng Việt\u0007x', '%%c30', 'ệ'.repeat(ri(400)), 'dòng 1\ndòng 2\tq', 'x'.repeat(ri(600)), '', '日本\n' + 'éệ'.repeat(ri(300))]);
    const base = () => ({ layer: pick(['0', 'Lớp A', 'B|c']), color: pick(['BYLAYER', 'BYBLOCK', ri(256), '#' + ri(1 << 24).toString(16).padStart(6, '0')]), lt: pick(['BYLAYER', 'CENTER', 'ByBlock']), lw: pick([-1, -2, -3, rnd() * 2.2, 0.25, 0]), ...(on(0.2) ? { tr: pick(['BYBLOCK', ri(100), 0]) } : {}), ...(on(0.2) ? { lts: pick([1, 0, rnd() * 3]) } : {}) });
    const loop = () => { const n = 3 + ri(5), c = pt(), q = 5 + rnd() * 200; return Array.from({ length: n }, (_, i) => ({ x: c.x + Math.cos((i * 6.283) / n) * q, y: c.y + Math.sin((i * 6.283) / n) * q, ...(on(0.4) ? { b: R(2) } : {}) })); };
    const text = () => ({ type: 'text', p: pt(), h: rnd() * 9 + 0.1, rot: on(0.5) ? 0 : R(20), text: txt(), ha: ri(6), va: ri(4), ...(on(0.3) ? { wf: pick([1, 0.8]) } : {}), ...(on(0.3) ? { ob: R(60) } : {}), ...(on(0.3) ? { sk: [-1, 0] } : {}), ...(on(0.3) ? { up: true } : {}), ...(on(0.5) ? { style: pick(['kiểu 1', 'Lạ', 'Standard']) } : {}) });
    const gen = {
      line: () => ({ type: 'line', p1: pt(), p2: pt() }), circle: () => ({ type: 'circle', c: pt(), r: rnd() * 50 }), arc: () => ({ type: 'arc', c: pt(), r: rnd() * 50, a1: R(20), a2: R(20) }), point: () => ({ type: 'point', p: pt() }),
      pline: () => { const m = ri(3), g = rnd() * 5; return { type: 'pline', closed: on(0.5), ltgen: on(0.2), pts: Array.from({ length: 1 + ri(8) }, () => ({ ...pt(), ...(m === 1 ? { sw: g, ew: g } : m === 2 && on(0.5) ? { sw: rnd() * 4, ew: rnd() * 4 } : {}), ...(on(0.3) ? { b: R(4) } : {}) })) }; },
      ellipse: () => ({ type: 'ellipse', c: pt(), maj: P(R(90), R(90)), ratio: rnd(), ...(on(0.5) ? { t1: R(14), t2: R(14) } : { t1: 0, t2: Math.PI * 2 }) }),
      spline: () => { const L = Array.from({ length: 4 + ri(8) }, pt), s = on(0.5) ? CAD.Curves.fitSpline(L, on(0.4)) : CAD.Curves.cvSpline(L, 1 + ri(4), on(0.4)); if (!s) return gen.line(); if (!s.fit && on(0.4)) s.w = s.ctrl.map(() => pick([1, 2, 0.7])); return { type: 'spline', ...s, ...(s.fit && on(0.5) ? { kp: ri(3) } : {}) }; },
      solid: () => ({ type: 'solid', pts: Array.from({ length: 3 + ri(2) }, pt) }), text,
      attdef: () => { const e = Object.assign(text(), { type: 'attdef', tag: pick(['TAG', 'ô', '']), prompt: txt(), def: txt(), hidden: on(0.2), constant: on(0.2) }); delete e.text; return e; },
      hatch: () => ({ type: 'hatch', pat: pick(['SOLID', 'ANSI31', 'AR-CONC', 'ESCHER']), scale: rnd() * 4 + 0.1, ang: R(6), loops: Array.from({ length: 1 + ri(3) }, loop), ...(on(0.2) ? { isl: ri(3) } : {}), ...(on(0.2) ? { org: pt() } : {}), ...(on(0.15) ? { grad: { name: 'LINEAR', c1: '#12ff3' + ri(9), c2: '#ab00' + (10 + ri(80)), one: on(0.5) } } : {}), ...(on(0.15) ? { pdef: [[R(300), R(9), R(9), R(9), R(9), 1, -1], [45, 0, 0, 1, 2]] } : {}) }),
    };
    const K = Object.keys(gen), mk = () => Object.assign(gen[pick(K)](), base()), seen = {}; let n = 0, bad = 0;
    for (let t = 0; t < 30; t++) {
      const d = new CAD.Doc(); ctx.CAD.curDoc = d; d.syms = Object.assign({}, d.syms, { ts: [{ n: 'Standard', f: 'arial.ttf', gen: ri(4) * 2 }, { n: 'Kiểu 1', f: 'txt.shx', gen: ri(4) * 2 }] });
      const mine = (e) => { seen[e.type] = (seen[e.type] || 0) + 1; n++; return e; };
      d.blocks.KB = { name: 'KB', base: pt(), ents: Array.from({ length: 15 }, () => mine(mk())) }; for (let i = 0; i < 40; i++) d.add(mine(mk()));
      for (let i = 0; i < 4; i++) d.add(Object.assign({ type: 'insert', name: 'KB', p: pt(), rot: R(9), sx: pick([1, 2, -1]), sy: pick([1, 3]), atts: { TAG: txt() } }, base()));
      d.layers[0].color = pick([7, '#3a7f12']); if (CAD.DXF.save2018(d) !== OLD.save2018(d, { noRS: true })) bad++;
    }
    ok(bad === 0 && K.every((k) => seen[k] > 20), `30 bản vẽ ngẫu nhiên (${n} đối tượng, đủ ${K.length} loại): văn bản DXF trùng bản JS cũ` + (bad ? ', lệch ' + bad : ''));
    { // chữ dài: chỗ ngắt 250 ký tự không cắt đôi ký tự hai mã (😀); bản cũ ghi hỏng ký tự ở chỗ ngắt
      const d = new CAD.Doc(); ctx.CAD.curDoc = d; const s = 'a\n' + '😀'.repeat(300); d.add({ type: 'text', p: P(0, 0), h: 2, rot: 0, text: s, layer: '0' }); let g = 0;
      for (const b of [CAD.DXF.save2018(d), ...['AC1015', 'AC1032'].map((v) => CAD.DWG.write(d, { version: v }))]) { const q = new CAD.Doc(); CAD.DXF.load(q, b); if (q.model[0].text === s) g++; } ok(g === 3, 'chữ dài có 😀: DXF, DWG 2000, DWG 2018 đọc lại nguyên vẹn (' + g + '/3)');
    }
    const src = fs.readFileSync(path.join(__dirname, '../js/dxf2018.js'), 'utf8'); ok(!/toFixed\(10\)|cur\.push/.test(src), 'dxf2018.js không còn đường ghi văn bản bằng JS');
    ok(['../index.html', '../js/saveworker.js'].every((f) => { const s = fs.readFileSync(path.join(__dirname, f), 'utf8'); return s.indexOf('dwgrs-wasm') > 0 && s.indexOf('dxf2018') > 0; }), 'nơi nào nạp bộ ghi DXF cũng nạp lõi Rust');
    { // đối tượng nguồn của từng vòng biên (near.rs) = cách đo từng cạnh tới từng đối tượng
      const d = new CAD.Doc(); ctx.CAD.curDoc = d; let bad = 0, hit = 0, n = 0; const gp = () => P(ri(6) * 10, ri(6) * 10);
      const dist = (e, p) => (e.type !== 'insert' ? E.hitDist(e, p, d) : E.prims(e, d).reduce((m, q) => (q.k === 'L' ? Math.min(m, G.distToSeg(p, q.a, q.b)) : q.k === 'C' || G.normAng(G.ang(q.c, p) - q.a1) <= G.sweep(q.a1, q.a2) ? Math.min(m, Math.abs(G.dist(q.c, p) - q.r)) : m), Infinity));
      const src = (l, ents) => { const b = G.bboxEmpty(), out = []; for (const p of l) G.bboxAdd(b, p); const tol = 1e-6 * (1 + Math.hypot(b.maxx - b.minx, b.maxy - b.miny));
        l.forEach((p, i) => { const q = l[(i + 1) % l.length]; if (G.eq(p, q, 1e-12)) return; let m = G.mid(p, q); if (p.b) { const A = G.bulgeArc(p, q, p.b); m = G.polar(A.c, A.a1 + G.sweep(A.a1, A.a2) / 2, A.r); } let best = null, bd = tol; for (const e of ents) { const k = dist(e, m); if (k <= bd) { bd = k; best = e; } } if (best && !out.includes(best)) out.push(best); }); return out; };
      for (let t = 0; t < 250; t++) {
        const one = () => pick([() => ({ type: 'line', p1: gp(), p2: gp() }), () => ({ type: 'circle', c: gp(), r: 5 + ri(3) * 5 }), () => ({ type: 'arc', c: gp(), r: 5 + ri(3) * 5, a1: R(14), a2: R(14) }), () => ({ type: 'pline', closed: on(0.5), pts: Array.from({ length: 2 + ri(5) }, () => ({ ...gp(), ...(on(0.4) ? { b: R(3) } : {}) })) }), () => ({ type: 'spline', ...CAD.Curves.cvSpline([gp(), gp(), gp(), gp()], 3, false) })])();
        const ents = Array.from({ length: 3 + ri(6) }, one), name = 'NG' + t; d.blocks[name] = { name, base: P(0, 0), ents: [one(), one()] }; ents.splice(ri(3), 0, { type: 'insert', name, p: gp(), rot: 0, sx: 1, sy: 1, layer: '0' });
        const L = ents.filter((e) => e.type === 'pline').map((e) => e.pts).concat([[gp(), gp(), gp()], ...ents.filter((e) => e.type === 'circle').map((e) => [{ x: e.c.x - e.r, y: e.c.y, b: 1 }, { x: e.c.x + e.r, y: e.c.y, b: 1 }])]);
        CAD.Hatch.sourcesOf(L, ents, d).forEach((o, i) => { const w = src(L[i], ents); n++; hit += w.length; if (o.length !== w.length || o.some((x, k) => x !== w[k])) bad++; });
      }
      ok(!bad && hit > 300, `đối tượng nguồn của ${n} vòng biên (${hit} liên kết) giống cách đo từng cạnh` + (bad ? ', lệch ' + bad : ''));
    }
  }
  // 1.6.84: khung bao cả bản vẽ tính bằng Rust (ext.rs), trùng từng bit với cách hợp E.bbox của từng đối tượng
  {
    console.log('— 1.6.84: khung bao bản vẽ bằng Rust');
    const P = (x, y) => ({ x, y }), GK = CAD.GL.GLK; let sd = 84; const rnd = () => (sd = (Math.imul(sd, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff, ri = (n) => Math.floor(rnd() * n), pick = (L) => L[ri(L.length)], on = (p) => rnd() < p, R = (a) => (rnd() - 0.5) * a;
    let far = 1000; const pt = () => (on(0.2) ? P(ri(5) * 10 - 20, ri(5) * 10 - 20) : P(R(far), R(far))), rad = () => pick([rnd() * 20, rnd() * far, 10]);
    const bow = () => pick([0, 1, -1, R(4), R(0.01), 1e-10, R(60)]), vs = (n) => Array.from({ length: n }, () => { const q = pt(); if (on(0.7)) q.b = bow(); return q; }).flatMap((q) => (on(0.1) ? [q, { ...q }] : [q]));
    const gen = {
      line: () => ({ type: 'line', p1: pt(), p2: pt() }), circle: () => ({ type: 'circle', c: pt(), r: rad() }), arc: () => ({ type: 'arc', c: pt(), r: rad(), a1: pick([R(20), ri(5) * Math.PI / 2]), a2: pick([R(20), ri(5) * Math.PI / 2]) }), point: () => ({ type: 'point', p: pt() }),
      pline: () => ({ type: 'pline', closed: on(0.5), pts: vs(1 + ri(6)) }), wide: () => ({ type: 'pline', closed: on(0.5), pts: vs(2 + ri(4)).map((q) => ({ ...q, sw: 5, ew: rnd() * 30 })) }),
      text: () => ({ type: 'text', p: pt(), h: rnd() * 30 + 0.1, rot: R(9), text: pick(['abc', 'dòng 1\ndòng 2', 'x'.repeat(40), '']), ha: ri(6), va: ri(4) }),
      solid: () => ({ type: 'solid', pts: [pt(), pt(), pt(), pt()] }), ellipse: () => ({ type: 'ellipse', c: pt(), maj: P(R(90), R(90)), ratio: rnd(), t1: R(14), t2: R(14) }),
      spline: () => ({ type: 'spline', ...CAD.Curves.cvSpline([pt(), pt(), pt(), pt(), pt()], 3, on(0.4)) }),
      hatch: () => ({ type: 'hatch', pat: pick(['SOLID', 'ANSI31']), scale: 1, ang: 0, loops: Array.from({ length: 1 + ri(3) }, () => vs(2 + ri(4))), ...(on(0.3) ? { isl: 1 + ri(2) } : {}) }),
      dim: () => ({ type: 'dim', dt: pick(['aligned', 'linear']), p1: pt(), p2: pt(), p3: pt(), dst: pick([undefined, 'CHAM']) }),
      dimR: () => ({ type: 'dim', dt: pick(['radius', 'diameter']), c: pt(), r: rad() + 1, tp: pt() }), insert: () => ({ type: 'insert', name: 'KE', p: pt(), rot: R(9), sx: pick([1, 2, -1]), sy: pick([1, 3]) }),
      nan: () => ({ type: 'line', p1: P(NaN, R(9e9)), p2: P(NaN, 5) }), inf: () => ({ type: 'pline', closed: true, pts: [P(Infinity, 0), { ...pt(), b: 1 }, pt()] }),
    };
    const K = Object.keys(gen), seen = {}, same = (a, b) => ['minx', 'miny', 'maxx', 'maxy'].every((k) => Object.is(a[k], b[k])); let bad = 0, why = '', n = 0, dots = 0;
    for (let t = 0; t < 600; t++) {
      const d = new CAD.Doc(); ctx.CAD.curDoc = d; far = pick([100, 1000, 1e6]); if (on(0.5)) d.dimStyle = Object.assign({}, d.dimStyle, { dimblk: 'dot', dimasz: 20 }); d.blocks.KE = { name: 'KE', base: P(0, 0), ents: [gen.arc(), gen.pline(), gen.text()].map((e) => Object.assign(e, { layer: '0' })) };
      d.ensureLayer('TẮT', { on: false });
      for (let i = ri(t % 3 ? 6 : 80); i >= 0; i--) { const k = pick(K), e = Object.assign(gen[k](), { layer: on(0.1) ? 'TẮT' : '0' }); try { E.bbox(e, d); } catch (z) { continue; } seen[k] = (seen[k] || 0) + 1; n++; d.model.push(e); if (e.type === 'dim' && E.dimGeom(e, E.dimSt(d, e)).arrows.some((a) => !a.pts)) dots++; }
      for (const vis of [true, false]) { GK.use = true; const r = d.modelExtents(vis); GK.use = false; const j = d.modelExtents(vis); GK.use = true; if (!same(r, j)) { bad++; why = why || JSON.stringify([t, r, j]); } }
    }
    ok(!bad && K.every((k) => seen[k] > 100) && dots > 100, `600 bản vẽ ngẫu nhiên (${n} đối tượng, ${K.length} loại, ${dots} kích thước đầu chấm tròn): khung bao trùng từng bit` + (bad ? `, lệch ${bad} ${why}` : '') + (K.every((k) => seen[k] > 100) ? '' : ' ' + JSON.stringify(seen)));
    { const d = new CAD.Doc(), X = GK.ex; ctx.CAD.curDoc = d; ok(!G.bboxValid(d.modelExtents()), 'bản vẽ trống: khung bao không hợp lệ như cũ'); d.add({ type: 'circle', c: P(5, 6), r: 2, layer: '0' }); GK.ex = null; const b = d.modelExtents(); GK.ex = X; ok(same(b, d.modelExtents()) && b.minx === 3 && b.maxy === 8, 'chưa nạp WebAssembly: khung bao vẫn đúng'); }
    { // Rust phải thật sự được gọi, và cung nằm gọn bên trong không được chia điểm
      const d = new CAD.Doc(), X = GK.ex; ctx.CAD.curDoc = d; let c = 0; GK.ex = Object.assign({}, X, { ext_run: () => { c++; return X.ext_run(); } }); d.add({ type: 'line', p1: P(-9, -9), p2: P(9, 9), layer: '0' }); d.modelExtents(); GK.ex = X; ok(c === 1, 'khung bao đi qua lõi Rust');
    }
  }
  // 1.6.85: DIMENSION, khối *D và biến ghi đè do Rust viết ra cặp mã (entw.rs), trùng từng byte với bản JS cũ (backup/js/dxf2018.js)
  {
    console.log('— 1.6.85: ghi kích thước bằng Rust');
    const OLD = oldDxf(), P = (x, y) => ({ x, y }); let sd = 85; const rnd = () => (sd = (Math.imul(sd, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff, ri = (n) => Math.floor(rnd() * n), pick = (L) => L[ri(L.length)], on = (p) => rnd() < p, R = (a) => (rnd() - 0.5) * a, pt = () => P(R(500), R(500));
    const AR = ['closed', 'tick', 'dot', '_Dot', '_DotSmall', '_Open30', '_ArchTick', '_Origin2', '_None'], seen = {}, note = (k) => { seen[k] = (seen[k] || 0) + 1; };
    const ov = () => { const o = {}; for (const [k, f] of [['dimscale', () => 1 + rnd() * 3], ['dimtxt', () => 1 + rnd() * 4], ['dimasz', () => rnd() * 5], ['dimdec', () => ri(5)], ['dimtad', () => ri(3)], ['dimclrd', () => ri(257)], ['dimclre', () => ri(257)], ['dimclrt', () => ri(257)], ['dimse1', () => 1], ['dimtih', () => 1], ['dimlfac', () => 2.5], ['dimpost', () => pick(['', ' mm'])], ['dimblk', () => pick(AR)]]) if (on(0.25)) o[k] = f(); if (o.dimblk && on(0.3)) { o.dimblk1 = pick(AR.slice(3)); o.dimblk2 = pick(AR.slice(3)); } return o; };
    const dim = () => {
      const dt = pick(['linear', 'aligned', 'angular', 'radius', 'diameter']), e = { type: 'dim', dt, layer: pick(['0', 'Lớp A']), color: pick(['BYLAYER', 'BYBLOCK', ri(256), '#' + ri(1 << 24).toString(16).padStart(6, '0')]), lt: pick(['BYLAYER', 'CENTER']), lw: pick([-1, -2, -3, 0.25, 0]), dst: pick([undefined, 'CHẤM', 'LẠ']) };
      if (dt === 'linear' || dt === 'aligned') { Object.assign(e, { p1: pt(), p2: pt(), p3: pt(), rot: pick([0, Math.PI / 2, R(6)]) }); if (on(0.3)) e.tp = pt(); }
      else if (dt === 'angular') { Object.assign(e, { c: pt(), r: 5 + rnd() * 90, a1: R(12), a2: R(12) }); if (on(0.4)) e.q1 = pt(); if (on(0.4)) e.q2 = pt(); if (on(0.3)) e.tp = pt(); }
      else { e.c = pt(); e.r = 1 + rnd() * 90; e.tp = on(0.5) ? G.polar(e.c, R(6), e.r) : pt(); }
      if (on(0.2)) e.tr = pick(['BYBLOCK', ri(90), 0]); if (on(0.2)) e.lts = 2; if (on(0.2)) e.txt = pick(['<> LỖ', 'abc\tx', 'dòng 1\ndòng 2']);
      if (on(0.4)) { e.tol = { mode: pick(['none', 'sym', 'dev', 'limits', 'fit', 'basic']), up: rnd() / 10, lo: -rnd() / 10, fit: pick(['H7', 'H7/g6']), showDev: on(0.5) }; note('tol'); }
      if (on(0.5)) { const o = ov(); if (Object.keys(o).length) { e.ov = o; note('ov'); } } if (on(0.2)) e.ovx = [[pick([49, 71, 170, 40]), 1070, ri(9)], [148, 1040, R(9)], [281, 1000, 'x']];
      note(dt); return e;
    };
    let bad = 0, why = '', n = 0, dots = 0, cols = 0, bgs = 0; const EX = E.explode; let slow = 0;
    const cmp = (d, t) => {
      let a, b; try { a = OLD.save2018(d, { noRS: true }); } catch (z) { a = 'LỖI ' + z.message; }
      E.explode = (e, x) => { if (e.type === 'dim') slow++; return EX(e, x); }; try { b = CAD.DXF.save2018(d); } catch (z) { b = 'lỗi ' + z.message; } finally { E.explode = EX; }
      if (a !== b || a.startsWith('LỖI')) { bad++; let i = 0; while (i < a.length && a[i] === b[i]) i++; why = why || JSON.stringify([t, i, a.slice(Math.max(0, i - 80), i + 60), b.slice(Math.max(0, i - 10), i + 60)]); } return b;
    };
    for (let t = 0; t < 120; t++) {
      const d = new CAD.Doc(); ctx.CAD.curDoc = d; d.ensureLayer('Lớp A'); if (on(0.4)) d.dimStyle = Object.assign({}, d.dimStyle, { dimblk: pick(AR), dimclrd: ri(3), dimclrt: ri(3) });
      d.syms = d.syms || {}; d.syms.ds = [{ n: 'Standard', p: d.dimStyle, g: [] }, { n: 'CHẤM', p: Object.assign({}, CAD.DEFAULT_DIMSTYLE, { dimblk: 'dot', dimscale: 2, dimclre: 3 }), g: [] }];
      for (const a of AR) if (E.Arrows.isBlk(a)) E.Arrows.define(d, a);
      const L = Array.from({ length: 25 }, dim); d.blocks.KK = { name: 'KK', base: P(0, 0), ents: L.splice(0, 5) }; d.add({ type: 'insert', name: 'KK', p: pt(), rot: 0, sx: 1, sy: 1, layer: '0' }); for (const e of L) d.add(e); n += 25;
      for (const e of L) { const g = E.dimGeom(e, E.dimSt(d, e)); if (g.arrows.some((a) => !a.pts)) dots++; if (E.dimGroups(e, g).length > 1) cols++; }
      const s = cmp(d, t);
      if (t % 6 === 0) { const q = new CAD.Doc(); ctx.CAD.curDoc = q; CAD.DXF.load(q, s); for (const e of q.model) if (e.type === 'dim' && e.bg && e.bsig === E.dimSig(e)) bgs++; cmp(q, t + ' đọc lại'); } // hình lấy từ khối *D của tệp
    }
    ok(!bad && n === 3000 && ['linear', 'aligned', 'angular', 'radius', 'diameter', 'tol', 'ov'].every((k) => seen[k] > 200) && dots > 100 && cols > 100 && bgs > 100, `3000 kích thước ngẫu nhiên (${dots} đầu chấm tròn, ${cols} nhiều màu, ${bgs} dùng hình của tệp): DXF trùng từng byte với bản JS cũ` + (bad ? `, lệch ${bad} ${why}` : ` ${JSON.stringify(seen)}`));
    { // hình đọc từ tệp đã có chữ dung sai: vẽ, lưu nhiều lần không được chèn thêm chữ (trước 1.6.85 mỗi lần gọi lại thêm một bộ)
      let g = 0; const M = [{ mode: 'sym', up: 0.05 }, { mode: 'dev', up: 0.05, lo: -0.02 }, { mode: 'limits', up: 0.05, lo: -0.02 }, { mode: 'basic' }];
      for (const tol of M) {
        const d = new CAD.Doc(); ctx.CAD.curDoc = d; d.add({ type: 'dim', dt: 'linear', p1: P(0, 0), p2: P(100, 0), p3: P(0, 20), rot: 0, layer: '0', tol }); const w = E.dimGeom(d.model[0], d.dimStyle);
        const q = new CAD.Doc(); ctx.CAD.curDoc = q; CAD.DXF.load(q, CAD.DXF.save2018(d)); const e = q.model[0]; let s; for (let i = 0; i < 3; i++) { s = CAD.DXF.save2018(q); E.dimGeom(e, q.dimStyle); }
        if (e.bg && e.tol && e.bg.texts.length === w.texts.length && e.bg.lines.length === w.lines.length && s === CAD.DXF.save2018(q)) g++;
      }
      ok(g === M.length, `kích thước có dung sai đọc từ tệp: vẽ, lưu lại nhiều lần không thêm chữ (${g}/${M.length})`);
    }
    ok(!slow, 'khi lưu không còn bung kích thước thành đối tượng JS');
  }
  // 1.6.86: các bản ghi còn lại (LEADER, MULTILEADER, IMAGE, khung nhìn, bảng, layout, khối động, ràng buộc) viết theo khuôn Rust
  {
    const OLD = oldDxf(), P = (x, y) => ({ x, y }); let sd = 86; const rnd = () => (sd = (Math.imul(sd, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff, ri = (n) => Math.floor(rnd() * n), pick = (L) => L[ri(L.length)], on = (p) => rnd() < p, R = (a) => (rnd() - 0.5) * a, pt = () => P(R(500), R(500));
    const seen = new Set(); let bad = 0, why = '', n = 0; const poly = (k, r) => { const c = pt(); return Array.from({ length: k }, (_, i) => P(c.x + r * Math.cos(i * 6.28 / k), c.y + r * Math.sin(i * 6.28 / k))); };
    const cmp = (d, t) => {
      let a, b; try { a = OLD.save2018(d, { noRS: true }); } catch (z) { a = 'LỖI ' + z.message; } try { b = CAD.DXF.save2018(d); } catch (z) { b = 'lỗi ' + z.message; } n++;
      if (a !== b || a.startsWith('LỖI')) { bad++; let i = 0; while (i < a.length && a[i] === b[i]) i++; why = why || JSON.stringify([t, i, a.slice(Math.max(0, i - 80), i + 60), b.slice(Math.max(0, i - 10), i + 60)]); }
      for (const m of b.matchAll(/\r\n {2}0\r\n([A-Z0-9_]+)(?=\r\n)/g)) seen.add(m[1]); return b;
    };
    const base = () => ({ layer: pick(['0', 'Lớp A']), color: pick(['BYLAYER', ri(256)]), lt: 'BYLAYER', lw: -1 });
    const G1 = {
      ml: (d) => CAD.MLeader.create(d, { pts: [pt(), pt()], s: pick(['ABC', 'Dòng 1\\PDòng 2']) }), leader: () => ({ type: 'pline', pts: Array.from({ length: 2 + ri(4) }, pt), closed: false, ldr: { path: 0, ann: 3, arr: ri(2), hk: ri(2), xd: P(1, 0), io: pt(), ep: P(0, 0), dst: 'Standard' } }),
      image: () => ({ type: 'image', p: pt(), u: P(0.5, 0.2), v: P(-0.2, 0.5), px: P(200, 100), path: '.\\anh\\' + ri(3) + '.png', ps: [1, 1], un: ri(3), br: ri(100), ...(on(0.5) ? { clip: poly(3 + ri(4), 20), ct: 2, con: 1 } : {}) }),
      fcf: () => ({ type: 'fcf', p: pt(), rot: R(3), h: 3, rows: [{ sym: 'position', dia: true, tol: '0.05', mod: 'M', datums: ['A', 'B'] }], ...(on(0.3) ? { bw: 1 } : {}) }), wipe: () => ({ type: 'hatch', wipe: true, pat: 'SOLID', scale: 1, ang: 0, loops: [poly(3 + ri(5), 30)] }),
      hatch: () => ({ type: 'hatch', pat: 'SOLID', scale: 1, ang: R(3), loops: [poly(4, 20)], ...(on(0.6) ? { grad: { name: 'LINEAR', c1: '#ff0000', c2: '#0000ff', one: on(0.5) } } : {}) }),
      fit: () => { const e = { type: 'pline', pts: Array.from({ length: 4 + ri(5) }, pt), closed: on(0.5) }; CAD.Curves.setCurve(e, pick(['fit', 'spl']), e.pts, { t: pick([5, 6]) }); return e; },
      att: () => ({ type: 'attdef', p: pt(), h: 3, rot: R(3), tag: 'T' + ri(9), prompt: 'Hỏi', def: 'a\nb', ml: true }), clip: () => ({ type: 'insert', name: 'KK', p: pt(), sx: 1, sy: on(0.5) ? -1 : 2, rot: R(3), clip: { pts: poly(3 + ri(4), 30), inv: on(0.5), off: on(0.3), fb: on(0.5) ? [6, 3] : undefined } }),
    };
    for (let t = 0; t < 60; t++) {
      const d = new CAD.Doc(); ctx.CAD.curDoc = d; d.ensureLayer('Lớp A'); d.blocks.KK = { name: 'KK', base: pt(), ents: [{ type: 'line', p1: pt(), p2: pt(), layer: '0' }, { type: 'text', p: pt(), h: 3, text: 'x', layer: '0' }, { type: 'pline', pts: [pt(), pt(), pt()], closed: on(0.5), zr: [0, 20], zv: [0, 10, 20], layer: '0' }] };
      for (let i = 0; i < 30; i++) d.add(Object.assign(G1[pick(Object.keys(G1))](d), base()));
      d.layouts.push({ name: 'Bản ' + t, w: 420, h: 297, ents: [{ type: 'vport', id: d.nextId++, p: P(100, 100), w: 100, h: 80, vc: pt(), scale: 0.5, locked: on(0.5), layer: '0', ...(on(0.4) ? { frz: ['LỚP A'] } : {}), ...(on(0.4) ? { twist: R(3) } : {}) }] });
      const s = cmp(d, t); if (t % 6 === 0) { const q = new CAD.Doc(); ctx.CAD.curDoc = q; CAD.DXF.load(q, s); cmp(q, t + ' đọc lại'); }
    }
    // khối động: đủ loại tham số, hành động, bảng tra, biến người dùng, ràng buộc trong khối và trong mô hình
    const fr = { minx: 90, maxx: 110, miny: -5, maxy: 60 }, sel = ['b'], two = () => [{ type: 'line', bk: 'a', p1: P(0, 0), p2: P(100, 0), layer: '0' }, { type: 'line', bk: 'b', p1: P(100, 0), p2: P(100, 50), layer: '0' }];
    const DY = [{ stretch: { p1: P(0, 0), p2: P(100, 0), frame: fr, sel } }, { flip: { p1: P(0, 0), p2: P(0, 50) } }, { vis: { p: P(0, -10), states: [{ name: 'Đủ', hide: [] }, { name: 'Ẩn b', hide: sel }] } }, { user: [{ name: 'Rong', t: 'dist', v: 12.5 }, { name: 'Chữ', t: 'text', v: 'abc' }] }];
    const D = new CAD.Doc(); ctx.CAD.curDoc = D; DY.forEach((dyn, i) => { const k = 'KD' + i; D.blocks[k] = { name: k, base: P(0, 0), ents: two(), dyn, ...(i === 0 ? { cons: [{ k: 'co', r: [['a', 'b'], ['b', 'a']] }, { k: 'ver', r: [['b', 'c']] }] } : {}) }; D.add({ type: 'insert', name: k, p: P(i * 200, 0), sx: 1, sy: 1, rot: 0, layer: '0', dyn: [{ dist: 150 }, { flip: true }, { vis: 'Ẩn b' }, {}][i] }); });
    const a = D.add({ type: 'line', p1: P(0, 300), p2: P(100, 300), layer: '0' }), b = D.add({ type: 'line', p1: P(100, 300), p2: P(100, 350), layer: '0' }); D.cons = [{ k: 'co', r: [[a.id, 'b'], [b.id, 'a']] }, { k: 'hor', r: [[a.id, 'c']] }, { k: 'ver', r: [[b.id, 'c']] }];
    { const s = cmp(D, 'khối động'), q = new CAD.Doc(); ctx.CAD.curDoc = q; CAD.DXF.load(q, s); cmp(q, 'khối động đọc lại'); }
    const need = ['LEADER', 'MULTILEADER', 'MLEADERSTYLE', 'IMAGE', 'IMAGEDEF', 'IMAGEDEF_REACTOR', 'TOLERANCE', 'WIPEOUT', 'HATCH', 'POLYLINE', 'VERTEX', 'ATTDEF', 'VIEWPORT', 'LAYOUT', 'SPATIAL_FILTER', 'ACAD_EVALUATION_GRAPH', 'BLOCKLINEARPARAMETER', 'BLOCKSTRETCHACTION', 'BLOCKFLIPACTION', 'BLOCKVISIBILITYPARAMETER', 'BLOCKUSERPARAMETER', 'ACDBASSOCNETWORK', 'ACDBASSOCVARIABLE', 'ACDBASSOC2DCONSTRAINTGROUP', 'ACDBASSOCGEOMDEPENDENCY', 'ACDB_BLOCKREPRESENTATION_DATA'], miss = need.filter((k) => !seen.has(k));
    ok(!bad && n === 72 && !miss.length, `${n} bản vẽ ngẫu nhiên có đủ ${need.length} loại bản ghi viết theo khuôn: DXF trùng từng byte với bản JS cũ` + (bad ? `, lệch ${bad} ${why}` : '') + (miss.length ? `, thiếu ${miss}` : ''));
  }
  // 1.6.87: phép tính mặt cắt (hat.rs), đồ thị khối động (dynb.rs), elip cho GPU tính bằng Rust, trùng với bản JS cũ (backup/js/hatch-num.js, agrun.js)
  {
    const box = { CAD: Object.create(CAD) }; for (const f of ['hatch-num', 'agrun']) new Function('globalThis', fs.readFileSync(path.join(__dirname, '../backup/js/' + f + '.js'), 'utf8'))(box);
    const ON = box.CAD.HatchNum, OA = box.CAD.AgRun, H = CAD.Hatch._, P = (x, y) => ({ x, y }); let sd = 87; const rnd = () => (sd = (Math.imul(sd, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff, ri = (n) => Math.floor(rnd() * n), pick = (L) => L[ri(L.length)], on = (p) => rnd() < p, R = (a) => (rnd() - 0.5) * a;
    let bad = 0, why = '', n = 0; const js = (v) => JSON.stringify(v, (k, x) => (x && x.has && x.add ? [...x] : x === undefined ? null : x)), same = (t, f, g) => { let a, b; try { a = js(f()); } catch (z) { a = 'LỖI ' + z.message; } try { b = js(g()); } catch (z) { b = 'lỗi ' + z.message; } n++; if (a !== b || a.startsWith('LỖI')) { bad++; let i = 0; while (i < a.length && a[i] === b[i]) i++; why = why || t + ' tại ' + i + ': ' + a.slice(Math.max(0, i - 90), i + 90) + ' <> ' + b.slice(Math.max(0, i - 20), i + 90); if (process.env.CQ_WHY) { const c = (globalThis.WC = globalThis.WC || {}), k = t.split(' ')[0] + (t[0] === 'k' ? +t.split(' ').pop() % 4 === 3 ? ' lưu' : '' : ''); if (!c[k]) c[k] = [0, t, i, a.length, a.slice(Math.max(0, i - 90), i + 90), b.slice(Math.max(0, i - 20), i + 90)]; c[k][0]++; } } };
    const loop = (c, r, k) => Array.from({ length: k }, (_, i) => { const q = r * (0.6 + rnd() * 0.4), a = i * 6.283185 / k; return { x: c.x + q * Math.cos(a), y: c.y + q * Math.sin(a), b: on(0.25) ? R(2) : 0 }; }), grid = (l) => l.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y), b: 0 }));
    for (let t = 0; t < 400; t++) {
      const loops = [loop(P(R(50), R(50)), 100, 3 + ri(9))]; for (let i = ri(6); i > 0; i--) loops.push(loop(P(R(120), R(120)), 3 + rnd() * 40, 3 + ri(8))); if (on(0.2)) loops.push(loops[0].map((p) => ({ ...p }))); if (on(0.3)) for (let i = 0; i < loops.length; i++) loops[i] = grid(loops[i]);
      const T = Array.from({ length: ri(5) }, () => { const c = P(R(160), R(160)), w = 2 + rnd() * 20, h = 2 + rnd() * 8, l = [P(c.x, c.y), P(c.x + w, c.y), P(c.x + w, c.y + h), P(c.x, c.y + h)]; return on(0.5) ? l.reverse() : l; });
      const h = { type: 'hatch', pat: pick(['ANSI31', 'ANSI37', 'AR-CONC', 'EARTH', 'DOTS', 'NET3']), scale: 0.5 + rnd() * 3, ang: on(0.5) ? 0 : R(6), loops, org: on(0.5) ? P(R(9), R(9)) : undefined, layer: '0' }, pls = loops.map(CAD.Hatch._.loopPts);
      same('nesting', () => ON.nesting(pls), () => H.nesting(pls)); same('areaOf', () => ON.areaOf(h), () => H.areaOf(h)); same('netArea', () => ON.netArea(loops), () => H.netArea(loops)); same('cutTexts', () => ON.cutTexts(loops, T), () => H.cutTexts(loops, T));
      same('trapezoids', () => ON.trapezoids(h), () => H.trapezoids(h)); same('interiorPoint', () => ON.interiorPoint(pls), () => H.interiorPoint(pls)); same('clearPoint', () => ON.clearPoint(pls), () => H.clearPoint(pls)); if (t % 4 === 0) same('segments ' + h.pat, () => ON.segments(h), () => H.segments(h));
    }
    const nh = n, fr = () => { const x = R(200), y = R(200); return { minx: x, maxx: x + 20 + rnd() * 150, miny: y, maxy: y + 20 + rnd() * 150 }; }, pt = () => P(R(200), R(200)), PT = ['lin', 'pt', 'xy', 'rot', 'flip', 'pol', 'bp', 'al'];
    const val = (t) => (t === 'lin' ? rnd() * 300 : t === 'rot' ? R(12) : t === 'flip' ? on(0.6) : t === 'pol' ? { d: rnd() * 200, a: R(12) } : P(R(300), R(300)));
    const AT = { lin: ['stretch', 'move', 'scale', 'array'], pt: ['stretch', 'move'], xy: ['stretch', 'move', 'scale', 'array'], rot: ['rot'], flip: ['flip'], pol: ['pstretch'] };
    for (let t = 0; t < 1500; t++) {
      const bk = ['a', 'b', 'c', 'd', 'e'], ents = bk.map((k, i) => Object.assign([{ type: 'line', p1: pt(), p2: pt() }, { type: 'circle', c: pt(), r: 5 + rnd() * 20 }, { type: 'arc', c: pt(), r: 9, a1: R(6), a2: R(6) }, { type: 'pline', pts: [pt(), { ...pt(), b: 0.4 }, pt()], closed: on(0.5) }, { type: 'text', p: pt(), h: 3, rot: R(3), text: 'x' }][i], { bk: k, layer: '0' }));
      const params = Array.from({ length: 1 + ri(5) }, (_, i) => { const ty = pick(PT), o = { id: 'p' + i, t: ty, p1: pt() }; if (!['pt', 'bp'].includes(ty)) o.p2 = pt(); if (ty === 'lin' && on(0.3)) o.mid = true; return o; }), ids = params.map((p) => p.id), some = (L, q) => L.filter(() => on(q)), acts = [];
      for (const q of params) for (let i = ri(3); i > 0 && AT[q.t]; i--) {
        const ty = pick(AT[q.t]), a = { t: ty, pid: q.id, k: 'k' + acts.length, keys: some(bk, 0.5), prm: some(ids, 0.35) }; if (ty === 'stretch' || ty === 'pstretch') { if (on(0.9)) a.frame = fr(); if (on(0.6)) a.sel = some(bk, 0.7); if (ty === 'stretch') a.pp = some(ids, 0.3).map((id) => [id, pick([[0], [1], [0, 1]])]); }
        if (ty === 'stretch' || ty === 'move') { a.px = pick(['EndXDelta', 'BaseXDelta', undefined, 'UpdatedX']); a.py = pick(['EndYDelta', 'BaseYDelta', undefined]); if (on(0.3)) a.mul = rnd() * 2; if (on(0.3)) a.ang = R(6); } if (ty === 'scale' || ty === 'rot') { if (on(0.5)) { a.dep = true; a.bpid = pick([q.id, pick(ids)]); } else a.bp = pt(); if (on(0.3)) a.off = pt(); } if (ty === 'array') { a.gap = 20 + rnd() * 50; a.gx = 40 + rnd() * 60; a.gy = 40 + rnd() * 60; } acts.push(a);
      }
      for (const a of acts) if (on(0.3)) a.ka = some(acts.map((b) => b.k), 0.4);
      const blk = { name: 'K', base: P(0, 0), ents, dyn: { ag: { params, acts } } }, gv = {}; for (const q of params) if (on(0.8)) gv[q.id] = on(0.05) ? { x: NaN, y: 1 } : val(q.t); const st = {}; if (t % 4 === 3) for (const q of params) if (on(0.8)) st[q.id] = { p1: on(0.9) ? pt() : undefined, p2: on(0.9) ? pt() : undefined, flip: on(0.5) };
      const go = (f) => () => { const r = f(blk, { dyn: { gv } }, null, ents, t % 4 === 3 ? st : undefined), q = P(3, 4); return [r.list, ids.map((i) => [r.pos[i], r.vals[i]]), r.sh, acts.map((a) => r.bases[a.k]), params.map((x) => [r.loc(x, q), r.glb(x, q)])]; }; same('khối động ' + t, go(OA.agRun), go(CAD.Blocks.agRun));
    }
    const nd = n - nh; ok(!bad, `Mặt cắt (${nh} phép), khối động (${nd} đồ thị ngẫu nhiên) tính bằng Rust trùng bản JS cũ` + (bad ? `, lệch ${bad} ${why}` : ''));
    const g = CAD.GL.GLK, k0 = n, tess = CAD.GL.tess; if (tess) { for (let t = 0; t < 500; t++) { const f = on(0.4), e = { type: 'ellipse', c: P(R(1e5), R(1e5)), maj: P(R(100), R(100)), ratio: 0.05 + rnd() * 0.95, t1: f ? 0 : R(6), t2: f ? 2 * Math.PI : R(6) }, tol = pick([0, 1e-4, 0.01, 0.1, 1, 5]), kern = CAD.Curves.kern; same('elip', () => { CAD.Curves.kern = () => []; try { return tess(e, tol).map((x) => [...x]); } finally { CAD.Curves.kern = kern; } }, () => tess(e, tol).map((x) => [...x])); } } ok(g && n - k0 === 500 && !bad, 'Elip lấy mẫu theo sai số bằng Rust trùng bản JS' + (bad ? ' ' + why : ''));
  }
  // 1.6.88: bộ giải ràng buộc tính bằng Rust (cons.rs), trùng từng bit với bản JS cũ (backup/js/constraint.js)
  {
    const box = { CAD: Object.create(CAD) }; new Function('globalThis', fs.readFileSync(path.join(__dirname, '../backup/js/constraint.js'), 'utf8'))(box); const OLD = box.CAD.Cons, NEW = CAD.Cons, P = (x, y) => ({ x, y });
    let sd = +process.env.CQ_SEED || 88; const rnd = () => (sd = (Math.imul(sd, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff, ri = (n) => Math.floor(rnd() * n), pick = (L) => L[ri(L.length)], on = (p) => rnd() < p, R = (a) => (rnd() - 0.5) * a, pt = () => P(R(200), R(200));
    let bad = 0, why = '', n = 0, t0 = 0, t1 = 0; const cnt = {}, did = {}; const js = (v) => JSON.stringify(v, (k, x) => (x instanceof Map || (x && x.set && x.get && x.entries) ? [...x] : x === undefined ? null : x));
    const mk = [
      () => ({ type: 'line', p1: pt(), p2: pt() }), () => ({ type: 'line', p1: pt(), p2: pt() }), () => ({ type: 'circle', c: pt(), r: 5 + rnd() * 40 }), () => ({ type: 'arc', c: pt(), r: 5 + rnd() * 40, a1: R(6), a2: R(6) }), () => ({ type: 'pline', pts: Array.from({ length: 3 + ri(3) }, () => (on(0.15) ? { ...pt(), b: R(2) } : pt())), closed: on(0.5) }),
      () => { const maj = P(R(100), R(100)); return { type: 'ellipse', c: pt(), maj, ratio: 0.2 + rnd() * 0.75, ...(on(0.5) ? { t1: 0, t2: 2 * Math.PI } : { t1: rnd() * 3, t2: 3.5 + rnd() * 2 }) }; },
      () => ({ type: 'spline', deg: 3, ctrl: Array.from({ length: 5 }, pt), knots: [0, 0, 0, 0, 0.5, 1, 1, 1, 1], ...(on(0.3) ? { w: [1, 2, 1, 0.7, 1] } : {}) }), () => ({ type: 'text', p: pt(), h: 5, rot: R(3), text: 'Chữ' }), () => ({ type: 'insert', name: 'KB', p: pt(), sx: 1, sy: 1, rot: R(3) }),
    ];
    const pts = (e) => ({ line: ['a', 'b', 'm'], circle: ['o'], arc: ['a', 'b', 'o'], pline: e.pts && e.pts.flatMap((_, i) => ['v' + i, 'm' + i, 'e' + i + 'a', 'e' + i + 'b']), ellipse: ['o', 'a', 'b'], spline: ['a', 'b', 'k2'], text: ['i'], insert: ['i', 'nL1:a', 'nL1:m', 'nC1:o', 'nA1:b', 'nE1:o', 'nP1:v1'] }[e.type]), lns = (e) => ({ line: ['c'], pline: e.pts && e.pts.map((_, i) => 's' + i), ellipse: ['p', 'q'], text: ['c'], insert: ['nL1:c', 'nP1:s0', 'nE1:p'] }[e.type] || []), crc = (e) => ({ circle: ['c'], arc: ['c'], insert: ['nC1:c', 'nA1:c'] }[e.type] || []), any = (e) => [...lns(e), ...crc(e), ...({ ellipse: ['c'], spline: ['c'], insert: ['nE1:c'] }[e.type] || [])];
    const con = (E) => {
      const r = (f) => { for (let i = 0; i < 40; i++) { const e = pick(E), L = f(e).filter((s) => NEW.hasPart(e, s)); if (L.length) return [e.id, pick(L)]; } return null; }, k = pick(['co', 'co', 'pc', 'pc', 'col', 'conc', 'fix', 'par', 'per', 'hor', 'ver', 'tan', 'tan', 'eq', 'sym', 'smo', 'dh', 'dv', 'da', 'dr', 'dd', 'an']), v = 10 + rnd() * 80; let q;
      switch (k) { case 'co': q = [r(pts), r(pts)]; break; case 'pc': q = [r(pts), r(any)]; break; case 'col': case 'par': case 'per': q = [r(lns), r(lns)]; break; case 'conc': case 'eq': q = k === 'eq' && on(0.5) ? [r(lns), r(lns)] : [r(crc), r(crc)]; break; case 'fix': q = [on(0.5) ? r(pts) : r(any)]; break; case 'hor': case 'ver': q = on(0.5) ? [r(lns)] : [r(pts), r(pts)]; break; case 'tan': q = [r(any), r(any)]; break; case 'sym': q = pick([() => [r(pts), r(pts), r(lns)], () => [r(lns), r(lns), r(lns)], () => [r(crc), r(crc), r(lns)]])(); break;
        case 'smo': { const s = E.find((e) => e.type === 'spline'); q = [s && [s.id, pick(['a', 'b'])], r((e) => (e.type === 'line' || e.type === 'arc' || e.type === 'ellipse' || e.type === 'spline' ? ['a', 'b'] : []))]; break; } case 'dh': case 'dv': q = [r(pts), r(pts)]; break; case 'da': q = [r(pts), on(0.5) ? r(pts) : r(lns)]; break; case 'dr': case 'dd': q = [r(crc)]; break; case 'an': q = [r(lns), r(lns)]; }
      if (!q || q.some((x) => !x)) return null; const c = { k, r: q }; if (/^(d[hvard]|an)$/.test(k)) { c.n = 'd' + ri(1e6); c.v = v; if (k === 'an') { c.s = pick([1, -1]); if (on(0.3)) c.h = 1; } } if (/^(hor|ver|dh|dv)$/.test(k) && on(0.2)) c.a = R(1.5); return c;
    };
    const step = (what, A, B, f) => {
      if (bad) return null; let a, b; const q0 = performance.now(); ctx.CAD.curDoc = A; try { a = f(OLD, A); } catch (z) { a = 'LỖI ' + z.message; } const q1 = performance.now(); ctx.CAD.curDoc = B; try { b = f(NEW, B); } catch (z) { b = 'LỖI ' + z.message; } t0 += q1 - q0; t1 += performance.now() - q1; n++;
      const x = js([a, A.model, A.cons]), y = js([b, B.model, B.cons]), k = what + (typeof a === 'string' ? ' ' + a.slice(0, 14) : a === null ? ' được' : ''); did[k] = (did[k] || 0) + 1; if (typeof a === 'string' && a.startsWith('LỖI')) { if (typeof b === 'string' && b.startsWith('LỖI')) return a; }
      if (x !== y) { bad++; let i = 0; while (i < x.length && x[i] === y[i]) i++; why = JSON.stringify([what, n, x.slice(Math.max(0, i - 120), i + 120), y.slice(Math.max(0, i - 20), i + 120), A.cons && A.cons[A.cons.length - 1]]); } return a;
    };
    const t9 = Date.now(), KB = [{ type: 'line', bk: 'L1', p1: P(0, 0), p2: P(40, 10) }, { type: 'circle', bk: 'C1', c: P(20, 30), r: 8 }, { type: 'arc', bk: 'A1', c: P(-10, 5), r: 12, a1: 0.3, a2: 2 }, { type: 'ellipse', bk: 'E1', c: P(5, -20), maj: P(15, 5), ratio: 0.5, t1: 0, t2: 2 * Math.PI }, { type: 'pline', bk: 'P1', pts: [P(0, 0), P(10, 25), P(30, 20)], closed: false }];
    for (let t = 0; t < (+process.env.CQ_N || 100) && !bad; t++) {
      const D = [0, 1].map(() => { const d = new CAD.Doc(); ctx.CAD.curDoc = d; d.ensureLayer('Khoá'); d.layers.get ? 0 : 0; d.blocks.KB = { name: 'KB', base: P(0, 0), ents: KB.map((e) => ({ ...JSON.parse(JSON.stringify(e)), layer: '0' })) }; return d; }), [A, B] = D, m = 2 + ri(6);
      for (let i = 0; i < m; i++) { const e = { ...pick(mk)(), layer: '0' }; for (const d of D) { ctx.CAD.curDoc = d; d.add(JSON.parse(JSON.stringify(e))); } }
      if (on(0.3)) { const id = pick(A.model).id; for (const d of D) d.isEditable = (e) => e.id !== id; }
      for (let i = 0; i < 9; i++) { const c = con(A.model); if (!c) continue; cnt[c.k] = (cnt[c.k] || 0) + 1; if (NEW.isDim(c)) step('đo', A, B, (C, d) => C.measure(c, C.finder(d, C.idsOf([c])))); if (NEW.isDim(c) && on(0.7)) { const w = OLD.measure(c, OLD.finder(A, OLD.idsOf([c]))); if (w > 1e-6) c.v = w * (on(0.5) ? 1 : 0.7 + rnd() * 0.8); } step('thêm', A, B, (C, d) => C.add(d, JSON.parse(JSON.stringify(c)))); }
      for (let i = 0; i < 4 && A.cons; i++) { const id = pick(pick(A.cons).r)[0], u = P(R(30), R(30)), w = ri(3), s = rnd(); const mv = (d, e0) => { const e = e0 || d.index.get(id), M = CAD.M; if (w === 0) CAD.E.transform(e, M.translate(u.x, u.y)); else if (w === 1) CAD.E.transform(e, M.rotate(u, s)); else if (e.type === 'line') e.p2 = P(e.p2.x + u.x, e.p2.y + u.y); else if (e.type === 'pline') { e.pts[1].x += u.x; e.pts[1].y += u.y; } else if (e.r) e.r *= 0.7 + s; else CAD.E.transform(e, M.translate(u.x, 0)); return e; };
        if (on(0.3)) step('xem trước', A, B, (C, d) => C.preview(d, d.index.get(id), mv(d, CAD.E.clone(d.index.get(id))))); step('sửa', A, B, (C, d) => { const q = C.before(d); mv(d); return C.after(d, q, 'MOVE'); }); step('bậc tự do', A, B, (C, d) => [C.dof(d, id), C.error(d)]); }
      if (A.cons && A.cons.some((c) => NEW.isDim(c))) { const f = 0.6 + rnd(); step('đổi kích thước', A, B, (C, d) => C.solveDims(d.cons.map((c) => (C.isDim(c) ? { ...c, v: c.v * f } : c)), C.finder(d, C.idsOf(d.cons)), (e) => !d.isEditable(e))); }
      if (t % 3 === 0) { const e = [P(0, 0), P(80, 0.3), P(80.2, 50), P(0, 50.1)].map((p) => P(p.x + R(0.02), p.y + R(0.02))), L = [...e.map((p, i) => ({ type: 'line', p1: { ...p }, p2: { ...e[(i + 1) % 4] }, layer: '0' })), { type: 'circle', c: P(40, 25), r: 25, layer: '0' }, { type: 'arc', c: P(40, 25), r: 10, a1: 0, a2: 2, layer: '0' }, { type: 'pline', closed: true, layer: '0', pts: [P(100, 0), P(140, 0.1), P(140, 30), P(100, 30.2)] }]; const I = []; for (const d of D) { ctx.CAD.curDoc = d; delete d.cons; delete d.isEditable; I.push(L.map((x) => d.add(JSON.parse(JSON.stringify(x))))); } step('tự gắn', A, B, (C, d) => C.auto(d, I[d === A ? 0 : 1], 0.5)); }
    }
    if (process.env.CQ_WHY) console.log(n, 'cũ', t0.toFixed(0), 'mới', t1.toFixed(0), JSON.stringify(cnt), JSON.stringify(did), (Date.now() - t9) / 1000);
    ok(!bad && n > 1000 && Object.keys(cnt).length === 19, `Bộ giải ràng buộc Rust: ${n} lần thêm, sửa, đo, đổi kích thước, tự gắn trên hình ngẫu nhiên trùng bản JS cũ` + (bad ? ' ' + why : ''));
  }
  // 1.6.89: hình khối *D của kích thước, POLYLINE cũ, đối tượng trên mặt phẳng nghiêng do Rust dựng, giống hệt bản JS
  {
    console.log('— 1.6.89: hình kích thước, POLYLINE, mặt phẳng nghiêng bằng Rust');
    let sd = +(process.env.CQ_SEED || 89); const rnd = () => (sd = (Math.imul(sd, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff, ri = (n) => Math.floor(rnd() * n), pick = (L) => L[ri(L.length)], on = (p) => rnd() < p, num = () => pick([() => (rnd() * 200 - 100).toFixed(5), () => String(ri(30) - 10), () => '0'])();
    const AR = ['_Oblique', '_ARCHTICK', '_Dot', '_DotSmall', '_BoxFilled', '_DatumFilled', '_Open30', 'Mũi Tên', 'Lồng'], ND = 40;
    const make = (n, odd) => { // odd: có cả trường hợp Rust để lại cho JS
      const o = [], w = (...a) => { for (const x of a) o.push(String(x)); }; let h = 256;
      w(0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'STYLE'); for (const [nm, ob, g, k] of [['Standard', 0, 0, 1], ['Hẹp', 0, 0, 0.8], ['Nghiêng', 12, 0, 1], ['Guong', 0, 2, 1]].slice(0, odd ? 4 : 2)) w(0, 'STYLE', 2, nm, 40, 0, 41, k, 50, ob, 71, g); w(0, 'ENDTAB', 0, 'ENDSEC');
      const tilt = () => pick([[0.5, 0.2, 0.84], [1, 0, 0], [0, -1, 0], [-0.3, 0.1, -0.9], [0.001, 0.002, 1], [-3.4e-6, -2.5e-7, 1], [1e-9, 0, 1], [0, 0, 0]]), ex = (p) => { if (on(p)) { const t = tilt(); w(210, t[0], 220, t[1], 230, t[2]); } else if (on(0.1)) w(210, 0, 220, 0, 230, -1); };
      const head = (ty) => { w(0, ty, 5, (h++).toString(16).toUpperCase(), 8, pick(['0', 'A', 'Lớp'])); if (on(0.4)) w(62, pick([0, 0, 1, 3, 256])); if (on(0.05)) w(420, ri(1 << 24)); if (on(0.2)) w(6, pick(['hidden', 'Nét Đứt', 'ByBlock', 'ẨN'])); if (on(0.05)) w(370, 30); if (odd && on(0.02)) w(60, 1); };
      const p = (c, z) => { w(c, num(), c + 10, num()); if (z) w(c + 20, num()); }, txt = () => w(7, pick(['Standard', 'Hẹp', 'HẸP', 'Lạ', ...(odd ? ['Nghiêng', 'guong'] : [])]));
      const T = {
        LINE: () => { p(10, on(0.2)); p(11); }, POINT: () => p(10), SOLID: () => { p(10); p(11); p(12); if (on(0.5)) w(13, o[o.length - 3], 23, o[o.length - 3]); else p(13); }, '3DFACE': () => { for (const c of [10, 11, 12, 13]) p(c); },
        CIRCLE: (t) => { p(10, on(0.5)); w(40, pick([3, 7.5, on(0.1) ? 0 : 2])); ex(t); }, ARC: (t) => { p(10, on(0.5)); w(40, 4.25, 50, num(), 51, num()); ex(t); },
        ELLIPSE: (t) => { p(10, on(0.5)); p(11, on(0.5)); w(40, pick([0.5, 1, 0.01, odd ? 1.5 : 0.3])); if (on(0.5)) w(41, rnd() * 6, 42, rnd() * 7); ex(t); },
        LWPOLYLINE: (t) => { const m = 2 + ri(4), wd = on(0.2); w(90, m, 70, pick([0, 1, 128, 129])); if (on(0.3)) w(38, num()); if (on(0.1)) w(43, 0.5); for (let k = 0; k < m; k++) { p(10); if (wd) w(40, ri(3), 41, ri(3)); if (on(0.4)) w(42, pick([1, -0.5, 0.2, 0, -3])); if (t && on(0.9)) w(91, k); } ex(t); },
        TEXT: () => { p(10); w(40, 2.5, 1, pick(['chữ', '12%%d', '', '%%c5'])); if (on(0.5)) w(50, num()); if (on(0.5)) txt(); if (on(0.3)) w(41, 0.7); if (on(0.4)) { w(72, ri(6), 73, ri(4)); p(11); } },
        MTEXT: () => { p(10); w(40, 2.5, 71, 1 + ri(9), 1, pick(['20', '{\\W0.8;ab}', 'a\\Pb', ''])); if (on(0.5)) txt(); if (on(0.5)) p(11); if (odd && on(0.05)) w(230, -1); },
        INSERT: () => { const s = pick([1, 2.5, 0.3]); w(2, pick([...AR, ...AR, 'Không Có', ...(odd ? ['Lệch', '*U7'] : [])])); p(10); w(41, pick([s, s, -s]), 42, odd && on(0.05) ? 4 : pick([s, s, -s])); if (on(0.7)) w(50, num()); },
        LEADER: () => { p(10); p(10); p(10); },
        POLYLINE: () => {
          const f = pick([0, 1, 8, 9, 128, ...(odd ? [2, 4, 16, 64] : [])]), wd = on(0.3); w(66, 1, 10, 0, 20, 0); if (on(0.4)) w(30, num()); w(70, f); if (wd) w(40, 0.5, 41, ri(2)); if (!(f & 8)) ex(0.1);
          for (let k = 1 + ri(5); k > 0; k--) { w(0, 'VERTEX', 5, (h++).toString(16), 8, '0'); p(10, on(0.7)); if (on(0.3)) w(42, pick([0.5, -1])); if (on(0.2)) w(40, ri(3), 41, ri(3)); w(70, f & 8 ? 32 : odd ? pick([0, 0, 0, 1, 2, 16]) : 0); if (on(0.1)) w(50, 30); } w(0, 'SEQEND', 5, (h++).toString(16));
        },
        DIMENSION: () => { const t = pick([0, 0, 1, 2, 3, 4, ...(odd ? [5, 6] : [])]); if (on(0.95)) w(2, pick(['*D', '*d']) + ri(ND + 2)); w(70, t | pick([0, 32, 160]), 1, odd && on(0.05) ? '<> H7' : pick(['', '<>', 'đo'])); for (const c of [10, 11, 13, 14, 15, 16]) if (on(0.95)) p(c); if (on(0.5)) w(50, pick([0, 90, 30])); },
      };
      const ent = (ty, t = 0) => { head(ty); T[ty](t); }, blk = (nm, L, x = 0) => { w(0, 'BLOCK', 2, nm, 10, x, 20, x); L(); w(0, 'ENDBLK'); };
      const inD = ['LINE', 'LINE', 'LINE', 'SOLID', 'TEXT', 'MTEXT', 'INSERT', 'INSERT', 'ARC', 'CIRCLE', 'LWPOLYLINE', 'POINT', 'ELLIPSE', '3DFACE'], some = (m, L) => { for (let k = ri(m); k > 0; k--) ent(pick(L), odd ? 0.03 : 0); };
      w(0, 'SECTION', 2, 'BLOCKS'); for (const a of AR.slice(0, 8)) blk(a, () => { some(4, ['LINE', 'SOLID', 'ARC', 'CIRCLE', 'LWPOLYLINE']); }, pick([0, 1.5]));
      blk('Lồng', () => { some(4, ['INSERT', 'LINE', 'TEXT']); }); blk('Lệch', () => { some(4, ['LINE', 'ARC', 'DIMENSION', 'LEADER']); }); blk('*U7', () => some(3, ['LINE']));
      for (let k = 0; k < ND; k++) blk((k % 9 ? '*D' : '*d') + k, () => { some(9, k % 6 || !odd ? inD : [...inD, 'POLYLINE', 'LEADER', 'DIMENSION']); }); blk('K1', () => { for (let k = 0; k < 20; k++) ent(pick(['DIMENSION', 'POLYLINE', 'CIRCLE']), 0.5); });
      w(0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES'); for (let k = 0; k < n; k++) ent(pick(['DIMENSION', 'DIMENSION', 'DIMENSION', 'POLYLINE', 'CIRCLE', 'ARC', 'ELLIPSE', 'LWPOLYLINE', 'TEXT', 'LINE']), 0.5); if (odd) w(0, 'INSERT', 8, '0', 2, '*D3', 10, 0, 20, 0); w(0, 'ENDSEC', 0, 'EOF'); return o.join('\n') + '\n';
    };
    const dump = (d) => JSON.stringify([d.model, d.layouts, Object.fromEntries(Object.entries(d.blocks).map(([k, b]) => [k, b.ents]))], (k, v) => (typeof v === 'number' && !isFinite(v) ? String(v) : v));
    const both = (u) => [false, true].map((r) => { CAD.DXF.ENT_RS = r; try { const q = new CAD.Doc(), st = CAD.DXF.load(q, u); return dump(q) + JSON.stringify(st); } finally { delete CAD.DXF.ENT_RS; } });
    let bad = '', n = 0; const C = { bg: 0, js: 0, none: 0, old: 0, tz: 0, zv: 0, cl: 0, dot: 0, skip: 0, keep: 0 };
    const cmp = (u, t) => { const [A, B] = both(u); n++; if (A !== B && !bad) { let i = 0; while (i < A.length && A[i] === B[i]) i++; bad = t + ' JS ' + A.slice(Math.max(0, i - 300), i + 90) + ' ## RS ' + B.slice(Math.max(0, i - 60), i + 90); } };
    const count = (r) => { for (const [k, b] of [['', r], ...Object.entries(r.blocks)]) { if (/^\*D\d/.test(k)) C[b.entities.length ? 'keep' : 'skip']++; for (const x of b.entities) { if (!x.e) continue; if (x.type === 'DIMENSION') { C[x.bg ? 'bg' : x.bg === null ? 'none' : 'js']++; if (x.bg && x.bg.g.hasCl) C.cl++; if (x.bg && x.bg.g.arrows.some((a) => a.dot)) C.dot++; } if (x.type === 'POLYLINE') C.old++; if (x.e.tz) C.tz++; if (x.type === 'LWPOLYLINE' && x.e.zv) C.zv++; } } };
    for (let t = 0; t < +(process.env.CQ_N || 24); t++) {
      const u = make(120, t % 3 === 2); cmp(u, 'DXF ' + t); count(CAD.DXF.parse(u, null, { ents: true }));
      if (t % 8 < 2) { const q = new CAD.Doc(); ctx.CAD.curDoc = q; CAD.DXF.load(q, u); for (const v of ['AC1015', 'AC1032']) cmp(CAD.DWG.write(q, { version: v }), 'DWG ' + v + ' ' + t); }
    }
    ok(!bad && n > 0, n + ' bản vẽ ngẫu nhiên: Rust dựng giống JS' + (bad ? ' — ' + bad : '')); ok(Object.values(C).every((x) => x > 0) && C.bg > C.js * 3, 'phủ đủ các trường hợp ' + JSON.stringify(C));
    { // tệp hỏng: khối *D chứa kích thước tọa độ dùng chính nó
      const u = [0, 'SECTION', 2, 'BLOCKS', 0, 'BLOCK', 2, '*D1', 10, 0, 20, 0, 0, 'LINE', 8, '0', 10, 0, 20, 0, 11, 5, 21, 0, 0, 'DIMENSION', 8, '0', 2, '*D1', 70, 6, 0, 'ENDBLK', 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES', 0, 'DIMENSION', 8, '0', 2, '*D1', 70, 6, 0, 'ENDSEC', 0, 'EOF'].join('\n') + '\n';
      const q = new CAD.Doc(); let er = ''; try { CAD.DXF.load(q, u); } catch (e) { er = e.message; } ok(!er && q.model.length === 1 && q.model[0].type === 'line', 'khối *D tự chứa chính nó: vẫn mở được ' + er); }
    // khe hở của mặt cắt liên kết: Rust giống JS
    { const X = CAD.GL.GLK.ex, H = CAD.Hatch, off = Object.assign({}, X, { near_gap: null }); let diff = 0, gaps = 0; const P = () => ({ x: rnd() * 100, y: rnd() * 100 });
      for (let t = 0; t < 300; t++) {
        const d = new CAD.Doc(); ctx.CAD.curDoc = d; const A = [P(), P(), P(), P()], q = pick([0, 1e-9, 0.5, 3]), j = (z) => ({ x: z.x + (rnd() - 0.5) * q, y: z.y + (rnd() - 0.5) * q }), per = []; d.blocks.KH = { name: 'KH', base: { x: 0, y: 0 }, ents: [{ type: 'arc', c: P(), r: 9, a1: 1, a2: 4, layer: '0' }, { type: 'line', p1: P(), p2: P(), layer: '0' }] };
        A.forEach((a, i) => per.push(d.add(Object.assign({ layer: '0' }, on(0.7) ? { type: 'line', p1: j(a), p2: j(A[(i + 1) % 4]) } : pick([{ type: 'arc', c: P(), r: 20, a1: rnd() * 6, a2: rnd() * 6 }, { type: 'circle', c: P(), r: 15 }, { type: 'pline', closed: on(0.5), pts: [Object.assign(P(), { b: 0.4 }), Object.assign(P(), { b: 0 }), Object.assign(P(), { b: -1 })] }, { type: 'ellipse', c: P(), maj: { x: 9, y: 3 }, ratio: 0.5, t1: 0, t2: 6 }, { type: 'insert', name: 'KH', p: P(), sx: 1, sy: 1, rot: 1 }])))));
        const run = (x) => { CAD.GL.GLK.ex = x; try { const h = { type: 'hatch', loops: [A.map((a, i) => ({ x: a.x, y: a.y, b: i === 1 && t % 5 === 0 ? 0.3 : 0 }))], pat: 'SOLID', scale: 1, ang: 0 }; H.assocFrom(h, [per], [], new Map(d.model.map((e) => [e.id, e])), d); return JSON.stringify(h.assoc || 0); } finally { CAD.GL.GLK.ex = X; } };
        const a = run(X), b = run(off); if (a !== b) diff++; if (/"gap"/.test(a)) gaps++;
      }
      ok(!diff && gaps > 20, 'khe hở mặt cắt liên kết: Rust giống JS (' + gaps + ' mặt cắt hở)' + (diff ? ' — khác ' + diff : '')); }
  }
  // 1.6.90: FILLET / CHAMFER trên cạnh cung của đa tuyến (rust/glkern/src/plc.rs), số liệu đo từ AutoCAD 2027; khối phóng lệch chia cung bằng Rust (aff.rs)
  {
    console.log('— 1.6.90: bo góc cạnh cung của đa tuyến; khối phóng lệch bằng Rust');
    const P = (x, y) => ({ x, y }), mkp = (L, closed = false) => ({ type: 'pline', closed, pts: L.map(([x, y, b, s, w]) => E.PW.set({ x, y, b: b || 0 }, s, w)) }), ln = (a, b, c, d) => ({ type: 'line', p1: P(a, b), p2: P(c, d) });
    const go = (cmd, r, L, picks) => { const d = new CAD.Doc(); ctx.CAD.curDoc = d; const e = L.map((x) => d.add(x)), at = ([i, x, y]) => ({ id: e[i].id, pt: P(x, y) }); const m = run(d, cmd, cmd === 'F' ? ['Radius', r, ...(picks.length > 1 ? picks.map(at) : ['Polyline', at(picks[0])])] : ['Distance', r[0], r[1], ...picks.map(at)]); return { d, e, m, o: d.model.find((x) => x.type === 'pline') }; };
    const is = (o, V, closed = false) => !!o && o.closed === closed && o.pts.length === V.length && V.every(([x, y, b], i) => Math.abs(o.pts[i].x - x) < 1e-6 && Math.abs(o.pts[i].y - y) < 1e-6 && (i === V.length - 1 && !closed || Math.abs((o.pts[i].b || 0) - (b || 0)) < 1e-6)), sh = (o) => JSON.stringify(o && o.pts);
    const A = () => mkp([[0, 0], [40, 0, 0.5], [40, 40], [0, 60]]), C = () => mkp([[0, 0], [40, 0, 0.5], [40, 40], [0, 40, 0.4]], true), D = () => mkp([[0, 0], [40, 0], [50, 10, 0.5], [50, 50]]);
    let r = go('F', 5, [A()], [[0, 20, 0], [0, 50, 20]]); ok(is(r.o, [[0, 0], [38.2287565553, 0, 0.1826758137], [41.5359456942, 1.25, 0.4754792935], [40, 40], [0, 60]]), 'bo thẳng–cung như AutoCAD ' + sh(r.o));
    r = go('F', 5, [A()], [[0, 20, 50], [0, 50, 20]]); ok(is(r.o, [[0, 0], [40, 0, 0.4933623378], [40.4225035176, 39.6760358114, 0.0503300234], [39.5740707916, 40.2129646041], [0, 60]]), 'bo cung–thẳng, chọn ngược ' + sh(r.o));
    r = go('F', 4, [mkp([[0, 0, 0.5], [40, 0, 0.6], [40, 40, -0.3], [0, 60]])], [[0, 20, -10], [0, 52, 20]]); ok(is(r.o, [[0, 0, 0.4905232237], [39.5341976463, -0.6017666409, -0.093662185], [40.6607188792, 0.3666580921, 0.5887210592], [40, 40, -0.3], [0, 60]]), 'bo cung–cung ' + sh(r.o));
    r = go('F', 4, [C()], [[0, 0, 0]]); ok(is(r.o, [[1.7906272877, 0], [38.6014705087, 0, 0.1779812475], [41.1922267961, 0.9523809524, 0.4624080932], [41.1922267961, 39.0476190476, 0.1779812475], [38.6014705087, 40], [1.7906272877, 40, 0.2226478581], [-1.2828723463, 38.56, 0.3619142055], [-1.2828723463, 1.44, 0.2226478581]], true), 'Polyline kín có cung: bo cả 4 góc ' + sh(r.o));
    const T = () => mkp([[0, 0], [40, 0, Math.SQRT2 - 1], [50, 10], [50, 50]]); for (const [R, V] of [[3, [[0, 0], [47, 0, Math.SQRT2 - 1], [50, 3], [50, 50]]], [0, [[0, 0], [50, 0], [50, 50]]]]) { r = go('F', R, [T()], [[0, 0, 0]]); ok(is(r.o, V), `Polyline: góc đã bo đổi sang R${R} ` + sh(r.o)); r = go('F', R, [T()], [[0, 20, 0], [0, 50, 30]]); ok(is(r.o, V), `hai cạnh cách một cung, R${R} ` + sh(r.o)); }
    r = go('F', 3, [T()], [[0, 20, 0], [0, 47, 3]]); ok(r.o.pts.length === 4 && r.m.some((x) => /nối trơn/.test(x)), 'chỗ nối trơn: báo không có góc'); r = go('F', 100, [A()], [[0, 20, 0], [0, 50, 20]]); ok(r.o.pts.length === 4 && r.m.some((x) => /quá lớn/.test(x)), 'bán kính quá lớn: không đổi');
    r = go('F', 3, [mkp([[0, 0, -0.2], [40, 0], [50, 10, 0.2], [50, 50]])], [[0, 20, 4], [0, 54, 30]]); ok(is(r.o, [[0, 0, -0.206313837], [41.1582070543, -0.4991550154, 0.3615148215], [44.8510487344, 0.5417647786, 0.2545562123], [50, 50]]), 'hai cung cách một cạnh: kéo dài cung ' + sh(r.o));
    r = go('F', 5, [D(), ln(20, 40, 80, 40)], [[0, 60, 30], [1, 75, 40]]); const J = [[0, 0], [40, 0], [50, 10, 0.2807303461], [59.6503324296, 34.1666666667, -0.4641530867], [64.5803989155, 40], [80, 40]]; ok(r.d.model.length === 1 && is(r.o, J), 'cung cuối + đoạn thẳng: thành một đa tuyến ' + sh(r.o));
    r = go('F', 5, [ln(20, 40, 80, 40), D()], [[0, 75, 40], [1, 60, 30]]); ok(r.d.model.length === 1 && r.o === r.e[1] && is(r.o, J), 'chọn đoạn thẳng trước: đa tuyến giữ nguyên chiều');
    r = go('F', 5, [D(), { type: 'arc', c: P(60, 60), r: 15, a1: 3.2, a2: 6.2 }], [[0, 60, 30], [1, 72, 52]]); ok(is(r.o, [[0, 0], [40, 0], [50, 10, 0.3303388533], [58.4935862575, 38.5470114521, -0.4706011772], [62.3942276317, 45.1923103069, 0.3445681134], [74.9481314553, 58.7536589577]]), 'cung cuối + cung ' + sh(r.o));
    r = go('F', 5, [mkp([[20, 40], [80, 40], [90, 60]]), D()], [[0, 50, 40], [1, 60, 30]]); ok(is(r.o, [[20, 40], [54.364916731, 40, -0.3419987131], [59.2061459138, 36.25, -0.303859522], [50, 10], [40, 0], [0, 0]]), 'hai đa tuyến: chiều của đa tuyến chọn trước ' + sh(r.o));
    r = go('F', 5, [mkp([[0, 0], [40, 0], [40, 40], [0, 40]], true), ln(20, 20, 80, 20)], [[0, 40, 35], [1, 75, 20]]); ok(is(r.o, [[80, 20], [45, 20, 1 - Math.SQRT2], [40, 25], [40, 40], [0, 40], [0, 0]]), 'cạnh của đa tuyến kín + đoạn thẳng ' + sh(r.o)); r = go('F', 5, [C(), ln(30, 20, 80, 20)], [[0, 47, 5], [1, 75, 20]]); ok(is(r.o, [[0, 0], [40, 0, 0.1922802091], [49.6503324296, 15.8333333333, -0.3659773819], [54.5803989155, 20], [80, 20]]), 'cung của đa tuyến kín + đoạn thẳng ' + sh(r.o));
    r = go('F', 2, [mkp([[0, 0], [40, 0], [50, 10], [80, 10]]), ln(60, 40, 60, 90)], [[0, 48, 8], [1, 60, 80]]); ok(is(r.o, [[0, 0], [40, 0], [50, 10], [58, 10, Math.SQRT2 - 1], [60, 12], [60, 90]]), 'đoạn thẳng cắt cạnh khác của đa tuyến ' + sh(r.o));
    r = go('F', 3, [mkp([[0, 0, 0, 1, 2], [40, 0, 0, 3, 5], [40, 40]]), ln(10, 20, 90, 20)], [[0, 40, 5], [1, 80, 20]]); ok(is(r.o, [[0, 0], [40, 0], [40, 17, 1 - Math.SQRT2], [43, 20], [90, 20]]) && r.o.pts.slice(1, 4).map((p) => E.PW.of(p).map((v) => +v.toFixed(9)).join('/')).join(' ') === '3/3.85 3.85/3.85 3.85/3.85', 'bề rộng tại chỗ cắt ' + sh(r.o));
    r = go('CHA', [3, 3], [mkp([[0, 0], [40, 0], [50, 10], [50, 50]])], [[0, 20, 0], [0, 50, 30]]); ok(is(r.o, [[0, 0], [47, 0], [50, 3], [50, 50]]), 'CHAMFER hai cạnh cách một cạnh'); r = go('CHA', [2, 5], [A()], [[0, 50, 20], [0, 20, 0]]); { const S = E.plineSegs(r.o), a = S.find((s) => s.k === 'A'); ok(r.o.pts.length === 5 && Math.abs(r.o.pts[1].x - 35) < 1e-9 && G.eq(a.c, P(25, 20), 1e-9) && Math.abs(a.r * G.sweep(a.a1, a.a2) - 100 * Math.atan(0.5) + 2) < 1e-9, 'CHAMFER cạnh cung: đo theo chiều dài cung, cung giữ nguyên hình'); }
    r = go('F', 5, [D(), { type: 'circle', c: P(60, 60), r: 15 }], [[0, 60, 30], [1, 72, 52]]); { const a = r.d.model.find((x) => x.type === 'arc'), S = E.plineSegs(r.o), q = S[S.length - 1]; ok(a && Math.abs(a.r - 5) < 1e-9 && r.d.model.length === 3 && G.eq(q.c, P(35, 30), 1e-9) && Math.abs(G.dist(r.o.pts[3], a.c) - 5) < 1e-9, 'cung cuối + đường tròn: cung bo riêng'); }
    let sd = +(process.env.CQ_SEED || 90); const rnd = () => (sd = (Math.imul(sd, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff, ri = (n) => Math.floor(rnd() * n), pick = (L) => L[ri(L.length)], dir = (s, end) => { if (s.k === 'L') return G.norm(G.sub(s.b, s.a)); const q = end ? s.q : s.p, g = Math.sign(s.b); return P(-(q.y - s.c.y) / s.r * g, (q.x - s.c.x) / s.r * g); };
    let bad = 0, n = 0, why = ''; const N = +(process.env.CQ_N || 1500), on = (S0, q) => S0.some((s) => (s.k === 'L' ? Math.abs(G.cross(G.norm(G.sub(s.b, s.a)), G.sub(q, s.a))) : Math.abs(G.dist(q, s.c) - s.r)) < 1e-6);
    for (let t = 0; t < N; t++) { // bất kỳ: cung bo đúng bán kính, nối trơn hai phía, đỉnh mới nằm trên cạnh cũ
      const m = 3 + ri(4), e = mkp(Array.from({ length: m }, () => [rnd() * 100, rnd() * 100, rnd() < 0.6 ? (rnd() - 0.5) * 2 : 0]), rnd() < 0.5), S0 = E.plineSegs(e), i = ri(S0.length), j = (i + 1) % S0.length, md = (s) => (s.k === 'L' ? G.mid(s.a, s.b) : G.polar(s.c, s.a1 + G.sweep(s.a1, s.a2) / 2, s.r)), R = 0.5 + rnd() * 6, old = new Set(e.pts.map((p) => p.x + ',' + p.y)), b = go('F', R, [e], [[0, ...Object.values(md(S0[i]))], [0, ...Object.values(md(S0[j]))]]);
      if (b.o.pts.length !== m + 1) continue; n++; const S = E.plineSegs(b.o), k = S.findIndex((s) => s.k === 'A' && Math.abs(s.r - R) < 1e-7 && !old.has(s.p.x + ',' + s.p.y) && !old.has(s.q.x + ',' + s.q.y)), x = S[(k + S.length - 1) % S.length], z = S[(k + 1) % S.length];
      if (k < 0 || !G.eq(dir(x, true), dir(S[k], false), 1e-5) || !G.eq(dir(S[k], true), dir(z, false), 1e-5) || !on(S0, S[k].p) || !on(S0, S[k].q)) { bad++; why = why || JSON.stringify([t, R, sh(b.o)]); }
    }
    ok(!bad && n > N / 5, `bo ngẫu nhiên: trơn, đúng bán kính (${n} góc) ` + why);
    const box = { CAD: Object.assign({}, CAD, { E: Object.assign({}, CAD.E) }) }; new Function('globalThis', fs.readFileSync(path.join(__dirname, '../backup/js/curves.js'), 'utf8'))(box); const OLD = box.CAD.Curves; let off = 0, cnt = 0;
    const same = (a, b) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) <= 1e-9 * (1 + Math.abs(a)) : a && b && typeof a === 'object' ? Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => same(a[k], b[k])) : a === b);
    for (let t = 0; t < 400; t++) { // phóng lệch: cùng số cung, cùng hình với bản JS cũ
      const V = () => Array.from({ length: 2 + ri(6) }, () => [rnd() * 100, rnd() * 100, rnd() < 0.5 ? pick([1, -1, 0.3, (rnd() - 0.5) * 6]) : 0, ...(rnd() < 0.3 ? [rnd() * 3, rnd() * 3] : [])]), m = [(rnd() - 0.5) * 6, rnd() - 0.5, rnd() - 0.5, (rnd() - 0.5) * 6, rnd() * 50, rnd() * 50], e = rnd() < 0.6 ? mkp(V(), rnd() < 0.5) : { type: rnd() < 0.5 ? 'hatch' : 'region', loops: [mkp(V()).pts.map(({ x, y, b }) => ({ x, y, b, f: 1 })), mkp(V()).pts.map(({ x, y, b }) => ({ x, y, b }))], pat: 'SOLID', scale: 1, ang: 0 };
      const f = (Q) => Q.image(E.clone(e), m); cnt++; if (!same(f(OLD), f(CAD.Curves))) { off++; if (off === 1) console.log(JSON.stringify([e, m, f(OLD), f(CAD.Curves)]).slice(0, 1500)); }
    }
    ok(!off, `khối phóng lệch: cung chia nhỏ như bản JS cũ (${off}/${cnt})`);
  }
  // 1.6.91: mở bản vẽ nhiều mặt cắt liên kết: dò nhiều điểm trên cùng nhóm nét dùng chung đồ thị (hb_build / hb_ask), dấu FNV bằng Rust, xếp thứ tự vẽ
  {
    console.log('— 1.6.91: dò nhiều điểm trên một đồ thị, dấu FNV, thứ tự vẽ');
    const H = CAD.Hatch, K = CAD.GL.GLK, X = K.ex, P = (x, y) => ({ x, y }); let sd = +process.env.CQ_SEED || 91; const rnd = () => (sd = (Math.imul(sd, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff, ri = (n) => Math.floor(rnd() * n), pt = () => P(rnd() * 100, rnd() * 100);
    const NT = +process.env.CQ_N || 60, js = (r) => (r ? JSON.stringify([r.loops, r.src, r.outer, r.area, r.deep, r.all, r.opt, r.gap, r.ptsBox]) : 'null'); let bad = 0, hit = 0, n = 0, builds = 0, finds = 0;
    const kx = K.ex; K.ex = Object.assign({}, kx, { hb_build: () => { builds++; return kx.hb_build(); }, hb_ask: (...a) => { finds++; return kx.hb_ask(...a); } });
    try {
      for (let t = 0; t < NT; t++) {
        const d = new CAD.Doc(); CAD.curDoc = d; ctx.CAD.curDoc = d;
        for (let i = 6 + ri(16); i--;) { const k = ri(4); d.add(k === 0 ? { type: 'circle', c: pt(), r: 2 + rnd() * 30, layer: '0' } : k === 1 ? { type: 'arc', c: pt(), r: 2 + rnd() * 30, a1: rnd() * 6, a2: rnd() * 6, layer: '0' } : k === 2 ? { type: 'line', p1: pt(), p2: pt(), layer: '0' } : { type: 'pline', closed: true, pts: Array.from({ length: 3 + ri(4) }, () => Object.assign(pt(), { b: rnd() < 0.3 ? rnd() - 0.5 : 0 })), layer: '0' }); }
        const L = d.model.slice(), Q = Array.from({ length: 8 }, () => [pt(), Object.assign({}, rnd() < 0.3 ? { gap: 1 + rnd() * 3 } : {}, rnd() < 0.4 ? { outer: [L[ri(L.length)].id] } : {})]);
        const one = Q.map(([p, o]) => js(H.findRegion(d, p, L, o))), b0 = builds, many = H.sharing(() => Q.map(([p, o]) => js(H.findRegion(d, p, L, o)))); n += Q.length;
        if (builds - b0 > 1 + new Set(Q.map((q) => q[1].gap).filter(Boolean)).size) bad++; one.forEach((a, i) => { if (a !== 'null') hit++; if (a !== many[i]) bad++; });
        if (t % 6 === 0) { H.findBoundary.rs = false; try { Q.forEach(([p, o], i) => { if (js(H.findRegion(d, p, L, o)) !== one[i]) bad++; }); } finally { delete H.findBoundary.rs; } }
      }
    } finally { K.ex = kx; }
    X.glk_inp(0); X.hb_ask(0, 0, 0); const gone = new Float64Array(X.memory.buffer, X.glk_out(), 1)[0] === -1;
    ok(!bad && hit > n / 4 && finds > builds && gone, `${n} điểm: dùng chung đồ thị trùng với dò riêng từng điểm và bản JS (${hit} điểm có vùng, ${builds} lần dựng / ${finds} lần hỏi)`, JSON.stringify([bad, hit, n, builds, finds, gone]));
    let hb = 0; for (let t = 0; t < 40; t++) { // tên khối có dấu: chuỗi không thuần ASCII phải quay về JS
      const d = new CAD.Doc(); CAD.curDoc = d; ctx.CAD.curDoc = d; const nm = t % 2 ? 'KHỐI É' + 'Ầ'.repeat(ri(90)) : 'K' + 'x'.repeat(ri(200)); d.blocks[nm.toUpperCase()] = { name: nm, base: P(0, 0), ents: [{ type: 'circle', c: P(0, 0), r: 5, layer: '0' }] }; const e = d.add({ type: 'insert', name: nm, p: pt(), rot: 0, sx: 1, sy: 1, layer: '0' });
      const h = { type: 'hatch', pat: 'SOLID', loops: [Array.from({ length: 3 + ri(60) }, () => Object.assign(pt(), { b: 0 }))], assoc: { seeds: [], outer: [], src: [e.id], sel: [] } }, by = new Map([[e.id, e]]), go = (u) => { const w = K.use; K.use = u; try { H.stampAssoc(h, by, d); return h.assoc.sig + h.assoc.hs; } finally { K.use = w; } }; if (go(true) !== go(false)) hb++;
    }
    ok(!hb, 'dấu của biên và của vòng: Rust trùng JS, kể cả tên khối có dấu', hb);
    let sb = 0, moved = 0; for (let t = 0; t < 12; t++) { // SORTENTSTABLE: so với cách xếp cũ (bảng khoá theo handle, xếp ổn định)
      const d = new CAD.Doc(); CAD.curDoc = d; ctx.CAD.curDoc = d; const N = 20 + ri(200); for (let i = 0; i < N; i++) d.add({ type: 'line', p1: P(i, 0), p2: P(i, 1), layer: '0' });
      const s = CAD.DXF.save2018(d).split(/\r?\n/), hs = []; for (let i = 0; i < s.length; i++) if (s[i] === 'LINE' && s[i - 1].trim() === '0') { let j = i + 1; while (s[j].trim() !== '5') j += 2; hs.push(s[j + 1].trim()); }
      const key = hs.map((h) => parseInt(h, 16)), rec = ['  0', 'SORTENTSTABLE', '  5', 'FFFFF0', '100', 'AcDbSortentsTable']; for (let i = 0; i < N; i++) if (rnd() < 0.6) { const k = rnd() < 0.3 ? i : ri(N); key[i] = parseInt(hs[k], 16); rec.push('331', hs[i], '  5', hs[k]); }
      const o = s.findIndex((x, i) => x === 'OBJECTS' && s[i - 1].trim() === '2'), end = s.findIndex((x, i) => i > o && x === 'ENDSEC'); s.splice(end - 1, 0, ...rec);
      const want = key.map((k, i) => [k, i]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[1]).join(), q = new CAD.Doc(); CAD.DXF.load(q, s.join('\r\n')); const got = q.model.map((e) => Math.round(e.p1.x)).join(); if (got !== want) sb++; if (want !== key.map((_, i) => i).join()) moved++;
    }
    ok(!sb && moved === 12, 'thứ tự vẽ đọc từ SORTENTSTABLE đúng như cách xếp cũ (12 bản vẽ ngẫu nhiên)', JSON.stringify([sb, moved]));
  }
  // 1.6.92: đỉnh GPU của đường tròn, cung, đa tuyến có cung do Rust ghi (gpl.rs), trùng từng byte với bản JS (tess + push)
  {
    console.log('— 1.6.92: đỉnh GPU của cung bằng Rust');
    const GK = CAD.GL.GLK, X0 = GK.ex; let sd = +(process.env.CQ_SEED || 92); const N = +(process.env.CQ_N || 60); const rnd = () => (sd = (Math.imul(sd, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff, ri = (n) => Math.floor(rnd() * n), pick = (L) => L[ri(L.length)], on = (p) => rnd() < p;
    ok(!!X0.gpl_arc && !!X0.gpl_pline, 'gpl: nhân Rust có hàm dựng đỉnh');
    const ang = () => (on(0.6) ? ri(9) * Math.PI / 4 : (rnd() - 0.5) * 14), rad = () => pick([1, 2.5, 25, 100, rnd() * 50, rnd() * 5e4, 1e-7, 0]), call = { a: 0, p: 0, no: 0 };
    const mk = (far) => {
      const pt = () => ({ x: far + (rnd() - 0.5) * 400, y: far / 3 + (rnd() - 0.5) * 400 }), b = { layer: pick(['0', 'A', 'B']), color: pick(['BYLAYER', 1, 3]), lt: pick(['BYLAYER', 'CENTER']) }, t = ri(4);
      if (t === 0) return Object.assign(b, { type: 'circle', c: pt(), r: rad() });
      if (t === 1) return Object.assign(b, { type: 'arc', c: pt(), r: rad(), a1: ang(), a2: ang() });
      if (t === 2) return Object.assign(b, { type: 'line', p1: pt(), p2: pt() });
      const pts = Array.from({ length: 1 + ri(9) }, pt); pts.forEach((p, i) => { if (on(0.5)) p.b = pick([1, -1, Math.SQRT2 - 1, 1 - Math.SQRT2, (rnd() - 0.5) * 6, 1e-10, 1e-6]); if (i && on(0.15)) { p.x = pts[i - 1].x + pick([0, 1e-13, 1e-10]); p.y = pts[i - 1].y; } });
      const e = Object.assign(b, { type: 'pline', pts, closed: on(0.5) }); if (on(0.4)) e.ltgen = true; return e;
    };
    const bake = (d, scale, o) => { const g = CAD.Geo.layer({ cap: { fill: 1, img: 1, cross: 1, dashW: 1, txt: 0 }, nEnt: d.model.length }); return CAD.Geo.bake(g, d, d.model, { scale, ox: o, oy: o / 3, gap: 1 }); };
    // đếm số lần dùng Rust: thay bảng hàm bằng bản có đếm
    const EX = Object.assign({}, X0, { gpl_arc: (...a) => { const r = X0.gpl_arc(...a); if (r < 0) call.no++; else call.a++; return r; }, gpl_pline: (...a) => { const r = X0.gpl_pline(...a); if (r < 0) call.no++; else call.p++; return r; } });
    let bad = 0, nf = 0, why = ''; const bytes = (r) => Buffer.from(r.F.buffer, r.F.byteOffset, r.F.byteLength);
    try {
      for (let t = 0; t < N; t++) {
        const far = pick([0, 0, 1e4, 2.5e6]), d = new CAD.Doc(); ctx.CAD.curDoc = d; d.ensureLayer('A'); d.ensureLayer('B'); for (let i = 0; i < 60; i++) d.add(mk(far));
        for (const sc of [0.01, 1, 40]) {
          GK.ex = EX; const a = bake(d, sc, far); GK.use = false; const b = bake(d, sc, far); GK.use = true; nf += a.F.length;
          if (!bytes(a).equals(bytes(b)) || a.rest.length !== b.rest.length) { bad++; if (!why) { let i = 0; while (i < a.F.length && Object.is(a.F[i], b.F[i])) i++; why = JSON.stringify([t, sc, i, a.F.length, b.F.length, a.F[i], b.F[i]]); } }
        }
      }
      ok(!bad, `gpl: Rust ≠ JS ở ${bad} lượt ${why}`); ok(call.a > N * 60 && call.p > N * 25 && nf > 1e5, `gpl: dùng Rust quá ít ${JSON.stringify(call)} ${nf}`);
      // số liệu hỏng: Rust từ chối, JS lo như trước
      const d = new CAD.Doc(); ctx.CAD.curDoc = d; const no = call.no; d.add({ type: 'circle', layer: '0', c: { x: 0, y: 0 }, r: Infinity }); d.add({ type: 'circle', layer: '0', c: { x: 0, y: 0 }, r: 5 }); GK.ex = EX; let err = ''; try { bake(d, 1, 0); } catch (e) { err = e.message; } ok(!err && call.no === no + 1, 'gpl: bán kính vô hạn ' + err + (call.no - no));
    } finally { GK.ex = X0; GK.use = true; }
  }
  // 1.6.93: khung bao của cung (G.bboxArc) chỉ xét vài điểm chia, trùng từng bit với cách xét mọi điểm; khung bao mặt cắt không dựng danh sách điểm
  {
    console.log('— 1.6.93: khung bao của cung và mặt cắt');
    let sd = +(process.env.CQ_SEED || 93); const N = +(process.env.CQ_N || 20000); const rnd = () => (sd = (Math.imul(sd, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff, ri = (n) => Math.floor(rnd() * n), pick = (L) => L[ri(L.length)], on = (p) => rnd() < p;
    const same = (a, b) => ['minx', 'miny', 'maxx', 'maxy'].every((k) => a[k] === b[k]), all = (b, P) => { for (const p of P) G.bboxAdd(b, p); return b; };
    const pt = (far) => ({ x: far + (rnd() - 0.5) * 400, y: far / 3 + (rnd() - 0.5) * 400 }), rec = (far) => { const p = pt(far), q = pt(far); return all(G.bboxEmpty(), on(0.5) ? [p, q] : []); };
    let bad = 0, why = '';
    for (let t = 0; t < N; t++) {
      const far = pick([0, 0, 1e4, 2.5e6]), c = pt(far), r = pick([1, 25, rnd() * 300, rnd() * 1e5, 1e-6, 0]), a1 = on(0.5) ? (ri(9) - 4) * Math.PI / 4 : (rnd() - 0.5) * 6.3, sw = pick([Math.PI / 2, Math.PI, G.TAU, rnd() * 6.28, rnd() * 1e-3, 1e-9]), m = pick([8, 24, 96, 8 + ri(249)]), k0 = ri(2), k1 = m - ri(2), b0 = rec(far), P = [];
      for (let k = k0; k <= k1; k++) P.push(G.polar(c, a1 + sw * k / m, r));
      const x = all(Object.assign({}, b0), P), y = G.bboxArc(Object.assign({}, b0), c.x, c.y, r, a1, sw, m, k0, k1); if (!same(x, y)) { bad++; why = why || JSON.stringify([c, r, a1, sw, m, k0, k1, x, y]); }
    }
    ok(!bad, `bboxArc: ${bad}/${N} khác ${why}`);
    bad = 0; why = ''; let arcs = 0;
    for (let t = 0; t < N / 10; t++) {
      const far = pick([0, 1e4, 2.5e6]), ring = () => { const L = Array.from({ length: 2 + ri(8) }, () => pt(far)); L.forEach((p, i) => { if (on(0.5)) { p.b = pick([1, -1, Math.SQRT2 - 1, (rnd() - 0.5) * 6, 1e-10, 1e-6]); arcs++; } if (i && on(0.1)) { p.x = L[i - 1].x; p.y = L[i - 1].y; } }); return L; };
      const h = { type: 'hatch', pat: 'SOLID', layer: '0', loops: Array.from({ length: 1 + ri(3) }, ring) }; if (on(0.3)) h.isl = 1 + ri(2);
      const x = all(G.bboxEmpty(), CAD.Hatch._.polys(h).flat()), y = E.bbox(h); if (!same(x, y)) { bad++; why = why || JSON.stringify([h, x, y]); }
      const e = { type: 'pline', layer: '0', pts: ring(), closed: on(0.5) }, u = all(G.bboxEmpty(), E.tess(e).flat()), v = E.bbox(e); if (!same(u, v)) { bad++; why = why || JSON.stringify([e, u, v]); }
    }
    ok(!bad && arcs > N / 10, `khung bao mặt cắt, đa tuyến: ${bad} khác ${why}`);
  }
  // 1.6.94: bắt điểm khi chạm đối tượng, khối lớn qua cây R, spline qua khung bao từng nhóm, tâm cung vừa lướt qua
  {
    console.log('— 1.6.94: bắt điểm nhanh, bắt khi chạm đối tượng');
    let sd = 94; const rnd = () => (sd = (Math.imul(sd, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff, S = CAD.Snap, B = CAD.Blocks, C0 = CAD.curDoc, P = (x, y) => ({ x, y });
    const all = new Set(['end', 'mid', 'cen', 'qua', 'int', 'per', 'node', 'ins']), vw = (d, s = 1) => ({ scale: s, toWorld: (x, y) => P(x / s, y / s), bb: (e) => E.bbox(e, d) }), at = (d, x, y, o, m = all, b = null, s = 1) => S.findAll(vw(d, s), d, P(x * s, y * s), m, b, 14, o);
    const is = (r, t, x, y, far) => !!r && r.type === t && Math.abs(r.pt.x - x) < 1e-6 && Math.abs(r.pt.y - y) < 1e-6 && !!r.far === !!far;
    const d = new CAD.Doc(); CAD.curDoc = d; d.add({ type: 'line', p1: P(0, 0), p2: P(1000, 0), layer: '0' }); d.add({ type: 'arc', c: P(0, 500), r: 200, a1: 0.2, a2: 0.9, layer: '0' }); d.add({ type: 'circle', c: P(2000, 0), r: 200, layer: '0' });
    ok(is(at(d, 300, 5, { far: true }), 'mid', 500, 0, true) && is(at(d, 200, 5, { far: true }), 'end', 0, 0, true) && !at(d, 200, 5) && !at(d, 200, 60, { far: true }), 'chạm đoạn thẳng ở xa đầu mút: bắt đầu mút / trung điểm gần nhất; không chạm thì thôi');
    ok(is(at(d, 6, 5, { far: true }), 'end', 0, 0), 'điểm trong tầm vẫn được ưu tiên (con trỏ dính vào)');
    ok(is(at(d, 200, 5, { far: true, see: (p) => p.x > 100 }), 'mid', 500, 0, true), 'điểm ngoài màn hình không được bắt');
    ok(is(at(d, 300, 5, { far: true }, all, P(330, 400)), 'per', 330, 0, true), 'chân vuông góc của đường đang chạm');
    const q = G.polar(P(2000, 0), 0.6, 203); ok(is(at(d, q.x, q.y, { far: true }), 'cen', 2000, 0, true), 'chạm đường tròn: bắt tâm');
    const cens = [], a = G.polar(P(0, 500), 0.3, 201); at(d, a.x, a.y, { far: true, cens }); ok(cens.length === 1 && G.eq(cens[0], P(0, 500), 1e-9) && !at(d, 3, 503, { far: true }) && is(at(d, 3, 503, { far: true, memo: cens }), 'cen', 0, 500), 'tâm cung vừa lướt qua: rê tới tâm thì bắt được');
    d.add({ type: 'pline', layer: '0', closed: false, pts: Array.from({ length: 900 }, (_, i) => ({ x: i * 40, y: 2000 + (i % 2) * 300, b: 0 })) }); d.add({ type: 'line', layer: '0', p1: P(4000, 2150), p2: P(4100, 2150) });
    ok(is(at(d, 4021, 2152), 'int', 4020, 2150) , 'giao điểm với đa tuyến 900 đỉnh');
    // khối lớn: so với duyệt hết từng đối tượng con
    const d2 = new CAD.Doc(); CAD.curDoc = d2; const ents = []; for (let i = 0; i < 9000; i++) { const x = rnd() * 3000, y = rnd() * 3000, k = i % 4, o = { layer: '0', color: 'BYLAYER', lt: 'BYLAYER', lw: -1 }; ents.push(Object.assign(o, k === 0 ? { type: 'line', p1: P(x, y), p2: P(x + rnd() * 90, y + rnd() * 90) } : k === 1 ? { type: 'circle', c: P(x, y), r: 1 + rnd() * 30 } : k === 2 ? { type: 'arc', c: P(x, y), r: 1 + rnd() * 30, a1: rnd() * 6, a2: rnd() * 6 } : { type: 'pline', closed: false, pts: [{ x, y, b: 0 }, { x: x + 40, y, b: rnd() }, { x: x + 40, y: y + 30, b: 0 }] })); }
    for (let i = 0; i < 40; i++) { const x = rnd() * 3000, y = rnd() * 3000; const c = Array.from({ length: 30 }, (_, k) => P(x + k * 12, y + rnd() * 60)); ents.push({ type: 'spline', deg: 3, layer: '0', color: 'BYLAYER', lt: 'BYLAYER', lw: -1, ctrl: c, knots: [0, 0, 0, ...Array.from({ length: 28 }, (_, k) => k), 27, 27, 27] }); }
    d2.blocks.TO = { name: 'TO', base: P(0, 0), ents }; const ins = d2.add({ type: 'insert', name: 'TO', p: P(50, 20), sx: 1.5, sy: 1.5, rot: 0.4, layer: '0' });
    const o0 = { until: Date.now() - 1 }; const r0 = at(d2, 1000, 2000, o0); let n = 0; ok(!r0 && o0.wait, 'khối lớn chưa bung: không chờ, báo còn dở'); while (!B.kidsWork(3) && n < 5000) n++;
    const o1 = { until: Date.now() - 1 }; at(d2, 1000, 2000, o1); ok(n > 0 && !o1.wait, `bung dần theo lát (${n + 1} lát), xong thì dùng ngay`);
    const K = B.expand(ins, d2); let bad = 0, hits = 0, sb = 0;
    for (let i = 0; i < 300; i++) {
      const w = G.add(P(50, 20), G.rot(P(rnd() * 4500, rnd() * 4500), P(0, 0), 0.4)), t = 5 + rnd() * 40, bx = { minx: w.x - t, miny: w.y - t, maxx: w.x + t, maxy: w.y + t };
      const x = B.kidsNear(ins, d2, bx), y = K.filter((k) => { const b = B.childBox(k, d2); return b.minx <= bx.maxx && b.maxx >= bx.minx && b.miny <= bx.maxy && b.maxy >= bx.miny; }); if (x.length !== y.length || x.some((k, j) => k !== y[j])) bad++; hits += x.length;
      for (const k of y) if (k.type === 'spline') { const h = E.hitDist(k, w, d2), g = CAD.Curves.nearSegs(k, w, t, true); if ((h <= t * 0.99) !== (g.d <= t * 0.99) && Math.abs(h - t * 0.99) > 0.05) sb++; }
    }
    ok(bad === 0 && hits > 500, `đối tượng con quanh con trỏ: 300 ô, ${hits} đối tượng, trùng với duyệt hết`); ok(sb === 0, 'spline gần con trỏ: trùng với khoảng cách tính đủ');
    ins.p = P(5000, 0); const m = B.kidsNear(ins, d2, { minx: -1e9, miny: -1e9, maxx: 1e9, maxy: 1e9 }); ok(m.length === ents.length && m[0].p1.x > 4000, 'dời khối: cây dựng lại theo vị trí mới');
    const t0 = Date.now(); for (let i = 0; i < 400; i++) at(d2, 5000 + rnd() * 3000, rnd() * 3000, { far: true }); const ms = (Date.now() - t0) / 400; ok(ms < 5, `bắt điểm trong khối 9.040 nét: ${ms.toFixed(2)} ms/lần`);
    CAD.curDoc = C0;
  }
  // 1.6.95: khối lồng nhau trên GPU ghép từ đỉnh đã dựng của khối con, trùng với bung hết từng nét
  {
    console.log('— 1.6.95: khối lồng nhau ghép từ bản dựng chung');
    let sd = +(process.env.CQ_SEED || 95); const rnd = () => (sd = (Math.imul(sd, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff, ri = (n) => Math.floor(rnd() * n), pick = (L) => L[ri(L.length)], on = (p) => rnd() < p, P = (x, y) => ({ x, y }), R = (a) => (rnd() - 0.5) * a, C0 = CAD.curDoc, O0 = ctx.OffscreenCanvas;
    ctx.OffscreenCanvas = class { getContext() { return { font: '', measureText: (s) => ({ width: 9 * [...s].length }) }; } };
    const attr = () => ({ layer: pick(['0', '0', 'A', 'B']), color: pick(['BYLAYER', 'BYBLOCK', '#ff0000', '#00ff00', '#3333ff']), lt: pick(['BYLAYER', 'BYBLOCK', 'DASHED']), lw: pick([-1, -2, 0.5]) }), seen = {}; let STR = false; // STR: chỉ nét thẳng (so được cả đầu nét bị che)
    const sq = (x, y, w, h) => [P(x, y), P(x + w, y), P(x + w, y + h), P(x, y + h)];
    const prim = () => {
      const k = STR ? pick(['line', 'line', 'pline', 'wide', 'solid', 'fill', 'fill', 'ansi']) : pick(['line', 'line', 'circle', 'arc', 'pline', 'wide', 'solid', 'fill', 'fill', 'ansi', 'ellipse', 'spline', 'text']), x = R(40), y = R(40), a = attr(); seen[k] = (seen[k] || 0) + 1;
      if (k === 'line') return { type: 'line', p1: P(x, y), p2: P(R(40), R(40)), ...a }; if (k === 'circle') return { type: 'circle', c: P(x, y), r: 1 + rnd() * 9, ...a }; if (k === 'arc') return { type: 'arc', c: P(x, y), r: 1 + rnd() * 9, a1: rnd() * 6, a2: rnd() * 6, ...a };
      if (k === 'pline' || k === 'wide') return { type: 'pline', closed: on(0.5), pts: Array.from({ length: 4 }, () => ({ x: R(40), y: R(40), b: !STR && on(0.3) ? R(1.5) : 0, ...(k === 'wide' ? { sw: 1, ew: 2 } : null) })), ...a, ...(k === 'wide' ? { lt: 'CONTINUOUS' } : null) };
      if (k === 'solid') return { type: 'solid', pts: sq(x, y, 3 + rnd() * 9, 3 + rnd() * 9), ...a }; if (k === 'fill' || k === 'ansi') return { type: 'hatch', loops: [sq(x, y, 4 + rnd() * 12, 4 + rnd() * 12)], pat: k === 'fill' ? 'SOLID' : 'ANSI31', scale: 0.5, ang: 0, ...a };
      if (k === 'ellipse') return { type: 'ellipse', c: P(x, y), maj: P(3 + rnd() * 5, R(4)), ratio: 0.5, t1: 0, t2: 5, ...a }; if (k === 'spline') return { type: 'spline', deg: 3, knots: [0, 0, 0, 0, 1, 2, 2, 2, 2], ctrl: Array.from({ length: 5 }, () => P(R(40), R(40))), ...a };
      return { type: 'text', p: P(x, y), h: 2, rot: R(6), text: pick(['ab', 'x', 'M12']), ha: ri(3), va: ri(4), ...a };
    };
    const ins = (name, o) => { const s = pick([1, 1, 0.5, 2]), u = on(0.08); if (u) seen.uneven = (seen.uneven || 0) + 1; const e = { type: 'insert', name, p: P(R(60), R(60)), sx: s * (on(0.2) ? -1 : 1), sy: s * (on(0.2) ? -1 : 1) * (u ? 1.5 : 1), rot: on(0.5) ? 0 : R(6), ...attr(), ...o }; if (e.sx * e.sy < 0) seen.mirror = (seen.mirror || 0) + 1; return e; };
    const build = (d, L) => { const g = CAD.Geo.layer({ cap: { fill: 1, img: 1, cross: 1, dashW: 1, txt: 1 }, nEnt: 9 }); CAD.curDoc = d; return CAD.Geo.bake(g, d, L, { scale: 8, ox: 0, oy: 0, gap: 1 }); };
    // từng đối tượng + kiểu nét: số đỉnh, tổng toạ độ; cùng với chồng hình: màu vùng tô trên cùng tại các điểm thử, số đầu nét bị vùng tô đứng sau che
    const read = (r, pts) => {
      const M = new Map(), T = [], N = []; let p = 0; r.RN.forEach((n, e) => { for (let i = 0; i < n; i++, p += 5) {
        const s = r.styles[r.RD[p]], key = e + '|' + s.key; let q = M.get(key); if (!q) M.set(key, q = { n: 0, v: [0, 0, 0, 0, 0] }); const a = s.at + r.RD[p + 1] * s.stride, b = a + r.RD[p + 2] * s.stride, F = r.F; q.n += r.RD[p + 2];
        if (s.kind === 'f') for (let k = a; k < b; k += 12) { const w = Math.abs((F[k + 4] - F[k]) * (F[k + 9] - F[k + 1]) - (F[k + 8] - F[k]) * (F[k + 5] - F[k + 1])) / 2; q.v[0] += w; q.v[1] += w * (F[k] + F[k + 4] + F[k + 8]) / 3; q.v[2] += w * (F[k + 1] + F[k + 5] + F[k + 9]) / 3; q.v[3] += w * 100; } // vùng tô: diện tích, trọng tâm (khối xoay thì chia tam giác khác)
        else if (s.kind !== 't') for (let k = a; k < b; k += 8) { const w = Math.hypot(F[k + 4] - F[k], F[k + 5] - F[k + 1]); q.v[0] += w; q.v[1] += w * (F[k] + F[k + 4]) / 2; q.v[2] += w * (F[k + 1] + F[k + 5]) / 2; q.v[3] += w * 100; } // nét: độ dài, trọng tâm; chữ: số ký tự
        if (s.kind === 'f' && !s.pat) { for (let k = a; k < b; k += 12) if (Math.abs((F[k + 4] - F[k]) * (F[k + 9] - F[k + 1]) - (F[k + 8] - F[k]) * (F[k + 5] - F[k + 1])) > 1e-4) T.push([F[k], F[k + 1], F[k + 4], F[k + 5], F[k + 8], F[k + 9], F[k + 3], s.color]); } else if (!s.kind) for (let k = a; STR && k < b; k += 4) if (Math.round(F[k] * 10) % 4 === 0) N.push([F[k], F[k + 1], F[k + 3]]);
      } });
      const inT = (t, x, y) => { const c = (i, j) => (t[j] - t[i]) * (y - t[i + 1]) - (t[j + 1] - t[i + 1]) * (x - t[i]), A = c(0, 2), B = c(2, 4), D = c(4, 0), e = 1e-3; return (A > -e && B > -e && D > -e) || (A < e && B < e && D < e); };
      const top = pts.map(([x, y]) => { let z = -1, c = ''; for (const t of T) if (t[6] >= z && inT(t, x, y)) { if (t[6] === z && c !== t[7]) c = 'LẪN'; else c = t[7]; z = t[6]; } return c; });
      let hid = 0; const cov = (x, y, z) => T.some((t) => t[6] > z && inT(t, x, y)); for (const [x, y, z] of N) if (cov(x, y, z) && [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([u, v]) => cov(x + u / 20, y + v / 20, z))) hid++; // xa mép vùng tô: không phụ thuộc cách chia tam giác
      return { M, top, hid };
    };
    let bad = 0, why = '', nk = 0, tops = 0, hid = 0, over = 0, exp = 0, expF = 0; const X0 = CAD.E.transform;
    for (let t = 0; t < +(process.env.CQ_N || 80); t++) {
      STR = t % 2 === 0; const un0 = seen.uneven || 0; const d = new CAD.Doc(); CAD.curDoc = d; for (const n of ['A', 'B']) d.ensureLayer(n); const fz = on(0.2), frz = (q) => { if (fz) q.layer('B').frozen = true; }; frz(d); const names = ['K0', 'K1', 'K2', 'K3'];
      names.forEach((n, i) => { const ents = Array.from({ length: 3 + ri(4) }, prim); for (let k = 0; i && k < 3; k++) ents.splice(ri(ents.length + 1), 0, ins(names[ri(i)])); d.blocks[n] = { name: n, base: P(R(9), R(9)), ents }; });
      const L = names.map((n) => d.add(ins(n))); for (let i = 0; i < 3; i++) L.push(d.add(ins('K3'))); for (const e of L) if (Math.abs(e.sx) !== Math.abs(e.sy)) e.sy = e.sx; // chèn thẳng: mọi khối đều dùng bản chung
      const d2 = new CAD.Doc(); for (const n of ['A', 'B']) d2.ensureLayer(n); frz(d2);
      for (const n of names) d2.blocks[n] = { name: n, base: P(0, 0), ents: CAD.Blocks.expand({ type: 'insert', name: n, p: P(0, 0), sx: 1, sy: 1, rot: 0, layer: '0', color: 'BYBLOCK', tr: 'BYBLOCK', lt: 'BYBLOCK', lw: -2 }, d).map((x) => Object.assign({}, x)) }; // bung sẵn: không còn khối con
      const pts = Array.from({ length: 60 }, () => [R(150), R(150)]); const ra = build(d, L), a = read(ra, pts), rb = build(d2, L), b = read(rb, pts); let w = '';
      for (const [k, q] of b.M) { const r = a.M.get(k); nk++; if (seen.uneven > un0 && /^\d+\|hl/.test(k)) continue; /* mẫu gạch trong khối phóng lệch rồi lật: khối con giữ đúng ảnh gương, bung thì mẫu chọn gốc khác */ if (!r) { w = 'thiếu ' + k; break; } if ((STR ? !/^\d+\|(f|hl)/.test(k) : /^\d+\|t\|/.test(k)) && r.n !== q.n) { w = `số đỉnh ${r.n}≠${q.n} ${k}`; break; } if (q.v.some((v, i) => Math.abs(v - r.v[i]) > (STR ? 1e-4 : 2e-3) * (Math.abs(q.v[1]) + Math.abs(q.v[2]) + q.v[3] + 1e-9))) { w = 'lệch ' + k; break; } }
      if (!w && a.M.size !== b.M.size) w = 'thừa'; if (!w && ra.rest.length !== rb.rest.length) w = 'bỏ sót'; a.top.forEach((c, i) => { if (b.top[i]) tops++; if (!w && c !== b.top[i]) w = `chồng ${c}≠${b.top[i]}`; }); hid += b.hid; if (!w && Math.abs(a.hid - b.hid) > 1) w = `nét bị che ${a.hid}≠${b.hid}`;
      if (w) { bad++; why = why || t + ': ' + w.replace(/[\x00-\x1f]/g, '~'); }
    }
    ok(!bad && nk > 1500 && tops > 300 && hid > 100 && ['mirror', 'uneven', 'text', 'wide', 'solid', 'ansi', 'spline'].every((k) => seen[k] > 20), `80 bản vẽ khối lồng nhau ngẫu nhiên (${nk} nhóm nét, ${tops} điểm thử có vùng tô, ${hid} đầu nét bị che): trùng với khối đã bung sẵn` + (bad ? `, lệch ${bad} — ${why}` : ''));
    { // khối con có đối tượng GPU không vẽ được chung (kích thước): khối cha đi đường bung, vẫn đủ hình; khối tự chứa chính nó không treo
      const d = new CAD.Doc(); CAD.curDoc = d; const a = { layer: '0', color: 'BYLAYER', lt: 'BYLAYER', lw: -1 }, I = (name, x) => ({ type: 'insert', name, p: P(x, 0), sx: 1, sy: 1, rot: 0, ...a }), ln = { type: 'line', p1: P(0, 0), p2: P(9, 0), ...a };
      d.blocks.D = { name: 'D', base: P(0, 0), ents: [ln, { type: 'dim', dt: 'linear', p1: P(0, 0), p2: P(9, 0), p3: P(0, 5), rot: 0, ...a }] }; d.blocks.E = { name: 'E', base: P(0, 0), ents: [ln, I('D', 20)] }; d.blocks.S = { name: 'S', base: P(0, 0), ents: [ln, I('S', 5)] };
      const L = [d.add(I('E', 0)), d.add(I('S', 100)), d.add(I('S', 200))], r = build(d, L); let n = 0; for (const s of r.styles) if (!s.kind) n += s.n; ok(!r.rest.length && r.RN.every((x) => x > 0) && n > 20, `khối con có kích thước, khối tự chứa chính nó: vẫn dựng đủ (${n} đỉnh nét)`);
    }
    { // nhiều tầng: số lần biến đổi đối tượng không nhân theo số lần chèn
      const d = new CAD.Doc(); CAD.curDoc = d; const a = { layer: '0', color: 'BYLAYER', lt: 'BYLAYER', lw: -1 }; d.blocks.N0 = { name: 'N0', base: P(0, 0), ents: Array.from({ length: 20 }, (_, i) => ({ type: 'line', p1: P(i, 0), p2: P(i, 1), ...a })) };
      for (let k = 1; k < 4; k++) d.blocks['N' + k] = { name: 'N' + k, base: P(0, 0), ents: Array.from({ length: 10 }, (_, i) => ({ type: 'insert', name: 'N' + (k - 1), p: P(i * 30 * k, k), sx: 1, sy: 1, rot: 0.1, ...a })) };
      const e = d.add({ type: 'insert', name: 'N3', p: P(0, 0), sx: 1, sy: 1, rot: 0, ...a }); let n = 0; CAD.E.transform = (x, m) => { n++; return X0(x, m); }; let r; try { r = build(d, [e]); } finally { CAD.E.transform = X0; } let v = 0; for (const s of r.styles) v += s.n; ok(v === 40000 && n < 200, `khối 4 tầng, 20.000 nét: chỉ ${n} lần biến đổi đối tượng`);
    }
    ctx.OffscreenCanvas = O0; CAD.curDoc = C0;
  }
  // 1.6.96: đọc chữ DWG 4 ký tự một lần, đổi chuỗi hex bằng bảng tra, thứ tự vẽ theo handle dạng số
  {
    console.log('— 1.6.96: đọc chữ DWG, chuỗi hex, thứ tự vẽ');
    let sd = +(process.env.CQ_SEED || 96); const rnd = () => (sd = (Math.imul(sd, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff, ri = (n) => Math.floor(rnd() * n), pick = (L) => L[ri(L.length)], C0 = CAD.curDoc;
    const CH = [...'abcXYZ019 .,-+=Ø±°ưởĐạtấẩỹ中文尺寸ひろ한글€'], word = (n) => 'x' + Array.from({ length: n }, () => pick(CH)).join('') + 'z';
    let bad = 0, n = 0, why = '';
    for (const ver of ['AC1015', 'AC1018', 'AC1024', 'AC1027', 'AC1032']) {
      const d = new CAD.Doc(); CAD.curDoc = d; for (let k = 0; k < 90; k++) d.add({ type: 'text', p: { x: k * 10, y: ri(100) }, h: 1 + ri(4), rot: 0, text: ver === 'AC1015' ? 'x' + 'aB3 '.repeat(ri(9)) + 'z' : word(k < 40 ? k : ri(300)), layer: '0' });
      const u = CAD.DWG.write(d, { version: ver }), q = new CAD.Doc(); CAD.curDoc = q; CAD.DXF.load(q, u);
      d.model.forEach((e, i) => { n++; const g = q.model[i]; if (!g || g.text !== e.text) { bad++; why = why || JSON.stringify([ver, e.text, g && g.text]); } });
    }
    ok(!bad && n === 450, 'chữ DWG đọc lại đúng từng ký tự ở mọi độ dài ' + why);
    const HB = CAD.ACIS.hexBytes, old = (s) => { const u = new Uint8Array(s.length >> 1); for (let k = 0; k < u.length; k++) u[k] = parseInt(s.substr(k * 2, 2), 16); return u; }; bad = 0;
    for (let t = 0; t < 400; t++) { const s = Array.from({ length: ri(60) }, () => pick([...'0123456789abcdefABCDEF', ...(t % 4 ? '' : ' gZ-+é.')])).join(''); if (String([...HB(s)]) !== String([...old(s)])) { bad++; why = why || JSON.stringify(s); } }
    ok(!bad, 'chuỗi hex → byte trùng parseInt, kể cả ký tự lạ ' + why);
    bad = 0; let mv = 0;
    for (let t = 0; t < 20; t++) { // trong tệp, handle tăng dần; bảng SORTENTS đảo thứ tự, chữ thường, có khoảng trắng
      const N = 12, hs = Array.from({ length: N }, (_, i) => (0x9A0 + i * 7).toString(16)), to = hs.slice(); for (let i = N; i-- > 1;) { const j = ri(i + 1); [to[i], to[j]] = [to[j], to[i]]; }
      const f = (s) => pick([s, s.toUpperCase(), '  ' + s]), L = ['0', 'SECTION', '2', 'HEADER', '9', '$ACADVER', '1', 'AC1015', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES']; hs.forEach((h, i) => L.push('0', 'LINE', '5', f(h), '8', '0', '10', String(i), '20', '0', '11', String(i), '21', '5'));
      L.push('0', 'ENDSEC', '0', 'SECTION', '2', 'OBJECTS', '0', 'SORTENTSTABLE', '5', 'FFF0', '100', 'AcDbSortentsTable', '330', '1F'); hs.forEach((h, i) => L.push('331', f(h), '5', f(to[i]))); L.push('0', 'ENDSEC', '0', 'EOF');
      const d = new CAD.Doc(); CAD.curDoc = d; CAD.DXF.load(d, L.join('\n')); const w = hs.map((_, i) => i).sort((a, b) => parseInt(to[a], 16) - parseInt(to[b], 16)), g = d.model.map((e) => (e.p1 || e.a || e.pts[0]).x); if (String(w) !== String(g)) { bad++; why = why || w + ' | ' + g; } if (String(w) !== String([...w].sort((a, b) => a - b))) mv++;
    }
    ok(!bad && mv > 15, 'thứ tự vẽ theo bảng SORTENTS ' + why);
    CAD.curDoc = C0;
  }
  // 1.6.97: khối có vài đối tượng không dùng chung được (kích thước, gradient, vùng che, XCLIP…) vẫn dùng bản dựng chung cho phần còn lại
  {
    console.log('— 1.6.97: khối dùng chung có đối tượng lẻ');
    let sd = +(process.env.CQ_SEED || 97); const rnd = () => (sd = (Math.imul(sd, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff, ri = (n) => Math.floor(rnd() * n), pick = (L) => L[ri(L.length)], on = (p) => rnd() < p, P = (x, y) => ({ x, y }), R = (a) => (rnd() - 0.5) * a, C0 = CAD.curDoc, O0 = ctx.OffscreenCanvas;
    ctx.OffscreenCanvas = class { getContext() { return { font: '', measureText: (s) => ({ width: 9 * [...s].length }) }; } };
    const attr = () => ({ layer: pick(['0', '0', 'A', 'B']), color: pick(['BYLAYER', 'BYBLOCK', '#ff0000', '#00ff00', '#3333ff']), lt: pick(['BYLAYER', 'BYBLOCK', 'DASHED']), lw: pick([-1, -2, 0.5]) }), seen = {}; let STR = false; // STR: chỉ nét thẳng (so được cả đầu nét bị che)
    const sq = (x, y, w, h) => [P(x, y), P(x + w, y), P(x + w, y + h), P(x, y + h)];
    const prim0 = () => {
      const k = STR ? pick(['line', 'line', 'pline', 'solid', 'fill', 'fill', 'ansi']) : pick(['line', 'line', 'circle', 'arc', 'pline', 'solid', 'fill', 'fill', 'ansi', 'ellipse', 'spline', 'text']), x = R(40), y = R(40), a = attr(); seen[k] = (seen[k] || 0) + 1;
      if (k === 'line') return { type: 'line', p1: P(x, y), p2: P(R(40), R(40)), ...a }; if (k === 'circle') return { type: 'circle', c: P(x, y), r: 1 + rnd() * 9, ...a }; if (k === 'arc') return { type: 'arc', c: P(x, y), r: 1 + rnd() * 9, a1: rnd() * 6, a2: rnd() * 6, ...a };
      if (k === 'pline' || k === 'wide') return { type: 'pline', closed: on(0.5), pts: Array.from({ length: 4 }, () => ({ x: R(40), y: R(40), b: !STR && on(0.3) ? R(1.5) : 0, ...(k === 'wide' ? { sw: 1, ew: 2 } : null) })), ...a, ...(k === 'wide' ? { lt: 'CONTINUOUS' } : null) };
      if (k === 'solid') return { type: 'solid', pts: sq(x, y, 3 + rnd() * 9, 3 + rnd() * 9), ...a }; if (k === 'fill' || k === 'ansi') return { type: 'hatch', loops: [sq(x, y, 4 + rnd() * 12, 4 + rnd() * 12)], pat: k === 'fill' ? 'SOLID' : 'ANSI31', scale: 0.5, ang: 0, ...a };
      if (k === 'ellipse') return { type: 'ellipse', c: P(x, y), maj: P(3 + rnd() * 5, R(4)), ratio: 0.5, t1: 0, t2: 5, ...a }; if (k === 'spline') return { type: 'spline', deg: 3, knots: [0, 0, 0, 0, 1, 2, 2, 2, 2], ctrl: Array.from({ length: 5 }, () => P(R(40), R(40))), ...a };
      return { type: 'text', p: P(x, y), h: 2, rot: R(6), text: pick(['ab', 'x', 'M12']), ha: ri(3), va: ri(4), ...a };
    };
    const ins = (name, o) => { const s = pick([1, 1, 0.5, 2]), u = on(0.08); if (u) seen.uneven = (seen.uneven || 0) + 1; const e = { type: 'insert', name, p: P(R(60), R(60)), sx: s * (on(0.2) ? -1 : 1), sy: s * (on(0.2) ? -1 : 1) * (u ? 1.5 : 1), rot: on(0.5) ? 0 : R(6), ...attr(), ...o }; if (e.sx * e.sy < 0) seen.mirror = (seen.mirror || 0) + 1; return e; };
    const build = (d, L) => { const g = CAD.Geo.layer({ cap: { fill: 1, img: 1, cross: 1, dashW: 1, txt: 1 }, nEnt: 9 }); CAD.curDoc = d; return CAD.Geo.bake(g, d, L, { scale: 8, ox: 0, oy: 0, gap: 1 }); };
    // từng đối tượng + kiểu nét: số đỉnh, tổng toạ độ; cùng với chồng hình: màu vùng tô trên cùng tại các điểm thử, số đầu nét bị vùng tô đứng sau che
    const read = (r, pts) => {
      const M = new Map(), T = [], N = []; let p = 0; r.RN.forEach((n, e) => { for (let i = 0; i < n; i++, p += 5) {
        const s = r.styles[r.RD[p]], key = e + '|' + s.key; let q = M.get(key); if (!q) M.set(key, q = { n: 0, v: [0, 0, 0, 0, 0] }); const a = s.at + r.RD[p + 1] * s.stride, b = a + r.RD[p + 2] * s.stride, F = r.F; q.n += r.RD[p + 2];
        if (s.kind === 'f' || s.kind === 'tex' || s.kind === 'a') for (let k = a; k < b; k += 12) { const w = Math.abs((F[k + 4] - F[k]) * (F[k + 9] - F[k + 1]) - (F[k + 8] - F[k]) * (F[k + 5] - F[k + 1])) / 2; q.v[0] += w; q.v[1] += w * (F[k] + F[k + 4] + F[k + 8]) / 3; q.v[2] += w * (F[k + 1] + F[k + 5] + F[k + 9]) / 3; q.v[3] += w * 100; } // vùng tô: diện tích, trọng tâm (khối xoay thì chia tam giác khác)
        else if (s.kind === 'w') for (let k = a; k + 15 <= b; k += 15) { const w = Math.abs((F[k + 5] - F[k]) * (F[k + 11] - F[k + 1]) - (F[k + 10] - F[k]) * (F[k + 6] - F[k + 1])) / 2; q.v[0] += w; q.v[1] += w * (F[k] + F[k + 5] + F[k + 10]) / 3; q.v[2] += w * (F[k + 1] + F[k + 6] + F[k + 11]) / 3; q.v[3] += w * 100; }
        else if (s.kind !== 't') for (let k = a; k < b; k += 8) { const w = Math.hypot(F[k + 4] - F[k], F[k + 5] - F[k + 1]); q.v[0] += w; q.v[1] += w * (F[k] + F[k + 4]) / 2; q.v[2] += w * (F[k + 1] + F[k + 5]) / 2; q.v[3] += w * 100; } // nét: độ dài, trọng tâm; chữ: số ký tự
        if (s.kind === 'f' && !s.pat) { for (let k = a; k < b; k += 12) if (Math.abs((F[k + 4] - F[k]) * (F[k + 9] - F[k + 1]) - (F[k + 8] - F[k]) * (F[k + 5] - F[k + 1])) > 1e-4) T.push([F[k], F[k + 1], F[k + 4], F[k + 5], F[k + 8], F[k + 9], F[k + 3], s.color]); } else if (!s.kind) for (let k = a; STR && k < b; k += 4) N.push([F[k], F[k + 1], F[k + 3]]);
      } });
      const inT = (t, x, y) => { const c = (i, j) => (t[j] - t[i]) * (y - t[i + 1]) - (t[j + 1] - t[i + 1]) * (x - t[i]), A = c(0, 2), B = c(2, 4), D = c(4, 0), e = 1e-3; return (A > -e && B > -e && D > -e) || (A < e && B < e && D < e); };
      const top = pts.map(([x, y]) => { let z = -1, c = ''; for (const t of T) if (t[6] >= z && inT(t, x, y)) { if (t[6] === z && c !== t[7]) c = 'LẪN'; else c = t[7]; z = t[6]; } return c; });
      let hid = 0; const cov = (x, y, z) => T.some((t) => t[6] > z && inT(t, x, y)); for (const [x, y, z] of N) if (cov(x, y, z) && [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([u, v]) => cov(x + u / 20, y + v / 20, z))) hid++; // xa mép vùng tô: không phụ thuộc cách chia tam giác
      return { M, top, hid };
    };
    const sp = () => { // đối tượng lẻ
      const k = pick(['dim', 'dimr', 'grad', 'wipe', 'dash', 'point', 'fcf']), x = R(40), y = R(40), a = attr(); seen[k] = (seen[k] || 0) + 1;
      if (k === 'dim') return { type: 'dim', dt: 'linear', p1: P(x, y), p2: P(x + 9, y), p3: P(x, y + 5), rot: 0, ...a }; if (k === 'dimr') return { type: 'dim', dt: 'aligned', p1: P(x, y), p2: P(x + 6, y + 5), p3: P(x, y + 9), ...a };
      if (k === 'grad') return { type: 'hatch', loops: [sq(x, y, 8, 5)], pat: 'SOLID', scale: 1, ang: 0, grad: { name: 'LINEAR', c1: '#ff0000', c2: '#0000ff', ang: 0 }, ...a }; if (k === 'wipe') return { type: 'hatch', wipe: true, loops: [sq(x, y, 4 + rnd() * 12, 4 + rnd() * 12)], pat: 'SOLID', scale: 1, ang: 0, ...a };
      if (k === 'dash') return { type: 'pline', closed: false, pts: [P(x, y), P(R(40), R(40))].map((p) => ({ ...p, b: 0, sw: 1, ew: 1 })), ...a, layer: 'A', lt: 'DASHED' }; if (k === 'point') return { type: 'point', p: P(x, y), ...a };
      return { type: 'fcf', p: P(x, y), h: 2, rot: 0, rows: [{ sym: 'position', tol: '0.1', datums: ['A'] }], ...a };
    };
    const cut = (n) => { seen.cut = (seen.cut || 0) + 1; const e = ins(n, { clip: { pts: on(0.5) ? sq(-15, -12, 25 + rnd() * 9, 22) : [P(-20, -15), P(22, -9), P(3, 24)], inv: on(0.3) } }); e.sy = Math.sign(e.sy) * Math.abs(e.sx); return e; }, prim = () => (on(0.25) ? sp() : prim0());
    let bad = 0, why = '', nk = 0, tops = 0, hid = 0, lone = 0; const XL = CAD.Blocks.expandL;
    try {
      CAD.Blocks.expandL = (...q) => { lone++; return XL(...q); };
      for (let t = 0; t < +(process.env.CQ_N || 40); t++) {
        STR = t % 2 === 0; const d = new CAD.Doc(); CAD.curDoc = d; for (const n of ['A', 'B']) d.ensureLayer(n); if (on(0.2)) d.layer('B').frozen = true; d.xclipFrame = pick([0, 1, 2]); const names = ['K0', 'K1', 'K2', 'K3'];
        const un0 = seen.uneven || 0; names.forEach((n, i) => { const ents = Array.from({ length: 3 + ri(4) }, prim); for (let k = 0; i && k < 3; k++) ents.splice(ri(ents.length + 1), 0, on(0.3) ? cut(names[ri(i)]) : ins(names[ri(i)])); d.blocks[n] = { name: n, base: P(R(9), R(9)), ents }; });
        const L = names.map((n) => d.add(ins(n))); for (let i = 0; i < 3; i++) L.push(d.add(ins('K3'))); for (const e of L) if (Math.abs(e.sx) !== Math.abs(e.sy)) e.sy = e.sx;
        const pts = Array.from({ length: 60 }, () => [R(150), R(150)]), ra = build(d, L), a = read(ra, pts); CAD.GL.INST = false; let rb; try { rb = build(d, L); } finally { CAD.GL.INST = true; } const b = read(rb, pts); let w = '';
        for (const [k, q] of b.M) { const r = a.M.get(k); nk++; if (seen.uneven > un0 && /^\d+\|hl/.test(k)) continue; if (!r) { w = 'thiếu ' + k; break; } if (q.v.some((v, i) => Math.abs(v - r.v[i]) > (STR ? 1e-4 : 4e-3) * (Math.abs(q.v[1]) + Math.abs(q.v[2]) + q.v[3] + 1e-9))) { w = 'lệch ' + k + ' ' + q.v.map((v) => v.toFixed(2)) + ' / ' + r.v.map((v) => v.toFixed(2)); break; } }
        if (!w && a.M.size !== b.M.size) w = 'thừa'; if (!w && ra.rest.length !== rb.rest.length) w = 'bỏ sót'; a.top.forEach((c, i) => { if (b.top[i]) tops++; if (!w && c !== b.top[i]) w = `chồng ${c}≠${b.top[i]}`; }); hid += b.hid; if (!w && Math.abs(a.hid - b.hid) > 1) w = `nét bị che ${a.hid}≠${b.hid}`;
        if (w) { bad++; if (process.env.CQ_WHY) console.log(t, w.replace(/[\x00-\x1f]/g, '~')); why = why || t + ': ' + w.replace(/[\x00-\x1f]/g, '~'); }
      }
    } finally { CAD.Blocks.expandL = XL; }
    ok(!bad && nk > 1500 && tops > 300 && hid > 100 && lone > 500 && ['dim', 'dimr', 'grad', 'wipe', 'dash', 'point', 'fcf', 'cut', 'mirror'].every((k) => seen[k] > 8), `40 bản vẽ ngẫu nhiên có đối tượng lẻ (${nk} nhóm nét, ${tops} điểm thử có vùng tô, ${hid} đầu nét bị che, ${lone} lần bung riêng): trùng với bung hết` + (bad ? `, lệch ${bad} — ${why}` : ''));
    { // 1 kích thước + 1 khối con XCLIP trong khối 3000 nét: dựng lại sau khi dời chỉ biến đổi vài đối tượng
      const d = new CAD.Doc(); CAD.curDoc = d; const a = { layer: '0', color: 'BYLAYER', lt: 'BYLAYER', lw: -1 }, I = (name, o) => ({ type: 'insert', name, p: P(0, 0), sx: 1, sy: 1, rot: 0, ...a, ...o }); d.blocks.C = { name: 'C', base: P(0, 0), ents: [{ type: 'line', p1: P(-50, 0), p2: P(50, 0), ...a }] };
      d.blocks.M = { name: 'M', base: P(0, 0), ents: [...Array.from({ length: 3000 }, (_, i) => ({ type: 'line', p1: P(i, 0), p2: P(i, 9), ...a })), { type: 'dim', dt: 'linear', p1: P(0, 0), p2: P(9, 0), p3: P(0, 5), rot: 0, ...a }, I('C', { clip: { pts: sq(-10, -10, 20, 20) } })] };
      const e = d.add(I('M')), g = CAD.Geo.layer({ cap: { fill: 1, img: 1, cross: 1, dashW: 1, txt: 1 }, nEnt: 9 }), bk = () => CAD.Geo.bake(g, d, [e], { scale: 8, ox: 0, oy: 0, gap: 1 }), X0 = CAD.E.transform; const r0 = bk(); e.p = P(7, 3); let n = 0, r; CAD.E.transform = (x, m) => { n++; return X0(x, m); }; try { r = bk(); } finally { CAD.E.transform = X0; }
      const A = read(r0, []), B = read(r, []); let same = A.M.size === B.M.size; for (const [k, q] of A.M) { const z = B.M.get(k); if (!z || z.n !== q.n || (/null|CONT/.test(k) && Math.abs(z.v[0] - q.v[0]) > 1e-3 * (1 + q.v[0]))) same = false; } ok(same && n > 0 && n < 20 && !r.rest.length, `dời khối 3000 nét có kích thước và XCLIP: ${n} lần biến đổi đối tượng`);
    }
    ctx.OffscreenCanvas = O0; CAD.curDoc = C0;
  }
  // 1.6.98: SPLINE đi qua điểm do Rust dựng khi đọc tệp (rust/glkern/src/fitc.rs dùng chung), giống hệt bản JS; tham số khối động không biến đổi hình; tệp vừa đọc ở luồng nền
  {
    console.log('— 1.6.98: spline đi qua điểm khi đọc tệp bằng Rust');
    let sd = +(process.env.CQ_SEED || 98); const rnd = () => (sd = (Math.imul(sd, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff, ri = (n) => Math.floor(rnd() * n), pick = (L) => L[ri(L.length)], on = (p) => rnd() < p, num = () => (rnd() * 200 - 100).toFixed(4), CV = CAD.Curves, C = { rust: 0, js: 0, kp: 0, tan: 0, closed: 0, per: 0, own: 0, raw: 0, zv: 0, low: 0 };
    const make = (n) => {
      const o = ['0', 'SECTION', '2', 'ENTITIES'], w = (...a) => { for (const x of a) o.push(String(x)); };
      for (let k = 0; k < n; k++) {
        const deg = on(0.9) ? 3 : pick([0, 1, 2, 5]), m = pick([1, 2, 2, 3, 4, 5, 8, 20]), F = Array.from({ length: m }, () => [num(), num()]), kp = pick([0, 0, 64, 128, 192]), T = [on(0.3), on(0.3)], tv = () => pick([[num(), num()], ['1', '0'], ['0', '0'], ['1e-10', '0']]); let fl = kp | (on(0.3) ? 1 : 0) | (on(0.1) ? 4 : 0) | (on(0.1) ? 2 : 0);
        if (on(0.3) && m > 1) F.push(F[0].slice()); if (on(0.15) && m > 1) F.splice(1, 0, F[0].slice()); if (on(0.02)) F[0][0] = 'abc';
        const t0 = T[0] ? tv() : null, t1 = T[1] ? tv() : null, z = on(0.15) ? pick([1, 2]) : 0;
        w(0, 'SPLINE', 5, (k + 256).toString(16).toUpperCase(), 8, pick(['0', 'Lớp']), 70, fl, 71, deg); if (t0) w(12, t0[0], 22, t0[1], 32, 0); if (t1) w(13, t1[0], 23, t1[1], 33, 0);
        if (on(0.5)) { // tệp có sẵn đỉnh: đúng đường dựng từ điểm, hơi lệch, hoặc đường khác
          const N = (q) => ({ x: +q[0] || 0, y: +q[1] || 0 }), cl = (fl & 1) && F.length > 3 && F[0].join() === F[F.length - 1].join(), v = (t) => { const q = t && N(t); return q && Math.hypot(q.x, q.y) > 1e-9 ? q : null; }; const s = CV.fitAcad((cl ? F.slice(0, -1) : F).map(N), { kp: fl & 128 ? 2 : fl & 64 ? 1 : 0, closed: cl, ...(cl && on(0.5) ? {} : { t0: v(t0), t1: v(t1) }) });
          if (s) { const e = pick([0, 0, 1e-9, 1e-5, 3]); for (const x of on(0.05) ? s.knots.slice(1) : s.knots) w(40, x); if (fl & 4) for (const q of s.ctrl) w(41, 1 + (q.x > 0 ? 1 : 0)); s.ctrl.forEach((q, i) => { w(10, q.x + e * (i % 2), 20, q.y); if (z) w(30, z === 1 ? 7 : i); }); }
        }
        for (const q of F) { w(11, q[0], 21, q[1]); if (z) w(31, z === 1 ? 7 : ri(9)); }
      }
      w(0, 'ENDSEC', 0, 'EOF'); return o.join('\n') + '\n';
    };
    const dump = (d) => JSON.stringify([d.model, d.blocks], (k, v) => (typeof v === 'number' && !isFinite(v) ? String(v) : v)), both = (u) => [false, true].map((r) => { CAD.DXF.ENT_RS = r; try { const q = new CAD.Doc(), st = CAD.DXF.load(q, u); return dump(q) + JSON.stringify(st); } finally { delete CAD.DXF.ENT_RS; } });
    let bad = '', n = 0; const cmp = (u, t) => { const [A, B] = both(u); n++; if (A !== B && !bad) { let i = 0; while (i < A.length && A[i] === B[i]) i++; bad = t + ' JS ' + A.slice(Math.max(0, i - 300), i + 90) + ' ## RS ' + B.slice(Math.max(0, i - 60), i + 90); } };
    for (let t = 0; t < +(process.env.CQ_N || 16); t++) {
      const u = make(150); cmp(u, 'DXF ' + t); for (const x of CAD.DXF.parse(u, null, { ents: true }).entities) { const e = x.e; if (!e) { C.js++; continue; } if (!e.fit) continue; C.rust++; if (e.kp != null) C.kp++; if (e.t0 || e.t1) C.tan++; if (e.closed) C.closed++; if (e.periodic) C.per++; if (e.w) C.own++; if (e.kp == null) C.raw++; if (e.zv) C.zv++; if (e.deg < 3) C.low++; }
      if (t % 4 === 0) { const q = new CAD.Doc(); ctx.CAD.curDoc = q; CAD.DXF.load(q, u); for (const v of ['AC1015', 'AC1032']) cmp(CAD.DWG.write(q, { version: v }), 'DWG ' + v + ' ' + t); }
    }
    ok(!bad && n > 0, n + ' bản vẽ ngẫu nhiên: Rust dựng spline giống JS' + (bad ? ' — ' + bad : '')); ok(Object.values(C).every((x) => x > 0) && C.rust > 3 * C.js, 'phủ đủ các trường hợp ' + JSON.stringify(C));
    { // giá trị tham số khối động: không sao chép, biến đổi hình của khối
      const a = { layer: '0' }, blk = { name: 'KD', base: { x: 0, y: 0 }, ents: Array.from({ length: 500 }, (_, i) => ({ type: 'line', p1: { x: i, y: 0 }, p2: { x: i, y: 9 }, bk: 'k' + i, ...a })), dyn: { ag: { params: [{ id: 1, t: 'lin', p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 } }], acts: [{ t: 'move', pid: 1, keys: Array.from({ length: 500 }, (_, i) => 'k' + i), px: 'X', py: 'Y' }] } } };
      const d = new CAD.Doc(); ctx.CAD.curDoc = d; d.blocks.KD = blk; const X = E.transform; let k = 0; E.transform = (e, m) => { k++; return X(e, m); }; let v, L; try { v = CAD.Blocks.agDiff(blk, { 1: { p1: { x: 0, y: 0 }, p2: { x: 130, y: 0 } } }, d); const k0 = k; L = CAD.Blocks.agRun(blk, { dyn: { gv: v } }, d, blk.ents).list; k = k0; } finally { E.transform = X; }
      ok(!k && v[1] === 130 && L.length === 500 && L[7].p1.x === 37, 'đọc giá trị khối động không biến đổi đối tượng nào, hình vẫn dựng đúng khi cần'); }
  }
  // 1.6.99: kiểu chữ SHX viết dọc
  {
    // phông thử: chiều cao 8; 'I' = nét đứng, 'L' = nét đứng + ngang; lệnh 14 chỉ chạy khi viết dọc (gốc ở đỉnh, giữa ký tự; bước xuống 10)
    const hd = Array.from('AutoCAD-86 unifont 1.0\r\n\x1a', (c) => c.charCodeAt(0)), u16 = (v) => [v & 255, v >> 8], u32 = (v) => [v & 255, (v >> 8) & 255, (v >> 16) & 255, v >>> 24], s8 = (v) => v & 255, sh = (code, b) => [...u16(code), ...u16(b.length + 2), 65, 0, ...b];
    const make = (modes) => new Uint8Array([...hd, ...u32(4), ...u16(8), 84, 0, 8, 2, modes, 0, 0, 0, ...sh(73, [2, 14, 8, 0, s8(-8), 1, 0x84, 2, 8, 6, s8(-8), 14, 8, s8(-6), s8(-2), 0]),
      ...sh(76, [2, 14, 8, s8(-2), s8(-8), 1, 0x84, 2, 0x8c, 1, 0x40, 2, 0x20, 14, 8, s8(-4), s8(-2), 0]), ...sh(32, [2, 14, 8, 0, s8(-10), 14, 7, 0, 32, 0x40, 0])]);
    CAD.SHX.register('doc2.shx', make(2)); CAD.SHX.register('doc0.shx', make(0)); const nr = (a, b) => Math.abs(a - b) < 1e-9, P = (x, y) => ({ x, y });
    const doc = () => { const d = new CAD.Doc(); CAD.curDoc = d; ctx.CAD.curDoc = d; d.syms = { ts: [['Standard', 'arial.ttf', 0], ['DOC', 'doc2.shx', 4], ['NG', 'doc2.shx', 0], ['MOT', 'doc0.shx', 4], ['TTF', 'arial.ttf', 4]].map(([n, f, fl]) => ({ n, f, b: '', h: 0, wf: 1, ob: 0, fl, gen: 0 })), cts: 'Standard', ds: [], cds: 'Standard', gr: [] }; return d; };
    const box = (S) => { const b = [Infinity, Infinity, -Infinity, -Infinity]; for (const p of S) for (let i = 0; i < p.length; i += 2) { b[0] = Math.min(b[0], p[i]); b[1] = Math.min(b[1], p[i + 1]); b[2] = Math.max(b[2], p[i]); b[3] = Math.max(b[3], p[i + 1]); } return b; }, is = (b, w) => b.every((v, i) => nr(v, w[i])), shows = (e, d) => { const R = CAD.MText.parts(e, d); return R ? R.texts.flatMap((t) => CAD.SHX.strokes(t, d)) : CAD.SHX.strokes(e, d); };
    const T = (o) => Object.assign({ type: 'text', layer: '0', p: P(0, 0), h: 8, rot: 0, text: 'IL', style: 'DOC' }, o); let d = doc();
    ok(is(box(shows(T(), d)), [-2, -18, 2, 0]), 'viết dọc: chữ chạy xuống từ điểm đặt, ký tự đứng thẳng, giữa trục'); ok(is(box(shows(T({ style: 'NG' }), d)), [0, 0, 10, 8]), 'kiểu thường: vẫn viết ngang');
    ok(is(box(shows(T({ ha: 1, va: 3 }), d)), [-2, -9, 2, 9]) && is(box(shows(T({ ha: 2 }), d)), [-2, 0, 2, 18]) && is(box(shows(T({ va: 2 }), d)), [-2, -18, 2, 0]), 'căn ngang thành căn dọc theo dòng, căn đứng bỏ qua (như AutoCAD)');
    ok(is(box(shows(T({ rot: Math.PI / 2 }), d)), [0, -2, 18, 2]) && is(box(shows(T({ wf: 0.5 }), d)), [-1, -18, 1, 0]), 'góc xoay, hệ số rộng'); ok(nr(box(shows(T({ ob: 45 }), d))[0], -20), 'góc nghiêng');
    { const c = E.textCorners(T()); ok(nr(c[0].x, -2) && nr(c[0].y, -18) && nr(c[2].x, 2) && nr(c[2].y, 0), 'khung chọn ôm chữ dọc'); }
    ok(CAD.SHX.vertOf(T({ style: 'TTF' }), d) === null && is(box(shows(T({ style: 'MOT', text: 'I' }), d)), [0, 0, 0, 8]), 'phông không có hướng dọc: ký tự viết ngang');
    ok(CAD.SHX.canVert({ f: 'doc2.shx' }) === true && CAD.SHX.canVert({ f: 'doc0.shx' }) === false && CAD.SHX.canVert({ f: 'arial.ttf' }) === false, 'biết phông nào viết dọc được');
    const M = (s, o) => Object.assign(T({ text: CAD.DXF.mtextPlain(s), ha: 0, va: 3, mt: { s, h: 8, w: 0 } }), o);
    { const S = shows(M('I\\PL'), d), a = box(S.slice(0, 1)), b = box(S.slice(1)); ok(is(a, [0, -8, 0, 0]) && nr(b[0], 6 + 16 / 3) && nr(b[3], 0), 'MTEXT: mỗi dòng một cột, từ trái sang phải, cách nhau 2/3 cao chữ'); }
    { const e = M('LL LL', { mt: { s: 'LL LL', h: 8, w: 20 } }), R = CAD.MText.of(e, d); ok(R.n === 2 && nr(R.bottom, -18) && nr(R.x0, 0), 'MTEXT: bề rộng khung giới hạn chiều dài cột'); }
    { const S = shows(M('L\\PLLL', { ha: 1, va: 2 }), d), y = box(S), a = box(S.slice(0, 2)); ok(nr(y[1], -y[3]) && nr(a[1], -a[3]), 'MTEXT căn giữa: từng cột căn giữa'); }
    ok(E.explode(M('I\\PL'), d).length === 2, 'EXPLODE MTEXT dọc thành từng TEXT');
    { const e = T({ p: P(5, 0) }); E.transform(e, CAD.M.mirror(P(0, 0), P(0, 1))); ok(is(box(shows(e, d)), [-7, -18, -3, 0]), 'lật qua trục đứng: chữ giữ chiều đọc'); const g = T({ p: P(5, 0) }); E.transform(g, CAD.M.mirror(P(0, 0), P(1, 0))); ok(is(box(shows(g, d)), [3, 0, 7, 18]), 'lật qua trục ngang: khung chữ đúng chỗ'); }
    d.add(T()); d.add(M('I\\PL')); let good = 0; const forms = [() => CAD.DXF.save(d, { version: 'R12' }), () => CAD.DXF.save2018(d), ...['AC1015', 'AC1018', 'AC1021', 'AC1024', 'AC1027', 'AC1032'].map((v) => () => CAD.DWG.write(d, { version: v }))];
    for (const f of forms) { ctx.CAD.curDoc = d; const b = f(), q = new CAD.Doc(); ctx.CAD.curDoc = q; CAD.DXF.load(q, b); const s = q.syms.ts.find((x) => x.n === 'DOC'); if (s && s.fl & 4 && !((q.syms.ts.find((x) => x.n === 'NG') || {}).fl & 4)) good++; }
    ok(good === forms.length, `cờ viết dọc ghi, đọc lại qua DXF R12, 2018 và 6 đời DWG (${good}/${forms.length})`);
    { // điểm chèn (mã 10) của chữ có căn lề: AutoCAD đặt chữ của DWG theo điểm này
      const at = (o) => { const q = E.textStart(T(o)); return [q.x, q.y]; }, eq = (a, b) => a.every((v, i) => nr(v, b[i]));
      ok(eq(at({ ha: 1 }), [0, 9]) && eq(at({ ha: 2 }), [0, 18]) && eq(at({ va: 3 }), [0, 0]), 'điểm chèn của chữ dọc'); ok(eq(at({ style: 'NG', ha: 2, va: 3 }), [-10, -8]) && eq(at({ style: 'NG', ha: 1, va: 2, rot: Math.PI / 2 }), [4, -5]), 'điểm chèn của chữ ngang, phông nét');
      ok(at({ style: 'TTF', ha: 2, va: 2 })[0] < -5 && nr(at({ style: 'TTF', ha: 2, va: 2 })[1], -4), 'điểm chèn của chữ phông hệ thống');
      const q = doc(); q.add(T({ p: P(100, 50), ha: 1, style: 'NG' })); let g = 0; for (const v of ['AC1015', 'AC1032']) { const z = new CAD.Doc(), save = E.textStart; let n = 0; E.textStart = (e) => { n++; return save(e); }; const b = CAD.DWG.write(q, { version: v }); E.textStart = (e) => e.p; const b0 = CAD.DWG.write(q, { version: v }); E.textStart = save; CAD.DXF.load(z, b); const e = z.model[0]; if (n === 1 && b.join() !== b0.join() && e.p.x === 100 && e.p.y === 50 && e.ha === 1) g++; } ok(g === 2, 'DWG ghi điểm chèn riêng, đọc lại vẫn theo điểm căn'); CAD.curDoc = d; ctx.CAD.curDoc = d;
    }
    d = doc(); run(d, '-STYLE', ['MOI', 'doc2.shx', 0, 1, 0, 'No', 'No', 'Yes']); const cur = () => CAD.Syms.curText(d); ok(cur().n === 'MOI' && cur().fl & 4, '-STYLE hỏi viết dọc'); run(d, '-STYLE', ['MOI', 'arial.ttf', 0, 1, 0, 'No', 'No']); ok(!(cur().fl & 4), '-STYLE: phông hệ thống thì không hỏi, bỏ cờ dọc');
  }
  // 1.6.100: màu nền của mẫu tô, mẫu User defined (bước nét, hai chiều)
  {
    console.log('— 1.6.100: màu nền của mẫu tô, mẫu User defined');
    const H = CAD.Hatch, V = CAD.Commands.vars, keep = Object.assign({}, V), P = (x, y) => ({ x, y }), nr = (a, b, t = 1e-9) => Math.abs(a - b) < t, sq = (x, y, s) => [[x, y], [x + s, y], [x + s, y + s], [x, y + s]].map(([a, b]) => ({ x: a, y: b, b: 0 }));
    const doc = () => { const d = new CAD.Doc(); CAD.curDoc = d; ctx.CAD.curDoc = d; return d; }, hats = (d) => d.model.filter((e) => e.type === 'hatch'), mk = (d, x, o) => d.add(Object.assign({ type: 'hatch', layer: '0', loops: [sq(x, 0, 100)], pat: 'ANSI31', scale: 1, ang: 0, org: P(0, 0) }, o));
    Object.assign(V, { hatchPat: 'ANSI31', hatchScale: 2, hatchAng: 0, hpIsl: 0, hatchAssoc: true, hpSpace: 1, hpDbl: false, hatchBg: null });
    { // HATCH, HATCHEDIT
      const d = doc(); for (let i = 0; i < 4; i++) d.add({ type: 'pline', closed: true, layer: '0', pts: sq(i * 200, 0, 100) });
      run(d, 'HATCH', ['usEr defined', 0, 10, 'Yes', 'baCkground color', '3', P(50, 50)]); const a = hats(d)[0];
      ok(a.pat === '_USER' && a.scale === 10 && a.pdef.length === 2 && a.bgc === 3 && !!a.assoc && nr(H.segments(a).reduce((s, [p, q]) => s + G.dist(p, q), 0), 2000, 210), 'HATCH User defined: bước nét, hai chiều, màu nền, vẫn liên kết');
      run(d, 'HATCH', ['Pattern', 'u', 30, 5, 'No', 'baCkground color', '255,128,10', P(250, 50)]); const b = hats(d).find((h) => h !== a); ok(b.scale === 5 && b.pdef.length === 1 && nr(b.ang, Math.PI / 6) && b.bgc === '#ff800a', 'tên mẫu U, màu nền R,G,B');
      run(d, 'HATCH', ['Pattern', 'ANSI31', 'baCkground color', '.', P(450, 50)]); const c = hats(d).find((h) => h !== a && h !== b); ok(c.pat === 'ANSI31' && c.scale === 2 && !c.pdef && c.bgc == null, 'mẫu có sẵn: dùng tỉ lệ riêng, bỏ màu nền');
      run(d, 'HATCHEDIT', [[c.id], 'usEr defined', 45, 8, 'Yes']); ok(c.pat === '_USER' && c.scale === 8 && H.isDbl(c) && nr(c.ang, Math.PI / 4), 'HATCHEDIT: đổi sang User defined'); d.undo(); ok(hats(d).find((h) => h.id === c.id).pat === 'ANSI31', 'hoàn tác');
      const L = hats(d).map((h) => h.id), at = (i) => d.get(L[i]); run(d, 'HATCHEDIT', [L, 'baCkground color', '#102030']); ok(L.every((i) => d.get(i).bgc === '#102030'), 'HATCHEDIT: màu nền cho nhiều mặt cắt'); run(d, 'HATCHEDIT', [[at(0).id], 'baCkground color', '.']); ok(at(0).bgc === undefined, 'dấu chấm: bỏ màu nền');
      run(d, 'HATCHEDIT', [[at(0).id], 'Pattern', 'NET']); ok(at(0).pat === 'NET' && !at(0).pdef && at(0).scale === V.hatchScale, 'về mẫu có sẵn: bước nét không thành tỉ lệ');
      const n = hats(d).length, s0 = at(1).scale; run(d, 'HATCHEDIT', [[at(1).id], 'usEr defined', 0, 0, 'Yes']); ok(at(1).scale === s0 && hats(d).length === n, 'bước nét 0: không nhận'); run(d, 'HATCHEDIT', [[at(1).id], 'baCkground color', '999']); ok(at(1).bgc === '#102030', 'màu sai: giữ nguyên');
      H.matchTo(at(1), [at(0)], d); ok(at(0).pat === '_USER' && at(0).bgc === '#102030', 'chép thuộc tính: cả màu nền'); H.setMany([at(0)], { dbl: true }, d); ok(H.isDbl(at(0)) && at(0).scale === at(1).scale, 'bảng thuộc tính: hai chiều');
    }
    { // biến đổi hình
      const m = CAD.M, h = H.setBg(H.setUser({ type: 'hatch', layer: '0', loops: [sq(0, 0, 100)], ang: 0.4, org: P(3, 7) }, { dbl: true, space: 6 }), 4), s = E.transform(E.clone(h), m.scale ? [2, 0, 0, 2, 0, 0] : [2, 0, 0, 2, 0, 0]); ok(nr(s.scale, 12) && s.bgc === 4, 'SCALE: bước nét theo tỉ lệ');
      const key = (e) => H.segments(e).map(([p, q]) => [p, q].map((k) => `${Math.round(k.x * 1e4) / 1e4},${Math.round(k.y * 1e4) / 1e4}`).sort().join(' ')).sort(), mm = [-1, 0, 0, 1, 0, 0], w = H.segments(h).map(([p, q]) => [p, q].map((k) => ({ x: -k.x, y: k.y }))), r = E.mirrorHatch(E.clone(h), mm);
      const len = (L) => L.reduce((a, [p, q]) => a + G.dist(p, q), 0), mid = (L) => L.map(([p, q]) => Math.round((p.x + q.x) * 50) + ',' + Math.round((p.y + q.y) * 50)).sort().join(' '); ok(JSON.stringify(r.pdef) === JSON.stringify(H.userFams(true)) && nr(len(H.segments(r)), len(w), 1e-6) && mid(H.segments(r)) === mid(w) && key(r).length === w.length, 'soi gương: đúng ảnh gương, vẫn là User defined chuẩn');
    }
    { // lưu, đọc lại
      const d = doc(); mk(d, 0, H.setBg(H.setUser({ ang: 0.5, org: P(3, 7) }, { dbl: true, space: 7 }), 3)); mk(d, 200, H.setBg(H.setUser({ ang: 0 }, { space: 5 }), '#ff800a')); mk(d, 400, H.setUser({}, { space: 4 })); mk(d, 600, { bgc: 5 }); mk(d, 800, { pat: 'SOLID', bgc: 200 }); mk(d, 1000, { bgc: 255, isl: 1 });
      d.model[1].ang = 0; const W = hats(d), same = (q) => { const R = hats(q); return R.length === 6 && R.every((h, i) => { const w = W[i], o = h.org || P(0, 0); return (h.bgc == null ? null : h.bgc) === (w.bgc == null ? null : w.bgc) && h.pat === w.pat && nr(h.scale, w.scale) && H.isDbl(h) === H.isDbl(w) && (w.pat === 'SOLID' || H.segments(h).length === H.segments(w).length) && (i || (nr(o.x, 3, 1e-6) && nr(o.y, 7, 1e-6))); }); };
      const F = { R12: () => CAD.DXF.save(d, { version: 'R12' }), 2018: () => CAD.DXF.save2018(d) }; for (const v of ['AC1015', 'AC1018', 'AC1021', 'AC1024', 'AC1027', 'AC1032']) F[v] = () => CAD.DWG.write(d, { version: v });
      const bad = []; for (const [k, f] of Object.entries(F)) { ctx.CAD.curDoc = CAD.curDoc = d; const b = f(), q = doc(); CAD.DXF.load(q, b); if (!same(q)) bad.push(k); else { const q2 = doc(); CAD.curDoc = ctx.CAD.curDoc = q; const b2 = k === 'R12' ? CAD.DXF.save(q, { version: 'R12' }) : k === '2018' ? CAD.DXF.save2018(q) : CAD.DWG.write(q, { version: k }); CAD.DXF.load(q2, b2); if (!same(q2)) bad.push(k + ' lần 2'); } }
      ok(!bad.length, 'lưu và đọc lại hai lần: DXF R12, 2018, DWG 2000–2018 ' + bad.join()); CAD.curDoc = ctx.CAD.curDoc = d; const s = CAD.DXF.save2018(d).replace(/\r/g, '').replace(/\n +/g, '\n');
      ok(/\n1001\nHATCHBACKGROUNDCOLOR\n1071\n-1023410173\n1000\n\n1000\n\n/.test(s) && s.includes('\n1071\n-1023442934\n') && (s.match(/\n2\nHATCHBACKGROUNDCOLOR\n/g) || []).length === 1, 'XDATA đúng giá trị AutoCAD 2027 ghi, một APPID'); ok((s.match(/\n2\n_USER\n/g) || []).length === 3 && (s.match(/\n76\n0\n/g) || []).length >= 3 && /\n77\n1\n78\n2\n/.test(s), 'mã 76 = 0, 77 = 1 khi hai chiều');
      const e = doc(); mk(e, 0, {}); ok(!CAD.DXF.save2018(e).includes('HATCHBACKGROUNDCOLOR'), 'không có màu nền: không ghi gì thêm');
      ok(H.bgIn(-1023410173) === 3 && H.bgIn(-1023442934) === '#ff800a' && H.bgIn(-939524096) === null && H.bgIn(0) === null && [1, 255, '#000000', '#ffffff'].every((c) => H.bgIn(H.bgRaw(c)) === c), 'đổi màu nền ↔ mã 1071');
    }
    { // GPU: nền ngay dưới mẫu, cả trong khối dùng chung; in
      const d = doc(), h = mk(d, 0, H.setBg(H.setUser({}, { space: 10 }), 3)); d.blocks.K = { name: 'K', base: P(0, 0), ents: [Object.assign(E.clone(h), { id: 9001 })] }; const i = d.add({ type: 'insert', name: 'K', layer: '0', p: P(200, 0), sx: 1, sy: 1, rot: 0 }), z = d.add({ type: 'hatch', layer: '0', pat: 'SOLID', bgc: 3, scale: 1, ang: 0, loops: [sq(400, 0, 10)] });
      const g = new CAD.GL.GLLayer(); g.fill = {}; const see = (e, pen) => { const bk = g.baker(d, 0.1, 0, 0, () => 5, 0, pen); let r = bk.one(e); return r && [...bk.styles.values()].map((s) => ({ c: s.color, k: s.kind, z: s.chunks[0].f[3], pat: s.pat, n: s.n })); };
      const good = (S) => { const b = S && S.filter((s) => s.c === CAD.ACI[3]), l = S && S.filter((s) => s.k === 'hl'); return !!b && b.length === 1 && b[0].k === 'f' && !b[0].pat && b[0].z < 5 && b[0].z > 4.7 && l.length === 1 && l[0].z === 5; };
      ok(good(see(h)), 'GPU: nền dưới mẫu, trên đối tượng đứng trước'); ok(good(see(i)), 'GPU: khối dùng chung'); ok(!see(z).some((s) => s.c === CAD.ACI[3]) && !see(h, { color: '#123456' }).some((s) => s.c === CAD.ACI[3]), 'tô đặc, hình tô sáng: không có nền');
      const log = [], cx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : (...a) => { if (k === 'fill') log.push(t.fillStyle); }), set: (t, k, v) => { t[k] = v; return true; } }), vw = { scale: 1, viewBox: () => ({ minx: 0, miny: 0, maxx: 500, maxy: 500 }) }; H.draw(cx, h, vw, '#ffffff', null, '#00ff00'); ok(log.join() === '#00ff00', 'Canvas2D: tô nền rồi kẻ mẫu');
    }
    for (const k of Object.keys(V)) if (!(k in keep)) delete V[k]; Object.assign(V, keep);
  }
  // 1.6.101: mẫu tô từ tệp .pat là loại Custom (mã 76 = 2)
  {
    console.log('— 1.6.101: mẫu .pat ghi thành Custom');
    const H = CAD.Hatch, sq = (x) => [[x, 0], [x + 100, 0], [x + 100, 100], [x, 100]].map(([a, b]) => ({ x: a, y: b, b: 0 })), use = (d) => { CAD.curDoc = ctx.CAD.curDoc = d; return d; }, doc = () => use(new CAD.Doc());
    const names = H.addPatterns(H.parsePat('*ZZMAU, thu\n30, 0,0, 2,5, 6,-2\n120, 1,0, 0,8\n*AR-HBONE, co san\n45, 0,0, 4,4, 12,-4\n'), 'thu.pat', false); ok(names.length === 2, 'nạp tệp .pat');
    const mk = (d, x, p, o) => d.add(Object.assign(H.setPattern({ type: 'hatch', layer: '0', loops: [sq(x)], scale: 2, ang: 0.3, org: { x: 3, y: 7 } }, p), o));
    const d = doc(); mk(d, 0, 'ZZMAU'); mk(d, 200, 'AR-HBONE'); mk(d, 400, 'ANSI31'); mk(d, 600, '_USER'); mk(d, 800, 'SOLID'); mk(d, 1000, 'ZZMAU', { bgc: 3, isl: 1 }); const want = [2, 1, 1, 0, 1, 2], kinds = (q) => q.model.filter((e) => e.type === 'hatch').map(H.patType), same = (q) => kinds(q).join() === want.join(); ok(same(d), 'loại mẫu: Custom, có sẵn, User defined');
    const { segments } = H, F = { R12: (q) => CAD.DXF.save(q, { version: 'R12' }), 2018: (q) => CAD.DXF.save2018(q) }; for (const v of ['AC1015', 'AC1018', 'AC1021', 'AC1024', 'AC1027', 'AC1032']) F[v] = (q) => CAD.DWG.write(q, { version: v });
    const bad = []; for (const [k, f] of Object.entries(F)) { let q = d; for (let i = 1; i < 3; i++) { use(q); const b = f(q); q = doc(); CAD.DXF.load(q, b); if (!same(q) || q.model.some((e, j) => !H.isSolid(e) && segments(e).length !== segments(d.model[j]).length)) bad.push(k + ' lần ' + i); } } ok(!bad.length, 'lưu và đọc lại hai lần giữ đúng loại, đúng nét ' + bad.join());
    use(d); const s = CAD.DXF.save2018(d).replace(/\r/g, ''), codes = (t) => [...t.replace(/\n +/g, '\n').matchAll(/\nAcDbHatch\n[\s\S]*?\n75\n\d+\n76\n(\d)\n/g)].map((m) => +m[1]); ok(codes(s).join() === want.join(), 'mã 76 trong DXF ' + codes(s).join());
    { // tệp của phần mềm khác: không có dữ liệu riêng của CADIQQ, cả hai đường đọc
      const strip = (h) => { const L = h.split('\n'), o = []; for (let i = 0; i + 1 < L.length; i += 2) { if (L[i].trim() === '1001' && L[i + 1].trim() === 'CADIQQ') { while (i + 3 < L.length && +L[i + 2] >= 1000 && L[i + 2].trim() !== '1001') i += 2; continue; } o.push(L[i], L[i + 1]); } return o.join('\n') + '\n'; };
      const t = strip(s); ok(!/\n1001\nCADIQQ\n/.test(t.replace(/\n +/g, '\n')), 'đã bỏ dữ liệu riêng'); const q = doc(); CAD.DXF.load(q, t); ok(same(q), 'DXF của phần mềm khác: đọc từ mã 76 ' + kinds(q).join());
      const w = CAD.DWG.write(q, { version: 'AC1032' }), q2 = doc(); CAD.DXF.load(q2, w); ok(same(q2), 'ghi lại thành DWG');
      const e = doc(); mk(e, 0, 'ANSI31', { cst: true }); const b = CAD.DWG.write(e, { version: 'AC1032' }), r = doc(); CAD.DXF.load(r, b); ok(r.model[0].cst === true && r.model[0].pat === 'ANSI31', 'bộ đọc Rust: Custom trùng tên mẫu có sẵn');
    }
    { // tệp của bản trước: mẫu .pat bị ghi 76 = 1, dữ liệu riêng không có cst
      const h = (p, o) => H.cstFrom(Object.assign({ pat: p }, o), { pdef: [[0, 0, 0, 0, 1]] }); ok(h('ZZMAU').cst === true && !h('AR-HBONE').cst && !h('ANSI31').cst && !h('_USER').cst && !h('SOLID').cst, 'tệp bản trước: mẫu .pat thành Custom, mẫu AutoCAD giữ nguyên'); ok(!H.cstFrom({ pat: 'LA' }, { pdef: [[0, 0, 0, 0, 1]], cst: 0 }).cst && !H.cstFrom({ pat: 'LA' }, {}).cst, 'mẫu lạ ghi là có sẵn: giữ nguyên');
    }
    { // đổi mẫu, chép, lật
      const e = doc(), a = mk(e, 0, 'ZZMAU'), b = mk(e, 200, 'ANSI31'); H.matchTo(a, [b], e); ok(b.cst === true, 'chép thuộc tính'); ok(E.mirrorHatch(E.clone(a), [-1, 0, 0, 1, 0, 0]).cst === true, 'soi gương vẫn là Custom'); H.setPattern(b, 'NET'); ok(!('cst' in b) && !b.pdef, 'về mẫu có sẵn'); H.setPattern(b, 'ZZMAU'); H.setUser(b); ok(!('cst' in b), 'sang User defined'); H.setPattern(b, 'ZZMAU'); H.setMany([b], { grad: { name: 'LINEAR' } }, e); ok(H.patType(b) === 1 && !('cst' in b), 'sang gradient');
    }
    for (const n of names) delete H.PATTERNS[n];
  }
  // 1.6.102: TRIM, EXTEND xem trước khi rê chuột: hình xem trước phải trùng kết quả lúc bấm
  {
    console.log('— 1.6.102: xem trước TRIM, EXTEND');
    const E = CAD.E, V = CAD.Curves, P = (x, y) => ({ x, y }), L0 = { layer: '0', color: 'BYLAYER' }, vars = CAD.Commands.vars, em0 = vars.edgeMode; let sd = +(process.env.CQ_SEED || 102); const rnd = () => (sd = (Math.imul(sd, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff, R = (a, b) => a + rnd() * (b - a), pt = () => P(R(0, 100), R(0, 100)), ang = () => R(0, Math.PI * 2);
    const ln = (a, b, c, d) => ({ ...L0, type: 'line', p1: P(a, b), p2: P(c, d) });
    const mk = { line: () => ({ ...L0, type: 'line', p1: pt(), p2: pt() }), circle: () => ({ ...L0, type: 'circle', c: pt(), r: R(8, 35) }), arc: () => ({ ...L0, type: 'arc', c: pt(), r: R(10, 40), a1: ang(), a2: ang() }), ellipse: () => ({ ...L0, type: 'ellipse', c: pt(), maj: P(R(15, 40), R(-20, 20)), ratio: R(0.3, 0.9), t1: 0, t2: Math.PI * 2 }), earc: () => ({ ...mk.ellipse(), t1: ang(), t2: ang() }),
      spline: () => ({ ...L0, type: 'spline', deg: 3, knots: [0, 0, 0, 0, 1, 2, 2, 2, 2], ctrl: [pt(), pt(), pt(), pt(), pt()] }), sclosed: () => { const a = pt(); return { ...mk.spline(), ctrl: [a, pt(), pt(), pt(), P(a.x, a.y)] }; },
      pline: () => ({ ...L0, type: 'pline', closed: false, pts: [1, 2, 3, 4].map(() => ({ ...pt(), b: rnd() < 0.5 ? 0 : R(-0.8, 0.8) })) }), wide: () => { const e = mk.pline(); e.pts.forEach((p) => E.PW.set(p, R(0, 2), R(0, 2))); return e; }, pclosed: () => ({ ...mk.pline(), closed: true }) }, KIND = Object.keys(mk);
    const samp = (e) => { // điểm rải đều theo tham số trên đối tượng
      const N = 12, T = Array.from({ length: N + 1 }, (_, i) => i / N); if (e.type === 'line') return T.map((t) => G.lerp(e.p1, e.p2, t)); if (e.type === 'circle') return T.map((t) => G.polar(e.c, t * G.TAU, e.r)); if (e.type === 'arc') return T.map((t) => G.polar(e.c, e.a1 + t * G.sweep(e.a1, e.a2), e.r));
      if (e.type === 'ellipse') return T.map((t) => V.ePt(e, e.t1 + t * V.eSweep(e))); if (e.type === 'spline') { const [a, b] = V.sDom(e); return T.map((t) => V.sPt(e, a + t * (b - a))); } return E.explode(e).flatMap(samp); };
    const toSp = (e, p) => { // khoảng cách tới spline: dò dày rồi thu hẹp dần (phép chiếu nhanh có thể dừng ở chỗ uốn gắt)
      const q = G.dist(V.project(e, p), p); if (q < 1e-6) return q; const [a, b] = V.sDom(e), f = (u) => G.dist(V.sPt(e, Math.min(b, Math.max(a, u))), p); let m = a, h = (b - a) / 200; for (let i = 0; i <= 200; i++) if (f(a + i * h) < f(m)) m = a + i * h; for (; h > 1e-13; h *= 0.6) for (const u of [m - h, m + h]) if (f(u) < f(m)) m = u; return Math.min(q, f(m)); };
    const on = (L, p) => Math.min(Infinity, ...L.map((e) => (e.type === 'spline' ? toSp(e, p) : V.isCurve(e) ? G.dist(V.project(e, p), p) : E.hitDist(e, p)))), sum = (L) => L.reduce((s, e) => s + E.length(e), 0), ends = (e) => { if (e.type === 'pline') return [e.pts[0], e.pts[e.pts.length - 1]]; const q = samp(e); return [q[0], q[q.length - 1]]; };
    const start = (d, trim, only) => { const g = CAD.Commands.COMMANDS[trim ? 'TRIM' : 'EXTEND'].fn({ doc: d, print() {}, ui: {}, view: {}, commit: (l, f) => { d.checkpoint(l); const r = f(); d.emit('change'); return r; }, undo: () => d.undo() }); let q = g.next().value; if (only) { g.next(trim ? 'cuTting edges' : 'Boundary edges'); q = g.next(only).value; } return { g, q }; };
    const N = +(process.env.CQ_N || 900), cnt = {}, bad = [], note = (k) => { cnt[k] = (cnt[k] || 0) + 1; }; let same = 0, none = 0, touched = 0;
    for (let t = 0; t < N; t++) {
      const d = new CAD.Doc(); CAD.curDoc = d; const kind = KIND[t % KIND.length], e = d.add(mk[kind]()); for (let i = 0; i < 5; i++) d.add(mk[KIND[Math.floor(rnd() * KIND.length)]]());
      d.blocks.K = { name: 'K', base: P(0, 0), ents: [ln(0, 0, 60, 45), { ...L0, type: 'circle', c: P(20, 20), r: 12 }] }; d.add({ ...L0, type: 'insert', name: 'K', p: pt(), sx: 1, sy: 1, rot: ang() });
      vars.edgeMode = t % 3 === 0 ? 1 : 0; const only = t % 4 === 0 ? d.model.slice(1, 4).map((x) => x.id) : null, trim = rnd() < 0.5, shift = rnd() < 0.4, cut = trim !== shift, { g, q } = start(d, trim, only);
      if (!(shift ? q.swap.filter : q.filter)(e)) { g.return(); continue; }
      const S = samp(e), pk = S[1 + Math.floor(rnd() * (S.length - 2))], before = JSON.stringify([d.model, d.nextId, d.rev]), o = E.clone(e), tag = `${t} ${cut ? 'cắt' : 'kéo'} ${kind} edge ${vars.edgeMode}${only ? ' chọn cạnh' : ''}`;
      const h = q.hover({ e, pt: pk, shift }), h2 = q.hover({ e, pt: G.add(pk, P(1e-7, 1e-7)), shift }); if (h === h2) same++; if (JSON.stringify([d.model, d.nextId, d.rev]) !== before) touched++;
      const n0 = d.model.length, ids = new Set(d.model.map((x) => x.id)), json = JSON.stringify(d.model); const shown = h && E.clone(h.cut || h.add); g.next({ e, pt: pk, ...(shift ? { shift: true } : {}) }); g.return();
      if (!h) { none++; if (JSON.stringify(d.model) !== json) bad.push(tag + ': không xem trước mà vẫn sửa'); continue; }
      if (JSON.stringify(d.model) === json) { bad.push(tag + ': có xem trước mà không sửa'); continue; }
      const res = d.model.filter((x) => x.id === e.id || !ids.has(x.id)), l0 = E.length(o), ls = E.length(shown), tol = 1e-5 * Math.max(1, l0, ls), Q = samp(shown); note((cut ? 'cắt ' : 'kéo ') + kind); if (cut && !res.length) note('xoá cả');
      if (!!h.cut !== cut) bad.push(tag + ': sai loại');
      else if (cut) { if (Math.abs(sum(res) + ls - l0) > tol) bad.push(`${tag}: độ dài ${sum(res)} + ${ls} ≠ ${l0}`); else if (Q.some((p) => on([o], p) > 1e-5)) bad.push(tag + ': phần cắt ra ngoài hình gốc'); else if (on([shown], pk) > 1e-5) bad.push(tag + ': phần cắt không chứa điểm chọn'); else if (res.length && ends(shown).every((p) => on(res, p) > 1e-5)) bad.push(tag + ': phần cắt không nối với phần còn lại'); } else {
        const n = res[0], A = ends(o), B = ends(n), C = ends(shown), at = (p, L) => Math.min(...L.map((x) => G.dist(p, x))); if (n0 !== d.model.length || Math.abs(E.length(n) - l0 - ls) > tol) bad.push(`${tag}: độ dài ${l0} + ${ls} ≠ ${E.length(n)}`); else if (Q.some((p) => on([n], p) > 1e-5)) bad.push(tag + ': phần thêm không nằm trên hình mới'); else if (!((at(C[0], A) < 1e-5 && at(C[1], B) < 1e-5) || (at(C[1], A) < 1e-5 && at(C[0], B) < 1e-5))) bad.push(tag + ': đầu phần thêm sai chỗ');
      }
    }
    vars.edgeMode = em0; if (process.env.CQ_WHY) console.log(JSON.stringify(cnt), none, bad.slice(0, 20).join('\n'));
    ok(!bad.length && KIND.every((k) => cnt['cắt ' + k] > N / 60) && ['line', 'arc', 'earc', 'spline', 'pline', 'wide'].every((k) => cnt['kéo ' + k] > N / 90) && cnt['xoá cả'] > 3 && none > 10, `hình xem trước trùng kết quả bấm (${JSON.stringify(cnt)}, ${none} lần không có gì), lệch ${bad.length}: ${bad.slice(0, 3).join('; ')}`);
    ok(!touched, `xem trước không sửa bản vẽ (${touched})`); ok(same > N * 0.5, `rê trong cùng chỗ cắt trả lại đúng hình cũ (${same})`);
    { // không tính lại giao điểm khi còn ở cùng đối tượng; tính lại sau khi bản vẽ đổi, đổi Shift
      const d = new CAD.Doc(); CAD.curDoc = d; const a = d.add(ln(0, 0, 100, 0)); for (const x of [30, 60]) d.add(ln(x, -5, x, 5)); d.add(ln(130, -5, 130, 5)); const { g, q } = start(d, true); let n = 0; const PI = E.primInt; E.primInt = (...z) => { n++; return PI(...z); };
      try {
        const h = q.hover({ e: a, pt: P(45, 0) }), n1 = n; ok(h.cut.p1.x === 30 && h.cut.p2.x === 60 && n1 > 0, 'phần giữa hai cạnh cắt'); ok(q.hover({ e: a, pt: P(50, 0.2) }) === h && n === n1, 'cùng chỗ cắt: trả lại hình cũ'); ok(q.hover({ e: a, pt: P(80, 0) }).cut.p1.x === 60 && n === n1, 'sang đoạn khác của cùng đối tượng: không tính lại giao điểm');
        ok(q.hover({ e: a, pt: P(80, 0), shift: true }).add.p2.x === 130, 'Shift: xem trước phần kéo dài'); d.model[2].p1.x = d.model[2].p2.x = 70; d.touch(d.model[2]); d.emit('change'); ok(q.hover({ e: a, pt: P(45, 0) }).cut.p2.x === 70, 'bản vẽ đổi thì tính lại');
        const u = d.undo_ && JSON.stringify(d.undo_.n); q.hover({ e: a, pt: P(10, 0) }); ok((d.undo_ && JSON.stringify(d.undo_.n)) === u && d.undo() == null, 'xem trước không thêm bước hoàn tác');
      } finally { E.primInt = PI; } g.return();
      const D = new CAD.Doc(); CAD.curDoc = D; const b = D.add(ln(0, 0, 1000, 0)); for (let i = 0; i < 3000; i++) D.add(ln(i / 3 + 0.1, -5, i / 3 + 0.1, 5)); const z = start(D, true), want = z.q.hover({ e: b, pt: P(500, 0) }), y = start(D, true); let r, k = 0; do { r = y.q.hover({ e: b, pt: P(500, 0), ms: 1e-6 }); k++; } while (r === undefined && k < 1e5); ok(k > 100 && JSON.stringify(r) === JSON.stringify(want), `tính từng lát ra cùng kết quả (${k} lát)`); z.g.return(); y.g.return();
      const pl = D.add({ ...L0, type: 'pline', closed: false, pts: [{ x: 37, y: 9, b: 0 }, { x: 26, y: 24, b: 0.7 }, { x: 60, y: 40, b: 0 }] }); let bad2 = 0; for (let i = 0; i < 400; i++) { const e0 = { ...pl, id: undefined, pts: [{ ...pt(), b: 0 }, { ...pt(), b: R(-0.8, 0.8) }, { ...pt(), b: 0 }] }, q = new CAD.Doc(); CAD.curDoc = q; const e = q.add(e0), l = E.length(e); run(q, 'EXTEND', [{ e, pt: e.pts[2] }]); if (E.length(q.model[0]) < l - 1e-6) bad2++; } ok(!bad2, `kéo dài cạnh cung của đa tuyến không làm mất cung (${bad2})`);
    }
  }
  // 1.6.103: Edge = Extend tính bằng Rust: kết quả phải như khi phần kéo dài là đối tượng thật
  {
    console.log('— 1.6.103: Edge = Extend bằng Rust');
    const E = CAD.E, V = CAD.Curves, P = (x, y) => ({ x, y }), L0 = { layer: '0', color: 'BYLAYER' }, vars = CAD.Commands.vars, em0 = vars.edgeMode; let sd = +(process.env.CQ_SEED || 103); const rnd = () => (sd = (Math.imul(sd, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff, R = (a, b) => a + rnd() * (b - a), pt = () => P(R(0, 100), R(0, 100)), ang = () => R(0, Math.PI * 2);
    const mk = { line: () => ({ ...L0, type: 'line', p1: pt(), p2: pt() }), arc: () => ({ ...L0, type: 'arc', c: pt(), r: R(10, 40), a1: ang(), a2: ang() }), earc: () => ({ ...L0, type: 'ellipse', c: pt(), maj: P(R(15, 40), R(-20, 20)), ratio: R(0.3, 0.9), t1: ang(), t2: ang() }), spline: () => ({ ...L0, type: 'spline', deg: 3, knots: [0, 0, 0, 0, 1, 2, 2, 2, 2], ctrl: [pt(), pt(), pt(), pt(), pt()] }),
      pline: () => ({ ...L0, type: 'pline', closed: false, pts: [1, 2, 3, 4].map(() => ({ ...pt(), b: rnd() < 0.5 ? 0 : R(-0.8, 0.8) })) }), circle: () => ({ ...L0, type: 'circle', c: pt(), r: R(8, 35) }), pclosed: () => ({ ...mk.pline(), closed: true }), ellipse: () => ({ ...mk.earc(), t1: 0, t2: Math.PI * 2 }) }, KIND = Object.keys(mk);
    const real = (e) => { // phần kéo dài ngầm dựng thành đối tượng thật, dài hơn hẳn vùng vẽ
      const ray = (a, b) => ({ ...L0, type: 'line', p1: G.copy(b), p2: G.add(b, G.mul(G.norm(G.sub(b, a)), 1000)) }), arc = (a) => ({ ...L0, type: 'arc', c: a.c, r: a.r, a1: a.a2, a2: a.a1 });
      if (e.type === 'line') return [ray(e.p1, e.p2), ray(e.p2, e.p1)]; if (e.type === 'arc') return [arc(e)]; if (e.type === 'ellipse') return V.eFull(e) ? [] : [{ ...E.clone(e), t1: e.t2, t2: e.t1 }]; if (e.type === 'spline') return [false, true].map((z) => ({ ...L0, ...V.tailSpline(e, z, 1000) }));
      if (e.type !== 'pline' || e.closed) return []; const S = E.plineSegs(e), a = S[0], b = S[S.length - 1]; return [a.k === 'L' ? ray(a.b, a.a) : arc(a), b.k === 'L' ? ray(b.a, b.b) : arc(b)]; };
    const go = (d, e, trim, p, only, edge) => { vars.edgeMode = edge; const nm = trim ? 'TRIM' : 'EXTEND', g = CAD.Commands.COMMANDS[nm].fn({ doc: d, print() {}, ui: null, view: {}, commit: (l, f) => { d.checkpoint(l); const r = f(); d.emit('change'); return r; }, undo() {} }); let q = g.next().value; if (only) { g.next(trim ? 'cuTting edges' : 'Boundary edges'); q = g.next(only).value; } let h = null; if ((trim ? true : q.filter(e))) { let k = 0; do h = q.hover({ e, pt: p, ms: 1e-6 }); while (h === undefined && ++k < 1e6); g.next({ e, pt: p }); } g.return(); return h; };
    const nums = (L) => L.map((e) => { const o = E.clone(e); delete o.id; return o; }), diff = (a, b) => { if (typeof a === 'number' && typeof b === 'number') return Math.min(Math.abs(a - b), Math.abs(Math.abs(a - b) - G.TAU)); if (a && b && typeof a === 'object' && typeof b === 'object') return Math.max(0, ...[...new Set([...Object.keys(a), ...Object.keys(b)])].map((k) => diff(a[k], b[k]))); return a === b ? 0 : Infinity; };
    const N = +(process.env.CQ_N || 640), cnt = {}, bad = [], prv = []; let far = 0;
    for (let t = 0; t < N; t++) {
      const kind = KIND[t % KIND.length], L = [mk[kind]()]; for (let i = 0; i < 3; i++) L.push(mk[KIND[Math.floor(rnd() * KIND.length)]]());
      const trim = ['circle', 'pclosed', 'ellipse'].includes(kind) || rnd() < 0.5, sel = t % 4 === 0, a = new CAD.Doc(), b = new CAD.Doc(), c = new CAD.Doc(); for (const x of L) { a.add(E.clone(x)); b.add(E.clone(x)); c.add(E.clone(x)); }
      const only = sel ? [2, 3].map((i) => a.model[i].id) : null, ob = only && only.slice(); L.slice(1).forEach((x, i) => { if (sel && i < 1) return; for (const y of real(x)) { const z = b.add(y); if (ob) ob.push(z.id); } });
      const pr = E.prims(L[0], a), q = pr[Math.floor(rnd() * pr.length)], u = R(0.05, 0.95), p = q.k === 'L' ? G.lerp(q.a, q.b, u) : G.polar(q.c, q.k === 'C' ? u * 6 : q.a1 + u * G.sweep(q.a1, q.a2), q.r);
      CAD.curDoc = a; const s0 = JSON.stringify(a.model); const h = go(a, a.model[0], trim, p, only, 1); CAD.curDoc = b; go(b, b.model[0], trim, p, ob, 0); CAD.curDoc = c; go(c, c.model[0], trim, p, only, 0);
      const A = nums(a.model), first = diff(A[0] || 0, nums(b.model)[0] || 0); if (JSON.stringify(A) !== JSON.stringify(nums(c.model))) far++;
      const k = (trim ? 'cắt ' : 'kéo ') + kind; cnt[k] = (cnt[k] || 0) + 1; const lim = (o) => (typeof o === 'number' ? Math.abs(o) < 150 : !o || typeof o !== 'object' || Object.values(o).every(lim)); // giao ở ngoài vùng bản vẽ: tia ngầm chỉ dài đủ đi hết vùng đó
      if (!(first < 1e-5) && lim(nums(b.model)[0])) bad.push(`${t} ${k}${sel ? ' chọn cạnh' : ''} lệch ${first}`); if (!!h !== (JSON.stringify(a.model) !== s0)) prv.push(t);
    }
    if (process.env.CQ_WHY) console.log(JSON.stringify(cnt), far, bad.length, bad.slice(0, 12).join('\n')); ok(!bad.length && far > N / 4, `như phần kéo dài là đối tượng thật: lệch ${bad.length} / ${N}, ${far} ca khác hẳn khi tắt Edge — ${bad.slice(0, 3).join('; ')}`); ok(!prv.length, `xem trước từng lát khớp với lúc bấm (${prv.length})`);
    { // dữ liệu Rust đang giữ phải theo đúng bản vẽ, đúng các cạnh đã chọn
      const ln = (a, b, c, d) => ({ ...L0, type: 'line', p1: P(a, b), p2: P(c, d) }), D = [0, 1].map((k) => { const d = new CAD.Doc(); d.add(ln(0, 0, 10, 0)); d.add(ln(30 + 10 * k, 5, 30 + 10 * k, 9)); return d; }); vars.edgeMode = 1;
      const st = D.map((d) => { CAD.curDoc = d; const g = CAD.Commands.COMMANDS.EXTEND.fn({ doc: d, print() {}, ui: null, view: {} }); return g.next().value; }), x = (k) => { CAD.curDoc = D[k]; const h = st[k].hover({ e: D[k].model[0], pt: P(9, 0) }); return h && h.add.p2.x; };
      const is = (a, b) => Math.abs(a - b) < 1e-9; { const v = [x(0), x(1), x(0)]; ok(is(v[0], 30) && is(v[1], 40) && is(v[2], 30), 'hai bản vẽ xen kẽ ' + v); }; const m = D[0].model[1]; m.p1.x = m.p2.x = 25; D[0].touch(m); D[0].emit('change'); ok(is(x(1), 40) && is(x(0), 25), 'bản vẽ đổi thì gửi lại các cạnh'); D[0].layers.push({ ...D[0].layers[0], name: 'TAT', on: false }); m.layer = 'TAT'; D[0].touch(m); D[0].emit('change'); ok(x(0) == null, 'cạnh trên layer tắt không tính');
      const d = new CAD.Doc(); CAD.curDoc = d; d.add(ln(0, 0, 10, 0)); for (let i = 0; i < 20000; i++) d.add(ln(50 + i * 0.01, 5, 50 + i * 0.01, 6)); const g = CAD.Commands.COMMANDS.EXTEND.fn({ doc: d, print() {}, ui: null, view: {} }), q = g.next().value; let k = 0, r; do { r = q.hover({ e: d.model[0], pt: P(9, 0), ms: 1e-6 }); k++; } while (r === undefined && k < 1e5); ok(r && r.add.p2.x === 50 && k > 20, `20.000 cạnh, tính từng lát (${k})`);
    }
    vars.edgeMode = em0;
  }
  // 1.6.104: OVERKILL gộp cạnh cong của đa tuyến, cung, đoạn thẳng với cung elip gần tròn, spline chạy đúng theo đường đó
  {
    console.log('— 1.6.104: OVERKILL gộp cạnh đa tuyến với cung elip, spline');
    const { G, E } = CAD, V = CAD.Curves, K = CAD.Overkill, P = (x, y) => ({ x, y }), D2 = Math.PI / 180, nr = (a, b, t = 1e-6) => Math.abs(a - b) < t, at = (p, q, t = 2e-6) => G.dist(p, q) < t, A = { layer: '0' };
    const AR = (a, b, x) => ({ type: 'arc', ...A, c: P(0, 0), r: 10, a1: a * D2, a2: b * D2, ...x }), EL = (a, b, q = 1, x) => ({ type: 'ellipse', ...A, c: P(0, 0), maj: P(10, 0), ratio: q, t1: a * D2, t2: b * D2, ...x }), SP = (e, x) => { const s = Object.assign({ type: 'spline', ...A }, V.toNurbs(e), x); return s; };
    const PL = (cl, ...v) => ({ type: 'pline', ...A, closed: !!cl, pts: v.map(([x, y, b]) => ({ x, y, b: b || 0 })) }), c = (a, r = 10) => [r * Math.cos(a * D2), r * Math.sin(a * D2)], ch = (a, b) => Math.tan((b - a) * D2 / 4);
    const go = (L, o) => { const d = new CAD.Doc(); CAD.curDoc = d; L.forEach((e) => d.add(E.clone(e))); const r = K.run([...d.model], o, d); K.apply(d, r); return d.model; };
    const arc = (e, a, b) => e.type === 'arc' && nr(G.normAng(e.a1 - a * D2 + 1), 1) && nr(G.normAng(e.a2 - b * D2 + 1), 1) && nr(e.r, 10), end = (e, a, b) => e.type === 'pline' && [[a, b], [b, a]].some(([u, v]) => at(e.pts[0], P(...u)) && at(e.pts[e.pts.length - 1], P(...v)));
    const U = PL(0, [30, 0], [...c(0), ch(0, 90)], c(90)); // đoạn thẳng rồi cung 0 → 90°
    let m = go([U, EL(20, 70)]); ok(m.length === 1 && end(m[0], [30, 0], c(90)), 'cung elip tròn nằm trọn trên cạnh cong: bỏ');
    m = go([U, SP(AR(20, 70))]); ok(m.length === 1 && end(m[0], [30, 0], c(90)) && m[0].pts.length === 3, 'spline nằm trọn trên cạnh cong: bỏ');
    for (const [t, f] of [['cung elip', EL], ['spline', (a, b) => SP(AR(a, b))], ['spline ngược chiều', (a, b) => { const s = SP(AR(a, b)); s.ctrl.reverse(); if (s.w) s.w.reverse(); const z = s.knots[0] + s.knots[s.knots.length - 1]; s.knots = s.knots.map((x) => z - x).reverse(); return s; }]]) {
      m = go([U, f(60, 150)]); ok(m.length === 1 && end(m[0], [30, 0], c(150)) && m[0].pts.length === 3 && nr(m[0].pts[1].b, ch(0, 150)), t + ' chồng một phần: kéo dài cạnh cong', JSON.stringify(m));
      m = go([f(60, 150), U]); ok(m.length === 1 && end(m[0], [30, 0], c(150)), t + ' vẽ trước: vẫn giữ đa tuyến');
      m = go([U, f(90, 150)]); ok(m.length === 1 && end(m[0], [30, 0], c(150)), t + ' nối tiếp cạnh cong'); m = go([U, f(90, 150)], { end: false }); ok(m.length === 2, t + ' nối tiếp, tắt gộp nối tiếp');
      m = go([U, f(60, 150)], { part: false, end: false }); ok(m.length === 2, t + ' chồng một phần, tắt gộp chồng'); m = go([U, f(60, 150)], { pl: false }); ok(m.length === 2, t + ': tắt xét đa tuyến');
      m = go([U, f(60, 150)], { keep: true }); ok(m.length === 2 && m[1].type !== 'arc', t + ': giữ nguyên đa tuyến'); m = go([U, f(20, 70)], { keep: true }); ok(m.length === 1, t + ' nằm trọn, giữ nguyên đa tuyến: vẫn bỏ');
      m = go([U, { ...f(60, 150), color: 1 }]); ok(m.length === 2, t + ' khác màu: để nguyên'); m = go([U, { ...f(60, 150), color: 1 }], { ignore: ['Color'] }); ok(m.length === 1, t + ' khác màu, bỏ qua màu');
      m = go([AR(0, 90), f(60, 150)]); ok(m.length === 1 && arc(m[0], 0, 150), t + ' chồng cung'); m = go([f(0, 100), AR(60, 150)]); ok(m.length === 1 && arc(m[0], 0, 150), t + ' bắt đầu trước cung: ra cung');
      m = go([AR(0, 200), f(180, 370)]); ok(m.length === 1 && m[0].type === 'circle' && !m[0].ctrl && !m[0].maj, t + ' phủ kín vòng: ra đường tròn', JSON.stringify(m)); m = go([{ type: 'circle', ...A, c: P(0, 0), r: 10 }, f(20, 70)]); ok(m.length === 1 && m[0].type === 'circle', t + ' trên đường tròn: bỏ');
      m = go([PL(0, [30, 0], [...c(0), ch(0, 90)], [...c(90)], [0, 30]), f(-30, 120)]); ok(m.filter((e) => e.type === 'pline').length === 2 && m.length === 3, t + ' phủ quá cạnh giữa: tách đa tuyến', JSON.stringify(m.map((e) => e.type)));
      m = go([U, { ...f(60, 150), ...(f === EL ? { c: P(0.001, 0) } : { ctrl: f(60, 150).ctrl.map((q) => P(q.x + 0.001, q.y)) }) }]); ok(m.length === 2, t + ' lệch 0,001: để nguyên');
      m = go([U, { ...f(60, 150), ...(f === EL ? { c: P(0.001, 0) } : { ctrl: f(60, 150).ctrl.map((q) => P(q.x + 0.001, q.y)) }) }], { tol: 0.01 }); ok(m.length === 1 && G.dist(m[0].pts[2], P(...c(150))) < 0.01, t + ' lệch 0,001, dung sai 0,01');
    }
    m = go([EL(0, 90, 0.5), SP(EL(60, 150, 0.5))]); ok(m.length === 1 && m[0].type === 'ellipse' && at(V.ePt(m[0], m[0].t1), P(10, 0)) && at(V.ePt(m[0], m[0].t2), V.ePt(EL(0, 0, 0.5), 150 * D2)), 'spline chồng cung elip dẹt: kéo dài cung elip');
    m = go([U, EL(0, 90, 0.99)]); ok(m.length === 2, 'cung elip dẹt: để nguyên'); m = go([U, SP(EL(0, 90, 0.999))]); ok(m.length === 2, 'spline hơi dẹt: để nguyên');
    m = go([PL(0, [0, 0], [10, 0], [10, 10]), SP({ type: 'line', p1: P(10, 5), p2: P(10, 20) })]); ok(m.length === 1 && end(m[0], [0, 0], [10, 20]), 'spline thẳng kéo dài cạnh thẳng'); m = go([SP({ type: 'line', p1: P(-5, 0), p2: P(5, 0) }), { type: 'line', ...A, p1: P(0, 0), p2: P(9, 0) }]); ok(m.length === 1 && m[0].type === 'line' && nr(G.dist(m[0].p1, m[0].p2), 14), 'spline thẳng với đoạn thẳng: ra đoạn thẳng');
    m = go([EL(0, 90), { ...EL(-30, 60), maj: P(...c(90)) }]); ok(m.length === 1 && m[0].type === 'ellipse' && at(V.ePt(m[0], m[0].t1), P(10, 0)) && at(V.ePt(m[0], m[0].t2), P(...c(150))), 'hai cung elip tròn trục lớn khác hướng: gộp');
    m = go([EL(0, 90), EL(60, 150)]); ok(m.length === 1 && m[0].type === 'ellipse', 'chỉ có cung elip: vẫn là cung elip'); { const S = SP(AR(0, 150)), [u, v] = V.sDom(S), h = (a, b) => ({ type: 'spline', ...A, ...V.subSpline(S, u + (v - u) * a, u + (v - u) * b) }); m = go([h(0, 0.7), h(0.4, 1)]); } ok(m.length === 1 && m[0].type === 'spline', 'chỉ có spline: vẫn là spline');
    { const d = new CAD.Doc(); CAD.curDoc = d; for (const e of [U, EL(60, 150), SP(AR(140, 200))]) d.add(E.clone(e)); run(d, '-OVERKILL', [[1, 2, 3], 'Done']); ok(d.model.length === 1 && end(d.model[0], [30, 0], c(200)), 'lệnh -OVERKILL: đa tuyến, cung elip, spline'); d.undo(); ok(d.model.length === 3 && d.model[2].type === 'spline' && d.model[2].ctrl.length > 2, 'hoàn tác'); }
    // Bản vẽ ngẫu nhiên: không mất nét, không thêm nét, không còn hai đường nằm trên nhau
    let sd = +process.env.CQ_SEED || 104; const rnd = () => (sd = (Math.imul(sd, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff, ri = (n) => Math.floor(rnd() * n); let lost = 0, extra = 0, left = 0, pair = 0, why = '', n0 = 0, n1 = 0, src = 0; const N = +process.env.CQ_N || 150;
    const flat = (e, n) => { if (e.type === 'pline') { const o = []; const k = e.pts.length; for (let i = 0; i < (e.closed ? k : k - 1); i++) { const a = e.pts[i], b = e.pts[(i + 1) % k]; o.push(...(a.b ? flat(E.explode({ type: 'pline', pts: [{ ...a }, { x: b.x, y: b.y, b: 0 }], closed: false })[0], n) : flat({ type: 'line', p1: a, p2: b }, n))); } return o; }
      const f = e.type === 'line' ? (t) => G.lerp(e.p1, e.p2, t) : e.type === 'circle' ? (t) => G.polar(e.c, t * 2 * Math.PI, e.r) : e.type === 'arc' ? (t) => G.polar(e.c, e.a1 + (G.normAng(e.a2 - e.a1) || 2 * Math.PI) * t, e.r) : e.type === 'ellipse' ? (t) => V.ePt(e, e.t1 + V.eSweep(e) * t) : (t) => { const [u, v] = V.sDom(e); return V.sPt(e, u + (v - u) * t); }; return Array.from({ length: n + 1 }, (_, i) => f(i / n)); };
    const segs = (L) => L.flatMap((e) => e.type === 'pline' ? e.pts.slice(0, e.closed ? undefined : -1).map((a, i) => ({ a, e: { type: 'pline', closed: false, pts: [{ ...a }, { ...e.pts[(i + 1) % e.pts.length], b: 0 }] } })).map((x) => flat(x.e, 400)) : [flat(e, 400)]), dq = (q, S) => { // khoảng cách tới các nét; đã sát (dưới 0,0004) thì khỏi tìm tiếp
      let r = Infinity; for (const s of S) for (let i = 0; i + 1 < s.length; i++) { const a = s[i], dx = s[i + 1].x - a.x, dy = s[i + 1].y - a.y, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / l)) : 0, d = Math.hypot(a.x + dx * t - q.x, a.y + dy * t - q.y); if (d < r) { r = d; if (r < 4e-4) return r; } } return r; };
    for (let t = 0; t < N; t++) {
      const cs = [P(0, 0), P(25, 0)], L = []; const one = () => { const q = cs[ri(2)], a = ri(12) * 30, w = 30 * (1 + ri(7)), k = ri(5), T = (e) => Object.assign(e, { c: P(q.x, q.y) }); if (k < 2) return T(AR(a, a + w)); if (k === 2) { const z = ri(12) * 30, e = T(EL(a, a + w)); e.maj = P(...c(z)); return e; } if (k === 3) return SP(T(AR(a, a + w)));
        const u = (g) => [q.x + c(g)[0], q.y + c(g)[1]], s = rnd() < 0.5 ? 1 : -1; const g0 = s > 0 ? a : a + w, g1 = s > 0 ? a + w : a; return PL(0, [q.x + 3 * (1 + ri(3)), 40], [...u(g0), ch(g0, g1)], u(g1), ...(rnd() < 0.5 ? [[q.x - 9, -40]] : [])); };
      const n = 2 + ri(5); for (let i = 0; i < n; i++) L.push(one()); n0 += n; const d = new CAD.Doc(); CAD.curDoc = d; L.forEach((e) => d.add(E.clone(e))); const o = { end: rnd() < 0.8 }; for (let k = 0; k < 4; k++) { const r = K.run([...d.model], o, d); if (!r.del.length && !r.set.length && !r.add.length) break; K.apply(d, r); } const M = d.model; n1 += M.length;
      const S0 = segs(L), S1 = segs(M), far = (L, S) => Math.max(...L.flatMap((e) => flat(e, 23)).map((q) => dq(q, S))); const x = far(L, S1), y = far(M, S0); if (!(x < 1e-3)) { lost++; why = why || `mất ${t} ${x}`; } if (!(y < 1e-3)) { extra++; why = why || `thừa ${t} ${y}`; }
      // độ dài phủ trên hai đường tròn phải bằng tổng độ dài: không còn chồng nhau
      for (const q of cs) { const on = S1.filter((s) => s.every((v) => Math.abs(G.dist(v, q) - 10) < 1e-5)), len = on.reduce((a, s) => a + s.slice(1).reduce((b, v, i) => b + G.dist(s[i], v), 0), 0), cell = new Set(); for (const s of on) for (let i = 0; i + 1 < s.length; i++) cell.add(Math.floor(G.normAng(Math.atan2((s[i].y + s[i + 1].y) / 2 - q.y, (s[i].x + s[i + 1].x) / 2 - q.x)) / D2 / 30)); src++; const sp = M.filter((e) => e.type === 'spline'); if (len > cell.size * 30 * D2 * 10 + 1e-2) { if (sp.length > 1) { const T = segs(M.filter((e) => e.type !== 'spline')).filter((s) => s.every((v) => Math.abs(G.dist(v, q) - 10) < 1e-5)), W = segs(sp).filter((s) => s.every((v) => Math.abs(G.dist(v, q) - 10) < 1e-5)); if (!W.some((s) => s.slice(1, -1).some((v) => dq(v, T) < 1e-4))) { pair++; continue; } } left++; why = why || `chồng ${t} ${len / D2 / 10} ${cell.size * 30}`; } }
    }
    ok(!lost && !extra && !left && n1 < n0 * 0.75, `OVERKILL ${N} bản vẽ ngẫu nhiên cung, cung elip, spline, đa tuyến: mất nét ${lost}, thừa nét ${extra}, còn chồng ${left}, cặp chỉ gồm spline ${pair} (${n0} → ${n1} đối tượng)`, why);
  }
  // 1.6.105: OVERKILL gộp các spline cùng nằm trên một đường tròn, elip nhưng khác tham số
  {
    console.log('— 1.6.105: OVERKILL spline cùng đường tròn, elip, khác tham số');
    const { G, E } = CAD, V = CAD.Curves, K = CAD.Overkill, P = (x, y) => ({ x, y }), D2 = Math.PI / 180, A = { layer: '0' }, at = (p, q, t = 1e-5) => G.dist(p, q) < t;
    const cv = (q, a, b, c = P(0, 0), R = 10, z = 0) => ({ type: 'ellipse', ...A, c, maj: P(R * Math.cos(z), R * Math.sin(z)), ratio: q, t1: a * D2, t2: b * D2 }), ar = (a, b, c = P(0, 0), R = 10) => ({ type: 'arc', ...A, c, r: R, a1: a * D2, a2: b * D2 });
    const rv = (s) => { const z = s.knots[0] + s.knots[s.knots.length - 1]; s.ctrl.reverse(); if (s.w) s.w.reverse(); s.knots = s.knots.map((x) => z - x).reverse(); return s; }, S = (e, x) => Object.assign({ type: 'spline', ...A }, V.toNurbs(e), x);
    const go = (L, o) => { const d = new CAD.Doc(); CAD.curDoc = d; L.forEach((e) => d.add(E.clone(e))); const ids = new Set(d.model.map((e) => e.id)); const r = K.run([...d.model], o, d); K.apply(d, r); go.keep = d.model.every((e) => ids.has(e.id)); return d.model; };
    const len = (f) => { let l = 0, p = f(0); for (let i = 1; i <= 2000; i++) { const r = f(i / 2000); l += G.dist(p, r); p = r; } return l; }, sf = (e) => { const [u, v] = V.sDom(e); return (k) => V.sPt(e, u + (v - u) * k); };
    const cov = (e, q, a, b, c, R, z) => { if (e.type !== 'spline' || e.maj || e.c) return false; const w = cv(q, a, b, c, R, z), g = (k) => V.ePt(w, w.t1 + (w.t2 - w.t1) * k), f = sf(e), l = len(g); return [[0, 1], [1, 0]].some(([i, j]) => at(f(i), g(0)) && at(f(j), g(1))) && Math.abs(len(f) / l - 1) < 1e-5; };
    let m;
    for (const [n, q, f] of [['cung tròn', 1, ar], ['elip', 0.45, (a, b) => cv(0.45, a, b)], ['elip lệch tâm, xoay', 0.7, (a, b) => cv(0.7, a, b, P(5e3, -8e3), 250, 0.6)]]) {
      const X = n.length > 9 ? [P(5e3, -8e3), 250, 0.6] : [];
      m = go([S(f(0, 100)), S(f(60, 170))]); ok(m.length === 1 && go.keep && cov(m[0], q, 0, 170, ...X), n + ': chồng một phần', JSON.stringify(m)); m = go([S(f(0, 100)), rv(S(f(60, 170)))]); ok(m.length === 1 && cov(m[0], q, 0, 170, ...X), n + ': ngược chiều');
      m = go([S(f(0, 70)), S(f(70, 170))]); ok(m.length === 1 && cov(m[0], q, 0, 170, ...X), n + ': nối tiếp'); m = go([S(f(0, 70)), S(f(70, 170))], { end: false }); ok(m.length === 2 && m.every((e) => e.type === 'spline'), n + ': tắt gộp nối tiếp'); m = go([S(f(0, 100)), S(f(60, 170))], { part: false }); ok(m.length === 2, n + ': tắt gộp chồng');
      m = go([S(f(0, 100)), S(f(60, 170)), S(f(150, 260)), S(f(20, 40))]); ok(m.length === 1 && cov(m[0], q, 0, 260, ...X), n + ': bốn spline'); m = go([S(f(0, 200)), S(f(150, 390))]); ok(m.length === 1 && m[0].type === 'spline' && at(sf(m[0])(0), sf(m[0])(1)), n + ': phủ kín vòng, chồng hai đầu'); m = go([S(f(0, 200)), S(f(200, 360))]); ok(m.length === 1 && cov(m[0], q, 0, 360, ...X), n + ': nối kín vòng');
      m = go([S(f(0, 70)), S(f(90, 170))]); ok(m.length === 2 && m.every((e) => e.type === 'spline'), n + ': rời nhau, để nguyên'); m = go([S(f(0, 100)), S(f(60, 170), { color: 1 })]); ok(m.length === 2, n + ': khác màu'); m = go([S(f(0, 100), { color: 3, lw: 0.5 }), S(f(60, 170), { color: 3, lw: 0.5 })]); ok(m.length === 1 && m[0].color === 3 && m[0].lw === 0.5, n + ': giữ màu, nét');
    }
    m = go([S(ar(0, 100)), S(cv(0.9, 0, 100))]); ok(m.length === 2, 'tròn và elip khác nhau: để nguyên'); m = go([S(ar(0, 100)), S(ar(60, 170, P(0.001, 0)))]); ok(m.length === 2, 'lệch 0,001: để nguyên'); m = go([S(ar(0, 100)), S(ar(60, 170, P(0.001, 0)))], { tol: 0.01 }); ok(m.length === 1 && m[0].type === 'spline', 'lệch 0,001, dung sai 0,01', JSON.stringify(m));
    { const s = S(ar(0, 150)), [u, v] = V.sDom(s), h = (a, b) => ({ type: 'spline', ...A, ...V.subSpline(s, u + (v - u) * a, u + (v - u) * b) }); m = go([h(0, 0.7), h(0.4, 1)]); ok(m.length === 1 && m[0].type === 'spline', 'cắt từ một spline: vẫn ghép thành spline'); }
    { const w = (d) => ({ type: 'spline', ...A, deg: 3, knots: [0, 0, 0, 0, 1, 1, 1, 1], ctrl: [P(d, 0), P(d + 3, 8), P(d + 6, -8), P(d + 9, 0)] }); m = go([w(0), w(9), w(4)]); ok(m.length === 3 && m.every((e) => e.type === 'spline'), 'spline tự do: để nguyên'); }
    { const d = new CAD.Doc(); CAD.curDoc = d; for (const e of [S(cv(0.5, 0, 90)), S(cv(0.5, 90, 200))]) d.add(e); run(d, '-OVERKILL', [[1, 2], 'Done']); ok(d.model.length === 1 && cov(d.model[0], 0.5, 0, 200), 'lệnh -OVERKILL'); d.undo(); ok(d.model.length === 2 && d.model.every((e) => e.type === 'spline' && e.ctrl.length > 2), 'hoàn tác'); }
    // Ngẫu nhiên: các spline khoảng 15° trên một đường tròn, elip bất kỳ; kết quả đối chiếu với phép hợp các khoảng
    let sd = +process.env.CQ_SEED || 105, bad = 0, why = '', n0 = 0, n1 = 0; const rnd = () => (sd = (Math.imul(sd, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff, ri = (n) => Math.floor(rnd() * n), N = +process.env.CQ_N || 300;
    for (let t = 0; t < N; t++) {
      const q = rnd() < 0.4 ? 1 : 0.2 + rnd() * 0.75, c = P((rnd() - 0.5) * 2e4, (rnd() - 0.5) * 2e4), R = 2 + rnd() * 300, z = rnd() * 6, L = [], I = [], n = 2 + ri(5); for (let i = 0; i < n; i++) { const a = ri(24), w = 2 + ri(9); I.push([a, w]); const s = S(cv(q, a * 15, (a + w) * 15, c, R, z)); L.push(rnd() < 0.5 ? rv(s) : s); }
      const d = new CAD.Doc(); CAD.curDoc = d; L.forEach((e) => d.add(e)); for (let k = 0; k < 4; k++) { const r = K.run([...d.model], {}, d); if (!r.del.length && !r.set.length && !r.add.length) break; K.apply(d, r); }
      const on = Array(24).fill(false); for (const [a, w] of I) for (let k = 0; k < w; k++) on[(a + k) % 24] = true; const runs = on.every(Boolean) ? 1 : on.filter((x, i) => x && !on[(i + 23) % 24]).length; n0 += n; n1 += d.model.length;
      const F = cv(q, 0, 0, c, R, z), pts = d.model.flatMap((e) => { const f = e.type === 'spline' ? (() => { const [u, v] = V.sDom(e); return (k) => V.sPt(e, u + (v - u) * k); })() : e.type === 'circle' ? (k) => G.polar(e.c, k * 2 * Math.PI, e.r) : e.type === 'arc' ? (k) => G.polar(e.c, e.a1 + G.normAng(e.a2 - e.a1) * k, e.r) : (k) => V.ePt(e, e.t1 + V.eSweep(e) * k); return Array.from({ length: 400 }, (_, k) => f((k + 0.5) / 400)); });
      const hit = Array(24).fill(false); let off = 0; for (const p of pts) { const x = p.x - c.x, y = p.y - c.y, a = (x * Math.cos(z) + y * Math.sin(z)) / R, b = (y * Math.cos(z) - x * Math.sin(z)) / R / q; off = Math.max(off, Math.abs(Math.hypot(a, b) - 1) * R); hit[Math.floor(G.normAng(Math.atan2(b, a)) / D2 / 15) % 24] = true; }
      if (d.model.length !== runs || off > 1e-5 || hit.some((x, i) => x !== on[i])) { bad++; why = why || JSON.stringify([t, q, R, I, d.model.length, runs, off]); }
    }
    ok(!bad, `${N} bộ spline ngẫu nhiên trên đường tròn, elip: sai ${bad} (${n0} → ${n1} đối tượng)`, why);
  }
  // 1.6.106: bảng tham số lọc, chia nhóm (lưu trong tệp); DCCONVERT nhận kích thước đo tới hình bên trong khối
  {
    console.log('— 1.6.106: lọc, nhóm tham số; đổi kích thước đo trong khối');
    const K = CAD.Cons, P = (x, y) => ({ x, y }), nr = (a, b, t) => Math.abs(a - b) < (t || 1e-6), ln = (a, b, c, e) => ({ type: 'line', layer: '0', p1: P(a, b), p2: P(c, e) }), D = (d, v) => d.add(Object.assign({ type: 'dim', layer: '0', txt: '' }, v));
    const mk = () => {
      const d = new CAD.Doc(); CAD.curDoc = d; d.blocks.B = { name: 'B', base: P(0, 0), ents: [ln(0, 0, 40, 0), ln(20, 0, 20, 30), { type: 'circle', layer: '0', c: P(20, 10), r: 6 }, { type: 'arc', layer: '0', c: P(40, 10), r: 5, a1: 0, a2: 2 }, { type: 'pline', layer: '0', closed: true, pts: [[0, 0], [10, 0], [10, 20], [0, 20]].map(([x, y]) => ({ x, y, b: 0 })) }] };
      const ins = (x, y) => d.add({ type: 'insert', layer: '0', name: 'B', p: P(x, y), rot: 0, sx: 1, sy: 1 }); return { d, a: ins(100, 100), b: ins(200, 130), l: d.add(ln(0, 0, 50, 0)), m: d.add(ln(300, 300, 340, 320)) };
    };
    { // kích thước giữa hình trong khối và hình ngoài, giữa hai khối, góc với cạnh trong khối
      const { d, a, b, l, m } = mk(), O = P(-100, 100), th = Math.atan2(20, 40);
      const z = [D(d, { dt: 'linear', p1: P(50, 0), p2: P(120, 110), p3: P(80, 80), rot: Math.PI / 2 }), D(d, { dt: 'aligned', p1: P(120, 110), p2: P(220, 140), p3: P(180, 80) }), D(d, { dt: 'angular', c: O, r: 50, a1: 0, a2: th, q1: P(140, 100), q2: P(340, 320) })], v = z.map((e) => E.dimValue(e));
      const in1 = D(d, { dt: 'radius', c: P(120, 110), r: 6, tp: P(126, 110) }), in2 = D(d, { dt: 'linear', p1: P(100, 100), p2: P(140, 100), p3: P(120, 80), rot: 0 }); d.clearUndo(); d.primeUndo();
      const t = run(d, 'DCCONVERT', [], [...z, in1, in2].map((e) => e.id)).join(' ');
      ok(/đổi 3 .*2 không/.test(t) && /bên trong một khối/.test(t) && d.cons.map((c) => c.k).join() === 'dv,da,an' && d.cons.every((c, i) => nr(c.v, v[i])), `DCCONVERT: hình trong khối: ${t}`);
      ok(d.cons[0].r[1][1] === 'n#2:o' && d.cons[1].r.map((r) => r[0]).join() === [a.id, b.id].join() && d.cons[2].r[0][1] === 'n#0:c', 'bám đúng tâm đường tròn, cạnh trong khối'); near(K.error(d), 0, 'hình vẫn thoả', 1e-6);
      ok(d.model.filter((e) => e.type === 'dim').length === 2, 'kích thước nằm trọn trong một khối giữ nguyên');
      const R = d.cp.vars.map((q) => ({ o: q.n, n: q.n, x: String(q.v), x0: String(q.v) })); R[0].x = '130'; const r = K.setParams(d, R); ok(!r.err && nr(K.partPos(d.get(a.id), 'n#2:o').y - K.partPos(d.get(l.id), 'b').y, 130, 1e-5) && nr(K.error(d), 0, 1e-5), `đổi giá trị: khối và hình ngoài dời theo ${r.err || ''}`);
      const q = new CAD.Doc(); CAD.DXF.load(q, CAD.DWG.write(d, { version: 'AC1032' })); ok(q.cons && q.cons.length === 3 && nr(K.error(q), 0, 1e-5), 'DWG: đọc lại đủ ba ràng buộc'); CAD.curDoc = d;
      run(d, 'DCCONVERT', ['Dimension', '*']); ok(!(d.cons || []).length && d.model.filter((e) => e.type === 'dim').length === 5, 'đổi ngược thành kích thước thường');
    }
    { // trùng chỗ thì lấy hình ngoài khối; khối xoay, phóng đều
      const { d, l } = mk(); const e = d.add({ type: 'insert', layer: '0', name: 'B', p: P(50, 0), rot: Math.PI / 2, sx: 2, sy: 2 }), z = D(d, { dt: 'aligned', p1: P(50, 0), p2: P(200, 130), p3: P(0, 50) }), c = K.fromDim(d, z); ok(c && c.r[0].join() === [l.id, 'b'].join(), 'trùng chỗ: ưu tiên hình ngoài khối');
      const w = D(d, { dt: 'radius', c: P(30, 40), r: 12, tp: P(42, 40) }), g = K.fromDim(d, w); ok(g && g.k === 'dr' && g.r[0][0] === e.id && nr(K.measure(g, K.finder(d, new Set([e.id]))), 12), 'bán kính trong khối xoay, phóng 2 lần');
    }
    { // lọc, chia nhóm
      const R = [{ n: 'Rong', x: '100', k: 'Kích thước ngang', grp: 'Khung' }, { n: 'Cao', x: 'rong/2', k: 'Kích thước đứng', grp: 'khung' }, { n: 'He', x: '1e3', k: 'Người dùng', user: true }, { n: 'Nhan', x: 'Rong', k: 'Chữ', t: 'text', user: true, grp: 'A2' }, { n: 'Dày', x: '3*4', k: 'Kích thước thẳng', grp: 'A10', on: true }];
      const f = (o) => K.paramView(R, o).map((g) => (g.g == null ? '' : g.g + ':') + g.rows.map((w) => w.n).join()).join('|');
      ok(f() === 'Rong,Cao,He,Nhan,Dày' && f({ by: 'grp' }) === 'A2:Nhan|A10:Dày|Khung:Rong,Cao|:He', `chia nhóm: ${f({ by: 'grp' })}`); ok(f({ q: 'day' }) === 'Dày' && f({ q: 'KHUNG rong' }) === 'Rong,Cao' && f({ q: 'dung' }) === 'Cao,He' && f({ q: 'zz' }) === '', 'tìm không phân biệt dấu, hoa thường');
      ok(f({ f: 'dim' }) === 'Rong,Cao,Dày' && f({ f: 'user' }) === 'He,Nhan' && f({ f: 'expr' }) === 'Cao,Dày' && f({ f: 'used' }) === 'Rong' && f({ f: 'on' }) === 'Dày', 'các bộ lọc'); R[2].fresh = true; ok(f({ f: 'dim', q: 'zz' }) === 'He', 'dòng vừa thêm luôn hiện'); ok(f({ by: 'kind', f: 'dim', q: 'cao' }) === 'Kích thước đứng:Cao|Người dùng:He', 'chia theo loại');
    }
    { // nhóm lưu trong tệp, đi theo đổi tên, chép, dòng lệnh
      const { d } = mk(), x = d.add(ln(0, 500, 100, 500)), y = d.add(ln(0, 600, 0, 650)); K.addDim(d, { k: 'dh', r: [[x.id, 'a'], [x.id, 'b']] }, { n: 'Rộng' }); K.addDim(d, { k: 'dv', r: [[y.id, 'a'], [y.id, 'b']] }, { n: 'Cao' }); d.clearUndo(); d.primeUndo();
      const rows = () => d.cp.vars.map((q) => ({ o: q.n, n: q.n, x: String(q.v), x0: String(q.v) })), g = (q) => (q.cp ? q.cp.vars.map((v) => v.n + '=' + (v.grp || '')).join() : ''); const R = rows(); R[0].grp = '  Khung chính ế '; R[1].grp = ''; ok(!K.setParams(d, R).err && g(d) === 'Rộng=Khung chính ế,Cao=', `đặt nhóm: ${g(d)}`);
      const S = rows(); S[0].n = 'Dài'; ok(!K.setParams(d, S).err && g(d) === 'Dài=Khung chính ế,Cao=', 'đổi tên giữ nhóm'); run(d, '-PARAMETERS', ['Cao', 'grOup', 'Phụ']); ok(g(d) === 'Dài=Khung chính ế,Cao=Phụ', `-PARAMETERS grOup: ${g(d)}`);
      for (const v of ['AC1015', 'AC1018', 'AC1024', 'AC1027', 'AC1032']) { const q = new CAD.Doc(); CAD.DXF.load(q, CAD.DWG.write(d, { version: v })); ok(g(q) === g(d), `${v}: giữ nhóm: ${g(q)}`); }
      { const q = new CAD.Doc(); CAD.DXF.load(q, CAD.DXF.save2018(d)); ok(g(q) === g(d), `DXF: giữ nhóm: ${g(q)}`); } CAD.curDoc = d;
      run(d, 'COPY', [P(0, 0), P(0, 50), null], [x.id]); ok(d.cp.vars.length === 3 && d.cp.vars[2].grp === 'Khung chính ế', 'chép hình: tham số mới cùng nhóm'); run(d, '-PARAMETERS', ['Cao', 'grOup', '.']); ok(!d.cp.vars.some((v) => 'grp' in v && v.n === 'Cao'), 'dấu chấm: bỏ nhóm');
      ok(!CAD.DXF.save2018(mk().d).includes('CADIQQ_PARGROUPS'), 'không có nhóm thì không ghi thêm gì');
    }
    { // tham số của khối
      const { d } = mk(); run(d, 'BEDIT', ['B']); if (!d.edit) ok(false, 'mở BEDIT'); else {
        const e = d.model[0]; K.addDim(d, { k: 'da', r: [[e.id, 'a'], [e.id, 'b']] }, { n: 'L1' }); const R = [{ o: 'L1', n: 'L1', x: '40', x0: '40', on: true, grp: 'Thân' }]; ok(!K.setParams(d, R).err, 'BEDIT: đặt nhóm'); run(d, 'BCLOSE', ['Save']); const v = (q) => { const b = q.blocks.B; return b.dyn && b.dyn.cp && b.dyn.cp.vars[0].grp; };
        ok(v(d) === 'Thân', `khối giữ nhóm: ${v(d)}`); for (const w of ['AC1015', 'AC1032']) { const q = new CAD.Doc(); CAD.DXF.load(q, CAD.DWG.write(d, { version: w })); ok(v(q) === 'Thân', `${w}: nhóm của tham số khối: ${v(q)}`); }
      }
    }
    CAD.curDoc = null;
  }
  // 1.6.107: ràng buộc bám được hình trong khối lồng nhiều tầng (khoá là đường dẫn 'khoá/khoá')
  {
    console.log('— 1.6.107: ràng buộc với hình trong khối lồng nhiều tầng');
    const K = CAD.Cons, P = (x, y) => ({ x, y }), nr = (a, b, t) => Math.abs(a - b) < (t || 1e-6), ln = (a, b, c, e) => ({ type: 'line', layer: '0', p1: P(a, b), p2: P(c, e) }), I = (n, x, y, r, sx, sy, o) => Object.assign({ type: 'insert', layer: '0', name: n, p: P(x, y), rot: r || 0, sx: sx || 1, sy: sy || sx || 1 }, o);
    const mk = (o = {}) => { // A ⊃ B ⊃ C, C đứng hai lần trong B
      const d = new CAD.Doc(); CAD.curDoc = d; d.blocks.C = { name: 'C', base: P(1, 2), ents: [ln(0, 0, 40, 0), { type: 'circle', layer: '0', c: P(20, 10), r: 6 }, { type: 'pline', layer: '0', closed: true, pts: [[50, 0], [60, 0], [60, 20], [50, 20]].map(([x, y]) => ({ x, y, b: 0 })) }] };
      d.blocks.B = { name: 'B', base: P(0, 0), ents: [ln(-10, -10, -10, 60), I('C', 0, 40, o.r2, o.s2, o.t2), I('C', 0, 90)] }; d.blocks.A = { name: 'A', base: P(3, 0), ents: [I('B', 5, 0, o.r1, o.s1)] };
      return { d, a: d.add(I('A', 400, 100, o.r0, o.s0)), l: d.add(ln(0, 0, 50, 0)), m: d.add(ln(300, 500, 340, 520)) };
    };
    const at = (d, r) => K.partPos(d.get(r[0]), r[1]);
    for (const [t, o] of [['thẳng', {}], ['xoay, phóng', { r0: 0.4, r1: 1.1, s1: 2, r2: -0.3, s2: 0.5 }], ['lật', { r0: 2, s0: -1, r1: 0.7, r2: 0.2, s2: 1.5, t2: -1.5 }], ['phóng lệch', { r1: 0.5, s1: 1.3, r2: 0, s2: 2, t2: 0.7 }]]) {
      const { d, a } = mk(o); K.use(d); const N = K.nestOf(a), L = N.keys(), kids = CAD.Blocks.expand(a, d), c = kids.filter((x) => x.type === 'circle' || x.type === 'ellipse').map((x) => x.c), ks = L.filter((k) => k.endsWith('#1') && k.split('/').length === 3);
      ok(L.length === 7 && ks.length === 2 && ks.every((k, i) => nr(G.dist(N.get(k).c, c[i]), 0) && N.get(k).type === kids.filter((x) => x.type === 'circle' || x.type === 'ellipse')[i].type), `${t}: tâm trong khối lồng khớp hình bung (${L.length} hình)`);
      const lines = kids.filter((x) => x.type === 'line'); ok(L.filter((k) => N.get(k).type === 'line').every((k) => { const w = N.get(k); return lines.some((z) => nr(G.dist(z.p1, w.p1), 0) && nr(G.dist(z.p2, w.p2), 0)); }), `${t}: đoạn thẳng khớp`);
      const p = K.pointRef(a, P(c[1].x + 0.01, c[1].y)); ok(p[1] === `n${ks[1]}:o` && nr(G.dist(at(d, p), c[1]), 0), `${t}: bấm gần tâm chọn đúng: ${p}`); const q = K.curveRef(a, G.mid(lines[1].p1, lines[1].p2), 'line'); ok(q && q[1].split('/').length === 3, `${t}: chọn đúng cạnh: ${q}`);
    }
    const full = (d) => { const L = (d.cons || []).map((c) => c.k + (c.v == null ? '' : (+c.v).toFixed(4)) + ' ' + c.r.map((r) => { const e = K.finder(d, new Set([r[0]])).get(r[0]), p = K.isPart(r[1]) ? K.partPos(e, r[1]) : G.mid(...K.segOf(e, r[1])); return p.x.toFixed(3) + ',' + p.y.toFixed(3); }).join(' ')); return L.sort().join('|'); };
    const build = (o) => {
      const q = mk(o), { d, a, l, m } = q, N = (K.use(d), K.nestOf(a)), c = N.get('#0/#1/#1').c, s = N.get('#0/#2/#0'), v = N.get('#0/#1/#2').pts[2]; run(d, 'DCCONVERT', [], [d.add({ type: 'dim', layer: '0', txt: '', dt: 'aligned', p1: P(50, 0), p2: P(c.x, c.y), p3: P(200, 90) }).id, d.add({ type: 'dim', layer: '0', txt: '', dt: 'linear', p1: P(300, 500), p2: P(v.x, v.y), p3: P(200, 90), rot: 0 }).id]);
      q.e = K.add(d, { k: 'par', r: [[a.id, 'n#0/#2/#0:c'], [m.id, 'c']] }); q.s = s; return q;
    };
    for (const o of [{}, { r0: 0.4, r1: 1.1, s1: 2, r2: -0.3, s2: 0.5 }]) {
      const { d, a, l, m, e } = build(o); ok(!e && d.cons.length === 3 && d.cons.map((c) => c.k).join() === 'da,dh,par' && d.cons[0].r[1][1] === 'n#0/#1/#1:o' && d.cons[1].r[1][1] === 'n#0/#1/#2:v2', `đặt ba ràng buộc tới tầng thứ ba: ${e || ''}`); near(K.error(d), 0, 'hình thoả ràng buộc', 1e-6);
      const w = K.segOf(a, 'n#0/#2/#0:c'), z = K.segOf(m, 'c'); ok(nr(Math.sin(G.ang(...w) - G.ang(...z)), 0), 'cạnh trong khối lồng song song với đoạn ngoài');
      const R = d.cp.vars.map((q) => ({ o: q.n, n: q.n, x: String(q.v), x0: String(q.v) })); R[0].x = '500'; const r = K.setParams(d, R); ok(!r.err && nr(G.dist(at(d, [l.id, 'b']), at(d, [a.id, 'n#0/#1/#1:o'])), 500, 1e-5), `đổi giá trị: hình dời đúng ${r.err || ''}`);
      const f0 = full(d); for (const v of ['AC1015', 'AC1018', 'AC1024', 'AC1027', 'AC1032']) { const q = new CAD.Doc(); CAD.DXF.load(q, CAD.DWG.write(d, { version: v })); CAD.curDoc = q; K.use(q); ok(full(q) === f0, `${v}: đọc lại đủ, đúng chỗ`); if (full(q) !== f0) console.log(f0, '\n', full(q)); CAD.curDoc = d; } { const q = new CAD.Doc(); CAD.DXF.load(q, CAD.DXF.save2018(d)); CAD.curDoc = q; K.use(q); ok(full(q) === f0, 'DXF: đọc lại đủ, đúng chỗ'); CAD.curDoc = d; }
    }
    { // sửa khối trong cùng: tham chiếu giữ ràng buộc theo hình mới
      const { d, a, l } = build({}); const n = d.cons.length; d.blocks.C.ents = d.blocks.C.ents.map((x) => (x.type === 'circle' ? Object.assign({}, x, { c: P(25, 15) }) : x)); d.blockVer = (d.blockVer || 0) + 1; const lost = K.refresh(d); near(K.error(d), 0, `sửa khối trong cùng: giải lại, bỏ ${lost}`, 1e-6); ok(d.cons.length === n - lost && lost === 0, 'không mất ràng buộc');
    }
    { // khối động nằm trong khối thường, có giá trị riêng
      const { d, a, l } = mk(); d.blocks.D = { name: 'D', base: P(0, 0), ents: [Object.assign(ln(0, 0, 30, 0), { bk: 'k1' }), Object.assign({ type: 'circle', layer: '0', c: P(30, 0), r: 4 }, { bk: 'k2' })], dyn: { stretch: { p1: P(0, 0), p2: P(30, 0), frame: [P(20, -20), P(60, 20)] } } };
      d.blocks.B.ents.push(I('D', 0, 150, 0, 1, 1, { dyn: { dist: 45 } })); d.blockVer = (d.blockVer || 0) + 1; K.use(d); const w = K.nestOf(a).get('#0/#3/k2'); ok(w && CAD.Blocks.expand(a, d).some((x) => x.type === 'circle' && nr(G.dist(x.c, w.c), 0) && nr(x.r, 4)), 'khối động lồng bên trong: đúng hình đang kéo giãn');
      ok(!K.add(d, { k: 'co', r: [[a.id, 'n#0/#3/k2:o'], [l.id, 'b']] }), 'trùng điểm với tâm trong khối động lồng'); const f0 = full(d); for (const v of ['AC1018', 'AC1032']) { const q = new CAD.Doc(); CAD.DXF.load(q, CAD.DWG.write(d, { version: v })); CAD.curDoc = q; K.use(q); ok(full(q) === f0, `${v}: khối động lồng: ${full(q)}`); CAD.curDoc = d; }
    }
    { // lệnh GCPARALLEL bấm thẳng lên nét của khối lồng
      const { d, a, m } = mk(); run(d, 'GCPARALLEL', [{ e: a, pt: P(415, 189) }, { e: m, pt: P(320, 510) }]); const c = (d.cons || [])[0]; ok(c && c.k === 'par' && c.r[0][1] === 'n#0/#2/#0:c' && nr(d.get(m.id).p1.y, d.get(m.id).p2.y), `GCPARALLEL: ${c && c.r}`);
    }
    { // ma trận của tham chiếu ghi trong nhóm: AutoCAD dựng lại điểm chèn, tỉ lệ từ đó (đã đối chiếu AutoCAD 2027)
      const { d, a, m } = mk({ r0: 0.4, s0: -1.5 }); d.blocks.A.base = P(3, 7); K.use(d); const N = K.toNative([{ k: 'par', r: [[a.id, 'n#0/#2/#0:c'], [m.id, 'c']] }], K.finder(d, new Set([a.id, m.id]))), g = N.nodes.find((q) => q && q.cl === 'AcConstrainedRigidSet').g.slice(4), M = CAD.Blocks.insMatrix(a, d.blocks.A), v = (i) => g[2 * i + 1];
      ok([[0, 0], [1, 4], [2, 1], [3, 5], [4, 3], [5, 7]].every(([i, j]) => nr(M[i], v(j))), 'tập cứng: ma trận đủ điểm gốc, góc, tỉ lệ của khối');
    }
    { // quá nhiều hình: chỉ xét tầng ngoài, vẫn chạy nhanh
      const { d, a } = mk(); d.blocks.C.ents = Array.from({ length: 6000 }, (_, i) => ln(i, 0, i, 5)); d.blocks.A.ents.push(ln(0, 0, 1, 1)); d.blockVer = 1; K.use(d); ok(K.nestOf(a).keys().join() === '#1', 'trên 5000 hình: chỉ tầng ngoài');
    }
    CAD.curDoc = null;
  }
  // 1.6.108: OVERKILL ghép các spline thẳng cùng một đường nhưng khác tham số
  {
    console.log('— 1.6.108: OVERKILL spline thẳng, khác tham số');
    const { G, E } = CAD, V = CAD.Curves, K = CAD.Overkill, P = (x, y) => ({ x, y }), A = { layer: '0' }, at = (p, q, t = 1e-5) => G.dist(p, q) < t;
    const mk = (f, x) => (l, y) => ({ type: 'spline', ...A, deg: 3, knots: [0, 0, 0, 0, 1, 1, 1, 1], ctrl: l.map((v) => f(v)), ...x, ...y }), X = mk((v) => P(v, 0)), sf = (e) => { const [u, v] = V.sDom(e); return (k) => V.sPt(e, u + (v - u) * k); };
    const go = (L, o) => { const d = new CAD.Doc(); CAD.curDoc = d; L.forEach((e) => d.add(E.clone(e))); const ids = new Set(d.model.map((e) => e.id)); K.apply(d, K.run([...d.model], o, d)); go.keep = d.model.every((e) => ids.has(e.id)); return d.model; };
    const is = (e, a, b) => { if (e.type !== 'spline' || e.p1) return false; const f = sf(e), [p, q] = at(f(0), a) ? [a, b] : [b, a]; let t = -1; return at(f(0), p) && at(f(1), q) && Array.from({ length: 101 }, (_, i) => f(i / 100)).every((r) => { const s = G.dist(r, p), ok = Math.abs(G.dist(r, p) + G.dist(r, q) - G.dist(p, q)) < 1e-6 && s >= t; t = s; return ok; }); };
    const U = [0, 0.5, 2, 3], W = [3, 3.4, 8, 9]; let m;
    for (const [n, f] of [['ngang', (v) => P(v, 0)], ['đứng', (v) => P(-7, v)], ['xiên, toạ độ lớn', (v) => P(5e4 + v * 0.6, -8e4 + v * 0.8)]]) {
      const S = mk(f), s = [f(0), f(9)];
      m = go([S(U), S(W)]); ok(m.length === 1 && go.keep && is(m[0], ...s), n + ': nối tiếp', JSON.stringify(m)); m = go([S(U), S([...W].reverse())]); ok(m.length === 1 && is(m[0], ...s), n + ': ngược chiều'); m = go([S([0, 0.5, 4, 5]), S(W)]); ok(m.length === 1 && is(m[0], ...s), n + ': chồng một phần');
      m = go([S(U), S([6, 6.1, 8.5, 9]), S([3, 3.9, 4, 6])]); ok(m.length === 1 && is(m[0], ...s), n + ': ba spline'); m = go([S([0, 5, 6, 9]), S([2, 2.1, 4, 5])]); ok(m.length === 1 && is(m[0], ...s), n + ': nằm trọn');
    }
    m = go([X(U), X(W)], { end: false }); ok(m.length === 2 && m.every((e) => e.type === 'spline'), 'tắt gộp nối tiếp: để nguyên'); m = go([X(U), X([3.5, 4, 8, 9])]); ok(m.length === 2, 'rời nhau: để nguyên'); m = go([X(U), X(W, { color: 1 })]); ok(m.length === 2, 'khác màu: để nguyên');
    m = go([X(U, { color: 3, lw: 0.5 }), X(W, { color: 3, lw: 0.5 })]); ok(m.length === 1 && m[0].color === 3 && m[0].lw === 0.5, 'giữ màu, nét'); m = go([X(U), X(W, { w: [1, 2, 3, 1] })]); ok(m.length === 1 && is(m[0], P(0, 0), P(9, 0)), 'có trọng số'); m = go([X(U), X([3, 9], { deg: 1, knots: [0, 0, 5, 5] })]); ok(m.length === 1 && is(m[0], P(0, 0), P(9, 0)), 'khác bậc');
    m = go([X(U), mk((v) => P(3 + (v - 3) * 0.999, (v - 3) * 0.04))(W)]); ok(m.length === 2, 'lệch hướng: để nguyên'); m = go([X(U), mk((v) => P(v, v > 3 && v < 9 ? 0.02 : 0))(W)]); ok(m.length === 2, 'spline hơi cong: để nguyên'); m = go([X(U), X([3, 14, 9, 9])]); ok(m.length === 2, 'spline có chỗ quay lại: để nguyên');
    m = go([X(U), mk((v) => P(v, 0.004))(W)]); ok(m.length === 2, 'lệch 0,004: để nguyên'); m = go([X(U), mk((v) => P(v, 0.004))(W)], { tol: 0.01 }); ok(m.length === 1 && m[0].type === 'spline', 'lệch 0,004, dung sai 0,01');
    { const T = V.toNurbs({ type: 'arc', c: P(9, 5), r: 5, a1: 1.5 * Math.PI, a2: 0 }), T2 = V.toNurbs({ type: 'arc', c: P(9, 5), r: 5, a1: 0, a2: 1 }); m = go([X(U), X(W), { type: 'spline', ...A, ...T }, { type: 'spline', ...A, ...T2 }]); ok(m.length === 2 && m.some((e) => is(e, P(0, 0), P(9, 0))), 'thẳng và tròn tiếp xúc: gộp riêng từng đường', JSON.stringify(m)); }
    { const d = new CAD.Doc(); CAD.curDoc = d; const a = d.add(X(U)), b = d.add(X(W)), h = JSON.stringify(b); d.add({ type: 'hatch', ...A, pat: 'SOLID', loops: [], assoc: { src: [b.id] } }); const r = K.run(d.model.filter((e) => e.type === 'spline'), {}, d); ok(!r.del.length && !r.set.length && JSON.stringify(d.get(b.id)) === h && d.get(a.id), 'spline đang là biên mặt cắt: giữ nguyên', JSON.stringify(r)); }
    { const d = new CAD.Doc(); CAD.curDoc = d; d.add(X(U)); d.add(X(W)); run(d, '-OVERKILL', [[1, 2], 'Done']); ok(d.model.length === 1 && is(d.model[0], P(0, 0), P(9, 0)), 'lệnh -OVERKILL'); d.undo(); ok(d.model.length === 2 && d.model.every((e) => e.type === 'spline' && e.ctrl.length === 4), 'hoàn tác'); }
    // Ngẫu nhiên: các spline trên một đường thẳng bất kỳ, bậc, nút, trọng số, chiều khác nhau; kết quả sau một lần chạy đối chiếu với phép hợp các khoảng
    let sd = +process.env.CQ_SEED || 108, bad = 0, why = '', n0 = 0, n1 = 0; const rnd = () => (sd = (Math.imul(sd, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff, ri = (n) => Math.floor(rnd() * n), N = +process.env.CQ_N || 400;
    for (let t = 0; t < N; t++) {
      const o = P((rnd() - 0.5) * 2e4, (rnd() - 0.5) * 2e4), z = rnd() * 6.3, R = 0.5 + rnd() * 40, on = Array(24).fill(false), L = [], n = 2 + ri(6);
      for (let i = 0; i < n; i++) {
        const a = ri(20), w = 1 + ri(4), deg = 1 + ri(4), c = deg + 1 + ri(4), l = Array.from({ length: c }, () => rnd()).sort((x, y) => x - y), kn = Array.from({ length: c - deg - 1 }, () => 0.05 + rnd() * 0.9).sort((x, y) => x - y); l[0] = 0; l[c - 1] = 1; if (rnd() < 0.5) l.reverse(); for (let k = a; k < a + w; k++) on[k] = true;
        L.push({ type: 'spline', ...A, deg, knots: [...Array(deg + 1).fill(0), ...kn, ...Array(deg + 1).fill(1)], ctrl: l.map((v) => G.polar(o, z, (a + v * w) * R)), ...(rnd() < 0.3 ? { w: l.map(() => 0.5 + rnd() * 2) } : {}) });
      }
      const runs = on.map((x, i) => (x && !on[i - 1] ? [i, on.indexOf(false, i) < 0 ? 24 : on.indexOf(false, i)] : null)).filter(Boolean), M = go(L); n0 += n; n1 += M.length;
      if (M.length !== runs.length || !runs.every(([a, b]) => M.some((e) => is(e, G.polar(o, z, a * R), G.polar(o, z, b * R))))) { bad++; why = why || JSON.stringify([t, runs, M.length, L]); }
    }
    ok(!bad, `${N} bộ spline thẳng ngẫu nhiên: sai ${bad} (${n0} → ${n1} đối tượng)`, why);
  }
  // 1.6.109: OVERKILL gộp hết trong một lần khi spline, cung elip chỉ chạm đoạn thẳng, cung qua một spline khác
  {
    console.log('— 1.6.109: OVERKILL chuỗi spline chạm nhau, gộp trong một lần');
    const { G, E } = CAD, V = CAD.Curves, K = CAD.Overkill, P = (x, y) => ({ x, y }), D2 = Math.PI / 180, A = { layer: '0' }, at = (p, q, t = 1e-5) => G.dist(p, q) < t, on = (p, q, a, b) => (at(p, a) && at(q, b)) || (at(p, b) && at(q, a));
    const LN = (a, b, y = 0) => ({ type: 'line', ...A, p1: P(a, y), p2: P(b, y) }), S = (a, b, x) => ({ type: 'spline', ...A, deg: 3, knots: [0, 0, 0, 0, 1, 1, 1, 1], ctrl: [a, a + (b - a) * 0.1, a + (b - a) * 0.7, b].map((v) => P(v, 0)), ...x });
    const ar = (a, b) => ({ type: 'arc', ...A, c: P(0, 0), r: 10, a1: a * D2, a2: b * D2 }), el = (a, b, z = 0) => ({ type: 'ellipse', ...A, c: P(0, 0), maj: P(10 * Math.cos(z * D2), 10 * Math.sin(z * D2)), ratio: 1, t1: (a - z) * D2, t2: (b - z) * D2 }), sa = (a, b, q = 1) => ({ type: 'spline', ...A, ...V.toNurbs({ ...el(a, b), ratio: q }) }), c = (a) => G.polar(P(0, 0), a * D2, 10);
    const go = (L, o) => { const d = new CAD.Doc(); CAD.curDoc = d; L.forEach((e) => d.add(E.clone(e))); K.apply(d, K.run([...d.model], o, d)); return d.model; }, line = (m, a, b) => m.length === 1 && m[0].type === 'line' && on(m[0].p1, m[0].p2, P(a, 0), P(b, 0)), arc = (m, a, b) => m.length === 1 && m[0].type === 'arc' && at(G.polar(m[0].c, m[0].a1, m[0].r), c(a)) && at(G.polar(m[0].c, m[0].a2, m[0].r), c(b));
    let m = go([LN(0, 3), S(3, 6), S(6, 9)]); ok(line(m, 0, 9), 'đoạn, spline, spline nối tiếp: một đoạn thẳng', JSON.stringify(m)); m = go([S(12, 15), S(9, 6), S(6, 3), S(9, 12), LN(0, 3)]); ok(line(m, 0, 15), 'chuỗi bốn spline, vẽ ngược thứ tự'); m = go([LN(0, 3), S(2, 6), S(5, 9), S(8, 14)]); ok(line(m, 0, 14), 'chồng một phần theo chuỗi');
    m = go([LN(0, 3), S(3, 6), S(6, 9), LN(9, 12)]); ok(line(m, 0, 12), 'hai đoạn thẳng nối qua hai spline'); m = go([LN(0, 3), S(2, 6), S(6, 9)], { end: false }); ok(m.length === 2 && m.some((e) => e.type === 'line' && at(e.p2, P(6, 0))) && m.some((e) => e.type === 'spline'), 'tắt gộp nối tiếp: chỉ gộp phần chồng', JSON.stringify(m));
    m = go([LN(0, 3), S(3, 6), S(6.5, 9)]); ok(m.length === 2 && m.some((e) => e.type === 'spline'), 'spline rời: để nguyên'); m = go([LN(0, 3), S(3, 6), S(6, 9, { color: 1 })]); ok(m.length === 2 && m.some((e) => e.type === 'spline' && e.color === 1), 'spline khác màu: để nguyên');
    m = go([ar(0, 50), sa(50, 90), sa(90, 170)]); ok(arc(m, 0, 170), 'cung, spline, spline'); m = go([sa(150, 230), sa(80, 160), ar(0, 90)]); ok(arc(m, 0, 230), 'cung chồng chuỗi spline'); m = go([ar(0, 50), el(50, 90), sa(90, 170), el(170, 220, 40)]); ok(arc(m, 0, 220), 'cung, cung elip tròn, spline, cung elip tròn', JSON.stringify(m)); m = go([ar(0, 50), sa(50, 90), el(90, 170)]); ok(arc(m, 0, 170), 'cung elip tròn chạm cung qua spline');
    m = go([ar(0, 100), sa(100, 200), sa(200, 300), sa(300, 360)]); ok(m.length === 1 && m[0].type === 'circle', 'chuỗi khép kín: ra đường tròn', JSON.stringify(m)); m = go([el(0, 50), sa(50, 90), sa(90, 170)]); ok(m.length === 1 && m[0].type === 'ellipse', 'cung elip tròn, không có cung: vẫn là cung elip'); m = go([{ ...el(0, 50), ratio: 0.5 }, sa(50, 90, 0.5), sa(90, 170, 0.5)]); ok(m.length === 1 && m[0].type === 'ellipse' && at(V.ePt(m[0], m[0].t2), P(c(170).x, c(170).y / 2)), 'cung elip dẹt, spline, spline');
    m = go([{ type: 'pline', ...A, closed: false, pts: [P(-5, 8), P(0, 0), P(3, 0)] }, S(3, 6), S(6, 9)]); ok(m.length === 1 && m[0].type === 'pline' && m[0].pts.length === 3 && on(m[0].pts[0], m[0].pts[2], P(-5, 8), P(9, 0)), 'đa tuyến, spline, spline: kéo dài cạnh cuối'); m = go([{ type: 'pline', ...A, closed: false, pts: [P(0, 0), P(3, 0), P(3, 5)] }, S(3, 6), S(6, 9)]); ok(m.length === 2 && m.some((e) => e.type === 'spline') && m.some((e) => e.type === 'pline'), 'chỉ chạm đỉnh giữa của đa tuyến: spline ghép với nhau, đa tuyến giữ nguyên', JSON.stringify(m));
    m = go([LN(0, 3), S(3, 6), { type: 'spline', ...A, ...V.toNurbs({ type: 'arc', c: P(6, 5), r: 5, a1: 1.5 * Math.PI, a2: 0 }) }]); ok(m.length === 2 && m.some((e) => line([e], 0, 6)) && m.some((e) => e.type === 'spline'), 'spline cong nối tiếp: chỉ gộp phần thẳng');
    { const d = new CAD.Doc(); CAD.curDoc = d; const a = d.add(LN(0, 3)); d.add(S(2, 6)); d.add(S(6, 9)); d.add({ type: 'hatch', ...A, pat: 'SOLID', loops: [], assoc: { src: [a.id] } }); K.apply(d, K.run(d.model.filter((e) => e.type !== 'hatch'), {}, d)); const r = d.model.filter((e) => e.type !== 'hatch'); ok(r.length === 2 && line([r.find((e) => e.type === 'line')], 0, 3) && r.some((e) => e.type === 'spline'), 'đoạn đang là biên mặt cắt: giữ nguyên, spline vẫn ghép thành spline', JSON.stringify(r)); }
    { const d = new CAD.Doc(); CAD.curDoc = d; for (const e of [LN(0, 3), S(3, 6), S(6, 9)]) d.add(e); run(d, '-OVERKILL', [[1, 2, 3], 'Done']); ok(line(d.model, 0, 9), 'lệnh -OVERKILL'); d.undo(); ok(d.model.length === 3 && d.model[2].type === 'spline', 'hoàn tác'); }
    { const L = []; for (let i = 3000; i > 0; i--) L.push(S(i, i + 1)); L.push(LN(0, 1)); m = go(L); ok(line(m, 0, 3001), 'chuỗi 3.000 spline vẽ ngược thứ tự', m.length); }
    // Ngẫu nhiên: đường thẳng hoặc đường tròn chia 24 ô; sau một lần chạy mỗi dải liền nhau phải còn đúng một đối tượng, loại theo đường gốc có trong dải (đối tượng có sẵn phủ trọn dải thì được giữ nguyên)
    let sd = +process.env.CQ_SEED || 109, bad = 0, why = '', n0 = 0, n1 = 0; const rnd = () => (sd = (Math.imul(sd, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff, ri = (n) => Math.floor(rnd() * n), N = +process.env.CQ_N || 500;
    for (let t = 0; t < N; t++) {
      const ring = rnd() < 0.6, L = [], I = [], n = 3 + ri(7); for (let i = 0; i < n; i++) { const a = ri(ring ? 24 : 20), w = 1 + ri(4), k = rnd(), T = k < 0.2 ? 'g' : k < 0.4 && ring ? 'e' : 's'; I.push([a, w, T]); L.push(ring ? (T === 'g' ? ar : T === 'e' ? (x, y) => el(x, y, ri(360)) : sa)(a * 15, (a + w) * 15) : T === 'g' ? LN(a, a + w) : rnd() < 0.5 ? S(a, a + w) : S(a + w, a)); }
      const cell = Array(24).fill(false); for (const [a, w] of I) for (let k = 0; k < w; k++) cell[(a + k) % 24] = true; const full = cell.every(Boolean), st = full ? [0] : cell.map((x, i) => (x && !(ring ? cell[(i + 23) % 24] : cell[i - 1]) ? i : -1)).filter((i) => i >= 0), M = go(L); n0 += n; n1 += M.length;
      const want = st.map((s) => { let w = 0; while (w < 24 && cell[(s + w) % 24] && (ring || s + w < 24)) w++; const T = I.filter(([a]) => full || (a - s + 24) % 24 < w).map((x) => x[2]); return { s, w, k: T.includes('g') ? 'g' : T.includes('e') ? 'e' : 's' }; });
      const fits = (e, { s, w, k }) => { const f = e.type === 'line' ? (x) => G.lerp(e.p1, e.p2, x) : e.type === 'arc' ? (x) => G.polar(e.c, e.a1 + G.normAng(e.a2 - e.a1) * x, e.r) : e.type === 'circle' ? (x) => G.polar(e.c, x * 2 * Math.PI, e.r) : e.type === 'ellipse' ? (x) => V.ePt(e, e.t1 + V.eSweep(e) * x) : (() => { const [u, v] = V.sDom(e); return (x) => V.sPt(e, u + (v - u) * x); })();
        const own = I.some(([a, n, T]) => a === s && n === w && { s: 'spline', e: 'ellipse' }[T] === e.type); if (!own && !(k === 'g' ? (ring ? ['arc', 'circle'] : ['line']) : k === 'e' ? ['ellipse', 'circle'] : ['spline']).includes(e.type)) return false; if (full) return at(f(0), f(1), 1e-4); return ring ? on(f(0), f(1), c(s * 15), c((s + w) * 15)) && [0.2, 0.5, 0.8].every((x) => Math.abs(Math.hypot(f(x).x, f(x).y) - 10) < 1e-5) : on(f(0), f(1), P(s, 0), P(s + w, 0)); };
      if (M.length !== want.length || !want.every((w) => M.some((e) => fits(e, w)))) { bad++; why = why || JSON.stringify([t, ring, I, want, M]); }
    }
    ok(!bad, `${N} bản vẽ ngẫu nhiên, chạy một lần: sai ${bad} (${n0} → ${n1} đối tượng)`, why);
  }
  // 1.6.110: OVERKILL ghép các spline rất thoải cùng nằm trên một cung lớn
  {
    console.log('— 1.6.110: OVERKILL spline rất thoải trên một cung lớn');
    const { G, E } = CAD, V = CAD.Curves, K = CAD.Overkill, P = (x, y) => ({ x, y }), A = { layer: '0' };
    // Đoạn [a, b] (chiều dài dọc cung) của cung độ cong k, bắt đầu ở o theo hướng z; tính theo dây cung nên vẫn đúng khi bán kính rất lớn
    const pt = (o, z, k, s) => { const h = (k * s) / 2, l = k ? (2 * Math.sin(h)) / k : s; return G.polar(o, z + h, l); };
    let cnt = 0; // trọng số đổi theo từng spline: cùng một cung nhưng tham số khác nhau, không nối được theo đỉnh điều khiển
    const sg = (o, z, k, a, b, x) => { const j = [1, 1.3, 0.8, 1.7][cnt++ % 4], p = pt(o, z, k, a), q = pt(o, z, k, b), h = (k * (b - a)) / 2, m = z + k * (a + b) / 2, c = P((p.x + q.x) / 2, (p.y + q.y) / 2), d = Math.tan(h / 2) * G.dist(p, q) * (1 + Math.cos(h)) / (2 * Math.cos(h)); return { type: 'spline', ...A, deg: 2, knots: [0, 0, 0, 1, 1, 1], ctrl: [p, P(c.x + Math.sin(m) * d, c.y - Math.cos(m) * d), q], w: [1, Math.cos(h) * j, j * j], ...x }; };
    const rv = (e) => { e.ctrl.reverse(); return e; }, sf = (e) => { const [u, v] = V.sDom(e); return (x) => V.sPt(e, u + (v - u) * x); };
    const go = (L, o) => { const d = new CAD.Doc(); CAD.curDoc = d; L.forEach((e) => d.add(E.clone(e))); K.apply(d, K.run([...d.model], o, d)); return d.model; };
    // e có đúng là đoạn [a, b] của cung không: hai đầu, chiều dài, mọi điểm nằm trên cung
    const off = (o, z, k, q) => { const x = q.x - o.x, y = q.y - o.y, h = y * Math.cos(z) - x * Math.sin(z); return Math.abs(2 * h - k * (x * x + y * y)) / (1 + Math.hypot(1 - k * h, k * (x * Math.cos(z) + y * Math.sin(z)))); };
    const is = (e, o, z, k, a, b, t = 1e-6) => { if (e.type !== 'spline') return false; const f = sf(e), p = pt(o, z, k, a), q = pt(o, z, k, b), r = f(0), s = f(1); if (Math.min(Math.max(G.dist(r, p), G.dist(s, q)), Math.max(G.dist(r, q), G.dist(s, p))) > t) return false; let l = 0, v = r; for (let i = 1; i <= 400; i++) { const w = f(i / 400); if (off(o, z, k, w) > t) return false; l += G.dist(v, w); v = w; } return Math.abs(l / (b - a) - 1) < 1e-4; };
    let m;
    for (const [n, o, z, R] of [['R = 5.000', P(0, 0), 0, 5e3], ['R = 100.000, cong ngược', P(3e4, -5e4), 2, -1e5], ['R = 20 triệu', P(100, 200), 4, 2e7]]) {
      const k = 1 / R, u = Math.abs(R) > 1e6 ? 100 : 1, S = (a, b, x) => sg(o, z, k, a * u, b * u, x), one = (m, a, b) => m.length === 1 && is(m[0], o, z, k, a * u, b * u);
      m = go([S(0, 10), S(10, 25)]); ok(one(m, 0, 25), n + ': nối tiếp', JSON.stringify(m)); m = go([S(0, 10), rv(S(6, 25))]); ok(one(m, 0, 25), n + ': chồng một phần, ngược chiều'); m = go([S(0, 30), S(5, 12)]); ok(one(m, 0, 30), n + ': nằm trọn');
      m = go([S(0, 30), S(30, 34), S(34, 60), S(60, 61), S(61, 90)]); ok(one(m, 0, 90), n + ': đường ngắn xen giữa đường dài', JSON.stringify(m)); m = go([S(0, 10), S(12, 25)]); ok(m.length === 2, n + ': rời nhau, để nguyên'); m = go([S(0, 10), S(10, 25, { color: 1 })]); ok(m.length === 2, n + ': khác màu');
      m = go([S(0, 10), S(10, 25)], { end: false }); ok(m.length === 2, n + ': tắt gộp nối tiếp'); m = go([S(0, 10), S(6, 25)], { part: false }); ok(m.length === 2, n + ': tắt gộp chồng');
      m = go([S(0, 10), sg(pt(o, z, k, 10 * u), z + k * 10 * u, -k, 0, 15 * u)]); ok(m.length === 2, n + ': hai cung cong ngược nhau: để nguyên'); m = go([S(0, 10), sg(pt(o, z, k, 10 * u), z + k * 10 * u + 1e-3, k, 0, 15 * u)]); ok(m.length === 2, n + ': gãy góc: để nguyên'); m = go([S(0, 10), sg(pt(o, z, k, 10 * u), z + k * 10 * u, k * 2, 0, 15 * u)]); ok(m.length === 2, n + ': tiếp tuyến, khác bán kính: để nguyên');
    }
    const O = P(0, 0), k = 1e-4, S = (a, b, x) => sg(O, 0, k, a, b, x);
    m = go([S(0, 10, { color: 3, lw: 0.5 }), S(10, 25, { color: 3, lw: 0.5 })]); ok(m.length === 1 && m[0].color === 3 && m[0].lw === 0.5, 'giữ màu, nét');
    m = go(Array.from({ length: 200 }, (_, i) => S(i * 0.2, i * 0.2 + 0.2))); ok(m.length === 1 && is(m[0], O, 0, k, 0, 40), 'từng đoạn gần như thẳng (độ vồng dưới dung sai): gộp theo cung', m.length + JSON.stringify(m[0]));
    m = go(Array.from({ length: 600 }, (_, i) => S(i * 104.8, i * 104.8 + 104.8))); { const f = sf(m[0]); ok(m.length === 1 && Array.from({ length: 200 }, (_, i) => f(i / 200)).every((q) => off(O, 0, k, q) < 1e-6), '600 spline thoải nối kín vòng tròn', m.length); }
    for (const [n, q] of [[600, 600], [400, 399.3], [90, 89.6]]) { const w = 2 * Math.PI * 1e4 / q, M = go(Array.from({ length: n }, (_, i) => S(i * w, i * w + w))); ok(M.length === 1 && G.dist(sf(M[0])(0), sf(M[0])(1)) < 1e-5, `${n} spline phủ kín vòng tròn, chồng hoặc khít`, M.length); }
    m = go([S(0, 3000), S(3000, 3010), S(3010, 3030)]); ok(m.length === 1 && is(m[0], O, 0, k, 0, 3030), 'spline thoải nối vào cung rõ ràng', JSON.stringify(m));
    { const T = (a, b) => ({ type: 'spline', ...A, ...V.toNurbs({ type: 'ellipse', c: O, maj: P(1e4, 0), ratio: 0.4, t1: a, t2: b }) }), M = go([T(0.3, 1), T(1, 1.002), T(1.002, 1.004)]); ok(M.length === 1 && G.dist(sf(M[0])(1), V.ePt({ c: O, maj: P(1e4, 0), ratio: 0.4 }, 1.004)) < 1e-5, 'spline thoải nối vào cung elip', JSON.stringify(M)); }
    { const L = (a, b) => ({ type: 'spline', ...A, deg: 3, knots: [0, 0, 0, 0, 1, 1, 1, 1], ctrl: [a, a + (b - a) * 0.2, a + (b - a) * 0.7, b].map((x) => P(x, 0)) }); m = go([L(-9, -4), L(-4, 0), S(0, 10), S(10, 25)]); ok(m.length === 2 && m.some((e) => is(e, O, 0, k, 0, 25)) && m.some((e) => is(e, O, 0, 0, -9, 0)), 'đường thẳng tiếp tuyến với cung: gộp riêng từng đường', JSON.stringify(m)); }
    { const w = (d) => ({ type: 'spline', ...A, deg: 3, knots: [0, 0, 0, 0, 1, 1, 1, 1], ctrl: [P(d, 0), P(d + 3, 0.004), P(d + 6, -0.004), P(d + 9, 0)] }); m = go([w(0), w(9), w(4)]); ok(m.length === 3, 'spline thoải uốn hai chiều: để nguyên'); }
    { // spline bậc ba không trọng số, toạ độ làm tròn 0,001: ghép theo dung sai 0,01, kết quả không lệch quá dung sai
      let sum = 0, worst = 0, far = 0; const r3 = (q) => P(Math.round(q.x * 1e3) / 1e3, Math.round(q.y * 1e3) / 1e3);
      for (const R of [2e4, 1e5, 1e6]) for (const z of [0, 1, 2.5]) { const o = P(500, -700), k = 1 / R, w = 100, L = Array.from({ length: 12 }, (_, i) => { const p = pt(o, z, k, i * w), q = pt(o, z, k, i * w + w), a = z + k * i * w, b = a + k * w; return { type: 'spline', ...A, deg: 3, knots: [0, 0, 0, 0, 1, 1, 1, 1], ctrl: [p, G.polar(p, a, w / 3), G.polar(q, b, -w / 3), q].map(r3) }; }); const M = go(L, { tol: 0.01 }); sum += M.length; for (const e of M) { const f = sf(e); far = Math.max(far, G.dist(f(0), f(1))); for (let i = 0; i <= 200; i++) worst = Math.max(worst, off(o, z, k, f(i / 200))); } }
      ok(sum === 9 && worst < 0.01 && far > 1199, 'toạ độ làm tròn, dung sai 0,01: mỗi bộ còn một spline', JSON.stringify([sum, worst, far]));
    }
    { const d = new CAD.Doc(); CAD.curDoc = d; d.add(S(0, 10)); const b = d.add(S(10, 25)); d.add({ type: 'hatch', ...A, pat: 'SOLID', loops: [], assoc: { src: [b.id] } }); const r = K.run(d.model.filter((e) => e.type === 'spline'), {}, d); ok(!r.del.length && !r.set.length && !r.add.length, 'spline đang là biên mặt cắt: giữ nguyên', JSON.stringify(r)); }
    { const d = new CAD.Doc(); CAD.curDoc = d; d.add(S(0, 10)); d.add(S(10, 25)); run(d, '-OVERKILL', [[1, 2], 'Done']); ok(d.model.length === 1 && is(d.model[0], O, 0, k, 0, 25), 'lệnh -OVERKILL'); d.undo(); ok(d.model.length === 2, 'hoàn tác'); }
    // Ngẫu nhiên: các spline thoải trên cung bất kỳ; sau một lần chạy đối chiếu với phép hợp các khoảng
    let sd = +process.env.CQ_SEED || 110, bad = 0, why = '', n0 = 0, n1 = 0; const rnd = () => (sd = (Math.imul(sd, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff, ri = (n) => Math.floor(rnd() * n), N = +process.env.CQ_N || 400;
    for (let t = 0; t < N; t++) {
      const o = P((rnd() - 0.5) * 2e4, (rnd() - 0.5) * 2e4), z = rnd() * 6.3, u = 0.5 + rnd() * 50, k = (rnd() < 0.5 ? -1 : 1) * 8e-3 * Math.pow(10, -rnd() * 2) / u / 4, on = Array(24).fill(false), L = [], n = 2 + ri(8);
      for (let i = 0; i < n; i++) { const a = ri(20), w = 1 + ri(4); for (let j = a; j < a + w; j++) on[j] = true; const s = sg(o, z, k, a * u, (a + w) * u); L.push(rnd() < 0.5 ? rv(s) : s); }
      const runs = on.map((x, i) => (x && !on[i - 1] ? [i, on.indexOf(false, i) < 0 ? 24 : on.indexOf(false, i)] : null)).filter(Boolean), M = go(L); n0 += n; n1 += M.length;
      if (M.length !== runs.length || !runs.every(([a, b]) => M.some((e) => is(e, o, z, k, a * u, b * u)))) { bad++; why = why || JSON.stringify([t, u, 1 / k, runs, M.length, M]); }
    }
    ok(!bad, `${N} bộ spline thoải ngẫu nhiên: sai ${bad} (${n0} → ${n1} đối tượng)`, why);
  }
  // 1.6.111: OVERKILL ghép các spline rất thoải cùng nằm trên một elip lớn
  {
    console.log('— 1.6.111: OVERKILL spline rất thoải trên một elip lớn');
    const { G, E } = CAD, V = CAD.Curves, K = CAD.Overkill, P = (x, y) => ({ x, y }), A = { layer: '0' }, near6 = (a, b, t) => G.dist(a, b) <= t;
    const el = (c, r, z, q) => ({ c, maj: G.polar(P(0, 0), z, r), ratio: q }), at = (h, t) => V.ePt(h, t);
    // Đoạn [a, b] (tham số) của elip h: spline bậc hai có trọng số, trọng số đổi theo từng spline nên không nối được theo đỉnh điều khiển
    let cnt = 0; const sg = (h, a, b, x) => { const j = [1, 1.3, 0.8, 1.7][cnt++ % 4], w = Math.cos((b - a) / 2), m = at(h, (a + b) / 2); return { type: 'spline', ...A, deg: 2, knots: [0, 0, 0, 1, 1, 1], ctrl: [at(h, a), P(h.c.x + (m.x - h.c.x) / w, h.c.y + (m.y - h.c.y) / w), at(h, b)], w: [1, w * j, j * j], ...x }; };
    const rv = (e) => { e.ctrl.reverse(); e.w = [e.w[2], e.w[1], e.w[0]]; return e; }, sf = (e) => { const [u, v] = V.sDom(e); return (x) => V.sPt(e, u + (v - u) * x); };
    const go = (L, o) => { const d = new CAD.Doc(); CAD.curDoc = d; L.forEach((e) => d.add(E.clone(e))); K.apply(d, K.run([...d.model], o, d)); return d.model; };
    const off = (h, p) => { const r = Math.hypot(h.maj.x, h.maj.y), x = p.x - h.c.x, y = p.y - h.c.y, u = (x * h.maj.x + y * h.maj.y) / r / r, v = (h.maj.x * y - h.maj.y * x) / r / r / h.ratio, f = Math.hypot(u, v); return Math.abs(f - 1) * f / Math.hypot(u / r, v / r / h.ratio); };
    // e có đúng là đoạn [a, b] của elip không: hai đầu, chiều dài, mọi điểm nằm trên elip
    const is = (e, h, a, b, t = 2e-6) => { if (e.type !== 'spline') return false; const f = sf(e), p = at(h, a), q = at(h, b), r = f(0), s = f(1); if (Math.min(Math.max(G.dist(r, p), G.dist(s, q)), Math.max(G.dist(r, q), G.dist(s, p))) > t) return false; let l = 0, l0 = 0, v = r, v0 = p; for (let i = 1; i <= 400; i++) { const w = f(i / 400), w0 = at(h, a + (b - a) * i / 400); if (off(h, w) > t) return false; l += G.dist(v, w); l0 += G.dist(v0, w0); v = w; v0 = w0; } return Math.abs(l / l0 - 1) < 1e-4; };
    let m; const js = JSON.stringify;
    for (const [n, h, t0, u] of [['elip 10.000 × 4.000', el(P(0, 0), 1e4, 0, 0.4), 0.3, 2e-4], ['elip 10.000 × 4.000, đầu trục lớn', el(P(0, 0), 1e4, 0, 0.4), -0.004, 4e-4], ['elip xoay, xa gốc', el(P(3e4, -5e4), 2e5, 2, 0.7), 4, 1e-4], ['elip rất dẹt', el(P(100, 200), 5e4, 1, 0.05), 1, 2e-4], ['elip 20 triệu', el(P(0, 0), 2e7, 0.5, 0.6), 2, 5e-5]]) {
      const S = (a, b, x) => sg(h, t0 + a * u, t0 + b * u, x), one = (m, a, b) => m.length === 1 && is(m[0], h, t0 + a * u, t0 + b * u);
      m = go([S(0, 10), S(10, 25)]); ok(one(m, 0, 25), n + ': nối tiếp', js(m)); m = go([S(0, 10), rv(S(6, 25))]); ok(one(m, 0, 25), n + ': chồng một phần, ngược chiều', js(m)); m = go([S(0, 30), S(5, 12)]); ok(one(m, 0, 30), n + ': nằm trọn', js(m));
      m = go([S(0, 30), S(30, 34), S(34, 60), S(60, 61), S(61, 90)]); ok(one(m, 0, 90), n + ': đường ngắn xen giữa đường dài', js(m)); m = go(Array.from({ length: 60 }, (_, i) => S(i, i + 1))); ok(one(m, 0, 60), n + ': 60 mảnh nhỏ', m.length + js(m[0]));
      m = go([S(0, 10), S(12, 25)]); ok(m.length === 2, n + ': rời nhau, để nguyên'); m = go([S(0, 10), S(10, 25, { color: 1 })]); ok(m.length === 2, n + ': khác màu'); m = go([S(0, 10), S(10, 25)], { end: false }); ok(m.length === 2, n + ': tắt gộp nối tiếp'); m = go([S(0, 10), S(6, 25)], { part: false }); ok(m.length === 2, n + ': tắt gộp chồng');
      { const g = { ...h, ratio: h.ratio * 1.5 }, a = t0 + 10 * u, p = at(h, a), q = at(g, a); g.c = P(h.c.x + p.x - q.x, h.c.y + p.y - q.y); m = go([S(0, 10), sg(g, a, a + 15 * u)]); ok(m.length === 2, n + ': gặp elip khác: để nguyên', js(m)); }
    }
    const h = el(P(0, 0), 1e4, 0, 0.4), S = (a, b, x) => sg(h, a, b, x);
    m = go([S(0.3, 0.302, { color: 3, lw: 0.5 }), S(0.302, 0.305, { color: 3, lw: 0.5 })]); ok(m.length === 1 && m[0].color === 3 && m[0].lw === 0.5, 'giữ màu, nét');
    for (const n of [600, 2000]) { const w = 2 * Math.PI / n; m = go(Array.from({ length: n }, (_, i) => S(i * w, i * w + w))); const f = sf(m[0]); ok(m.length === 1 && near6(f(0), f(1), 1e-5) && Array.from({ length: 200 }, (_, i) => f(i / 200)).every((q) => off(h, q) < 1e-6), n + ' spline thoải nối kín vòng elip', m.length); }
    { const L = (a, b) => ({ type: 'spline', ...A, deg: 3, knots: [0, 0, 0, 0, 1, 1, 1, 1], ctrl: [a, a + (b - a) * 0.2, a + (b - a) * 0.7, b].map((y) => P(1e4, y)) }); m = go([L(-9, -4), L(-4, 0), S(0, 0.003), S(0.003, 0.005)]); ok(m.length === 2 && m.some((e) => is(e, h, 0, 0.005)), 'đường thẳng tiếp tuyến với elip: gộp riêng từng đường', js(m)); }
    { const w = (d) => ({ type: 'spline', ...A, deg: 3, knots: [0, 0, 0, 0, 1, 1, 1, 1], ctrl: [P(d, 0), P(d + 3, 0.004), P(d + 6, -0.004), P(d + 9, 0)] }); m = go([w(0), w(9), w(4)]); ok(m.length === 3, 'spline thoải uốn hai chiều: để nguyên'); }
    { // spline bậc ba không trọng số, toạ độ làm tròn 0,001: ghép theo dung sai 0,01, kết quả không lệch quá dung sai
      let sum = 0, worst = 0, end = 0; const r3 = (q) => P(Math.round(q.x * 1e3) / 1e3, Math.round(q.y * 1e3) / 1e3);
      for (const [R, q] of [[2e4, 0.5], [1e5, 0.3], [2e5, 0.8]]) for (const z of [0, 1, 2.5]) { const h = el(P(500, -700), R, z, q), w = 200 / R, d = (t) => { const a = at(h, t + 1e-4), b = at(h, t - 1e-4); return P((a.x - b.x) / 2e-4 * w / 3, (a.y - b.y) / 2e-4 * w / 3); };
        const L = Array.from({ length: 12 }, (_, i) => { const a = 0.7 + i * w, p = at(h, a), q = at(h, a + w), u = d(a), v = d(a + w); return { type: 'spline', ...A, deg: 3, knots: [0, 0, 0, 0, 1, 1, 1, 1], ctrl: [p, P(p.x + u.x, p.y + u.y), P(q.x - v.x, q.y - v.y), q].map(r3) }; }); const M = go(L, { tol: 0.01 }); sum += M.length; for (const e of M) { const f = sf(e); for (let i = 0; i <= 200; i++) worst = Math.max(worst, off(h, f(i / 200))); } if (M.length === 1) end = Math.max(end, Math.min(G.dist(sf(M[0])(0), at(h, 0.7)), G.dist(sf(M[0])(1), at(h, 0.7)))); }
      ok(sum === 9 && worst < 0.011 && end < 0.011, 'toạ độ làm tròn, dung sai 0,01: mỗi bộ còn một spline', js([sum, worst, end]));
    }
    { const d = new CAD.Doc(); CAD.curDoc = d; d.add(S(0.3, 0.302)); const b = d.add(S(0.302, 0.305)); d.add({ type: 'hatch', ...A, pat: 'SOLID', loops: [], assoc: { src: [b.id] } }); const r = K.run(d.model.filter((e) => e.type === 'spline'), {}, d); ok(!r.del.length && !r.set.length && !r.add.length, 'spline đang là biên mặt cắt: giữ nguyên', js(r)); }
    { const d = new CAD.Doc(); CAD.curDoc = d; d.add(S(0.3, 0.302)); d.add(S(0.302, 0.305)); run(d, '-OVERKILL', [[1, 2], 'Done']); ok(d.model.length === 1 && is(d.model[0], h, 0.3, 0.305), 'lệnh -OVERKILL'); d.undo(); ok(d.model.length === 2, 'hoàn tác'); }
    // Ngẫu nhiên: các spline thoải trên elip bất kỳ; sau một lần chạy đối chiếu với phép hợp các khoảng
    let sd = +process.env.CQ_SEED || 111, bad = 0, why = '', n0 = 0, n1 = 0; const rnd = () => (sd = (Math.imul(sd, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff, ri = (n) => Math.floor(rnd() * n), N = +process.env.CQ_N || 400;
    for (let t = 0; t < N; t++) {
      const R = 1e3 * Math.pow(10, rnd() * 3), h = el(P((rnd() - 0.5) * 2e4, (rnd() - 0.5) * 2e4), R, rnd() * 6.3, 0.15 + rnd() * 0.8), t0 = rnd() * 6.3, u = 1e-2 * Math.pow(10, -rnd() * 1.3) / 4, on = Array(24).fill(false), L = [], n = 2 + ri(8);
      for (let i = 0; i < n; i++) { const a = ri(20), w = 1 + ri(4); for (let j = a; j < a + w; j++) on[j] = true; const s = sg(h, t0 + a * u, t0 + (a + w) * u); L.push(rnd() < 0.5 ? rv(s) : s); }
      const runs = on.map((x, i) => (x && !on[i - 1] ? [i, on.indexOf(false, i) < 0 ? 24 : on.indexOf(false, i)] : null)).filter(Boolean), M = go(L); n0 += n; n1 += M.length;
      if (M.length !== runs.length || !runs.every(([a, b]) => M.some((e) => is(e, h, t0 + a * u, t0 + b * u)))) { bad++; why = why || js([t, u, R, h.ratio, runs, M.length, M]); }
    }
    ok(!bad, `${N} bộ spline thoải ngẫu nhiên trên elip: sai ${bad} (${n0} → ${n1} đối tượng)`, why);
  }
  const { safeWrite, bakPath } = require('../electron/safewrite');
  const os = require('os'); const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cadiqq-sw-'));
  (async () => {
    for (const f of pendingAsync) { try { await f(); } catch (e) { fail++; console.log('  ✗', e.stack); } }
    try {
      const p = path.join(dir, 'Ban ve.dwg');
      let r = await safeWrite(p, Buffer.from('v1')); ok(fs.readFileSync(p, 'utf8') === 'v1' && !r.bak, 'safeWrite: file mới, không .bak');
      r = await safeWrite(p, Buffer.from('v2')); ok(fs.readFileSync(p, 'utf8') === 'v2' && r.bak === bakPath(p) && fs.readFileSync(r.bak, 'utf8') === 'v1', 'safeWrite: giữ bản cũ thành .bak');
      ok(bakPath(p).endsWith('Ban ve.bak') && bakPath(path.join(dir, 'a.dxf')).endsWith('a.dxf.bak'), 'safeWrite: tên .bak');
      let threw = false; try { await safeWrite(path.join(dir, 'khong-co', 'x.dwg'), 'x'); } catch (e) { threw = true; }
      ok(threw, 'safeWrite: thư mục không tồn tại → báo lỗi');
      ok(fs.readdirSync(dir).every((n) => !/\.tmp$/.test(n)), 'safeWrite: không để lại file tạm');
      ok(fs.readFileSync(p, 'utf8') === 'v2', 'safeWrite: lỗi không đụng file cũ');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
    process.exit(fail ? 1 : 0);
  })();
}

