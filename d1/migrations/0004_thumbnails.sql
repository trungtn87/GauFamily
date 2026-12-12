ALTER TABLE family_photo_uploads ADD COLUMN thumb_key TEXT;
ALTER TABLE family_photo_uploads ADD COLUMN thumb_sha256 TEXT;
ALTER TABLE family_photos ADD COLUMN thumb_key TEXT;
ALTER TABLE family_photos ADD COLUMN thumb_sha256 TEXT;
ALTER TABLE family_photos ADD COLUMN thumb_bytes INTEGER;
ALTER TABLE family_photos ADD COLUMN thumb_width INTEGER;
ALTER TABLE family_photos ADD COLUMN thumb_height INTEGER;
CREATE UNIQUE INDEX family_photo_thumb_idx ON family_photos(thumb_key) WHERE thumb_key IS NOT NULL;

-- Use the same durable queue as the full object. Either delete can be retried.
CREATE TRIGGER queue_deleted_thumbnail AFTER DELETE ON family_photos
WHEN OLD.thumb_key IS NOT NULL
BEGIN
  INSERT INTO family_photo_deletions(object_key) VALUES(OLD.thumb_key) ON CONFLICT DO NOTHING;
END;
CREATE TRIGGER queue_abandoned_thumbnail AFTER UPDATE OF state ON family_photo_uploads
WHEN NEW.state='abandoned' AND NEW.thumb_key IS NOT NULL
BEGIN
  INSERT INTO family_photo_deletions(object_key) VALUES(NEW.thumb_key) ON CONFLICT DO NOTHING;
END;
