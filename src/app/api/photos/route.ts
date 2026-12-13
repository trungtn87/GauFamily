import { getCurrentUser } from "@/lib/user-auth";
import { db, photoBucket, query, statement } from "@/lib/db";
import { isUuid, optionalDate } from "@/lib/family-contribution";
import { PHOTO_MAX_BYTES, THUMB_EDGE, webpDimensions } from "@/lib/photo-webp";

const thumbLimit = 1024 * 1024;
const maxBody = PHOTO_MAX_BYTES + thumbLimit + 64 * 1024;
const headers = { "Cache-Control": "no-store" };
const fail = (error: string, status: number) => Response.json({ error }, { status, headers });
const success = (id: string) => Response.json({ ok: true, id, status: "approved" }, { status: 201, headers });

async function photoForm(request: Request, contentType: string) {
  // HTTP framing enforces the declared length. For streamed requests without
  // a length, apply the same bound before handing bytes to the multipart parser.
  if (request.headers.has("content-length") || !request.body) return request.formData();
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBody) {
      await reader.cancel();
      throw new RangeError("Photo request is too large");
    }
    chunks.push(value);
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new Response(body, { headers: { "Content-Type": contentType } }).formData();
}

type Upload = {
  photo_id: string;
  album_id: string;
  object_key: string;
  sha256: string;
  thumb_sha256: string | null;
  thumb_key: string | null;
  state: "pending" | "committed" | "abandoned";
};

