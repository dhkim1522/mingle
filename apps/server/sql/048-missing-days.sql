-- A work day that ended without a clock-in. It is written once, when the day is over, with the hours it
-- was planned with. A closure deleted or a policy published later never turns an older day into one.
-- result is filled only when a manager settles the day without a request from the member.
CREATE TABLE staff_missing_days (
  tenant_id text NOT NULL,
  id text NOT NULL DEFAULT gen_random_uuid()::text,
  member_id text NOT NULL,
  work_date date NOT NULL,
  mode text NOT NULL CHECK (mode IN ('fixed','flexible','shiftNight')),
  work_policy_version integer NOT NULL,
  policy jsonb NOT NULL,
  time_zone text NOT NULL,
  starts_at timestamptz(3) NOT NULL,
  ends_at timestamptz(3) NOT NULL,
  version integer NOT NULL DEFAULT 1,
  result text CHECK (result IN ('worked','absent')),
  resolved_at timestamptz(3),
  resolved_by text,
  reason text CHECK (btrim(reason)<>''),
  PRIMARY KEY (tenant_id,id),
  UNIQUE (tenant_id,id,member_id),
  UNIQUE (tenant_id,member_id,work_date),
  FOREIGN KEY (tenant_id,member_id) REFERENCES members(tenant_id,id),
  FOREIGN KEY (tenant_id,resolved_by) REFERENCES members(tenant_id,id),
  CHECK (ends_at>starts_at),
  CHECK (member_id<>resolved_by),
  CHECK (num_nulls(result,resolved_at,resolved_by,reason) IN (0,4))
);
SELECT secure_table('staff_missing_days');
REVOKE UPDATE,DELETE ON staff_missing_days FROM mingle_runtime;
GRANT UPDATE(version,result,resolved_at,resolved_by,reason) ON staff_missing_days TO mingle_runtime;

-- The last day each company has been checked for. Days before the upgrade are never checked.
CREATE TABLE attendance_days (
  tenant_id text PRIMARY KEY REFERENCES tenants(id),
  settled_through date NOT NULL
);
INSERT INTO attendance_days(tenant_id,settled_through)
  SELECT id,(now() AT TIME ZONE time_zone)::date-1 FROM tenants;
SELECT secure_table('attendance_days');
REVOKE DELETE ON attendance_days FROM mingle_runtime;

-- Nobody misses a shift that was over before they joined. Existing members carry the time of this upgrade.
ALTER TABLE members ADD COLUMN added_at timestamptz NOT NULL DEFAULT now();

-- A request for a missing day keeps the same snapshot as a blocked clock-in, with the planned start in blocked_at.
ALTER TABLE staff_requests
  ADD COLUMN day_id text,
  ADD CONSTRAINT staff_request_day FOREIGN KEY (tenant_id,day_id,member_id)
    REFERENCES staff_missing_days(tenant_id,id,member_id),
  ADD CONSTRAINT staff_request_day_times CHECK (day_id IS NULL OR (blocked_at IS NOT NULL AND requested_end IS NOT NULL));
-- A manager may fill in a forgotten clock-out without a request. The reason and the person stay on the correction.
-- Such a correction carries its own id as request_id: a server from 047 answers with that column and refuses an
-- empty one. request_ref is the real request, still checked by the foreign key, and empty when there was none.
ALTER TABLE staff_corrections
  DROP CONSTRAINT staff_corrections_tenant_id_request_id_shift_id_fkey,
  ADD COLUMN request_ref text GENERATED ALWAYS AS (nullif(request_id,id)) STORED,
  ADD CONSTRAINT staff_correction_request FOREIGN KEY (tenant_id,request_ref,shift_id)
    REFERENCES staff_requests(tenant_id,id,shift_id);
-- Rollback: keep the tables and columns. A server from 047 ignores them, can still decide the open requests and
-- shows a correction made without a request like any other.
