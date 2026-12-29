-- When a company records the clock-out by itself, the shift is told at its clock-in when it will end.
-- ended_at stays empty: nobody pressed it. effective_end becomes auto_end once that time has come.
ALTER TABLE staff_shifts
  ADD COLUMN auto_end timestamptz(3),
  ADD CONSTRAINT staff_shift_auto_end CHECK (auto_end IS NULL OR ended_at IS NULL);
GRANT UPDATE(auto_end) ON staff_shifts TO mingle_runtime;
CREATE INDEX staff_auto_end ON staff_shifts(tenant_id,auto_end) WHERE effective_end IS NULL AND auto_end IS NOT NULL;
-- Overtime is now either part of the record, or beside it when the record ends by itself. On a day without a
-- record there is nothing to compare it with, and approval creates the shift as it does for a missing day.
ALTER TABLE staff_requests
  DROP CONSTRAINT staff_request_overtime,
  ADD CONSTRAINT staff_request_overtime CHECK (kind<>'overtime' OR (requested_end IS NOT NULL AND (
    blocked_at IS NOT NULL OR (shift_id IS NOT NULL AND original_end IS NOT NULL AND (
      (requested_start>original_start-interval '1 minute' AND requested_end<=original_end)
      OR requested_start>=original_end OR requested_end<=original_start)))));
-- Rollback: keep the column. A server from 053 shows an open shift until someone clocks out, and the days it
-- missed are corrected. Its clock-out sets ended_at, which the check above refuses beside auto_end. So first run
-- UPDATE staff_shifts SET effective_end=auto_end WHERE effective_end IS NULL AND auto_end<=now(); and then
-- UPDATE staff_shifts SET auto_end=NULL WHERE effective_end IS NULL;
