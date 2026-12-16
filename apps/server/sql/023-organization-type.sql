-- Keep the previous calendar icons once at upgrade. Later edits never infer a type.
ALTER TABLE teams ADD COLUMN organization_type text NOT NULL DEFAULT 'team'
  CONSTRAINT teams_organization_type CHECK (organization_type IN ('division', 'team'));

UPDATE teams AS parent SET organization_type='division'
 WHERE right(parent.name, 2)='본부' OR EXISTS (
   SELECT 1 FROM teams AS child
    WHERE child.tenant_id=parent.tenant_id AND child.parent_id=parent.id
 );

-- Older servers can keep this column. Preserve admin choices on rollback.
