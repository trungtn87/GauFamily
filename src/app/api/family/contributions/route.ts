import { db, query, statement } from "@/lib/db";
import { getCurrentUser } from "@/lib/user-auth";
import { isUuid, isAudience, parseMemoryContribution } from "@/lib/family-contribution";

type Links = { album_id: string; place_id: string | null; milestone_id: string | null };
const headers = { "Cache-Control": "no-store" };
const fail = (error: string, status: number) => Response.json({ error }, { status, headers });
const success = (links: Links) => Response.json({ ok: true, ...links }, { status: 201, headers });

async function findBatch(userId: string, requestId: string) {
  const [row] = await query<Links>(
    "SELECT album_id,place_id,milestone_id FROM family_contribution_batches WHERE user_id=?1 AND request_id=?2",
    [userId, requestId],
  );
  return row;
}

export async function POST(request: Request) {
  const user = await getCurrentUser(request);
  if (!user) return fail("Tài khoản Google cần được Admin duyệt trước khi đóng góp", 401);
  if (!(request.headers.get("content-type") || "").startsWith("application/json"))
    return fail("Chỉ nhận JSON", 415);
  if (Number(request.headers.get("content-length") || 0) > 16_384) return fail("Dữ liệu quá lớn", 413);

  const input = await request.json().catch(() => null);
  const parsed = parseMemoryContribution(input);
  if ("error" in parsed) return fail(parsed.error, 400);
  const { request_id, album, place, milestone } = parsed.data;

  try {
    const prior = await findBatch(user.id, request_id);
    if (prior) return success(prior);

    const albumId = album.mode === "existing" ? album.id : crypto.randomUUID();
    const placeId = place.mode === "none" ? null : place.mode === "existing" ? place.id : crypto.randomUUID();
    const milestoneId =
      milestone.mode === "none" ? null : milestone.mode === "existing" ? milestone.id : crypto.randomUUID();
    const writes = [];

    if (album.mode === "new") {
      writes.push(
        statement(
          "INSERT INTO family_albums(id,title,description,event_date,created_by,audience) VALUES (?1,?2,?3,?4,?5,?6)",
          [albumId, album.title, album.description, album.event_date, user.id, album.audience],
        ),
      );
    }
    if (place.mode === "new") {
      writes.push(
        statement(
          "INSERT INTO family_places(id,title,latitude,longitude,visited_on,album_id,created_by) VALUES (?1,?2,?3,?4,?5,?6,?7)",
          [placeId, place.title, place.latitude, place.longitude, place.visited_on, albumId, user.id],
        ),
      );
    }
    if (milestone.mode === "new") {
      writes.push(
        statement(
          "INSERT INTO family_milestones(id,title,details,event_date,album_id,created_by) VALUES (?1,?2,?3,?4,?5,?6)",
          [milestoneId, milestone.title, milestone.details, milestone.event_date, albumId, user.id],
        ),
      );
    }

    writes.push(
      statement(
        `INSERT INTO family_write_assertion(ok)
         SELECT EXISTS(SELECT 1 FROM users WHERE id=?1 AND google_sub IS NOT NULL AND family_access_status='approved')
           AND EXISTS(SELECT 1 FROM family_albums WHERE id=?2 AND archived_at IS NULL AND (?3 IS NULL OR audience=?3))
           AND (?4 IS NULL OR EXISTS(SELECT 1 FROM family_places WHERE id=?4 AND visibility=1 AND kind='memory' AND archived_at IS NULL))`,
        [user.id, albumId, album.audience ?? null, placeId],
      ),
      statement("DELETE FROM family_write_assertion"),
    );

    // A competing retry can commit first. The unique batch key rolls back every
    // write in the losing D1 batch and the response returns the committed links.
    writes.push(
      statement(
        "INSERT INTO family_contribution_batches(user_id,request_id,album_id,place_id,milestone_id,expected_audience) SELECT ?1,?2,?3,?4,?5,audience FROM family_albums WHERE id=?3",
        [user.id, request_id, albumId, placeId, milestoneId],
      ),
    );
    if (placeId) {
      writes.push(
        statement("INSERT INTO family_place_albums(place_id,album_id) VALUES (?1,?2) ON CONFLICT DO NOTHING", [
          placeId,
          albumId,
        ]),
      );
    }

    await db().batch(writes);
    return success({ album_id: albumId, place_id: placeId, milestone_id: milestoneId });
  } catch (error) {
    try {
      const prior = await findBatch(user.id, request_id);
      if (prior) return success(prior);
      if (!(await getCurrentUser(request)))
        return fail("Tài khoản Google cần được Admin duyệt trước khi đóng góp", 401);
      if (
        album.mode === "existing" &&
        !(await query("SELECT id FROM family_albums WHERE id=?1 AND archived_at IS NULL", [album.id])).length
      ) {
        return fail("Album không tồn tại hoặc đã lưu trữ", 404);
      }
      if (album.mode === "existing" && album.audience) {
        const [row] = await query("SELECT audience FROM family_albums WHERE id=?1", [album.id]);
        if (row?.audience !== album.audience) return fail("Quyền xem đã thay đổi. Hãy chọn lại album.", 409);
      }
      if (
        place.mode === "existing" &&
        !(
          await query(
            "SELECT id FROM family_places WHERE id=?1 AND visibility=1 AND kind='memory' AND archived_at IS NULL",
            [place.id],
          )
        ).length
      ) {
        return fail("Không tìm thấy địa điểm", 404);
      }
      if (
        milestone.mode === "existing" &&
        !(await query("SELECT id FROM family_milestones WHERE id=?1", [milestone.id])).length
      ) {
        return fail("Không tìm thấy cột mốc", 404);
      }
    } catch {
      // The original operation remains unconfirmed if D1 cannot be reached.
    }
    console.error("Family contribution metadata failed", error instanceof Error ? error.name : "unknown");
    return fail("Không thể tạo kỷ niệm. Vui lòng thử lại.", 500);
  }
}

// Confirm a new scope for the remaining files of this user's batch only.
// Never change the album itself or duplicate the initial place/milestone.
export async function PATCH(request: Request) {
  const user = await getCurrentUser(request);
  if (!user) return fail("Bạn cần đăng nhập", 401);
  const input = await request.json().catch(() => null);
  if (!isUuid(input?.request_id) || !isUuid(input.album_id) || !isAudience(input.audience))
    return fail("Lượt đăng không hợp lệ", 400);
  const [batch] = await query<Links>(
    `UPDATE family_contribution_batches SET expected_audience=?4
     WHERE user_id=?1 AND request_id=?2 AND album_id=?3
       AND EXISTS(SELECT 1 FROM family_albums WHERE id=?3 AND audience=?4 AND archived_at IS NULL)
       AND EXISTS(SELECT 1 FROM users WHERE id=?1 AND family_access_status='approved')
     RETURNING album_id,place_id,milestone_id`,
    [user.id, input.request_id, input.album_id, input.audience],
  );
  return batch ? Response.json({ ok: true }, { headers }) : fail("Hãy kiểm tra lại quyền xem", 409);
}
