-- The operator is mailed when the sign-in itself changes: a new authenticator app, a used recovery code or a
-- new password. mail_due is set with the entry and cleared once the mail is sent, so a restart loses none.
ALTER TABLE global_activity ADD COLUMN IF NOT EXISTS mail_due timestamptz;
CREATE INDEX IF NOT EXISTS global_activity_mail ON global_activity(mail_due) WHERE mail_due IS NOT NULL;
-- Only this column: what the operator did stays as it was written.
GRANT UPDATE(mail_due) ON global_activity TO mingle_runtime;
-- Rollback: keep the column. A server from 061 ignores it and sends no mail.
