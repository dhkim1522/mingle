-- The original approval, its steps and the debits remain a record of the decision.
ALTER TABLE leave_requests
  ADD COLUMN cancelled_at timestamptz,
  ADD COLUMN cancelled_by text,
  ADD CONSTRAINT leave_cancel_actor FOREIGN KEY (tenant_id,cancelled_by) REFERENCES members(tenant_id,id),
  ADD CONSTRAINT leave_cancel_before_start CHECK (
    (cancelled_at IS NULL AND cancelled_by IS NULL) OR
    (cancelled_at IS NOT NULL AND cancelled_by IS NOT NULL AND cancelled_at<starts_at)
  );

-- A compensating adjustment points to a single debit. Existing ledger rows remain immutable.
ALTER TABLE leave_entries
  ADD COLUMN leave_type_name text CHECK (btrim(leave_type_name)<>''),
  ADD COLUMN reversal_of text,
  ADD CONSTRAINT leave_reversal_source FOREIGN KEY (tenant_id,reversal_of) REFERENCES leave_entries(tenant_id,id),
  ADD CONSTRAINT leave_reversal_credit CHECK (reversal_of IS NULL OR
    (kind='adjustment' AND minutes>0 AND carry_spent<=minutes AND reversal_of<>id));
CREATE UNIQUE INDEX leave_reversal_once ON leave_entries(tenant_id,reversal_of) WHERE reversal_of IS NOT NULL;
