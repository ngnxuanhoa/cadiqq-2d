/* CADIQQ - Đọc/ghi DXF (ASCII). Đọc: R12 → R2018. Ghi: AC1009 (R12) tương thích AutoCAD, BricsCAD, LibreCAD, ZWCAD... */
(function (CAD) {
  'use strict';
  const G = CAD.G, E = CAD.E, M = CAD.M;
  const D2R = Math.PI / 180;

  /* ================== GIẢI MÃ ================== */
  function decodeBytes(buf) {
    const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    let txt = new TextDecoder('utf-8', { fatal: false }).decode(u8);
    if (txt.indexOf('\uFFFD') >= 0) {
      const m = /\$DWGCODEPAGE\s*\r?\n\s*3\s*\r?\n\s*(\S+)/.exec(txt);
      const cp = m ? m[1].toUpperCase() : 'ANSI_1252';
      const map = { ANSI_1258: 'windows-1258', ANSI_1252: 'windows-1252', ANSI_1250: 'windows-1250', ANSI_1251: 'windows-1251', ANSI_932: 'shift_jis', ANSI_936: 'gbk', ANSI_949: 'euc-kr', ANSI_950: 'big5' };
      try { txt = new TextDecoder(map[cp] || 'windows-1252').decode(u8); } catch (e) { /* giữ utf-8 */ }
    }
    return txt;
  }
  const unescapeText = (s) => s
    .replace(/\\U\+([0-9A-Fa-f]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/%%[cC]/g, 'Ø').replace(/%%[dD]/g, '°').replace(/%%[pP]/g, '±').replace(/%%%/g, '%')
    .replace(/%%[uUoO]/g, '');
  const mtextPlain = (s) => unescapeText(s)
    .replace(/\\P/g, '\n').replace(/\\~/g, ' ')
    .replace(/\\[ACcFfHhQqTtWwp][^;\\]*;/g, '').replace(/\^I/g, '\t').replace(/\^J/g, '\n')
    .replace(/\\S([^;^#/]*)[\^#/]([^;]*);/g, '$1/$2')
    .replace(/\\[LlOoKk]/g, '').replace(/\\\\/g, '\\').replace(/[{}]/g, '');

  /* ================== ĐỌC ================== */
  function parse(input, prog) {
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
    const res = { layers: [], blocks: {}, entities: [], header: {}, unsupported: {}, ltypes: {}, layoutObjs: [], blockRecords: {}, blockReps: {}, visParams: [] };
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
        if (r.type !== 'LAYOUT') continue;
        const o = { name: '', tab: 0, w: 0, h: 0, rot: 0, br: '' };
        for (const [c, v] of r.g) { if (c === 1) o.name = v.trim(); else if (c === 71) o.tab = +v; else if (c === 44) o.w = +v; else if (c === 45) o.h = +v; else if (c === 73) o.rot = +v; else if (c === 330) o.br = v.trim().toUpperCase(); }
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
    return res;
  }

  /* ----- Chuyển bản ghi → entity ----- */
  const gv = (rec, code, def) => { const g = rec.g; for (let i = 0; i < g.length; i++) { const x = g[i]; if (x[0] === code) return x[1]; } return def; }; // vòng chỉ số: nhanh hơn for…of + tách mảng nhiều lần
  const gn = (rec, code, def = 0) => { const v = gv(rec, code); return v === undefined ? def : parseFloat(v); };
  const gAll = (rec, code) => rec.g.filter((x) => x[0] === code).map((x) => x[1]);
  /** Elip/spline CADIQQ ghi kèm XDATA (R12: đa tuyến xấp xỉ; R2018: giữ điểm đi qua, spline kín tuần hoàn) */
  const curveX = (rec) => {
    const xs = xdata(rec, 'CADIQQ'); if (!xs || !/"t":"curve"/.test(xs)) return null;
    try { const j = JSON.parse(xs); if (j.t === 'curve' && j.e && (j.e.type === 'ellipse' || j.e.type === 'spline')) return j.e; } catch (err) { /* bỏ qua */ }
    return null;
  };
  const pt = (rec, cx) => ({ x: gn(rec, cx), y: gn(rec, cx + 10) });

  function common(rec) {
    const o = { layer: (gv(rec, 8, '0') || '0').trim() };
    const c = gv(rec, 62); o.color = c === undefined ? 'BYLAYER' : (parseInt(c, 10) === 256 ? 'BYLAYER' : (parseInt(c, 10) === 0 ? 'BYBLOCK' : Math.abs(parseInt(c, 10))));
    const tc = gv(rec, 420); if (tc !== undefined) o.color = '#' + parseInt(tc, 10).toString(16).padStart(6, '0');
    const lt = gv(rec, 6); o.lt = lt ? lt.trim().toUpperCase() : 'BYLAYER'; if (o.lt === 'BYBLOCK') o.lt = 'BYLAYER';
    const lw = gv(rec, 370); o.lw = lw === undefined ? -1 : (parseInt(lw, 10) >= 0 ? parseInt(lw, 10) / 100 : -1);
    const lts = gn(rec, 48, 1); if (lts > 0 && Math.abs(lts - 1) > 1e-12) o.lts = lts; // tỉ lệ nét riêng của đối tượng
    return o;
  }
  /** Xử lý trục pháp tuyến (OCS) khi extrusion Z = -1 (phổ biến với đối tượng đối xứng gương) */
  const ocsFlip = (rec) => gn(rec, 230, 1) < 0;

  function convert(rec, ctx) {
    const o = common(rec); const flip = ocsFlip(rec);
    const fx = (p) => flip ? { x: -p.x, y: p.y } : p;
    if (rec.type === 'LWPOLYLINE' && /"t":"vpclip"/.test(xdata(rec, 'CADIQQ') || '')) return []; // đường bao cắt của khung nhìn chữ L
    if (parseInt(gv(rec, 60, '0'), 10) === 1) return []; // đối tượng ẩn (mã 60 = 1)
    switch (rec.type) {
      case 'LINE': return [Object.assign(o, { type: 'line', p1: pt(rec, 10), p2: pt(rec, 11) })];
      case 'CIRCLE': return [Object.assign(o, { type: 'circle', c: fx(pt(rec, 10)), r: gn(rec, 40) })];
      case 'ARC': {
        let a1 = gn(rec, 50) * D2R, a2 = gn(rec, 51) * D2R;
        if (flip) { const t = Math.PI - a2; a2 = Math.PI - a1; a1 = t; }
        return [Object.assign(o, { type: 'arc', c: fx(pt(rec, 10)), r: gn(rec, 40), a1: G.normAng(a1), a2: G.normAng(a2) })];
      }
      case 'LWPOLYLINE': {
        const pts = []; let cur = null;
        for (const [c, v] of rec.g) {
          if (c === 10) { cur = { x: +v, y: 0, b: 0 }; pts.push(cur); }
          else if (c === 20 && cur) cur.y = +v;
          else if (c === 42 && cur) cur.b = +v;
        }
        const P = pts.map((p) => flip ? { x: -p.x, y: p.y, b: -p.b } : p);
        return [Object.assign(o, { type: 'pline', pts: P, closed: !!(parseInt(gv(rec, 70, '0'), 10) & 1) })];
      }
      case 'POLYLINE': {
        { const xs = curveX(rec); if (xs) return [Object.assign(o, xs)]; }
        const f = parseInt(gv(rec, 70, '0'), 10);
        if (f & (16 | 64)) { ctx.unsupported['POLYLINE 3D-MESH'] = (ctx.unsupported['POLYLINE 3D-MESH'] || 0) + 1; return []; }
        const pts = rec.vertices.filter((v) => !(parseInt(gv(v, 70, '0'), 10) & 16)).map((v) => ({ x: gn(v, 10), y: gn(v, 20), b: gn(v, 42) }));
        const P = pts.map((p) => flip ? { x: -p.x, y: p.y, b: -p.b } : p);
        return [Object.assign(o, { type: 'pline', pts: P, closed: !!(f & 1) })];
      }
      case 'POINT': return [Object.assign(o, { type: 'point', p: pt(rec, 10) })];
      case 'SOLID': case 'TRACE': case '3DFACE': {
        const p = [pt(rec, 10), pt(rec, 11), pt(rec, 12), pt(rec, 13)];
        if (rec.type === '3DFACE') { const q = p[2]; p[2] = p[3]; p[3] = q; }
        return [Object.assign(o, { type: rec.type === '3DFACE' ? 'pline' : 'solid', pts: rec.type === '3DFACE' ? [p[0], p[1], p[3], p[2]].map((q) => ({ x: q.x, y: q.y, b: 0 })) : p, closed: true })];
      }
      case 'TEXT': case 'ATTRIB': case 'ATTDEF': {
        if (rec.type === 'ATTDEF') return [Object.assign(o, attGeom(rec), { type: 'attdef', tag: (gv(rec, 2, '') || '').trim(), prompt: unescapeText(gv(rec, 3, '') || ''), def: unescapeText(gv(rec, 1, '') || '') }, attFlags(rec))];
        const ha = parseInt(gv(rec, 72, '0'), 10), va = parseInt(gv(rec, rec.type === 'TEXT' ? 73 : 74, '0'), 10);
        let p = pt(rec, 10); if ((ha !== 0 || va !== 0) && gv(rec, 11) !== undefined) p = pt(rec, 11);
        if (ha === 3 || ha === 5) p = pt(rec, 10);
        return [Object.assign(o, { type: 'text', p, h: gn(rec, 40, 2.5), rot: gn(rec, 50) * D2R, text: unescapeText(gv(rec, 1, '')), ha: ha > 2 ? (ha === 4 ? 1 : 0) : ha, va: ha === 4 ? 2 : va, wf: gn(rec, 41, 1) })];
      }
      case 'MTEXT': {
        { const k = rec.g.findIndex((x) => x[0] === 101); if (k >= 0) rec = { type: rec.type, g: rec.g.slice(0, k) }; } // bỏ "Embedded Object" (DXF 2018): mã 10/11 trong đó không phải của MTEXT
        const s = gAll(rec, 3).join('') + gv(rec, 1, '');
        const att = parseInt(gv(rec, 71, '1'), 10);
        let rot = gn(rec, 50) * D2R; if (gv(rec, 11) !== undefined) rot = Math.atan2(gn(rec, 21), gn(rec, 11));
        return [Object.assign(o, { type: 'text', p: pt(rec, 10), h: gn(rec, 40, 2.5), rot, text: mtextPlain(s), ha: (att - 1) % 3, va: 3 - Math.floor((att - 1) / 3) === 1 ? 1 : 3 - Math.floor((att - 1) / 3) })];
      }
      case 'ELLIPSE': { // tâm, trục lớn theo WCS; pháp tuyến âm → tham số chạy ngược chiều
        const c = pt(rec, 10), mj = pt(rec, 11); let ratio = gn(rec, 40, 1); if (!(ratio > 0)) return [];
        let t1 = gn(rec, 41, 0), t2 = gn(rec, 42, Math.PI * 2); const full = Math.abs(t2 - t1) >= Math.PI * 2 - 1e-9 || Math.abs(t2 - t1) < 1e-12;
        if (G.len(mj) < 1e-12) return [];
        const e = Object.assign(o, { type: 'ellipse', c, maj: mj, ratio: Math.min(1, ratio), t1: full ? 0 : G.normAng(t1), t2: full ? Math.PI * 2 : G.normAng(t2) });
        if (flip) { if (!full) { const a1 = G.normAng(-e.t2), a2 = G.normAng(-e.t1); e.t1 = a1; e.t2 = a2; } }
        if (ratio > 1) CAD.E.transform(e, [1, 0, 0, 1, 0, 0]); // chuẩn hoá trục
        return [e];
      }
      case 'SPLINE': {
        const xs = curveX(rec); if (xs) return [Object.assign(o, xs)];
        const fit = [], ctrl = [];
        const xs10 = gAll(rec, 10), ys10 = gAll(rec, 20), xs11 = gAll(rec, 11), ys11 = gAll(rec, 21);
        xs10.forEach((x, k) => ctrl.push({ x: +x, y: +ys10[k] })); xs11.forEach((x, k) => fit.push({ x: +x, y: +ys11[k] }));
        const knots = gAll(rec, 40).map(Number), w = gAll(rec, 41).map(Number); const deg = Math.max(1, parseInt(gv(rec, 71, '3'), 10) || 3);
        const fl = parseInt(gv(rec, 70, '0'), 10) || 0; const CV = CAD.Curves;
        let sp = null;
        if (ctrl.length >= deg + 1 && knots.length === ctrl.length + deg + 1) sp = { deg, knots, ctrl };
        else if (ctrl.length >= 2 && (fl & 2) && knots.length === ctrl.length + 2 * deg + 1) sp = { deg, knots, ctrl: [...ctrl, ...ctrl.slice(0, deg)] }; // tuần hoàn: đỉnh không lặp lại
        if (sp && (fl & 4) && w.length >= ctrl.length && w.some((x) => Math.abs(x - 1) > 1e-12)) sp.w = sp.ctrl.map((_, k) => w[k % ctrl.length]);
        if (!sp && fit.length >= 2) sp = CV.fitSpline(fit, !!(fl & 1));
        if (!sp && ctrl.length >= 2) sp = CV.cvSpline(ctrl, deg, !!(fl & 1));
        if (!sp) return [];
        if (fit.length >= 2 && !sp.fit) sp.fit = fit;
        return [Object.assign(o, { type: 'spline' }, sp)];
      }
      case 'DIMENSION': return convertDim(rec, o, ctx);
      case 'LEADER': {
        const xs = gAll(rec, 10), ys = gAll(rec, 20); const pts = xs.map((x, k) => ({ x: +x, y: +ys[k], b: 0 }));
        return pts.length >= 2 ? [Object.assign(o, { type: 'pline', pts, closed: false })] : [];
      }
      case 'INSERT': return convertInsert(rec, o, ctx);
      case 'HATCH': return convertHatch(rec, o, ctx);
      case 'VIEWPORT': {
        const id = parseInt(gv(rec, 69, '0'), 10); const c = pt(rec, 10); const wd = gn(rec, 40), ht = gn(rec, 41);
        const xd = xdata(rec, 'CADIQQ'); let j = null; if (xd) { try { j = JSON.parse(xd); } catch (err) { j = null; } }
        if (id === 1 || (j && j.t === 'layout')) { ctx.paperVp = { w: wd, h: ht, j }; return []; }
        if (!(wd > 0 && ht > 0)) return [];
        if (j && j.t === 'vport') { return [Object.assign(o, { type: 'vport', p: c, w: wd, h: ht, vc: j.vc, scale: j.scale, locked: false }, j.cut && j.cut.w > 0 ? { cut: { w: +j.cut.w, h: +j.cut.h } } : {},
          Array.isArray(j.clip) && j.clip.length >= 3 ? { clip: j.clip.map((q) => ({ x: +q.x, y: +q.y })) } : {}, j.twist ? { twist: +j.twist } : {}, Array.isArray(j.frz) && j.frz.length ? { frz: j.frz.map(String) } : {})]; }
        let vh = gn(rec, 45, 0), vc = pt(rec, 12);
        const tw = G.normAng(gn(rec, 51, 0) * D2R); // VIEWTWIST: 12/22 là tâm trong DCS → đổi về WCS
        if (Math.abs(tw) > 1e-12 && Math.abs(tw - G.TAU) > 1e-12) { const c0 = Math.cos(tw), s0 = Math.sin(tw); vc = { x: c0 * vc.x + s0 * vc.y, y: -s0 * vc.x + c0 * vc.y }; o.twist = tw; }
        { const tg = pt(rec, 17); if (tg.x || tg.y) vc = { x: vc.x + tg.x, y: vc.y + tg.y }; } // 12/22 tính từ điểm nhìn (VIEWTARGET 17/27)
        const frzH = [...gAll(rec, 331), ...gAll(rec, 341)].map((x) => String(x).trim().toUpperCase()); if (frzH.length) o._frzH = frzH;
        if ((parseInt(gv(rec, 90, '0'), 10) & 65536) && gv(rec, 340)) o._clipH = String(gv(rec, 340)).trim().toUpperCase();
        if (!(vh > 0)) { // R12: XDATA ACAD MVIEW → 1040: xoắn, chiều cao, tâm X, tâm Y
          let on = false; const f40 = [];
          for (const [cd, v] of rec.g) { if (cd === 1001) on = v.trim() === 'ACAD'; else if (on && cd === 1040) f40.push(+v); }
          if (f40.length >= 4) { vh = f40[1]; vc = { x: f40[2], y: f40[3] }; }
        }
        if (!(vh > 0)) return [];
        return [Object.assign(o, { type: 'vport', p: c, w: wd, h: ht, vc, scale: ht / vh, locked: false })];
      }
      case 'TOLERANCE': {
        const rows = CAD.Tol.parseAcadTol(gv(rec, 1, '')); if (!rows.length) return [];
        const d = pt(rec, 11); const rot = d.x || d.y ? Math.atan2(d.y, d.x) : 0;
        const xs = xdata(rec, 'CADIQQ'); let j = null; if (xs) { try { j = JSON.parse(xs); } catch (err) { j = null; } }
        if (j && j.t === 'fcf') return [Object.assign(o, { type: 'fcf', p: j.p, rot: j.rot || 0, h: j.h, rows: j.rows })];
        return [Object.assign(o, { type: 'fcf', p: pt(rec, 10), rot: G.normAng(rot), h: ctx.dimtxt || 2.5, rows })];
      }
      default:
        ctx.unsupported[rec.type] = (ctx.unsupported[rec.type] || 0) + 1; return [];
    }
  }

  /** Vị trí / cỡ / căn lề của ATTDEF / ATTRIB (căn lề dọc ở mã 74) */
  function attGeom(rec) {
    const ha = parseInt(gv(rec, 72, '0'), 10), va = parseInt(gv(rec, 74, '0'), 10);
    let p = pt(rec, 10); if ((ha !== 0 || va !== 0) && gv(rec, 11) !== undefined && ha !== 3 && ha !== 5) p = pt(rec, 11);
    const g = { p, h: gn(rec, 40, 2.5), rot: G.normAng(gn(rec, 50) * D2R), ha: ha > 2 ? (ha === 4 ? 1 : 0) : ha, va: ha === 4 ? 2 : va };
    const wf = gn(rec, 41, 1); if (wf !== 1) g.wf = wf;
    return g;
  }
  const attFlags = (rec) => { const f = parseInt(gv(rec, 70, '0'), 10) || 0; const o = {}; if (f & 1) o.hidden = true; if (f & 2) o.constant = true; return o; };

  /** Nội suy B-spline (de Boor) thành điểm */
  function bspline(ctrl, knots, deg) {
    const n = ctrl.length; if (n < 2) return ctrl;
    if (!knots || knots.length !== n + deg + 1) { return ctrl; }
    const out = []; const t0 = knots[deg], t1 = knots[n]; const steps = Math.max(32, n * 12);
    for (let s = 0; s <= steps; s++) {
      let t = t0 + (t1 - t0) * s / steps; if (s === steps) t = t1 - 1e-10;
      let k = deg; while (k < n - 1 && t >= knots[k + 1]) k++;
      const d = []; for (let j = 0; j <= deg; j++) d.push({ ...ctrl[k - deg + j] });
      for (let r = 1; r <= deg; r++) for (let j = deg; j >= r; j--) {
        const i0 = k - deg + j; const den = knots[i0 + deg - r + 1] - knots[i0]; const a = den === 0 ? 0 : (t - knots[i0]) / den;
        d[j] = { x: (1 - a) * d[j - 1].x + a * d[j].x, y: (1 - a) * d[j - 1].y + a * d[j].y };
      }
      out.push(d[deg]);
    }
    return out;
  }

  function convertDim(rec, o, ctx) {
    const t = parseInt(gv(rec, 70, '0'), 10) & 7;
    let txt = gv(rec, 1, ''); txt = txt === '<>' ? '' : unescapeText(txt);
    const p10 = pt(rec, 10), p11 = pt(rec, 11), p13 = pt(rec, 13), p14 = pt(rec, 14), p15 = pt(rec, 15), p16 = pt(rec, 16);
    o.type = 'dim'; o.txt = txt;
    const xd = xdata(rec, 'CADIQQ'); let j = null; if (xd) { try { j = JSON.parse(xd); } catch (err) { j = null; } }
    if (j && j.t === 'tol') { o.tol = j.tol; o.txt = j.txt || ''; }
    else if (txt) { // Nhận dạng dung sai từ chữ thay thế của AutoCAD
      const num = (v) => parseFloat(String(v).replace('−', '-'));
      let m;
      if ((m = /^<>\s*\{?(?:\\H[\d.]+x;)?\\S\s*([+\-−]?[\d.]+)\s*\^\s*([+\-−]?[\d.]+)\s*;\}?$/.exec(txt))) { o.tol = { mode: 'dev', up: num(m[1]), lo: num(m[2]) }; o.txt = ''; }
      else if ((m = /^<>\s*(?:±|%%[pP])\s*([\d.]+)$/.exec(txt))) { o.tol = { mode: 'sym', up: num(m[1]) }; o.txt = ''; }
      else if ((m = /^<>\s*((?:JS|[A-Z])\d{1,2}(?:\/(?:js|[a-z])\d{1,2})?|(?:js|[a-z])\d{1,2})$/.exec(txt))) { o.tol = { mode: 'fit', fit: m[1] }; o.txt = ''; }
    }
    if (t === 0 || t === 1) {
      Object.assign(o, { dt: t === 0 ? 'linear' : 'aligned', p1: p13, p2: p14, p3: p10, rot: gn(rec, 50) * D2R });
      return [o];
    }
    if (t === 4 || t === 3) {
      const c = t === 4 ? p10 : G.mid(p10, p15); const r = G.dist(c, p15);
      let tp = p11; if (G.dist(c, tp) < 1e-9) tp = p15;
      const ll = gn(rec, 40); if (ll > 1e-9 && r > 1e-12) tp = G.polar(c, G.ang(c, p15), r + ll); // đường dẫn: tâm → điểm trên đường tròn, dài thêm 40
      Object.assign(o, { dt: t === 4 ? 'radius' : 'diameter', c, r, tp });
      return [o];
    }
    if (t === 2) {
      const x = G.lineLine(p13, p14, p15, p10); if (!x) return [];
      const c = x.pt; const r = G.dist(c, p16);
      const dirs = [G.ang(c, p14), G.ang(c, p13), G.ang(c, p10), G.ang(c, p15)];
      const far = (a, b) => G.dist(c, a) > G.dist(c, b) ? a : b;
      const q1 = far(p13, p14), q2 = far(p15, p10);
      let a1 = G.ang(c, q1), a2 = G.ang(c, q2); const am = G.ang(c, p16);
      const cands = [[a1, a2], [a2, a1], [a1 + Math.PI, a2], [a2, a1 + Math.PI], [a1, a2 + Math.PI], [a2 + Math.PI, a1]];
      for (const [s, e] of cands) if (G.angOnArc(am, s, e) && G.sweep(s, e) < Math.PI) { a1 = G.normAng(s); a2 = G.normAng(e); break; }
      void dirs;
      Object.assign(o, { dt: 'angular', c, r, a1, a2, q1, q2 });
      return [o];
    }
    // Loại khác (tọa độ, góc 3 điểm...) → bung khối hình học
    const bn = (gv(rec, 2, '') || '').trim().toUpperCase();
    if (bn && ctx.blocks[bn]) return expandBlock(ctx.blocks[bn], [1, 0, 0, 1, 0, 0], o, ctx, 0);
    return [];
  }

  /** INSERT → tham chiếu khối (giữ liên kết). MINSERT → nhiều tham chiếu. XDATA CADIQQ → khôi phục mặt cắt */
  function convertInsert(rec, o, ctx) {
    const xd = xdata(rec, 'CADIQQ'); let dynX = null;
    if (xd) { try { const j = JSON.parse(xd); if (j.t === 'hatch') { ctx.usedByHatch.add((gv(rec, 2, '') || '').trim().toUpperCase()); return [Object.assign(o, { type: 'hatch', loops: j.loops, pat: j.pat, scale: j.scale, ang: j.ang, org: j.org }, j.pdef ? { pdef: j.pdef } : {}, j.grad ? { grad: j.grad } : {})]; }
      if (j.t === 'tblock') { ctx.usedByHatch.add((gv(rec, 2, '') || '').trim().toUpperCase()); return [Object.assign(o, { type: 'tblock', p: j.p, w: j.w, h: j.h, style: j.style, ml: j.ml, mo: j.mo, f: j.f || {} })]; }
      if (j.t === 'fcf') { ctx.usedByHatch.add((gv(rec, 2, '') || '').trim().toUpperCase()); return [Object.assign(o, { type: 'fcf', p: j.p, rot: j.rot || 0, h: j.h, rows: j.rows })]; }
      if (j.t === 'dyn' && j.name && ctx.blocks[String(j.name).toUpperCase()]) dynX = j; } catch (e) { /* bỏ qua */ } }
    const name = dynX ? String(dynX.name) : (gv(rec, 2, '') || '').trim(); if (!ctx.blocks[name.toUpperCase()]) return [];
    // ATTRIB → giá trị thuộc tính theo TAG
    let atts = null;
    let attW = null; // vị trí ATTRIB (thế giới) — so với ATTDEF sau khi đọc xong để giữ thuộc tính đã dời riêng
    if (rec.attribs && rec.attribs.length) { atts = {}; for (const a of rec.attribs) { const t = (gv(a, 2, '') || '').trim().toUpperCase(); if (t) { atts[t] = unescapeText(gv(a, 1, '') || ''); if (ctx.depth === 0) { const g = attGeom(a); if (ocsFlip(a)) g.p = { x: -g.p.x, y: g.p.y }; Object.assign(g, common(a), attFlags(a)); (attW || (attW = {}))[t] = g; } } } }
    let ip = pt(rec, 10); let sx = gn(rec, 41, 1); const sy = gn(rec, 42, 1); let rot = gn(rec, 50) * D2R;
    const cols = Math.max(1, parseInt(gv(rec, 70, '1'), 10) || 1), rows = Math.max(1, parseInt(gv(rec, 71, '1'), 10) || 1);
    const cs = gn(rec, 44), rs = gn(rec, 45);
    const flip = ocsFlip(rec);
    const out = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      let p = G.add(ip, G.rot({ x: c * cs, y: r * rs }, { x: 0, y: 0 }, rot));
      const e = Object.assign({}, o, { type: 'insert', name, p, sx, sy, rot });
      if (atts) e.atts = Object.assign({}, atts);
      if (attW && rows * cols === 1) e._attW = attW;
      if (dynX && dynX.v) e.dyn = Object.assign({}, dynX.v);
      if (flip) { e.p = { x: -p.x, y: p.y }; e.rot = G.normAng(-rot); e.sx = -sx; }
      e.rot = G.normAng(e.rot);
      out.push(e);
    }
    return out;
  }
  const xdata = (rec, app) => {
    let on = false; const parts = [];
    for (const [c, v] of rec.g) { if (c === 1001) on = v.trim() === app; else if (on && c === 1000) parts.push(v); }
    return parts.length ? parts.join('') : null;
  };

  /** Liên kết gốc của AutoCAD (HATCH 71 = 1, mỗi vòng 97 + 330) → liên kết của CADIQQ.
   *  Vòng do đúng một đối tượng kín tạo nên → "chọn đối tượng"; còn lại → "chọn điểm" bên trong vùng (điểm chọn 98 nếu hợp lệ). */
  function nativeAssoc(e, N, hmap, list, byId, doc) {
    const H = CAD.Hatch; const get = (h) => { const o = hmap.get(h); return o && list.includes(o) ? o : null; };
    const per = N.loopsH.map((hs) => hs.map(get));
    if (per.some((os) => os.some((o) => !o)) || !per.some((os) => os.length)) return; // thiếu đối tượng biên → mặt cắt thường
    const sel = [], src = [], seeds = [], outer = [];
    const polys = H.polys(e);
    const used = new Set();
    // vòng ngoài (cờ external, hoặc vòng đầu) cùng các đảo bên trong nó → một điểm chọn
    e.loops.forEach((l, i) => {
      const os = per[i];
      if (os.length === 1 && H.loopFromEntity(os[0]) && !used.has(i)) { sel.push(os[0].id); used.add(i); return; }
    });
    const rest = e.loops.map((l, i) => i).filter((i) => !used.has(i));
    if (rest.length) {
      const outers = rest.filter((i) => N.ext[i] || !rest.some((j) => j !== i && H.inside([polys[j]], polys[i][0])));
      for (const i of outers) {
        const isl = rest.filter((j) => j !== i && H.inside([polys[i]], polys[j][0]));
        const region = [polys[i], ...isl.map((j) => polys[j])];
        let sd = (N.seeds || []).find((p) => H.inside(region, p));
        if (!sd) sd = interiorPoint(region); if (!sd) return;
        seeds.push(sd); outer.push(per[i].map((o) => o.id));
        for (const j of [i, ...isl]) for (const o of per[j]) if (!src.includes(o.id)) src.push(o.id);
      }
    }
    e.assoc = { seeds, outer, src, sel }; H.stampAssoc(e, byId, doc);
  }
  /** Một điểm nằm trong vùng (vòng ngoài trừ các đảo): giữa đoạn trong dài nhất trên vài đường quét ngang */
  function interiorPoint(region) {
    const P = region[0]; let y0 = Infinity, y1 = -Infinity; for (const p of P) { y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
    let best = null, bw = 0;
    for (const f of [0.5, 0.3, 0.7, 0.15, 0.85, 0.42, 0.58]) {
      const y = y0 + (y1 - y0) * f; const xs = [];
      for (const pts of region) for (let k = 0; k < pts.length; k++) { const a = pts[k], b = pts[(k + 1) % pts.length]; if ((a.y > y) !== (b.y > y)) xs.push(a.x + (y - a.y) * (b.x - a.x) / (b.y - a.y)); }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) { const w = xs[k + 1] - xs[k]; const q = { x: (xs[k] + xs[k + 1]) / 2, y }; if (w > bw && CAD.Hatch.inside(region, q)) { bw = w; best = q; } }
    }
    return best;
  }
  /** HATCH (R2000+) → mặt cắt */
  function convertHatch(rec, o, ctx) {
    const g = rec.g; let i = 0;
    const take = (code) => { while (i < g.length && g[i][0] !== code) i++; return i < g.length ? g[i++][1] : undefined; };
    const peekCode = () => (i < g.length ? g[i][0] : null);
    const pat = (gv(rec, 2, 'ANSI31') || 'ANSI31').trim().toUpperCase();
    const solid = parseInt(gv(rec, 70, '0'), 10) === 1;
    const flip = ocsFlip(rec);
    const n = parseInt(take(91) || '0', 10);
    const loops = [], natSrc = [], natExt = []; // liên kết gốc: handle đối tượng nguồn của từng vòng
    const assocFlag = parseInt(gv(rec, 71, '0'), 10) === 1;
    const arcEdge = (c, r, s, e, ccw, outPts) => {
      let S = s, Eend = e; if (!ccw) { S = -s; Eend = -e; }
      let sw = ccw ? G.normAng(G.rad(Eend - S)) : G.normAng(G.rad(S - Eend)); if (sw < 1e-9) sw = G.TAU;
      const nseg = Math.max(1, Math.ceil(sw / (Math.PI / 2))); const b = Math.tan(sw / nseg / 4) * (ccw ? 1 : -1);
      for (let k = 0; k < nseg; k++) { const a = G.rad(S) + (ccw ? 1 : -1) * sw * k / nseg; const q = G.polar(c, a, r); outPts.push({ x: q.x, y: q.y, b }); }
    };
    for (let pIdx = 0; pIdx < n && i < g.length; pIdx++) {
      const flags = parseInt(take(92) || '0', 10); const loop = [];
      if (flags & 2) {
        const hasB = parseInt(take(72) || '0', 10); take(73); const nv = parseInt(take(93) || '0', 10);
        for (let k = 0; k < nv; k++) { const x = +take(10), y = +take(20); let b = 0; if (hasB && peekCode() === 42) b = +g[i++][1]; loop.push({ x, y, b }); }
      } else {
        const ne = parseInt(take(93) || '0', 10);
        for (let k = 0; k < ne; k++) {
          const t = parseInt(take(72) || '0', 10);
          if (t === 1) { const x = +take(10), y = +take(20); take(11); take(21); loop.push({ x, y, b: 0 }); }
          else if (t === 2) { const c = { x: +take(10), y: +take(20) }; const r = +take(40), s = +take(50), e = +take(51); const ccw = parseInt(take(73) ?? '1', 10) !== 0; arcEdge(c, r, s, e, ccw, loop); }
          else if (t === 3) {
            const c = { x: +take(10), y: +take(20) }, mj = { x: +take(11), y: +take(21) }; const ratio = +take(40); let s = +take(50), e = +take(51); const ccw = parseInt(take(73) ?? '1', 10) !== 0;
            if (!ccw) { s = -s; e = -e; }
            let sw = ccw ? G.normAng(G.rad(e - s)) : -G.normAng(G.rad(s - e)); if (Math.abs(sw) < 1e-9) sw = G.TAU;
            const a = G.len(mj), rt = Math.atan2(mj.y, mj.x);
            for (let k = 0; k < 32; k++) { const tt = G.rad(s) + sw * k / 32; const q = G.rot({ x: c.x + a * Math.cos(tt), y: c.y + a * ratio * Math.sin(tt) }, c, rt); loop.push({ x: q.x, y: q.y, b: 0 }); }
          } else if (t === 4) {
            const deg = parseInt(take(94) ?? '3', 10); const rational = parseInt(take(73) || '0', 10); take(74);
            const nk = parseInt(take(95) || '0', 10), nc = parseInt(take(96) || '0', 10);
            const knots = []; for (let q = 0; q < nk; q++) knots.push(+take(40));
            const ctrl = []; for (let q = 0; q < nc; q++) { ctrl.push({ x: +take(10), y: +take(20) }); if (rational && peekCode() === 42) i++; }
            let fit = [];
            if (peekCode() === 97) { const nf = parseInt(g[i++][1], 10); for (let q = 0; q < nf; q++) fit.push({ x: +take(11), y: +take(21) }); }
            const pts = fit.length >= 2 ? fit : bspline(ctrl, knots, deg);
            for (let q = 0; q < pts.length - 1; q++) loop.push({ x: pts[q].x, y: pts[q].y, b: 0 });
          }
        }
      }
      const nsrc = parseInt(take(97) || '0', 10); const hs = []; for (let k = 0; k < nsrc; k++) { const v = take(330); if (v != null) hs.push(String(v).trim().toUpperCase()); }
      if (loop.length >= 2) { loops.push(flip ? loop.map((p) => ({ x: -p.x, y: p.y, b: -p.b })) : loop); natSrc.push(hs); natExt.push(!!(flags & 1)); }
    }
    if (!loops.length) { ctx.unsupported['HATCH (rỗng)'] = (ctx.unsupported['HATCH (rỗng)'] || 0) + 1; return []; }
    const scale = gn(rec, 41, 1) || 1, ang = gn(rec, 52, 0) * D2R;
    const h = Object.assign(o, { type: 'hatch', loops, pat: solid ? 'SOLID' : pat, scale, ang });
    if (assocFlag && ctx.depth === 0 && natSrc.some((x) => x.length)) { // điểm chọn (98) nằm sau các vòng
      const k = g.findIndex((x, q) => q >= i && x[0] === 98); const seeds = [];
      if (k >= 0) { const ns = parseInt(g[k][1], 10) || 0; let q = k + 1; for (let m = 0; m < ns; m++) { while (q < g.length && g[q][0] !== 10) q++; if (q + 1 >= g.length) break; seeds.push({ x: (flip ? -1 : 1) * +g[q][1], y: +g[q + 1][1] }); q += 2; } }
      h._natAssoc = { loopsH: natSrc, ext: natExt, seeds };
    }
    // Định nghĩa mẫu ghi trong HATCH (78 đường) → dùng khi tên mẫu không có trong thư viện
    if (!solid && !CAD.Hatch.PATTERNS[pat]) {
      let k = g.findIndex((x, q) => q >= i && x[0] === 78);
      if (k >= 0) {
        const nl = parseInt(g[k][1], 10) || 0; k++; const pdef = [];
        const nx = (code) => { while (k < g.length && g[k][0] !== code && g[k][0] < 1000) k++; return k < g.length && g[k][0] === code ? +g[k++][1] : NaN; };
        for (let q = 0; q < nl; q++) {
          const a = nx(53), bx = nx(43), by = nx(44), ox = nx(45), oy = nx(46); const nd = nx(79); if (![a, bx, by, ox, oy].every(isFinite)) break;
          const dashes = []; for (let d = 0; d < (nd || 0); d++) dashes.push(nx(49) / scale);
          const au = a * D2R; const u = { x: Math.cos(au), y: Math.sin(au) }, n = G.perp(u);
          const b = G.rot({ x: bx, y: by }, { x: 0, y: 0 }, -ang); const off = { x: ox, y: oy };
          pdef.push([+(a - ang / D2R).toFixed(8), b.x / scale, b.y / scale, G.dot(off, u) / scale, G.dot(off, n) / scale, ...dashes]);
        }
        if (pdef.length) h.pdef = pdef;
      }
    }
    // Tô chuyển màu (gradient)
    if (parseInt(gv(rec, 450, '0'), 10) === 1) {
      const cols = g.filter((x) => x[0] === 421).map((x) => '#' + (parseInt(x[1], 10) >>> 0 & 0xffffff).toString(16).padStart(6, '0'));
      const tint = gn(rec, 462, 0); const c1 = cols[0] || '#0000ff';
      const c2 = cols[1] || (parseInt(gv(rec, 452, '0'), 10) === 1 ? (tint >= 0.5 ? CAD.Hatch.mix(c1, '#ffffff', (tint - 0.5) * 2) : CAD.Hatch.mix(c1, '#000000', (0.5 - tint) * 2)) : '#ffff00');
      h.pat = 'SOLID'; h.grad = { name: String(gv(rec, 470, 'LINEAR') || 'LINEAR').trim().toUpperCase(), c1, c2, shift: gn(rec, 461, 0) };
      if (parseInt(gv(rec, 452, '0'), 10) === 1) { h.grad.one = true; h.grad.tint = Math.min(1, Math.max(0, tint)); } // gradient một màu
      h.ang = gn(rec, 460, 0);
    }
    // Thông tin riêng của CADIQQ (mẫu .pat, gradient, liên kết)
    const xs = xdata(rec, 'CADIQQ');
    if (xs) { try { const j = JSON.parse(xs); if (j.t === 'hx') { if (j.pdef) h.pdef = j.pdef; if (j.grad) h.grad = j.grad; if (j.assoc && ctx.depth === 0) { h._assocH = j.assoc; delete h._natAssoc; } } } catch (err) { /* bỏ qua */ } }
    return [h];
  }
  function expandBlock(blk, m, parent, ctx, depth) {
    if (depth > 12) return [];
    const out = [];
    const saveDepth = ctx.depth; ctx.depth = depth + 1;
    for (const r of blk.entities) {
      for (const e of convert(r, ctx)) {
        if (e.layer === '0') e.layer = parent.layer;
        if (e.color === 'BYBLOCK') e.color = parent.color;
        if (e.lt === 'BYLAYER' && parent.lt !== 'BYLAYER' && e.layer === parent.layer) e.lt = parent.lt;
        E.transform(e, m);
        out.push(e);
      }
    }
    ctx.depth = saveDepth;
    return out;
  }

  /** Đọc DXF vào Doc. Trả về thống kê */
  /** opts.progress(phần 0..1, giai đoạn 'read' | 'convert') — gọi thưa, dùng cho luồng nền */
  function load(doc, input, opts) {
    const prog = opts && opts.progress;
    const u8 = typeof input === 'string' ? null : (input instanceof Uint8Array ? input : new Uint8Array(input));
    const dwg = !!(u8 && CAD.DWG && CAD.DWG.isDwg(u8)); // DWG: đọc bằng bộ đọc riêng, cùng cấu trúc bản ghi với DXF
    const r = dwg ? CAD.DWG.parse(u8, prog) : parse(input, prog);
    if (prog) prog(0.35, 'convert');
    const ctx = { blocks: r.blocks, unsupported: r.unsupported, depth: 0, usedByHatch: new Set(), dimtxt: r.header && r.header.$DIMTXT ? parseFloat(r.header.$DIMTXT[40]) || 2.5 : 2.5 };
    doc.reset();
    doc.layers = [];
    const layerByH = new Map(); for (const l of r.layers) if (l._h) { layerByH.set(l._h, l.name); delete l._h; }
    ctx.layerByH = layerByH;
    for (const l of r.layers) if (!doc.layer(l.name)) doc.layers.push(l);
    if (!doc.layer('0')) doc.layers.unshift({ name: '0', color: 7, lt: 'CONTINUOUS', lw: -3, on: true, frozen: false, locked: false, plot: true });
    for (const name of Object.keys(r.ltypes)) if (!CAD.LINETYPES[name] && r.ltypes[name].length) CAD.LINETYPES[name] = { desc: name, pat: r.ltypes[name] };
    const h = r.header;
    if (h.$CLAYER && doc.layer(h.$CLAYER[8])) doc.curLayer = doc.layer(h.$CLAYER[8]).name;
    if (h.$LTSCALE) doc.ltscale = parseFloat(h.$LTSCALE[40]) || 1;
    if (h.$ATTMODE) { const am = parseInt(h.$ATTMODE[70], 10); if (am === 0) doc.attMode = 'OFF'; else if (am === 2) doc.attMode = 'ON'; else delete doc.attMode; }
    if (h.$DIMSCALE) doc.dimStyle.dimscale = parseFloat(h.$DIMSCALE[40]) || 1;
    if (h.$DIMTXT) doc.dimStyle.dimtxt = parseFloat(h.$DIMTXT[40]) || 2.5;
    if (h.$DIMASZ) doc.dimStyle.dimasz = parseFloat(h.$DIMASZ[40]) || 2.5;
    if (h.$DIMDEC) doc.dimStyle.dimdec = parseInt(h.$DIMDEC[70], 10);
    if (h.$DIMTSZ && parseFloat(h.$DIMTSZ[40]) > 0) doc.dimStyle.dimblk = 'tick';
    if (h.$TEXTSIZE) doc.textH = parseFloat(h.$TEXTSIZE[40]) || 2.5;
    // Định nghĩa khối (bỏ qua không gian mô hình/giấy và khối kích thước *D)
    for (const [k, b] of Object.entries(r.blocks)) {
      if (/^\*(MODEL|PAPER)_SPACE/i.test(k) || /^\*D\d/i.test(k)) continue;
      const ents = []; const byRec = []; const byHandle = new Map(); let dynDef = null;
      for (const rec of b.entities) {
        const xs = rec.type === 'POINT' ? xdata(rec, 'CADIQQ') : null;
        if (xs && /"t":"dyndef"/.test(xs)) { try { dynDef = JSON.parse(xs); } catch (e) { dynDef = null; } continue; } // định nghĩa khối động của CADIQQ
        const got = []; for (const e of convert(rec, ctx)) { if (e.type === 'pline' && e.pts.length < 2) continue; ents.push(e); got.push(e); }
        byRec.push(got); const hh = gv(rec, 5); if (hh) byHandle.set(String(hh).trim().toUpperCase(), got);
      }
      const blk = doc.blocks[k] = { name: b.name, base: b.base, ents };
      if (dynDef && dynDef.dyn) { // khoá đối tượng theo thứ tự bản ghi
        for (const [key, start, cnt] of dynDef.map || []) for (let q = start; q < start + (cnt || 1); q++) for (const e of byRec[q] || []) e.bk = key;
        blk.dyn = dynDef.dyn;
      }
      blk._h = byHandle;
    }
    // Khối động AutoCAD: trạng thái hiển thị (BLOCKVISIBILITYPARAMETER) → danh sách ẩn theo trạng thái
    for (const vp of r.visParams) {
      if (!vp.states.length) continue;
      const any = vp.all[0] || (vp.states.find((x) => x.vis.length) || { vis: [] }).vis[0]; if (!any) continue;
      const blk = Object.values(doc.blocks).find((b) => b._h && b._h.has(any)); if (!blk) continue;
      const all = vp.all.length ? vp.all : [...new Set(vp.states.flatMap((x) => x.vis))];
      for (const hh of all) for (const e of blk._h.get(hh) || []) e.bk = 'h' + hh;
      blk.dyn = Object.assign(blk.dyn || {}, { vis: { name: vp.name || 'Visibility1', states: vp.states.map((st) => { const v = new Set(st.vis); return { name: st.name, hide: all.filter((hh) => !v.has(hh)).map((hh) => 'h' + hh) }; }) } });
    }
    for (const b of Object.values(doc.blocks)) delete b._h;
    // Khối vô danh là hình thể hiện của khối động AutoCAD (*U…): ghi tên khối gốc
    for (const [k, hh] of Object.entries(r.blockReps)) { const src = r.blockRecords[hh]; if (src && doc.blocks[k] && src !== k) doc.blocks[k].dynOf = (r.blocks[src] && r.blocks[src].name) || src; }
    let count = 0; const paperRecs = []; const hmap = new Map(); let ri = 0; const nrec = r.entities.length;
    for (const rec of r.entities) {
      if (prog && (++ri & 0x3fff) === 0) prog(0.35 + 0.55 * ri / nrec, 'convert');
      if (parseInt(gv(rec, 67, '0'), 10) === 1) { paperRecs.push(rec); continue; }
      let first = true; const hh = gv(rec, 5);
      for (const e of convert(rec, ctx)) {
        if (e.color === 'BYBLOCK') e.color = 7;
        if (e.type === 'pline' && e.pts.length < 2) continue;
        doc.add(e, true); count++;
        if (first && hh) { hmap.set(String(hh).trim().toUpperCase(), e); first = false; }
      }
    }
    // Không gian giấy → layout
    const LY = CAD.Layout;
    const loInfo = {}; // tên khối không gian giấy → đối tượng LAYOUT
    for (const lo of r.layoutObjs) { const bn = r.blockRecords[lo.br]; if (bn && /^\*PAPER_SPACE/.test(bn)) loInfo[bn] = lo; }
    const loSize = (lo) => (lo && lo.w > 0 && lo.h > 0 ? (lo.rot === 1 || lo.rot === 3 ? { w: lo.h, h: lo.w } : { w: lo.w, h: lo.h }) : null);
    const makeLayout = (recs, name, size) => {
      const ents = [];
      for (const rec of recs) { let first = true; const hh = gv(rec, 5); for (const e of convert(rec, ctx)) { if (e.color === 'BYBLOCK') e.color = 7; if (e.type === 'pline' && e.pts.length < 2) continue; ents.push(e); if (first && hh) { hmap.set(String(hh).trim().toUpperCase(), e); first = false; } } }
      if (!ents.length) return;
      let W = size && size.w, H = size && size.h;
      if (!(W > 0 && H > 0)) { let b = G.bboxEmpty(); for (const e of ents) b = G.bboxUnion(b, E.bbox(e, doc)); W = G.bboxValid(b) ? b.maxx : 420; H = G.bboxValid(b) ? b.maxy : 297; }
      let paper = 'CUSTOM', orient = W >= H ? 'L' : 'P';
      for (const [k, [pw, ph]] of Object.entries(LY.PAPERS)) if (Math.abs(Math.max(W, H) - pw) < 2 && Math.abs(Math.min(W, H) - ph) < 2) { paper = k; [W, H] = orient === 'L' ? [pw, ph] : [ph, pw]; }
      if (paper === 'CUSTOM') { const fit = Object.entries(LY.PAPERS).reverse().find(([, [pw, ph]]) => pw >= Math.max(W, H) - 1 && ph >= Math.min(W, H) - 1); if (fit) { paper = fit[0]; [W, H] = orient === 'L' ? fit[1] : [fit[1][1], fit[1][0]]; } }
      let nm = name; let k = 2; while (doc.layoutByName(nm)) nm = name + ' (' + (k++) + ')';
      const L = { name: nm, paper, orient, w: W, h: H, ents: [] }; doc.layouts.push(L);
      doc.space = nm; for (const e of ents) { doc.add(e, true); count++; } doc.space = 'MODEL';
    };
    if (paperRecs.length) {
      ctx.paperVp = null;
      const recs = paperRecs.filter((rc) => !(rc.type === 'VIEWPORT' && (parseInt(gv(rc, 69, '0'), 10) === 1)) || (convert(rc, ctx), false));
      const j = ctx.paperVp && ctx.paperVp.j;
      const li = loInfo['*PAPER_SPACE'];
      let size = loSize(li) || (j && j.w ? { w: j.w, h: j.h } : null);
      if (!size && h.$PLIMMAX) { const pw = parseFloat(h.$PLIMMAX[10]), ph = parseFloat(h.$PLIMMAX[20]); if (pw > 20 && ph > 20) size = { w: pw, h: ph }; }
      if (!size && ctx.paperVp && ctx.paperVp.w > 0) size = { w: ctx.paperVp.w, h: ctx.paperVp.h };
      makeLayout(recs, li && li.name ? li.name : j && j.name ? j.name : 'Layout1', size);
    }
    for (const [k, b] of Object.entries(r.blocks)) {
      if (!/^\*PAPER_SPACE\d+$/i.test(k) || !b.entities.length) continue;
      const li = loInfo[k];
      makeLayout(b.entities.filter((rc) => !(rc.type === 'VIEWPORT' && parseInt(gv(rc, 69, '0'), 10) === 1)), li && li.name ? li.name : 'Layout' + (doc.layouts.length + 1), loSize(li));
    }
    // Thứ tự tab theo đối tượng LAYOUT
    const tabOf = (L) => { const o = r.layoutObjs.find((x) => x.name === L.name); return o ? o.tab : 1e9; };
    doc.layouts.sort((a, b) => tabOf(a) - tabOf(b));
    if (h.$TILEMODE && parseInt(h.$TILEMODE[70], 10) === 0 && doc.layouts.length) { const li = loInfo['*PAPER_SPACE']; const L = (li && doc.layoutByName(li.name)) || doc.layouts[0]; doc.space = L.name; }
    // Khung nhìn của AutoCAD: layer đóng băng (331/341 → tên layer), đường cắt đa giác (340 → đối tượng kín, đối tượng đó thành viền khung nhìn)
    for (const L of doc.layouts) {
      const drop = new Set();
      for (const v of L.ents) {
        if (v.type !== 'vport') continue;
        if (v._frzH) { const names = v._frzH.map((x) => ctx.layerByH.get(x)).filter(Boolean); delete v._frzH; if (names.length && !v.frz) v.frz = [...new Set(names)]; }
        if (v._clipH) {
          const ce = hmap.get(v._clipH); delete v._clipH;
          if (ce && L.ents.includes(ce) && !v.clip && !v.cut) { const pts = LY.clipFromEntity(ce, doc); if (pts) { v.clip = pts; drop.add(ce); } }
        }
      }
      if (drop.size) L.ents = L.ents.filter((x) => !drop.has(x));
    }
    // Thuộc tính đã dời khỏi vị trí định nghĩa (kéo grip trong AutoCAD) → e.attPos (toạ độ khối)
    for (const list of [doc.model, ...doc.layouts.map((l) => l.ents)]) for (const e of list) {
      if (e.type !== 'insert' || !e._attW) continue; const W = e._attW; delete e._attW;
      const blk = doc.blocks[String(e.name).toUpperCase()]; if (!blk) continue; const inv = CAD.Blocks.minv(CAD.Blocks.insMatrix(e, blk)); if (!inv) continue;
      const defs = new Set();
      for (const a of CAD.Blocks.attDefs(blk)) {
        const k = CAD.Blocks.tagKey(a.tag); defs.add(k); if (a.constant || !W[k]) continue; const q = CAD.M.apply(inv, W[k].p);
        if (G.dist(q, a.p) > 1e-4 * Math.max(1, a.h || 1)) (e.attPos || (e.attPos = {}))[k] = { x: q.x, y: q.y };
      }
      // ATTRIB không có ATTDEF tương ứng trong khối (khối đã định nghĩa lại…): AutoCAD vẫn hiện → giữ ở e.xatts (toạ độ khối)
      const sc = Math.abs(e.sy == null ? 1 : e.sy) || 1;
      for (const [k, g] of Object.entries(W)) {
        if (defs.has(k)) continue;
        const x = { tag: k, p: CAD.M.apply(inv, g.p), h: g.h / sc, rot: G.normAng((g.rot || 0) - (e.rot || 0)), layer: g.layer, color: g.color, lt: g.lt, lw: g.lw };
        for (const f of ['ha', 'va', 'wf', 'hidden']) if (g[f]) x[f] = g[f];
        (e.xatts || (e.xatts = [])).push(x);
      }
    }
    // Mặt cắt liên kết: handle đối tượng biên → id
    for (const list of [doc.model, ...doc.layouts.map((l) => l.ents)]) {
      let byId = null;
      for (const e of list) {
        if (e.type === 'hatch' && e._natAssoc) { const N = e._natAssoc; delete e._natAssoc; if (!byId) byId = new Map(list.map((x) => [x.id, x])); nativeAssoc(e, N, hmap, list, byId, doc); continue; }
        if (e.type !== 'hatch' || !e._assocH) continue;
        const A = e._assocH; delete e._assocH;
        const ids = (hs) => (hs || []).map((x) => hmap.get(String(x).toUpperCase())).filter((o) => o && list.includes(o)).map((o) => o.id);
        const src = ids(A.srcH), sel = ids(A.selH);
        if (src.length !== (A.srcH || []).length || sel.length !== (A.selH || []).length || !(src.length || sel.length)) continue;
        if (!byId) byId = new Map(list.map((x) => [x.id, x]));
        e.assoc = { seeds: A.seeds || [], outer: (A.outerH || []).map(ids), src, sel }; CAD.Hatch.stampAssoc(e, byId, doc);
      }
    }
    doc.rebuildIndex();
    // Xoá khối vô danh không còn dùng (vd. khối *X của mặt cắt đã khôi phục)
    const used = CAD.Blocks.keepNames(doc);
    for (const k of Object.keys(doc.blocks)) if (k.startsWith('*') && !used.has(k)) delete doc.blocks[k];
    doc.blockVer++;
    doc.dirty = false; doc.clearUndo();
    doc.emit('change'); doc.emit('layers');
    const av = h.$ACADVER ? String(h.$ACADVER[1]).trim() : '?'; doc.dxfVersion = !dwg && /^AC10(0\d|1[0-4])$/.test(av) ? 'R12' : 'R2018';
    return { count, unsupported: r.unsupported, version: av, dwg, engine: dwg && r.dwg ? r.dwg.engine : '' };
  }

  /* ================== GHI (R12 / AC1009) ================== */
  /** Chữ thay thế của kích thước: dung sai viết theo cú pháp AutoCAD để vẫn hiện khi AutoCAD vẽ lại kích thước */
  const dimTxtOut = (e) => {
    if (e.txt) return esc(e.txt);
    const t = e.tol; if (!t || !t.mode || t.mode === 'none') return '';
    if (t.mode === 'sym') return '<>%%p' + (+t.up || 0);
    if (t.mode === 'fit') return '<>' + (t.fit || '');
    if (t.mode === 'dev') return '<>\\S' +CAD.Tol.fmtDev(+t.up || 0, 3) + '^' + CAD.Tol.fmtDev(+t.lo || 0, 3) + ';';
    return '';
  };
  const esc = (s) => String(s).replace(/Ø/g, '%%c').replace(/°/g, '%%d').replace(/±/g, '%%p')
    .replace(/[^\x20-\x7E]/g, (ch) => '\\U+' + ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0'));
  const num = (v) => { if (!isFinite(v)) return '0.0'; const s = (Math.abs(v) < 1e-12 ? 0 : v).toFixed(10).replace(/0+$/, ''); return s.endsWith('.') ? s + '0' : s; };

  /** Ghi DXF: mặc định R2018 (AC1032); { version: 'R12' } → AC1009 */
  function save(doc, opts) {
    const ver = (opts && opts.version) || doc.dxfVersion || 'R2018';
    if (ver !== 'R12' && CAD.DXF.save2018) return CAD.DXF.save2018(doc);
    const out = [];
    const w = (code, val) => { out.push(String(code).padStart(3, ' ')); out.push(typeof val === 'number' ? num(val) : String(val)); };
    const wi = (code, v) => { out.push(String(code).padStart(3, ' ')); out.push(String(Math.round(v)).padStart(6, ' ')); };
    const wp = (c, p) => { w(c, p.x); w(c + 10, p.y); w(c + 20, 0); };
    const ext = doc.modelExtents();
    const hasExt = G.bboxValid(ext);
    const PL = doc.curLayout() || doc.layouts[0] || null; let inPaper = false;
    CAD.DXF.lastWarnings = doc.layouts.length > 1 ? [`DXF R12 chỉ có một không gian giấy: đã lưu layout "${PL.name}", ${doc.layouts.length - 1} layout còn lại không được lưu vào file.`] : [];

    // HEADER
    w(0, 'SECTION'); w(2, 'HEADER');
    w(9, '$ACADVER'); w(1, 'AC1009');
    w(9, '$INSBASE'); wp(10, { x: 0, y: 0 });
    w(9, '$EXTMIN'); wp(10, hasExt ? { x: ext.minx, y: ext.miny } : { x: 0, y: 0 });
    w(9, '$EXTMAX'); wp(10, hasExt ? { x: ext.maxx, y: ext.maxy } : { x: 100, y: 100 });
    w(9, '$LIMMIN'); w(10, 0); w(20, 0);
    w(9, '$LIMMAX'); w(10, 420); w(20, 297);
    w(9, '$PLIMMIN'); w(10, 0); w(20, 0);
    w(9, '$PLIMMAX'); w(10, PL ? PL.w : 420); w(20, PL ? PL.h : 297);
    w(9, '$LTSCALE'); w(40, doc.ltscale); w(9, '$ATTMODE'); w(70, doc.attMode === 'OFF' ? 0 : doc.attMode === 'ON' ? 2 : 1);
    w(9, '$TEXTSIZE'); w(40, doc.textH);
    w(9, '$CLAYER'); w(8, doc.curLayer);
    w(9, '$DIMSCALE'); w(40, doc.dimStyle.dimscale);
    w(9, '$DIMASZ'); w(40, doc.dimStyle.dimasz);
    w(9, '$DIMTXT'); w(40, doc.dimStyle.dimtxt);
    w(9, '$DIMEXO'); w(40, doc.dimStyle.dimexo);
    w(9, '$DIMEXE'); w(40, doc.dimStyle.dimexe);
    w(9, '$DIMGAP'); w(40, doc.dimStyle.dimgap);
    w(9, '$DIMTSZ'); w(40, doc.dimStyle.dimblk === 'tick' ? doc.dimStyle.dimasz : 0);
    w(9, '$MEASUREMENT'); wi(70, 1);
    w(0, 'ENDSEC');

    // TABLES
    w(0, 'SECTION'); w(2, 'TABLES');
    const usedLt = new Set(['CONTINUOUS']);
    doc.layers.forEach((l) => usedLt.add((l.lt || 'CONTINUOUS').toUpperCase()));
    doc.allEntities().forEach((e) => { if (e.lt && e.lt !== 'BYLAYER') usedLt.add(e.lt.toUpperCase()); });
    w(0, 'TABLE'); w(2, 'VPORT'); wi(70, 1);
    w(0, 'VPORT'); w(2, '*ACTIVE'); wi(70, 0); w(10, 0); w(20, 0); w(11, 1); w(21, 1);
    const vc = hasExt ? { x: (ext.minx + ext.maxx) / 2, y: (ext.miny + ext.maxy) / 2 } : { x: 0, y: 0 };
    w(12, vc.x); w(22, vc.y); w(13, 0); w(23, 0); w(14, 10); w(24, 10); w(15, 10); w(25, 10);
    w(16, 0); w(26, 0); w(36, 1); w(17, 0); w(27, 0); w(37, 0);
    w(40, hasExt ? Math.max(ext.maxy - ext.miny, (ext.maxx - ext.minx) * 0.6) * 1.1 || 100 : 297); w(41, 1.6); w(42, 50); w(43, 0); w(44, 0); w(50, 0); w(51, 0);
    wi(71, 0); wi(72, 100); wi(73, 1); wi(74, 3); wi(75, 0); wi(76, 0); wi(77, 0); wi(78, 0);
    w(0, 'ENDTAB');
    w(0, 'TABLE'); w(2, 'LTYPE'); wi(70, usedLt.size);
    for (const name of usedLt) {
      const lt = CAD.LINETYPES[name] || CAD.LINETYPES.CONTINUOUS;
      w(0, 'LTYPE'); w(2, name); wi(70, 0); w(3, lt.desc.replace(/[^\x20-\x7E]/g, '')); wi(72, 65); wi(73, lt.pat.length);
      w(40, lt.pat.reduce((s, x) => s + Math.abs(x), 0)); lt.pat.forEach((x) => w(49, x));
    }
    w(0, 'ENDTAB');
    w(0, 'TABLE'); w(2, 'LAYER'); wi(70, doc.layers.length);
    for (const l of doc.layers) {
      const aci = typeof l.color === 'number' ? l.color : 7;
      w(0, 'LAYER'); w(2, esc(l.name)); wi(70, (l.frozen ? 1 : 0) | (l.locked ? 4 : 0)); wi(62, l.on ? aci : -aci); w(6, (l.lt || 'CONTINUOUS').toUpperCase());
    }
    w(0, 'ENDTAB');
    w(0, 'TABLE'); w(2, 'STYLE'); wi(70, 1);
    w(0, 'STYLE'); w(2, 'STANDARD'); wi(70, 0); w(40, 0); w(41, 1); w(50, 0); wi(71, 0); w(42, 2.5); w(3, 'txt'); w(4, '');
    w(0, 'ENDTAB');
    w(0, 'TABLE'); w(2, 'VIEW'); wi(70, 0); w(0, 'ENDTAB');
    w(0, 'TABLE'); w(2, 'UCS'); wi(70, 0); w(0, 'ENDTAB');
    w(0, 'TABLE'); w(2, 'APPID'); wi(70, 2); w(0, 'APPID'); w(2, 'ACAD'); wi(70, 0); w(0, 'APPID'); w(2, 'CADIQQ'); wi(70, 0); w(0, 'ENDTAB');
    w(0, 'TABLE'); w(2, 'DIMSTYLE'); wi(70, 1);
    w(0, 'DIMSTYLE'); w(2, 'STANDARD'); wi(70, 0);
    w(40, doc.dimStyle.dimscale); w(41, doc.dimStyle.dimasz); w(42, doc.dimStyle.dimexo); w(44, doc.dimStyle.dimexe);
    w(140, doc.dimStyle.dimtxt); w(147, doc.dimStyle.dimgap); w(142, doc.dimStyle.dimblk === 'tick' ? doc.dimStyle.dimasz : 0);
    w(0, 'ENDTAB');
    w(0, 'ENDSEC');

    // BLOCKS (hình học kích thước)
    const dimBlocks = []; const dynBlocks = []; let un = 1;
    const anonU = () => { let n; do n = '*U' + (un++); while (doc.blocks[n]); return n; };
    /** Định nghĩa khối động của CADIQQ: một POINT ẩn (60=1) cuối khối mang XDATA; khoá đối tượng theo thứ tự bản ghi */
    const nRec = (e) => (e.type === 'text' && E.textLines(e).length > 1 ? (E.explode(e) || [1]).length : 1);
    const writeDynDef = (b) => {
      if (!CAD.Blocks.isDyn(b)) return;
      const map = []; let q = 0; for (const e of b.ents) { const n = nRec(e); if (e.bk) map.push([e.bk, q, n]); q += n; }
      w(0, 'POINT'); w(8, '0'); wi(60, 1); wp(10, b.base || { x: 0, y: 0 });
      const js = JSON.stringify({ t: 'dyndef', dyn: b.dyn, map }); w(1001, 'CADIQQ'); for (let k = 0; k < js.length; k += 240) w(1000, js.slice(k, k + 240));
    };
    let dn = 1;
    const props = (e, lay) => {
      if (inPaper) wi(67, 1);
      w(8, esc(lay || e.layer || '0'));
      if (e.lt && e.lt !== 'BYLAYER') w(6, e.lt.toUpperCase());
      if (e.color !== 'BYLAYER' && e.color != null) { const c = e.color === 'BYBLOCK' ? 0 : typeof e.color === 'number' ? e.color : 7; wi(62, c); }
    };
    let vpId = 1;
    /** VIEWPORT R12: kích thước giấy + XDATA ACAD "MVIEW" (tâm & chiều cao khung nhìn mô hình) */
    const writeVport = (e, id, c, wd, ht, vc, vh, xd) => {
      w(0, 'VIEWPORT'); props(e, null); wp(10, c); w(40, wd); w(41, ht); wi(68, id); wi(69, id);
      w(1001, 'ACAD'); w(1000, 'MVIEW'); w(1002, '{'); wi(1070, 16);
      w(1010, 0); w(1020, 0); w(1030, 0); w(1010, 0); w(1020, 0); w(1030, 1);
      w(1040, 0); w(1040, vh); w(1040, vc.x); w(1040, vc.y); w(1040, 50); w(1040, 0); w(1040, 0);
      for (const v of [0, 100, 1, 3, 0, 0, 0, 0]) wi(1070, v);
      w(1040, 0); w(1040, 0); w(1040, 0); w(1040, 10); w(1040, 10); w(1040, 10); w(1040, 10); wi(1070, 0);
      w(1002, '{'); w(1002, '}'); w(1002, '}');
      const js = JSON.stringify(xd); w(1001, 'CADIQQ'); for (let k = 0; k < js.length; k += 240) w(1000, js.slice(k, k + 240));
    };
    const writeEnt = (e, lay) => {
      switch (e.type) {
        case 'line': w(0, 'LINE'); props(e, lay); wp(10, e.p1); wp(11, e.p2); break;
        case 'circle': w(0, 'CIRCLE'); props(e, lay); wp(10, e.c); w(40, e.r); break;
        case 'arc': w(0, 'ARC'); props(e, lay); wp(10, e.c); w(40, e.r); w(50, G.deg(G.normAng(e.a1))); w(51, G.deg(G.normAng(e.a2))); break;
        case 'pline':
          w(0, 'POLYLINE'); props(e, lay); wi(66, 1); wp(10, { x: 0, y: 0 }); wi(70, e.closed ? 1 : 0);
          for (const p of e.pts) { w(0, 'VERTEX'); if (inPaper) wi(67, 1); w(8, esc(lay || e.layer || '0')); wp(10, p); if (p.b) w(42, p.b); }
          w(0, 'SEQEND'); if (inPaper) wi(67, 1); w(8, esc(lay || e.layer || '0'));
          break;
        case 'ellipse': case 'spline': { // R12 không có ELLIPSE/SPLINE: đa tuyến xấp xỉ + XDATA để CADIQQ khôi phục
          const pl = E.explode(e, doc)[0];
          w(0, 'POLYLINE'); props(e, lay); wi(66, 1); wp(10, { x: 0, y: 0 }); wi(70, pl.closed ? 1 : 0);
          const keep = ['type', 'c', 'maj', 'ratio', 't1', 't2', 'deg', 'knots', 'ctrl', 'w', 'fit', 'closed', 'periodic']; const g = {}; for (const k of keep) if (e[k] !== undefined) g[k] = e[k];
          const js = JSON.stringify({ t: 'curve', e: g }); w(1001, 'CADIQQ'); for (let k = 0; k < js.length; k += 240) w(1000, js.slice(k, k + 240));
          for (const p of pl.pts) { w(0, 'VERTEX'); if (inPaper) wi(67, 1); w(8, esc(lay || e.layer || '0')); wp(10, p); }
          w(0, 'SEQEND'); if (inPaper) wi(67, 1); w(8, esc(lay || e.layer || '0'));
          break;
        }
        case 'point': w(0, 'POINT'); props(e, lay); wp(10, e.p); break;
        case 'solid': { w(0, 'SOLID'); props(e, lay); const p = e.pts; wp(10, p[0]); wp(11, p[1]); wp(12, p[2]); wp(13, p[3] || p[2]); break; }
        case 'text': {
          const lines = E.textLines(e);
          if (lines.length > 1) { (E.explode(e) || []).forEach((t) => writeEnt(t, lay)); break; }
          w(0, 'TEXT'); props(e, lay); wp(10, e.p); w(40, e.h); w(1, esc(e.text));
          if (e.rot) w(50, G.deg(e.rot));
          if (e.wf && e.wf !== 1) w(41, e.wf);
          const ha = e.ha || 0, va = e.va || 0;
          if (ha || va) { wi(72, ha); wp(11, e.p); wi(73, va); }
          break;
        }
        case 'attdef': {
          w(0, 'ATTDEF'); props(e, lay); wp(10, e.p); w(40, e.h || 2.5); w(1, esc(e.def || '')); w(3, esc(e.prompt || '')); w(2, esc(e.tag || 'TAG'));
          wi(70, (e.hidden ? 1 : 0) | (e.constant ? 2 : 0)); if (e.rot) w(50, G.deg(e.rot)); if (e.wf && e.wf !== 1) w(41, e.wf);
          if (e.ha || e.va) { wi(72, e.ha || 0); wp(11, e.p); wi(74, e.va || 0); }
          break;
        }
        case 'insert': {
          const B = CAD.Blocks; const blk = doc.blocks[String(e.name).toUpperCase()];
          let bname = esc(e.name);
          if (B.isDyn(blk)) { // khối động: hình thể hiện ghi vào khối vô danh *U, tham số giữ trong XDATA
            bname = anonU(); dynBlocks.push({ name: bname, base: blk.base || { x: 0, y: 0 }, ents: B.resolvedEnts(e, doc) });
          }
          const ats = B.attribs(e, doc);
          w(0, 'INSERT'); props(e, lay); if (ats.length) wi(66, 1); w(2, bname); wp(10, e.p);
          w(41, e.sx == null ? 1 : e.sx); w(42, e.sy == null ? 1 : e.sy); w(43, 1); w(50, G.deg(e.rot || 0));
          if (B.isDyn(blk)) { const js = JSON.stringify({ t: 'dyn', name: blk.name, v: e.dyn || {} }); w(1001, 'CADIQQ'); for (let k = 0; k < js.length; k += 240) w(1000, js.slice(k, k + 240)); }
          if (ats.length) {
            for (const { a, t } of ats) {
              w(0, 'ATTRIB'); props(t, null); wp(10, t.p); w(40, t.h); w(1, esc(t.text)); w(2, esc(a.tag || 'TAG')); wi(70, a.hidden ? 1 : 0);
              if (t.rot) w(50, G.deg(t.rot)); if (t.wf && t.wf !== 1) w(41, t.wf);
              if (t.ha || t.va) { wi(72, t.ha || 0); wp(11, t.p); wi(74, t.va || 0); }
            }
            w(0, 'SEQEND'); if (inPaper) wi(67, 1); w(8, esc(lay || e.layer || '0'));
          }
          break;
        }
        case 'hatch': {
          const bname = '*X' + (dn++);
          const parts = E.explode(e, doc).map((x) => Object.assign(x, { layer: '0', color: 'BYBLOCK' }));
          dimBlocks.push({ name: bname, ents: parts, keepColor: true });
          w(0, 'INSERT'); props(e, lay); w(2, bname); wp(10, { x: 0, y: 0 });
          const js = JSON.stringify({ t: 'hatch', pat: e.pat, scale: e.scale, ang: e.ang || 0, org: e.org || { x: 0, y: 0 }, ...(e.pdef ? { pdef: e.pdef } : {}), ...(e.grad ? { grad: e.grad } : {}), loops: e.loops.map((l) => l.map((p) => ({ x: +p.x.toFixed(10), y: +p.y.toFixed(10), b: +(p.b || 0).toFixed(12) }))) });
          w(1001, 'CADIQQ'); for (let k = 0; k < js.length; k += 240) w(1000, js.slice(k, k + 240));
          break;
        }
        case 'vport': { const clip = CAD.Layout.vportClip(e); writeVport(e, ++vpId, e.p, e.w, e.h, e.vc, e.h / e.scale, Object.assign({ t: 'vport', vc: e.vc, scale: e.scale }, CAD.Layout.vportCut(e) && !clip ? { cut: e.cut } : {}, clip ? { clip } : {}, e.twist ? { twist: e.twist } : {}, e.frz && e.frz.length ? { frz: e.frz } : {})); break; }
        case 'tblock': {
          const bname = '*X' + (dn++);
          dimBlocks.push({ name: bname, ents: E.explode(e, doc).map((x) => Object.assign(x, { layer: '0', color: 'BYBLOCK' })), keepColor: true });
          w(0, 'INSERT'); props(e, lay); w(2, bname); wp(10, { x: 0, y: 0 });
          const js = JSON.stringify({ t: 'tblock', p: e.p, w: e.w, h: e.h, style: e.style, ml: e.ml, mo: e.mo, f: e.f });
          w(1001, 'CADIQQ'); for (let k = 0; k < js.length; k += 240) w(1000, js.slice(k, k + 240));
          break;
        }
        case 'fcf': {
          const bname = '*X' + (dn++);
          dimBlocks.push({ name: bname, ents: E.explode(e, doc).map((x) => Object.assign(x, { layer: '0', color: 'BYBLOCK' })), keepColor: true });
          w(0, 'INSERT'); props(e, lay); w(2, bname); wp(10, { x: 0, y: 0 });
          const js = JSON.stringify({ t: 'fcf', p: e.p, rot: e.rot || 0, h: e.h, rows: e.rows });
          w(1001, 'CADIQQ'); for (let k = 0; k < js.length; k += 240) w(1000, js.slice(k, k + 240));
          break;
        }
        case 'dim': {
          const bname = '*D' + (dn++);
          dimBlocks.push({ name: bname, ents: E.explode(e, doc) });
          const g = E.dimGeom(e, doc.dimStyle);
          const tp = g.texts[0] ? g.texts[0].p : (e.p3 || e.tp || e.c);
          w(0, 'DIMENSION'); props(e, lay); w(2, bname);
          if (e.dt === 'linear' || e.dt === 'aligned') {
            wp(10, g.defPts ? g.defPts[1] : e.p3); wp(11, tp); wi(70, e.dt === 'linear' ? 32 : 33); w(1, dimTxtOut(e));
            wp(13, e.p1); wp(14, e.p2); if (e.dt === 'linear') w(50, G.deg(e.rot || 0));
          } else if (e.dt === 'radius') {
            const pc = G.polar(e.c, G.ang(e.c, e.tp), e.r);
            wp(10, e.c); wp(11, tp); wi(70, 36); w(1, dimTxtOut(e)); wp(15, pc); w(40, Math.max(0, G.dist(e.c, e.tp) - e.r));
          } else if (e.dt === 'diameter') {
            const a = G.ang(e.c, e.tp);
            wp(10, G.polar(e.c, a + Math.PI, e.r)); wp(11, tp); wi(70, 35); w(1, dimTxtOut(e)); wp(15, G.polar(e.c, a, e.r)); w(40, Math.max(0, G.dist(e.c, e.tp) - e.r));
          } else if (e.dt === 'angular') {
            const q1 = e.q1 || G.polar(e.c, e.a1, e.r), q2 = e.q2 || G.polar(e.c, e.a2, e.r);
            wp(13, e.c); wp(14, q1); wp(15, e.c); wp(10, q2); wp(16, G.polar(e.c, e.a1 + G.sweep(e.a1, e.a2) / 2, e.r)); wp(11, tp); wi(70, 34); w(1, dimTxtOut(e));
          }
          if (e.tol && e.tol.mode && e.tol.mode !== 'none') { const js = JSON.stringify({ t: 'tol', tol: e.tol, txt: e.txt || '' }); w(1001, 'CADIQQ'); for (let k = 0; k < js.length; k += 240) w(1000, js.slice(k, k + 240)); }
          break;
        }
      }
    };

    // Ghi ENTITIES trước vào bộ đệm riêng để biết các block kích thước
    const save0 = out.splice(0);
    w(0, 'SECTION'); w(2, 'ENTITIES');
    for (const e of doc.model) writeEnt(e);
    if (PL) {
      inPaper = true;
      const c = { x: PL.w / 2, y: PL.h / 2 };
      writeVport({ layer: '0', color: 'BYLAYER' }, 1, c, PL.w, PL.h, c, PL.h, { t: 'layout', name: PL.name, paper: PL.paper, orient: PL.orient, w: PL.w, h: PL.h });
      for (const e of PL.ents) writeEnt(e);
      inPaper = false;
    }
    w(0, 'ENDSEC');
    const entPart = out.splice(0);
    // Khối người dùng: mọi khối có tên + khối vô danh còn dùng
    const used = CAD.Blocks.keepNames(doc);
    for (const [k, b] of Object.entries(doc.blocks)) {
      if (!used.has(k)) continue;
      w(0, 'BLOCK'); w(8, '0'); w(2, esc(b.name)); wi(70, (k.startsWith('*') ? 1 : 0) | (b.ents.some((x) => x.type === 'attdef') ? 2 : 0)); wp(10, b.base || { x: 0, y: 0 }); w(3, esc(b.name));
      for (const e of b.ents) writeEnt(e);
      writeDynDef(b);
      w(0, 'ENDBLK'); w(8, '0');
    }
    for (let bi = 0; bi < dynBlocks.length; bi++) { // hình thể hiện khối động (có thể sinh thêm khối khi lồng nhau)
      const b = dynBlocks[bi];
      w(0, 'BLOCK'); w(8, '0'); w(2, b.name); wi(70, 1 | (b.ents.some((x) => x.type === 'attdef') ? 2 : 0)); wp(10, b.base); w(3, b.name);
      for (const e of b.ents) writeEnt(e);
      w(0, 'ENDBLK'); w(8, '0');
    }
    const userPart = out.splice(0);
    for (let bi = 0; bi < dimBlocks.length; bi++) {
      const b = dimBlocks[bi];
      w(0, 'BLOCK'); w(8, '0'); w(2, b.name); wi(70, 1); wp(10, { x: 0, y: 0 }); w(3, b.name);
      for (const e of b.ents) { if (!b.keepColor && (e.color === 'BYLAYER' || e.color == null)) e.color = 'BYLAYER'; e.lt = 'BYLAYER'; writeEnt(e, '0'); }
      w(0, 'ENDBLK'); w(8, '0');
    }
    const anonPart = out.splice(0);
    w(0, 'SECTION'); w(2, 'BLOCKS'); for (const x of userPart) out.push(x); for (const x of anonPart) out.push(x); w(0, 'ENDSEC');
    const blkPart = out.splice(0);
    const all = save0.concat(blkPart, entPart);
    all.push('  0', 'EOF');
    return all.join('\r\n') + '\r\n';
  }

  CAD.DXF = { parse, load, save, decodeBytes, mtextPlain };
})(globalThis.CAD = globalThis.CAD || {});
