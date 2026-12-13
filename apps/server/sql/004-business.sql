-- A bundle shares a release id. Each policy family has a separate immutable version sequence.
ALTER TABLE changes ADD COLUMN effective_from date, ADD COLUMN release_id text;
CREATE TABLE business_policies (
  tenant_id text NOT NULL REFERENCES tenants(id),
  kind text NOT NULL CHECK (kind IN ('work','leave','approval')),
  version integer NOT NULL CHECK (version>0),
  release_id text NOT NULL,
  effective_from date NOT NULL,
  team_ids text[] NOT NULL DEFAULT '{}',
  rules jsonb NOT NULL,
  reason text NOT NULL,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id,kind,version),
  UNIQUE (tenant_id,release_id,kind),
  CHECK (kind<>'approval' OR cardinality(team_ids)=0)
);
CREATE INDEX policy_calendar ON business_policies (tenant_id,kind,effective_from DESC,version DESC);
SELECT secure_table('business_policies');
REVOKE UPDATE,DELETE ON business_policies FROM mingle_runtime;

CREATE TABLE delegations (
  tenant_id text NOT NULL,
  id text NOT NULL DEFAULT gen_random_uuid()::text,
  grantor_id text NOT NULL,
  delegate_id text NOT NULL,
  from_time timestamptz NOT NULL,
  to_time timestamptz NOT NULL,
  scope text NOT NULL CHECK (scope IN ('general','leave','all')),
  revoked boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 1,
  PRIMARY KEY (tenant_id,id),
  FOREIGN KEY (tenant_id,grantor_id) REFERENCES members(tenant_id,id),
  FOREIGN KEY (tenant_id,delegate_id) REFERENCES members(tenant_id,id),
  CHECK (from_time<to_time AND grantor_id<>delegate_id)
);
CREATE INDEX delegations_by_grantor ON delegations (tenant_id,grantor_id,from_time);
CREATE INDEX delegations_by_delegate ON delegations (tenant_id,delegate_id,to_time);
SELECT secure_table('delegations');

CREATE TABLE approvals (
  tenant_id text NOT NULL,
  id text NOT NULL DEFAULT gen_random_uuid()::text,
  version integer NOT NULL DEFAULT 1,
  author_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('general','leave')),
  title text NOT NULL CHECK (btrim(title)<>''),
  body text,
  amount_krw bigint CHECK (amount_krw>=0),
  state text NOT NULL DEFAULT 'draft' CHECK (state IN ('draft','pending','approved','rejected','withdrawn','systemClosed')),
  policy_version integer,
  reference_ids text[] NOT NULL DEFAULT '{}',
  attachment_ids text[] NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id,id),
  FOREIGN KEY (tenant_id,author_id) REFERENCES members(tenant_id,id),
  CHECK ((state='draft')=(policy_version IS NULL)),
  CHECK ((kind='general' AND body IS NOT NULL) OR (kind='leave' AND body IS NULL AND amount_krw IS NULL))
);
CREATE INDEX approval_author ON approvals (tenant_id,author_id,updated_at DESC);
SELECT secure_table('approvals');

CREATE TABLE approval_steps (
  tenant_id text NOT NULL,
  id text NOT NULL DEFAULT gen_random_uuid()::text,
  approval_id text NOT NULL,
  position integer NOT NULL CHECK (position>0),
  mode text NOT NULL CHECK (mode IN ('sequential','parallel')),
  approver_id text NOT NULL,
  state text NOT NULL CHECK (state IN ('waiting','active','approved','rejected','cancelled')),
  actual_actor_id text,
  delegation_id text,
  reason text,
  decided_at timestamptz,
  PRIMARY KEY (tenant_id,id),
  UNIQUE (tenant_id,approval_id,position,approver_id),
  UNIQUE (tenant_id,approval_id,position,actual_actor_id),
  FOREIGN KEY (tenant_id,approval_id) REFERENCES approvals(tenant_id,id),
  FOREIGN KEY (tenant_id,approver_id) REFERENCES members(tenant_id,id),
  FOREIGN KEY (tenant_id,actual_actor_id) REFERENCES members(tenant_id,id),
  FOREIGN KEY (tenant_id,delegation_id) REFERENCES delegations(tenant_id,id),
  CHECK ((state IN ('approved','rejected'))=(decided_at IS NOT NULL)),
  CHECK ((actual_actor_id IS NULL)=(decided_at IS NULL)),
  CHECK (state<>'rejected' OR (reason IS NOT NULL AND btrim(reason)<>''))
);
CREATE INDEX approval_inbox ON approval_steps (tenant_id,approver_id,state,approval_id);
SELECT secure_table('approval_steps');

CREATE TABLE leave_requests (
  tenant_id text NOT NULL,
  id text NOT NULL DEFAULT gen_random_uuid()::text,
  approval_id text NOT NULL,
  member_id text NOT NULL,
  leave_type text NOT NULL,
  unit text NOT NULL CHECK (unit IN ('day','halfDay','quarterDay','hour')),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  reason text,
  work_version integer NOT NULL,
  leave_version integer NOT NULL,
  minutes integer NOT NULL CHECK (minutes>=0),
  -- Per-period portions reflect the work schedule and period boundary on submission.
  portions jsonb NOT NULL,
  allow_overlap boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id,id),
  UNIQUE (tenant_id,approval_id),
  FOREIGN KEY (tenant_id,approval_id) REFERENCES approvals(tenant_id,id),
  FOREIGN KEY (tenant_id,member_id) REFERENCES members(tenant_id,id),
  CHECK (starts_at<ends_at)
);
CREATE INDEX leave_member_period ON leave_requests (tenant_id,member_id,starts_at,ends_at);
SELECT secure_table('leave_requests');

