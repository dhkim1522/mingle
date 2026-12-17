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
