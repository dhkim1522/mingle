-- Company-wide calendar shared by every active member. Team calendars stay in `events`.
-- kind: 'meeting' (외근·미팅, any member) or 'company' (회사 행사, company admins only).
-- Cancelled rows are kept with the canceller and time for history.
CREATE TABLE company_events (
  tenant_id text NOT NULL,
  id text NOT NULL DEFAULT gen_random_uuid()::text,
  kind text NOT NULL CHECK (kind IN ('meeting', 'company')),
  title text NOT NULL CHECK (btrim(title) <> ''),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  all_day boolean NOT NULL DEFAULT false,
  location text CHECK (location IS NULL OR btrim(location) <> ''),
  attendee_ids text[] NOT NULL DEFAULT '{}',
  time_zone text NOT NULL CHECK (btrim(time_zone) <> ''),
  created_by text NOT NULL,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  cancelled_at timestamptz,
  cancelled_by text,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES members(tenant_id, id),
  FOREIGN KEY (tenant_id, cancelled_by) REFERENCES members(tenant_id, id),
  CHECK (starts_at < ends_at),
  CHECK ((cancelled_at IS NULL) = (cancelled_by IS NULL))
);
CREATE INDEX company_events_by_time ON company_events (tenant_id, starts_at, ends_at);
CREATE INDEX company_events_by_attendee ON company_events USING gin (attendee_ids);
SELECT secure_table('company_events');
