import assert from "node:assert/strict";
import { test } from "node:test";
import { homeData, searchKey, longDate } from "../site-data.ts";

test("choose the first allowed cover without shuffling and keep empty albums", () => {
  const items = Array.from({ length: 6 }, (_, index) => ({
    id: String(index),
    title: "",
    description: "",
    event_date: null,
    cover_id: index ? String(index) : null,
    photo_count: index ? 1 : 0,
    audience: "family" as const,
  }));
  assert.equal(homeData(items).hero?.id, "1");
  assert.deepEqual(
    homeData(items).others.map((a) => a.id),
    ["0", "2", "3", "4"],
  );
  assert.equal(homeData([]).hero, undefined);
  assert.equal(homeData(items.slice(0, 1)).others.length, 1);
});
test("match Vietnamese text and format a date without timezone arithmetic", () => {
  assert.equal(searchKey("   ĐÀ    LẠT "), "da lat");
  assert.equal(longDate("2026-06-14"), "14 tháng 6 năm 2026");
});
