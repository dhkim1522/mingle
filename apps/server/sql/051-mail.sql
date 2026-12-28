-- Company mail. One row in mail_messages holds what was written; everyone who has it in a mailbox points to
-- that row through mail_entries, so moving or deleting a mail never touches another person's copy.
CREATE TABLE mail_messages (
  tenant_id text NOT NULL REFERENCES tenants(id),
  id text NOT NULL DEFAULT gen_random_uuid()::text,
  -- Empty for a mail that came from outside the company.
  sender_id text,
  from_name text NOT NULL, from_address text NOT NULL CHECK (length(from_address) BETWEEN 3 AND 254),
  subject text NOT NULL DEFAULT '', body text NOT NULL DEFAULT '',
  -- The original HTML of a mail from outside. body always holds its text, which is what search reads.
  html text,
  -- What a written mail answers or passes on, when the original was HTML. It follows body.
  quote text CHECK (length(quote) <= 500000),
  state text NOT NULL CHECK (state IN ('draft','queued','sent')),
  -- When a queued mail leaves. The worker clears it in the same transaction that delivers.
  due_at timestamptz,
  -- How often the delivery failed. After the last time the sender is told.
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id,id),
  FOREIGN KEY (tenant_id,sender_id) REFERENCES members(tenant_id,id),
  CHECK ((state='queued') = (due_at IS NOT NULL)),
  CHECK (state='sent' OR sender_id IS NOT NULL)
);
CREATE INDEX mail_messages_due ON mail_messages(tenant_id,due_at) WHERE due_at IS NOT NULL;

CREATE TABLE mail_recipients (
  tenant_id text NOT NULL, message_id text NOT NULL, position integer NOT NULL CHECK (position >= 0),
  kind text NOT NULL CHECK (kind IN ('to','cc','bcc')),
  -- The name as it was when the mail was sent.
  name text NOT NULL,
  -- A draft keeps an address as typed, also an unfinished one.
  address text NOT NULL CHECK (length(address) BETWEEN 1 AND 254 AND address=lower(address)),
  member_id text,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','delivered','failed')),
  reason text,
  PRIMARY KEY (tenant_id,message_id,position),
  UNIQUE (tenant_id,message_id,address),
  FOREIGN KEY (tenant_id,message_id) REFERENCES mail_messages(tenant_id,id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id,member_id) REFERENCES members(tenant_id,id),
  CHECK ((state='failed') = (reason IS NOT NULL))
);

CREATE TABLE mail_entries (
  tenant_id text NOT NULL, id text NOT NULL DEFAULT gen_random_uuid()::text,
  member_id text NOT NULL, message_id text NOT NULL,
  origin text NOT NULL CHECK (origin IN ('sent','received')),
  folder text NOT NULL,
  -- Where a mail in the trash goes back to.
  trashed_from text, trashed_at timestamptz,
  read_at timestamptz,
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id,id),
  -- Delivering the same mail again never adds a second copy.
  UNIQUE (tenant_id,member_id,message_id,origin),
  FOREIGN KEY (tenant_id,member_id) REFERENCES members(tenant_id,id),
  FOREIGN KEY (tenant_id,message_id) REFERENCES mail_messages(tenant_id,id),
  CHECK (folder IN ('inbox','sent','drafts','spam','trash')),
  CHECK (CASE WHEN folder='trash' THEN trashed_from IS NOT NULL AND trashed_at IS NOT NULL
    ELSE trashed_from IS NULL AND trashed_at IS NULL END),
  CHECK (CASE origin WHEN 'sent' THEN coalesce(trashed_from,folder) IN ('sent','drafts')
    ELSE coalesce(trashed_from,folder) IN ('inbox','spam') END)
);
CREATE INDEX mail_entries_folder ON mail_entries(tenant_id,member_id,folder,at DESC,id DESC);
CREATE INDEX mail_entries_recent ON mail_entries(tenant_id,member_id,at DESC,id DESC);
CREATE INDEX mail_entries_message ON mail_entries(tenant_id,message_id);
CREATE INDEX mail_entries_trashed ON mail_entries(tenant_id,trashed_at) WHERE trashed_at IS NOT NULL;

-- Kept apart from attachments: that table is opened by the rules of rooms, documents and contracts.
CREATE TABLE mail_files (
  tenant_id text NOT NULL, id text NOT NULL DEFAULT gen_random_uuid()::text, message_id text NOT NULL,
  -- The stored file. A forwarded mail shares it, so it is removed only with the last row that names it.
  object_id text NOT NULL,
  filename text NOT NULL, bytes integer NOT NULL CHECK (bytes BETWEEN 1 AND 20971520), digest text NOT NULL,
  state text NOT NULL CHECK (state IN ('clean','rejected','quarantined')), rejection_code text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id,id),
  FOREIGN KEY (tenant_id,message_id) REFERENCES mail_messages(tenant_id,id) ON DELETE CASCADE
);
CREATE INDEX mail_files_message ON mail_files(tenant_id,message_id);
CREATE INDEX mail_files_object ON mail_files(tenant_id,object_id);

