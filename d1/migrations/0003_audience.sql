ALTER TABLE family_albums ADD COLUMN audience TEXT NOT NULL DEFAULT 'family' CHECK(audience IN ('public','family'));
-- Only records present at the upgrade had public access by default.
UPDATE family_albums SET audience='public';

-- The visibility of a memory is independent of the albums attached later.
ALTER TABLE family_places ADD COLUMN audience TEXT NOT NULL DEFAULT 'public' CHECK(audience IN ('public','family'));
ALTER TABLE family_milestones ADD COLUMN audience TEXT NOT NULL DEFAULT 'public' CHECK(audience IN ('public','family'));
CREATE TRIGGER place_initial_access AFTER INSERT ON family_places
WHEN (SELECT audience FROM family_albums WHERE id=NEW.album_id)='family'
BEGIN
  UPDATE family_places SET audience='family' WHERE id=NEW.id;
END;
CREATE TRIGGER milestone_initial_access AFTER INSERT ON family_milestones
WHEN (SELECT audience FROM family_albums WHERE id=NEW.album_id)='family'
BEGIN
  UPDATE family_milestones SET audience='family' WHERE id=NEW.id;
END;

ALTER TABLE family_contribution_batches ADD COLUMN expected_audience TEXT CHECK(expected_audience IN ('public','family'));
