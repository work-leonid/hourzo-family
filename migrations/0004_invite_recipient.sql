-- Invites from before this migration have no recipient and cannot be accepted.
ALTER TABLE invite ADD COLUMN recipient TEXT;
CREATE UNIQUE INDEX invite_per_recipient ON invite(familyId,recipient);
