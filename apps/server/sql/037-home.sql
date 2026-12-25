-- A shift nobody clocked out of no longer blocks the next work day, so a member may keep one
-- unended shift, and one unfinished blocked clock-in, for each work day instead of one in total.
CREATE UNIQUE INDEX IF NOT EXISTS staff_open_shift_day
  ON staff_shifts (tenant_id,member_id,work_date) WHERE effective_end IS NULL;
DROP INDEX IF EXISTS staff_open_shift;
CREATE UNIQUE INDEX IF NOT EXISTS staff_one_unfinished_day
  ON staff_requests (tenant_id,member_id,(blocked_shift->>'workDate')) WHERE status='pending' AND requested_end IS NULL;
DROP INDEX IF EXISTS staff_one_unfinished;

-- The home screen lists the longest-waiting approvals first. updated_at moves with every decision,
-- so the time of submission gets its own column. Pending documents take it from the audit log.
ALTER TABLE approvals ADD COLUMN IF NOT EXISTS submitted_at timestamptz;
UPDATE approvals a SET submitted_at=log.at
  FROM (SELECT tenant_id,target_id,max(at) AS at FROM audit
         WHERE target_type='approvals' AND action='submitted' AND result='allowed' GROUP BY 1,2) log
 WHERE log.tenant_id=a.tenant_id AND log.target_id=a.id AND a.state='pending' AND a.submitted_at IS NULL;
-- Everyone opens the home screen first, and it checks today's team events for cancellation.
CREATE INDEX IF NOT EXISTS audit_cancelled_events
  ON audit (tenant_id,target_id) WHERE target_type='event' AND action='cancelEvent';
-- Safe to run again.

-- Rollback: keep the column and indexes. A server from 036 leaves submitted_at empty, shows only the
-- latest unended shift and blocks clock-in until HR corrects the earlier ones (infra/pilot.md).
