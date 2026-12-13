# Nghiệm thu giao diện Gia đình Gấu

Nhánh `codex/gaufamily-ui-ux` dựa trên `main` tại `50f7058`. Mã ứng dụng và kiểm thử ở `e4c64de`. Ảnh bên dưới chụp trực tiếp bằng Playwright trên Chromium với Workers, D1 và R2 local. Tên, ảnh phong cảnh và tài khoản dùng để kiểm thử đều là dữ liệu tổng hợp, nằm ngoài bản build.

## Thay đổi

- Trang nhà chọn bìa ổn định theo quyền xem. Tìm album bằng tên, lời giới thiệu và ngày. Bố cục dùng chung Plus Jakarta Sans, Lucide, nhãn quyền và hộp thoại hỗ trợ bàn phím.
- Lưới và lời kể dùng chung cho album, địa điểm và dấu mốc. Khi quay lại, ứng dụng khôi phục vị trí, ảnh đã chọn và bộ lọc. Trình xem giữ đúng nhóm khi chuyển ảnh. Lỗi gửi bình luận giữ lại nháp.
- Chọn tối đa 100 ảnh mỗi lượt. Ứng dụng lưu nháp album trong trang, gửi ảnh tuần tự và chỉ gửi lại tệp chưa xác nhận. Có thể kết thúc lượt lỗi mà vẫn giữ ảnh đã đăng.
- Album mới mặc định Gia đình. Worker kiểm tra quyền trước khi trả dữ liệu, tệp và phản hồi 304. Đổi quyền album hiện có cần phiên quản trị và giao diện yêu cầu xác nhận cả hai chiều. Nhóm riêng giữ kín nội dung dù có thêm ảnh công khai.
- Ảnh mới dùng chung lần giải mã để tạo WebP tối đa 2.048 px và 480 px. Lưới đọc bản nhỏ. Nếu thiếu bản nhỏ, Worker đọc bản lớn sau khi kiểm tra quyền. Không xử lý lại hàng loạt ảnh cũ.

## Đối chiếu giao diện

Đã đọc đặc tả, PDF và đối chiếu trực quan với 16 khung PNG trích từ HTML đính kèm. So theo bố cục, kích thước và thao tác. Nội dung, số lượng, tỷ lệ ảnh thử và bản đồ MapLibre thực tế khác bản minh họa. Trình chọn ngày dùng điều khiển gốc của trình duyệt. S09 có thêm cách kết thúc lượt khi tệp lỗi không thể gửi lại.

### Trước thay đổi

![Trang nhà, danh sách, album, trình xem, thêm ảnh, bản đồ, dòng thời gian và tài khoản trên main](before.jpg)

[Trang nhà và trình xem trên máy tính trước thay đổi](before-desktop.jpg)

### S01–S06 · Trang nhà, tìm album, lưới, lời kể, xem ảnh và bình luận

![S01 tới S06, đọc từ trái sang phải theo từng hàng](browse.jpg)

### S07–S10 · Chọn 20 ảnh, tạo album, thử lại 2 ảnh và hoàn tất

![S07 tới S10](upload.jpg)

### S11–S14 · Ghim bản đồ, dấu mốc, tài khoản và xác nhận công khai

![S11 tới S14](manage.jpg)

### S15–S16 · Trang nhà và trình xem ở 1.440 px

![Trang nhà và trình xem có cột bình luận](desktop.jpg)

### Bố cục bổ sung ở 320, 768 và 1.024 px

![Lưới và biểu mẫu thêm ảnh ở ba chiều rộng](responsive.jpg)

## Kết quả chạy local

Node 22.24.0, Wrangler 4.170.0, Chromium headless. Đã cài bằng npm ci và Playwright, chạy trong workspace thử riêng. Không dùng URL smoke từ xa, phiên thật hay dữ liệu gia đình.

| Kiểm tra | Kết quả |
|---|---|
| Lint, TypeScript, unit test | Đạt. 35/35 test, không bỏ qua |
| Vite và Workers | npm run check, npm run build, npm run workers:build và Wrangler dry-run đạt. Worker 20,65 KiB gzip |
| D1 | 5/5 test đạt. Cài local 0001–0004, thử nâng cấp từ 0002 và nhập bản sao cũ hai lần bằng trình nhập với SQLite giả lập API |
| Workers và Playwright | scripts/check-workers.mjs đạt, gồm check-ui.mjs và check-access.mjs |
| Phục hồi | Sao chép sang vùng local riêng, 8 album, 71 ảnh, SHA-256 khớp 111/111 tệp R2 và không lỗi khóa ngoại. Thử xóa một bản nhỏ trên bản phục hồi, nhận đúng bản lớn với no-store |

