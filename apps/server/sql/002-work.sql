-- Every object and relationship is scoped to a company, even when IDs are UUIDs.
CREATE TABLE rooms (
  tenant_id text NOT NULL REFERENCES tenants(id),
  id text NOT NULL DEFAULT gen_random_uuid()::text,
  kind text NOT NULL CHECK (kind IN ('direct', 'group')),
  name text,
  low_id text,
  high_id text,
  last_seq integer NOT NULL DEFAULT 0 CHECK (last_seq >= 0),
  version integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, low_id) REFERENCES members(tenant_id, id),
  FOREIGN KEY (tenant_id, high_id) REFERENCES members(tenant_id, id),
  UNIQUE (tenant_id, low_id, high_id),
  CHECK ((kind = 'direct' AND name IS NULL AND low_id IS NOT NULL AND high_id IS NOT NULL
            AND low_id COLLATE "C" < high_id COLLATE "C")
      OR (kind = 'group' AND name IS NOT NULL AND btrim(name) <> '' AND low_id IS NULL AND high_id IS NULL))
);
SELECT secure_table('rooms');

CREATE TABLE room_members (
  tenant_id text NOT NULL,
  room_id text NOT NULL,
  member_id text NOT NULL,
  first_seq integer NOT NULL DEFAULT 1 CHECK (first_seq >= 1),
  read_seq integer NOT NULL DEFAULT 0 CHECK (read_seq >= 0),
  PRIMARY KEY (tenant_id, room_id, member_id),
  FOREIGN KEY (tenant_id, room_id) REFERENCES rooms(tenant_id, id),
  FOREIGN KEY (tenant_id, member_id) REFERENCES members(tenant_id, id)
);
CREATE INDEX room_members_by_member ON room_members (tenant_id, member_id, room_id);
SELECT secure_table('room_members');

CREATE TABLE messages (
  tenant_id text NOT NULL,
  id text NOT NULL DEFAULT gen_random_uuid()::text,
  room_id text NOT NULL,
  seq integer NOT NULL CHECK (seq > 0),
  sender_id text NOT NULL,
  client_message_id text NOT NULL,
  body text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  deleted_at timestamptz,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, room_id) REFERENCES rooms(tenant_id, id),
  FOREIGN KEY (tenant_id, sender_id) REFERENCES members(tenant_id, id),
  UNIQUE (tenant_id, room_id, seq),
  UNIQUE (tenant_id, room_id, sender_id, client_message_id),
  CHECK ((body IS NULL) = (deleted_at IS NOT NULL) AND (body IS NULL OR btrim(body) <> ''))
);
SELECT secure_table('messages');

CREATE TABLE projects (
  tenant_id text NOT NULL,
  id text NOT NULL DEFAULT gen_random_uuid()::text,
  team_id text NOT NULL,
  name text NOT NULL CHECK (btrim(name) <> ''),
  created_by text NOT NULL,
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, team_id, id),
  FOREIGN KEY (tenant_id, team_id) REFERENCES teams(tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES members(tenant_id, id)
);
SELECT secure_table('projects');

CREATE TABLE tasks (
  tenant_id text NOT NULL,
  id text NOT NULL DEFAULT gen_random_uuid()::text,
  team_id text NOT NULL,
  created_by text NOT NULL,
  project_id text,
  assignee_id text,
  title text NOT NULL CHECK (btrim(title) <> ''),
  description text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'doing', 'done')),
  rank numeric NOT NULL CHECK (rank > 0),
  start_on date,
  due_on date,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, team_id) REFERENCES teams(tenant_id, id),
  FOREIGN KEY (tenant_id, team_id, project_id) REFERENCES projects(tenant_id, team_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES members(tenant_id, id),
  FOREIGN KEY (tenant_id, assignee_id) REFERENCES members(tenant_id, id),
  UNIQUE (tenant_id, team_id, status, rank),
  CHECK (start_on IS NULL OR (due_on IS NOT NULL AND start_on <= due_on))
);
CREATE INDEX tasks_by_due_date ON tasks (tenant_id, team_id, due_on) WHERE due_on IS NOT NULL;
SELECT secure_table('tasks');

CREATE TABLE task_sources (
  tenant_id text NOT NULL,
  task_id text NOT NULL,
  message_id text NOT NULL,
  PRIMARY KEY (tenant_id, task_id),
  FOREIGN KEY (tenant_id, task_id) REFERENCES tasks(tenant_id, id),
  FOREIGN KEY (tenant_id, message_id) REFERENCES messages(tenant_id, id)
);
CREATE INDEX task_sources_by_message ON task_sources (tenant_id, message_id);
SELECT secure_table('task_sources');

CREATE TABLE events (
  tenant_id text NOT NULL,
  id text NOT NULL DEFAULT gen_random_uuid()::text,
  team_id text NOT NULL,
  created_by text NOT NULL,
  title text NOT NULL CHECK (btrim(title) <> ''),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  time_zone text NOT NULL CHECK (btrim(time_zone) <> ''),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, team_id) REFERENCES teams(tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES members(tenant_id, id),
  CHECK (starts_at < ends_at)
);
CREATE INDEX events_by_team ON events (tenant_id, team_id, starts_at, ends_at);
SELECT secure_table('events');
