ALTER TABLE invitations ADD COLUMN issued_by text;
ALTER TABLE invitations ADD FOREIGN KEY (tenant_id,issued_by) REFERENCES members(tenant_id,id);
ALTER TABLE invitations ADD CHECK (first_admin = (issued_by IS NULL));
