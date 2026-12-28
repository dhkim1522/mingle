-- Overtime is asked for on a finished shift and decided like a correction, so it is a request of the same table.
-- requested_start and requested_end are the overtime, original_start and original_end the record it was judged on.
ALTER TABLE staff_requests
  ADD COLUMN kind text NOT NULL DEFAULT 'correction' CHECK (kind IN ('correction','overtime')),
  -- Never more than the record. The screen asks in whole minutes, so the first one may have begun already.
  ADD CONSTRAINT staff_request_overtime CHECK (kind<>'overtime' OR (blocked_at IS NULL AND shift_id IS NOT NULL
    AND original_end IS NOT NULL AND requested_end IS NOT NULL
    AND requested_start>original_start-interval '1 minute' AND requested_end<=original_end)),
  ADD CONSTRAINT staff_request_kind UNIQUE (tenant_id,id,shift_id,kind);
-- One waiting request per shift, whichever kind: staff_one_pending already covers both.
CREATE INDEX staff_overtime ON staff_requests(tenant_id,shift_id) WHERE kind='overtime';
-- Approved overtime never moves the recorded times. Only a correction may be written as one.
ALTER TABLE staff_corrections
  ADD COLUMN request_kind text NOT NULL GENERATED ALWAYS AS ('correction') STORED,
  ADD CONSTRAINT staff_correction_kind FOREIGN KEY (tenant_id,request_ref,shift_id,request_kind)
    REFERENCES staff_requests(tenant_id,id,shift_id,kind);
-- Rollback: keep the columns. A server from 052 lists an overtime request as a correction and can reject it.
-- Its approval would overwrite the shift with the overtime, so staff_correction_kind refuses it.