export async function POST(request: Request) {
  const user = await getCurrentUser(request);
  if (!user) return fail("Tài khoản Google cần được Admin duyệt", 401);
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.startsWith("multipart/form-data")) return fail("Định dạng không hợp lệ", 415);
  if (Number(request.headers.get("content-length") ?? 0) > maxBody) return fail("Ảnh quá lớn", 413);

  let data: FormData;
  try {
    data = await photoForm(request, contentType);
  } catch (error) {
    return error instanceof RangeError ? fail("Ảnh quá lớn", 413) : fail("Định dạng không hợp lệ", 400);
  }
  const albumId = data.get("album_id");
  const batchId = data.get("batch_id");
  const uploadId = data.get("upload_id");
  const takenOn = optionalDate(data.get("taken_on"));
  const file = data.get("image");
  if (!isUuid(albumId) || !isUuid(uploadId)) return fail("Album hoặc ID tải ảnh không hợp lệ", 400);
  if (batchId !== null && !isUuid(batchId)) return fail("Lượt đóng góp không hợp lệ", 400);
  if (takenOn === undefined) return fail("Ngày chụp không hợp lệ", 400);
  const thumb = data.get("thumb");
  if (
    data.getAll("image").length !== 1 ||
    data.getAll("thumb").length > 1 ||
    [...data].some(([key, value]) => value instanceof File && !["thumb", "image"].includes(key))
  )
    return fail("Tệp không hợp lệ", 400);
  if (
    thumb !== null &&
    (!(thumb instanceof File) || thumb.type !== "image/webp" || !thumb.size || thumb.size > thumbLimit)
  )
    return fail("Ảnh nhỏ phải là WebP tối đa 1 MiB", 400);
  if (!(file instanceof File) || file.type !== "image/webp" || file.size > PHOTO_MAX_BYTES || !file.size)
    return fail("Chọn ảnh WebP tối đa 20MB", 400);

  try {
    const bytes = await file.arrayBuffer();
    const dimensions = webpDimensions(new Uint8Array(bytes));
    if (!dimensions) return fail("Ảnh WebP không hợp lệ hoặc vượt quá 2048px", 400);
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    const sha256 = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");

    const small = thumb ? await thumb.arrayBuffer() : null;
    const size = small ? webpDimensions(new Uint8Array(small)) : null;
    if (
      small &&
      (!size ||
        size.width > Math.min(THUMB_EDGE, dimensions.width) ||
        size.height > Math.min(THUMB_EDGE, dimensions.height))
    )
      return fail("Kích thước ảnh nhỏ không hợp lệ", 400);
    const thumbDigest = small ? await crypto.subtle.digest("SHA-256", small) : null;
    const thumbHash = thumbDigest
      ? Array.from(new Uint8Array(thumbDigest), (b) => b.toString(16).padStart(2, "0")).join("")
      : null;
    const photoId = crypto.randomUUID();
    const [newIntent] = await query<Upload>(
      `INSERT INTO family_photo_uploads(user_id,request_id,photo_id,album_id,object_key,sha256,thumb_key,thumb_sha256)
       SELECT ?1,?2,?3,?4,?5,?6,?8,?9
       WHERE EXISTS (SELECT 1 FROM users WHERE id=?1 AND google_sub IS NOT NULL AND family_access_status='approved')
         AND EXISTS (SELECT 1 FROM family_albums WHERE id=?4 AND archived_at IS NULL)
         AND (?7 IS NULL OR EXISTS (
           SELECT 1 FROM family_contribution_batches b JOIN family_albums a ON a.id=b.album_id
           WHERE user_id=?1 AND request_id=?7 AND album_id=?4 AND (expected_audience IS NULL OR expected_audience=a.audience)
         ))
       ON CONFLICT(user_id,request_id) DO NOTHING
       RETURNING photo_id,album_id,object_key,sha256,thumb_key,thumb_sha256,state`,
      [
        user.id,
        uploadId,
        photoId,
        albumId,
        `uploads/${photoId}`,
        sha256,
        batchId,
        small ? `thumbs/${photoId}` : null,
        thumbHash,
      ],
    );
    const intent =
      newIntent ??
      (
        await query<Upload>(
          "SELECT photo_id,album_id,object_key,sha256,thumb_key,thumb_sha256,state FROM family_photo_uploads WHERE user_id=?1 AND request_id=?2",
          [user.id, uploadId],
        )
      )[0];
    if (!intent) {
      const active = await query("SELECT id FROM family_albums WHERE id=?1 AND archived_at IS NULL", [albumId]);
      return active.length
        ? fail("Album hoặc quyền xem đã thay đổi. Hãy thử lại để kiểm tra.", 409)
        : fail("Không tìm thấy album", 404);
    }
    if (
      intent.thumb_sha256 !== thumbHash ||
      intent.sha256 !== sha256 ||
      intent.album_id !== albumId ||
      intent.state === "abandoned"
    ) {
      return fail("Lượt tải ảnh không còn hợp lệ; hãy chọn lại ảnh", 409);
    }
    if (intent.state === "committed") {
      const [exists] = await query(
        "SELECT p.id FROM family_photos p JOIN family_albums a ON a.id=p.album_id WHERE p.id=?1 AND a.archived_at IS NULL",
        [intent.photo_id],
      );
      return exists ? success(intent.photo_id) : fail("Ảnh đã bị xóa", 404);
    }

    await photoBucket().put(intent.object_key, bytes, {
      onlyIf: { etagDoesNotMatch: "*" },
      sha256: digest,
      httpMetadata: { contentType: "image/webp" },
    });
    if (small && thumbDigest && intent.thumb_key) {
      await photoBucket().put(intent.thumb_key, small, {
        onlyIf: { etagDoesNotMatch: "*" },
        sha256: thumbDigest,
        httpMetadata: { contentType: "image/webp" },
      });
    }
    const title = String(data.get("title") || "")
      .trim()
      .slice(0, 150);
    const caption = String(data.get("caption") || "")
      .trim()
      .slice(0, 2000);
    const [, commit] = await db().batch([
      statement(
        `INSERT INTO family_photos(id,album_id,uploaded_by,object_key,sha256,byte_length,caption,width,height,place_id,milestone_id,taken_on,title,upload_request_id,thumb_key,thumb_sha256,thumb_bytes,thumb_width,thumb_height)
         SELECT i.photo_id,i.album_id,i.user_id,i.object_key,i.sha256,?1,?2,?3,?4,b.place_id,b.milestone_id,?5,?6,i.request_id,i.thumb_key,i.thumb_sha256,?10,?11,?12
         FROM family_photo_uploads i
         JOIN users u ON u.id=i.user_id AND u.google_sub IS NOT NULL AND u.family_access_status='approved'
         JOIN family_albums a ON a.id=i.album_id AND a.archived_at IS NULL
         LEFT JOIN family_contribution_batches b ON b.user_id=i.user_id AND b.album_id=i.album_id AND b.request_id=?7
         WHERE i.user_id=?8 AND i.request_id=?9 AND i.state='pending' AND (?7 IS NULL OR (b.request_id IS NOT NULL AND (b.expected_audience IS NULL OR b.expected_audience=a.audience)))`,
        [
          file.size,
          caption,
          dimensions.width,
          dimensions.height,
          takenOn,
          title,
          batchId,
          user.id,
          uploadId,
          small?.byteLength ?? null,
          size?.width ?? null,
          size?.height ?? null,
        ],
      ),
      statement(
        `UPDATE family_photo_uploads SET state='committed'
         WHERE user_id=?1 AND request_id=?2 AND state IN ('pending','committed')
           AND EXISTS (SELECT 1 FROM family_photos WHERE id=family_photo_uploads.photo_id)
         RETURNING photo_id`,
        [user.id, uploadId],
      ),
    ]);
    if (!commit.results.length) return fail("Lượt tải ảnh không còn hợp lệ", 409);
    return success(intent.photo_id);
  } catch (error) {
    console.error("Photo upload failed", error instanceof Error ? error.name : "unknown");
    return fail("Không thể tải ảnh. Vui lòng thử lại.", 500);
  }
}
