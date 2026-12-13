import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";

const dir = new URL("../d1/migrations/", import.meta.url);
const migrations = readdirSync(dir)
  .filter((name) => name.endsWith(".sql"))
  .sort();
function migrate(db, names) {
  for (const name of names) db.exec(readFileSync(new URL(name, dir), "utf8"));
}
function database(limit) {
  const db = new DatabaseSync(":memory:");
  migrate(db, migrations.slice(0, limit));
  db.exec(`INSERT INTO users(id,google_sub,family_access_status) VALUES ('u','oauth-user','approved');
    INSERT INTO family_albums(id,title) VALUES ('a','Album');`);
  return db;
}

test("keeps foreign keys, archive state, and a durable photo deletion queue", (t) => {
  const db = database();
  t.after(() => db.close());
  const insertPhoto =
    db.prepare(`INSERT INTO family_photos(id,album_id,uploaded_by,object_key,sha256,byte_length,width,height)
    VALUES ('p',?,'u','uploads/photo',?,10,1,1)`);
  assert.throws(() => insertPhoto.run("missing", "a".repeat(64)), /FOREIGN KEY/);
  insertPhoto.run("a", "a".repeat(64));
  db.exec("INSERT INTO family_photo_comments(photo_id,user_id,body) VALUES ('p','u','Comment')");
  db.exec("UPDATE family_albums SET archived_at='2026-12-03T00:00:00Z' WHERE id='a'");
  assert.equal(db.prepare("SELECT count(*) AS n FROM family_photos").get().n, 1);
  db.exec("DELETE FROM family_photos WHERE id='p'");
  assert.equal(db.prepare("SELECT count(*) AS n FROM family_photo_comments").get().n, 0);
  assert.equal(db.prepare("SELECT object_key FROM family_photo_deletions").get().object_key, "uploads/photo");
});

test("a conflicting contribution rolls back the new album instead of duplicating it", (t) => {
  const db = database();
  t.after(() => db.close());
  db.exec("INSERT INTO family_contribution_batches(user_id,request_id,album_id) VALUES ('u','request','a')");
  assert.throws(
    () =>
      db.exec(`BEGIN;
    INSERT INTO family_albums(id,title) VALUES ('b','Duplicate');
    INSERT INTO family_contribution_batches(user_id,request_id,album_id) VALUES ('u','request','b');
    COMMIT;`),
    /UNIQUE/,
  );
  db.exec("ROLLBACK");
  assert.equal(db.prepare("SELECT count(*) AS n FROM family_albums").get().n, 1);
});

test("0002 upgrade keeps legacy albums, archived dates and photo bytes, new albums default to family", (t) => {
  const db = database(2);
  t.after(() => db.close());
  db.exec(`INSERT INTO family_albums(id,title,archived_at) VALUES('b','Old','2026-01-01');
    INSERT INTO family_photos(id,album_id,uploaded_by,object_key,sha256,byte_length,width,height)
    VALUES('p','b','u','legacy','${"a".repeat(64)}',10,1,1)`);
  migrate(db, migrations.slice(2));
  db.exec("INSERT INTO family_albums(id,title) VALUES ('c','New')");
  assert.deepEqual(
    db
      .prepare("SELECT audience FROM family_albums ORDER BY id")
      .all()
      .map((r) => r.audience),
    ["public", "public", "family"],
  );
  assert.equal(db.prepare("SELECT archived_at FROM family_albums WHERE id='b'").get().archived_at, "2026-01-01");
  assert.equal(db.prepare("SELECT object_key FROM family_photos").get().object_key, "legacy");
  assert.throws(() => db.exec("UPDATE family_albums SET audience='invalid'"), /CHECK/);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
});

test("queue both variants after deletion and orphan previews after abandoned upload", (t) => {
  const db = database();
  t.after(() => db.close());
  db.exec(`INSERT INTO family_photos(id,album_id,uploaded_by,object_key,sha256,byte_length,width,height,thumb_key)
    VALUES('p','a','u','full','${"a".repeat(64)}',10,1,1,'small');
    INSERT INTO family_photo_uploads(user_id,request_id,photo_id,album_id,object_key,sha256,thumb_key)
    VALUES('u','r','p2','a','full2','sha','small2');
    UPDATE family_photo_uploads SET state='abandoned';
    DELETE FROM family_photos`);
  assert.deepEqual(
    db
      .prepare("SELECT object_key FROM family_photo_deletions ORDER BY object_key")
      .all()
      .map((r) => r.object_key),
    ["full", "small", "small2"],
  );
});

test("import and verify a pre-0003 snapshot twice without changing access", () => {
  execFileSync("python3", [fileURLToPath(new URL("./check-legacy-restore.py", import.meta.url))]);
});
