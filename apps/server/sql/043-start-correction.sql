-- A shift in progress has no clock-out yet, so its correction may ask for the start alone.
-- A recorded clock-out can still not be dropped by a request.
ALTER TABLE staff_requests
  DROP CONSTRAINT staff_requests_check8,
  ADD CONSTRAINT staff_request_target CHECK (blocked_at IS NOT NULL OR
    (shift_id IS NOT NULL AND (requested_end IS NOT NULL OR original_end IS NULL)));
-- The correction keeps the clock-out known when HR approved it, and none while work continued.
ALTER TABLE staff_corrections ALTER COLUMN ended_at DROP NOT NULL;
