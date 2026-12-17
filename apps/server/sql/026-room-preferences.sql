-- Group rooms may go without a name. The list then shows the other
-- participants and follows membership changes; a chosen name stays fixed.
DO $$
DECLARE shape text;
BEGIN
  SELECT conname INTO shape FROM pg_constraint
   WHERE conrelid = 'rooms'::regclass AND contype = 'c'
     AND pg_get_constraintdef(oid) LIKE '%low_id IS NOT NULL%';
  IF shape IS NOT NULL THEN
    EXECUTE format('ALTER TABLE rooms DROP CONSTRAINT %I', shape);
  END IF;
END $$;
ALTER TABLE rooms
  ADD CONSTRAINT room_shape CHECK (
    (kind = 'direct' AND name IS NULL AND low_id IS NOT NULL AND high_id IS NOT NULL
       AND low_id COLLATE "C" < high_id COLLATE "C")
    OR (kind = 'group' AND (name IS NULL OR btrim(name) <> '') AND low_id IS NULL AND high_id IS NULL)
  ),
  -- Renames compare this counter, not the busy room version that reads and sends advance.
  ADD COLUMN name_version integer NOT NULL DEFAULT 0 CHECK (name_version >= 0);

-- Personal settings. Nobody else sees them. hidden_seq hides a direct room the
-- member left until a message after that sequence arrives.
ALTER TABLE room_members
  ADD COLUMN pinned_at timestamptz,
  ADD COLUMN alerts text NOT NULL DEFAULT 'all' CHECK (alerts IN ('all', 'mentions', 'off')),
  ADD COLUMN hidden_seq integer CHECK (hidden_seq >= 0);

-- System lines share the room sequence. They are not searchable, quotable,
-- editable, deletable or convertible to tasks. The kinds of the participant
-- invitation and notice changes are listed so the constraint composes with them.
ALTER TABLE messages ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'text';
ALTER TABLE messages DROP CONSTRAINT IF EXISTS messages_kind_check;
ALTER TABLE messages ADD CONSTRAINT messages_kind_check
  CHECK (kind IN ('text', 'invite', 'notice', 'leave', 'rename'));

-- Mentions are resolved on the server against the room's participants at the
-- time of sending or editing. A row names one person; mention_all calls every
-- participant of a group room. Deleting the message removes the @ marker
-- because the unread query skips deleted messages.
ALTER TABLE messages ADD COLUMN mention_all boolean NOT NULL DEFAULT false;
CREATE TABLE message_mentions (
  tenant_id text NOT NULL,
  message_id text NOT NULL,
  room_id text NOT NULL,
  member_id text NOT NULL,
  PRIMARY KEY (tenant_id, message_id, member_id),
  FOREIGN KEY (tenant_id, message_id) REFERENCES messages(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, member_id) REFERENCES members(tenant_id, id)
);
CREATE INDEX message_mentions_member ON message_mentions(tenant_id, member_id, room_id);
SELECT secure_table('message_mentions');
-- A mention notice reads "○○님이 회원님을 멘션했어요" instead of a new message.
ALTER TABLE notices ADD COLUMN mention boolean NOT NULL DEFAULT false;

-- A room that allows alerts calls a mentioned member even when the group chat
-- type is off in settings. Plain messages still need both switches on.
CREATE OR REPLACE FUNCTION queue_notification() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO push_deliveries(tenant_id,member_id,device_id,notice_id)
  SELECT s.tenant_id,s.member_id,s.device_id,NEW.id FROM push_subscriptions s
    JOIN notification_devices d USING(tenant_id,member_id,device_id)
    JOIN notification_preferences p USING(tenant_id,member_id)
   WHERE s.tenant_id=NEW.tenant_id AND s.member_id=NEW.member_id
     AND (NEW.mention OR (NEW.category=ANY(d.enabled_types) AND NOT NEW.category=ANY(p.muted)));
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION queue_notification() FROM PUBLIC;
