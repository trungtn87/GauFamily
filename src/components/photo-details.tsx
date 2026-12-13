import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Expand,
  MapPin,
  MessageCircle,
  Minimize,
  PencilLine,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { horizontalSwipe } from "@/lib/photo-navigation";
import type { photoView } from "@/app/api/photo-view";
import { longDate } from "@/site-data";
import { Picture, Sheet } from "./ui";
import Link from "./link";
import "./viewer.css";

type Detail = NonNullable<Awaited<ReturnType<typeof photoView>>>;
type Comment = { id: string; body: string; author_id: string; author_name: string; created_at: string };
const drafts = new Map<string, { body: string; request_id: string }>();

function Comments({ photo: p }: { photo: Detail }) {
  const path = "/api/photos/" + p.id + "/comments",
    key = p.userId + ":" + p.id;
  const [rows, setRows] = useState<Comment[]>([]),
    [attempt, retry] = useState(0);
  const [status, setStatus] = useState("loading"),
    [error, setError] = useState("");
  const [body, setBody] = useState(drafts.get(key)?.body || ""),
    [posting, setPosting] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch(path, { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then((data) => {
        if (!controller.signal.aborted) {
          setRows(data.comments);
          setStatus("ready");
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus("error");
      });
    return () => controller.abort();
  }, [path, attempt]);
  async function post(e: FormEvent) {
    e.preventDefault();
    if (!body.trim() || posting) return;
    setPosting(true);
    setError("");
    try {
      const r = await fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(drafts.get(key)),
      });
      if (!r.ok) throw Error();
      const { comment } = await r.json();
      setRows((list) => (list.some((row) => row.id === comment.id) ? list : [...list, comment]));
      setBody("");
      drafts.delete(key);
    } catch {
      setError("Chưa gửi được. Hãy thử lại.");
    } finally {
      setPosting(false);
    }
  }
  async function remove(id: string) {
    if (!confirm("Xóa bình luận này?")) return;
    try {
      const r = await fetch(path + "/" + id, { method: "DELETE" });
      if (!r.ok) throw Error();
      setRows((list) => list.filter((c) => c.id !== id));
    } catch {
      setError("Không xóa được bình luận.");
    }
  }
  return (
    <div className="chat">
      <div className="messages" aria-live="polite">
        {status === "loading" ? (
          <p>Đang tải bình luận…</p>
        ) : status === "error" ? (
          <button className="secondary" onClick={() => retry((n) => n + 1)}>
            Thử lại
          </button>
        ) : rows.length ? (
          <strong>{rows.length} bình luận</strong>
        ) : (
          <p>Chưa có bình luận.</p>
        )}
        {rows.map((c) => (
          <article key={c.id}>
            <b>{c.author_name.slice(0, 1)}</b>
            <div>
              <strong>{c.author_name}</strong>{" "}
              <time>
                {new Date(c.created_at).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}
              </time>
              <p>{c.body}</p>
            </div>
            {(p.admin || p.userId === c.author_id) && (
              <button className="icon" aria-label="Xóa bình luận" onClick={() => remove(c.id)}>
                <Trash2 size={17} />
              </button>
            )}
          </article>
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
      {p.canComment ? (
        <form onSubmit={post} className="compose">
          <textarea
            aria-label="Viết bình luận"
            placeholder="Viết bình luận…"
            maxLength={2000}
            rows={1}
            value={body}
            disabled={posting}
            onChange={(e) => {
              setBody(e.target.value);
              drafts.set(key, { body: e.target.value, request_id: crypto.randomUUID() });
            }}
          />
          <button
            className="icon"
            aria-label="Gửi bình luận"
            disabled={posting || !body.trim() || status !== "ready"}
          >
            {posting ? "…" : <Send size={20} />}
          </button>
        </form>
      ) : (
        <Link
          className="back"
          href={"/dang-nhap?returnTo=" + encodeURIComponent(location.pathname + location.search)}
        >
          Đăng nhập để bình luận
        </Link>
      )}
    </div>
  );
}

export function PhotoDetails(p: Detail) {
  const navigate = useNavigate(),
    location = useLocation();
  const [wide, setWide] = useState(() => matchMedia("(min-width:1024px)").matches);
  const [panel, setPanel] = useState(location.state?.comments ? "comments" : "");
  const [expanded, setExpanded] = useState(Boolean(location.state?.expanded)),
    [hidden, setHidden] = useState(false);
  const [saved, setSaved] = useState({ title: p.title, caption: p.caption }),
    [draft, setDraft] = useState(saved);
  const [saving, setSaving] = useState(false),
    [error, setError] = useState("");
  const touch = useRef<{ x: number; y: number } | null>(null),
    strip = useRef<HTMLDivElement>(null);
  const close = useCallback(
    () => (location.state?.internal ? navigate(-1) : navigate(p.backHref, { replace: true })),
    [navigate, location.state, p.backHref],
  );
  const go = useCallback(
    (href: string | null) => {
      if (href) navigate(href, { replace: true, state: { internal: location.state?.internal, expanded } });
    },
    [navigate, location.state, expanded],
  );
  const modal = (p.canEdit && panel === "edit") || (!wide && panel === "comments");
  useEffect(() => {
    const media = matchMedia("(min-width:1024px)");
    const resize = () => setWide(media.matches);
    media.addEventListener("change", resize);
    return () => media.removeEventListener("change", resize);
  }, []);
  useEffect(() => {
    if (modal) return;
    const key = (e: KeyboardEvent) => {
      if (
        e.altKey ||
        e.metaKey ||
        e.shiftKey ||
        e.ctrlKey ||
        (e.target as HTMLElement)?.closest?.("input,textarea,select,[contenteditable]")
      )
        return;
      if (e.key === "Escape") {
        if (hidden) setHidden(false);
        else if (expanded) setExpanded(false);
        else close();
      }
      if (e.key === "ArrowRight") go(p.nextHref);
      if (e.key === "ArrowLeft") go(p.previousHref);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [modal, go, close, p.nextHref, p.previousHref, hidden, expanded]);
  useEffect(() => {
    const el = strip.current?.querySelector<HTMLElement>("[aria-current]");
    if (el && strip.current)
      strip.current.scrollLeft = el.offsetLeft - strip.current.clientWidth / 2 + el.offsetWidth / 2;
  }, [p.id, wide, expanded, hidden]);
  async function save(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const r = await fetch("/api/photos/" + p.id + "/details", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft),
      });
      if (!r.ok) throw Error();
      const { title, caption } = await r.json();
      setSaved({ title, caption });
      setPanel("");
    } catch {
      setError("Không lưu được. Vui lòng thử lại.");
    } finally {
      setSaving(false);
    }
  }
  const immersive = expanded || hidden;
  return (
    <div className={"viewer" + (immersive ? " immersive" : "")}>
      {!hidden && (
        <header>
          <button onClick={close} aria-label="Quay lại">
            <ArrowLeft size={21} />
            <strong>{p.groupTitle}</strong>
          </button>
          <b aria-live="polite">
            {p.position} / {p.total}
          </b>
          <div>
            <button
              className="icon"
              aria-label={expanded ? "Thu nhỏ" : "Mở rộng"}
              onClick={() => setExpanded(!expanded)}
            >
              {expanded ? <Minimize /> : <Expand />}
            </button>
            {wide && (
              <button className="icon" aria-label="Đóng trình xem" onClick={close}>
                <X />
              </button>
            )}
          </div>
        </header>
      )}
      <div className="stage">
        <button
          className="canvas"
          aria-label="Ẩn hoặc hiện điều khiển"
          onClick={() => setHidden(!hidden)}
          onTouchStart={(e) => {
            const point = e.touches[0];
            touch.current = e.touches.length === 1 ? { x: point.clientX, y: point.clientY } : null;
          }}
          onTouchCancel={() => (touch.current = null)}
          onTouchEnd={(e) => {
            const start = touch.current;
            touch.current = null;
            if (
              !start ||
              modal ||
              document.activeElement?.matches("input,textarea,select") ||
              (window.visualViewport?.scale ?? 1) > 1 ||
              e.touches.length
            )
              return;
            const end = e.changedTouches[0],
              direction = horizontalSwipe(start, { x: end.clientX, y: end.clientY });
            if (direction) go(direction === "next" ? p.nextHref : p.previousHref);
          }}
        >
          <Picture full eager id={p.id} alt={saved.title || saved.caption || "Ảnh kỷ niệm"} />
        </button>
        {!hidden && p.previousHref && (
          <button className="step prev" aria-label="Xem ảnh trước" onClick={() => go(p.previousHref)}>
            <ChevronLeft />
          </button>
        )}
        {!hidden && p.nextHref && (
          <button className="step next" aria-label="Xem ảnh tiếp theo" onClick={() => go(p.nextHref)}>
            <ChevronRight />
          </button>
        )}
      </div>
      {!immersive && (
        <>
          <div className="strip" ref={strip}>
            {p.strip.map((item) => (
              <button
                key={item.id}
                aria-current={item.id === p.id || undefined}
                aria-label={
                  "Xem ảnh " + (p.position + p.strip.indexOf(item) - p.strip.findIndex((i) => i.id === p.id))
                }
                onClick={() => go(item.href)}
              >
                <Picture id={item.id} />
              </button>
            ))}
          </div>
          <aside>
            <div className="details">
              <small>
                {p.uploaderName}
                {p.takenOn && " · " + longDate(p.takenOn)}
              </small>
              <h1>{saved.title || saved.caption || "Ảnh kỷ niệm"}</h1>
              {saved.title && saved.caption && <p>{saved.caption}</p>}
              {(p.placeTitle || p.milestoneTitle) && (
                <small className="inline">
                  <MapPin size={16} />
                  {[p.placeTitle, p.milestoneTitle].filter(Boolean).join(" · ")}
                </small>
              )}
              <div className="row">
                {!wide && (
                  <button onClick={() => setPanel("comments")}>
                    <MessageCircle size={20} />
                    Bình luận
                  </button>
                )}
                {p.canEdit && (
                  <button
                    onClick={() => {
                      setDraft(saved);
                      setError("");
                      setPanel("edit");
                    }}
                  >
                    <PencilLine size={18} />
                    Sửa thông tin
                  </button>
                )}
              </div>
            </div>
            {wide && (
              <>
                <h2>Bình luận</h2>
                <Comments photo={p} />
              </>
            )}
          </aside>
        </>
      )}
      {panel === "comments" && !wide && (
        <Sheet title="Bình luận" close={() => setPanel("")}>
          <Comments photo={p} />
        </Sheet>
      )}
      {panel === "edit" && p.canEdit && (
        <Sheet title="Sửa thông tin" close={() => !saving && setPanel("")}>
          <form onSubmit={save}>
            <label className="field">
              Tên ảnh
              <input
                maxLength={150}
                value={draft.title}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
              />
            </label>
            <label className="field">
              Lời kể
              <textarea
                maxLength={2000}
                value={draft.caption}
                onChange={(e) => setDraft({ ...draft, caption: e.target.value })}
              />
            </label>
            {error && <p role="alert">{error}</p>}
            <button disabled={saving} className="primary">
              {saving ? "Đang lưu…" : "Lưu"}
            </button>
            <button disabled={saving} type="button" className="secondary" onClick={() => setPanel("")}>
              Hủy
            </button>
          </form>
        </Sheet>
      )}
    </div>
  );
}
