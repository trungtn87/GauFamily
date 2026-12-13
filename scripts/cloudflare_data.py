"""Convert a restored PostgreSQL backup, then transfer and verify D1/R2."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import sqlite3
import subprocess
import sys
import time
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen
import uuid


TABLES = {
    "users": ("id",),
    "family_albums": ("id",),
    "family_places": ("id",),
    "family_milestones": ("id",),
    "family_photos": ("id",),
    "family_place_albums": ("place_id", "album_id"),
    "family_contribution_batches": ("user_id", "request_id"),
    "family_photo_comments": ("id",),
}
PHOTO_FIELDS = {"content"}
D1_PHOTO_FIELDS = {"object_key", "byte_length", "sha256", "upload_request_id"}
ADDITIONS = {
    "family_albums": {"audience": "public"},
    "family_places": {"audience": "public"},
    "family_milestones": {"audience": "public"},
    "family_photos": dict.fromkeys(("thumb_key", "thumb_sha256", "thumb_width", "thumb_height", "thumb_bytes")),
    "family_contribution_batches": {"expected_audience": None},
}
ROOT = Path(__file__).resolve().parents[1]


def canonical(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), sort_keys=True).encode("utf-8")


def export_rows(psql, sql):
    with subprocess.Popen(
        [*psql, "-X", "-w", "-qAt", "--set=ON_ERROR_STOP=1", "--command", sql],
        stdout=subprocess.PIPE, encoding="utf-8", env={**os.environ, "PGCLIENTENCODING": "UTF8"},
    ) as process:
        try:
            for line in process.stdout:
                yield json.loads(line)
        finally:
            if process.poll() is None and sys.exc_info()[0]:
                process.terminate()
        if process.wait():
            raise RuntimeError("Could not read restored PostgreSQL database")


def source_tables(psql):
    sql = """SELECT to_json(array_agg(table_name ORDER BY table_name))
             FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE'"""
    source = set(list(export_rows(psql, sql))[0] or [])
    if source != set(TABLES):
        raise ValueError(f"Source table inventory differs: missing {sorted(set(TABLES)-source)}, extra {sorted(source-set(TABLES))}")


def create_db(path):
    db = sqlite3.connect(path)
    db.execute("PRAGMA foreign_keys=ON")
    for migration in sorted((ROOT / "d1/migrations").glob("*.sql")):
        db.executescript(migration.read_text(encoding="utf-8"))
    return db


def format_photo(data):
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP" and int.from_bytes(data[4:8], "little") == len(data) - 8:
        return "image/webp"
    if data.startswith(b"\xff\xd8\xff") and data.endswith(b"\xff\xd9"):
        return "image/jpeg"
    if data.startswith(b"\x89PNG\r\n\x1a\n") and data.endswith(b"IEND\xaeB\x60\x82"):
        return "image/png"
    if len(data) >= 16 and data[4:12] in (b"ftypavif", b"ftypavis"):
        return "image/avif"
    raise ValueError("Photo unrecognized or truncated")


def object_path(directory, key):
    relative = PurePosixPath(key)
    if relative.is_absolute() or any(part in (".", "..") or not re.fullmatch(r"[a-zA-Z0-9_.-]+", part) for part in relative.parts):
        raise ValueError("Invalid object key")
    return directory / "objects" / Path(*relative.parts)


def save_photo(directory, row):
    photo_id = str(uuid.UUID(row["id"]))
    content = row.pop("content", None)
    if not isinstance(content, str) or not content.startswith("\\x"):
        raise ValueError("Photo bytes are missing or use an unknown PostgreSQL representation")
    data = bytes.fromhex(content[2:])
    if format_photo(data) != row["mime"]:
        raise ValueError("Photo MIME does not match its bytes")
    sha = hashlib.sha256(data).hexdigest()
    key = f"neon/{photo_id}/{sha}"
    file = object_path(directory, key)
    file.parent.mkdir(parents=True, exist_ok=True)
    stored_sha = None
    if file.exists():
        with file.open("rb") as saved:
            stored_sha = hashlib.file_digest(saved, "sha256").hexdigest()
    if stored_sha != sha:
        temporary = file.with_suffix(".partial")
        temporary.write_bytes(data)
        temporary.replace(file)
    row.update(object_key=key, byte_length=len(data), sha256=sha, upload_request_id=None)
    return {"key": key, "bytes": len(data), "sha256": sha, "mime": row["mime"]}


def normalize(row):
    for key, value in row.items():
        if isinstance(value, bool):
            row[key] = int(value)
        elif value is not None and key.endswith("_at"):
            row[key] = datetime.fromisoformat(value).astimezone(timezone.utc).isoformat(timespec="microseconds").replace("+00:00", "Z")
    return row


