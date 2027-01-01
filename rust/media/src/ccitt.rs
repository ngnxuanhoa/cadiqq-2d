//! Giải nén CCITT (fax): nhóm 3 một chiều, hai chiều và nhóm 4. Kết quả: 1 bit/điểm, hàng tròn byte, bit 1 = đen.

const TW: [&str; 64] = [
    "00110101", "000111", "0111", "1000", "1011", "1100", "1110", "1111", "10011", "10100", "00111", "01000", "001000", "000011", "110100", "110101",
    "101010", "101011", "0100111", "0001100", "0001000", "0010111", "0000011", "0000100", "0101000", "0101011", "0010011", "0100100", "0011000", "00000010", "00000011", "00011010",
    "00011011", "00010010", "00010011", "00010100", "00010101", "00010110", "00010111", "00101000", "00101001", "00101010", "00101011", "00101100", "00101101", "00000100", "00000101", "00001010",
    "00001011", "01010010", "01010011", "01010100", "01010101", "00100100", "00100101", "01011000", "01011001", "01011010", "01011011", "01001010", "01001011", "00110010", "00110011", "00110100",
];
const MW: [&str; 27] = [
    "11011", "10010", "010111", "0110111", "00110110", "00110111", "01100100", "01100101", "01101000", "01100111", "011001100", "011001101", "011010010", "011010011", "011010100", "011010101",
    "011010110", "011010111", "011011000", "011011001", "011011010", "011011011", "010011000", "010011001", "010011010", "011000", "010011011",
];
const TB: [&str; 64] = [
    "0000110111", "010", "11", "10", "011", "0011", "0010", "00011", "000101", "000100", "0000100", "0000101", "0000111", "00000100", "00000111", "000011000",
    "0000010111", "0000011000", "0000001000", "00001100111", "00001101000", "00001101100", "00000110111", "00000101000", "00000010111", "00000011000", "000011001010", "000011001011", "000011001100", "000011001101", "000001101000", "000001101001",
    "000001101010", "000001101011", "000011010010", "000011010011", "000011010100", "000011010101", "000011010110", "000011010111", "000001101100", "000001101101", "000011011010", "000011011011", "000001010100", "000001010101", "000001010110", "000001010111",
    "000001100100", "000001100101", "000001010010", "000001010011", "000000100100", "000000110111", "000000111000", "000000100111", "000000101000", "000001011000", "000001011001", "000000101011", "000000101100", "000001011010", "000001100110", "000001100111",
];
const MB: [&str; 27] = [
    "0000001111", "000011001000", "000011001001", "000001011011", "000000110011", "000000110100", "000000110101", "0000001101100", "0000001101101", "0000001001010", "0000001001011", "0000001001100", "0000001001101", "0000001110010", "0000001110011", "0000001110100",
    "0000001110101", "0000001110110", "0000001110111", "0000001010010", "0000001010011", "0000001010100", "0000001010101", "0000001011010", "0000001011011", "0000001100100", "0000001100101",
];
const MX: [&str; 13] = [
    "00000001000", "00000001100", "00000001101", "000000010010", "000000010011", "000000010100", "000000010101", "000000010110", "000000010111", "000000011100", "000000011101", "000000011110", "000000011111",
];

/// Bảng tra 13 bit: độ dài chạy và số bit của mã (0 = mã sai)
struct Tab(Vec<(i16, u8)>);
impl Tab {
    fn new(t: &[&str; 64], m: &[&str; 27]) -> Tab {
        let mut a = vec![(0i16, 0u8); 8192];
        let mut put = |s: &str, run: usize| {
            let n = s.len();
            let c = s.bytes().fold(0usize, |v, b| v * 2 + (b == b'1') as usize);
            for q in &mut a[c << (13 - n)..(c + 1) << (13 - n)] { *q = (run as i16, n as u8); }
        };
        for (i, s) in t.iter().enumerate() { put(s, i); }
        for (i, s) in m.iter().enumerate() { put(s, 64 * (i + 1)); }
        for (i, s) in MX.iter().enumerate() { put(s, 1792 + 64 * i); }
        Tab(a)
    }
}

struct Bits<'a> { d: &'a [u8], p: usize }
impl Bits<'_> {
    /// n (≤ 24) bit kế tiếp, quá cuối dữ liệu thì là 0
    fn peek(&self, n: u32) -> u32 {
        let i = self.p >> 3;
        let g = |k: usize| self.d.get(i + k).copied().unwrap_or(0) as u32;
        let v = g(0) << 24 | g(1) << 16 | g(2) << 8 | g(3);
        (v << (self.p & 7)) >> (32 - n)
    }
    fn end(&self) -> bool { self.p >= self.d.len() * 8 }
}

/// Cách nén: k < 0 nhóm 4; 0 một chiều; > 0 trộn một chiều và hai chiều (bit sau EOL cho biết loại hàng)
pub struct Opt { pub k: i32, pub w: usize, pub h: usize, pub align: bool }

