/* Khởi chạy Electron ở chế độ tự kiểm tra rồi thoát */
'use strict';
const { spawnSync } = require('child_process');
const electron = require('electron');
const r = spawnSync(electron, ['.'], { cwd: require('path').join(__dirname, '..'), env: { ...process.env, CADIQQ_SMOKE: '1' }, encoding: 'utf8', timeout: 60000 });
const out = (r.stdout || '') + (r.stderr || '');
const line = out.split(/\r?\n/).find((l) => l.startsWith('SMOKE')) || out.split(/\r?\n/).filter((l) => /gone|SMOKE|Error/i.test(l)).join('\n');
console.log(line || out.slice(-2000));
process.exit(/^SMOKE \{/.test(line) ? 0 : 1);
