-- Ephemeral, encrypted working copies. Deliberately separate from filed documents.
CREATE TABLE approval_recoveries (
  tenant_id text NOT NULL,
  member_id text NOT NULL,
  slot text NOT NULL,
  revision uuid NOT NULL,
  payload bytea NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, member_id, slot),
  FOREIGN KEY (tenant_id, member_id) REFERENCES members(tenant_id,id)
);
SELECT secure_table('approval_recoveries');
REVOKE ALL ON approval_recoveries FROM PUBLIC;
CREATE INDEX approval_recovery_expiry ON approval_recoveries(tenant_id,updated_at);
