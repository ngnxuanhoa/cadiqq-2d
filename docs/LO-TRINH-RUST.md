# Lộ trình chuyển CADIQQ 2D sang Rust

Phần đã làm (từ 1.5.0 đến 1.6.169), số đo và ghi chú kỹ thuật: [LICH-SU-RUST.md](LICH-SU-RUST.md). Tệp này chỉ ghi **việc còn lại**.

## 1. Mục tiêu

**Mọi phần tính toán chạy bằng Rust; JavaScript chỉ còn giao diện và lớp nối.** Không chỉ những chỗ đang chậm.

Lộ trình trước chỉ nhắm vào "phần tốn thời gian chạy". Khi các chỗ nóng đã chuyển hết thì nó ghi "xong", dù phần lớn mã vẫn là JavaScript. Từ nay một mục chỉ xong khi đạt đủ điều kiện ở [mục 5](#5-khi-nào-một-mục-được-ghi-là-xong).

| Loại | Gồm | Ở đâu |
|---|---|---|
| Tính toán | hình học, dàn chữ, hình của kích thước, mặt cắt, ràng buộc, đọc và ghi tệp | Rust |
| Lớp nối | gom số liệu gửi sang Rust, nhận kết quả | JavaScript, càng mỏng càng tốt |
| Giao diện | DOM, chuột, phím, hộp thoại, hỏi đáp của lệnh, lời gọi Canvas / WebGL, Electron | JavaScript (Rust không gọi thẳng được) |

## 2. Hiện trạng (sau 1.6.169)

JavaScript 2779,1 KB, Rust 1865,3 KB (Rust 40,2 %), không tính WASM nhúng và bảng dịch tiếng Anh.
Hàm tính toán còn bằng JavaScript: khoảng 249 hàm, **389,6 KB**. Đây là số ước lượng theo mật độ phép tính; nó sót hàm dưới 600 byte và tính cả một số hàm vẽ.

Phần còn lại của JavaScript là giao diện, lệnh và lớp nối, nên Rust sẽ không lên tới 100 %.

Lấy số mới: `node tools/rust-ratio.js --list`.

## 3. Vấn đề gốc: số liệu nằm ở JavaScript

Đối tượng bản vẽ là đối tượng JavaScript. Mỗi lần gọi, JavaScript phải duyệt và chép hình sang bộ nhớ WASM. Phép tính nhanh hơn nhưng khâu chép có thể nuốt hết phần lợi:

| Khung bao khi màn hình xoay, 200.000 đối tượng | JS cũ | Rust |
|---|---|---|
| Hỗn hợp, lần đầu | 262 ms | 192 ms |
| Hỗn hợp, các lần sau | 56 ms | 144 ms |
| Toàn đoạn thẳng, các lần sau | 19 ms | 33 ms |

**Cách xử lý: kho hình học trong Rust** (từ 1.6.156, `rust/glkern/src/sto.rs`, `GeoStore` trong `js/doc.js`). Hình của các đối tượng nằm sẵn trong `glkern`, JavaScript chỉ gửi phần thay đổi, mỗi đối tượng có một số ô cố định (`en.gs` trong mục của chỉ mục).

Bản thử với `extentsRS` **đạt**. Khung bao khi màn hình xoay, lần đầu / các lần sau (ms, đo bằng node ngày 02/01/2027):

| 200.000 đối tượng | JS cũ | Rust, chép mỗi lần | Kho |
|---|---|---|---|
| Hỗn hợp | 308 / 55 | 156 / 145 | 188 / 7,6 |
| Toàn đoạn thẳng | 34 / 14 | 41 / 37 | 60 / 7,6 |

- Sửa một đối tượng rồi tính lại: gửi đúng một đối tượng, khoảng 9 ms (trong ứng dụng, bản vẽ thật 158.309 đối tượng: 11–13 ms).
- Lần đầu nạp kho tốn hơn cách chép khoảng 20–30 ms (200.000 đối tượng). Chỉ trả một lần cho mỗi danh sách.
- Bộ nhớ tăng: 15 MB cho 200.000 đối tượng mẫu, 24 MB cho bản vẽ thật 158.309 đối tượng. Chỉ có khi đã dùng tới; đóng bản vẽ thì bộ nhớ được trả cho kho sau (bộ nhớ WASM không co lại).
- Đối tượng JavaScript **vẫn là bản gốc**, kho chỉ là bản sao để tính. Chưa chuyển cả mô hình bản vẽ sang Rust: hoàn tác, lưu tạm, giao diện đều đang đọc đối tượng JavaScript.

Quy tắc khi việc khác dùng kho:
- Gọi `storeOf(doc, ents, X, exact)`. Trả `null` khi danh sách dưới 400 đối tượng hoặc chưa có chỉ mục (đang mở tệp, luồng nền): phải có đường chép một lượt.
- `exact`: cần chắc chắn có cả thay đổi không báo qua `doc.touch`. Khi chỉ mục chưa rà xong thì cũng trả `null`, vì rà ngay (băm cả danh sách) tốn hơn chép.
- Kho giữ số liệu của khung bao (mã trong `ext.rs`): elip, spline, khối mới chỉ có khung, chữ và kích thước mới có các góc và nét. Việc cần hình đầy đủ (TRIM, bắt điểm) phải thêm mã hình mới.
- Layer bật tắt, FILL, ẩn đối tượng: xét lúc hỏi bằng nhãn của ô, không phải nạp lại.

## 4. Việc còn lại, theo thứ tự

Dung lượng là tổng các hàm ước lượng ở mục 2, tính bằng KB. Tên hàm để tìm bằng `grep`; số dòng thay đổi nên không ghi.

| # | Việc | KB JS | Hàm chính | Phụ thuộc |
|---|---|---|---|---|
| 1 | ~~Kho hình học (bản thử)~~: **đạt**, xem mục 3 | – | `GeoStore` (`doc.js`), `sto.rs` | – |
| 2 | ~~Bỏ bản JS trùng với Rust~~: **xong** ở 1.6.157 | – | – | – |
| 3 | ~~TRIM, EXTEND~~: **xong** ở 1.6.158 | – | – | – |
| 4 | ~~Dàn chữ~~: **xong** ở 1.6.159 | – | – | – |
| 5 | ~~Hình của kích thước~~: **xong** ở 1.6.160 | – | – | – |
| 6 | ~~Hình học chung~~: **xong** ở 1.6.161 | – | – | – |
| 7 | ~~Mặt cắt~~: **xong** ở 1.6.162 | – | – | – |
| 8 | ~~Ràng buộc đổi dạng AutoCAD~~: **xong** ở 1.6.163 | – | – | – |
| 9 | ~~Đọc, ghi tệp: phần còn lại~~: **xong** ở 1.6.166 | – | – | – |
| 10 | ~~Vùng cắt, đường dẫn, bề dày, layout~~: **xong** ở 1.6.168 | – | – | – |
| 11 | ~~Dựng hình cho GPU~~: **xong** ở 1.6.169 | – | – | – |

Còn 136 KB nằm ở nhóm [giữ JavaScript](#6-giữ-javascript).

### Ghi chú từng việc

**1. Kho hình học.** Xong bản thử ở 1.6.156, giữ thứ tự các việc phụ thuộc nó. Ba kho riêng `imp_load` (TRIM, EXTEND), `hb_build` (dò biên) và kho này sẽ gộp dần khi làm việc 3 và 7.

**2. Bản JS trùng.** Xong ở 1.6.157. Node, luồng nền và Electron dịch WebAssembly đồng bộ khi nạp trang (đo trong ứng dụng: 1–2 ms) nên các nhánh dự phòng không bao giờ chạy. Bản cũ ở `backup/js/gl-num.js`, `backup/js/dwg-container.js`.
- Không có WebAssembly: lớp GPU không dựng (`CAD.GL.layer` trả `null`), cây R chèn từng phần tử. Không thêm bản JS thay thế nữa.
- `findIn` của mặt cắt giữ lại (thuộc việc 7): ngoài vai trò dự phòng nó còn được gọi để lấy đường bao khi chọn đối tượng.

**3. TRIM, EXTEND.** Xong ở 1.6.158 (`trm.rs`). JavaScript gom hình các cạnh quanh đối tượng cần cắt (bung khối, hỏi chỉ mục), Rust giữ phiên cắt và trả các mảnh. Không dùng kho hình học: mỗi lần chỉ cần vài chục đến vài trăm cạnh, gom lại rẻ hơn nạp hình đầy đủ của cả bản vẽ. `E.primInt`, `E.primIntExt` còn dùng ở bắt điểm và mặt cắt, chuyển cùng việc 6, 7.

**4. Dàn chữ.** Xong ở 1.6.159 (`shx.rs`, `mtx.rs`). JavaScript giữ việc tìm tệp phông, tra kiểu chữ, bảng mã chữ (`TextDecoder`) và đo bề rộng phông hệ thống: Rust hỏi lại trong lúc xếp qua hàm nhập `js_tw` (chỉ trình duyệt đo được). `E.textLayout` giữ JS: mỗi dòng vài phép cộng, bề rộng đã nhớ sẵn; chữ viết dọc và chữ có định dạng xếp bằng Rust.

**5. Kích thước.** Xong ở 1.6.160 (`dims.rs`). Một lần gọi làm cả chuỗi: hình gốc, phần dung sai, khe DIMBREAK; không còn chuỗi bọc `E.dimGeom` ở `tolerance.js`, `dimbreak.js`. JavaScript giữ: tra kiểu và biến ghi đè, chuỗi chữ, bề rộng chữ, bảng hình khối mũi tên (dữ liệu), nền chữ DIMTFILL (gọi dàn chữ MTEXT ở Rust). `dimg.rs` là hình lấy từ khối *D của tệp, không phải phép dựng này.

**6. Hình học chung.** Xong ở 1.6.161 (`snp.rs`, `alo.rs`, `wid.rs`). Chuyển theo phép tính nặng: bắt điểm (gửi cả 60 ứng viên trong một lần gọi), đi dọc đường, bề rộng đa tuyến, BLEND, gộp đường, nhận ra đường tròn. Giữ JavaScript, có ghi lý do trong mã: `E.transform`, `E.bbox`, `E.hitDist`, `E.moveGrip`, `E.snapPts`, `E.grips` và các phép cùng cỡ. Đo được: dời một đoạn thẳng 0,5 µs, khung bao 0,9 µs, còn một lần gọi Rust với 8 số đã mất 0,9 µs.

**7–10.** Mỗi việc chia theo tệp; mỗi tệp một bản phát hành. Việc 8, 9 phải kiểm AUDIT bằng AutoCAD.
- `mlineEnts`, `mlineKeep` (`dxf.js`): **đọc** MLINE đã chuyển sang `mln.rs` (1.6.155). Bản JS còn lại vì lúc lưu (`Native.mline`) dùng nó để biết đường đôi có bị sửa không, và để dựng bản ghi mà Rust từ chối (đối tượng ẩn, giá trị hỏng); bỏ được khi hai chỗ này gọi Rust.

**11. GPU.** Xong ở 1.6.169 (`gpl.rs`, hàm `run`). Rust chia nét và ghi thẳng đỉnh 32 bit cho spline, elip, vùng, chữ, kích thước, mũi tên, đa tuyến rộng nét đứt, SOLID; đường cong trong khối gộp 256 cái một lần gọi. Bỏ hẳn các bản JavaScript chạy song song (`nArc`, `arcPts`, `simplify`, `splinePts`, `tess`, `textQuads`, `layoutFast`). Giữ JavaScript, có ghi lý do ngay trên hàm: nhân ma trận cho đỉnh của bản chèn khối (chưa tới 3 % thời gian dựng, mảng đã nằm sẵn trong JS), đánh thứ tự vẽ và tra bảng theo đối tượng, lời gọi WebGL, chép mảng giữa hai luồng (`geo.js`).

**Sau việc 11.** Bảng đã hết. Các hàm JavaScript mà `tools/rust-ratio.js` còn liệt kê là phần giữ lại có chủ ý: xem lý do `giữ JS` trên từng hàm và mục 6. Phần tốn thời gian nhất còn lại lúc dựng hình là tra kiểu kích thước (`E.dimVars`), bung và biến đổi khối (`expandG`, `E.transform`): đều làm trên đối tượng JS, chỉ nhanh hơn được nếu đối tượng nằm hẳn ở Rust.

**7. Mặt cắt.** Xong ở 1.6.162 (`gap.rs`, thêm vào `hb.rs`, `hat.rs`). Nối khe hở, đường bao ngoài của các nét rời, đường mẫu, khoảng chuyển màu chuyển sang Rust; bỏ nhánh JavaScript dự phòng của phép dò biên và đo khe. Giữ JavaScript: chọn đối tượng, gói số liệu, sửa thuộc tính (`fillIslandsIn`, `sourcesOf`, `mirrorPattern`).

**8. Ràng buộc đổi dạng AutoCAD.** Xong ở 1.6.163 (`acn.rs`): `toNative`, `fromNative`. Tốc độ ngang bản JavaScript (mỗi bản vẽ gọi vài lần, phần lớn thời gian là gói đối tượng), được cái mọi phép đọc, ghi nút nằm chung một chỗ và chịu được nhóm bị cụt. Giữ JavaScript: `fromDim`, `toDim` (đổi lẻ từng kích thước), ký hiệu trên màn hình (`layoutBars`, `draw`).

**9. Đọc, ghi tệp: phần còn lại.** Xong ở 1.6.166, ba bản: `ole.js` ở 1.6.164 (`ole.rs`), `acis.js` ở 1.6.165 (`acis.rs`), `dxf.js` và `dxf2018.js` ở 1.6.166 (`dxg.rs`: hình đường đôi, đa tuyến nghiêng, cao độ đỉnh điều khiển của spline "Fit", chia điểm spline, ghép nút hai mạng ràng buộc). Giữ JavaScript (có ghi lý do ngay trên hàm): các hàm dò bản ghi theo handle, gom mã nhóm của một đối tượng, phát mã nhóm DXF (`mkRef`, `readClips`, `cvEmitIns`, `consGroup`…); chúng không có phần tính đáng kể, chuyển đi chỉ thêm việc gói dữ liệu.

**10. Vùng cắt, đường dẫn, bề dày, layout.** Xong ở 1.6.168, hai bản: `xclip.js` ở 1.6.167 (`clp.rs`); `widepath.js` (`wop.rs`), phần lồng nhau và phóng lệch của `region.js` (`rcv.rs`) ở 1.6.168. Giữ JavaScript, có ghi lý do ngay trên hàm và đã đo: `mleader.js` dựng một đường dẫn mất khoảng 22 µs, kết quả được nhớ, phần chữ, spline, mũi tên đã ở Rust; các hàm ô khung tên của `layout.js` chạy một lần khi sửa một ô, dưới 9 ms trên bản vẽ thật (bung khối, đo chữ đã ở Rust); các hàm còn lại là vài phép tính cho một khung nhìn, một tờ giấy, hoặc gói dữ liệu cho Rust.

## 5. Khi nào một mục được ghi là xong

1. Hàm JS cũ đã bỏ khỏi `js/` (chuyển vào `backup/js/` nếu cần đối chiếu). Còn bản JS chạy song song thì **chưa** xong.
2. Đối chiếu JS cũ và Rust trên số liệu ngẫu nhiên và bản vẽ thật. Khác chỗ nào thì ghi rõ lý do.
3. Đo trước và sau, **cả lần đầu lẫn các lần sau**. Chậm hơn thì báo người dùng trước khi phát hành.
4. Phần đụng tới tệp lưu: AUDIT bằng AutoCAD 0 lỗi mới so với bản trước, mở lại đủ dữ liệu.
5. `tests/run.js` đạt hết.
6. Cập nhật bảng ở mục 4, chép kết quả sang LICH-SU-RUST.md.

### Kiểm trước khi phát hành

`node tools/rust-ratio.js` in số KB JavaScript, Rust thêm vào từ bản trước và liệt kê hàm tính toán JS mới hoặc lớn thêm. Hàm nào không có lý do thì mã thoát là 1. Chọn một trong hai:
- chuyển hàm đó sang Rust;
- thêm chú thích `giữ JS: <lý do>` trong hàm hoặc ngay trên hàm, và nêu lại lý do đó khi báo kết quả cho người dùng.

Công cụ chỉ ước lượng, không thay được việc tự xem lại phần sửa.

## 6. Giữ JavaScript

| Phần | Lý do |
|---|---|
| `app.js`, `ui.js`, `*ui.js`, `tabs.js`, `titlebar.js`, `i18n.js`, `inplace.js`, `electron/*` | DOM, chuột, phím, hộp thoại |
| `view.js`, `pdfdraw.js`, `peek.js` | phát lệnh vẽ ra Canvas, SVG; phép tính chỉ đổi toạ độ ngay trước lệnh vẽ |
| `commands.js`, phần hỏi đáp | chờ người dùng bấm, gõ; phần tính của lệnh thì chuyển |
| `symbols.js` | bảng hình ký hiệu, gần như là dữ liệu |
| `image.js`, `media.js`, `datalink.js` | lớp nối tới `rust/media` |

## 7. Bẫy đã gặp khi chuyển

- `glk_inp` có thể nới bộ nhớ WASM: lấy `Float64Array` **sau** khi gọi, không giữ từ trước.
- `usize` trong WASM là 32 bit: cộng độ dài đọc từ tệp dùng `saturating_add`.
- Thêm tệp JS mà bộ đọc, ghi cần thì phải thêm vào cả `dxfworker.js` và `saveworker.js`. Thiếu thì chỉ bản vẽ lớn bị lỗi, vì bản vẽ nhỏ không đi qua luồng nền.
- AUDIT 0 lỗi chưa đủ: AutoCAD có thể vẫn âm thầm bỏ liên kết Excel, trường. Phải xuất lại từ AutoCAD rồi so dữ liệu.
- Lỗi do quy ước tệp của AutoCAD không phải lỗi chuyển ngôn ngữ; ghi riêng để không lẫn nguyên nhân.
