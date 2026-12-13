import { canViewFamily, visibleRows } from "@/lib/access";
import { query } from "@/lib/db";
import { getCurrentUser } from "@/lib/user-auth";
import { isUuid } from "@/lib/family-contribution";

const fail = (error: string, status: number) =>
  Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
export async function GET(request: Request, params: { id: string }) {
  const { id } = params;
  if (!isUuid(id)) return fail("Ảnh không hợp lệ", 400);
  const scope = visibleRows(await canViewFamily(request));
  const photos = await query(scope + " SELECT id FROM photos WHERE id=?1", [id]);
  if (!photos.length) return fail("Không tìm thấy ảnh", 404);
  const rows = await query(
    `${scope} SELECT c.id,c.body,c.created_at,c.user_id AS author_id,
       COALESCE(u.display_name,'Thành viên gia đình') AS author_name
       FROM family_photo_comments c LEFT JOIN users u ON u.id=c.user_id
       WHERE c.photo_id=?1 AND EXISTS(SELECT 1 FROM photos WHERE id=?1) ORDER BY c.created_at ASC,c.id ASC LIMIT 500`,
    [id],
  );
  return Response.json({ comments: rows }, { headers: { "Cache-Control": "no-store" } });
}
export async function POST(request: Request, params: { id: string }) {
  const user = await getCurrentUser(request);
  if (!user) return fail("Cần tài khoản Google được duyệt để bình luận", 401);
  const { id } = params;
  if (!isUuid(id)) return fail("Ảnh không hợp lệ", 400);
  let data: unknown;
  try {
    data = await request.json();
  } catch {
    return fail("Dữ liệu không hợp lệ", 400);
  }
  const body =
    typeof data === "object" &&
    data !== null &&
    !Array.isArray(data) &&
    typeof (data as { body?: unknown }).body === "string"
      ? (data as { body: string }).body.trim()
      : "";
  if (!body || body.length > 2000) return fail("Bình luận phải từ 1 đến 2000 ký tự", 400);
  const clientId = (data as { request_id?: unknown }).request_id;
  if (clientId !== undefined && !isUuid(clientId)) return fail("Mã bình luận không hợp lệ", 400);
  const rows = await query(
    `INSERT INTO family_photo_comments(id,photo_id,user_id,body)
       SELECT ?4,p.id,?2,?3 FROM family_photos p
       JOIN family_albums a ON a.id=p.album_id
       WHERE p.id=?1 AND p.status='approved' AND a.archived_at IS NULL
         AND EXISTS(SELECT 1 FROM users WHERE id=?2 AND family_access_status='approved')
       ON CONFLICT(id) DO UPDATE SET body=excluded.body
         WHERE family_photo_comments.photo_id=excluded.photo_id AND family_photo_comments.user_id=excluded.user_id
         AND family_photo_comments.body=excluded.body
       RETURNING id,body,created_at`,
    [id, user.id, body, clientId ?? crypto.randomUUID()],
  );
  if (!rows.length) return fail("Không tìm thấy ảnh", 404);
  return Response.json(
    { comment: { ...rows[0], author_id: user.id, author_name: user.name } },
    { status: 201, headers: { "Cache-Control": "no-store" } },
  );
}