def snapshot(directory, psql):
    source_tables(psql)
    directory.mkdir(parents=True, exist_ok=True)
    database = directory / "family.sqlite"
    if database.exists():
        raise ValueError("Snapshot is already complete; use a new directory for a new source version")
    temporary = directory / "family.partial.sqlite"
    temporary.unlink(missing_ok=True)
    manifest = {"tables": {}, "objects": [], "photo_failures": []}
    with closing(create_db(temporary)) as db, db:
        for table, keys in TABLES.items():
            columns = [column[1] for column in db.execute(f"PRAGMA table_info({table})")]
            source_columns = set(columns) - ADDITIONS.get(table, {}).keys()
            if table == "family_photos":
                source_columns = source_columns - D1_PHOTO_FIELDS | PHOTO_FIELDS
            found = set(list(export_rows(psql, f"""SELECT to_json(array_agg(column_name))
                FROM information_schema.columns WHERE table_schema='public' AND table_name='{table}'"""))[0] or [])
            if found != source_columns:
                raise ValueError(f"Column mismatch for {table}: missing {sorted(source_columns-found)}, extra {sorted(found-source_columns)}")
            insert = f"INSERT INTO {table} ({','.join(columns)}) VALUES ({','.join('?' for _ in columns)})"
            order = ",".join(keys)
            source_sql = f"SELECT row_to_json(r) FROM (SELECT * FROM public.{table} ORDER BY {order}) r"
            for row in export_rows(psql, source_sql):
                if table == "family_photos":
                    try:
                        manifest["objects"].append(save_photo(directory, row))
                    except ValueError as error:
                        manifest["photo_failures"].append({"id": row.get("id"), "error": str(error)})
                        continue
                normalized = {**ADDITIONS.get(table, {}), **normalize(row)}
                db.execute(insert, [normalized[column] for column in columns])
            db.row_factory = sqlite3.Row
            rows = (dict(row) for row in db.execute(f"SELECT * FROM {table} ORDER BY {order}"))
            manifest["tables"][table] = summarize(rows)
            db.row_factory = None
        if manifest["photo_failures"]:
            write_manifest(directory / "failed.json", manifest)
            raise ValueError("Some source photos failed conversion; see the private failure report")
        if db.execute("PRAGMA foreign_key_check").fetchone():
            raise ValueError("Snapshot contains broken relationships")
    write_manifest(directory / "manifest.json", manifest)
    temporary.rename(database)
    report(manifest)


def write_manifest(path, value):
    temporary = path.with_suffix(".partial")
    temporary.write_bytes(canonical(value) + b"\n")
    temporary.replace(path)


def summarize(rows):
    digest = hashlib.sha256()
    count = 0
    metadata_bytes = 0
    for row in rows:
        for coordinate in ("latitude", "longitude"):
            if coordinate in row:
                row[coordinate] = float(row[coordinate])
        data = canonical(row) + b"\n"
        digest.update(data)
        metadata_bytes += len(data)
        count += 1
    return {"count": count, "sha256": digest.hexdigest(), "metadata_bytes": metadata_bytes}


def report(manifest):
    print(json.dumps({
        "tables": {name: item["count"] for name, item in manifest["tables"].items()},
        "metadata_bytes": sum(item["metadata_bytes"] for item in manifest["tables"].values()),
        "photos": len(manifest["objects"]),
        "photo_bytes": sum(item["bytes"] for item in manifest["objects"]),
        "photo_failures": len(manifest.get("photo_failures", [])),
    }))


def cloud_api(path, *, method="GET", body=None, content_type=None, allow_missing=False):
    account = os.environ["CLOUDFLARE_ACCOUNT_ID"]
    if not re.fullmatch(r"[a-f0-9]{32}", account):
        raise ValueError("Invalid Cloudflare account")
    headers = {"Authorization": f"Bearer {os.environ['CLOUDFLARE_API_TOKEN']}"}
    if content_type:
        headers["Content-Type"] = content_type
    request = Request(f"https://api.cloudflare.com/client/v4/accounts/{account}{path}",
                      data=body, headers=headers, method=method)
    for attempt in range(4):
        try:
            return urlopen(request, timeout=60)
        except HTTPError as error:
            error.close()
            if error.code == 404 and allow_missing:
                return None
            if error.code not in (429, 500, 502, 503, 504) or attempt == 3:
                raise RuntimeError(f"Cloudflare {method} request failed with HTTP {error.code}") from None
        except (URLError, TimeoutError):
            if attempt == 3:
                raise RuntimeError(f"Cloudflare {method} request could not be completed") from None
        time.sleep(2 ** attempt)


