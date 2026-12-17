-- One current logo per company. Kept apart from attachments so their single-parent rule stays intact.
-- The image is small, so the bytes live with the row and change in the same transaction as the settings version.
-- Rollback: DROP TABLE company_logos;
CREATE TABLE company_logos (
  tenant_id text PRIMARY KEY REFERENCES tenants(id),
  id text NOT NULL DEFAULT gen_random_uuid()::text,
  media_type text NOT NULL CHECK (media_type IN ('image/png','image/jpeg','image/webp')),
  bytes int NOT NULL CHECK (bytes BETWEEN 1 AND 1048576),
  width int NOT NULL CHECK (width BETWEEN 16 AND 4096),
  height int NOT NULL CHECK (height BETWEEN 16 AND 4096),
  digest text NOT NULL,
  content bytea NOT NULL CHECK (octet_length(content)=bytes),
  uploaded_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (tenant_id,id),
  FOREIGN KEY (tenant_id,uploaded_by) REFERENCES members(tenant_id,id)
);
SELECT secure_table('company_logos');
