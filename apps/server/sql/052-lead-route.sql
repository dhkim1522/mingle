-- 조직장 자동 지정: a form may let the author's organization leads approve instead of chosen people.
-- Every existing form stays off, so no route changes. approver_ids is kept while this is on.
ALTER TABLE approval_forms ADD COLUMN lead_route boolean NOT NULL DEFAULT false;
-- Rollback: keep the column. An older server never reads it and suggests approver_ids again.
