CREATE TABLE family (id TEXT PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE membership (
  familyId TEXT REFERENCES family ON DELETE CASCADE,
  userId TEXT REFERENCES user ON DELETE CASCADE,
  role TEXT NOT NULL CHECK(role IN ('owner','admin','member','viewer')),
  PRIMARY KEY(familyId,userId)
);
CREATE INDEX families_for_user ON membership(userId);
CREATE TABLE person (id TEXT PRIMARY KEY, familyId TEXT REFERENCES family ON DELETE CASCADE,
  name TEXT NOT NULL, UNIQUE(familyId,name));
CREATE TABLE invite (digest TEXT PRIMARY KEY, familyId TEXT REFERENCES family ON DELETE CASCADE,
  role TEXT NOT NULL CHECK(role IN ('admin','member','viewer')), expires INTEGER NOT NULL,
  issuer TEXT NOT NULL REFERENCES user ON DELETE CASCADE, accepted TEXT);
CREATE TRIGGER join_family AFTER UPDATE OF accepted ON invite
WHEN OLD.accepted IS NULL AND NEW.accepted IS NOT NULL BEGIN
  INSERT INTO membership VALUES(NEW.familyId,NEW.accepted,NEW.role);
  DELETE FROM invite WHERE digest=NEW.digest;
END;
CREATE TABLE api_key (digest TEXT PRIMARY KEY, familyId TEXT NOT NULL,userId TEXT NOT NULL,
 scope TEXT NOT NULL CHECK(scope IN ('read','write')), expires INTEGER NOT NULL,
 FOREIGN KEY(familyId,userId) REFERENCES membership(familyId,userId) ON DELETE CASCADE);
CREATE TABLE preference (userId TEXT PRIMARY KEY REFERENCES user ON DELETE CASCADE, value TEXT NOT NULL);
