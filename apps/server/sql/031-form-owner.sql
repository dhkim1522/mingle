-- One approval form owner per company. Without a row the top administrator owns the forms, so existing
-- companies need no data and a transfer of the top administrator role is followed by itself.
CREATE TABLE approval_form_owners (
  tenant_id text PRIMARY KEY REFERENCES tenants(id),
  member_id text NOT NULL,
  FOREIGN KEY (tenant_id,member_id) REFERENCES members(tenant_id,id)
);
SELECT secure_table('approval_form_owners');

-- Leaving, a suspension, losing the administrator role or becoming the top administrator ends the
-- appointment in the same transaction. It does not come back when the person returns.
CREATE FUNCTION end_form_owner() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM approval_form_owners WHERE tenant_id=NEW.tenant_id AND member_id=NEW.id;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION end_form_owner() FROM PUBLIC;
CREATE TRIGGER member_form_owner AFTER UPDATE OF status,roles,is_owner ON members
 FOR EACH ROW WHEN (NEW.is_owner OR NEW.status<>'active' OR NEW.roles->>'admin' IS DISTINCT FROM 'true')
 EXECUTE FUNCTION end_form_owner();

-- Rollback: the previous server ignores this table and lets every administrator edit forms again.
--   DROP TRIGGER member_form_owner ON members; DROP FUNCTION end_form_owner(); DROP TABLE approval_form_owners;
