-- Do not revive old invitations or API keys when a member's role changes.
CREATE TRIGGER revoke_after_remove AFTER DELETE ON membership BEGIN
 DELETE FROM invite WHERE familyId=OLD.familyId AND issuer=OLD.userId;
END;
CREATE TRIGGER revoke_after_role AFTER UPDATE OF role ON membership WHEN OLD.role<>NEW.role BEGIN
 DELETE FROM invite WHERE familyId=OLD.familyId AND issuer=OLD.userId;
 DELETE FROM api_key WHERE familyId=OLD.familyId AND userId=OLD.userId;
END;
CREATE INDEX IF NOT EXISTS person_family ON person(familyId);
CREATE INDEX IF NOT EXISTS invite_family ON invite(familyId,issuer);
CREATE INDEX IF NOT EXISTS key_family ON api_key(familyId,userId);
