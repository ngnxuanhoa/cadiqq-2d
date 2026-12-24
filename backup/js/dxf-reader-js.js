/* CADIQQ 2D - BỘ ĐỌC DXF BẰNG JAVASCRIPT (BẢN CŨ, ĐÃ THAY BẰNG RUST: rust/dwgread/src/dxf.rs).
   Không được nạp trong ứng dụng; chỉ tests/run.js nạp để so kết quả với bộ đọc Rust (CAD.DXF.parse(x, null, { engine: 'js' })).
   Cần js/dxf.js nạp trước. */
(function (CAD) {
  'use strict';
  const { decodeBytes, gv, PS_IX } = CAD.DXF._int;
  function parseJS(input, prog) {
    CAD.DXF.lastEngine = 'js';
    const text = typeof input === 'string' ? input : decodeBytes(input);
    if (prog) prog(0.05, 'read');
    const raw = text.split(/\r\n|\r|\n/);
    const pairs = [];
    for (let i = 0; i + 1 < raw.length; i += 2) {
      if (prog && (i & 0xfffff) === 0) prog(0.05 + 0.3 * i / raw.length, 'read');
      const code = parseInt(raw[i].trim(), 10);
      if (isNaN(code)) { i -= 1; continue; }
      pairs.push([code, raw[i + 1]]);
    }
    const res = { layers: [], blocks: {}, entities: [], header: {}, unsupported: {}, ltypes: {}, styles: {}, layoutObjs: [], blockRecords: {}, blockReps: {}, visParams: [] };
    const mlStyles = new Map(); // handle → nhóm mã của MLINESTYLE
    let i = 0;
    const next = () => pairs[i++];
    const peek = () => pairs[i];

    /* Gom 1 bản ghi (từ code 0 tới trước code 0 kế tiếp) */
    function record() {
      const head = next(); const rec = { type: head[1].trim(), g: [] };
      while (i < pairs.length && pairs[i][0] !== 0) rec.g.push(next());
      return rec;
    }
    while (i < pairs.length) {
      const p = next();
      if (p[0] === 0 && p[1].trim() === 'SECTION') {
        const nm = next()[1].trim();
        if (nm === 'HEADER') readHeader();
        else if (nm === 'TABLES') readTables();
        else if (nm === 'BLOCKS') readBlocks();
        else if (nm === 'ENTITIES') res.entities = readEntities('ENDSEC');
        else if (nm === 'OBJECTS') readObjects();
        else skipSection();
      }
    }
    /** OBJECTS: chỉ lấy LAYOUT (tên, thứ tự tab, khổ giấy, khối không gian giấy) */
    function readObjects() {
      while (i < pairs.length) {
        if (peek()[0] !== 0) { next(); continue; }
        const r = record(); if (r.type === 'ENDSEC') return;
        if (r.type === 'BLOCKVISIBILITYPARAMETER') { res.visParams.push(visParam(r)); continue; }
        if (r.type === 'MLINESTYLE') { const h = gv(r, 5); if (h) mlStyles.set(String(h).trim().toUpperCase(), r.g.filter((x) => x[0] !== 5 && x[0] !== 102 && x[0] !== 330 && x[0] !== 100 && x[0] !== 360)); continue; }
        if (r.type === 'WIPEOUTVARIABLES') { res.header.$WIPEOUTFRAME = { 70: String(gv(r, 70, '0')).trim() }; continue; }
        if (r.type !== 'LAYOUT') continue;
        const o = { name: '', tab: 0, w: 0, h: 0, rot: 0, br: '' };
        const ps = new Array(23).fill(0); let f70 = false; // thiết lập in (thứ tự như CAD.Layout.sheetFromPlot)
        for (const [c, v] of r.g) {
          if (c === 1) o.name = v.trim(); else if (c === 71) o.tab = +v; else if (c === 44) o.w = +v; else if (c === 45) o.h = +v; else if (c === 73) o.rot = +v; else if (c === 330) o.br = v.trim().toUpperCase(); else if (c === 7) { if (v.trim()) o.ctb = v.trim(); }
          else if (c === 70) { if (!f70) { ps[0] = +v; f70 = true; } }
          else { const j = PS_IX[c]; if (j !== undefined) ps[j] = +v; }
        }
        o.ps = ps;
        res.layoutObjs.push(o);
      }
    }
    /** Tham số hiển thị của khối động AutoCAD: danh sách mọi đối tượng (93/331) và từng trạng thái (303 tên, 94 số lượng, 331 handle) */
    function visParam(r) {
      const o = { name: '', all: [], states: [] }; let phase = 0, st = null, left = 0;
      for (const [c, v0] of r.g) {
        const v = String(v0).trim();
        if (c === 301 && !o.name) o.name = v;
        else if (c === 92) phase = 2;
        else if (phase < 2 && c === 93) { phase = 1; left = parseInt(v, 10) || 0; }
        else if (phase === 1 && c === 331 && left > 0) { o.all.push(v.toUpperCase()); left--; }
        else if (phase === 2 && c === 303) { st = { name: v, vis: [] }; o.states.push(st); left = 0; }
        else if (phase === 2 && st && c === 94) left = parseInt(v, 10) || 0;
        else if (phase === 2 && st && c === 331 && left > 0) { st.vis.push(v.toUpperCase()); left--; }
      }
      return o;
    }
    function skipSection() { while (i < pairs.length) { const p = next(); if (p[0] === 0 && p[1].trim() === 'ENDSEC') return; } }
    function readHeader() {
      let v = null;
      while (i < pairs.length) {
        const p = next();
        if (p[0] === 0 && p[1].trim() === 'ENDSEC') return;
        if (p[0] === 9) { v = p[1].trim(); res.header[v] = {}; }
        else if (v) res.header[v][p[0]] = p[1].trim();
      }
    }
    function readTables() {
      while (i < pairs.length) {
        if (peek()[0] !== 0) { next(); continue; }
        const r = record();
        if (r.type === 'ENDSEC') return;
        if (r.type === 'BLOCK_RECORD') {
          let hh = '', nm2 = '', app = '', rep = '';
          for (const [c, v] of r.g) { if (c === 5) hh = v.trim().toUpperCase(); else if (c === 2 && !app) nm2 = v.trim(); else if (c === 1001) app = v.trim(); else if (c === 1005 && app === 'AcDbBlockRepBTag') rep = v.trim().toUpperCase(); }
          if (hh) res.blockRecords[hh] = nm2.toUpperCase();
          if (rep) res.blockReps[nm2.toUpperCase()] = rep; // khối vô danh *U… là hình thể hiện của một khối động
        }
        if (r.type === 'LAYER') {
          const l = { name: '0', color: 7, lt: 'CONTINUOUS', lw: -3, on: true, frozen: false, locked: false, plot: true };
          for (const [c, v] of r.g) {
            if (c === 5) l._h = v.trim().toUpperCase();
            else if (c === 2) l.name = v.trim();
            else if (c === 62) { const n = parseInt(v, 10); l.color = Math.abs(n) || 7; l.on = n >= 0; }
            else if (c === 6) l.lt = v.trim().toUpperCase();
            else if (c === 70) { const f = parseInt(v, 10); l.frozen = !!(f & 1); l.locked = !!(f & 4); }
            else if (c === 370) { const w = parseInt(v, 10); l.lw = w >= 0 ? w / 100 : -3; }
            else if (c === 290) l.plot = v.trim() !== '0';
            else if (c === 420) { const n = parseInt(v, 10); l.color = '#' + n.toString(16).padStart(6, '0'); }
          }
          res.layers.push(l);
        } else if (r.type === 'LTYPE') {
          let name = null; const pat = [];
          for (const [c, v] of r.g) { if (c === 2) name = v.trim().toUpperCase(); else if (c === 49) pat.push(parseFloat(v)); }
          if (name) res.ltypes[name] = pat;
        } else if (r.type === 'STYLE') { // kiểu chữ: [hệ số rộng, cao cố định, góc nghiêng (rad)]
          let name = null, w = 1, h = 0, ob = 0;
          for (const [c, v] of r.g) { if (c === 2) name = v.trim().toUpperCase(); else if (c === 41) w = parseFloat(v); else if (c === 40) h = parseFloat(v); else if (c === 50) ob = parseFloat(v) * Math.PI / 180; }
          if (name) res.styles[name] = [w, h, ob];
        }
      }
    }
    function readBlocks() {
      while (i < pairs.length) {
        if (peek()[0] !== 0) { next(); continue; }
        const r = record();
        if (r.type === 'ENDSEC') return;
        if (r.type === 'BLOCK') {
          const b = { name: '', base: { x: 0, y: 0 } };
          for (const [c, v] of r.g) { if (c === 2) b.name = v.trim(); else if (c === 10) b.base.x = +v; else if (c === 20) b.base.y = +v; }
          b.entities = readEntities('ENDBLK');
          res.blocks[b.name.toUpperCase()] = b;
        }
      }
    }
    function readEntities(endTag) {
      const list = [];
      while (i < pairs.length) {
        if (peek()[0] !== 0) { next(); continue; }
        const r = record();
        if (r.type === endTag || r.type === 'ENDSEC') return list;
        if (r.type === 'POLYLINE') {
          r.vertices = [];
          while (i < pairs.length) { const v = record(); if (v.type === 'VERTEX') r.vertices.push(v); else break; }
        } else if (r.type === 'INSERT' && parseInt(gv(r, 66, '0'), 10) === 1) { // ATTRIB … SEQEND đi theo INSERT
          r.attribs = [];
          while (i < pairs.length && peek()[0] === 0 && peek()[1].trim() === 'ATTRIB') r.attribs.push(record());
          if (i < pairs.length && peek()[0] === 0 && peek()[1].trim() === 'SEQEND') record();
        }
        list.push(r);
      }
      return list;
    }
    // MLINE chỉ trỏ tới kiểu (340): chép dữ liệu kiểu vào cuối bản ghi, sau dấu [100, 'AcDbMlineStyle'] (bộ đọc DWG ghi y như vậy)
    if (mlStyles.size) {
      const fix = (L) => { for (const r of L || []) if (r.type === 'MLINE' && !r.g.some((x) => x[0] === 100 && x[1] === 'AcDbMlineStyle')) { const st = mlStyles.get(String(gv(r, 340, '')).trim().toUpperCase()); if (st) r.g.push([100, 'AcDbMlineStyle'], ...st); } };
      fix(res.entities); for (const k in res.blocks) fix(res.blocks[k].entities);
    }
    return res;
  }
  CAD.DXF.parseJS = parseJS;
})(typeof globalThis !== 'undefined' ? globalThis.CAD : self.CAD);
