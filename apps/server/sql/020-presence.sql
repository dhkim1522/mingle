-- A member's own status choice. Automatic states (working, off, leave, meeting)
-- are derived on read from shifts, approved leave and the company calendar and
-- are never stored here. Leave types and reasons are never copied.
-- Rollback: DROP TABLE member_presence; (no other table depends on it)
CREATE TABLE member_presence (
  tenant_id text NOT NULL,
  member_id text NOT NULL,
  choice text CHECK (choice IN ('busy','away')),
  message text CHECK (char_length(message) BETWEEN 1 AND 60 AND btrim(message)<>''),
  until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id,member_id),
  FOREIGN KEY (tenant_id,member_id) REFERENCES members(tenant_id,id),
  CHECK (choice IS NOT NULL OR message IS NOT NULL)
);
SELECT secure_table('member_presence');
REVOKE ALL ON member_presence FROM PUBLIC;
