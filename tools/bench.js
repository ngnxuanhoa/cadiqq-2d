/* CADIQQ - Đo tốc độ vẽ trong Electron với bản vẽ lớn (~45.000 đối tượng)
 * node tools/bench.js [đường-dẫn-CADIQQ.exe] [--file bản-vẽ.dwg|.dxf]
 * Mặc định dùng Electron của dự án (mã nguồn hiện tại). */
'use strict';
const { spawnSync } = require('child_process');
const path = require('path');

const js = `(async () => {
  const a = CAD.app, d = a.doc, V = a.view; const ents = [];
  for (let i = 0; i < 150; i++) for (let j = 0; j < 100; j++) {
    const x = i * 100, y = j * 100;
    ents.push({ type: 'line', p1: { x, y }, p2: { x: x + 90, y } }, { type: 'line', p1: { x, y }, p2: { x, y: y + 90 } });
    if ((i + j) % 3 === 0) ents.push({ type: 'circle', c: { x: x + 45, y: y + 45 }, r: 20 });
    if ((i + j) % 7 === 0) ents.push({ type: 'text', p: { x: x + 5, y: y + 5 }, h: 8, text: 'P' + i + '-' + j, rot: 0 });
    if ((i + j) % 11 === 0) ents.push({ type: 'arc', c: { x: x + 45, y: y + 45 }, r: 30, a1: 0, a2: 2 });
    if ((i + j) % 13 === 0) ents.push({ type: 'pline', pts: [{ x: x + 10, y: y + 10, b: 0 }, { x: x + 80, y: y + 10, b: 0.4 }, { x: x + 80, y: y + 80, b: 0 }, { x: x + 10, y: y + 80, b: 0 }], closed: true });
  }
  for (let k = 0; k < 400; k++) { const x = (k % 20) * 800 + 20000, y = Math.floor(k / 20) * 800; ents.push({ type: 'hatch', loops: [[{ x, y }, { x: x + 600, y }, { x: x + 600, y: y + 600 }, { x, y: y + 600 }]], pat: 'ANSI31', scale: 10, ang: 0 }); }
  for (let k = 0; k < 1500; k++) { const x = (k % 50) * 300 + 20000, y = Math.floor(k / 50) * 300 + 17000; ents.push({ type: 'dim', dt: 'linear', p1: { x, y }, p2: { x: x + 200, y }, p3: { x: x + 100, y: y + 40 }, rot: 0 }); }
  const FILE = __FILE__;
  if (FILE) { await a.openResult(await window.cadNative.openFile(FILE)); if (d !== a.doc) throw new Error('doc changed'); }
  else a.commit('BENCH', () => { for (const e of ents) d.add(e, true); });
  V.zoomExtents(); await new Promise((r) => setTimeout(r, 300));
  const VIEW = __VIEW__; // 'layout:Tên' hoặc 'x1,y1,x2,y2' (vùng mô hình)
  if (VIEW && VIEW.startsWith('layout:')) { a.setSpace(VIEW.slice(7)); V.zoomExtents(); }
  else if (VIEW) { const [x1, y1, x2, y2] = VIEW.split(',').map(Number); const s = Math.min(V.w / (x2 - x1), V.h / (y2 - y1)); V.scale = s; V.ox = V.w / 2 - (x1 + x2) / 2 * s; V.oy = V.h / 2 + (y1 + y2) / 2 * s; V.redraw(); }
  await new Promise((r) => setTimeout(r, 300));
  const flush = () => V.ctx.getImageData(0, 0, 1, 1);
  const t0 = performance.now(); V._baseKey = ''; V.render(); flush(); const fullRender = Math.round(performance.now() - t0);
  const prof = {}; // thời gian từng phần khi vẽ lại toàn bộ
  { const wrap = (o, k) => { const f = o[k]; o[k] = function () { const t = performance.now(); try { return f.apply(this, arguments); } finally { prof[k] = (prof[k] || 0) + performance.now() - t; } }; return () => { o[k] = f; }; };
    const un = [wrap(V, 'devPath'), wrap(V, 'drawText'), wrap(V, 'drawEntity'), wrap(CAD.Blocks, 'expand'), wrap(CAD.Blocks, 'childBox'), wrap(V.bctx, 'stroke'), wrap(V.bctx, 'fill')];
    V._baseKey = ''; V.render(); flush(); un.forEach((f) => f()); for (const k in prof) prof[k] = Math.round(prof[k]); }
  a.osnapModes = a.osnapModes || {}; const snapT = []; const snapHits = {};
  for (let i = 0; i < 30; i++) { const sx = V.w * (0.3 + 0.4 * ((i * 7) % 30) / 30), sy = V.h * (0.3 + 0.4 * ((i * 13) % 30) / 30); const t = performance.now(); const m = CAD.Snap.findAll(V, d, { x: sx, y: sy }, new Set(['end', 'mid', 'cen', 'int', 'qua', 'nea', 'ins'])); snapT.push(performance.now() - t); const ty = m ? m.type : 'none'; snapHits[ty] = (snapHits[ty] || 0) + 1; }
  snapT.sort((x, y) => x - y);
  const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
  const cv = V.canvas, R = cv.getBoundingClientRect();
  // đo bằng khung hình thật: mỗi bước gửi sự kiện rồi chờ khung hình kế tiếp được vẽ
  async function fps(step, n) { await frame(); const t = performance.now(); for (let i = 0; i < n; i++) { step(i); await frame(); } return Math.round(n * 1000 / (performance.now() - t)); }
  const move = (i) => cv.dispatchEvent(new MouseEvent('mousemove', { clientX: R.left + 200 + (i % 50) * 8, clientY: R.top + 200 + (i % 30) * 6, bubbles: true }));
  const types = {}; for (const e of d.entities) types[e.type] = (types[e.type] || 0) + 1;
  const res = { view: VIEW, fullRender, prof, snapMedian: +snapT[15].toFixed(1), snapMax: +snapT[29].toFixed(1), snapHits, ents: d.entities.length, types, w: Math.round(V.w), h: Math.round(V.h), dpr: V.dpr };
  res.fpsFullRedraw = await fps(() => { V._baseKey = ''; V.redraw(); }, 20);
  res.fpsMouse = await fps(move, 60);
  res.fpsPan = await fps((i) => V.pan(i % 2 ? 7 : -7, 3), 40);
  res.fpsZoom = await fps((i) => V.zoomAt(V.w / 2, V.h / 2, i % 2 ? 1.1 : 1 / 1.1), 40);
  a.runScript('LINE'); await frame();
  res.fpsLineCmd = await fps(move, 60);
  a.cancelCmd ? a.cancelCmd() : document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await frame();
  // DLI với mọi chế độ bắt điểm bật
  const allModes = new Set(CAD.OSNAP_MODES.map((m) => m[0])); const oldModes = a.osnapModes; a.osnapModes = allModes; a.tog.osnap = true;
  a.runScript('DLI'); await frame();
  const mt = []; const timedMove = (i) => { const t = performance.now(); move(i); mt.push(performance.now() - t); };
  res.fpsDliAllSnap = await fps(timedMove, 60); mt.sort((x, y) => x - y); res.dliMoveMs = [+mt[30].toFixed(1), +mt[59].toFixed(1)];
  a.osnapModes = oldModes;
  a.cancelCmd ? a.cancelCmd() : a.submit && document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  for (const e of d.entities.slice(0, 20000)) a.selection.add(e.id); a.onSelChange && a.onSelChange();
  res.fpsMouseSel20k = await fps(move, 40);
  return JSON.stringify(res);
})()`;

const argv = process.argv.slice(2); const fi = argv.indexOf('--file'); const file = fi >= 0 ? argv.splice(fi, 2)[1] : '';
const vi = argv.indexOf('--view'); const view = vi >= 0 ? argv.splice(vi, 2)[1] : '';
const exe = argv[0] || require(path.join(__dirname, '..', 'node_modules', 'electron'));
const args = argv[0] ? [] : [path.join(__dirname, '..')];
const r = spawnSync(exe, args, { encoding: 'utf8', timeout: 180000, env: { ...process.env, CADIQQ_SMOKE: '1', CADIQQ_SMOKE_JS: js.replace('__FILE__', JSON.stringify(file)).replace('__VIEW__', JSON.stringify(view)) } });
const out = (r.stdout || '') + (r.stderr || '');
console.log(out.split(/\r?\n/).find((l) => l.startsWith('SMOKE')) || ('status=' + r.status + ' err=' + (r.error && r.error.message) + ' ' + out.slice(-1500)));
