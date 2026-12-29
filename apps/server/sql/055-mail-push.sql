-- New mail as a push. The mailbox already shows what is unread, so these notices never appear in the list of
-- notices. A row is only written for a member with a device that asked for mail, and it holds no text or sender.
ALTER TABLE notices DROP CONSTRAINT notices_kind_check, DROP CONSTRAINT notices_category_check,
  ADD CONSTRAINT notices_kind_check CHECK (kind IN
    ('message','task','calendar','approval','policy','correction','mail')),
  ADD CONSTRAINT notices_category_check CHECK (category IN
    ('direct','group','assigned','team','approvalRequest','approvalResult','attendance','calendar','due','policy','mail')),
  ADD CONSTRAINT notices_mail CHECK ((kind='mail') = (category IS NOT DISTINCT FROM 'mail'));
-- Mail is on by default. A device that still has exactly the old defaults follows; a chosen selection stays.
-- FORCE is lifted for this statement only: the migration role owns the table but has no tenant setting.
ALTER TABLE notification_devices NO FORCE ROW LEVEL SECURITY;
UPDATE notification_devices SET enabled_types=enabled_types || '{mail}'::text[]
 WHERE enabled_types @> '{direct,assigned,approvalRequest,attendance}'::text[]
   AND enabled_types <@ '{direct,assigned,approvalRequest,attendance}'::text[];
ALTER TABLE notification_devices FORCE ROW LEVEL SECURITY;
-- Rollback: keep the constraints. Before starting the server from 054, lift FORCE on both tables as above, run
-- DELETE FROM notices WHERE kind='mail'; UPDATE notification_devices SET enabled_types=array_remove(enabled_types,'mail');
-- and force both again.
