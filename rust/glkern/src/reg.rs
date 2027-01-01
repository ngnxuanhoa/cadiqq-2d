//! REGION: ghép các đường hở chạm đầu nhau (đoạn, cung, đa tuyến, cung elip, spline đã chia điểm) thành vòng kín, như AutoCAD.
//! Nhập: [dung sai, số đường, rồi từng đường: n, n × (x y b)]. Đường tự khép kín có điểm cuối trùng điểm đầu.
//! Xuất: [số vòng, rồi từng vòng: số đường, các đường, n, n × (x y b)]; n = 0: vòng tự cắt, không dùng được.
//! Các đường tạo thành đồ thị phẳng, mỗi mặt kín nhỏ nhất là một vòng, thêm đường bao ngoài của cụm nếu cụm có nhiều mặt (đối chiếu AutoCAD 2026). Nét trùng nhau chỉ dùng một. Đường cụt và đường nối hai cụm bị bỏ qua. Nét cắt nhau ở giữa không được tách.
use crate::geo::*;

pub type V = (P, f64);
/// Diện tích có dấu, chu vi
pub fn area(l: &[V]) -> (f64, f64) {
    let (o, n) = (l[0].0, l.len()); let (mut a, mut s) = (0.0, 0.0);
    for i in 0..n {
        let ((p, b), q) = (l[i], l[(i + 1) % n].0); a += cross(sub(p, o), sub(q, o)) / 2.0; let c = dist(p, q);
        if b.abs() > 1e-12 && c > 0.0 { let th = 4.0 * atan(b.abs()); let r = c / (2.0 * sin(th / 2.0)); a += sign(b) * r * r * (th - sin(th)) / 2.0; s += r * th; } else { s += c; }
    }
    (a, s)
}
/// Hướng rời điểm đầu của một cạnh và độ cong (dương: rẽ trái)
pub fn leave(a: V, q: P) -> (f64, f64) {
    let d = sub(q, a.0); let t = norm_ang(atan2(d.y, d.x) - 2.0 * atan(a.1));
    (if t > TAU - 1e-6 { t - TAU } else { t }, if a.1.abs() > 1e-12 { sign(a.1) / bulge_arc(a.0, q, a.1).1 } else { 0.0 })
}
fn rev(l: &[V]) -> Vec<V> { let n = l.len(); (0..n).map(|k| (l[n - 1 - k].0, if k + 1 < n { -l[n - 2 - k].1 } else { 0.0 })).collect() }

