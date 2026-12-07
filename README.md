# Tổng hợp donate SBLT

Trang web thống kê và so sánh donate Zypage của team SBLT
(linhbodoi, sbcb5van, gatronghoamo, koi2k2) theo ngày, theo tháng, xem tốt trên điện thoại.

## Cách hoạt động

- `.github/workflows/update.yml` chạy khoảng 15 phút một lần trên GitHub Actions:
  1. `collector/collect.js` lấy các lượt donate mới từ trang donate công khai trên Zypage
     (gọi chậm, 2 giây một lần, để không làm phiền Zypage).
  2. Lịch sử đã lấy được lưu ở nhánh `data` (ghi đè một commit duy nhất để repo không phình).
  3. Số liệu tổng hợp được xuất vào `site/data/` và trang `site/` được đưa lên GitHub Pages.
- Zypage chỉ cho xem khoảng 10.100 lượt gần nhất của mỗi tài khoản, nên phần cũ hơn không lấy được.
  Từ khi trang chạy, mọi lượt mới đều được lưu lại nên lịch sử sẽ đầy đủ dần.

## Thay đổi thường gặp

- Thêm/bớt tài khoản, đổi màu, ẩn lời nhắn: sửa `site/team.js`.
- Cập nhật ngay: tab **Actions** → **Cập nhật donate** → **Run workflow**.
- Nếu GitHub tạm dừng lịch chạy (repo lâu không có thay đổi), vào tab **Actions** và bật lại workflow.

## Chạy thử trên máy

```bash
node collector/collect.js --store store --out site/data
npx serve site
```
