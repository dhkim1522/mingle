-- Files and folders. `space` says whose they are: 'my:<member>' is one member's own drive.
-- A child always sits in its parent's space, so moving a folder can never leave part of it readable
-- by the people it was moved away from. The bytes are in the object store under the row's id.
CREATE TABLE drive_items (
  tenant_id text NOT NULL, id text NOT NULL DEFAULT gen_random_uuid()::text,
  space text NOT NULL, owner_id text NOT NULL, parent_id text,
  kind text NOT NULL CHECK (kind IN ('folder','file')),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 180),
  bytes integer, digest text,
  created_by text NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  version integer NOT NULL DEFAULT 1 CHECK (version>0),
  -- What was deleted together carries the id of the item the person deleted.
  trash_id text, trashed_at timestamptz, trashed_by text,
  PRIMARY KEY (tenant_id,id), UNIQUE (tenant_id,id,space),
  FOREIGN KEY (tenant_id,parent_id,space) REFERENCES drive_items(tenant_id,id,space),
  FOREIGN KEY (tenant_id,owner_id) REFERENCES members(tenant_id,id),
  FOREIGN KEY (tenant_id,created_by) REFERENCES members(tenant_id,id),
  FOREIGN KEY (tenant_id,trashed_by) REFERENCES members(tenant_id,id),
  CONSTRAINT drive_space CHECK (space='my:'||owner_id),
  CONSTRAINT drive_parent CHECK (parent_id<>id),
  CONSTRAINT drive_file CHECK (CASE kind WHEN 'file' THEN bytes BETWEEN 1 AND 20971520 AND bytes IS NOT NULL
    AND digest IS NOT NULL ELSE bytes IS NULL AND digest IS NULL END),
  CONSTRAINT drive_trash CHECK (num_nulls(trash_id,trashed_at,trashed_by) IN (0,3))
);
-- Two uploads at once can not end with the same name in one folder.
CREATE UNIQUE INDEX drive_names ON drive_items(tenant_id,space,coalesce(parent_id,''),lower(name))
  WHERE trash_id IS NULL;
CREATE INDEX drive_children ON drive_items(tenant_id,parent_id);
CREATE INDEX drive_trashed ON drive_items(tenant_id,trash_id) WHERE trash_id IS NOT NULL;
-- A small copy of an image for the card view. The original is never sent for it.
CREATE TABLE drive_previews (
  tenant_id text NOT NULL, item_id text NOT NULL,
  content bytea NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 262144),
  PRIMARY KEY (tenant_id,item_id),
  FOREIGN KEY (tenant_id,item_id) REFERENCES drive_items(tenant_id,id) ON DELETE CASCADE
);
-- Objects whose row was deleted for good. Written with the deletion, so a stored file is only ever
-- removed after its row is gone, and a failed removal is tried again.
CREATE TABLE drive_purges (
  tenant_id text NOT NULL, id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id,id), FOREIGN KEY (tenant_id) REFERENCES tenants(id)
);
SELECT secure_table('drive_items');
SELECT secure_table('drive_previews');
SELECT secure_table('drive_purges');
REVOKE ALL ON drive_items,drive_previews,drive_purges FROM PUBLIC;
-- 100 GB for each company until its operator agrees on another size. Trash counts too.
ALTER TABLE tenants ADD COLUMN drive_limit bigint NOT NULL DEFAULT 107374182400 CHECK (drive_limit>0);
-- Rollback: keep the tables and the column. A server from 046 ignores them; its files stay stored.
