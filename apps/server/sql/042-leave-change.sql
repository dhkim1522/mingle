-- A request that moves an approved leave points at it. The approved leave stays until the new dates are approved.
ALTER TABLE leave_requests
  ADD COLUMN IF NOT EXISTS replaces_id text,
  ADD CONSTRAINT leave_replaced FOREIGN KEY (tenant_id,replaces_id) REFERENCES leave_requests(tenant_id,id),
  ADD CONSTRAINT leave_replaces_other CHECK (replaces_id<>id);
CREATE INDEX leave_changes ON leave_requests(tenant_id,replaces_id) WHERE replaces_id IS NOT NULL;
-- Documents closed before this column existed were all closed because an approver was suspended.
ALTER TABLE approvals ADD COLUMN IF NOT EXISTS closed_reason text
  CHECK (closed_reason IN ('approverSuspended','leaveCancelled'));
