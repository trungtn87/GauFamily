# Sao lưu và khôi phục

## Neon

Sử dụng libpq env do quản lý bí mật cung cấp, kết nối direct và TLS kiểm tra hostname. Tạo `pg_dump --format=custom --file=source.dump`, ghi size và SHA-256 bên ngoài repo. Kiểm tra `pg_restore --list source.dump` rồi restore vào PostgreSQL riêng. Archive gốc giữ cả object do Neon quản lý. Khi dùng PostgreSQL thuần, lưu một danh sách TOC riêng loại extension `pg_session_jwt` và schema dịch vụ `pgrst`, rồi xác minh đủ tám bảng nghiệp vụ và mọi ảnh. Khôi phục cả extension và schema dịch vụ cần môi trường Neon tương thích.

## Cloudflare

1. Đặt Worker ở chế độ chỉ đọc, chờ các request ghi đang chạy hoàn thành, ghi lại thời điểm UTC và D1 Time Travel bookmark.
2. Chạy `wrangler d1 export DB --remote --config wrangler.deployment.json --output <private-dir>/d1.sql`. Kiểm tra file dump và SHA-256. Backup cũng phải giữ bảng trạng thái upload và hàng đợi xóa.
3. Chạy `python scripts/cloudflare_data.py backup-objects <private-dir> --target staging` hoặc đích production đã duyệt. Công cụ ghi inventory R2, tải tất cả ảnh đang được tham chiếu và xác minh kích thước, MIME, SHA-256. Inventory ghi riêng các object ngoài metadata để đối soát trước khi dọn.
4. Lưu file SQL, checksum và thư mục object bên ngoài Cloudflare trong ổ mã hóa hoặc kho riêng có kiểm soát quyền.
5. Diễn tập vào một D1 và bucket mới. Đặt `GAUFAMILY_D1_ID` và `GAUFAMILY_R2_BUCKET` trỏ đến các tài nguyên diễn tập cùng tên, ví dụ `gaufamily-staging-restore`. Import D1 SQL bằng Wrangler và phục hồi các object bằng `python scripts/cloudflare_data.py restore-objects <private-dir> --target staging`. Công cụ đọc lại từng object, kiểm tra SHA-256. Chạy `PRAGMA foreign_key_check` và kiểm tra URL của ảnh công khai, ảnh ẩn, album lưu trữ. Chỉ chuyển binding sau khi có đủ bằng chứng.

D1 Free có Time Travel 7 ngày. Time Travel chỉ khôi phục database, nên vẫn phải khôi phục R2 theo mốc backup tương ứng. [Giới hạn D1](https://developers.cloudflare.com/d1/platform/limits/)

Diễn tập ngày 03/12/2026 dùng D1 và R2 riêng tên `gaufamily-staging-restore`. SQL dump SHA-256 `0d922bc55fe197bb306b37393794d1d7ce69eadfa4faff6490848a2a0c73da8f`. Toàn bộ hàng của 8 bảng khớp manifest, không có lỗi foreign key. Đã khôi phục 408/408 ảnh từ bản sao lưu ngoài Cloudflare, đọc lại SHA-256 từng ảnh. Inventory nguồn có 408 ảnh và 0 object ngoài metadata tại thời điểm sao lưu.

## Nâng cấp quyền xem và ảnh thu nhỏ

- Trước khi phát hành, tạm dừng ghi, sao lưu D1, R2 và kiểm tra khôi phục vào môi trường tách biệt. Khi nâng từ 0002, áp dụng 0003 rồi 0004 đúng một lần, kiểm tra số album công khai, trạng thái lưu trữ và khóa ngoại. Chuyển sang Worker có lọc quyền trước khi mở ghi. Không phục vụ dữ liệu có album Gia đình bằng Worker cũ.
- Bản SQL cũ phải nhập vào DB trống trước khi áp dụng các migration còn thiếu. Bản chuyển đổi từ Neon cũ dùng giá trị public cho album đã có. Bản mới phải giữ nguyên audience. Lưu cả khóa, SHA-256, kích thước hai phiên bản và hàng đợi. Tệp thu nhỏ thiếu được đọc từ bản lớn qua cùng kiểm tra quyền. Thiếu bản lớn là lỗi khôi phục.
- Nếu cần quay lui, khóa ghi và dùng bản Worker tương thích quyền hoặc phục hồi cặp D1/R2 cùng mốc vào binding riêng. Đối soát thay đổi sau mốc sao lưu trước khi chuyển lưu lượng. Kiểm tra lại bằng khách, thành viên và quản trị, gồm URL cũ và 304.
