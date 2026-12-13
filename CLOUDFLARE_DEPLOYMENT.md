# Phát hành Gia đình Gấu

Mỗi lần cập nhật main, GitHub Actions chạy CI rồi phát hành lên https://gaufamily.io.vn nếu đạt. PR chỉ chạy CI. Muốn phát hành lại, mở Actions → Cloudflare deploy → Run workflow trên main. Không chạy lại lượt cũ có tùy chọn staging.

## Một môi trường production

- Giữ tên cũ `gaufamily-staging` cho Worker, D1 và bucket R2 riêng tư. GitHub Environment `staging` giữ hai biến `GAUFAMILY_D1_ID`, `CLOUDFLARE_ACCOUNT_ID` và secret `CLOUDFLARE_API_TOKEN`. Đây là tài nguyên đang phục vụ gia đình, kể cả khi dùng công cụ sao lưu với tên staging. Không nhập dữ liệu thử vào đó.
- Workflow luôn dùng chế độ production, URL chính thức, cho phép ghi theo quyền ứng dụng và tắt workers.dev. Không cần cấu hình thêm biến ở GitHub Environment production. Cấu hình benchmark chỉ dùng trên tài nguyên riêng.
- Giữ nguyên Workers secrets GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, USER_SESSION_SECRET, ADMIN_PASSWORD và ADMIN_SESSION_SECRET. Callback Google là https://gaufamily.io.vn/api/auth/google/callback. Worker www chuyển hướng HTTPS về tên miền chính và giữ đường dẫn, truy vấn.

Tên miền chính và www đã được định tuyến tại Cloudflare. Giữ nguyên DNS và các liên kết Worker đó khi phát hành. Khai báo lại custom_domain trong Wrangler có thể gây lỗi 100117 dù bản mới đã chạy.

## Khi cần nâng cấp D1

Deploy tự động không áp migration. Nếu kiểm tra D1 thất bại, kiểm tra quyền token và danh sách migration trên đúng DB. Với bản UI mới cần 0003_audience và 0004_thumbnails sau 0001 và 0002.

1. Tạm ngừng ghi, sao lưu D1 và R2 cùng thời điểm, kiểm tra bản sao theo [hướng dẫn](BACKUP_RESTORE.md).
2. Nếu còn migration cần áp dụng, chạy Cloudflare deploy thủ công trên main và chọn apply_d1_migrations. Wrangler áp các migration còn thiếu trước khi phát hành. Không chạy lại SQL bằng tay.
3. Kiểm tra album công khai bằng cửa sổ ẩn danh, đăng nhập thành viên để xem album gia đình và xác nhận tải ảnh. Workflow kiểm tra trang chủ, danh sách album công khai, health và chuyển hướng www.

Nếu cần quay lại, chỉ dùng phiên bản hiểu quyền xem album và schema hiện tại. Khi phục hồi dữ liệu, đóng ghi và dùng D1 Time Travel với bản sao R2 cùng mốc.
