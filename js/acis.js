/* CADIQQ - Đọc hình ACIS của REGION (vùng) để hiển thị như AutoCAD: đường bao các mặt.
 *
 * Dữ liệu ACIS nằm ở:
 *  - DWG 2013+: section AcDb:AcDsPrototype_1b (kho dữ liệu AcDs) — đoạn "_data_" có chỉ mục (handle → vị trí),
 *    mỗi bản ghi = [RL độ dài][khối ACIS nhị phân SAB "ACIS BinaryFile"];
 *  - DXF 2013+: section ACDSDATA, bản ghi ACDSRECORD (320 = handle, 310 = dữ liệu SAB dạng hex);
 *  - DXF cũ (R2000–2010): mã 1/3 của chính REGION, văn bản SAT đã "mã hoá" (ký tự c → 159 − c).
 * Từ SAB/SAT: lấy mọi cạnh (edge: đỉnh đầu/cuối + đường cong thẳng / elip / spline), rồi nối thành các vòng kín
 * → đa tuyến (cung tròn thành độ phình, elip và spline chia nhỏ).
 */
(function (CAD) {
  'use strict';

  /* ---------- Lấy khối ACIS theo handle ---------- */
  const rl = (u, p) => (u[p] | (u[p + 1] << 8) | (u[p + 2] << 16) | (u[p + 3] << 24)) >>> 0;
  const SIG = [0x41, 0x43, 0x49, 0x53, 0x20, 0x42, 0x69, 0x6e, 0x61, 0x72, 0x79, 0x46, 0x69, 0x6c, 0x65]; // "ACIS BinaryFile"
  const SIG2 = [0x41, 0x53, 0x4d, 0x20, 0x42, 0x69, 0x6e, 0x61, 0x72, 0x79, 0x46, 0x69, 0x6c, 0x65, 0x34]; // "ASM BinaryFile4" (AutoCAD 2013+ tự ghi; cùng độ dài, phần sau như ACIS)
  const isSab = (u, p) => { const eq = (S) => { for (let k = 0; k < S.length; k++) if (u[p + k] !== S[k]) return false; return true; }; return eq(SIG) || eq(SIG2); };

  /** Kho AcDs (bytes của section AcDsPrototype_1b) → Map(handle HEX → Uint8Array SAB) */
  function fromAcDs(ds) {
    const out = new Map(); if (!ds || ds.length < 64) return out;
    // đoạn "_data_": chữ ký 0xD5AC + tên 6 ký tự, đầu đoạn 48 byte, rồi chỉ mục [RL 20][RL 1][RLL handle][RL vị trí]
    for (let s = 0; s + 48 < ds.length; s++) {
      if (ds[s] !== 0xac || ds[s + 1] !== 0xd5 || ds[s + 2] !== 0x5f || ds[s + 3] !== 0x64 || ds[s + 4] !== 0x61 || ds[s + 5] !== 0x74 || ds[s + 6] !== 0x61 || ds[s + 7] !== 0x5f) continue;
      const ents = []; let p = s + 48;
      while (p + 20 <= ds.length && rl(ds, p) === 20 && rl(ds, p + 4) === 1) { ents.push([rl(ds, p + 8) + rl(ds, p + 12) * 2 ** 32, rl(ds, p + 16)]); p += 20; }
      if (!ents.length) continue;
      while (p < ds.length && ds[p] === 0x62) p++; // đệm 'b'
      const base = p;
      for (const [h, off] of ents) {
        const at = base + off; if (at + 4 > ds.length) continue; const n = rl(ds, at);
        if (n > 15 && at + 4 + n <= ds.length && isSab(ds, at + 4)) out.set(h.toString(16).toUpperCase(), ds.subarray(at + 4, at + 4 + n));
      }
    }
    return out;
  }

  /** File DWG (bytes) → Map(handle → SAB); chỉ DWG 2013+ mới có kho AcDs */
  function fromDwg(u8) {
    try {
      const W = CAD.DWG; if (!W || !W.container18) return new Map();
      const v = String.fromCharCode(...u8.subarray(0, 6)); if (v < 'AC1027') return new Map();
      const C = W.container18(u8); const ds = C && C.read ? C.read('AcDb:AcDsPrototype_1b') : null;
      return fromAcDs(ds);
    } catch (e) { return new Map(); }
  }

  /** Văn bản DXF → Map(handle → SAB) từ section ACDSDATA */
  function fromDxfText(txt) {
    const out = new Map(); if (typeof txt !== 'string') return out;
    const i0 = txt.indexOf('ACDSDATA'); if (i0 < 0) return out;
    const lines = txt.slice(txt.indexOf('\n', i0) + 1).split(/\r?\n/); // sau dòng "ACDSDATA": các cặp mã–giá trị
    let h = null, hex = null, asm = false;
    const flush = () => {
      if (h && hex && hex.length) { const u = hexBytes(hex.join('')); if (isSab(u, 0)) out.set(h, u); }
      h = null; hex = null; asm = false;
    };
    for (let k = 0; k + 1 < lines.length; k += 2) {
      const c = lines[k].trim(), v = lines[k + 1].trim();
      if (c === '0') { flush(); if (v === 'ENDSEC') break; continue; }
      if (c === '320') h = v.toUpperCase();
      else if (c === '2' && v === 'ASM_Data') { asm = true; hex = []; }
      else if (c === '310' && asm) hex.push(v);
    }
    flush();
    return out;
  }

  /** Văn bản SAT "mã hoá" trong REGION của DXF cũ (mã 1/3) → văn bản SAT */
  function decodeSat(lines) {
    const raw = lines.join('\n');
    if (/^\s*\d+\s+\d+\s+\d+/.test(raw)) return raw; // đã là văn bản thường
    let s = '';
    for (let i = 0; i < raw.length; i++) {
      const c = raw[i];
      if (c === '\n') s += '\n';
      else if (c === ' ') s += ' ';
      else if (c === '^') { i++; s += 'A'; } // "^ " = 'A' (159 − 'A' trùng ký tự thoát)
      else s += String.fromCharCode(159 - c.charCodeAt(0));
    }
    return s;
  }

  /* ---------- Bản ghi ACIS: [tên, ...token]; token: {p: chỉ số} con trỏ, số, chuỗi, mảng 3 số ---------- */
  function parseSab(u) {
    const dv = new DataView(u.buffer, u.byteOffset, u.byteLength); let p = 15;
    const ver = dv.getInt32(p, true); p += 16;
    const str = (n) => { let s = ''; for (let k = 0; k < n; k++) s += String.fromCharCode(u[p + k]); p += n; return s; };
    const tok = () => {
      const t = u[p++];
      switch (t) {
        case 0x04: case 0x15: { const v = dv.getInt32(p, true); p += 4; return v; }
        case 0x0C: { const v = dv.getInt32(p, true); p += 4; return { p: v }; }
        case 0x06: { const v = dv.getFloat64(p, true); p += 8; return v; }
        case 0x07: case 0x0D: case 0x0E: { const n = u[p++]; return { t, s: str(n) }; }
        case 0x08: { const n = dv.getUint16(p, true); p += 2; return str(n); }
        case 0x09: case 0x12: { const n = dv.getUint32(p, true); p += 4; return str(n); }
        case 0x13: case 0x14: { const v = [dv.getFloat64(p, true), dv.getFloat64(p + 8, true), dv.getFloat64(p + 16, true)]; p += 24; return v; }
        case 0x0A: return false; case 0x0B: return true; case 0x11: return { end: 1 }; case 0x0F: return '{'; case 0x10: return '}';
        case 0x01: case 0x02: return u[p++];
        case 0x03: { const v = dv.getInt16(p, true); p += 2; return v; }
        case 0x05: { const v = dv.getFloat32(p, true); p += 4; return v; }
        default: throw new Error('ACIS: thẻ lạ ' + t);
      }
    };
    for (let i = 0; i < 6; i++) tok(); // sản phẩm, phiên bản ACIS, ngày; đơn vị, resabs, resnor
    const recs = []; let cur = null, name = '';
    while (p < u.length) {
      const v = tok();
      if (v && v.end) { if (cur) recs.push(cur); const nm = cur && cur[0]; cur = null; if (nm === 'End-of-ASM-data' || nm === 'End-of-ACIS-data') break; continue; }
      if (v && (v.t === 0x0E || v.t === 0x0D)) { if (!cur) { name += v.s + (v.t === 0x0E ? '-' : ''); if (v.t === 0x0D) { cur = [name]; name = ''; } } else { if (v.t === 0x0D) cur.push(name + v.s), name = ''; else name += v.s + '-'; } continue; }
      if (v && v.t === 0x07) { if (cur) cur.push(v.s); continue; }
      if (cur) cur.push(v);
    }
    return { ver, recs };
  }

  function parseSat(txt) {
    // dòng 1: phiên bản …; dòng 2: chuỗi; dòng 3: đơn vị …; rồi các bản ghi kết thúc bằng '#'
    const L = txt.split('\n'); const ver = parseInt(L[0], 10) || 0;
    const body = L.slice(3).join(' ');
    const recs = [];
    for (const r of body.split('#')) {
      const t = r.trim(); if (!t) continue;
      const parts = []; const re = /@(\d+)\s|\S+/g; let m; let i = 0;
      while ((m = re.exec(t))) {
        if (m[1]) { const n = +m[1]; const s = t.substr(re.lastIndex, n); parts.push(s); re.lastIndex += n; continue; }
        const w = m[0];
        if (w[0] === '$') parts.push({ p: parseInt(w.slice(1), 10) });
        else if (/^[-+]?(\d|\.\d)/.test(w)) parts.push(parseFloat(w));
        else if (w === 'forward' || w === 'F' || w === 'true' || w === 'I') parts.push(false);
        else if (w === 'reversed' || w === 'R') parts.push(true);
        else parts.push(w);
        i++;
      }
      if (parts.length && typeof parts[0] === 'string' && /^-?\d+$/.test(parts[0])) parts.shift(); // chỉ số bản ghi "-12 body …"
      if (parts.length) recs.push(parts);
      if (parts[0] === 'End-of-ACIS-data' || parts[0] === 'End-of-ASM-data') break;
    }
    // phiên bản ≥ 700: bản ghi đầu là "asmheader"/không; giữ nguyên chỉ số như SAB
    return { ver, recs };
  }

  /* ---------- Hình học ---------- */
  const flat = (r) => { const o = []; for (let i = 1; i < r.length; i++) { const v = r[i]; if (Array.isArray(v)) o.push(...v); else o.push(v); } return o; };
  const nums = (r, skip) => flat(r).slice(skip).filter((v) => typeof v === 'number');
  const ptrs = (r) => flat(r).filter((v) => v && typeof v === 'object' && 'p' in v).map((v) => v.p);

  /** B-spline (nút có bội): điểm theo tham số t (de Boor) */
  function bspline(deg, knots, ctrl, t) {
    const n = ctrl.length - 1; let k = deg; while (k < n && t >= knots[k + 1]) k++;
    const d = []; for (let j = 0; j <= deg; j++) d.push(ctrl[k - deg + j].slice());
    for (let r = 1; r <= deg; r++) for (let j = deg; j >= r; j--) {
      const i = k - deg + j; const den = knots[i + deg + 1 - r] - knots[i]; const a = den ? (t - knots[i]) / den : 0;
      for (let c = 0; c < d[j].length; c++) d[j][c] = (1 - a) * d[j - 1][c] + a * d[j][c];
    }
    const q = d[deg]; return q.length === 4 ? [q[0] / q[3], q[1] / q[3]] : [q[0], q[1]];
  }
  /** intcurve-curve: lấy B-spline "nubs"/"nurbs" của exact_int_cur (nếu đọc được) */
  function intcurve(r) {
    const f = flat(r); const i = f.findIndex((v) => v === 'nubs' || v === 'nurbs'); if (i < 0) return null;
    const rat = f[i] === 'nurbs'; let j = i + 1; const deg = f[j++]; j++; // bậc, kiểu đóng
    const nk = f[j++]; if (!(deg > 0) || !(nk > 1)) return null;
    const K = []; for (let k = 0; k < nk; k++) { const v = f[j++], m = f[j++]; if (typeof v !== 'number' || !(m > 0)) return null; for (let q = 0; q < m; q++) K.push(v); }
    K.unshift(K[0]); K.push(K[K.length - 1]); // ACIS bỏ một nút ở mỗi đầu
    const nc = K.length - deg - 1; const dim = rat ? 4 : 3; const C = [];
    for (let k = 0; k < nc; k++) { const x = f[j], y = f[j + 1], w = rat ? f[j + 3] : 1; j += dim; if (typeof x !== 'number' || typeof y !== 'number' || typeof w !== 'number') return null; C.push(rat ? [x * w, y * w, 0, w] : [x, y]); }
    return { deg, K, C };
  }

  /** Mảng bản ghi → các vòng kín (đa tuyến {pts:[{x,y,b}], closed}) */
  function loopsOf(model) {
    const R = model.recs; const v7 = model.ver >= 700 ? 1 : 0; const pre = 1 + v7; // con trỏ thuộc tính (+ số lịch sử)
    const P = (i) => { const r = R[i]; if (!r || r[0] !== 'point') return null; const n = nums(r, pre); return n.length >= 3 ? { x: n[n.length - 3], y: n[n.length - 2] } : null; };
    const V = (i) => { const r = R[i]; if (!r || r[0] !== 'vertex') return null; const ps = ptrs(r); return P(ps[ps.length - 1]); };
    const near = (a, b, tol) => Math.hypot(a.x - b.x, a.y - b.y) <= tol;
    const edges = [];
    let span = 0;
    for (const r of R) {
      if (r[0] !== 'edge') continue;
      const ps = ptrs(r); const n = nums(r, pre); if (ps.length < 4) continue;
      const cv = R[ps[ps.length - 1]]; const sv = V(ps[ps.length - 4]), ev = V(ps[ps.length - 3]); if (!sv || !ev) continue;
      const hasT = n.length >= 2; const t0 = hasT ? n[0] : 0, t1 = hasT ? n[1] : 0;
      // ACIS cũ (< 500): cạnh không ghi tham số, chỉ có chiều (forward / reversed) ở cuối bản ghi
      const bo = r.filter((v) => typeof v === 'boolean'); const sense = bo.length ? bo[bo.length - 1] : false;
      span = Math.max(span, Math.abs(sv.x), Math.abs(sv.y));
      edges.push({ sv, ev, cv, t0, t1, hasT, sense });
    }
    const tol = Math.max(1e-6, span * 1e-9);
    // mỗi cạnh → dãy đỉnh {x, y, b} từ sv tới ev (b: độ phình cung tròn của đoạn bắt đầu tại đỉnh)
    const geo = (E) => {
      const { sv, ev, cv, hasT, sense, t0, t1 } = E; const nm = cv && cv[0];
      if (nm === 'ellipse-curve') {
        const n = nums(cv, pre); if (n.length < 10) return [{ x: sv.x, y: sv.y, b: 0 }, { x: ev.x, y: ev.y, b: 0 }];
        const c = { x: n[0], y: n[1] }, nz = n[5] < 0 ? -1 : 1, M = { x: n[6], y: n[7] }, ratio = n[9];
        const m = { x: -M.y * nz * ratio, y: M.x * nz * ratio }; // N × M, N = (0, 0, ±1)
        const at = (t) => ({ x: c.x + M.x * Math.cos(t) + m.x * Math.sin(t), y: c.y + M.y * Math.cos(t) + m.y * Math.sin(t) });
        let A, B;
        if (!hasT) { // ACIS cũ: tham số suy từ đỉnh, t = atan2(⟨p − c, m⟩/|m|², ⟨p − c, M⟩/|M|²); cạnh thuận đi theo chiều t tăng, cạnh ngược theo chiều t giảm
          const ang = (q) => { const dx = q.x - c.x, dy = q.y - c.y; return Math.atan2((dx * m.x + dy * m.y) / (m.x * m.x + m.y * m.y), (dx * M.x + dy * M.y) / (M.x * M.x + M.y * M.y)); };
          A = ang(sv); B = ang(ev);
          if (!sense) { while (B <= A + 1e-12) B += 2 * Math.PI; } else { while (B >= A - 1e-12) B -= 2 * Math.PI; } // trùng nhau: trọn elip
        } else {
          let a = t0, b = t1; if (b < a) b += 2 * Math.PI;
          const full = near(sv, ev, tol) && Math.abs(b - a) < 1e-9; if (full) b = a + 2 * Math.PI;
          // chiều: cạnh thuận (tham số cong t0 → t1) hay ngược (−t0 → −t1); chọn chiều khớp đỉnh đầu/cuối
          const fw = near(at(a), sv, tol * 1e3) && near(at(b), ev, tol * 1e3);
          A = a; B = b; if (!fw && !full) { A = -a; B = -b; }
        }
        if (Math.abs(ratio - 1) < 1e-9) { // cung tròn: một (hoặc hai, nếu ≥ 180°) đoạn có độ phình
          const sw = (B - A) * nz;
          if (Math.abs(sw) > Math.PI * 0.999) { const mid = at((A + B) / 2); return [{ x: sv.x, y: sv.y, b: Math.tan(sw / 8) }, { x: mid.x, y: mid.y, b: Math.tan(sw / 8) }, { x: ev.x, y: ev.y, b: 0 }]; }
          return [{ x: sv.x, y: sv.y, b: Math.tan(sw / 4) }, { x: ev.x, y: ev.y, b: 0 }];
        }
        const N = Math.max(8, Math.ceil(Math.abs(B - A) / (Math.PI / 32))); const o = [];
        for (let k = 0; k <= N; k++) { const q = k === 0 ? sv : k === N ? ev : at(A + (B - A) * k / N); o.push({ x: q.x, y: q.y, b: 0 }); }
        return o;
      }
      if (nm === 'intcurve-curve') {
        const S = intcurve(cv);
        if (S) {
          const lo = S.K[S.deg], hi = S.K[S.K.length - S.deg - 1]; const o = [{ x: sv.x, y: sv.y, b: 0 }]; const N = 128; // đủ mịn để diện tích sai không quá ~1e-3 so với ACIS
          const ts = []; for (let k = 1; k < N; k++) ts.push(lo + (hi - lo) * k / N);
          const pts = ts.map((t) => bspline(S.deg, S.K, S.C, t)).map(([x, y]) => ({ x, y, b: 0 }));
          const s0 = bspline(S.deg, S.K, S.C, lo); const rev = Math.hypot(s0[0] - sv.x, s0[1] - sv.y) > Math.hypot(s0[0] - ev.x, s0[1] - ev.y);
          if (rev) pts.reverse(); o.push(...pts, { x: ev.x, y: ev.y, b: 0 }); return o;
        }
      }
      return [{ x: sv.x, y: sv.y, b: 0 }, { x: ev.x, y: ev.y, b: 0 }]; // đường thẳng (hoặc đường cong chưa đọc được)
    };
    const rev = (g) => { const o = []; for (let k = g.length - 1; k >= 0; k--) o.push({ x: g[k].x, y: g[k].y, b: k > 0 ? -g[k - 1].b : 0 }); return o; };
    // nối cạnh thành vòng theo đầu–cuối trùng nhau
    const G = edges.map(geo); const used = new Array(G.length).fill(false); const out = [];
    for (let s = 0; s < G.length; s++) {
      if (used[s]) continue; used[s] = true; let chain = G[s].slice();
      for (let guard = 0; guard < G.length; guard++) {
        const end = chain[chain.length - 1]; if (chain.length > 2 && near(end, chain[0], tol * 10)) break;
        let hit = -1, flip = false;
        for (let k = 0; k < G.length; k++) { if (used[k]) continue; if (near(G[k][0], end, tol * 10)) { hit = k; break; } if (near(G[k][G[k].length - 1], end, tol * 10)) { hit = k; flip = true; break; } }
        if (hit < 0) break; used[hit] = true; const g = flip ? rev(G[hit]) : G[hit];
        chain[chain.length - 1].b = g[0].b; chain = chain.concat(g.slice(1));
      }
      const closed = chain.length > 2 && near(chain[chain.length - 1], chain[0], tol * 10);
      if (closed) { chain[0].b = chain[0].b; const last = chain.pop(); if (last.b && !chain[chain.length - 1].b) chain[chain.length - 1].b = chain[chain.length - 1].b; }
      if (chain.length >= 2) out.push({ pts: chain, closed });
    }
    return out;
  }

  /** Khối ACIS (Uint8Array SAB hoặc chuỗi SAT) → các vòng đa tuyến; null nếu không đọc được */
  function regionLoops(data) {
    try {
      const m = typeof data === 'string' ? parseSat(data) : parseSab(data);
      const L = loopsOf(m); return L.length ? L : null;
    } catch (e) { return null; }
  }

  /* ---------- Dựng ACIS từ các vòng (ghi REGION) ----------
   * faces: [{ outer: [{x, y, b}], holes: [[…]] }] (vòng ngoài ngược chiều kim đồng hồ, lỗ cùng chiều — như AutoCAD)
   * fmt: 'asm' — SAB "ASM BinaryFile4" (DXF/DWG 2013+, như AutoCAD 2027 ghi)
   *      'acis' — SAB "ACIS BinaryFile" bản 20800 (DWG 2004–2010)
   *      'sat' — văn bản SAT bản 400 (DWG 2000)
   * Cạnh: đoạn thẳng (straight-curve) hoặc cung tròn (ellipse-curve tỉ lệ 1, pháp tuyến ±Z theo chiều cung). */
  function build(faces, fmt) {
    const V7 = fmt !== 'sat', ASM = fmt === 'asm';
    const R = []; // bản ghi: { nm, f: [token] }; token: {P} con trỏ, {I} số nguyên, {D} số thực, {V} vị trí, {W} hướng, 'T' (forward/out…), 'A' (double/F…), {S} chuỗi
    const add = (nm) => { const r = { nm, f: [] }; R.push(r); return R.length - 1; };
    const P = (i) => ({ P: i }), NIL = { P: -1 };
    if (V7) { const h = add('asmheader'); R[h].f.push({ S: '232.8.1.65535' }); }
    const body = add('body'), lump = add('lump'), shell = add('shell');
    R[body].f.push(P(lump), NIL, NIL); R[lump].f.push(NIL, P(shell), P(body));
    const faceIds = [];
    for (const F of faces) {
      const loops = [F.outer, ...F.holes].filter((L) => L && L.length >= 2);
      if (!loops.length) continue;
      const face = add('face'); faceIds.push(face);
      let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity; for (const q of F.outer) { minx = Math.min(minx, q.x); maxx = Math.max(maxx, q.x); miny = Math.min(miny, q.y); maxy = Math.max(maxy, q.y); }
      const loopIds = loops.map(() => add('loop'));
      const surf = add('plane-surface'); R[surf].f.push({ V: [(minx + maxx) / 2, (miny + maxy) / 2, 0] }, { W: [0, 0, 1] }, { W: [1, 0, 0] }, 'T', 'T', 'T', 'T', 'T');
      R[face].f.push(NIL, P(loopIds[0]), P(shell), NIL, P(surf), 'T', 'A', 'T');
      loops.forEach((L, li) => {
        const n = L.length; const co = L.map(() => add('coedge')), ed = L.map(() => add('edge')), vx = L.map(() => add('vertex')), pt = L.map(() => add('point'));
        R[loopIds[li]].f.push(li + 1 < loopIds.length ? P(loopIds[li + 1]) : NIL, P(co[0]), P(face));
        for (let i = 0; i < n; i++) {
          const p = L[i], q = L[(i + 1) % n], j = (i + 1) % n;
          R[pt[i]].f.push({ V: [p.x, p.y, 0] });
          R[vx[i]].f.push(P(ed[i])); if (ASM) R[vx[i]].f.push({ I: i === 0 ? 0 : 1 }); R[vx[i]].f.push(P(pt[i]));
          R[co[i]].f.push(P(co[j]), P(co[(i - 1 + n) % n]), NIL, P(ed[i]), 'T', P(loopIds[li])); if (ASM) R[co[i]].f.push({ I: 0 }); R[co[i]].f.push(NIL);
          let t1, cv; const b = p.b || 0;
          if (Math.abs(b) > 1e-12) { // cung: tâm c, bán kính r; t = 0 tại p, pháp tuyến +Z (ngược chiều kim đồng hồ) hoặc −Z
            const th = 4 * Math.atan(Math.abs(b)); const dx = q.x - p.x, dy = q.y - p.y; const ch = Math.hypot(dx, dy);
            const off = ch / 2 * (1 - b * b) / (2 * b); const cx = (p.x + q.x) / 2 - dy / ch * off, cy = (p.y + q.y) / 2 + dx / ch * off;
            t1 = th; cv = add('ellipse-curve'); R[cv].f.push({ V: [cx, cy, 0] }, { W: [0, 0, b > 0 ? 1 : -1] }, { W: [p.x - cx, p.y - cy, 0] }, { D: 1 }, 'A', { D: 0 }, 'A', { D: th });
          } else {
            const len = Math.hypot(q.x - p.x, q.y - p.y) || 1e-12; t1 = len;
            cv = add('straight-curve'); R[cv].f.push({ V: [p.x, p.y, 0] }, { W: [(q.x - p.x) / len, (q.y - p.y) / len, 0] }, 'A', { D: 0 }, 'A', { D: len });
          }
          R[ed[i]].f.push(P(vx[i]), { D: 0 }, P(vx[j]), { D: t1 }, P(co[i]), P(cv), 'T', { S: 'unknown' });
        }
      });
    }
    faceIds.forEach((f, k) => { R[f].f[0] = k + 1 < faceIds.length ? P(faceIds[k + 1]) : NIL; });
    R[shell].f.push(NIL, NIL, faceIds.length ? P(faceIds[0]) : NIL, NIL, P(lump));
    const now = new Date(); const D3 = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], M3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const p2 = (v) => String(v).padStart(2, '0');
    const date = `${D3[now.getDay()]} ${M3[now.getMonth()]} ${p2(now.getDate())} ${p2(now.getHours())}:${p2(now.getMinutes())}:${p2(now.getSeconds())} ${now.getFullYear()}`;
    const prod = 'CADIQQ 2D', aver = 'ASM 232.8.1.65535 NT';
    if (fmt === 'sat') { // bản 400: không có số lịch sử; cạnh không ghi tham số; chuỗi "độ dài nội dung"
      const num = (v) => (Object.is(v, -0) ? '0' : String(+v));
      const tok = (t) => (t === 'T' ? 'forward' : t === 'A' ? 'F' : 'P' in t ? '$' + t.P : 'I' in t ? String(t.I) : 'D' in t ? num(t.D) : 'V' in t ? t.V.map(num).join(' ') : 'W' in t ? t.W.map(num).join(' ') : t.S);
      const lines = R.map((r) => {
        let f = r.f;
        if (r.nm === 'face') f = [f[0], f[1], f[2], f[3], f[4]];
        if (r.nm === 'edge') f = [f[0], f[2], f[4], f[5]];
        const tail = r.nm === 'face' ? ' forward double out' : r.nm === 'plane-surface' ? '' : r.nm === 'edge' ? ' forward' : '';
        let body = f.map(tok).join(' ');
        if (r.nm === 'plane-surface') body = r.f.slice(0, 3).map(tok).join(' ') + ' forward_v I I I I';
        return `${r.nm} $-1 ${body}${tail} #`;
      });
      return [`400 ${R.length} 1 0           `, `${prod.length} ${prod} ${aver.length} ${aver} ${date.length} ${date} `, '1 9.999999999999999547e-07 1.000000000000000036e-10 ', ...lines].join('\r\n') + '\r\n';
    }
    // SAB
    const out = []; const u8 = (v) => out.push(v & 255); const i32 = (v) => { u8(v); u8(v >> 8); u8(v >> 16); u8(v >> 24); };
    const f64 = (v) => { const b = new Uint8Array(new Float64Array([v]).buffer); for (const x of b) out.push(x); };
    const str = (tag, s) => { u8(tag); u8(s.length); for (let k = 0; k < s.length; k++) u8(s.charCodeAt(k)); };
    const name = (nm) => { const parts = nm.split('-'); parts.forEach((x, k) => str(k + 1 < parts.length ? 0x0e : 0x0d, x)); };
    for (const c of ASM ? 'ASM BinaryFile4' : 'ACIS BinaryFile') u8(c.charCodeAt(0));
    if (ASM) [0x1c, 0x57, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 4, 0, 0, 0].forEach(u8); else [0x40, 0x51, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0].forEach(u8);
    str(0x07, prod); str(0x07, aver); str(0x07, date); u8(0x06); f64(1); u8(0x06); f64(1e-6); u8(0x06); f64(1e-10);
    for (const r of R) {
      name(r.nm); u8(0x0c); i32(-1); u8(0x04); i32(-1); if (r.nm !== 'asmheader') { u8(0x0c); i32(-1); }
      for (const t of r.f) {
        if (t === 'T') u8(0x0b); else if (t === 'A') u8(0x0a);
        else if ('P' in t) { u8(0x0c); i32(t.P); } else if ('I' in t) { u8(0x04); i32(t.I); } else if ('D' in t) { u8(0x06); f64(t.D); }
        else if ('V' in t || 'W' in t) { u8('V' in t ? 0x13 : 0x14); for (const v of t.V || t.W) f64(v); } else if ('S' in t) str(0x07, t.S);
      }
      u8(0x11);
    }
    name(ASM ? 'End-of-ASM-data' : 'End-of-ACIS-data');
    return Uint8Array.from(out);
  }
  /** Vùng → ACIS theo dạng fmt (xem build); vòng lấy từ CAD.E.regionFaces nếu có */
  const fromLoops = (loops, fmt) => build(CAD.E && CAD.E.regionFaces ? CAD.E.regionFaces(loops) : loops.map((L) => ({ outer: L, holes: [] })), fmt);
  /** Mã hoá SAT như trong DWG 2000 / DXF cũ: ký tự c > 32 → 159 − c */
  const encodeSat = (txt) => { let o = ''; for (let k = 0; k < txt.length; k++) { const c = txt.charCodeAt(k); o += c > 32 ? String.fromCharCode(159 - c) : txt[k]; } return o; };

  const HEX = new Int8Array(128).fill(-1); for (let k = 0; k < 16; k++) { const c = k.toString(16); HEX[c.charCodeAt(0)] = HEX[c.toUpperCase().charCodeAt(0)] = k; }
  /** Chuỗi hex → byte (ảnh OLE, khối ACIS dài hàng triệu ký tự: tra bảng, không cắt chuỗi con). Vòng lặp ngắn trên chuỗi JS: chép sang WASM cũng phải đi qua đủ ký tự */
  const hexBytes = (s) => {
    const u = new Uint8Array(s.length >> 1); for (let k = 0, i = 0; k < u.length; k++, i += 2) { const a = s.charCodeAt(i), b = s.charCodeAt(i + 1), v = a < 128 && b < 128 ? (HEX[a] << 4) | HEX[b] : -1; u[k] = v >= 0 ? v : parseInt(s.substr(i, 2), 16); } return u;
  };
  /** SAB để ghi một vùng: dữ liệu gốc nếu còn (hình chưa sửa), không thì dựng lại từ các vòng (dạng ASM như AutoCAD 2013+) */
  const sabOf = (e) => { if (e.acis && e.acis.sab) { const u = hexBytes(e.acis.sab); if (isSab(u, 0)) return u; } return fromLoops(e.loops || [], 'asm'); };

  CAD.ACIS = { fromAcDs, fromDwg, fromDxfText, decodeSat, parseSab, parseSat, regionLoops, isSab, build, fromLoops, encodeSat, sabOf, hexBytes };
})(globalThis.CAD = globalThis.CAD || {});
