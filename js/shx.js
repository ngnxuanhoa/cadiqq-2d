/* CADIQQ 2D - Phông nét AutoCAD (SHX): tìm, nạp tệp phông theo kiểu chữ; đọc tệp và dựng nét chữ bằng Rust (rust/glkern/src/shx.rs).
   Chữ có kiểu chữ dùng phông .shx (vd txt, simplex, romans + bigfont gbcbig) vẽ bằng nét như AutoCAD khi tìm thấy tệp phông;
   không có tệp: vẫn vẽ bằng phông hệ thống như trước. Góc nghiêng (oblique) áp cho cả hai cách vẽ.
   Tệp phông không đi kèm CADIQQ: tìm trong thư mục bản vẽ, thư mục phông của CADIQQ và AutoCAD (bản cài đặt), hoặc nạp bằng lệnh SHXLOAD. */
'use strict';
(function () {
  const CAD = (typeof window !== 'undefined' ? window : globalThis).CAD = (typeof window !== 'undefined' ? window : globalThis).CAD || {};

  /* ================== Phông (rust/glkern/src/shx.rs giữ nội dung, dựng nét) ================== */
  const kern = (L) => CAD.Curves.kern(L, 'shx_run'), peek = (L) => CAD.Curves.peek(L, 'shx_run');
  const KIND = ['shapes', 'unifont', 'bigfont'], codes = (s) => { const L = [0]; for (const c of String(s)) L.push(c.codePointAt(0)); L[0] = L.length - 1; return L; };
  /** Đọc tệp SHX → { h: số phông trong Rust, kind: 'shapes'|'unifont'|'bigfont', above, below, modes, width, n: số hình, name } */
  function parse(u8) {
    if (!(u8 instanceof Uint8Array)) u8 = new Uint8Array(u8); const R = CAD.Curves.kern8(u8, 'shx_load'); if (!R.length) throw new Error('Không phải tệp phông SHX');
    return { h: R[0], kind: KIND[R[1]], above: R[2], below: R[3], modes: R[4], width: R[5], n: R[6], ranges: R[7], name: String.fromCharCode(...R.subarray(8)), w: new Map() };
  }
  /** Các dãy toạ độ xếp liền (số dãy, rồi độ dài + số của từng dãy) từ vị trí i */
  const polysOf = (R, i) => { const out = new Array(R[i++]); for (let k = 0; k < out.length; k++) { const n = R[i++]; const p = out[k] = new Array(n); for (let j = 0; j < n; j++) p[j] = R[i++]; } return out; };
  /** Nét một ký tự → { polys: [[x, y, x, y…]…] (đơn vị phông), adv, dy: bước bút } hoặc null; v: viết dọc */
  function glyph(F, code, v) { const R = peek([5, F.h, code, v ? 1 : 0]); return R.length ? { polys: polysOf(R, 2), adv: R[0], dy: R[1] } : null; }
  /** Phông có hướng dọc (byte chế độ = 2)? */
  const dual = (F) => !!(F && F.modes & 2);

  /* ================== Kho phông, tìm theo kiểu chữ ================== */
  const raw = new Map(); // tên → nội dung tệp (gửi cho luồng dựng hình)
  const fonts = new Map(); // tên thường (không đuôi) → phông | null (không có) | 'wait'
  const base = (f) => String(f || '').trim().replace(/^.*[\\/]/, '').toLowerCase();
  const names = new Map(); // tên tệp như ghi trong kiểu chữ → [là phông nét, tên thường] (hỏi lại cho từng chữ)
  const nameOf = (f) => { let q = names.get(f); if (!q) { const b = base(f); q = [!!b && (/\.shx$/.test(b) || !/\.\w{2,4}$/.test(b)), b.replace(/\.shx$/, '')]; if (names.size > 2000) names.clear(); names.set(f, q); } return q; };
  const isShx = (f) => nameOf(f)[0], key = (f) => nameOf(f)[1];
  function register(name, u8) {
    const k = key(name);
    try { const F = parse(u8), F0 = fonts.get(k); if (F0 && F0.h !== undefined) kern([7, F0.h]); F.file = k; for (const q of fonts.values()) if (q && q.w) q.w.clear(); fonts.set(k, F); raw.set(k, u8); verN++; return F; } catch (e) { fonts.set(k, null); return null; }
  }
  let verN = 0; // tăng mỗi khi có thêm phông (bố cục chữ đã nhớ phải tính lại)
  let loader = null, onLoaded = null, pend = new Set(), timer = null;
  /** Cần phông nào: gom yêu cầu, nạp nền (loader trả Uint8Array | null), xong thì gọi onLoaded để vẽ lại */
  function want(f) {
    const k = key(f); if (!k || fonts.has(k) || !loader) return;
    fonts.set(k, 'wait'); pend.add(k);
    if (!timer) timer = setTimeout(async () => {
      timer = null; const list = [...pend]; pend = new Set(); let any = false;
      for (const n of list) { let u = null; try { u = await loader(n + '.shx'); } catch (e) { u = null; } if (u && u.length) { if (register(n, u)) any = true; } else fonts.set(n, null); }
      if (onLoaded) onLoaded(any);
    }, 0);
  }
  const ready = (f) => { if (!isShx(f)) return null; const F = fonts.get(key(f)); if (F === undefined) { want(f); return null; } return F && F !== 'wait' ? F : null; };

  /** Kiểu chữ của đối tượng chữ trong bản vẽ hiện hành (CAD.curDoc) */
  const smap = new WeakMap();
  function styleOf(e, doc) {
    doc = doc || CAD.curDoc; const ts = doc && doc.syms && doc.syms.ts; if (!ts || !ts.length) return null;
    const n = String((e && e.style) || 'STANDARD').toUpperCase();
    let m = smap.get(ts); if (!m || m.n !== ts.length) { m = new Map(ts.map((t) => [String(t.n).toUpperCase(), t])); m.n = ts.length; smap.set(ts, m); }
    let t = m.get(n); if (!t) { t = ts.find((x) => String(x.n).toUpperCase() === n); if (t) m.set(n, t); }
    return t || null;
  }
  /** Phông nét cho đối tượng chữ: { F, B (bigfont) } hoặc null (vẽ bằng phông hệ thống) */
  function fontOf(e, doc) {
    if (CAD.SHX.off) return null;
    const s = styleOf(e, doc), t = e && e.fnt ? { f: e.fnt.f, b: e.fnt.b, cp: s && s.cp } : s; if (!t) return null; // e.fnt: phông riêng của một đoạn trong MTEXT
    const F = ready(t.f); if (!F || F.kind === 'bigfont') return null;
    const B = t.b ? ready(t.b) : null;
    return { F, B: B && B.kind === 'bigfont' ? B : null, cp: t.cp };
  }
  /** Góc nghiêng (độ) của chữ: của đối tượng (TEXT), nếu không có thì của kiểu chữ */
  function obliqueOf(e, doc) { if (e && e.ob != null) return +e.ob || 0; const t = styleOf(e, doc); return t ? +t.ob || 0 : 0; }

  /* ---------- ký tự → mã hình ---------- */
  const revCache = new Map();
  // giữ JS: bảng mã chỉ có ở TextDecoder của trình duyệt; mỗi bảng gửi sang Rust một lần
  const revMap = (enc, two) => { // bảng ngược: ký tự → mã byte theo bảng mã
    const k = enc + two; let m = revCache.get(k); if (m) return m; m = new Map();
    try {
      const d = new TextDecoder(enc, { fatal: true });
      if (!two) { for (let c = 128; c < 256; c++) { try { const s = d.decode(new Uint8Array([c])); if (s.length === 1 && !m.has(s)) m.set(s, c); } catch (e) { /* không có */ } } }
      else for (let a = 0x81; a < 0xff; a++) for (let b = 0x40; b < 0xff; b++) { try { const s = d.decode(new Uint8Array([a, b])); if (s.length === 1 && !m.has(s)) m.set(s, (a << 8) | b); } catch (e) { /* không có */ } }
    } catch (e) { /* trình duyệt không hỗ trợ bảng mã */ }
    revCache.set(k, m); return m;
  };
  /** Bảng mã của bigfont theo tên tệp (gbcbig, chineset, whgtxt, extfont…); không đoán được: GBK */
  const bigEnc = (B) => { const n = B.file || ''; return /^(gb|hz)/i.test(n) ? 'gbk' : /big5|chineset|^ct/i.test(n) ? 'big5' : /^wh|kor|^ks/i.test(n) ? 'euc-kr' : /ext|jis|japan|^@|^bigfont/i.test(n) ? 'shift_jis' : 'gbk'; };
  const sent = new Map();
  /** Số của bảng mã trong Rust (gửi khi gặp ký tự ngoài ASCII đầu tiên); B: bigfont dùng bảng này */
  const table = (enc, two, B) => { const k = enc + two; let n = sent.get(k); const fresh = n === undefined; if (fresh) sent.set(k, n = sent.size + 1); if (!fresh && !B) return n; const L = [6, n, B ? B.h : -1, 0]; if (fresh) { const m = revMap(enc, two); L[3] = m.size; for (const [c, v] of m) L.push(c.charCodeAt(0), v); } kern(L); return n; };
  const WIDE = /[^\0-\x7f]|\\U\+|%%/;
  /** Phông của dòng chữ gửi sang Rust: [phông chính, bigfont, bảng mã] */
  function wire(fo, s) { if (!fo) return [-1, -1, 0]; let n = 0; if (WIDE.test(s)) { if (fo.F.kind !== 'unifont') n = table(fo.cp || 'windows-1252', false); if (fo.B && !fo.B.enc) { table(bigEnc(fo.B), true, fo.B); fo.B.enc = true; } } return [fo.F.h, fo.B ? fo.B.h : -1, n]; }
  /** Đo dòng chữ: [bề rộng, khoảng trống sau nét cuối, mép trái, mép phải của nét] (đơn vị phông); nhớ theo phông */
  function gauge(fo, s) {
    const q = (fo.B ? fo.B.h : -1) + '|' + (fo.cp || ''); let m = fo.F.w.get(q); if (!m) fo.F.w.set(q, m = new Map()); let R = m.get(s); if (R) return R;
    R = kern([1, ...wire(fo, s), ...codes(s)]); if (m.size > 5000) m.clear(); m.set(s, R); return R;
  }
  /** Độ rộng dòng chữ cao h theo phông nét (null: không dùng phông nét) */
  function measure(e, s, h) { const fo = fontOf(e); return fo ? gauge(fo, s)[0] * (h / (fo.F.above || 1)) : null; }
  /** Khoảng trống sau nét cuối cùng của dòng chữ (AutoCAD căn giữa, căn phải theo nét, không theo bước chữ) */
  function trail(e, s, h) { const fo = fontOf(e); return fo ? gauge(fo, s)[1] * (h / (fo.F.above || 1)) : 0; }
  /* ---------- Chữ viết dọc (STYLE → Vertical, cờ 4 của kiểu chữ) — quy tắc đo từ AutoCAD 2027 ----------
     Gốc bút ở đỉnh, giữa ký tự đầu; dòng chữ chạy xuống theo trục y của chữ. Chỉ phông nét SHX; phông hệ thống vẫn viết ngang. */
  /** Phông nét để viết dọc đối tượng chữ này, hoặc null (viết ngang) */
  function vertOf(e, doc) { const s = styleOf(e, doc); if (!s || !(s.fl & 4) || !fontOf({ style: e.style }, doc)) return null; return fontOf(e, doc); }
  const slant = (e, doc) => Math.tan((obliqueOf(e, doc) * Math.PI) / 180);
  /** Bố cục của E.textLayout khi viết dọc. Một dòng: như TEXT; nhiều dòng: các cột từ trái sang như MTEXT. x, y của dòng: điểm bút đầu; vb: khung nét ngang; v: khung nét đứng so với y */
  function layoutV(e, fo, S) {
    const t = slant(e), R = kern([4, ...wire(fo, e.text || ''), e.h, e.wf || 1, t, e.ha || 0, e.va || 0, S.length, ...S.flatMap(codes)]), lines = S.map((s, i) => { const [x, y, x0, x1, y0, y1] = R.subarray(3 + 6 * i); return { s, x, y, w: x1 - x0, vb: [x + x0, x + x1], v: { y0, y1 } }; });
    return { lines, w: R[0], top: R[1], bottom: R[2], v: { fo, t } };
  }
  /** Kiểu chữ dùng được viết dọc? true / false (phông chỉ có hướng ngang, phông hệ thống), null: phông chưa nạp nên chưa biết */
  function canVert(t) {
    if (!t || !isShx(t.f)) return false; const F = ready(t.f), B = t.b ? ready(t.b) : null; if (dual(F) || dual(B)) return true; return F && (!t.b || B || fonts.get(key(t.b)) === null) ? false : null;
  }
  /** Điểm chèn (mã 10) so với điểm căn của chữ một dòng viết ngang, phông nét, như AutoCAD tính: căn giữa, phải theo nét mực (dòng kết thúc bằng dấu cách: theo bước chữ) → [x, y] hoặc null */
  function startOf(e, s) {
    const fo = fontOf(e); if (!fo) return null; const k = e.h / (fo.F.above || 1), wf = e.wf || 1, [, , lo, hi] = gauge(fo, s), ha = e.ha || 0, va = e.va || 0;
    return [(ha === 1 || ha === 4 ? -(lo + hi) / 2 : ha === 2 ? -hi : 0) * k * wf, va === 3 ? -e.h : va === 2 ? -e.h / 2 : va === 1 ? (fo.F.below || 0) * k : 0];
  }
  /** Nét chữ theo toạ độ bản vẽ: [[x, y, x, y…]…] (đã căn lề, xoay, hệ số rộng, nghiêng) hoặc null */
  function strokes(e, doc) {
    const fo0 = fontOf(e, doc); if (!fo0 || !e.text || !(e.h > 0)) return null; const Y = CAD.E.textLayout(e), fo = Y.v ? Y.v.fo : fo0, L = [2, ...wire(fo, e.text), e.h, e.wf || 1, Y.v ? Y.v.t : slant(e, doc), e.rot || 0, e.p.x, e.p.y, Y.v ? 1 : 0, Y.lines.length];
    for (const l of Y.lines) { const at = L.push(l.x, l.y, 0); for (const c of l.s) L.push(c.codePointAt(0)); L[at - 1] = L.length - at; } return polysOf(peek(L), 0);
  }
  /** Các tệp phông nét bản vẽ cần (tên + có nạp được chưa) */
  function needed(doc) { const s = new Set(); for (const t of (doc && doc.syms && doc.syms.ts) || []) { if (isShx(t.f)) s.add(key(t.f)); if (t.b && isShx(t.b)) s.add(key(t.b)); } return [...s]; }
  function status(doc) { return needed(doc).map((n) => { const v = fonts.get(n); return { n, ok: !!(v && v !== 'wait'), wait: v === undefined || v === 'wait' }; }); }
  /** Nạp trước mọi phông nét bản vẽ cần (kể cả bigfont) */
  function prefetch(doc) { for (const n of needed(doc)) want(n); }
  /** Còn phông nét của bản vẽ đang đọc từ đĩa */
  const pending = (doc) => needed(doc).some((n) => fonts.get(n) === 'wait');
  /** Thử nạp lại phông chưa tìm thấy (vd sau khi mở bản vẽ ở thư mục khác) */
  function retry() { for (const [k, v] of [...fonts]) if (v === null) fonts.delete(k); }
  /** Tên các phông đã nạp (không kể phông đang chờ / không có) */
  const loaded = () => [...fonts].filter(([, v]) => v && v !== 'wait').map(([k]) => k);

  CAD.SHX = { startOf, vertOf, wire, layoutV, canVert, parse, glyph, register, fontOf, styleOf, obliqueOf, measure, trail, ver: () => verN, strokes, needed, status, prefetch, pending, retry, loaded, isShx, fonts, raw, want, bump: () => { verN++; },
    setLoader(fn, done) { loader = fn; onLoaded = done; }, off: false };
})();
