-- One current photo per member, set only by that member. Kept apart from members so a new photo
-- never changes the version that sign-ins depend on. The server stores its own 320px WEBP copy,
-- so camera details in the original never reach this table. A departed member's photo is deleted.
-- members.contact_version counts the numbers members changed themselves. Admin edits compare it too.
-- Rollback: DROP TABLE member_photos; ALTER TABLE members DROP COLUMN contact_version;
CREATE TABLE member_photos (
  tenant_id text NOT NULL,
  member_id text NOT NULL,
  id text NOT NULL DEFAULT gen_random_uuid()::text,
  digest text NOT NULL,
  content bytea NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 262144),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id,member_id),
  UNIQUE (tenant_id,id),
  FOREIGN KEY (tenant_id,member_id) REFERENCES members(tenant_id,id)
);
SELECT secure_table('member_photos');
REVOKE ALL ON member_photos FROM PUBLIC;
ALTER TABLE members ADD COLUMN contact_version integer NOT NULL DEFAULT 0;
