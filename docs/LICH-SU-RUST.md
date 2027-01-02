# Lịch sử chuyển CADIQQ 2D sang Rust (1.5.0 – 1.6.174)

Tệp này ghi phần **đã làm**: số đo, cách đối chiếu, ghi chú kỹ thuật. Việc còn lại và mục tiêu hiện nay: [LO-TRINH-RUST.md](LO-TRINH-RUST.md). Chữ "xong" dưới đây là xong phần nóng của giai đoạn đó, không phải đã hết mã tính toán JavaScript.

Mục tiêu: chuyển sang Rust (WebAssembly) những phần **tốn thời gian chạy**, mỗi phần có bộ đối chiếu chứng minh
kết quả trùng với bản JS cũ trước khi thay. Phần giao diện (DOM, sự kiện chuột/phím, menu, Electron) giữ JavaScript:
trình duyệt chỉ điều khiển được giao diện qua JS, đưa sang Rust chỉ thêm lớp trung gian, chậm hơn chứ không nhanh hơn.

Cách làm mỗi phần (như đã làm với `rust/dwgread` và `rust/glkern`):
1. Crate Rust trong `rust/<tên>`, dựng bằng `node tools/build-wasm.js` → `js/<tên>-wasm.js` (nhúng sẵn, chạy cả trong worker).
2. Lớp nối JS giữ nguyên giao diện hàm cũ. Phần tính hình (`rust/glkern`) từ 1.6.157 hầu hết chỉ còn bản Rust (lỗi thì lệnh báo rõ, hoặc vẽ bằng Canvas2D); phần đọc DWG/DXF và ghi DWG (`rust/dwgread`) thì không (xem [Khi WebAssembly không chạy được](#khi-webassembly-không-chạy-được)).
3. Bộ đối chiếu JS ↔ Rust trên file mẫu + phép thử trong `tests/run.js`; chỉ bật Rust mặc định khi "GIỐNG".
4. Đo thời gian trước/sau, ghi vào bảng dưới.

## Khi WebAssembly không chạy được

| Phần | Chuyện xảy ra |
|---|---|
| Đọc DWG, đọc DXF | Báo lỗi, không mở được tệp |
| Ghi DWG | Báo lỗi, không ghi tệp |
| Ghi DXF 2018 | Báo lỗi, không ghi tệp (DXF R12 vẫn lưu được) |
| Lớp GPU (ký tự, chia nét, vùng tô, mẫu tô) | Không dựng lớp GPU, vẽ bằng Canvas2D (từ 1.6.157) |
| Chỉ mục không gian | Chèn từng đối tượng, chậm hơn, kết quả đúng |
| Dò biên mặt cắt | Tự chuyển sang bản JS, giới hạn số nét thấp hơn |

Bộ đọc DWG, đọc DXF, ghi DWG và ghi DXF 2018 bản JS cũ nằm ở `backup/js/`, không đóng gói vào phần mềm, chỉ dùng để đối chiếu trong `tests/run.js`.

## Đã xong

| Phần | Crate | Kết quả |
|---|---|---|
| Đọc DWG (R13–2018) | `rust/dwgread` | Một bản vẽ thật: 3,2 s → 1,3 s; trùng từng bản ghi với bộ đọc JS |
| Cắt mẫu mặt cắt cho GPU | `rust/glkern` | ~50× nhanh hơn, trùng từng bit |
| MLINE, WIPEOUT, OLE2FRAME trong bộ đọc DWG | `rust/dwgread` | đọc được, trùng bản JS |
| **Giai đoạn 1** — Đọc DXF | `rust/dwgread/src/dxf.rs` | DXF 59 MB (39 nghìn đối tượng): mở 3,6 s → 1,5 s; DXF 300 nghìn đối tượng: 5,3 s → 3,0 s. Trùng bản JS trên 17 file (cả UTF-8, Windows-1258, BOM, `\r` đơn); bộ đọc JS nay chỉ dùng khi kiểm thử |
| **Giai đoạn 2** — Hình học khi mở file | `rust/glkern` (SDF chữ, chia nét spline) + sửa JS | Mở rồi vẽ xong: L24x.dxf 6,1 s → 4,8 s; L26.dwg (158 nghìn đối tượng) 9,9 s → 8,4 s. Giao diện không còn đứng ~2 s sau khi mở |
| **Giai đoạn 3** — Dựng lô GPU | `rust/glkern` (tam giác hoá vùng tô) + sửa JS | Dựng GPU: L26.dwg 1376 → ~850 ms, L24x.dxf 508 → ~330 ms; dữ liệu đỉnh trùng từng bit với trước (so mã băm) |
| **Giai đoạn 4** — Chỉ mục không gian | `rust/glkern` (thứ tự nạp cây R) + sửa JS | Nạp cây R 158 nghìn hộp: 550 → 120 ms, cây giống hệt bản JS; dựng chỉ mục L26 942 → ~520 ms. Mở rồi vẽ xong (đo cùng ngày): L24x 6,2 → ~5,3 s, L26 11,6 → ~10,4 s |
| **Giai đoạn 5** — Dò biên mặt cắt (HATCH chọn điểm trong) | `rust/glkern/src/hb.rs` + sửa JS | Điểm chọn nặng nhất (L24x, phóng 3×): 21 s → 0,23 s. Phóng toàn bộ: trước treo hơn 10 phút rồi trang bị dừng (hết bộ nhớ), nay 0,02–0,2 s. Vùng 1,27 triệu nét (529 vòng): JS 64 s, Rust ~9,5 s. Kết quả trùng từng bit với bản JS |
| **Giai đoạn 6** — Ghi DXF/DWG | `rust/dwgread/src/dxfw.rs` (ghép văn bản DXF) + sửa JS (`dwgw.js`, `dxf2018.js`) | Ghi DWG trong Electron (L24): 2000/2004/2018 từ 3,3/3,2/3,5 s → 2,0/2,3/2,3 s, file ra trùng từng byte với trước. Ghi DXF 2018 (node): L24x 4,4 → 2,7 s, L26 11,0 → 7,2 s; trong Electron chỉ nhanh hơn chút (1,84 → 1,77 s). Ghi lại được WIPEOUT; DXF 2018 lần đầu mở được trong AutoCAD; AUDIT 0 lỗi cả DXF và DWG |
| **Giai đoạn 7** — Lệnh nặng trên đa tuyến | `js/ploffset.js` (OFFSET mới) + sửa JS (`commands.js`: TRIM, EXTEND, BREAK) | OFFSET đa tuyến 20 000 đỉnh: trước lệch tới 0,5 (d = 0,5) và không ra gì với d = 4/12; nay đúng một mảnh, không chỗ nào gần hơn d (sai số ~1e-11), không tự cắt, 2–3 s. TRIM đa tuyến 20 000 đỉnh: 200 s → 0,33 s, cắt qua đỉnh như AutoCAD. EXTEND và BREAK làm được đa tuyến; EXTEND tìm biên qua chỉ mục |
| **Giai đoạn 8, phần 1** — Dựng đối tượng từ tệp DXF/DWG | `rust/dwgread/src/ent.rs` | LINE, CIRCLE, ARC, LWPOLYLINE, POINT, SOLID, TRACE, 3DFACE, ELLIPSE, TEXT: 71–98 % số đối tượng của các tệp mẫu. Đọc và dựng (node, trung vị 3 lần): 213 → 116 ms, 692 → 599 ms, 2,07 → 1,97 s, 2,06 → 1,84 s, DXF 1,42 → 1,24 s. Bản vẽ nạp xong giống hệt bản JS trên 23 tệp và 3.000 đối tượng ngẫu nhiên |
| **Giai đoạn 8, phần 2** — MTEXT, INSERT, SPLINE, HATCH | `rust/dwgread/src/ent.rs` | Rust nay dựng 89–99,8 % số đối tượng của các tệp mẫu. Đọc và dựng, so với để JS dựng tất cả (node, trung vị 3 lần, đo cùng lúc): 274 → 167 ms, 879 → 694 ms, 2,67 → 2,49 s, 3,43 → 2,60 s, DXF 2,93 → 2,00 s (máy lúc đo chậm hơn lần đo phần 1). Bản vẽ nạp xong giống hệt bản JS trên 23 tệp và 2.400 đối tượng ngẫu nhiên |
| **Giai đoạn 8, phần 3** — DIMENSION, LEADER, ATTDEF, INSERT có thuộc tính | `rust/dwgread/src/ent.rs` | Rust nay dựng 92,4–99,9 % số đối tượng của các tệp mẫu. Đọc và dựng, so với để JS dựng tất cả (node, trung vị 3 lần, đo cùng lúc): 214 → 107 ms, 685 → 559 ms, 2,04 → 1,78 s, 2,09 → 1,66 s, DXF 1,49 → 1,17 s. Bản vẽ nạp xong giống hệt bản JS trên 23 tệp và 3.000 đối tượng ngẫu nhiên |
| **Giai đoạn 9, phần 1** — OFFSET | `rust/glkern/src/off.rs` (đa tuyến), `crv.rs` (elip, spline), `geo.rs`; lớp nối `js/offset.js` | Đa tuyến 20 000 đỉnh: 706–975 → 48–80 ms; đa tuyến ngắn ~7×, elip và spline ~19×. Trùng từng bit với bản JS cũ trên 6.000 đa tuyến và 1.002 đường cong ngẫu nhiên. Bản JS cũ (`ploffset.js`, `crvoffset.js`) chuyển vào `backup/js/`, không đóng gói |
| **Giai đoạn 9, phần 2** — OVERKILL | `rust/glkern/src/ovk.rs`; khoá thuộc tính, dựng lại đối tượng và ghép spline ở `js/overkill.js` | 60 000 đối tượng: 1,8–3,0 → 0,46–0,62 s (thưa), 3,8–4,7 → 0,61–0,70 s (dày); lưới 2 400 đường cắt nhau 2,6 → 0,13 s; bản vẽ thật 44 238 đối tượng 3,8 → 2,3 s (phần còn lại là ghép spline, vẫn JS). Giống bản JS cũ trên 5 bản vẽ thật và 5.999/6.000 bản vẽ ngẫu nhiên; chỗ khác duy nhất là do bản cũ xét cặp theo thứ tự của cây R khi có đối tượng đang liên kết, nay luôn theo thứ tự vẽ. Bản JS cũ ở `backup/js/overkill.js` |
| **Giai đoạn 9, phần 3** — spline | `rust/glkern/src/spl.rs`; lớp nối ở `js/curves.js` | Tham số gần nhất, chèn nút, đoạn con, nâng bậc, nối, dựng spline qua điểm (cả kiểu AutoCAD), ghép spline của OVERKILL. Spline qua 600 điểm: 153–441 → 12–49 ms; OVERKILL bản vẽ thật 44 238 đối tượng 2,3–2,6 → 1,0–1,2 s; ghép spline ngẫu nhiên 18,0 → 1,4 s. Trùng từng bit với bản JS cũ trên 2.000 spline ngẫu nhiên, 1.500 bản vẽ ghép spline và 4 bản vẽ thật; chỗ khác duy nhất: điểm vào hỏng (NaN) của spline kín nay báo không dựng được thay vì ra spline hỏng. Nhân Rust nay nạp ngay khi mở phần mềm và có cả ở luồng lưu tệp. Bản JS cũ ở `backup/js/curves.js` |
| **Giai đoạn 9, phần 4** — đường cong | `rust/glkern/src/cur.rs`; lớp nối ở `js/curves.js` (94 → 57 KB từ 1.6.80) | Điểm gần nhất trên elip, giao điểm chính xác (TRIM, EXTEND), FILLET / CHAMFER có đường cong, kéo dài spline, nối thành spline, PEDIT Fit / Spline / Join. Bo góc hai spline 60 đỉnh 1,2–1,8 s → 17–38 ms; giao điểm chính xác ~12×; PEDIT Join 300 đoạn không theo thứ tự 14,2 s → 24 ms (chỉ tính lại các cặp vừa đổi). Trùng từng bit với bản JS cũ trên khoảng 38.000 phép tính ngẫu nhiên. Còn ở JS: công thức vài phép tính cho từng điểm (gọi sang Rust tốn hơn), hình của khối phóng lệch |
| **Giai đoạn 11, phần 1** — ghi đối tượng DXF 2018 / DWG | `rust/dwgread/src/entw.rs`, `rust/glkern/src/near.rs`; lớp nối ở `js/dxf2018.js`, `js/hatch.js` | JS chỉ gửi số liệu của đối tượng (bản ghi gọn), Rust viết ra các cặp mã cho cả DXF lẫn DWG: phần đầu chung, đoạn, tròn, cung, đa tuyến, điểm, elip, spline, SOLID, TEXT, MTEXT, ATTDEF, ATTRIB, INSERT, vòng biên và mẫu của HATCH, XDATA. Bỏ hẳn hai đường ghi bằng JS (mảng dòng cho DWG, văn bản dự phòng). Dò đối tượng nguồn của mặt cắt cũng sang Rust (605 → 12 ms trên một bản vẽ). So với 1.6.82, ba bản vẽ thật: DWG 0,81 / 2,8 / 3,4 s → 0,43 / 1,2 / 1,9 s; DXF 0,46 / 2,0 / 1,9 s → 0,32 / 0,88 / 1,4 s. Trùng từng byte với bản cũ trên 6 bản vẽ thật, 7 bản mẫu và hơn 1.400 bản vẽ ngẫu nhiên (~140.000 đối tượng). Khác bản cũ có chủ ý: chỗ ngắt 250 ký tự không cắt đôi ký tự hai mã như 😀 |
| **Giai đoạn 11, phần 2** — khung bao cả bản vẽ (1.6.84) | `rust/glkern/src/ext.rs`; lớp nối `extentsRS` ở `js/doc.js` | JS gửi hình của đoạn, tròn, cung, đa tuyến, chữ, kích thước, mặt cắt; loại khác gửi khung đã tính. Cung có hình tròn nằm hẳn trong khung chung thì không chia điểm (trước đây mỗi đầu mũi tên chấm tròn của kích thước cũng chia 97 điểm). Ba bản vẽ thật (39.311 / 20.783 / 158.309 đối tượng): 320 / 122 / 768 → 66 / 81 / 261 ms; lưu DXF 1,28 / 0,83 / 4,2 → 1,04 / 0,77 / 3,7 s; lưu DWG 1,65 / 1,12 / 5,5 → 1,41 / 1,06 / 5,0 s. Trùng từng bit trên 7 bản vẽ thật và 600 bản vẽ ngẫu nhiên. Chưa nạp được WebAssembly thì tự dùng cách cũ |
| **Giai đoạn 11, phần 3** — ghi DIMENSION (1.6.85) | `rust/dwgread/src/entw.rs` (`dim`, `dim_geo`, `dim_xd`); lớp nối ở `js/dxf2018.js` | JS gửi số liệu của kích thước, nét của khối *D theo từng nhóm màu và biến ghi đè; Rust tính các điểm định nghĩa, chia đầu chấm tròn và viết các cặp mã. Khi lưu không còn bung kích thước thành đối tượng JS, hình của mỗi kích thước chỉ tính một lần. Biến ghi đè của LEADER cũng đi đường này. Từ 1.6.121 thêm góc chữ (mã 53), DIMSD1/2, DIMTFILL ở cả ba phần đọc, ghi DXF, ghi DWG; từ 1.6.122 thêm góc đường gióng (mã 52, chỉ DWG), DIMTSZ, DIMDLE, nền chữ của kiểu trong dữ liệu mở rộng của DWG 2000/2004. Ba bản vẽ thật (1.183 / 2.475 / 5.941 kích thước): lưu DXF 1,13 / 0,83 / 3,76 → 0,98 / 0,74 / 3,44 s; lưu DWG 1,45 / 1,07 / 4,90 → 1,36 / 0,97 / 4,58 s. Trùng từng byte trên 7 bản vẽ thật và 3.000 kích thước ngẫu nhiên |
| **Giai đoạn 11, phần 4** — các bản ghi còn lại (1.6.86) | `rust/dwgread/src/forms.rs` (khuôn), `entw.rs` (`form`); `js/dxf2018.js` | Khuôn của hơn 120 loại bản ghi (LEADER, MULTILEADER, IMAGE, khung nhìn, đa tuyến kiểu cũ, bảng, layout, từ điển, đồ thị khối động, mạng ràng buộc, đầu tệp) nằm ở Rust: mã nhóm và hằng số viết một chỗ, JS chỉ gửi giá trị. `js/dxf2018.js` 168 → 147 nghìn ký tự. Chọn đối tượng nào được ghi, cấp handle và dựng đồ thị khối động vẫn ở JS vì đọc thẳng mô hình bản vẽ. Thời gian lưu không đổi (các bản ghi này ít so với đối tượng vẽ). Trùng từng byte trên 100 bản vẽ thật và mẫu, 711 lượt ghi trong bộ thử, 1.532 bản vẽ ngẫu nhiên |
| **Giai đoạn 10** — khối động, mặt cắt, dựng hình cho GPU (1.6.87) | `rust/glkern/src/hat.rs` (mặt cắt, elip), `dynb.rs` (đồ thị khối động); lớp nối `js/hatch.js`, `js/blocks.js` (`agRun`), `js/gl.js` | Trên 102 bản vẽ thật và mẫu: cắt đường mẫu theo vùng (in, bung mặt cắt) 6 757 → 199 ms, tìm điểm trong vùng 1 015 → 76 ms, elip theo sai số 2 963 → 185 ms, dựng dữ liệu GPU của 30 bản vẽ 23,6 → 18,6 s; dò vòng lồng nhau không nhanh hơn. Khối động: thứ tự hành động, giá trị, vị trí tham số và phép biến đổi ở Rust; JS chỉ áp phép biến đổi vào đối tượng vì phải sửa thẳng mô hình bản vẽ. Trùng từng bit với bản JS cũ (`backup/js/hatch-num.js`, `agrun.js`) trên các bản vẽ đó và 1 500 đồ thị ngẫu nhiên |
| **Giai đoạn 11, phần 5** — bộ giải ràng buộc (1.6.88) | `rust/glkern/src/cons.rs`; lớp nối `solver` trong `js/constraint.js` (134 → 101 nghìn byte) | Dựng hệ phương trình 19 loại ràng buộc, đạo hàm, khử LDLᵀ, lặp Newton, các chiến lược giữ hình như AutoCAD, kiểm hạng, AUTOCONSTRAIN đều ở Rust; mỗi việc một lần gọi. Khử bỏ qua phần đầu toàn số 0 của mỗi hàng. JS giữ phần gắn với bản vẽ: gom nhóm, tra đối tượng trong khối, biểu thức, ký hiệu. 26 474 phép ngẫu nhiên 54,4 → 17,8 s, 17 bộ ràng buộc của bản vẽ thật và mẫu 1 616 → 525 ms. Trùng từng bit với bản JS cũ (`backup/js/constraint.js`) |
| **Giai đoạn 8, phần 4** — hình của kích thước, POLYLINE cũ, mặt phẳng nghiêng (1.6.89) | `rust/dwgread/src/dimg.rs`, `ent.rs`; `rust/glkern/src/near.rs` (`gap`); lớp nối ở `js/dwgrs.js`, `js/dxf.js`, `js/hatch.js` | Hình khối *D của kích thước (kể cả khối mũi tên lồng nhau, màu riêng) dựng ngay khi đọc; khối *D nào không còn ai cần thì không chép sang JS nữa. Thêm POLYLINE kiểu cũ, tròn / cung / elip / đa tuyến trên mặt phẳng nghiêng, tên kiểu nét và kiểu chữ ngoài ASCII. Khe hở giữa mặt cắt liên kết và đối tượng biên đo bằng Rust, nét của mỗi đối tượng biên chỉ lấy một lần. Mở ba bản vẽ thật (node, trung vị 3 lần, xen kẽ với bản cũ): 3,02 → 2,69 s, 1,78 → 1,65 s, 1,74 → 0,97 s. Bản vẽ nạp xong giống hệt 1.6.88 trên 103 bản vẽ thật và mẫu; Rust giống JS trên hơn 1.400 bản vẽ ngẫu nhiên |
| **Giai đoạn 9, phần 5** — góc của đa tuyến, khối phóng lệch (1.6.90) | `rust/glkern/src/plc.rs`, `aff.rs`; lớp nối ở `js/commands.js` (`plc`), `js/curves.js` (`bendLoops`) | FILLET / CHAMFER trên cạnh thẳng và cung của đa tuyến, hai cạnh cách nhau một cạnh, nối với đối tượng khác thành một đa tuyến; đo trên AutoCAD 2027: 50 / 78 ca trùng tới 1e-6, các ca còn lại là chỗ AutoCAD từ chối, chọn góc khác hoặc cho điểm không nằm trên cung gốc. 36.000 đa tuyến ngẫu nhiên: góc nào bo được thì cung nối trơn, đúng bán kính. Cung chia nhỏ khi phóng lệch cho cùng hình với bản JS cũ (sai khác dưới 1e-9) |
| **Giai đoạn 8, phần 5** — nối mặt cắt liên kết, thứ tự vẽ khi mở tệp (1.6.91) | `rust/glkern/src/hb.rs` (`build`, `ask`), `lib.rs` (`hb_build`, `hb_ask`, `hb_drop`, `glk_fnv`); lớp nối ở `js/hatch.js` (`sharing`, `boundaryRS`), `js/dxf.js` (`sortEnts`) | Dò nhiều điểm trên cùng nhóm đối tượng biên chỉ dựng đồ thị mặt một lần, Rust giữ lại để hỏi tiếp; dấu nhận biết biên (FNV) tính bằng Rust. `linkHatch` 455 → 162 ms, `sortEnts` 238 → 124 ms (thời gian lấy mẫu); mở cả tệp: 870 → 607 ms (27 nghìn đối tượng, khối có mặt cắt), 1.405 → 1.192 ms, 2.617 → 2.463 ms, 439 → 391 ms. Bốn bản vẽ thật (322 nghìn dòng mô tả đối tượng) không khác bản 1.6.90. Giữ JS: phần đi song song danh sách đối tượng và bảng handle trong `sortEnts` (so tham chiếu đối tượng JS) |
| **Giai đoạn 10, phần 2** — đỉnh GPU của đường tròn, cung, đa tuyến có cung (1.6.92) | `rust/glkern/src/gpl.rs` (`gpl_arc`, `gpl_pline`); lớp nối ở `js/gl.js` (`vertsRS`, `pushRaw`) | Rust chia cung và ghi thẳng đỉnh 32 bit, giữ bước góc theo bán kính và bảng cos / sin của các cung hay gặp (đường tròn, góc bo). Chạy xen kẽ ba lượt với bản trước: 158 nghìn đối tượng ~1.850 → ~1.600 ms, 39 nghìn đối tượng ~1.010 → ~900 ms. 102 bản vẽ thật và mẫu trùng từng bit. Giữ JS: đoạn thẳng và đa tuyến thẳng (chỉ chép số, qua WASM không lợi), đối tượng bị cắt XCLIP |
| **Giai đoạn 10, phần 3** — khung bao của cung, chữ, chấm kích thước khi dựng GPU (1.6.93) | `js/geom.js` (`G.bboxArc`), `js/entities.js`, `js/hatch.js` (`bboxOf`), `js/gl.js` | Khung bao của cung chỉ xét hai đầu và các điểm chia kề góc phần tư thay vì tới 256 điểm; khung bao mặt cắt không dựng danh sách điểm. Chạy xen kẽ ba lượt với 1.6.92: bản vẽ nhiều khối 1.614 → 1.358 ms, bản vẽ 39 nghìn đối tượng 1.107 → 1.040 ms. 102 bản vẽ trùng từng bit. Giữ JS: mỗi cung chỉ còn vài phép tính, chép số sang WASM tốn hơn chính phép tính. Đã thử và bỏ: không lập dấu, không giữ kết quả bung của khối lồng nhau (không nhanh hơn) |
| **Bắt điểm** (1.6.94) | `js/snap.js`, `js/blocks.js` (`kidsNear`, `kidsWork`), `js/curves.js` (`nearSegs`), `js/app.js` | Đối tượng con của khối tìm qua cây R (nạp hàng loạt bằng Rust `rt_order`), xét từ gần ra xa và dừng khi đủ 60 đối tượng. Một lần di chuột ở bản vẽ có khối 40 nghìn nét: 10 → 0,3 ms, lần đầu 510 → 11 ms; chỗ dày spline nhất 486 → 34 ms. Giữ JS: phần nặng được loại bỏ chứ không phải tính lại, mỗi lần chỉ còn vài chục đối tượng, chép sang WASM tốn hơn |
| **Khối lồng nhau trên GPU** (1.6.95) | `js/gl.js` (`baseOf`, `xfm`, `levelsG`), `js/blocks.js` (`expandG` nhận `keep`) | Định nghĩa khối cha ghép từ đỉnh đã dựng của khối con (nhân ma trận), không bung lại từng nét; xếp bậc vẽ dừng ngay khi gặp đối tượng chạm nhau. Dựng cả bản vẽ có 44 nghìn nét lồng: 1,24 → 0,83 giây, lần sau 0,91 → 0,53; bản vẽ 39 nghìn đối tượng: 0,92 → 0,82; bản vẽ gần như không có khối lồng: lần đầu chậm thêm khoảng 10 ms. Giữ JS: phần nặng được loại bỏ, còn lại là vòng nhân ma trận ngắn trên mảng có sẵn trong JS |
| **Mở tệp** (1.6.96) | `rust/dwgread/src/lib.rs` (`tu`, `decompress`, `kind`), `js/acis.js` (`hexBytes`), `js/dxf.js` (`sortEnts`) | Chữ UTF-16 lệch bit đọc 4 ký tự một lần; giải nén chép đoạn ngắn theo 8 byte; loại đối tượng tra bảng theo số, không so tên cho từng đối tượng; dữ liệu OLE đổi từ hex bằng bảng tra (giữ JS: chuỗi nằm sẵn trong JS, đưa sang WASM vẫn phải đi qua từng ký tự). Nạp lại (nhanh nhất): 0,38 → 0,28 giây (tệp có ảnh OLE), 1,20 → 1,02 giây (tệp lớn). Kết quả trùng bản cũ ở 3 bản vẽ thật và 240 tệp bị làm hỏng ngẫu nhiên |
| **Đối tượng lẻ trong khối dùng chung** (1.6.97) | `js/gl.js` (`looseG`, `prepLoose`, `cutOf`), `js/blocks.js` (`expandL`) | Trước đây một kích thước, gradient, vùng che, đa tuyến rộng nét đứt hay khối con cắt XCLIP làm cả khối không dùng chung đỉnh được. Nay bản dựng chung giữ riêng các đối tượng đó, mỗi bản chèn chỉ bung và dựng lại chúng. Bản vẽ có khối 40 nghìn nét: dời khối 1,5 → 0,2 giây, dựng lại ở mức phóng khác 1,2 → 0,85 giây, lần mở đầu không đổi. Trùng với cách bung hết ở 530 bản vẽ ngẫu nhiên. Giữ JS: chỉ là lớp nối, bớt việc chứ không thêm phép tính |
| **Giai đoạn 8, phần 6** — spline đi qua điểm, khối động khi mở tệp (1.6.98) | `rust/glkern/src/fitc.rs` (dùng chung với `rust/dwgread`), `rust/dwgread/src/ent.rs` (`through`), `asm.rs`; `js/blocks.js`, `js/app.js` | Spline đi qua điểm dựng ngay khi đọc tệp, cả loại DWG chỉ lưu điểm (trước đây Rust đánh dấu chỗ, JS tính rồi chèn vào). Đọc giá trị khối động không còn sao chép và biến đổi hình của khối (`agDiff` 85 → 8 ms, khâu chuyển đối tượng của tệp lớn nhất 285 → 195 ms). DWG từ 0,5 MB, DXF từ 1 MB đọc ở luồng nền: DWG 1,6 MB có hình đầu tiên sau 0,8 giây (trước 2,0), giao diện đứng lâu nhất 0,13 giây (trước 0,95); hình đầy đủ chậm thêm 0,1–0,2 giây. Bản vẽ nạp xong giống hệt 1.6.97 ở 46 bản vẽ thật và mẫu. Giữ JS: tra đồ thị và định nghĩa khối động (~4–10 ms mỗi tệp, chủ yếu là tra bảng trong mô hình) |
| **Ghi DWG 2007** (1.6.136) | `rust/dwgread/src/f21.rs`, `dwgw.rs` (`file21`) | Vỏ tệp riêng của đời 2007: nén, Reed-Solomon (255,251) và (255,239), CRC 64 bit, bản đồ trang và phần, dữ liệu kiểm ở đầu tệp. Thuật toán đối chiếu từng số với tệp do ODA ghi; sáu bản vẽ thật (tới 14 triệu byte) qua ODA cho ra DXF như bản 2010, chỉ khác ngày giờ, mã GUID, số đời của vật giữ chỗ (proxy) và khối ACIS nhị phân của vùng. Thời gian ghi ngang DWG 2010 |
| **Ghi DXF 2000–2013** (1.6.137) | `rust/dwgread/src/dxfv.rs`, `dxf.rs` (`unescape`); `js/dxf2018.js`, `js/mtedit.js` (`split`), `js/dxf.js` (`joinCols`) | Lọc và đổi mã theo đời ngay trên băng của bộ ghi 2018: bảng “mã có từ đời nào” lấy từ việc so các đời do ODA ghi từ cùng bản vẽ; 2000, 2004 đổi chữ ngoài ASCII sang \U+XXXX, chia dòng ≤ 250. Vùng ghi dạng SAT. Cột MTEXT trước 2018 (cả DWG) chia thành từng MTEXT bằng JS vì dùng chung bộ dàn chữ và mô hình soạn chữ của JS |
| **AUTOCONSTRAIN** — dò ràng buộc (1.6.118) | `rust/glkern/src/auto.rs`; `js/constraint.js` (`search`) | Tìm điểm trùng nhau (chia ô), điểm nằm trên nét (từ 1.6.119 cả spline, phương của cạnh trong khối), thẳng hàng, song song, vuông góc, tiếp tuyến, đồng tâm, ngang, đứng, bằng nhau. Kết quả trùng bản JS trên hơn 400.000 lượt ngẫu nhiên |

Bộ sinh số ngẫu nhiên của các phép đối chiếu trước 1.6.80 lặp lại sau 10.466 số (tích vượt 2^53), nên số mẫu thật sự khác nhau ít hơn con số ghi ở giai đoạn 8. Từ 1.6.80 bộ thử dùng `Math.imul` (không lặp sớm); các phép đối chiếu cũ chạy lại đều đạt.

## Các giai đoạn của lộ trình cũ

| # | Phần | Mã JS hiện tại | Vì sao |
|---|---|---|---|
| 1 | ~~Đọc DXF~~ — xong (xem trên) | | |
| 2 | ~~Nhân hình học~~ — xong phần nóng khi mở file (xem trên) | | |
| 3 | ~~Dựng lô GPU~~ — xong (xem trên) | | |
| 4 | ~~Chỉ mục không gian (R-tree)~~ — xong phần nạp hàng loạt (xem trên); truy vấn giữ JS (1000 truy vấn ~8 ms) | | |
| 5 | ~~Mặt cắt: dò biên~~ — xong (xem trên); vùng chẵn–lẻ và cắt mẫu cho GPU đã ở Rust từ trước, phần vẽ canvas giữ JS | | |
| 6 | ~~Ghi DXF/DWG~~ — xong (xem trên); phần mã hoá bit DWG cũng đã chuyển sang Rust ở bản 1.6.7 | | |
| 7 | ~~Lệnh nặng: OFFSET, TRIM, EXTEND, BREAK~~ — xong (xem trên), vẫn JS; FILLET cạnh cung của đa tuyến: xong ở 1.6.90 | | |
| 8 | ~~Dựng đối tượng từ tệp~~ — xong 6 phần (xem trên). Giữ JS: tham chiếu khối động (tra đồ thị và định nghĩa khối trong mô hình), đối tượng ẩn, đa tuyến đã làm cong | `js/dxf.js` (`convert`) | Mã mới ưu tiên Rust; bớt bản ghi trung gian chép sang JS |
| 9 | ~~Hình học~~ — xong 5 phần (xem trên). Giữ JS: ảnh của từng elip qua ma trận (vài phép tính mỗi lần, gọi sang Rust chậm hơn) | `js/curves.js` | Phần tính toán thuần, dễ đối chiếu |
| 10, 11 | ~~Khối động, mặt cắt, GPU; bộ ghi DXF 2018; bộ giải ràng buộc~~ — xong (xem trên) | | |

Giữ JavaScript: `app.js`, `ui.js`, `view.js` (điều phối vẽ), `titlebar.js`, `i18n.js`, `electron/*`.

## Bổ sung tính năng còn thiếu (làm xen kẽ)

- ~~WIPEOUT: ghi lại khi lưu DXF/DWG~~ — xong ở giai đoạn 6.
- ~~MLINE: ghi lại thành MLINE khi lưu~~ — xong ở bản 1.6.36.
- ~~REGION: hiện và ghi lại~~ — xong ở bản 1.6.2–1.6.4. 3DSOLID (ACIS): hiện đường bao.
- Thông báo "Bỏ qua" mở được danh sách và chỗ đối tượng bị bỏ.
- ~~XREF: nạp, vẽ, giữ liên kết khi lưu~~ — xong ở bản 1.6.11.
- ~~MLEADER, IMAGE (ảnh raster)~~ — xong ở bản 1.6.40.
- TABLE (bảng của AutoCAD): đọc và ghi lại đúng loại.

## Ghi chú giai đoạn 1

- `CAD.DXF.parse` đọc bằng Rust (`CAD.DWGRS.readDxf`); Rust chưa sẵn sàng hoặc lỗi thì báo lỗi, không tự chuyển sang JS. Khi kiểm thử, nạp thêm `backup/js/dxf-reader-js.js` rồi chọn bộ đọc JS bằng `CAD.DXF.engine = 'js'` hoặc `opt.engine`.
- Byte không phải UTF-8 (bảng mã ANSI): Rust trả `need: 'text'`, JS giải mã theo `$DWGCODEPAGE`, rồi Rust đọc lại.
- Rust trả giá trị mã số (10–99, 110–179, …) dạng số, giống bộ đọc DWG. `convert` dùng `pf`/`pi`: gặp số thì dùng luôn, nên không phải đổi số → chữ → số.
- Thời gian còn lại khi mở file nằm ở `convert` và dựng khối (JS). Phần này sẽ giảm tiếp ở giai đoạn 2 và 3.
- Phép thử: `tests/run.js`, mục «BỘ ĐỌC DXF VIẾT BẰNG RUST». Mục này so bản ghi và bản vẽ sau khi nạp giữa hai bộ đọc.

## Ghi chú giai đoạn 2

Đo bằng hồ sơ CPU của chính Electron (DevTools Protocol). Lưu ý: đo trong `vm` của node bị lệch với mã gọi nhiều biến toàn cục (`Math`, `isFinite`…), vì mỗi lần gọi đều đi qua lớp chặn chậm.

Phần chuyển sang Rust (`rust/glkern`), đều trùng từng bit với bản JS và có phép thử đối chiếu:
- Atlas chữ GPU: trường khoảng cách (SDF, biến đổi khoảng cách Euclid), `glk_sdf`.
- Chia nét spline theo sai số dây cung (de Boor), `glk_spline`.

Phần không đáng chuyển, đã sửa ngay trong JS (chuyển sang Rust phải chép đối tượng qua lại, không nhanh hơn):
- Lối nhanh GPU cho bản chèn khối không nhận ra tên khối viết thường: khối lưu theo tên HOA (`gl.js`, `instOf`).
- Bung khối sao chép sâu từng đối tượng con: giờ sao chép nông rồi biến đổi. Mọi `E.transform` đều thay trường hình học bằng đối tượng mới, nên kết quả giống hệt (đã đối chiếu trên toàn bộ bản chèn của hai bản vẽ lớn); nhanh gấp 2–3 lần.
- Lần vẽ đầu chạy lúc chỉ mục không gian còn đang dựng theo lát, nên phải dựng cả chỉ mục một lèo. Giờ chờ dựng xong (`view.hold`).
- Hình GPU dựng sẵn theo lát trong lúc nạp, hộp tiến độ vẫn hiện (`view.prebuildGL`, cả trang giấy), thay vì dựng một lèo ~2 s sau khi hộp đóng.
- Luồng nền đọc file được tạo sẵn lúc rảnh (đã dịch WebAssembly), tiết kiệm ~0,5 s mỗi lần mở.
- Tự lưu: bản vẽ chưa sửa chỉ ghi đường dẫn file (khởi động lại thì mở lại file); không tự lưu giữa lúc đang nạp. Trước đây JSON hoá cả bản vẽ trên luồng chính ngay sau khi mở (0,5–1,3 s).

Còn lại khi mở L26.dwg: đọc DWG trong luồng nền 2,3 s; JSON hoá và gửi sang luồng chính 1 s; chỉ mục không gian (khung bao, chữ ký) 1,5 s; dựng GPU 1,5 s.

## Ghi chú giai đoạn 3

Đo trong Electron (`build` lặp 4 lần, lấy lần nhanh nhất) và so mã băm toàn bộ đỉnh, bản ghi, danh sách bỏ qua trước/sau: trùng.
Hồ sơ CPU cho thấy bước dựng tốn ở việc làm thừa của JS chứ không ở phép tính: chuyển nguyên sang Rust thì phải chép
đối tượng qua lại, không nhanh hơn. Đã làm:
- Rust `glk_fill_tris`: tam giác hoá vùng chẵn–lẻ (mặt cắt đặc), ~13 % thời gian dựng của L24x. Sắp xếp ổn định như JS
  nên trùng từng bit; có số không hữu hạn thì để JS làm. Vùng tô ghi đỉnh một lượt thay vì gọi hàm cho từng đỉnh.
- Lô theo kiểu nét tra bằng bảng nhiều tầng theo thuộc tính gốc (layer, màu, dạng đường, tỉ lệ, bề dày) thay vì ghép chuỗi
  khoá cho từng đối tượng (lớn nhất: ~0,25 s với L26).
- `doc.layer(tên)`: bảng phụ theo đúng tên ghi trong đối tượng, khỏi đổi chữ hoa mỗi lần (dùng ở mọi nơi vẽ).
- Chữ: bố cục từng dòng (bề rộng, vị trí bút, ô ký tự) lưu trong atlas — chữ lặp lại nhiều (số hiệu, ghi chú).
- Elip: tính trục một lần cho cả dãy điểm thay vì mỗi điểm.
- Đưa từng khúc bộ nhớ lên GPU (`bufferSubData`) thay vì ghép thành một mảng rồi mới đưa.
- Không đáng chuyển: `Math.hypot` → `sqrt` (không nhanh hơn), biến đổi đỉnh bản chèn (vòng ngắn, chép sang WASM còn chậm hơn).

## Ghi chú giai đoạn 4

- Rust `rt_order`: thứ tự nạp hàng loạt của cây R (multiSelect/quickselect theo minx rồi miny). Cấu trúc cây chỉ phụ thuộc
  số phần tử, nên JS chỉ dựng nút theo thứ tự Rust trả về (`buildSorted`). Rust gọi đúng `Math.log/exp/pow` của JS (nhập
  vào WebAssembly) nên biên chọn mẫu trùng tới từng bit; phép thử so cây Rust ↔ JS trên 7 bộ (ngẫu nhiên, trùng toạ độ, lưới,
  miny NaN). Dùng khi ≥ 2000 phần tử; `CAD.RTree.RS.use = false` để dùng bản JS.
- Chữ ký đối tượng (băm cả đối tượng để biết đối tượng nào đổi) không tính lúc mở file nữa: rà soát nền tính khi rảnh
  (~40 % thời gian dựng chỉ mục). Mục chưa băm: báo sửa (`doc.touch`) thì coi là đổi; rà soát nền chỉ báo đổi khi hình bao
  khác; trước mỗi lệnh (mở bước hoàn tác) băm nốt phần còn thiếu, nên đổi màu không báo trong lệnh vẫn hoàn tác được (có phép thử).
- Khung bao đoạn thẳng / đa tuyến không cung tính thẳng từ đỉnh, không qua `E.tess` (cùng kết quả, có phép thử).
- `doc.extents()` dùng khung bao đã lưu trong chỉ mục cả khi có layer tắt. Trước đây lúc mở file nó duyệt khung bao mọi
  đối tượng 4 lần (bảng thuộc tính, phóng toàn bộ, dựng GPU); bảng thuộc tính bỏ qua phạm vi khi đang nạp.
- Bước dựng chỉ mục / GPU trong lúc mở: lát 40 ms, nhường luồng bằng `MessageChannel`. Trước đây lát 12 ms rồi `setTimeout(0)`
  (trình duyệt giữ ≥ 4 ms mỗi lần, cộng vẽ khung) làm bước này mất gần gấp đôi thời gian tính.

Còn lại khi mở L26.dwg (máy lúc đo chậm hơn lần trước): đọc DWG trong luồng nền ~4 s; chuyển sang luồng chính ~1,4 s;
chỉ mục ~1,1 s (lần đầu: khung bao khối, đo chữ, dịch mã); dựng GPU ~1,3 s; lần vẽ đầu ~0,5 s.

## Ghi chú giai đoạn 5

- Dò theo khung lớn dần quanh điểm chọn (`findBoundary`): chỉ lấy đối tượng có khung bao chạm khung dò, nhân khung ×4 tới khi
  vùng tìm được (cả đảo) nằm hẳn trong khung (chừa lề 5 %). Đối tượng ngoài khung không thể chia hay thêm cạnh cho vùng đó,
  nên kết quả như khi xét cả bản vẽ (phép thử 60 điểm ngẫu nhiên). Trước đây ở mức phóng toàn bộ phải dựng đồ thị giao của
  cả bản vẽ (2,8 triệu nét ở L24x) → treo rồi trang bị dừng.
- JS: tìm cặp giao bằng quét theo x thay cho xét mọi cặp; bỏ cạnh treo bằng hàng đợi (tuyến tính) thay cho lặp bóc từng lớp.
  Bản cũ giữ sau cờ `findBoundary.brute` / `oldPrune` / `noWindow` để đối chiếu.
- Rust `hb_find` làm bước 2–8 (cắt tại giao điểm, đỉnh, bỏ cạnh treo, nửa cạnh, lần mặt, chọn mặt, đảo). Lượng giác và
  `Math.hypot` gọi đúng hàm của JS (nhập vào WebAssembly) nên trùng từng bit; phép song song của giao hai đoạn ước lượng bằng
  `sqrt`, chỉ gọi `hypot` khi sát ngưỡng. Cặp giao lọc bằng cây khung bao tự giao (thay cho quét x: vài nét dài xuyên bản vẽ
  làm quét x thành bình phương). Thử trong/ngoài của vùng lớn chia dải theo y; trùng đỉnh qua lưới băm. `findBoundary.rs = false`
  để dùng bản JS.
- Bộ nhớ WebAssembly: tránh để mảng lớn tăng dần (mỗi lần tăng bộ nhớ rất đắt trong Electron) — đặt sẵn dung lượng cho cạnh,
  điểm của mặt; cạnh lưu gọn 5 số. 1,27 triệu nét dùng ~700 MB.
- Giới hạn: quá 1,5 triệu nét (Rust) / 250 nghìn (JS) thì dừng và báo phóng to vào vùng cần tô, thay vì treo.
- Còn chậm ở vùng cực lớn: thu nét từ khối bằng `E.prims` (JS, ~2,5 s cho 1,27 triệu nét) và lọc cặp (~5 s cho 33 triệu cặp
  khung chồng nhau).

## Ghi chú giai đoạn 6

- DXF 2018: các phần ghi vào băng có kiểu (nay là `Tape`, xem `entw.rs`: mã, số, chỉ số chuỗi, bản ghi gọn) thay cho mảng chuỗi; Rust (`dxf_text`) đổi số
  ra chữ và ghép một lần. `num()` của Rust làm đúng như `toFixed(10)` của JS, kể cả khi cách đều (|x|·2048 là số nguyên lẻ),
  nên văn bản trùng từng byte (L24x, L26, L24 và phép thử số khó). Từ 1.6.83 không còn bản JS chạy thay.
- Sửa lỗi cũ của `num()`: số từ 1e21 trở lên, `toFixed` ra dạng mũ, cắt số 0 cuối biến `1e+30` thành `1e+3`; nay giữ nguyên dạng mũ.
- DWG: từ bản 1.6.7, bộ mã hoá bit đã viết lại bằng Rust (`rust/dwgread/src/dwgw.rs`), file ra trùng từng byte với bản JS; `js/dwgw.js` chỉ còn
  chuẩn bị dữ liệu và kiểm tra đọc lại sau khi ghi. Trước đó, lúc làm giai đoạn này, chỉ tăng tốc bản JS mà file ra vẫn trùng từng byte
  (so bằng `CAD.DWG.FIX_NOW` / `FIX_RAND` cố định ngày giờ và GUID): ghi byte/số thực thẳng khi vị trí thẳng byte, handle không
  dùng mảng, ghép luồng theo byte, dùng lại bộ ghi bit (kho) thay cho cấp mảng mới mỗi đối tượng, đóng gói ghi thẳng vào mảng kết quả.
- WIPEOUT: vùng che ghi như AutoCAD (khung vuông 1×1, U/V là cạnh khung, đường cắt theo toạ độ điểm ảnh; DXF lặp đỉnh đầu, DWG
  không), kèm lớp `WIPEOUT`/`WIPEOUTVARIABLES` (chỉ khi bản vẽ có vùng che) và `ACAD_WIPEOUT_VARS` giữ kiểu khung. Trước đây vùng
  che bị bỏ khi lưu, và phép kiểm tra sau khi ghi DWG chặn không cho lưu các bản vẽ có vùng che (L24).
- DXF 2018 trước đây AutoCAD không mở được. Đã sửa: `$ACADMAINTVER` mã 90; HATCH chỉ ghi 47 khi có vòng dò ra (AutoCAD đọc
  47 theo đúng điều kiện này rồi đòi 98); bản vẽ chưa có layout giấy thì thêm `Layout1` rỗng (bắt buộc có `*Paper_Space`);
  VPORT `*Active` trục Y của UCS = (0, 1, 0).
- Kiểm tra sau khi ghi DWG: khối ẩn danh (`*U…`) so theo tập kích thước của từng tiền tố (DWG chỉ lưu tiền tố, bên đọc đánh số lại).
- Còn lại: `loopSources` có thể
  chuyển sang Rust sau (nén DWG 2004+, `compress18`, đã ở Rust); lưu R12 rất chậm với bản vẽ lớn (L24x: 94 s).

## Ghi chú giai đoạn 7

- Khi làm giai đoạn này vẫn là JavaScript (TRIM 0,33 s, OFFSET 2–3 s ở 20 000 đỉnh); OFFSET đã sang Rust ở giai đoạn 9.
- OFFSET đa tuyến (nay ở `rust/glkern/src/off.rs`, kiểu CavalierContours): dời từng cạnh (cung có bán kính về 0 thành đoạn thẳng), nối mọi
  góc bằng cung bán kính d quanh đỉnh gốc, tách đường thô tại điểm tự cắt (quét theo x) và tại giao với đường tròn d ở hai đầu
  (đường hở), bỏ mảnh có điểm gần đường gốc hơn d (lưới băm), nối các mảnh còn lại theo nút. Cuối cùng gộp đoạn thẳng hàng /
  cung cùng tâm, và đổi cung nối giữa hai đoạn thẳng thành góc kéo dài như AutoCAD (OFFSETGAPTYPE 0) nếu góc kéo dài không lại
  gần đường gốc. Kết quả có thể là nhiều đa tuyến (ví dụ quả tạ offset vào trong tách hai vòng kín).
- Lỗi đã gặp: dung sai gộp nút tỉ lệ với toạ độ (1e3·eps) quá lớn khi toạ độ ~40 000, gộp nhầm hai giao điểm cách nhau 0,03.
- TRIM đa tuyến: không phá thành đoạn rồi tự cắt O(n²) nữa; giao điểm chỉ tính cho cạnh đang xét (cây R cho cạnh của chính nó
  và cho cạnh cắt), đi lùi/tiến qua các đỉnh tới giao điểm gần nhất (như AutoCAD). Không có cạnh cắt: xoá cả đường.
- EXTEND: đoạn thẳng tìm biên trong hộp dọc tia, nới gấp đôi tới khi gặp (không quét cả bản vẽ); cung tìm trong hộp của đường
  tròn. Đa tuyến hở kéo dài cạnh đầu/cuối (thẳng hoặc cung), biên gồm cả các cạnh khác của chính nó.
- OVERKILL khác loại (từ 1.6.104): cung elip tròn, spline chạy đúng theo đoạn thẳng, cung, cạnh đa tuyến, cung elip được đưa về cùng loại rồi gộp
  chung (`guests`, `ride` ở `rust/glkern/src/ovk.rs`); bản vẽ không có elip, spline cho kết quả trùng từng bit với 1.6.103.
- OVERKILL spline cùng đường tròn, elip (từ 1.6.105): `conic` (`ovk.rs`) tìm đường tròn qua ba điểm hoặc elip qua năm điểm rồi kiểm mọi điểm mẫu,
  `conics` đưa các spline về cung để gộp; JS dựng lại thành spline. Từ 1.6.108 có cả spline thẳng (`straight`): đưa về đoạn thẳng để gộp.
- OVERKILL theo chuỗi (từ 1.6.109): đường vừa được `guests` đưa về đoạn thẳng, cung lại nhận tiếp các spline, cung elip tròn chạm nó, nên một lần chạy là gộp hết.
- OVERKILL spline rất thoải (từ 1.6.110): `shallow`, `shallows` (`ovk.rs`) tìm một cung chung cho cả nhóm spline chạm nhau, tính lại cung khi nhóm dài ra; `Flat` viết cung theo độ cong nên không mất chữ số khi bán kính lớn.
  Bán kính trên 10^14 lần dung sai (100 triệu đơn vị với dung sai mặc định) thì để nguyên.
- OVERKILL spline thoải trên elip lớn (từ 1.6.111): `family`, `oval` (`ovk.rs`) tìm một elip chung cho cả chuỗi spline chạm nhau bằng bình phương tối thiểu, trong hệ trục quay theo dây cung và co giãn theo độ vồng;
  chỉ thử khi cung tròn chung không gom hết, và chỉ lấy khi gom được nhiều đường hơn. Mỗi spline phải nằm trên elip trong dung sai và lệch dưới 5% độ vồng của nó.
- OVERKILL spline trên parabol, hyperbol (từ 1.6.112): `cone.rs` (đường conic viết ngầm, không cần tâm), `opens` (`ovk.rs`) chạy sau bước đường tròn, elip, lan từ chỗ hai spline chạm nhau mà chưa gộp;
  chỉ nhận khi gom trọn từ hai nhóm trở lên. Kết quả là spline bậc hai đúng bằng đoạn conic (parabol: ba đỉnh, không trọng số).
- OVERKILL spline tự do khác tham số (từ 1.6.113): `same.rs`, chạy sau cùng. Kéo dài nhịp cuối của đường này theo đúng công thức của nó; đi trùng lên đường kia thì ghép, độ lệch phải nhỏ hơn hẳn độ vồng của quãng trùng.
  Cả đường chỉ khác một phép phân tuyến tính thì nối liền, không để lại nút thừa. Chưa ghép: hai bên cùng đổi tham số bậc hai mạnh; hai đường khác nhịp chỉ nối trơn đúng tại nút.
- OVERKILL dọn spline (từ 1.6.114): `tidy.rs`: hạ bậc (không dưới bậc ba), bỏ nút thừa, trọng số đều nhau; tham số giữ nguyên nên so từng điểm với đường gốc, lệch không quá 1e-6. Tắt cùng tuỳ chọn dọn đa tuyến.
- Edge = Extend (từ 1.6.103): phần kéo dài ngầm của mọi cạnh và giao điểm với chúng ở `rust/glkern/src/imp.rs`, trùng từng bit với bản JS cũ (`backup/js/implied.js`);
  loại nhanh spline, elip theo đa giác điều khiển trước khi chia dây cung.
- PDF gắn ngoài (từ 1.6.126): Rust (`rust/media`: `pdf.rs` cấu trúc tệp và giải mã, `pfont.rs` hình chữ TrueType/CFF/Type 1, `pdraw.rs` nội dung trang, lớp, mặt nạ mờ, `crypt.rs` AES, SHA-2 cho PDF có mật khẩu, `jbig2.rs` ảnh hai màu JBIG2, `jpx.rs` ảnh JPEG 2000, `mq.rs` bộ giải mã số học dùng chung, `psnap.rs` hình cho bắt điểm: đoạn thẳng, cung nhận ra từ đường Bézier, đường cong) đổi trang thành danh sách lệnh vẽ;
  JS (`js/pdfdraw.js`) chỉ phát lệnh ra Canvas2D hoặc SVG, vì hai thứ đó chỉ gọi được từ JS. Luồng nền vẽ từng mảnh theo độ phóng. So với MuPDF trên 30 trang: lệch dưới 0,3 % (trừ trang dùng mặt nạ mờ).
- Mặt phẳng nghiêng (từ 1.6.125): Rust đọc pháp tuyến từ DWG, dựng đa tuyến thẳng, và ghi (`O_OCS` trong `entw.rs`). Phần chiếu và dựng lại mặt phẳng của chữ, khối, đa tuyến có cung ở `CAD.Curves.tilt` (`js/curves.js`; từ 1.6.127 có `rise`: dời nội dung có cao độ riêng theo pháp tuyến của khối): chỉ vài phép nhân cho mỗi đối tượng hiếm gặp, làm thẳng trên đối tượng JS nên không chuyển sang WASM.
- Vùng (từ 1.6.141): `rust/glkern/src/reg.rs` ghép nét rời thành vòng kín (mặt của đồ thị phẳng, bỏ đường cụt và cầu nối); `rbool.rs` hợp, trừ, giao (cắt cạnh, gộp cạnh trùng, xét hai bên từng cạnh, nối vòng; không dựng được thì thử lại với dung sai khác) và đặc trưng hình học cho MASSPROP (tích phân Gauss trên từng cạnh).
- Đối tượng ẩn (từ 1.6.149): `CAD.Keep.Inv` (`js/pagesetup.js`) giữ danh sách riêng dưới dạng chuỗi JSON và ghép vào bản vẽ lúc ghi. Giữ JavaScript vì chỉ chuyển đối tượng JS giữa các danh sách; mã 60 do `entw.rs` ghi như trước.
- Bảng và trường (từ 1.6.148): `rust/dwgread/src/tbl.rs` (cấu trúc FIELD, TABLECONTENT, TABLESTYLE, CELLSTYLEMAP, ACAD_TABLE: một mô tả dùng cho cả đọc và ghi), `tbc.rs` (đổi giữa dạng ô của 2000–2007 và dạng nội dung từ 2010, gom kết quả đọc). `js/tbl.js` chỉ gắn dữ liệu vào đối tượng JS và trả lại cho bộ ghi, không có tính toán hình học.
- XDATA của phần mềm khác (từ 1.6.147): lọc, đọc, ghi ở `rust/dwgread` (`mat.rs` `foreign`, `asm.rs`, `dxf.rs`, `entw.rs` `Hold`). `js/pagesetup.js` (`CAD.Keep`) chỉ gắn vào đối tượng JS và đổi theo phép dời, xoay, phóng.
- Thiết lập bản vẽ, thuộc tính tệp, vật liệu, kiểu hiển thị (từ 1.6.146): bảng mã và phần đọc, ghi nằm ở `rust/dwgread/src/mat.rs`, `asm.rs`, `dwgw.rs`, `dxfw.rs`, `dxfv.rs`. `js/pagesetup.js` (`CAD.Keep`) chỉ giữ dữ liệu trong bản vẽ và chia nhóm trước khi ghi; hộp DWGPROPS là giao diện.
- Hợp, trừ, giao vùng có cạnh elip, spline (từ 1.6.145): `rust/glkern/src/arr.rs` cắt, xét trong / ngoài và nối vòng trên đường cong thật, thay cho cách chia thành cung tròn ngắn. Hợp 60 vùng elip: 4,1 s → 0,1 s. Vùng chỉ có đoạn thẳng, cung tròn vẫn dùng `rbool.rs`. Tâm hình học, diện tích spline kín dùng lại `rbool_mass`; lệnh AREA và phần bắt điểm là lớp nối bằng JS.
- Khung nhìn đặt tên (từ 1.6.144): đọc, ghi bản ghi VIEW và handle khung nhìn của thiết lập trang ở `rust/dwgread`; phần quản lý danh sách ở `js/pagesetup.js` (`CAD.Views`) vì gắn với thiết lập trang, không có tính toán nặng.
- Kiểu nét in theo tên (từ 1.6.143): đọc, ghi tên kiểu của layer, đối tượng trong DWG, DXF nằm ở `rust/dwgread` (`lib.rs`, `asm.rs`, `dwgw.rs`, `entw.rs`). Đọc, ghi bảng .stb và tra bút in vẫn ở `js/plotstyle.js`: tệp nhỏ, dùng chung mã với .ctb và cần bộ giải nén của trình duyệt.
- Cạnh cong thật của vùng (từ 1.6.142): `rust/glkern/src/rcv.rs`. Phép hợp, trừ, giao chạy trên lớp xấp xỉ bằng cung tròn, mỗi mảnh mang nhãn (đường cong, tham số); đầu mút tính lại bằng Newton trên đường cong thật. Chỗ tiếp xúc và khúc trùng nhau được tìm trước để hai lớp xấp xỉ dùng chung điểm chia. Diện tích, chu vi, mô men tích phân Gauss trên đường cong. Đọc, ghi bản ghi ACIS vẫn ở `js/acis.js` vì chỉ là đổi định dạng và dùng chung bộ đọc SAT, SAB sẵn có.
- Danh sách phông của máy (từ 1.6.140): `rust/media/src/flist.rs` đọc bảng tên, độ đậm, loại phông của TrueType, OpenType, SHX; `electron/fontlist.js` chỉ duyệt thư mục và đưa từng đoạn của tệp vào. Đổi tên kiểu chữ (`js/doc.js`) giữ JavaScript vì chỉ sửa tên trên đối tượng JS.
- Ảnh TIFF (từ 1.6.124): crate riêng `rust/media` (`js/media-wasm.js`), chỉ nạp khi có ảnh TIFF và chạy ở luồng nền (`js/media.js`). `ccitt.rs`, `jpeg.rs` (tuần tự và luỹ tiến), `unz.rs` (Deflate, LZW, PackBits), `tiff.rs`;
  so từng điểm với bộ giải mã của Windows trên 60 tệp. Bản JS cũ: `backup/js/tiff.js`.
- BREAK đa tuyến: hở → bỏ phần giữa hai điểm (cùng điểm: tách đôi); kín → bỏ từ điểm 1 tới điểm 2 theo chiều đa tuyến.

## Ghi chú giai đoạn 8

- Rust ghi thẳng đối tượng hoàn chỉnh lên băng (thẻ 22) thay cho bản ghi mã nhóm; `js/dwgrs.js` chỉ tạo đối tượng JS từ các số đó. DXF và DWG
  dùng chung một mã (`Builder::emit`), khác nhau ở cách lấy giá trị (chữ UTF-8 hoặc số).
- Trường hợp đặc biệt vẫn để JS dựng từ bản ghi nguyên: đối tượng ẩn (mã 60), dữ liệu riêng của CADIQQ (XDATA), chữ dùng kiểu
  nghiêng / soi gương / lộn ngược, elip có tỉ số trục trên 1, giá trị hỏng. (Mặt phẳng nghiêng: Rust dựng từ 1.6.89.) Rust quyết định trước khi ghi byte đầu tiên.
- Vẫn để JS ở phần 2: MTEXT có nền hoặc nhiều cột (Rust dựng từ 1.6.155), INSERT có thuộc tính / từ điển mở rộng (khối động, XCLIP) / khối vô danh / nhiều hàng cột, HATCH gradient hoặc soi gương. Lượng giác gọi hàm của JS nên trùng từng bit; gốc mẫu tô tách ở JS (`Hatch.splitOrigin`, cần thư viện mẫu).
- Vẫn để JS ở phần 3: kích thước tọa độ / góc 3 điểm, chữ kích thước bắt đầu bằng `<>` (nhận dạng dung sai), thuộc tính nhiều dòng hoặc soi gương.
- Hình khối *D (từ 1.6.89): `dimg::plan` chạy trước khi ghi băng. Khối có nội dung Rust không dựng (chữ kiểu nghiêng, khối phóng lệch, LEADER…) thì ghi đủ và JS gắn như cũ (`attachDimBlock`).
- `CAD.DXF.parse` / `CAD.DWG.parse` vẫn trả bản ghi như cũ; chỉ `load` xin đối tượng dựng sẵn (`{ ents: true }`). `CAD.DXF.ENT_RS = false` để JS dựng tất cả
  (đối chiếu).
- Đối tượng dựng sẵn chỉ được lấy thẳng một lần; khối nổ ra nhiều lần và phần xem trước tờ giấy nhận bản sao.
- Dữ liệu riêng trong từ điển mở rộng (từ 1.6.150): Rust `xrk.rs` gom cây từ điển, XRECORD của phần mềm khác từ DWG và DXF, chỉ giữ mã AutoCAD nhận; `dwgw.rs` mã hoá. JavaScript (`CAD.Keep.xk*`, `js/dxf2018.js`) chỉ gắn cây đó vào đối tượng và cấp handle lúc ghi.
- Liên kết dữ liệu (DATALINK), UCS, màu, kiểu đường hiện hành (từ 1.6.150): đọc, ghi ở Rust (`tbl.rs`, `lib.rs`, `asm.rs`, `dwgw.rs`). Lệnh ẩn, hiện đối tượng giữ JavaScript vì chỉ đặt cờ trên đối tượng của bản vẽ.
- Sửa bảng, trường (từ 1.6.151): Rust `tbe.rs` (tính bố cục bảng, sửa ô, hàng, cột, gộp ngay trên dữ liệu gốc của tệp) và `fle.rs` (công thức, định dạng số, ngày, chữ của trường, đổi địa chỉ ô). JavaScript `js/tabledit.js`, `js/field.js`, `js/tableui.js` giữ phần lấy số đo chữ từ phông đang dùng, tạo đối tượng của bản vẽ và hộp thoại.
- Kiểu bảng, nét riêng của ô, Excel (từ 1.6.152): Rust `tbs.rs` (đọc, sửa kiểu bảng), `tbe.rs` (nét của ô, ô nối Excel) và `xlsx.rs` trong `rust/media` (đọc trang tính, định dạng số). JavaScript `js/datalink.js`, `js/ucs.js` giữ phần gắn vào bản vẽ, hộp thoại và phép xoay toạ độ vài số một lần, gọi sang WASM không có lợi.
- Trường trong ô soạn chữ, PLAN (từ 1.6.153): Rust `forms.rs`, `dxf.rs` ghi, đọc góc xoay màn hình; `ext.rs` (`rust/glkern`) tính khung bao của bản vẽ theo màn hình đã xoay; giá trị trường vẫn tính bằng `fle.rs`. Phần thêm bằng JavaScript (`js/mtedit.js`, `js/view.js`, `js/ui.js`) là ô soạn trên trang, hộp thoại và phép xoay vài điểm mỗi lần, gọi sang WASM không có lợi.
- Trường trong MLEADER, góc mẫu tô theo UCS, kiểu bảng bỏ hàng (từ 1.6.154): Rust `hat.rs` (`rust/glkern`) so mẫu của mặt cắt với thư viện (góc đã xoay thêm, tỉ số cỡ, gốc lệch) và xoay mẫu, thay hàm `splitOrigin` bằng JavaScript; `tbs.rs` sửa kiểu bảng. JavaScript chỉ gắn trường vào đường dẫn và thêm ô chọn.
- MTEXT nhiều cột, có nền và MLINE (từ 1.6.155): `ent.rs` đọc cột (dạng nhúng của 2018 và dạng XDATA cũ), nền; `mln.rs` dựng các nét, vùng tô, cung bịt đầu của đường đôi. Trùng bản JavaScript trên 135 bản vẽ thật (113 chữ nhiều cột, 130 chữ có nền, 310 MLINE) và trên đối tượng ngẫu nhiên ở DXF, DWG 2000–2018. Loại này ít trong bản vẽ nên thời gian mở không đổi (2,30 → 2,31 s, 1,02 → 1,04 s). Hình sơ bộ khi đổi layout, thẻ (`partial` trong `js/gl.js`) là JavaScript vì chỉ gồm lời gọi WebGL chép đỉnh đã dựng lên GPU.
- Kho hình học (từ 1.6.156): `sto.rs` (`rust/glkern`) giữ hình của cả danh sách giữa các lần gọi, `ext.rs` tách phần gom khung (`Acc`) dùng chung. Khung bao trùng từng bit với cách chép cả bản vẽ trên bản vẽ ngẫu nhiên (13 kiểu sửa, kể cả hoàn tác) và 7 tệp thật. JavaScript (`GeoStore`) chỉ gom số liệu của đối tượng đổi. Số đo: mục 3 của LO-TRINH-RUST.md.
- Bỏ bản JavaScript trùng (1.6.157): SDF chữ, chia nét spline, tam giác hoá, cắt mẫu tô, nạp cây R, mở vỏ và giải nén DWG. Kho ACIS của REGION (DWG 2013+) do `dwgread` trả kèm lúc đọc (`acds_ptr`, `acds_len`), không phải mở vỏ tệp lần hai. Đối tượng đọc được và dữ liệu GPU trùng với 1.6.156 trên 8 bản vẽ thật và 97 tệp mẫu. Cây R nhỏ (400–1.900 phần tử) dựng nhanh gấp đôi vì nay cũng sắp bằng Rust; thời gian mở tệp không đổi. Khác bản cũ một chỗ: vòng tô có toạ độ không hữu hạn bị bỏ riêng vòng đó, trước đây kết quả tuỳ thứ tự sắp xếp của JavaScript.
- TRIM, EXTEND, BREAK đa tuyến (1.6.158, `trm.rs`): trùng từng bit với bản JS cũ (`backup/js/trim-js.js`) trên khoảng 10.000 phép ngẫu nhiên và 540 phép trên ba bản vẽ thật. 155 đối tượng, cắt và kéo dài (ms, JS → Rust): bản vẽ 132.839 đối tượng 542 → 157, lâu nhất một lần 108 → 22; bản vẽ 12.986 đối tượng 132 → 86; bản vẽ 32.789 đối tượng nhiều khối 4096 → 3797 (phần lớn là bung khối, còn ở JS). Edge = Extend không đổi vì phần nặng đã ở Rust từ 1.6.65.
- Phông nét SHX, dàn chữ MTEXT (1.6.159, `shx.rs`, `mtx.rs`): trùng từng bit với bản JS cũ (`backup/js/text-js.js`) trên mọi ký tự của các phông SHX đi kèm AutoCAD 2026, khoảng 30.000 phép ngẫu nhiên và 33.334 chữ của 8 bản vẽ thật cùng các tệp mẫu. Chuỗi nhiều định dạng nhanh gần 3 lần (364 → 129 ms trong phép thử ngẫu nhiên). Chữ của bản vẽ thật phần lớn là chuỗi ngắn nên gần như không đổi: 21.977 chữ 340 → 390 ms, tức thêm khoảng 2 µs mỗi chữ.
- Hình kích thước (1.6.160, `dims.rs`): kích thước thẳng, xiên, bán kính, đường kính, góc; dung sai; khe DIMBREAK; khung FCF. Trùng từng bit với bản JS cũ (`backup/js/dim-js.js`) trên khoảng 37.000 phép ngẫu nhiên và 22.194 hình của bản vẽ thật, tệp mẫu AutoCAD. Dựng 19.906 hình: 520 → 430 ms lần đầu, 464 → 367 ms các lần sau.
- Hình học chung (1.6.161): `snp.rs` (bắt điểm), `alo.rs` (độ dài, chia, kéo dài, BLEND, gộp đường), `wid.rs` (bề rộng đa tuyến). Trùng từng bit với bản JS cũ (`backup/js/gen-js.js`) trên khoảng 33.000 phép ngẫu nhiên; 103 bản vẽ thật và tệp mẫu AutoCAD, khoảng 41.000 lần bắt điểm: 0 khác. Tệp nặng nhất của bộ mẫu: 400 lần bắt điểm 1.560 → 284 ms.
- Mặt cắt (1.6.162): `gap.rs` (nối khe hở), `hb.rs` (đường bao ngoài từng cụm nét), `hat.rs` (đường mẫu, khoảng chuyển màu). Trùng từng bit với bản JS cũ (`backup/js/hatch-js.js`) trên 22.500 phép ngẫu nhiên; 113 bản vẽ thật và tệp mẫu AutoCAD: 0 khác. Tổng thời gian trên các bản vẽ đó: nối khe 11.448 → 2.229 ms, đường bao từ đối tượng chọn 11.032 → 1.392 ms. Nét có số lạ nay bị bỏ qua, các nét còn lại vẫn dò được.
- Ràng buộc ↔ mạng của AutoCAD (1.6.163): `acn.rs`. Trùng bản JS cũ (`backup/js/cons-js.js`) trên khoảng 19.700 phép ngẫu nhiên, kể cả nhóm bị làm hỏng; 105 bản vẽ mở rồi ghi lại giống hệt; AUDIT bằng AutoCAD 2026: 17 tệp có ràng buộc, 0 lỗi.
- OLE nhúng (1.6.164): `ole.rs` đọc tệp ghép CFB và Windows Metafile. Trùng bản JS cũ (`backup/js/ole-js.js`) trên 30.000 phép với metafile và tệp ghép tự sinh, 3/5 số đó bị làm hỏng vài byte; bỏ qua những tệp hỏng làm bản JS cũ báo lỗi. Tốc độ gần như trước: metafile 432 KB, 32.000 đối tượng: 52 → 47 ms. 106 bản vẽ thật mở rồi ghi lại giống hệt, nhưng không bản nào có OLE nên phần này chỉ mới thử trên dữ liệu tự sinh.
- ACIS của REGION (1.6.165): `acis.rs`. Trùng từng bit với bản JS cũ (`backup/js/acis-js.js`) trên 6 hạt giống × 3.900 phép (dựng ASM, ACIS, SAT; đọc lại; cạnh ngược chiều; tệp bị hỏng vài byte). Vùng 2.000 cạnh: dựng SAB 43 → 2,8 ms, SAT 21 → 7 ms, đọc 50–55 → 4–7,5 ms; 300 mặt 12 cạnh có lỗ: dựng SAB 117 → 6 ms, đọc 150 → 12 ms. AUDIT bằng AutoCAD 2026: 8 tệp (DWG 2000–2018, DXF R2000–R2018), mỗi tệp 16 vùng đủ loại cạnh, 0 lỗi. 106 bản vẽ thật mở rồi ghi lại giống hệt. Sửa kèm: cung elip có tham số hỏng (số khổng lồ, NaN) làm phép chia điểm `grid` trong `rcv.rs` lặp vô tận.
- Phần tính còn lại của đọc, ghi DXF (1.6.166): `dxg.rs`. Trùng bản JS cũ (`backup/js/dxg-js.js`) trên 4 hạt giống × khoảng 6.700 phép. Tốc độ: chia điểm spline 140 → 35 µs, đa tuyến nghiêng 50 đỉnh 415 → 65 µs, ghép 300 nút 2,7 → 0,7 ms, đường đôi 20 đỉnh 96 → 72 µs. 106 bản vẽ thật mở rồi ghi lại giống hệt; AUDIT bằng AutoCAD 2026: 17 tệp có ràng buộc, 0 lỗi.
- Cắt theo XCLIP (1.6.167): `clp.rs`; `clipList` gộp cả khối vào một lượt gọi. Trùng từng bit bản JS cũ (`backup/js/clip-js.js`) trên 4 hạt giống × 12.000 phép. Đường cắt 60 đỉnh, 20.000 đối tượng: 159 → 17 ms; đường cắt 4 đỉnh: ngang nhau (9 và 10 ms); đường cắt 20 đỉnh: 20.000 tam giác 386 → 7 ms, 50.000 đoạn mẫu 992 → 23 ms. 106 bản vẽ thật mở rồi ghi lại, và bung 12 khối đầu của từng bản với đường cắt đặt thử: giống hệt.
- Đường bao đa tuyến có bề rộng, lồng nhau và phóng lệch của vùng (1.6.168): `wop.rs`, `rcv.rs`. Trùng từng bit bản JS cũ (`backup/js/wop-js.js`) trên 4 hạt giống × khoảng 7.400 phép. Đường bao 50 đỉnh 81 → 6,2 ms, 400 đỉnh 626 → 48 ms; diện tích vùng 100 vòng 10,7 → 1,2 ms, 1.000 vòng 712 → 8 ms; phóng lệch 50 vòng gần như không đổi (2,8 và 2,4 ms). 106 bản vẽ thật mở rồi ghi lại giống hệt.
- Đỉnh GPU (1.6.169): `gpl.rs`. Trùng từng bit bản JS cũ (`backup/js/gl-js.js`) trên 4 hạt giống × 700 bản vẽ ngẫu nhiên (khoảng 2,8 triệu đỉnh; đủ loại đối tượng, khối lồng nhau, lật, cắt XCLIP, tắt FILL, lớp tô sáng), và trên 106 bản vẽ thật, tệp mẫu ở ba mức phóng (khoảng 204 triệu số); ảnh màn hình trong ứng dụng trùng từng điểm ảnh. Dựng 20.000 đối tượng: spline 696 → 269 ms, elip 2.324 → 1.467 ms, đa tuyến rộng nét đứt 3.909 → 1.412 ms, chữ 149 → 126 ms; kích thước (634 và 612 ms) và SOLID (72 và 78 ms) gần như không đổi. Bản vẽ thật phần lớn là đoạn thẳng, chữ và khối nên tổng thời gian gần như không đổi: 40 bản vẽ 6,9 → 6,6 giây.
- Cung mịn ngay khi phóng (1.6.170): `GLLayer.refine` (`js/gl.js`) chia lại ngay những đối tượng có cung đang thấy (kèm lề 25 %) ở mức mịn gấp 3 tỉ lệ hiện tại, thay cho việc đợi 150 ms rồi dựng lại cả bản vẽ. Trước đó phóng dưới 4 lần không chia lại. Mỗi khung hình dành khoảng 20 ms, hết giờ thì khung sau làm tiếp, đối tượng lớn làm trước. Đo trên 4 bản vẽ thật (2.333–158.309 đối tượng), phóng 3–2000 lần: cung lệch tối đa 0,5 điểm ảnh ở khung hình đầu, riêng một trường hợp 7/823 cung lệch tới 1,07 rồi đạt trong 0,4 giây; khung hình đó vẽ hết 4–50 ms. Khung nhìn trên trang in cũng vậy. Đường thẳng, chữ, mặt cắt giữ nguyên từng bit.
- UCS gắn với khung nhìn (1.6.171): `ucs_dv` (`lib.rs`) đọc UCS của VIEWPORT, VIEW; `dwgw.rs`, `forms.rs` ghi; thứ tự liên kết (VIEW: UCS có tên rồi UCS gốc) đo trên tệp của AutoCAD 2026. Lề máy in ở `electron/printcaps.js` viết bằng JS vì WebAssembly không gọi được Windows.
- Bảng VX của DWG 2000 (1.6.172): `write_vx` (`dwgw.rs`) ghi một bản ghi trống, rồi khung tổng (tên "1") và các khung nhìn của `*Paper_Space` nối tiếp nhau; VIEWPORT trỏ về bản ghi của mình. Layout khác không có bản ghi, đúng như AutoCAD 2026 ghi.
- Chỗ rộng nhất cho chữ trong ô khung tên (1.6.173): `glkern/src/cel.rs`. Dò vùng kín bằng các cột đứng nối nhau qua khoảng trống ngang, chia đôi tìm cỡ chữ lớn nhất ở từng độ cao, rồi chọn chỗ gần vị trí cũ nhất. JS (`TBT.widest`) chỉ gom cạnh và khung chữ.
- Đường dẫn chữ của góc nhỏ (1.6.174): `radial_out` (`glkern/src/dims.rs`). Luật đo trên AutoCAD 2026: 409/422 hình đối chiếu trùng. Bộ đọc DWG (`asm.rs`) lấy thêm các biến kích thước hiện hành ở đầu tệp; `hdrDims` (`js/dxf.js`) tách phần khác kiểu sang `doc.dimOv`, ở JS vì chỉ so vài chục biến một lần khi mở tệp, trên đối tượng JS.
- Hình cho nhóm lệnh bổ sung (1.6.176): `glkern/src/mkc.rs` (ALIGN, REVCLOUD, đỉnh và góc vát của MLINE, CENTERLINE, CENTERMARK, DIMSPACE). MLINE trùng MLINE do AutoCAD 2026 vẽ tới 1e-10 ở ba kiểu căn, cả nét khép kín. Lệnh, tra cứu chữ và thuộc tính (`js/cmds.js`, `js/finder.js`) là lớp nối nên viết bằng JS.
- XLINE, RAY (1.6.177): đọc, ghi DWG ở `dwgread` (`lib.rs`, `asm.rs`, `dwgw.rs`), khuôn bản ghi DXF ở `forms.rs`. Trong bộ nhớ là đoạn thẳng rất dài có điểm gốc (`js/xline.js`) nên phần cắt, offset, giao điểm bằng Rust dùng lại được.
