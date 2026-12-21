-- Old rows migrate on first authorized read. The previous unique name column
-- holds a family-scoped keyed index after migration.
ALTER TABLE family ADD COLUMN sealed TEXT;
ALTER TABLE person ADD COLUMN sealed TEXT;
