-- Room notices are a copy of the text, kept apart from messages: editing or
-- deleting the source message, or joining the room later, never changes them.
-- A room has at most one current notice (ended_at IS NULL). Posting a new one
-- or taking it down ends it; ended notices stay readable as past notices.
CREATE TABLE room_notices (
  tenant_id text NOT NULL,
  id text NOT NULL DEFAULT gen_random_uuid()::text,
  room_id text NOT NULL,
  body text NOT NULL CHECK (btrim(body) <> '' AND char_length(body) <= 1000),
  posted_by text NOT NULL,
  posted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  edited_by text,
  edited_at timestamptz,
  ended_by text,
  ended_at timestamptz,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, room_id) REFERENCES rooms(tenant_id, id),
  FOREIGN KEY (tenant_id, posted_by) REFERENCES members(tenant_id, id),
  FOREIGN KEY (tenant_id, edited_by) REFERENCES members(tenant_id, id),
  FOREIGN KEY (tenant_id, ended_by) REFERENCES members(tenant_id, id),
  CHECK ((edited_by IS NULL) = (edited_at IS NULL)),
  CHECK ((ended_by IS NULL) = (ended_at IS NULL))
);
CREATE UNIQUE INDEX room_notices_current ON room_notices (tenant_id, room_id) WHERE ended_at IS NULL;
CREATE INDEX room_notices_past ON room_notices (tenant_id, room_id, posted_at DESC, id DESC);
SELECT secure_table('room_notices');

-- Posting, editing and taking down a notice leave a system line in the room.
-- The kinds from 026 and 028 stay.
ALTER TABLE messages DROP CONSTRAINT IF EXISTS messages_kind_check;
ALTER TABLE messages ADD CONSTRAINT messages_kind_check
  CHECK (kind IN ('text', 'invite', 'leave', 'rename', 'notice'));
