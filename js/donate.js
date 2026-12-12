/* CADIQQ - Thông tin nhận ủng hộ (lệnh DONATE, menu Trợ giúp → Ủng hộ tác giả).
   Điền thông tin của bạn vào đây. Mục nào để trống sẽ không hiện trong hộp thoại.
   Ảnh QR: đặt file vào thư mục img/ (vd: img/donate-bank.png) rồi ghi đường dẫn vào "qr".
   Chỉ ghi thông tin NHẬN tiền công khai (số tài khoản, số điện thoại ví, link) — không ghi mật khẩu, số thẻ. */
(function (CAD) {
  'use strict';
  CAD.DONATE = {
    /** Chuyển khoản ngân hàng (VietQR) */
    bank: {
      title: 'Quét mã QR (ShopeePay / VietQR)', // tiêu đề thẻ; để trống = "Chuyển khoản ngân hàng"
      hint: 'Mở app ngân hàng hoặc ví (ShopeePay, MoMo, VCB, BIDV, Techcombank…) → Quét QR.',
      bank: '',        // vd: 'Vietcombank'
      account: '',     // vd: '0123456789'
      owner: '',       // vd: 'NGUYEN VAN A'
      note: 'Ung ho CADIQQ', // nội dung chuyển khoản gợi ý
      qr: 'img/donate-qr.jpg',
    },
    /** Ví MoMo */
    momo: {
      phone: '',       // vd: '0901234567'
      owner: '',
      qr: '',          // vd: 'img/donate-momo.png'
    },
    /** Link ủng hộ quốc tế (Ko-fi, PayPal, GitHub Sponsors, Buy Me a Coffee…) */
    links: [
      // { label: 'Ko-fi', url: 'https://ko-fi.com/ten-cua-ban' },
      // { label: 'PayPal', url: 'https://paypal.me/ten-cua-ban' },
    ],
  };
})(globalThis.CAD = globalThis.CAD || {});
