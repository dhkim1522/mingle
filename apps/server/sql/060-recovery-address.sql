-- The administrator who issued an account chose its first personal address. Reset links of an account with
-- administrator or HR rights must not go there, so only an address its member registered stays. From now on the
-- server does the same when it gives these rights. The trigger from 013 withdraws a link already sent.
-- FORCE is lifted for this statement only: the migration role owns the table but has no tenant setting.
ALTER TABLE members NO FORCE ROW LEVEL SECURITY;
UPDATE accounts a SET personal_email=NULL FROM members m
  WHERE m.tenant_id=a.company_id AND m.account_id=a.id AND a.personal_email IS NOT NULL AND NOT a.personal_email_self
    AND (coalesce((m.roles->>'admin')::boolean,false) OR coalesce((m.roles->>'hrAll')::boolean,false)
      OR coalesce(jsonb_array_length(m.roles->'hrTeamIds'),0)>0);
ALTER TABLE members FORCE ROW LEVEL SECURITY;
-- Rollback: nothing to undo. The server from 059 works with it, and the address can be registered again.
