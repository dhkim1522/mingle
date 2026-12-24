-- One row per company. No row means the check has never been configured and is off.
CREATE TABLE attendance_networks (
  tenant_id text PRIMARY KEY REFERENCES tenants(id),
  enabled boolean NOT NULL DEFAULT false,
  networks jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(networks)='array'),
  version integer NOT NULL DEFAULT 1,
  CHECK (NOT enabled OR jsonb_array_length(networks)>0)
);
SELECT secure_table('attendance_networks');
REVOKE DELETE ON attendance_networks FROM mingle_runtime;

-- Confirmed changes to the check show their previous and new values.
ALTER TABLE changes ADD COLUMN detail jsonb;

-- The first blocked clock-in of the day with the policy it would have used.
-- The address the member connected from is never stored.
CREATE TABLE staff_blocks (
  tenant_id text NOT NULL,
  member_id text NOT NULL,
  blocked_at timestamptz(3) NOT NULL,
  mode text NOT NULL CHECK (mode IN ('fixed','flexible','shiftNight')),
  work_policy_version integer NOT NULL,
  policy jsonb NOT NULL,
  time_zone text NOT NULL,
  PRIMARY KEY (tenant_id,member_id),
  FOREIGN KEY (tenant_id,member_id) REFERENCES members(tenant_id,id)
);
SELECT secure_table('staff_blocks');

-- A request either corrects a recorded shift or asks for the one a block prevented.
-- shift_id of the latter is filled when HR approves it.
ALTER TABLE staff_requests
  ALTER COLUMN shift_id DROP NOT NULL,
  ALTER COLUMN shift_version DROP NOT NULL,
  ALTER COLUMN original_start DROP NOT NULL,
  ALTER COLUMN requested_end DROP NOT NULL,
  ADD COLUMN blocked_at timestamptz(3),
  ADD COLUMN blocked_shift jsonb,
  ADD CHECK ((blocked_at IS NULL)=(blocked_shift IS NULL)),
  ADD CHECK ((blocked_at IS NULL)=(shift_version IS NOT NULL)),
  ADD CHECK ((blocked_at IS NULL)=(original_start IS NOT NULL)),
  ADD CHECK (blocked_at IS NULL OR original_end IS NULL),
  ADD CHECK (blocked_at IS NOT NULL OR (shift_id IS NOT NULL AND requested_end IS NOT NULL)),
  ADD CHECK (blocked_at IS NULL OR (shift_id IS NOT NULL)=(status='approved'));
CREATE UNIQUE INDEX staff_one_blocked ON staff_requests (tenant_id,member_id,blocked_at)
  WHERE status='pending' AND blocked_at IS NOT NULL;
CREATE UNIQUE INDEX staff_one_unfinished ON staff_requests (tenant_id,member_id)
  WHERE status='pending' AND requested_end IS NULL;
GRANT UPDATE(requested_end,shift_id) ON staff_requests TO mingle_runtime;
