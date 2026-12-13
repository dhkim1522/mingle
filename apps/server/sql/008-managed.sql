-- Applied in the migration transaction with a privileged migration role.
-- No legacy browser session or invite may authorise a managed account.
LOCK TABLE tenants, accounts, members, sessions, invitations IN SHARE ROW EXCLUSIVE MODE;
DELETE FROM sessions;
DELETE FROM resets;
UPDATE invitations SET status='revoked', version=version+1 WHERE status='pending';
REVOKE INSERT,UPDATE,DELETE ON invitations,resets FROM mingle_runtime;
ALTER TABLE invitations ADD CONSTRAINT invitations_retired CHECK (status <> 'pending');
ALTER TABLE sessions ADD COLUMN totp_pending text, ADD COLUMN totp_for text,
  ADD COLUMN managed boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT managed_sessions CHECK (account_id IS NULL OR managed);
ALTER TABLE tenants ADD COLUMN domain text, ADD COLUMN custom_domain text,
  ADD COLUMN domain_verified boolean NOT NULL DEFAULT false, ADD COLUMN txt_value text;
UPDATE tenants SET domain=CASE WHEN id IN ('sand','moon') THEN id
  ELSE 'c-'||replace(gen_random_uuid()::text,'-','') END || '.mingle.test';
ALTER TABLE tenants ALTER COLUMN domain SET NOT NULL, ADD UNIQUE (domain),
  ADD CONSTRAINT base_domain CHECK (domain ~ '^[a-z][a-z0-9-]+[a-z0-9][.]mingle[.]test$'),
  ADD CONSTRAINT custom_domain_format CHECK (custom_domain IS NULL OR
    (lower(custom_domain)=custom_domain AND custom_domain NOT LIKE '%.test' AND custom_domain LIKE '%.%')),
  ADD CONSTRAINT verified_domain CHECK (NOT domain_verified OR (custom_domain IS NOT NULL AND txt_value IS NULL));
-- Pending challenges cannot squat on another company's domain.
CREATE UNIQUE INDEX verified_domains ON tenants(custom_domain) WHERE domain_verified;
ALTER TABLE accounts ADD COLUMN company_id text REFERENCES tenants(id),
  ADD COLUMN archived boolean NOT NULL DEFAULT false,
  ADD COLUMN temporary_until timestamptz,
  ADD COLUMN totp_secret text, ADD COLUMN totp_last bigint;
ALTER TABLE members ADD COLUMN is_owner boolean NOT NULL DEFAULT false;
ALTER TABLE members DROP CONSTRAINT members_status_check,
  ADD CHECK (status IN ('active','suspended','departed'));

-- Keep original identifiers on inactive unassigned sign-ups without reserving future employee IDs.
UPDATE accounts SET archived=true WHERE surface='app' AND NOT EXISTS
  (SELECT FROM members WHERE account_id=accounts.id);
ALTER TABLE accounts DROP CONSTRAINT accounts_surface_email_key;
CREATE UNIQUE INDEX active_logins ON accounts(surface,email) WHERE NOT archived;

-- An ambiguous customer must be reviewed by its operator before conversion.
DO $managed$
DECLARE
  membership record;
  target_account text;
BEGIN
  IF EXISTS (SELECT t.id FROM tenants t LEFT JOIN members m ON m.tenant_id=t.id
    AND m.status='active' AND m.roles->>'admin'='true' GROUP BY t.id HAVING count(m.id)<>1)
    THEN RAISE EXCEPTION 'Resolve missing or ambiguous company owner before migration'; END IF;
  UPDATE members SET is_owner=true WHERE status='active' AND roles->>'admin'='true';
  FOR membership IN
    SELECT m.id,m.tenant_id,m.account_id,m.display_name,t.domain,
      lower(split_part(a.email,'@',1)) AS username,
      row_number() OVER (PARTITION BY m.account_id ORDER BY m.is_owner DESC, m.status='active' DESC,m.tenant_id) AS ordinal
    FROM members m JOIN accounts a ON a.id=m.account_id JOIN tenants t ON t.id=m.tenant_id
  LOOP
    IF membership.ordinal=1 THEN
      UPDATE accounts SET company_id=membership.tenant_id,email=membership.username||'@'||membership.domain
        WHERE id=membership.account_id AND surface='app';
    ELSE
      -- The second company must reissue a password. Never copy credentials between customers.
      INSERT INTO accounts(email,display_name,password_hash,surface,company_id,temporary_until)
        VALUES(membership.username||'@'||membership.domain,membership.display_name,'!reissue','app',membership.tenant_id,now())
        RETURNING id INTO target_account;
      UPDATE members SET account_id=target_account WHERE id=membership.id;
    END IF;
  END LOOP;
END $managed$;
ALTER TABLE accounts ADD CONSTRAINT account_binding CHECK
   ((surface='platform' AND company_id IS NULL AND NOT archived)
    OR (surface='app' AND archived=(company_id IS NULL))),
  ADD UNIQUE(company_id,id), ADD CHECK (email=lower(email));
ALTER TABLE members ADD UNIQUE(account_id),
  ADD FOREIGN KEY(tenant_id,account_id) REFERENCES accounts(company_id,id),
  ADD CONSTRAINT active_owner CHECK (NOT is_owner OR
    (status='active' AND (roles->'admin') IS NOT DISTINCT FROM 'true'::jsonb)),
  ADD COLUMN owner_tenant text GENERATED ALWAYS AS
    (CASE WHEN is_owner THEN tenant_id END) STORED UNIQUE;
-- A company needs exactly one active admin designated as owner at commit, even after a transfer.
ALTER TABLE tenants ADD CONSTRAINT company_has_owner FOREIGN KEY(id) REFERENCES members(owner_tenant)
  DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE accounts ADD CONSTRAINT account_has_member FOREIGN KEY(company_id,id)
  REFERENCES members(tenant_id,account_id) DEFERRABLE INITIALLY DEFERRED;
-- Keep historical, already-issued domains usable. A new app ID must match a verified domain.
CREATE FUNCTION check_login_domain() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.surface='app' AND NOT NEW.archived AND NOT EXISTS(
    SELECT FROM tenants WHERE id=NEW.company_id AND split_part(NEW.email,'@',2) IN
      (domain,CASE WHEN domain_verified THEN custom_domain END)
      AND NEW.email ~ '^[a-z0-9][a-z0-9._-]{0,47}@[^@]+$'
      AND NEW.email NOT LIKE '%..%' AND NEW.email NOT LIKE '%.@%')
  THEN RAISE EXCEPTION 'Invalid company login' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION check_login_domain() FROM PUBLIC;
CREATE TRIGGER match_login_domain BEFORE INSERT OR UPDATE OF company_id,email,archived,surface ON accounts
  FOR EACH ROW EXECUTE FUNCTION check_login_domain();