def database_path():
    database = os.environ["GAUFAMILY_D1_ID"]
    if str(uuid.UUID(database)) != database:
        raise ValueError("Invalid Cloudflare database identifier")
    return f"/d1/database/{database}"


def cloud_query(sql, params=()):
    with cloud_api(database_path() + "/query", method="POST", content_type="application/json",
                   body=canonical({"sql": sql, "params": list(params)})) as response:
        payload = json.load(response)
    if not payload["success"] or any(not item["success"] for item in payload["result"]):
        raise RuntimeError("D1 reported an unsuccessful statement")
    return payload["result"][0].get("results", [])


def r2_path(bucket, key=""):
    return f"/r2/buckets/{bucket}/objects" + ("/" + quote(key, safe="/") if key else "")


def object_download(bucket, item, path=None, allow_missing=False):
    body = cloud_api(r2_path(bucket, item["key"]), allow_missing=allow_missing)
    if body is None:
        return False
    with body:
        if body.headers.get_content_type() != item["mime"]:
            raise ValueError("Remote object media type differs")
        if path:
            path.parent.mkdir(parents=True, exist_ok=True)
            temporary = path.with_suffix(".partial")
        digest = hashlib.sha256()
        size = 0
        if path:
            output = temporary.open("wb")
        else:
            output = None
        try:
            for chunk in iter(lambda: body.read(1024 * 1024), b""):
                size += len(chunk)
                digest.update(chunk)
                if output:
                    output.write(chunk)
        finally:
            if output:
                output.close()
    if size != item["bytes"] or digest.hexdigest() != item["sha256"]:
        raise ValueError("Remote object size or SHA-256 differs")
    if path:
        temporary.replace(path)
    return True


def context(directory, target):
    manifest = json.loads((directory / "manifest.json").read_bytes())
    bucket = target_bucket(target)
    require_database_name(bucket)
    return manifest, bucket


def require_database_name(expected):
    with cloud_api(database_path()) as response:
        payload = json.load(response)
    if not payload["success"] or payload["result"]["name"] != expected:
        raise ValueError("D1 and R2 target names must match the requested environment")


def target_bucket(target):
    base = f"gaufamily-{target}"
    bucket = os.environ.get("GAUFAMILY_R2_BUCKET", base)
    if not re.fullmatch(base + r"(?:-[a-z0-9-]+)?", bucket):
        raise ValueError("Bucket name does not match the requested environment")
    return bucket


def transfer_object(directory, bucket, item):
    path = object_path(directory, item["key"])
    data = path.read_bytes()
    if len(data) != item["bytes"] or hashlib.sha256(data).hexdigest() != item["sha256"]:
        raise ValueError("Local snapshot photo checksum differs")
    if not object_download(bucket, item, allow_missing=True):
        with cloud_api(r2_path(bucket, item["key"]), method="PUT", body=data, content_type=item["mime"]) as response:
            if not json.load(response)["success"]:
                raise RuntimeError("R2 reported an unsuccessful upload")
        object_download(bucket, item)


