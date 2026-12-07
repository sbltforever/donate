# Tổng hợp donate SBLT

Trang web thống kê và so sánh donate Zypage của team SBLT
(linhbodoi, sbcb5van, gatronghoamo, koi2k2) theo ngày, theo tháng, xem tốt trên điện thoại.

Trang web: https://thanhstupid211.github.io/tong_hop_donate_sblt/

## Cách hoạt động

Zypage (Cloudflare) chặn máy chủ của GitHub, nên số liệu được lấy trên máy tính Windows:

1. `collector/run-local.ps1` chạy khoảng 15 phút một lần (lịch của Windows, tạo bằng `collector/install-task.ps1`):
   - `collector/collect.js` lấy các lượt donate mới từ trang donate công khai trên Zypage
     (gọi chậm, 2 giây một lần).
   - Lịch sử được lưu ở thư mục `store/`, chính là nhánh `data` của repo
     (ghi đè một commit duy nhất để repo không phình), rồi đẩy lên GitHub.
   - Sau đó nhờ GitHub chạy workflow **Dựng trang web**.
2. `.github/workflows/update.yml` dựng số liệu từ nhánh `data` và đưa thư mục `site/` lên GitHub Pages.

Zypage chỉ cho xem khoảng 10.100 lượt gần nhất của mỗi tài khoản, nên phần cũ hơn không lấy được.
Từ khi trang chạy, mọi lượt mới đều được lưu lại nên lịch sử sẽ đầy đủ dần.
Nếu máy tính tắt quá lâu (với sbcb5van khoảng 2 tháng), một số lượt có thể bị bỏ lỡ; trang web sẽ ghi rõ chỗ thiếu.

## Thay đổi thường gặp

- Thêm/bớt tài khoản, đổi màu, ẩn lời nhắn: sửa `site/team.js`.
- Cập nhật ngay: chạy `collector/run-local.ps1` (kết quả ghi ở `collector/last-run.log`).
- Tạo lịch chạy tự động: chạy `collector/install-task.ps1`.
- Gỡ lịch chạy: `Unregister-ScheduledTask -TaskName "Tong hop donate SBLT" -Confirm:$false`

## Chạy thử trên máy

```bash
node collector/collect.js --store store --out site/data
npx serve site
```
