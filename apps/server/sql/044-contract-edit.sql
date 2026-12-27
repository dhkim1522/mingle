-- A contract that still waits for its file can be corrected in place. The count tells two editors apart.
ALTER TABLE hr_contract_versions ADD COLUMN IF NOT EXISTS edits integer NOT NULL DEFAULT 0 CHECK (edits>=0);
GRANT UPDATE(title,valid_from,valid_to,reason,edits) ON hr_contract_versions TO mingle_runtime;
