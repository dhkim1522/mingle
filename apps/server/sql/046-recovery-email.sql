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
-- Rollback: keep both tables. A server from 045 ignores them; unsent mail in them is never delivered.
