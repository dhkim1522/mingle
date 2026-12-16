-- Company-defined approval forms. Each edit increments the version; forms are deactivated, never deleted.
-- Item definitions are validated by the server (apps/server/src/business-forms.ts).
CREATE TABLE approval_forms (
  tenant_id text NOT NULL REFERENCES tenants(id),
  id text NOT NULL DEFAULT gen_random_uuid()::text,
  version integer NOT NULL DEFAULT 1 CHECK (version>0),
  name text NOT NULL CHECK (btrim(name)<>'' AND char_length(name)<=60),
  description text CHECK (char_length(description)<=200),
  fields jsonb NOT NULL CHECK (jsonb_typeof(fields)='array' AND jsonb_array_length(fields) BETWEEN 1 AND 30),
  approver_ids text[] NOT NULL DEFAULT '{}',
  reference_ids text[] NOT NULL DEFAULT '{}',
  active boolean NOT NULL DEFAULT true,
  created_by text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id,id),
  FOREIGN KEY (tenant_id,created_by) REFERENCES members(tenant_id,id),
  CHECK (cardinality(approver_ids)<=10 AND cardinality(reference_ids)<=20 AND NOT approver_ids && reference_ids)
);
CREATE UNIQUE INDEX approval_form_name ON approval_forms (tenant_id,lower(btrim(name)));
SELECT secure_table('approval_forms');
REVOKE DELETE ON approval_forms FROM mingle_runtime;

-- A general document keeps the form definition it was written with (name, version and items)
-- together with the entered values. Later edits to the form never change filed documents.
ALTER TABLE approvals
  ADD COLUMN form_id text,
  ADD COLUMN form jsonb,
  ADD COLUMN form_values jsonb,
  ADD CONSTRAINT approval_form_source FOREIGN KEY (tenant_id,form_id) REFERENCES approval_forms(tenant_id,id),
  ADD CONSTRAINT approval_form_snapshot CHECK (
    (form_id IS NULL AND form IS NULL AND form_values IS NULL) OR
    (form_id IS NOT NULL AND kind='general' AND jsonb_typeof(form)='object' AND jsonb_typeof(form_values)='object')
  );

-- Rollback (only before any form or form document exists):
--   ALTER TABLE approvals DROP CONSTRAINT approval_form_snapshot, DROP CONSTRAINT approval_form_source,
--     DROP COLUMN form_values, DROP COLUMN form, DROP COLUMN form_id;
--   DROP TABLE approval_forms;
-- After forms are in use, keep the schema and deactivate the forms instead.
