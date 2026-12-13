CREATE TABLE notices (
  tenant_id text NOT NULL, id text NOT NULL DEFAULT gen_random_uuid()::text,
  member_id text NOT NULL, kind text NOT NULL CHECK(kind IN ('message','task','calendar','approval','policy','correction')),
  target_id text NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), read_at timestamptz,
  PRIMARY KEY (tenant_id,id), FOREIGN KEY (tenant_id,member_id) REFERENCES members(tenant_id,id)
);
CREATE INDEX notice_inbox ON notices(tenant_id,member_id,created_at DESC);
SELECT secure_table('notices');

CREATE TABLE attachments (
 tenant_id text NOT NULL, id text NOT NULL DEFAULT gen_random_uuid()::text,
 uploaded_by text NOT NULL, filename text NOT NULL, bytes int NOT NULL CHECK(bytes BETWEEN 1 AND 5242880),
 digest text NOT NULL, state text NOT NULL CHECK(state IN ('clean','rejected','quarantined')), rejection_code text,
 room_id text, draft_key text, message_id text, approval_id text, contract_version text,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY (tenant_id,id),
 CHECK(num_nonnulls(draft_key,message_id,approval_id,contract_version)=1),
 CHECK((room_id IS NOT NULL)=(draft_key IS NOT NULL)),
 FOREIGN KEY(tenant_id,room_id) REFERENCES rooms(tenant_id,id),
 FOREIGN KEY(tenant_id,message_id) REFERENCES messages(tenant_id,id),
 FOREIGN KEY(tenant_id,approval_id) REFERENCES approvals(tenant_id,id),
 FOREIGN KEY(tenant_id,contract_version) REFERENCES hr_contract_versions(tenant_id,version_id),
 FOREIGN KEY(tenant_id,uploaded_by) REFERENCES members(tenant_id,id)
);
CREATE INDEX attachment_parent ON attachments(tenant_id,message_id);
SELECT secure_table('attachments');
ALTER TABLE hr_contract_versions ADD FOREIGN KEY(tenant_id,attachment_id) REFERENCES attachments(tenant_id,id);
ALTER TABLE messages ADD COLUMN file_ids text[] NOT NULL DEFAULT '{}';

-- Only for virtual pilot recipients. The private decryption key stays off the server.
CREATE TABLE pilot_mail (
 id text PRIMARY KEY DEFAULT gen_random_uuid()::text, envelope text NOT NULL,
 sent_at timestamptz NOT NULL DEFAULT clock_timestamp(), expires_at timestamptz NOT NULL
);
GRANT SELECT,INSERT,DELETE ON pilot_mail TO mingle_runtime;

-- Existing local fixtures predate the HR role. Do not affect actual accounts.
UPDATE members SET roles=jsonb_set(roles,'{hrAll}','true'::jsonb),version=version+1
 WHERE tenant_id='sand' AND account_id='min' AND roles->>'hrAll'='false';
DELETE FROM sessions WHERE surface='app' AND tenant_id='sand' AND account_id='min';
