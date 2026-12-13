import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, CircleCheck, Globe, ImageOff, Lock, X } from "lucide-react";
import type { Audience } from "@/lib/family-contribution";
import { GauEmptyMascot } from "./gau-mascot";
import Link from "./link";

export const audienceNames = { family: "Gia đình", public: "Công khai" };
export const audienceNotes = {
  family: "Chỉ thành viên đã duyệt và quản trị viên",
  public: "Ai cũng có thể xem ngay",
};
export function Access({ value, note = false }: { value: Audience; note?: boolean }) {
  const Icon = value === "family" ? Lock : Globe;
  return (
    <span className="access">
      <Icon size={16} />
      <span>
        <b>{audienceNames[value]}</b>
        {note && " · " + audienceNotes[value]}
      </span>
    </span>
  );
}
export function AudiencePicker({ value, onChange }: { value: string; onChange: (a: Audience) => void }) {
  return (
    <fieldset className="audiences">
      <legend>Ai có thể xem?</legend>
      {(["family", "public"] as const).map((a) => {
        const Icon = a === "family" ? Lock : Globe;
        return (
          <label key={a}>
            <input type="radio" name="audience" checked={value === a} onChange={() => onChange(a)} />
            <Icon size={21} />
            <span>
              <strong>{audienceNames[a]}</strong>
              <small>{audienceNotes[a]}</small>
            </span>
            {value === a && <CircleCheck size={20} />}
          </label>
        );
      })}
    </fieldset>
  );
}
export function Sheet({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null),
    id = useId();
  useEffect(() => {
    const sheet = ref.current!;
    sheet.showModal();
    return () => sheet.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="sheet-heading">
        <h2 id={id}>{title}</h2>
        <button className="icon" type="button" aria-label="Đóng" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function Back({ fallback = "/", children = "Quay lại" }: { fallback?: string; children?: ReactNode }) {
  const location = useLocation(),
    navigate = useNavigate();
  return (
    <button
      type="button"
      className="back"
      onClick={() => (location.state?.internal ? navigate(-1) : navigate(fallback, { replace: true }))}
    >
      <ArrowLeft size={20} />
      {children}
    </button>
  );
}
export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <section className="empty-scrapbook">
      <GauEmptyMascot width={106} height={96} />
      <h2>{title}</h2>
      {children}
    </section>
  );
}
export function Picture({
  id,
  alt = "",
  full = false,
  eager = false,
}: {
  id: string;
  alt?: string;
  full?: boolean;
  eager?: boolean;
}) {
  const [failed, setFailed] = useState("");
  if (failed === id)
    return (
      <span role="img" aria-label="Không tải được ảnh" className="missing">
        <ImageOff />
        <small>Không tải được ảnh</small>
      </span>
    );
  return (
    <img
      src={`/api/photos/${id}${full ? "" : "?size=thumb"}`}
      alt={alt}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      fetchPriority={eager ? "high" : "auto"}
      onError={() => setFailed(id)}
    />
  );
}
export function AddPhotos({ album }: { album?: string }) {
  return (
    <Link className="primary" href={album ? "/dong-gop?album=" + album : "/dong-gop"}>
      Thêm ảnh
    </Link>
  );
}
