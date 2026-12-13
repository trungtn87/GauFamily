import { query } from "@/lib/db";
import { visibleRows } from "@/lib/access";
import { photoFields, photoJoins, type Photo } from "@/lib/family";
import { isUuid } from "@/lib/family-contribution";

type MemoryRow = { title: string; description: string; happened_on: string | null; album_id: string | null };

export async function memoryView(kind: string, id: string, family: boolean) {
  const isPlace = kind === "dia-diem";
  if ((!isPlace && kind !== "thoi-gian") || !isUuid(id)) return null;
  const scope = visibleRows(family);
  const [memory] = await query<MemoryRow>(
    `${scope}
    SELECT g.title,${isPlace ? "g.description,g.visited_on" : "g.details AS description,g.event_date"} AS happened_on,
      a.id AS album_id FROM ${isPlace ? "places" : "milestones"} g
      LEFT JOIN albums a ON a.id=g.album_id WHERE g.id=?1`,
    [id],
  );
  if (!memory) return null;

  const photos = await query<Photo & { album_id: string; album_title: string }>(
    `${scope}
    SELECT ${photoFields},a.id album_id,a.title album_title ${photoJoins}
    WHERE ${isPlace ? "pl" : "m"}.id=?1
    ORDER BY p.taken_on DESC,p.created_at DESC,p.id DESC`,
    [id],
  );
  return { memory, photos, isPlace, id };
}
