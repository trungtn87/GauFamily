import { useLayoutEffect, useRef, useState } from "react";
import { CalendarDays, Grid3X3, Images, MessageCircle } from "lucide-react";
import { photoHref, type PhotoView } from "@/lib/photo-navigation";
import { formatTimelineDate } from "@/lib/family-timeline";
import type { Photo, Album } from "@/lib/family";
import { useEntryState } from "./entry-state";
import { Access, Back, Empty, Picture, AddPhotos } from "./ui";
import Link from "./link";
import "./gallery.css";

export function Gallery({
  title,
  date,
  description,
  photos,
  view,
  audience,
  albumId,
}: {
  title: string;
  date: string | null;
  description: string;
  photos: Photo[];
  view: PhotoView;
  audience?: Album["audience"];
  albumId?: string | null;
}) {
  const [story, setStory] = useEntryState("story", false);
  const [expanded, setExpanded] = useEntryState("expanded", false);
  const [cut, setCut] = useState(false);
  const intro = useRef<HTMLParagraphElement>(null);
  const anchor = useRef<string | null>(null);
  const [focus, setFocus] = useEntryState("focus", "");
  const list = useRef<HTMLDivElement>(null);
  const modes = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!intro.current || expanded) return;
    const el = intro.current;
    const observer = new ResizeObserver(() => setCut(el.scrollHeight > el.clientHeight + 1));
    observer.observe(el);
    return () => observer.disconnect();
  }, [expanded, description]);
  useLayoutEffect(() => {
    if (anchor.current) {
      document.getElementById(anchor.current)?.scrollIntoView({ block: "start" });
      anchor.current = null;
    }
  }, [story]);
  useLayoutEffect(() => {
    if (focus) document.getElementById(focus)?.focus({ preventScroll: true });
  }, [focus]);
  function toggle(next: boolean) {
    if (next === story) return;
    if (list.current && list.current.getBoundingClientRect().top < 44)
      anchor.current =
        Array.from(list.current.querySelectorAll(".tile")).find(
          (el) => el.getBoundingClientRect().bottom > (modes.current?.offsetHeight || 0),
        )?.id ?? null;
    setStory(next);
  }
  const [back, label] =
    view.kind === "album"
      ? ["/album", "Tất cả album"]
      : view.kind === "place"
        ? ["/ban-do", "Bản đồ"]
        : ["/dong-thoi-gian", "Dấu mốc"];
  return (
    <main className="wrap gallery">
      <div className="row gallery-top">
        <Back fallback={back}>{label}</Back>
        {audience && <Access value={audience} />}
      </div>
      <h1>{title}</h1>
      <p className="inline">
        {date && (
          <>
            <CalendarDays size={16} />
            {formatTimelineDate(date)} ·{" "}
          </>
        )}
        {photos.length} ảnh
      </p>
      {description && (
        <>
          <p className={expanded ? "" : "clamp"} ref={intro}>
            {description}
          </p>
          {(cut || expanded) && (
            <button className="more" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
              {expanded ? "Thu gọn" : "Xem thêm"}
            </button>
          )}
        </>
      )}
      {photos.length ? (
        <>
          <div ref={modes} className="modes" role="group" aria-label="Cách xem">
            <button aria-pressed={!story} onClick={() => toggle(false)}>
              <Grid3X3 size={17} />
              Ảnh
            </button>
            <button aria-pressed={story} onClick={() => toggle(true)}>
              <Images size={17} />
              Ảnh và lời kể
            </button>
          </div>
          <div className={story ? "stories" : "photo-grid"} ref={list}>
            {photos.map((p, i) => {
              const href = photoHref(p.id, view);
              return (
                <figure key={p.id}>
                  <Link
                    id={"pic-" + p.id}
                    className="tile"
                    href={href}
                    aria-label={"Xem ảnh " + (i + 1)}
                    onClick={() => setFocus("pic-" + p.id)}
                  >
                    <Picture id={p.id} alt={p.title || p.caption || title} eager={i < 3} full={story} />
                  </Link>
                  {story && (
                    <figcaption>
                      {p.title && <h3>{p.title}</h3>}
                      {p.caption && <p>{p.caption}</p>}
                      <div className="row">
                        <small>
                          {p.uploader_name}
                          {p.taken_on && " · " + formatTimelineDate(p.taken_on)}
                        </small>
                        <Link
                          id={"chat-" + p.id}
                          href={href}
                          state={{ internal: true, comments: true }}
                          onClick={() => setFocus("chat-" + p.id)}
                        >
                          <MessageCircle size={16} />
                          Bình luận
                        </Link>
                      </div>
                    </figcaption>
                  )}
                </figure>
              );
            })}
          </div>
        </>
      ) : (
        <Empty title={audience ? "Chưa có ảnh trong album này" : "Chưa có ảnh tại đây"}>
          {albumId && (
            <Link className="secondary" href={"/album/" + albumId}>
              Xem album liên quan
            </Link>
          )}
          <AddPhotos album={audience ? view.id : undefined} />
        </Empty>
      )}
    </main>
  );
}
