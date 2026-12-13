import { useLoaderData } from "react-router-dom";
import { ArrowLeft, BookOpen, ChevronRight, CircleCheck, Plus, ShieldCheck } from "lucide-react";
import type { SessionUser } from "@/lib/user-auth";
import { GauLogoMark } from "@/components/gau-mascot";
import Link from "@/components/link";
import { LogoutButton } from "@/components/logout-button";
import { useNavigate, useLocation } from "react-router-dom";

export const metadata = { title: "Tài khoản | Gia đình Gấu" };
export default function Account() {
  const { user } = useLoaderData() as { user: SessionUser | null };
  const navigate = useNavigate(),
    location = useLocation();
  return (
    <main className="wrap narrow profile">
      <div className="row">
        <button
          className="icon"
          aria-label="Quay lại"
          onClick={() => (location.state?.internal ? navigate(-1) : navigate("/"))}
        >
          <ArrowLeft size={21} />
        </button>
        <h1>Tài khoản</h1>
      </div>
      <GauLogoMark size={108} />
      {user ? (
        <>
          <h2>{user.name}</h2>
          <p>{user.email}</p>
          <strong className="inline">
            <CircleCheck size={18} />
            Thành viên đã được duyệt
          </strong>
          <Link className="primary" href="/dong-gop">
            <Plus size={21} />
            Thêm ảnh
          </Link>
        </>
      ) : (
        <>
          <h2>Gia đình Gấu</h2>
          <p>Đăng nhập bằng tài khoản đã được duyệt để xem album Gia đình và thêm ảnh.</p>
          <Link className="primary" href="/dang-nhap?returnTo=%2Ftai-khoan">
            Đăng nhập Google
          </Link>
        </>
      )}
      <Link className="profile-item" href="/chinh-sach-bao-mat">
        <ShieldCheck size={20} />
        Chính sách bảo mật
        <ChevronRight />
      </Link>
      <Link className="profile-item" href="/dieu-khoan-su-dung">
        <BookOpen size={20} />
        Điều khoản sử dụng
        <ChevronRight />
      </Link>
      {user && <LogoutButton />}
    </main>
  );
}
