-- One notice per room. The text is read from the message itself, so an edit
-- shows in the notice and deleting the message clears it. Members who joined
-- later may read this one message; no other earlier history is exposed.
ALTER TABLE rooms
  ADD COLUMN notice_seq integer,
  ADD COLUMN notice_by text,
  ADD COLUMN notice_at timestamptz,
  ADD CONSTRAINT room_notice_message FOREIGN KEY (tenant_id, id, notice_seq)
    REFERENCES messages (tenant_id, room_id, seq),
  ADD CONSTRAINT room_notice_setter FOREIGN KEY (tenant_id, notice_by) REFERENCES members (tenant_id, id),
  ADD CONSTRAINT room_notice_complete CHECK (
    (notice_seq IS NULL) = (notice_by IS NULL) AND (notice_seq IS NULL) = (notice_at IS NULL)
  );

-- System lines share the room sequence. They are not searchable, quotable,
-- forwardable, editable, deletable or convertible to tasks. The kinds of the
-- participant invitation (026, merged first: it adds the column without
-- IF NOT EXISTS) and the later room menu change are listed so the constraint
-- holds whichever of this and the room menu change is applied first.
ALTER TABLE messages ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'text';
ALTER TABLE messages DROP CONSTRAINT IF EXISTS messages_kind_check;
ALTER TABLE messages ADD CONSTRAINT messages_kind_check CHECK (kind IN ('text', 'invite', 'notice', 'leave', 'rename'));

-- A forwarded copy records only that it was forwarded, never where it came
-- from: the source room may be invisible to the recipients.
ALTER TABLE messages
  ADD COLUMN forwarded boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT message_forward_text CHECK (NOT forwarded OR kind = 'text');
