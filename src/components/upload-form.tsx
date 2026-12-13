import { lazy, Suspense, useEffect, useRef, useState, type ChangeEvent } from "react";
import { useLocation, useNavigate, useBlocker, useBeforeUnload, useRevalidator } from "react-router-dom";
import {
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Images,
  MapPin,
  PencilLine,
  Plus,
  RefreshCw,
  X,
} from "lucide-react";
import type { Album, Place, Milestone } from "@/lib/family";
import { PHOTO_MAX_BYTES } from "@/lib/photo-webp";
import { preparePhoto } from "@/lib/prepare-photo";
import type { MemoryPin } from "./contribution-pin-picker";
import { AlbumSheet, EditPhoto, Thumbnails, type Destination, type Selection } from "./upload-sheets";
import { Access, audienceNames, Picture, Sheet } from "./ui";
import Link from "./link";
import "./upload.css";

const Picker = lazy(() => import("./contribution-pin-picker").then((m) => ({ default: m.ContributionPinPicker })));
const gone = "Album này không còn khả dụng. Hãy chọn album khác.";
const changed = "Quyền xem đã thay đổi. Hãy chọn lại album để xác nhận.";
const today = () => {
  const d = new Date();
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join(
    "-",
  );
};
const relation = (id: string, fields: object) =>
  id === "new" ? { mode: "new", ...fields } : id ? { mode: "existing", id } : { mode: "none" };

export function UploadHeader({ result = false }) {
  const location = useLocation(),
    navigate = useNavigate();
  return (
    <div className="upload-head">
      <button
        className="icon"
        aria-label="Đóng trang thêm ảnh"
        onClick={() => (location.state?.internal ? navigate(-1) : navigate("/", { replace: true }))}
      >
        <X />
      </button>
      <h1>{result ? "Kết quả đăng ảnh" : "Thêm ảnh"}</h1>
    </div>
  );
}

type Phase = "select" | "preparing" | "sending" | "partial" | "done";
type Uploaded = Record<string, string>;
type Props = {
  albums: Album[];
  places: Place[];
  milestones: Milestone[];
  selected: string | null;
  reset: () => void;
};

