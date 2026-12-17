-- Senders may correct the text of their own messages. Only the latest text is kept;
-- edited_at marks the change for every participant without retaining earlier text.
ALTER TABLE messages ADD COLUMN edited_at timestamptz;

-- Count edits in the room history version so open rooms reconcile the changed row.
DROP TRIGGER room_message_edits ON messages;
CREATE TRIGGER room_message_edits AFTER UPDATE OF deleted_at, file_ids, edited_at ON messages
FOR EACH ROW WHEN (
  OLD.deleted_at IS DISTINCT FROM NEW.deleted_at OR OLD.file_ids IS DISTINCT FROM NEW.file_ids
  OR OLD.edited_at IS DISTINCT FROM NEW.edited_at
) EXECUTE FUNCTION bump_room_message_edits();
