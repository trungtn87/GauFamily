import { isAudience, optionalDate } from "@/lib/family-contribution";
import { isAdmin } from "@/lib/admin-auth";
import { query } from "@/lib/db";

const TYPES = {
  album: "family_albums",
  place: "family_places",
  milestone: "family_milestones",
} as const;
type Kind = keyof typeof TYPES;
const validType = (t: unknown): t is Kind => typeof t === "string" && Object.hasOwn(TYPES, t);
const validId = (id: unknown): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id);
const date = optionalDate;
function validate(body: Record<string, unknown>) {
  if (!validType(body.type)) return { error: "Loại dữ liệu không hợp lệ" } as const;
  if (body.type === "album" && body.audience !== undefined && !isAudience(body.audience))
    return { error: "Quyền xem không hợp lệ" } as const;
  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (!title || title.length > 150) return { error: "Tên phải có 1–150 ký tự" } as const;
  const eventDate = date(body.event_date),
    visitedDate = date(body.visited_on);
  if (eventDate === undefined || visitedDate === undefined) return { error: "Ngày không hợp lệ" } as const;
  const albumId =
    body.album_id === "" || body.album_id === null || body.album_id === undefined ? null : body.album_id;
  if (albumId !== null && !validId(albumId)) return { error: "Album liên quan không hợp lệ" } as const;
  if (body.type === "milestone" && !eventDate) return { error: "Cột mốc cần ngày tháng" } as const;
  const lat = Number(body.latitude),
    lng = Number(body.longitude);
  if (
    body.type === "place" &&
    (body.latitude === "" ||
      body.longitude === "" ||
      body.latitude === null ||
      body.longitude === null ||
      body.latitude === undefined ||
      body.longitude === undefined ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      Math.abs(lat) > 90 ||
      Math.abs(lng) > 180)
  )
    return { error: "Tọa độ không hợp lệ" } as const;
  return {
    type: body.type,
    audience: isAudience(body.audience) ? body.audience : null,
    title,
    eventDate,
    visitedDate,
    albumId,
    latitude: lat,
    longitude: lng,
    description: typeof body.description === "string" ? body.description.slice(0, 2000) : "",
    details: typeof body.details === "string" ? body.details.slice(0, 4000) : "",
  };
}
const fail = (error: string, status = 400) =>
  Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
export async function GET(request: Request) {
  if (!isAdmin(request)) return fail("Không có quyền", 401);
  try {
    const [albums, places, milestones] = await Promise.all([
      query(
        "SELECT id,title,description,event_date,audience,(SELECT id FROM family_photos WHERE album_id=family_albums.id AND status='approved' ORDER BY created_at,id LIMIT 1) cover_id,archived_at,created_at,(SELECT count(*) FROM family_photos WHERE album_id=family_albums.id AND status='approved') AS photo_count FROM family_albums ORDER BY created_at DESC LIMIT 1000",
      ),
      query(
        "SELECT id,title,latitude,longitude,visited_on,album_id FROM family_places ORDER BY created_at DESC LIMIT 1000",
      ),
      query(
        "SELECT id,title,details,event_date,album_id FROM family_milestones ORDER BY event_date DESC LIMIT 1000",
      ),
    ]);
    return Response.json({ albums, places, milestones }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return fail("Không tải được nội dung quản trị", 500);
  }
}
export async function POST(request: Request) {
  if (!isAdmin(request)) return fail("Không có quyền", 401);
  const input = await request.json().catch(() => null);
  if (!input || typeof input !== "object" || Array.isArray(input)) return fail("Dữ liệu không hợp lệ");
  const data = validate(input);
  if ("error" in data) return fail(String(data.error));
  try {
    if (data.type === "album")
      await query("INSERT INTO family_albums(title,description,event_date,audience) VALUES (?1,?2,?3,?4)", [
        data.title,
        data.description,
        data.eventDate,
        data.audience ?? "family",
      ]);
    if (data.type === "place")
      await query(
        "INSERT INTO family_places(title,latitude,longitude,visited_on,album_id) VALUES (?1,?2,?3,?4,?5)",
        [data.title, data.latitude, data.longitude, data.visitedDate, data.albumId],
      );
    if (data.type === "milestone")
      await query("INSERT INTO family_milestones(title,details,event_date,album_id) VALUES (?1,?2,?3,?4)", [
        data.title,
        data.details,
        data.eventDate,
        data.albumId,
      ]);

    return Response.json({ ok: true }, { status: 201 });
  } catch {
    return fail("Không thể tạo nội dung; kiểm tra album liên quan", 400);
  }
}
export async function PATCH(request: Request) {
  if (!isAdmin(request)) return fail("Không có quyền", 401);
  const body = await request.json().catch(() => null);
  if (!body || !validType(body.type) || !validId(body.id)) return fail("Loại hoặc ID không hợp lệ");
  try {
    if (body.type === "album" && typeof body.restore === "boolean") {
      const rows = await query("UPDATE family_albums SET archived_at=?1 WHERE id=?2 RETURNING id", [
        body.restore ? null : new Date().toISOString(),
        body.id,
      ]);

      return rows.length ? Response.json({ ok: true }) : fail("Không tìm thấy album", 404);
    }
    const data = validate(body);
    if ("error" in data) return fail(String(data.error));
    let rows;
    if (data.type === "album")
      rows = await query(
        "UPDATE family_albums SET title=?1,description=?2,event_date=?3,audience=COALESCE(?5,audience) WHERE id=?4 RETURNING id",
        [data.title, data.description, data.eventDate, body.id, data.audience],
      );
    else if (data.type === "place")
      rows = await query(
        "UPDATE family_places SET title=?1,latitude=?2,longitude=?3,visited_on=?4,album_id=?5 WHERE id=?6 RETURNING id",
        [data.title, data.latitude, data.longitude, data.visitedDate, data.albumId, body.id],
      );
    else
      rows = await query(
        "UPDATE family_milestones SET title=?1,details=?2,event_date=?3,album_id=?4 WHERE id=?5 RETURNING id",
        [data.title, data.details, data.eventDate, data.albumId, body.id],
      );

    return rows.length ? Response.json({ ok: true }) : fail("Không tìm thấy nội dung", 404);
  } catch {
    return fail("Không thể cập nhật nội dung", 400);
  }
}
export async function DELETE(request: Request) {
  if (!isAdmin(request)) return fail("Không có quyền", 401);
  const body = await request.json().catch(() => null);
  if (!body || !validType(body.type) || !validId(body.id)) return fail("Loại hoặc ID không hợp lệ");
  try {
    // Albums are archived rather than deleted; preserve every family photo.
    const rows =
      body.type === "album"
        ? await query(
            "UPDATE family_albums SET archived_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?1 AND archived_at IS NULL RETURNING id",
            [body.id],
          )
        : await query("DELETE FROM " + TYPES[body.type as Kind] + " WHERE id=?1 RETURNING id", [body.id]);

    return rows.length ? Response.json({ ok: true }) : fail("Không tìm thấy nội dung", 404);
  } catch {
    return fail("Không thể xóa nội dung", 400);
  }
}
