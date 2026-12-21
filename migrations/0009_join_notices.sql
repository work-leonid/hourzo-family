-- One unread notice per recipient and membership. Never store invite secrets.
CREATE TABLE join_notice (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  familyId TEXT NOT NULL,
  recipient TEXT NOT NULL,
  newcomer TEXT NOT NULL,
  joined INTEGER,
  UNIQUE(familyId,recipient,newcomer),
  FOREIGN KEY(familyId,recipient) REFERENCES membership(familyId,userId) ON DELETE CASCADE,
  FOREIGN KEY(familyId,newcomer) REFERENCES membership(familyId,userId) ON DELETE CASCADE
);
-- Existing memberships have no reliable join timestamp.
INSERT INTO join_notice(familyId,recipient,newcomer)
 SELECT m.familyId,o.userId,m.userId FROM membership m JOIN membership o USING(familyId)
 WHERE o.role='owner' AND m.role!='owner';
-- join_family inserts membership before deleting the consumed invite.
CREATE TRIGGER notify_join AFTER INSERT ON membership WHEN NEW.role!='owner' BEGIN
 INSERT INTO join_notice(familyId,recipient,newcomer,joined)
 SELECT NEW.familyId,userId,NEW.userId,unixepoch() FROM membership
 WHERE familyId=NEW.familyId AND userId!=NEW.userId AND
 (role='owner' OR (role='admin' AND userId IN
   (SELECT issuer FROM invite WHERE familyId=NEW.familyId AND accepted=NEW.userId)));
END;
CREATE TRIGGER clear_join_notices AFTER UPDATE OF role ON membership WHEN NEW.role NOT IN ('admin','owner') BEGIN
 DELETE FROM join_notice WHERE familyId=NEW.familyId AND recipient=NEW.userId;
END;
