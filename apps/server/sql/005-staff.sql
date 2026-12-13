-- The recorded times are immutable after clock-out. Approved corrections only
-- change the projection used for the current shift and interval checks.
CREATE TABLE staff_shifts (
  tenant_id text NOT NULL,
  id text NOT NULL DEFAULT gen_random_uuid()::text,
  member_id text NOT NULL,
  version integer NOT NULL DEFAULT 1,
  mode text NOT NULL CHECK (mode IN ('fixed','flexible','shiftNight')),
  location text NOT NULL CHECK (location IN ('office','remote','field')),
  work_policy_version integer NOT NULL,
  policy jsonb NOT NULL,
  time_zone text NOT NULL,
  work_date date NOT NULL,
  started_at timestamptz(3) NOT NULL,
  ended_at timestamptz(3),
  effective_start timestamptz(3) NOT NULL,
  effective_end timestamptz(3),
  correction_id text,
  PRIMARY KEY (tenant_id,id),
  UNIQUE (tenant_id,id,member_id),
  FOREIGN KEY (tenant_id,member_id) REFERENCES members (tenant_id,id),
  CHECK (ended_at > started_at),
  CHECK (effective_end > effective_start),
  CHECK (effective_end IS NOT NULL OR ended_at IS NULL)
);
SELECT secure_table('staff_shifts');
CREATE UNIQUE INDEX staff_open_shift ON staff_shifts (tenant_id,member_id) WHERE effective_end IS NULL;
CREATE INDEX staff_by_workday ON staff_shifts (tenant_id,member_id,work_date DESC);

CREATE TABLE staff_requests (
  tenant_id text NOT NULL,
  id text NOT NULL DEFAULT gen_random_uuid()::text,
  member_id text NOT NULL,
  shift_id text NOT NULL,
  version integer NOT NULL DEFAULT 1,
  shift_version integer NOT NULL,
  original_start timestamptz(3) NOT NULL,
  original_end timestamptz(3),
  requested_start timestamptz(3) NOT NULL,
  requested_end timestamptz(3) NOT NULL,
  reason text NOT NULL CHECK (btrim(reason)<>''),
  requested_at timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  decided_by text,
  decided_at timestamptz(3),
  decision_reason text,
  PRIMARY KEY (tenant_id,id),
  UNIQUE (tenant_id,id,shift_id),
  FOREIGN KEY (tenant_id,shift_id,member_id) REFERENCES staff_shifts(tenant_id,id,member_id),
  FOREIGN KEY (tenant_id,decided_by) REFERENCES members(tenant_id,id),
  CHECK (requested_end > requested_start),
  CHECK (member_id <> decided_by),
  CHECK ((status='pending' AND decided_by IS NULL AND decided_at IS NULL AND decision_reason IS NULL)
      OR (status<>'pending' AND decided_by IS NOT NULL AND decided_at IS NOT NULL)),
  CHECK (status<>'rejected' OR nullif(btrim(decision_reason),'') IS NOT NULL)
);
SELECT secure_table('staff_requests');
CREATE UNIQUE INDEX staff_one_pending ON staff_requests (tenant_id,shift_id) WHERE status='pending';
CREATE INDEX staff_by_requester ON staff_requests (tenant_id,member_id,requested_at DESC);

CREATE TABLE staff_corrections (
  tenant_id text NOT NULL,
  id text NOT NULL DEFAULT gen_random_uuid()::text,
  shift_id text NOT NULL,
  request_id text NOT NULL,
  actor_id text NOT NULL,
  reason text NOT NULL,
  previous_start timestamptz(3) NOT NULL,
  previous_end timestamptz(3),
  started_at timestamptz(3) NOT NULL,
  ended_at timestamptz(3) NOT NULL,
  decided_at timestamptz(3) NOT NULL,
  PRIMARY KEY (tenant_id,id),
  UNIQUE (tenant_id,request_id),
  UNIQUE (tenant_id,id,shift_id),
  FOREIGN KEY (tenant_id,request_id,shift_id) REFERENCES staff_requests(tenant_id,id,shift_id),
  FOREIGN KEY (tenant_id,actor_id) REFERENCES members(tenant_id,id),
  CHECK (ended_at > started_at)
);
SELECT secure_table('staff_corrections');
ALTER TABLE staff_shifts ADD FOREIGN KEY (tenant_id,correction_id,id)
  REFERENCES staff_corrections(tenant_id,id,shift_id);
