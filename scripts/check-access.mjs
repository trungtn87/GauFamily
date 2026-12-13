import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

// Called only by the local Worker suite, with the suite's isolated signed cookies.
export async function checkAccess({
  groupCount,
  request,
  jsonRequest,
  admin,
  user,
  fixture,
  links,
  bytes,
  id,
  etag,
}) {
  const read = (path, cookie = "") => request(path, { headers: { Cookie: cookie } });
  const json = async (path, cookie) => {
    const r = await read(path, cookie);
    assert.equal(r.status, 200, path);
    return r.json();
  };
  const create = (album, place, milestone) =>
    jsonRequest("/api/family/contributions", "POST", { request_id: randomUUID(), album, place, milestone }, user);
  const url = "/api/photos/" + id;
  const fallback = await request(url + "?size=thumb");
  assert.equal(fallback.status, 200);
  assert.notEqual(fallback.headers.get("etag"), etag["If-None-Match"]);
  assert.deepEqual(Buffer.from(await fallback.arrayBuffer()), bytes);
  const title = "Private " + randomUUID();
  const adminAlbum = { type: "album", title: "Admin " + title };
  assert.equal(
    (await jsonRequest("/api/admin/family", "POST", { ...adminAlbum, audience: "bad" }, admin)).status,
    400,
  );
  assert.equal((await jsonRequest("/api/admin/family", "POST", adminAlbum, admin)).status, 201);
  assert.equal(
    (await json("/api/view/albums", admin)).find((a) => a.title === adminAlbum.title).audience,
    "family",
  );
  const batch = randomUUID();
  const newAlbum = { mode: "new", title };
  assert.equal((await create({ ...newAlbum, audience: "bad" })).status, 400);
  const r = await jsonRequest(
    "/api/family/contributions",
    "POST",
    {
      request_id: batch,
      album: newAlbum,
      place: { mode: "new", title, latitude: 1, longitude: 2 },
      milestone: { mode: "new", title, event_date: "2026-03-03" },
    },
    user,
  );
  assert.equal(r.status, 201);
  const family = await r.json();
  const album = { type: "album", id: family.album_id, title };
  const modify = (changes, cookie = admin) =>
    jsonRequest("/api/admin/family", "PATCH", { ...album, ...changes }, cookie);
  assert.equal((await modify({ audience: "public" }, user)).status, 401);
  assert.equal((await modify({ audience: "x" })).status, 400);
  assert.equal((await modify({ description: "updated" })).status, 200);
  const albumPath = "/api/view/albums/" + album.id;
  assert.equal((await json(albumPath, user)).audience, "family");
  const upload = async (target, batchId, thumb = bytes, key = randomUUID()) => {
    const body = new FormData();
    body.set("album_id", target);
    body.set("batch_id", batchId);
    body.set("upload_id", key);
    body.set("image", new Blob([bytes], { type: "image/webp" }), "main.webp");
    body.set("thumb", new Blob([thumb], { type: "image/webp" }), "small.webp");
    return request("/api/photos", { method: "POST", headers: { Cookie: user }, body });
  };
  assert.equal((await upload(album.id, batch, Buffer.from("invalid"))).status, 400);
  const uploaded = await upload(album.id, batch);
  assert.equal(uploaded.status, 201);
  const privateId = (await uploaded.json()).id;
  const media = "/api/photos/" + privateId;
  const paths = [
    albumPath,
    media,
    media + "?size=thumb",
    media + "/comments",
    "/api/view/photos/" + privateId,
    "/api/view/memories/dia-diem/" + family.place_id,
    "/api/view/memories/thoi-gian/" + family.milestone_id,
  ];
  for (const path of paths) {
    assert.equal((await read(path)).status, 404, path);
    for (const cookie of [admin, user]) {
      const res = await read(path, cookie);
      assert.equal(res.status, 200, path);
      assert.match(res.headers.get("cache-control"), /no-store/);
    }
  }
  assert.equal((await jsonRequest(media + "/comments", "POST", { body: title }, admin)).status, 401);
  assert.equal((await jsonRequest(media + "/comments", "POST", { body: title }, user)).status, 201);
  const existing = (id) => ({ mode: "existing", id });
  // Share public memories with a private album and vice versa.
  for (const [dest, group] of [
    [family, links],
    [links, family],
  ]) {
    const request_id = randomUUID();
    const metadata = await jsonRequest(
      "/api/family/contributions",
      "POST",
      {
        request_id,
        album: existing(dest.album_id),
        place: existing(group.place_id),
        milestone: existing(group.milestone_id),
      },
      user,
    );
    assert.equal(metadata.status, 201);
    const res = await upload(dest.album_id, request_id);
    assert.equal(res.status, 201);
    if (dest === links) {
      const view = await json("/api/view/photos/" + (await res.json()).id + "?view=place&group=" + group.place_id);
      assert.equal(view.placeTitle, null);
      assert.equal(view.milestoneTitle, null);
      assert.equal(view.backHref, "/album/" + links.album_id);
    }
  }
  for (const path of [
    "/api/view/places",
    "/api/view/milestones",
    "/api/view/albums",
    "/api/view/albums/" + links.album_id,
  ]) {
    const output = JSON.stringify(await json(path));
    for (const value of [title, privateId, album.id, family.place_id, family.milestone_id])
      assert.ok(!output.includes(value), path);
  }
  for (const [kind, group] of [
    ["place", links.place_id],
    ["milestone", links.milestone_id],
  ]) {
    const view = "/api/view/photos/" + id + "?view=" + kind + "&group=" + group;
    assert.equal((await json(view)).total, groupCount);
    assert.equal((await json(view, user)).total, groupCount + 1);
  }
  for (const status of ["pending", "rejected", "blocked", "approved"]) {
    assert.equal((await jsonRequest("/api/admin/users/" + fixture.user, "PATCH", { status }, admin)).status, 200);
    if (status === "approved") break;
    for (const path of paths) assert.equal((await read(path, user)).status, 404, path);
    assert.equal((await read(url, user)).status, 200);
    assert.equal((await jsonRequest(media + "/comments", "POST", { body: "denied" }, user)).status, 401);
  }
  assert.equal((await modify({ audience: "public" })).status, 200);
  assert.equal((await upload(album.id, batch)).status, 409);
  assert.equal((await create({ ...existing(album.id), audience: "family" })).status, 409);
  const validators = [];
  for (const path of [media, media + "?size=thumb"]) {
    const image = await read(path);
    assert.equal(image.status, 200);
    const tag = image.headers.get("etag");
    assert.ok(tag);
    validators.push(tag);
    assert.equal((await request(path, { headers: { "If-None-Match": tag } })).status, 304);
  }
  assert.notEqual(...validators);
  assert.equal((await modify({ audience: "family" })).status, 200);
  for (const [i, path] of [media, media + "?size=thumb"].entries()) {
    for (const method of ["GET", "HEAD"])
      assert.equal((await request(path, { method, headers: { "If-None-Match": validators[i] } })).status, 404);
  }
  assert.equal((await modify({ restore: false })).status, 200);
  assert.equal((await read(albumPath, user)).status, 404);
  assert.equal((await modify({ restore: true })).status, 200);
  assert.equal((await read(albumPath)).status, 404);
  assert.equal((await json(albumPath, admin)).audience, "family");
  assert.equal(
    (await request("/api/admin/photos/" + privateId, { method: "DELETE", headers: { Cookie: admin } })).status,
    200,
  );
  assert.equal((await read(media + "?size=thumb", user)).status, 404);
  console.log("T09 audience, roles, revocation, links, ETags, legacy fallback and deletion passed");
}
