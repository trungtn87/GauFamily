import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { Album } from "@/lib/family";
import type { Audience } from "@/lib/family-contribution";
import { searchKey } from "@/site-data";
import { Access, AudiencePicker, Sheet } from "./ui";

export type Destination = Pick<Album, "id" | "title" | "description" | "event_date" | "audience">;
export type Selection = { id: string; file: File; url: string; title: string; caption: string };

export function AlbumSheet({
  albums,
  current,
  date,
  choose,
  close,
}: {
  albums: Album[];
  current?: Destination;
  date: string;
  choose: (a: Destination) => void;
  close: () => void;
}) {
  const [search, setSearch] = useState(""),
    [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState<Destination>(
    current && !current.id
      ? current
      : { id: "", title: "", description: "", event_date: date, audience: "family" },
  );
  const filtered = albums.filter((a) => searchKey(a.title).includes(searchKey(search)));
  if (!creating)
    return (
      <Sheet title="Chọn album" close={close}>
        <div className="stack">
          <input
            type="search"
            placeholder="Tìm tên album"
            aria-label="Tìm tên album"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button className="secondary" onClick={() => setCreating(true)}>
            <Plus size={19} />
            {current && !current.id ? "Sửa album nháp" : "Tạo album"}
          </button>
          {filtered.map((a) => (
            <button className="choice row" key={a.id} onClick={() => choose(a)}>
              <strong>{a.title}</strong>
              <Access value={a.audience} />
            </button>
          ))}
          {!filtered.length && <p>{search ? "Không tìm thấy album" : "Chưa có album"}</p>}
        </div>
      </Sheet>
    );
  return (
    <Sheet title="Tạo album" close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          choose({ ...draft, title: draft.title.trim() });
        }}
      >
        <label className="field">
          Tên album
          <input
            required
            pattern=".*\S.*"
            maxLength={150}
            value={draft.title}
            onChange={(e) => setDraft({ ...draft, title: e.target.value })}
          />
        </label>
        <label className="field">
          Lời giới thiệu · Tùy chọn
          <textarea
            maxLength={2000}
            value={draft.description}
            onChange={(e) => setDraft({ ...draft, description: e.target.value })}
          />
        </label>
        <label className="row date">
          Ngày kỷ niệm
          <input
            type="date"
            value={draft.event_date || ""}
            onChange={(e) => setDraft({ ...draft, event_date: e.target.value })}
          />
        </label>
        <AudiencePicker
          value={draft.audience}
          onChange={(audience: Audience) => setDraft({ ...draft, audience })}
        />
        <div className="actions">
          <button className="primary">Dùng album này</button>
        </div>
      </form>
    </Sheet>
  );
}

export function Thumbnails({
  items,
  edit,
  showAll,
}: {
  items: Selection[];
  edit: (item: Selection) => void;
  showAll?: () => void;
}) {
  const more = showAll && items.length > 8;
  return (
    <div className="thumbs">
      {items.slice(0, more ? 8 : undefined).map((item, i) => (
        <button
          key={item.id}
          aria-label={more && i === 7 ? "Xem tất cả ảnh đã chọn" : "Sửa ảnh " + (i + 1)}
          onClick={() => (more && i === 7 ? showAll() : edit(item))}
        >
          <img loading="lazy" decoding="async" src={item.url} alt="" />
          {more && i === 7 && <strong>+{items.length - 7}</strong>}
        </button>
      ))}
    </div>
  );
}

export function EditPhoto({
  item,
  save,
  remove,
  close,
}: {
  item: Selection;
  save: (item: Selection) => void;
  remove: () => void;
  close: () => void;
}) {
  const [draft, set] = useState(item);
  return (
    <Sheet title="Thông tin ảnh" close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save(draft);
        }}
      >
        <img className="preview-one" src={draft.url} alt={draft.file.name} />
        <label className="field">
          Tên ảnh
          <input maxLength={150} value={draft.title} onChange={(e) => set({ ...draft, title: e.target.value })} />
        </label>
        <label className="field">
          Lời kể riêng
          <textarea
            maxLength={2000}
            value={draft.caption}
            onChange={(e) => set({ ...draft, caption: e.target.value })}
          />
        </label>
        <button
          className="inline more"
          type="button"
          onClick={() => {
            if (
              !(item.title || item.caption || draft.title || draft.caption) ||
              confirm("Bỏ ảnh và lời kể riêng?")
            )
              remove();
          }}
        >
          <Trash2 size={18} />
          Bỏ ảnh
        </button>
        <div className="actions">
          <button className="primary">Lưu</button>
          <button type="button" className="secondary" onClick={close}>
            Hủy
          </button>
        </div>
      </form>
    </Sheet>
  );
}
