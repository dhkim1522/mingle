-- Shared folders. Each one is a space of its own, 'share:<folder>', so everything inside follows the people
-- of that folder and nothing else. No member owns it: it stays when the one who made it leaves.
ALTER TABLE drive_items ALTER COLUMN owner_id DROP NOT NULL;
ALTER TABLE drive_items DROP CONSTRAINT drive_space;
ALTER TABLE drive_items ADD CONSTRAINT drive_space CHECK (CASE
  WHEN owner_id IS NOT NULL THEN space='my:'||owner_id
  WHEN parent_id IS NULL THEN space='share:'||id AND kind='folder'
  ELSE space LIKE 'share:%' AND space<>'share:'||id END);
-- Who else uses a shared folder: one member, one team with the teams below it, or everyone when both are empty.
CREATE TABLE drive_shares (
  tenant_id text NOT NULL, folder_id text NOT NULL,
  space text NOT NULL CHECK (space='share:'||folder_id),
  member_id text, team_id text, role text NOT NULL CHECK (role IN ('edit','view')),
  CHECK (num_nonnulls(member_id,team_id)<2),
  UNIQUE NULLS NOT DISTINCT (tenant_id,folder_id,member_id,team_id),
  -- Only the top of a shared folder can be shared, never something inside it.
  FOREIGN KEY (tenant_id,folder_id,space) REFERENCES drive_items(tenant_id,id,space) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id,member_id) REFERENCES members(tenant_id,id),
  FOREIGN KEY (tenant_id,team_id) REFERENCES teams(tenant_id,id)
);
SELECT secure_table('drive_shares');
REVOKE ALL ON drive_shares FROM PUBLIC;
-- Rollback: keep the table and the rows. A server from 047 shows only each member's own drive.
