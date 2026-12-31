-- A device whose registration is just being deleted (settings saved, signed out, or gone) gets no push. Before,
-- the save that wrote the notice waited for that deletion and was then refused, though it was somebody else's.
CREATE OR REPLACE FUNCTION queue_notification() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO push_deliveries(tenant_id,member_id,device_id,notice_id)
  SELECT s.tenant_id,s.member_id,s.device_id,NEW.id FROM push_subscriptions s
    JOIN notification_devices d USING(tenant_id,member_id,device_id)
    JOIN notification_preferences p USING(tenant_id,member_id)
   WHERE s.tenant_id=NEW.tenant_id AND s.member_id=NEW.member_id
     AND (NEW.mention OR (NEW.category=ANY(d.enabled_types) AND NOT NEW.category=ANY(p.muted)))
   ORDER BY s.device_id FOR KEY SHARE OF s SKIP LOCKED;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION queue_notification() FROM PUBLIC;
-- Rollback: keep it. The server before this file works with it.
