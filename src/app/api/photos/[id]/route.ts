import { photoBucket, query } from "@/lib/db";
import { getCurrentUser } from "@/lib/user-auth";
import { isAdmin } from "@/lib/admin-auth";
import { matchesPhotoEtag, photoEtag } from "@/lib/photo-http-cache";

const missing = () => new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });

export async function GET(request: Request, params: { id: string }) {
  const { id } = params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return missing();
  const rows = await query<{
    thumb_key: string | null;
    thumb_bytes: number | null;
    thumb_sha256: string | null;
    audience: string;
    mime: string;
    status: string;
    uploaded_by: string;
    archived_at: string | null;
    sha256: string;
    object_key: string;
    byte_length: number;
  }>(
    `SELECT p.thumb_key,p.thumb_bytes,p.thumb_sha256,p.mime, p.status, p.uploaded_by, p.sha256, p.object_key, p.byte_length,
      a.audience,a.archived_at FROM family_photos p
      JOIN family_albums a ON a.id=p.album_id WHERE p.id=?1`,
    [id],
  );
  if (!rows.length) return missing();
  const photo = rows[0];
  const active = photo.status === "approved" && !photo.archived_at;
  const isPublic = active && photo.audience === "public";
  if (!isPublic) {
    const user = await getCurrentUser(request);
    if (!isAdmin(request) && !(user && (active || user.id === photo.uploaded_by))) return missing();
  }

  const requestedThumb = new URL(request.url).searchParams.get("size") === "thumb";
  const small = requestedThumb && photo.thumb_key && photo.thumb_sha256 && photo.thumb_bytes;
  const headers: Record<string, string> = {
    "Content-Type": small ? "image/webp" : String(photo.mime),
    "X-Content-Type-Options": "nosniff",
    // Browsers may retain the public bytes, but must revalidate before reuse.
    // This avoids serving deleted/archived family photos from a stale cache.
    "Cache-Control": isPublic ? "private, no-cache, must-revalidate" : "no-store",
  };
  if (isPublic) {
    const etag = photoEtag(requestedThumb ? id + ":thumb" : id, small ? photo.thumb_sha256! : photo.sha256);
    headers.ETag = etag;
    if (matchesPhotoEtag(request.headers.get("if-none-match"), etag)) {
      return new Response(null, { status: 304, headers });
    }
  }

  let object = small ? await photoBucket().get(photo.thumb_key!) : null;
  if (!object || object.size !== photo.thumb_bytes) {
    object = await photoBucket().get(photo.object_key);
    if (!object || object.size !== photo.byte_length) return missing();
    headers["Content-Type"] = photo.mime;
    if (small) {
      headers["Cache-Control"] = "no-store";
      delete headers.ETag;
    }
  }
  if (isPublic) {
    const visible = await query(
      `SELECT 1 FROM family_photos p JOIN family_albums a ON a.id=p.album_id
       WHERE p.id=?1 AND p.status='approved' AND a.archived_at IS NULL AND a.audience='public'`,
      [id],
    );
    if (!visible.length) return missing();
  }
  headers["Content-Length"] = String(object.size);
  return new Response(object.body as unknown as ReadableStream<Uint8Array>, { headers });
}
