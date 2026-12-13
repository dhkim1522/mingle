REVOKE CREATE ON SCHEMA public FROM PUBLIC;
CREATE FUNCTION secure_table(tbl regclass) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY',tbl);
  EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY',tbl);
  EXECUTE format($p$CREATE POLICY tenant_only ON %s TO mingle_runtime
    USING (tenant_id = nullif(current_setting('mingle.tenant',true),''))
    WITH CHECK (tenant_id = nullif(current_setting('mingle.tenant',true),''))$p$,tbl);
  EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %s TO mingle_runtime',tbl);
END $$;
REVOKE ALL ON FUNCTION secure_table(regclass) FROM PUBLIC;

CREATE TABLE accounts (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  email text NOT NULL, display_name text NOT NULL, password_hash text NOT NULL,
  surface text NOT NULL CHECK (surface IN ('app','platform')),
  UNIQUE (surface,email)
);
CREATE TABLE tenants (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  name text NOT NULL, state text NOT NULL CHECK (state IN ('provisioning','active','suspended')),
  theme text NOT NULL, time_zone text NOT NULL, version integer NOT NULL DEFAULT 1
);
CREATE TABLE sessions (
  digest text PRIMARY KEY, surface text NOT NULL, account_id text REFERENCES accounts(id),
  tenant_id text REFERENCES tenants(id), member_id text, permission_version integer,
  scope_id text, scope_end timestamptz, scope_reason text,
  last_scope text, last_tenant text, expires_at timestamptz NOT NULL,
  idle_until timestamptz NOT NULL
);
CREATE INDEX sessions_user ON sessions(account_id);
CREATE INDEX sessions_company ON sessions(tenant_id,member_id);
CREATE TABLE resets (
  digest text PRIMARY KEY, account_id text NOT NULL UNIQUE REFERENCES accounts(id),
  expires_at timestamptz NOT NULL
);
CREATE TABLE tickets (
  digest text PRIMARY KEY, session_digest text NOT NULL REFERENCES sessions(digest) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE TABLE commands (
  digest text PRIMARY KEY, fingerprint text NOT NULL, result_id text, status integer NOT NULL,
  expires_at timestamptz NOT NULL DEFAULT now()+interval '24 hours'
);
CREATE TABLE global_activity (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text, owner_id text NOT NULL REFERENCES accounts(id),
  action text NOT NULL, tenant_id text, result text NOT NULL, at timestamptz NOT NULL DEFAULT clock_timestamp()
);
GRANT SELECT,INSERT,UPDATE ON accounts,tenants TO mingle_runtime;
GRANT SELECT,INSERT,UPDATE,DELETE ON sessions,tickets,resets,commands TO mingle_runtime;
GRANT SELECT,INSERT ON global_activity TO mingle_runtime;

CREATE TABLE members (
  tenant_id text NOT NULL REFERENCES tenants(id), id text NOT NULL DEFAULT gen_random_uuid()::text,
  account_id text NOT NULL REFERENCES accounts(id), display_name text NOT NULL,
  status text NOT NULL CHECK (status IN ('active','suspended')), roles jsonb NOT NULL,
  version integer NOT NULL DEFAULT 1,
  PRIMARY KEY (tenant_id,id), UNIQUE(id), UNIQUE (tenant_id,account_id)
);
SELECT secure_table('members');

-- The only cross-company membership lookup exposes active handles for the current login.
CREATE FUNCTION login_routes(browser text)
RETURNS TABLE ("membershipId" text,"tenantId" text,"tenantName" text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog,public AS $$
  SELECT m.id,t.id,t.name FROM sessions s JOIN members m ON m.account_id=s.account_id
  JOIN tenants t ON t.id=m.tenant_id WHERE s.digest=browser AND s.surface='app'
    AND s.idle_until > now() AND s.expires_at > now() AND m.status='active' AND t.state='active'
  ORDER BY t.name,t.id
$$;
REVOKE ALL ON FUNCTION login_routes(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION login_routes(text) TO mingle_runtime;

CREATE TABLE teams (
  tenant_id text NOT NULL REFERENCES tenants(id), id text NOT NULL DEFAULT gen_random_uuid()::text,
  name text NOT NULL, parent_id text, version integer NOT NULL DEFAULT 1,
  PRIMARY KEY (tenant_id,id), FOREIGN KEY (tenant_id,parent_id) REFERENCES teams(tenant_id,id)
);
SELECT secure_table('teams');
CREATE UNIQUE INDEX team_names ON teams(tenant_id,parent_id,lower(name)) NULLS NOT DISTINCT;
CREATE TABLE team_members (
  tenant_id text NOT NULL, team_id text NOT NULL, member_id text NOT NULL,
  PRIMARY KEY (tenant_id,team_id,member_id),
  FOREIGN KEY (tenant_id,team_id) REFERENCES teams(tenant_id,id),
  FOREIGN KEY (tenant_id,member_id) REFERENCES members(tenant_id,id)
);
SELECT secure_table('team_members');

CREATE TABLE invitations (
  tenant_id text NOT NULL REFERENCES tenants(id), id text NOT NULL DEFAULT gen_random_uuid()::text,
  digest text NOT NULL, email text NOT NULL, team_ids text[] NOT NULL, roles jsonb NOT NULL,
  first_admin boolean NOT NULL DEFAULT false, version integer NOT NULL DEFAULT 1,
  expires_at timestamptz NOT NULL, status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','accepted','revoked','expired')),
  PRIMARY KEY (tenant_id,id), UNIQUE (tenant_id,digest)
);
CREATE UNIQUE INDEX one_pending ON invitations(tenant_id,email) WHERE status='pending';
SELECT secure_table('invitations');

CREATE TABLE audit (
  tenant_id text NOT NULL REFERENCES tenants(id), id text NOT NULL DEFAULT gen_random_uuid()::text,
  actor_type text NOT NULL, actor_id text NOT NULL, scope_id text, action text NOT NULL,
  target_type text NOT NULL, target_id text, reason text, result text NOT NULL,
  request_id text NOT NULL, at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id,id)
);
SELECT secure_table('audit');
CREATE TABLE changes (
  tenant_id text NOT NULL REFERENCES tenants(id), id text NOT NULL DEFAULT gen_random_uuid()::text,
  category text NOT NULL, actor jsonb NOT NULL, action text NOT NULL, version integer,
  at timestamptz NOT NULL DEFAULT clock_timestamp(), PRIMARY KEY (tenant_id,id)
);
SELECT secure_table('changes');
REVOKE UPDATE, DELETE ON audit,changes FROM mingle_runtime;