def transfer(directory, target):
    manifest, bucket = context(directory, target)
    with ThreadPoolExecutor(max_workers=6) as executor:
        result = executor.map(lambda item: transfer_object(directory, bucket, item), manifest["objects"])
        for count, _ in enumerate(result, start=1):
            if count % 50 == 0 or count == len(manifest["objects"]):
                print(f"Verified {count}/{len(manifest['objects'])} photos", flush=True)
    with closing(sqlite3.connect(f"{(directory / 'family.sqlite').resolve().as_uri()}?mode=ro", uri=True)) as db:
        for table, keys in TABLES.items():
            cursor = db.execute(f"SELECT * FROM {table} ORDER BY {','.join(keys)}")
            columns = [field[0] for field in cursor.description]
            # Pre-0003 snapshots must explicitly import legacy albums as public.
            legacy_album = table == "family_albums" and "audience" not in columns
            if legacy_album:
                columns.append("audience")
            placeholders = "(" + ",".join("?" for _ in columns) + ")"
            for rows in iter(lambda: cursor.fetchmany(90 // len(columns)), []):
                if legacy_album:
                    rows = [(*row, "public") for row in rows]
                cloud_query(f"INSERT INTO {table} ({','.join(columns)}) VALUES {','.join([placeholders] * len(rows))}"
                            f" ON CONFLICT ({','.join(keys)}) DO NOTHING", [value for row in rows for value in row])
    verify_rows(manifest)
    print("All source rows and photo SHA-256 digests match the target.")


def remote_rows(table, keys):
    order = ",".join(keys)
    offset = 0
    while True:
        rows = cloud_query(f"SELECT * FROM {table} ORDER BY {order} LIMIT 100 OFFSET ?1", [offset])
        yield from rows
        if len(rows) < 100:
            return
        offset += len(rows)


def verify_rows(manifest):
    for table, keys in TABLES.items():
        expected = manifest["tables"][table]
        if summarize(remote_rows(table, keys)) == expected:
            continue
        # Old manifests omit new columns. Accept only their exact legacy defaults.
        def legacy_rows():
            for row in remote_rows(table, keys):
                for field, default in ADDITIONS.get(table, {}).items():
                    if row.pop(field, default) != default:
                        raise ValueError(f"Unexpected value for {table}.{field}")
                yield row
        if summarize(legacy_rows()) != expected:
            raise ValueError(f"Destination row digest or count differs for {table}")
    if cloud_query("PRAGMA foreign_key_check"):
        raise ValueError("Destination has broken foreign keys")


def verify(directory, target):
    manifest, bucket = context(directory, target)
    verify_rows(manifest)
    with ThreadPoolExecutor(max_workers=6) as executor:
        list(executor.map(lambda item: object_download(bucket, item), manifest["objects"]))
    report(manifest)


def backup_objects(directory, target):
    bucket = target_bucket(target)
    require_database_name(bucket)
    inventory = set()
    cursor = None
    while True:
        params = {"per_page": "1000"}
        if cursor:
            params["cursor"] = cursor
        with cloud_api(f"{r2_path(bucket)}?{urlencode(params)}") as response:
            payload = json.load(response)
        if not payload["success"]:
            raise RuntimeError("Could not read the R2 inventory")
        inventory.update(item["key"] for item in payload["result"])
        cursor = payload.get("result_info", {}).get("cursor")
        if not cursor:
            break
    objects = []
    for row in remote_rows("family_photos", TABLES["family_photos"]):
        item = {"key": row["object_key"], "bytes": row["byte_length"], "sha256": row["sha256"], "mime": row["mime"]}
        object_download(bucket, item, object_path(directory, item["key"]))
        objects.append(item)
        inventory.remove(item["key"])
        if row.get("thumb_key") and row["thumb_key"] in inventory:
            thumb = {"key": row["thumb_key"], "bytes": row["thumb_bytes"],
                     "sha256": row["thumb_sha256"], "mime": "image/webp"}
            object_download(bucket, thumb, object_path(directory, thumb["key"]))
            objects.append(thumb)
            inventory.remove(thumb["key"])
    manifest = {"photos": objects, "other_keys": sorted(inventory)}
    database_dump = directory / "d1.sql"
    if database_dump.is_file():
        with database_dump.open("rb") as dump:
            manifest["d1_dump_sha256"] = hashlib.file_digest(dump, "sha256").hexdigest()
    write_manifest(directory / "r2-inventory.json", manifest)
    print(json.dumps({"photos": len(objects), "other_keys": len(inventory)}))


def restore_objects(directory, target):
    manifest = json.loads((directory / "r2-inventory.json").read_bytes())
    photos = manifest["photos"]
    bucket = target_bucket(target)
    with ThreadPoolExecutor(max_workers=6) as executor:
        list(executor.map(lambda item: transfer_object(directory, bucket, item), photos))
    print(json.dumps({"restored_photos": len(photos)}))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["snapshot", "transfer", "verify", "backup-objects", "restore-objects"])
    parser.add_argument("directory", type=Path)
    parser.add_argument("--psql", default="psql")
    parser.add_argument("--postgres-container")
    parser.add_argument("--target", choices=["staging", "production"])
    args = parser.parse_args()
    if args.directory.resolve().is_relative_to(ROOT):
        parser.error("Use a private data directory outside the repository")
    if args.action == "snapshot":
        command = [args.psql]
        if args.postgres_container:
            command = ["docker", "exec", "-i", "-e", "PGCLIENTENCODING=UTF8",
                       args.postgres_container, "psql", "-U", "postgres", "-d", "postgres"]
        snapshot(args.directory, command)
    elif not args.target:
        parser.error("This operation requires an explicit --target")
    elif args.action == "transfer":
        transfer(args.directory, args.target)
    elif args.action == "verify":
        verify(args.directory, args.target)
    elif args.action == "backup-objects":
        args.directory.mkdir(parents=True, exist_ok=True)
        backup_objects(args.directory, args.target)
    else:
        restore_objects(args.directory, args.target)


if __name__ == "__main__":
    try:
        main()
    except (RuntimeError, ValueError, KeyError, sqlite3.Error) as error:
        print(f"Migration stopped: {error}", file=sys.stderr)
        sys.exit(1)
