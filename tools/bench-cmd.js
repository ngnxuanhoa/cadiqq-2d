/* CADIQQ - Đo một lệnh vẽ khi rê chuột trên bản vẽ đang tự lưu (thời gian xử lý mỗi lần rê, tần số khung hình)
 * node tools/bench-cmd.js [CADIQQ.exe] [--cmd "A"] [--steps 2]
 * Lệnh chạy với mọi chế độ bắt điểm; mỗi bước bấm 1 điểm rồi rê chuột 60 lần. */
'use strict';
const { spawnSync } = require('child_process');
const path = require('path');
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv.splice(i, 2)[1] : d; };
const cmd = opt('--cmd', 'A'), steps = +opt('--steps', 3);
const js = `(async () => {
  const a = CAD.app, d = a.doc, V = a.view; V.zoomExtents(); await new Promise((r) => setTimeout(r, 400));
  const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
  const cv = V.canvas, R = cv.getBoundingClientRect();
  const res = { ents: d.entities.length, modes: [...a.osnapModes], tog: a.tog, steps: [] };
  const types = {}; for (const e of d.entities) types[e.type] = (types[e.type] || 0) + 1; res.types = types;
  a.submit(${JSON.stringify(cmd)}); await frame();
  for (let st = 0; st < ${steps}; st++) {
    const parts = { snap: 0, pick: 0, preview: 0, render: 0 };
    const wrap = (o, k, n) => { const f = o[k]; o[k] = function () { const t = performance.now(); try { return f.apply(this, arguments); } finally { parts[n] += performance.now() - t; } }; return () => { o[k] = f; }; };
    const un = [wrap(CAD.Snap, 'findAll', 'snap'), wrap(a, 'pick', 'pick'), wrap(a, 'refreshPreview', 'preview'), wrap(V, 'render', 'render')];
    const mt = []; const t0 = performance.now();
    for (let i = 0; i < 60; i++) {
      const x = R.left + V.w * (0.3 + 0.4 * ((i * 7 + st * 11) % 60) / 60), y = R.top + V.h * (0.3 + 0.4 * ((i * 13 + st * 5) % 60) / 60);
      const t = performance.now(); a.onMouseMove({ clientX: x, clientY: y, shiftKey: false }); mt.push(performance.now() - t); await frame();
    }
    const fps = Math.round(60000 / (performance.now() - t0)); un.forEach((f) => f());
    mt.sort((p, q) => p - q); for (const k in parts) parts[k] = +(parts[k] / 60).toFixed(2);
    res.steps.push({ prompt: a.req && a.req.prompt, fps, moveMedian: +mt[30].toFixed(2), moveMax: +mt[59].toFixed(2), perMove: parts, snapped: V.snapMark && V.snapMark.type });
    const x = R.left + V.w * (0.35 + st * 0.1), y = R.top + V.h * (0.4 + st * 0.07);
    a.onMouseMove({ clientX: x, clientY: y }); a.onMouseDown({ clientX: x, clientY: y, button: 0, shiftKey: false, preventDefault() {} }); await frame();
  }
  return JSON.stringify(res);
})()`;
const exe = argv[0] || require(path.join(__dirname, '..', 'node_modules', 'electron'));
const args = argv[0] ? [] : [path.join(__dirname, '..')];
const r = spawnSync(exe, args, { encoding: 'utf8', timeout: 180000, env: { ...process.env, CADIQQ_SMOKE: '1', CADIQQ_SMOKE_JS: js } });
const out = (r.stdout || '') + (r.stderr || '');
console.log(out.split(/\r?\n/).find((l) => l.startsWith('SMOKE')) || ('status=' + r.status + ' ' + out.slice(-1500)));
