-- When a task was finished. The board leaves out what was finished long ago, and the list shows the day.
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS done_at timestamptz;
-- A trigger, because the server from 060 runs beside the new one during a release and knows nothing of this column.
CREATE FUNCTION remember_task_done() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.done_at := CASE WHEN NEW.status='done' THEN coalesce(NEW.done_at,now()) END;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION remember_task_done() FROM PUBLIC;
CREATE TRIGGER remember_task_done BEFORE INSERT OR UPDATE OF status ON tasks
  FOR EACH ROW EXECUTE FUNCTION remember_task_done();
-- Nobody noted the day until now. The last edit is the closest to it, and without one the count starts today.
-- FORCE is lifted for this statement only: the migration role owns the table but has no tenant setting.
ALTER TABLE tasks NO FORCE ROW LEVEL SECURITY;
UPDATE tasks SET done_at=coalesce(updated_at,now()) WHERE status='done';
ALTER TABLE tasks FORCE ROW LEVEL SECURITY;
-- Rollback: keep the column and the trigger. The server from 060 works with them and does not read them.
