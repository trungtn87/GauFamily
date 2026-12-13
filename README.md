# Gia đình Gấu

Ứng dụng dùng React/Vite trên Cloudflare Static Assets, Workers API, D1 và R2. Tên miền chính thức là `https://gaufamily.io.vn`. Xem [kiến trúc](CLOUDFLARE_ARCHITECTURE.md) và [triển khai Cloudflare](CLOUDFLARE_DEPLOYMENT.md).

Nơi lưu giữ những năm tháng yêu thương của Gấu và gia đình.

- Khách chưa đăng nhập xem các album Công khai, ảnh, bình luận, ghim và dấu mốc được phép xem.
- Chỉ tài khoản Google **đã được Admin duyệt** mới đăng ảnh hoặc tạo nội dung.
- Thành viên tạo album mới / chọn album sẵn có, liên kết hoặc thêm địa điểm bằng ghim kéo thả, thêm cột mốc, ghi ngày kỷ niệm và đăng nhiều ảnh.
- Nội dung từ tài khoản đã được duyệt **hiện ngay trong phạm vi của album**. Album mới mặc định Gia đình (thành viên đã duyệt và quản trị viên). Chỉ quản trị viên được đổi quyền xem sau khi tạo. Album cũ giữ quyền Công khai khi nâng cấp từ 0002. Admin có thể sửa/xóa địa điểm và cột mốc, lưu trữ/khôi phục album, xóa ảnh.
- Trình duyệt nén ảnh WebP tối đa 2048px, chất lượng 82%, kèm bản nhỏ 480px, tối đa 20 MB/ảnh đầu vào. Ảnh gốc do người đăng tự lưu. Mỗi lượt có thể chọn tối đa 100 ảnh và thử lại từng ảnh lỗi.
- Metadata của một lượt gửi được tạo trong cùng một D1 batch và giữ nguyên khi gửi lại cùng request ID.

## Cấu hình
Cấu hình binding D1 và R2 theo hướng dẫn triển khai. Worker cần GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, USER_SESSION_SECRET, ADMIN_PASSWORD, ADMIN_SESSION_SECRET, SITE_URL=https://gaufamily.io.vn.
OAuth callback https://gaufamily.io.vn/api/auth/google/callback.
Bản đồ mặc định OpenFreeMap với POI nền (quán ăn, du lịch, khu vực...) giữ nguyên theo style nhà cung cấp; NEXT_PUBLIC_MAP_STYLE_URL tùy chọn.
Admin có mục **Quản lý địa điểm** riêng: ghim kéo thả, danh mục, phân biệt điểm giới thiệu/điểm gia đình đã ghé, ẩn/hiện, lưu trữ có khôi phục, liên kết nhiều album.
Dữ liệu POI nền chỉ để xem, không thể sửa/xóa qua Admin; Admin chỉ quản lý các địa điểm lưu trong family_places.

## Chạy cục bộ và kiểm thử
```sh
npm ci
npx wrangler d1 migrations apply DB --local
npm run build
npm run dev
```

```sh
npm run check
node --test scripts/cloudflare-data.test.mjs
npx playwright install chromium
node scripts/check-workers.mjs
```
Kiểm thử thực tế: tài khoản chưa được duyệt không tạo được metadata hay đăng ảnh; tài khoản được duyệt tạo album/địa điểm/mốc và ảnh hiện ngay; thử gửi lại request_id không tạo trùng; upload lỗi giữ ảnh chưa gửi; album đã lưu trữ không nhận ảnh; Admin vẫn xóa/ẩn nội dung.

## Quyền
Mọi người được xem nội dung công khai. Người dùng đã đăng nhập Google nhưng chưa được duyệt không thể gửi ảnh, tạo album, tạo địa điểm hoặc mốc thời gian. Truy cập Admin dùng phiên Admin riêng.

## Kiểm tra bản đồ địa điểm (sau migration và deploy)
- Bản đồ hiển thị các POI nền OpenFreeMap theo zoom (không phải dữ liệu từ DB Gia đình Gấu), tên khu vực và tuyến đường.
- Admin → Quản lý địa điểm: tạo điểm giới thiệu, chọn danh mục, ghim vị trí, ẩn/hiện, sửa; thử lưu trữ và khôi phục.
- Thêm địa điểm gia đình đã ghé; gắn cùng điểm với 2 album, xác minh cả hai album hiện trên trang bản đồ.
- Địa điểm bị ẩn/lưu trữ không xuất hiện trên bản đồ; album và ảnh không bị xóa.
- Thành viên được duyệt tiếp tục tạo địa điểm cùng ảnh trong Cùng góp kỷ niệm; tạo thêm album cho điểm đã có không ghi đè liên kết trước.
