/* CADIQQ - Bảng kiểu nét in theo màu (.ctb) và theo tên (.stb) của AutoCAD: đọc, ghi, bảng có sẵn, áp dụng khi in và khi hiện trong layout.
   Tệp .ctb: dòng đầu "PIAFILEVERSION_2.0,CTBVER1,compress", "pmzlibcodec", 3 số nguyên (adler32 phần nén, cỡ gốc, cỡ nén), rồi chữ nén zlib.
   Một kiểu nét của một màu: { col, pol, scr, lt, ad, lw, fill, end, join, desc, pen, vpen, lps }
     col: null = theo đối tượng | '#rrggbb';  pol: 1 hoà màu, 2 thang xám;  scr: độ đậm 0–100
     lt: 31 = theo đối tượng | 0–30;  lw: 0 = theo đối tượng | k = dòng thứ k trong lws;  fill 73, end 4, join 5 = theo đối tượng
   Số đo màu, thang xám, độ đậm, mẫu nét, mẫu tô lấy từ bản in PDF của AutoCAD 2027. Đối tượng màu RGB không theo bảng .ctb (như AutoCAD).
   Bảng .stb: T.named, mỗi kiểu có tên (s.name; "Normal" luôn đứng đầu), áp cho mọi màu, kể cả RGB. Kiểu của đối tượng: e.pst, không có thì layer.pst; bản vẽ dùng kiểu theo tên có doc.pst (PSTYLEMODE = 0). */