/// Trả về (dữ liệu, số hàng đọc được). h = 0: đọc tới hết
pub fn decode(d: &[u8], o: &Opt) -> (Vec<u8>, usize) { let r = decode_at(d, o); (r.0, r.1) }
/// Như decode, kèm số byte đã đọc (tính cả EOFB của nhóm 4)
pub fn decode_at(d: &[u8], o: &Opt) -> (Vec<u8>, usize, usize) {
    let (tw, tb) = (Tab::new(&TW, &MW), Tab::new(&TB, &MB));
    let row = (o.w + 7) / 8;
    let mut out: Vec<u8> = Vec::with_capacity(row * o.h.min(1 << 16));
    let mut b = Bits { d, p: 0 };
    let w = o.w as i32;
    let (mut refl, mut cur): (Vec<i32>, Vec<i32>) = (vec![w, w, w], Vec::new());
    let mut rows = 0;
    // một chặng chạy của màu đang xét (mã bù cộng dồn tới mã kết thúc); None: mã sai
    let run = |b: &mut Bits, black: bool| -> Option<i32> {
        let mut n = 0i32;
        loop {
            let (r, l) = if black { &tb } else { &tw }.0[b.peek(13) as usize];
            if l == 0 { return None; }
            b.p += l as usize; n += r as i32;
            if n > w + 2560 { return None; }
            if r < 64 { return Some(n); }
        }
    };
    let limit = if o.h > 0 { o.h } else { 1 << 17 };
    while rows < limit && !b.end() {
        let mut two = o.k < 0;
        if o.align { b.p = (b.p + 7) & !7; }
        if o.k >= 0 {
            // bỏ qua EOL (≥ 11 bit 0 rồi bit 1), kể cả bit 0 đệm
            let mut eols = 0;
            loop {
                if b.end() || b.peek(11) != 0 { break; }
                let mut q = Bits { d, p: b.p + 11 };
                while !q.end() && q.peek(1) == 0 { q.p += 1; }
                if q.end() { b.p = q.p; break; }
                b.p = q.p + 1; eols += 1;
                if o.k > 0 { two = b.peek(1) == 0; b.p += 1; }
            }
            if eols >= 2 && rows > 0 || b.end() { break; } // RTC: hết trang
        } else {
            if b.peek(24) == 0x001001 { break; } // EOFB
        }
        cur.clear();
        let (mut a0, mut black, mut good) = (0i32, false, true);
        if two {
            let mut bi = 0usize; let mut first = true;
            while a0 < w {
                // b1: điểm đổi màu trên hàng trước, bên phải a0, ngược màu đang xét
                while bi > 0 && refl[bi - 1] > a0 { bi -= 1; }
                while bi < refl.len() - 1 && (refl[bi] < a0 || (refl[bi] == a0 && !first) || (bi & 1 == 1) != black) && refl[bi] < w { bi += 1; }
                let b1 = refl[bi]; let b2 = refl.get(bi + 1).copied().unwrap_or(w);
                let v = b.peek(7);
                let (n, dv) = if v >= 64 { (1, 0) } else if v >= 48 { (3, 1) } else if v >= 32 { (3, -1) } else if v >= 16 { (3, 100) } else if v >= 8 { (4, 101) }
                    else if v >= 6 { (6, 2) } else if v >= 4 { (6, -2) } else if v == 3 { (7, 3) } else if v == 2 { (7, -3) } else { good = false; break; };
                b.p += n;
                match dv {
                    100 => {
                        let (Some(r1), Some(r2)) = (run(&mut b, black), run(&mut b, !black)) else { good = false; break; };
                        cur.push((a0 + r1).min(w)); a0 = (a0 + r1 + r2).min(w); cur.push(a0);
                    }
                    101 => a0 = b2,
                    _ => { a0 = (b1 + dv).clamp(a0, w); cur.push(a0); black = !black; }
                }
                first = false;
            }
        } else {
            while a0 < w {
                match run(&mut b, black) { Some(r) => { a0 = (a0 + r).min(w); cur.push(a0); black = !black; } None => { good = false; break; } }
            }
        }
        if !good && b.end() && cur.is_empty() { break; }
        // vẽ hàng: cur gồm các điểm đổi màu trắng → đen → trắng…
        let base = out.len(); out.resize(base + row, 0);
        for c in cur.chunks(2) {
            let (x0, x1) = (c[0], c.get(1).copied().unwrap_or(if good { w } else { c[0] }));
            fill(&mut out[base..], x0 as usize, x1 as usize);
        }
        rows += 1;
        while cur.last().map_or(false, |&x| x >= w) { cur.pop(); }
        cur.extend_from_slice(&[w, w, w]);
        std::mem::swap(&mut refl, &mut cur);
        if !good {
            if o.k < 0 { break; } // nhóm 4: hỏng là mất phần còn lại
            while !b.end() && b.peek(12) != 1 { b.p += 1; } // nhóm 3: tìm EOL kế tiếp
        }
    }
    if o.k < 0 && b.peek(24) == 0x001001 { b.p += 24; }
    (out, rows, ((b.p + 7) / 8).min(d.len()))
}

fn fill(r: &mut [u8], a: usize, b: usize) {
    if b <= a { return; }
    let (i, j) = (a >> 3, (b - 1) >> 3);
    let (l, h) = (0xffu8 >> (a & 7), 0xffu8 << (7 - ((b - 1) & 7)));
    if i == j { r[i] |= l & h; return; }
    r[i] |= l; for q in &mut r[i + 1..j] { *q = 0xff; } r[j] |= h;
}
