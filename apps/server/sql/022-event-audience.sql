-- Keep pre-022 rows author-only until their author explicitly selects organizations.
-- A root grants access to current members throughout its subtree. Never copy member IDs.
CREATE TABLE company_event_audiences (
  tenant_id text NOT NULL,
  event_id text NOT NULL,
  team_id text NOT NULL,
  PRIMARY KEY (tenant_id, event_id, team_id),
  FOREIGN KEY (tenant_id, event_id) REFERENCES company_events(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, team_id) REFERENCES teams(tenant_id, id) ON DELETE CASCADE
);
SELECT secure_table('company_event_audiences');
CREATE INDEX company_event_audiences_by_team ON company_event_audiences(tenant_id, team_id, event_id);
CREATE INDEX team_members_by_member ON team_members(tenant_id, member_id, team_id);
CREATE INDEX company_events_active_period ON company_events(tenant_id, ends_at, starts_at)
  WHERE cancelled_at IS NULL;
CREATE INDEX leave_active_period ON leave_requests(tenant_id, ends_at, starts_at)
  WHERE cancelled_at IS NULL;

-- Roll back only after disabling company calendar reads (the old API exposed all rows).
-- Preserve audience assignments for recovery. If discarding this migration on an empty DB:
-- DROP INDEX leave_active_period, company_events_active_period, team_members_by_member;
-- DROP TABLE company_event_audiences;
