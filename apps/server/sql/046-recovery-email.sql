-- A member registers or corrects the personal address used for password resets. The address in
-- accounts.personal_email changes only after the 6 digits mailed to the new one are entered.
-- The digits are never stored: the server derives them from mail_id with its signing secret, so a new
-- mail makes the earlier digits worthless. session_digest keeps another sign-in from finishing it.
CREATE TABLE recovery_requests (
  account_id text PRIMARY KEY, company_id text NOT NULL,
  personal_email text NOT NULL CHECK (length(personal_email) BETWEEN 3 AND 254),
  mail_id uuid NOT NULL, session_digest text NOT NULL,
  requested_at timestamptz NOT NULL DEFAULT clock_timestamp(), expires_at timestamptz NOT NULL,
  FOREIGN KEY (company_id,account_id) REFERENCES accounts(company_id,id)
);
-- Mail waiting to be sent. A row leaves when it is sent or expires, so no address is kept afterwards.
CREATE TABLE account_mails (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id text NOT NULL, account_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('recoveryCode','recoveryChanged','passwordChanged')),
  recipient text NOT NULL CHECK (length(recipient) BETWEEN 3 AND 254),
  due timestamptz NOT NULL DEFAULT clock_timestamp(), expires_at timestamptz NOT NULL,
  FOREIGN KEY (company_id,account_id) REFERENCES accounts(company_id,id)
);
CREATE INDEX account_mails_due ON account_mails(due);
CREATE INDEX account_mails_account ON account_mails(company_id,account_id);
-- No row level security, like accounts and sessions: the sender works across companies and every
-- request names both the company and the account of its own session.
REVOKE ALL ON recovery_requests,account_mails FROM PUBLIC;
GRANT SELECT,INSERT,UPDATE,DELETE ON recovery_requests,account_mails TO mingle_runtime;
-- True once a member confirmed the address alone. Whoever knew the password may have done that, so a new
-- password issued by an administrator or the platform operator never goes to it and removes it.
ALTER TABLE accounts ADD COLUMN personal_email_self boolean NOT NULL DEFAULT false;
-- From here the top administrator can reset a password by mail. Addresses they have now were typed by the
-- administrator who issued the account and never confirmed, so they register one again.
-- FORCE is lifted for this statement only: the migration role owns the table but has no tenant setting.
ALTER TABLE members NO FORCE ROW LEVEL SECURITY;
UPDATE accounts a SET personal_email=NULL FROM members m
  WHERE m.is_owner AND m.tenant_id=a.company_id AND m.account_id=a.id AND a.personal_email IS NOT NULL;
ALTER TABLE members FORCE ROW LEVEL SECURITY;
-- Rollback: keep both tables and the column. A server from 045 ignores them; unsent mail in them is never delivered.