| Mã | Kết quả và bằng chứng |
|---|---|
| T01 | Đạt trên Chromium. 16 chiều rộng từ 320 tới 1.440 px theo đặc tả, đúng số cột, một menu hiển thị, không tràn ngang ở hai lưới. Thử xoay ngang, tăng cỡ chữ, tiêu đề dài, phím và giảm chuyển động |
| T02 | Đạt. Giả lập 0, 1, 6 album, bìa ổn định khi tải lại. Tìm “da lat” và hai dạng ngày. Quay lại giữ URL lọc và sắp xếp |
| T03 | Đạt. Đo được 12 ảnh trọn vẹn trên thanh dưới ở 390 × 844. Đổi lưới và lời kể. Mở ảnh 11, sang 12, Back một lần trả focus về ảnh 11 |
| T04 | Đạt trên Chromium. Album, ghim, dấu mốc nhiều album, nhóm rỗng, URL trực tiếp, hai đầu dải, vuốt, zoom mô phỏng, phím và phản hồi chậm. Khôi phục ghim, năm và dùng danh sách khi chặn nguồn bản đồ |
| T05 | Đạt. Sửa, hủy, lưu, sửa và hủy lại. Mất phản hồi sau khi gửi bình luận vẫn giữ nháp, gửi lại chỉ có một bản. Kiểm tra khách, thành viên và quản trị |
| T06 | Đạt với OAuth mô phỏng. Giữ đích qua bước bắt đầu, hủy và đăng nhập lại với phiên ký local. Thử album lưu trữ, đổi quyền trước khi đăng, hủy tạo album, mặc định Gia đình và chọn Công khai |
| T07 | Đạt. Nút đăng hiện trọn với 1, 5, 20 ảnh. Thêm lên 21 rồi bỏ ảnh đầu, lời kể ảnh 2 còn đúng. Thử giới hạn 100/101, sai loại, quá 20 MiB, trùng tên và cảnh báo rời trang |
| T08 | Đạt. Chặn ảnh 3 trước khi lưu và ảnh 5 sau khi lưu. Hiện 18/20, xem ảnh đã lưu, hủy kết thúc rồi thử lại đúng 2 ảnh. Kết quả 1 album, 20 ID duy nhất, giữ liên kết. Lượt mới dùng mã mới, không tải lại trang |
| T09 | Đạt. Vai trò, thu hồi phiên, mặc định của hai API tạo album, lưu trữ và phục hồi, xác nhận và Esc hai chiều, nhóm riêng và hỗn hợp. Kiểm tra JSON, bình luận, URL trực tiếp, GET, HEAD và ETag cũ của cả hai biến thể |
| T10 | Đạt. 20 ảnh dùng URL thu nhỏ. Thử ảnh cũ, ảnh lỗi, mạng chậm, xóa, hàng đợi dọn tệp, khôi phục và kiểm tra mã bản đồ khi chưa chọn ghim |

## Đo hiệu suất

Cùng 20 JPEG tổng hợp 2.048 × 1.536, cửa sổ mới 390 × 844, trễ 40 ms và 1 MiB/s mỗi chiều qua CDP. Đo thời gian từ điều hướng đến khi ba ảnh đầu tải đủ, sau đó yêu cầu tải toàn bộ lưới để cộng dung lượng thân phản hồi. Mỗi phiên bản đo một lượt trên máy local. Đây là kết quả của bộ ảnh thử, tốc độ ngoài thực tế có thể khác.

| Chỉ số | main | Nhánh mới |
|---|---:|---:|
| Dữ liệu 20 ảnh | 16.815.288 byte | 707.968 byte, giảm 95,8% |
| Hàng đầu tải đủ | 5.205,6 ms | 563,5 ms |
| JavaScript bản đồ và chọn ghim tải ở trang thêm ảnh trước khi cần bản đồ | 290.725 byte | 0 byte |

## Giới hạn và phát hành

- Chưa kiểm tra trên điện thoại vật lý, bàn phím ảo iOS/Android, Safari, Firefox, đăng nhập Google thật hoặc Cloudflare từ xa. Bản đồ vẫn tạo cảnh báo Vite do gói JS nén gọn lớn hơn 500 kB. Gói này tải theo nhu cầu.
- Trước khi merge, xem lại cấu hình tự phát hành từ main. Tạm dừng ghi, sao lưu D1 và R2 cùng thời điểm rồi diễn tập khôi phục. Áp dụng 0003 rồi 0004 đúng một lần. Đối chiếu số album cũ công khai, mốc lưu trữ, khóa ngoại và SHA-256. Chỉ mở ghi sau khi Worker đã lọc quyền và đã kiểm tra bằng khách, thành viên, quản trị, URL ảnh và ETag cũ.
- Nếu cần quay lui, giữ khóa ghi, dùng Worker tương thích quyền hoặc phục hồi cặp D1/R2 vào đích riêng, đối soát thay đổi sau mốc sao lưu. Không dùng Worker cũ để phục vụ dữ liệu đã có album riêng. Xem [quy trình sao lưu và phục hồi](../../BACKUP_RESTORE.md).
- Trong đợt kiểm tra này chưa merge, deploy, chạy migration từ xa hay truy cập dữ liệu gia đình.