export function UploadForm({ albums, places, milestones, selected, reset }: Props) {
  const { revalidate } = useRevalidator();
  const cancelled = useRef(false);
  const [confirmAlbum, setConfirmAlbum] = useState<Destination>();
  const [album, setAlbum] = useState<Destination | undefined>(() => albums.find((a) => a.id === selected));
  const [items, setItems] = useState<Selection[]>([]),
    [date, setDate] = useState(today),
    [caption, setCaption] = useState("");
  const [place, setPlace] = useState(""),
    [event, setEvent] = useState(""),
    [pin, setPin] = useState<MemoryPin | null>(null);
  const [placeName, setPlaceName] = useState(""),
    [eventName, setEventName] = useState(""),
    [details, setDetails] = useState("");
  const [sheet, setSheet] = useState(""),
    [edit, setEdit] = useState<Selection | null>(null);
  const [message, setMessage] = useState(selected && !album ? gone : ""),
    [phase, setPhase] = useState<Phase>("select");
  const [processed, setProcessed] = useState(0),
    [saved, setSaved] = useState<Uploaded>({}),
    [failures, setFailures] = useState<Uploaded>({});
  const [albumId, setAlbumId] = useState("");
  const input = useRef<HTMLInputElement>(null),
    extra = useRef<HTMLDetailsElement>(null);
  const urls = useRef(new Set<string>()),
    bytes = useRef(new Map<string, Awaited<ReturnType<typeof preparePhoto>>>());
  const request = useRef<{ id: string; payload: string } | null>(null),
    inFlight = useRef(false);
  const total = items.length,
    count = Object.keys(saved).length,
    done = phase === "done",
    partial = phase === "partial";
  const busy = phase === "preparing" || phase === "sending";
  const dirty = !done && Boolean(total || caption || place || event || (album && !album.id));
  const blocker = useBlocker(dirty);
  useBeforeUnload((e) => {
    if (dirty) {
      e.preventDefault();
      e.returnValue = true;
    }
  });
  useEffect(() => {
    const active = urls.current;
    cancelled.current = false;
    return () => {
      cancelled.current = true;
      active.forEach((url) => URL.revokeObjectURL(url));
    };
  }, []);
  function add(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (!files.length) return;
    let invalid = 0,
      large = 0,
      overflow = 0;
    const next = [...items];
    for (const file of files) {
      if (!file.size || !["image/jpeg", "image/png", "image/avif", "image/webp"].includes(file.type)) {
        invalid++;
        continue;
      }
      if (file.size > PHOTO_MAX_BYTES) {
        large++;
        continue;
      }
      if (next.length >= 100) {
        overflow++;
        continue;
      }
      const url = URL.createObjectURL(file);
      urls.current.add(url);
      next.push({ id: crypto.randomUUID(), url, file, title: "", caption: "" });
    }
    setItems(next);
    setMessage(
      [
        invalid && `Bỏ qua ${invalid} tệp không hợp lệ`,
        large && `Bỏ qua ${large} tệp quá 20 MiB`,
        overflow && `Bỏ qua ${overflow} ảnh vượt giới hạn 100 ảnh`,
      ]
        .filter(Boolean)
        .join(". "),
    );
  }
  function invalid(field: string, text: string) {
    setMessage(text);
    if (extra.current && field !== "date") extra.current.open = true;
    requestAnimationFrame(() => document.getElementById(field)?.focus());
  }
  async function send() {
    if (!album || !total || inFlight.current) return;
    if (!date) return invalid("date", "Hãy chọn ngày chụp.");
    if (place === "new" && !placeName.trim()) return invalid("placeName", "Hãy nhập tên địa điểm.");
    if (place === "new" && !pin) return invalid("pin", "Hãy chọn ghim trên bản đồ.");
    if (event === "new" && !eventName.trim()) return invalid("eventName", "Hãy nhập tên dấu mốc.");
    inFlight.current = true;
    setMessage("");
    setPhase("preparing");
    let target = albumId;
    try {
      if (album.id || target) {
        const check = await fetch("/api/view/albums/" + (target || album.id));
        if (check.status === 404) {
          if (!target) setAlbum(undefined);
          revalidate();
          throw Error(gone);
        }
        if (!check.ok) throw Error("Không kiểm tra được quyền xem. Hãy thử lại.");
        const current = await check.json();
        if (current.audience !== album.audience) {
          if (!target) {
            setAlbum(undefined);
            revalidate();
          } else setConfirmAlbum(current);
          throw Error(changed);
        }
      }
      if (!target) {
        if (cancelled.current) return;
        const payload = JSON.stringify({
          album: album.id
            ? { mode: "existing", id: album.id, audience: album.audience }
            : { ...album, mode: "new" },
          place: relation(place, { title: placeName, ...pin, visited_on: date }),
          milestone: relation(event, { title: eventName, details, event_date: date }),
        });
        if (request.current?.payload !== payload) request.current = { id: crypto.randomUUID(), payload };
        const r = await fetch("/api/family/contributions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...JSON.parse(payload), request_id: request.current.id }),
        });
        const data = await r.json();
        if (!r.ok) {
          if (r.status === 409 || r.status === 404) {
            setAlbum(undefined);
            revalidate();
          }
          throw Error(data.error || "Chưa lưu được thông tin. Hãy thử lại.");
        }
        target = data.album_id;
        setAlbumId(target);
      }
      setPhase("sending");
      setProcessed(count);
      setFailures({});
      const result = { ...saved },
        errors: Uploaded = {};
      for (const item of items) {
        if (cancelled.current) return;
        if (saved[item.id]) continue;
        try {
          const encoded = bytes.current.get(item.id) ?? (await preparePhoto(item.file));
          if (cancelled.current) return;
          bytes.current.set(item.id, encoded);
          const body = new FormData();
          body.set("image", encoded.image, "photo.webp");
          body.set("thumb", encoded.thumb, "small.webp");
          for (const [k, v] of Object.entries({
            upload_id: item.id,
            album_id: target,
            batch_id: request.current!.id,
            taken_on: date,
            title: item.title,
            caption: item.caption.trim() || caption,
          }))
            body.set(k, v);
          const r = await fetch("/api/photos", { method: "POST", body });
          const data = await r.json();
          if (!r.ok || !data.id) throw Error(data.error || "Máy chủ chưa phản hồi.");
          result[item.id] = data.id;
          setSaved({ ...result });
          bytes.current.delete(item.id);
        } catch (e) {
          errors[item.id] =
            e instanceof DOMException
              ? "Không đọc được ảnh. Hãy chọn tệp khác ở lượt mới."
              : e instanceof TypeError
                ? "Mất kết nối khi gửi."
                : e instanceof Error
                  ? e.message
                  : "Không gửi được.";
        } finally {
          setProcessed((n) => n + 1);
        }
      }
      if (cancelled.current) return;
      setFailures(errors);
      setPhase(Object.keys(errors).length ? "partial" : "done");
      window.scrollTo(0, 0);
    } catch (e) {
      setMessage(
        e instanceof TypeError
          ? "Mất kết nối. Hãy thử lại."
          : e instanceof Error
            ? e.message
            : "Chưa thể đăng ảnh.",
      );
      setPhase(target ? "partial" : "select");
      window.scrollTo(0, 0);
    } finally {
      inFlight.current = false;
    }
  }
  async function acceptChange(next: Destination) {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const r = await fetch("/api/family/contributions", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ request_id: request.current?.id, album_id: albumId, audience: next.audience }),
      });
      if (!r.ok) throw Error();
      setAlbum(next);
      setMessage("");
    } catch {
      setMessage("Không thể xác nhận quyền xem. Vui lòng thử lại.");
    } finally {
      setConfirmAlbum(undefined);
      inFlight.current = false;
    }
  }
  const posts = items.map((item) => saved[item.id]).filter(Boolean);
  return (
    <>
      <UploadHeader result={partial} />
      {done && album ? (
        <section className="success">
          <div className="prints">
            {posts.slice(0, 3).map((id) => (
              <div key={id}>
                <Picture id={id} />
              </div>
            ))}
          </div>
          <Check size={48} />
          <h2 role="status">Đã đăng đủ {count} ảnh</h2>
          <p>
            {album.title} · {audienceNames[album.audience]}
          </p>
          <Link className="primary" href={"/album/" + albumId} replace>
            Xem album
          </Link>
          <button className="secondary" onClick={reset}>
            <Plus />
            Đăng lượt khác
          </button>
        </section>
      ) : (
        <>
          {phase === "select" ? (
            <>
              <input
                hidden
                ref={input}
                type="file"
                multiple
                accept="image/jpeg,image/png,image/webp,image/avif"
                aria-label="Chọn tệp ảnh"
                onChange={add}
              />
              {total ? (
                <>
                  <div className="row count">
                    <h2>Đã chọn {total} ảnh</h2>
                    <button onClick={() => input.current?.click()}>
                      <Plus size={18} />
                      Chọn thêm
                    </button>
                  </div>
                  <Thumbnails items={items} edit={setEdit} showAll={() => setSheet("all")} />
                  <small className="inline tip">
                    <PencilLine size={15} />
                    Chạm vào ảnh để viết lời kể hoặc bỏ ảnh.
                  </small>
                </>
              ) : (
                <>
                  <button className="choose" onClick={() => input.current?.click()}>
                    <Images size={32} />
                    Chọn ảnh
                  </button>
                  <small className="tip">Tối đa 100 ảnh JPEG, PNG, WebP hoặc AVIF · 20 MiB mỗi ảnh</small>
                </>
              )}
              {message && (
                <p className="notice" role="alert">
                  {message}
                </p>
              )}
              <button className="upload-line" onClick={() => setSheet("album")}>
                <Images size={21} />
                Album<strong>{album?.title || "Chọn album"}</strong>
                <ChevronRight size={18} />
              </button>
              <label className="upload-line date">
                <CalendarDays size={21} />
                Ngày chụp
                <input id="date" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
              </label>
              <textarea
                aria-label="Lời kể chung"
                maxLength={2000}
                placeholder="Viết vài dòng về những bức ảnh này…"
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
              />
              <details ref={extra}>
                <summary className="upload-line">
                  <MapPin size={21} />
                  Thêm địa điểm, dấu mốc
                  <ChevronDown size={19} />
                </summary>
                <div className="stack">
                  <label className="field">
                    Địa điểm
                    <select value={place} onChange={(e) => setPlace(e.target.value)}>
                      <option value="">Bỏ qua</option>
                      <option value="new">Tạo địa điểm</option>
                      {places.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  {place === "new" && (
                    <>
                      <label className="field">
                        Tên địa điểm
                        <input
                          id="placeName"
                          value={placeName}
                          maxLength={150}
                          onChange={(e) => setPlaceName(e.target.value)}
                        />
                      </label>
                      <div id="pin" tabIndex={-1}>
                        <Suspense fallback={<p>Đang tải bản đồ…</p>}>
                          <Picker value={pin} onChange={setPin} />
                        </Suspense>
                      </div>
                    </>
                  )}
                  <label className="field">
                    Dấu mốc
                    <select value={event} onChange={(e) => setEvent(e.target.value)}>
                      <option value="">Bỏ qua</option>
                      <option value="new">Tạo dấu mốc</option>
                      {milestones.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  {event === "new" && (
                    <>
                      <label className="field">
                        Tên dấu mốc
                        <input
                          id="eventName"
                          value={eventName}
                          maxLength={150}
                          onChange={(e) => setEventName(e.target.value)}
                        />
                      </label>
                      <label className="field">
                        Lời kể về dấu mốc
                        <textarea value={details} maxLength={4000} onChange={(e) => setDetails(e.target.value)} />
                      </label>
                    </>
                  )}
                </div>
              </details>
            </>
          ) : (
            <section className="progress" aria-live="polite">
              <p className="inline">
                <Images size={18} />
                {album?.title}
              </p>
              <h2>{phase === "preparing" ? "Đang chuẩn bị…" : `Đã đăng ${count}/${total} ảnh`}</h2>
              <progress value={count} max={total} />
              {phase === "sending" && (
                <p>
                  Đã xử lý {processed}/{total} ảnh
                </p>
              )}
              {partial && (
                <>
                  <p>Còn {total - count} ảnh chưa gửi được. Bạn chỉ cần thử lại những ảnh này.</p>
                  {items.map(
                    (item, i) =>
                      failures[item.id] && (
                        <article key={item.id}>
                          <img src={item.url} alt="" loading="lazy" />
                          <div>
                            <strong>Ảnh {i + 1}</strong>
                            <small>{failures[item.id]}</small>
                          </div>
                          <CircleAlert size={20} />
                        </article>
                      ),
                  )}
                  {count > 0 && (
                    <button className="inline more" onClick={() => setSheet("saved")}>
                      <Images size={20} />
                      Xem {count} ảnh đã đăng
                      <ChevronRight size={18} />
                    </button>
                  )}
                  {message && <p role="alert">{message}</p>}
                  <button className="more" onClick={() => setSheet("finish")}>
                    Kết thúc lượt này
                  </button>
                </>
              )}
            </section>
          )}
          <div className="send-bar">
            <div className="wrap narrow">
              {album ? <Access note value={album.audience} /> : <small>Hãy chọn hoặc tạo album để đăng ảnh</small>}
              <button className="primary" disabled={!album || busy || !total} onClick={send}>
                {busy ? (
                  "Đang đăng ảnh…"
                ) : partial ? (
                  <>
                    <RefreshCw size={19} />
                    Thử lại {total - count} ảnh
                  </>
                ) : total ? (
                  `Đăng ${total} ảnh`
                ) : (
                  "Chọn ảnh để đăng"
                )}
              </button>
            </div>
          </div>
        </>
      )}
      {sheet === "album" && (
        <AlbumSheet
          date={date}
          albums={albums}
          current={album}
          choose={(a) => {
            setAlbum(a);
            setMessage("");
            setSheet("");
          }}
          close={() => setSheet("")}
        />
      )}
      {sheet === "all" && !edit && (
        <Sheet title={`Đã chọn ${total} ảnh`} close={() => setSheet("")}>
          <Thumbnails items={items} edit={setEdit} />
        </Sheet>
      )}
      {sheet === "finish" && (
        <Sheet title="Kết thúc lượt đăng?" close={() => setSheet("")}>
          <div className="stack">
            <p>
              {count > 0 && <>Giữ nguyên {count} ảnh đã đăng. </>}Bỏ {total - count} ảnh chưa gửi và lời kể của các
              ảnh đó để chọn lại ở lượt mới.
            </p>
            <button className="primary" onClick={reset}>
              Kết thúc và chọn lại
            </button>
            <button className="secondary" onClick={() => setSheet("")}>
              Ở lại
            </button>
          </div>
        </Sheet>
      )}
      {sheet === "saved" && (
        <Sheet title="Ảnh đã đăng" close={() => setSheet("")}>
          <div className="stack">
            {posts.map((id) => (
              <Picture key={id} id={id} full />
            ))}
          </div>
        </Sheet>
      )}
      {edit && (
        <EditPhoto
          item={edit}
          close={() => setEdit(null)}
          save={(next) => {
            setItems(items.map((i) => (i.id === next.id ? next : i)));
            setEdit(null);
          }}
          remove={() => {
            URL.revokeObjectURL(edit.url);
            urls.current.delete(edit.url);
            setItems(items.filter((i) => i.id !== edit.id));
            setEdit(null);
            if (total === 1) setSheet("");
          }}
        />
      )}
      {confirmAlbum && (
        <Sheet title="Quyền xem đã thay đổi" close={() => setConfirmAlbum(undefined)}>
          <div className="stack">
            <strong>{confirmAlbum.title}</strong>
            <Access value={confirmAlbum.audience} note />
            <p>Ảnh còn lại sẽ hiển thị theo quyền mới khi bạn thử lại.</p>
            <button className="primary" onClick={() => acceptChange(confirmAlbum)}>
              Xác nhận quyền mới
            </button>
            <button className="secondary" onClick={() => setConfirmAlbum(undefined)}>
              Hủy
            </button>
          </div>
        </Sheet>
      )}
      {blocker.state === "blocked" && (
        <Sheet title="Rời lượt đăng?" close={() => blocker.reset()}>
          <div className="stack">
            <p>Ảnh đã đăng vẫn được giữ. Bạn sẽ mất những ảnh và lời kể chưa gửi.</p>
            <button className="primary" onClick={() => blocker.reset()}>
              Ở lại
            </button>
            <button className="secondary" onClick={() => blocker.proceed()}>
              Rời trang
            </button>
          </div>
        </Sheet>
      )}
    </>
  );
}
