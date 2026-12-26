-- Saving a task, a team event or a meeting now leaves an audit row, and the row keeps what changed.
-- Only settings such as state, people and times are kept before and after. Titles and other text are
-- named but never copied (docs/architecture/storage.md). Existing rows stay empty: what they changed
-- was never stored.
ALTER TABLE audit ADD COLUMN IF NOT EXISTS detail jsonb;
-- Every board reads the state of its projects from audit, which now also grows with each saved task.
CREATE INDEX IF NOT EXISTS audit_projects ON audit (tenant_id,target_id) WHERE target_type='project';
-- Safe to run again.

-- Rollback: keep the column and index. A server from 037 leaves detail empty and records no new saves.
