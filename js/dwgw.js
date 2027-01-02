/* CADIQQ 2D - Ghi file DWG 2000 (AC1015), 2004 (AC1018), 2007 (AC1021), 2010 (AC1024), 2013 (AC1027) và 2018 (AC1032) bằng mã riêng viết bằng Rust
   (rust/dwgread/src/dwgw.rs, chạy dạng WebAssembly qua js/dwgrs.js) — không cần ODA File Converter.
   Cách làm: bản vẽ → băng ghi của bộ ghi DXF R2018 (js/dxf2018.js) → Rust mã hoá từng bản ghi thành đối tượng DWG và ghép vỏ file.
   Phần ở đây: chuẩn bị băng dòng, hình ACIS của REGION (bộ ACIS bằng JS), ngày giờ / GUID; kiểm tra đọc lại sau khi ghi.
   Bản JS cũ (cùng kết quả từng byte) ở backup/js/dwgw-js.js, chỉ dùng cho phép thử. */
(function (CAD) {
  'use strict';
  const VERS = { AC1015: 15, AC1018: 18, AC1021: 21, AC1024: 24, AC1027: 27, AC1032: 32 };

  /** Nội dung DXF có sẵn (opts.dxf, phép thử) → băng: loại (0 mã, 1 số thực, 3 chữ) + giá trị (số, hoặc chỉ số trong bảng chữ) */
  function tapeOf(L) {
    const n = L.length - (L.length & 1); const K = new Uint8Array(n), V = new Float64Array(n); const strs = [], idx = new Map();
    for (let i = 0; i < n; i++) {
      const x = L[i];
      if (!(i & 1)) { const c = typeof x === 'number' ? x : parseInt(x, 10); K[i] = 0; V[i] = Number.isFinite(c) ? c : -1; continue; }
      if (typeof x === 'number') { K[i] = 1; V[i] = x; continue; }
      const s = String(x); let k = idx.get(s); if (k === undefined) { k = strs.length; strs.push(s); idx.set(s, k); } K[i] = 3; V[i] = k;
    }
    return { K, V, n, strs };
  }

  /** REGION trong nội dung DXF có sẵn: SAB theo handle (ACDSDATA: 320 handle, 310 hex) → [handle, SAB] */
  function acdsOf(L) {
    const out = [], A = CAD.ACIS; if (!A) return out;
    for (let i = 0; i + 1 < L.length; i += 2) {
      if (!(+L[i] === 0 && String(L[i + 1]).trim() === 'ACDSRECORD')) continue;
      let h = null; const hx = [];
      for (let j = i + 2; j + 1 < L.length && +L[j] !== 0; j += 2) { const c = +L[j], v = L[j + 1]; if (c === 320) h = parseInt(String(v).trim(), 16); else if (c === 310) hx.push(String(v).trim()); }
      if (h == null || !hx.length || !Number.isFinite(h)) continue;
      out.push([h, A.hexBytes(hx.join(''))]);
    }
    return out;
  }
  /** REGION [handle, SAB] → điểm khung dây và dữ liệu ACIS trong đối tượng cho từng đời */
  function regionsOf(acds, ver) {
    const out = [], A = CAD.ACIS; if (!A) return out;
    for (const [hx, sab] of acds) {
      const h = typeof hx === 'string' ? parseInt(hx, 16) : hx; if (!sab.length) continue;
      const loops = (A.regionLoops(sab) || []).map((l) => l.pts);
      const p0 = loops.length && loops[0].length ? loops[0][0] : { x: 0, y: 0 };
      let data = null;
      if (ver < 18) { if (loops.length) { const t = A.encodeSat(A.fromLoops(loops, 'sat')); data = new Uint8Array(t.length); for (let k = 0; k < t.length; k++) data[k] = t.charCodeAt(k) & 0xff; } }
      else if (ver < 27) data = sab[0] === 0x41 && sab[1] === 0x43 ? sab : A.fromLoops(loops, 'acis'); // ASM (2013+) → dựng lại dạng ACIS cho 2004–2010
      out.push({ h, sab, p0, data });
    }
    return out;
  }

  /** Khối tuỳ chọn gửi sang Rust (xem opts_from trong dwgw.rs) */
  function optsBytes(ver, regions) {
    const now = CAD.DWG.FIX_NOW != null ? new Date(CAD.DWG.FIX_NOW) : new Date(); // FIX_NOW / FIX_RAND: cố định để phép thử so từng byte
    const jd = now.getTime() / 864e5 + 2440587.5; const jDay = Math.floor(jd), jMs = Math.round((jd - jDay) * 864e5);
    const guid = () => '{' + 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => { const r = (CAD.DWG.FIX_RAND ? CAD.DWG.FIX_RAND() : Math.random()) * 16 | 0; return (ch === 'x' ? r : (r & 3) | 8).toString(16).toUpperCase(); }) + '}';
    const g1 = guid(), g2 = guid();
    let n = 12 + 76 + 4; for (const r of regions) n += 24 + 4 + r.sab.length + 4 + (r.data ? r.data.length : 0);
    const u = new Uint8Array(n), dv = new DataView(u.buffer); let p = 0;
    const u32 = (v) => { dv.setUint32(p, v >>> 0, true); p += 4; }, f64 = (v) => { dv.setFloat64(p, v, true); p += 8; };
    u32(ver); u32(jDay); u32(jMs); for (const g of [g1, g2]) for (let k = 0; k < 38; k++) u[p++] = g.charCodeAt(k);
    u32(regions.length);
    for (const r of regions) { f64(r.h); f64(+r.p0.x || 0); f64(+r.p0.y || 0); u32(r.sab.length); u.set(r.sab, p); p += r.sab.length; if (r.data) { u32(r.data.length); u.set(r.data, p); p += r.data.length; } else u32(0xffffffff); }
    return u;
  }

  /* ================== Ghi ================== */
  /** Bản vẽ → DWG (Uint8Array). opts.version: 'AC1015' (mặc định) | 'AC1018' | 'AC1021' | 'AC1024' | 'AC1027' | 'AC1032'; opts.dxf: dùng sẵn nội dung DXF R2018 (để thử) */
  function write(doc, opts = {}) {
    const ver = VERS[opts.version] || 15;
    if (!CAD.DWGRS || !CAD.DWGRS.dwgWrite) throw new Error('Thiếu bộ ghi DWG (WebAssembly)');
    let t; if (opts.dxf) { const L = opts.dxf.split(/\r?\n/); t = tapeOf(L); t.acds = acdsOf(L); } else t = CAD.DXF.save2018(doc, { tape: true, era: ver, mlFlat: ver < 32, vidRt: ver < 24, fitKp: ver >= 27, dimFx: ver < 21 });
    const u = CAD.DWGRS.dwgWrite(t.K, t.V, t.n, t.strs, optsBytes(ver, regionsOf(t.acds, ver)));
    if (!u) throw new Error('Bộ ghi DWG (WebAssembly) chưa sẵn sàng' + (CAD.DWGRS.failed ? ': ' + CAD.DWGRS.failed : ''));
    return u;
  }

  /* ================== Kiểm tra sau khi ghi ================== */
  /** Tóm tắt bản vẽ để đối chiếu: số đối tượng theo loại ở từng không gian, layer, khối, layout, tổng toạ độ điểm chính, giá trị thuộc tính */
  function summary(doc) {
    const pts = ['p', 'p1', 'p2', 'c'];
    const NI = CAD.Native ? CAD.Native.inserts(doc) : { out: new Map(), skip: new Set() }; // MLINE, OLE ghi thành đối tượng gốc: khối ẩn danh của chúng không ghi
    const one = (L) => {
      const t = {}; let xy = 0, att = 0, attLen = 0;
      L = L.filter((e) => e.hid !== 2); // lưu ở trạng thái ẩn: đọc lại nằm ở CAD.Keep.Inv
      for (const e of L) {
        t[e.type] = (t[e.type] || 0) + 1;
        if (e.atts) for (const v of Object.values(e.atts)) if (v != null && v !== '') { att++; attLen += String(v).length; }
        const N = NI.out.get(e); if (N && N.mln) { const q = N.mln.v[0].p; t.mline = (t.mline || 0) + 1; xy += Math.abs(q.x) + Math.abs(q.y); continue; }
        for (const k of pts) { const q = e[k]; if (q && isFinite(q.x) && isFinite(q.y)) xy += Math.abs(q.x) + Math.abs(q.y); }
      }
      return { n: L.length, t, xy, att, attLen };
    };
    const blocks = {}; for (const [k, b] of Object.entries(doc.blocks || {})) if (!NI.skip.has(k.toUpperCase())) blocks[k.toUpperCase()] = ((b && b.ents) || []).length;
    return {
      model: one(doc.model),
      layouts: Object.fromEntries((doc.layouts || []).map((l) => [l.name.toUpperCase(), one(l.ents)])),
      layers: doc.layers.map((l) => l.name.toUpperCase()).sort(),
      blocks,
    };
  }
  /** Đọc lại nội dung DWG vừa ghi (u8) bằng bộ đọc riêng và so với bản vẽ đang mở.
   *  Trả về danh sách chỗ lệch (rỗng = khớp). Đọc lỗi cũng trả về một dòng lỗi. */
  function verify(doc, u8) {
    if (CAD.Xref) doc = CAD.Xref.forSave(doc);
    const diffs = [];
    let a, b;
    try {
      a = summary(doc);
      const d2 = new CAD.Doc(); CAD.DXF.load(d2, u8); b = summary(d2);
    } catch (e) { return ['Không đọc lại được file vừa ghi: ' + e.message]; }
    const near = (x, y) => Math.abs(x - y) <= 1e-6 * Math.max(1, Math.abs(x), Math.abs(y));
    const cmpSpace = (name, x, y) => {
      if (!y) { diffs.push(`${name}: mất cả không gian`); return; }
      if (x.n !== y.n) diffs.push(`${name}: ${x.n} → ${y.n} đối tượng`);
      for (const k of new Set([...Object.keys(x.t), ...Object.keys(y.t)])) if ((x.t[k] || 0) !== (y.t[k] || 0)) diffs.push(`${name}: ${k} ${x.t[k] || 0} → ${y.t[k] || 0}`);
      if (!near(x.xy, y.xy)) diffs.push(`${name}: toạ độ lệch (${x.xy} → ${y.xy})`);
      if (x.att !== y.att || x.attLen !== y.attLen) diffs.push(`${name}: giá trị thuộc tính ${x.att} → ${y.att}`);
    };
    cmpSpace('Model', a.model, b.model);
    for (const [k, v] of Object.entries(a.layouts)) cmpSpace('Layout ' + k, v, b.layouts[k]);
    const lost = a.layers.filter((n) => !b.layers.includes(n)); if (lost.length) diffs.push('Mất layer: ' + lost.slice(0, 5).join(', ') + (lost.length > 5 ? '…' : ''));
    // khối ẩn danh (*U, *D, *X…): DWG chỉ lưu tiền tố, số thứ tự do bên đọc đánh lại → so theo tập kích thước của từng tiền tố
    const anon = (k) => /^\*[A-Z]/.test(k) && !/^\*(MODEL|PAPER)_SPACE/.test(k);
    for (const [k, n] of Object.entries(a.blocks)) if (anon(k)) continue; else if (n && b.blocks[k] == null) diffs.push('Mất khối ' + k); else if (n && b.blocks[k] !== n) diffs.push(`Khối ${k}: ${n} → ${b.blocks[k]} đối tượng`);
    const sizes = (bl) => { const m = {}; for (const [k, n] of Object.entries(bl)) if (anon(k) && n) (m[k[1]] = m[k[1]] || []).push(n); for (const v of Object.values(m)) v.sort((x, y) => x - y); return m; };
    const sa = sizes(a.blocks), sb = sizes(b.blocks);
    for (const [p, v] of Object.entries(sa)) { const w = sb[p] || []; if (v.join() !== w.join()) diffs.push(`Khối ẩn danh *${p}…: ${v.length} khối (${v.reduce((x, y) => x + y, 0)} đối tượng) → ${w.length} khối (${w.reduce((x, y) => x + y, 0)} đối tượng)`); }
    return diffs;
  }

  CAD.DWG = Object.assign(CAD.DWG || {}, { write, verify, summary });
})(typeof globalThis !== 'undefined' ? globalThis.CAD : self.CAD);