/// Các giao điểm có thể có của hai cạnh (chưa xét có nằm trên cạnh không). Tiếp xúc không tính.
fn meets(a: &[V; 2], b: &[V; 2], tol: f64) -> Vec<P> {
    let arc = |s: &[V; 2]| if s[0].1.abs() > 1e-12 { Some(bulge_arc(s[0].0, s[1].0, s[0].1)) } else { None };
    let lc = |s: &[V; 2], (c, r): (P, f64)| { let d = sub(s[1].0, s[0].0); let l = hypot(d.x, d.y); let u = p(d.x / l, d.y / l); let w = sub(c, s[0].0); let h = cross(u, w).abs(); if h > r - tol { return vec![]; } let (m, k) = (dot(u, w), (r * r - h * h).sqrt()); [m - k, m + k].iter().map(|t| p(s[0].0.x + u.x * t, s[0].0.y + u.y * t)).collect() };
    match (arc(a), arc(b)) {
        (None, None) => line_line(a[0].0, a[1].0, b[0].0, b[1].0).map(|(t, _)| lerp(a[0].0, a[1].0, t)).into_iter().collect(),
        (None, Some(c)) => lc(a, c), (Some(c), None) => lc(b, c),
        (Some((c, r)), Some((d, s))) => { let l = dist(c, d); if l < tol || l > r + s - tol || l < (r - s).abs() + tol { return vec![]; } let x = (l * l + r * r - s * s) / (2.0 * l); let h = (r * r - x * x).max(0.0).sqrt(); let u = p((d.x - c.x) / l, (d.y - c.y) / l); let m = p(c.x + u.x * x, c.y + u.y * x); vec![p(m.x - u.y * h, m.y + u.x * h), p(m.x + u.y * h, m.y - u.x * h)] }
    }
}
/// Điểm q (đã nằm trên đường thẳng / đường tròn của cạnh) có ở phía trong cạnh, không tính hai đầu
fn within(s: &[V; 2], q: P, tol: f64) -> bool {
    let (a, b) = (s[0].0, s[1].0); if dist(a, q) < tol || dist(b, q) < tol { return false; }
    if s[0].1.abs() <= 1e-12 { return dot(sub(q, a), sub(b, a)) > 0.0 && dot(sub(q, b), sub(a, b)) > 0.0; }
    let (c, _) = bulge_arc(a, b, s[0].1); let (a, b) = if s[0].1 > 0.0 { (a, b) } else { (b, a) }; let g = |x: P| atan2(x.y - c.y, x.x - c.x); norm_ang(g(q) - g(a)) < norm_ang(g(b) - g(a))
}
fn crosses(l: &[V], tol: f64) -> bool {
    let n = l.len(); let mut s: Vec<([V; 2], [f64; 4])> = (0..n).map(|i| { let e = [l[i], l[(i + 1) % n]]; let (a, b) = (e[0].0, e[1].0);
        let mut x = [a.x.min(b.x), a.y.min(b.y), a.x.max(b.x), a.y.max(b.y)]; if e[0].1.abs() > 1e-12 { let g = dist(a, b) * (1.0 + e[0].1.abs()); x = [x[0] - g, x[1] - g, x[2] + g, x[3] + g]; } (e, x) }).collect();
    s.sort_by(|a, b| cmp(a.1[0], b.1[0]));
    for i in 0..n { for j in i + 1..n { let (a, b) = (&s[i], &s[j]); if b.1[0] > a.1[2] { break; } if b.1[1] > a.1[3] || a.1[1] > b.1[3] { continue; } if meets(&a.0, &b.0, tol).iter().any(|&q| within(&a.0, q, tol * 2.0) && within(&b.0, q, tol * 2.0)) { return true; } } }
    false
}

