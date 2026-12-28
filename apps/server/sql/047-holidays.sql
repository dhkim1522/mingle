-- Public holidays ship with the server. A row is a day the company works anyway.
CREATE TABLE holiday_workdays (
  tenant_id text NOT NULL REFERENCES tenants(id),
  day date NOT NULL,
  PRIMARY KEY (tenant_id,day)
);
SELECT secure_table('holiday_workdays');

-- Days the company itself closes. ends_on is the last day off. A yearly closure repeats from its first year on.
CREATE TABLE company_closures (
  tenant_id text NOT NULL REFERENCES tenants(id),
  id text NOT NULL DEFAULT gen_random_uuid()::text,
  name text NOT NULL CHECK (name<>'' AND char_length(name)<=50),
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  yearly boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 1,
  PRIMARY KEY (tenant_id,id),
  CHECK (ends_on>=starts_on AND ends_on-starts_on<365)
);
SELECT secure_table('company_closures');
-- Rollback: keep both tables. A server from 046 ignores them and counts holidays as working days again.
-- Approved leave keeps the minutes it was counted with either way.
