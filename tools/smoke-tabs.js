/* CADIQQ 2D - Thử nhiều bản vẽ cùng lúc trong ứng dụng thật (npm run smoke:tabs). Chạy hai lượt để thử khôi phục phiên. */
'use strict';
const { spawnSync } = require('child_process'); const fs = require('fs'), os = require('os'), path = require('path');
const root = path.join(__dirname, '..'), exe = process.argv[2] || require('electron');
const ud = path.join(os.tmpdir(), 'cadiqq-smoke'); const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cadiqq-tabs-'));
const clean = () => { fs.rmSync(path.join(ud, 'autosave'), { recursive: true, force: true }); fs.rmSync(path.join(ud, 'Local Storage'), { recursive: true, force: true }); };
const env = { ...process.env, CADIQQ_SMOKE: '1' }; delete env.ELECTRON_RUN_AS_NODE;
const run = (js, args = [], shot) => {
  const r = spawnSync(exe, [...(process.argv[2] ? [] : [root]), ...args], { cwd: root, encoding: 'utf8', timeout: 50000, env: { ...env, CADIQQ_SMOKE_JS: `(async () => { const a = CAD.app, N = window.cadNative, w = (ms) => new Promise((r) => setTimeout(r, ms)), R = {}, D = ${JSON.stringify(dir.replace(/\\/g, '/') + '/')}; const P = (n) => D.replace(/\\//g, N.platform === 'win32' ? '\\\\' : '/') + n; await CAD.DWGRS.ready(); const ok = (k, v) => { R[k] = !!v; }; const names = () => a.tabs.map((t) => a.docName(t.doc)).join(); ${js}; return JSON.stringify(R); })()`, CADIQQ_SMOKE_SHOT: shot || '' } });
  const out = (r.stdout || '') + (r.stderr || ''); const m = /^SMOKE (\{.*\})/m.exec(out); if (!m) { console.log(out.slice(-1500)); return { 'không chạy được': false }; } return JSON.parse(m[1]);
};
let bad = 0; const rep = (t, R) => { for (const [k, v] of Object.entries(R)) if (!v) bad++; console.log(t + ': ' + Object.entries(R).map(([k, v]) => (v ? '✓ ' : '✗ ') + k).join(' | ')); };
clean();
try {
  rep('Lượt 1', run(`
    await w(300); ok('khởi động: 1 thẻ', a.tabs.length === 1);
    const mk = (n, k, o) => { const d = new CAD.Doc(); d.ensureLayer('L' + k); for (let i = 0; i < k; i++) d.add({ type: 'line', p1: { x: 0, y: i }, p2: { x: 100 * k, y: i }, layer: 'L' + k }); if (o) o(d); return N.saveFile({ path: P(n), name: n, data: n.endsWith('dwg') ? CAD.DWG.write(d, { version: 'AC1024' }) : CAD.DXF.save(d), raw: true }); };
    await mk('a.dwg', 3, (d) => { d.blocks.K1 = { name: 'K1', base: { x: 0, y: 0 }, ents: [{ type: 'circle', c: { x: 0, y: 0 }, r: 5, layer: 'TRONG' }] }; d.ensureLayer('TRONG'); d.add({ type: 'insert', name: 'K1', p: { x: 5, y: 5 }, sx: 1, sy: 1, rot: 0, layer: '0' }); });
    await mk('b.dxf', 7); await mk('c.dwg', 5); await N.saveFile({ path: P('hong.dwg'), name: 'hong.dwg', data: 'AC1024 hong' });
    await a.openPaths([P('a.dwg'), P('b.dxf'), P('c.dwg')]);
    ok('mở 3 tệp', names() === 'a.dwg,b.dxf,c.dwg' && a.doc.model.length === 5); ok('hàng thẻ', document.querySelectorAll('.dtab').length === 3 && document.querySelector('.dtab.active').textContent.startsWith('c.dwg'));
    const [A, B, C] = a.tabs; const z = a.view.scale; a.view.zoomAt ? a.view.zoomAt(10, 10, 3) : (a.view.scale *= 3); const z3 = a.view.scale;
    document.querySelectorAll('.dtab')[0].click(); ok('bấm thẻ a', a.doc === A.doc && a.doc.model.length === 4 && CAD.curDoc === A.doc && a.view.doc === A.doc);
    a.selection.add(A.doc.model[3].id); a.copyClip(); a.runScript('L 0,0 9,9'); a.submit(''); ok('sửa a', A.doc.dirty && !B.doc.dirty && A.doc.model.length === 5);
    ok('dấu * trên thẻ', document.querySelectorAll('.dtab')[0].textContent.includes('*') && !document.querySelectorAll('.dtab')[1].textContent.includes('*'));
    await a.activateTab(B); a.pasteClip(); a.submit('50,50'); ok('dán sang b kèm khối, layer', B.doc.model.length === 8 && B.doc.blocks.K1 && B.doc.layer('TRONG'));
    a.undo(); ok('hoàn tác riêng từng bản', B.doc.model.length === 7 && A.doc.model.length === 5); await a.activateTab(A); a.undo(); ok('hoàn tác a', A.doc.model.length === 4); a.redo();
    await a.activateTab(C); ok('giữ khung nhìn', Math.abs(a.view.scale - z3) < 1e-9 && z3 !== z);
    await a.openPaths([P('a.dwg')]); ok('mở lại tệp đang mở: tới thẻ cũ', a.tabs.length === 3 && a.cur === A);
    await a.openPaths([P('hong.dwg')]); await w(200); document.querySelector('#modal').classList.add('hidden'); ok('tệp hỏng: bản đang mở còn nguyên', a.tabs.length === 3 && a.cur === A && A.doc.model.length === 5);
    a.stepTab(1); ok('Ctrl+Tab', a.cur === B); a.closeTab(C); ok('đóng thẻ khác', names() === 'a.dwg,b.dxf' && a.cur === B); await a.openPaths([P('c.dwg')]);
    a.closeTab(A); ok('đóng bản chưa lưu: hỏi', a.tabs.length === 3 && !document.querySelector('#modal').classList.contains('hidden') && a.cur === A);
    [...document.querySelectorAll('#modal .btn')].pop().click(); for (let i = 0; i < 40 && a.tabs.length === 3; i++) await w(50); ok('Lưu rồi đóng', a.tabs.length === 2);
    await a.openPaths([P('a.dwg')]); ok('đã lưu vào tệp', a.doc.model.length === 5); a.closeTab(a.cur);
    const r = await N.saveFile({ path: P('b.dxf'), data: '', name: 'b.dxf' }).catch(() => 0); void r; await mk('b.dxf', 7);
    a.runCommand('NEW'); ok('NEW: thẻ mới', a.tabs.length === 3 && a.doc.model.length === 0); a.runScript('REC 0,0 @50,30'); await a.activateTab(a.tabs[0]); a.runScript('C 0,0 5'); await w(1800);
    ok('phiên', JSON.parse(localStorage.getItem('cadiqq.session')).keys.length === 3); await w(300)`, [], process.env.TABS_SHOT));
  rep('Lượt 2 (khởi động lại)', run(`
    for (let i = 0; i < 60 && a.tabs.length < 3; i++) await w(50); await w(300); ok('khôi phục 3 thẻ', a.tabs.length === 3); const T = a.tabs;
    ok('bản sửa dở', T[0].doc.dirty && T[0].doc.model.length === 8); ok('bản chưa đặt tên', T.some((t) => !t.doc.filePath && t.doc.model.length === 1)); const lz = T.find((t) => t.lazy); ok('tệp chưa sửa: nạp khi bấm', lz);
    if (lz) { await a.activateTab(lz); ok('nạp thẻ lười', !lz.lazy && lz.doc.model.length === 5 && a.cur === lz); }
    a.closeAllTabs(); ok('CLOSEALL hỏi bản chưa lưu', !document.querySelector('#modal').classList.contains('hidden')); await w(300)`));
  rep('Lượt 3 (nhấp đúp hai tệp)', run(`
    for (let i = 0; i < 80 && !(a.tabByPath(P('a.dwg')) && a.tabByPath(P('c.dwg')) && !a._queued); i++) await w(50); ok('mở cả hai', a.tabByPath(P('a.dwg')) && a.tabByPath(P('c.dwg'))); ok('hiện tệp sau cùng', a.doc.fileName === 'c.dwg'); for (let i = 0; i < 60 && !a.tabs.some((t) => t.doc.dirty); i++) await w(50); ok('giữ bản sửa dở', a.tabs.some((t) => t.doc.dirty))`, [path.join(dir, 'a.dwg'), path.join(dir, 'c.dwg')]));
} finally { fs.rmSync(dir, { recursive: true, force: true }); clean(); }
console.log(bad ? bad + ' lỗi' : 'Nhiều bản vẽ: đạt'); process.exit(bad ? 1 : 0);
