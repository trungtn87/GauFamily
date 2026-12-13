import { useLocation } from "react-router-dom";
import { CircleUserRound, House, Images, Map as MapIcon, Milestone, Plus, Search } from "lucide-react";
import { GauLogoMark } from "./gau-mascot";
import Link from "./link";

const links = [
  ["/", "Nhà mình", House],
  ["/album", "Album", Images],
  ["/dong-gop", "Thêm ảnh", Plus],
  ["/ban-do", "Bản đồ", MapIcon],
  ["/dong-thoi-gian", "Dấu mốc", Milestone],
] as const;

export function SiteNav() {
  const { pathname: path } = useLocation();
  const target = path.startsWith("/album/") ? "/dong-gop?album=" + path.slice(7) : "/dong-gop";
  const section = path.startsWith("/ky-niem/dia-diem/")
    ? "/ban-do"
    : path.startsWith("/ky-niem/")
      ? "/dong-thoi-gian"
      : path.startsWith("/album/")
        ? "/album"
        : path;
  const heading = links.find(([href]) => href === path)?.[1];
  const account = (
    <Link className="icon" href="/tai-khoan" aria-label="Tài khoản">
      <CircleUserRound size={25} />
    </Link>
  );
  const search = (
    <Link className="icon" href="/album" state={{ internal: true, search: true }} aria-label="Tìm album">
      <Search size={23} />
    </Link>
  );
  const brand = (
    <Link className="brand" href="/">
      <GauLogoMark size={42} />
      <span>
        Gia đình <b>Gấu</b>
      </span>
    </Link>
  );
  function menu(mobile: boolean) {
    return links.map(([href, label, Icon]) =>
      href === "/dong-gop" && !mobile ? null : (
        <Link
          key={href}
          href={href === "/dong-gop" ? target : href}
          aria-current={section === href ? "page" : undefined}
        >
          {mobile && (
            <span>
              <Icon size={21} />
            </span>
          )}
          {label}
        </Link>
      ),
    );
  }
  return (
    <>
      <header className="desktop-head">
        <div className="wrap">
          {brand}
          <nav aria-label="Điều hướng chính">{menu(false)}</nav>
          {search}
          <Link className="primary" href={target}>
            <Plus size={20} /> Thêm ảnh
          </Link>
          {account}
        </div>
      </header>
      {heading && (
        <header className="phone-head wrap">
          {path === "/" ? (
            <>
              {brand}
              {search}
            </>
          ) : (
            <h1>{heading}</h1>
          )}
          {account}
        </header>
      )}
      <nav className="bottom" aria-label="Điều hướng di động">
        {menu(true)}
      </nav>
    </>
  );
}
