import assert from "node:assert/strict";
import { chromium } from "playwright";
import { randomUUID } from "node:crypto";

export async function checkUI({ origin, user, admin, links, id, jsonRequest, request }) {
  assert.equal(new URL(origin).hostname, "127.0.0.1");
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      reducedMotion: "reduce",
    });
    const p = await ctx.newPage();
    p.setDefaultTimeout(6000);
    const errors = [];
    p.on("pageerror", (err) => errors.push(err.message));
    const go = async (path) => {
      await p.goto(origin + path, { waitUntil: "domcontentloaded" });
      await p.locator("main:not([aria-busy])").waitFor();
    };
    const btn = (name) => p.getByRole("button", { name, exact: true });
    const json = async (path) => (await request(path, { headers: { Cookie: user } })).json();
    const auth = async (cookie) => {
      const [name, value] = cookie.split("=");
      await ctx.addCookies([{ url: origin, name, value }]);
    };
    const album = links.album_id;
    const patch = async (fields) => {
      const r = await jsonRequest(
        "/api/admin/family",
        "PATCH",
        { type: "album", id: album, title: "Fixture album", ...fields },
        admin,
      );
      assert.equal(r.status, 200);
    };
    const upload = "/dong-gop?album=" + album;
    await go("/album/" + album);
    await p.getByRole("link", { name: "Thêm ảnh", exact: true }).click();
    const login = p.getByRole("link", { name: "Đăng nhập Google" });
    const href = await login.getAttribute("href");
    assert.equal(new URL(href, origin).searchParams.get("returnTo"), upload);
    const start = await request(href);
    const state = start.headers.get("Set-Cookie").split(";")[0];
    const cb = await request("/api/auth/google/callback?error=access_denied", { headers: { Cookie: state } });
    const retry = new URL(cb.headers.get("location"));
    assert.equal(retry.searchParams.get("returnTo"), upload);
    await go(retry.pathname + retry.search);
    assert.equal(await p.getByRole("link", { name: "Tiếp tục với Google" }).getAttribute("href"), href);
    await auth(user);
    await go(upload);
    await p.getByText("Fixture album", { exact: true }).waitFor();
    const file = p.locator("input[type=file]");
    const png = await p.evaluate(() => document.createElement("canvas").toDataURL().split(",")[1]);
    const images = (n) =>
      Array.from({ length: n }, () => ({
        name: "same.png",
        buffer: Buffer.from(png, "base64"),
        mimeType: "image/png",
      }));
    assert.equal(
      await p.evaluate(() =>
        performance.getEntriesByType("resource").some((r) => /map-canvas|pin-picker|maplibre/.test(r.name)),
      ),
      false,
    );
    await file.setInputFiles(images(1));
    await patch({ audience: "family" });
    await btn("Đăng 1 ảnh").click();
    await p.getByText(/Quyền xem đã thay đổi/).waitFor();
    await p.getByText("Đã chọn 1 ảnh").waitFor();
    await patch({ restore: false });
    await go(upload);
    await p.getByText(/Album này không còn khả dụng/).waitFor();
    await patch({ restore: true });
    await patch({ audience: "public" });
    await go("/dong-gop");
    await p.locator(".upload-line").first().click();
    await btn("Tạo album").click();
    assert.equal(await p.getByRole("radio", { name: /Gia đình/ }).isChecked(), true);
    const title = "Đà Lạt " + randomUUID().slice(0, 6);
    await p.getByLabel("Tên album").fill(title);
    await p.keyboard.press("Escape");
    assert.ok(!(await json("/api/view/albums")).some((a) => a.title === title));
    console.log("T06 signed local session, OAuth retry destination, audience race, archive and cancel passed");
    for (const [n, add] of [
      [1, 1],
      [5, 4],
      [20, 15],
    ]) {
      await file.setInputFiles(images(add));
      const box = await btn("Đăng " + n + " ảnh").boundingBox();
      assert.ok(box && box.y >= 0 && box.y + box.height <= 844);
    }
    await p.getByText("+13").click();
    await p.locator("dialog").getByRole("button", { name: "Sửa ảnh 2", exact: true }).click();
    await p.getByLabel("Lời kể riêng").fill("Ghi chú ảnh hai");
    await btn("Lưu").click();
    await p.locator("dialog .icon").click();
    await file.setInputFiles(images(1));
    await p.getByText("Đã chọn 21 ảnh").waitFor();
    await btn("Sửa ảnh 1").click();
    await btn("Bỏ ảnh").click();
    await btn("Sửa ảnh 1").click();
    assert.equal(await p.getByLabel("Lời kể riêng").inputValue(), "Ghi chú ảnh hai");
    await btn("Hủy").click();
    await p.locator("button.upload-line").click();
    await btn("Tạo album").click();
    await p.getByLabel("Tên album").fill(title);
    await p.getByLabel("Ngày kỷ niệm").fill("2026-06-14");
    await p.getByRole("radio", { name: /Công khai/ }).check();
    await btn("Dùng album này").click();
    await p.locator("summary").click();
    await p.getByRole("combobox", { name: "Địa điểm" }).selectOption(links.place_id);
    await p.getByRole("combobox", { name: "Dấu mốc" }).selectOption(links.milestone_id);
    await p.locator("summary").click();
    let sent = 0;
    const uploads = [],
      batches = [];
    p.on("request", (r) => {
      if (r.url().endsWith("/api/family/contributions")) batches.push(r.postDataJSON().request_id);
    });
    await p.route("**/api/photos", async (route) => {
      sent++;
      const payload = route.request().postDataBuffer().toString("latin1");
      uploads.push(payload.match(/name="upload_id"\r\n\r\n([^\r]+)/)?.[1]);
      if (sent === 3) return route.abort();
      if (sent === 5) {
        await route.fetch();
        return route.abort();
      }
      return route.continue();
    });
    await btn("Đăng 20 ảnh").click();
    await p.getByText("Đã đăng 18/20 ảnh").waitFor({ timeout: 30000 });
    assert.deepEqual(await p.locator(".progress article strong").allTextContents(), ["Ảnh 3", "Ảnh 5"]);
    await btn("Xem 18 ảnh đã đăng").click();
    await p.keyboard.press("Escape");
    await btn("Kết thúc lượt này").click();
    await btn("Ở lại").click();
    await btn("Thử lại 2 ảnh").click();
    await p.getByText("Đã đăng đủ 20 ảnh").waitFor();
    assert.equal(sent, 22);
    assert.ok(uploads[2]);
    assert.deepEqual(uploads.slice(20), [uploads[2], uploads[4]]);
    const created = (await json("/api/view/albums")).filter((a) => a.title === title);
    assert.equal(created.length, 1);
    const a = created[0];
    assert.equal(a.photo_count, 20);
    assert.equal(a.audience, "public");
    const detail = await json("/api/view/albums/" + a.id);
    assert.equal(new Set(detail.photos.map((row) => row.id)).size, 20);
    assert.ok(
      detail.photos.every(
        (row) => row.place_title === "Fixture journey" && row.milestone_title === "Fixture milestone",
      ),
    );
    assert.equal(detail.photos.filter((row) => row.caption === "Ghi chú ảnh hai").length, 1);
    await p.evaluate(() => (window.samePage = true));
    await btn("Đăng lượt khác").click();
    await btn("Chọn ảnh").waitFor();
    assert.ok(await p.evaluate(() => window.samePage));
    await file.setInputFiles(images(1));
    await p.locator("button.upload-line").click();
    await p.getByText(title, { exact: true }).waitFor();
    await p.getByText("Fixture album", { exact: true }).first().click();
    await btn("Đăng 1 ảnh").click();
    await p.getByText("Đã đăng đủ 1 ảnh").waitFor();
    assert.equal(new Set(batches).size, 2);
    assert.notEqual(uploads[22], uploads[0]);
    await btn("Đăng lượt khác").click();
    await file.setInputFiles([
      ...images(101),
      { name: "bad.txt", mimeType: "text/plain", buffer: Buffer.from("abc") },
      { name: "big.png", mimeType: "image/png", buffer: Buffer.alloc(20 * 1024 * 1024 + 1) },
    ]);
    await p.getByText("Đã chọn 100 ảnh").waitFor();
    assert.match(await p.getByRole("alert").innerText(), /1 tệp không hợp lệ.*1 tệp quá.*1 ảnh vượt/);
    await p.locator(".upload-head button").click();
    await btn("Ở lại").click();
    await p.locator(".upload-head button").click();
    await btn("Rời trang").click();
    console.log("T07 selection, limits, duplicate names, T08 retry, lost response and reset passed");
    await go("/album/" + a.id);
    await p.locator(".tile").first().waitFor();
    const urls = await p.locator(".tile img").evaluateAll((nodes) => nodes.map((i) => i.src));
    assert.equal(urls.length, 20);
    assert.ok(urls.every((url) => url.endsWith("?size=thumb")));
    const widths = [320, 390, 599, 600, 680, 681, 767, 768, 780, 781, 960, 961, 1023, 1024, 1280, 1440];
    const sweep = async (selector) => {
      for (const width of widths) {
        await p.setViewportSize({ width, height: 844 });
        const { overflow, nav, cols } = await p.evaluate(
          (selector) => ({
            overflow: document.documentElement.scrollWidth - innerWidth,
            nav: [...document.querySelectorAll("nav")].filter((n) => n.getBoundingClientRect().height).length,
            cols: getComputedStyle(document.querySelector(selector)).gridTemplateColumns.split(" ").length,
          }),
          selector,
        );
        assert.equal(overflow, 0, String(width));
        assert.equal(nav, 1);
        const index = width < 600 ? 0 : width < 768 ? 1 : width < 1024 ? 2 : 3;
        assert.equal(cols, (selector === ".photo-grid" ? [3, 4, 5, 6] : [2, 3, 3, 4])[index]);
      }
    };
    await sweep(".photo-grid");
    await p.setViewportSize({ width: 844, height: 390 });
    await p.evaluate(() => (document.documentElement.style.fontSize = "125%"));
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 844);
    await p.setViewportSize({ width: 390, height: 844 });
    await p.evaluate(() => (document.documentElement.style.fontSize = ""));
    const visible = await p.evaluate(
      () =>
        [...document.querySelectorAll(".tile")].filter(
          (el) =>
            el.getBoundingClientRect().bottom <= document.querySelector(".bottom").getBoundingClientRect().top,
        ).length,
    );
    assert.ok(visible >= 12);
    await btn("Ảnh và lời kể").click();
    await p.locator(".stories").waitFor();
    await btn("Ảnh").click();
    await p.getByRole("link", { name: "Xem ảnh 11", exact: true }).click();
    await p.getByText("11 / 20").waitFor();
    await p.keyboard.press("ArrowRight");
    await p.getByText("12 / 20").waitFor();
    await p.goBack();
    await p.locator(".photo-grid").waitFor();
    assert.equal(await p.evaluate(() => document.activeElement.getAttribute("aria-label")), "Xem ảnh 11");
    console.log("T03 gallery, focus and history passed, visible squares:", visible);
    await go("/album");
    await sweep(".album-grid");
    await p.setViewportSize({ width: 390, height: 844 });
    const search = p.getByRole("searchbox");
    for (const text of ["da lat", "14/06/2026", "2026-06-14"]) {
      await search.fill(text);
      await p.locator(".album-card").filter({ hasText: title }).waitFor();
    }
    await btn("2026").click();
    await p.getByLabel("Sắp xếp").selectOption("old");
    const filtered = p.url();
    await p.locator(".album-card").filter({ hasText: title }).click();
    await btn("Tất cả album").click();
    await search.waitFor();
    assert.equal(p.url(), filtered);
    const one = await json("/api/view/albums/" + a.id);
    for (const count of [0, 1, 6]) {
      const rows = Array.from({ length: count }, (_, i) => ({
        ...a,
        id: i ? randomUUID() : a.id,
        title: i ? "A".repeat(150) : title,
      }));
      await p.route("**/api/view/albums", (r) => r.fulfill({ json: rows }));
      await go("/");
      assert.equal(await p.locator(".hero").count(), Math.min(count, 1));
      assert.equal(await p.locator(".album-card").count(), count === 6 ? 4 : 0);
      if (count) {
        await p.reload();
        assert.equal(await p.locator(".hero").getAttribute("href"), "/album/" + a.id);
      }
      await p.unroute("**/api/view/albums");
    }
    console.log("T01 breakpoints, landscape and enlarged text, T02 search, empty and stable covers passed");
    const first = one.photos[0].id;
    await go("/anh/" + first);
    assert.equal(await btn("Xem ảnh trước").count(), 0);
    await btn("Mở rộng").click();
    await p.keyboard.press("Escape");
    await btn("Mở rộng").waitFor();
    const cdp = await ctx.newCDPSession(p);
    async function swipe() {
      for (const [type, x] of [
        ["touchStart", 260],
        ["touchMove", 200],
        ["touchMove", 120],
        ["touchEnd", 0],
      ]) {
        await cdp.send("Input.dispatchTouchEvent", { type, touchPoints: x ? [{ x, y: 235 }] : [] });
      }
    }
    await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 2 });
    assert.ok(await p.evaluate(() => visualViewport.scale > 1));
    await swipe();
    await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1 });
    await p.getByText("1 / 20", { exact: true }).waitFor();
    await swipe();
    await p.getByText("2 / 20", { exact: true }).waitFor();
    await p.keyboard.press("ArrowLeft");
    await p.getByText("1 / 20", { exact: true }).waitFor();
    async function edit(title, caption, action) {
      await btn("Sửa thông tin").click();
      await p.getByLabel("Tên ảnh").fill(title);
      await p.getByLabel("Lời kể").fill(caption);
      await btn(action).click();
      await p.locator("dialog").waitFor({ state: "detached" });
    }
    await edit("Hủy", "Hủy", "Hủy");
    await edit("Đã lưu", "Lời kể mới", "Lưu");
    await edit("Bỏ", "Bỏ", "Hủy");
    await p.getByRole("heading", { name: "Đã lưu" }).waitFor();
    await p.getByText("Lời kể mới").waitFor();
    await btn("Bình luận").click();
    await p.getByText("Chưa có bình luận.").waitFor();
    await p.route(
      "**/comments",
      async (r) => {
        await r.fetch();
        await r.abort();
      },
      { times: 1 },
    );
    const comment = p.getByLabel("Viết bình luận");
    await comment.fill("Lời nhắn");
    await btn("Gửi bình luận").click();
    await p.getByRole("alert").waitFor();
    assert.equal(await comment.inputValue(), "Lời nhắn");
    await btn("Gửi bình luận").click();
    await p.getByText("1 bình luận").waitFor();
    assert.equal((await json("/api/photos/" + first + "/comments")).comments.length, 1);
    await p.keyboard.press("Escape");
    await btn("Quay lại").click();
    await p.locator(".photo-grid").waitFor();
    assert.equal(new URL(p.url()).pathname, "/album/" + a.id);
    for (const [kind, group] of [
      ["place", links.place_id],
      ["milestone", links.milestone_id],
    ]) {
      await go("/anh/" + id + "?view=" + kind + "&group=" + group);
      const link = await json("/api/view/photos/" + id + "?view=" + kind + "&group=" + group);
      assert.equal(link.total, 21);
      await p.keyboard.press(link.previousHref ? "ArrowLeft" : "ArrowRight");
      await p.waitForURL(origin + (link.previousHref || link.nextHref));
      await btn("Quay lại").click();
      await p.waitForURL(origin + link.backHref);
    }
    await p.route("https://tiles.openfreemap.org/**", (r) => r.abort());
    await go("/ban-do");
    await btn("Danh sách").click();
    await p.locator(".pin-row").filter({ hasText: "Fixture journey" }).first().click();
    await p.getByText("Xem 21 ảnh tại đây").click();
    await btn("Bản đồ").click();
    await p.locator(".pin-info").waitFor();
    await go("/dong-thoi-gian");
    await p.locator(".year button").first().click();
    await p.locator(".year button").first().click();
    await p.locator("article").filter({ hasText: "Fixture milestone" }).getByText("Xem 21 ảnh").click();
    await btn("Dấu mốc").click();
    await p.getByText("Xem 21 ảnh").waitFor();
    const empty = await jsonRequest(
      "/api/family/contributions",
      "POST",
      {
        request_id: randomUUID(),
        album: { mode: "existing", id: a.id },
        milestone: { mode: "new", title: "Chưa có ảnh", event_date: "2026-01-13" },
      },
      user,
    );
    assert.equal(empty.status, 201);
    await go("/ky-niem/thoi-gian/" + (await empty.json()).milestone_id);
    await p.getByText("Chưa có ảnh tại đây").waitFor();
    assert.equal(await p.locator(".tile").count(), 0);
    await go("/anh/" + one.photos.at(-1).id);
    assert.equal(await btn("Xem ảnh tiếp theo").count(), 0);
    await p.getByText("20 / 20").waitFor();
    await p.keyboard.press("ArrowRight");
    await p.getByText("20 / 20").waitFor();
    await go("/anh/" + first);
    const delayed = "**/api/view/photos/" + one.photos[1].id + "*";
    let release;
    const hold = new Promise((resolve) => {
      release = resolve;
    });
    await p.route(delayed, async (route) => {
      await hold;
      await route.continue();
    });
    const pending = p.waitForRequest(delayed);
    await btn("Xem ảnh 2").click();
    await pending;
    await btn("Xem ảnh 4").click();
    await p.getByText("4 / 20").waitFor();
    release();
    await p.unroute(delayed);
    assert.equal(new URL(p.url()).pathname, "/anh/" + one.photos[3].id);
    await ctx.clearCookies();
    await go("/anh/" + first);
    assert.equal(await btn("Sửa thông tin").count(), 0);
    await btn("Bình luận").click();
    await p.getByText("Đăng nhập để bình luận").waitFor();
    assert.equal(await comment.count(), 0);
    await auth(user);
    await patch({ audience: "family" });
    for (const [kind, group] of [
      ["dia-diem", links.place_id],
      ["thoi-gian", links.milestone_id],
    ]) {
      const data = await (await request("/api/view/memories/" + kind + "/" + group)).json();
      assert.equal(data.photos.length, 20);
      assert.ok(!JSON.stringify(data).includes(album));
    }
    await patch({ audience: "public" });
    await auth(admin);
    await go("/admin");
    await p.getByRole("button", { name: "Quản lý kỷ niệm" }).first().click();
    for (const [label, confirm, scope] of [
      ["Gia đình", "Xác nhận chuyển về Gia đình", "family"],
      ["Công khai", "Xác nhận công khai", "public"],
    ]) {
      await p
        .locator(".admin-content-row")
        .filter({ hasText: title })
        .first()
        .getByText("Sửa", { exact: true })
        .click();
      await p.locator("dialog").getByText(label, { exact: true }).click();
      await btn("Lưu thay đổi").click();
      await btn(confirm).waitFor();
      await p.keyboard.press("Escape");
      await btn("Lưu thay đổi").waitFor();
      assert.notEqual((await json("/api/view/albums/" + a.id)).audience, scope);
      await btn("Lưu thay đổi").click();
      await btn(confirm).click();
      await p.locator("dialog").first().waitFor({ state: "detached" });
      assert.equal((await json("/api/view/albums/" + a.id)).audience, scope);
    }
    console.log("T09 mixed groups and admin confirmation in both directions passed");
    await p.route("**/api/photos/*?size=thumb", (r) => r.abort());
    await go("/album/" + a.id);
    await p.locator(".missing").first().waitFor();
    assert.deepEqual(errors, []);
    console.log(
      "T04 album, groups, offline map, keyboard, T05 edit and comments, T10 thumbnail routing and failure passed",
    );
  } finally {
    await browser.close();
  }
}
