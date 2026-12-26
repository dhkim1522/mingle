-- Tasks, team events and company events remember who saved the current version.
-- updated_version is the version that save produced. The editor counts only while it equals
-- version, so a server that raises version alone never leaves someone else's name on the row.
--   updated_version IS NULL or <> version : not edited yet, or not recorded
--   updated_by IS NULL                    : the platform operator
-- Existing rows stay empty: who saved them last was never stored. Safe to run again.
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS updated_by text, ADD COLUMN IF NOT EXISTS updated_version integer;
ALTER TABLE events ADD COLUMN IF NOT EXISTS updated_by text, ADD COLUMN IF NOT EXISTS updated_version integer;
ALTER TABLE company_events ADD COLUMN IF NOT EXISTS updated_by text, ADD COLUMN IF NOT EXISTS updated_version integer;

ALTER TABLE tasks DROP CONSTRAINT IF EXISTS tasks_updated_by_fkey, DROP CONSTRAINT IF EXISTS tasks_updated_check;
ALTER TABLE tasks
  ADD CONSTRAINT tasks_updated_by_fkey FOREIGN KEY (tenant_id, updated_by) REFERENCES members(tenant_id, id),
  ADD CONSTRAINT tasks_updated_check CHECK (updated_by IS NULL OR updated_version IS NOT NULL);
ALTER TABLE events DROP CONSTRAINT IF EXISTS events_updated_by_fkey, DROP CONSTRAINT IF EXISTS events_updated_check;
ALTER TABLE events
  ADD CONSTRAINT events_updated_by_fkey FOREIGN KEY (tenant_id, updated_by) REFERENCES members(tenant_id, id),
  ADD CONSTRAINT events_updated_check CHECK (updated_by IS NULL OR updated_version IS NOT NULL);
ALTER TABLE company_events DROP CONSTRAINT IF EXISTS company_events_updated_by_fkey,
  DROP CONSTRAINT IF EXISTS company_events_updated_check;
ALTER TABLE company_events
  ADD CONSTRAINT company_events_updated_by_fkey FOREIGN KEY (tenant_id, updated_by) REFERENCES members(tenant_id, id),
  ADD CONSTRAINT company_events_updated_check CHECK (updated_by IS NULL OR updated_version IS NOT NULL);

-- Rollback: older servers ignore these columns, so keep them.
