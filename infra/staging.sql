-- Run via psql on the empty Supabase staging project only.
-- \password prompts without putting a password in a checked-in file or SQL history.
\set ON_ERROR_STOP on
BEGIN;
CREATE ROLE mingle_probe LOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
GRANT CONNECT ON DATABASE postgres TO mingle_probe;
ALTER ROLE mingle_probe SET default_transaction_read_only = on;
ALTER ROLE mingle_probe SET statement_timeout = '4s';
\password mingle_probe
COMMIT;
