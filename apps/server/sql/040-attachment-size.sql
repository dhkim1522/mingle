-- One attachment may now be up to 10 MB. Existing rows are at most 5 MB and stay as they are.
ALTER TABLE attachments DROP CONSTRAINT IF EXISTS attachments_bytes_check;
ALTER TABLE attachments ADD CONSTRAINT attachments_bytes_check CHECK(bytes BETWEEN 1 AND 10485760);
