-- Tasks, team events and company events also remember when their recorded editor saved them.
-- updated_at belongs to updated_by and updated_version (034) and is read only together with them.
-- Existing rows stay empty: when they were saved was never stored. Safe to run again.
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS updated_at timestamptz;
ALTER TABLE events ADD COLUMN IF NOT EXISTS updated_at timestamptz;
ALTER TABLE company_events ADD COLUMN IF NOT EXISTS updated_at timestamptz;

ALTER TABLE tasks DROP CONSTRAINT IF EXISTS tasks_updated_at_check;
ALTER TABLE tasks ADD CONSTRAINT tasks_updated_at_check CHECK (updated_at IS NULL OR updated_version IS NOT NULL);
ALTER TABLE events DROP CONSTRAINT IF EXISTS events_updated_at_check;
ALTER TABLE events ADD CONSTRAINT events_updated_at_check CHECK (updated_at IS NULL OR updated_version IS NOT NULL);
ALTER TABLE company_events DROP CONSTRAINT IF EXISTS company_events_updated_at_check;
ALTER TABLE company_events
  ADD CONSTRAINT company_events_updated_at_check CHECK (updated_at IS NULL OR updated_version IS NOT NULL);

-- Rollback: keep the columns. A server from 034 records the editor without the time, so clear
-- updated_at before moving forward again (infra/pilot.md).
