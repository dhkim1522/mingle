-- Member groups: admin-managed lists independent of the team tree.
-- Groups carry no role, calendar, task or HR scope meaning; they only label people.
-- Rollback: DROP TABLE group_members; DROP TABLE member_groups;
CREATE TABLE member_groups (
  tenant_id text NOT NULL REFERENCES tenants(id), id text NOT NULL DEFAULT gen_random_uuid()::text,
  name text NOT NULL, description text, leader_id text, version integer NOT NULL DEFAULT 1,
  PRIMARY KEY (tenant_id,id), FOREIGN KEY (tenant_id,leader_id) REFERENCES members(tenant_id,id)
);
SELECT secure_table('member_groups');
CREATE UNIQUE INDEX member_group_names ON member_groups(tenant_id,lower(name));
CREATE TABLE group_members (
  tenant_id text NOT NULL, group_id text NOT NULL, member_id text NOT NULL,
  PRIMARY KEY (tenant_id,group_id,member_id),
  FOREIGN KEY (tenant_id,group_id) REFERENCES member_groups(tenant_id,id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id,member_id) REFERENCES members(tenant_id,id)
);
SELECT secure_table('group_members');
CREATE INDEX group_members_member ON group_members(tenant_id,member_id);
