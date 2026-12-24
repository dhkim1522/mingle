-- Company admins choose the order of organizations under the same parent.
-- NULL means nobody has set an order there yet, and those rows keep the name order they have today,
-- so no existing row is rewritten.
ALTER TABLE teams ADD COLUMN IF NOT EXISTS position integer
  CONSTRAINT teams_position CHECK (position > 0);

-- Rollback: older servers ignore this column and list by name. Keep it so the chosen order survives.
