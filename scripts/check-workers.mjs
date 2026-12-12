import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium, devices } from "playwright";
import { refreshColdWorker } from "./cold-worker.mjs";

const port = 43927;
const origin = process.env.GAUFAMILY_SMOKE_ORIGIN ?? `http://127.0.0.1:${port}`;
const wrangler = "node_modules/wrangler/bin/wrangler.js";
const local = !process.env.GAUFAMILY_SMOKE_ORIGIN;
const benchmark = Boolean(process.env.GAUFAMILY_BENCHMARK_RESULTS);
if (benchmark && (!/^https:\/\/gaufamily-spa-benchmark\.[a-z0-9-]+\.workers\.dev$/.test(origin) ||
  !process.env.GAUFAMILY_STAGING_PASSWORD || !process.env.GAUFAMILY_FIXTURE_USER ||
  !process.env.GAUFAMILY_FIXTURE_SECRET || !process.env.GAUFAMILY_FIXTURE_ADMIN_PASSWORD)) {
  throw new Error("Remote write tests require the dedicated benchmark Worker and its fixture credentials");
}
const fixture = {
  user: process.env.GAUFAMILY_FIXTURE_USER ?? randomUUID(),
  secret: process.env.GAUFAMILY_FIXTURE_SECRET ?? randomUUID(),
  adminPassword: process.env.GAUFAMILY_FIXTURE_ADMIN_PASSWORD ?? randomUUID(),
};
const run = randomUUID();
const samples = [];
const coldEndpoints = new Set();
const startedAt = Date.now();
if (local) {
  const seed = spawnSync(process.execPath, [wrangler, "d1", "execute", "DB", "--local", "--command",
    `INSERT INTO users(id,google_sub,email,display_name,family_access_status)
     VALUES ('${fixture.user}','${fixture.user}','fixture@example.invalid','Fixture','approved')`,
  ], { encoding: "utf8" });
  if (seed.status !== 0) throw new Error(seed.stderr || "Could not seed local D1 fixture");
}
const child = local ? spawn(process.execPath, [
  wrangler, "dev", "--port", String(port),
  "--var", `USER_SESSION_SECRET:${fixture.secret}`,
  "--var", `ADMIN_SESSION_SECRET:${fixture.secret}`,
  "--var", `ADMIN_PASSWORD:${fixture.adminPassword}`,
  "--var", "GOOGLE_CLIENT_ID:gaufamily-synthetic-oauth-client",
  "--var", "GOOGLE_CLIENT_SECRET:gaufamily-synthetic-oauth-secret",
], { stdio: ["ignore", "pipe", "pipe"] }) : null;
let logs = "";
child?.stdout.on("data", chunk => { logs = (logs + String(chunk)).slice(-4000); });
child?.stderr.on("data", chunk => { logs = (logs + String(chunk)).slice(-4000); });

async function request(path, init) {
  const headers = new Headers(init?.headers);
  if (process.env.GAUFAMILY_STAGING_PASSWORD) {
    headers.set("Authorization", "Basic " + Buffer.from(`gaufamily:${process.env.GAUFAMILY_STAGING_PASSWORD}`).toString("base64"));
  }
  const url = new URL(path, origin);
  const trace = benchmark && url.pathname.startsWith("/api/") ? `${run}-${samples.length}` : null;
  const sample = trace ? {
    trace, endpoint: (init?.method ?? "GET") + " " + url.pathname.replace(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi, ":id"),
  } : null;
  if (sample) {
    samples.push(sample);
    url.searchParams.set("gau_sample", trace);
  }
  const unauthenticatedNegative = !headers.has("Cookie") &&
    (url.pathname === "/api/admin/users" || sample?.endpoint === "POST /api/photos");
  let generation;
  if (sample && process.env.GAUFAMILY_COLD_BUNDLE && !unauthenticatedNegative && !coldEndpoints.has(sample.endpoint)) {
    coldEndpoints.add(sample.endpoint);
    const fresh = await refreshColdWorker();
    url.hostname = fresh.origin.hostname;
    headers.set("X-Gaufamily-Benchmark-Generation", fresh.generation);
    generation = fresh.generation;
  }
  const send = () => fetch(url, { redirect: "manual", signal: AbortSignal.timeout(30000), ...init, headers });
  let response = await send();
  for (let retry = 0; generation && response.status === 409 &&
    response.headers.get("X-Gaufamily-Benchmark-Generation") !== generation && retry < 8; retry++) {
    await response.body?.cancel();
    await sleep(500);
    response = await send();
  }
  if (sample) Object.assign(sample, {
    status: response.status, isolate: response.headers.get("X-Gaufamily-Isolate"), ray: response.headers.get("CF-Ray"),
  });
  if (generation) {
    assert.equal(response.headers.get("X-Gaufamily-Benchmark-Generation"), generation, sample.endpoint);
    assert.equal(sample.isolate, "cold", sample.endpoint);
  }
  return response;
}

