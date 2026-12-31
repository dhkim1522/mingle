-- Whether the account was ever signed in to. temporary_until only says that a password waits to be replaced,
-- which is also true after a new one was issued to someone who has worked here for years.
ALTER TABLE accounts ADD COLUMN signed_in boolean NOT NULL DEFAULT false;
-- Replacing the temporary password is the first sign-in. The server from 057, which runs beside the new one
-- during a release and knows nothing of this column, does it by clearing temporary_until. Nothing sets it back.
CREATE FUNCTION remember_sign_in() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.signed_in := true;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION remember_sign_in() FROM PUBLIC;
CREATE TRIGGER remember_sign_in BEFORE INSERT OR UPDATE OF temporary_until ON accounts
  FOR EACH ROW WHEN (NEW.temporary_until IS NULL) EXECUTE FUNCTION remember_sign_in();
-- FORCE is lifted for this statement only: the migration role owns the tables but has no tenant setting.
ALTER TABLE members NO FORCE ROW LEVEL SECURITY;
ALTER TABLE messages NO FORCE ROW LEVEL SECURITY;
ALTER TABLE audit NO FORCE ROW LEVEL SECURITY;
-- An account that waits for a password now was used before if its member ever did something or wrote a message.
-- Without such a trace it stays as it was treated until now, and the next sign-in settles it.
UPDATE accounts a SET signed_in=true WHERE a.temporary_until IS NULL OR EXISTS (
  SELECT 1 FROM members m WHERE m.account_id=a.id AND (
    EXISTS (SELECT 1 FROM audit x WHERE x.tenant_id=m.tenant_id AND x.actor_type='member' AND x.actor_id=m.id)
    OR EXISTS (SELECT 1 FROM messages x WHERE x.tenant_id=m.tenant_id AND x.sender_id=m.id)));
ALTER TABLE members FORCE ROW LEVEL SECURITY;
ALTER TABLE messages FORCE ROW LEVEL SECURITY;
ALTER TABLE audit FORCE ROW LEVEL SECURITY;
-- Rollback: keep the column and the trigger. The server from 057 works with them and does not read them.
