-- Operators sign in with a password and an authenticator app. One row for each operator account.
-- The key is encrypted by the server (AES-256-GCM, bound to the account); recovery codes are kept as
-- digests and removed when used. pending_* holds a registration until its recovery codes are saved,
-- so an unfinished one never replaces the app in use. last_step stops a code from working twice.
-- No row level security: it belongs to the operator, not to one company, like global_activity.
CREATE TABLE operator_otp (
  account_id text PRIMARY KEY REFERENCES accounts(id),
  secret text, codes text[] NOT NULL DEFAULT '{}', last_step bigint NOT NULL DEFAULT 0,
  confirmed_at timestamptz, pending_secret text, pending_codes text[] NOT NULL DEFAULT '{}',
  CHECK ((secret IS NULL) = (confirmed_at IS NULL))
);
REVOKE ALL ON operator_otp FROM PUBLIC;
GRANT SELECT,INSERT,UPDATE ON operator_otp TO mingle_runtime;
-- Sessions opened with a password alone end here.
DELETE FROM sessions WHERE surface='platform';
-- Rollback: keep the table. A server from 044 ignores it and signs operators in with the password alone.
