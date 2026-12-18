-- Invited participants start reading from the invitation notice. Existing
-- members keep a NULL join time, so their whole history stays visible.
ALTER TABLE room_members
  ADD COLUMN joined_at timestamptz,
  ADD COLUMN invited_by text,
  ADD CONSTRAINT room_member_inviter FOREIGN KEY (tenant_id, invited_by) REFERENCES members (tenant_id, id),
  ADD CONSTRAINT room_member_invited CHECK ((joined_at IS NULL) = (invited_by IS NULL));

-- System notices share the room sequence so the join point is a message.
-- They are not searchable, quotable, deletable or convertible to tasks.
ALTER TABLE messages
  ADD COLUMN kind text NOT NULL DEFAULT 'text' CHECK (kind IN ('text', 'invite')),
  ADD COLUMN invited_ids text[],
  ADD CONSTRAINT message_invite_targets CHECK (
    (kind = 'invite') = (invited_ids IS NOT NULL AND cardinality(invited_ids) > 0)
  );
