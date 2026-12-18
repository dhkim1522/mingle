-- A forwarded copy records only that it was forwarded, never where it came
-- from: the source room may be invisible to the recipients.
ALTER TABLE messages
  ADD COLUMN forwarded boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT message_forward_text CHECK (NOT forwarded OR kind = 'text');
