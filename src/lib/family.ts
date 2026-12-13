import { visibleRows } from "./access";
import { query } from "@/lib/db";

export type Album = {
  audience: "public" | "family";
  id: string;
  title: string;
  description: string;
  event_date: string | null;
  cover_id: string | null;
  photo_count: number;
};
export type Place = {
  id: string;
  title: string;
  latitude: number;
  longitude: number;
  visited_on: string | null;
  album_id: string | null;
  albums: { id: string; title: string }[];
  album_ids: string[];
  photo_ids: string[];
  photo_count: number;
  category: string;
  kind: "memory" | "curated";
  description: string;
  address: string;
};
export type Milestone = {
  cover_id: string | null;
  id: string;
  title: string;
  details: string;
  event_date: string;
  album_id: string | null;
  photo_count: number;
};
export type Photo = {
  id: string;
  title: string;
  caption: string;
  created_at: string;
  uploader_name: string;
  taken_on: string | null;
  place_title: string | null;
  milestone_title: string | null;
};

export async function albums(family: boolean) {
  return query<Album>(`${visibleRows(family)}
    SELECT a.id,a.title,a.description,a.event_date,a.audience,
      (SELECT id FROM photos WHERE album_id=a.id ORDER BY created_at,id LIMIT 1) cover_id,
      (SELECT count(*) FROM photos WHERE album_id=a.id) photo_count
    FROM albums a ORDER BY a.event_date DESC NULLS LAST,a.created_at DESC,a.id DESC`);
}

export const photoFields = `p.id,p.title,p.caption,p.created_at,p.taken_on,
  COALESCE(u.display_name,'Gia đình Gấu') uploader_name,
  pl.title place_title,m.title milestone_title`;
export const photoJoins = `FROM photos p JOIN albums a ON a.id=p.album_id
  LEFT JOIN users u ON u.id=p.uploaded_by
  LEFT JOIN places pl ON pl.id=p.place_id
  LEFT JOIN milestones m ON m.id=p.milestone_id`;

export async function album(id: string, family: boolean) {
  const scope = visibleRows(family);
  const [row] = await query<Omit<Album, "cover_id" | "photo_count">>(
    scope + " SELECT id,title,description,event_date,audience FROM albums WHERE id=?1",
    [id],
  );
  if (!row) return null;
  const photos = await query<Photo>(
    `${scope} SELECT ${photoFields} ${photoJoins}
    WHERE p.album_id=?1 ORDER BY p.created_at DESC,p.id DESC`,
    [id],
  );
  return { ...row, photos };
}

export async function places(family: boolean): Promise<Place[]> {
  const rows = await query<Omit<Place, "albums" | "photo_ids"> & { links: string; images: string }>(
    `${visibleRows(family)}, links AS (
      SELECT id place_id,album_id FROM places
      UNION SELECT place_id,album_id FROM family_place_albums
      UNION SELECT place_id,album_id FROM photos WHERE place_id IS NOT NULL
    )
    SELECT pl.id,pl.title,pl.latitude,pl.longitude,pl.visited_on,
      pl.category,pl.kind,pl.description,pl.address,
      (SELECT json_group_array(json_object('id',id,'title',title)) FROM (
        SELECT a.id,a.title FROM links l JOIN albums a ON a.id=l.album_id
        WHERE l.place_id=pl.id ORDER BY a.event_date DESC,a.created_at DESC,a.id DESC
      )) links,
      (SELECT count(*) FROM photos WHERE place_id=pl.id) photo_count,
      (SELECT json_group_array(id) FROM (SELECT id FROM photos WHERE place_id=pl.id
        ORDER BY taken_on DESC,created_at DESC,id DESC LIMIT 4)) images
    FROM places pl ORDER BY pl.visited_on DESC,pl.created_at DESC`,
  );
  return rows.map(({ links, images, ...row }) => {
    const albums: Place["albums"] = JSON.parse(links);
    return {
      ...row,
      albums,
      album_id: albums[0]?.id ?? null,
      album_ids: albums.map((a) => a.id),
      photo_ids: JSON.parse(images),
    };
  });
}

export async function milestones(family: boolean) {
  return query<Milestone>(`${visibleRows(family)}
    SELECT m.id,m.title,m.details,m.event_date,
      COALESCE((SELECT album_id FROM photos WHERE milestone_id=m.id ORDER BY created_at DESC,id DESC LIMIT 1),
        (SELECT id FROM albums WHERE id=m.album_id)) album_id,
      (SELECT id FROM photos WHERE milestone_id=m.id ORDER BY taken_on DESC,created_at DESC,id DESC LIMIT 1) cover_id,
      (SELECT count(*) FROM photos WHERE milestone_id=m.id) photo_count
    FROM milestones m ORDER BY m.event_date DESC,m.id`);
}
