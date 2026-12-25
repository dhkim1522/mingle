-- The operator's own history now also covers company access, edits, suspension and recovery, with the
-- reason given. A company's audit keeps the full record. global_activity has no row level security:
-- it belongs to the operator, not to one company, and holds no company data beyond the kind opened.
-- Existing rows stay as they are. Safe to run again.
ALTER TABLE global_activity ADD COLUMN IF NOT EXISTS reason text;
ALTER TABLE global_activity ADD COLUMN IF NOT EXISTS scope_id text;
ALTER TABLE global_activity ADD COLUMN IF NOT EXISTS collection text;
-- One row for each kind of data opened during an access, however often it is read.
CREATE UNIQUE INDEX IF NOT EXISTS global_activity_viewed
  ON global_activity(scope_id, collection) WHERE action = 'viewed';
CREATE INDEX IF NOT EXISTS global_activity_owner ON global_activity(owner_id, at DESC);

-- Rollback: keep the columns. A server from 035 ignores them, but it lists every row of
-- global_activity, so delete the actions it does not know first (infra/pilot.md).
