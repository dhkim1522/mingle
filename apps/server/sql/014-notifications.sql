-- Additive. Existing notices retain their history and use the legacy kind mapping.
ALTER TABLE notices ADD COLUMN category text CHECK(category IN
  ('direct','group','assigned','team','approvalRequest','approvalResult','attendance','calendar','due','policy')),
  ADD COLUMN reminder_date date;
CREATE UNIQUE INDEX one_due_reminder ON notices(tenant_id,member_id,target_id,reminder_date)
  WHERE category='due';

-- Account-wide list preferences never store message contents or device secrets.
CREATE TABLE notification_preferences (
  tenant_id text NOT NULL, member_id text NOT NULL, muted text[] NOT NULL,
  PRIMARY KEY (tenant_id,member_id),
  FOREIGN KEY (tenant_id,member_id) REFERENCES members(tenant_id,id)
);
SELECT secure_table('notification_preferences');
CREATE TABLE notification_devices (
  tenant_id text NOT NULL, member_id text NOT NULL, device_id text NOT NULL,
  options jsonb NOT NULL, enabled_types text[] NOT NULL,
  PRIMARY KEY (tenant_id,member_id,device_id),
  FOREIGN KEY (tenant_id,member_id) REFERENCES notification_preferences(tenant_id,member_id)
);
SELECT secure_table('notification_devices');

-- Rotating/logging out of the session also removes its endpoint and queued work.
CREATE TABLE push_subscriptions (
  tenant_id text NOT NULL, member_id text NOT NULL, device_id text NOT NULL,
  session_digest text NOT NULL REFERENCES sessions(digest) ON DELETE CASCADE,
  registration jsonb NOT NULL,
  PRIMARY KEY (tenant_id,member_id,device_id),
  FOREIGN KEY (tenant_id,member_id,device_id)
    REFERENCES notification_devices(tenant_id,member_id,device_id)
);
CREATE INDEX push_session ON push_subscriptions(session_digest);
CREATE TABLE push_deliveries (
  tenant_id text NOT NULL, member_id text NOT NULL, device_id text NOT NULL,
  id text NOT NULL DEFAULT gen_random_uuid()::text, notice_id text NOT NULL,
  attempts integer NOT NULL DEFAULT 0, next_at timestamptz DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL DEFAULT clock_timestamp()+interval '15 minutes',
  PRIMARY KEY (tenant_id,id),
  UNIQUE (tenant_id,notice_id,device_id),
  FOREIGN KEY (tenant_id,notice_id) REFERENCES notices(tenant_id,id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id,member_id,device_id)
    REFERENCES push_subscriptions(tenant_id,member_id,device_id) ON DELETE CASCADE
);
SELECT secure_table('push_subscriptions');
SELECT secure_table('push_deliveries');
CREATE INDEX push_pending ON push_deliveries(tenant_id,next_at) WHERE next_at IS NOT NULL;
CREATE INDEX push_expires ON push_deliveries(tenant_id,expires_at);

-- Transactional outbox. No network operation occurs in the business transaction.
CREATE FUNCTION queue_notification() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO push_deliveries(tenant_id,member_id,device_id,notice_id)
  SELECT s.tenant_id,s.member_id,s.device_id,NEW.id FROM push_subscriptions s
    JOIN notification_devices d USING(tenant_id,member_id,device_id)
    JOIN notification_preferences p USING(tenant_id,member_id)
   WHERE s.tenant_id=NEW.tenant_id AND s.member_id=NEW.member_id
     AND NEW.category=ANY(d.enabled_types) AND NOT NEW.category=ANY(p.muted);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION queue_notification() FROM PUBLIC;
CREATE TRIGGER enqueue_notification AFTER INSERT ON notices FOR EACH ROW
  WHEN (NEW.category IS NOT NULL AND NEW.category<>'policy') EXECUTE FUNCTION queue_notification();
