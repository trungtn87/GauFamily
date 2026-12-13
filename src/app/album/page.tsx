import { useLoaderData, useLocation, useNavigationType, useSearchParams } from "react-router-dom";
import { useEffect, useRef } from "react";
import { Search } from "lucide-react";
import { AlbumGrid } from "@/components/album-card";
import { AddPhotos, Empty } from "@/components/ui";
import { formatTimelineDate } from "@/lib/family-timeline";
import type { Album } from "@/lib/family";
import { searchKey } from "@/site-data";

export const metadata = { title: "Album | Gia đình Gấu" };
export default function Albums() {
  const items = useLoaderData() as Album[],
    [params, setParams] = useSearchParams();
  const q = params.get("q") || "",
    year = params.get("year") || "",
    sort = params.get("sort") || "new";
  const years = [...new Set(items.flatMap((a) => (a.event_date ? [a.event_date.slice(0, 4)] : [])))];
  const matches = items.filter(
    (a) =>
      (!year || a.event_date?.startsWith(year)) &&
      searchKey([a.title, a.description, a.event_date, formatTimelineDate(a.event_date || "")].join(" ")).includes(
        searchKey(q),
      ),
  );
  if (sort === "old") matches.reverse();
  function update(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true, preventScrollReset: true });
  }
  const input = useRef<HTMLInputElement>(null),
    location = useLocation(),
    action = useNavigationType();
  useEffect(() => {
    if (location.state?.search && action === "PUSH") input.current?.focus();
  }, [location, action]);
  return (
    <main className="wrap">
      <h1 className="wide-title">Album</h1>
      <label className="search">
        <Search size={20} />
        <input
          ref={input}
          type="search"
          placeholder="Tìm tên, lời kể hoặc ngày"
          aria-label="Tìm album"
          value={q}
          onChange={(e) => update("q", e.target.value)}
        />
      </label>
      <div className="years">
        {["", ...years].map((y) => (
          <button key={y} aria-pressed={year === y} onClick={() => update("year", y)}>
            {y || "Tất cả"}
          </button>
        ))}
      </div>
      <div className="row results">
        <h2 aria-live="polite">{matches.length} album</h2>
        <select aria-label="Sắp xếp" value={sort} onChange={(e) => update("sort", e.target.value)}>
          <option value="new">Mới nhất</option>
          <option value="old">Cũ nhất</option>
        </select>
      </div>
      {matches.length ? (
        <AlbumGrid items={matches} />
      ) : q || year ? (
        <Empty title="Không tìm thấy album">
          <button className="secondary" onClick={() => setParams({}, { replace: true })}>
            Xóa bộ lọc
          </button>
        </Empty>
      ) : (
        <Empty title="Chưa có album">
          <AddPhotos />
        </Empty>
      )}
    </main>
  );
}
