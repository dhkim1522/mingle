-- 주 소속 팀: one membership row per member may be marked as the main team.
-- Removing that membership removes the mark with it; lists then fall back to team order.
ALTER TABLE team_members ADD COLUMN is_primary boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX team_members_one_primary ON team_members(tenant_id,member_id) WHERE is_primary;
-- Existing members keep their first team (by id) as the main team.
UPDATE team_members tm SET is_primary=true
 WHERE team_id=(SELECT min(team_id) FROM team_members x WHERE x.tenant_id=tm.tenant_id AND x.member_id=tm.member_id);
-- Rollback: DROP INDEX team_members_one_primary; ALTER TABLE team_members DROP COLUMN is_primary;
