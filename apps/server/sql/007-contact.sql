-- Contact fields are managed explicitly and never inferred from login or HR data.
ALTER TABLE members ADD COLUMN contact jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(contact)='object');
