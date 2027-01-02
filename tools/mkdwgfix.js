/* Tạo bộ file DWG mẫu cho phép thử bộ đọc/ghi DWG (chỉ dùng khi phát triển, cần ODA File Converter trên máy):
   node tools/mkdwgfix.js  →  tests/dwg/sample.dxf (nguồn, CADIQQ ghi) + sample_<đời>.dwg (ODA chuyển) + sample_<đời>.ref.dxf (ODA đọc lại) */
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), { spawnSync } = require('child_process');
const root = path.join(__dirname, '..');
globalThis.CAD = {}; globalThis.TextDecoder = TextDecoder;
for (const f of ['i18n', 'lang-en', 'geom', 'entities', 'xline', 'curves', 'rtree', 'glk-wasm', 'gl', 'hatch', 'blocks', 'xclip', 'symbols', 'tolerance', 'layout', 'doc', 'dxf', 'dxf2018', 'dwgrs-wasm', 'dwgrs', 'offset', 'along', 'overkill', 'widepath', 'commands']) require(path.join(root, 'js', f + '.js'));
const d = new CAD.Doc(); const E = CAD.E;
d.layers.push({ name: 'TUONG', color: 1, lt: 'CONTINUOUS', lw: 0.5, on: true, frozen: false, locked: false, plot: true });
d.layers.push({ name: 'TRUC', color: 5, lt: 'CENTER', lw: 0.18, on: true, frozen: false, locked: false, plot: true });
d.layers.push({ name: 'AN', color: 3, lt: 'HIDDEN', lw: -3, on: false, frozen: false, locked: false, plot: true });
d.curLayer = 'TRUC'; d.ltscale = 2.5; d.textH = 3.3; Object.assign(d.dimStyle, { dimscale: 2, dimtxt: 3, dimasz: 2.2, dimdec: 1 });
d.add({ type: 'line', p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 } });
d.add({ type: 'line', p1: { x: 0, y: 0 }, p2: { x: 0, y: 60 }, layer: 'TRUC', color: 2, lt: 'DASHED', lw: 0.35, lts: 2 });
d.add({ type: 'circle', c: { x: 50, y: 30 }, r: 12.5 });
d.add({ type: 'arc', c: { x: 120, y: 30 }, r: 10, a1: 0.3, a2: 2.5, color: '#ff8800' });
d.add({ type: 'pline', closed: true, pts: [{ x: 150, y: 0, b: 0 }, { x: 200, y: 0, b: 0.4 }, { x: 200, y: 40, b: 0 }, { x: 150, y: 40, b: -0.3 }] });
d.add({ type: 'pline', closed: false, w: 0.5, pts: [{ x: 0, y: 100, b: 0 }, { x: 30, y: 120, b: 0 }, { x: 60, y: 100, b: 0 }] });
d.add({ type: 'ellipse', c: { x: 250, y: 30 }, maj: { x: 27.6, y: 11.7 }, ratio: 0.4, t1: 0, t2: Math.PI * 2 });
d.add({ type: 'ellipse', c: { x: 320, y: 30 }, maj: { x: 20, y: 0 }, ratio: 0.5, t1: 0.5, t2: 3.5 });
d.add(Object.assign({ type: 'spline' }, CAD.Curves.fitSpline([{ x: 0, y: 150 }, { x: 20, y: 180 }, { x: 50, y: 140 }, { x: 80, y: 190 }, { x: 100, y: 150 }], false)));
d.add({ type: 'spline', deg: 3, knots: [0, 0, 0, 0, 0.5, 1, 1, 1, 1], ctrl: [{ x: 120, y: 150 }, { x: 140, y: 190 }, { x: 160, y: 140 }, { x: 180, y: 190 }, { x: 200, y: 150 }] });
d.add({ type: 'point', p: { x: 5, y: 5 } });
d.add({ type: 'text', p: { x: 0, y: -20 }, text: 'Xin chào CADIQQ Ø20 ±0.1', h: 3.5, rot: 0.1 });
d.add({ type: 'text', p: { x: 100, y: -20 }, text: 'Dòng 1\nDòng 2', h: 2.5, ha: 1, va: 2 });
d.add({ type: 'solid', pts: [{ x: 400, y: 0 }, { x: 420, y: 0 }, { x: 400, y: 20 }, { x: 420, y: 20 }] });
d.add({ type: 'dim', dt: 'linear', p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 }, p3: { x: 50, y: -10 } });
d.add({ type: 'dim', dt: 'aligned', p1: { x: 150, y: 0 }, p2: { x: 200, y: 40 }, p3: { x: 160, y: 40 } });
d.add({ type: 'dim', dt: 'radius', c: { x: 50, y: 30 }, r: 12.5, tp: { x: 70, y: 45 } });
d.add({ type: 'dim', dt: 'diameter', c: { x: 50, y: 30 }, r: 12.5, tp: { x: 30, y: 50 } });
const sq = [{ x: 450, y: 0 }, { x: 500, y: 0 }, { x: 500, y: 50 }, { x: 450, y: 50 }];
d.add({ type: 'hatch', loops: [sq, [{ x: 460, y: 10 }, { x: 480, y: 10, b: 1 }, { x: 480, y: 30 }, { x: 460, y: 30 }]], pat: 'ANSI31', scale: 2, ang: 0.2 });
d.add({ type: 'hatch', loops: [sq.map((p) => ({ x: p.x + 60, y: p.y }))], pat: 'SOLID', color: 4 });
// khối có thuộc tính + chèn
d.blocks.CUA = { name: 'CUA', base: { x: 0, y: 0 }, ents: [
  { type: 'line', p1: { x: 0, y: 0 }, p2: { x: 10, y: 0 }, layer: '0', color: 'BYBLOCK', lt: 'BYLAYER', lw: -1 },
  { type: 'arc', c: { x: 0, y: 0 }, r: 10, a1: 0, a2: Math.PI / 2, layer: '0', color: 'BYLAYER', lt: 'BYLAYER', lw: -1 },
  { type: 'attdef', tag: 'MA', prompt: 'Mã cửa', def: 'D1', p: { x: 2, y: 2 }, h: 2, layer: '0', color: 'BYLAYER', lt: 'BYLAYER', lw: -1 }] };
