import { query } from "@/lib/db";
import { isAdmin } from "@/lib/admin-auth";
import { getCurrentUser } from "@/lib/user-auth";
import { isUuid } from "@/lib/family-contribution";

export async function DELETE(request: Request, params: { id: string; commentId: string }) {
  const { id, commentId } = params;
  if (!isUuid(id) || !isUuid(commentId))
    return Response.json({ error: "Bình luận không hợp lệ" }, { status: 400 });
  const user = await getCurrentUser(request),
    admin = isAdmin(request);
  if (!user && !admin) return Response.json({ error: "Cần đăng nhập" }, { status: 401 });
  const deleted = await query(
    "DELETE FROM family_photo_comments WHERE id=?1 AND photo_id=?2 AND (?3 OR (user_id=?4 AND EXISTS (SELECT 1 FROM users WHERE id=?4 AND family_access_status='approved') AND EXISTS (SELECT 1 FROM family_photos p JOIN family_albums a ON a.id=p.album_id WHERE p.id=?2 AND p.status='approved' AND a.archived_at IS NULL))) RETURNING id",
    [commentId, id, admin, user?.id || ""],
  );
  return deleted.length
    ? Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } })
    : Response.json({ error: "Không tìm thấy bình luận hoặc không có quyền xóa" }, { status: 404 });
}
