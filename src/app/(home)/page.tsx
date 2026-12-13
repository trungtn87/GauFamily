import { useLoaderData } from "react-router-dom";
import { ArrowUpRight, ChevronRight, Lock } from "lucide-react";
import { longDate, type homeData } from "@/site-data";
import { AlbumGrid } from "@/components/album-card";
import { AddPhotos, Empty, Picture } from "@/components/ui";
import Link from "@/components/link";

export default function Home() {
  const { hero, others, authorized } = useLoaderData() as ReturnType<typeof homeData> & { authorized: boolean };
  return (
    <main className="wrap">
      {hero?.cover_id ? (
        <Link className="hero" href={"/album/" + hero.id}>
          <Picture full eager id={hero.cover_id} />
          {hero.audience === "family" && (
            <span className="lock" aria-label="Gia đình">
              <Lock size={18} />
            </span>
          )}
          <div>
            <h1>{hero.title}</h1>
            <span>
              {hero.event_date && longDate(hero.event_date) + " · "}
              {hero.photo_count} ảnh
            </span>
          </div>
          <span className="go">
            <ArrowUpRight />
          </span>
        </Link>
      ) : (
        <Empty title="Chưa có ảnh nào">
          {authorized ? (
            <AddPhotos />
          ) : (
            <Link className="primary" href="/dang-nhap">
              Đăng nhập
            </Link>
          )}
        </Empty>
      )}
      {!!others.length && (
        <section>
          <div className="row home-heading">
            <h2>Album của nhà mình</h2>
            <Link href="/album">
              Xem tất cả
              <ChevronRight size={16} />
            </Link>
          </div>
          <AlbumGrid items={others} />
        </section>
      )}
    </main>
  );
}