pub fn run(inp: &[f64], out: &mut Vec<f64>) {
    out.clear(); out.push(0.0); if inp.len() < 2 { return; }
    let (tol, m) = (inp[0], inp[1] as usize); let mut i = 2; let mut e: Vec<Vec<V>> = Vec::with_capacity(m);
    for _ in 0..m {
        let n = inp[i] as usize; i += 1; let mut l: Vec<V> = vec![];
        for k in 0..n { let q = &inp[i + 3 * k..]; let v = (p(q[0], q[1]), q[2]); match l.last_mut() { Some(t) if dist(t.0, v.0) < 1e-12 => *t = v, _ => l.push(v) } }
        i += 3 * n; if l.iter().any(|v| !(v.0.x.is_finite() && v.0.y.is_finite() && v.1.is_finite())) { l.clear(); } e.push(l);
    }
    // gom các đầu mút trùng nhau: nút của nửa cạnh 2k (đầu), 2k + 1 (cuối)
    let end = |h: usize| { let l = &e[h / 2]; if h % 2 == 0 { l[0].0 } else { l[l.len() - 1].0 } };
    let mut live: Vec<bool> = e.iter().map(|l| l.len() > 1).collect(); let mut o: Vec<usize> = (0..2 * m).filter(|h| live[h / 2]).collect(); o.sort_by(|&a, &b| cmp(end(a).x, end(b).x));
    let mut up: Vec<usize> = (0..2 * m).collect(); fn root(u: &mut [usize], mut a: usize) -> usize { while u[a] != a { u[a] = u[u[a]]; a = u[a]; } a }
    for a in 0..o.len() { for b in a + 1..o.len() { let (s, t) = (end(o[a]), end(o[b])); if t.x - s.x > tol { break; } if (t.y - s.y).abs() <= tol { let (x, y) = (root(&mut up, o[a]), root(&mut up, o[b])); up[x] = y; } } }
    // nửa cạnh h rời nút của nó; h ^ 1 là chiều ngược lại
    let half: Vec<Vec<V>> = (0..2 * m).map(|h| if h % 2 == 0 { e[h / 2].clone() } else { rev(&e[h / 2]) }).collect();
    let dir: Vec<(f64, f64)> = half.iter().map(|l| if l.len() > 1 { leave(l[0], l[1].0) } else { (0.0, 0.0) }).collect();
    let node: Vec<usize> = (0..2 * m).map(|h| root(&mut up, h)).collect(); let mut at: Vec<Vec<usize>> = vec![vec![]; 2 * m];
    for k in 0..m { // nét trùng hẳn một nét trước nó: bỏ
        if !live[k] { continue; } let (a, b) = (node[2 * k], node[2 * k + 1]); let same = |h: usize| { let (x, y) = (&half[h], &half[2 * k]); node[h ^ 1] == b && x.len() == y.len() && (0..x.len()).all(|i| dist(x[i].0, y[i].0) <= 2.0 * tol && (i + 1 == x.len() || (x[i].1 - y[i].1).abs() * dist(y[i].0, y[i + 1].0) <= 4.0 * tol)) };
        if at[a].iter().any(|&h| same(h)) { live[k] = false; } else { at[a].push(2 * k); at[b].push(2 * k + 1); }
    }
    for l in at.iter_mut() { // ngược chiều kim đồng hồ; cùng hướng (tiếp tuyến nhau) thì theo độ cong
        l.sort_by(|&a, &b| cmp(dir[a].0, dir[b].0)); let mut s = 0; for k in 1..=l.len() { if k == l.len() || dir[l[k]].0 - dir[l[k - 1]].0 > 1e-6 { l[s..k].sort_by(|&a, &b| cmp(dir[a].1, dir[b].1)); s = k; } }
    }
    let faces = loop {
        let mut next = vec![usize::MAX; 2 * m]; for l in &at { let l: Vec<usize> = l.iter().copied().filter(|h| live[h / 2]).collect(); for k in 0..l.len() { next[l[k] ^ 1] = l[(k + l.len() - 1) % l.len()]; } }
        let mut of = vec![usize::MAX; 2 * m]; let mut f: Vec<Vec<usize>> = vec![];
        for h in 0..2 * m { if !live[h / 2] || of[h] != usize::MAX { continue; } let mut c = vec![]; let mut g = h; while of[g] == usize::MAX { of[g] = f.len(); c.push(g); g = next[g]; } f.push(c); }
        let mut cut = false; for k in 0..m { if live[k] && of[2 * k] == of[2 * k + 1] { live[k] = false; cut = true; } } // hai bên cùng một mặt: đường cụt hoặc cầu nối
        if !cut { break f; }
    };
    // mỗi mặt, kể cả mặt ngoài của cụm, tách thành vòng đơn tại nút đi qua hai lần; vòng trùng nhau chỉ lấy một
    let mut seen = std::collections::HashSet::new(); let mut pos = vec![usize::MAX; 2 * m]; let mut loops: Vec<Vec<usize>> = vec![];
    for f in faces {
        let mut path: Vec<usize> = vec![];
        for h in f { pos[node[h]] = path.len(); path.push(h); let v = node[h ^ 1]; if pos[v] != usize::MAX { let c = path.split_off(pos[v]); for &k in &c { pos[node[k]] = usize::MAX; } loops.push(c); } }
    }
    for f in loops {
        let mut id: Vec<usize> = f.iter().map(|h| h / 2).collect(); id.sort(); if !seen.insert(id.clone()) { continue; }
        let l: Vec<V> = f.iter().flat_map(|&h| half[h][..half[h].len() - 1].iter().copied()).collect(); if l.len() < 2 { continue; }
        let bad = crosses(&l, tol); let (a, s) = area(&l); if a.abs() <= tol * s && !bad { continue; } let l = if a < 0.0 { let n = l.len(); let mut c = l.clone(); c.push((l[0].0, 0.0)); let mut r = rev(&c); r.truncate(n); r } else { l };
        out[0] += 1.0; out.push(id.len() as f64); out.extend(id.iter().map(|&k| k as f64));
        if bad { out.push(0.0); } else { out.push(l.len() as f64); for v in l { out.extend([v.0.x, v.0.y, v.1]); } }
    }
}
