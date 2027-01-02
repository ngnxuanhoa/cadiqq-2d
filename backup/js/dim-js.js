/* CADIQQ - Hình kích thước, khung dung sai, khe DIMBREAK bằng JavaScript (js/entities.js, js/tolerance.js, js/dimbreak.js tới bản 1.6.159), nay ở rust/glkern/src/dims.rs.
   Chỉ để đối chiếu trong tests/run.js: CAD.DimJS. */
(function (CAD) {
  'use strict';
  const G = CAD.G, E = CAD.E, PI = Math.PI, FULL = new Set(['_NONE', '_OBLIQUE', '_ARCHTICK', '_INTEGRAL', '_DOTSMALL', '_SMALL']), bare = (n) => String(n || '').toUpperCase().replace(/^.*\|/, ''), arrowShape = E.Arrows.shape;
  const mtw = (s, h) => (CAD.textW ? CAD.textW({}, s, h) : CAD.measureText(s, h)), tolOf = (n) => 1e-7 * Math.max(1, n);
  const readable = (r) => { r = G.normAng(r); if (r > Math.PI / 2 + 1e-6 && r <= Math.PI * 1.5 + 1e-6) return { r: r - Math.PI, flip: true }; return { r, flip: false }; };
  /** Thêm hình mũi tên (khối n hoặc tam giác đặc) vào g: đầu nhọn tại tip, thân ngược hướng dir */
  const putArrow = (g, q, asz, tip, dir) => {
    if (q) {
      const T = (p) => ({ x: tip.x + (dir.x * p.x - dir.y * p.y) * asz, y: tip.y + (dir.y * p.x + dir.x * p.y) * asz }), da = Math.atan2(dir.y, dir.x);
      for (const l of q.lines || []) g.lines.push([T(l[0]), T(l[1])]);
      for (const a of q.arcs || []) g.arcs.push({ c: T(a.c), r: a.r * asz, a1: G.normAng(a.a1 + da), a2: G.normAng(a.a2 + da) });
      for (const t of q.tris || []) g.arrows.push({ pts: t.map(T) });
      for (const r of q.dots || []) g.arrows.push({ dot: true, c: tip, r: r * asz });
    } else {
      const b = G.sub(tip, G.mul(dir, asz)); const n = G.mul(G.perp(dir), asz / 6);
      g.arrows.push({ pts: [tip, G.add(b, n), G.sub(b, n)] });
    }
  };
  /** Xếp chữ và mũi tên như AutoCAD. L: khoảng giữa hai đường gióng (cung: chiều dài cung), W: chữ + hai khe, A: cỡ mũi tên, g2: phần hở thêm hai mũi tên cần;
   *  full: ký hiệu không cần chỗ (gạch chéo, chấm nhỏ…); tot: chỗ chữ chiếm khi xếp chung với mũi tên; sep: chữ và mũi tên tranh nhau một chỗ (chữ nằm trên đường kích thước, kích thước góc).
   *  DIMTIX: chữ luôn ở trong; DIMATFIT 0: cả hai ra ngoài, 1: mũi tên ra trước, 2: chữ ra trước, 3: cách vừa nhất. → { t: chữ ở trong, a: mũi tên ở trong } */
  const dimFit = (st, L, W, A, g2, full, sep, tot = W) => {
    const eps = 1e-9 * (1 + L), tf = L >= W - eps, af = full || L >= 2 * A + g2 - eps; if (sep ? tf && L >= tot + (full ? 0 : 2 * A) - eps : tf && af) return { t: true, a: true };
    if (+st.dimtix) return { t: true, a: full }; const T = { t: true, a: full }, O = { t: false, a: af };
    switch (+st.dimatfit) { case 0: return { t: false, a: full }; case 1: return tf ? T : { t: false, a: full }; case 2: return O; default: return tf && (!af || W > 2 * A || (sep && full)) ? T : O; }
  };
  /** Kích thước bán kính, đường kính: chỗ đặt chữ và mũi tên như AutoCAD (đo từ AutoCAD 2027). Mọi số đo t tính từ tâm dọc theo hướng tâm → điểm đặt chữ.
   *  DIMATFIT 3 hoặc DIMTMOVE 1: chữ theo con trỏ; con trỏ trong đường tròn: chữ và một mũi tên ở trong, ngoài: cả hai ở ngoài. DIMATFIT 0, 1, 2: chỗ đặt chữ
   *  không theo con trỏ, chữ nằm giữa nếu vừa. g.tm, g.tu: mã 11 (chữ theo con trỏ: điểm trên đường kích thước, không phải tâm chữ) và cờ 128 (chữ do người dùng đặt). DIMTIX: chữ ở trong (cách vừa nhất: luôn ra ngoài, như AutoCAD). DIMTIH / DIMTOH: chữ ở trong / ở ngoài nằm ngang. */
  const radialGeom = (e, st, s, { g, asz, gap, th, tick, full, cut, arrow }) => {
    const r = e.r, dia = e.dt === 'diameter', v = G.sub(e.tp, e.c), d = G.len(v), u = d > 1e-9 ? G.mul(v, 1 / d) : { x: 1, y: 0 }, nu = G.mul(u, -1), at = (t) => G.add(e.c, G.mul(u, t));
    const A = tick ? 2 * asz : asz, FU = full[1] && (!dia || full[0]), RT = e.ta != null, TA = RT ? e.ta : 0, tad = RT ? 0 : +st.dimtad, tofl = +st.dimtofl, tix = +st.dimtix, tm = +st.dimtmove, fit = +st.dimatfit;
    const w = E.dimTextWidth(e, st, s, th), W = w + 2 * gap, hz = Math.abs(u.y) < 1e-6, tih = RT || (+st.dimtih && !hz), toh = RT || (+st.dimtoh && !hz), hook = Math.abs(u.y) > Math.sin(PI / 12); // đường tâm nghiêng dưới 15°: không có đoạn ngang
    const hd = { x: u.x > 1e-7 || (u.x > -1e-7 && u.y > 0) ? 1 : -1, y: 0 }, rr = readable(Math.atan2(u.y, u.x)), up = { x: -Math.sin(rr.r), y: Math.cos(rr.r) }, UP = { x: 0, y: 1 };
    const ln = (a, b) => { if (b - a > 1e-9) g.lines.push([at(a), at(b)]); }, seg = (a, b) => g.lines.push([a, b]), put = (p, rot, va) => g.texts.push({ p, rot, s, h: th, ha: 1, va });
    const lift = (p, n) => G.add(p, G.mul(n, tad === 4 ? -gap - th : gap)), lo = dia ? -r : 0, c1 = Math.min(cut[1], r), c0 = dia ? Math.min(cut[0], r) : 0;
    const along = (t) => { if (tad) put(lift(at(t), up), rr.r, 0); else put(at(t), rr.r, 2); }; // chữ dọc theo đường kích thước, tâm ở t
    const level = (t, dir, on) => { // chữ nằm ngang, nối từ điểm t: on: nằm trên đoạn ngang (2: đường tâm gần ngang thì không vẽ đoạn này); 0: đứng sau đoạn ngang dài bằng mũi tên
      const k = at(t); g.tm = hook ? G.add(k, G.mul(dir, W / 2 + (on ? 0 : A))) : k; if (on) { if (hook || on === 1) seg(k, G.add(k, G.mul(dir, w + gap))); put(lift(G.add(k, G.mul(dir, W / 2)), UP), 0, 0); return; }
      if (RT && dir.near) { g.tm = G.add(k, G.mul(dir, dir.near / 2)); put(g.tm, TA, 2); return; } // chữ xoay, DIMATFIT 0–2: không có đoạn ngang
      const q = hook ? G.add(k, G.mul(dir, A)) : k; if (hook) seg(k, q); put(G.add(q, G.mul(dir, W / 2)), TA, 2);
    };
    const inA = () => { arrow(at(r), u, 1); if (dia) arrow(at(-r), nu, 0); }, outA = () => arrow(at(r), nu, 1);
    const far = (z) => { if (dia) { arrow(at(-r), u, 0); ln(-z, -r - cut[0]); } }; // mũi tên phía bên kia, lật ra ngoài
    if (tm === 2) { // chữ để tự do, không đường dẫn
      const x0 = d - W / 2, x1 = d + W / 2, all = x0 <= lo && x1 >= r, on = (a, b) => x1 > a && x0 < b, out = !all && !FU && (on(dia ? r - A : r, r + gap) || on(dia ? lo - gap : lo, lo + A));
      if (out) { outA(); ln(r + cut[1], r + 2 * A); far(r + 2 * A); ln(lo, r); } else { inA(); if (all || x0 >= r) ln(lo + c0, r - c1); else { ln(lo + c0, x0); ln(x1, r - c1); } }
      g.tm = e.tp; g.tu = true; put(e.tp, (d > r ? toh : tih) ? TA : rr.r, 2); return;
    }
    if (fit === 3 || tm === 1) { // chữ theo con trỏ
      const inn = d <= r && !tix, drop = u.y < 0 && +st.dimtad ? 1.02 * th : 0; // hướng xuống: chữ ngang nằm trên đoạn ngang, lùi thêm để không đè mũi tên
      if (inn) {
        g.tu = true; arrow(at(r), u, 1); if (tih) { const K = Math.min(d, r - 2 * A - drop); ln(K, r - cut[1]); level(K, G.mul(hd, -1), 0); return; }
        const t = Math.min(d, r - 2 * A - W / 2); ln(t + (tad ? -W : W) / 2, r - cut[1]); along(t); g.tm = at(t); return;
      }
      outA(); if (tofl) { ln(lo, r); far(FU ? r : r + 2 * A); } const d0 = tix ? 0 : d;
      if (tix ? tih : toh) { const K = Math.max(d0, r + 2 * A + drop); g.tu = !tix && d0 > r + 2 * A + drop; ln(r + cut[1], K); level(K, hd, tad && !tix ? 1 : 0); if (tix) delete g.tm; return; }
      const t = Math.max(d0, r + 2 * A + W / 2); ln(r + cut[1], t + (tad ? W : -W) / 2); along(t); if (!tix) { g.tm = at(t); g.tu = d0 > r + 2 * A + W / 2; } return;
    }
    // DIMATFIT 0, 1, 2
    const L = r - lo, sep = tih || !tad, ca = Math.cos(TA), sa = Math.sin(TA), Wx = tih ? Math.min(W / Math.abs(u.x * ca + u.y * sa), (1.045 * th + 2 * gap) / Math.abs(u.y * ca - u.x * sa)) : W, ge = (x) => L >= x - 1e-9 * (1 + L); // Wx: phần đường kích thước bị chữ che
    const fa = FU || ge((dia ? 2 : 1) * A + 2 * gap), both = sep ? ge(Wx + (FU ? 0 : dia ? 2 * A + 2 * gap : 3 * A)) : ge(W) && fa, semi = !both && sep && !dia && !FU && ge(Wx + A + 2 * gap);
    const tin = both || semi || !!tix || (fit === 1 && ge(tih && !FU && !RT ? Wx + A + 2 * gap : Wx)), ain = both || (!semi && (tin ? FU : fit === 2 && fa));
    if (tin) {
      const t = dia ? 0 : ((both && !FU) || semi ? r - A : r) / 2, a = lo + (ain ? c0 : 0), b = r - (ain ? c1 : 0);
      if (ain) inA(); else { outA(); ln(r + cut[1], r + 2 * A); far(r + 2 * A); }
      if (ain || tofl) { if (sep) { ln(a, Math.max(a, t - Wx / 2)); ln(Math.min(b, t + Wx / 2), b); } else ln(a, b); }
      if (tih) put(at(t), TA, 2); else along(t); return;
    }
    if (ain) { inA(); ln(lo + c0, r - c1); } else { outA(); if (tofl) { ln(lo, r); far(r + (FU ? A : 2 * A)); } }
    const K = r + (ain ? A : 2 * A), k0 = r + (ain ? 0 : cut[1]); if (toh) { ln(k0, K); level(K, RT ? { x: hd.x, y: 0, near: Wx } : hd, tad ? 2 : 0); } else { ln(k0, K + (tad ? W : 0)); along(K + W / 2); }
    delete g.tm; // tâm chữ
  };
  /** Hình học hiển thị của kích thước: lines, arcs, arrows (tam giác), texts */
  const baseGeom = (e, st0) => {
    if (e.bg && e.bsig === E.dimSig(e)) return e.bg; // đúng hình AutoCAD đã dựng (kiểu kích thước, mũi tên, chữ của file)
    const st = E.dimVars(e, st0);
    const k = st.dimscale || 1;
    const asz = ((st.dimblk === 'tick' && st.dimtsz) || st.dimasz) * k, dle = (+st.dimdle || 0) * k, exo = st.dimexo * k, exe = st.dimexe * k, gap = st.dimgap * k, th = st.dimtxt * k;
    const g = { lines: [], arcs: [], arrows: [], texts: [] }, xl = [], ext = (a, b) => { xl.push(g.lines.length); g.lines.push([a, b]); }, hide = [+st.dimse1, +st.dimse2]; // xl: các nét là đường gióng (màu DIMCLRE; DIMSE1, DIMSE2: ẩn)
    if (+st.dimclrd || +st.dimclre || +st.dimclrt) g.cl = { d: +st.dimclrd || 0, e: +st.dimclre || 0, t: +st.dimclrt || 0, xl };
    const tick = st.dimblk === 'tick', two = !tick && (st.dimblk1 || st.dimblk2), N = [two ? st.dimblk1 || 'closed' : st.dimblk, two ? st.dimblk2 || 'closed' : st.dimblk];
    const SH = N.map((n) => (tick ? null : arrowShape(n, CAD.curDoc))); // hình khối của từng đầu (null: tam giác đặc)
    const full = N.map((n, i) => tick || (!!SH[i] && FULL.has(n === 'dot' ? '_DOTSMALL' : bare(n)))), cut = full.map((f, i) => (f || !SH[i] ? 0 : asz)); // phần đường kích thước nằm dưới mũi tên
    const arrow = (tip, dir, end = 0) => {
      dir = G.norm(dir); const q = SH[end];
      if (tick && e.dt === 'angular') putArrow(g, null, 2 * asz, tip, dir); // kích thước góc không có gạch chéo: AutoCAD vẽ mũi tên đặc dài gấp đôi DIMTSZ
      else if (tick) {
        const t = G.norm(G.rot(dir, { x: 0, y: 0 }, Math.PI / 4));
        const q2 = G.mul(t, asz * Math.SQRT2); g.lines.push([G.sub(tip, q2), G.add(tip, q2)]); // như AutoCAD: mỗi phía DIMTSZ theo cả hai chiều
      } else putArrow(g, q, asz, tip, dir);
    };
    const s = E.dimText(e, st), tad = +st.dimtad, RT = e.ta != null, TA = RT ? e.ta : 0, ct = Math.cos(TA), sat = Math.sin(TA); // e.ta: góc chữ riêng (mã 53, góc tuyệt đối): chữ nằm giữa đường kích thước, không theo DIMTAD
    // DIMTIH / DIMTOH (chữ ở trong / ở ngoài nằm ngang). flat: ô chữ nằm ngang (rộng W, cao HH) chiếm bao nhiêu trên đường hướng d; b: bề dài cần có để chữ vừa, x: phần đường bị chữ che
    const HH = 1.022 * th + 2 * gap, sgn = (x, y) => (x > 1e-7 || (x > -1e-7 && y > 0) ? 1 : -1);
    const flat = (d, W) => { const c = Math.abs(d.x * ct + d.y * sat), q = Math.abs(d.y * ct - d.x * sat); return { b: W * c + HH * q, x: Math.min(c > 1e-9 ? W / c : Infinity, q > 1e-9 ? HH / q : Infinity) }; };
    // chữ nối từ điểm k theo hướng d (up: phía trên chữ): DIMTAD khác 0: nằm trên đoạn dài hk + len (len 0: không vẽ), chữ cách k một đoạn hk; DIMTAD 0: đứng sau đoạn dài hk
    const land = (k, d, up, rot, W, hk, len) => {
      const q = G.add(k, G.mul(d, hk)), c = G.add(q, G.mul(d, W / 2)); if (RT) { if (hk) g.lines.push([k, q]); g.texts.push({ p: c, rot: TA, s, h: th, ha: 1, va: 2 }); return; } if (tad ? len : hk) g.lines.push([k, tad ? G.add(k, G.mul(d, hk + len)) : q]);
      g.texts.push(tad ? { p: G.add(c, G.mul(up, tad === 4 ? -gap - th : gap)), rot, s, h: th, ha: 1, va: 0 } : { p: c, rot, s, h: th, ha: 1, va: 2 });
    };
    // DIMJUST 3, 4: chữ dọc theo đường gióng (tới điểm d trên đường kích thước, hướng w), ở phía ngược chiều đọc ur của đường kích thước; đường gióng kéo dài hết chữ
    const J = e.tp ? 0 : +st.dimjust, sideText = (d, w, ur, W, x1, ex = exe) => {
      const q = readable(Math.atan2(w.y, w.x)).r, U = { x: -Math.sin(q), y: Math.cos(q) }, c = G.add(d, G.mul(w, exe + W / 2)); if (!tad || RT) { g.texts.push({ p: c, rot: RT ? TA : q, s, h: th, ha: 1, va: 2 }); return; }
      ext(G.add(d, G.mul(w, ex)), G.add(d, G.mul(w, x1))); const below = (G.dot(U, ur) > 0) !== (tad === 4); if (ex !== exe) { g.texts.push({ p: G.add(c, G.mul(ur, (tad === 4 ? 1 : -1) * (gap + 0.51 * th))), rot: q, s, h: th, ha: 1, va: 2 }); return; } /* đường gióng nghiêng: chữ lùi theo phương đường kích thước */ g.texts.push({ p: G.add(c, G.mul(U, below ? -gap - 1.02 * th : gap)), rot: q, s, h: th, ha: 1, va: 0 });
    };
    if (e.dt === 'linear' || e.dt === 'aligned') {
      const u = E.dimDir(e); const n = G.perp(u), w = E.dimObl(e, u), wk = G.len(w);
      const d1 = G.add(e.p1, G.mul(w, G.dot(G.sub(e.p3, e.p1), n)));
      const d2 = G.add(e.p2, G.mul(w, G.dot(G.sub(e.p3, e.p2), n)));
      [[e.p1, d1], [e.p2, d2]].forEach(([p, d], i) => {
        const v = G.sub(d, p); const L = G.len(v); if (L < 1e-9 || hide[i]) return;
        const vn = G.mul(v, 1 / L); ext(G.add(p, G.mul(vn, Math.min(exo * wk, L))), G.add(d, G.mul(vn, exe * wk)));
      });
      const meas = G.dist(d1, d2);
      const u1 = meas > 1e-9 ? G.norm(G.sub(d1, d2)) : G.mul(u, -1);
      const v = G.mul(u1, -1), at = (t) => G.add(d1, G.mul(v, t)); // at(t): điểm trên đường kích thước, t tính từ đường gióng thứ nhất
      const rr = readable(Math.atan2(u.y, u.x)); const up = { x: -Math.sin(rr.r), y: Math.cos(rr.r) };
      const W = E.dimTextWidth(e, st, s, th) + 2 * gap, FU = full[0] && full[1], tm = +st.dimtmove, hz = Math.abs(v.y) < 1e-6, tih = RT || (+st.dimtih && !hz), toh = RT || (+st.dimtoh && !hz); // đường kích thước nằm ngang: chữ vốn đã ngang
      const fl = flat(v, W), Wx = tih ? fl.x : W, sep = tih || !tad, F = dimFit(st, meas, tih ? fl.b : W, asz, 2 * gap, FU, sep, Wx + 2 * gap);
      const af = FU || meas >= 2 * asz + 2 * gap - 1e-9 * (1 + meas), J3 = J === 3 || J === 4, SD = J3 ? [0, 0] : [+st.dimsd1 ? 1 : 0, +st.dimsd2 ? 1 : 0], sd = SD[0] || SD[1], back = SD[1] ? J !== 1 : J === 1; if (J3) { F.t = true; F.a = af; }
      const off = F.a && !tick ? asz : 2 * asz; let tc = F.t || tm ? meas / 2 : back ? -off - W / 2 : meas + off + W / 2, brk = sep && F.t && !J3, lvl = F.t ? tih : toh; // lvl: chữ nằm ngang; tc: tâm chữ dọc đường kích thước
      let lo = 0, hi = meas; if (!F.t && !tm) { const x = off + (tad && !toh ? W : 0); if (back) lo = -x; else hi = meas + x; } // đường kích thước kéo ra ngoài tới hết chữ
      if (F.t && (J === 1 || J === 2)) { const x = Math.min(meas / 2, (tick ? 2 * asz : asz) + (sd && !sep ? 0 : gap) + Wx / 2); tc = J === 1 ? x : meas - x; } // DIMJUST 1, 2: cạnh đường gióng thứ nhất, thứ hai
      let pos = F.t ? 0 : 3, open = sep; // pos: chữ đặt tay nằm trên đường kích thước (0), cùng hàng ở ngoài (1), nơi khác (2); 3: chữ tự ra ngoài. open: đường kích thước chừa chỗ chữ
      let place = null; // chữ đặt tay (e.tp: điểm người dùng chỉ, mã 11): vẽ chữ sau khi vẽ đường kích thước
      const tilt = (k, X, hk) => { const w = (W - 2 * gap) / 2 * X.x; g.lines.push([k, G.add(k, G.mul(X, tad ? hk + W : hk))]); g.texts.push({ p: { x: k.x + X.x * (hk + gap) + w * ct, y: k.y + w * sat }, rot: TA, s, h: th, ha: 1, va: 2 }); }; // chữ xoay ở cuối đường dẫn: quay quanh mép chữ phía đường dẫn
      if (e.tp) { // như AutoCAD 2027. DIMTMOVE 0: đường kích thước đi theo chữ; 1: chữ rời đường kích thước thì có đường dẫn; 2: chữ để tự do
        const q = G.sub(e.tp, d1), y = G.dot(q, up); tc = G.dot(q, v); const inn = tc >= 0 && tc <= meas, over = !tad || tm === 2; F.t = true; F.a = af; lvl = inn ? tih : toh; brk = false; lo = 0; hi = meas;
        const w2 = (lvl ? fl.x : W) / 2, on = tm === 2 ? Math.abs(y) < HH / 2 : !tm || Math.abs(y) <= asz + gap; g.tm = e.tp; g.tu = true; pos = !on ? 2 : inn ? 0 : 1; open = (over || lvl) && (!tm || Math.abs(y) < HH / 2);
        const put = (p, l) => g.texts.push(tad && !l && tm !== 2 ? { p: G.add(p, G.mul(up, tad === 4 ? -gap - th : gap)), rot: rr.r, s, h: th, ha: 1, va: 0 } : { p, rot: l ? TA : rr.r, s, h: th, ha: 1, va: 2 });
        if (inn && on) {
          if ((over || lvl) && (!tm || Math.abs(y) < HH / 2)) { if (!FU && (tc - w2 < asz - 1e-9 || tc + w2 > meas - asz + 1e-9)) F.a = false; brk = tc - w2 >= 0 && tc + w2 <= meas && (!tm || F.a); if (tick && !brk) { g.lines.push([at(0), at(-2 * asz)], [at(meas), at(meas + 2 * asz)]); } }
          const p = tm ? e.tp : at(tc); place = () => put(p, lvl);
        } else if (tm === 2) place = () => put(e.tp, lvl);
        else if (on) { // chữ ở ngoài, cùng hàng: đường kích thước kéo tới chữ; chữ không lấn vào mũi tên
          const sg = tc < 0 ? -1 : 1, t0 = sg < 0 ? 0 : meas; if (!FU && +st.dimatfit < 2) F.a = false;
          const o2 = F.a && !tick ? asz : 2 * asz, hook = Math.abs(v.y) > Math.sin(Math.PI / 12), hk = tad || !hook ? 0 : asz, Xh = { x: sgn(v.x * sg, v.y * sg), y: 0 }, hr = RT && !tm && +st.dimtoh && hook ? asz : 0, fr = RT ? (tm ? W / 2 : (hr + (hr ? flat(Xh, W).x : fl.x) / 2) * Math.abs(v.x)) : 0, half = RT ? (tm ? fl.x / 2 : fr) : toh ? (hk + W / 2) * Math.abs(v.x) : W / 2, x = Math.max((tc - t0) * sg, o2 + half);
          const K = t0 + sg * (RT ? x - fr : toh ? x - half : x + (tad ? W : -W) / 2); if (sg < 0) lo = Math.min(0, K); else hi = Math.max(meas, K); tc = t0 + sg * x;
          place = RT ? () => { const k = at(K), q = G.add(k, G.mul(Xh, hr)); if (hr) g.lines.push([k, q]); g.tm = tm ? at(tc) : G.add(q, G.mul(Xh, (hr ? flat(Xh, W).x : fl.x) / 2)); put(g.tm, true); } : toh ? () => { land(at(K), { x: sgn(v.x * sg, v.y * sg), y: 0 }, { x: 0, y: 1 }, 0, W, hk, hook ? W - gap : 0); g.tm = G.add(at(K), { x: sgn(v.x * sg, v.y * sg) * (hk + W / 2), y: 0 }); } : () => { put(at(tc), false); g.tm = at(tc); };
        } else { // đường dẫn từ giữa đường kích thước tới chữ
          const M = at(meas / 2), d = G.sub(e.tp, M), X = toh || RT ? { x: d.x > -1e-9 ? 1 : -1, y: 0 } : G.mul({ x: Math.cos(rr.r), y: Math.sin(rr.r) }, d.x * Math.cos(rr.r) + d.y * Math.sin(rr.r) > -1e-9 ? 1 : -1), hk = tad ? 0 : 2 * gap, k0 = G.sub(e.tp, G.mul(X, gap + hk));
          place = () => { g.lines.push([M, k0]); if (RT) tilt(k0, X, hk); else land(k0, X, toh ? { x: 0, y: 1 } : up, toh ? 0 : rr.r, W, hk, W); };
        }
      }
      // DIMSD1, DIMSD2: chỉ còn nửa đường kích thước phía mũi tên kia, tới sát chữ (đo từ AutoCAD 2027). Tính như thể nửa còn lại ở cuối (t = meas), nửa kia thì đối xứng
      const half1 = () => {
        const R = !!SD[0], w2 = (lvl ? fl.x : W) / 2, c = cut[R ? 1 : 0], x0 = R ? tc - w2 : meas - tc - w2, x1 = x0 + 2 * w2, H = R ? hi : meas - lo, L = R ? lo : meas - hi, D = R ? d2 : d1, nd = R ? u1 : v; // nd: từ mũi tên vào giữa
        const put = (a, b) => { if (b - a > 1e-9) g.lines.push(R ? [at(a), at(b)] : [at(meas - b), at(meas - a)]); }, own = x0 + w2 > meas;
        let a = pos === 0 ? (open ? x1 : x0) : tm === 1 ? 0 : (pos === 1 || (pos === 3 && !tm)) && !own ? (tm ? meas : L) : pos === 3 ? (F.a ? meas / 2 : meas) : meas - 2 * asz; if (a !== L) a = Math.max(a, 0); // chữ ở ngoài phía bị ẩn: đường kéo tới chữ; có đường dẫn: vẽ cả đường
        if (F.a) { put(a, meas - c); if (tick && dle) g.lines.push([D, G.sub(D, G.mul(nd, dle))]); arrow(D, G.mul(nd, -1), R ? 1 : 0); }
        else { if (!(+st.dimtix && +st.dimsoxd && !e.tp)) { put(meas + c, meas + 2 * asz); arrow(D, nd, R ? 1 : 0); } if (!(pos === 0 && open)) put(a, meas); }
        if (H > meas) put(meas, H);
      };
      const dl = (a, b, inner) => { // đoạn đường kích thước, chừa chỗ chữ khi chữ nằm trên đường; chữ che hết thì vẽ cả đoạn
        if (b - a < 1e-9) return; const w2 = (lvl ? fl.x : W) / 2, x0 = tc - w2, x1 = tc + w2; if (!brk || !inner || x1 <= a || x0 >= b || (x0 <= a && x1 >= b)) { g.lines.push([at(a), at(b)]); return; }
        if (x0 - a > 1e-9) g.lines.push([at(a), at(x0)]); if (b - x1 > 1e-9) g.lines.push([at(x1), at(b)]);
      };
      if (sd) { if (!(SD[0] && SD[1])) half1(); }
      else if (F.a) {
        dl(cut[0], meas - cut[1], true); if (hi > meas) dl(meas, hi); if (lo < 0) dl(lo, 0);
        if (tick && dle) g.lines.push([G.add(d1, G.mul(u1, dle)), d1], [d2, G.sub(d2, G.mul(u1, dle))]);
        arrow(d1, u1, 0); arrow(d2, G.mul(u1, -1), 1);
      } else {
        const bare0 = +st.dimtix && +st.dimsoxd && !e.tp; // DIMSOXD: bỏ mũi tên không đủ chỗ
        if (!bare0) { dl(Math.min(-2 * asz, lo), -cut[0]); dl(meas + cut[1], Math.max(meas + 2 * asz, hi)); arrow(d1, v, 0); arrow(d2, u1, 1); }
        if (+st.dimtofl || bare0) dl(0, meas, true); // DIMTOFL 0: giữa hai đường gióng để trống
      }
      if (tick && sep && F.t && !e.tp && !J3 && !sd && !+st.dimsoxd && meas < Wx + 2 * gap) { dl(-2 * asz, 0); dl(meas, meas + 2 * asz); }
      if (place) place();
      else if (J3) { const d = J === 3 ? d1 : d2, w = G.sub(d, J === 3 ? e.p1 : e.p2); sideText(d, G.len(w) > 1e-9 ? G.norm(w) : up, { x: Math.cos(rr.r), y: Math.sin(rr.r) }, W, exe * wk + W, exe * wk); }
      else if (!F.t && tm) { // DIMTMOVE 1: chữ có đường dẫn; 2: chữ nằm trên, không đường dẫn. Chữ ở phía con trỏ; phía dưới chữ thì lùi thêm một chiều cao chữ
        const H = +st.dimtoh || RT, side = G.dot(G.sub(e.p3, e.p1), up) < -1e-9 ? -1 : 1, D0 = (H ? exe + 0.5 * gap + 1.022 * th : exe + 1.5 * gap + 0.51 * th) + (side < 0 ? 1.022 * th : 0), D = Math.max(asz, D0);
        const N = G.mul(up, side), M = at(meas / 2), m = G.add(M, G.mul(N, D)), rd = H ? { x: sgn(N.x, 1), y: 0 } : { x: Math.cos(rr.r), y: Math.sin(rr.r) }, U = H ? { x: 0, y: 1 } : up, rot = H ? TA : rr.r;
        if (tm === 2) g.texts.push({ p: m, rot, s, h: th, ha: 1, va: 2 }); else {
          const k0 = H ? m : G.add(m, G.mul(rd, 0.3 * D)), hk = tad ? 0 : 2 * gap; if (RT) { g.lines.push([M, k0]); tilt(k0, rd, hk); } else if (toh || D0 >= asz + gap) { g.lines.push([M, k0]); land(k0, rd, U, rot, W, hk, W); }
          else { const t = G.add(k0, G.mul(rd, hk + gap)); g.texts.push(tad ? { p: G.add(t, G.mul(U, tad === 4 ? -gap - th : gap)), rot, s, h: th, ha: 1, va: 0 } : { p: t, rot, s, h: th, ha: 1, va: 2 }); } // mũi tên lớn: AutoCAD bỏ đường dẫn
        }
      } else if (!F.t && RT) { // chữ xoay ở ngoài: luôn nối theo phương ngang; DIMTOH: thêm đoạn ngang khi đường kích thước nghiêng trên 15°
        const h2 = +st.dimtoh && Math.abs(v.y) > Math.sin(Math.PI / 12), X = { x: back ? -sgn(v.x, v.y) : sgn(v.x, v.y), y: 0 }, k = at(back ? lo : hi), q = h2 ? G.add(k, G.mul(X, asz)) : k; if (h2) g.lines.push([k, q]);
        g.texts.push({ p: G.add(q, G.mul(X, (h2 ? flat(X, W).x : fl.x) / 2)), rot: TA, s, h: th, ha: 1, va: 2 });
      } else if (!F.t && toh) { const hook = Math.abs(v.y) > Math.sin(Math.PI / 12); land(at(back ? lo : hi), { x: back ? -sgn(v.x, v.y) : sgn(v.x, v.y), y: 0 }, { x: 0, y: 1 }, 0, W, tad || !hook ? 0 : asz, hook ? W - gap : 0); } // nghiêng dưới 15°: không có đoạn ngang
      else if (tad && !lvl) g.texts.push({ p: G.add(at(tc), G.mul(up, tad === 4 ? -gap - th : gap)), rot: rr.r, s, h: th, ha: 1, va: 0 });
      else g.texts.push({ p: at(tc), rot: lvl ? TA : rr.r, s, h: th, ha: 1, va: 2 });
      if (SD[0] && SD[1]) g.lines.length = xl.length; // ẩn cả hai nửa: chỉ còn chữ và đường gióng
      g.defPts = [d1, d2];
    } else if (e.dt === 'radius' || e.dt === 'diameter') radialGeom(e, st, s, { g, asz, gap, th, tick, full, cut, arrow });
    else if (e.dt === 'angular') {
      const r = e.r; const sw = G.sweep(e.a1, e.a2);
      [[e.a1, e.q1], [e.a2, e.q2]].forEach(([a, q], i) => {
        const dq = q ? G.dist(e.c, q) : 0;
        if (r > dq + 1e-9 && !hide[i]) ext(G.polar(e.c, a, dq + exo), G.polar(e.c, a, r + exe));
      });
      const hf = SH.map((q, i) => (cut[i] && asz < r ? Math.asin(asz / 2 / r) : 0)); // khối mũi tên: đuôi nằm trên cung, cung cắt ngắn đúng dây cung cỡ mũi tên
      const W = E.dimTextWidth(e, st, s, th) + 2 * gap, FU = full[0] && full[1], am = e.a1 + sw / 2, tih = RT || (+st.dimtih && Math.abs(Math.cos(am)) > 1e-6), sep = tih || !tad;
      const Wt = sep ? (tih ? flat({ x: -Math.sin(am), y: Math.cos(am) }, W).b : W) + 2 * gap : W, F = dimFit(st, r * sw, Wt, asz, 0, FU, true);
      const J3 = J === 3 || J === 4, SD = J3 ? [0, 0] : [+st.dimsd1 ? 1 : 0, +st.dimsd2 ? 1 : 0], sd2 = +st.dimsd1 && +st.dimsd2, both = r * sw >= Wt + (FU ? 0 : 2 * asz) - 1e-9 * (1 + r * sw), hw = [0, 0]; let at = am; // hw: góc bị chữ che ở hai bên; mũi tên phải ra ngoài thì cung không ngắt; at: góc của tâm chữ
      const box = (P, l, rot) => { // khoảng góc của cung (tính từ am) nằm trong ô chữ tâm P; chữ dọc theo cung: chỉ xét bề rộng
        const q = G.rot(G.sub(e.c, P), { x: 0, y: 0 }, -rot), hh = l ? HH / 2 : r * 0.9, out = [], add = (t) => { const x = q.x + r * Math.cos(t), y = q.y + r * Math.sin(t); if (Math.abs(x) <= W / 2 + 1e-6 && Math.abs(y) <= hh + 1e-6) { const d = t + rot - am; out.push(Math.atan2(Math.sin(d), Math.cos(d))); } };
        for (const k of [-1, 1]) { const a = Math.acos((k * W / 2 - q.x) / r), b = Math.asin((k * hh - q.y) / r); if (a === a) { add(a); add(-a); } if (b === b) { add(b); add(Math.PI - b); } } return out.length > 1 ? [Math.min(...out), Math.max(...out)] : null;
      };
      let place = null, away = 0, rt = r; const af = FU || r * sw >= 2 * asz + 2 * gap - 1e-9;
      const cover = (h, cutIt) => { const z = sw / 2, A0 = 2 * Math.asin(Math.min(1, asz / 2 / r)); if (!h || h[1] <= -z || h[0] >= z) return; if (!FU && (h[0] < A0 - z - 1e-9 || h[1] > z - A0 + 1e-9)) F.a = false; if (cutIt && F.a && h[0] >= -z && h[1] <= z) { hw[0] = -h[0]; hw[1] = h[1]; } }; // chữ đè lên mũi tên: mũi tên ra ngoài, cung không ngắt
      if (e.tp) { // chữ đặt tay. DIMTMOVE 0: cung đi qua chữ; 1: chữ nằm ngang, rời cung thì có đường dẫn; 2: chữ để tự do
        const tm = +st.dimtmove, a = G.ang(e.c, e.tp), phi = Math.atan2(Math.sin(a - am), Math.cos(a - am)), inn = Math.abs(phi) <= sw / 2, rho = G.dist(e.c, e.tp), rr = readable(a - Math.PI / 2); g.tm = e.tp; g.tu = true; F.t = true; F.a = af; at = am + phi; if (!inn) away = 1; if (tm) rt = rho;
        if (!tm) { const l = RT || (inn ? +st.dimtih : +st.dimtoh), P = G.polar(e.c, a, r); if (inn) cover(box(P, l, l ? TA : rr.r), l || !tad); place = () => g.texts.push(tad && !l ? { p: G.polar(e.c, a, r + (rr.flip ? -1 : 1) * (tad === 4 ? -gap - th : gap)), rot: rr.r, s, h: th, ha: 1, va: 0 } : { p: P, rot: l ? TA : rr.r, s, h: th, ha: 1, va: 2 }); }
        else if (tm === 2 || Math.abs(rho - r) <= asz + gap) { const l = RT || tm === 1; if (l || Math.abs(rho - r) < HH / 2) cover(box(e.tp, l, l ? TA : rr.r), true); place = () => g.texts.push({ p: e.tp, rot: l ? TA : rr.r, s, h: th, ha: 1, va: 2 }); }
        else { away = 2; place = () => { const M = G.polar(e.c, am, r), X = M.x >= e.tp.x ? 1 : -1, q = { x: e.tp.x + X * W / 2, y: e.tp.y }, k = { x: q.x + X * asz, y: q.y }; g.lines.push([M, k], [k, q]); g.texts.push({ p: e.tp, rot: TA, s, h: th, ha: 1, va: 2 }); }; }
      } else if (J3) { F.t = true; F.a = af; }
      else if (F.t && both && (J === 1 || J === 2)) { // DIMJUST 1, 2: cạnh đầu, cuối cung (AutoCAD tính từ đầu ngược chiều kim đồng hồ)
        const d = 2 * Math.asin(Math.min(1, (tick ? 0 : asz / 2) / r)) + (tih ? (Wt / 2 + gap) / r : 2 * Math.asin(Math.min(1, W / 4 / r)) + (sep ? 2 * gap / r : 0)), f = Math.max(0, sw / 2 - d) * (J === 1 ? 1 : -1); at = am + f;
        if (sep) { const h = box(G.polar(e.c, at, r), tih, tih ? TA : readable(at - Math.PI / 2).r); if (h) { hw[0] = -h[0]; hw[1] = h[1]; } }
      } else if (sep && F.t && both) {
        if (!tih) hw[0] = hw[1] = W / 2 / r; else { // cung cắt bốn cạnh ô chữ nằm ngang
          const A0 = am - TA, o = G.polar({ x: 0, y: 0 }, A0, r), hit = [Infinity, Infinity], add = (t) => { if (!(Math.abs(r * Math.cos(t) - o.x) <= W / 2 + 1e-6 && Math.abs(r * Math.sin(t) - o.y) <= HH / 2 + 1e-6)) return; const d = Math.atan2(Math.sin(t - A0), Math.cos(t - A0)), i = d < 0 ? 0 : 1; hit[i] = Math.min(hit[i], Math.abs(d)); };
          for (const k of [-1, 1]) { const a = Math.acos((o.x + k * W / 2) / r), b = Math.asin((o.y + k * HH / 2) / r); add(a); add(-a); add(b); add(Math.PI - b); }
          if (hit[0] < sw / 2 && hit[1] < sw / 2) { hw[0] = hit[0]; hw[1] = hit[1]; }
        }
      }
      if (sd2) F.t = true; const sd1 = (SD[0] || SD[1]) && F.t && F.a && away < 2; // DIMSD1, DIMSD2: AutoCAD chỉ ẩn một nửa cung khi chữ và mũi tên đều ở trong; ẩn cả hai thì chữ luôn ở trong
      const da = [2 * Math.asin(Math.min(1, asz / 2 / r)), 2 * Math.asin(Math.min(1, asz / r))]; // góc ứng với dây cung một, hai cỡ mũi tên
      const arc = (a, b) => { if (b - a > 1e-9) g.arcs.push({ c: e.c, r, a1: a, a2: b }); };
      const mid = (a, b) => { if (hw[0] || hw[1]) { arc(a, am - hw[0]); arc(am + hw[1], b); } else arc(a, b); }; // cung giữa hai đường gióng, chừa chỗ chữ
      const s1 = G.polar(e.c, e.a1, r), s2 = G.polar(e.c, e.a2, r), a2 = e.a1 + sw;
      if (sd2) { /* không còn cung, mũi tên */ }
      else if (sd1) {
        const c = hw[0] || hw[1], w = Math.atan2(Math.sin(at - am), Math.cos(at - am)), h = c ? [hw[1], -hw[0]] : [w - W / 2 / rt, w + W / 2 / rt]; // chữ trên cung: nửa cung còn lại dài hết chữ; chữ ở ngoài: chỉ còn một đoạn sau mũi tên
        if (SD[0]) { arc(away ? a2 - da[1] : Math.max(e.a1, am + h[0]), a2 - 2 * hf[1]); arrow(s2, { x: -Math.sin(e.a2 - hf[1]), y: Math.cos(e.a2 - hf[1]) }, 1); }
        else { arc(e.a1 + 2 * hf[0], away ? e.a1 + da[1] : Math.min(a2, am + h[1])); arrow(s1, { x: Math.sin(e.a1 + hf[0]), y: -Math.cos(e.a1 + hf[0]) }, 0); }
      } else if (F.a) {
        if (2 * (hf[0] + hf[1]) < sw) mid(e.a1 + 2 * hf[0], a2 - 2 * hf[1]); if (!F.t) { const z = da[tick ? 1 : 0]; if (J === 1) arc(a2, a2 + z); else arc(e.a1 - z, e.a1); }
        arrow(s1, { x: Math.sin(e.a1 + hf[0]), y: -Math.cos(e.a1 + hf[0]) }, 0);
        arrow(s2, { x: -Math.sin(e.a2 - hf[1]), y: Math.cos(e.a2 - hf[1]) }, 1);
      } else {
        const bare0 = +st.dimtix && +st.dimsoxd;
        if (!bare0) { arc(e.a1 - da[1], e.a1 - da[0]); arc(a2 + da[0], a2 + da[1]); arrow(s1, G.sub(s1, G.polar(e.c, e.a1 - da[0], r)), 0); arrow(s2, G.sub(s2, G.polar(e.c, a2 + da[0], r)), 1); }
        if (+st.dimtofl || bare0) mid(e.a1, a2);
      }
      if (place) { const n = g.lines.length; place(); if (sd2) g.lines.length = n; }
      else if (J3) { const a = J === 3 ? e.a1 : a2, q = readable(am - Math.PI / 2).r; sideText(G.polar(e.c, a, r), G.polar({ x: 0, y: 0 }, a, 1), { x: Math.cos(q), y: Math.sin(q) }, W, gap + W); }
      else if (F.t) {
        const { flip } = readable(am - Math.PI / 2), rr = { r: G.normAng(at - Math.PI / 2 + (flip ? Math.PI : 0)), flip }; // chiều đọc theo giữa cung, như AutoCAD
        g.texts.push(tad && !tih ? { p: G.polar(e.c, at, r + (rr.flip ? -gap : gap)), rot: rr.r, s, h: th, ha: 1, va: 0 } : { p: G.polar(e.c, at, r), rot: tih ? TA : rr.r, s, h: th, ha: 1, va: 2 });
      } else { // chữ ra ngoài: đường thẳng tiếp tuyến với cung, phía đường gióng thứ nhất
        const J1 = J === 1, a0 = J1 ? a2 + da[F.a && !tick ? 0 : 1] : e.a1 - da[F.a && !tick ? 0 : 1], P0 = G.polar(e.c, a0, r), t = J1 ? { x: -Math.sin(a0), y: Math.cos(a0) } : { x: Math.sin(a0), y: -Math.cos(a0) }, low = Math.sin(am) <= 1e-9;
        if (+st.dimtoh || RT) { land(P0, { x: low !== J1 ? -1 : 1, y: 0 }, { x: 0, y: 1 }, 0, W, tick ? 2 * asz : asz, W); return g; } // chữ nằm ngang sau đoạn ngang dài bằng mũi tên
        // chữ nằm phía ngoài cung; giữa cung ở nửa dưới thì AutoCAD quay chữ lại và đặt phía trong
        if (tad) g.lines.push([P0, G.add(P0, G.mul(t, W))]);
        g.texts.push({ p: G.add(G.add(P0, G.mul(t, W / 2)), G.polar({ x: 0, y: 0 }, a0, !tad ? 0 : low ? -gap : gap)), rot: G.normAng(Math.atan2(t.y, t.x) + (low !== J1 ? Math.PI : 0)), s, h: th, ha: 1, va: tad ? 0 : 2 });
      }
    }
    return g;
  };

  const fmtDev = (v, dec) => (Math.abs(v) < 0.5 * Math.pow(10, -dec) ? '0' : (v > 0 ? '+' : '-') + Math.abs(v).toFixed(dec));
  /** Sai lệch (mm) hiệu lực của một kích thước có dung sai, hoặc null */
  function dimDeviation(e) {
    const t = e.tol; if (!t) return null;
    if (t.mode === 'sym') return { up: +t.up || 0, lo: -(+t.up || 0) };
    if (t.mode === 'dev' || t.mode === 'limits') return { up: +t.up || 0, lo: +t.lo || 0 };
    if (t.mode === 'fit') { const code = String(t.fit || '').split('/')[0]; const d = CAD.ISO286.deviations(code, E.dimValue(e)); return d ? { up: d.up / 1000, lo: d.lo / 1000 } : null; }
    return null;
  }
  /** Các thành phần chữ: main, up, lo (xếp chồng), box */
  function tolParts(e, st) {
    const t = e.tol; const dec = st.dimtdec == null ? 3 : st.dimtdec;
    const main = E.dimText(e, st); const val = E.dimShown(e, st);
    const prefix = e.dt === 'radius' ? 'R' : e.dt === 'diameter' ? 'Ø' : '';
    switch (t.mode) {
      case 'sym': return { main: `${main} ±${(+t.up || 0).toFixed(dec)}` };
      case 'dev': return { main, up: fmtDev(+t.up || 0, dec), lo: fmtDev(+t.lo || 0, dec) };
      case 'limits': { const d2 = Math.max(st.dimdec, dec); return { main: prefix, up: (val + (+t.up || 0)).toFixed(d2), lo: (val + (+t.lo || 0)).toFixed(d2) }; }
      case 'fit': {
        const code = String(t.fit || '').trim(); const m = main + code;
        if (!t.showDev || code.includes('/')) return { main: m };
        const d = CAD.ISO286.deviations(code, val); if (!d) return { main: m };
        return { main: m, up: fmtDev(d.up / 1000, dec), lo: fmtDev(d.lo / 1000, dec), paren: true };
      }
      case 'basic': return { main, box: true };
    }
    return { main };
  }
  const tolGeom = (e, st0) => {
    const g = baseGeom(e, st0);
    const st = E.dimVars(e, st0);
    if (!e.tol || !e.tol.mode || e.tol.mode === 'none' || !g.texts.length || g === e.bg) return E.dimFill(g, st); // hình đọc từ khối *D của tệp đã có sẵn chữ dung sai
    const k = st.dimscale || 1, th = st.dimtxt * k, h2 = th * (st.dimtfac || 0.7), gap = st.dimgap * k;
    const t0 = g.texts[0]; const P = tolParts(e, st);
    const stack = P.up != null;
    const wMain = P.main ? mtw(P.main, th) : 0;
    const op = P.paren ? '(' : '', cp = P.paren ? ')' : '';
    const wOp = op ? mtw(op, th) : 0;
    const wS = stack ? Math.max(mtw(P.up, h2), mtw(P.lo, h2)) : 0;
    const total = wMain + (stack ? gap * 0.6 + wOp * 2 + wS : 0);
    const x0 = t0.ha === 1 ? -total / 2 : t0.ha === 2 ? -total : 0;
    let yb = t0.va === 2 ? -th / 2 : 0;
    if (stack && t0.va !== 2) yb += th * 0.32;
    const L = (x, y) => G.add(t0.p, G.rot({ x, y }, { x: 0, y: 0 }, t0.rot || 0));
    const out = [];
    if (P.main) out.push({ p: L(x0, yb), rot: t0.rot, s: P.main, h: th, ha: 0, va: 0 });
    if (stack) {
      let x = x0 + wMain + gap * 0.6;
      if (op) { out.push({ p: L(x, yb), rot: t0.rot, s: op, h: th, ha: 0, va: 0 }); x += wOp; }
      out.push({ p: L(x, yb + th * 0.58), rot: t0.rot, s: P.up, h: h2, ha: 0, va: 0 });
      out.push({ p: L(x, yb - th * 0.32), rot: t0.rot, s: P.lo, h: h2, ha: 0, va: 0 });
      if (cp) out.push({ p: L(x + wS, yb), rot: t0.rot, s: cp, h: th, ha: 0, va: 0 });
    }
    if (P.box) {
      const a = x0 - gap, b = x0 + wMain + gap, lo = yb - gap - th * 0.15, hi = yb + th + gap;
      const c = [L(a, lo), L(b, lo), L(b, hi), L(a, hi)];
      for (let q = 0; q < 4; q++) g.lines.push([c[q], c[(q + 1) % 4]]);
    }
    g.texts.splice(0, 1, ...out);
    return E.dimFill(g, st);
  };

  /** Vẽ ký hiệu trong ô (toạ độ cục bộ) */
  function glyph(g, sym, cx, cy, s) {
    const P = (x, y) => ({ x: cx + x * s, y: cy + y * s });
    const ln = (x1, y1, x2, y2) => g.lines.push([P(x1, y1), P(x2, y2)]);
    const circ = (r, x = 0, y = 0) => g.arcs.push({ c: P(x, y), r: r * s, a1: 0, a2: G.TAU });
    const arrow = (x1, y1, x2, y2) => {
      ln(x1, y1, x2, y2); const tip = P(x2, y2); const d = G.norm(G.sub(tip, P(x1, y1))); const b = G.sub(tip, G.mul(d, s * 0.28)); const n = G.mul(G.perp(d), s * 0.1);
      g.arrows.push({ pts: [tip, G.add(b, n), G.sub(b, n)] });
    };
    switch (sym) {
      case 'straightness': ln(-0.5, 0, 0.5, 0); break;
      case 'flatness': ln(-0.5, -0.25, 0.25, -0.25); ln(0.25, -0.25, 0.5, 0.25); ln(0.5, 0.25, -0.25, 0.25); ln(-0.25, 0.25, -0.5, -0.25); break;
      case 'circularity': circ(0.42); break;
      case 'cylindricity': circ(0.3); ln(-0.55, -0.5, -0.15, 0.5); ln(0.15, -0.5, 0.55, 0.5); break;
      case 'profileLine': g.arcs.push({ c: P(0, -0.2), r: 0.45 * s, a1: 0, a2: Math.PI }); break;
      case 'profileSurface': g.arcs.push({ c: P(0, -0.2), r: 0.45 * s, a1: 0, a2: Math.PI }); ln(-0.45, -0.2, 0.45, -0.2); break;
      case 'parallelism': ln(-0.45, -0.45, -0.05, 0.45); ln(0.05, -0.45, 0.45, 0.45); break;
      case 'perpendicularity': ln(-0.5, -0.45, 0.5, -0.45); ln(0, -0.45, 0, 0.45); break;
      case 'angularity': ln(-0.5, -0.45, 0.5, -0.45); ln(-0.5, -0.45, 0.45, 0.35); break;
      case 'position': circ(0.32); ln(-0.5, 0, 0.5, 0); ln(0, -0.5, 0, 0.5); break;
      case 'concentricity': circ(0.45); circ(0.22); break;
      case 'symmetry': ln(-0.3, 0.3, 0.3, 0.3); ln(-0.5, 0, 0.5, 0); ln(-0.3, -0.3, 0.3, -0.3); break;
      case 'circularRunout': arrow(-0.35, -0.45, 0.35, 0.45); break;
      case 'totalRunout': arrow(-0.5, -0.4, 0.05, 0.45); arrow(-0.05, -0.4, 0.5, 0.45); ln(-0.5, -0.4, -0.05, -0.4); break;
    }
  }
  /** Hình học khung dung sai: e = {p (giữa cạnh trái hàng 1), rot, h, rows:[{sym, dia, tol, mod, datums:[]}]} */
  function fcfGeom(e) {
    const g = { lines: [], arcs: [], arrows: [], texts: [] };
    const h = e.h || 2.5, H = h * 2, pad = h * 0.5;
    (e.rows || []).forEach((r, i) => {
      const yc = -i * H, top = yc + H / 2, bot = yc - H / 2;
      const xs = [0]; let x = 0;
      // Ô ký hiệu
      glyph(g, r.sym, H / 2, yc, h * 1.05); x += H; xs.push(x);
      // Ô dung sai
      const s = (r.dia ? 'Ø' : '') + (r.tol || '');
      const w = mtw(s || ' ', h) + 2 * pad + (r.mod ? h * 1.4 : 0);
      g.texts.push({ p: { x: x + pad, y: yc }, rot: 0, s, h, ha: 0, va: 2 });
      if (r.mod) {
        const mc = { x: x + w - pad - h * 0.6, y: yc }; g.arcs.push({ c: mc, r: h * 0.62, a1: 0, a2: G.TAU });
        g.texts.push({ p: mc, rot: 0, s: r.mod, h: h * 0.78, ha: 1, va: 2 });
      }
      x += w; xs.push(x);
      // Ô chuẩn
      for (const dt of (r.datums || []).filter(Boolean)) { const wd = Math.max(H, mtw(dt, h) + 2 * pad); g.texts.push({ p: { x: x + wd / 2, y: yc }, rot: 0, s: dt, h, ha: 1, va: 2 }); x += wd; xs.push(x); }
      g.lines.push([{ x: 0, y: top }, { x, y: top }], [{ x: 0, y: bot }, { x, y: bot }]);
      for (const xx of xs) g.lines.push([{ x: xx, y: top }, { x: xx, y: bot }]);
    });
    // Sang toạ độ thế giới
    const rot = e.rot || 0; const T = (q) => G.add(e.p, G.rot(q, { x: 0, y: 0 }, rot));
    g.lines = g.lines.map(([a, b]) => [T(a), T(b)]);
    g.arcs = g.arcs.map((a) => ({ c: T(a.c), r: a.r, a1: a.a2 - a.a1 >= G.TAU - 1e-9 ? 0 : a.a1 + rot, a2: a.a2 - a.a1 >= G.TAU - 1e-9 ? G.TAU : a.a2 + rot }));
    g.arrows = g.arrows.map((a) => ({ pts: a.pts.map(T) }));
    g.texts = g.texts.map((t) => Object.assign(t, { p: T(t.p), rot }));
    return g;
  }
  const turn = (a) => { const x = G.normAng(a); return x > 2 * Math.PI - 1e-9 ? 0 : x; };

  /** Khe b nằm trên đoạn a–c → [từ, tới] theo chiều dài; null: không nằm trên đường này */
  function onLine(a, c, b) {
    const n = G.dist(a, c); if (n < 1e-9) return null; const u = G.mul(G.sub(c, a), 1 / n), w = Math.max(n, Math.abs(a.x), Math.abs(a.y)), t = [b.p, b.q].map((p) => { const d = G.sub(p, a); return Math.abs(u.x * d.y - u.y * d.x) > tolOf(w) * 10 ? NaN : G.dot(d, u); }); if (t[0] !== t[0] || t[1] !== t[1]) return null;
    const s = [Math.max(0, Math.min(t[0], t[1])), Math.min(n, Math.max(t[0], t[1]))]; return s[1] - s[0] > tolOf(n) ? s : null;
  }
  /** Khe b nằm trên cung A → [từ, tới] theo góc tính từ đầu cung */
  function onArc(A, b) {
    const w = tolOf(Math.max(A.r, Math.abs(A.c.x), Math.abs(A.c.y))) * 10; if (Math.abs(G.dist(A.c, b.p) - A.r) > w || Math.abs(G.dist(A.c, b.q) - A.r) > w) return null;
    const sw = G.sweep(A.a1, A.a2), L = turn(G.ang(A.c, b.q) - G.ang(A.c, b.p)); let s = turn(G.ang(A.c, b.p) - A.a1); if (s + L > 2 * Math.PI + 1e-9 || s > sw) s -= 2 * Math.PI; const q = [Math.max(0, s), Math.min(sw, s + L)]; return q[1] - q[0] > 1e-9 ? q : null;
  }
  /** Phần còn lại của 0…n sau khi bỏ các khoảng R */
  const rest = (n, R) => { const o = []; let t = 0; for (const [a, b] of R.sort((x, y) => x[0] - y[0])) { if (a - t > tolOf(n)) o.push([t, a]); t = Math.max(t, b); } if (n - t > tolOf(n)) o.push([t, n]); return o; };
  function cut(g, B) {
    const o = Object.assign({}, g, { lines: [], arcs: [] }), X = g.cl && new Set(g.cl.xl), xl = [], lc = g.lc && [];
    g.lines.forEach((l, i) => {
      const R = B.map((b) => onLine(l[0], l[1], b)).filter(Boolean), n = G.dist(l[0], l[1]), u = G.norm(G.sub(l[1], l[0])), at = (t) => G.add(l[0], G.mul(u, t));
      for (const q of R.length ? rest(n, R).map(([a, b]) => [a ? at(a) : l[0], b === n ? l[1] : at(b)]) : [l]) { if (X && X.has(i)) xl.push(o.lines.length); if (lc) lc.push(g.lc[i]); o.lines.push(q); }
    });
    for (const A of g.arcs) { const R = B.map((b) => onArc(A, b)).filter(Boolean); if (!R.length) o.arcs.push(A); else for (const [a, b] of rest(G.sweep(A.a1, A.a2), R)) o.arcs.push(Object.assign({}, A, { a1: G.normAng(A.a1 + a), a2: G.normAng(A.a1 + b) })); }
    if (g.cl) o.cl = Object.assign({}, g.cl, { xl }); if (lc) o.lc = lc; return o;
  }
  const has = (e) => !!e.brk && e.brk.length > 0, dimGeom = (e, st) => { const g = tolGeom(e, st); return has(e) ? cut(g, e.brk) : g; };
  function tracks(e, doc) {
    const st = E.dimSt(doc, e), g = tolGeom(e, st), R = [], rad = e.dt === 'radius' || e.dt === 'diameter', add = (k, P) => R.push({ k, P, a: 0, l: R.length, n: 0 });
    const on = (p, o, u) => { const d = G.sub(p, o); return Math.abs(u.x * d.y - u.y * d.x) <= 1e-6 * Math.max(1, Math.abs(d.x) + Math.abs(d.y), Math.abs(o.x), Math.abs(o.y)); };
    let L; if (rad) L = [[3, e.c, G.norm(G.sub(e.tp, e.c))]]; else if (e.dt === 'angular') L = [[0, e.c, G.polar(G.P0 || { x: 0, y: 0 }, e.a1, 1)], [1, e.c, G.polar({ x: 0, y: 0 }, e.a2, 1)]]; else if (e.dt === 'linear' || e.dt === 'aligned') { const u = E.dimDir(e), n = G.norm(E.dimObl(e, u)); L = [[3, e.p3, u], [0, e.p1, n], [1, e.p2, n]]; } else return R;
    const heads = g.arrows.map((a) => (a.pts ? { v: a.pts } : { c: a.c, r: a.r }));
    for (const l of g.lines) {
      const c = L.find(([, o, u]) => on(l[0], o, u) && on(l[1], o, u)); if (!c) continue; const n = G.dist(l[0], l[1]); if (n < 1e-9) continue; if (c[0] !== 3) { add(c[0], [l[0], l[1]]); continue; }
      const u = G.mul(G.sub(l[1], l[0]), 1 / n), H = []; for (const h of heads) { const q = h.v ? h.v.map((p) => G.dot(G.sub(p, l[0]), u)) : [G.dot(G.sub(h.c, l[0]), u) - h.r, G.dot(G.sub(h.c, l[0]), u) + h.r], w = h.v || [h.c]; if (!w.some((p) => on(p, l[0], u))) continue; const a = Math.max(0, Math.min(...q)), b = Math.min(n, Math.max(...q)); if (b > a) H.push([a, b]); }
      for (const [a, b] of rest(n, H)) add(3, [G.add(l[0], G.mul(u, a)), G.add(l[0], G.mul(u, b))]);
    }
    for (const A of g.arcs) if (Math.abs(A.r - e.r) < 1e-6 * e.r && G.dist(A.c, e.c) < 1e-6 * Math.max(1, e.r) && e.dt === 'angular') {
      const sw = G.sweep(A.a1, A.a2), H = []; for (const h of heads) { const q = (h.v || [G.polar(h.c, A.a1, h.r), G.polar(h.c, A.a1 + Math.PI / 2, h.r)]).map((p) => { const t = turn(G.ang(A.c, p) - A.a1); return t > sw / 2 + Math.PI ? t - 2 * Math.PI : t; }), a = Math.max(0, Math.min(...q)), b = Math.min(sw, Math.max(...q)); if (b > a) H.push([a, b]); }
      for (const [a, b] of rest(sw, H)) R.push({ k: 3, A: { c: A.c, r: A.r, a1: G.normAng(A.a1 + a), a2: G.normAng(A.a1 + b) }, n: b - a });
    }
    return R;
  }
  /** Khoảng của cung nằm trong khung chữ q */
  function arcBox(A, q) {
    const c = G.rot(A.c, q.o, -q.r), a0 = A.a1 - q.r, sw = G.sweep(A.a1, A.a2), T = [0, sw], add = (t) => { const x = turn(t - a0); if (x < sw) T.push(x); }, { minx, maxx, miny, maxy } = q.b;
    for (const x of [minx, maxx]) { const a = Math.acos((x - c.x) / A.r); if (a === a) { add(a); add(-a); } } for (const y of [miny, maxy]) { const a = Math.asin((y - c.y) / A.r); if (a === a) { add(a); add(Math.PI - a); } }
    T.sort((x, y) => x - y); const R = []; for (let i = 1; i < T.length; i++) { const m = a0 + (T[i - 1] + T[i]) / 2, x = c.x + A.r * Math.cos(m), y = c.y + A.r * Math.sin(m); if (T[i] - T[i - 1] > 1e-12 && x >= minx && x <= maxx && y >= miny && y <= maxy) { const z = R[R.length - 1]; if (z && z[1] === T[i - 1]) z[1] = T[i]; else R.push([T[i - 1], T[i]]); } } return R;
  }
  const back = (T, B) => { const R = []; for (const b of B) T.forEach((t, i) => { if (t.k !== b.k) return; const s = t.A ? onArc(t.A, b) : onLine(t.P[0], t.P[1], b); if (s) R.push([i, 0, ...(t.A ? s.map((x) => x * t.A.r) : s)]); }); return CAD.MLeader.mergeGaps(R); };
  CAD.DimJS = { dimGeom, cut, tracks, fcfGeom, arcBox, back, putArrow };
})(globalThis.CAD);
