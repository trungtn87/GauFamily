import { safeReturnTo } from "@/lib/google-auth";
import Link from "@/components/link";
import { useSearchParams } from "react-router-dom";
import { GauEmptyMascot } from "@/components/gau-mascot";

export const metadata = { title: "Đăng nhập | Gia đình Gấu" };

export default function Login() {
  const [params] = useSearchParams();
  const target = safeReturnTo(params.get("returnTo"));
  const error = params.get("error");
  const messages: Record<string, string> = {
    pending:
      "Tài khoản Google của bạn đã được ghi nhận và đang chờ Admin duyệt. Sau khi được duyệt, hãy đăng nhập lại.",
    rejected: "Yêu cầu tham gia đã bị từ chối. Vui lòng liên hệ quản trị viên gia đình.",
    blocked: "Tài khoản đã bị khóa. Vui lòng liên hệ quản trị viên gia đình.",
    auth_failed: "Không thể hoàn tất đăng nhập do sự cố hệ thống. Vui lòng thử lại.",
    invalid_state: "Phiên Google đã hết hạn hoặc cookie bị chặn. Vui lòng thử lại trong cùng trình duyệt.",
    not_configured: "Hệ thống đăng nhập chưa được cấu hình đầy đủ. Vui lòng báo quản trị viên.",
    token_exchange_failed: "Google không thể trao đổi mã đăng nhập. Vui lòng thử lại.",
    missing_identity: "Google không trả về thông tin định danh. Vui lòng thử lại.",
    invalid_identity: "Không thể xác minh tài khoản Google. Vui lòng thử lại.",
    invalid_callback: "Đường dẫn đăng nhập không hợp lệ. Vui lòng bắt đầu lại.",
    account_failed: "Không thể lưu tài khoản vào cơ sở dữ liệu. Vui lòng báo quản trị viên.",
    cancelled: "Bạn đã hủy đăng nhập Google.",
  };
  return (
    <main className="wrap narrow">
      <div className="panel account-panel">
        <div className="account-header">
          <GauEmptyMascot width={88} height={80} />
          <div>
            <h1>Đăng nhập Gia đình Gấu</h1>
          </div>
        </div>
        <p>
          Thành viên được duyệt có thể xem album Gia đình, thêm ảnh và bình luận. Ai cũng có thể xem album Công
          khai.
        </p>
        {error && (
          <p role="status" className="status">
            {messages[error] || "Không thể đăng nhập. Vui lòng thử lại."}
          </p>
        )}
        <div className="empty-actions">
          <a className="primary" href={"/api/auth/google/start?returnTo=" + encodeURIComponent(target)}>
            Tiếp tục với Google
          </a>
          <Link className="secondary" href={target}>
            Quay lại
          </Link>
        </div>
      </div>
    </main>
  );
}