(function (CAD) {
  'use strict';
  const LWS = [0, 0.05, 0.09, 0.1, 0.13, 0.15, 0.18, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5, 0.53, 0.6, 0.65, 0.7, 0.8, 0.9, 1, 1.06, 1.2, 1.4, 1.58, 2, 2.11];
  /** Kiểu nét in 0–30: [tên, mẫu mm: nét, hở, nét, hở…] (0 = chấm) */
  const D = 1.52, LT = [['Solid', []], ['Dashed', [3.81, 2.54]], ['Dotted', [0, 2.54]], ['Dash Dot', [3.3, D, 0, D]], ['Short Dash', [3.18, 9.53]], ['Medium Dash', [6.35, 6.35]], ['Long Dash', [9.53, 3.18]],
    ['Short Dash x2', [6.35, 19.05]], ['Medium Dash x2', [12.7, 12.7]], ['Long Dash x2', [19.05, 6.35]], ['Medium Long Dash', [7.62, 5.08]], ['Medium Dash Short Dash Short Dash', [5.08, D, D, D, D, D]],
    ['Long Dash Short Dash', [8.89, 1.27, 1.27, 1.27]], ['Long Dash Dot Dot', [8.89, 1.27, 0, 1.27, 0, 1.27]], ['Long Dash Dot', [10.16, 1.27, 0, 1.27]], ['Medium Dash Dot Short Dash Dot', [6.35, 1.27, 0, 1.27, 1.27, 1.27, 0, 1.27]],
    ['Sparse Dot', [0, 12.7]], ['ISO Dash', [5.97, D]], ['ISO Dash Space', [5.97, 9.02]], ['ISO Long Dash Dot', [11.94, D, 0, D]], ['ISO Long Dash Double Dot', [11.94, D, 0, D, 0, D]], ['ISO Long Dash Triple Dot', [11.94, D, 0, D, 0, D, 0, D]],
    ['ISO Dot', [0, 10.03]], ['ISO Long Dash Short Dash', [11.94, D, 3.05, D]], ['ISO Long Dash Double Short Dash', [11.94, D, 3.05, D, 3.05, D]], ['ISO Dash Dot', [5.97, D, 0, D]], ['ISO Double Dash Dot', [5.97, D, 5.97, D, 0, D]],
    ['ISO Dash Double Dot', [5.97, D, 0, D, 0, D]], ['ISO Double Dash Double Dot', [5.97, D, 5.97, D, 0, D, 0, D]], ['ISO Dash Triple Dot', [5.97, D, 0, D, 0, D, 0, D]], ['ISO Double Dash Triple Dot', [5.97, D, 5.97, D, 0, D, 0, D, 0, D]]];
  const FILLS = ['Solid', 'Checkerboard', 'Crosshatch', 'Diamonds', 'Horizontal Bars', 'Slant Left', 'Slant Right', 'Square Dots', 'Vertical Bars']; // 64–72
  const ENDS = ['Butt', 'Square', 'Round', 'Diamond'], JOINS = ['Miter', 'Bevel', 'Round', 'Diamond'];
  const OBJ = { col: null, pol: 1, scr: 100, lt: 31, ad: true, lw: 0, fill: 73, end: 4, join: 5 };
  const pen = (o) => Object.assign({}, OBJ, o || {});
  const make = (name, fn, desc = '') => ({ name, desc, lws: LWS.slice(), st: Array.from({ length: 255 }, (_, i) => pen(fn ? fn(i + 1) : null)) });

  /** Bảng theo tên: defs = [[tên, thuộc tính]] sau kiểu Normal */
  const makeNamed = (name, defs, desc = '') => ({ name, desc, named: true, lws: LWS.slice(), st: [['Normal', null], ...(defs || [])].map(([n, o]) => Object.assign(pen(o), { name: n })) });

  /* ---------- Màu ---------- */
  const hex = (r, g, b) => '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  const rgbOf = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
  /** Màu in của số màu ACI: bản in AutoCAD dùng bảng màu khác màn hình ở các màu đậm (12, 14, 250…); 7 in đen */
  const GREY = [84, 118, 152, 186, 219, 250], VAL = [255, 221, 184, 149, 114];
  function aciPlot(c) {
    c = Math.abs(c) || 7; if (c === 7) return '#000000'; if (c === 8) return '#808080'; if (c === 9) return '#dcdcdc'; if (c < 10 || c > 255) return CAD.ACI[c] || '#000000'; if (c >= 250) return hex(GREY[c - 250], GREY[c - 250], GREY[c - 250]);
    const V = VAL[(c % 10) >> 1], q = rgbOf(CAD.ACI[c - (c % 10)]).map((v) => (v * V) / 255); return c % 2 ? hex(...q.map((v) => v + (V - v) / 2 - 0.25)) : hex(...q);
  }
  /** Màu màn hình của ACI trong bảng DWF Virtual Pens của AutoCAD */
  const G2 = [84, 118, 152, 186, 220, 252], V2 = [255, 165, 127, 76, 38];
  function aciScr(c) {
    if (c === 7) return '#000000'; if (c < 10) return CAD.ACI[c].toLowerCase(); if (c === 10) return '#ff0101'; if (c >= 250) return hex(G2[c - 250], G2[c - 250], G2[c - 250]);
    const V = V2[(c % 10) >> 1], q = rgbOf(CAD.ACI[c - (c % 10)]).map((v) => ((v >= 128 ? v - 1 + (v === 255 ? 1 : 0) : v === 64 || v === 191 ? 63 : v) * V) / 255);
    return hex(...q.map((v) => Math.floor((c % 2 ? v + (V - v) / 2 : v) + 0.02)));
  }
  const grey = (s) => { const [r, g, b] = rgbOf(s); const v = Math.floor(0.299 * r + 1e-9) + Math.floor(0.587 * g + 1e-9) + Math.floor(0.114 * b + 1e-9); return hex(v, v, v); };
  const screen = (s, k) => (k >= 100 ? s : hex(...rgbOf(s).map((v) => Math.ceil(255 - ((255 - v) * Math.max(0, k)) / 100 - 1e-9)))); // làm tròn lên như bản in PDF của AutoCAD 2026
  /** Bút in của màu aci theo bảng T: { col, lw (mm | null), dash (mm | null), cap, join, fill (65–72 | 0) } */
  function penOf(T, aci) {
    const c = Math.abs(aci) || 7; return penBy(T, T && !T.named ? T.st[c - 1] : null, aciPlot(c));
  }
  /** Bút in của kiểu s cho đối tượng có màu in own */
  function penBy(T, s, own) {
    if (!s) return { col: own, lw: null, dash: null, cap: null, join: null, fill: 0 };
    let col = s.col || own; if (s.pol & 2) col = s.col ? own : grey(col); // vừa đặt màu riêng vừa bật thang xám: AutoCAD 2027 in màu của đối tượng
    return { col: screen(col, s.scr), lw: s.lw > 0 && T.lws[s.lw - 1] != null ? T.lws[s.lw - 1] : null, dash: s.lt >= 0 && s.lt < 31 ? LT[s.lt][1] : null, cap: ['butt', 'square', 'round', 'square'][s.end] || null, join: ['miter', 'bevel', 'round', 'bevel'][s.join] || null, fill: s.fill > 64 && s.fill < 73 ? s.fill : 0 };
  }

  const key = (n) => String(n || '').trim().replace(/_/g, ' ').toUpperCase();
  /** Kiểu có tên n trong bảng .stb; không có: Normal */
  function styleOf(T, n) { let m = T.ix; if (!m || m.size !== T.st.length || T.ixs !== T.st) { m = new Map(T.st.map((s) => [key(s.name), s])); Object.defineProperty(T, 'ix', { value: m, configurable: true, writable: true }); Object.defineProperty(T, 'ixs', { value: T.st, configurable: true, writable: true }); } return m.get(key(n)) || T.st[0]; }
  /** Bảng dùng được cho bản vẽ: .stb cho bản vẽ dùng kiểu theo tên, .ctb cho bản vẽ dùng kiểu theo màu */
  const fits = (doc, name) => !name || /\.stb$/i.test(name) === !!doc.pst;
  /** Hàm e → bút in của đối tượng theo bảng T (null: không dùng bảng) */
  function pens(doc, T) {
    const m = new Map(), rgb = (a) => ({ col: a.toLowerCase(), lw: null, dash: null, cap: null, join: null, fill: 0 }); if (T && !!T.named !== !!doc.pst) T = null;
    return (e) => {
      const a = doc.aciOf(e), hx = typeof a === 'string' && a[0] === '#', k = hx ? a : Math.abs(a) || 7; if (hx && !(T && T.named)) return rgb(a); // màu RGB không theo bảng .ctb
      const n = T && T.named ? doc.pstOf(e) : '', K = n + '|' + k; let P = m.get(K); if (!P) m.set(K, (P = T && T.named ? penBy(T, styleOf(T, n), hx ? a.toLowerCase() : aciPlot(k)) : penOf(T, k))); return P;
    };
  }
  /** Bộ tra màu, kiểu nét, bề dày để vẽ trên màn hình như bản in (gắn vào doc._ps khi vẽ tờ giấy) */
  const LTN = (i) => '\x01PS' + i; let ltOn = false;
  function live(doc, T, unit) {
    if (!ltOn) { ltOn = true; LT.forEach((q, i) => Object.defineProperty(CAD.LINETYPES, LTN(i), { value: { desc: q[0], pat: q[1].map((v, j) => (j % 2 ? -v : v)), mm: true }, enumerable: false })); }
    const P0 = pens(doc, T), rev = new Map(); for (let i = 255; i > 0; i--) if (CAD.ACI[i]) rev.set(CAD.ACI[i].toLowerCase(), i);
    const P = (e) => (e.cx && rev.has(String(e.color).slice(0, 7).toLowerCase()) ? P0(Object.assign({}, e, { color: rev.get(String(e.color).slice(0, 7).toLowerCase()) })) : P0(e)), ix = new Map(LT.map((q, i) => [q[1], i]));
    return { u: unit || 1, col: (e) => { const c = P(e).col; return c === '#ffffff' ? '#fefefe' : c; }, lt: (e) => { const q = P(e).dash; return q ? LTN(ix.get(q)) : null; }, lw: (e) => P(e).lw }; // trắng đặt trong bảng: in trắng, không đổi thành đen như màu 7
  }

  /* ---------- Đọc / ghi tệp ---------- */
  const adler = (u) => { let a = 1, b = 0; for (let i = 0; i < u.length; i++) { a = (a + u[i]) % 65521; b = (b + a) % 65521; } return ((b << 16) | a) >>> 0; };
  const pipe = async (u8, S) => new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(S)).arrayBuffer());
  /** Bung zlib: có thể có byte thừa sau dữ liệu nén → cắt đúng cỡ nén ghi trong tệp */
  const inflate = (u8) => pipe(u8, new DecompressionStream('deflate')), deflate = (u8) => pipe(u8, new CompressionStream('deflate'));
  const latin = (u) => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); return s; };
  /** Chữ trong bảng → cây { khoá: giá trị | nhánh } */
  function tree(txt) {
    const L = txt.split(/\r?\n/), top = {}, st = [top];
    for (const l0 of L) {
      const l = l0.trim(); if (!l) continue; let m;
      if (l === '}') { if (st.length > 1) st.pop(); continue; }
      if ((m = /^([^={]+)\{$/.exec(l))) { const o = {}; st[st.length - 1][m[1]] = o; st.push(o); continue; }
      const i = l.indexOf('='); if (i > 0) { let v = l.slice(i + 1); if (v[0] === '"') v = v.slice(1).replace(/"$/, ''); st[st.length - 1][l.slice(0, i)] = v; }
    }
    return top;
  }
  const num = (v, d) => { const n = parseFloat(v); return isFinite(n) ? n : d; };
  function fromText(txt, name) {
    const r = tree(txt), named = /\.stb$/i.test(name); if (!r.plot_style || (!named && String(r.aci_table_available || '').toUpperCase() !== 'TRUE')) throw new Error(named ? 'không phải bảng kiểu nét theo tên (.stb)' : 'không phải bảng kiểu nét theo màu (.ctb)');
    const lt = r.custom_lineweight_table || {}, lws = []; for (let i = 0; lt[i] != null; i++) lws.push(num(lt[i], 0));
    const T = named ? makeNamed(name, null, r.description || '') : make(name, null, r.description || ''); if (lws.length) T.lws = lws; T.x = { sf: num(r.scale_factor, 1), af: r.apply_factor || 'FALSE', un: r.custom_lineweight_display_units || '0' };
    for (let i = 0; i < (named ? 2000 : 255); i++) {
      const s = r.plot_style[i]; if (!s) { if (named) break; continue; } let pol = num(s.color_policy, 1) | 0; const c = num(s.color, -1) | 0; if (!(pol & 4) && c !== -1 && c !== -1006632961 && (num(s.mode_color, -1) | 0) === c) pol = (pol & 1) | 4; // Autodesk-MONO.stb: ghi màu đen nhưng không bật cờ màu riêng, AutoCAD 2026 vẫn in màu đó
      T.st[i] = { col: pol & 4 && c !== -1 && c !== -1006632961 ? '#' + (c & 0xffffff).toString(16).padStart(6, '0') : null, pol: pol & 3, scr: Math.max(0, Math.min(100, num(s.screen, 100))), lt: num(s.linetype, 31) | 0, ad: String(s.adaptive_linetype || 'TRUE').toUpperCase() !== 'FALSE',
        lw: Math.max(0, num(s.lineweight, 0) | 0), fill: num(s.fill_style, 73) | 0, end: num(s.end_style, 4) | 0, join: num(s.join_style, 5) | 0 };
      if (named) T.st[i].name = String(s.localized_name || s.name || 'Style ' + i).trim();
      if (s.description) T.st[i].desc = s.description; const p = num(s.physical_pen_number, 0) | 0, v = num(s.virtual_pen_number, 0) | 0, k = num(s.linepattern_size, 0.5); if (p) T.st[i].pen = p; if (v) T.st[i].vpen = v; if (k !== 0.5) T.st[i].lps = k;
    }
    return T;
  }
  const F1 = (v) => (Number.isInteger(+v) ? (+v).toFixed(1) : String(+v)), clean = (s) => String(s || '').replace(/[\r\n{}]/g, ' ').replace(/[^\x20-\xff]/g, '?');
  function toText(T) {
    const x = T.x || { sf: 1, af: 'FALSE', un: '0' }, o = [`description="${clean(T.desc)}`, `aci_table_available=${T.named ? 'FALSE' : 'TRUE'}`, `scale_factor=${F1(x.sf)}`, `apply_factor=${x.af}`, `custom_lineweight_display_units=${x.un}`];
    if (!T.named) { o.push('aci_table{'); for (let i = 0; i < 255; i++) o.push(` ${i}="Color_${i + 1}`); o.push('}'); } o.push('plot_style{');
    T.st.forEach((s, i) => {
      const c = s.col ? (0xc2000000 | parseInt(s.col.slice(1), 16)) | 0 : -1; // 0xC2 RRGGBB: màu RGB đặt trong bảng
      o.push(` ${i}{`, `  name="${T.named ? clean(s.name).replace(/ /g, '_') : 'Color_' + (i + 1)}`, `  localized_name="${T.named ? clean(s.name) : 'Color_' + (i + 1)}`, `  description="${clean(s.desc)}`, `  color=${c}`, ...(s.col ? [`  mode_color=${c}`] : []), `  color_policy=${(s.pol & 3) | (s.col ? 4 : 0)}`, `  physical_pen_number=${s.pen || 0}`, `  virtual_pen_number=${s.vpen || 0}`,
        `  screen=${Math.round(s.scr)}`, `  linepattern_size=${s.lps || 0.5}`, `  linetype=${s.lt}`, `  adaptive_linetype=${s.ad ? 'TRUE' : 'FALSE'}`, `  lineweight=${s.lw}`, `  fill_style=${s.fill}`, `  end_style=${s.end}`, `  join_style=${s.join}`, ' }');
    });
    o.push('}', 'custom_lineweight_table{', ...T.lws.map((v, i) => ` ${i}=${F1(v)}`), '}', ''); return o.join('\n');
  }
  const HEADS = { c: 'PIAFILEVERSION_2.0,CTBVER1,compress\r\npmzlibcodec', s: 'PIAFILEVERSION_2.0,STBVER1,compress\r\npmzlibcodec' };
  /** Đọc tệp .ctb, .stb → bảng */
  async function parse(bytes, name) {
    const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes); const hd = latin(u.subarray(0, 80));
    const stb = /^PIAFILEVERSION_[\d.]+,STBVER/.test(hd), ext = stb ? '.stb' : '.ctb'; if (/^PIAFILEVERSION/.test(hd) && !String(name).toLowerCase().endsWith(ext)) name = String(name || 'a').replace(/\.[cs]tb$/i, '') + ext; const k = hd.indexOf('pmzlibcodec'); if (!/^PIAFILEVERSION/.test(hd) || k < 0) throw new Error('không phải tệp .ctb hoặc .stb');
    const p = k + 11, dv = new DataView(u.buffer, u.byteOffset, u.byteLength), raw = dv.getUint32(p + 4, true), n = dv.getUint32(p + 8, true); if (raw > 16 * 1048576) throw new Error('tệp bảng nét in hỏng');
    let z; try { z = await inflate(u.subarray(p + 12, n > 0 && p + 12 + n <= u.length ? p + 12 + n : u.length)); } catch (e) { throw new Error('tệp bảng nét in hỏng'); }
    return fromText(latin(z), name);
  }
  /** Bảng → byte của tệp .ctb, .stb (AutoCAD đọc được) */
  async function write(T) {
    const HEAD = HEADS[T.named ? 's' : 'c'], t = toText(T), raw = Uint8Array.from(t, (c) => c.charCodeAt(0) & 255), z = await deflate(raw), out = new Uint8Array(HEAD.length + 12 + z.length), dv = new DataView(out.buffer);
    for (let i = 0; i < HEAD.length; i++) out[i] = HEAD.charCodeAt(i); dv.setUint32(HEAD.length, adler(z), true); dv.setUint32(HEAD.length + 4, raw.length, true); dv.setUint32(HEAD.length + 8, z.length, true); out.set(z, HEAD.length + 12); return out;
  }

  /* ---------- Bảng có sẵn (dựng theo quy tắc, cùng tên với AutoCAD) ---------- */
  const BUILTIN = {
    'acad.ctb': () => make('acad.ctb'), 'monochrome.ctb': () => make('monochrome.ctb', () => ({ col: '#000000' })), 'Grayscale.ctb': () => make('Grayscale.ctb', () => ({ pol: 3 })),
    'DWF Virtual Pens.ctb': () => make('DWF Virtual Pens.ctb', (c) => ({ col: aciScr(c), lw: 1, ad: false, pen: 1, vpen: c })),
    'Fill Patterns.ctb': () => make('Fill Patterns.ctb', (c) => (c <= 9 ? { fill: 63 + c } : null)),
    ...Object.fromEntries([100, 75, 50, 25].map((k) => [`Screening ${k}%.ctb`, () => make(`Screening ${k}%.ctb`, () => ({ scr: k }))])),
    'acad.stb': () => makeNamed('acad.stb', [['Style 1', null]]), 'monochrome.stb': () => makeNamed('monochrome.stb', [['Style 1', { col: '#000000' }]]),
  };
  const okName = (n) => /^[^\\/:*?"<>|]{1,120}\.[cs]tb$/i.test(String(n || '')) && !/^\.+[cs]tb$/i.test(n);

  /* ---------- Kho bảng: thư mục của CADIQQ → thư mục AutoCAD → bảng có sẵn ---------- */
  const LS = 'cadiqq.ctb', nat = () => (typeof window !== 'undefined' && window.cadNative && window.cadNative.ctbList ? window.cadNative : null);
  const mem = new Map(); // TÊN → bảng đã nạp
  const web = () => { try { return JSON.parse(localStorage.getItem(LS) || '{}'); } catch (e) { return {}; } };
  /** [{ name, src: 'user' | 'acad' | 'dir' | 'built' }] theo thứ tự tên; doc: chỉ loại bảng dùng được cho bản vẽ đó */
  async function list(doc) {
    const m = new Map(); for (const n of Object.keys(BUILTIN)) m.set(n.toUpperCase(), { name: n, src: 'built' });
    const N = nat(); let L = []; try { L = N ? await N.ctbList() : Object.keys(web()).map((n) => ({ name: n, src: 'user' })); } catch (e) { L = []; }
    for (const o of L.slice().reverse()) m.set(o.name.toUpperCase(), o); // chỗ đứng trước được ưu tiên
    return [...m.values()].filter((o) => !doc || fits(doc, o.name)).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  }
  /** Nạp bảng theo tên (null: không có) */
  async function load(name, fresh) {
    if (!okName(name)) return null; const K = name.toUpperCase(); if (!fresh && mem.has(K)) return mem.get(K);
    const N = nat(); let T = null, b = null;
    if (N) b = await N.ctbRead(name); else { const w = web(), k = Object.keys(w).find((x) => x.toUpperCase() === K); if (k) T = fromText(w[k], k); }
    if (b) T = await parse(b, name); if (!T) { const k = Object.keys(BUILTIN).find((x) => x.toUpperCase() === K); if (k) T = BUILTIN[k](); }
    if (T) mem.set(K, T); else mem.delete(K); return T;
  }
  /** Lưu vào thư mục bảng nét của CADIQQ (không đụng tệp của AutoCAD); trả về { path } | null */
  async function save(T) {
    if (!okName(T.name)) return null; const N = nat(); let r;
    if (N) r = await N.ctbSave(T.name, await write(T)); else { const w = web(); for (const k of Object.keys(w)) if (k.toUpperCase() === T.name.toUpperCase()) delete w[k]; w[T.name] = toText(T); try { localStorage.setItem(LS, JSON.stringify(w)); r = { path: T.name }; } catch (e) { r = null; } }
    if (r) mem.set(T.name.toUpperCase(), T); return r;
  }
  /** Xoá bảng trong thư mục của CADIQQ */
  async function remove(name) { if (!okName(name)) return false; mem.delete(name.toUpperCase()); const N = nat(); if (N) return N.ctbDel(name); const w = web(); for (const k of Object.keys(w)) if (k.toUpperCase() === name.toUpperCase()) delete w[k]; try { localStorage.setItem(LS, JSON.stringify(w)); } catch (e) { return false; } return true; }
  const clone = (T, name) => Object.assign(JSON.parse(JSON.stringify(T)), { name: name || T.name });
  /** Bảng đã nạp sẵn (undefined: chưa nạp, null: không có) */
  const peek = (name) => { const K = String(name || '').toUpperCase(); return mem.has(K) ? mem.get(K) : undefined; };
  /** Bảng theo màu → bảng theo tên: các màu cùng cách in chung một kiểu (Normal: như đối tượng). Trả về { T, of: số màu → tên kiểu } (như CONVERTCTB) */
  function toNamed(T, name) {
    const sig = (s) => JSON.stringify([s.col, s.pol, s.scr, s.lt, s.ad, s.lw, s.fill, s.end, s.join]), m = new Map([[sig(OBJ), 'Normal']]), N = makeNamed(name, null, T.desc), of = [null]; N.lws = T.lws.slice(); if (T.x) N.x = T.x;
    T.st.forEach((s) => { const k = sig(s); let n = m.get(k); if (!n) { n = 'Style ' + N.st.length; m.set(k, n); N.st.push(Object.assign({}, s, { name: n })); } of.push(n); }); return { T: N, of: (c) => of[Math.abs(c)] || 'Normal' };
  }
  /** Bảng đặt cho không gian đang in: L = layout (null: mô hình) */
  const nameOf = (doc, L) => (L ? L.ctb : doc.msPlot && doc.msPlot.ctb) || '';

  CAD.PStyle = { LWS, LT, FILLS, ENDS, JOINS, make, makeNamed, penOf, pens, live, styleOf, same: (a, b) => key(a) === key(b), fits, peek, toNamed, aciPlot, grey, screen, parse, write, toText, fromText, BUILTIN, okName, list, load, save, remove, clone, nameOf, forget: () => mem.clear() };
})(globalThis.CAD = globalThis.CAD || {});
