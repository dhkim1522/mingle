-- Per-account single-flight delivery. A nonce alone cannot redeem a link.
ALTER TABLE accounts
  ADD COLUMN personal_email text CHECK (personal_email IS NULL OR
    (surface='app' AND length(personal_email) BETWEEN 3 AND 254)),
  ADD COLUMN link_nonce uuid,
  ADD COLUMN link_expires timestamptz,
  ADD COLUMN link_requested timestamptz,
  ADD COLUMN mail_due timestamptz,
  ADD CONSTRAINT link_account CHECK (link_nonce IS NULL OR
    (personal_email IS NOT NULL AND link_expires IS NOT NULL AND link_requested IS NOT NULL));
CREATE UNIQUE INDEX account_link_nonce ON accounts(link_nonce) WHERE link_nonce IS NOT NULL;
CREATE INDEX password_mail_queue ON accounts(mail_due) WHERE mail_due IS NOT NULL;

-- Invalidate even when changes happen outside the link handler.
CREATE FUNCTION revoke_password_link() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.link_nonce=NULL;
  NEW.mail_due=NULL;
  NEW.link_expires=NULL;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION revoke_password_link() FROM PUBLIC;
CREATE TRIGGER revoke_password_link BEFORE UPDATE OF password_hash,personal_email,archived,email ON accounts
 FOR EACH ROW EXECUTE FUNCTION revoke_password_link();
CREATE FUNCTION revoke_member_links() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME='tenants' THEN
    UPDATE accounts SET link_nonce=NULL,mail_due=NULL WHERE company_id=NEW.id AND link_nonce IS NOT NULL;
  ELSE
    UPDATE accounts SET link_nonce=NULL,mail_due=NULL WHERE company_id=NEW.tenant_id AND id=NEW.account_id AND link_nonce IS NOT NULL;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION revoke_member_links() FROM PUBLIC;
CREATE TRIGGER tenant_links AFTER UPDATE OF state ON tenants
 FOR EACH ROW WHEN (NEW.state <> OLD.state) EXECUTE FUNCTION revoke_member_links();
CREATE TRIGGER member_links AFTER UPDATE OF status,is_owner ON members
 FOR EACH ROW WHEN (NEW.status <> OLD.status OR NEW.is_owner <> OLD.is_owner) EXECUTE FUNCTION revoke_member_links();
