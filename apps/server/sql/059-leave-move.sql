-- A corrected hire date moves the leave of its periods. Entries stay as they were: each one is taken back by
-- another that points at it, and written again in the new period with moved_from pointing at it.
ALTER TABLE leave_entries ADD COLUMN IF NOT EXISTS moved_from text,
  DROP CONSTRAINT IF EXISTS leave_moved_source,
  ADD CONSTRAINT leave_moved_source FOREIGN KEY (tenant_id,moved_from) REFERENCES leave_entries(tenant_id,id),
  -- Taking back a grant has a minus.
  DROP CONSTRAINT IF EXISTS leave_reversal_credit,
  ADD CONSTRAINT leave_reversal_credit CHECK (reversal_of IS NULL OR
    (kind='adjustment' AND carry_spent<=abs(minutes) AND reversal_of<>id)),
  DROP CONSTRAINT IF EXISTS leave_entries_tenant_id_request_id_from_date_key;
-- A date corrected back to what it was returns to a period that had these before. Without moved_from the rules
-- are the old ones, so a server before this file cannot post anything twice either.
DROP INDEX IF EXISTS leave_period_grant, leave_single_carry, leave_request_debit;
CREATE UNIQUE INDEX leave_request_debit ON leave_entries
  (tenant_id,request_id,from_date,(coalesce(moved_from,''))) WHERE request_id IS NOT NULL;
CREATE UNIQUE INDEX leave_period_grant ON leave_entries
  (tenant_id,member_id,leave_type,from_date,(coalesce(moved_from,''))) WHERE periodic;
CREATE UNIQUE INDEX leave_single_carry ON leave_entries
  (tenant_id,member_id,leave_type,source_from,from_date,(coalesce(moved_from,''))) WHERE kind='carry' AND minutes>0;
-- Rollback: keep it. The server before this file works with it, but shows a moved grant as a cancelled one and
-- cannot cancel a leave that was moved.
