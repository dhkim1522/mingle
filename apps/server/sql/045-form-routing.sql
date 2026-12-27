-- One-time conversion of the named defaults. Leave document snapshots and approval steps alone.
DO $upgrade$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='approval_forms'::regclass AND attname='routing' AND NOT attisdropped) THEN
 ALTER TABLE approval_forms ADD COLUMN routing jsonb;
 ALTER TABLE approvals ADD COLUMN completion_ids text[] NOT NULL DEFAULT '{}';
 WITH templates(name,description,fields,priority) AS (VALUES
 ('구매 품의서','소모품이나 비품을 구매하기 전에 승인을 요청해요.','[{"id":"requester","label":"신청자","kind":"member","required":true},{"id":"team","label":"부서","kind":"department","required":true},{"id":"items","label":"상세 내역","kind":"table","required":true,"sum":true,"columns":[{"label":"품목","kind":"text","id":"item"},{"label":"용도","kind":"text","id":"purpose"},{"label":"수량","kind":"number","id":"count"},{"label":"금액","kind":"amount","id":"cost"},{"label":"구매 URL","kind":"text","id":"url"}],"documentAmount":true},{"id":"due","label":"희망 수령일","kind":"date","required":false},{"id":"quote","label":"첨부 파일","kind":"file","required":false}]'::jsonb,0),
 ('지출결의서','비용 정산이나 대금 지급을 요청해요.','[{"id":"requester","label":"신청자","kind":"member","required":true},{"id":"team","label":"부서","kind":"department","required":true},{"id":"purpose","label":"지출 목적","kind":"text","required":true},{"id":"method","label":"지급 방법","kind":"choice","required":true,"options":["계좌이체","법인카드","개인 카드·현금"]},{"id":"spentOn","label":"지출일(지급 희망일)","kind":"date","required":true},{"id":"proof","label":"증빙 종류","kind":"choice","required":true,"options":["세금계산서","계산서","카드 영수증","현금 영수증","나중에 제출"]},{"id":"items","label":"지출 내역","kind":"table","required":true,"sum":true,"columns":[{"id":"category","label":"비용 분류","kind":"choice","options":["식비","교통비","숙박비","교육비","소모품비","통신비","회의비","광고비","기타"]},{"id":"partner","label":"거래처","kind":"text"},{"id":"cost","label":"금액","kind":"amount"}],"documentAmount":true},{"id":"body","label":"상세 내용","kind":"longText","required":false},{"id":"accountInfo","label":"지급 정보","kind":"divider","required":false},{"id":"bank","label":"은행명","kind":"text","required":false},{"id":"payee","label":"예금주명","kind":"text","required":false},{"id":"account","label":"계좌번호","kind":"text","required":false},{"id":"receipt","label":"첨부 파일","kind":"file","required":false}]'::jsonb,1),
 ('사유서','지각·결근이나 업무 문제의 경위를 설명해요.','[{"id":"requester","label":"신청자","kind":"member","required":true},{"id":"team","label":"부서","kind":"department","required":true},{"id":"day","label":"발생일","kind":"period","required":true},{"id":"detail","label":"경위와 사유","kind":"longText","required":true},{"kind":"longText","id":"action","label":"조치 내용","required":true},{"id":"plan","label":"재발 방지 계획","kind":"longText","required":true},{"id":"proof","label":"첨부 파일","kind":"file","required":false}]'::jsonb,2),
 ('사직서','퇴직 의사와 예정일을 알려요.','[{"id":"requester","label":"신청자","kind":"member","required":true},{"id":"team","label":"부서","kind":"department","required":true},{"id":"lastDay","label":"퇴사 희망일","kind":"date","required":true},{"id":"reason","label":"사직 사유","kind":"longText","required":true}]'::jsonb,3)
 ), owners AS (
 SELECT DISTINCT ON(tenant_id) tenant_id,id FROM members ORDER BY tenant_id,is_owner DESC,(roles->>'admin')::boolean DESC NULLS LAST,status='active' DESC,id
 ), candidates AS (
 SELECT o.tenant_id,o.id AS author,t.*,f.id AS existing,
 sum((f.id IS NULL)::integer) OVER(PARTITION BY o.tenant_id ORDER BY t.priority) AS needed,
 (SELECT count(*) FROM approval_forms a WHERE a.tenant_id=o.tenant_id) AS used
 FROM owners o CROSS JOIN templates t LEFT JOIN approval_forms f ON f.tenant_id=o.tenant_id AND lower(btrim(f.name))=lower(t.name)
 )
 INSERT INTO approval_forms(tenant_id,name,description,fields,active,created_by,routing)
 SELECT tenant_id,name,description,fields,true,author,'{"managers":true,"editable":false}'::jsonb
 FROM candidates WHERE existing IS NOT NULL OR used+needed<=100
 ON CONFLICT (tenant_id,lower(btrim(name))) DO UPDATE SET
 fields=excluded.fields,description=excluded.description,routing=excluded.routing,
 approver_ids='{}',reference_ids='{}',version=approval_forms.version+1,updated_at=clock_timestamp();
 UPDATE approval_forms f SET active=false,version=version+1,updated_at=clock_timestamp()
 WHERE f.active AND btrim(f.name) IN ('품의서','구매 요청서','출장 신청서','부재 일정 신청서','이체(지급) 신청서')
 AND EXISTS(SELECT 1 FROM approval_forms a WHERE a.tenant_id=f.tenant_id AND btrim(a.name)='구매 품의서' AND a.active);
 END IF;
END $upgrade$;
-- Restore the pre-upgrade backup to undo replaced templates. Keep delivery data while requests are pending.
