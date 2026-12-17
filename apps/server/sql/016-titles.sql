-- Company-managed choices for 직책 (public member title), 직급 (HR rank) and 사용자 유형 (employment type).
-- An empty list keeps the previous free-text behaviour, so existing values stay valid.
ALTER TABLE tenants ADD COLUMN titles text[] NOT NULL DEFAULT '{}',
  ADD COLUMN ranks text[] NOT NULL DEFAULT '{}',
  ADD COLUMN user_types text[] NOT NULL DEFAULT '{}',
  ADD COLUMN catalog_version integer NOT NULL DEFAULT 1,
  ADD CONSTRAINT catalog_size CHECK (cardinality(titles) <= 50 AND cardinality(ranks) <= 50 AND cardinality(user_types) <= 50),
  ADD CONSTRAINT catalog_version_positive CHECK (catalog_version > 0);
-- 사용자 유형 is visible to company admins and HR, never in the shared directory.
ALTER TABLE members ADD COLUMN user_type text NOT NULL DEFAULT '',
  ADD CONSTRAINT members_user_type_length CHECK (char_length(user_type) <= 30);
-- Rollback: ALTER TABLE members DROP CONSTRAINT members_user_type_length, DROP COLUMN user_type;
--   ALTER TABLE tenants DROP CONSTRAINT catalog_version_positive, DROP CONSTRAINT catalog_size,
--   DROP COLUMN catalog_version, DROP COLUMN user_types, DROP COLUMN ranks, DROP COLUMN titles;
