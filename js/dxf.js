/* CADIQQ - Đọc/ghi DXF (ASCII). Đọc: R12 → R2018. Ghi: AC1009 (R12) tương thích AutoCAD, BricsCAD, LibreCAD, ZWCAD... */
(function (CAD) {
  'use strict';
  // mã nhóm thiết lập in của LAYOUT → vị trí trong mảng ps (CAD.Layout.sheetFromPlot)
  const PS_IX = { 40: 1, 41: 2, 42: 3, 43: 4, 46: 5, 47: 6, 72: 7, 74: 8, 48: 9, 49: 10, 140: 11, 141: 12, 142: 13, 143: 14, 10: 15, 20: 16, 11: 17, 21: 18, 14: 19, 24: 20, 15: 21, 25: 22 };
  const G = CAD.G, E = CAD.E, M = CAD.M;
  const D2R = Math.PI / 180;
  /** Thiết lập in giữ lại của LAYOUT: bảng nét ctb + cờ pf (2 hiện kiểu nét, 32 in theo kiểu nét, 64 co bề dày, 128 in bề dày); null: như mặc định */
  const plotOf = (lo) => { if (!lo) return null; const o = {}, f = lo.ps ? lo.ps[0] & 226 : 160; if (lo.ctb) o.ctb = lo.ctb; if (f !== 160) o.pf = f; return o.ctb || o.pf != null ? o : null; };

  /* ================== GIẢI MÃ ================== */
  function decodeBytes(buf) {
    const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    let txt = new TextDecoder('utf-8', { fatal: false }).decode(u8);
    if (txt.indexOf('\uFFFD') >= 0) {
      const m = /\$DWGCODEPAGE\s*\r?\n\s*3\s*\r?\n\s*(\S+)/.exec(txt);
      const cp = m ? m[1].toUpperCase() : 'ANSI_1252';
      const map = { ANSI_1258: 'windows-1258', ANSI_1252: 'windows-1252', ANSI_1250: 'windows-1250', ANSI_1251: 'windows-1251', ANSI_932: 'shift_jis', ANSI_936: 'gbk', ANSI_949: 'euc-kr', ANSI_950: 'big5' };
      const nm = map[cp] || 'windows-1252'; try { txt = nm === 'windows-1252' ? CAD.dec1252(u8) : new TextDecoder(nm).decode(u8); } catch (e) { /* giữ utf-8 */ }
    }
    return txt;
  }
  const unescapeText = (s) => s
    .replace(/\\U\+([0-9A-Fa-f]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/%%[cC]/g, 'Ø').replace(/%%[dD]/g, '°').replace(/%%[pP]/g, '±').replace(/%%%/g, '%')
    .replace(/%%[uUoO]/g, '');
  const mtextPlain = (s) => unescapeText(s)
    .replace(/\\([\\{}])/g, (_, c) => (c === '\\' ? '\x01' : c === '{' ? '\x02' : '\x03')) // ký tự thoát \\ \{ \}: để riêng, trả lại ở cuối
    .replace(/\\[PN]/g, '\n').replace(/\\~/g, ' ')
    .replace(/\\[ACcFfHhQqTtWwp][^;\\]*;/g, '').replace(/\^I/g, '\t').replace(/\^J/g, '\n')
    .replace(/\\S([^;^#/]*)[\^#/]([^;]*);/g, '$1/$2')
    .replace(/\\[LlOoKk]/g, '').replace(/[{}]/g, '').replace(/[\x01-\x03]/g, (c) => (c === '\x01' ? '\\' : c === '\x02' ? '{' : '}'));

  /* ================== ĐỌC ================== */
  /** opt.engine: 'js' | 'rs' (bắt buộc một bộ đọc, để kiểm thử); mặc định Rust (rust/dwgread/src/dxf.rs), chưa sẵn sàng thì báo lỗi; bộ JS chỉ có khi kiểm thử (backup/js).
   *  Bộ đọc Rust trả mã số dạng số (như bộ đọc DWG); convert xử lý được cả chữ lẫn số. */
  /** opt.ents: loại đơn giản (LINE, CIRCLE, ARC, LWPOLYLINE, TEXT…) do Rust dựng luôn: { type, h: handle, e: đối tượng, pa, et, vid } thay cho { type, g } (rust/dwgread/src/ent.rs) */
  function parse(input, prog, opt) {
    const eng = (opt && opt.engine) || CAD.DXF.engine; // CAD.DXF.engine: chọn bộ đọc cho mọi lần đọc (kiểm thử, đo)
    if (eng !== 'js' && CAD.DWGRS && CAD.DWGRS.readDxf && typeof TextEncoder !== 'undefined') {
      let r = null; const cv = !!(opt && opt.ents);
      try {
        if (typeof input === 'string') r = CAD.DWGRS.readDxf(new TextEncoder().encode(input), true, cv);
        else {
          const u8 = input instanceof Uint8Array ? input : new Uint8Array(input);
          r = CAD.DWGRS.readDxf(u8, false, cv);
          if (r && r.need) r = CAD.DWGRS.readDxf(new TextEncoder().encode(decodeBytes(u8)), true, cv); // bảng mã khác UTF-8
        }
      } catch (e) { r = null; if (eng === 'rs') throw e; }
      if (r && !r.need) { CAD.DXF.lastEngine = 'rs'; if (prog) prog(0.35, 'read'); return r; }
      if (eng === 'rs') throw new Error('Bộ đọc DXF Rust chưa sẵn sàng');
    }
    if (eng === 'js' && CAD.DXF.parseJS) return CAD.DXF.parseJS(input, prog); // bộ đọc JS cũ (backup/js/dxf-reader-js.js, chỉ khi kiểm thử)
    throw new Error(eng === 'js' ? 'Bộ đọc DXF bằng JS đã chuyển vào backup/ (chỉ dùng khi kiểm thử).' : 'Bộ đọc DXF (Rust) chưa sẵn sàng.');
  }

  /* ----- Chuyển bản ghi → entity ----- */
  // giá trị mã nhóm: chữ (bộ đọc JS) hoặc số (bộ đọc Rust, bộ đọc DWG). parseFloat/parseInt trên số phải đổi số → chữ → số: chậm
  const pf = (v) => (typeof v === 'number' ? v : parseFloat(v));
  const pi = (v) => (typeof v === 'number' ? Math.trunc(v) : v === '0' ? 0 : parseInt(v, 10)); // '0': giá trị mặc định khi thiếu mã, gặp ở hầu hết đối tượng
  const gv = (rec, code, def) => { const g = rec.g; for (let i = 0; i < g.length; i++) { const x = g[i]; if (x[0] === code) return x[1]; } return def; }; // vòng chỉ số: nhanh hơn for…of + tách mảng nhiều lần
  const gn = (rec, code, def = 0) => { const v = gv(rec, code); return v === undefined ? def : pf(v); };
  const gAll = (rec, code) => rec.g.filter((x) => x[0] === code).map((x) => x[1]);
  /** Elip/spline CADIQQ ghi kèm XDATA (R12: đa tuyến xấp xỉ; R2018: giữ điểm đi qua, spline kín tuần hoàn) */
  const curveX = (rec) => {
    const xs = xdata(rec, 'CADIQQ'); if (!xs || !/"t":"curve"/.test(xs)) return null;
    try { const j = JSON.parse(xs); if (j.t === 'curve' && j.e && (j.e.type === 'ellipse' || j.e.type === 'spline')) return j.e; } catch (err) { /* bỏ qua */ }
    return null;
  };
  /** Đa tuyến đã làm cong bằng PEDIT: khôi phục khung gốc; hình không đúng như dựng từ khung (đã sửa sau khi làm cong) thì để đa tuyến thường */
  function readCurve(e, V, f, vf, vtx, ct) {
    const CV = CAD.Curves; let c = null;
    if (f & 4) { const fr = V.filter((v) => vf(v) & 16).map(vtx), n = fr.length; if (n > 1 && (ct === 5 || ct === 6 || !ct)) { const t = ct || 6, sp = e.closed ? n : t === 5 ? n - 2 : Math.max(1, n - 3), k = (e.pts.length - (e.closed ? 0 : 1)) / sp; if (k >= 1 && k === Math.round(k)) c = { k: 'spl', t, n: k, pts: fr }; } }
    else if (V.some((v) => vf(v) & 1)) { const fr = []; e.pts.forEach((p, i) => { if (vf(V[i]) & 1) { const q = fr[fr.length - 1]; if (q) E.PW.set(q, E.PW.of(q)[0], E.PW.of(p)[1]); } else fr.push(Object.assign({}, p, { b: 0 })); }); e.pts.forEach((p, i) => { if (vf(V[i]) & 1) p.ex = 1; }); c = { k: 'fit', pts: fr }; }
    if (c) { e.crv = c; if (!CV.frameOf(e)) { delete e.crv; for (const p of e.pts) delete p.ex; } }
  }
  const pt = (rec, cx) => ({ x: gn(rec, cx), y: gn(rec, cx + 10) });

  let KP = null; // vật liệu, kiểu hiển thị của tệp đang đọc: handle → tên
  let PSN = null; // handle → tên kiểu nét in của tệp đang đọc (null: bản vẽ dùng kiểu theo màu)
  function common(rec) {
    let l8, c, tc, lt, lw, ta, l48, pt, ph, mh; const g = rec.g; // lần gặp đầu tiên của từng mã, một lượt
    for (let i = 0; i < g.length; i++) switch (g[i][0]) { case 8: if (l8 === undefined) l8 = g[i][1]; break; case 62: if (c === undefined) c = g[i][1]; break; case 420: if (tc === undefined) tc = g[i][1]; break; case 6: if (lt === undefined) lt = g[i][1]; break; case 370: if (lw === undefined) lw = g[i][1]; break; case 440: if (ta === undefined) ta = g[i][1]; break; case 48: if (l48 === undefined) l48 = g[i][1]; break; case 380: if (pt === undefined) pt = g[i][1]; break; case 390: if (ph === undefined) ph = g[i][1]; break; case 347: if (mh === undefined) mh = g[i][1]; break; default: }
    const o = { layer: (l8 || '0').trim() };
    o.color = c === undefined ? 'BYLAYER' : (pi(c) === 256 ? 'BYLAYER' : (pi(c) === 0 ? 'BYBLOCK' : Math.abs(pi(c))));
    if (tc !== undefined) o.color = '#' + pi(tc).toString(16).padStart(6, '0');
    o.lt = lt ? lt.trim().toUpperCase() : 'BYLAYER'; if (o.lt === 'BYBLOCK') o.lt = 'BYLAYER';
    o.lw = lw === undefined ? -1 : (pi(lw) >= 0 ? pi(lw) / 100 : -1);
    if (ta !== undefined) { const u = pi(ta) >>> 0, k = u >>> 24; if (k === 1) o.tr = 'BYBLOCK'; else if (k === 2 || k === 3) o.tr = Math.min(90, Math.round((1 - (u & 255) / 255) * 100)); } // độ trong suốt
    const lts = l48 === undefined ? 1 : pf(l48); if (lts > 0 && Math.abs(lts - 1) > 1e-12) o.lts = lts; // tỉ lệ nét riêng của đối tượng
    if (PSN && (pt !== undefined || ph !== undefined)) { const n = ph !== undefined ? PSN[String(ph).trim().toUpperCase()] : pi(pt) === 1 ? 'BYBLOCK' : pi(pt) === 2 ? 'Normal' : null; if (n) o.pst = n; } // kiểu nét in theo tên
    if (mh !== undefined && KP) { const n = KP.mat.get(String(mh).trim().toUpperCase()); if (n) o.mat = n; } // vật liệu
    return o;
  }
  /** Xử lý trục pháp tuyến (OCS) khi extrusion Z = -1 (phổ biến với đối tượng đối xứng gương) */
  const ocsFlip = (rec) => gn(rec, 230, 1) < 0;

  /** Dữ liệu ACIS của REGION: kho AcDs (DWG 2013+) / ACDSDATA (DXF 2013+) theo handle, dữ liệu trong đối tượng (DWG trước 2013),
   *  hoặc văn bản SAT mã 1/3 (DXF cũ) → { L: các vòng, sab: SAB gốc (hex) nếu có } */
  const HEXU = []; for (let k = 0; k < 256; k++) HEXU.push(k.toString(16).toUpperCase().padStart(2, '0'));
  const hexOf = (u) => { const a = new Array(u.length); for (let k = 0; k < u.length; k++) a[k] = HEXU[u[k]]; return a.join(''); };
  function regionLoops(rec, ctx) {
    if (!CAD.ACIS) return null;
    if (!ctx.acis) { try { ctx.acis = ctx.acisSrc ? ctx.acisSrc() : new Map(); } catch (e) { ctx.acis = new Map(); } }
    const h = String(gv(rec, 5, '') || '').trim().toUpperCase(); const sab = h && ctx.acis.get(h);
    const withSab = (u) => { const L = CAD.ACIS.regionLoops(u); return L ? { L, sab: hexOf(u) } : null; };
    if (sab) return withSab(sab);
    const hex = rec.g.filter((x) => x[0] === 310).map((x) => String(x[1]).trim()).join(''); // DWG trước 2013: dữ liệu trong đối tượng (SAB, hoặc SAT đã giải mã)
    if (hex.length > 30) {
      const u = CAD.ACIS.hexBytes(hex);
      if (CAD.ACIS.isSab(u, 0)) return withSab(u); // "ACIS BinaryFile" / "ASM BinaryFile4"
      const L = CAD.ACIS.regionLoops(new TextDecoder('latin1').decode(u)); return L ? { L } : null;
    }
    const sat = []; for (const [c, v] of rec.g) if (c === 1 || c === 3) { if (c === 1 || !sat.length) sat.push(String(v)); else sat[sat.length - 1] += String(v); }
    const L = sat.length ? CAD.ACIS.regionLoops(CAD.ACIS.decodeSat(sat)) : null; return L ? { L } : null;
  }
  const entOnly = (g) => { const k = g.findIndex((x) => x[0] === 100 && x[1] === 'AcDbMlineStyle'); return k < 0 ? g : g.slice(0, k); };
  /** Khối ẩn danh mới chứa các nét ents → tên */
  const anonBlk = (ctx, ents) => { const B = ctx.doc.blocks; let n = ctx.nU || 1; while (B['*U' + n] || ctx.blocks['*U' + n]) n++; ctx.nU = n + 1; const name = '*U' + n; B[name] = { name, base: { x: 0, y: 0 }, ents }; return name; };
  const isCdim = (rec) => !rec.e && rec.type === 'DIMENSION' && String(gv(rec, 8, '')).toUpperCase() === '*ADSK_CONSTRAINTS';
  /** Cờ soi gương (2), lộn ngược (4) khi hiện: của chữ (71) hoặc của kiểu chữ, như AutoCAD */
  const genR = (rec, ctx) => (((pi(gv(rec, 71, '0')) || 0) & 6) | ((ctx && ctx.sgen && ctx.sgen.get((gv(rec, 7, '') || 'STANDARD').trim().toUpperCase())) || 0));
  /** Bản sao của đối tượng Rust dựng sẵn (khối nổ ra nhiều lần, xem trước tờ giấy): bỏ khoá riêng của định nghĩa khối */
  const deepE = (v) => { if (v === null || typeof v !== 'object') return v; if (Array.isArray(v)) return v.map(deepE); const o = {}; for (const k in v) o[k] = deepE(v[k]); return o; };
  const copyE = (e) => { const o = {}; for (const k in e) if (k !== 'et' && k !== 'bk') o[k] = deepE(e[k]); return o; };
  const handleOf = (rec) => { if (rec.e) return rec.h; const h = gv(rec, 5); return h ? String(h).trim().toUpperCase() : ''; };
  const onPaper = (rec) => (rec.e ? rec.pa : pi(gv(rec, 67, '0')) === 1);
  /** Mã đỉnh của LWPOLYLINE (mã 91); null: không đủ cho mọi đỉnh */
  const vidsOf = (rec, e) => { if (rec.e) return rec.vid; const q = rec.g.filter((x) => x[0] === 91).map((x) => pi(x[1])); return q.length && q.length === e.pts.length ? q : null; };
  /** own: lấy luôn đối tượng dựng sẵn (mỗi bản ghi một lần: mô hình, định nghĩa khối, tờ giấy); không thì trả bản sao */
  /** Đối tượng ẩn (mã 60 = 1) mà convert bỏ qua: dựng riêng để giữ lại khi lưu (CAD.Keep.Inv) */
  function hiddenOf(rec, ctx) {
    if (rec.e || isCdim(rec) || pi(gv(rec, 60, '0')) !== 1) return [];
    const q = Object.assign({}, rec, { g: rec.g.filter(([c]) => c !== 60) }); return convert(q, ctx, true).filter((e) => !(e.type === 'pline' && e.pts.length < 2));
  }
  function convert(rec, ctx, own) {
    if (rec.e) { // Rust đã dựng
      const T = rec.type; if (T === 'INSERT' && !ctx.blocks[rec.e.name.toUpperCase()]) return [];
      const e = own ? rec.e : copyE(rec.e); if (T === 'HATCH' && ctx.depth) delete e._natAssoc;
      if (T === 'MLINE') { if (!ctx.doc) return []; e.name = anonBlk(ctx, own ? rec.ml : deepE(rec.ml)); return [e]; } // khối ẩn danh của đường đôi
      if (T === 'INSERT') {
        if (e._attW && ctx.depth) delete e._attW;
        const c = ctx.clips && ctx.clips.get(rec.h); if (c) { const { atts, _attW, zr } = e; delete e.atts; delete e._attW; delete e.zr; e.clip = JSON.parse(JSON.stringify(c)); if (atts) e.atts = atts; if (_attW) e._attW = _attW; if (zr) e.zr = zr; }
      }
      if (T === 'DIMENSION') { const z = e.zr; delete e.zr; if (rec.bg === undefined) attachDimBlock(rec.bn, e, ctx); else if (rec.bg) { const q = own ? rec.bg : deepE(rec.bg); dimGeomOn(e, q.g, rec.bg.ins); } if (rec.rd) radialAt(e, rec.rd.p, rec.rd.ll, rec.rd.tm, rec.rd.tu); if (z) e.zr = z; }
      if (T === 'LEADER' && e.ldr._ah) ctx.ldrs = true;
      if (ctx.annE && (T === 'TEXT' || T === 'MTEXT' || T === 'INSERT')) ctx.annE.set(rec.h, e); return [e];
    }
    const r = convert0(rec, ctx);
    const zz = r.length && !r[0].zr && !frameOf(rec) ? elevOf(rec) : null; if (zz) for (const e of r) { e.zr = zz; const zv = zz[0] !== zz[1] && slopeOf(rec, e); if (zv) e.zv = zv; } // zv: cao độ từng đỉnh (đa tuyến 3D, đường dẫn) hoặc từng đỉnh điều khiển (spline); cao độ [đầu, cuối]: hình vẫn vẽ phẳng, chỉ dùng cho mặt cắt trước/sau của XCLIP
    if (ctx.annE && r.length === 1 && /^(MTEXT|TEXT|INSERT|TOLERANCE)$/.test(rec.type)) ctx.annE.set(String(gv(rec, 5, '')).trim().toUpperCase(), r[0]); // đường dẫn (LEADER) trỏ tới chú thích theo handle
    return r;
  }
  /** Cao độ từng đỉnh của đối tượng nghiêng theo Z; null: đoạn thẳng (đã có hai đầu) hoặc số đỉnh không khớp */
  const zFit = (deg, knots, Z) => Array.from(CAD.Curves.kern([2, deg, knots.length, ...knots, Z.length, ...Z], 'dxg_run'));
  // giữ JS: gom mã nhóm của một bản ghi; phần lặp tìm cao độ ở dxg.rs
  function slopeOf(rec, e) {
    const L = rec.type === 'POLYLINE' ? rec.vertices.filter((v) => !((pi(gv(v, 70, '0')) || 0) & 16)).map((v) => gn(v, 30, 0)) : rec.type === '3DFACE' ? [30, 31, 32, 33].map((c) => gn(rec, c, 0)) : gAll(rec, 30).map(pf);
    const n = e.type === 'pline' ? e.pts.length : e.type === 'spline' ? e.ctrl.length : -1; if (rec.type === 'SPLINE' && L.length !== n && e.fit && e.type === 'spline') { // chỉ có điểm đi qua: tìm cao độ đỉnh điều khiển sao cho đường cong đi đúng cao độ các điểm
      const Z = gAll(rec, 31).map(pf), m = Z.length, CV = CAD.Curves; if (m < 2 || e.fit.length !== m || n !== m + 2 || !Z.every((z) => isFinite(z))) return null;
      const C = zFit(e.deg, e.knots, Z); return C.length ? C : null;
    }
    if (rec.type === 'SPLINE' && L.length < n && L.length + e.deg === n) L.push(...L.slice(0, e.deg)); return L.length === n && L.every((z) => isFinite(z)) ? L : null;
  }
  const range = (Z) => { let lo = Infinity, hi = -Infinity; for (const z of Z) { if (z < lo) lo = z; if (z > hi) hi = z; } return hi >= lo && hi < 1e15 && lo > -1e15 && (Math.abs(lo) > 1e-9 || Math.abs(hi) > 1e-9) ? [lo, hi] : null; };
  const FLAT = new Set('LINE CIRCLE ARC ELLIPSE POINT MTEXT TEXT INSERT LWPOLYLINE POLYLINE HATCH SOLID TRACE DIMENSION TOLERANCE'.split(' ')), OCSZ = new Set('CIRCLE ARC TEXT INSERT LWPOLYLINE POLYLINE HATCH SOLID TRACE'.split(' '));
  function elevOf(rec) {
    if (rec.type === 'POLYLINE' && (pi(gv(rec, 70, '0')) || 0) & 8) return range(rec.vertices.map((v) => gn(v, 30, 0)));
    if (rec.type === '3DFACE') return range([30, 31, 32, 33].map((c) => gn(rec, c, 0)));
    if (rec.type === 'SPLINE' || rec.type === 'LEADER') { let lo = Infinity, hi = -Infinity; for (const x of rec.g) if (x[0] === 30 || (x[0] === 31 && rec.type === 'SPLINE')) { const z = pf(x[1]); if (z < lo) lo = z; if (z > hi) hi = z; } return hi >= lo && hi < 1e15 && lo > -1e15 && (Math.abs(lo) > 1e-9 || Math.abs(hi) > 1e-9) ? [lo, hi] : null; } // thấp nhất, cao nhất
    if (!FLAT.has(rec.type) || (rec.type === 'POLYLINE' && gn(rec, 70, 0) & 88)) return null; let a = gn(rec, 30, gn(rec, 38, 0)), b = rec.type === 'LINE' ? gn(rec, 31, 0) : a;
    if (!isFinite(a) || !isFinite(b) || (Math.abs(a) <= 1e-9 && Math.abs(b) <= 1e-9)) return null; if (!(Math.abs(a) < 1e15 && Math.abs(b) < 1e15)) return null; if (OCSZ.has(rec.type) && gn(rec, 230, 1) < 0) { a = -a; b = -b; } return [a, b];
  }
  /** Tròn, cung, elip, đa tuyến phẳng có pháp tuyến không song song trục Z → hình chiếu đúng, kèm cao độ; null: nằm ngang */
  const tiltPts = (O, el, cl, Q) => { const L = [1]; for (const v of [O.ax, O.ay, O.n]) L.push(v.x, v.y, v.z); L.push(el, cl ? 1 : 0, Q.length); for (const q of Q) L.push(q.x, q.y, q.b); const R = CAD.Curves.kern(L, 'dxg_run'), o = []; for (let i = 0; i < R.length; i += 3) o.push({ x: R[i], y: R[i + 1], z: R[i + 2] }); return o; };
  // giữ JS: gom mã nhóm của một bản ghi; phần chia cung, chiếu ở dxg.rs, curves.js
  function tilted(rec, o) {
    const n = { x: gn(rec, 210, 0), y: gn(rec, 220, 0), z: gn(rec, 230, 1) }, L = Math.hypot(n.x, n.y, n.z); if (!(L > 0) || Math.hypot(n.x, n.y) <= 1e-7 * L) return null; const CV = CAD.Curves, O = CV.ocs(n), p3 = (c) => ({ x: gn(rec, c, 0), y: gn(rec, c + 10, 0), z: gn(rec, c + 20, 0) });
    const W = (q) => ({ x: O.ax.x * q.x + O.ay.x * q.y + O.n.x * q.z, y: O.ax.y * q.x + O.ay.y * q.y + O.n.y * q.z, z: O.ax.z * q.x + O.ay.z * q.y + O.n.z * q.z }), mu = (v, k) => ({ x: v.x * k, y: v.y * k, z: v.z * k });
    if (rec.type === 'CIRCLE' || rec.type === 'ARC') { const r = gn(rec, 40); if (!(r > 0)) return null; const c = rec.type === 'CIRCLE', e = CV.eFrom3(W(p3(10)), mu(O.ax, r), mu(O.ay, r), c ? 0 : gn(rec, 50) * D2R, c ? Math.PI * 2 : gn(rec, 51) * D2R); return e && Object.assign(o, e); }
    if (rec.type === 'ELLIPSE') { const U = p3(11), k = gn(rec, 40, 1), N = O.n, V = mu({ x: N.y * U.z - N.z * U.y, y: N.z * U.x - N.x * U.z, z: N.x * U.y - N.y * U.x }, k); const e = k > 0 ? CV.eFrom3(p3(10), U, V, gn(rec, 41, 0), gn(rec, 42, Math.PI * 2)) : null; return e && Object.assign(o, e); }
    const el = gn(rec, 38, 0), xs = gAll(rec, 10), ys = gAll(rec, 20), bs = []; let i = -1; for (const [c, v] of rec.g) { if (c === 10) { i++; bs[i] = 0; } else if (c === 42 && i >= 0) bs[i] = pf(v) || 0; } if (xs.length < 2) return null;
    const cl = !!(pi(gv(rec, 70, '0')) & 1), P = tiltPts(O, el, cl, xs.map((x, k) => ({ x: pf(x), y: pf(ys[k]), b: bs[k] }))); Object.assign(o, { type: 'pline', pts: P.map((q) => ({ x: q.x, y: q.y, b: 0 })), closed: cl }); const zv = P.map((q) => q.z); o.zr = [Math.min(...zv), Math.max(...zv)]; if (o.zr[1] - o.zr[0] > 1e-9) o.zv = zv; return o;
  }
  /** Mặt phẳng nghiêng của chữ, khối, đa tuyến, mặt cắt, vùng tô đặc (đường tròn, cung, elip, đa tuyến thẳng: xem tilted); null: nằm ngang */
  const TILT = new Set('LWPOLYLINE POLYLINE TEXT MTEXT INSERT ATTDEF ATTRIB HATCH SOLID TRACE'.split(' '));
  const frameOf = (rec) => { if (!TILT.has(rec.type) || (rec.type === 'POLYLINE' && (pi(gv(rec, 70, '0')) || 0) & 88)) return null; let x = null, y = null, z = null; for (const [c, v] of rec.g) { if (c === 210 && x == null) x = pf(v); else if (c === 220 && y == null) y = pf(v); else if (c === 230 && z == null) z = pf(v); else if (c === 101) break; } return x || y ? CAD.Curves.tilt.frame({ x: x || 0, y: y || 0, z: z == null ? 1 : z }) : null; };
  const flatRec = (rec) => { let k = 0; return Object.assign({}, rec, { g: rec.g.filter(([c]) => { if (c === 101) k = 1; return k || (c !== 210 && c !== 220 && c !== 230); }) }); };
  /** Dựng như nằm ngang trong hệ của mặt phẳng rồi chiếu xuống mặt bằng */
  function convertTilted(rec, O, ctx) {
    const T = CAD.Curves.tilt; let el = gn(rec, 38, gn(rec, 30, 0)), q = flatRec(rec);
    if (rec.type === 'MTEXT') { // điểm đặt, hướng của MTEXT theo WCS
      const F = T.into(O, pt(rec, 10), gn(rec, 30, 0)), p = CAD.M.apply(F.m, pt(rec, 10)); el = F.el; let r = gn(rec, 50); if (gv(rec, 11) !== undefined) { const d = { x: gn(rec, 11, 0), y: gn(rec, 21, 0), z: gn(rec, 31, 0) }, dt = (a) => d.x * a.x + d.y * a.y + d.z * a.z; r = Math.atan2(dt(O.ay), dt(O.ax)) / D2R; }
      let k = 0; q = Object.assign({}, q, { g: [...q.g.flatMap(([c, v]) => { if (c === 101) k = 1; if (k) return [[c, v]]; return c === 10 ? [[10, p.x]] : c === 20 ? [[20, p.y]] : c === 11 || c === 21 || c === 31 || c === 50 ? [] : [[c, v]]; })] }); const i = q.g.findIndex((x) => x[0] === 101); q.g.splice(i < 0 ? q.g.length : i, 0, [50, r]);
    }
    return convert0(q, ctx).map((e) => (rec.type === 'INSERT' && e.type !== 'insert' ? e : T.project(e, O, el)));
  }
  /** Vị trí ATTRIB trên bản vẽ (có thể lật hay nằm nghiêng) */
  // giữ JS: gom mã nhóm của một ATTRIB thành thuộc tính đối tượng
  function attAt(a, ctx) {
    const m = embSplit(a), O = frameOf(m ? Object.assign({ type: 'ATTRIB' }, { g: m.main.g }) : a), g = attGeom(a, ctx); if (!O) { if (ocsFlip(a)) flipAtt(g); return g; }
    const T = CAD.Curves.tilt, t = { type: 'text', text: '', p: g.p, h: g.h, rot: g.rot || 0, ...(g.sk ? { sk: g.sk } : null), ...(g.wf ? { wf: g.wf } : null), ...(g.ob != null ? { ob: g.ob } : null), ...(g.style ? { style: g.style } : null) };
    if (g.ml) { const F = T.into(O, g.p, gn(m ? m.mt : a, 30, 0)), dx = m && gv(m.mt, 11) !== undefined ? { x: gn(m.mt, 11), y: gn(m.mt, 21), z: gn(m.mt, 31) } : null; t.p = CAD.M.apply(F.m, g.p); if (dx) t.rot = Math.atan2(dx.x * O.ay.x + dx.y * O.ay.y + dx.z * O.ay.z, dx.x * O.ax.x + dx.y * O.ax.y + dx.z * O.ax.z); T.project(t, O, F.el); } else T.project(t, O, gn(a, 38, gn(a, 30, 0)));
    CAD.E.unsk(t); g.p = t.p; g.h = t.h; g.rot = t.rot; for (const k of ['sk', 'wf', 'ob']) if (t[k] != null && !(k === 'wf' && t.wf === 1)) g[k] = t[k]; else delete g[k]; return g;
  }
  function convert0(rec, ctx) {
    const O3 = pi(gv(rec, 60, '0')) === 1 ? null : frameOf(rec); if (O3 && !(rec.type === 'LWPOLYLINE' && !rec.g.some(([c, v]) => (c === 42 || c === 43 || c === 40 || c === 41) && pf(v)))) return convertTilted(rec, O3, ctx);
    const o = common(rec.type === 'MLINE' ? { g: entOnly(rec.g) } : rec); const flip = ocsFlip(rec); // MLINE: mã của kiểu (màu, nét từng đường) nối ở cuối bản ghi, không phải của đối tượng
    const fx = (p) => flip ? { x: -p.x, y: p.y } : p;
    if (rec.type === 'LWPOLYLINE' && /"t":"vpclip"/.test(xdata(rec, 'CADIQQ') || '')) return []; // đường bao cắt của khung nhìn chữ L
    if (isCdim(rec)) return []; // kích thước ràng buộc: AutoCAD không vẽ như đối tượng thường (DXF có mã 60 = 1, DWG thì không)
    if (pi(gv(rec, 60, '0')) === 1) { // đối tượng ẩn (mã 60 = 1) — trừ đối tượng của tham số hiển thị (ẩn theo trạng thái hiện hành của định nghĩa khối)
      const hh = ctx.visKeep && String(gv(rec, 5, '') || '').trim().toUpperCase(); if (!hh || !ctx.visKeep.has(hh)) return []; ctx.visOff.add(hh);
    }
    if (rec.type === 'LWPOLYLINE' || rec.type === 'CIRCLE' || rec.type === 'ARC' || rec.type === 'ELLIPSE') { const e = tilted(rec, o); if (e) return [e]; }
    switch (rec.type) {
      case 'PDFREFERENCE': case 'PDFUNDERLAY': { const e = CAD.Image && CAD.Image.fromPdf(rec, ctx.pdfs && ctx.pdfs.get(String(gv(rec, 340, '')).trim().toUpperCase())); if (e) { try { const j = JSON.parse(xdata(rec, 'CADIQQ') || 'null'); if (j && j.t === 'pl' && Array.isArray(j.on)) e.ln = j.on.map(String); } catch (z) { /* bỏ qua */ } return [Object.assign(o, e)]; } ctx.unsupported.PDFUNDERLAY = (ctx.unsupported.PDFUNDERLAY || 0) + 1; return []; }
      case 'IMAGE': { const e = CAD.Image && CAD.Image.fromRec(rec, ctx.imgs && ctx.imgs.get(String(gv(rec, 340, '')).trim().toUpperCase())); if (e) return [Object.assign(o, e)]; ctx.unsupported.IMAGE = (ctx.unsupported.IMAGE || 0) + 1; return []; }
      case 'MULTILEADER': case 'MLEADER': { const e = CAD.MLeader && CAD.MLeader.fromRec(rec, ctx.hn || (ctx.hn = handleNames(ctx.r))); if (e) return [Object.assign(o, e)]; ctx.unsupported.MULTILEADER = (ctx.unsupported.MULTILEADER || 0) + 1; return []; }
      case 'XLINE': case 'RAY': { const u = pt(rec, 11); return Math.hypot(u.x, u.y) > 1e-9 ? [Object.assign(o, CAD.Xline.make(pt(rec, 10), u, rec.type === 'RAY'))] : []; } // hướng song song với Z: không có hình trên mặt bằng
      case 'LINE': return [Object.assign(o, { type: 'line', p1: pt(rec, 10), p2: pt(rec, 11) })];
      case 'OLE2FRAME': return convertOle(rec, o, ctx);
      case 'MLINE': return convertMline(rec, o, ctx);
      case 'REGION': { // vùng: hình ACIS → đối tượng region (các vòng bao); giữ SAB gốc để ghi lại chính xác
        const R = regionLoops(rec, ctx);
        if (!R) { ctx.unsupported.REGION = (ctx.unsupported.REGION || 0) + 1; return []; }
        const r = Object.assign(o, CAD.E.regionEnt(R.L.map((l) => l.pts))); if (flip) CAD.E.transform(r, [-1, 0, 0, 1, 0, 0]);
        if (R.sab && !flip) r.acis = { sab: R.sab };
        return [r];
      }
      case 'WIPEOUT': { const pts = wipeoutPts(rec); return pts ? [Object.assign(o, { type: 'hatch', wipe: true, loops: [pts], pat: 'SOLID', scale: 1, ang: 0 })] : []; }
      case 'CIRCLE': return [Object.assign(o, { type: 'circle', c: fx(pt(rec, 10)), r: gn(rec, 40) })];
      case 'ARC': {
        let a1 = gn(rec, 50) * D2R, a2 = gn(rec, 51) * D2R;
        if (flip) { const t = Math.PI - a2; a2 = Math.PI - a1; a1 = t; }
        return [Object.assign(o, { type: 'arc', c: fx(pt(rec, 10)), r: gn(rec, 40), a1: G.normAng(a1), a2: G.normAng(a2) })];
      }
      case 'LWPOLYLINE': {
        const pts = []; let cur = null; const cw = gn(rec, 43); // 43: bề rộng chung; 40 / 41: đầu / cuối từng cạnh
        for (const [c, v] of rec.g) {
          if (c === 10) { cur = { x: +v, y: 0, b: 0 }; if (cw > 0) { cur.sw = cw; cur.ew = cw; } pts.push(cur); }
          else if (c === 20 && cur) cur.y = +v;
          else if (c === 42 && cur) cur.b = +v;
          else if (c === 40 && cur && !(cw > 0) && +v > 0) cur.sw = +v;
          else if (c === 41 && cur && !(cw > 0) && +v > 0) cur.ew = +v;
        }
        const P = pts.map((p) => flip ? Object.assign(p, { x: -p.x, b: -p.b }) : p);
        const f70 = pi(gv(rec, 70, '0')); if (f70 & 128) o.ltgen = true; // PLINEGEN: nét đứt liền qua các đỉnh
        return [Object.assign(o, { type: 'pline', pts: P, closed: !!(f70 & 1) })];
      }
      case 'POLYLINE': {
        { const xs = curveX(rec); if (xs) return [Object.assign(o, xs)]; }
        const f = pi(gv(rec, 70, '0'));
        if (f & (16 | 64)) { ctx.unsupported['POLYLINE 3D-MESH'] = (ctx.unsupported['POLYLINE 3D-MESH'] || 0) + 1; return []; }
        const vf = (v) => pi(gv(v, 70, '0')) || 0, vtx = (v) => { const q = E.PW.set({ x: gn(v, 10), y: gn(v, 20), b: gn(v, 42) }, gn(v, 40, gn(rec, 40)), gn(v, 41, gn(rec, 41))); if (flip) { q.x = -q.x; q.b = -q.b; } if (vf(v) & 2) q.tn = flip ? Math.PI - gn(v, 50) * D2R : gn(v, 50) * D2R; return q; }; // không ghi ở đỉnh: bề rộng mặc định của cả đường
        const V = rec.vertices, P = V.filter((v) => !(vf(v) & 16)).map(vtx);
        if (f & 128) o.ltgen = true; // PLINEGEN
        const e = Object.assign(o, { type: 'pline', pts: P, closed: !!(f & 1) });
        if (!(f & 8) && (f & 6)) readCurve(e, V, f, vf, vtx, pi(gv(rec, 75, '0')) || 0); // PEDIT Fit / Spline
        return [e];
      }
      case 'POINT': return [Object.assign(o, { type: 'point', p: pt(rec, 10) })];
      case 'SOLID': case 'TRACE': case '3DFACE': {
        const p = [pt(rec, 10), pt(rec, 11), pt(rec, 12), pt(rec, 13)];
        if (rec.type === '3DFACE') { const q = p[2]; p[2] = p[3]; p[3] = q; }
        return [Object.assign(o, { type: rec.type === '3DFACE' ? 'pline' : 'solid', pts: rec.type === '3DFACE' ? [p[0], p[1], p[3], p[2]].map((q) => ({ x: q.x, y: q.y, b: 0 })) : p, closed: true })];
      }
      case 'TEXT': case 'ATTRIB': case 'ATTDEF': {
        if (rec.type === 'ATTDEF') { const mr = embSplit(rec); const R = mr ? mr.main : rec, g = attGeom(rec, ctx); if (flip) flipAtt(g); return [Object.assign(o, g, { type: 'attdef', tag: (gv(R, 2, '') || '').trim(), prompt: unescapeText(gv(R, 3, '') || ''), def: attText(rec) }, attFlags(R))]; }
        const ha = pi(gv(rec, 72, '0')), va = pi(gv(rec, rec.type === 'TEXT' ? 73 : 74, '0'));
        let p = pt(rec, 10); if ((ha !== 0 || va !== 0) && gv(rec, 11) !== undefined) p = pt(rec, 11);
        if (ha === 3 || ha === 5) p = pt(rec, 10);
        const st = (gv(rec, 7, '') || '').trim(); if (st && st.toUpperCase() !== 'STANDARD') o.style = st; // STANDARD: mặc định, DXF thường bỏ mã 7
        const ob = CAD.E.ob180(gn(rec, 51, 0)); if (ob) o.ob = ob; // góc nghiêng (độ) riêng của dòng chữ (DWG lưu radian: làm tròn)
        else { const S0 = ctx.styles && ctx.styles[(st || 'STANDARD').toUpperCase()]; if (S0 && S0[2]) o.ob = 0; } // kiểu nghiêng nhưng chữ này thẳng
        Object.assign(o, { type: 'text', p, h: gn(rec, 40, 2.5), rot: gn(rec, 50) * D2R, text: unescapeText(gv(rec, 1, '')), ha: ha > 2 ? (ha === 4 ? 1 : 0) : ha, va: ha === 4 ? 2 : va, wf: gn(rec, 41, 1) }); E.setGen(o, genR(rec, ctx));
        return [flip ? E.place(o, MX) : o]; // pháp tuyến ngược: chữ soi gương qua trục Y
      }
      case 'MTEXT': {
        let emb = null; { const k = rec.g.findIndex((x) => x[0] === 101); if (k >= 0) { emb = { g: rec.g.slice(k + 1) }; rec = { type: rec.type, g: rec.g.slice(0, k) }; } } // bỏ "Embedded Object" (DXF 2018): mã 10/11 trong đó không phải của MTEXT
        const s = gAll(rec, 3).join('') + gv(rec, 1, '');
        const att = pi(gv(rec, 71, '1'));
        let rot = gn(rec, 50) * D2R; if (gv(rec, 11) !== undefined) rot = Math.atan2(gn(rec, 21), gn(rec, 11));
        // MTEXT không có hệ số rộng riêng: lấy của kiểu chữ (hoặc mã \W đầu chuỗi), như AutoCAD
        const st = (gv(rec, 7, '') || '').trim(); if (st && st.toUpperCase() !== 'STANDARD') o.style = st; // STANDARD: mặc định, DXF thường bỏ mã 7
        const S = ctx.styles && ctx.styles[(st || 'STANDARD').toUpperCase()]; let wf = S && S[0] > 0 ? S[0] : 1;
        { const m = /^(?:\{)?\\W([\d.]+)x?;/i.exec(s); if (m && +m[1] > 0) wf = +m[1]; }
        const mt = Object.assign(o, { type: 'text', p: pt(rec, 10), h: gn(rec, 40, 2.5), rot, text: mtextPlain(s), ha: (att - 1) % 3, va: 3 - Math.floor((att - 1) / 3) === 1 ? 1 : 3 - Math.floor((att - 1) / 3) });
        if (Math.abs(wf - 1) > 1e-9) mt.wf = wf;
        if (S && S[2]) mt.ob = Math.round(S[2] / D2R * 1e9) / 1e9; // MTEXT nghiêng theo kiểu chữ
        mt.mt = mtextKeep(rec, s, mt.h, emb); if (flip) { mt.rot = G.normAng(rot + Math.PI); mt.sk = [-1, 0]; } // MTEXT: điểm đặt, hướng theo WCS; pháp tuyến ngược thì chữ soi gương
        return [mt];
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
        const knots = gAll(rec, 40).map(Number), w = gAll(rec, 41).map(Number); const deg = Math.max(1, pi(gv(rec, 71, '3')) || 3);
        const fl = pi(gv(rec, 70, '0')) || 0; const CV = CAD.Curves;
        let sp = null;
        if (ctrl.length >= deg + 1 && knots.length === ctrl.length + deg + 1) sp = { deg, knots, ctrl };
        else if (ctrl.length >= 2 && (fl & 2) && knots.length === ctrl.length + 2 * deg + 1) sp = { deg, knots, ctrl: [...ctrl, ...ctrl.slice(0, deg)] }; // tuần hoàn: đỉnh không lặp lại
        if (sp && (fl & 4) && w.length >= ctrl.length && w.some((x) => Math.abs(x - 1) > 1e-12)) sp.w = sp.ctrl.map((_, k) => w[k % ctrl.length]);
        const kp = fl & 128 ? 2 : fl & 64 ? 1 : 0, tg = (c) => { const x = gn(rec, c), y = gn(rec, c + 10); return Math.hypot(x, y) > 1e-9 ? { x, y } : null; }; // cách chia tham số, tiếp tuyến đầu / cuối (mã 12, 13)
        if (fit.length >= 2 && deg === 3 && fit.length <= 600 && !(sp && sp.w)) { // spline "Fit" của AutoCAD: giữ tiếp tuyến và cách dựng để sửa tiếp
          const cl = !!(fl & 1) && fit.length > 3 && G.eq(fit[0], fit[fit.length - 1], 1e-9), T0 = tg(12), T1 = tg(13);
          for (const o1 of cl ? [{}, { t0: T0, t1: T1 }] : [{ t0: T0, t1: T1 }]) {
            const r = CV.fitAcad(cl ? fit.slice(0, -1) : fit, Object.assign({ kp, closed: cl }, o1)); if (!r) continue;
            const tol = 1e-6 * Math.max(1e-9, r.knots[r.knots.length - 1]); if (!sp || (sp.ctrl.length === r.ctrl.length && sp.ctrl.every((q, k) => G.dist(q, r.ctrl[k]) < Math.max(tol, 1e-5 * G.dist(r.fit[0], r.fit[1]))))) { sp = sp ? Object.assign(r, { knots: sp.knots, ctrl: sp.ctrl }) : r; break; }
          }
        }
        if (!sp && fit.length >= 2) sp = CV.fitSpline(fit, !!(fl & 1));
        if (!sp && ctrl.length >= 2) sp = CV.cvSpline(ctrl, deg, !!(fl & 1));
        if (!sp) return [];
        if (fit.length >= 2 && !sp.fit) sp.fit = fit;
        return [Object.assign(o, { type: 'spline' }, sp)];
      }
      case 'DIMENSION': return convertDim(rec, o, ctx);
      case 'LEADER': {
        const xs = gAll(rec, 10), ys = gAll(rec, 20); const pts = xs.map((x, k) => ({ x: +x, y: +ys[k], b: 0 }));
        return pts.length >= 2 ? [Object.assign(o, { type: 'pline', pts, closed: false, ldr: leaderKeep(rec, ctx) })] : [];
      }
      case 'INSERT': return convertInsert(rec, o, ctx);
      case 'HATCH': return convertHatch(rec, o, ctx);
      case 'VIEWPORT': {
        const id = pi(gv(rec, 69, '0')); const c = pt(rec, 10); const wd = gn(rec, 40), ht = gn(rec, 41);
        const xd = xdata(rec, 'CADIQQ'); let j = null; if (xd) { try { j = JSON.parse(xd); } catch (err) { j = null; } }
        if (id === 1 || (j && j.t === 'layout')) { ctx.paperVp = { w: wd, h: ht, j }; return []; }
        if (!(wd > 0 && ht > 0)) return []; if (KP && KP.vs.size) { const n = KP.vs.get(String(gv(rec, 348, '')).trim().toUpperCase()); if (n) o.vs = n; }
        { const own = gv(rec, 110) != null, q = own ? CAD.Keep.ucsOf((c) => gv(rec, c), KP && KP.uc) : j && j.uc && Array.isArray(j.uc.c) && j.uc.c.length === 11 && j.uc.c.every(Number.isFinite) ? { n: String(j.uc.n || ''), c: j.uc.c } : null; // UCS riêng của khung nhìn; R12: ở dữ liệu của CADIQQ
          if (q && (q.n || CAD.Keep.ucs9(q.c).some((x, i) => +x !== (i === 3 || i === 7 ? 1 : 0)))) o.uc = q; if (own ? pi(gv(rec, 71, '1')) === 0 : j && j.uv0) o.uv0 = 1; }
        if (j && j.t === 'vport') { return [Object.assign(o, { type: 'vport', p: c, w: wd, h: ht, vc: j.vc, scale: j.scale, locked: false }, j.cut && j.cut.w > 0 ? { cut: { w: +j.cut.w, h: +j.cut.h } } : {},
          Array.isArray(j.clip) && j.clip.length >= 3 ? { clip: j.clip.map((q) => ({ x: +q.x, y: +q.y })) } : {}, j.twist ? { twist: +j.twist } : {}, Array.isArray(j.frz) && j.frz.length ? { frz: j.frz.map(String) } : {}, j.lov && typeof j.lov === 'object' && !Array.isArray(j.lov) ? { lov: j.lov } : {})]; }
        let vh = gn(rec, 45, 0), vc = pt(rec, 12);
        const tw = G.normAng(gn(rec, 51, 0) * D2R); // VIEWTWIST: 12/22 là tâm trong DCS → đổi về WCS
        if (Math.abs(tw) > 1e-12 && Math.abs(tw - G.TAU) > 1e-12) { const c0 = Math.cos(tw), s0 = Math.sin(tw); vc = { x: c0 * vc.x + s0 * vc.y, y: -s0 * vc.x + c0 * vc.y }; o.twist = tw; }
        { const tg = pt(rec, 17); if (tg.x || tg.y) vc = { x: vc.x + tg.x, y: vc.y + tg.y }; } // 12/22 tính từ điểm nhìn (VIEWTARGET 17/27)
        const frzH = [...gAll(rec, 331), ...gAll(rec, 341)].map((x) => String(x).trim().toUpperCase()); if (frzH.length) o._frzH = frzH;
        if ((pi(gv(rec, 90, '0')) & 65536) && gv(rec, 340)) o._clipH = String(gv(rec, 340)).trim().toUpperCase();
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
        const d = pt(rec, 11), bw = gn(rec, 230, 1) < 0 ? -1 : 1; const rot = d.x || d.y ? Math.atan2(bw * d.y, bw * d.x) : 0, at = { p: pt(rec, 10), rot: G.normAng(rot), ...(bw < 0 ? { bw: 1 } : null) }; // pháp tuyến ngược: khung soi gương
        const xs = xdata(rec, 'CADIQQ'); let j = null; if (xs) { try { j = JSON.parse(xs); } catch (err) { j = null; } }
        if (j && j.t === 'fcf') return [Object.assign(o, { type: 'fcf', h: j.h, rows: CAD.Tol.toAcadTol(j.rows) === String(gv(rec, 1, '')).trim() ? j.rows : rows }, at)]; // chỗ đặt lấy theo tệp: AutoCAD có thể đã dời, xoay, lật
        return [Object.assign(o, { type: 'fcf', h: ctx.dimtxt || 2.5, rows }, at)];
      }
      default:
        ctx.unsupported[rec.type] = (ctx.unsupported[rec.type] || 0) + 1; return [];
    }
  }

  /** Thuộc tính nhiều dòng (DXF/DWG 2018): MTEXT nhúng sau mã 101 "Embedded Object" → { main: phần trước 101, mt: phần MTEXT } */
  const embSplit = (rec) => { const k = rec.g.findIndex((x) => x[0] === 101); return k < 0 ? null : { main: { type: rec.type, g: rec.g.slice(0, k), attribs: rec.attribs }, mt: { type: 'MTEXT', g: rec.g.slice(k + 1) } }; };
  /** Giá trị chữ của ATTDEF/ATTRIB (nhiều dòng: chữ của MTEXT nhúng, dòng cách nhau \n) */
  const mlX = (rec) => { const x = xdata(rec, 'CADIQQ'); if (!x) return null; try { const j = JSON.parse(x); return j && j.t === 'ml' && typeof j.v === 'string' ? j.v : null; } catch (e) { return null; } };
  const attText = (rec) => { const E2 = embSplit(rec); if (E2) return mtextPlain(gAll(E2.mt, 3).join('') + gv(E2.mt, 1, '')); const v = mlX(rec); return v != null ? v : unescapeText(gv(rec, 1, '') || ''); };
  const MX = [-1, 0, 0, 1, 0, 0], flipAtt = (g) => { if (g.emb) { delete g.emb; g.rot = G.normAng(g.rot + Math.PI); g.sk = [-1, 0]; return g; } const t = E.place({ type: 'text', p: g.p, h: g.h, rot: g.rot || 0, text: '', ...(g.sk ? { sk: g.sk } : null) }, MX); g.p = t.p; g.rot = t.rot; if (t.sk) g.sk = t.sk; else delete g.sk; return g; };
  /** Vị trí / cỡ / căn lề của ATTDEF / ATTRIB (căn lề dọc ở mã 74) */
  // giữ JS: gom mã nhóm của một ATTRIB thành thuộc tính đối tượng
  function attGeom(rec, ctx) {
    const E2 = embSplit(rec);
    if (E2) { // nhiều dòng: điểm đặt / cỡ / hướng / căn lề theo MTEXT nhúng
      const m = E2.mt; const att = pi(gv(m, 71, '1')) || 1; const r = Math.floor((att - 1) / 3);
      const rot = gv(m, 11) !== undefined ? Math.atan2(gn(m, 21), gn(m, 11)) : gn(E2.main, 50) * D2R;
      const g = { p: pt(m, 10), h: gn(m, 40, gn(E2.main, 40, 2.5)), rot: G.normAng(rot), ha: (att - 1) % 3, va: r === 0 ? 3 : r === 1 ? 2 : 1, ml: true }; if (ocsFlip(E2.main)) g.emb = 1; // MTEXT nhúng: điểm, hướng theo WCS
      const mw = gn(m, 41, 0); if (mw > 0) g.mw = mw;
      const st = (gv(E2.main, 7, '') || '').trim(); if (st && st.toUpperCase() !== 'STANDARD') g.style = st;
      return g;
    }
    const ha = pi(gv(rec, 72, '0')), va = pi(gv(rec, 74, '0'));
    let p = pt(rec, 10); if ((ha !== 0 || va !== 0) && gv(rec, 11) !== undefined && ha !== 3 && ha !== 5) p = pt(rec, 11);
    const g = { p, h: gn(rec, 40, 2.5), rot: G.normAng(gn(rec, 50) * D2R), ha: ha > 2 ? (ha === 4 ? 1 : 0) : ha, va: ha === 4 ? 2 : va };
    const wf = gn(rec, 41, 1); if (wf !== 1) g.wf = wf; E.setGen(g, genR(rec, ctx));
    const ob = CAD.E.ob180(gn(rec, 51, 0)); if (ob) g.ob = ob;
    const st = (gv(rec, 7, '') || '').trim(); if (st && st.toUpperCase() !== 'STANDARD') g.style = st;
    if (mlX(rec) != null) g.ml = true; // ghi bởi CADIQQ ra DWG/DXF cũ: nhiều dòng giữ trong XDATA
    return g;
  }
  const attFlags = (rec) => { const f = pi(gv(rec, 70, '0')) || 0; const o = {}; if (f & 1) o.hidden = true; if (f & 2) o.constant = true; return o; };

  /** Nội suy B-spline (de Boor) thành điểm */
  function bspline(ctrl, knots, deg) { if (ctrl.length < 2 || !knots || knots.length !== ctrl.length + deg + 1) return ctrl; const R = CAD.Curves.kern([3, deg, knots.length, ...knots, ctrl.length, ...ctrl.flatMap((q) => [q.x, q.y])], 'dxg_run'), o = []; for (let i = 0; i < R.length; i += 2) o.push({ x: R[i], y: R[i + 1] }); return o; }

  /** Hình khối *D của kích thước (AutoCAD dựng sẵn theo kiểu kích thước của file) → { lines, arcs, arrows, texts } */
  function dimBlockGeom(raw, o, ctx) {
    const g = { lines: [], arcs: [], arrows: [], texts: [] }, ins = [];
    const walk = (list, depth) => {
      for (const e of list) {
        const n0 = [g.lines.length, g.arcs.length, g.arrows.length, g.texts.length];
        switch (e.type) {
          case 'insert': { // mũi tên là khối (_ArchTick, _Oblique, khối riêng…)
            const rb = ctx.blocks[String(e.name).toUpperCase()]; if (!depth) { ins.push((rb && rb.name) || String(e.name)); ins.s = Math.abs(e.sx) || 0; }
            { const q = !depth && E.Arrows.filled(e.name); if (q) { // khối chuẩn có phần đặc (polyline bề rộng): dùng hình dựng sẵn
              const cs = Math.cos(e.rot || 0), sn = Math.sin(e.rot || 0), T = (p) => ({ x: e.p.x + cs * p.x * e.sx - sn * p.y * e.sy, y: e.p.y + sn * p.x * e.sx + cs * p.y * e.sy });
              for (const l of q.lines || []) g.lines.push(l.map(T)); for (const t of q.tris || []) g.arrows.push({ pts: t.map(T) }); for (const r2 of q.dots || []) g.arrows.push({ dot: true, c: T({ x: 0, y: 0 }), r: r2 * Math.abs(e.sx) }); break; } }
            if (!rb || depth > 6) break;
            walk(expandBlock(rb, CAD.Blocks.insMatrix(e, { base: rb.base || { x: 0, y: 0 } }), e, ctx, depth + 1), depth + 1); break;
          }
          case 'line': g.lines.push([e.p1, e.p2]); break;
          case 'pline': for (const S of E.plineSegs(e)) { if (S.k === 'L') g.lines.push([S.a, S.b]); else g.arcs.push({ c: S.c, r: S.r, a1: S.a1, a2: S.a2 }); } break;
          case 'arc': g.arcs.push({ c: e.c, r: e.r, a1: e.a1, a2: e.a2 }); break;
          case 'circle': g.arcs.push({ c: e.c, r: e.r, a1: 0, a2: Math.PI }, { c: e.c, r: e.r, a1: Math.PI, a2: 0 }); break;
          case 'solid': { const P = E.solidPts(e); g.arrows.push({ pts: [P[0], P[1], P[2]] }); if (P.length === 4) g.arrows.push({ pts: [P[0], P[2], P[3]] }); break; }
          case 'text': if (e.text) g.texts.push({ p: e.p, rot: e.rot || 0, s: e.text, h: e.h, ha: e.ha || 0, va: e.va || 0, wf: e.wf, style: e.style }); break;
          default: break; // điểm định nghĩa, mặt cắt…: bỏ
        }
        if (e.color !== o.color && e.color != null && (e.type !== 'insert' || E.Arrows.filled(e.name))) { // màu riêng của nét, mũi tên, chữ (DIMCLRD, DIMCLRE, DIMCLRT của tệp)
          if (g.lines.length > n0[0]) { g.lc = g.lc || []; for (let i = n0[0]; i < g.lines.length; i++) g.lc[i] = e.color; } [['arcs', 1], ['arrows', 2], ['texts', 3]].forEach(([k, j]) => { for (let i = n0[j]; i < g[k].length; i++) if (g[k][i].cl == null) g[k][i].cl = e.color; }); g.hasCl = true;
        }
      }
    };
    walk(expandBlock(raw, [1, 0, 0, 1, 0, 0], o, ctx, 0), 0);
    if (!(g.lines.length + g.arcs.length + g.arrows.length + g.texts.length)) return null; o._ins = ins; if (g.lc) g.lc = Array.from({ length: g.lines.length }, (_, i) => (g.lc[i] == null ? 0 : g.lc[i])); return g;
  }
  /** Gắn hình khối *D vào kích thước; kiểu dự phòng (khi kích thước bị sửa) suy từ cỡ chữ trong khối */
  /* ---------- Kiểu chữ (STYLE), kiểu kích thước (DIMSTYLE), nhóm (GROUP) → doc.syms ----------
     doc.syms = { ts: [{ n, f, b, h, wf, ob, fl, gen }], cts, ds: [{ n, p, g, tsn }], cds, gr: [{ n, d, sel, un, ids }] }
     ts: kiểu chữ (tên, phông, phông lớn, cao cố định, hệ số rộng, góc nghiêng độ, cờ 70, cờ sinh 71); ds: kiểu kích thước
     (p: các biến CADIQQ dùng để vẽ, g: mọi mã DXF khác để ghi lại nguyên vẹn, tsn: kiểu chữ); gr: nhóm (id đối tượng).
     Chỉ tạo khi bản vẽ có hơn kiểu mặc định hoặc có nhóm. */
  const DSP = [['dimscale', 40], ['dimasz', 41], ['dimexo', 42], ['dimexe', 44], ['dimtxt', 140], ['dimgap', 147], ['dimtfac', 146], ['dimdec', 271, 1], ['dimadec', 179, 1], ['dimtdec', 272, 1], ['dimtad', 77, 1], ['dimatfit', 289, 1], ['dimtix', 174, 1], ['dimtmove', 279, 1], ['dimtofl', 172, 1], ['dimsoxd', 175, 1], ['dimtih', 73, 1], ['dimtoh', 74, 1], ['dimjust', 280, 1], ['dimse1', 75, 1], ['dimse2', 76, 1], ['dimclrd', 176, 1], ['dimclre', 177, 1], ['dimclrt', 178, 1], ['dimlfac', 144], ['dimrnd', 45], ['dimdle', 46], ['dimsd1', 281, 1], ['dimsd2', 282, 1], ['dimtfill', 69, 1], ['dimtfillclr', 'tfc', 1]]; // 'tfc': mã 70 lần thứ hai (lần đầu là cờ của bản ghi)
  const DFIT = ['dimtad', 'dimatfit', 'dimtix', 'dimtmove', 'dimtofl', 'dimsoxd', 'dimtih', 'dimtoh', 'dimjust', 'dimse1', 'dimse2', 'dimclrd', 'dimclre', 'dimclrt', 'dimlfac', 'dimrnd']; const DREAL = { dimlfac: 1, dimrnd: 1 }; // cách xếp chữ và mũi tên khi chật
  const AC0 = [[40, 'dimscale', 1], [41, 'dimasz', 0.18], [42, 'dimexo', 0.0625], [44, 'dimexe', 0.18], [140, 'dimtxt', 0.18], [147, 'dimgap', 0.09], [146, 'dimtfac', 1], [271, 'dimdec', 4], [272, 'dimtdec', 4]];
  /** Biến vẽ kích thước từ mã DXF của một DIMSTYLE (m: mã → giá trị) */
  function dsProps(m) {
    const p = Object.assign({}, CAD.DEFAULT_DIMSTYLE);
    for (const [k, c, i] of DSP) if (m.has(c)) { const v = i ? pi(m.get(c)) : pf(m.get(c)); if (isFinite(v)) p[k] = v; }
    if (m.has(100) || m.has(105)) { if (!m.has(77)) p.dimtad = 0; if (!m.has(172)) p.dimtofl = 0; if (!m.has(73)) p.dimtih = 1; if (!m.has(74)) p.dimtoh = 1; } // R13+: AutoCAD bỏ qua mã bằng mặc định gốc của nó (77, 172: 0; 73, 74: 1). R12 luôn ghi đủ; thiếu là bản CADIQQ cũ ghi
    if (m.has(105) && AC0.some(([c]) => c < 145 && !m.has(c))) for (const [c, k, v] of AC0) if (!m.has(c)) p[k] = v; // tệp do AutoCAD ghi: mã thiếu là mặc định gốc (hệ inch), không phải mặc định của CADIQQ
    const post = String(m.get(3) || ''); if (post) p.dimpost = post.includes('<>') ? post.split('<>')[1] : post;
    if (pf(m.get(142)) > 0) { p.dimblk = 'tick'; p.dimtsz = pf(m.get(142)); }
    return p;
  }
  /** Mã DXF của DIMSTYLE không giữ trong g: tên, handle, lớp con, handle kiểu chữ / mũi tên / kiểu đường, dữ liệu mở rộng */
  const dsSkip = (c) => c === 2 || c === 5 || c === 105 || c === 69 || c === 70 || c === 100 || c === 102 || c === 330 || (c >= 340 && c <= 347) || c >= 1000;
  /** Mũi tên hiện hành ở phần đầu tệp ($DIMBLK, $DIMSAH, $DIMBLK1/2; tên khối chuẩn có thể thiếu dấu _) → biến kiểu kích thước; null: tệp không ghi */
  function hdrArrows(h, doc) {
    if (!h.$DIMBLK) return null; const nm = (v) => { const s = String((v && v[1]) || '').trim(); if (!s) return 'closed'; const u = s.toUpperCase(); const k = doc.blocks[u] ? u : '_' + u; return doc.blocks[k] ? doc.blocks[k].name || k : E.Arrows.std(k) ? (E.Arrows.list.find((a) => a[0].toUpperCase() === k) || [k])[0] : 'closed'; };
    const o = { dimblk: nm(h.$DIMBLK), dimblk1: undefined, dimblk2: undefined }; if (h.$DIMSAH && pi(h.$DIMSAH[70])) { o.dimblk1 = nm(h.$DIMBLK1); o.dimblk2 = nm(h.$DIMBLK2); } return o;
  }
  /** Biến kích thước hiện hành ở đầu tệp (h) và biến p của kiểu hiện hành → doc.dimStyle (đúng như kiểu) và doc.dimOv (biến ở đầu tệp khác kiểu, chỉ dùng cho kích thước vẽ mới: <style overrides> của AutoCAD).
   *  m: các mã mà bản ghi kiểu có ghi; biến kiểu không ghi (R12 thiếu mã) thì lấy của đầu tệp làm của kiểu */
  // giữ JS: so vài chục biến một lần khi mở tệp, trên đối tượng JS
  function hdrDims(doc, h, p, m) {
    const st = Object.assign({}, p), ov = {}, r13 = m.has(100) || m.has(105), ac = m.has(105) && AC0.some(([c]) => c < 145 && !m.has(c)), U = (n) => (n === 'dot' ? '_DOTSMALL' : String(n || '').toUpperCase());
    for (const [k, [c, t]] of Object.entries(E.DIMVARS)) {
      const q = h['$' + k.toUpperCase()]; if (!q) continue; const s = Object.values(q)[0]; let v = t === 2 ? String(s == null ? '' : s) : t ? pi(s) : pf(s); if (t === 2) { if (v.includes('<>')) v = v.split('<>')[1]; } else if (!isFinite(v)) continue;
      if (!v && (k === 'dimtxt' || k === 'dimlfac' || k === 'dimtfac')) continue; if (k === 'dimscale') v = v || 1; const a = t === 2 ? st[k] || '' : k === 'dimscale' ? st[k] || 1 : +st[k] || 0;
      if (t === 2 ? v === a : Math.abs(v - a) <= 1e-9 * Math.max(1, Math.abs(a))) continue;
      if (m.has(k === 'dimtfillclr' ? 'tfc' : c) || (r13 && (ac || !AC0.some((x) => x[0] === c)))) ov[k] = v; else st[k] = v;
    }
    const z = h.$DIMTSZ ? pf(h.$DIMTSZ[40]) : 0, n = z > 0 ? { dimblk: 'tick', dimtsz: z } : hdrArrows(h, doc), tick = p.dimblk === 'tick'; // không có $DIMBLK: tệp không nói gì về mũi tên
    if (n && (U(n.dimblk1 || n.dimblk) !== U(p.dimblk1 || p.dimblk) || U(n.dimblk2 || n.dimblk) !== U(p.dimblk2 || p.dimblk) || (z > 0 && tick && Math.abs(z - (p.dimtsz || p.dimasz)) > 1e-9 * z))) {
      for (const k of ['dimblk1', 'dimblk2']) if (!n[k]) delete n[k]; for (const k in n) if (/^dimblk/.test(k)) E.Arrows.define(doc, n[k]); if (r13 || m.has(5) || m.has(142)) Object.assign(ov, n); else { delete st.dimblk1; delete st.dimblk2; Object.assign(st, n); }
    }
    doc.dimStyle = st; if (Object.keys(ov).length) doc.dimOv = ov; else delete doc.dimOv;
  }
  /** Khe ngắt của kích thước (BREAKDATA): 330 kích thước, 331 đối tượng gây khe, 71 = 2 khe đặt tay (91: nét) */
  function loadBreaks(doc, r, hmap) {
    const T = (r.tblObjs || []).filter((o) => o.type === 'BREAKDATA'); if (!T.length || !CAD.DimBreak) return; const hx = (v) => String(v).trim().toUpperCase(), lists = [doc.model, ...doc.layouts.map((l) => l.ents)], cur = CAD.curDoc; CAD.curDoc = doc; // mũi tên khối tra theo bản vẽ này
    for (const o of T) {
      const i0 = o.g.findIndex((x) => x[0] === 100 && String(x[1]).trim() === 'AcDbBreakData'); let e = null, q = null; const on = [], M = [];
      for (const [c, v] of o.g.slice(i0 + 1)) { if (c === 330 && !e) e = hmap.get(hx(v)); else if (c === 100) q = null; else if (c === 71) { q = { t: pi(v), k: 0, p: { x: 0, y: 0 }, q: { x: 0, y: 0 } }; if (q.t === 2) M.push(q); } else if (!q) continue; else if (c === 91) q.k = pi(v); else if (c === 10) q.p.x = pf(v); else if (c === 20) q.p.y = pf(v); else if (c === 11) q.q.x = pf(v); else if (c === 21) q.q.y = pf(v); else if (c === 331 && q.t === 0) { const x = hmap.get(hx(v)); if (x) on.push(x); } }
      if (!e || (!CAD.DimBreak.is(e) && e.type !== 'mleader')) continue; const L = lists.find((l) => l.includes(e)); try { CAD.DimBreak.load(e, doc, on.filter((x) => x !== e && L && L.includes(x)), M); } catch (err) { console.warn('khe ngắt:', err); }
    }
    CAD.curDoc = cur;
  }
  /** Tên khối mũi tên trong DXF R12: chữ hoa, khối chuẩn bỏ dấu _ (như AutoCAD ghi) */
  const r12Arrow = (n) => { const u = String(n).toUpperCase(); return E.Arrows.std(u) ? u.slice(1) : u; };
  /** Thứ tự vẽ (DRAWORDER của AutoCAD, SORTENTSTABLE): đối tượng vẽ theo "handle sắp xếp" tăng dần → xếp lại danh sách */
  // giữ JS: bảng tra handle trên đối tượng JS; việc xếp do Float64Array.sort làm
  function sortEnts(doc, r, hmap) {
    const T = (r.tblObjs || []).filter((o) => o.type === 'SORTENTSTABLE' && o.g.some((x) => x[0] === 331)); if (!T.length) return; const K = new Map(); // handle (số) → handle sắp xếp
    const hx = (h) => { let k = 0; for (let i = 0; i < h.length; i++) { const c = h.charCodeAt(i), v = c > 47 && c < 58 ? c - 48 : c > 64 && c < 71 ? c - 55 : -1; if (v < 0) return parseInt(h, 16); k = k * 16 + v; } return h.length ? k : NaN; }; // handle viết hoa: nhanh hơn parseInt
    for (const o of T) { let e = null; for (const [c, v] of o.g) { if (c === 331) e = hx(String(v)); else if (c === 5 && e) { const k = hx(String(v)); if (k > 0 && k !== e) K.set(e, k); e = null; } } } if (!K.size) return;
    // hmap được ghi theo đúng thứ tự thêm vào danh sách → đi song song, không cần bảng băm theo đối tượng; chỗ nào lệch thì mới lập bảng cho phần còn lại
    const hs = [...hmap.keys()], es = [...hmap.values()], N = es.length, of = (h) => { const k = hx(h); return K.get(k) || k; }, left = []; let j = 0, key = null;
    const Ls = [doc.model, ...doc.layouts.map((l) => l.ents)], Q = Ls.map((L) => {
      const A = new Float64Array(L.length); for (let i = 0; i < L.length; i++) { const e = L[i]; let m = j; while (m < N && m < j + 8 && es[m] !== e) m++; if (m >= N || es[m] !== e) { A[i] = NaN; continue; } while (j < m) left.push(j++); A[i] = of(hs[j++]); } return A;
    });
    while (j < N) left.push(j++); if (left.length) { key = new Map(); for (const k of left) key.set(es[k], of(hs[k])); }
    Ls.forEach((L, q) => {
      const A = Q[q], n = L.length; let last = -1, ch = false, pv = -1, top = 0;
      for (let i = 0; i < n; i++) { let k = A[i]; if (k !== k) { const v = key ? key.get(L[i]) : undefined; k = v === undefined ? last : v; } last = k; A[i] = k; if (k < pv) ch = true; pv = k; if (k > top) top = k; }
      if (!ch) return; const O = L.slice(), W = n + 1;
      if ((top + 2) * W < Number.MAX_SAFE_INTEGER) { for (let i = 0; i < n; i++) A[i] = (A[i] + 1) * W + i; A.sort(); for (let i = 0; i < n; i++) L[i] = O[A[i] % W]; return; } // khoá và vị trí gộp trong một số: xếp số thuần
      const I = Array.from(A, (_, i) => i).sort((x, y) => A[x] - A[y] || x - y); for (let i = 0; i < n; i++) L[i] = O[I[i]];
    });
  }
  /** Tra tên theo handle: kiểu MLEADER, kiểu chữ, khối, nhãn thuộc tính của khối */
  function handleNames(r) {
    const hx = (v) => String(v == null ? '' : v).trim().toUpperCase(), st = new Map(), ts = new Map(), T = (r && r.tblObjs) || []; let tag = null; const ml = new Set();
    for (const o of T) { if (o.type === 'STYLE') ts.set(hx(gv(o, 5)), String(gv(o, 2, '')).trim()); else if (o.type === 'MLEADERSTYLE') { ml.add(hx(gv(o, 5))); st.set(hx(gv(o, 5)), String(gv(o, 3, 'Standard')).trim() || 'Standard'); } }
    for (const o of T) if (o.type === 'DICTIONARY') { let n = null; for (const [c, v] of o.g) { if (c === 3) n = String(v).trim(); else if ((c === 350 || c === 360) && n != null) { if (ml.has(hx(v))) st.set(hx(v), n); n = null; } } }
    return { style: (h) => st.get(h), ts: (h) => ts.get(h), lt: () => null, blk: (h) => { const k = (r.blockRecords || {})[h]; return k ? (r.blocks[k] && r.blocks[k].name) || k : null; },
      tag: (h) => { if (!tag) { tag = new Map(); for (const b of Object.values(r.blocks || {})) for (const e of (b && b.entities) || []) if (e.type === 'ATTDEF') tag.set(hx(e.e ? e.h : gv(e, 5)), e.e ? e.e.tag : String(gv(e, 2, '')).trim()); } return tag.get(hx(h)); } };
  }
  /** Bảng kiểu chữ → { ts: [{ n, f, b, h, wf, ob, fl, gen, fam }], stByH: handle → tên } */
  function textStyles(T) {
    const M = (o) => { const m = new Map(); for (const [c, v] of o.g) if (!m.has(c)) m.set(c, v); return m; };
    const hx = (v) => String(v == null ? '' : v).trim().toUpperCase(), nm = (v) => String(v == null ? '' : v).trim(), stByH = new Map(), ts = [];
    for (const o of T) {
      if (o.type !== 'STYLE') continue; const m = M(o); const n = nm(m.get(2)); const fl = pi(m.get(70)) || 0;
      if (!n || fl & 1) continue; // kiểu hình (shape) không tên
      stByH.set(hx(m.get(5)), n);
      const t = { n, f: nm(m.get(3)), b: nm(m.get(4)), h: pf(m.get(40)) || 0, wf: pf(m.get(41)) || 1, ob: CAD.E.ob180(pf(m.get(50)) || 0), fl, gen: pi(m.get(71)) || 0 };
      { const fam = nm(m.get(1000)); if (fam && t.f && !/\.shx$/i.test(t.f)) { const k = pi(m.get(1071)) || 0; t.fam = { n: fam, b: !!(k & 0x2000000), i: !!(k & 0x1000000), k: k & 0xffffff }; } } // tên họ phông AutoCAD ghi kèm
      ts.push(t);
    }
    return { ts, stByH };
  }
  function loadSyms(doc, r, hmap) {
    const T = r.tblObjs || []; if (!T.length) return;
    if (CAD.MLeader && T.some((o) => o.type === 'MLEADERSTYLE')) { const H = handleNames(r); doc.mls = T.filter((o) => o.type === 'MLEADERSTYLE').map((o) => CAD.MLeader.styleFrom(o.g, H.style(String(gv(o, 5)).trim().toUpperCase()), H)); const c = (r.header || {}).$CMLEADERSTYLE, n = c && String(c[1] || '').trim().toUpperCase(), q = n && doc.mls.find((s) => String(s.n).toUpperCase() === n); if (q) doc.cmls = q.n; else delete doc.cmls; }
    const M = (o) => { const m = new Map(); for (const [c, v] of o.g) if (!m.has(c)) m.set(c, v); return m; };
    const hx = (v) => String(v == null ? '' : v).trim().toUpperCase(); const nm = (v) => String(v == null ? '' : v).trim();
    const { ts, stByH } = textStyles(T), ds = [], gr = [], ms = new Map(); delete doc.dimOv;
    for (const o of T) {
      if (o.type !== 'DIMSTYLE') continue; const m = M(o); const n = nm(m.get(2)); if (!n) continue;
      { const i = o.g.findIndex((x) => x[0] === 1001 && String(x[1]).trim() === 'ACAD_DSTYLE_DIMBREAK'), v = i < 0 ? null : (o.g.slice(i + 1, i + 5).find((x) => x[0] === 1040) || [])[1]; if (v != null && pf(v) >= 0) m.set('brk', pf(v)); else if (r.header && r.header.$MEASUREMENT && pi(r.header.$MEASUREMENT[70]) === 0) m.set('brk', 0.125); } // cỡ khe DIMBREAK; bản vẽ hệ inch mặc định 0.125
      { const q = o.g.filter((x) => x[0] === 70); if (q.length > 1) m.set('tfc', q[1][1]); }
      { const i = o.g.findIndex((x) => x[0] === 1001 && String(x[1]).trim() === 'ACAD_DSTYLE_DIMTEXT_FILL'); if (i >= 0) { // nền chữ trong tệp 2000, 2004
        const q = o.g.slice(i + 1, i + 5), c = String((q.find((x) => x[0] === 1004) || [])[1] || '').trim(), k = parseInt(c.slice(22, 24), 16); if (q[0] && pi(q[0][1]) === 376 && q[1]) m.set(69, q[1][1]); if (k === 0xC3 || k === 0xC1 || k === 0xC0) m.set('tfc', k === 0xC3 ? parseInt(c.slice(16, 18), 16) : k === 0xC0 ? 256 : 0);
      } }
      const d = { n, p: Object.assign(dsProps(m), m.has('brk') ? { dimbreak: m.get('brk') } : null), g: o.g.filter(([c]) => !dsSkip(c)) }; if (m.has(105) && AC0.some(([c]) => c < 145 && !m.has(c))) for (const [c, v] of [[43, 0.38], [141, 0.09], [78, 0]]) if (!m.has(c)) d.g.push([c, v]); /* mã AutoCAD bỏ vì bằng mặc định gốc */ const tsn = stByH.get(hx(m.get(340))); if (tsn && tsn.toUpperCase() !== 'STANDARD') d.tsn = tsn;
      // khối mũi tên riêng: 341 DIMLDRBLK, 342 DIMBLK, 343 DIMBLK1, 344 DIMBLK2 (handle BLOCK_RECORD → tên khối)
      for (const c of [341, 342, 343, 344]) { const k = (r.blockRecords || {})[hx(m.get(c))]; if (k && doc.blocks[k]) (d.bk = d.bk || {})[c] = doc.blocks[k].name || k; }
      if (!d.bk && m.has(105) === false) for (const [c, c2] of [[5, 342], [6, 343], [7, 344]]) { let k = nm(m.get(c)).toUpperCase(); if (k && !doc.blocks[k]) { k = '_' + k; if (!doc.blocks[k] && E.Arrows.std(k)) E.Arrows.define(doc, k); } if (k && doc.blocks[k]) (d.bk = d.bk || {})[c2] = doc.blocks[k].name || k; } // R12: tên khối
      if (d.bk && !(pf(m.get(142)) > 0)) { if (d.bk[342]) d.p.dimblk = d.bk[342]; if (pi(m.get(173))) { d.p.dimblk1 = d.bk[343] || 'closed'; d.p.dimblk2 = d.bk[344] || 'closed'; } }
      ds.push(d); ms.set(d, m);
    }
    const grpByH = new Map(); for (const o of T) if (o.type === 'GROUP') grpByH.set(hx(gv(o, 5, '')), o);
    for (const o of T) {
      if (o.type !== 'DICTIONARY' || !grpByH.size) continue; let name = null;
      for (const [c, v] of o.g) {
        if (c === 3) { name = nm(v); continue; }
        if ((c !== 350 && c !== 360) || name == null) continue;
        const go = grpByH.get(hx(v)); const n = name; name = null; if (!go) continue; grpByH.delete(hx(v));
        const m = M(go); const ids = []; const seen = new Set();
        for (const [c2, v2] of go.g) { if (c2 !== 340) continue; const e = hmap.get(hx(v2)); if (e && !seen.has(e.id)) { seen.add(e.id); ids.push(e.id); } }
        if (!ids.length) continue;
        const g = { n, d: nm(m.get(300)), sel: pi(m.get(71)) !== 0, ids }; if (pi(m.get(70)) & 1) g.un = true;
        gr.push(g);
      }
    }
    const h = r.header || {};
    const cts = h.$TEXTSTYLE ? nm(h.$TEXTSTYLE[7]) : 'Standard', cds = h.$DIMSTYLE ? nm(h.$DIMSTYLE[2]) : 'Standard';
    const std = (x) => !x || x.toUpperCase() === 'STANDARD', plain = (t) => /^(arial\.ttf|txt(\.shx)?)?$/i.test(t.f) && !t.b && !t.h && t.wf === 1 && !t.ob && !(t.fl & 4) && !t.gen; // kiểu Standard còn như ban đầu
    if (ts.length <= 1 && ts.every(plain) && ds.length <= 1 && !gr.length && std(cts) && std(cds) && !ds.some((d) => d.bk)) { // bản vẽ chỉ có kiểu Standard: không cần doc.syms
      if (ds.length) { hdrDims(doc, h, ds[0].p, ms.get(ds[0])); return; } const a = hdrArrows(h, doc); if (!a || (a.dimblk === 'closed' && !a.dimblk1) || doc.dimStyle.dimblk === 'tick') return;
      Object.assign(doc.dimStyle, a); for (const k of ['dimblk1', 'dimblk2']) if (!doc.dimStyle[k]) delete doc.dimStyle[k]; return;
    }
    doc.syms = { ts, cts: cts || 'Standard', ds, cds: cds || 'Standard', gr };
    const cur = ds.find((d) => d.n.toUpperCase() === doc.syms.cds.toUpperCase());
    if (cur) { hdrDims(doc, h, cur.p, ms.get(cur)); cur.p = Object.assign({}, doc.dimStyle); }
  }
  /** Biến ghi đè riêng của kích thước: XDATA ACAD "DSTYLE" { mã 1070, giá trị … } → o.ov (biến CADIQQ), o.ovx (biến khác, giữ để ghi lại) */
  const V1 = Object.entries(E.DIMVARS);
  function dimOverrides(rec, o) {
    const i = rec.g.findIndex(([c, v]) => c === 1000 && String(v).trim() === 'DSTYLE'); if (i < 0) return; const ov = {}, ox = [], h = {}; let sah = 0;
    for (let k = i + 1; k < rec.g.length - 1; k++) {
      if (rec.g[k][0] === 1001 || (rec.g[k][0] === 1002 && String(rec.g[k][1]).trim() === '}')) break; if (rec.g[k][0] !== 1070) continue;
      const c = pi(rec.g[k][1]), [gc, v] = rec.g[++k], d = V1.find(([, q]) => q[0] === c);
      if (gc === 1005) { if (c >= 341 && c <= 344) h[c] = String(v).trim().toUpperCase(); continue; }
      if (c === 142) { if (pf(v) > 0) { ov.dimblk = 'tick'; ov.dimtsz = pf(v); } } else if (c === 173) sah = pi(v) || 0; else if (c === 3) { const t = String(v); ov.dimpost = t.includes('<>') ? t.split('<>')[1] : t; }
      else if (d) { const x = d[1][1] ? pi(v) : pf(v); if (isFinite(x)) ov[d[0]] = x; } else ox.push([c, gc, gc === 1000 ? String(v) : pf(v)]);
    }
    if (Object.keys(ov).length) o.ov = ov; if (ox.length) o.ovx = ox; if (h[341] != null || h[342] != null || (sah && (h[343] != null || h[344] != null))) o._ova = { h, sah };
  }
  /** Khối mũi tên ghi đè riêng (handle BLOCK_RECORD) → tên khối; gọi khi đã đọc xong các khối */
  function dimOvArrows(doc, e, recs) {
    const { h, sah } = e._ova; delete e._ova; const nm = (x) => { const k = x && x !== '0' && recs[x]; return k && doc.blocks[k] ? doc.blocks[k].name || k : 'closed'; }; if (h[341] != null) e.lb = nm(h[341]); if (h[342] == null && !(sah && (h[343] != null || h[344] != null))) return; const ov = Object.assign({}, e.ov); if (ov.dimblk === 'tick') return;
    if (h[342] != null) ov.dimblk = nm(h[342]); if (sah && (h[343] != null || h[344] != null)) { ov.dimblk1 = nm(h[343]); ov.dimblk2 = nm(h[344]); if (!ov.dimblk) ov.dimblk = ov.dimblk1; } e.ov = ov;
  }
  /** Kích thước nhập vào: cỡ đường gióng, khe chữ, mũi tên lấy theo kiểu của nó khi cỡ chữ trùng kiểu (không trùng: kích thước có biến riêng, giữ ước lượng) */
  // giữ JS: chép cỡ từ kiểu kích thước sang đối tượng
  function dimSizes(doc, recs) {
    const radial = (e) => { const [pc, q] = e._rd, same = e.bg && e.bsig === E.dimSig(e); delete e._rd; e.tp = E.radialTp(e, E.dimSt(doc, e), pc, q); if (same) e.bsig = E.dimSig(e); };
    const fix = (e) => { if (e.ldr && e.ldr._ova) dimOvArrows(doc, e.ldr, recs || {}); if (e.type === 'dim') { const same = e.ov || e._ova ? e.bg && e.bsig === E.dimSig(e) : false; if (e._ova) dimOvArrows(doc, e, recs || {}); if (same) e.bsig = E.dimSig(e); size(e); if (e._rd) radial(e); } };
    const size = (e) => {
      if (!e.ds) return; const p0 = E.dimSt(doc, e), p = p0 && e.ov ? Object.assign({}, p0, e.ov) : p0, k = (p && p.dimscale) || 1, q = e.ds; if (!p || !(p.dimtxt > 0) || Math.abs(p.dimtxt * k - q.dimtxt) > 1e-6 * q.dimtxt) return;
      const blk = E.Arrows.isBlk(q.dimblk); if (blk && Math.abs(p.dimasz * k - q.dimasz) > 1e-6 * q.dimasz) return;
      q.dimasz = p.dimasz * k; if (q.dimblk === 'tick' && p.dimblk === 'tick') q.dimtsz = (p.dimtsz || p.dimasz) * k; for (const f of ['dimexo', 'dimexe', 'dimgap', 'dimdle']) if (Number.isFinite(p[f])) q[f] = p[f] * k;
    };
    (doc.allEntities ? doc.allEntities() : doc.entities).forEach(fix); for (const b of Object.values(doc.blocks)) if (b && b.ents) b.ents.forEach(fix);
  }
  function attachDimBlock(bn, o, ctx) {
    const raw = bn && ctx.blocks[bn.toUpperCase()]; if (!raw) return o;
    let g = null; try { g = dimBlockGeom(raw, o, ctx); } catch (err) { g = null; }
    if (!g) return o;
    const ins = o._ins || []; delete o._ins; return dimGeomOn(o, g, ins);
  }
  /** Gắn hình g (từ khối *D, thường do Rust dựng sẵn: rust/dwgread/src/dimg.rs) vào kích thước; ins: tên các khối mũi tên, ins.s: cỡ */
  // giữ JS: vài phép so cho từng kích thước, trên đối tượng có sẵn
  function dimGeomOn(o, g, ins) {
    o.bg = g; o.bsig = E.dimSig(o);
    const th = g.texts.length ? g.texts[0].h : 0; const u0 = o.dt === 'linear' || o.dt === 'aligned' ? E.dimDir(o) : null; // không khối, không tam giác: gạch xiên (DIMTSZ) nếu có nét chéo so với đường kích thước
    if (u0 && !o.ob) { // DXF không có góc đường gióng nghiêng (AutoCAD cũng không ghi): suy từ điểm trên đường kích thước (mã 10) khi khối *D có đường gióng đúng hướng ấy
      const n = G.perp(u0), v = G.sub(o.p3, o.p2), h = G.dot(v, n), s = G.dot(v, u0); if (Math.abs(s) > 1e-6 * Math.abs(h) && Math.abs(h) > 1e-9) { const w = G.norm(v), L = G.len(v); if (g.lines.some((l) => [[o.p1], [o.p2]].some(([p]) => l.every((q) => { const d = G.sub(q, p); return Math.abs(d.x * w.y - d.y * w.x) < 1e-6 * L; })) && G.dist(l[0], l[1]) > 1e-3 * L)) { o.ob = E.normOb(Math.atan2(w.y, w.x)); o.bsig = E.dimSig(o); } }
    }
    let tl = 0; const slant = !u0 || g.lines.some((l) => { const v = G.norm(G.sub(l[1], l[0])); const c = Math.abs(G.dot(v, u0)); if (!(c > 0.6 && c < 0.8)) return false; tl = G.dist(l[0], l[1]); return true; });
    if (th > 0) o.ds = { dimscale: 1, dimtxt: th, dimasz: th, dimexo: th * 0.5, dimexe: th * 0.6, dimgap: th * 0.4, dimtsz: 0, dimdle: 0, dimblk: ins.length ? ins[0] : g.arrows.length ? 'closed' : slant ? 'tick' : '_None' }; if (o.ds && o.ds.dimblk === 'tick' && tl > 0) o.ds.dimtsz = +(tl / 2 / Math.SQRT2).toPrecision(9);
    if (o.ds && ins.length > 1 && ins[0].toUpperCase() !== ins[1].toUpperCase()) { o.ds.dimblk1 = ins[0]; o.ds.dimblk2 = ins[1]; }
    if (o.ds && ins.s > 0) o.ds.dimasz = ins.s;
    return o;
  }
  /** Bán kính, đường kính có chỗ chữ riêng (q: điểm trên đường tròn, tm: giữa chữ, ll: đường dẫn dài thêm, tu: chữ do người dùng đặt). _rd: dimSizes dời tp theo kiểu kích thước, khi đã đọc các kiểu */
  function radialAt(o, q, ll, tm, tu) { if (o.bg) { o.bg.tm = tm; o.bg.tu = tu; o.bg.tl = ll; } if (!(ll > 1e-9)) o._rd = [q, tm]; }
  function convertDim(rec, o, ctx) {
    const bn = (gv(rec, 2, '') || '').trim();
    const t = pi(gv(rec, 70, '0')) & 7;
    let txt = gv(rec, 1, ''); txt = txt === '<>' ? '' : unescapeText(txt);
    const p10 = pt(rec, 10), p11 = pt(rec, 11), p13 = pt(rec, 13), p14 = pt(rec, 14), p15 = pt(rec, 15), p16 = pt(rec, 16);
    o.type = 'dim'; o.txt = txt; if (t <= 4) { const a = gn(rec, 53) * D2R; if (Math.abs(a) > 1e-9) o.ta = a; } // góc chữ riêng
    if (ctx.dimNames) { const sn = ctx.dimNames.get((gv(rec, 3, '') || '').trim().toUpperCase()); if (sn) o.dst = sn; } // kiểu kích thước có tên
    const xd = xdata(rec, 'CADIQQ'); let j = null; if (xd) { try { j = JSON.parse(xd); } catch (err) { j = null; } }
    dimOverrides(rec, o); if (j && j.ob) o.ov = Object.assign({}, o.ov, j.ob);
    if (j && j.t === 'tol' && j.tol) { o.tol = j.tol; o.txt = j.txt || ''; }
    else if (txt) { // Nhận dạng dung sai từ chữ thay thế của AutoCAD
      const num = (v) => pf(String(v).replace('−', '-'));
      let m;
      if ((m = /^<>\s*\{?(?:\\H[\d.]+x;)?\\S\s*([+\-−]?[\d.]+)\s*\^\s*([+\-−]?[\d.]+)\s*;\}?$/.exec(txt))) { o.tol = { mode: 'dev', up: num(m[1]), lo: num(m[2]) }; o.txt = ''; }
      else if ((m = /^<>\s*(?:±|%%[pP])\s*([\d.]+)$/.exec(txt))) { o.tol = { mode: 'sym', up: num(m[1]) }; o.txt = ''; }
      else if ((m = /^<>\s*((?:JS|[A-Z])\d{1,2}(?:\/(?:js|[a-z])\d{1,2})?|(?:js|[a-z])\d{1,2})$/.exec(txt))) { o.tol = { mode: 'fit', fit: m[1] }; o.txt = ''; }
    }
    if (pi(gv(rec, 70, '0')) & 128 && t <= 2 && rec.g.some((x) => x[0] === 11)) o.tp = p11; // chữ do người dùng đặt
    if (t === 0 || t === 1) {
      Object.assign(o, { dt: t === 0 ? 'linear' : 'aligned', p1: p13, p2: p14, p3: p10, rot: gn(rec, 50) * D2R }); { E.obIn(o, gn(rec, 52) * D2R); } // góc đường gióng (DWG, R12)
      return [attachDimBlock(bn, o, ctx)];
    }
    if (t === 4 || t === 3) {
      const c = t === 4 ? p10 : G.mid(p10, p15); const r = G.dist(c, p15);
      let tp = p11; const at = rec.g.some((x) => x[0] === 11) && G.dist(c, p11) > 1e-9; if (!at) tp = p15;
      const ll = gn(rec, 40); if (ll > 1e-9 && r > 1e-12) tp = G.polar(c, G.ang(c, p15), r + ll); // đường dẫn: tâm → điểm trên đường tròn, dài thêm 40
      Object.assign(o, { dt: t === 4 ? 'radius' : 'diameter', c, r, tp });
      attachDimBlock(bn, o, ctx); if (at) radialAt(o, p15, ll, p11, !!(pi(gv(rec, 70, '0')) & 128)); return [o];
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
      return [attachDimBlock(bn, o, ctx)];
    }
    // Loại khác (tọa độ, góc 3 điểm...) → bung khối hình học
    const raw = bn && ctx.blocks[bn.toUpperCase()]; if (raw) return expandBlock(raw, [1, 0, 0, 1, 0, 0], o, ctx, 0);
    return [];
  }

  /** INSERT → tham chiếu khối (giữ liên kết). MINSERT → nhiều tham chiếu. XDATA CADIQQ → khôi phục mặt cắt */
  /** OLE nhúng (bảng Excel...): ảnh trình bày WMF → khối ẩn danh (nét, vùng tô, chữ) chèn tại góc dưới trái khung, như AutoCAD hiện */
  /** WIPEOUT (vùng che): khung ảnh 1×1 (10 gốc, 11/12 véc-tơ u/v, 13 cỡ) + đường cắt (71 kiểu, 14/24 đỉnh, gốc ở góc trên trái ảnh) → đa giác */
  // giữ JS: một phép đổi toạ độ cho từng WIPEOUT
  function wipeoutPts(rec) {
    const P = pt(rec, 10), U = pt(rec, 11), V = pt(rec, 12); const sz = pt(rec, 13); const hgt = sz.y || 1, wid = sz.x || 1;
    let vs = []; const xs = gAll(rec, 14), ys = gAll(rec, 24); for (let k = 0; k < xs.length && k < ys.length; k++) vs.push({ x: pf(xs[k]), y: pf(ys[k]) });
    if (vs.length === 2 || !vs.length) { const [a, b] = vs.length ? vs : [{ x: -0.5, y: -0.5 }, { x: wid - 0.5, y: hgt - 0.5 }]; vs = [{ x: a.x, y: a.y }, { x: b.x, y: a.y }, { x: b.x, y: b.y }, { x: a.x, y: b.y }]; }
    if (vs.length > 3 && Math.abs(vs[0].x - vs[vs.length - 1].x) < 1e-12 && Math.abs(vs[0].y - vs[vs.length - 1].y) < 1e-12) vs.pop();
    if (vs.length < 3) return null;
    const pts = vs.map((q) => { const a = q.x + 0.5, b = hgt - q.y - 0.5; return { x: P.x + U.x * a + V.x * b, y: P.y + U.y * a + V.y * b, b: 0 }; });
    return pts.every((q) => isFinite(q.x) && isFinite(q.y)) ? pts : null;
  }
  /** MLINE (đường đôi): mỗi đỉnh có hướng đoạn (12), hướng vát (13) và cho mỗi đường thành phần: độ lệch theo hướng vát + các đoạn ngắt (41).
   *  Kiểu (sau dấu AcDbMlineStyle): cờ 70 (1 tô, 2 nét vát, 16/256 nắp vuông đầu/cuối, 64/1024 nắp tròn), màu tô 62, từng đường: lệch 49, màu 62/420, nét 6.
   *  → khối ẩn danh (đường thành phần, nắp, tô) chèn tại gốc */
  function convertMline(rec, o, ctx) {
    const M = mlineKeep(rec); if (!M) { ctx.unsupported['MLINE (rỗng)'] = (ctx.unsupported['MLINE (rỗng)'] || 0) + 1; return []; }
    const ents = mlineEnts(M);
    if (!ents.length || !ctx.doc) return [];
    const name = anonBlk(ctx, ents);
    return [Object.assign(o, { type: 'insert', name, p: { x: 0, y: 0 }, sx: 1, sy: 1, rot: 0 }, M.flip ? {} : { mln: M })];
  }
  /** Bản ghi MLINE → dữ liệu gốc: { sc tỉ lệ, just căn, oc cờ, v: [{ p, d, m, e: [tham số từng đường] }], st: kiểu { n, ds, f, c, tc, a1, a2, els: [{ o, c, tc, lt }] } } */
  function mlineKeep(rec) {
    const g = rec.g; const mk = g.findIndex((x) => x[0] === 100 && x[1] === 'AcDbMlineStyle');
    const body = mk >= 0 ? g.slice(0, mk) : g, sty = mk >= 0 ? g.slice(mk + 1) : [], B = { g: body };
    const M = { sc: gn(B, 40, 1), just: pi(gv(B, 70, '0')) || 0, oc: pi(gv(B, 71, '1')) || 0, v: [] }; let cur = null, el = null, bx = null;
    if (gn(B, 230, 1) < 0) M.flip = true;
    for (const [c, v0] of body) {
      const v = pf(v0);
      if (c === 11) { cur = { p: { x: v, y: 0 }, d: { x: 1, y: 0 }, m: { x: 0, y: 1 }, e: [] }; M.v.push(cur); el = null; bx = 'p'; }
      else if (!cur) continue;
      else if (c === 21 && bx === 'p') cur.p.y = v;
      else if (c === 12) { cur.d.x = v; bx = 'd'; } else if (c === 22 && bx === 'd') cur.d.y = v;
      else if (c === 13) { cur.m.x = v; bx = 'm'; } else if (c === 23 && bx === 'm') cur.m.y = v;
      else if (c === 74) { el = []; cur.e.push(el); } else if (c === 41 && el) el.push(v);
    }
    const S = { n: 'Standard', f: 0, c: 256, els: [] }; let se = null, seenN = false;
    for (const [c, v0] of sty) {
      const v = String(v0).trim();
      if (c === 1001) break;
      if (c === 2 && !seenN) S.n = v || S.n; else if (c === 3 && !seenN && v) S.ds = v;
      else if (c === 51 && !seenN) { if (Math.abs(pf(v) - 90) > 1e-9) S.a1 = Math.round(pf(v) * 1e9) / 1e9; } else if (c === 52 && !seenN) { if (Math.abs(pf(v) - 90) > 1e-9) S.a2 = Math.round(pf(v) * 1e9) / 1e9; }
      else if (c === 70 && !seenN) S.f = pi(v) || 0;
      else if (c === 62 && !seenN) S.c = pi(v); else if (c === 420 && !seenN) S.tc = pi(v) & 0xffffff;
      else if (c === 71) seenN = true;
      else if (c === 49) { se = { o: pf(v), c: 256, lt: 'BYLAYER' }; S.els.push(se); }
      else if (se && c === 62) se.c = pi(v);
      else if (se && c === 420) se.tc = pi(v) & 0xffffff;
      else if (se && c === 6) se.lt = v || 'BYLAYER';
    }
    M.st = S; return M.v.length < 2 || !M.v.some((q) => q.e.length) ? null : M;
  }
  /** Dữ liệu MLINE → hình: đường thành phần, nắp, nét vát, tô */
  function mlineEnts(M) {
    const sf = M.st.f, fill = M.st.c, L = [0, M.oc, sf, fill == null ? 0 : 1, M.v.length]; for (const q of M.v) { L.push(q.p.x, q.p.y, q.d.x, q.d.y, q.m.x, q.m.y, q.e.length); for (const e of q.e) { L.push(e.length); for (const x of e) L.push(x); } }
    const sty = (k) => { const s = M.st.els[k]; if (!s) return { layer: '0', color: 'BYBLOCK', lt: 'BYBLOCK', lw: -2 }; const t = String(s.lt).toUpperCase(); return { layer: '0', color: s.tc != null ? '#' + s.tc.toString(16).padStart(6, '0') : s.c === 256 || s.c === 0 ? 'BYBLOCK' : Math.abs(s.c) || 'BYBLOCK', lt: t === 'BYLAYER' || t === 'BYBLOCK' || !t ? 'BYBLOCK' : t, lw: -2 }; };
    const R = CAD.Curves.kern(L, 'dxg_run'), out = []; let i = 0; const pt = () => ({ x: R[i++], y: R[i++] }), pts = () => { const P = []; for (let n = R[i++]; n--;) P.push(Object.assign(pt(), { b: 0 })); return P; };
    while (i < R.length) {
      const t = R[i++]; if (t === 1) { out.push({ type: 'hatch', loops: [pts()], pat: 'SOLID', scale: 1, ang: 0, layer: '0', color: fill === 256 || fill === 0 ? 'BYBLOCK' : Math.abs(fill), lt: 'BYBLOCK', lw: -2 }); continue; } const b = sty(R[i++]);
      if (t === 2) { const closed = !!R[i++]; out.push(Object.assign(b, { type: 'pline', closed, pts: pts() })); } else if (t === 3) { const p1 = pt(), p2 = pt(); out.push(Object.assign(b, { type: 'line', p1, p2 })); } else { const c = pt(), r = R[i++], a1 = R[i++], a2 = R[i++]; out.push(Object.assign(b, { type: 'arc', c, r, a1, a2 })); }
    }
    return out;
  }
  function convertOle(rec, o, ctx) {
    const miss = (k) => { ctx.unsupported[k] = (ctx.unsupported[k] || 0) + 1; return []; };
    const hx = []; for (const [c, v] of rec.g) if (c === 310) hx.push(String(v).trim());
    const s = hx.join(''); if (!s || !CAD.OLE || !ctx.doc) return miss('OLE2FRAME');
    const u8 = CAD.ACIS.hexBytes(s);
    const r = CAD.OLE.toEnts(u8, { layer: '0' }); if (!r || !r.ents.length) return miss('OLE2FRAME (không có ảnh)');
    const name = anonBlk(ctx, r.ents);
    const O = { hex: s, f: pi(gv(rec, 70, '2')) || 0, m: pi(gv(rec, 71, '0')) || 0, n: r.ents.length }; const xi = rec.g.findIndex((x) => x[0] === 1001 && String(x[1]).trim() === 'ACAD');
    if (xi >= 0) { O.x = []; for (let i = xi + 1; i < rec.g.length && rec.g[i][0] !== 1001; i++) O.x.push([rec.g[i][0], rec.g[i][1]]); }
    { const z = new DataView(u8.buffer).getFloat64(18, true), zz = range([z]); if (zz) o.zr = zz; } // cao độ nằm trong dữ liệu (góc thứ nhất)
    return [Object.assign(o, { type: 'insert', name, p: r.p, sx: 1, sy: 1, rot: 0, ole: O })];
  }
  /* ----- Giữ đối tượng gốc của AutoCAD (MTEXT, LEADER, MLINE, OLE2FRAME) để lưu lại đúng loại -----
   * CADIQQ vẽ chúng bằng chữ, đa tuyến, khối ẩn danh; dữ liệu gốc đi kèm đối tượng (e.mt, e.ldr, e.mln, e.ole).
   * Khi ghi: đối tượng vẫn còn diễn tả được bằng loại gốc thì ghi loại gốc (theo vị trí, cỡ, góc hiện tại), không thì ghi như đối tượng CADIQQ. */
  const isCols = (rec) => (rec.e ? !!rec.cols : rec.type === 'MTEXT' && rec.g.some((x) => x[0] === 1000 && String(x[1]).trim() === 'ACAD_MTEXT_COLUMN_INFO_BEGIN'));
  /** Cột chữ ở tệp trước 2018: thông tin nằm trong XDATA của cột đầu, các cột sau là MTEXT riêng (hs: handle) */
  function oldCols(rec) {
    if (!isCols(rec)) return null; const c = { t: 0, n: 0, H: 0, w: 0, g: 0, a: 0, f: 0, h: [] }, hs = [], K = { 75: 't', 79: 'a', 76: 'n', 78: 'f', 48: 'w', 49: 'g', 46: 'H' }; let on = '', k = null, nh = 0;
    for (const [cd, v] of rec.g) {
      if (cd === 1000) { const q = /^ACAD_MTEXT_(COLUMN_INFO|COLUMNS|DEFINED_HEIGHT)_(BEGIN|END)$/.exec(String(v).trim()); if (q) { on = q[2] === 'BEGIN' ? q[1] : ''; k = null; nh = 0; } continue; }
      if (!on || cd < 1000) continue; if (on === 'COLUMNS') { if (cd === 1005) hs.push(String(v).trim().toUpperCase().replace(/^0+(?=.)/, '')); continue; }
      if (nh > 0 && cd === 1040) { c.h.push(pf(v)); nh--; continue; } if (k === null) { k = pi(v); continue; } if (k === 50) nh = pi(v) || 0; else if (K[k]) c[K[k]] = pf(v) || 0; k = null;
    }
    return (c.t === 1 || c.t === 2) && c.w > 0 ? { c, hs } : null;
  }
  /** Gộp các cột chữ của tệp trước 2018 thành một MTEXT nhiều cột; thiếu cột nào thì để nguyên từng MTEXT */
  function joinCols(doc, ctx) {
    if (!ctx.mcols) return;
    for (const list of [doc.model, ...doc.layouts.map((l) => l.ents), ...Object.values(doc.blocks).map((b) => b && b.ents)]) {
      if (!list) continue; const del = new Set(); let ix = null;
      for (const e of list) {
        const q = e.mt && e.mt._cols; if (!q) continue; delete e.mt._cols; if (!ix) ix = new Set(list); const L = q.hs.map((h) => ctx.annE.get(h)), c = q.c; if (L.some((o) => !o || !o.mt || o === e || !ix.has(o) || del.has(o))) continue;
        const ha = e.ha || 0, sh = ha === 1 ? c.w / 2 : ha === 2 ? c.w : 0, bw = E.backward(e) ? -1 : 1, r = e.rot || 0, n = Math.max(1, c.n, L.length + 1), W = n * c.w + (n - 1) * c.g, dx = (ha === 1 ? -W / 2 : ha === 2 ? -W : 0) + (c.f && !(L[0] && bw * ((L[0].p.x - e.p.x) * Math.cos(r) + (L[0].p.y - e.p.y) * Math.sin(r)) > 0) ? n - 1 : 0) * (c.w + c.g) + sh; // chạy ngược: ODA vẫn để cột đầu ở bên trái
        if (!(c.H > 0) && !c.h.length && L.length) for (const o of [e, ...L.slice(0, -1)]) { // tệp không ghi chiều cao cột: lấy đủ để chứa phần chữ của từng cột, trừ cột cuối
          const q1 = Object.assign({}, o, { va: 3, ha: 0, mt: Object.assign({}, o.mt, { w: c.w, bg: null, s: o.mt.s.replace(/\\[PN]$/, '') }) }); q1.text = mtextPlain(q1.mt.s); const R = CAD.MText && CAD.MText.of(q1, doc), h = R ? -R.bottom - 0.25 * o.h : o.h * (1 + (q1.text.split('\n').length - 1) * 5 / 3); c.H = Math.max(c.H, h + 0.1 * o.h);
        }
        c.n = n; e.mt.s = [e, ...L].map((o) => o.mt.s).join(''); e.text = mtextPlain(e.mt.s); e.mt.w = W; e.mt.col = c; delete e.mt.rh; if (dx) e.p = Object.assign({}, e.p, { x: e.p.x - bw * dx * Math.cos(r), y: e.p.y - bw * dx * Math.sin(r) }); for (const o of L) del.add(o);
      }
      if (!del.size) continue; let k = 0; for (const e of list) if (!del.has(e)) list[k++] = e; list.length = k; if (list === doc.model) for (const o of del) doc.index.delete(o.id);
    }
  }
  function mtextKeep(rec, s, h, emb) {
    const m = { s, w: gn(rec, 41, 0), h }, set = (k, c, d) => { const x = gn(rec, c, d); if (Math.abs(x - d) > 1e-12) m[k] = x; };
    set('rh', 46, 0); set('dir', 72, 1); set('ls', 73, 1); set('lsf', 44, 1);
    const bg = pi(gv(rec, 90, '0')) || 0; if (bg) { m.bg = { f: bg, s: gn(rec, 45, 1.5), c: pi(gv(rec, 63, '256')) }; const tc = gv(rec, 421), tr = gv(rec, 441); if (tc !== undefined) m.bg.tc = pi(tc) & 0xffffff; if (tr !== undefined && pi(tr)) m.bg.tr = pi(tr); }
    if (emb && pi(gv(emb, 71, '0'))) m.col = { t: pi(gv(emb, 71)), n: pi(gv(emb, 72, '0')) || 0, H: gn(emb, 41, 0), w: gn(emb, 44, 0), g: gn(emb, 45, 0), a: pi(gv(emb, 73, '0')) || 0, f: pi(gv(emb, 74, '0')) || 0, h: gAll(emb, 46).map(pf) };
    if (!m.col) { const c = oldCols(rec); if (c) { if (!(c.c.H > 0) && !c.c.h.length && m.rh > 0) c.c.H = m.rh; m._cols = c; } }
    return m;
  }
  function leaderKeep(rec, ctx) {
    const v2 = (c, x) => { const q = { x: gn(rec, c, x), y: gn(rec, c + 10, 0) }; return q; };
    const L = { path: pi(gv(rec, 72, '0')) || 0, ann: pi(gv(rec, 73, '3')) || 0, arr: pi(gv(rec, 71, '1')) || 0, hk: pi(gv(rec, 74, '1')) || 0, xd: v2(211, 1), io: v2(212, 0), ep: v2(213, 0) };
    if (gn(rec, 230, 1) < 0) L.nz = -1; const th = gn(rec, 40, 0), tw = gn(rec, 41, 0); if (th) L.th = th; if (tw) L.tw = tw;
    const sn = String(gv(rec, 3, '') || '').trim(); if (sn) L.dst = (ctx.dimNames && ctx.dimNames.get(sn.toUpperCase())) || sn;
    dimOverrides(rec, L); const ah = String(gv(rec, 340, '') || '').trim().toUpperCase(); if (ah && ah !== '0' && ctx.annE) { L._ah = ah; ctx.ldrs = true; }
    return L;
  }
  /** Nối đường dẫn với chú thích của nó: a = mã đối tượng (không gian vẽ) hoặc ai = thứ tự trong khối; ad = khoảng cách từ điểm cuối tới điểm đặt chú thích */
  function linkLeaders(doc, ctx) {
    if (!ctx.ldrs) return;
    const go = (list, blk) => { let ix = null; for (const e of list) { const L = e.ldr; if (!L || !L._ah) continue; const t = ctx.annE.get(L._ah); delete L._ah; if (!t || !t.p) continue; if (!ix) ix = new Map(list.map((x, i) => [x, i])); if (!ix.has(t)) continue; if (blk) L.ai = ix.get(t); else L.a = t.id; L.ad = G.dist(e.pts[e.pts.length - 1], t.p); } };
    for (const list of [doc.model, ...doc.layouts.map((l) => l.ents)]) go(list, false); for (const b of Object.values(doc.blocks)) if (b && b.ents) go(b.ents, true);
  }
  const NEAR = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
  const Native = {
    mlineEnts,
    /** Chữ đọc từ MTEXT → { s: chuỗi định dạng, k: tỉ lệ cỡ chữ, … } để ghi lại MTEXT; null: không phải / không diễn tả được */
    mtext(e, doc) {
      const m = e.mt; if (!m || e.type !== 'text' || typeof m.s !== 'string' || !(m.h > 0) || !(e.h > 0)) return null;
      const S = (CAD.SHX ? CAD.SHX.styleOf(e, doc || {}) : ((doc && doc.syms && doc.syms.ts) || []).find((x) => String(x.n).toUpperCase() === String(e.style || 'STANDARD').toUpperCase())) || {};
      if (e.ob != null && Math.abs(e.ob - (S.ob || 0)) > 1e-6) return null; // góc nghiêng riêng: chỉ TEXT có
      let s = m.s; const want = e.text == null ? '' : String(e.text).replace(/\r\n?/g, '\n');
      if (mtextPlain(s) !== want) { // đã sửa nội dung: giữ định dạng chung ở đầu chuỗi (phông, cỡ, căn)
        const pre = (/^(?:\{|\\[ACcFfHhQqTtWwp][^;\\{}]*;)+/.exec(s) || [''])[0], body = want.split('\n').map((x) => x.replace(/[\x00-\x1F]/g, ' ').replace(/[\\{}]/g, '\\$&')).join('\\P'); s = pre + body + '}'.repeat((pre.match(/\{/g) || []).length); if (mtextPlain(s) !== want) s = body;
      }
      const k = e.h / m.h; if (!NEAR(k, 1)) s = s.replace(/\\H([\d.]+);/g, (_, x) => `\\H${+(x * k).toPrecision(12)};`);
      const lead = /^(\{?)\\W([\d.]+)x?;/i.exec(s), wf0 = lead && +lead[2] > 0 ? +lead[2] : S.wf > 0 ? S.wf : 1, wf = e.wf > 0 ? e.wf : 1;
      if (Math.abs(wf - wf0) > 1e-9 ) s = lead ? s.replace(lead[0], `${lead[1]}\\W${wf};`) : `\\W${wf};${s}`;
      return Object.assign({}, m, { s });
    },
    /** Đa tuyến đọc từ LEADER còn là đường dẫn được không */
    leader(e) { const L = e.ldr; return L && e.type === 'pline' && !e.closed && !e.crv && e.pts.length >= 2 && !e.pts.some((p) => p.b || p.sw > 0 || p.ew > 0) ? L : null; },
    /** Chú thích của đường dẫn trong cùng danh sách, còn đúng vị trí tương đối (chép riêng đường dẫn thì bỏ liên kết) */
    leaderAnn(e, list, byId) { const L = e.ldr; if (!L || L.ad == null) return null; const t = L.a != null ? byId && byId.get(L.a) : L.ai != null ? list[L.ai] : null; return t && t.p && /^(text|insert|fcf)$/.test(t.type) && Math.abs(G.dist(e.pts[e.pts.length - 1], t.p) - L.ad) <= 1e-6 * Math.max(1, L.ad) ? t : null; },
    /** Tham chiếu khối dựng từ MLINE → dữ liệu MLINE ở vị trí hiện tại; null: đã lật / co hai chiều khác nhau / sửa khối */
    // giữ JS: kiểm tham chiếu khối còn nguyên, vài phép đổi toạ độ cho từng đối tượng
    mline(e, doc) {
      const M = e.mln; if (!M || e.type !== 'insert' || !(e.sx > 0) || !NEAR(e.sx, e.sy) || e.clip || (e.atts && Object.keys(e.atts).length)) return null;
      const B = doc.blocks[String(e.name).toUpperCase()]; if (!B || !B.ents || (B.base && (B.base.x || B.base.y))) return null;
      const q = mlineEnts(M); if (q.length !== B.ents.length) return null;
      const pk = (x) => x.p1 || x.c || (x.pts && x.pts[0]) || (x.loops && x.loops[0][0]); for (let i = 0; i < q.length; i++) { const a = q[i], b = B.ents[i]; if (a.type !== b.type || a.color !== b.color) return null; const u = pk(a), v = pk(b); if (!u || !v || !NEAR(u.x, v.x) || !NEAR(u.y, v.y) || (a.pts && a.pts.length !== b.pts.length)) return null; }
      const s = e.sx, r = e.rot || 0, c = Math.cos(r), n = Math.sin(r), rt = (q0) => (r ? { x: q0.x * c - q0.y * n, y: q0.x * n + q0.y * c } : { x: q0.x, y: q0.y }), at = (q0) => { const z = rt(q0); return { x: z.x * s + e.p.x, y: z.y * s + e.p.y }; };
      return { sc: M.sc * s, just: M.just, oc: M.oc, st: M.st, v: M.v.map((V) => ({ p: at(V.p), d: rt(V.d), m: rt(V.m), e: V.e.map((L) => L.map((x) => x * s)) })) };
    },
    /** Tham chiếu khối dựng từ OLE → { hex, a, b: góc trên trái / dưới phải, … }; null: đã xoay / lật / sửa khối */
    // giữ JS: kiểm tham chiếu khối còn nguyên, vài phép đổi toạ độ cho từng đối tượng
    ole(e, doc) {
      const O = e.ole; if (!O || e.type !== 'insert' || !(e.sx > 0) || !(e.sy > 0) || Math.abs(Math.sin((e.rot || 0) / 2)) > 1e-12 || e.clip) return null;
      const B = doc.blocks[String(e.name).toUpperCase()]; if (!B || !B.ents || B.ents.length !== O.n || (B.base && (B.base.x || B.base.y))) return null;
      const u = new Uint8Array(98); for (let i = 0; i < 98; i++) u[i] = parseInt(O.hex.substr(i * 2, 2), 16); const dv = new DataView(u.buffer);
      const C = [0, 1, 2, 3].map((k) => ({ x: dv.getFloat64(2 + k * 24, true), y: dv.getFloat64(10 + k * 24, true) })), x0 = Math.min(...C.map((q) => q.x)), y0 = Math.min(...C.map((q) => q.y));
      const D = C.map((q) => ({ x: e.p.x + (q.x - x0) * e.sx, y: e.p.y + (q.y - y0) * e.sy })), same = D.every((q, i) => q.x === C[i].x && q.y === C[i].y); let hex = O.hex;
      if (!same) { D.forEach((q, k) => { dv.setFloat64(2 + k * 24, q.x, true); dv.setFloat64(10 + k * 24, q.y, true); }); hex = [...u].map((x) => HEXU[x]).join('') + hex.slice(196); }
      return { hex, a: D[0], b: D[2], z: dv.getFloat64(18, true) || 0, f: O.f, m: O.m, x: NEAR(e.sx, 1) && NEAR(e.sy, 1) ? O.x : null };
    },
    /** Khối ẩn danh chỉ dùng cho các tham chiếu ghi được thành MLINE / OLE: không ghi khối đó → { skip: tên khối, out: tham chiếu → { mln | ole } } */
    inserts(doc) {
      const out = new Map(), nat = new Set(), other = new Set();
      const go = (L) => { for (const e of L || []) { if (e.type !== 'insert') continue; const U = String(e.name).toUpperCase(); const m = e.mln ? Native.mline(e, doc) : null, o = !m && e.ole ? Native.ole(e, doc) : null; if (m || o) { out.set(e, m ? { mln: m } : { ole: o }); nat.add(U); } else other.add(U); } };
      go(doc.model); for (const l of doc.layouts || []) go(l.ents); for (const b of Object.values(doc.blocks || {})) if (b) { go(b.ents); go(b.cg); }
      const skip = new Set(); for (const n of nat) if (n[0] === '*' && !other.has(n)) skip.add(n); return { out, skip };
    },
  };
  /* ----- Khối động gốc của AutoCAD (ACAD_ENHANCEDBLOCK): đồ thị đánh giá → tham số CADIQQ (blk.dyn), giá trị theo tham chiếu → e.dyn -----
   * Chỉ ánh xạ khi mọi nút đều hiểu được (mỗi loại tham số một cái): Linear + Stretch/Move/Array, Rotation + Rotate, Flip + Flip, Visibility,
   * XY + Stretch/Array, Polar + PolarStretch, Lookup (cột khoảng cách / trạng thái hiển thị). Mỗi tham chiếu còn được kiểm: hình tính lại phải
   * trùng hình thể hiện *U của AutoCAD, không thì giữ *U. */
  /** Tham chiếu tới khối động do CADIQQ định nghĩa: giá trị trong dữ liệu của AutoCAD (có thể đã sửa ở AutoCAD) so với XDATA của CADIQQ.
   * Trả về null (giữ XDATA), { name, v } (giá trị mới) hoặc {} (không hiểu được: giữ hình *U của AutoCAD) */
  function ownDynBuild(r, doc, nms) {
    const H = (v) => String(v == null ? '' : v).trim().toUpperCase(), B = CAD.Blocks; const O = new Map(); for (const o of r.dynObjs || []) { const h = gv(o, 5); if (h != null) O.set(H(h), o); }
    const items = (h) => { const d = O.get(H(h)); if (!d || d.type !== 'DICTIONARY') return null; const m = new Map(); let k = null; for (const [c, v] of d.g) { if (c === 3) k = String(v); else if ((c === 350 || c === 360) && k != null) { m.set(k, H(v)); k = null; } } return m; };
    const data = (rec) => { const i = rec.g.findIndex((q) => q[0] === 102 && q[1] === '{ACAD_XDICTIONARY'); let m = i < 0 || !rec.g[i + 1] ? null : items(rec.g[i + 1][1]); for (const k of ['AcDbBlockRepresentation', 'AppDataCache', 'ACAD_ENHANCEDBLOCKDATA']) m = m && m.get(k) ? items(m.get(k)) : null; return m; };
    const NOBOX = /^(attdef|text|dim|leader|mleader|fcf|table|tblock)$/, box = (L) => { let b = G.bboxEmpty(), n = 0; for (const e of L) if (!NOBOX.test(e.type)) { b = G.bboxUnion(b, E.bbox(e, doc)); n++; } return n ? b : null; };
    const UN = userNodes(O, r), memo = new Map();
    const fits = (blk, v, u) => { // hình tính từ giá trị v trùng khối thể hiện u?
      const k = u + '|' + JSON.stringify(v); if (memo.has(k)) return memo.get(k); let ok = true;
      try { const a = box(B.resolvedEnts({ type: 'insert', name: blk.name, p: { x: 0, y: 0 }, sx: 1, sy: 1, rot: 0, dyn: v }, doc)), b = box(doc.blocks[u].ents); if (a && b && G.bboxValid(b)) { const t = 1e-3 * Math.max(1, b.maxx - b.minx, b.maxy - b.miny); ok = G.bboxValid(a) && ['minx', 'miny', 'maxx', 'maxy'].every((q) => Math.abs(a[q] - b[q]) <= t); } } catch (err) { ok = false; }
      memo.set(k, ok); return ok;
    };
    /** Giá trị đầy đủ của v, để so sánh */
    const full = (blk, v) => { const D = blk.dyn, e = { type: 'insert', name: blk.name, dyn: v }, A = CAD.DXF.dynModel(blk), o = {}, g = A ? A.gv(e) : {}; for (const p of A ? A.params : []) if ((p.t !== 'pol' || !A.gm) && p.t !== 'al' && p.t !== 'bp') { const w = g[p.id] != null ? g[p.id] : B.agDefault(p); o['a' + p.id] = p.t === 'pol' ? { x: w.d * Math.cos(w.a), y: w.d * Math.sin(w.a) } : w; }
      if (D.polar) { const q = B.polarVal(D, e); o.pol = { x: q.d * Math.cos(q.a), y: q.d * Math.sin(q.a) }; } if (D.vis) { const s = B.visState(blk, e); o.vis = s ? s.name : ''; } for (const p of D.user || []) o['u' + p.name] = B.userVal(p, e); if (D.cp) for (const q of D.cp.vars) if (q.id != null) o['c' + q.n] = v.cv && v.cv[q.n] != null ? v.cv[q.n] : q.v; return o; };
    const near = (a, b) => (a && b && typeof a === 'object' && typeof b === 'object' ? near(a.x, b.x) && near(a.y, b.y) : typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a)) : (a || false) === (b || false));
    const same = (a, b) => Object.keys(a).every((k) => near(a[k], b[k]));
    const decode = (blk, nm, m, u) => {
      const D = blk.dyn, v = {}, A = CAD.DXF.dynModel(blk), st = {};
      for (const [id, xh] of m || []) {
        const k = nm[id], x = O.get(xh); if (!k || !x) continue; const i = x.g.findIndex((q) => q[0] === 100 && q[1] === 'AcDbXrecord'), g = x.g.slice(i + 1), one = (c) => { const q = g.find((z) => z[0] === c); return q ? q[1] : null; };
        if (k === 'vis') { const s = one(1); if (s != null && D.vis.states.some((q) => q.name === String(s))) v.vis = String(s); continue; }
        if (k[0] === 'u') { const p = (D.user || []).find((q) => q.name === k.slice(1)); const s = p && (p.t === 'text' ? one(1) : one(40) ?? one(90)); if (s != null) { const w = p.t === 'text' ? String(s) : pf(s); if (w !== p.v) (v.user || (v.user = {}))[p.name] = w; } continue; }
        const xs = g.filter((q) => q[0] === 10), ys = g.filter((q) => q[0] === 20), pts = xs.map((q, j) => ({ x: pf(q[1]), y: pf(ys[j] ? ys[j][1] : 0) })), f = g.filter((q) => q[0] === 70); if (pts.length) st[+k.slice(1)] = { p1: pts[0], p2: pts[1], flip: f.length > 2 && pi(f[f.length - 1][1]) === 1 };
      }
      if (A && A.params.length) {
        const pol = A.gm && A.params.find((p) => p.t === 'pol'), T = { name: blk.name, ents: blk.ents, base: blk.base, dyn: { ag: { params: A.params.filter((p) => p !== pol), acts: A.gm ? A.acts.filter((a) => a.t !== 'pstretch') : A.acts } } };
        const gvv = B.agDiff(T, st, doc); if (!A.gm) { if (Object.keys(gvv).length) v.gv = gvv; } else for (const [id, k] of A.gm) if (gvv[id] != null) v[k] = gvv[id];
        if (pol && st[pol.id] && st[pol.id].p2) { const q = st[pol.id]; for (const a of A.acts) if (a.t === 'flip' && (a.prm || []).includes(pol.id) && st[a.pid] && st[a.pid].flip) { const f = A.params.find((p) => p.id === a.pid), m = M.mirror(f.p1, f.p2); q.p1 = M.apply(m, q.p1); q.p2 = M.apply(m, q.p2); } v.polar = { d: G.dist(q.p1, q.p2), a: G.normAng(G.ang(q.p1, q.p2)) }; }
      }
      const cpv = D.cp && (doc.blocks[u].cpv || B.rowCpv(blk, v, userAt(O, UN.get(String(blk.name).toUpperCase()), m))); if (cpv) { const cv = {}; for (const q of D.cp.vars) if (q.id != null && cpv[q.n] != null && !(q.x && !isFinite(+q.x)) && !near(cpv[q.n], q.v)) cv[q.n] = q.t === 'text' ? String(cpv[q.n]) : cpv[q.n]; if (Object.keys(cv).length) v.cv = cv; }
      return v;
    };
    return (rec, uName, dynX) => {
      const u = H(uName), key = u[0] === '*' ? (dynX ? H(dynX.name) : H(r.blockRecords[H((r.blockReps || {})[u])])) : u; const blk = doc.blocks[key], nm = nms.get(key); if (!blk || !nms.has(key) || !blk.dyn || !doc.blocks[u]) return null; const v0 = dynX && dynX.v ? dynX.v : null;
      try {
        if (u === key) return nm && v0 && Object.keys(v0).length && !same(full(blk, v0), full(blk, {})) ? { name: blk.name, v: {} } : null; // trỏ thẳng vào định nghĩa: mọi giá trị mặc định (RESETBLOCK)
        const m = nm && data(rec); if (!m) return v0 && !fits(blk, v0, u) ? {} : null;
        const v = decode(blk, nm, m, u); if (v0 && same(full(blk, v0), full(blk, v))) return null;
        if (fits(blk, v, u)) return { name: blk.name, v };
        if (v0 && v0.cv && !doc.blocks[u].cpv) { const v2 = Object.assign({}, v, { cv: v0.cv }); if (fits(blk, v2, u)) return { name: blk.name, v: v2 }; } // AutoCAD chưa giải lại ràng buộc khi lưu: hình còn theo kích thước cũ
        return v0 && fits(blk, v0, u) ? null : {};
      } catch (err) { console.warn('giá trị khối động:', err); return null; }
    };
  }
  function acadDynBuild(r, doc, hOf) {
    if (!r.dynObjs || !r.dynObjs.length) return null;
    const H = (v) => String(v == null ? '' : v).trim().toUpperCase();
    const O = new Map(); for (const o of r.dynObjs) { const h = gv(o, 5); if (h != null) O.set(H(h), o); }
    const sec = (o, name) => { const g = o.g; const i = g.findIndex((x) => x[0] === 100 && x[1] === name); if (i < 0) return []; const out = []; for (let k = i + 1; k < g.length && g[k][0] !== 100; k++) out.push(g[k]); return out; };
    const sv = (gs, c, n = 0) => { let k = 0; for (const x of gs) if (x[0] === c && k++ === n) return x[1]; return undefined; };
    const spt = (gs, c, n = 0) => { const x = sv(gs, c, n), y = sv(gs, c + 10, n); return x === undefined || y === undefined ? null : { x: pf(x), y: pf(y) }; };
    const allPts = (gs, c) => { const xs = gs.filter((q) => q[0] === c), ys = gs.filter((q) => q[0] === c + 10); return xs.map((q, i) => ({ x: pf(q[1]), y: pf(ys[i] ? ys[i][1] : 0) })); };
    const dictItems = (h) => { const d = O.get(H(h)); if (!d || d.type !== 'DICTIONARY') return null; const m = new Map(); let k = null; for (const [c, v] of d.g) { if (c === 3) k = String(v); else if ((c === 350 || c === 360) && k != null) { m.set(k, H(v)); k = null; } } return m; };
    /* Đồ thị CADIQQ chưa hiểu hết (ràng buộc, tham số người dùng, bảng thuộc tính, căn chỉnh…): giữ nguyên các đối tượng của khối
     * để ghi lại (blk.xg). Handle đổi thành ký hiệu: '#i' đối tượng thứ i, 'E<handle>' đối tượng hình của khối (bk = 'h' + handle),
     * 'S' bản ghi khối, 'O' từ điển mở rộng, 'D' bản ghi khối định nghĩa, 'N' mạng ràng buộc gốc, '0' không có. */
    const rawDefs = new Set(); const isH = (c) => c === 5 || (c >= 320 && c <= 369) || (c >= 390 && c <= 399) || c === 1005;
    const xdOf = (g) => { for (let i = 0; i + 1 < g.length; i++) if (g[i][0] === 102 && g[i][1] === '{ACAD_XDICTIONARY' && g[i + 1][0] === 360) return g[i + 1][1]; return null; };
    const rawEnt = (rec) => { const g = []; let gr = false; for (const [c, v] of rec.g) { if (c === 1001) break; if (c === 102) { gr = v[0] === '{'; continue; } if (gr || c === 100 && v === 'AcDbEntity' || isH(c)) continue; g.push(c, v); } return g; };
    const rawTree = (roots, cx) => {
      const ix = new Map(), list = []; const st = roots.map((q) => H(q[1])).reverse();
      while (st.length) { const h = st.pop(); if (ix.has(h)) continue; const o = O.get(h); if (!o) { if (CAD.DXF.dynDbg) CAD.DXF.dynDbg("  thiếu đối tượng", h); return null; } ix.set(h, list.length); list.push(o); if (list.length > 20000) return null; for (const [c, v] of o.g) if ((c === 350 || c === 360) && H(v) !== '0') st.push(H(v)); }
      // Các phụ thuộc vào cùng một đối tượng nối thành danh sách (330 thứ 3 = trước, thứ 4 = sau); mắt xích ở mạng của khối *U không ghi lại → nối tắt
      const r330 = (o) => { const a = []; let rx = false; for (const [c, v] of o.g) { if (c === 102) rx = v === '{ACAD_REACTORS'; else if (c === 330 && !rx) a.push(H(v)); } return a; };
      const chain = (o, h, n) => {
        if (/DEPENDENCY$/.test(o.type)) { for (let k = 0; k < 1000 && h && !/^0+$/.test(h); k++) { if (ix.has(h)) return h; const q = O.get(h); if (!q) break; h = r330(q)[n]; } return '0'; }
        const me = H(gv(o, 5)); const f = list.find((q) => /^ACDBASSOC.*DEPENDENCY$/.test(q.type) && r330(q)[1] === me); return f ? H(gv(f, 5)) : '0'; // tham số ràng buộc → phụ thuộc của nó
      };
      const hid = []; // kích thước ràng buộc ẩn: không có trong blk.ents, giữ nguyên bản ghi
      const refs = new Set(); let bad = null; // handle đối tượng hình được trỏ tới
      const recs = list.map((o) => {
        const g = []; let rx = false, n330 = 0;
        for (const [c, v0] of o.g) {
          let v = v0; if (!rx && c === 330 && O.has(H(v)) && /^ACDBASSOC.*DEPENDENCY$/.test(O.get(H(v)).type) && !ix.has(H(v))) v = chain(o, H(v), n330);
          if (c === 330 && !rx) n330++;
          if (c === 5) continue; if (c === 1001) break;
          if (c === 102) { rx = v === '{ACAD_REACTORS'; if (v[0] === '{' && !rx) bad = 'nhóm ' + v; g.push(c, v); continue; }
          if (!isH(c)) { g.push(c, v); continue; }
          const h = H(v); let t;
          if (!h || /^0+$/.test(h)) t = '0'; else if (ix.has(h)) t = '#' + ix.get(h); else if (h === cx.self) t = 'S'; else if (h === cx.own) t = 'O'; else if (h === cx.def) t = 'D'; else if (cx.hm && cx.hm.has(h)) { t = 'E' + h; refs.add(h); if (cx.hid && cx.hid.has(h) && !hid.some((q) => q[0] === h)) { const q = cx.hid.get(h); if (q.type !== 'DIMENSION' && q.type !== 'LINE') bad = 'đối tượng ẩn ' + q.type; hid.push(q.type === 'LINE' ? [h, rawEnt(q), 'LINE'] : [h, rawEnt(q)]); refs.delete(h); } }
          else if (O.has(h) && O.get(h).type === 'ACDBASSOCNETWORK') t = 'N'; else if (rx || c === 330) { if (rx) continue; t = '0'; bad = bad || o.type + ' ' + c + '→' + (O.has(h) ? O.get(h).type : h); } else { bad = bad || o.type + ' ' + c; t = '0'; }
          g.push(c, t);
        }
        // DWG: từ điển và XRECORD chỉ có phần nội dung → bù phần đầu như bản DXF
        if ((o.type === 'DICTIONARY' || o.type === 'XRECORD') && g[0] === 330) { g.unshift(102, '{ACAD_REACTORS', 330, g[1], 102, '}'); if (o.type === 'DICTIONARY') g.splice(8, 0, 100, 'AcDbDictionary', 280, 1, 281, 1); else if (g[8] === 100 && g[10] !== 280) g.splice(10, 0, 280, 1); }
        return [o.type, g];
      });
      for (const o of list) if (o.type !== 'DICTIONARY' && (!o.g.some((q) => q[0] === 100) || o.g.some((q) => q[0] === 999))) bad = bad || 'chưa giải mã được ' + o.type; // (DWG: loại chưa có mẫu)
      if (bad) { if (CAD.DXF.dynDbg) CAD.DXF.dynDbg('  không giữ được đồ thị:', bad); return null; }
      return { roots: roots.map((q) => [q[0], '#' + ix.get(H(q[1]))]), recs, refs, hid };
    };
    const rawDef = (key, blk, dct, hm) => {
      const own = H(gv(dct, 5)), brh = H(gv(dct, 330)); const m = dictItems(own); const roots = ['ACAD_ENHANCEDBLOCK', 'ACAD_ASSOCNETWORK'].filter((k) => m && m.get(k)).map((k) => [k, m.get(k)]);
      if (!roots.length || roots[0][0] !== 'ACAD_ENHANCEDBLOCK') return; const t = rawTree(roots, { self: brh, own, hm, hid: blk._hid }); if (!t) return;
      for (const h of t.refs) { if (t.hid.some((q) => q[0] === h)) continue; const L = hm.get(h); if (!L || L.length !== 1) { if (CAD.DXF.dynDbg) CAD.DXF.dynDbg('  không giữ được đồ thị: đối tượng', h, L ? L.length : 'không có'); return; } L[0].bk = 'h' + h; }
      blk.xg = { roots: t.roots, recs: t.recs, sig: '' }; if (t.hid.length) blk.xg.hid = t.hid;
      const vid = {}; for (const h of t.refs) { const q = blk._vid && blk._vid.get(h); if (q) vid['h' + h] = q; } if (Object.keys(vid).length) blk.xg.vid = vid; /* mã định danh đỉnh đa tuyến (ràng buộc trỏ tới) */ rawDefs.add(key);
    };
    const cnMap = new Map(); // khối có cả ràng buộc kích thước lẫn hành động: khoá khối → loại của từng nút
    const byBlock = new Map(); // khoá khối → { dyn, ids: Map(id nút → loại), ok }
    for (const gr of r.dynObjs) {
      if (gr.type !== 'ACAD_EVALUATION_GRAPH') continue;
      const dct = O.get(H(gv(gr, 330))); const brh = dct ? H(gv(dct, 330)) : ''; const key = r.blockRecords[brh]; const blk = key && doc.blocks[key]; const hm = key && hOf.get(key);
      if (!blk || !hm || blk._own) continue;
      const nodes = []; let ok = true;
      for (const [c, v] of gr.g) if (c === 360) { const o = O.get(H(v)); if (o && !/GRIP$|^BLOCKGRIPLOCATIONCOMPONENT$/.test(o.type)) nodes.push(o); }
      const T = (t) => nodes.filter((o) => o.type === 'BLOCK' + t);
      // Tham số người dùng (không có ràng buộc): tách khỏi đồ thị → dyn.user; mạng có thứ khác ngoài biến của chúng thì giữ nguyên đồ thị
      const user = [], userMap = {}; const UN = T('USERPARAMETER'), PX = nodes.filter((o) => o.type === 'ACDB_DYNAMICBLOCKPROXYNODE'); // nút đại diện AutoCAD tự thêm khi khối có mạng ràng buộc
      if (UN.length || PX.length) {
        const TY = ['dist', 'area', 'vol', 'real', 'ang', 'text']; const vars = new Set(); let good = true;
        for (const o of UN) {
          const a = sec(o, 'AcDbBlockUserParameter'); const vh = H(sv(a, 330)), V = O.get(vh); const t = TY[pi(sv(a, 170))]; if (!V || V.type !== 'ACDBASSOCVARIABLE' || !t) { good = false; break; }
          const q = sec(V, 'AcDbAssocVariable'); const s = q.filter((x) => x[0] === 1).map((x) => String(x[1])); const name = (s[0] || '').trim(), ex = (s[1] || '').trim(); const ev = q.findIndex((x) => x[0] === 1 && String(x[1]).startsWith('AcDbCalc')); const num = (q.slice(ev + 1).find((x) => x[0] === 40 || x[0] === 90 || x[0] === 70) || [])[1]; // số nguyên: AutoCAD lưu mã 90
          const v = t === 'text' ? (s.length > 4 ? s[4] : null) : num == null ? null : pf(num);
          if (!CAD.Blocks.userNameOk(name) || user.some((p) => p.name.toUpperCase() === name.toUpperCase()) || v == null || (typeof v === 'number' && !isFinite(v)) || (ex && !isFinite(+ex) && t !== 'text') || (ex && t === 'text')) { good = false; break; } // biểu thức: giữ nguyên đồ thị
          vars.add(vh); user.push({ name, t, v }); userMap[pi(gv(o, 90))] = 'user:' + (user.length - 1);
        }
        const nd = dictItems(gv(dct, 5)), n1 = nd && nd.get('ACAD_ASSOCNETWORK') && dictItems(nd.get('ACAD_ASSOCNETWORK')), net = n1 && O.get(n1.get('ACAD_ASSOCNETWORK'));
        if (good && (net || !UN.length) && !sec(net || { g: [] }, 'AcDbAssocNetwork').some((x) => (x[0] === 360 || x[0] === 330) && !/^0*$/.test(H(x[1])) && !vars.has(H(x[1])))) { for (const o of [...UN, ...PX]) nodes.splice(nodes.indexOf(o), 1); } else { user.length = 0; ok = false; }
      }
      // Khối có ràng buộc kích thước / căn / điểm gốc: đọc phần tham số + hành động (dyn.ag) và vẫn giữ đồ thị gốc để ghi lại nguyên vẹn
      const CPN = /^BLOCK(HORIZONTAL|VERTICAL|ALIGNED|ANGULAR|RADIAL|DIAMETRIC)CONSTRAINTPARAMETER$/, hasCN = nodes.some((o) => CPN.test(o.type) || o.type === 'BLOCKPROPERTIESTABLE'), BPN = T('BASEPOINTPARAMETER'), blkBase = () => G.copy(blk.base || { x: 0, y: 0 });
      const KNOWN = /^BLOCK(LINEAR|ROTATION|FLIP|VISIBILITY|XY|POLAR|LOOKUP|BASEPOINT)PARAMETER$|^BLOCK(STRETCH|MOVE|ROTATE|FLIP|ARRAY|POLARSTRETCH|LOOKUP)ACTION$/;
      for (const o of nodes) if (!KNOWN.test(o.type)) ok = false; if (BPN.length > 1) ok = false;
      if (BPN.length && nodes.some((o) => /ACTION$/.test(o.type) && sec(o, 'AcDbBlockAction').some((q) => q[0] === 91 && pi(q[1]) === pi(gv(BPN[0], 90))))) ok = false; // điểm gốc nằm trong tập chọn của hành động: cần mô hình tổng quát
      const singleOk = ok && !['LINEARPARAMETER', 'ROTATIONPARAMETER', 'FLIPPARAMETER', 'VISIBILITYPARAMETER', 'XYPARAMETER', 'POLARPARAMETER', 'LOOKUPPARAMETER', 'LOOKUPACTION', 'ROTATEACTION', 'FLIPACTION', 'POLARSTRETCHACTION'].some((t) => T(t).length > 1);
      const idOf = (o) => pi(gv(o, 90)); const ids = new Map(); for (const o of nodes) ids.set(idOf(o), o);
      const keyOf = (hh) => { const L = hm.get(H(hh)); if (!L || !L.length) return null; for (const e of L) if (!e.bk) e.bk = 'h' + H(hh); return L[0].bk; };
      const ents = (hs) => [...new Set(hs.map(keyOf).filter(Boolean))];
      const selOf = (o) => { const a = sec(o, 'AcDbBlockAction'); const n = pi(sv(a, 71) || 0); return a.filter((q) => q[0] === 330).slice(0, n).map((q) => q[1]); };
      const target = (o) => { const a = sec(o, o.type === 'BLOCKSTRETCHACTION' ? 'AcDbBlockStretchAction' : o.type === 'BLOCKMOVEACTION' ? 'AcDbBlockMoveAction' : o.type === 'BLOCKARRAYACTION' ? 'AcDbBlockArrayAction' : 'AcDbBlockPolarStretchAction'); return ids.get(pi(sv(a, 92))); };
      const two = (o) => { const a = sec(o, 'AcDbBlock2PtParameter'); return { p1: spt(a, 1010), p2: spt(a, 1011) }; };
      // một ô của bảng tra → giá trị tham số (ô trống: cột không ràng buộc dòng này); cặp X/Y, khoảng cách/góc ghép dần
      const lookCell = (v, kind, prop, x) => {
        x = String(x).trim(); if (!x) return true; const num = isFinite(+x) ? +x : null;
        if (kind === 'vis') { v.vis = x; return true; }
        if (kind === 'flip' && prop === 'UpdatedFlip') { const P = T('FLIPPARAMETER').map((o) => sec(o, 'AcDbBlockFlipParameter')); if (x === '1' || P.some((a) => String(sv(a, 308)).trim() === x)) v.flip = true; else if (x === '0' || P.some((a) => String(sv(a, 307)).trim() === x)) v.flip = false; else return false; return true; }
        if (num == null) return false;
        if (kind === 'dist' && prop === 'UpdatedDistance') v.dist = num; else if (kind === 'ang' && prop === 'UpdatedAngle') v.ang = G.normAng(num);
        else if (kind === 'xy' && prop === 'UpdatedDistanceX') v.xy = Object.assign({}, v.xy, { x: num }); else if (kind === 'xy' && prop === 'UpdatedDistanceY') v.xy = Object.assign({}, v.xy, { y: num });
        else if (kind === 'polar' && prop === 'UpdatedDistance') v.polar = Object.assign({}, v.polar, { d: num }); else if (kind === 'polar' && prop === 'UpdatedAngle') v.polar = Object.assign({}, v.polar, { a: num });
        else return false; return true;
      };
      /** Tên, vị trí, id nút của tham số tra ứng với hành động tra (cột kết quả) */
      const lookInfo = (cols) => { const c = cols.find((q) => q.out), o = c && ids.get(c.id); if (!o || o.type !== 'BLOCKLOOKUPPARAMETER') return {}; const nm = String(sv(sec(o, 'AcDbBlockLookUpParameter'), 303) || '').trim(), at = spt(sec(o, 'AcDbBlock1PtParameter'), 1010); return Object.assign({ id: c.id }, nm && nm !== 'Lookup' ? { name: nm } : {}, at ? { at } : {}); };
      const lookRow = (v) => (!v.xy || (v.xy.x != null && v.xy.y != null)) && (!v.polar || (v.polar.d != null && v.polar.a != null)); // đủ cặp
      const trySingle = () => {
        const dyn = {}; const map = {}; // map: id nút → loại tham số (giá trị theo tham chiếu)
        const actions = nodes.filter((o) => /ACTION$/.test(o.type) && o.type !== 'BLOCKLOOKUPACTION');
        const used = new Set();
        const frameOf = (pts) => (pts.length === 2 ? { minx: Math.min(pts[0].x, pts[1].x), maxx: Math.max(pts[0].x, pts[1].x), miny: Math.min(pts[0].y, pts[1].y), maxy: Math.max(pts[0].y, pts[1].y) } : null);
        const unit = (o, a) => Math.abs(pf(sv(a, 140) ?? 1) - 1) < 1e-9 && Math.abs(pf(sv(a, 141) ?? 0)) < 1e-9 && String(sv(a, 301) || '').startsWith('End');
        for (const P of T('LINEARPARAMETER')) {
          const { p1, p2 } = two(P); if (!p1 || !p2 || G.eq(p1, p2)) { ok = false; break; }
          const S = { p1, p2 }; const st = actions.filter((a) => a.type === 'BLOCKSTRETCHACTION' && target(a) === P), mv = actions.filter((a) => a.type === 'BLOCKMOVEACTION' && target(a) === P), ar = actions.filter((a) => a.type === 'BLOCKARRAYACTION' && target(a) === P);
          if (st.length > 1 || ar.length > 1) { ok = false; break; }
          if (st.length) { const a = sec(st[0], 'AcDbBlockStretchAction'); if (!unit(st[0], a)) { ok = false; break; } const f = frameOf(allPts(a, 1011)); if (!f) { ok = false; break; } S.frame = f; S.sel = ents(a.filter((q) => q[0] === 331).map((q) => q[1])); used.add(st[0]); }
          const mk = []; for (const m of mv) { const a = sec(m, 'AcDbBlockMoveAction'); if (!unit(m, a)) { ok = false; break; } mk.push(...ents(selOf(m))); used.add(m); } if (mk.length) S.move = [...new Set(mk)];
          if (ar.length) { const a = sec(ar[0], 'AcDbBlockArrayAction'); const gap = pf(sv(a, 141)); const ks = ents(selOf(ar[0])); if (!(gap > 0) || !ks.length) { ok = false; break; } dyn.array = { keys: ks, gap }; used.add(ar[0]); }
          dyn.stretch = S; map[idOf(P)] = 'dist';
        }
        for (const P of T('ROTATIONPARAMETER')) {
          const { p1, p2 } = two(P); if (!p1 || !p2 || G.eq(p1, p2)) { ok = false; break; }
          const ra = actions.filter((a) => a.type === 'BLOCKROTATEACTION' && pi(sv(sec(a, 'AcDbBlockActionWithBasePt'), 92)) === idOf(P));
          if (ra.length !== 1 || pi(sv(sec(ra[0], 'AcDbBlockActionWithBasePt'), 280) || 0) !== 1) { ok = false; break; }
          const ks = ents(selOf(ra[0])); used.add(ra[0]); if (!ks.length) { ok = false; break; }
          dyn.rot = { c: p1, r: G.dist(p1, p2), a0: G.normAng(G.ang(p1, p2)), keys: ks }; map[idOf(P)] = 'ang';
        }
        for (const P of T('FLIPPARAMETER')) {
          const { p1, p2 } = two(P); if (!p1 || !p2 || G.eq(p1, p2)) { ok = false; break; }
          const fa = actions.filter((a) => a.type === 'BLOCKFLIPACTION' && pi(sv(sec(a, 'AcDbBlockFlipAction'), 92)) === idOf(P)); if (fa.length !== 1) { ok = false; break; }
          const ks = ents(selOf(fa[0])); used.add(fa[0]); dyn.flip = { p1, p2, keys: ks }; const RP = T('ROTATIONPARAMETER')[0]; if (RP && nodes.indexOf(RP) < nodes.indexOf(P)) dyn.flip.last = true; map[idOf(P)] = 'flip'; const fp = sec(fa[0], 'AcDbBlockAction').filter((q) => q[0] === 91).map((q) => pi(q[1])); if (RP && fp.includes(idOf(RP))) dyn.flip.last = true; Object.defineProperty(map, 'fp', { value: fp }); // tham số lật theo
        }
        for (const P of T('XYPARAMETER')) {
          const { p1, p2 } = two(P); if (!p1 || !p2) { ok = false; break; }
          const X = { p1, p2 }; const st = actions.filter((a) => a.type === 'BLOCKSTRETCHACTION' && target(a) === P), ar = actions.filter((a) => a.type === 'BLOCKARRAYACTION' && target(a) === P);
          if (st.length > 1 || ar.length > 1 || actions.some((a) => a.type === 'BLOCKMOVEACTION' && target(a) === P)) { ok = false; break; }
          if (st.length) { const a = sec(st[0], 'AcDbBlockStretchAction'); const f = frameOf(allPts(a, 1011)); if (!f || !unit(st[0], a) || sv(a, 302) !== 'EndYDelta') { ok = false; break; } X.frame = f; X.sel = ents(a.filter((q) => q[0] === 331).map((q) => q[1])); used.add(st[0]); }
          if (ar.length) { const a = sec(ar[0], 'AcDbBlockArrayAction'); const gx = pf(sv(a, 141)), gy = pf(sv(a, 140)); const ks = ents(selOf(ar[0])); if (!(gx > 0 && gy > 0) || !ks.length) { ok = false; break; } X.array = { keys: ks, gx, gy }; used.add(ar[0]); }
          dyn.xy = X; map[idOf(P)] = 'xy';
        }
        for (const P of T('POLARPARAMETER')) {
          const { p1, p2 } = two(P); if (!p1 || !p2 || G.eq(p1, p2)) { ok = false; break; }
          const Q = { p1, p2 }; const st = actions.filter((a) => a.type === 'BLOCKPOLARSTRETCHACTION' && target(a) === P);
          if (st.length > 1 || actions.some((a) => a.type !== 'BLOCKPOLARSTRETCHACTION' && a.type !== 'BLOCKLOOKUPACTION' && target(a) === P)) { ok = false; break; }
          if (st.length) { const a = sec(st[0], 'AcDbBlockPolarStretchAction'); const f = frameOf(allPts(a, 1011)); if (!f || Math.abs(pf(sv(a, 141) ?? 1) - 1) > 1e-9) { ok = false; break; } Q.frame = f;
            const sl = selOf(st[0]); Q.sel = ents(sl); const rk = ents(a.filter((q) => q[0] === 331).map((q) => q[1])); if (rk.length) Q.keys = rk; used.add(st[0]); }
          dyn.polar = Q; map[idOf(P)] = 'polar';
        }
        for (const P of T('VISIBILITYPARAMETER')) map[idOf(P)] = 'vis';
        if (!ok || actions.some((a) => !used.has(a))) return null;
        // Bảng tra: cột vào = khoảng cách (Linear) / trạng thái hiển thị; cột ra = nhãn của tham số tra
        const LA = T('LOOKUPACTION')[0];
        if (LA) {
          const a = sec(LA, 'AcDbBlockLookupAction'); const nr = pi(sv(a, 92)), nc = pi(sv(a, 93)); const vals = a.filter((q) => q[0] === 302).map((q) => String(q[1]));
          const cols = []; let cur = null; for (const [c, v] of a) { if (c === 303) { cur = {}; cols.push(cur); } else if (cur && c === 94) cur.id = pi(v); else if (cur && c === 282) cur.out = pi(v) === 1; else if (cur && c === 304) cur.prop = String(v); }
          if (!(nr > 0 && nc === cols.length && vals.length === nr * nc)) return null;
          const rows = []; let bad = false;
          for (let i = 0; i < nr && !bad; i++) {
            const row = { label: '', v: {} };
            cols.forEach((cl, j) => { const x = vals[i * nc + j]; const kind = map[cl.id];
              if (cl.out) row.label = x; else if (!lookCell(row.v, kind, cl.prop, x)) bad = true; });
            if (!row.label || !Object.keys(row.v).length || !lookRow(row.v)) bad = true; rows.push(row);
          }
          if (bad) return null;
          dyn.lookup = Object.assign(lookInfo(cols), { rows });
        }
        if (BPN.length) dyn.bp = blkBase(); return { dyn, map };
      };
      // Tổng quát (D.ag): nhiều tham số cùng loại, Point + Move, Scale, chuỗi hành động — theo thứ tự nút của đồ thị
      const tryAg = () => {
        const no = (w) => { if (CAD.DXF.dynDbg) CAD.DXF.dynDbg('  lý do', w); return null; };
        const params = [], acts = [], map = {}, P = new Map(), look = [];
        const frameOf = (pts) => (pts.length === 2 ? { minx: Math.min(pts[0].x, pts[1].x), maxx: Math.max(pts[0].x, pts[1].x), miny: Math.min(pts[0].y, pts[1].y), maxy: Math.max(pts[0].y, pts[1].y) } : null);
        const TY = { BLOCKLINEARPARAMETER: ['lin', 'AcDbBlockLinearParameter'], BLOCKXYPARAMETER: ['xy', 'AcDbBlockXYParameter'], BLOCKROTATIONPARAMETER: ['rot', 'AcDbBlockRotationParameter'], BLOCKFLIPPARAMETER: ['flip', 'AcDbBlockFlipParameter'], BLOCKPOLARPARAMETER: ['pol', 'AcDbBlockPolarParameter'] };
        for (const o of nodes) {
          const id = idOf(o), t = o.type; const nm = String(sv(sec(o, 'AcDbBlockElement'), 300) || '').trim();
          if (TY[t]) {
            const { p1, p2 } = two(o); if (!p1 || !p2 || (TY[t][0] !== 'xy' && G.eq(p1, p2))) return no(1);
            const pr = { id, t: TY[t][0], p1, p2, name: nm }; if (pr.t === 'lin' && pi(sv(sec(o, 'AcDbBlock2PtParameter'), 177) || 0) === 1) pr.mid = true; const lb = sv(sec(o, TY[t][1]), 305); if (lb != null && String(lb).trim()) pr.label = String(lb).trim();
            if (pr.t === 'xy') { const a = sec(o, 'AcDbBlockXYParameter'), ly = String(sv(a, 305) || '').trim(), lx = String(sv(a, 306) || '').trim(); if (lx && ly) { pr.lx = lx; pr.ly = ly; } if (keep && sec(o, 'AcDbBlock2PtParameter').filter((q) => q[0] === 91).slice(0, 4).every((q) => pi(q[1]) === 0)) pr.nogrip = true; } // nhãn trục (305: Y, 306: X); không có grip
            params.push(pr); P.set(id, pr); map[id] = 'ag';
          } else if (t === 'BLOCKPOINTPARAMETER') {
            const p1 = spt(sec(o, 'AcDbBlock1PtParameter'), 1010); if (!p1) return no(2);
            const pr = { id, t: 'pt', p1, name: nm }; const lb = sv(sec(o, 'AcDbBlockPointParameter'), 303); if (lb != null && String(lb).trim()) pr.label = String(lb).trim();
            params.push(pr); P.set(id, pr); map[id] = 'ag';
          } else if (t === 'BLOCKVISIBILITYPARAMETER') map[id] = 'vis';
          else if (t === 'BLOCKBASEPOINTPARAMETER') { if (params.some((q) => q.t === 'bp')) return no(3); const pr = { id, t: 'bp', p1: blkBase(), name: nm }; params.push(pr); P.set(id, pr); } // AutoCAD đã đưa hình về điểm gốc khi lưu: điểm gốc hiệu lực = gốc của khối
          else if (t === 'BLOCKALIGNMENTPARAMETER') { const { p1, p2 } = two(o); if (!p1 || !p2 || G.eq(p1, p2)) return no(1); const pr = { id, t: 'al', p1, p2, name: nm }, f = sv(sec(o, 'AcDbBlockAlignmentParameter'), 280); if (f != null && pi(f) === 0) pr.tan = true; params.push(pr); P.set(id, pr); map[id] = 'ag'; }
          else if (hasCN && (CPN.test(t) || t === 'BLOCKUSERPARAMETER' || t === 'BLOCKPROPERTIESTABLE' || t === 'ACDB_DYNAMICBLOCKPROXYNODE' || (t === 'BLOCKLOOKUPACTION' && !T('LOOKUPPARAMETER').length))) continue; // đọc ở loadBlockCons
          else if (t === 'BLOCKLOOKUPPARAMETER') map[id] = 'look';
          else if (!/^BLOCK(STRETCH|MOVE|SCALE|ROTATE|FLIP|ARRAY|LOOKUP|POLARSTRETCH)ACTION$/.test(t)) return no(4);
        }
        if (!params.length) return no(5);
        const numOk = (v, d) => { const x = pf(v ?? d); return isFinite(x) ? x : NaN; };
        for (const o of nodes) {
          const t = o.type; if (!/ACTION$/.test(t)) continue;
          const isAct = (i, re) => { const q = ids.get(i); return !!q && re.test(q.type); }, p91 = sec(o, 'AcDbBlockAction').filter((q) => q[0] === 91).map((q) => pi(q[1])), prm = p91.filter((i) => !isAct(i, /ACTION$/)), ka = p91.filter((i) => isAct(i, /^BLOCK(SCALE|ROTATE)ACTION$/)).map((i) => 'k' + i);
          const put = (x) => { if (ka.length) x.ka = ka; if (x.t === 'scale' || x.t === 'rot') x.k = 'k' + idOf(o); acts.push(x); }; const keys = ents(selOf(o));
          const drv = (pid, kinds) => { const pr = P.get(pid); return pr && kinds.includes(pr.t) ? pr : null; };
          const deltaProps = (a) => { const px = String(sv(a, 301) || ''), py = String(sv(a, 302) || ''); return pi(sv(a, 92)) !== pi(sv(a, 93)) || !/^(End|Base)?XDelta$/i.test(px) || !/^(End|Base)?YDelta$/i.test(py) ? null : { px, py }; };
          const wb = () => { const w = sec(o, 'AcDbBlockActionWithBasePt'); return { bpid: pi(sv(w, 92)), dep: pi(sv(w, 280) || 0) === 1, off: spt(w, 1011) || { x: 0, y: 0 }, bp: spt(w, 1012) || { x: 0, y: 0 } }; };
          if (t === 'BLOCKSTRETCHACTION' || t === 'BLOCKMOVEACTION') {
            const a = sec(o, t === 'BLOCKSTRETCHACTION' ? 'AcDbBlockStretchAction' : 'AcDbBlockMoveAction'); const pid = pi(sv(a, 92)); const pr = drv(pid, ['lin', 'xy', 'pt']); const dp = deltaProps(a);
            const mul = numOk(sv(a, 140), 1), ang = numOk(sv(a, 141), 0); if (!pr || !dp || !isFinite(mul) || !isFinite(ang)) return no(6);
            const act = { t: t === 'BLOCKSTRETCHACTION' ? 'stretch' : 'move', pid, px: dp.px, py: dp.py, prm }; if (Math.abs(mul - 1) > 1e-12) act.mul = mul; if (Math.abs(ang) > 1e-12) act.ang = ang;
            if (act.t === 'move') act.keys = keys;
            else {
              const f = frameOf(allPts(a, 1011)); if (!f) return no(7); act.frame = f; act.sel = ents(a.filter((q) => q[0] === 331).map((q) => q[1]));
              const pp = []; let cur = null, left = 0, ph = 0;
              for (const [c, v] of a) { if (c === 75) ph = 1; else if (c === 140) ph = 2; else if (ph === 1 && c === 95) { cur = [pi(v), []]; pp.push(cur); } else if (ph === 1 && c === 76) left = pi(v); else if (ph === 1 && c === 94 && cur && left > 0) { cur[1].push(pi(v)); left--; } }
              if (pp.length) act.pp = pp;
            }
            put(act);
          } else if (t === 'BLOCKSCALEACTION') {
            const a = sec(o, 'AcDbBlockScaleAction'); const pid = pi(sv(a, 94)); const pr = drv(pid, ['lin', 'xy']); if (!pr) return no(8);
            put(Object.assign({ t: 'scale', pid, keys, prm }, wb()));
          } else if (t === 'BLOCKROTATEACTION') {
            const pid = pi(sv(sec(o, 'AcDbBlockRotationAction'), 94)); if (!drv(pid, ['rot'])) return no(9);
            put(Object.assign({ t: 'rot', pid, keys, prm }, wb()));
          } else if (t === 'BLOCKFLIPACTION') {
            const pid = pi(sv(sec(o, 'AcDbBlockFlipAction'), 92)); if (!drv(pid, ['flip'])) return no(10);
            put({ t: 'flip', pid, keys, prm });
          } else if (t === 'BLOCKPOLARSTRETCHACTION') {
            const a = sec(o, 'AcDbBlockPolarStretchAction'), pr = target(o); if (!pr || !drv(idOf(pr), ['pol'])) return no(18); const f = frameOf(allPts(a, 1011)); if (!f || Math.abs(pf(sv(a, 141) ?? 1) - 1) > 1e-9) return no(19);
            put({ t: 'pstretch', pid: idOf(pr), frame: f, sel: keys, keys: ents(a.filter((q) => q[0] === 331).map((q) => q[1])), prm });
          } else if (t === 'BLOCKARRAYACTION') {
            const a = sec(o, 'AcDbBlockArrayAction'); const pid = pi(sv(a, 92)); const pr = drv(pid, ['lin', 'xy']); if (!pr || !keys.length) return no(11);
            const act = { t: 'array', pid, keys };
            if (pr.t === 'lin') { act.gap = pf(sv(a, 141)); if (!(act.gap > 0)) return no(12); } else { act.gx = pf(sv(a, 141)); act.gy = pf(sv(a, 140)); if (!(act.gx > 0 && act.gy > 0)) return no(13); }
            put(act);
          } else if (t === 'BLOCKLOOKUPACTION') {
            if (hasCN && !T('LOOKUPPARAMETER').length) continue;
            const a = sec(o, 'AcDbBlockLookupAction'); const nr = pi(sv(a, 92)), nc = pi(sv(a, 93)); const vals = a.filter((q) => q[0] === 302).map((q) => String(q[1]));
            const cols = []; let cur = null; for (const [c, v] of a) { if (c === 303) { cur = {}; cols.push(cur); } else if (cur && c === 94) cur.id = pi(v); else if (cur && c === 282) cur.out = pi(v) === 1; else if (cur && c === 304) cur.prop = String(v); }
            if (!(nr > 0 && nc === cols.length && vals.length === nr * nc)) return no(15);
            const rows = [];
            for (let i = 0; i < nr; i++) {
              const row = { label: '', v: {} };
              for (let j = 0; j < nc; j++) { const cl = cols[j], x = vals[i * nc + j]; const pr = P.get(cl.id);
                if (cl.out) row.label = x;
                else if (pr && pr.t !== 'pt') { const o = {}, k = { lin: 'dist', rot: 'ang', xy: 'xy', flip: 'flip', pol: 'polar' }[pr.t]; const had = row.v.gv && row.v.gv[cl.id]; if (had != null) o[k] = had; if (!lookCell(o, k, cl.prop, x)) return no(16); if (o[k] != null) (row.v.gv || (row.v.gv = {}))[cl.id] = o[k]; }
                else if (map[cl.id] !== 'vis' || !lookCell(row.v, 'vis', cl.prop, x)) return no(16); }
              if (!row.label || !Object.keys(row.v).length || Object.values(row.v.gv || {}).some((q) => q && typeof q === 'object' && !lookRow('d' in q || 'a' in q ? { polar: q } : { xy: q }))) return no(17); rows.push(row);
            }
            look.push(Object.assign(lookInfo(cols), { rows }));
          }
        }
        { const used = new Set(acts.flatMap((a) => a.ka || [])); for (const a of acts) if (a.k && !used.has(a.k)) delete a.k; } // chỉ giữ mã của hành động được hành động khác kéo theo
        const dyn = { ag: { params, acts } }; CAD.Blocks.setLookTables(dyn, look);
        return { dyn, map };
      };
      const keep = hasCN || BPN.length > 0 || T('ALIGNMENTPARAMETER').length > 0; const res = keep ? tryAg() || (singleOk && !hasCN && trySingle()) : (singleOk && trySingle()) || tryAg(); // khối giữ đồ thị gốc: dùng mô hình tổng quát (giá trị theo id nút) để ghi lại đúng nút
      if (res && user.length) { res.dyn.user = user; Object.assign(res.map, userMap); } if (!res || (keep && res.dyn.ag)) { try { rawDef(key, blk, dct, hm); } catch (err) { console.warn('đồ thị khối động:', err); } if (CAD.DXF.dynDbg) CAD.DXF.dynDbg('ĐỒ THỊ', key, nodes.map((o) => o.type.replace(/^BLOCK/, '')).join(','), res ? 'đọc được' : ''); if (!res) continue; }
      if (hasCN) { blk._cn = true; cnMap.set(key, res.map); }
      blk.dyn = Object.assign(blk.dyn || {}, res.dyn); // giữ tham số hiển thị đã đọc
      if (!hasCN || !rawDefs.has(key)) byBlock.set(key, { map: res.map, blk }); Object.defineProperty(blk, '_gm', { value: res.map, configurable: true }); // số nút → loại tham số: bảng thuộc tính đọc sau
    }
    // INSERT của khối giữ nguyên đồ thị: dữ liệu thể hiện (giá trị tham số theo id nút) → e.xr
    let UN = null; const rawIns = rawDefs.size ? (rec, uName) => {
      const brh = H((r.blockReps || {})[String(uName).toUpperCase()]); const key = brh && r.blockRecords[brh]; if (!key || !rawDefs.has(key)) return null;
      const d1 = xdOf(rec.g); const m = d1 && dictItems(d1); const h0 = m && m.get('AcDbBlockRepresentation'); if (!h0) return null;
      const db = doc.blocks[key], ub = doc.blocks[String(uName).toUpperCase()]; const cm = cnMap.get(key); if (cm && db.dyn && db.dyn.ag && ub && !ub.agv) { const d3 = (dictItems(h0) || new Map()).get('AppDataCache'), d4 = d3 && (dictItems(d3) || new Map()).get('ACAD_ENHANCEDBLOCKDATA'), st = {}; for (const [id, xh] of (d4 && dictItems(d4)) || []) if (cm[id] === 'ag' && O.get(xh)) st[id] = agAt(O.get(xh)); ub.agv = CAD.Blocks.agDiff(db, st, doc); if (!ub.cpv && db.dyn.cp) { const q = CAD.Blocks.rowCpv(db, ub.agv, userAt(O, (UN || (UN = userNodes(O, r))).get(key), d4 && dictItems(d4))); if (q) ub.cpv = q; } } // giá trị tham số có hành động của khối *U
      return rawTree([[ 'AcDbBlockRepresentation', h0 ]], { self: null, own: H(d1), def: brh });
    } : null;
    const agAt = (x) => { const g = sec(x, 'AcDbXrecord'), pts = allPts(g, 10), f = g.filter((q) => q[0] === 70); return { p1: pts[0], p2: pts[1], flip: f.length > 2 && pi(f[f.length - 1][1]) === 1 }; };
    if (rawIns) mkRef.rawIns = rawIns; if (!byBlock.size && !rawIns) return null;
    // Giá trị theo tham chiếu: INSERT → từ điển mở rộng → AcDbBlockRepresentation → AppDataCache → ACAD_ENHANCEDBLOCKDATA → XRECORD theo id nút
    const seen = new Map();
    // giữ JS: dò từ điển, bản ghi của tham chiếu theo handle rồi dựng lại khối bằng CAD.Blocks để so; phần tính (agRun, insMatrix) ở chỗ khác
    function mkRef(rec, uName) {
      const brh = (r.blockReps || {})[String(uName).toUpperCase()]; const key = brh && r.blockRecords[brh]; const M = key && byBlock.get(key); if (!M) return null;
      let xd = null; for (let i = 0; i < rec.g.length; i++) if (rec.g[i][0] === 102 && rec.g[i][1] === '{ACAD_XDICTIONARY' && rec.g[i + 1] && rec.g[i + 1][0] === 360) { xd = rec.g[i + 1][1]; break; }
      const d1 = xd && dictItems(xd), d2 = d1 && d1.get('AcDbBlockRepresentation') && dictItems(d1.get('AcDbBlockRepresentation'));
      const d3 = d2 && d2.get('AppDataCache') && dictItems(d2.get('AppDataCache')); const d4 = d3 && d3.get('ACAD_ENHANCEDBLOCKDATA') && dictItems(d3.get('ACAD_ENHANCEDBLOCKDATA'));
      const v = {}; const D = M.blk.dyn; const st = {}; const fid = d4 && D.flip && M.map.fp ? Object.keys(M.map).find((k) => M.map[k] === 'flip') : null, fx = fid && O.get(d4.get(String(fid))), fon = fx && sec(fx, 'AcDbXrecord').filter((q) => q[0] === 70), flipped = !!fon && fon.length > 0 && pi(fon[fon.length - 1][1]) === 1;
      if (d4) for (const [id, xh] of d4) {
        const kind = M.map[id]; const x = O.get(xh); if (!kind || !x) continue;
        const g = sec(x, 'AcDbXrecord'); let pts = allPts(g, 10); if (flipped && M.map.fp.includes(+id)) { const m = CAD.M.mirror(D.flip.p1, D.flip.p2); pts = pts.map((p) => CAD.M.apply(m, p)); } // lật kéo theo tham số: đưa điểm về trước khi lật
        if (kind.startsWith('user:')) { const P = D.user[+kind.slice(5)]; const q = P.t === 'text' ? sv(g, 1) : sv(g, 40) ?? sv(g, 90); if (q != null) { const w = P.t === 'text' ? String(q) : pf(q); if (w !== P.v) (v.user || (v.user = {}))[P.name] = w; } continue; }
        if (kind === 'vis') { const n = sv(g, 1); if (n != null) v.vis = String(n); continue; }
        if (kind === 'ag') { st[id] = agAt(x); continue; }
        if (kind === 'look') continue;
        if (kind === 'flip') { const f = g.filter((q) => q[0] === 70); if (f.length) v.flip = pi(f[f.length - 1][1]) === 1; continue; }
        if (pts.length < 2) continue;
        if (kind === 'dist') { const P = D.stretch; if (!G.eq(pts[0], P.p1, 1e-6)) return null; const u = G.norm(G.sub(P.p2, P.p1)); const L = G.dot(G.sub(pts[1], pts[0]), u); if (!(L > 0)) return null; v.dist = L; }
        else if (kind === 'ang') { if (!G.eq(pts[0], D.rot.c, 1e-6)) return null; v.ang = G.normAng(G.ang(pts[0], pts[1])); }
        else if (kind === 'xy') { if (!G.eq(pts[0], D.xy.p1, 1e-6)) return null; v.xy = { x: pts[1].x - pts[0].x, y: pts[1].y - pts[0].y }; }
        else if (kind === 'polar') { if (!G.eq(pts[0], D.polar.p1, 1e-6)) return null; v.polar = { d: G.dist(pts[0], pts[1]), a: G.normAng(G.ang(pts[0], pts[1])) }; }
      }
      const B = CAD.Blocks;
      if (D.ag) { const gvv = B.agDiff(M.blk, st, doc); if (Object.keys(gvv).length) v.gv = gvv; }
      // kiểm: hình tính lại = hình thể hiện *U (bỏ thuộc tính)
      const ub = doc.blocks[String(uName).toUpperCase()]; if (!ub) return null; const fake = { type: 'insert', name: M.blk.name, p: { x: 0, y: 0 }, sx: 1, sy: 1, rot: 0, dyn: v };
      const mk = uName + '|' + M.blk.name + '|' + JSON.stringify(v), was = seen.get(mk); if (was !== undefined) return was ? { name: M.blk.name, v } : null; seen.set(mk, false); // nhiều tham chiếu cùng khối thể hiện, cùng giá trị: kiểm một lần
      const box = (L) => { let b = G.bboxEmpty(); for (const e of L) if (e.type !== 'attdef') b = G.bboxUnion(b, E.bbox(e, doc)); return b; };
      try {
        const fm = B.insMatrix(fake, M.blk); const mine = B.dynEnts(M.blk, fake, doc).map((x) => E.transform(E.clone(x), fm)); const b1 = box(mine), b2 = box(ub.ents);
        if (!G.bboxValid(b1) || !G.bboxValid(b2)) return null;
        const tol = 1e-4 * Math.max(1, b2.maxx - b2.minx, b2.maxy - b2.miny);
        const KS = ['minx', 'miny', 'maxx', 'maxy'], far = (p, q) => KS.some((k) => Math.abs(p[k] - q[k]) > tol);
        /** Từng nét phải trùng chỗ: cùng khung bao chung vẫn có thể lệch bên trong (viên bi của ổ lăn) */
        const same = () => { const L = new Map(); for (const x of ub.ents) if (x.type !== 'attdef') { if (!L.has(x.type)) L.set(x.type, []); L.get(x.type).push(E.bbox(x, doc)); } return mine.every((x) => { if (x.type === 'attdef') return true; const q = L.get(x.type), b = E.bbox(x, doc), i = q ? q.findIndex((c) => !far(b, c)) : -1; if (i < 0) return false; q.splice(i, 1); return true; }); };
        if (far(b1, b2) || mine.filter((x) => x.type !== 'attdef').length !== ub.ents.filter((x) => x.type !== 'attdef').length || !same()) { if (CAD.DXF.dynDbg) CAD.DXF.dynDbg(M.blk.name, uName, v, b1, b2, mine.length, ub.ents.length); return null; }
      } catch (err) { if (CAD.DXF.dynDbg) CAD.DXF.dynDbg(M.blk.name, uName, v, String(err)); return null; }
      seen.set(mk, true); return { name: M.blk.name, v };
    }
    return mkRef;
  }
  /** XCLIP của AutoCAD: SPATIAL_FILTER → từ điển ACAD_FILTER → từ điển mở rộng → handle INSERT. Trả Map(handle → e.clip) */
  // giữ JS: dò SPATIAL_FILTER qua các từ điển theo handle; phần tính chỉ là một phép nhân ma trận cho mỗi đường cắt
  function readClips(objs) {
    const F = (objs || []).filter((o) => o.type === 'SPATIAL_FILTER'); if (!F.length) return null;
    const H = (v) => String(v == null ? '' : v).trim().toUpperCase(); const O = new Map(), xd = new Map(), out = new Map();
    const own = (o) => { let rx = false; for (const [c, v] of o.g) { if (c === 102) rx = String(v)[0] === '{'; else if (c === 330 && !rx) return H(v); } return ''; };
    for (const o of objs) { O.set(H(gv(o, 5)), o); if (o.type === 'DICTIONARY') xd.set(own(o), o); }
    const pts = (g) => { const P = []; for (const [c, v] of g) if (c === 10) P.push({ x: pf(v), y: 0 }); else if (c === 20 && P.length) P[P.length - 1].y = pf(v); return P; };
    for (const f of F) {
      const d1 = O.get(own(f)), d2 = d1 && O.get(own(d1)); if (!d2) continue;
      const at = f.g.findIndex((q) => q[0] === 100 && q[1] === 'AcDbSpatialFilter'); const g = f.g.slice(at + 1); const n = pi(gv({ g }, 70)); let P = pts(g).slice(0, n); if (P.length < 2) continue;
      let inv = false; const x1 = xd.get(H(gv(f, 5))); // cắt đảo: đường cắt thật nằm trong XRECORD (bản AutoCAD cũ sửa đường cắt thì không còn khớp)
      if (x1) for (const [c, v] of x1.g) {
        const x = (c === 350 || c === 360) && O.get(H(v)); if (!x || x.type !== 'XRECORD') continue;
        const S = {}; let k = null; for (const q of x.g) { if (q[0] === 102) k = S[q[1]] = []; else if (k) k.push(q); }
        const a = S.ACAD_INVERTEDCLIP_ROUNDTRIP && pts(S.ACAD_INVERTEDCLIP_ROUNDTRIP), b = S.ACAD_INVERTEDCLIP_ROUNDTRIP_COMPARE && pts(S.ACAD_INVERTEDCLIP_ROUNDTRIP_COMPARE);
        if (a && a.length >= 2 && (!b || (b.length === P.length && b.every((p, i) => G.dist(p, P[i]) <= 1e-6 * (1 + Math.abs(p.x) + Math.abs(p.y)))))) { P = a; inv = true; }
      }
      const i40 = g.filter((q) => q[0] === 40).map((q) => pf(q[1])); const f1 = pi(gv({ g }, 72)) === 1, b1 = pi(gv({ g }, 73)) === 1; const m = i40.slice(-24); if (m.length !== 24 || m.some((v) => !isFinite(v))) continue;
      const mat = (a) => [a[0], a[4], a[1], a[5], a[3], a[7]]; const M2 = CAD.M; const c2 = CAD.Blocks.minv(mat(m.slice(12))); if (!c2) continue; const T = M2.mul(mat(m), c2); // đường cắt → thế giới (lúc tạo) → khối
      const B = m.slice(0, 12), tl = Math.abs(B[8]) + Math.abs(B[9]) > 1e-9 * Math.abs(B[10]) && Math.abs(B[10]) > 1e-12 * (Math.abs(B[8]) + Math.abs(B[9])); // khối nằm nghiêng: chiếu đường cắt theo trục Z của bản vẽ xuống mặt phẳng của khối
      P = CAD.XClip.fromCorners(P).map((p) => { if (!tl) return M2.apply(T, p); const w = M2.apply(c2, p), z = -(B[8] * w.x + B[9] * w.y + B[11]) / B[10]; return { x: B[0] * w.x + B[1] * w.y + B[2] * z + B[3], y: B[4] * w.x + B[5] * w.y + B[6] * z + B[7] }; }); if (P.some((p) => !isFinite(p.x) || !isFinite(p.y))) continue;
      const cl = { pts: P }; if (inv) cl.inv = true; if (pi(gv({ g }, 71)) === 0) cl.off = true; if (f1 || b1) { // mặt cắt trước/sau: khoảng cách theo trục Z của bản vẽ → theo toạ độ khối
        const s10 = m[22] || 1, k = m[10] / s10, zb = (v) => (v - m[23]) * k + m[11], f = f1 ? zb(i40[0]) : null, bk = b1 ? zb(pf(gv({ g }, 41))) : null; cl.fb = k < 0 ? [bk, f] : [f, bk];
      }
      out.set(own(d2), cl);
    }
    return out;
  }
  function convertInsert(rec, o, ctx) {
    const xd = xdata(rec, 'CADIQQ'); let dynX = null, rawX = null, fitX = null, clip = (ctx.clips && ctx.clips.get(String(gv(rec, 5, '')).trim().toUpperCase())) || null;
    if (xd) { try { const j = JSON.parse(xd); if (j.t === 'hatch') { ctx.usedByHatch.add((gv(rec, 2, '') || '').trim().toUpperCase()); return [CAD.Hatch.cstFrom(Object.assign(o, { type: 'hatch', loops: j.loops, pat: j.pat, scale: j.scale, ang: j.ang, org: j.org }, j.pdef ? { pdef: j.pdef } : {}, j.grad ? { grad: j.grad } : {}, j.isl ? { isl: j.isl } : {}, j.bgc != null ? { bgc: j.bgc } : {}, j.cst ? { cst: true } : {}), j)]; }
      if (j.t === 'tblock') { ctx.usedByHatch.add((gv(rec, 2, '') || '').trim().toUpperCase()); return [Object.assign(o, { type: 'tblock', p: j.p, w: j.w, h: j.h, style: j.style, ml: j.ml, mo: j.mo, f: j.f || {} })]; }
      if (j.t === 'mleader' && j.e && CAD.MLeader) { ctx.usedByHatch.add((gv(rec, 2, '') || '').trim().toUpperCase()); return [Object.assign(o, j.e, { type: 'mleader' })]; }
      if (j.t === 'fcf') { ctx.usedByHatch.add((gv(rec, 2, '') || '').trim().toUpperCase()); return [Object.assign(o, { type: 'fcf', p: j.p, rot: j.rot || 0, h: j.h, rows: j.rows }, j.bw ? { bw: 1 } : null)]; }
      if (j.fit && typeof j.fit === 'object') fitX = j.fit; // chữ khung tên đã tự dời: chỗ dời tới, chỗ cũ
      if (j.clip && Array.isArray(j.clip.pts) && j.clip.pts.length >= 3) clip = j.clip; // DXF R12: vùng cắt XCLIP cất ở XDATA
      if (j.t === 'dyn' && j.name && ctx.blocks[String(j.name).toUpperCase()]) dynX = j; } catch (e) { /* bỏ qua */ } }
    if (ctx.ownDyn && ctx.depth === 0) { const u = (gv(rec, 2, '') || '').trim(), m = ctx.ownDyn(rec, u, dynX); if (m) dynX = m.v ? m : null; } // AutoCAD đã đổi tham số: XDATA của CADIQQ là giá trị cũ
    let name = dynX ? String(dynX.name) : (gv(rec, 2, '') || '').trim(); if (!ctx.blocks[name.toUpperCase()]) return [];
    if (!dynX && ctx.acadDyn && name[0] === '*') { const m = ctx.acadDyn(rec, name); if (m) { dynX = { name: m.name, v: m.v }; } if (ctx.acadDyn.rawIns) { const xr = ctx.acadDyn.rawIns(rec, name); if (xr) rawX = { roots: xr.roots, recs: xr.recs }; } if (m) name = m.name; } // khối động AutoCAD: về khối gốc + tham số
    // ATTRIB → giá trị thuộc tính theo TAG
    let atts = null;
    let attW = null; // vị trí ATTRIB (thế giới) — so với ATTDEF sau khi đọc xong để giữ thuộc tính đã dời riêng
    if (rec.attribs && rec.attribs.length) { atts = {}; for (const a of rec.attribs) { const t = (gv(a, 2, '') || '').trim().toUpperCase(); if (t) { atts[t] = attText(a); if (ctx.depth === 0) { const g = attAt(a, ctx); Object.assign(g, common(a), attFlags(a)); if (fitX && Array.isArray(fitX[t])) g.fit = fitX[t]; (attW || (attW = {}))[t] = g; } } } }
    let ip = pt(rec, 10); let sx = gn(rec, 41, 1); const sy = gn(rec, 42, 1); let rot = gn(rec, 50) * D2R;
    const cols = Math.max(1, pi(gv(rec, 70, '1')) || 1), rows = Math.max(1, pi(gv(rec, 71, '1')) || 1);
    const cs = gn(rec, 44), rs = gn(rec, 45);
    const flip = ocsFlip(rec);
    const out = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      let p = G.add(ip, G.rot({ x: c * cs, y: r * rs }, { x: 0, y: 0 }, rot));
      const e = Object.assign({}, o, { type: 'insert', name, p, sx, sy, rot });
      if (clip) e.clip = JSON.parse(JSON.stringify(clip));
      if (atts) e.atts = Object.assign({}, atts);
      if (attW && rows * cols === 1) e._attW = attW;
      if (dynX && dynX.v) e.dyn = Object.assign({}, dynX.v); if (rawX && rows * cols === 1) e.xr = rawX;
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

  /** Phụ thuộc hình học (handle) → { e: đối tượng, seg: cạnh của đa tuyến | sub: [loại, số] điểm chèn/trục, kid: khoá đối tượng trong tham chiếu khối }.
   *  ent(handle), vid(e, handle): mã đỉnh, kid(e, handle) → [khoá, đối tượng] */
  // giữ JS: dò phụ thuộc theo handle
  const consDep = (O, ent, vid, kid) => (h0) => {
    const H = (x) => String(x == null ? '' : x).trim().toUpperCase(); const q = O.get(H(h0)); if (!q || q.type !== 'ACDBASSOCGEOMDEPENDENCY') return null; let rx = false, n = 0, e = null, eh = '';
    for (const [c, v] of q.g) { if (c === 102) rx = String(v)[0] === '{'; else if (c === 330 && !rx && ++n === 2) { e = ent(eh = H(v)); break; } } if (!e) return null; const R = { e, id: e.id == null ? e.bk : e.id }; let x0 = e;
    { const L = q.g.filter((x) => x[0] === 332); if (L.length) { const k = L.length > 1 && kid && kid(e, L.slice(1).map((x) => H(x[1]))); if (!k) return null; R.kid = k[0]; x0 = k[1]; eh = H(L[L.length - 1][1]); } } // đường dẫn: tham chiếu → (tham chiếu con →) đối tượng bên trong
    const i = q.g.findIndex((x) => x[0] === 1 && /PersSubentId$/.test(x[1])); if (i > 0 && /Simple/.test(q.g[i][1])) return Object.assign(R, { sub: [pi(q.g[i + 2][1]), pi(q.g[i + 3][1])] }); if (x0.type !== 'pline') return R; const a = pi(q.g[i + 2] && q.g[i + 2][1]), b = pi(q.g[i + 3] && q.g[i + 3][1]), V = vid(x0, eh); if (!V) return null; const k = V.indexOf(a), m = V.length; return k >= 0 && V[(k + 1) % m] === b ? Object.assign(R, { seg: k }) : null;
  };
  /** Đọc biến của mạng ràng buộc. O: handle → đối tượng */
  /** Tham số người dùng trong đồ thị của từng khối: tên khối → { số nút: tên biến }. Khối *U không có mạng ràng buộc riêng thì giá trị của chúng (nhãn dòng của bảng thuộc tính…) chỉ có ở dữ liệu thể hiện */
  const userNodes = (O, r) => {
    const T = netTools(O), out = new Map(), own = (o) => T.r330(o)[0];
    for (const o of O.values()) {
      if (o.type !== 'BLOCKUSERPARAMETER') continue; const g1 = O.get(own(o)), xd = g1 && O.get(own(g1)), bn = xd && r.blockRecords[own(xd)]; if (!bn) continue;
      const i = o.g.findIndex((q) => q[0] === 100 && q[1] === 'AcDbBlockUserParameter'), h = i < 0 ? null : T.r330({ g: o.g.slice(i + 1) })[0], v = h && O.get(h), q = v && v.type === 'ACDBASSOCVARIABLE' ? T.varAt(v) : null; if (!q || !q.n) continue;
      if (!out.has(bn)) out.set(bn, {}); out.get(bn)[pi(gv(o, 90))] = q.n;
    }
    return out;
  };
  /** Giá trị các tham số người dùng của một tham chiếu: { tên: giá trị }. items: số nút → handle XRECORD */
  const userAt = (O, nm, items) => { const o = {}; if (nm) for (const [id, xh] of items || []) { const x = nm[id] != null && O.get(String(xh).trim().toUpperCase()); if (!x) continue; const i = x.g.findIndex((q) => q[0] === 100 && q[1] === 'AcDbXrecord'), z = x.g.slice(i + 1).find((q) => q[0] === 1 || q[0] === 40 || q[0] === 90); if (z) o[nm[id]] = z[0] === 1 ? String(z[1]) : pf(z[1]); } return o; };
  const netTools = (O) => {
    const H = (x) => String(x == null ? '' : x).trim().toUpperCase(), num = (c, v) => (c === 1 ? String(v) : pf(v));
    /** Biến của mạng: tên, biểu thức, giá trị */
    const varAt = (o) => { const i = o.g.findIndex((q) => q[0] === 100 && q[1] === 'AcDbAssocVariable'); if (i < 0) return null; const g = o.g.slice(i + 1), s = g.filter((q) => q[0] === 1).map((q) => String(q[1])); const k = g.findIndex((q) => q[0] === 1 && /^AcDbCalc/.test(q[1])); const z = g.slice(k + 2).find((q) => q[0] === 40 || q[0] === 90 || q[0] === 70 || q[0] === 1); return { n: (s[0] || '').trim(), x: (s[1] || '').trim(), v: z ? num(z[0], z[1]) : null, h: H(gv(o, 5)) }; };
    const varsOf = (net) => net.g.filter((q) => q[0] === 360).map((q) => O.get(H(q[1]))).filter((o) => o && o.type === 'ACDBASSOCVARIABLE').map(varAt).filter((q) => q && q.n);
    const r330 = (o) => { const a = []; let rx = false; for (const [c, v] of o.g) { if (c === 102) rx = String(v)[0] === '{'; else if (c === 330 && !rx) a.push(H(v)); } return a; };
    const varOf = (h) => { const q = O.get(H(h)); if (!q || q.type !== 'ACDBASSOCVALUEDEPENDENCY') return null; const o = O.get(r330(q)[1]); return o && o.type === 'ACDBASSOCVARIABLE' ? varAt(o) : null; };
    return { varsOf, r330, varOf, varAt };
  };
  /** Ràng buộc hình học trong định nghĩa khối → blk.cons (theo khoá bk). Gọi khi blk._h, blk._vid còn */
  function loadBlockCons(doc, r) {
    const H = (x) => String(x == null ? '' : x).trim().toUpperCase(); const O = new Map(); for (const o of r.dynObjs) { const h = gv(o, 5); if (h != null) O.set(H(h), o); }
    const own = (o) => { let rx = false; for (const [c, v] of o.g) { if (c === 102) rx = String(v)[0] === '{'; else if (c === 330 && !rx) return H(v); } return ''; };
    const nets = new Map(), { varsOf, r330, varOf } = netTools(O);
    /** Tham số kích thước hiện ở tham chiếu (BLOCK…CONSTRAINTPARAMETER), tham số người dùng và bảng thuộc tính → blk.dyn.cp */
    const loadParams = (blk, net, partial, xd) => { // xd: từ điển mở rộng của khối chỉ có bảng thuộc tính, không có ràng buộc
      const dims = !!blk.cons && blk.cons.some(CAD.Cons.isDim); if (partial || (!blk.cons && !xd)) return; const V = net ? varsOf(net) : [], by = new Map(V.map((q) => [q.n.toUpperCase(), q])); const cp = { vars: V.map((q) => { const o = { n: q.n, x: q.x, v: q.v }; if (typeof q.v === 'string') o.t = 'text'; return o; }) }; const of = new Map(cp.vars.map((q) => [q.n.toUpperCase(), q]));
      const d1 = !xd && O.get(own(net)), d2 = xd || (d1 && O.get(own(d1))); let k = null, gh = null; for (const [c, v] of (d2 || { g: [] }).g) { if (c === 3) k = v; else if ((c === 360 || c === 350) && k === 'ACAD_ENHANCEDBLOCK') { gh = H(v); break; } } const gr = gh && O.get(gh);
      const nodes = new Map(); if (gr) for (const [c, v] of gr.g) if (c === 360) { const o = O.get(H(v)); if (o) nodes.set(H(v), o); } let table = null;
      const after = (o, s) => { const i = o.g.findIndex((q) => q[0] === 100 && q[1] === s); return i < 0 ? [] : o.g.slice(i + 1); };
      for (const o of nodes.values()) {
        const m = /^BLOCK(HORIZONTAL|VERTICAL|ALIGNED|ANGULAR|RADIAL|DIAMETRIC)CONSTRAINTPARAMETER$/.exec(o.type);
        if (m) { const i = o.g.findIndex((q) => q[0] === 305), g = o.g.slice(i), q = i < 0 ? null : of.get(String(g[0][1]).trim().toUpperCase()); if (!q) continue; if (pi(gv({ g: after(o, 'AcDbBlockParameter') }, 280, '1')) !== 0) q.id = pi(gv(o, 90)); if (m[1] === 'ANGULAR') q.t = 'ang';
          { const p2 = after(o, 'AcDbBlock2PtParameter'), ids = p2.filter((z) => z[0] === 91).slice(0, 2).map((z) => pi(z[1])), at = (c) => ({ x: pf(gv({ g: p2 }, c, '0')), y: pf(gv({ g: p2 }, c + 10, '0')) }), gg = ids.map((id) => id && [...nodes.values()].find((z) => /GRIP$/.test(z.type) && pi(gv(z, 90)) === id));
            q.g = (gg[0] ? 1 : 0) | (gg[1] ? 2 : 0); if (!q.g) delete q.g; else if (gg[1]) { const a = after(gg[1], 'AcDbBlockGrip'), b = at(1011), d = [pf(gv({ g: a }, 1010, '0')) - b.x, pf(gv({ g: a }, 1020, '0')) - b.y]; if (Math.hypot(d[0], d[1]) > 1e-6 * (1 + Math.abs(b.x) + Math.abs(b.y))) q.gp = d; } } /* grip đầu, cuối; gp: grip đã dời khỏi điểm cuối */ const f = pi(gv({ g }, 96, '0')), L = g.filter((z) => z[0] === 144).map((z) => pf(z[1])); if (f & 8 && L.length) q.list = L; else if (f & 7) q.rng = [f & 1 ? pf(gv({ g }, 141)) : null, f & 2 ? pf(gv({ g }, 142)) : null, f & 4 ? pf(gv({ g }, 143)) : null]; }
        else if (o.type === 'BLOCKUSERPARAMETER') { const vh = r330({ g: after(o, 'AcDbBlockUserParameter') })[0], vr = V.find((z) => z.h === vh), q = vr && of.get(vr.n.toUpperCase()); if (q) { q.id = pi(gv(o, 90)); q.u = 1; if (pi(gv({ g: after(o, 'AcDbBlockUserParameter') }, 170, '0')) === 5) { q.t = 'text'; q.v = String(q.v == null ? '' : q.v); } } }
        else if (o.type === 'BLOCKPROPERTIESTABLE') table = o;
      }
      if (table) { // cột: 340 trỏ tới tham số; dòng: 90 số thứ tự, mỗi ô 170 (1 chữ, 40 số thực, 70/90 số nguyên) + giá trị
        const g = after(table, 'AcDbBlockPropertiesTable'), at = g.findIndex((q) => q[0] === 92), cols = [], fl = []; for (let i = 0; i < at; i++) if (g[i][0] === 340 && g[i + 1] && g[i + 1][0] === 170 && g[i + 1][1] != null && nodes.has(H(g[i][1]))) { const o = nodes.get(H(g[i][1])), id = pi(gv(o, 90)), pr = String((g.slice(i + 1, i + 6).find((q) => q[0] === 301) || [])[1] || '').trim(); const gk = blk._gm && { dist: 1, flip: 2, xy: 3, ang: 4, polar: 5 }[blk._gm[id]]; fl.push(String((after(o, 'AcDbBlockFlipParameter').find((q) => q[0] === 308) || [])[1] || 'Flipped').trim()); cols.push(cp.vars.find((q) => q.id === id) || CAD.Blocks.agCol(blk.dyn, blk.dyn && !blk.dyn.ag && gk ? gk : id, pr)); }
        const nc = pi((g.find((q) => q[0] === 91) || [])[1]), nr = pi((g[at] || [])[1]), rows = []; let i = at + 1, okT = cols.length === nc && cols.every(Boolean);
        for (let a = 0; a < nr && okT; a++) { if (!g[i] || g[i][0] !== 90) { okT = false; break; } i++; const row = []; for (let b = 0; b < nc; b++) { const c = g[i] && g[i][0] === 170 && g[i + 1]; if (!c || ![1, 40, 70, 90, 91, 140, 171, 300].includes(c[0])) { okT = false; break; } const kd = CAD.Blocks.colKind(blk.dyn, cols[b].n), s = c[0] === 300 || c[0] === 1; row.push(kd === 'look' || kd === 'vis' ? String(c[1]) : kd === 'flip' ? (s ? [fl[b], '1'].includes(String(c[1]).trim()) : pf(c[1]) !== 0) : s ? String(c[1]) : kd === 'ang' ? +(((pf(c[1]) * 180 / Math.PI) % 360 + 360) % 360).toFixed(9) : pf(c[1])); i += 2; } rows.push(row); }
        if (okT && rows.length) {
          const p1 = after(table, 'AcDbBlock1PtParameter'), T = cp.table = { cols: cols.map((q) => q.n), rows, at: { x: pf(gv({ g: p1 }, 1010, '0')), y: pf(gv({ g: p1 }, 1020, '0')) }, name: String(gv({ g }, 300, 'Block Table1')) }, id = pi(gv({ g: p1 }, 93, '0')), gr = id && [...nodes.values()].find((z) => z.type === 'BLOCKPROPERTIESTABLEGRIP' && pi(gv(z, 90)) === id);
          if (gr) { const a = after(gr, 'AcDbBlockGrip'); T.gp = { x: pf(gv({ g: a }, 1010, '0')), y: pf(gv({ g: a }, 1020, '0')) }; } const fl = g.slice(i).find((q) => q[0] === 290); if (fl && pi(fl[1]) === 0) T.free = 1; // free: không buộc khớp một dòng
        }
        else cp.lock = 1; // bảng chưa đọc được: không cho đổi lẻ
      }
      if (!dims && !CAD.Cons.drives(cp)) return; // không có kích thước: chỉ cần tới khi bảng lái tham số thẳng/XY
      if (blk._own && blk.dyn && blk.dyn.cp && blk.dyn.cp.vars.length === cp.vars.length && blk.dyn.cp.vars.every((q) => of.has(q.n.toUpperCase()))) { // định nghĩa của CADIQQ: giữ phần riêng (bảng, danh sách), lấy giá trị và biểu thức mới nhất
        blk.dyn.cp.vars.forEach((q) => { const z = of.get(q.n.toUpperCase()); if (q.t !== 'text' && typeof z.v === 'number' && typeof q.v === 'number' && Math.abs(z.v - q.v) > 1e-9 * Math.max(1, Math.abs(q.v))) q.v = z.v; if (q.x && z.x !== q.x) q.x = z.x; }); return;
      }
      if (CAD.Cons.varValues(cp) && !by.has('')) blk.dyn = Object.assign(blk.dyn || {}, { cp });
    };
    const hidLine = (rec) => { const e = Object.assign(common(rec), { type: 'line', p1: pt(rec, 10), p2: pt(rec, 11) }), i = rec.g.findIndex((q) => q[0] === 1001 && q[1] === 'AcDbBlockRepETag'), q = i < 0 ? null : rec.g.slice(i + 1, i + 4).find((x) => x[0] === 1071); if (q && pi(q[1]) >= 0) e.et = pi(q[1]); return e; };
    const PURE = /^(DICTIONARY|ACAD_EVALUATION_GRAPH|ACDB_DYNAMICBLOCKPROXYNODE|ACDBASSOCNETWORK|ACDBASSOC2DCONSTRAINTGROUP|ACDBASSOCGEOMDEPENDENCY)$/; const bad = new Set();
    for (const o of r.dynObjs) {
      if (o.type !== 'ACDBASSOC2DCONSTRAINTGROUP') continue; const net = O.get(own(o)), d1 = net && O.get(own(net)), d2 = d1 && O.get(own(d1)); const bn = d2 && r.blockRecords[own(d2)]; const blk = bn && bn[0] !== '*' && doc.blocks[bn]; if (bn && bn[0] === '*' && doc.blocks[bn] && !doc.blocks[bn].cpv) { const q = varsOf(net); if (q.length) doc.blocks[bn].cpv = Object.fromEntries(q.filter((z) => z.v != null).map((z) => [z.n, z.v])); } // khối *U: giá trị của tham chiếu
      if (!blk || !blk._h) continue; nets.set(blk, net);
      const used = new Set(blk.ents.map((e) => e.bk).filter(Boolean)); const ent = (h) => { let L = blk._h.get(h); if (L && !L.length && blk._hid && blk._hid.has(h) && blk._hid.get(h).type === 'LINE') { const q = hidLine(blk._hid.get(h)); (blk.cg || (blk.cg = [])).push(q); blk._h.set(h, L = [q]); } /* đường phụ ẩn: chỉ dùng để giải ràng buộc */ if (!L || L.length !== 1) return null; const e = L[0]; if (!e.bk) { let k = 'h' + h; while (used.has(k)) k += '_'; e.bk = k; used.add(k); } return e; };
      const q = CAD.Cons.fromNative(o.g, consDep(O, ent, (e, h) => blk._vid && blk._vid.get(h)), varOf); if (!q) { bad.add(blk); if (!blk.xg) r.unsupported['Ràng buộc'] = (r.unsupported['Ràng buộc'] || 0) + 1; continue; }
      if (q.cons.length) blk.cons = [...(blk.cons || []), ...q.cons]; if (q.skip) { bad.add(blk); if (!blk.xg) r.unsupported['Ràng buộc'] = (r.unsupported['Ràng buộc'] || 0) + q.skip; }
    }
    for (const [blk, net] of nets) loadParams(blk, net, bad.has(blk));
    for (const o of r.dynObjs) {
      if (o.type !== 'BLOCKPROPERTIESTABLE') continue; const g = O.get(own(o)), xd = g && O.get(own(g)), bn = xd && r.blockRecords[own(xd)], blk = bn && bn[0] !== '*' && doc.blocks[bn]; if (!blk || !blk._h || nets.has(blk) || !blk.dyn) continue;
      let k = null, net = null; for (const [c, v] of xd.g) { if (c === 3) k = v; else if ((c === 360 || c === 350) && k === 'ACAD_ASSOCNETWORK') { const q = O.get(H(v)); net = !q || q.type !== 'DICTIONARY' ? q : O.get(H((q.g.find((z) => z[0] === 360 || z[0] === 350) || [])[1])); break; } }
      nets.set(blk, net || null); loadParams(blk, net && net.type === 'ACDBASSOCNETWORK' ? net : null, bad.has(blk), xd);
    }
    // chỉ có ràng buộc hình học và đã hiểu hết: không cần giữ đồ thị thô, ghi lại từ blk.cons
    for (const b of Object.values(doc.blocks)) if (b.cons && b.xg && !b.dyn && !bad.has(b) && !b.xg.hid && b.xg.recs.every((q) => PURE.test(q[0]))) delete b.xg;
  }
  /** Ràng buộc hình học gốc của AutoCAD ở không gian mô hình/giấy → doc.cons (mạng của khối: xem acadDynBuild) */
  function loadCons(doc, r, hmap, vids, kids) {
    const H = (x) => String(x == null ? '' : x).trim().toUpperCase(); const O = new Map(); for (const o of r.dynObjs) { const h = gv(o, 5); if (h != null) O.set(H(h), o); }
    const own = (o) => { let rx = false; for (const [c, v] of o.g) { if (c === 102) rx = String(v)[0] === '{'; else if (c === 330 && !rx) return H(v); } return ''; };
    const cons = []; let skip = 0; const T = netTools(O), nets = new Set(), vars = [], K = CAD.Cons, NM = new Map(); K.use(doc);
    /** Đối tượng bên trong tham chiếu e, hs: handle của các tham chiếu con rồi của nó → [khoá, đối tượng]: cùng khối thì theo khoá, khối *U của khối động thì so hình với định nghĩa */
    const kidOf = (e, hs) => { let N = e.type === 'insert' ? K.nestOf(e) : null, r = null; const p = []; for (const h of hs) { if (r) N = N.sub(r[0]); r = N && kid1(N, h); if (!r) return null; p.push(r[0]); } return r && [p.join('/'), r[1]]; };
    const kid1 = (N, h) => {
      const q = kids && kids.get(h); if (!q) return null; const [bn, x] = q; if (bn === N.name && N.list.includes(x)) return [N.keyOf(x), x];
      const a = K.varsOf(x), near = (y) => { if (y.type !== x.type || y.layer !== x.layer) return false; const b = K.varsOf(y); return b.length === a.length && a.every((v, i) => Math.abs(v - b[i]) < 1e-6 * (1 + Math.abs(v))); }, y = N.list.find(near); return y ? [N.keyOf(y), x] : null;
    };
    let dimR = null; /** Chỗ chữ của DIMENSION gắn với kích thước */ const dimAt = (h) => {
      if (!dimR) { dimR = new Map(); for (const L of [r.entities, ...Object.values(r.blocks).map((b) => b.entities)]) for (const q of L) if (isCdim(q)) dimR.set(H(gv(q, 5)), q); } const d = O.get(H(h)), q = d && dimR.get(T.r330(d)[1]); if (!q) return null; const p = { x: pf(gv(q, 11)), y: pf(gv(q, 21)) }; return isFinite(p.x) && isFinite(p.y) && (p.x || p.y) ? p : null; };
    const spaceNet = (net) => { const d1 = net && O.get(own(net)), d2 = d1 && O.get(own(d1)), bn = d2 && r.blockRecords[own(d2)]; return !!bn && /^\*(MODEL|PAPER)_SPACE/i.test(bn); };
    const takeVars = (net) => { // biến của mạng; trùng tên với không gian khác thì đổi tên
      const h = H(gv(net, 5)); if (nets.has(h)) return; nets.add(h); const ren = new Map(); NM.set(h, ren); const L = T.varsOf(net).filter((q) => q.v != null);
      for (const q of L) { let n = q.n, i = 1; while (vars.some((z) => z.n.toUpperCase() === n.toUpperCase())) n = q.n + '_' + ++i; if (n !== q.n) ren.set(q.n.toUpperCase(), n); q.n2 = n; }
      for (const q of L) { const x = ren.size ? q.x.replace(/[\p{L}_][\p{L}\p{N}_]*/gu, (s) => ren.get(s.toUpperCase()) || s) : q.x, z = { n: q.n2, x: typeof q.v === 'number' && !isNaN(+x) ? '' : x, v: q.v }; if (typeof q.v === 'string') z.t = 'text'; vars.push(z); }
    };
    for (const o of r.dynObjs) if (o.type === 'ACDBASSOCNETWORK' && spaceNet(o)) takeVars(o);
    for (const o of r.dynObjs) {
      if (o.type !== 'ACDBASSOC2DCONSTRAINTGROUP') continue;
      const dep = consDep(O, (h) => hmap.get(h), (e, h) => vids.get(e) || vids.get(h), kidOf);
      if (!o.g.some((q) => q[0] === 360 && dep(q[1]))) { // nhóm của khối, hoặc không có đối tượng nào đọc được
        const net = O.get(own(o)), d1 = net && O.get(own(net)), d2 = d1 && O.get(own(d1)); const bn = d2 && r.blockRecords[own(d2)]; if (!bn || !/^\*(MODEL|PAPER)_SPACE/i.test(bn)) continue;
      }
      const net = O.get(own(o)); if (net) takeVars(net); const ren = NM.get(H(own(o))) || new Map(); const q = K.fromNative(o.g, dep, T.varOf, dimAt); if (!q) { skip++; continue; } skip += q.skip;
      for (const c of q.cons) {
        if (!K.isDim(c)) { cons.push(c); continue; } const at = c._at; delete c._at; const n = ren.get(String(c.n).toUpperCase()) || c.n, z = vars.find((x) => x.n.toUpperCase() === String(n).toUpperCase()); if (!z || typeof z.v !== 'number') { skip++; continue; }
        c.n = z.n; if (c.k === 'an') z.t = 'ang'; if (at) { const pl = K.dimPlace(c, K.finder(doc, K.idsOf([c])), doc.dimStyle.dimtxt * (doc.dimStyle.dimscale || 1)); if (pl) { const d = G.sub(at, pl.m); if (G.dist(d, pl.d) > 1e-6 * (1 + G.len(at))) c.tp = [d.x, d.y]; } } cons.push(c);
      }
    }
    if (vars.length) { const used = new Set(cons.filter(K.isDim).map((c) => c.n)); for (const z of vars) if (!used.has(z.n)) z.u = 1; const gr = r.dynObjs.find((o) => o.type === 'XRECORD' && o.g.some((q) => q[0] === 102 && q[1] === 'CADIQQ_PARGROUPS')); /* nhóm tham số của CADIQQ */ if (gr) { let n = ''; for (const [c, v] of gr.g) { if (c === 1) n = String(v).toUpperCase(); else if (c === 2) { const z = vars.find((q) => q.n.toUpperCase() === n), g = K.grpName(v); if (z && g) z.grp = g; } } } if (K.varValues({ vars })) doc.cp = { vars }; else { skip += used.size; for (let i = cons.length; i--;) if (K.isDim(cons[i])) cons.splice(i, 1); } }
    if (cons.length) doc.cons = cons; if (skip) r.unsupported['Ràng buộc'] = (r.unsupported['Ràng buộc'] || 0) + skip;
  }
  /** Liên kết gốc của AutoCAD (HATCH 71 = 1, mỗi vòng 97 + 330) → liên kết của CADIQQ.
   *  Vòng do đúng một đối tượng kín tạo nên → "chọn đối tượng"; còn lại → "chọn điểm" bên trong vùng (điểm chọn 98 nếu hợp lệ). */
  function nativeAssoc(e, N, get, byId, doc, seen) {
    const H = CAD.Hatch;
    const per = N.loopsH.map((hs) => hs.map(get));
    if (per.some((os, i) => !CAD.Hatch.isText(e.loops[i]) && os.some((o) => !o)) || !per.some((os) => os.length)) return; // thiếu đối tượng biên → mặt cắt thường
    H.sharing(() => {
      H.assocFrom(e, per.map((os) => os.filter(Boolean)), N.seeds, byId, doc, seen);
      if (e.assoc && e.assoc.src.some((id) => /^(insert|region)$/.test((byId.get(id) || {}).type))) H.fillIslands(e, byId, doc); // đảo của khối đã được tô: thêm điểm chọn trong đảo
    });
  }
  /** Nối mặt cắt vừa đọc với đối tượng biên. get: handle → đối tượng trong cùng danh sách; map(): id → đối tượng; seen: bảng nét các đối tượng biên, dùng chung cho cả danh sách */
  function linkHatch(e, get, map, doc, seen) {
    if (e._assocH && e._natAssoc) { // AutoCAD đã sửa biên sau khi CADIQQ ghi: điểm chọn cũ nằm ngoài vùng → theo liên kết gốc
      const pls = CAD.Hatch.polys(e); if ((e._assocH.seeds || []).every((p) => p.rm || CAD.Hatch.inside(pls, p))) delete e._natAssoc; else { delete e._assocH; delete e._assocF; }
    }
    if (e._natAssoc) { const N = e._natAssoc; delete e._natAssoc; nativeAssoc(e, N, get, map(), doc, seen); return; }
    if (!e._assocH) return;
    const A = e._assocH, flag = e._assocF; delete e._assocH; delete e._assocF;
    const ids = (hs) => (hs || []).map((x) => get(String(x).toUpperCase())).filter(Boolean).map((o) => o.id);
    const src = ids(A.srcH), sel = ids(A.selH);
    if (src.length !== (A.srcH || []).length || sel.length !== (A.selH || []).length || !(src.length || sel.length)) return;
    const byId = map(), op = ids(A.optH); e.assoc = Object.assign({ seeds: A.seeds || [], outer: (A.outerH || []).map(ids), src, sel }, op.length ? { opt: op } : {}, A.gap > 0 ? { gap: A.gap } : {}); CAD.Hatch.stampAssoc(e, byId, doc);
    if (!flag && !CAD.Hatch.linkOk(e, byId, doc)) delete e.assoc; // AutoCAD đã bỏ liên kết
  }
  /** Mặt cắt liên kết trong định nghĩa khối: theo khoá bk */
  function linkBlockHatches(doc) {
    for (const b of Object.values(doc.blocks)) {
      if (!b._h || !b.ents.some((e) => e.type === 'hatch' && (e._assocH || e._natAssoc))) continue; CAD.Blocks.ensureKeys(b.ents); const m = CAD.Hatch.byKey(b.ents), seen = new Map();
      const get = (h) => { const L = b._h.get(h), x = L && L.length === 1 ? L[0] : null; return x ? m.get(x.bk) || null : null; };
      for (const e of b.ents) if (e.type === 'hatch') linkHatch(e, get, () => m, doc, seen);
    }
  }
  /** HATCH (R2000+) → mặt cắt */
  function convertHatch(rec, o, ctx) {
    const g = rec.g; let i = 0;
    const take = (code) => { while (i < g.length && g[i][0] !== code) i++; return i < g.length ? g[i++][1] : undefined; };
    const peekCode = () => (i < g.length ? g[i][0] : null);
    const pat = (gv(rec, 2, 'ANSI31') || 'ANSI31').trim().toUpperCase();
    const solid = pi(gv(rec, 70, '0')) === 1;
    const flip = ocsFlip(rec);
    const n = pi(take(91) || '0');
    const loops = [], role = [], natSrc = [], natExt = []; // liên kết gốc: handle đối tượng nguồn của từng vòng
    const assocFlag = pi(gv(rec, 71, '0')) === 1;
    const arcEdge = (c, r, s, e, ccw, outPts) => {
      let S = s, Eend = e; if (!ccw) { S = -s; Eend = -e; }
      let sw = ccw ? G.normAng(G.rad(Eend - S)) : G.normAng(G.rad(S - Eend)); if (sw < 1e-9) sw = G.TAU;
      const nseg = Math.max(1, Math.ceil(sw / (Math.PI / 2))); const b = Math.tan(sw / nseg / 4) * (ccw ? 1 : -1);
      for (let k = 0; k < nseg; k++) { const a = G.rad(S) + (ccw ? 1 : -1) * sw * k / nseg; const q = G.polar(c, a, r); outPts.push({ x: q.x, y: q.y, b }); }
    };
    for (let pIdx = 0; pIdx < n && i < g.length; pIdx++) {
      const flags = pi(take(92) || '0'); const loop = [];
      if (flags & 2) {
        const hasB = pi(take(72) || '0'); take(73); const nv = pi(take(93) || '0');
        for (let k = 0; k < nv; k++) { const x = +take(10), y = +take(20); let b = 0; if (hasB && peekCode() === 42) b = +g[i++][1]; loop.push({ x, y, b }); }
      } else {
        const ne = pi(take(93) || '0');
        for (let k = 0; k < ne; k++) {
          const t = pi(take(72) || '0');
          if (t === 1) { const x = +take(10), y = +take(20); const x1 = +take(11), y1 = +take(21); loop.push({ x, y, b: 0 }); if (ne === 1) loop.push({ x: x1, y: y1, b: 0 }); } // vòng chỉ một đoạn: giữ cả điểm cuối (diện tích 0, AutoCAD không tô)
          else if (t === 2) { const c = { x: +take(10), y: +take(20) }; const r = +take(40), s = +take(50), e = +take(51); const ccw = pi(take(73) ?? '1') !== 0; arcEdge(c, r, s, e, ccw, loop); }
          else if (t === 3) {
            const c = { x: +take(10), y: +take(20) }, mj = { x: +take(11), y: +take(21) }; const ratio = +take(40); let s = +take(50), e = +take(51); const ccw = pi(take(73) ?? '1') !== 0;
            if (!ccw) { s = -s; e = -e; }
            let sw = ccw ? G.normAng(G.rad(e - s)) : -G.normAng(G.rad(s - e)); if (Math.abs(sw) < 1e-9) sw = G.TAU;
            const a = G.len(mj), rt = Math.atan2(mj.y, mj.x);
            for (let k = 0; k < 32; k++) { const tt = G.rad(s) + sw * k / 32; const q = G.rot({ x: c.x + a * Math.cos(tt), y: c.y + a * ratio * Math.sin(tt) }, c, rt); loop.push({ x: q.x, y: q.y, b: 0 }); }
          } else if (t === 4) {
            const deg = pi(take(94) ?? '3'); const rational = pi(take(73) || '0'); take(74);
            const nk = pi(take(95) || '0'), nc = pi(take(96) || '0');
            const knots = []; for (let q = 0; q < nk; q++) knots.push(+take(40));
            const ctrl = []; for (let q = 0; q < nc; q++) { ctrl.push({ x: +take(10), y: +take(20) }); if (rational && peekCode() === 42) i++; }
            let fit = [];
            if (peekCode() === 97) { const nf = pi(g[i++][1]); for (let q = 0; q < nf; q++) fit.push({ x: +take(11), y: +take(21) }); }
            const pts = fit.length >= 2 ? fit : bspline(ctrl, knots, deg);
            for (let q = 0; q < pts.length - 1; q++) loop.push({ x: pts[q].x, y: pts[q].y, b: 0 });
          }
        }
      }
      const nsrc = pi(take(97) || '0'); const hs = []; for (let k = 0; k < nsrc; k++) { const v = take(330); if (v != null) hs.push(String(v).trim().toUpperCase()); }
      if (loop.length >= 2) { loops.push(flip ? loop.map((p) => ({ x: -p.x, y: p.y, b: -p.b })) : loop); natSrc.push(hs); natExt.push(!!(flags & 1)); role.push(flags & 8 ? 8 | (flags & 1) : flags & 1 ? 1 : flags & 16 ? 16 : 0); }
    }
    if (!loops.length) { ctx.unsupported['HATCH (rỗng)'] = (ctx.unsupported['HATCH (rỗng)'] || 0) + 1; return []; }
    const scale = gn(rec, 41, 1) || 1, ang = gn(rec, 52, 0) * D2R;
    { const k = g.findIndex((x, q) => q >= i && x[0] === 75), st = k >= 0 ? pi(g[k][1]) : 0; // kiểu đảo + vai trò vòng (thiếu cờ đảo ngoài cùng: tính theo bậc lồng nhau)
      if (st === 1 || st === 2) o.isl = st; const known = o.isl && role.includes(1) && (st === 2 || loops.length === 1 || role.includes(16)); loops.forEach((l, q) => { if (role[q] & 8 || known) l[0].f = role[q]; }); }
    const h = Object.assign(o, { type: 'hatch', loops, pat: solid ? 'SOLID' : pat, scale, ang });
    if (assocFlag && ctx.depth === 0 && natSrc.some((x) => x.length)) { // điểm chọn (98) nằm sau các vòng
      const k = g.findIndex((x, q) => q >= i && x[0] === 98); const seeds = [];
      if (k >= 0) { const ns = pi(g[k][1]) || 0; let q = k + 1; for (let m = 0; m < ns; m++) { while (q < g.length && g[q][0] !== 10) q++; if (q + 1 >= g.length) break; seeds.push({ x: (flip ? -1 : 1) * +g[q][1], y: +g[q + 1][1] }); q += 2; } }
      h._natAssoc = { loopsH: natSrc, ext: natExt, seeds };
    }
    if (!solid) { const k = g.findIndex((x, q) => q >= i && x[0] === 76); if (k >= 0 && pi(g[k][1]) === 2) CAD.Hatch.setCst(h, !CAD.Hatch.isUser(pat)); } // mẫu Custom
    // Định nghĩa mẫu ghi trong HATCH (78 đường): AutoCAD vẽ theo định nghĩa này, kể cả khi trùng tên mẫu thư viện
    // (cùng tên ANSI34 nhưng acad.pat hệ inch dày gấp 25,4 lần acadiso.pat hệ mét)
    if (!solid) {
      let k = g.findIndex((x, q) => q >= i && x[0] === 78);
      if (k >= 0) {
        const nl = pi(g[k][1]) || 0; k++; const pdef = [];
        const nx = (code) => { while (k < g.length && g[k][0] !== code && g[k][0] < 1000) k++; return k < g.length && g[k][0] === code ? +g[k++][1] : NaN; };
        for (let q = 0; q < nl; q++) {
          const a = nx(53), bx = nx(43), by = nx(44), ox = nx(45), oy = nx(46); const nd = nx(79); if (![a, bx, by, ox, oy].every(isFinite)) break;
          const dashes = []; for (let d = 0; d < (nd || 0); d++) dashes.push(nx(49) / scale);
          const au = a * D2R; const u = { x: Math.cos(au), y: Math.sin(au) }, n = G.perp(u);
          const b = G.rot({ x: bx, y: by }, { x: 0, y: 0 }, -ang); const off = { x: ox, y: oy };
          pdef.push([+(a - ang / D2R).toFixed(8), b.x / scale, b.y / scale, G.dot(off, u) / scale, G.dot(off, n) / scale, ...dashes]);
        }
        if (pdef.length) { h.pdef = pdef; const q = CAD.Hatch.splitOrigin(pat, pdef, scale, ang); if (q) { h.org = q.org; h.pdef = q.pdef; } }
      }
    }
    { const k = g.findIndex((x) => x[0] === 1001 && String(x[1]).trim() === 'HATCHBACKGROUNDCOLOR'); if (k >= 0 && g[k + 1] && g[k + 1][0] === 1071) CAD.Hatch.setBg(h, CAD.Hatch.bgIn(+g[k + 1][1])); } // màu nền của mẫu
    // Tô chuyển màu (gradient)
    if (pi(gv(rec, 450, '0')) === 1) {
      const cols = g.filter((x) => x[0] === 421).map((x) => '#' + (pi(x[1]) >>> 0 & 0xffffff).toString(16).padStart(6, '0'));
      const tint = gn(rec, 462, 0); const c1 = cols[0] || '#0000ff';
      const c2 = cols[1] || (pi(gv(rec, 452, '0')) === 1 ? (tint >= 0.5 ? CAD.Hatch.mix(c1, '#ffffff', (tint - 0.5) * 2) : CAD.Hatch.mix(c1, '#000000', (0.5 - tint) * 2)) : '#ffff00');
      h.pat = 'SOLID'; h.grad = { name: String(gv(rec, 470, 'LINEAR') || 'LINEAR').trim().toUpperCase(), c1, c2, shift: gn(rec, 461, 0) };
      if (pi(gv(rec, 452, '0')) === 1) { h.grad.one = true; h.grad.tint = Math.min(1, Math.max(0, tint)); } // gradient một màu
      h.ang = gn(rec, 460, 0);
    }
    if (flip) CAD.Hatch.mirrorPattern(h, [-1, 0, 0, 1, 0, 0], true); // pháp tuyến ngược: mẫu ở toạ độ đối tượng, hiện soi gương
    // Thông tin riêng của CADIQQ (mẫu .pat, gradient, liên kết)
    const xs = xdata(rec, 'CADIQQ');
    if (xs) { try { const j = JSON.parse(xs); if (j.t === 'hx') { if (j.pdef) h.pdef = j.pdef; if (j.grad) h.grad = j.grad; CAD.Hatch.cstFrom(h, j); if (j.assoc && ctx.depth === 0) { h._assocH = j.assoc; h._assocF = assocFlag; } } } catch (err) { /* bỏ qua */ } }
    return [h];
  }
  function expandBlock(blk, m, parent, ctx, depth) {
    const act = ctx.act || (ctx.act = new Set()); if (depth > 12 || act.has(blk)) return []; // act: khối đang bung (tệp hỏng: khối *D chứa kích thước dùng chính nó)
    const out = [];
    const saveDepth = ctx.depth; ctx.depth = depth + 1; act.add(blk);
    try { for (const r of blk.entities) {
      for (const e of convert(r, ctx)) {
        if (e.layer === '0') e.layer = parent.layer;
        if (e.color === 'BYBLOCK') e.color = parent.color; if (e.tr === 'BYBLOCK') e.tr = parent.tr; if (e.pst === 'BYBLOCK') { if (parent.pst) e.pst = parent.pst; else delete e.pst; }
        if (e.lt === 'BYLAYER' && parent.lt !== 'BYLAYER' && e.layer === parent.layer) e.lt = parent.lt;
        E.transform(e, m);
        out.push(e);
      }
    } } finally { ctx.depth = saveDepth; act.delete(blk); }
    return out;
  }

  /** Đọc DXF vào Doc. Trả về thống kê */
  /** opts.progress(phần 0..1, giai đoạn 'read' | 'convert') — gọi thưa, dùng cho luồng nền */
  /** DWG/DXF ≤ 2007: định nghĩa khối động lưu thành khối vô danh *U… (tên thật ở EED AcDbDynamicBlockTrueName) → về tên thật */
  function trueNames(r) {
    const T = r.trueNames; if (!T) return;
    const ren = new Map(); const taken = new Set(Object.keys(r.blocks));
    for (const [k, tn] of Object.entries(T)) { const K = String(k).toUpperCase(), N = String(tn).trim(); if (!N || !r.blocks[K] || taken.has(N.toUpperCase())) continue; ren.set(K, N); taken.add(N.toUpperCase()); }
    if (!ren.size) return;
    const nb = {}; for (const [k, b] of Object.entries(r.blocks)) { const n = ren.get(k); if (n) { b.name = n; nb[n.toUpperCase()] = b; } else nb[k] = b; } r.blocks = nb;
    for (const h of Object.keys(r.blockRecords || {})) { const n = ren.get(r.blockRecords[h]); if (n) r.blockRecords[h] = n.toUpperCase(); }
    const fix = (L) => { for (const rec of L || []) if (rec.e) { const n = rec.type === 'INSERT' && ren.get(rec.e.name.toUpperCase()); if (n) rec.e.name = n; } else if (rec.type === 'INSERT') for (const q of rec.g) if (q[0] === 2) { const n = ren.get(String(q[1]).trim().toUpperCase()); if (n) q[1] = n; break; } };
    fix(r.entities); for (const b of Object.values(r.blocks)) fix(b.entities);
  }
  /** Tên thật của layer, khối, kiểu đường trong DXF R12 do CADIQQ ghi (chú thích 999 đầu tệp) */
  function r12Names(s) {
    if (!/^\s*999\r?\n\|CADIQQ_NAMES /.test(s.slice(0, 40))) return null; let t = ''; const re = /\s*999\r?\n\|([^\r\n]*)\|\r?\n/y; for (let m; (m = re.exec(s));) t += m[1];
    try { const N = JSON.parse(t.slice(13)), o = {}; for (const k of 'LBT') if (Array.isArray(N[k])) o[k] = N[k].filter((x) => Array.isArray(x) && x.length === 2).map((x) => x.map(String)); return o; } catch (e) { return null; }
  }
  function r12Restore(doc, N) {
    const M = (k) => new Map((N[k] || []).map(([n, s]) => [s.toUpperCase(), n])), L = M('L'), B = M('B'), T = M('T'), g = (m, n) => m.get(String(n).toUpperCase()) || n;
    for (const l of doc.layers) { l.name = g(L, l.name); l.lt = g(T, l.lt); } doc.curLayer = g(L, doc.curLayer); doc.curLt = g(T, doc.curLt);
    const ent = (e) => { if (e.layer) e.layer = g(L, e.layer); if (e.lt) e.lt = g(T, e.lt); if (e.type === 'insert' && e.name) e.name = g(B, e.name); for (const q of ['frz']) if (Array.isArray(e[q])) e[q] = e[q].map((n) => g(L, n)); };
    for (const list of [doc.model, ...doc.layouts.map((l) => l.ents), ...Object.values(doc.blocks).map((b) => b.ents)]) for (const e of list) ent(e);
    for (const [s, n] of B) { const b = doc.blocks[s], u = n.toUpperCase(); if (b && !doc.blocks[u]) { delete doc.blocks[s]; b.name = n; doc.blocks[u] = b; } }
  }
  function load(doc, input, opts) {
    const prog = opts && opts.progress, ents = CAD.DXF.ENT_RS !== false; // ENT_RS = false: JS dựng mọi đối tượng (kiểm thử, đối chiếu)
    const u8 = typeof input === 'string' ? null : (input instanceof Uint8Array ? input : new Uint8Array(input));
    const dwg = !!(u8 && CAD.DWG && CAD.DWG.isDwg(u8)); // DWG: đọc bằng bộ đọc riêng, cùng cấu trúc bản ghi với DXF
    const r = dwg ? CAD.DWG.parse(u8, prog, { ents }) : parse(input, prog, { ents });
    const r12N = dwg ? null : r12Names(u8 ? new TextDecoder('latin1').decode(u8.subarray(0, 1 << 20)) : input); if (r12N && r12N.T) for (const [n, s] of r12N.T) if (r.ltypes[s] && !r.ltypes[n]) { r.ltypes[n] = r.ltypes[s]; delete r.ltypes[s]; } if (r12N && r12N.T) r.r12T = new Set(r12N.T.map((x) => x[1].toUpperCase()));
    trueNames(r); const named = !!(r.header && r.header.$PSTYLEMODE && pi(r.header.$PSTYLEMODE[290]) === 0); PSN = named ? r.psNames || {} : null;
    if (prog) prog(0.35, 'convert');
    const acisSrc = () => { // kho ACIS (chỉ dựng khi gặp REGION)
      if (!CAD.ACIS) return new Map();
      if (dwg) return CAD.ACIS.fromAcDs(r.acds); // kho của DWG 2013+: bộ đọc Rust trả kèm
      if (typeof input === 'string') return CAD.ACIS.fromDxfText(input);
      const n = u8.length; let at = -1; // tìm "ACDSDATA" trong byte, giải mã từ đó (dữ liệu hex ASCII)
      for (let i = 0; i + 8 <= n && at < 0; i++) if (u8[i] === 0x41 && u8[i + 1] === 0x43 && u8[i + 2] === 0x44 && u8[i + 3] === 0x53 && u8[i + 4] === 0x44 && u8[i + 5] === 0x41 && u8[i + 6] === 0x54 && u8[i + 7] === 0x41) at = i;
      return at < 0 ? new Map() : CAD.ACIS.fromDxfText(new TextDecoder('latin1').decode(u8.subarray(at)));
    };
    const visKeep = new Set(); for (const vp of r.visParams || []) { for (const hh of vp.all) visKeep.add(hh); for (const st of vp.states) for (const hh of st.vis) visKeep.add(hh); }
    const ctx = { r, visKeep: visKeep.size ? visKeep : null, visOff: new Set(), doc, blocks: r.blocks, unsupported: r.unsupported, styles: r.styles || {}, depth: 0, acisSrc, usedByHatch: new Set(), dimtxt: r.header && r.header.$DIMTXT ? pf(r.header.$DIMTXT[40]) || 2.5 : 2.5 };
    for (const o of r.tblObjs || []) if (o.type === 'STYLE') { const g = (pi(gv(o, 71, '0')) || 0) & 6; if (g) (ctx.sgen = ctx.sgen || new Map()).set((gv(o, 2, '') || '').trim().toUpperCase(), g); } // kiểu chữ soi gương, lộn ngược
    { const dn = (r.tblObjs || []).filter((o) => o.type === 'DIMSTYLE').map((o) => (gv(o, 2, '') || '').trim()).filter(Boolean); if (dn.length > 1) ctx.dimNames = new Map(dn.map((n) => [n.toUpperCase(), n])); }
    for (const q of r.tblObjs || []) if (q.type === 'PDFDEFINITION') (ctx.pdfs = ctx.pdfs || new Map()).set(String(gv(q, 5, '')).trim().toUpperCase(), { path: String(gv(q, 1, '')).trim(), pg: String(gv(q, 2, '1')).trim() || '1', ul: q.g.some((x) => x[0] === 1000 && String(x[1]).trim().toUpperCase() === 'NOLOAD') });
    for (const q of r.tblObjs || []) if (q.type === 'IMAGEDEF' && CAD.Image) (ctx.imgs = ctx.imgs || new Map()).set(String(gv(q, 5, '')).trim().toUpperCase(), CAD.Image.defOf(q.g));
    if (r.entities.some((x) => x.type === 'LEADER') || Object.values(r.blocks).some((b) => b && b.entities && b.entities.some((x) => x.type === 'LEADER'))) ctx.annE = new Map();
    if (r.entities.some(isCols) || Object.values(r.blocks).some((b) => b && b.entities && b.entities.some(isCols))) { ctx.annE = ctx.annE || new Map(); ctx.mcols = true; }
    try { ctx.clips = readClips(r.dynObjs); } catch (err) { console.warn('XCLIP:', err); }
    doc.reset();
    doc.layers = []; KP = CAD.Keep.load(doc, r); // biến, thuộc tính tệp, vật liệu, kiểu hiển thị: giữ nguyên để ghi lại
    const layerByH = new Map(); for (const l of r.layers) if (l._h) { layerByH.set(l._h, l.name); delete l._h; }
    const vpOv = []; for (const l of r.layers) if (l.vpov) { vpOv.push({ name: l.name, ov: l.vpov }); delete l.vpov; } // ghi đè theo khung nhìn: gắn vào khung nhìn sau khi đọc layout
    ctx.layerByH = layerByH; const TB = CAD.Tbl.read(r); let FX = CAD.Keep.xread(r); if (TB) { if (!FX) FX = { of: () => null, refs: new Set() }; for (const q of TB.refs) FX.refs.add(q); } const XJ = CAD.Keep.xkread(r); if (XJ) { if (!FX) FX = { of: () => null, refs: new Set() }; for (const q of XJ.refs) FX.refs.add(q); } const fx = (hh, e) => { const x = FX && FX.of(hh); if (x && e) e.xd = x; if (XJ && e) { const k = XJ.of.get(hh); if (k) e.xk = k; } if (TB) CAD.Tbl.attach(TB, hh, e); }; // XDATA của phần mềm khác
    if (FX) { const by = new Map(r.layers.map((l) => [l.name, l])); for (const [hh, n] of layerByH) fx(hh, by.get(n)); }
    for (const l of r.layers) { if (l.ps) { if (named) l.pst = l.ps; delete l.ps; } if (l.mat) { const n = KP.mat.get(String(l.mat).trim().toUpperCase()); if (n) l.mat = n; else delete l.mat; } if (!doc.layer(l.name)) doc.layers.push(l); }
    if (!doc.layer('0')) doc.layers.unshift({ name: '0', color: 7, lt: 'CONTINUOUS', lw: -3, on: true, frozen: false, locked: false, plot: true }); { const l = doc.layer('Defpoints'); if (l) l.plot = false; } // R12 không có cờ in: AutoCAD không bao giờ in layer này
    for (const name of Object.keys(r.ltypes)) if (!CAD.LINETYPES[name] && r.ltypes[name].length) CAD.LINETYPES[name] = { desc: name, pat: r.ltypes[name] };
    const h = r.header;
    if (named) { const t = h.$CEPSNTYPE ? pi(h.$CEPSNTYPE[380]) : 0, n = t === 1 ? 'BYBLOCK' : t === 2 ? 'Normal' : t === 3 && h.$CEPSNID ? PSN[String(h.$CEPSNID[390]).trim().toUpperCase()] : null; doc.pst = n ? { cur: n } : {}; } else delete doc.pst; // bản vẽ dùng kiểu nét in theo tên (PSTYLEMODE = 0)
    if (h.$CLAYER && doc.layer(h.$CLAYER[8])) doc.curLayer = doc.layer(h.$CLAYER[8]).name;
    if (h.$INSBASE && (pf(h.$INSBASE[10]) || pf(h.$INSBASE[20]))) doc.insBase = { x: pf(h.$INSBASE[10]) || 0, y: pf(h.$INSBASE[20]) || 0 }; else delete doc.insBase; // gốc chèn khi làm tham chiếu ngoài
    { const u = h.$INSUNITS ? pi(h.$INSUNITS[70]) : 4; if (CAD.Units.valid(u) && u !== 4) doc.units = u; else delete doc.units; }
    if (h.$LTSCALE) doc.ltscale = pf(h.$LTSCALE[40]) || 1;
    doc.wipeFrame = h.$WIPEOUTFRAME ? pi(h.$WIPEOUTFRAME[70]) || 0 : 1; // khung vùng che: 0 ẩn, 1 hiện và in, 2 hiện nhưng không in
    { const f = h.$IMAGEFRAME_ ? pi(h.$IMAGEFRAME_[70]) : h.$PDFFRAME ? pi(h.$PDFFRAME[1]) : 1; if (f === 0 || f === 2) doc.imageFrame = f; else delete doc.imageFrame; }
    { const xf = h.$XCLIPFRAME ? pi(h.$XCLIPFRAME[280] ?? h.$XCLIPFRAME[290]) : 2; if (xf === 0 || xf === 1) doc.xclipFrame = xf; else delete doc.xclipFrame; }
    if (h.$FILLMODE && pi(h.$FILLMODE[70]) === 0) doc.fillmode = 0; else delete doc.fillmode; if (h.$SPLFRAME && pi(h.$SPLFRAME[70]) === 1) doc.splframe = 1; else delete doc.splframe; if (h.$MIRRTEXT && pi(h.$MIRRTEXT[70]) === 1) doc.mirrtext = 1; else delete doc.mirrtext; if (h.$MIRRHATCH && pi(h.$MIRRHATCH[1]) === 1) doc.mirrhatch = 1; else delete doc.mirrhatch;
    { const m = /^\s*([-+.\deE]+)\s*;\s*([-+.\deE]+)/.exec(String((h.$HPORIGIN && h.$HPORIGIN[1]) || '')), x = m ? +m[1] : 0, y = m ? +m[2] : 0; if (isFinite(x) && isFinite(y) && (x || y)) doc.hpOrg = { x, y }; else delete doc.hpOrg; } // gốc mẫu tô mặc định của bản vẽ
    if (h.$ATTMODE) { const am = pi(h.$ATTMODE[70]); if (am === 0) doc.attMode = 'OFF'; else if (am === 2) doc.attMode = 'ON'; else delete doc.attMode; }
    if (h.$DIMSCALE) doc.dimStyle.dimscale = pf(h.$DIMSCALE[40]) || 1;
    if (h.$DIMTXT) doc.dimStyle.dimtxt = pf(h.$DIMTXT[40]) || 2.5;
    if (h.$DIMASZ) doc.dimStyle.dimasz = pf(h.$DIMASZ[40]) || 2.5;
    for (const k of ['dimexo', 'dimexe', 'dimgap']) { const v = h['$' + k.toUpperCase()]; if (v && isFinite(pf(v[40]))) doc.dimStyle[k] = pf(v[40]); }
    if (h.$DIMDEC) doc.dimStyle.dimdec = pi(h.$DIMDEC[70]);
    for (const k of DFIT) { const v = h['$' + k.toUpperCase()]; if (v && DREAL[k]) { if (isFinite(pf(v[40]))) doc.dimStyle[k] = pf(v[40]); } else if (v && isFinite(pi(v[70]))) doc.dimStyle[k] = pi(v[70]); }
    if (h.$DIMTSZ && pf(h.$DIMTSZ[40]) > 0) { doc.dimStyle.dimblk = 'tick'; doc.dimStyle.dimtsz = pf(h.$DIMTSZ[40]); }
    if (h.$TEXTSIZE) doc.textH = pf(h.$TEXTSIZE[40]) || 2.5;
    // Định nghĩa khối (bỏ qua không gian mô hình/giấy và khối kích thước *D)
    for (const [k, b] of Object.entries(r.blocks)) {
      if (/^\*(MODEL|PAPER)_SPACE/i.test(k) || /^\*D\d/i.test(k)) continue;
      const ents = [], inv = []; const byRec = []; const byHandle = new Map(), hidden = new Map(), vids = new Map(); let dynDef = null, dynParts = null;
      for (const rec of b.entities) {
        const xs = rec.type === 'POINT' && !rec.e ? xdata(rec, 'CADIQQ') : null;
        if (xs && /"t":"dyndef"/.test(xs)) { try { dynDef = JSON.parse(xs); } catch (e) { dynDef = null; } continue; } // định nghĩa khối động của CADIQQ
        if (xs && /"t":"dyndefp"/.test(xs)) { try { const q = JSON.parse(xs); (dynParts = dynParts || [])[q.i] = q.s; if (dynParts.filter((x) => x != null).length === q.n) dynDef = JSON.parse(dynParts.join('')); } catch (e) { /* bỏ qua */ } continue; } // (chia nhiều phần)
        const got = []; for (const e of convert(rec, ctx, true)) { if (e.type === 'pline' && e.pts.length < 2) continue; ents.push(e); got.push(e); }
        if (!got.length) for (const e of hiddenOf(rec, ctx)) { if (FX) fx(handleOf(rec), e); inv.push(e); }
        if (rec.e) { if (got.length === 1 && rec.et >= 0) got[0].et = rec.et; } else if (got.length === 1) { const i = rec.g.findIndex((q) => q[0] === 1001 && q[1] === 'AcDbBlockRepETag'), q = i < 0 ? null : rec.g.slice(i + 1, i + 4).find((x) => x[0] === 1071); if (q && pi(q[1]) >= 0) got[0].et = pi(q[1]); } // số của đối tượng trong khối động
        byRec.push(got); const H = handleOf(rec); if (H) { if (FX) fx(H, got[0]); byHandle.set(H, got); if (!got.length && !rec.e && (pi(gv(rec, 60, '0')) === 1 || isCdim(rec))) hidden.set(H, rec); if (rec.type === 'LWPOLYLINE' && got.length === 1) { const q = vidsOf(rec, got[0]); if (q) vids.set(H, q); } }
      }
      const blk = doc.blocks[k] = { name: b.name, base: b.base, ents }; { const x = r.xrefs && r.xrefs[k]; if (x) { blk.xref = { path: x.slice(2), ov: /o/i.test(x[0]) }; if (/[ao]/.test(x[0])) Object.assign(blk.xref, { ul: 1, st: 'off' }); } } // tham chiếu ngoài
      { const u = pi((r.bunits || {})[k]); if (u > 0 && CAD.Units.valid(u)) CAD.Units.stamp(doc, blk, u); } // đơn vị riêng của khối
      if (inv.length) blk._ivl = inv; if (hidden.size) blk._hid = hidden; if (vids.size) blk._vid = vids;
      if (dynDef && dynDef.dyn) { // khoá đối tượng theo thứ tự bản ghi
        for (const [key, start, cnt] of dynDef.map || []) for (let q = start; q < start + (cnt || 1); q++) for (const e of byRec[q] || []) e.bk = key;
        blk.dyn = dynDef.dyn; if (Array.isArray(dynDef.cons) && dynDef.cons.length) blk.cons = dynDef.cons; if (blk.cons && Array.isArray(dynDef.cg) && dynDef.cg.length) blk.cg = dynDef.cg; blk._own = true; (ctx.ownNm || (ctx.ownNm = new Map())).set(k, dynDef.nm || null); // định nghĩa của CADIQQ: bỏ qua đồ thị AutoCAD ghi kèm
      }
      blk._h = byHandle;
    }
    // Khối động AutoCAD: trạng thái hiển thị (BLOCKVISIBILITYPARAMETER) → danh sách ẩn theo trạng thái
    for (const vp of r.visParams) {
      if (!vp.states.length) continue;
      const any = vp.all[0] || (vp.states.find((x) => x.vis.length) || { vis: [] }).vis[0]; if (!any) continue;
      const blk = Object.values(doc.blocks).find((b) => b._h && b._h.has(any)); if (!blk || blk._own) continue;
      const all = vp.all.length ? vp.all : [...new Set(vp.states.flatMap((x) => x.vis))];
      for (const hh of all) for (const e of blk._h.get(hh) || []) e.bk = 'h' + hh;
      const V = { name: vp.name || 'Visibility1', states: vp.states.map((st) => { const v = new Set(st.vis); return { name: st.name, hide: all.filter((hh) => !v.has(hh)).map((hh) => 'h' + hh) }; }) };
      // trạng thái hiện hành của định nghĩa: trùng tập đối tượng đang ẩn (mã 60) → mặc định cho tham chiếu không có giá trị riêng
      const off = all.filter((hh) => ctx.visOff.has(hh)).sort().join(','); const cur = V.states.find((st) => st.hide.map((k) => k.slice(1)).sort().join(',') === off); if (cur && cur !== V.states[0]) V.def = cur.name;
      blk.dyn = Object.assign(blk.dyn || {}, { vis: V });
    }
    { const hOf = new Map(); for (const [k, b] of Object.entries(doc.blocks)) if (b._h) hOf.set(k, b._h); try { ctx.acadDyn = acadDynBuild(r, doc, hOf); } catch (err) { ctx.acadDyn = null; console.warn('khối động AutoCAD:', err); } }
    if ((r.dynObjs || []).some((o) => o.type === 'ACDBASSOC2DCONSTRAINTGROUP' || o.type === 'BLOCKPROPERTIESTABLE')) try { loadBlockCons(doc, r); } catch (err) { console.warn('ràng buộc trong khối:', err); }
    const consKid = new Map(), consKidV = new Map(); if ((r.dynObjs || []).some((o) => o.type === 'ACDBASSOCGEOMDEPENDENCY' && o.g.some((q) => q[0] === 332))) for (const [k, b] of Object.entries(doc.blocks)) { for (const [h, L] of b._h || []) if (L.length === 1) consKid.set(h, [k, L[0]]); for (const [h, v] of b._vid || []) consKidV.set(h, v); } // đối tượng trong khối mà ràng buộc ngoài khối trỏ tới
    linkBlockHatches(doc);
    for (const b of Object.values(doc.blocks)) { if (b._ivl && (b.dyn || b.xg || b.cons || b.xref)) delete b._ivl; /* khối động: đối tượng ẩn đi theo đồ thị của khối */ if (b._cn && b.dyn && !(b.dyn.cp)) { delete b.dyn.ag; delete b.dyn.lookup; delete b.dyn.lookups; if (!Object.keys(b.dyn).length) delete b.dyn; } delete b._cn; delete b._h; delete b._own; delete b._hid; delete b._vid; if (b.xg) b.xg.sig = CAD.Blocks.geomSig(b); }
    if (ctx.ownNm) ctx.ownDyn = ownDynBuild(r, doc, ctx.ownNm);
    // Khối vô danh là hình thể hiện của khối động AutoCAD (*U…): ghi tên khối gốc
    for (const [k, hh] of Object.entries(r.blockReps)) { const src = r.blockRecords[hh]; if (src && doc.blocks[k] && src !== k) doc.blocks[k].dynOf = (r.blocks[src] && r.blocks[src].name) || src; }
    const nCons = (r.dynObjs || []).some((o) => o.type === 'ACDBASSOC2DCONSTRAINTGROUP' || o.type === 'ACDBASSOCVARIABLE'), consVid = consKidV; const noteVid = (rec, e) => { const q = vidsOf(rec, e); if (q) consVid.set(e, q); }; // mã đỉnh: ràng buộc hình học trỏ tới cạnh đa tuyến
    const LY = CAD.Layout, PS = CAD.PageSetup;
    const loInfo = {}; // tên khối không gian giấy → đối tượng LAYOUT
    for (const lo of r.layoutObjs) { const bn = r.blockRecords[lo.br]; if (lo.tab !== -1 && bn && /^\*PAPER_SPACE/.test(bn)) loInfo[bn] = lo; }
    const loSize = (lo) => (lo && lo.w > 0 && lo.h > 0 ? (lo.rot === 1 || lo.rot === 3 ? { w: lo.h, h: lo.w } : { w: lo.w, h: lo.h }) : null);
    /** Bản vẽ mở ở trang in: đưa tờ giấy, đối tượng trên giấy và khung nhìn sang trước (chuyển thử, sẽ chuyển lại khi dựng layout). false: không có gì để hiện */
    const peekPaper = () => {
      const lo = loInfo['*PAPER_SPACE'], recs = r.entities.filter((q) => onPaper(q) && !(q.type === 'VIEWPORT' && pi(gv(q, 69, '0')) === 1)), sz = loSize(lo); if (!recs.length || !sz) return false;
      const un = Object.assign({}, ctx.unsupported), had = new Set(Object.keys(doc.blocks)), L = [];
      try {
      for (const q of recs) for (const e of convert(q, ctx)) { if (e._frzH && !e.frz) e.frz = e._frzH.map((z) => ctx.layerByH.get(z)).filter(Boolean); L.push(e); }
      let b = G.bboxEmpty(); for (const e of L) if (e.type !== 'insert' && e.type !== 'dim') b = G.bboxUnion(b, E.bbox(e, doc));
      const S = { w: sz.w, h: sz.h }; if (lo.ps) Object.assign(S, LY.sheetFromPlot(lo.ps, sz.w, sz.h, lo.rot || 0, G.bboxValid(b) ? b : null)); peek.paper(LY.sheet(S), L); return true;
      } finally { for (const k of Object.keys(ctx.unsupported)) if (k in un) ctx.unsupported[k] = un[k]; else delete ctx.unsupported[k]; for (const k of Object.keys(doc.blocks)) if (!had.has(k)) delete doc.blocks[k]; ctx.nU = 0; } // chuyển thử không để lại gì (khối ẩn *U, số đếm)
    };
    let count = 0; const paperRecs = []; const hmap = new Map(); let ri = 0; const nrec = r.entities.length; let peek = (opts && opts.peek) || null; // hiện dần trong lúc đọc
    const ahead = (opts && opts.ahead) || null; // gửi dần đối tượng đã chuyển xong cho luồng chính
    if ((peek && peek.styles) || ahead) { const { ts } = textStyles(r.tblObjs || []); if (peek && peek.styles) peek.styles(ts); if (ahead) ahead.styles(ts); }
    if (peek && h.$TILEMODE && pi(h.$TILEMODE[70]) === 0) try { if (!peekPaper()) peek = null; } catch (err) { peek = null; }
    const invM = [], ihm = new Map(), hide = (rec, L, A) => { const hh = handleOf(rec); let n = 0; for (const e of hiddenOf(rec, ctx)) { if (e.color === 'BYBLOCK') e.color = 7; { const p = A[A.length - 1]; e.zp = p ? p.id : 0; } e.id = doc.nextId++; if (hh && !n++) { ihm.set(hh, e); fx(hh, e); } L.push(e); } }; // đối tượng ẩn; zp: đối tượng đứng ngay trước nó trong thứ tự vẽ
    for (const rec of r.entities) {
      if (prog && (++ri & 0x3fff) === 0) prog(0.35 + 0.55 * ri / nrec, 'convert');
      if (onPaper(rec)) { paperRecs.push(rec); continue; }
      let first = true; const hh = handleOf(rec);
      for (const e of convert(rec, ctx, true)) {
        if (e.color === 'BYBLOCK') e.color = 7;
        if (e.type === 'pline' && e.pts.length < 2) continue;
        doc.add(e, true); count++; if (peek) peek.add(e);
        if (first && hh) { hmap.set(hh, e); first = false; if (FX) fx(hh, e); if (nCons && rec.type === 'LWPOLYLINE') noteVid(rec, e); }
        if (ahead) ahead.add(e);
      }
      if (first) hide(rec, invM, doc.model);
    }
    // Không gian giấy → layout
    { const ms = r.layoutObjs.find((x) => x.tab !== -1 && /^MODEL$/i.test(x.name)), S = PS.from(ms); let q = plotOf(ms); if (!PS.blank(S) && S.w > 0 && S.h > 0 && !(S.dev === PS.NONE && S.t === 0 && !S.n)) q = Object.assign(q || {}, { plot: PS.strip(S) }); if (q) doc.msPlot = q; else delete doc.msPlot; }
    CAD.Views.load(doc, r.tblObjs, KP.uc); // khung nhìn đặt tên
    { const N = r.layoutObjs.filter((x) => x.tab === -1).map((x) => PS.from(x)).filter((S) => S && S.n); if (N.length) doc.pageSetups = N; else delete doc.pageSetups; } // thiết lập trang có tên
    const makeLayout = (recs, name, size, lo) => {
      const ents = [], inv = [];
      for (const rec of recs) { let first = true; const hh = handleOf(rec); for (const e of convert(rec, ctx, true)) { if (e.color === 'BYBLOCK') e.color = 7; if (e.type === 'pline' && e.pts.length < 2) continue; ents.push(e); if (first && hh) { hmap.set(hh, e); first = false; if (FX) fx(hh, e); if (nCons && rec.type === 'LWPOLYLINE') noteVid(rec, e); } } if (first) hide(rec, inv, ents); }
      if (!ents.length && !inv.length) return;
      let W = size && size.w, H = size && size.h;
      if (!(W > 0 && H > 0)) { let b = G.bboxEmpty(); for (const e of ents) b = G.bboxUnion(b, E.bbox(e, doc)); W = G.bboxValid(b) ? b.maxx : 420; H = G.bboxValid(b) ? b.maxy : 297; }
      let paper = 'CUSTOM', orient = W >= H ? 'L' : 'P';
      for (const [k, [pw, ph]] of Object.entries(LY.PAPERS)) if (Math.abs(Math.max(W, H) - pw) < 2 && Math.abs(Math.min(W, H) - ph) < 2) { paper = k; [W, H] = orient === 'L' ? [pw, ph] : [ph, pw]; }
      const plS = PS.from(lo), own = !PS.blank(plS) && plS.w > 0 && plS.h > 0; // có thiết lập in thật: giữ đúng khổ giấy của tệp
      if (paper === 'CUSTOM' && own) paper = PS.paperKey(W, H) || 'CUSTOM'; else if (paper === 'CUSTOM') { const fit = Object.entries(LY.PAPERS).reverse().find(([, [pw, ph]]) => pw >= Math.max(W, H) - 1 && ph >= Math.min(W, H) - 1); if (fit) { paper = fit[0]; [W, H] = orient === 'L' ? fit[1] : [fit[1][1], fit[1][0]]; } }
      let nm = name; let k = 2; while (doc.layoutByName(nm)) nm = name + ' (' + (k++) + ')';
      const L = { name: nm, paper, orient, w: W, h: H, ents: [] }; doc.layouts.push(L); if (inv.length) L._ivl = inv;
      const pp = plotOf(lo); if (pp) { if (pp.ctb) L.ctb = pp.ctb; if (pp.pf != null) L.pf = pp.pf; }
      if (own) L.plot = PS.strip(plS);
      if (lo && lo.ps) { // giấy đặt theo thiết lập in (in theo cửa sổ / phạm vi...) như AutoCAD hiện
        let b = G.bboxEmpty(); for (const e of ents) b = G.bboxUnion(b, E.bbox(e, doc));
        const s = LY.sheetFromPlot(CAD.Views.win(doc, lo.ps, lo.plt && lo.plt[3]), W, H, lo.rot || 0, G.bboxValid(b) ? b : null); if (s) Object.assign(L, s);
      }
      doc.space = nm; for (const e of ents) { doc.add(e, true); count++; } doc.space = 'MODEL';
    };
    if (paperRecs.length) {
      ctx.paperVp = null;
      const recs = paperRecs.filter((rc) => !(rc.type === 'VIEWPORT' && (pi(gv(rc, 69, '0')) === 1)) || (convert(rc, ctx), false));
      const j = ctx.paperVp && ctx.paperVp.j;
      const li = loInfo['*PAPER_SPACE'];
      let size = loSize(li) || (j && j.w ? { w: j.w, h: j.h } : null);
      if (!size && h.$PLIMMAX) { const pw = pf(h.$PLIMMAX[10]), ph = pf(h.$PLIMMAX[20]); if (pw > 20 && ph > 20) size = { w: pw, h: ph }; }
      if (!size && ctx.paperVp && ctx.paperVp.w > 0) size = { w: ctx.paperVp.w, h: ctx.paperVp.h };
      makeLayout(recs, li && li.name ? li.name : j && j.name ? j.name : 'Layout1', size, li);
    }
    for (const [k, b] of Object.entries(r.blocks)) {
      if (!/^\*PAPER_SPACE\d+$/i.test(k) || !b.entities.length) continue;
      const li = loInfo[k];
      makeLayout(b.entities.filter((rc) => !(rc.type === 'VIEWPORT' && pi(gv(rc, 69, '0')) === 1)), li && li.name ? li.name : 'Layout' + (doc.layouts.length + 1), loSize(li), li);
    }
    // Thứ tự tab theo đối tượng LAYOUT
    const tabOf = (L) => { const o = r.layoutObjs.find((x) => x.tab !== -1 && x.name === L.name); return o ? o.tab : 1e9; };
    doc.layouts.sort((a, b) => tabOf(a) - tabOf(b));
    if (h.$TILEMODE && pi(h.$TILEMODE[70]) === 0 && doc.layouts.length) { const li = loInfo['*PAPER_SPACE']; const L = (li && doc.layoutByName(li.name)) || doc.layouts[0]; doc.space = L.name; }
    // Khung nhìn của AutoCAD: layer đóng băng (331/341 → tên layer), đường cắt đa giác (340 → đối tượng kín, đối tượng đó thành viền khung nhìn)
    for (const L of doc.layouts) {
      const drop = new Set();
      for (const v of L._ivl ? [...L.ents, ...L._ivl] : L.ents) {
        if (v.type !== 'vport') continue;
        if (v._frzH) { const names = v._frzH.map((x) => ctx.layerByH.get(x)).filter(Boolean); delete v._frzH; if (names.length && !v.frz) v.frz = [...new Set(names)]; }
        if (v._clipH) {
          const ce = hmap.get(v._clipH) || ihm.get(v._clipH); delete v._clipH;
          if (ce && (L.ents.includes(ce) || (L._ivl && L._ivl.includes(ce))) && !v.clip && !v.cut) { const pts = LY.clipFromEntity(ce, doc); if (pts) { v.clip = pts; drop.add(ce); } }
        }
      }
      if (drop.size) { L.ents = L.ents.filter((x) => !drop.has(x)); if (L._ivl) L._ivl = L._ivl.filter((x) => !drop.has(x)); }
    }
    // Ghi đè thuộc tính layer theo khung nhìn (AutoCAD VP Color / Linetype / Lineweight / Transparency) → vport.lov[LAYER]
    for (const l of vpOv) for (let i = 0; i + 2 < l.ov.length; i += 3) {
      const v = hmap.get(String(l.ov[i + 1]).trim().toUpperCase()); if (!v || v.type !== 'vport') continue;
      const lov = v.lov || (v.lov = {}); const o = lov[l.name] || (lov[l.name] = {}); const k = l.ov[i], val = l.ov[i + 2];
      if (k === 1) o.color = val; else if (k === 2) o.lt = String(val).toUpperCase(); else if (k === 3) o.lw = val; else if (k === 4) o.tr = val;
    }
    // Thuộc tính đã dời khỏi vị trí định nghĩa (kéo grip trong AutoCAD) → e.attPos (toạ độ khối)
    for (const list of [doc.model, ...doc.layouts.map((l) => l.ents)]) for (const e of list) {
      if (e.type !== 'insert' || !e._attW) continue; const W = e._attW; delete e._attW;
      const blk = doc.blocks[String(e.name).toUpperCase()]; if (!blk) continue; const inv = CAD.Blocks.minv(CAD.Blocks.insMatrix(e, blk)); if (!inv) continue;
      const defs = new Set();
      for (const a of CAD.Blocks.attDefs(blk)) {
        const k = CAD.Blocks.tagKey(a.tag); defs.add(k); if (a.constant || !W[k]) continue; let wp = W[k].p;
        const av = a.va || 0, gv0 = W[k].va || 0, wv = W[k].ml && gv0 === 1 && !av ? 0 : gv0; // MTEXT neo góc dưới: AutoCAD đặt sát chân chữ
        if (((W[k].ha || 0) !== (a.ha || 0) || wv !== av) && e.atts && e.atts[k]) { // căn lề khác định nghĩa (AutoCAD lưu lại chữ nhiều dòng theo góc trên trái): quy về căn lề của định nghĩa, chữ đứng yên
          const t = { type: 'text', p: wp, h: W[k].h, rot: W[k].rot || 0, text: e.atts[k], wf: W[k].wf, style: W[k].style, ...(W[k].sk ? { sk: W[k].sk } : null) }, c1 = E.textCorners({ ...t, ha: W[k].ha, va: wv })[0], c2 = E.textCorners({ ...t, ha: a.ha, va: a.va })[0]; wp = { x: wp.x + c1.x - c2.x, y: wp.y + c1.y - c2.y };
        }
        { const g = W[k], z = CAD.Blocks.attSpot(a, CAD.Blocks.attLocal(e, blk, { type: 'text', text: '', p: wp, h: g.h, rot: g.rot || 0, ...(g.sk ? { sk: g.sk } : null) }), 1e-4); if (z) (e.attPos || (e.attPos = {}))[k] = z; } // chỗ, hướng riêng
        { const g = W[k], t0 = CAD.E.unsk(CAD.E.place(CAD.Blocks.attAsText(a, ''), CAD.Blocks.insMatrix(e, blk))), fh = g.h / t0.h, fw = (g.wf || 1) / (t0.wf || 1), f = {}; if (fh > 0 && isFinite(fh) && Math.abs(fh - 1) > 1e-4) f.h = fh; if (!g.ml && !a.ml && fw > 0 && Math.abs(fw - 1) > 1e-4) f.wf = fw; const z = e.attPos && e.attPos[k], m = g.fit; if (m && z && Math.hypot(z.x - m[0], z.y - m[1]) < 1e-3 * (a.h || 2.5)) { f.at = { x: z.x, y: z.y }; f.was = m[2] && isFinite(m[2].x) && isFinite(m[2].y) ? m[2] : 0; } if (f.h || f.wf || f.at) (e.attFit || (e.attFit = {}))[k] = f; } // cỡ chữ riêng của tham chiếu
      }
      // ATTRIB không có ATTDEF tương ứng trong khối (khối đã định nghĩa lại…): AutoCAD vẫn hiện → giữ ở e.xatts (toạ độ khối)
      const sc = Math.abs(e.sy == null ? 1 : e.sy) || 1, UN = CAD.Curves.uneven(inv) || CAD.M.det(inv) < 0;
      for (const [k, g] of Object.entries(W)) {
        if (defs.has(k)) continue;
        const x = { tag: k, p: CAD.M.apply(inv, g.p), h: g.h / sc, rot: G.normAng((g.rot || 0) - (e.rot || 0)), layer: g.layer, color: g.color, lt: g.lt, lw: g.lw };
        for (const f of ['ha', 'va', 'wf', 'hidden', 'ml', 'mw', 'style', 'ob', 'sk']) if (g[f]) x[f] = g[f];
        if (UN) { const t = CAD.E.unsk(CAD.E.place({ type: 'text', text: '', p: g.p, h: g.h, rot: g.rot || 0, wf: g.wf, ob: g.ob, style: g.style, ...(g.sk ? { sk: g.sk } : null) }, inv)); x.h = t.h; if (t.sk) x.sk = t.sk; else delete x.sk; x.rot = t.rot; if (t.wf) x.wf = t.wf; if (t.ob != null) x.ob = t.ob; } // phóng lệch: chữ thẳng trên bản vẽ là chữ giãn, nghiêng trong khối
        (e.xatts || (e.xatts = [])).push(x);
      }
    }
    // Mặt cắt liên kết: handle đối tượng biên → id
    for (const list of [doc.model, ...doc.layouts.map((l) => l.ents)]) {
      let byId = null, inList = null; const seen = new Map();
      for (const e of list) {
        if (e.type !== 'hatch' || !(e._assocH || e._natAssoc)) continue;
        if (!inList) inList = new Set(list);
        linkHatch(e, (h) => { const o = hmap.get(h); return o && inList.has(o) ? o : null; }, () => byId || (byId = new Map(list.map((x) => [x.id, x]))), doc, seen);
      }
    }
    if (r12N) r12Restore(doc, r12N);
    E.Arrows.solidify(doc); sortEnts(doc, r, hmap); loadSyms(doc, r, hmap); dimSizes(doc, r.blockRecords); loadBreaks(doc, r, hmap); joinCols(doc, ctx); linkLeaders(doc, ctx);
    if (nCons) try { loadCons(doc, r, hmap, consVid, consKid); } catch (err) { console.warn('ràng buộc hình học:', err); }
    doc.rebuildIndex(); if (FX) { for (const [hh, n] of Object.entries(r.blockRecords || {})) if (FX.of(hh) || (XJ && XJ.of.has(hh))) fx(hh, doc.blocks[n]); CAD.Keep.xrefs(doc, FX, ihm.size ? { get: (h) => hmap.get(h) || ihm.get(h) } : hmap, layerByH, r.blockRecords); } if (TB) { CAD.Tbl.done(TB, doc); const c = (r.header || {}).$CTABLESTYLE, n = c && String(c[1] || '').trim().toUpperCase(), q = n && ((doc.keep && doc.keep.tbs) || []).find((x) => String(x.n).toUpperCase() === n); if (q) doc.keep.ctbs = q.n; } /* kiểu bảng hiện hành */ if (XJ) CAD.Keep.xkdone(doc, XJ, r);
    CAD.Keep.Inv.put(doc, doc, invM); for (const o of [...doc.layouts, ...Object.values(doc.blocks)]) if (o._ivl) { const L = o._ivl; delete o._ivl; CAD.Keep.Inv.put(doc, o, L); }
    // Xoá khối vô danh không còn dùng (vd. khối *X của mặt cắt đã khôi phục)
    const used = CAD.Blocks.keepNames(doc);
    for (const k of Object.keys(doc.blocks)) if (k.startsWith('*') && !used.has(k)) delete doc.blocks[k];
    doc.blockVer++;
    doc.dirty = false; doc.clearUndo();
    doc.emit('change'); doc.emit('layers');
    const av = h.$ACADVER ? String(h.$ACADVER[1]).trim() : '?'; doc.dxfVersion = !dwg && /^AC10(0\d|1[0-4])$/.test(av) ? 'R12' : (!dwg && AC[av]) || 'R2018'; // lưu lại đúng đời đã mở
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
  /** Tên kiểu trong DXF R12: chữ, số, _ - $ (bỏ dấu tiếng Việt) */
  const r12n = (n) => String(n).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[^A-Za-z0-9_$-]/g, '_').slice(0, 31) || '_';
  const num = (v) => { if (!isFinite(v)) return '0.0'; if (Math.abs(v) >= 1e21) return String(v); /* dạng mũ: giữ nguyên */ const s = (Math.abs(v) < 1e-12 ? 0 : v).toFixed(10).replace(/0+$/, ''); return s.endsWith('.') ? s + '0' : s; };

  /** Các đời DXF ghi được (ngoài R12) → số đời dùng trong bộ ghi Rust */
  const VER = { R2000: 15, R2004: 18, R2007: 21, R2010: 24, R2013: 27, R2018: 32 }, AC = { AC1015: 'R2000', AC1018: 'R2004', AC1021: 'R2007', AC1024: 'R2010', AC1027: 'R2013' };
  /** Ghi DXF: version 'R2018' (AC1032, mặc định) | 'R2013' | 'R2010' | 'R2007' | 'R2004' | 'R2000' | 'R12' (AC1009) */
  function save(doc, opts) {
    const ver = (opts && opts.version) || doc.dxfVersion || 'R2018';
    if (ver !== 'R12' && CAD.DXF.save2018) { const v = VER[ver] || 32; return v === 32 ? CAD.DXF.save2018(doc) : CAD.DXF.save2018(doc, { ver: v, mlFlat: true, vidRt: v < 24, fitKp: v >= 27, dimFx: v < 21, sat: v < 27 }); }
    const XR = CAD.Xref; if (XR) doc = XR.forSave(doc); doc = CAD.Keep.Inv.full(doc); const HID = doc._inv || null; let hidNow = false; const nmx = { L: new Map(), B: new Map(), T: new Map() }; // R12 chỉ nhận tên A–Z 0–9 _ $ -, tối đa 31 chữ: đổi tên, tên thật ghi ở chú thích đầu tệp để CADIQQ đọc lại
    const nm = (k, n) => { n = String(n); if (/^[\w$|-]{1,31}$/.test(n) || /^\*/.test(n)) return n; const M = nmx[k], u = n.toUpperCase(); let q = M.get(u); if (q) return q[1]; const b = n.split('|').map(r12n).join('|').toUpperCase().slice(0, 31), used = new Set([...M.values()].map((x) => x[1])); for (const o of k === 'L' ? doc.layers.map((l) => l.name) : k === 'B' ? Object.keys(doc.blocks) : Object.keys(CAD.LINETYPES)) used.add(String(o).toUpperCase()); let s = b, i = 2; while (used.has(s)) { const x = '_' + i++; s = b.slice(0, 31 - x.length) + x; } M.set(u, q = [n, s]); return s; };
    const lyr = (n) => nm('L', XR ? XR.outName(doc, n) : n), xfl = (n) => (XR ? XR.flag(doc, n) : 0), ltn = (n) => nm('T', (XR ? XR.outName(doc, n) : n).toUpperCase()), bkn = (n) => nm('B', n);
    const out = []; let hold = null; const xapp = new Set(); // XDATA của phần mềm khác: ghi ở cuối bản ghi, trước mã 0 kế tiếp (bảng layer, khối của R12 không có chỗ cho XDATA)
    const putX = () => { const L = hold; hold = null; for (const [n, a] of L) { w(1001, r12n(n)); for (let i = 0; i < a.length; i += 2) { const c = a[i], v = a[i + 1]; if (c === 1070 || c === 1071) wi(c, v); else w(c, c === 1003 ? (doc.layer(v) ? lyr(v) : '0') : c === 1005 ? '0' : c === 1000 ? esc(v) : v); } } };
    const w = (code, val) => { if (code === 0 && hold) putX(); out.push(String(code).padStart(3, ' ')); out.push(typeof val === 'number' ? num(val) : String(val)); };
    const wi = (code, v) => { out.push(String(code).padStart(3, ' ')); out.push(String(Math.round(v)).padStart(6, ' ')); };
    const wp = (c, p) => { w(c, p.x); w(c + 10, p.y); w(c + 20, 0); };
    const ext = doc.modelExtents();
    const hasExt = G.bboxValid(ext);
    const PL = doc.curLayout() || doc.layouts[0] || null; let inPaper = false;
    const nCs = (doc.cons || []).length + Object.values(doc.blocks).reduce((n, b) => n + (b.dyn && b.dyn.cp ? 0 : (b.cons || []).length), 0), noCons = nCs ? ['DXF R12 không lưu được ràng buộc hình học (' + nCs + ').'] : [];
    CAD.DXF.lastWarnings = doc.layouts.length > 1 ? [`DXF R12 chỉ có một không gian giấy: đã lưu layout "${PL.name}", ${doc.layouts.length - 1} layout còn lại không được lưu vào file.`] : []; CAD.DXF.lastWarnings.push(...noCons);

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
    w(9, '$LTSCALE'); w(40, doc.ltscale); w(9, '$ATTMODE'); w(70, doc.attMode === 'OFF' ? 0 : doc.attMode === 'ON' ? 2 : 1); w(9, '$FILLMODE'); w(70, doc.fillmode === 0 ? 0 : 1); w(9, '$SPLFRAME'); w(70, doc.splframe ? 1 : 0); w(9, '$MIRRTEXT'); w(70, doc.mirrtext ? 1 : 0);
    w(9, '$TEXTSIZE'); w(40, doc.textH);
    w(9, '$CLAYER'); w(8, lyr(doc.curLayer));
    const KU = (doc.keep && doc.keep.ucs) || {}, UL = KU.l || [], clt = String(doc.curLt || 'BYLAYER').toUpperCase(), cc = doc.curColor;
    w(9, '$CELTYPE'); w(6, clt === 'BYLAYER' || clt === 'BYBLOCK' ? clt : ltn(clt)); w(9, '$CECOLOR'); wi(62, cc === 'BYBLOCK' ? 0 : Number.isInteger(cc) ? cc : typeof cc === 'string' && cc[0] === '#' ? CAD.Keep.aciNear(cc) : 256);
    const wu = (a, b, c, q) => { const u = CAD.Keep.ucs9(q.c); [a, b, c].forEach((k, i) => { if (typeof k === 'string') w(9, k); for (let j = 0; j < 3; j++) w((typeof k === 'string' ? 10 : k) + 10 * j, u[3 * i + j]); }); };
    for (const [k, p] of [['c', '$UCS'], ['p', '$PUCS']]) if (KU[k]) { w(9, p + 'NAME'); w(2, KU[k].n ? r12n(KU[k].n) : ''); wu(p + 'ORG', p + 'XDIR', p + 'YDIR', KU[k]); }
    { const SY = doc.syms, ok = (n, L) => n && (L || []).some((x) => x.n.toUpperCase() === String(n).toUpperCase()) && String(n).toUpperCase() !== 'STANDARD';
      w(9, '$TEXTSTYLE'); w(7, SY && ok(SY.cts, SY.ts) ? r12n(SY.cts) : 'STANDARD'); w(9, '$DIMSTYLE'); w(2, SY && ok(SY.cds, SY.ds) ? r12n(SY.cds) : 'STANDARD'); }
    const HD = E.dimNow(doc); w(9, '$DIMSCALE'); w(40, HD.dimscale);
    w(9, '$DIMASZ'); w(40, HD.dimasz);
    w(9, '$DIMTXT'); w(40, HD.dimtxt);
    w(9, '$DIMEXO'); w(40, HD.dimexo);
    w(9, '$DIMEXE'); w(40, HD.dimexe);
    w(9, '$DIMGAP'); w(40, HD.dimgap);
    for (const k of ['dimtad', 'dimtofl', 'dimtix', 'dimsoxd', 'dimtih', 'dimtoh', 'dimse1', 'dimse2', 'dimclrd', 'dimclre', 'dimclrt']) { w(9, '$' + k.toUpperCase()); wi(70, +HD[k] || 0); } w(9, '$DIMLFAC'); w(40, +HD.dimlfac || 1); w(9, '$DIMRND'); w(40, +HD.dimrnd || 0);
    for (const k of ['dimdle', 'dimtfac', 'dimpost']) if (doc.dimOv && doc.dimOv[k] != null) { w(9, '$' + k.toUpperCase()); if (k === 'dimpost') w(1, esc(HD[k] ? '<>' + HD[k] : '')); else w(40, HD[k]); }
    w(9, '$DIMTSZ'); w(40, HD.dimblk === 'tick' ? HD.dimtsz || HD.dimasz : 0);
    { const aw = E.Arrows.codes(HD, null), nb = (c) => { const n = aw.o[c]; return n && doc.blocks[String(n).toUpperCase()] ? bkn(r12Arrow(n)) : ''; }; w(9, '$DIMBLK'); w(1, nb(342)); w(9, '$DIMSAH'); wi(70, aw.sah ? 1 : 0); w(9, '$DIMBLK1'); w(1, nb(343)); w(9, '$DIMBLK2'); w(1, nb(344)); }
    { const kv = ((doc.keep && doc.keep.hv) || []).filter((x) => x[1] !== 1 && !/^(CMLSCALE|CMLJUST|CELTSCALE|DISPSILH|ISOLINES|PLINEWID|CHAMFERC|CHAMFERD|FACETRES|CELWEIGHT|LWDISPLAY|ENDCAPS|JOINSTYLE|SORTENTS|HIDETEXT|DIMASSOC|MEASUREMENT)$/.test(x[0])); for (const x of kv) { if (x[0] === 'TDUCREATE') { w(9, '$TDCREATE'); w(40, x[2] + CAD.Keep.zone(x[2])); continue; } w(9, '$' + x[0]); if (x.length > 3) { w(10, x[2]); w(20, x[3]); } else if (x[1] >= 60) wi(x[1], x[2]); else w(x[1], x[2]); } // thiết lập giữ nguyên (chỉ các biến R12 có)
      const ms = ((doc.keep && doc.keep.hv) || []).find((x) => x[0] === 'MEASUREMENT'); w(9, '$MEASUREMENT'); wi(70, ms ? ms[2] : 1); }
    w(0, 'ENDSEC');

    // TABLES
    w(0, 'SECTION'); w(2, 'TABLES');
    const usedLt = new Set(['CONTINUOUS']);
    doc.layers.forEach((l) => usedLt.add((l.lt || 'CONTINUOUS').toUpperCase()));
    doc.allEntities().forEach((e) => { if (e.lt && e.lt !== 'BYLAYER') usedLt.add(e.lt.toUpperCase()); });
    if (clt !== 'BYLAYER' && clt !== 'BYBLOCK') usedLt.add(clt);
    w(0, 'TABLE'); w(2, 'VPORT'); wi(70, 1);
    w(0, 'VPORT'); w(2, '*ACTIVE'); wi(70, 0); w(10, 0); w(20, 0); w(11, 1); w(21, 1);
    const VA = CAD.Keep.vport(doc, ext), vc = VA.c;
    w(12, vc.x); w(22, vc.y); w(13, 0); w(23, 0); w(14, 10); w(24, 10); w(15, 10); w(25, 10);
    w(16, 0); w(26, 0); w(36, 1); w(17, 0); w(27, 0); w(37, 0);
    w(40, VA.h); w(41, 1.6); w(42, 50); w(43, 0); w(44, 0); w(50, 0); w(51, VA.tw);
    wi(71, 0); wi(72, 100); wi(73, 1); wi(74, 3); wi(75, 0); wi(76, 0); wi(77, 0); wi(78, 0);
    w(0, 'ENDTAB');
    // kiểu chữ / kiểu kích thước theo bản vẽ (R12: không có nhóm)
    const SY = doc.syms || null; const UP = (x) => String(x || '').toUpperCase();
    const r12ts = [{ n: 'STANDARD', std: true }], tsU = new Set(['STANDARD']);
    const addT = (t) => { const u = UP(t.n); if (!u || tsU.has(u)) return; tsU.add(u); r12ts.push(t); };
    for (const t of (SY && SY.ts) || []) addT(t);
    for (const list of [doc.model, ...Object.values(doc.blocks).map((b) => b.ents || [])]) for (const e of list) if ((e.type === 'text' || e.type === 'attdef') && e.style) addT({ n: String(e.style) });
    const genW = (e, st) => E.genOut(e, CAD.Syms.genOf(doc, st && st.style)); // cờ soi gương, lộn ngược và góc theo kiểu chữ sẽ ghi
    const r12st = (e) => (e && e.style && tsU.has(UP(e.style)) && UP(e.style) !== 'STANDARD' ? r12n(String(e.style)) : null);
    const r12ds = [{ n: 'STANDARD', std: true, p: CAD.DEFAULT_DIMSTYLE }]; const cdsU = UP(SY && SY.cds) || 'STANDARD';
    for (const d of (SY && SY.ds) || []) { if (UP(d.n) === 'STANDARD') { r12ds[0].p = d.p; r12ds[0].bk = d.bk; } else r12ds.push({ n: d.n, p: d.p, bk: d.bk }); }
    for (const d of r12ds) d.cur = UP(d.n) === cdsU; if (!r12ds.some((d) => d.cur)) r12ds[0].cur = true;
    const r12dn = (e) => { if (r12ds.length < 2) return null; const u = UP(e.dst) || cdsU; const d = r12ds.find((x) => UP(x.n) === u) || r12ds.find((x) => x.cur); return d.std ? 'STANDARD' : r12n(d.n); };
    w(0, 'TABLE'); w(2, 'LTYPE'); wi(70, usedLt.size);
    for (const name of usedLt) {
      const lt = CAD.LINETYPES[name] || CAD.LINETYPES.CONTINUOUS;
      w(0, 'LTYPE'); w(2, ltn(name)); wi(70, xfl(name)); w(3, lt.desc.replace(/[^\x20-\x7E]/g, '')); wi(72, 65); wi(73, lt.pat.length);
      w(40, lt.pat.reduce((s, x) => s + Math.abs(x), 0)); lt.pat.forEach((x) => w(49, x));
    }
    w(0, 'ENDTAB');
    w(0, 'TABLE'); w(2, 'LAYER'); wi(70, doc.layers.length);
    for (const l of doc.layers) {
      const aci = typeof l.color === 'number' ? l.color : 7;
      w(0, 'LAYER'); w(2, lyr(l.name)); wi(70, (l.frozen ? 1 : 0) | (l.locked ? 4 : 0) | xfl(l.name)); wi(62, l.on ? aci : -aci); w(6, ltn(l.lt || 'CONTINUOUS'));
    }
    w(0, 'ENDTAB');
    w(0, 'TABLE'); w(2, 'STYLE'); wi(70, r12ts.length);
    for (const t of r12ts) { w(0, 'STYLE'); w(2, t.std ? 'STANDARD' : r12n(t.n)); wi(70, (t.fl || 0) & 4); w(40, +t.h || 0); w(41, +t.wf || 1); w(50, CAD.E.ob360(+t.ob || 0)); wi(71, t.gen || 0); w(42, +t.h || 2.5); w(3, t.std ? 'txt' : esc(t.f || 'txt')); w(4, esc(t.b || '')); }
    w(0, 'ENDTAB');
    { const V = (doc.views || []).filter((v) => v.n); w(0, 'TABLE'); w(2, 'VIEW'); wi(70, V.length); for (const v of V) { w(0, 'VIEW'); w(2, r12n(v.n)); wi(70, v.ps ? 1 : 0); for (const [c, x] of CAD.Views.codes(v)) if (c === 71) wi(c, x); else if (c < 72) w(c, x); } w(0, 'ENDTAB'); }
    w(0, 'TABLE'); w(2, 'UCS'); wi(70, UL.length); for (const q of UL) { w(0, 'UCS'); w(2, r12n(q.n)); wi(70, 0); wu(10, 11, 12, q); } w(0, 'ENDTAB');
    for (const L of [doc.model, ...(PL ? [PL.ents] : []), ...Object.values(doc.blocks).map((b) => b.ents || [])]) for (const e of L) if (e.xd) for (const [n] of e.xd) xapp.add(r12n(n).toUpperCase());
    w(0, 'TABLE'); w(2, 'APPID'); wi(70, 2 + xapp.size); for (const n of ['ACAD', 'CADIQQ', ...xapp]) { w(0, 'APPID'); w(2, n); wi(70, 0); } w(0, 'ENDTAB');
    w(0, 'TABLE'); w(2, 'DIMSTYLE'); wi(70, r12ds.length);
    for (const d of r12ds) {
      const p = d.cur ? doc.dimStyle : Object.assign({}, CAD.DEFAULT_DIMSTYLE, d.p);
      const aw = E.Arrows.codes(p, d.bk); const ab = (c) => { const n = aw.o[c]; return n && doc.blocks[String(n).toUpperCase()] ? bkn(r12Arrow(n)) : ''; }; // khối mũi tên riêng (R12: tên)
      w(0, 'DIMSTYLE'); w(2, d.std ? 'STANDARD' : r12n(d.n)); wi(70, 0); w(3, esc(p.dimpost || '')); w(4, ''); w(5, ab(342)); w(6, ab(343)); w(7, ab(344));
      // R12 bắt buộc đủ bộ mã theo thứ tự: lấy của kiểu (mã DXF gốc rồi biến CADIQQ), còn lại mặc định ISO
      const m = new Map([[43, 3.75], [141, 2.5], [143, 25.4], [144, 1], [146, 1], [77, 1], [78, 8], [171, 2], [172, 1]]); for (const [c, v] of d.g || []) m.set(c, v);
      if (aw.sah != null) m.set(173, aw.sah ? 1 : 0);
      Object.entries({ 40: p.dimscale, 41: p.dimasz, 42: p.dimexo, 44: p.dimexe, 140: p.dimtxt, 147: p.dimgap, 142: p.dimblk === 'tick' ? p.dimtsz || p.dimasz : 0, 46: p.dimdle || 0, 77: p.dimtad, 172: p.dimtofl, 174: p.dimtix, 175: p.dimsoxd, 73: p.dimtih, 74: p.dimtoh, 75: p.dimse1, 76: p.dimse2, 176: p.dimclrd, 177: p.dimclre, 178: p.dimclrt, 144: p.dimlfac || 1, 45: p.dimrnd }).forEach(([c, v]) => m.set(+c, v));
      for (const c of [40, 41, 42, 43, 44, 45, 46, 47, 48, 140, 141, 142, 143, 144, 145, 146, 147]) w(c, +m.get(c) || 0);
      for (const c of [71, 72, 73, 74, 75, 76, 77, 78, 170, 171, 172, 173, 174, 175, 176, 177, 178]) wi(c, Math.round(+m.get(c) || 0));
    }
    w(0, 'ENDTAB');
    w(0, 'ENDSEC');

    // BLOCKS (hình học kích thước)
    const dimBlocks = []; const dynBlocks = []; let un = 1;
    // R12 không có thuộc tính nhiều dòng: một dòng (nối bằng dấu cách) + chữ đủ trong XDATA để CADIQQ khôi phục
    const mlFlat = (t) => String(t == null ? '' : t).split('\n').join(' ');
    const mlXd = (a, t) => { if (!(a && a.ml) && !String(t == null ? '' : t).includes('\n')) return; const js = JSON.stringify({ t: 'ml', v: String(t == null ? '' : t) }); w(1001, 'CADIQQ'); for (let k = 0; k < js.length; k += 240) w(1000, js.slice(k, k + 240)); };
    const anonU = () => { let n; do n = '*U' + (un++); while (doc.blocks[n]); return n; };
    /** Định nghĩa khối động của CADIQQ: một POINT ẩn (60=1) cuối khối mang XDATA; khoá đối tượng theo thứ tự bản ghi */
    const nRec = (e) => (e.type === 'text' && E.textLines(e).length > 1 ? (E.explode(e) || [1]).length : 1);
    const writeDynDef = (b) => {
      if (!CAD.Blocks.isDyn(b) && !(b.dyn && b.dyn.cp)) return;
      const map = []; let q = 0; for (const e of b.ents) { const n = nRec(e); if (e.bk) map.push([e.bk, q, n]); q += n; }
      w(0, 'POINT'); w(8, '0'); wi(60, 1); wp(10, b.base || { x: 0, y: 0 });
      const js = JSON.stringify(Object.assign({ t: 'dyndef', dyn: b.dyn, map }, b.cons && b.dyn.cp ? Object.assign({ cons: b.cons }, b.cg ? { cg: b.cg } : {}) : {})); w(1001, 'CADIQQ'); for (let k = 0; k < js.length; k += 240) w(1000, js.slice(k, k + 240));
    };
    let dn = 1, r12img = 0; const anonX = (p) => { let n; do n = p + (dn++); while (doc.blocks[n]); return n; }; // không trùng khối vô danh sẵn có
    const props = (e, lay) => {
      if (inPaper) wi(67, 1); if (hidNow) wi(60, 1);
      w(8, lyr(lay || e.layer || '0'));
      if (e.lt && e.lt !== 'BYLAYER') w(6, ltn(e.lt));
      if (e.color !== 'BYLAYER' && e.color != null) { const c = e.color === 'BYBLOCK' ? 0 : typeof e.color === 'number' ? e.color : 7; wi(62, c); }
      if (e.xd) hold = e.xd;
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
      if (HID && !hidNow && HID.has(e)) { hidNow = true; try { writeEnt(e, lay); } finally { hidNow = false; } return; }
      if (e.type === 'region') { for (const p of E.regionPls(e)) writeEnt(p, lay); return; } // R12 không có REGION: ghi đường bao (đa tuyến kín)
      switch (e.type) {
        case 'line': if (e.inf) { const b = doc.extents(), q = CAD.Xline.seg(e, G.bboxValid(b) ? b : { minx: e.o.x - 1e3, miny: e.o.y - 1e3, maxx: e.o.x + 1e3, maxy: e.o.y + 1e3 }); if (q) writeEnt(q, lay); break; } // R12 chưa có XLINE, RAY: ghi đoạn thẳng trùm bản vẽ
          w(0, 'LINE'); props(e, lay); wp(10, e.p1); wp(11, e.p2); break;
        case 'circle': w(0, 'CIRCLE'); props(e, lay); wp(10, e.c); w(40, e.r); break;
        case 'arc': w(0, 'ARC'); props(e, lay); wp(10, e.c); w(40, e.r); w(50, G.deg(G.normAng(e.a1))); w(51, G.deg(G.normAng(e.a2))); break;
        case 'pline':
          const cv = CAD.Curves.frameOf(e);
          w(0, 'POLYLINE'); props(e, lay); wi(66, 1); wp(10, { x: 0, y: 0 }); wi(70, (e.closed ? 1 : 0) | (cv ? (cv.k === 'fit' ? 2 : 4) : 0) | (e.ltgen ? 128 : 0));
          { const g = E.PW.global(e); if (g) { w(40, g); w(41, g); } } if (cv && cv.k === 'spl') wi(75, cv.t);
          if (cv) { for (const [p, f] of CAD.Curves.heavyVerts(e, cv)) { w(0, 'VERTEX'); if (inPaper) wi(67, 1); w(8, lyr(lay || e.layer || '0')); wp(10, p); w(40, p.sw > 0 ? p.sw : 0); w(41, p.ew > 0 ? p.ew : 0); if (p.b) w(42, p.b); if (f) wi(70, f); if (f & 2) w(50, G.deg(p.tn)); } }
          else for (const p of e.pts) { w(0, 'VERTEX'); if (inPaper) wi(67, 1); w(8, lyr(lay || e.layer || '0')); wp(10, p); if (p.sw > 0 || p.ew > 0 || E.PW.global(e)) { w(40, p.sw > 0 ? p.sw : 0); w(41, p.ew > 0 ? p.ew : 0); } if (p.b) w(42, p.b); }
          w(0, 'SEQEND'); if (inPaper) wi(67, 1); w(8, lyr(lay || e.layer || '0'));
          break;
        case 'ellipse': case 'spline': { // R12 không có ELLIPSE/SPLINE: đa tuyến xấp xỉ + XDATA để CADIQQ khôi phục
          const pl = E.explode(e, doc)[0];
          w(0, 'POLYLINE'); props(e, lay); wi(66, 1); wp(10, { x: 0, y: 0 }); wi(70, pl.closed ? 1 : 0);
          const keep = ['type', 'c', 'maj', 'ratio', 't1', 't2', 'deg', 'knots', 'ctrl', 'w', 'fit', 'closed', 'periodic', 'kp', 't0', 't1']; const g = {}; for (const k of keep) if (e[k] !== undefined) g[k] = e[k];
          const js = JSON.stringify({ t: 'curve', e: g }); w(1001, 'CADIQQ'); for (let k = 0; k < js.length; k += 240) w(1000, js.slice(k, k + 240));
          for (const p of pl.pts) { w(0, 'VERTEX'); if (inPaper) wi(67, 1); w(8, lyr(lay || e.layer || '0')); wp(10, p); }
          w(0, 'SEQEND'); if (inPaper) wi(67, 1); w(8, lyr(lay || e.layer || '0'));
          break;
        }
        case 'point': w(0, 'POINT'); props(e, lay); wp(10, e.p); break;
        case 'solid': { w(0, 'SOLID'); props(e, lay); const p = e.pts; wp(10, p[0]); wp(11, p[1]); wp(12, p[2]); wp(13, p[3] || p[2]); break; }
        case 'text': {
          if (e.sk && !e.mt && E.textLines(e).length < 2) e = E.unsk(Object.assign({}, e)); const lines = E.textLines(e);
          if (lines.length > 1) { (E.explode(e) || []).forEach((t) => writeEnt(t, lay)); break; }
          w(0, 'TEXT'); props(e, lay); wp(10, e.p); w(40, e.h); w(1, esc(e.text)); if (r12st(e)) w(7, r12st(e));
          const gq = genW(e, e); if (gq.rot) w(50, G.deg(gq.rot)); if (e.ob) w(51, CAD.E.ob360(e.ob));
          if (e.wf && e.wf !== 1) w(41, e.wf); if (gq.g) wi(71, gq.g);
          const ha = e.ha || 0, va = e.va || 0;
          if (ha || va) { wi(72, ha); wp(11, e.p); wi(73, va); }
          break;
        }
        case 'attdef': {
          w(0, 'ATTDEF'); props(e, lay); wp(10, e.p); w(40, e.h || 2.5); w(1, esc(mlFlat(e.def))); w(3, esc(e.prompt || '')); w(2, esc(e.tag || 'TAG'));
          wi(70, (e.hidden ? 1 : 0) | (e.constant ? 2 : 0)); { const q = genW(e, e); if (q.rot) w(50, G.deg(q.rot)); if (e.wf && e.wf !== 1) w(41, e.wf); if (e.ob) w(51, CAD.E.ob360(e.ob)); if (q.g) wi(71, q.g); } if (r12st(e)) w(7, r12st(e));
          if (e.ha || e.va) { wi(72, e.ha || 0); wp(11, e.p); wi(74, e.va || 0); }
          mlXd(e, e.def);
          break;
        }
        case 'insert': {
          const B = CAD.Blocks; const blk = doc.blocks[String(e.name).toUpperCase()];
          let bname = bkn(e.name);
          if (B.isDyn(blk)) { // khối động: hình thể hiện ghi vào khối vô danh *U, tham số giữ trong XDATA
            bname = anonU(); dynBlocks.push({ name: bname, base: blk.base || { x: 0, y: 0 }, ents: B.resolvedEnts(e, doc) });
          }
          const ats = B.attribs(e, doc);
          const T3 = CAD.Curves.tilt, L3 = e.o3 || e.sh ? T3.lift(e, 0) : null, q3 = L3 ? L3.e : e, n3 = () => { if (L3) { w(210, L3.n.x); w(220, L3.n.y); w(230, L3.n.z); } };
          w(0, 'INSERT'); props(e, lay); if (ats.length) wi(66, 1); w(2, bname); if (L3) { w(10, q3.p.x); w(20, q3.p.y); w(30, L3.el); } else wp(10, e.p);
          w(41, q3.sx == null ? 1 : q3.sx); w(42, q3.sy == null ? 1 : q3.sy); w(43, L3 ? Math.abs(q3.sx) : 1); w(50, G.deg(q3.rot || 0)); n3();
          const fitM = B.fitMem(e); if (B.isDyn(blk) || e.clip || fitM) { const js = JSON.stringify(Object.assign(B.isDyn(blk) ? { t: 'dyn', name: blk.name, v: e.dyn || {} } : { t: e.clip ? 'clip' : 'fit' }, e.clip ? { clip: e.clip } : {}, fitM ? { fit: fitM } : {})); w(1001, 'CADIQQ'); for (let k = 0; k < js.length; k += 240) w(1000, js.slice(k, k + 240)); }
          if (ats.length) {
            for (const { a, t: t0 } of ats) {
              let t = t0, z = 0; if (L3) { const F = T3.into(L3.O, t0.p, T3.zOn(L3.O, e.p, 0)(t0.p)); t = CAD.E.unsk(CAD.E.place(Object.assign({}, t0), F.m)); z = F.el; } const wq = (c) => { if (L3) { w(c, t.p.x); w(c + 10, t.p.y); w(c + 20, z); } else wp(c, t.p); };
              w(0, 'ATTRIB'); props(t, null); wq(10); w(40, t.h); w(1, esc(mlFlat(t.text))); w(2, esc(a.tag || 'TAG')); wi(70, a.hidden ? 1 : 0);
              const q = genW(t, t.style ? t : a); if (q.rot) w(50, G.deg(q.rot)); if (t.wf && t.wf !== 1) w(41, t.wf); if (t.ob) w(51, CAD.E.ob360(t.ob)); if (q.g) wi(71, q.g); if (r12st(t.style ? t : a)) w(7, r12st(t.style ? t : a));
              if (t.ha || t.va) { wi(72, t.ha || 0); wq(11); wi(74, t.va || 0); } n3();
              mlXd(a, t.text);
            }
            w(0, 'SEQEND'); if (inPaper) wi(67, 1); w(8, lyr(lay || e.layer || '0'));
          }
          break;
        }
        case 'hatch': {
          if (e.wipe) break; // vùng che: bỏ (R12 không có WIPEOUT)
          const bname = anonX('*X');
          const parts = E.explode(e, doc).map((x) => Object.assign(x, { layer: '0', color: 'BYBLOCK' }));
          dimBlocks.push({ name: bname, ents: parts, keepColor: true });
          w(0, 'INSERT'); props(e, lay); w(2, bname); wp(10, { x: 0, y: 0 });
          const js = JSON.stringify({ t: 'hatch', pat: e.pat, scale: e.scale, ang: e.ang || 0, org: e.org || { x: 0, y: 0 }, ...(e.pdef ? { pdef: e.pdef, ...CAD.Hatch.cstTo(e) } : {}), ...(e.grad ? { grad: e.grad } : {}), ...(e.isl ? { isl: e.isl } : {}), ...(e.bgc != null ? { bgc: e.bgc } : {}), loops: e.loops.map((l) => l.map((p) => ({ x: +p.x.toFixed(10), y: +p.y.toFixed(10), b: +(p.b || 0).toFixed(12), ...(p.f != null ? { f: p.f } : {}) }))) });
          w(1001, 'CADIQQ'); for (let k = 0; k < js.length; k += 240) w(1000, js.slice(k, k + 240));
          break;
        }
        case 'vport': { const clip = CAD.Layout.vportClip(e); writeVport(e, ++vpId, e.p, e.w, e.h, e.vc, e.h / e.scale, Object.assign({ t: 'vport', vc: e.vc, scale: e.scale }, CAD.Layout.vportCut(e) && !clip ? { cut: e.cut } : {}, clip ? { clip } : {}, e.twist ? { twist: e.twist } : {}, e.uc ? { uc: e.uc } : {}, e.uv0 ? { uv0: 1 } : {}, e.frz && e.frz.length ? { frz: e.frz } : {}, e.lov && Object.keys(e.lov).length ? { lov: e.lov } : {})); break; }
        case 'tblock': {
          const bname = anonX('*X');
          dimBlocks.push({ name: bname, ents: E.explode(e, doc).map((x) => Object.assign(x, { layer: '0', color: 'BYBLOCK' })), keepColor: true });
          w(0, 'INSERT'); props(e, lay); w(2, bname); wp(10, { x: 0, y: 0 });
          const js = JSON.stringify({ t: 'tblock', p: e.p, w: e.w, h: e.h, style: e.style, ml: e.ml, mo: e.mo, f: e.f });
          w(1001, 'CADIQQ'); for (let k = 0; k < js.length; k += 240) w(1000, js.slice(k, k + 240));
          break;
        }
        case 'mleader': { // R12 không có MULTILEADER: khối vô danh + XDATA để CADIQQ đọc lại
          const bname = anonX('*X'); dimBlocks.push({ name: bname, ents: E.explode(e, doc).map((x) => Object.assign(x, { layer: '0' })), keepColor: true }); w(0, 'INSERT'); props(e, lay); w(2, bname); wp(10, { x: 0, y: 0 });
          const g = {}; for (const k of ['C', 'F', 'p', 'tx', 'bk', 'at', 'L', 'o', 'ox', 'oy', 'sn', 'ts', 'cb', 'ah', 'sc']) if (e[k] !== undefined) g[k] = e[k]; const js = JSON.stringify({ t: 'mleader', e: g }); if (js.length < 14000) { w(1001, 'CADIQQ'); for (let k = 0; k < js.length; k += 240) w(1000, js.slice(k, k + 240)); } break;
        }
        case 'image': r12img++; break; // R12 không có ảnh
        case 'fcf': {
          const bname = anonX('*X');
          dimBlocks.push({ name: bname, ents: E.explode(e, doc).map((x) => Object.assign(x, { layer: '0', color: 'BYBLOCK' })), keepColor: true });
          w(0, 'INSERT'); props(e, lay); w(2, bname); wp(10, { x: 0, y: 0 });
          const js = JSON.stringify({ t: 'fcf', p: e.p, rot: e.rot || 0, h: e.h, rows: e.rows, ...(e.bw ? { bw: 1 } : null) });
          w(1001, 'CADIQQ'); for (let k = 0; k < js.length; k += 240) w(1000, js.slice(k, k + 240));
          break;
        }
        case 'dim': {
          const bname = anonX('*D');
          dimBlocks.push({ name: bname, ents: E.explode(e, doc) });
          const g = E.dimGeom(e, E.dimSt(doc, e));
          const tu = e.tp && g.tm && !(e.bg && e.bsig === E.dimSig(e)) || (e.tp && e.dt !== 'radius' && e.dt !== 'diameter') ? 128 : 0, tp = tu ? g.tm || e.tp : g.texts[0] ? g.texts[0].p : (e.p3 || e.c);
          w(0, 'DIMENSION'); props(e, lay); w(2, bname); if (r12dn(e)) w(3, r12dn(e));
          if (e.dt === 'linear' || e.dt === 'aligned') {
            wp(10, g.defPts ? g.defPts[1] : e.p3); wp(11, tp); wi(70, (e.dt === 'linear' ? 32 : 33) | tu); w(1, dimTxtOut(e));
            wp(13, e.p1); wp(14, e.p2); if (e.dt === 'linear') w(50, G.deg(e.rot || 0));
          } else if (e.dt === 'radius') {
            const pc = G.polar(e.c, G.ang(e.c, e.tp), e.r);
            wp(10, e.c); const m = E.dimTm(e, E.dimSt(doc, e)); wp(11, m.p); wi(70, 36 | m.u); w(1, dimTxtOut(e)); wp(15, pc); w(40, m.l);
          } else if (e.dt === 'diameter') {
            const a = G.ang(e.c, e.tp), m = E.dimTm(e, E.dimSt(doc, e));
            wp(10, G.polar(e.c, a + Math.PI, e.r)); wp(11, m.p); wi(70, 35 | m.u); w(1, dimTxtOut(e)); wp(15, G.polar(e.c, a, e.r)); w(40, m.l);
          } else if (e.dt === 'angular') {
            const q1 = e.q1 || G.polar(e.c, e.a1, e.r), q2 = e.q2 || G.polar(e.c, e.a2, e.r);
            wp(13, e.c); wp(14, q1); wp(15, e.c); wp(10, q2); wp(16, G.polar(e.c, e.a1 + G.sweep(e.a1, e.a2) / 2, e.r)); wp(11, tp); wi(70, 34 | tu); w(1, dimTxtOut(e));
          }
          if (e.ta) w(53, G.deg(e.ta));
          E.dimXdata(e, w, wi, null);
          const ob = e.ov && E.Arrows.isBlk(e.ov.dimblk) ? { dimblk: e.ov.dimblk, ...(e.ov.dimblk1 ? { dimblk1: e.ov.dimblk1, dimblk2: e.ov.dimblk2 } : {}) } : null, hasTol = e.tol && e.tol.mode && e.tol.mode !== 'none'; // R12 không có handle khối mũi tên
          if (hasTol || ob) { const js = JSON.stringify({ t: 'tol', ...(hasTol ? { tol: e.tol, txt: e.txt || '' } : {}), ...(ob ? { ob } : {}) }); w(1001, 'CADIQQ'); for (let k = 0; k < js.length; k += 240) w(1000, js.slice(k, k + 240)); }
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
    const entPart = out.splice(0); if (r12img) CAD.DXF.lastWarnings.push(CAD.t(`DXF R12 không có ảnh: ${r12img} ảnh không được lưu vào file.`));
    // Khối người dùng: mọi khối có tên + khối vô danh còn dùng
    const used = CAD.Blocks.keepNames(doc);
    for (const [k, b] of Object.entries(doc.blocks)) {
      if (!used.has(k)) continue;
      w(0, 'BLOCK'); w(8, '0'); w(2, bkn(b.name)); wi(70, (k.startsWith('*') ? 1 : 0) | (b.ents.some((x) => x.type === 'attdef') ? 2 : 0) | (b.xref ? (b.xref.ov ? 12 : 4) : 0)); wp(10, b.base || { x: 0, y: 0 }); w(3, bkn(b.name)); if (b.xref) w(1, esc(b.xref.path));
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
    { const N = {}; for (const k in nmx) if (nmx[k].size) N[k] = [...nmx[k].values()]; if (Object.keys(N).length) { const s = 'CADIQQ_NAMES ' + JSON.stringify(N).replace(/[^\x20-\x7e]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')); const L = []; for (let i = 0; i < s.length; i += 200) L.push('999', '|' + s.slice(i, i + 200) + '|'); save0.unshift(...L); } }
    const all = save0.concat(blkPart, entPart);
    all.push('  0', 'EOF');
    return all.join('\r\n') + '\r\n';
  }

  CAD.Native = Native;
  CAD.DXF = { parse, load, save, decodeBytes, mtextPlain, parts: { bspline, zFit, tiltPts }, _int: { decodeBytes, gv, PS_IX } }; // parts: cho phép thử; _int: cho bộ đọc JS cũ (backup/)
})(globalThis.CAD = globalThis.CAD || {});
