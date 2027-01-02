/* Kiểm thử luồng DWG trong Electron với bộ chuyển đổi giả lập (không cần cài ODA thật) */
'use strict';
const { spawnSync } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm');
const root = path.join(__dirname, '..');
const ctx = { console, TextDecoder, TextEncoder, WebAssembly, Buffer, performance }; ctx.globalThis = ctx; vm.createContext(ctx);
for (const f of ['geom', 'entities', 'xline', 'curves', 'rtree', 'glk-wasm', 'gl', 'hatch', 'blocks', 'xclip', 'symbols', 'tolerance', 'layout', 'doc', 'dxf', 'dxf2018', 'dwgrs-wasm', 'dwgrs']) vm.runInContext(fs.readFileSync(path.join(root, 'js', f + '.js'), 'utf8'), ctx);
const d = new ctx.CAD.Doc(); d.add({ type: 'line', p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 } }); d.add({ type: 'circle', c: { x: 50, y: 50 }, r: 20 });
ctx.CAD.Layout.newLayout(d, 'Sheet 1', { paper: 'A3', style: 'CK' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cadiqq-dwgtest-'));
const inF = path.join(tmp, 'Ban ve thu.dwg'), outF = path.join(tmp, 'saved.dwg');
fs.writeFileSync(inF, 'AC1032-FAKEDWG\n' + ctx.CAD.DXF.save(d), 'latin1');
const electron = require('electron');
const r = spawnSync(electron, ['.'], { cwd: root, encoding: 'utf8', timeout: 90000,
  env: { ...process.env, CADIQQ_SMOKE: '1', CADIQQ_ODA: path.join(__dirname, 'fake-oda.js'), CADIQQ_SMOKE_DWG: inF, CADIQQ_SMOKE_OUT: outF } });
const out = (r.stdout || '') + (r.stderr || '');
const line = out.split(/\r?\n/).find((l) => l.startsWith('SMOKE')) || out.slice(-1500);
console.log(line);
let ok = false;
try { const j = JSON.parse(line.slice(6)); const saved = fs.readFileSync(outF, 'latin1');
  ok = j.oda && j.fmt === 'DWG' && j.ents === 2 && j.layouts === 1 && j.saved && saved.startsWith('AC1032-FAKEDWG\n') && saved.includes('AC1032');
  console.log('DWG round-trip:', ok ? 'OK' : 'FAIL', '| saved bytes', saved.length);
} catch (e) { console.log('FAIL', e.message); }
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(ok ? 0 : 1);
