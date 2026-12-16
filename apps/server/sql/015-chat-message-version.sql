-- Existing histories form the starting snapshot. Count changes to saved
-- messages separately from the last sequence and members' read positions.
ALTER TABLE rooms ADD COLUMN message_edits integer NOT NULL DEFAULT 0 CHECK (message_edits >= 0);

CREATE FUNCTION bump_room_message_edits() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  UPDATE rooms SET message_edits=message_edits+1
  WHERE tenant_id=NEW.tenant_id AND id=NEW.room_id;
  RETURN NEW;
END;
$$;

-- Also covers attachment uploads and deletes from an older server during an upgrade.
CREATE TRIGGER room_message_edits AFTER UPDATE OF deleted_at, file_ids ON messages
FOR EACH ROW WHEN (
  OLD.deleted_at IS DISTINCT FROM NEW.deleted_at OR OLD.file_ids IS DISTINCT FROM NEW.file_ids
) EXECUTE FUNCTION bump_room_message_edits();
