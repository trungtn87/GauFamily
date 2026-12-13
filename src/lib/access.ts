import { isAdmin } from "./admin-auth";
import { getCurrentUser } from "./user-auth";

export async function canViewFamily(request: Request) {
  return isAdmin(request) || Boolean(await getCurrentUser(request));
}

// Scope rows before joining names, covers, counters or links. A standalone public
// memory stays public. A memory born private never inherits a public photo's access.
export function visibleRows(family: boolean) {
  function groupAccess(kind: "place" | "milestone") {
    if (family) return "";
    // An originally public group can span several albums. Losing the primary
    // link must neither reveal that album nor hide the remaining public photos.
    return `AND g.audience='public' AND (
      (g.album_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM family_photos p WHERE p.${kind}_id=g.id)
        ${kind === "place" ? "AND NOT EXISTS (SELECT 1 FROM family_place_albums l WHERE l.place_id=g.id)" : ""})
      OR g.album_id IN (SELECT id FROM albums)
      OR EXISTS (SELECT 1 FROM photos p WHERE p.${kind}_id=g.id)
      ${kind === "place" ? "OR EXISTS (SELECT 1 FROM family_place_albums l JOIN albums a ON a.id=l.album_id WHERE l.place_id=g.id)" : ""}
    )`;
  }
  return `WITH albums AS (
    SELECT * FROM family_albums WHERE archived_at IS NULL ${family ? "" : "AND audience='public'"}
  ), photos AS (
    SELECT p.* FROM family_photos p JOIN albums a ON a.id=p.album_id WHERE p.status='approved'
  ), places AS (
    SELECT * FROM family_places g WHERE kind='memory' AND visibility=1 AND archived_at IS NULL ${groupAccess("place")}
  ), milestones AS (
    SELECT * FROM family_milestones g WHERE 1 ${groupAccess("milestone")}
  )`;
}
