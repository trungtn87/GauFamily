import { useLoaderData } from "react-router-dom";
import { ArrowRight, ChevronDown, ChevronUp } from "lucide-react";
import { groupMilestones } from "@/lib/family-timeline";
import type { Milestone } from "@/lib/family";
import { useEntryState } from "@/components/entry-state";
import { Empty, Picture } from "@/components/ui";
import Link from "@/components/link";
import "./timeline.css";

export const metadata = { title: "Dấu mốc | Gia đình Gấu" };
export default function Timeline() {
  const years = groupMilestones(useLoaderData() as Milestone[]);
  const [open, set] = useEntryState(
    "years",
    years.slice(0, 1).map((y) => y.year),
  );
  return (
    <main className="wrap narrow">
      <h1 className="wide-title">Dấu mốc</h1>
      {!years.length && (
        <Empty title="Chưa có dấu mốc">
          <Link className="primary" href="/dong-gop">
            Thêm ảnh và dấu mốc
          </Link>
        </Empty>
      )}
      {years.map((y) => {
        const expanded = open.includes(y.year);
        return (
          <section className="year" key={y.year}>
            <button
              aria-expanded={expanded}
              className="row"
              onClick={() => set(expanded ? open.filter((v) => v !== y.year) : [...open, y.year])}
            >
              <strong>{y.year}</strong>
              <small>{y.count} dấu mốc</small>
              {expanded ? <ChevronUp size={19} /> : <ChevronDown size={19} />}
            </button>
            {expanded &&
              y.months.map((month) =>
                month.events.map((m) => {
                  const href = "/ky-niem/thoi-gian/" + m.id;
                  return (
                    <article key={m.id}>
                      <time dateTime={m.event_date}>
                        {Number(m.event_date.slice(8))} tháng {month.month}
                      </time>
                      <h2>{m.title}</h2>
                      {m.cover_id && (
                        <Link className="event-cover" href={href}>
                          <Picture id={m.cover_id} alt={m.title} />
                        </Link>
                      )}
                      {m.details && <p>{m.details}</p>}
                      {m.photo_count ? (
                        <Link href={href} className="more">
                          Xem {m.photo_count} ảnh
                          <ArrowRight size={16} />
                        </Link>
                      ) : (
                        m.album_id && (
                          <Link className="more" href={"/album/" + m.album_id}>
                            Xem album liên quan
                            <ArrowRight size={16} />
                          </Link>
                        )
                      )}
                    </article>
                  );
                }),
              )}
          </section>
        );
      })}
    </main>
  );
}