d.blockVer++;
d.add({ type: 'insert', name: 'CUA', p: { x: 600, y: 0 }, sx: 1, sy: 1, rot: 0, atts: { MA: 'D7' }, color: 1 });
d.add({ type: 'insert', name: 'CUA', p: { x: 650, y: 0 }, sx: 2, sy: -1.5, rot: 0.785398, atts: { MA: 'D8' } });
d.add({ type: 'fcf', p: { x: 0, y: -50 }, h: 2.5, rows: [{ sym: 'position', dia: true, tol: '0.1', mod: '', datums: ['A', 'B'] }] });
CAD.Layout.newLayout(d, 'Ban in A3', { paper: 'A3', orient: 'L', style: 'CK', titleBlock: true });
d.space = 'MODEL';
const dxf = CAD.DXF.save(d, { version: 'R2018' });
const out = path.join(root, 'tests', 'dwg'); fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'sample.dxf'), dxf);
// ODA: DXF → DWG từng đời; DWG → DXF (tham chiếu)
const oda = (() => { const b = 'C:\\Program Files\\ODA'; try { const n = fs.readdirSync(b).filter((x) => /^ODAFileConverter/.test(x)).sort().pop(); return path.join(b, n, 'ODAFileConverter.exe'); } catch (e) { return null; } })();
if (!oda) { console.log('Không có ODA: chỉ ghi sample.dxf'); process.exit(0); }
const conv = (inFile, type, ver) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fix-')); const i = path.join(tmp, 'i'), o = path.join(tmp, 'o'); fs.mkdirSync(i); fs.mkdirSync(o);
  fs.copyFileSync(inFile, path.join(i, 'x' + path.extname(inFile)));
  spawnSync(oda, [i, o, ver, type, '0', '1', '*' + path.extname(inFile)], { cwd: path.dirname(oda), windowsHide: true });
  const f = fs.readdirSync(o).find((n) => n.toLowerCase().endsWith('.' + type.toLowerCase())); const buf = f ? fs.readFileSync(path.join(o, f)) : null;
  fs.rmSync(tmp, { recursive: true, force: true }); return buf;
};
for (const [ver, tag] of [['ACAD14', 'r14'], ['ACAD2000', 'r2000'], ['ACAD2004', 'r2004'], ['ACAD2007', 'r2007'], ['ACAD2010', 'r2010'], ['ACAD2013', 'r2013'], ['ACAD2018', 'r2018']]) {
  const dwg = conv(path.join(out, 'sample.dxf'), 'DWG', ver); if (!dwg) { console.log('lỗi', ver); continue; }
  const f = path.join(out, `sample_${tag}.dwg`); fs.writeFileSync(f, dwg);
  const ref = conv(f, 'DXF', 'ACAD2018'); if (ref) fs.writeFileSync(path.join(out, `sample_${tag}.ref.dxf`), ref);
  console.log(tag, dwg.length, dwg.slice(0, 6).toString());
}
