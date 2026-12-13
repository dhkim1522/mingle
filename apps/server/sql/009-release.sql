-- Backward compatible with 008. Null means this leave used the original schedule resolver.
ALTER TABLE leave_requests ADD COLUMN work_mode text
  CHECK (work_mode IN ('fixed','flexible','shiftNight'));

-- This global table contains keyed digests only. It is also used before a user is identified.
CREATE TABLE login_attempts (
  bucket text PRIMARY KEY CHECK(length(bucket)=43),
  attempts timestamptz[] NOT NULL CHECK(cardinality(attempts) BETWEEN 1 AND 500),
  last_at timestamptz NOT NULL
);
CREATE INDEX login_attempts_expiry ON login_attempts(last_at);
REVOKE ALL ON login_attempts FROM PUBLIC;
GRANT SELECT,INSERT,UPDATE,DELETE ON login_attempts TO mingle_runtime;

-- Each company serializes writes under the tenant lock. A cursor only orders events within one company.
CREATE TABLE realtime_events (
  tenant_id text NOT NULL REFERENCES tenants(id),
  position bigint GENERATED ALWAYS AS IDENTITY,
  event_id uuid NOT NULL,
  topic text NOT NULL,
  resource_id text NOT NULL,
  revision bigint NOT NULL,
  audience jsonb NOT NULL CHECK(jsonb_typeof(audience)='object'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id,position), UNIQUE(tenant_id,event_id)
);
SELECT secure_table('realtime_events');
REVOKE ALL ON realtime_events FROM PUBLIC;
REVOKE UPDATE ON realtime_events FROM mingle_runtime;
CREATE INDEX realtime_expiry ON realtime_events(tenant_id,created_at);

CREATE INDEX changes_by_date ON changes(tenant_id,at DESC,id DESC);