-- Stored files whose last row was deleted. Written with the deletion, so a file is only ever removed after
-- its row is gone, and a failed removal is tried again.
CREATE TABLE mail_purges (
  tenant_id text NOT NULL REFERENCES tenants(id), id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id,id)
);

SELECT secure_table('mail_messages'), secure_table('mail_recipients'), secure_table('mail_entries'),
  secure_table('mail_files'), secure_table('mail_purges');
REVOKE ALL ON mail_messages,mail_recipients,mail_entries,mail_files,mail_purges FROM PUBLIC;

-- The company rule above is not enough here: a mailbox belongs to one person. mingle.mailbox names that member
-- for the transaction, and '*' is the delivery worker. Unset, no row can be read or written.
CREATE POLICY own_mailbox ON mail_entries AS RESTRICTIVE TO mingle_runtime
  USING (current_setting('mingle.mailbox',true) IN ('*',member_id));
CREATE POLICY own_mail ON mail_messages AS RESTRICTIVE TO mingle_runtime
  USING (current_setting('mingle.mailbox',true) IN ('*',sender_id) OR EXISTS (
    SELECT 1 FROM mail_entries e WHERE e.tenant_id=mail_messages.tenant_id AND e.message_id=mail_messages.id
      AND e.member_id=current_setting('mingle.mailbox',true)))
  -- Receiving a mail does not allow changing it.
  WITH CHECK (current_setting('mingle.mailbox',true) IN ('*',sender_id));
-- Blind copies are visible to the sender alone, even if a query forgets to leave them out.
CREATE POLICY own_mail ON mail_recipients AS RESTRICTIVE TO mingle_runtime
  USING (current_setting('mingle.mailbox',true)='*' OR EXISTS (
    SELECT 1 FROM mail_messages m WHERE m.tenant_id=mail_recipients.tenant_id AND m.id=mail_recipients.message_id
      AND (mail_recipients.kind<>'bcc' OR m.sender_id=current_setting('mingle.mailbox',true))))
  WITH CHECK (current_setting('mingle.mailbox',true)='*' OR EXISTS (
    SELECT 1 FROM mail_messages m WHERE m.tenant_id=mail_recipients.tenant_id AND m.id=mail_recipients.message_id
      AND m.sender_id=current_setting('mingle.mailbox',true)));
CREATE POLICY own_mail ON mail_files AS RESTRICTIVE TO mingle_runtime
  USING (current_setting('mingle.mailbox',true)='*' OR EXISTS (
    SELECT 1 FROM mail_messages m WHERE m.tenant_id=mail_files.tenant_id AND m.id=mail_files.message_id))
  WITH CHECK (current_setting('mingle.mailbox',true)='*' OR EXISTS (
    SELECT 1 FROM mail_messages m WHERE m.tenant_id=mail_files.tenant_id AND m.id=mail_files.message_id
      AND m.sender_id=current_setting('mingle.mailbox',true)));
-- The checks above do not cover deleting: receiving a mail does not allow that either.
CREATE POLICY own_deletion ON mail_messages AS RESTRICTIVE FOR DELETE TO mingle_runtime
  USING (current_setting('mingle.mailbox',true) IN ('*',sender_id));
CREATE POLICY own_deletion ON mail_recipients AS RESTRICTIVE FOR DELETE TO mingle_runtime
  USING (current_setting('mingle.mailbox',true)='*' OR EXISTS (
    SELECT 1 FROM mail_messages m WHERE m.tenant_id=mail_recipients.tenant_id AND m.id=mail_recipients.message_id
      AND m.sender_id=current_setting('mingle.mailbox',true)));
CREATE POLICY own_deletion ON mail_files AS RESTRICTIVE FOR DELETE TO mingle_runtime
  USING (current_setting('mingle.mailbox',true)='*' OR EXISTS (
    SELECT 1 FROM mail_messages m WHERE m.tenant_id=mail_files.tenant_id AND m.id=mail_files.message_id
      AND m.sender_id=current_setting('mingle.mailbox',true)));
CREATE POLICY every_mailbox ON mail_purges AS RESTRICTIVE TO mingle_runtime
  USING (current_setting('mingle.mailbox',true)='*');
-- Rollback: keep the five tables. The server before this file never reads them, and queued mail waits.
