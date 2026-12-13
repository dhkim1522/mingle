-- Store only the pointer. Reading a reply resolves the original with the reader's current access.
ALTER TABLE messages
  ADD COLUMN reply_seq integer,
  ADD CONSTRAINT message_reply_earlier CHECK (reply_seq > 0 AND reply_seq < seq),
  ADD CONSTRAINT message_reply_in_room FOREIGN KEY (tenant_id, room_id, reply_seq)
    REFERENCES messages (tenant_id, room_id, seq);

-- Search pages are ordered by send time, with a deterministic tie breaker.
CREATE INDEX messages_recent ON messages (tenant_id, created_at DESC, id DESC)
  WHERE deleted_at IS NULL;
