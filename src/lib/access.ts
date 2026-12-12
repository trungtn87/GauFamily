import { isAdmin } from "./admin-auth";
import { getCurrentUser } from "./user-auth";

export async function canViewFamily(request: Request) {
  return isAdmin(request) || Boolean(await getCurrentUser(request));
}

// Scope rows before joining names, covers, counters or links. A standalone public
// memory stays public. A memory born private never inherits a public photo's access.
export function visibleRows(family: boolean) {
  const groups = family ? "" : `AND audience='public'
    AND (album_id IS NULL OR album_id IN (SELECT id FROM albums))`;
  return `WITH albums AS (
    SELECT * FROM family_albums WHERE archived_at IS NULL ${family ? "" : "AND audience='public'"}
  ), photos AS (
    SELECT p.* FROM family_photos p JOIN albums a ON a.id=p.album_id WHERE p.status='approved'
  ), places AS (
    SELECT * FROM family_places WHERE kind='memory' AND visibility=1 AND archived_at IS NULL ${groups}
  ), milestones AS (
    SELECT * FROM family_milestones WHERE 1 ${groups}
  )`;
}
