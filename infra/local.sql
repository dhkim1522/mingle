-- Input is local only. Never grant DDL rights to the running probe.
\getenv password PROBE_PASSWORD
SELECT 'CREATE ROLE mingle_probe LOGIN NOSUPERUSER NOBYPASSRLS'
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname='mingle_probe') \gexec
ALTER ROLE mingle_probe PASSWORD :'password';
GRANT CONNECT ON DATABASE mingle TO mingle_probe;
