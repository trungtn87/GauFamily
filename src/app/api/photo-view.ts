import { query } from "@/lib/db";
import { getCurrentUser } from "@/lib/user-auth";
import { isAdmin } from "@/lib/admin-auth";
import { visibleRows } from "@/lib/access";
import { photoFields, photoJoins, type Photo } from "@/lib/family";
import { isUuid } from "@/lib/family-contribution";
import { choosePhotoView, photoHref } from "@/lib/photo-navigation";

type PhotoRow = Photo & {
  album_id: string;
  album_title: string;
  place_id: string | null;
  milestone_id: string | null;
  uploaded_by: string;
};

export async function photoView(request: Request, id: string) {
  if (!isUuid(id)) return null;
  const filters = new URL(request.url).searchParams;
  const user = await getCurrentUser(request);
  const admin = isAdmin(request);
  const scope = visibleRows(admin || Boolean(user));
  const [p] = await query<PhotoRow>(
    `${scope}
    SELECT ${photoFields},a.title album_title,a.id album_id,pl.id place_id,m.id milestone_id,p.uploaded_by
    ${photoJoins} WHERE p.id=?1`,
    [id],
  );
  if (!p) return null;
  const view = choosePhotoView(filters.get("view") ?? undefined, filters.get("group") ?? undefined, {
    albumId: p.album_id,
    placeId: p.place_id,
    milestoneId: p.milestone_id,
  });
  const group = {
    album: ["album_id", "/album/", p.album_title],
    place: ["place_id", "/ky-niem/dia-diem/", p.place_title],
    milestone: ["milestone_id", "/ky-niem/thoi-gian/", p.milestone_title],
  }[view.kind];
  // Rank within the authorized group and transfer a bounded strip out of D1.
  const rows = await query<{ id: string; pos: number; total: number; current_pos: number }>(
    `${scope},
    ranked AS (
      SELECT id,row_number() OVER(ORDER BY ${view.kind === "album" ? "" : "taken_on DESC,"}created_at DESC,id DESC) pos,
        count(*) OVER() total FROM photos WHERE ${group[0]}=?1
    ), target AS (SELECT pos current_pos FROM ranked WHERE id=?2)
    SELECT ranked.*,current_pos FROM ranked CROSS JOIN target
    WHERE pos >= max(1,min(total-9,current_pos-4)) ORDER BY pos LIMIT 10`,
    [view.id, id],
  );
  if (!rows.length) return null;
  const { current_pos: position, total } = rows[0];
  const neighbor = (offset: number) => {
    const row = rows.find((item) => item.pos === position + offset);
    return row ? photoHref(row.id, view) : null;
  };
  return {
    id,
    title: p.title,
    caption: p.caption,
    canEdit: admin || user?.id === p.uploaded_by,
    canComment: Boolean(user),
    userId: user?.id || null,
    admin,
    backHref: group[1] + view.id,
    groupTitle: group[2],
    position,
    total,
    strip: rows.map(({ id }) => ({ id, href: photoHref(id, view) })),
    previousHref: neighbor(-1),
    nextHref: neighbor(1),
    uploaderName: p.uploader_name,
    takenOn: p.taken_on,
    placeTitle: p.place_title,
    milestoneTitle: p.milestone_title,
  };
}