async function jsonRequest(path, method, value, cookie = "") {
  return request(path, { method, headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify(value) });
}

async function checkBrowser({ albumId, photoId, userCookie } = {}) {
  const browser = await chromium.launch();
  try {
    for (const profile of [devices["Desktop Chrome"], devices["Pixel 7"]]) {
      const context = await browser.newContext({
        ...profile,
        ...(process.env.GAUFAMILY_STAGING_PASSWORD ? {
          httpCredentials: { username: "gaufamily", password: process.env.GAUFAMILY_STAGING_PASSWORD },
        } : {}),
      });
      try {
        const page = await context.newPage();
        const routes = [
          ["/", albumId ? /Fixture album|Album của nhà mình/ : /.+/], ["/album?q=fixture", /^Album$/],
          ["/ban-do", /^Bản đồ$/], ["/dong-thoi-gian", /^Dấu mốc$/],
          ["/dang-nhap", /Đăng nhập Gia đình Gấu/], ["/tai-khoan", /^Tài khoản$/],
          ["/dong-gop", /^Thêm ảnh$/], ["/admin", /Quản trị/],
          ["/chinh-sach-bao-mat", /Chính sách bảo mật/], ["/dieu-khoan-su-dung", /Điều khoản sử dụng/],
        ];
        if (albumId) routes.push([`/album/${albumId}`, /Fixture album/], [`/anh/${photoId}`, /Ảnh kỷ niệm|Fixture edit/]);
        for (const [path, heading] of routes) {
          const response = await page.goto(origin + path, { waitUntil: "domcontentloaded" });
          assert.equal(response.status(), 200, path);
          await page.getByRole("heading", { name: heading }).first().waitFor({ timeout: 8000 });
        }
        await page.goto(origin);
        await page.evaluate(() => { window.spaNavigation = true; });
        await page.locator('a[href="/album"]:visible').first().click();
        await page.getByRole("heading", { name: "Album", exact:true }).waitFor();
        assert.equal(await page.evaluate(() => window.spaNavigation), true);
        if (userCookie && profile.isMobile) {
          const uploads = [];
          page.on("response", async response => {
            if (response.request().method() === "POST" && /\/api\/(photos|family\/contributions)$/.test(response.url())) {
              const data = await response.json().catch(() => ({}));
              uploads.push({ status: response.status(), error: data.error });
            }
          });
          await context.addCookies([{ url: origin, name: "11local_user", value: userCookie.slice("11local_user=".length) }]);
          await page.goto(`${origin}/dong-gop?album=${albumId}`);
          const base64 = await page.evaluate(() => {
            const canvas = document.createElement("canvas");
            canvas.width = 80;
            canvas.height = 60;
            const drawing = canvas.getContext("2d");
            drawing.fillStyle = "#d99846";
            drawing.fillRect(0, 0, 80, 60);
            return canvas.toDataURL("image/png").split(",")[1];
          });
          await page.locator('input[type="file"]').setInputFiles([1, 2].map(index => ({
            name: `fixture-${index}.png`, mimeType: "image/png", buffer: Buffer.from(base64, "base64"),
          })));
          await page.getByRole("button", { name: /Đăng 2 ảnh/ }).click();
          await page.getByText("Đã đăng đủ 2 ảnh").waitFor({ timeout: 15000 })
            .catch(async error => {
              const messages = await page.getByRole("alert").allTextContents();
              throw new Error(`Browser upload did not finish: ${JSON.stringify({ uploads, messages })}`, { cause: error });
            });
        }
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
}

async function checkWrites(runBrowser) {
  const payload = Buffer.from(JSON.stringify({
    id: fixture.user, email: "fixture@example.invalid", name: "Fixture", avatarUrl: null,
    exp: Math.floor(Date.now() / 1000) + 600,
  })).toString("base64url");
  const signed = createHmac("sha256", fixture.secret).update(payload).digest("base64url");
  const user = `11local_user=${payload}.${signed}`;
  const login = await jsonRequest("/api/admin/session", "POST", { password: fixture.adminPassword });
  assert.equal(login.status, 200);
  assert.match(login.headers.get("Set-Cookie"), /HttpOnly/i);
  const admin = login.headers.get("Set-Cookie").split(";")[0];
  assert.equal((await (await request("/api/admin/session", { headers: { Cookie: admin } })).json()).authenticated, true);
  assert.equal((await request("/api/view/admin", { headers: { Cookie: admin } })).status, 200);
  assert.equal((await request("/api/admin/users", { headers: { Cookie: admin } })).status, 200);
  assert.equal((await (await request("/api/auth/session", { headers: { Cookie: user } })).json()).authenticated, true);
  assert.equal((await (await request("/api/view/contribute", { headers: { Cookie: user } })).json()).authorized, true);

  const batch = randomUUID();
  const contribution = {
    request_id: batch, album: { mode: "new", title: "Fixture album", audience:"public" },
    place: { mode: "new", title: "Fixture journey", latitude: 22.67, longitude: 106.26 },
    milestone: { mode: "new", title: "Fixture milestone", event_date: "2026-12-03" },
  };
  const results = await Promise.all([1, 2].map(() =>
    jsonRequest("/api/family/contributions", "POST", contribution, user)));
  for (const result of results) assert.equal(result.status, 201);
  const [links, retry] = await Promise.all(results.map(response => response.json()));
  assert.deepEqual(links, retry);

  const bytes = process.env.GAUFAMILY_UPLOAD_FIXTURE
    ? readFileSync(process.env.GAUFAMILY_UPLOAD_FIXTURE)
    : Buffer.from("UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA", "base64");
  const key = randomUUID();
  function photoUpload() {
    const body = new FormData();
    body.set("upload_id", key);
    body.set("album_id", links.album_id);
    body.set("batch_id", batch);
    body.set("image", new Blob([bytes], { type: "image/webp" }), "fixture.webp");
    return request("/api/photos", { method: "POST", body, headers: { Cookie: user } });
  }
  const upload = await photoUpload();
  assert.equal(upload.status, 201);
  const { id } = await upload.json();
  const repeated = await photoUpload();
  assert.equal(repeated.status, 201);
  assert.equal((await repeated.json()).id, id);

  const photoUrl = `/api/photos/${id}`;
  const image = await request(photoUrl);
  assert.equal(image.status, 200);
  assert.equal(createHash("sha256").update(Buffer.from(await image.arrayBuffer())).digest("hex"),
    createHash("sha256").update(bytes).digest("hex"));
  const etag = { "If-None-Match": image.headers.get("ETag") };
  assert.equal((await request(photoUrl, { headers: etag })).status, 304);
  const createdComment = await jsonRequest(photoUrl + "/comments", "POST", { body: "Fixture comment" }, user);
  assert.equal(createdComment.status, 201);
  const { comment } = await createdComment.json();
  assert.equal((await (await request(photoUrl + "/comments")).json()).comments[0].id, comment.id);
  assert.equal((await request(photoUrl + "/comments/" + comment.id, { method: "DELETE", headers: { Cookie: user } })).status, 200);
  assert.equal((await jsonRequest(photoUrl + "/details", "PATCH", { title: "Fixture edit", caption: "Fixture caption" }, user)).status, 200);
  assert.equal((await (await request(`/api/view/photos/${id}`, { headers: { Cookie: user } })).json()).canEdit, true);
  assert.equal((await (await request(`/api/view/photos/${id}`)).json()).canEdit, false);
  assert.equal((await request(`/api/view/albums/${links.album_id}`)).status, 200);
  assert.equal((await request(`/api/view/memories/dia-diem/${links.place_id}`)).status, 200);
  assert.equal((await request(`/api/view/memories/thoi-gian/${links.milestone_id}`)).status, 200);
  if (runBrowser) await checkBrowser({ albumId: links.album_id, photoId: id, userCookie: user });

  if(local){
    if(runBrowser){const {checkUI}=await import("./check-ui.mjs");await checkUI({origin,user,admin,links,id,jsonRequest,request});}
    const {checkAccess}=await import("./check-access.mjs");
    await checkAccess({groupCount:runBrowser?21:1,request,jsonRequest,admin,user,fixture,links,bytes,id,etag});
  }
  const mapPlace = { title: "Fixture curated pin", latitude: 22.6, longitude: 106.3, album_ids: [links.album_id] };
  const createdPlace = await jsonRequest("/api/admin/places", "POST", mapPlace, admin);
  assert.equal(createdPlace.status, 201);
  const { id: placeId } = await createdPlace.json();
  assert.equal((await jsonRequest("/api/admin/places", "PATCH", { ...mapPlace, id: placeId, visibility: false }, admin)).status, 200);
  assert.equal((await request("/api/admin/places", { headers: { Cookie: admin } })).status, 200);
  assert.equal((await jsonRequest("/api/admin/places", "DELETE", { id: placeId }, admin)).status, 200);
  assert.equal((await jsonRequest("/api/admin/places", "PATCH", { id: placeId, restore: true }, admin)).status, 200);

  const milestone = { type: "milestone", title: `Fixture admin ${batch}`, event_date: "2026-12-03" };
  assert.equal((await jsonRequest("/api/admin/family", "POST", milestone, admin)).status, 201);
  const family = await (await request("/api/admin/family", { headers: { Cookie: admin } })).json();
  const createdMilestone = family.milestones.find(row => row.title === milestone.title);
  assert.ok(createdMilestone);
  assert.equal((await jsonRequest("/api/admin/family", "PATCH", { ...milestone, id: createdMilestone.id }, admin)).status, 200);
  assert.equal((await jsonRequest("/api/admin/family", "DELETE", { type: "milestone", id: createdMilestone.id }, admin)).status, 200);

  const album = { type: "album", id: links.album_id };
  assert.equal((await jsonRequest("/api/admin/family", "PATCH", { ...album, restore: false }, admin)).status, 200);
  assert.equal((await request(photoUrl, { headers: etag })).status, 404);
  assert.equal((await jsonRequest("/api/admin/family", "PATCH", { ...album, restore: true }, admin)).status, 200);
  assert.equal((await request(photoUrl)).status, 200);
  assert.equal((await jsonRequest(`/api/admin/users/${fixture.user}`, "PATCH", { status: "blocked" }, admin)).status, 200);
  assert.equal((await photoUpload()).status, 401);
  assert.equal((await request(`/api/admin/photos/${id}`, { method: "DELETE", headers: { Cookie: admin } })).status, 200);
  assert.equal((await request(photoUrl, { headers: etag })).status, 404);
  assert.equal((await jsonRequest(`/api/admin/users/${fixture.user}`, "PATCH", { status: "approved" }, admin)).status, 200);
  const logout = await request("/api/auth/logout", { method: "POST", headers: { Cookie: user } });
  assert.match(logout.headers.get("Set-Cookie"), /11local_user=;.*Max-Age=0/i);
  const adminLogout = await request("/api/admin/session", { method: "DELETE", headers: { Cookie: admin } });
  assert.match(adminLogout.headers.get("Set-Cookie"), /11local_admin=;.*Max-Age=0/i);
}

try {
  let health;
  for (let attempt = 0; attempt < 40; attempt++) {
    health = await request("/api/monitor/resources").catch(() => null);
    if (health?.ok || child?.exitCode !== null && child) break;
    await sleep(500);
  }
  assert.equal(health?.status, 200);
  assert.deepEqual(await health.json(), { service: "nha-cua-gau", runtime: "cloudflare-workers", status: "ok" });

  for (const [path, pattern] of [
    ["/dang-nhap", /id="root"/],
    ["/chinh-sach-bao-mat", /id="root"/],
    ["/robots.txt", /sitemap.xml/],
    ["/album", /id="root"/],
    ["/ban-do", /id="root"/],
    ["/dong-thoi-gian", /id="root"/],
  ]) {
    const response = await request(path);
    assert.equal(response.status, 200, path);
    assert.match(await response.text(), pattern, path);
  }
  const session = await request("/api/auth/session");
  assert.match(session.headers.get("Cache-Control"), /no-store/);
  assert.equal((await session.json()).authenticated, false);
  assert.equal((await request("/api/admin/users")).status, 401);
  const writes = process.env.GAUFAMILY_SMOKE_READ_ONLY === "true" ? 503 : 401;
  assert.equal((await request("/api/photos", { method: "POST" })).status, writes);
  assert.equal((await request("/api/photos", { method: "POST", headers: { Origin: "https://example.invalid" } })).status,
    writes === 503 ? 503 : 403);
  assert.equal((await request("/dia-diem/legacy")).status, 404);
  for (const path of ["/api/view/albums", "/api/view/places", "/api/view/milestones"]) {
    assert.ok(Array.isArray(await (await request(path)).json()), path);
  }
  const mapRedirect = await request("/map?q=test");
  assert.equal(mapRedirect.status, 308);
  assert.equal(new URL(mapRedirect.headers.get("Location")).pathname, "/ban-do");
  if (local || benchmark) {
    const start = await request("/api/auth/google/start?returnTo=%2Fdong-gop");
    assert.equal(start.status, 307);
    const target = new URL(start.headers.get("Location"));
    assert.equal(target.origin, "https://accounts.google.com");
    assert.equal(new URL(target.searchParams.get("redirect_uri")).pathname, "/api/auth/google/callback");
    assert.match(start.headers.get("Set-Cookie"), /HttpOnly.*SameSite=lax/i);
    const mismatch = await request("/api/auth/google/callback?code=fixture&state=invalid");
    assert.equal(mismatch.status, 307);
    assert.equal(new URL(mismatch.headers.get("Location")).searchParams.get("error"), "invalid_state");
    const repeats = benchmark ? Number(process.env.GAUFAMILY_BENCHMARK_REPEATS ?? 1) : 1;
    assert.ok(Number.isInteger(repeats) && repeats >= 1 && repeats <= 20);
    for (let index = 0; index < repeats; index++) await checkWrites(index === 0 && !process.env.GAUFAMILY_SKIP_BROWSER);
  } else if (!process.env.GAUFAMILY_SKIP_BROWSER) {
    await checkBrowser();
  }
  console.log("Workers smoke passed");
} catch (error) {
  console.error(error, logs);
  process.exitCode = 1;
} finally {
  if (benchmark) writeFileSync(process.env.GAUFAMILY_BENCHMARK_RESULTS, JSON.stringify({ run, startedAt, samples }, null, 2));
  child?.kill("SIGTERM");
}