CREATE TABLE leave_entries (
  tenant_id text NOT NULL,
  id text NOT NULL DEFAULT gen_random_uuid()::text,
  member_id text NOT NULL,
  leave_type text NOT NULL,
  from_date date NOT NULL,
  until_date date NOT NULL,
  kind text NOT NULL CHECK (kind IN ('grant','carry','debit','adjustment')),
  minutes integer NOT NULL CHECK (minutes<>0),
  actor_id text NOT NULL,
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  reason text,
  request_id text,
  source_from date,
  source_until date,
  transfer_id text,
  carry_until date,
  carry_spent integer NOT NULL DEFAULT 0 CHECK (carry_spent>=0),
  periodic boolean NOT NULL DEFAULT false,
  PRIMARY KEY (tenant_id,id),
  FOREIGN KEY (tenant_id,member_id) REFERENCES members(tenant_id,id),
  FOREIGN KEY (tenant_id,request_id) REFERENCES leave_requests(tenant_id,id),
  UNIQUE (tenant_id,request_id,from_date),
  CHECK (from_date<until_date),
  CHECK ((kind='debit')=(request_id IS NOT NULL)),
  CHECK ((kind='carry')=(transfer_id IS NOT NULL)),
  CHECK (kind<>'debit' OR minutes<0),
  CHECK (kind<>'grant' OR minutes>0),
  CHECK (NOT periodic OR kind='grant')
);
CREATE INDEX leave_ledger ON leave_entries (tenant_id,member_id,leave_type,from_date,at);
CREATE UNIQUE INDEX leave_period_grant ON leave_entries (tenant_id,member_id,leave_type,from_date) WHERE periodic;
CREATE UNIQUE INDEX leave_single_carry ON leave_entries (tenant_id,member_id,leave_type,source_from,from_date)
  WHERE kind='carry' AND minutes>0;
CREATE UNIQUE INDEX leave_carry_pair ON leave_entries (tenant_id,transfer_id,(minutes>0)) WHERE kind='carry';
SELECT secure_table('leave_entries');
REVOKE UPDATE,DELETE ON leave_entries FROM mingle_runtime;

-- Only the two named fixtures get sample rules. New customer UUIDs start unconfigured.
-- The local fixture loader can run before or after this migration.
CREATE FUNCTION seed_demo_rules(company text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE release text := gen_random_uuid()::text;
BEGIN
  IF company NOT IN ('sand','moon') THEN RETURN; END IF;
  INSERT INTO business_policies (tenant_id,kind,version,release_id,effective_from,rules,reason,created_by)
  SELECT company,p.kind,1,release,'2020-01-01',p.value::jsonb,'예시 회사 시작 설정','system'
    FROM (VALUES
      ('work','{
        "enabledModes":["fixed","flexible","shiftNight"],"enabledLocations":["office","remote","field"],
        "workdays":[1,2,3,4,5],"dailyMinutes":480,"allowOvernight":true,"targetTeamIds":[],
        "schedules":[
          {"mode":"fixed","window":{"start":"09:00","end":"18:00","endsNextDay":false},
           "breaks":[{"start":"12:00","end":"13:00","endsNextDay":false}]},
          {"mode":"flexible","window":{"start":"09:00","end":"18:00","endsNextDay":false},
           "breaks":[{"start":"12:00","end":"13:00","endsNextDay":false}],"flexStartFrom":"08:00","flexStartTo":"10:00"},
          {"mode":"shiftNight","window":{"start":"22:00","end":"06:00","endsNextDay":true},
           "breaks":[{"start":"02:00","end":"03:00","endsNextDay":false}]}
        ]}'),
      ('leave','{
        "enabledUnits":["day","halfDay","quarterDay","hour"],"allowOverlap":false,"targetTeamIds":[],
        "leaveTypes":[
          {"code":"annual","name":"연차","paid":true,"usesBalance":true,"grantMode":"periodic",
           "periodGrantMinutes":7200,"carryLimitMinutes":480,"carryValidDays":90,"periodBasis":"fiscalYear","fiscalStartMonth":1,"fiscalStartDay":1},
          {"code":"personal","name":"개인 휴가","paid":false,"usesBalance":false,"grantMode":"none",
           "carryLimitMinutes":0,"periodBasis":"fiscalYear","fiscalStartMonth":1,"fiscalStartDay":1},
          {"code":"manual","name":"보상 휴가","paid":true,"usesBalance":true,"grantMode":"manual",
           "carryLimitMinutes":480,"carryValidDays":90,"periodBasis":"fiscalYear","fiscalStartMonth":1,"fiscalStartDay":1}
        ]}'),
      ('approval','{"enabledModes":["sequential","parallel","delegation","reference"],"parallelRule":"all","amountRoutes":[]}')
    ) AS p(kind,value) ON CONFLICT DO NOTHING;
END $$;
REVOKE ALL ON FUNCTION seed_demo_rules(text) FROM PUBLIC;
SELECT seed_demo_rules(id) FROM tenants WHERE id IN ('sand','moon');
CREATE FUNCTION init_demo_rules() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM seed_demo_rules(NEW.id);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION init_demo_rules() FROM PUBLIC;
CREATE TRIGGER demo_rules_only AFTER INSERT ON tenants FOR EACH ROW
  WHEN (NEW.id IN ('sand','moon')) EXECUTE FUNCTION init_demo_rules();
