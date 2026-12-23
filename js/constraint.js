/* CADIQQ 2D - Ràng buộc hình học (như GEOMCONSTRAINT của AutoCAD): mô hình, bộ giải, ký hiệu, đọc/ghi mạng ràng buộc gốc.
   doc.cons = [{ k: loại, r: [[id đối tượng, phần], …] }]
   Loại: co (trùng điểm), pc (điểm trên nét), col (thẳng hàng), conc (đồng tâm), fix (cố định), par, per, hor, ver, tan, eq, sym (đối xứng: r[2] = trục).
   Kích thước (trong khối): dh, dv (khoảng cách ngang, đứng), da (thẳng), dr, dd (bán kính, đường kính), an (góc, độ; s chiều, h đảo hướng) — n: tên biến, v: giá trị.
   Biến của khối: blk.dyn.cp = { vars: [{ n, x: biểu thức, v, id?, t?, r?, list?, rng? }], table? }; id: tham số hiện ở tham chiếu.
   Phần: 'a' 'b' đầu/cuối, 'm' điểm giữa, 'o' tâm, 'c' cả nét; đa tuyến: 'v3' đỉnh, 'm3' điểm giữa cạnh, 's3' cạnh thẳng thứ 3. */
(function (CAD) {
  'use strict';
  const G = CAD.G;
  const NAMES = { co: 'Trùng điểm', pc: 'Điểm trên nét', col: 'Thẳng hàng', conc: 'Đồng tâm', fix: 'Cố định', par: 'Song song', per: 'Vuông góc', hor: 'Ngang', ver: 'Đứng', tan: 'Tiếp tuyến', eq: 'Bằng nhau', sym: 'Đối xứng', dh: 'Kích thước ngang', dv: 'Kích thước đứng', da: 'Kích thước thẳng', dr: 'Kích thước bán kính', dd: 'Kích thước đường kính', an: 'Kích thước góc' };
  const isDim = (c) => /^(d[hvard]|an)$/.test(c.k);
  const TYPES = ['line', 'circle', 'arc', 'pline'];
  const isPart = (s) => /^([abmo]|[vm]\d+)$/.test(s); // phần là điểm

  /* ---------- Biến của đối tượng ---------- */
  const varsOf = (e) => {
    switch (e.type) {
      case 'line': return [e.p1.x, e.p1.y, e.p2.x, e.p2.y];
      case 'circle': return [e.c.x, e.c.y, e.r];
      case 'arc': return [e.c.x, e.c.y, e.r, e.a1, e.a1 + G.sweep(e.a1, e.a2)];
      case 'pline': return e.pts.flatMap((p) => [p.x, p.y]);
    }
    return null;
  };
  const apply = (e, v) => {
    switch (e.type) {
      case 'line': e.p1 = Object.assign({}, e.p1, { x: v[0], y: v[1] }); e.p2 = Object.assign({}, e.p2, { x: v[2], y: v[3] }); break;
      case 'circle': e.c = Object.assign({}, e.c, { x: v[0], y: v[1] }); e.r = v[2]; break;
      case 'arc': e.c = Object.assign({}, e.c, { x: v[0], y: v[1] }); e.r = v[2]; e.a1 = G.normAng(v[3]); e.a2 = G.normAng(v[4]); break;
      case 'pline': e.pts.forEach((p, i) => { p.x = v[2 * i]; p.y = v[2 * i + 1]; }); break;
    }
    return e;
  };
  const straight = (e, i) => e.type === 'pline' && i < (e.closed ? e.pts.length : e.pts.length - 1) && !e.pts[i].b;
  /** Phần s còn tồn tại trên đối tượng e */
  const hasPart = (e, s) => {
    if (!e) return false; const i = +s.slice(1);
    switch (e.type) {
      case 'line': return /^[abmc]$/.test(s);
      case 'circle': return s === 'o' || s === 'c';
      case 'arc': return /^[aboc]$/.test(s);
      case 'pline': return /^v\d/.test(s) ? i < e.pts.length : /^[ms]\d/.test(s) && straight(e, i);
    }
    return false;
  };
  /** Dấu cấu trúc: đổi (thêm/bớt đỉnh, đổi loại) thì ràng buộc của đối tượng không còn nghĩa */
  const shapeSig = (e) => (e.type === 'pline' ? `pline${e.pts.length}${e.closed ? 'c' : ''}` : e.type);
  /** Tìm đối tượng theo id ở mọi không gian */
  const finder = (doc, ids) => {
    const m = new Map(); let miss = 0; for (const id of ids) { const e = doc.index && doc.index.get(id); if (e) m.set(id, e); else miss++; }
    if (miss) for (const L of [doc.model, ...doc.layouts.map((l) => l.ents)]) for (const e of L) if (ids.has(e.id) && !m.has(e.id)) m.set(e.id, e);
    return m;
  };
  const idsOf = (cons) => { const s = new Set(); for (const c of cons) for (const r of c.r) s.add(r[0]); return s; };
  const isLine = (e, s) => (e.type === 'line' && s === 'c') || (e.type === 'pline' && s[0] === 's');

  /* ---------- Hệ phương trình ---------- */
  /** cons: ràng buộc của một nhóm liên thông; ents: id → đối tượng; o.ref: id → biến trước khi sửa (chọn phía tiếp xúc, vị trí cố định) */
  function build(cons, ents, o = {}) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; const at = new Map(), raw = []; const L = [];
    for (const id of idsOf(cons)) {
      const e = ents.get(id), v = varsOf(e); at.set(id, raw.length); L.push([id, e, v]); raw.push(...v);
      if (e.type === 'circle' || e.type === 'arc') { x0 = Math.min(x0, v[0] - v[2]); x1 = Math.max(x1, v[0] + v[2]); y0 = Math.min(y0, v[1] - v[2]); y1 = Math.max(y1, v[1] + v[2]); }
      else for (let i = 0; i < v.length; i += 2) { x0 = Math.min(x0, v[i]); x1 = Math.max(x1, v[i]); y0 = Math.min(y0, v[i + 1]); y1 = Math.max(y1, v[i + 1]); }
    }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, sc = Math.max(x1 - x0, y1 - y0) / 2 || 1;
    const norm = (e, v) => (e.type === 'circle' || e.type === 'arc' ? [(v[0] - cx) / sc, (v[1] - cy) / sc, v[2] / sc, ...v.slice(3)] : v.map((q, i) => (i & 1 ? q - cy : q - cx) / sc));
    const x = new Float64Array(raw.length), ref = new Float64Array(raw.length);
    for (const [id, e, v] of L) { x.set(norm(e, v), at.get(id)); const r = o.ref && o.ref.get(id); ref.set(norm(e, r && r.length === v.length ? r : v), at.get(id)); }
    const eqs = []; const add = (vs, f) => eqs.push({ vs: [...new Set(vs)], f });
    /** Điểm: { vs: biến, at(X) → [x, y] } */
    const pt = ([id, s]) => {
      const e = ents.get(id), b = at.get(id), i = +s.slice(1);
      const xy = (k) => ({ vs: [b + k, b + k + 1], at: (X) => [X[b + k], X[b + k + 1]] });
      const mid = (p, q) => ({ vs: [...p.vs, ...q.vs], at: (X) => { const A = p.at(X), B = q.at(X); return [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2]; } });
      if (e.type === 'line') return s === 'a' ? xy(0) : s === 'b' ? xy(2) : mid(xy(0), xy(2));
      if (e.type === 'pline') return s[0] === 'v' ? xy(2 * i) : mid(xy(2 * i), xy(2 * ((i + 1) % e.pts.length)));
      if (s === 'o') return xy(0);
      const k = s === 'a' ? 3 : 4; return { vs: [b, b + 1, b + 2, b + k], at: (X) => [X[b] + X[b + 2] * Math.cos(X[b + k]), X[b + 1] + X[b + 2] * Math.sin(X[b + k])] };
    };
    const line = ([id, s]) => { const e = ents.get(id); const p = pt([id, e.type === 'line' ? 'a' : 'v' + s.slice(1)]), q = pt([id, e.type === 'line' ? 'b' : 'v' + ((+s.slice(1) + 1) % e.pts.length)]); return { p, q, vs: [...p.vs, ...q.vs] }; };
    const circ = ([id]) => { const b = at.get(id); return { b, vs: [b, b + 1, b + 2] }; };
    const dir = (l, X) => { const A = l.p.at(X), B = l.q.at(X); let u = B[0] - A[0], v = B[1] - A[1]; const n = Math.hypot(u, v) || 1e-300; return [u / n, v / n, n, A]; };
    const off = (l, p, X) => { const d = dir(l, X), P = p.at(X); return d[0] * (P[1] - d[3][1]) - d[1] * (P[0] - d[3][0]); };
    const lin = (r) => isLine(ents.get(r[0]), r[1]);
    const same = (p, q) => { add([...p.vs, ...q.vs], (X) => p.at(X)[0] - q.at(X)[0]); add([...p.vs, ...q.vs], (X) => p.at(X)[1] - q.at(X)[1]); };
    /** Điểm nằm chung trên hai nét (đầu cung trùng đầu đoạn thẳng…): tiếp tuyến tại đó phải viết theo phương bán kính, vì khoảng cách tâm–đường suy biến */
    const shared = (A, B) => {
      const up = new Map(), find = (k) => { while (up.has(k)) k = up.get(k); return k; }, key = (r) => r.join(':'), refs = new Map(), on = new Map();
      for (const c of cons) { if (c.k !== 'co' && c.k !== 'pc') continue; for (const r of c.r) if (isPart(r[1])) refs.set(key(r), r); if (c.k === 'co') { const a = find(key(c.r[0])), b = find(key(c.r[1])); if (a !== b) up.set(a, b); } }
      const mark = (k, cv) => { const q = find(k); if (!on.has(q)) on.set(q, new Set()); on.get(q).add(cv); };
      for (const [k, [id, s]] of refs) { const e = ents.get(id); if (e.type === 'line' || e.type === 'arc') { if (s !== 'o') mark(k, id + ':c'); } else if (e.type === 'pline' && s[0] === 'v') { const i = +s.slice(1), n = e.pts.length; mark(k, `${id}:s${i}`); mark(k, `${id}:s${(i + n - 1) % n}`); } }
      for (const c of cons) if (c.k === 'pc') mark(key(c.r[0]), key(c.r[1]));
      for (const [k, r] of refs) { const o = on.get(find(k)); if (o && o.has(key(A)) && o.has(key(B))) return pt(r); } return null;
    };
    for (const c of cons) {
      const [r0, r1, r2] = c.r; const n0 = eqs.length;
      switch (c.k) {
        case 'co': same(pt(r0), pt(r1)); break;
        case 'pc': { const p = pt(r0); if (lin(r1)) { const l = line(r1); add([...p.vs, ...l.vs], (X) => off(l, p, X)); } else { const k = circ(r1); add([...p.vs, ...k.vs], (X) => { const P = p.at(X); return Math.hypot(P[0] - X[k.b], P[1] - X[k.b + 1]) - X[k.b + 2]; }); } break; }
        case 'col': { const a = line(r0), b = line(r1); for (const p of [b.p, b.q]) add([...a.vs, ...p.vs], (X) => off(a, p, X)); break; }
        case 'conc': same(pt([r0[0], 'o']), pt([r1[0], 'o'])); break;
        case 'fix': {
          if (isPart(r0[1])) { const p = pt(r0), P0 = p.at(ref); add(p.vs, (X) => p.at(X)[0] - P0[0]); add(p.vs, (X) => p.at(X)[1] - P0[1]); } // điểm: đứng yên
          else if (lin(r0)) { const l = line(r0), d = dir(l, ref); for (const p of [l.p, l.q]) add(p.vs, (X) => { const P = p.at(X); return d[0] * (P[1] - d[3][1]) - d[1] * (P[0] - d[3][0]); }); } // đường: giữ phương và vị trí, hai đầu trượt được
          else { const k = circ(r0); for (let i = 0; i < 3; i++) { const v0 = ref[k.b + i]; add([k.b + i], (X) => X[k.b + i] - v0); } }
          break;
        }
        case 'par': case 'per': { const a = line(r0), b = line(r1), P = c.k === 'par'; add([...a.vs, ...b.vs], (X) => { const u = dir(a, X), v = dir(b, X); return P ? u[0] * v[1] - u[1] * v[0] : u[0] * v[0] + u[1] * v[1]; }); break; }
        case 'hor': case 'ver': {
          const i = c.k === 'hor' ? 1 : 0, sa = Math.sin(c.a || 0), ca = Math.cos(c.a || 0); let p, q; if (r1) { p = pt(r0); q = pt(r1); } else { const l = line(r0); p = l.p; q = l.q; }
          if (c.a) add([...p.vs, ...q.vs], (X) => { const A = p.at(X), D = q.at(X), u = A[0] - D[0], v = A[1] - D[1]; return i ? v * ca - u * sa : u * ca + v * sa; }); // hệ trục xoay (khối chèn xoay, UCS)
          else add([...p.vs, ...q.vs], (X) => p.at(X)[i] - q.at(X)[i]); break;
        }
        case 'tan': {
          const T = shared(r0, r1);
          if (T) {
            const rad = (r) => { const k = circ(r); return { vs: [...k.vs, ...T.vs], at: (X) => { const p = T.at(X); const u = p[0] - X[k.b], v = p[1] - X[k.b + 1], n = Math.hypot(u, v) || 1e-300; return [u / n, v / n]; } }; };
            const li = lin(r0) ? r0 : lin(r1) ? r1 : null; const a = rad(li === r0 ? r1 : r0);
            if (li) { const l = line(li); add([...a.vs, ...l.vs], (X) => { const u = a.at(X), d = dir(l, X); return u[0] * d[0] + u[1] * d[1]; }); } else { const b = rad(r1); add([...a.vs, ...b.vs], (X) => { const u = a.at(X), v = b.at(X); return u[0] * v[1] - u[1] * v[0]; }); }
          } else if (lin(r0) || lin(r1)) {
            const l = line(lin(r0) ? r0 : r1), k = circ(lin(r0) ? r1 : r0); const C = { vs: k.vs, at: (X) => [X[k.b], X[k.b + 1]] }; const sg = off(l, C, ref) < 0 ? -1 : 1;
            add([...l.vs, ...k.vs], (X) => sg * off(l, C, X) - X[k.b + 2]);
          } else {
            const a = circ(r0), b = circ(r1); const D = (X) => Math.hypot(X[a.b] - X[b.b], X[a.b + 1] - X[b.b + 1]); const d = D(ref), ra = ref[a.b + 2], rb = ref[b.b + 2];
            const out = Math.abs(d - ra - rb) <= Math.abs(d - Math.abs(ra - rb)), sg = ra >= rb ? 1 : -1; add([...a.vs, ...b.vs], (X) => D(X) - (out ? X[a.b + 2] + X[b.b + 2] : sg * (X[a.b + 2] - X[b.b + 2])));
          }
          break;
        }
        case 'eq': {
          if (lin(r0)) { const a = line(r0), b = line(r1); add([...a.vs, ...b.vs], (X) => dir(a, X)[2] - dir(b, X)[2]); }
          else { const a = circ(r0).b + 2, b = circ(r1).b + 2; add([a, b], (X) => X[a] - X[b]); }
          break;
        }
        case 'dh': case 'dv': { // khoảng cách theo phương cho trước: giữ phía đang có
          const t = (c.a || 0) + (c.k === 'dv' ? Math.PI / 2 : 0), u = Math.cos(t), w = Math.sin(t), p = pt(r0), q = pt(r1), f = (X) => { const A = p.at(X), Z = q.at(X); return (Z[0] - A[0]) * u + (Z[1] - A[1]) * w; }; const v = (f(ref) < -1e-12 ? -1 : 1) * c.v / sc; add([...p.vs, ...q.vs], (X) => f(X) - v); break;
        }
        case 'da': {
          const v = c.v / sc; if (!isPart(r0[1]) || !isPart(r1[1])) { const l = line(isPart(r0[1]) ? r1 : r0), o = isPart(r0[1]) ? r0 : r1, p = isPart(o[1]) ? pt(o) : line(o).p; const g = off(l, p, ref) < 0 ? -1 : 1; add([...l.vs, ...p.vs], (X) => g * off(l, p, X) - v); break; } // điểm – đường, đường – đường
          const p = pt(r0), q = pt(r1); add([...p.vs, ...q.vs], (X) => { const A = p.at(X), Z = q.at(X); return Math.hypot(A[0] - Z[0], A[1] - Z[1]) - v; }); break;
        }
        case 'dr': case 'dd': { const b = circ(r0).b + 2, v = c.v / sc / (c.k === 'dd' ? 2 : 1); add([b], (X) => X[b] - v); break; }
        case 'an': { // chiều s (1: ngược kim đồng hồ), h: đo tới hướng ngược của nét thứ hai
          const a = line(r0), b = line(r1), t = c.s * c.v * Math.PI / 180 - (c.h ? Math.PI : 0); add([...a.vs, ...b.vs], (X) => { const u = dir(a, X), w = dir(b, X); const z = Math.atan2(u[0] * w[1] - u[1] * w[0], u[0] * w[0] + u[1] * w[1]) - t; return z - 2 * Math.PI * Math.round(z / (2 * Math.PI)); }); break;
        }
        case 'sym': {
          const l = line(r2); const refl = (p) => ({ vs: [...p.vs, ...l.vs], at: (X) => { const d = dir(l, X), P = p.at(X), h = d[0] * (P[1] - d[3][1]) - d[1] * (P[0] - d[3][0]); return [P[0] + 2 * h * d[1], P[1] - 2 * h * d[0]]; } });
          if (isPart(r0[1])) same(refl(pt(r0)), pt(r1));
          else if (lin(r0)) { const a = line(r0), b = line(r1); for (const p of [a.p, a.q]) { const m = refl(p); add([...m.vs, ...b.vs], (X) => off(b, m, X)); } } // hai đường vô hạn đối xứng nhau
          else { same(refl(pt([r0[0], 'o'])), pt([r1[0], 'o'])); const a = circ(r0).b + 2, b = circ(r1).b + 2; add([a, b], (X) => X[a] - X[b]); }
        }
      }
      for (let i = n0; i < eqs.length; i++) eqs[i].c = c;
    }
    /** Phương trình giữ hình dạng (độ dài, bán kính, góc quét; dirs: cả phương; noLen: chỉ phương và bán kính) của các đối tượng trong ids; null: tất cả */
    const shape = (ids, dirs, noLen) => {
      const S = []; const k0 = eqs.length;
      for (const [id, e] of L) {
        if (ids && !ids.has(id)) continue; const b = at.get(id);
        if (e.type === 'circle' || e.type === 'arc') { const r = x[b + 2]; add([b + 2], (X) => X[b + 2] - r); if (e.type === 'arc') { const s = x[b + 4] - x[b + 3]; add([b + 3, b + 4], (X) => X[b + 4] - X[b + 3] - s); if (dirs) { const s1 = x[b + 3]; add([b + 3], (X) => X[b + 3] - s1); } } continue; }
        const n = e.type === 'line' ? 2 : e.pts.length, m = e.type === 'line' || !e.closed ? n - 1 : n;
        const seg = (i, j) => { const l = { p: { vs: [b + 2 * i, b + 2 * i + 1], at: (X) => [X[b + 2 * i], X[b + 2 * i + 1]] }, q: { vs: [b + 2 * j, b + 2 * j + 1], at: (X) => [X[b + 2 * j], X[b + 2 * j + 1]] } }; const d = dir(l, x)[2]; if (!noLen) add([...l.p.vs, ...l.q.vs], (X) => dir(l, X)[2] - d); if (dirs) { const u = dir(l, x); add([...l.p.vs, ...l.q.vs], (X) => { const v = dir(l, X); return u[0] * v[1] - u[1] * v[0]; }); } };
        for (let i = 0; i < m; i++) seg(i, (i + 1) % n); if (!noLen) for (let i = 0; i + 2 < n; i++) seg(i, i + 2);
      }
      S.push(...eqs.splice(k0)); return S;
    };
    return { x, ref, at, L, eqs, shape, sc, cx, cy };
  }
  const residual = (eqs, X) => { let m = 0; for (const q of eqs) { const f = Math.abs(q.f(X)); if (!(f <= m)) m = f; } return m; };
  /** Hàng Jacobi (sai phân giữa) */
  const rowOf = (q, X) => q.vs.map((v) => { const h = 1e-6, o = X[v]; X[v] = o + h; const a = q.f(X); X[v] = o - h; const b = q.f(X); X[v] = o; return [v, (a - b) / (2 * h)]; });
  /** J·P·Jᵀ rồi khử LDLᵀ; hàng phụ thuộc bị bỏ. Trả về nghiệm y (F) hoặc hạng */
  function elim(rows, P, F, tol) {
    const m = rows.length, A = new Array(m); const byV = new Map();
    rows.forEach((r, i) => { A[i] = new Float64Array(i + 1); for (const [v, d] of r) { if (!d || !P[v]) continue; let l = byV.get(v); if (!l) byV.set(v, (l = [])); for (const [j, dj] of l) A[i][j] += d * dj * P[v]; A[i][i] += d * d * P[v]; l.push([i, d]); } });
    const D = new Float64Array(m), y = F ? Float64Array.from(F) : null; let rank = 0; const live = new Uint8Array(m);
    for (let i = 0; i < m; i++) {
      const Ai = A[i], d0 = Ai[i];
      for (let j = 0; j < i; j++) { if (!live[j]) { Ai[j] = 0; continue; } let s = Ai[j]; const Aj = A[j]; for (let k = 0; k < j; k++) if (Ai[k] !== 0) s -= Ai[k] * Aj[k]; Ai[j] = s; }
      let d = d0; for (let j = 0; j < i; j++) if (live[j] && Ai[j] !== 0) { const l = Ai[j] / D[j]; d -= l * Ai[j]; Ai[j] = l; }
      // (Ai[k] ở vòng trên là L·D; A[j][k] là L)
      if (d > tol * d0 && d0 > 1e-30) { D[i] = d; live[i] = 1; rank++; }
    }
    if (!y) return rank;
    for (let i = 0; i < m; i++) { if (!live[i]) { y[i] = 0; continue; } for (let j = 0; j < i; j++) if (live[j]) y[i] -= A[i][j] * y[j]; }
    for (let i = m - 1; i >= 0; i--) { if (!live[i]) continue; y[i] /= D[i]; }
    for (let i = m - 1; i >= 0; i--) if (live[i]) for (let j = 0; j < i; j++) if (live[j]) y[j] -= A[i][j] * y[i];
    return y;
  }
  const EPS = 1e-10;
  /** Newton với bước nhỏ nhất theo độ linh động P: đối tượng ít linh động gần như đứng yên */
  function newton(eqs, X0, P) {
    const A = newton1(eqs, X0, P); if (!A || !A.some((v, i) => Math.abs(v - X0[i]) > 1e-7)) return A;
    // nghiệm gần hình cũ nhất: chiếu lại X0 lên mặt ràng buộc tuyến tính hoá tại nghiệm vừa tìm
    let X = A; for (let it = 0; it < 12; it++) {
      const rows = eqs.map((q) => rowOf(q, X)); const F = eqs.map((q, i) => { let f = q.f(X); for (const [v, d] of rows[i]) f += d * (X0[v] - X[v]); return f; }); const y = elim(rows, P, F, 1e-9);
      const Y = Float64Array.from(X0); rows.forEach((r, i) => { if (y[i]) for (const [v, d] of r) Y[v] -= P[v] * d * y[i]; }); let mx = 0; for (let i = 0; i < Y.length; i++) mx = Math.max(mx, Math.abs(Y[i] - X[i])); if (!(mx < 1)) return A; X = Y; if (mx < 1e-11) break;
    }
    const Z = newton1(eqs, X, P); if (!Z) return A; const cost = (Q) => { let s = 0; for (let i = 0; i < Q.length; i++) if (P[i]) s += (Q[i] - X0[i]) ** 2 / P[i]; return s; }; return cost(Z) <= cost(A) + 1e-12 ? Z : A;
  }
  function newton1(eqs, X0, P) {
    const X = Float64Array.from(X0); let best = residual(eqs, X), slow = 0, fine = 0, good = null, gr = Infinity; if (best < 1e-13) return X;
    for (let it = 0; it < 60; it++) {
      if (best < EPS) { if (best < gr) { good = Float64Array.from(X); gr = best; } if (gr < 1e-15 || ++fine > 3) return good; } // đã đạt: thêm vài bước cho chính xác tới giới hạn số thực
      const F = eqs.map((q) => q.f(X)); const rows = eqs.map((q) => rowOf(q, X)); const y = elim(rows, P, F, 1e-11);
      const dx = new Float64Array(X.length); rows.forEach((r, i) => { if (y[i]) for (const [v, d] of r) dx[v] -= P[v] * d * y[i]; });
      let mx = 0; for (const v of dx) mx = Math.max(mx, Math.abs(v)); if (!isFinite(mx)) return null; const k = mx > 0.5 ? 0.5 / mx : 1;
      for (let i = 0; i < X.length; i++) X[i] += k * dx[i];
      const r = residual(eqs, X); if (!(r < best * 0.9)) { if (++slow > 12) break; } else slow = 0; if (r < best) best = r; else if (!(r < 1e3)) return good; if (r < gr && r < EPS) { good = Float64Array.from(X); gr = r; }
      if (mx < 1e-16) break;
    }
    return good || (residual(eqs, X) < 1e-9 ? X : null);
  }
  /** Hình suy biến sau khi giải (đoạn co về 0, bán kính ≤ 0, cung quét sai) → coi như không giải được */
  const sane = (S, X) => S.L.every(([id, e]) => {
    const b = S.at.get(id); const R = S.ref;
    if (e.type === 'circle' || e.type === 'arc') { if (!(X[b + 2] > 1e-6 && X[b + 2] > R[b + 2] * 1e-3)) return false; const s = X[b + 4] - X[b + 3]; return e.type === 'circle' || (s > 1e-6 && s < Math.PI * 2 + 1e-9); }
    const n = e.type === 'line' ? 2 : e.pts.length; for (let i = 0; i + 1 < n; i++) { const d = (Z) => Math.hypot(Z[b + 2 * i] - Z[b + 2 * i + 2], Z[b + 2 * i + 1] - Z[b + 2 * i + 3]); if (d(R) > 1e-9 && d(X) < d(R) * 1e-3) return false; }
    return true;
  });
  const mobility = (S, f) => { const P = new Float64Array(S.x.length).fill(1); for (const [id, e, v] of S.L) { const b = S.at.get(id); if (e.type === 'circle' || e.type === 'arc') P[b + 2] = 0.01; for (let i = 0; i < v.length; i++) P[b + i] *= f(id, i, e); } return P; };
  const result = (S, X, out) => {
    for (const [id, e, v] of S.L) {
      const b = S.at.get(id); const ci = e.type === 'circle' || e.type === 'arc'; const w = v.map((q, i) => { const z = X[b + i]; if (Math.abs(z - S.x[b + i]) < 1e-12) return q; return ci ? (i === 0 ? z * S.sc + S.cx : i === 1 ? z * S.sc + S.cy : i === 2 ? z * S.sc : z) : z * S.sc + (i & 1 ? S.cy : S.cx); });
      if (w.some((q, i) => q !== v[i])) out.set(id, w);
    }
    return out;
  };
  /** Nhóm ràng buộc liên thông chứa các đối tượng ids */
  function groups(cons, ids) {
    const by = new Map(); for (const c of cons) for (const r of c.r) { let l = by.get(r[0]); if (!l) by.set(r[0], (l = [])); l.push(c); }
    const seen = new Set(), out = [];
    for (const id of ids) {
      if (seen.has(id) || !by.has(id)) continue; const cs = new Set(), st = [id]; seen.add(id);
      while (st.length) for (const c of by.get(st.pop())) if (!cs.has(c)) { cs.add(c); for (const r of c.r) if (!seen.has(r[0])) { seen.add(r[0]); st.push(r[0]); } }
      out.push(cons.filter((c) => cs.has(c)));
    }
    return out;
  }
  /** Nhóm biến đi cùng nhau: đổi một toạ độ thì cả điểm được coi là vừa kéo */
  const changedVars = (e, a, b) => { const ch = new Set(); const ci = e.type === 'circle' || e.type === 'arc'; for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 1e-9 * Math.max(1, Math.abs(b[i]))) { ch.add(i); if (!ci || i < 2) ch.add(i ^ 1); } return ch; };

  /** Giải lại sau khi sửa. ents: id → đối tượng (hình mới), ref: id → biến trước khi sửa, locked(e): không được đổi. Trả về { out: id → biến mới, bad: nhóm không giải được } */
  function solveEdit(cons, ents, ref, locked) {
    const ch = new Map(); for (const [id, r] of ref) { const e = ents.get(id); if (!e) continue; const s = changedVars(e, varsOf(e), r); if (s.size) ch.set(id, s); }
    const out = new Map(), bad = [];
    for (const cs of groups(cons, [...ch.keys()])) {
      const S = build(cs, ents, { ref }); if (residual(S.eqs, S.x) < 1e-9) continue;
      const mob = (w) => mobility(S, (id, i, e) => (locked && locked(e) ? 0 : ch.has(id) && ch.get(id).has(i) ? w : 1)); const P = mob(1e-6); // phần vừa kéo: đứng yên hẳn, không được thì gần như đứng yên
      const whole = new Set([...ch].filter(([id, s]) => s.size >= varsOf(ents.get(id)).length - (ents.get(id).type === 'circle' ? 1 : ents.get(id).type === 'arc' ? 3 : 0)).map((q) => q[0])); // dời/xoay cả đối tượng: giữ hình dạng
      let X = null; const others = new Set(S.L.map((q) => q[0]).filter((id) => !ch.has(id))), dirs = S.shape(others, true, true), rigid = S.shape(others, true), lens = S.shape(others);
      /** Mỗi nét bị đổi còn ít nhất một đỉnh đứng yên */
      const anchored = (Z) => S.L.every(([id, e, v]) => { if (ch.has(id) || (e.type !== 'line' && e.type !== 'pline')) return true; const b = S.at.get(id); for (let i = 0; i < v.length; i += 2) if (Math.abs(Z[b + i] - S.x[b + i]) < 1e-8 && Math.abs(Z[b + i + 1] - S.x[b + i + 1]) < 1e-8) return true; return false; });
      const start = (P0) => { for (const [id, e] of S.L) if (e.type === 'line' && !ch.has(id)) { const b = S.at.get(id); P0[b] = P0[b + 1] = 0; } return P0; };
      const part = [...ch].some(([id, s]) => ents.has(id) && !whole.has(id)); const full = (P0) => { for (const [id, , v] of S.L) if (ch.has(id)) P0.fill(0, S.at.get(id), S.at.get(id) + v.length); return P0; };
      const run = (E, P0, test) => { const Z = newton(E.length ? [...S.eqs, ...E] : S.eqs, S.x, P0); X = Z && sane(S, Z) && (!test || test(Z)) ? Z : null; return !!X; };
      // Thứ tự như AutoCAD: nét khác giữ phương và một đầu (chỉ dài ra) → tịnh tiến → xoay, giữ độ dài → đổi độ dài, giữ bán kính → tự do
      const solid = (P0) => { for (const [id, , v] of S.L) if (whole.has(id)) P0.fill(0, S.at.get(id), S.at.get(id) + v.length); return P0; };
      for (const F of part ? [full, solid] : [solid]) {
        if (run(dirs, F(start(mob(0)))) || run(dirs, F(mob(0)), anchored) || run(rigid, F(mob(0))) || run(lens, F(start(mob(0)))) || run(lens, F(mob(0)))) break;
        const R0 = F(mob(0)); for (const [id, e] of S.L) if (e.type === 'circle' || e.type === 'arc') R0[S.at.get(id) + 2] = 0; if (run([], R0)) break;
      }
      if (!X) run([], mob(0)) || run([...lens, ...S.shape(whole)], P) || (whole.size && run(S.shape(whole), P)) || run([], P);
      if (!X) { // kéo dần từ hình cũ (đã thoả ràng buộc) tới hình mới
        X = Float64Array.from(S.ref); const N = 16;
        for (let k = 1; k <= N && X; k++) { const Y = Float64Array.from(X); for (const [id, s] of ch) if (S.at.has(id)) for (const i of s) { const b = S.at.get(id) + i; Y[b] = S.ref[b] + (S.x[b] - S.ref[b]) * k / N; } const Z = newton(S.eqs, Y, P); if (!Z || !sane(S, Z)) { X = null; break; } X = Z; }
      }
      if (X) result(S, X, out); else bad.push(cs);
    }
    return { out, bad };
  }

  /* ---------- Gắn vào bản vẽ ---------- */
  const lockedFn = (doc) => (e) => !doc.isEditable(e);
  /** Trước một lệnh sửa: chụp hình các đối tượng có ràng buộc */
  function before(doc) {
    if (!doc.cons || !doc.cons.length) return null; const ids = idsOf(doc.cons), m = finder(doc, ids), snap = new Map(), sig = new Map();
    for (const [id, e] of m) { snap.set(id, varsOf(e)); sig.set(id, shapeSig(e)); } return { snap, sig };
  }
  // Các lệnh cắt nét: đầu nét dời theo ý người dùng → bỏ ràng buộc điểm ở đầu đó thay vì kéo đối tượng khác theo
  const CUTS = new Set(['TRIM', 'EXTEND', 'BREAK', 'FILLET', 'CHAMFER', 'JOIN', 'LENGTHEN']);
  /** Sau lệnh sửa: bỏ ràng buộc của đối tượng đã xoá, giải lại. Trả về { moved, dropped, failed } */
  function after(doc, snap, label) {
    if (!doc.cons || !doc.cons.length) return null; const R = { moved: 0, dropped: 0, failed: 0 }; const n0 = doc.cons.length;
    const ents = finder(doc, idsOf(doc.cons)); const sig = snap && snap.sig;
    let L = doc.cons.filter((c) => c.r.every(([id, s]) => { const e = ents.get(id); return e && hasPart(e, s) && !(sig && sig.has(id) && sig.get(id) !== shapeSig(e)); }));
    if (snap && CUTS.has(label)) L = L.filter((c) => !c.r.some((r) => isPart(r[1]) && snap.snap.has(r[0]) && changedVars(ents.get(r[0]), varsOf(ents.get(r[0])), snap.snap.get(r[0])).size) || residual(build([c], ents, { ref: snap.snap }).eqs, build([c], ents).x) < 1e-9);
    R.dropped = n0 - L.length; if (R.dropped) { if (L.length) doc.cons = L; else delete doc.cons; }
    if (!snap || !L.length) return R;
    const ref = new Map([...snap.snap].filter(([id]) => ents.has(id) && sig.get(id) === shapeSig(ents.get(id))));
    const { out, bad } = solveEdit(L, ents, ref, lockedFn(doc));
    for (const [id, v] of out) { const e = ents.get(id); doc.touch(e); apply(e, v); R.moved++; }
    for (const cs of bad) { R.failed++; for (const id of idsOf(cs)) if (ref.has(id)) { const e = ents.get(id); doc.touch(e); apply(e, ref.get(id)); } } // không giải được: trả về hình trước khi sửa
    return R;
  }
  /** Xem trước khi kéo grip: e1 là bản sao đã kéo của đối tượng id → các đối tượng (bản sao) sẽ đổi */
  function preview(doc, e0, e1) {
    if (!doc.cons) return [e1]; const gs = groups(doc.cons, [e0.id]); if (!gs.length || gs[0].length > 110) return [e1]; const cs = gs[0];
    const ents = finder(doc, idsOf(cs)), ref = new Map([...ents].map(([id, e]) => [id, varsOf(e)])); ents.set(e0.id, e1);
    const { out, bad } = solveEdit(cs, ents, ref, lockedFn(doc)); if (bad.length) return [e0]; const L = [];
    if (!out.has(e0.id)) L.push(e1); for (const [id, v] of out) L.push(apply(CAD.E.clone(ents.get(id)), v)); return L;
  }
  const sameRef = (a, b) => a[0] === b[0] && a[1] === b[1];
  /** Thêm ràng buộc và giải. o.hold: số tham chiếu đầu được giữ yên (mặc định 1). Trả về null (được) hoặc chuỗi lỗi; hình chỉ đổi khi được */
  function add(doc, c, o = {}) {
    if (doc.edit && doc.edit.kind === 'REFEDIT') { const out = new Set(doc.edit.others); if (c.r.some((r) => out.has(r[0]))) return 'Chỉ đặt được ràng buộc giữa các đối tượng của khối đang sửa.'; }
    const cons = [...(doc.cons || []), c]; const cs = groups(cons, [c.r[0][0]])[0]; const ents = finder(doc, idsOf(cs));
    if (c.r.some((r, i) => c.r.some((q, j) => j > i && sameRef(r, q))) || !c.r.every((r) => hasPart(ents.get(r[0]), r[1]))) return 'Hãy chọn các phần khác nhau của hình.';
    const S = build(cs, ents); const lk = lockedFn(doc); const last = new Set([c.r[c.k === 'sym' ? 1 : c.r.length - 1][0]]); const hold = new Set((c.k === 'sym' ? [c.r[0], c.r[2]] : c.r.slice(0, c.r.length > 1 ? 1 : 0)).map((r) => r[0]));
    const own = c.r.length === 1 && c.k !== 'fix' ? c.r[0] : null; // ngang/đứng một nét: xoay quanh điểm đầu
    const mob = (w) => mobility(S, (id, i, e) => (lk(e) ? 0 : own && id === own[0] && i >> 1 === (e.type === 'pline' ? +own[1].slice(1) : 0) ? w : hold.has(id) && !last.has(id) ? w : 1));
    // thêm mà hạng không tăng: hoặc đã được bảo đảm, hoặc mâu thuẫn
    const one = new Float64Array(S.x.length); for (const [id, e, v] of S.L) if (!lk(e)) one.fill(1, S.at.get(id), S.at.get(id) + v.length);
    let X = null; const rest = new Set(S.L.map((q) => q[0]).filter((id) => !last.has(id)));
    const shapes = [S.shape(null, true), S.shape(null), S.shape(rest), []]; // chỉ tịnh tiến → giữ hình dạng mọi đối tượng → chỉ đối tượng sau được đổi → tự do
    for (const w of [0, 1e-4]) { const P = mob(w); for (const sh of shapes) { X = newton([...S.eqs, ...sh], S.x, P); if (X && sane(S, X)) break; X = null; } if (X) break; }
    if (!X) return 'Không thêm được: ràng buộc mâu thuẫn với các ràng buộc đang có hoặc đối tượng bị khoá.';
    const old = S.eqs.filter((q) => q.c !== c), rk = (E) => elim(E.map((q) => rowOf(q, X)), one, null, 1e-9); if (rk(S.eqs) <= rk(old)) return 'Không cần thêm: các ràng buộc đang có đã bảo đảm điều này.';
    for (const [id, v] of result(S, X, new Map())) { const e = ents.get(id); doc.touch(e); apply(e, v); }
    doc.cons = cons; return null;
  }
  /** Số bậc tự do còn lại của nhóm chứa đối tượng id (null: không có ràng buộc) */
  function dof(doc, id) {
    const cs = doc.cons && groups(doc.cons, [id])[0]; if (!cs) return null; const S = build(cs, finder(doc, idsOf(cs))); return S.x.length - elim(S.eqs.map((q) => rowOf(q, S.x)), new Float64Array(S.x.length).fill(1), null, 1e-9);
  }

  /* ---------- Ràng buộc trong định nghĩa khối: blk.cons, tham chiếu bằng khoá bk của đối tượng ---------- */
  /** Ngang/đứng theo hệ trục xoay góc a (rad): đưa về (−π/2, π/2), bội của 90° thì đổi ngang ↔ đứng */
  const withAngle = (c, a) => {
    const n = Object.assign({}, c); delete n.a; a -= Math.PI * Math.round(a / Math.PI); if (Math.abs(a) > Math.PI / 2 - 1e-9) { n.k = c.k === 'hor' ? 'ver' : 'hor'; a = 0; }
    if (Math.abs(a) > 1e-9) n.a = a; return n;
  };
  /** Ràng buộc sau phép biến hình m của mọi đối tượng (chỉ ngang/đứng mang phương riêng) */
  const transformCons = (cons, m) => cons.map((c) => {
    if (isDim(c)) {
      const k = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])); if (c.k === 'an') return m[0] * m[3] - m[1] * m[2] < 0 ? Object.assign({}, c, { s: -c.s }) : c; const n = Object.assign({}, c, { v: c.v * k }); if (c.k !== 'dh' && c.k !== 'dv') return n;
      const q = c.k === 'dv' ? Math.PI / 2 : 0, t = (c.a || 0) + q, x = Math.cos(t), y = Math.sin(t), g = Math.atan2(m[1] * x + m[3] * y, m[0] * x + m[2] * y) - q; delete n.a; const h = g - Math.PI * Math.round(g / Math.PI); if (Math.abs(h) > 1e-9) n.a = h; return n;
    }
    if (c.k !== 'hor' && c.k !== 'ver') return c; const q = (c.k === 'ver' ? Math.PI / 2 : 0), t = (c.a || 0) + q, x = Math.cos(t), y = Math.sin(t); return withAngle(c, Math.atan2(m[1] * x + m[3] * y, m[0] * x + m[2] * y) - q);
  });
  /** Đổi tham chiếu (id ↔ bk) theo to: Map; ràng buộc có đối tượng ngoài bảng bị bỏ */
  const remap = (cons, to) => { const L = []; for (const c of cons || []) if (c.r.every((r) => to.has(r[0]))) L.push(Object.assign({}, c, { r: c.r.map((r) => [to.get(r[0]), r[1]]) })); return L; };
  /** Bảng khoá bk → đối tượng của một định nghĩa (khoá trùng: bỏ) */
  const keyMap = (ents) => { const m = new Map(), dup = new Set(); for (const e of ents) if (e.bk) { if (m.has(e.bk)) dup.add(e.bk); m.set(e.bk, e); } for (const k of dup) m.delete(k); return m; };
  /** Chỉ giữ ràng buộc còn nghĩa (đối tượng và phần còn đó); fit: và đang được thoả */
  const settle = (cons, ents, fit) => (cons || []).filter((c) => c.r.every((r) => hasPart(ents.get(r[0]), r[1])) && (!fit || residual(build([c], ents).eqs, build([c], ents).x) < 1e-6));
  /** Đặt danh sách ràng buộc của bản vẽ hoặc khối (rỗng: xoá) */
  const setCons = (o, L) => { if (L && L.length) o.cons = L; else delete o.cons; return o; };

  /* ---------- Biến và biểu thức (Parameters Manager) ---------- */
  const FN = { sin: (x) => Math.sin(x * Math.PI / 180), cos: (x) => Math.cos(x * Math.PI / 180), tan: (x) => Math.tan(x * Math.PI / 180), asin: (x) => Math.asin(x) * 180 / Math.PI, acos: (x) => Math.acos(x) * 180 / Math.PI, atan: (x) => Math.atan(x) * 180 / Math.PI, sqrt: Math.sqrt, abs: Math.abs, ln: Math.log, log: Math.log10, exp: Math.exp, exp10: (x) => 10 ** x, round: Math.round, trunc: Math.trunc, floor: Math.floor, ceil: Math.ceil, sqr: (x) => x * x, sign: Math.sign, max: Math.max, min: Math.min, r2d: (x) => x * 180 / Math.PI, d2r: (x) => x * Math.PI / 180 };
  /** Tính biểu thức như AutoCAD (góc theo độ, tên không phân biệt hoa thường). get(TÊN) → số | null. Sai cú pháp hoặc thiếu biến: null */
  function evalExpr(s, get) {
    const T = String(s).match(/\d+\.?\d*(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?|[\p{L}_][\p{L}\p{N}_]*|\*\*|[-+*/^(),]|\S/giu) || []; let i = 0; const bad = () => { throw new Error('biểu thức'); };
    const add = () => { let v = mul(); while (T[i] === '+' || T[i] === '-') v = T[i++] === '+' ? v + mul() : v - mul(); return v; };
    const mul = () => { let v = una(); while (T[i] === '*' || T[i] === '/') v = T[i++] === '*' ? v * una() : v / una(); return v; };
    const una = () => (T[i] === '-' ? (i++, -una()) : T[i] === '+' ? (i++, una()) : pow());
    const pow = () => { const v = atom(); if (T[i] === '^' || T[i] === '**') { i++; return v ** una(); } return v; };
    const atom = () => {
      const t = T[i++]; if (t == null) bad(); if (t === '(') { const v = add(); if (T[i++] !== ')') bad(); return v; } if (/^[\d.]/.test(t)) return +t; if (!/^[\p{L}_]/u.test(t)) bad();
      if (T[i] === '(') { i++; const f = Object.prototype.hasOwnProperty.call(FN, t.toLowerCase()) && FN[t.toLowerCase()]; const a = [add()]; while (T[i] === ',') { i++; a.push(add()); } if (T[i++] !== ')' || !f) bad(); return f(...a); }
      const v = get(t.toUpperCase()); if (typeof v === 'number') return v; return t.toLowerCase() === 'pi' ? Math.PI : t.toLowerCase() === 'e' ? Math.E : bad();
    };
    try { const v = add(); return i === T.length && isFinite(v) ? v : null; } catch (e) { return null; }
  }
  /** Giá trị mọi biến khi đặt set = { tên: giá trị }: Map(TÊN → số | chữ), null: có biểu thức không tính được hoặc vòng lặp */
  function varValues(cp, set) {
    const by = new Map(cp.vars.map((q) => [q.n.toUpperCase(), q])), ov = new Map(Object.entries(set || {}).map(([k, v]) => [k.toUpperCase(), v])), out = new Map(), busy = new Set();
    const get = (n) => {
      if (out.has(n)) return out.get(n); const q = by.get(n); if (!q || busy.has(n)) return null; busy.add(n);
      const v = ov.has(n) ? ov.get(n) : q.t === 'text' || !q.x || /^[-+]?[\d.]+(e[-+]?\d+)?$/i.test(q.x) ? q.v : evalExpr(q.x, get); busy.delete(n); if (v != null) out.set(n, v); return v;
    };
    for (const n of by.keys()) if (get(n) == null) return null; return out;
  }
  /** Ràng buộc với giá trị kích thước lấy từ các biến */
  const withValues = (cons, vals) => cons.map((c) => { const v = isDim(c) && c.n != null && vals.get(c.n.toUpperCase()); return typeof v === 'number' && v !== c.v ? Object.assign({}, c, { v }) : c; });
  /** Giải hình theo giá trị kích thước mới. ents: khoá → đối tượng. Trả về Map(khoá → biến mới), null: không giải được */
  function solveDims(cons, ents, locked) {
    const out = new Map();
    for (const cs of groups(cons, idsOf(cons))) {
      const S0 = build(cs, ents); if (residual(S0.eqs, S0.x) < 1e-9) continue; if (cs.some((c) => isDim(c) && !(c.k === 'an' || c.v > 0 || ((c.k === 'dh' || c.k === 'dv') && c.v === 0)))) return null;
      const P = mobility(S0, (id, i, e) => (locked && locked(e) ? 0 : 1)); let X = null;
      // giá trị hiện tại của từng kích thước, để đi dần tới giá trị mới khi đổi nhiều
      const now = new Map(); for (const c of cs) if (isDim(c)) { const z = build([Object.assign({}, c, { v: 0 })], ents); const f = z.eqs[z.eqs.length - 1].f(z.x), w = c.s * f * 180 / Math.PI; now.set(c, c.k === 'an' ? w + 360 * Math.round((c.v - w) / 360) : Math.abs(f) * z.sc * (c.k === 'dd' ? 2 : 1)); }
      // như AutoCAD: điểm đầu của các kích thước bị đổi đứng yên; không được thì chỉ giữ điểm đầu tiên, rồi thả tự do
      const pins = []; for (const c of cs) if (now.has(c) && c.k !== 'an' && Math.abs(c.v - now.get(c)) > 1e-9 * Math.max(1, c.v)) { const r = isPart(c.r[0][1]) ? c.r[0] : /^d[rd]$/.test(c.k) ? [c.r[0][0], 'o'] : null; if (r && !pins.some((q) => q.r[0].join() === r.join())) pins.push({ k: 'fix', r: [r] }); }
      for (const pn of pins.length > 1 ? [pins, pins.slice(0, 1), []] : pins.length ? [pins, []] : [[]]) for (const N of X ? [] : [1, 4, 16, 64]) {
        if (X) break; X = S0.x; for (let k = 1; k <= N && X; k++) { const S = build([...cs, ...pn].map((c) => (now.has(c) ? Object.assign({}, c, { v: now.get(c) + (c.v - now.get(c)) * k / N }) : c)), ents); const Z = newton(S.eqs, X, P); X = Z && sane(S0, Z) ? Z : null; } if (X) break;
      }
      if (!X) return null; result(S0, X, out);
    }
    return out;
  }
  /** Biến của khối cùng tham số người dùng (blk.dyn.user) */
  const allVars = (D) => ({ vars: [...D.cp.vars, ...(D.user || []).filter((u) => !D.cp.vars.some((q) => q.n.toUpperCase() === u.name.toUpperCase())).map((u) => ({ n: u.name, x: '', v: u.t === 'ang' && typeof u.v === 'number' ? u.v * 180 / Math.PI : u.v, t: u.t }))] });
  const memo = new WeakMap(); // blk.cons → Map(giá trị + hình → nghiệm)
  const cached = (cons, key, f) => { let m = memo.get(cons); if (!m) memo.set(cons, (m = new Map())); if (m.has(key)) return m.get(key); const v = f(); if (m.size > 300) m.clear(); m.set(key, v); return v; };
  const varKey = (ents, cons) => [...idsOf(cons)].map((k) => { const e = ents.get(k); return k + shapeSig(e) + varsOf(e).join(); }).join(';');
  const put = (list, ents, out) => list.map((e) => (e.bk && out.has(e.bk) && ents.get(e.bk) === e ? apply(CAD.E.clone(e), out.get(e.bk)) : e));
  /** Hình của định nghĩa khối với các giá trị set (kích thước của tham chiếu). Trả về danh sách đối tượng, null: không giải được */
  function solveBlock(blk, set) {
    const D = blk.dyn; if (!D || !D.cp || !blk.cons) return null; const vals = varValues(allVars(D), set); if (!vals) return null; const ents = keyMap(blk.ents), cons = withValues(settle(blk.cons, ents), vals); if (!cons.length) return blk.ents;
    const out = cached(blk.cons, 'S' + cons.map((c) => c.v).join() + '|' + varKey(ents, cons), () => solveDims(cons, ents)); return out ? (out.size ? put(blk.ents, ents, out) : blk.ents) : null;
  }
  /** Khối động có ràng buộc hình học: đối tượng bị hành động đổi (list so với base) kéo các đối tượng còn lại theo. Trả về list mới */
  function follow(blk, list, from) {
    const base = keyMap(from), now = keyMap(list), ref = new Map(), moved = new Set(); if (!blk.cons || list === from) return list;
    for (const [k, e] of now) { const o = base.get(k); if (!o || !TYPES.includes(e.type) || shapeSig(o) !== shapeSig(e)) continue; const a = varsOf(o); ref.set(k, a); if (varsOf(e).some((v, i) => Math.abs(v - a[i]) > 1e-9 * Math.max(1, Math.abs(a[i])))) moved.add(k); }
    if (!moved.size) return list; const cons = settle(blk.cons, now).filter((c) => !isDim(c) && c.r.every((r) => ref.has(r[0])) && c.r.some((r) => !moved.has(r[0]))); if (!cons.length) return list; // cả hai cùng bị hành động đổi: hành động quyết định
    const out = cached(blk.cons, 'F' + [...moved].join() + '|' + varKey(base, cons) + '|' + varKey(now, cons), () => solveEdit(cons, now, ref, (e) => moved.has(e.bk)).out); return out.size ? put(list, now, out) : list;
  }

  /* ---------- Đặt ràng buộc kích thước trong Block Editor (doc.edit.dyn.cp) ---------- */
  const cpOf = (doc) => { const ed = doc.edit; if (!ed || ed.kind !== 'BEDIT') return null; const D = ed.dyn || (ed.dyn = {}); return D.cp || (D.cp = { vars: [] }); };
  const nameOk = (s) => /^[\p{L}_][\p{L}\p{N}_]*$/u.test(s) && !Object.prototype.hasOwnProperty.call(FN, s.toLowerCase()) && !/^(pi|e)$/i.test(s);
  /** Giá trị đo trên hình của một kích thước */
  function measure(c, ents) {
    const z = build([Object.assign({}, c, { v: 0 })], ents), f = z.eqs[z.eqs.length - 1].f(z.x); if (c.k !== 'an') return Math.abs(f) * z.sc * (c.k === 'dd' ? 2 : 1); const w = c.s * f * 180 / Math.PI; return ((w % 360) + 360) % 360;
  }
  /** Đặt lại danh sách biến + ràng buộc đang sửa rồi giải. Trả về null hoặc chuỗi lỗi (khi lỗi: không đổi gì) */
  function applyVars(doc, vars, cons, table) {
    const cp = cpOf(doc); if (!cp) return 'Ràng buộc kích thước chỉ đặt trong Block Editor (BEDIT).'; const D = Object.assign({}, doc.edit.dyn, { cp: Object.assign({}, cp, { vars }, table ? { table } : {}) });
    const vals = varValues(allVars(D)); if (!vals) return 'Biểu thức sai, thiếu biến hoặc các biến gọi vòng lẫn nhau.'; const L = withValues(cons, vals), ents = finder(doc, idsOf(L)); if (L.some((c) => isDim(c) && c.n != null && typeof vals.get(c.n.toUpperCase()) !== 'number')) return 'Giá trị kích thước phải là số.';
    const out = solveDims(L, ents, lockedFn(doc)); if (!out) return 'Không giải được với giá trị này: các ràng buộc mâu thuẫn hoặc đối tượng bị khoá.';
    for (const [id, v] of out) { const e = ents.get(id); doc.touch(e); apply(e, v); }
    D.cp.vars = vars.map((q) => { const v = vals.get(q.n.toUpperCase()); return v === q.v ? q : Object.assign({}, q, { v }); }); doc.edit.dyn = D; setCons(doc, L); return null;
  }
  /** Thêm kích thước c = { k, r, a?, s?, h? }; o: { n: tên, x: biểu thức, show: hiện ở tham chiếu } */
  function addDim(doc, c, o = {}) {
    const cp = cpOf(doc); if (!cp) return 'Ràng buộc kích thước chỉ đặt trong Block Editor (BEDIT).'; const ents = finder(doc, idsOf([c, ...(doc.cons || [])]));
    if (c.r.length > 1 && sameRef(c.r[0], c.r[1])) return 'Hãy chọn các phần khác nhau của hình.'; const m = measure(c, ents); if (!(m > 1e-9)) return 'Kích thước bằng 0: hãy chọn hai điểm khác nhau.';
    const n = o.n || freeName(doc, c.k); const all = allVars(Object.assign({}, doc.edit.dyn, { cp })).vars; if (!nameOk(n)) return 'Tên tham số phải bắt đầu bằng chữ cái, chỉ gồm chữ, số và dấu _.'; if (all.some((q) => q.n.toUpperCase() === n.toUpperCase())) return 'Tên tham số đã có.';
    const cur = Object.assign({}, c, { n, v: m }), L = [...(doc.cons || []), cur], cs = groups(L, [c.r[0][0]])[0], S = build(cs, ents), one = new Float64Array(S.x.length).fill(1), rk = (E) => elim(E.map((q) => rowOf(q, S.x)), one, null, 1e-9);
    if (rk(S.eqs) <= rk(S.eqs.filter((q) => q.c !== cur))) return 'Không cần thêm: các ràng buộc đang có đã xác định kích thước này.';
    const x = o.x == null || o.x === '' ? '' : String(o.x).trim(), num = x !== '' && isFinite(+x); const q = { n, x: num ? '' : x, v: num ? +x : m }; if (c.k === 'an') q.t = 'ang'; if (o.show !== false) { q.id = freeId(cp); q.g = 2; } return applyVars(doc, [...cp.vars, q], L);
  }
  const freeName = (doc, k) => { const cp = cpOf(doc), s = new Set((cp ? cp.vars : []).map((q) => q.n.toUpperCase())), p = { an: 'ang', dr: 'rad', dd: 'dia' }[k] || 'd'; let i = 1; while (s.has((p + i).toUpperCase())) i++; return p + i; };
  const freeId = (cp) => cp.vars.reduce((m, q) => Math.max(m, q.id || 0), 0) + 1;
  /** Thêm tham số chữ (nhãn dòng của bảng thuộc tính). Trả về null hoặc chuỗi lỗi */
  function addText(doc, n, v) {
    const cp = cpOf(doc); if (!cp) return 'Ràng buộc kích thước chỉ đặt trong Block Editor (BEDIT).'; if (!nameOk(n)) return 'Tên tham số phải bắt đầu bằng chữ cái, chỉ gồm chữ, số và dấu _.';
    if (allVars(Object.assign({}, doc.edit.dyn, { cp })).vars.some((q) => q.n.toUpperCase() === n.toUpperCase())) return 'Tên tham số đã có.'; return applyVars(doc, [...cp.vars, { n, x: '', v: String(v == null ? '' : v), t: 'text', u: 1, id: freeId(cp) }], doc.cons || []);
  }
  /** Kiểm bảng thuộc tính của khối đang sửa. Trả về { err } hoặc { table, bad: số thứ tự các dòng không giải được } */
  function checkTable(doc, T) {
    const cp = cpOf(doc); if (!cp) return { err: 'Bảng thuộc tính chỉ sửa trong Block Editor (BEDIT).' }; const cols = [], vars = cp.vars;
    for (const n of T.cols) { const q = vars.find((x) => x.n.toUpperCase() === String(n).toUpperCase()); if (!q) return { err: 'Bảng có cột không phải tham số của khối.' }; if (q.x && !isFinite(+q.x)) return { err: 'Tham số có biểu thức không đặt vào bảng được.' }; if (cols.includes(q)) return { err: 'Bảng có hai cột trùng nhau.' }; cols.push(q); }
    if (!cols.length || !T.rows.length) return { err: 'Bảng cần ít nhất một cột và một dòng.' }; const rows = [], seen = new Set();
    for (const r of T.rows) { const w = cols.map((q, i) => (q.t === 'text' ? String(r[i] == null ? '' : r[i]).trim() : typeof r[i] === 'number' ? r[i] : String(r[i] == null ? '' : r[i]).trim() === '' ? NaN : +String(r[i]).trim().replace(',', '.'))); if (w.some((v) => typeof v === 'number' && !isFinite(v))) return { err: 'Ô của cột kích thước phải là số.' }; const k = JSON.stringify(w); if (seen.has(k)) return { err: 'Bảng có hai dòng trùng nhau.' }; seen.add(k); rows.push(w); }
    const L = settleDoc(doc), blk = { ents: L.ents, cons: L.cons, dyn: Object.assign({}, doc.edit.dyn, { cp }) }, bad = []; rows.forEach((w, i) => { if (!solveBlock(blk, Object.fromEntries(cols.map((q, j) => [q.n, w[j]])))) bad.push(i + 1); });
    return { table: Object.assign({}, T, { cols: cols.map((q) => q.n), rows }), bad };
  }
  /** Hình và ràng buộc đang sửa theo khoá, như định nghĩa khối */
  const settleDoc = (doc) => ({ ents: doc.model.map((e) => Object.assign({}, e, { bk: 'i' + e.id })), cons: (doc.cons || []).map((c) => Object.assign({}, c, { r: c.r.map((r) => ['i' + r[0], r[1]]) })) });
  /** Đặt bảng thuộc tính (T: null để bỏ bảng). Trả về null hoặc chuỗi lỗi */
  function setTable(doc, T) {
    const cp = cpOf(doc); if (!cp) return 'Bảng thuộc tính chỉ sửa trong Block Editor (BEDIT).'; if (!T) { const n = Object.assign({}, cp); delete n.table; delete n.lock; doc.edit.dyn = Object.assign({}, doc.edit.dyn, { cp: n }); return null; }
    const r = checkTable(doc, T); if (r.err) return r.err; if (r.bad.length) return 'Có dòng của bảng mà ràng buộc không giải được.'; const on = new Set(r.table.cols); let id = freeId(cp);
    const vars = cp.vars.map((q) => (on.has(q.n) && q.id == null ? Object.assign({}, q, { id: id++ }) : q)), n = Object.assign({}, cp, { vars, table: r.table }); delete n.lock; doc.edit.dyn = Object.assign({}, doc.edit.dyn, { cp: n }); return null;
  }
  /** Bỏ biến của kích thước đã xoá (biến còn được biểu thức khác dùng thì giữ lại) */
  function pruneVars(D, cons) {
    if (!D || !D.cp) return; const used = new Set((cons || []).filter(isDim).map((c) => String(c.n).toUpperCase())); let L = D.cp.vars; const word = (x) => new Set((String(x || '').match(/[\p{L}_][\p{L}\p{N}_]*/gu) || []).map((s) => s.toUpperCase()));
    const refs = new Set(L.filter((q) => used.has(q.n.toUpperCase()) || q.u).flatMap((q) => [...word(q.x)])); for (const q of L) if (refs.has(q.n.toUpperCase())) for (const w of word(q.x)) refs.add(w);
    L = L.filter((q) => q.u || used.has(q.n.toUpperCase()) || refs.has(q.n.toUpperCase())).map((q) => { if (q.u || used.has(q.n.toUpperCase()) || q.id == null) return q; const z = Object.assign({}, q); delete z.id; return z; });
    const T = D.cp.table; if (T && T.cols.some((n) => !L.some((q) => q.n === n && q.id != null))) { D.cp = Object.assign({}, D.cp); delete D.cp.table; } if (!L.length || !used.size) delete D.cp; else if (L.length !== D.cp.vars.length || L.some((q, i) => q !== D.cp.vars[i])) D.cp = Object.assign({}, D.cp, { vars: L });
  }

  /* ---------- Phần gần điểm chọn ---------- */
  const parts = (e) => {
    const P = []; const ad = (s, p) => P.push([s, p]);
    if (e.type === 'line') { ad('a', e.p1); ad('b', e.p2); ad('m', G.mid(e.p1, e.p2)); } else if (e.type === 'circle') ad('o', e.c); else if (e.type === 'arc') { ad('a', G.polar(e.c, e.a1, e.r)); ad('b', G.polar(e.c, e.a2, e.r)); ad('o', e.c); }
    else if (e.type === 'pline') { e.pts.forEach((p, i) => ad('v' + i, { x: p.x, y: p.y })); e.pts.forEach((p, i) => { if (straight(e, i)) ad('m' + i, G.mid(p, e.pts[(i + 1) % e.pts.length])); }); }
    return P;
  };
  const partPos = (e, s) => { const q = parts(e).find((x) => x[0] === s); return q ? q[1] : null; };
  /** Hai điểm định nghĩa của kích thước trên hình (ents: khoá → đối tượng) */
  const dimPts = (c, ents) => {
    const L = c.r.map((r) => { const e = ents.get(r[0]); if (!e) return null; if (isPart(r[1])) return { p: partPos(e, r[1]) }; if (isLine(e, r[1])) { const [a, b] = segOf(e, r[1]); return { p: G.mid(a, b), a, b }; } return { c: e.c, p: G.polar(e.c, e.type === 'arc' ? e.a1 + G.sweep(e.a1, e.a2) / 2 : Math.PI / 4, e.r) }; }); if (L.some((q) => !q || !q.p)) return null;
    if (c.k === 'an') { const [l, o] = L, u = G.sub(l.b, l.a), v = G.sub(o.b, o.a), cr = u.x * v.y - u.y * v.x; if (!cr) return null; const t = ((o.a.x - l.a.x) * v.y - (o.a.y - l.a.y) * v.x) / cr; return [l.p, o.p, { x: l.a.x + u.x * t, y: l.a.y + u.y * t }]; }
    if (c.k === 'dr') return [L[0].c, L[0].p]; if (c.k === 'dd') return [G.sub(G.add(L[0].c, L[0].c), L[0].p), L[0].p];
    if (c.k === 'da') { const l = L.find((q) => q.a), o = L.find((q) => q !== l); if (l && o) { const u = G.norm(G.sub(l.b, l.a)); return [o.p, G.add(l.a, G.mul(u, G.dot(G.sub(o.p, l.a), u)))]; } } return [L[0].p, L[1].p];
  };
  const pointRef = (e, p) => { let b = null, bd = Infinity; for (const [s, q] of parts(e)) { const d = G.dist(p, q); if (d < bd) { bd = d; b = s; } } return b && [e.id, b]; };
  const curveRef = (e, p) => {
    if (e.type !== 'pline') return TYPES.includes(e.type) ? [e.id, 'c'] : null; let b = -1, bd = Infinity;
    e.pts.forEach((a, i) => { if (!straight(e, i)) return; const c = e.pts[(i + 1) % e.pts.length], d = G.sub(c, a), l = d.x * d.x + d.y * d.y || 1; const t = Math.max(0, Math.min(1, ((p.x - a.x) * d.x + (p.y - a.y) * d.y) / l)); const q = G.dist(p, { x: a.x + d.x * t, y: a.y + d.y * t }); if (q < bd) { bd = q; b = i; } });
    return b < 0 ? null : [e.id, 's' + b];
  };
  const segOf = (e, s) => (e.type === 'line' ? [e.p1, e.p2] : [e.pts[+s.slice(1)], e.pts[(+s.slice(1) + 1) % e.pts.length]]);

  /* ---------- Tự gắn ràng buộc (AUTOCONSTRAIN) ---------- */
  function auto(doc, list, tolD = 0.05, tolA = Math.PI / 180) {
    const P = [], C = [], K = []; for (const e of list) { if (!TYPES.includes(e.type)) continue; for (const [s, p] of parts(e)) if (!/^[mo]/.test(s)) P.push([[e.id, s], p]); if (e.type === 'line') C.push([[e.id, 'c'], e]); else if (e.type === 'pline') e.pts.forEach((q, i) => { if (straight(e, i)) C.push([[e.id, 's' + i], e]); }); else K.push([[e.id, 'c'], e]); }
    const cand = []; const par = new Map(), root = (i) => { while (par.has(i)) i = par.get(i); return i; };
    P.forEach(([r, p], i) => { for (let j = 0; j < i; j++) if (P[j][0][0] !== r[0] && G.dist(P[j][1], p) <= tolD && root(i) !== root(j)) { cand.push({ k: 'co', r: [P[j][0], r] }); par.set(root(i), root(j)); } });
    const D = C.map(([r, e]) => { const [a, b] = segOf(e, r[1]); const l = G.dist(a, b) || 1; return { a, b, l, x: (b.x - a.x) / l, y: (b.y - a.y) / l }; }); const off = (d, p) => Math.abs(d.x * (p.y - d.a.y) - d.y * (p.x - d.a.x)); const sA = Math.sin(tolA);
    const col = [], pr = [], pe = [], hv = [], tn = [], cc = [];
    C.forEach(([r], i) => { const d = D[i]; for (let j = 0; j < i; j++) { const q = D[j]; const cr = Math.abs(d.x * q.y - d.y * q.x), dt = Math.abs(d.x * q.x + d.y * q.y); if (cr <= sA) { if (off(q, d.a) <= tolD && off(q, d.b) <= tolD) col.push({ k: 'col', r: [C[j][0], r] }); else pr.push({ k: 'par', r: [C[j][0], r] }); } else if (dt <= sA) pe.push({ k: 'per', r: [C[j][0], r] }); }
      if (Math.abs(d.y) <= sA) hv.push({ k: 'hor', r: [r] }); else if (Math.abs(d.x) <= sA) hv.push({ k: 'ver', r: [r] });
      for (const [kr, k] of K) { if (Math.abs(off(d, k.c) - k.r) > tolD) continue; const t = (k.c.x - d.a.x) * d.x + (k.c.y - d.a.y) * d.y; if (t < -tolD || t > d.l + tolD) continue; if (k.type === 'arc') { const q = { x: d.a.x + d.x * t, y: d.a.y + d.y * t }; const s = G.sweep(k.a1, G.ang(k.c, q)); if (s > G.sweep(k.a1, k.a2) + 1e-3 && s < Math.PI * 2 - 1e-3) continue; } tn.push({ k: 'tan', r: [r, kr] }); } });
    K.forEach(([r, k], i) => { for (let j = 0; j < i; j++) { const q = K[j][1], d = G.dist(q.c, k.c); if (d <= tolD) cc.push({ k: 'conc', r: [K[j][0], r] }); else if (Math.abs(d - q.r - k.r) <= tolD) tn.push({ k: 'tan', r: [K[j][0], r] }); } });
    cand.push(...col, ...pr, ...pe, ...tn, ...cc, ...hv);
    // nhận lần lượt ràng buộc làm giảm bậc tự do (ngưỡng rộng vì hình mới gần đúng), rồi giải cả cụm
    const all = [...(doc.cons || []), ...cand]; if (!cand.length) return { n: 0 }; const ents = finder(doc, idsOf(all)); const S = build(all, ents); const basis = new Map(), rows = new Map(); for (const q of S.eqs) { if (!rows.has(q.c)) rows.set(q.c, []); rows.get(q.c).push(q); }
    const reduce = (r) => { const v = new Map(r); let n0 = 0; for (const d of v.values()) n0 = Math.max(n0, Math.abs(d)); for (;;) { let pv = -1, pm = 0; for (const [k, d] of v) if (Math.abs(d) > 0.05 * n0 && !basis.has(k) && Math.abs(d) > pm) { pm = Math.abs(d); pv = k; } let hit = -1; for (const [k, d] of v) if (basis.has(k) && Math.abs(d) > 1e-12 * n0) { hit = k; break; } if (hit < 0) return pv < 0 ? null : [pv, v]; const f = v.get(hit); for (const [k, d] of basis.get(hit)) { const z = (v.get(k) || 0) - f * d; if (k === hit) v.delete(k); else v.set(k, z); } } };
    const push = ([pv, v]) => { const f = v.get(pv); const row = new Map(); for (const [k, d] of v) if (d) row.set(k, d / f); for (const b of basis.values()) if (b.has(pv)) { const g = b.get(pv); for (const [k, d] of row) b.set(k, (b.get(k) || 0) - g * d); b.delete(pv); } basis.set(pv, row); };
    const take = (c) => { let n = 0; for (const q of rows.get(c) || []) { const r = reduce(rowOf(q, S.x)); if (r) { push(r); n++; } } return n; };
    for (const c of doc.cons || []) take(c); const got = cand.filter((c) => take(c) > 0); if (!got.length) return { n: 0 };
    const cons = [...(doc.cons || []), ...got], lk = lockedFn(doc), out = new Map();
    for (const cs of groups(cons, idsOf(got))) { const T = build(cs, ents); const X = newton(T.eqs, T.x, mobility(T, (id, i, e) => (lk(e) ? 0 : 1))); if (!X || !sane(T, X)) return { n: 0, bad: true }; result(T, X, out); }
    for (const [id, v] of out) { const e = ents.get(id); doc.touch(e); apply(e, v); } doc.cons = cons; return { n: got.length };
  }

  /* ---------- Ký hiệu trên màn hình ---------- */
  const SZ = 16; const GL = { // nét trong ô 12×12
    par: [[2, 11, 6, 1], [6, 11, 10, 1]], per: [[1, 11, 11, 11], [6, 11, 6, 1]], hor: [[1, 6, 11, 6], [1, 3, 1, 9], [11, 3, 11, 9]], ver: [[6, 1, 6, 11], [3, 1, 9, 1], [3, 11, 9, 11]], col: [[1, 11, 5, 7], [7, 5, 11, 1]], eq: [[2, 4, 10, 4], [2, 8, 10, 8]],
    sym: [[6, 0, 6, 12], [4, 3, 1, 6], [1, 6, 4, 9], [8, 3, 11, 6], [11, 6, 8, 9]], tan: [[1, 11, 11, 11], ['c', 6, 6.5, 4]], conc: [['c', 6, 6, 5], ['c', 6, 6, 2]], fix: [[3, 6, 9, 6], [9, 6, 9, 11], [9, 11, 3, 11], [3, 11, 3, 6], [4, 6, 4, 3], [4, 3, 8, 3], [8, 3, 8, 6]], pc: [[1, 11, 11, 1], ['c', 6, 6, 2]], co: [['c', 6, 6, 2]] };
  /** Ô ký hiệu theo màn hình: [{ c, x, y, w, h }]; điểm trùng: ô vuông nhỏ ngay tại điểm */
  function layoutBars(view) {
    const d = view.doc, L = []; if (!d.cons || CAD.vars.consBar === false) return L; const cnt = new Map(), seen = new Set(); const W = view.w, H = view.h;
    for (const c of d.cons) {
      if (c.k === 'co') { const e = d.index.get(c.r[0][0]); if (!e || !hasPart(e, c.r[0][1]) || !d.isVisible(e)) continue; const s = view.toScreen(partPos(e, c.r[0][1])); if (s.x > -9 && s.y > -9 && s.x < W + 9 && s.y < H + 9) L.push({ c, x: s.x - 4, y: s.y - 4, w: 8, h: 8, dot: true }); continue; }
      if (isDim(c)) { // nhãn tên = giá trị ở giữa kích thước
        const ps = c.r.map((r) => { const e = d.index.get(r[0]); if (!e || !hasPart(e, r[1]) || !d.isVisible(e)) return null; if (isPart(r[1])) return partPos(e, r[1]); if (isLine(e, r[1])) { const [a, b] = segOf(e, r[1]); return G.mid(a, b); } return G.polar(e.c, e.type === 'arc' ? e.a1 + G.sweep(e.a1, e.a2) / 2 : Math.PI / 4, e.r); }); if (ps.some((q) => !q)) continue;
        const s = ps.map((q) => view.toScreen(q)), p = { x: (s[0].x + s[s.length - 1].x) / 2, y: (s[0].y + s[s.length - 1].y) / 2 }; if (p.x < -80 || p.y < -40 || p.x > W + 80 || p.y > H + 40) continue; const t = (c.n ? c.n + ' = ' : '') + G.fmt(c.v, 4) + (c.k === 'an' ? '°' : ''), w = t.length * 6.6 + 10; const key = Math.round(p.x) + ',' + Math.round(p.y), k = cnt.get(key) || 0; cnt.set(key, k + 1);
        L.push({ c, x: p.x - w / 2, y: p.y - 9 - k * 19, w, h: 18, t }); continue;
      }
      const rs = c.k === 'pc' ? [c.r[0]] : c.r;
      for (const r of rs) {
        const e = d.index.get(r[0]); if (!e || !hasPart(e, r[1]) || !d.isVisible(e)) continue; const key = r.join(); let p, n = { x: 0, y: -1 };
        if (isPart(r[1])) p = view.toScreen(partPos(e, r[1])); else if (isLine(e, r[1])) { const [a, b] = segOf(e, r[1]).map((q) => view.toScreen(q)); p = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; const l = Math.hypot(b.x - a.x, b.y - a.y) || 1; if (l < 14) continue; n = { x: (b.y - a.y) / l, y: -(b.x - a.x) / l }; if (n.y > 0 || (Math.abs(n.y) < 1e-6 && n.x < 0)) n = { x: -n.x, y: -n.y }; }
        else { const t = e.type === 'arc' ? e.a1 + G.sweep(e.a1, e.a2) / 2 : Math.PI / 4; p = view.toScreen(G.polar(e.c, t, e.r)); const o = view.toScreen(e.c); const l = Math.hypot(p.x - o.x, p.y - o.y) || 1; if (l < 6) continue; n = { x: (p.x - o.x) / l, y: (p.y - o.y) / l }; }
        if (p.x < -40 || p.y < -40 || p.x > W + 40 || p.y > H + 40) continue; const id = key + c.k + (seen.has(key + c.k) && c.k !== 'par' && c.k !== 'per' && c.k !== 'eq' ? d.cons.indexOf(c) : ''); if (c.k !== 'fix' && seen.has(id + d.cons.indexOf(c))) continue; seen.add(id + d.cons.indexOf(c));
        const k = cnt.get(key) || 0; cnt.set(key, k + 1); L.push({ c, x: p.x + n.x * 17 - SZ / 2 + k * (SZ + 1), y: p.y + n.y * 17 - SZ / 2, w: SZ, h: SZ });
      }
    }
    return L;
  }
  function draw(view) {
    const L = view._bars = layoutBars(view); if (!L.length) return; const c = view.ctx, hot = view.hotCons; c.save(); c.setLineDash([]);
    for (const b of L) {
      const on = hot === b.c;
      if (b.dot) { c.fillStyle = on ? '#ffd400' : '#3d8bff'; c.fillRect(b.x + 1, b.y + 1, 6, 6); c.strokeStyle = '#dce8ff'; c.lineWidth = 1; c.strokeRect(b.x + 0.5, b.y + 0.5, 7, 7); continue; }
      if (b.t) { const x = Math.round(b.x), y = Math.round(b.y); c.fillStyle = on ? '#2f7cf6' : 'rgba(45,52,62,0.94)'; c.fillRect(x, y, b.w, b.h); c.strokeStyle = on ? '#ffffff' : '#c79a3a'; c.lineWidth = 1; c.strokeRect(x + 0.5, y + 0.5, b.w - 1, b.h - 1); c.fillStyle = on ? '#ffffff' : '#ffd98a'; c.font = '12px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(b.t, x + b.w / 2, y + b.h / 2 + 0.5); continue; }
      const x = Math.round(b.x), y = Math.round(b.y); c.fillStyle = on ? '#2f7cf6' : 'rgba(45,52,62,0.94)'; c.fillRect(x, y, SZ, SZ); c.strokeStyle = on ? '#ffffff' : '#6b7787'; c.lineWidth = 1; c.strokeRect(x + 0.5, y + 0.5, SZ - 1, SZ - 1);
      c.strokeStyle = on ? '#ffffff' : '#8fc3ff'; c.lineWidth = 1.3; c.beginPath(); for (const g of GL[b.c.k] || []) if (g[0] === 'c') { c.moveTo(x + 2 + g[1] + g[3], y + 2 + g[2]); c.arc(x + 2 + g[1], y + 2 + g[2], g[3], 0, Math.PI * 2); } else { c.moveTo(x + 2 + g[0], y + 2 + g[1]); c.lineTo(x + 2 + g[2], y + 2 + g[3]); } c.stroke();
    }
    c.restore();
  }
  const barAt = (view, sx, sy) => { const L = view._bars; if (!L) return null; for (let i = L.length - 1; i >= 0; i--) { const b = L[i]; if (sx >= b.x && sy >= b.y && sx <= b.x + b.w && sy <= b.y + b.h) return b.c; } return null; };

  /* ---------- Mạng ràng buộc của AutoCAD (ACDBASSOC2DCONSTRAINTGROUP) ---------- */
  const CLS = { co: 'AcPointCoincidenceConstraint', pc: 'AcPointCurveConstraint', col: 'AcColinearConstraint', conc: 'AcConcentricConstraint', fix: 'AcFixedConstraint', par: 'AcParallelConstraint', per: 'AcPerpendicularConstraint', hor: 'AcHorizontalConstraint', ver: 'AcVerticalConstraint', tan: 'AcTangentConstraint', sym: 'AcSymmetricConstraint' };
  /** Kế hoạch ghi các ràng buộc của một không gian: deps = [{ e, seg }], nodes = [{ cl, con: [chỉ số nút], st, dep, g: [mã, giá trị…] }] (chỉ số nút từ 1) */
  function toNative(cons, ents) {
    const deps = [], nodes = [null]; const node = (cl, st, g, dep) => { nodes.push({ cl, st, g: g || [], con: [], dep }); return nodes.length - 1; };
    const link = (cl, ids, imp, extra) => { const k = node(cl, 0, [90, 0, 290, imp ? 1 : 0, 290, 1, ...(extra || [])]); nodes[k].con = ids; for (const i of ids) nodes[i].con.push(k); return k; };
    const P3 = (c, p) => [c, p.x, c + 10, p.y, c + 20, 0]; const cur = new Map(), pts = new Map();
    const point = (id, s, kind, owner, cl) => { const k = node('AcConstrainedImplicitPoint', 1, [90, 0, 280, kind, 90, -1, 90, owner], 0); link(cl || 'AcPointCurveConstraint', [k, owner], true); pts.set(id + s, k); return k; };
    const seg = (id, a, b, dep, na, nb) => { const l = G.dist(a, b) || 1; const k = node('AcConstrainedBoundedLine', 1, [90, 0, ...P3(10, a), ...P3(10, { x: (b.x - a.x) / l, y: (b.y - a.y) / l }), 290, 0, ...P3(10, a), ...P3(11, b)], dep); return [k, point(id, na, 0, k), point(id, nb, 1, k)]; };
    const addEnt = (key, e) => {
      const id = key + ':'; if (cur.has(id)) return; cur.set(id, 1); const dep = (sg) => deps.push({ e, seg: sg });
      if (e.type === 'line') { cur.set(id + 'c', seg(id, e.p1, e.p2, dep(null), 'a', 'b')[0]); return; }
      if (e.type === 'pline') { // mọi cạnh thẳng; đỉnh chung của hai cạnh kề là một điểm
        const n = e.pts.length; e.pts.forEach((p, i) => { if (!straight(e, i)) return; const j = (i + 1) % n; const [k, a, b] = seg(id, p, e.pts[j], dep([i + 1, j + 1]), `e${i}a`, `e${i}b`); cur.set(id + 's' + i, k); for (const [v, q] of [[i, a], [j, b]]) { const o = pts.get(id + 'v' + v); if (o) link(CLS.co, [o, q], true); else pts.set(id + 'v' + v, q); } });
        return;
      }
      const arc = e.type === 'arc'; const k = node(arc ? 'AcConstrainedArc' : 'AcConstrainedCircle', 1, [90, 0, ...P3(10, e.c), 10, 0, 20, 0, 30, 1, 10, 1, 20, 0, 30, 0, 40, e.r, 40, 0, 40, Math.PI * 2, 40, 0, ...(arc ? [...P3(10, G.polar(e.c, e.a1, e.r)), ...P3(11, G.polar(e.c, e.a2, e.r))] : [])], dep(null));
      cur.set(id + 'c', k); if (arc) { point(id, 'a', 0, k); point(id, 'b', 1, k); } point(id, 'o', 3, k, 'AcCenterPointConstraint');
    };
    /** Ngang/đứng qua hai điểm: đường phụ (không gắn đối tượng) có hai đầu trùng hai điểm đó */
    const helper = (p, q, a, b) => {
      const l = G.dist(p, q) || 1, u = { x: (q.x - p.x) / l, y: (q.y - p.y) / l }; const k = node('AcConstrainedBoundedLine', 1, [90, 0, ...P3(10, p), ...P3(10, u), 290, 0, ...P3(10, p), ...P3(11, q)], 0);
      for (const [kind, o] of [[0, a], [1, b]]) { const h = node('AcConstrainedImplicitPoint', 1, [90, 0, 280, kind, 90, -1, 90, k], 0); link('AcPointCurveConstraint', [h, k], true); link(CLS.co, [o, h], false); } return k;
    };
    const get = ([id, s]) => {
      const e = ents.get(id), key = id + ':'; addEnt(id, e); if (!isPart(s)) return cur.get(key + s);
      if (s[0] === 'm' && !pts.has(key + s)) { const k = cur.get(key + (e.type === 'line' ? 'c' : 's' + s.slice(1))); const q = point(key, s, 2, k); link('AcMidPointConstraint', [q, k], true); }
      return pts.get(key + s);
    };
    const datum = {}, dims = []; let skip = 0;
    for (const c of cons) {
      const ids = c.r.map(get); if (ids.some((q) => !q)) { skip++; continue; }
      if (isDim(c)) { // 340 thứ nhất: phụ thuộc giá trị (V), thứ hai: phụ thuộc vào tham số/kích thước (D)
        const i = dims.push(c) - 1, an = c.k === 'an', t = an ? (c.h ? (c.s > 0 ? 3 : 1) : c.s > 0 ? 0 : 2) : c.k === 'dd' || c.k === 'dh' || c.k === 'dv' ? 1 : 0, z = (c.a || 0) + (c.k === 'dv' ? Math.PI / 2 : 0);
        const k = node(an ? 'AcAngleConstraint' : c.k === 'dr' || c.k === 'dd' ? 'AcRadiusDiameterConstraint' : 'AcDistanceConstraint', 0, [90, 0, 290, 0, 290, 1, 340, 'V' + i, 340, 'D' + i, 280, t, ...(an || c.k === 'dr' || c.k === 'dd' ? [] : t ? [10, c.a ? Math.cos(z) : c.k === 'dh' ? 1 : 0, 20, c.a ? Math.sin(z) : c.k === 'dv' ? 1 : 0, 30, 0] : [])]); nodes[k].con = ids; for (const q of ids) nodes[q].con.push(k); continue;
      }
      if (c.k === 'hor' || c.k === 'ver') { const v = c.k === 'ver' ? 1 : 0, dk = c.k + (c.a ? c.a.toFixed(9) : ''); if (!datum[dk]) datum[dk] = node('AcConstrainedDatumLine', 0, [90, 0, 10, 0, 20, 0, 30, 0, 10, c.a ? Math.cos(c.a + v * Math.PI / 2) : 1 - v, 20, c.a ? Math.sin(c.a + v * Math.PI / 2) : v, 30, 0], 0); const L = ids.length < 2 ? ids[0] : helper(...c.r.map((q) => partPos(ents.get(q[0]), q[1])), ...ids); link(CLS[c.k], [L], false, [90, datum[dk]]); }
      else link(c.k === 'eq' ? (isLine(ents.get(c.r[0][0]), c.r[0][1]) ? 'AcEqualLengthConstraint' : 'AcEqualRadiusConstraint') : CLS[c.k], ids, false);
    }
    return { deps, nodes, dims, skip };
  }
  /** Đọc nhóm ràng buộc. g: [[mã, giá trị]…] của ACDBASSOC2DCONSTRAINTGROUP; depOf(handle) → { e, seg: chỉ số cạnh } | null. Trả về { cons, skip } */
  const BODY = { ImplicitPoint: 5, Line: 8, DatumLine: 8, BoundedLine: 15, Circle: 15, Arc: 21 };
  const TAIL = { AcHorizontalConstraint: 1, AcVerticalConstraint: 1, AcDistanceConstraint: 6, AcRadiusDiameterConstraint: 3, AcAngleConstraint: 3 };
  function fromNative(g, depOf, varOf) {
    const cl = []; for (let i = 0; i + 1 < g.length; i++) if (g[i][0] === 1) cl.push([String(g[i][1]), +g[i + 1][1], i]); if (!cl.length) return { cons: [], skip: 0 };
    let p = cl[cl.length - 1][2] + 2; const N = new Map(); let skip = 0;
    for (const [c, id] of cl) {
      if (!g[p] || +g[p][1] !== id) return null; const n = +g[p + 1][1]; const con = g.slice(p + 2, p + 2 + n).map((q) => +q[1]); p += 3 + n; const len = c.startsWith('AcConstrained') ? BODY[c.slice(13)] : 3 + (TAIL[c] || 0); if (!len) return null;
      N.set(id, { c, con, b: g.slice(p, p + len) }); p += len;
    }
    const ref = (id) => {
      const n = N.get(id); if (!n || !n.c.startsWith('AcConstrained')) return null;
      if (n.c === 'AcConstrainedImplicitPoint') { const k = +n.b[2][1], o = ref(+n.b[4][1]); if (!o) return null; const e = o[1][0] === 's'; const s = k === 3 ? 'o' : k === 2 ? (e ? 'm' + o[1].slice(1) : 'm') : e ? 'v' + (+o[1].slice(1) + k) % o[2].pts.length : k ? 'b' : 'a'; return [o[0], s, o[2]]; }
      const d = depOf(String(n.b[0][1])); if (!d) return null; const s = d.e.type === 'pline' ? 's' + d.seg : 'c'; return hasPart(d.e, s) ? [d.id == null ? d.e.id : d.id, s, d.e] : null;
    };
    // hệ trục của nhóm (UCS lúc tạo, hoặc khối chèn xoay bị phá vỡ): phương ngang/đứng tính theo hệ này
    const ax = [], ay = []; for (const [c, v] of g) { if (c === 10 && ax.length < 3) ax.push(+v); else if (c === 20 && ay.length < 3) ay.push(+v); else if (c === 1) break; } const flat = ax.length < 3 || Math.hypot(ax[1], ay[1]) < 1e-9 || Math.hypot(ax[2], ay[2]) < 1e-9;
    const angleOf = (k, b) => { const D = N.get(+(b[3] || [])[1]), q = k === 'ver' ? Math.PI / 2 : 0; let x = 1 - (q ? 1 : 0), y = q ? 1 : 0; if (D && D.c === 'AcConstrainedDatumLine') { const u = D.b.filter((z) => z[0] === 10)[1], v = D.b.filter((z) => z[0] === 20)[1]; if (u && v && Math.hypot(+u[1], +v[1]) > 1e-9) { x = +u[1]; y = +v[1]; } } if (!flat) [x, y] = [ax[1] * x + ax[2] * y, ay[1] * x + ay[2] * y]; return Math.atan2(y, x) - q; };
    const aux = (id) => { const p = N.get(id), l = p && p.c === 'AcConstrainedImplicitPoint' && N.get(+p.b[4][1]); return !!l && /^0*$/.test(String(l.b[0][1])); };
    /** Đường phụ không gắn đối tượng → hai điểm thật trùng với hai đầu của nó */
    const ends = (id) => {
      const out = [null, null]; const n = N.get(id); if (!n) return [null];
      for (const c1 of n.con) { const q = N.get(c1); if (!q || q.c !== CLS.pc) continue; const h = q.con.find((x) => x !== id), p = N.get(h); if (!p || p.c !== 'AcConstrainedImplicitPoint' || +p.b[4][1] !== id) continue; const kd = +p.b[2][1]; if (kd > 1) continue; for (const c2 of p.con) { const z = N.get(c2); if (z && z.c === CLS.co) { const o = ref(z.con.find((x) => x !== h)); if (o) out[kd] = o; } } }
      return out;
    };
    const dimOf = (c, b) => { // kích thước: 340 thứ nhất = phụ thuộc giá trị → biến
      const t = +(b[5] || [])[1]; if (!varOf) return null; const vr = varOf(String((b[3] || [])[1])); if (!vr || typeof vr.v !== 'number') return null; const o = { n: vr.n, v: vr.v };
      if (c === 'AcAngleConstraint') return t >= 0 && t < 4 ? Object.assign(o, { k: 'an', s: t === 0 || t === 3 ? 1 : -1 }, t === 1 || t === 3 ? { h: 1 } : {}) : null; if (c === 'AcRadiusDiameterConstraint') return Object.assign(o, { k: t === 1 ? 'dd' : 'dr' });
      if (t === 0) return Object.assign(o, { k: 'da' }); if (t !== 1) return null; let x = +b[6][1], y = +b[7][1]; if (!flat) [x, y] = [ax[1] * x + ax[2] * y, ay[1] * x + ay[2] * y]; let a = Math.atan2(y, x); a -= Math.PI * Math.round(a / Math.PI); const dv = Math.abs(a) > Math.PI / 4 + 1e-9; if (dv) a -= Math.sign(a) * Math.PI / 2; return Object.assign(o, { k: dv ? 'dv' : 'dh' }, Math.abs(a) > 1e-9 ? { a } : {});
    };
    const K = Object.fromEntries(Object.entries(CLS).map(([k, c]) => [c, k])); K.AcEqualLengthConstraint = K.AcEqualRadiusConstraint = 'eq'; const cons = [];
    for (const { c, con, b } of N.values()) {
      if (c.startsWith('AcConstrained') || c === 'AcCenterPointConstraint' || +b[1][1] === 1) continue; // (290 đầu = 1: ràng buộc ngầm của hình)
      const dm = TAIL[c] >= 3 ? dimOf(c, b) : null, k = dm ? dm.k : K[c]; let r = k && con.map(ref); if ((k === 'hor' || k === 'ver') && con.length === 1 && !r[0]) r = ends(con[0]); if (k === 'co' && con.some(aux)) continue; // đầu đường phụ của ngang/đứng qua hai điểm
      if (!k || !r.length || r.some((q) => !q) || r.some((q) => !hasPart(q[2], q[1]))) { skip++; continue; }
      let L = r.map((q) => [q[0], q[1]]); if (k === 'pc' && !isPart(L[0][1])) L.reverse(); if (k === 'sym' && L.length !== 3) { skip++; continue; }
      cons.push(dm ? Object.assign(dm, { r: L }) : k === 'hor' || k === 'ver' ? withAngle({ k, r: L }, angleOf(k, b)) : { k, r: L });
    }
    return { cons, skip };
  }

  CAD.Cons = { NAMES, TYPES, varsOf, apply, before, after, preview, add, auto, dof, pointRef, curveRef, partPos, isPart, isLine, idsOf, finder, draw, barAt, layoutBars, segOf, toNative, fromNative, hasPart, groups, transformCons, remap, keyMap, settle, setCons, isDim, evalExpr, varValues, withValues, solveDims, solveBlock, follow, allVars, cpOf, nameOk, measure, applyVars, addDim, freeName, freeId, pruneVars, dimPts, addText, setTable, checkTable,
    /** Sai số lớn nhất của mọi ràng buộc (đơn vị bản vẽ) — dùng để kiểm */
    error(doc) { if (!doc.cons) return 0; const m = finder(doc, idsOf(doc.cons)); let r = 0; for (const cs of groups(doc.cons, idsOf(doc.cons))) { const S = build(cs, m); r = Math.max(r, residual(S.eqs, S.x) * S.sc); } return r; },
    /** Bỏ ràng buộc của các đối tượng ids; trả về số đã bỏ */
    removeFor(doc, ids) { const s = new Set(ids), n = (doc.cons || []).length; const L = (doc.cons || []).filter((c) => !c.r.some((r) => s.has(r[0]))); if (L.length) doc.cons = L; else delete doc.cons; return n - L.length; },
    remove(doc, c) { const L = (doc.cons || []).filter((q) => q !== c); if (L.length) doc.cons = L; else delete doc.cons; } };
})(globalThis.CAD = globalThis.CAD || {});
