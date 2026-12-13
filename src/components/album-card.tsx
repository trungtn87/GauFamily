import { Lock } from "lucide-react";
import type { Album } from "@/lib/family";
import { formatTimelineDate } from "@/lib/family-timeline";
import { GauEmptyMascot } from "./gau-mascot";
import Link from "./link";
import { Picture } from "./ui";

export function AlbumGrid({ items }: { items: Album[] }) {
  return (
    <div className="album-grid">
      {items.map((a) => (
        <Link className="album-card" key={a.id} href={"/album/" + a.id}>
          <div className="cover">
            {a.cover_id ? (
              <Picture key={a.cover_id} id={a.cover_id} />
            ) : (
              <GauEmptyMascot width="60%" height="70%" />
            )}
            {a.audience === "family" && (
              <span className="lock" aria-label="Gia đình">
                <Lock size={15} />
              </span>
            )}
          </div>
          <strong>{a.title}</strong>
          <small>
            {a.photo_count} ảnh{a.event_date && " · " + formatTimelineDate(a.event_date)}
          </small>
        </Link>
      ))}
    </div>
  );
}
