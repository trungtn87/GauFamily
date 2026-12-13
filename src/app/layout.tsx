import { useEffect } from "react";
import { Outlet, ScrollRestoration, useLocation, useNavigation, useRevalidator } from "react-router-dom";
import { SiteNav } from "@/components/site-nav";
import Link from "@/components/link";
import "@fontsource/plus-jakarta-sans/400.css";
import "@fontsource/plus-jakarta-sans/500.css";
import "@fontsource/plus-jakarta-sans/600.css";
import "@fontsource/plus-jakarta-sans/700.css";
import "@fontsource/plus-jakarta-sans/800.css";
import "./globals.css";

export default function Layout() {
  const { pathname } = useLocation(),
    { state } = useNavigation();
  const { revalidate } = useRevalidator();
  const standalone = pathname.startsWith("/anh/") || pathname === "/dong-gop";
  useEffect(() => {
    const refresh = () => {
      if (!document.hidden) revalidate();
    };
    const restore = (e: PageTransitionEvent) => {
      if (e.persisted) refresh();
    };
    window.addEventListener("pageshow", restore);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("pageshow", restore);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [revalidate]);
  return (
    <>
      {!standalone && <SiteNav />}
      {state === "loading" && <div className="loading-bar" role="status" aria-label="Đang tải" />}
      <Outlet />
      <ScrollRestoration />
      {!standalone && (
        <footer className="footer wrap">
          <span>Gia đình Gấu</span>
          <Link href="/chinh-sach-bao-mat">Chính sách bảo mật</Link>
          <Link href="/dieu-khoan-su-dung">Điều khoản sử dụng</Link>
        </footer>
      )}
    </>
  );
}
