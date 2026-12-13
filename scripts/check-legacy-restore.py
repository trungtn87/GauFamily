"""Restore a pre-audience snapshot through the importer, entirely offline."""

from contextlib import closing
import hashlib
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
from unittest.mock import patch

import cloudflare_data as data


def restore(directory):
    blob = b"local legacy photo"
    digest = hashlib.sha256(blob).hexdigest()
    key = "legacy.webp"
    item = {"key": key, "bytes": len(blob), "sha256": digest, "mime": "image/webp"}
    path = data.object_path(directory, key)
    path.parent.mkdir()
    path.write_bytes(blob)
    with closing(sqlite3.connect(directory / "family.sqlite")) as source:
        source.row_factory = sqlite3.Row
        for migration in sorted((data.ROOT / "d1/migrations").glob("*.sql"))[:2]:
            source.executescript(migration.read_text(encoding="utf-8"))
        source.executescript("""
            INSERT INTO users(id,google_sub) VALUES ('u','original');
            INSERT INTO family_albums(id,title,archived_at)
              VALUES ('a','Original',null),('b','Archive','2020-01-01');
        """)
        source.execute("""INSERT INTO family_photos(
            id,album_id,uploaded_by,object_key,sha256,byte_length,width,height)
            VALUES('p','a','u',?,?,?,1,1)""", [key, digest, len(blob)])
        source.commit()
        tables = {
            table: data.summarize(dict(row) for row in source.execute(
                f"SELECT * FROM {table} ORDER BY {','.join(keys)}"))
            for table, keys in data.TABLES.items()
        }

    with closing(data.create_db(":memory:")) as target:
        target.row_factory = sqlite3.Row

        def query(sql, params=()):
            return [dict(row) for row in target.execute(sql, params)]

        manifest = {"tables": tables, "objects": [item]}
        with patch.object(data, "context", return_value=(manifest, "local")), \
                patch.object(data, "cloud_query", query), \
                patch.object(data, "cloud_api", side_effect=AssertionError("Network disabled")), \
                patch.object(data, "object_download", return_value=True):
            data.transfer(directory, "local")
            data.transfer(directory, "local")
            assert query("SELECT audience,archived_at FROM family_albums ORDER BY id") == [
                {"audience": "public", "archived_at": None},
                {"audience": "public", "archived_at": "2020-01-01"},
            ]
            assert query("SELECT sha256,thumb_key FROM family_photos") == [
                {"sha256": digest, "thumb_key": None}
            ]
            query("UPDATE family_albums SET audience='family' WHERE id='a'")
            try:
                data.verify_rows(manifest)
            except ValueError as error:
                assert "family_albums.audience" in str(error)
            else:
                raise AssertionError("Changed audience passed legacy verification")


if __name__ == "__main__":
    with TemporaryDirectory() as folder:
        restore(Path(folder))