REVOKE DELETE ON staff_shifts,staff_requests FROM mingle_runtime;
REVOKE UPDATE,DELETE ON staff_corrections FROM mingle_runtime;
REVOKE UPDATE ON staff_shifts,staff_requests FROM mingle_runtime;
GRANT UPDATE(version,ended_at,effective_start,effective_end,correction_id) ON staff_shifts TO mingle_runtime;
GRANT UPDATE(version,status,decided_by,decided_at,decision_reason) ON staff_requests TO mingle_runtime;

CREATE TABLE hr_records (
  tenant_id text NOT NULL,
  id text NOT NULL DEFAULT gen_random_uuid()::text,
  member_id text NOT NULL,
  employee_number text NOT NULL,
  department text NOT NULL,
  position text NOT NULL,
  joined_on date NOT NULL,
  ended_on date,
  version integer NOT NULL DEFAULT 1,
  PRIMARY KEY (tenant_id,id),
  UNIQUE (tenant_id,member_id),
  UNIQUE (tenant_id,employee_number),
  FOREIGN KEY (tenant_id,member_id) REFERENCES members(tenant_id,id),
  CHECK (ended_on >= joined_on)
);
SELECT secure_table('hr_records');

CREATE TABLE hr_history (
  tenant_id text NOT NULL,
  id text NOT NULL DEFAULT gen_random_uuid()::text,
  record_id text NOT NULL,
  version integer NOT NULL,
  actor_type text NOT NULL CHECK (actor_type IN ('member','owner')),
  actor_id text NOT NULL,
  effective_from date NOT NULL,
  reason text NOT NULL,
  changes jsonb NOT NULL,
  at timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id,id),
  UNIQUE (tenant_id,record_id,version),
  FOREIGN KEY (tenant_id,record_id) REFERENCES hr_records(tenant_id,id)
);
SELECT secure_table('hr_history');
REVOKE UPDATE,DELETE ON hr_history FROM mingle_runtime;

-- A logical contract keeps its ID while each candidate file binds to a
-- distinct version_id. A pending replacement coexists with its active predecessor.
CREATE TABLE hr_contract_versions (
  tenant_id text NOT NULL,
  id text NOT NULL DEFAULT gen_random_uuid()::text,
  member_id text NOT NULL,
  version_id text NOT NULL DEFAULT gen_random_uuid()::text,
  version integer NOT NULL CHECK (version>0),
  title text NOT NULL,
  valid_from date NOT NULL,
  valid_to date,
  reason text NOT NULL,
  actor_type text NOT NULL CHECK (actor_type IN ('member','owner')),
  actor_id text NOT NULL,
  created_at timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
  attachment_id text,
  status text NOT NULL DEFAULT 'pendingFile' CHECK (status IN ('pendingFile','active','superseded','ended')),
  PRIMARY KEY (tenant_id,version_id),
  UNIQUE (tenant_id,id,version),
  UNIQUE (tenant_id,attachment_id),
  FOREIGN KEY (tenant_id,member_id) REFERENCES hr_records(tenant_id,member_id),
  CHECK (valid_to >= valid_from),
  CHECK ((status='pendingFile')=(attachment_id IS NULL))
);
SELECT secure_table('hr_contract_versions');
CREATE UNIQUE INDEX hr_active_contract ON hr_contract_versions(tenant_id,id) WHERE status='active';
CREATE UNIQUE INDEX hr_pending_contract ON hr_contract_versions(tenant_id,id) WHERE status='pendingFile';
CREATE INDEX hr_contract_owner ON hr_contract_versions(tenant_id,member_id,created_at DESC);
REVOKE DELETE ON hr_records,hr_contract_versions FROM mingle_runtime;
REVOKE UPDATE ON hr_contract_versions FROM mingle_runtime;
GRANT UPDATE(attachment_id,status) ON hr_contract_versions TO mingle_runtime;
