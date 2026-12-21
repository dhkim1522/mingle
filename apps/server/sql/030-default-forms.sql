-- Companies created before this release get the three starter approval forms once.
-- A company with any form, active or not, keeps exactly what it has. New companies get theirs
-- from the server (apps/server/src/business-forms.ts). Safe to run again: it only fills empty companies.
INSERT INTO approval_forms(tenant_id,name,description,fields,created_by)
SELECT author.tenant_id,f.name,f.description,f.fields::jsonb,author.id
FROM (
  SELECT DISTINCT ON (tenant_id) tenant_id,id FROM members
  ORDER BY tenant_id,is_owner DESC,(roles->>'admin')::boolean DESC NULLS LAST,status='active' DESC,id
) author CROSS JOIN (VALUES
  ('품의서','안건과 기대 효과를 정리해 승인받아요.','[
    {"id":"subject","label":"안건","kind":"text","required":true},
    {"id":"reason","label":"추진 배경","kind":"longText","required":true},
    {"id":"effect","label":"기대 효과","kind":"longText","required":false},
    {"id":"amount","label":"예상 금액","kind":"amount","required":false}]'),
  ('지출결의서','업무에 쓴 비용을 정산해요.','[
    {"id":"purpose","label":"지출 목적","kind":"text","required":true},
    {"id":"spentOn","label":"지출 일자","kind":"date","required":true},
    {"id":"total","label":"합계 금액","kind":"amount","required":true},
    {"id":"items","label":"지출 내역","kind":"table","required":false,"columns":[
      {"id":"item","label":"항목","kind":"text"},{"id":"cost","label":"금액","kind":"amount"}]},
    {"id":"receipt","label":"영수증","kind":"file","required":false}]'),
  ('출장 신청서','출장 일정과 경비를 요청해요.','[
    {"id":"place","label":"출장지","kind":"text","required":true},
    {"id":"from","label":"출발일","kind":"date","required":true},
    {"id":"to","label":"복귀일","kind":"date","required":true},
    {"id":"purpose","label":"출장 목적","kind":"longText","required":true},
    {"id":"travel","label":"교통편","kind":"choice","required":false,"options":["대중교통","자가용","항공"]},
    {"id":"budget","label":"예상 경비","kind":"amount","required":false}]')
) f(name,description,fields)
WHERE NOT EXISTS (SELECT 1 FROM approval_forms a WHERE a.tenant_id=author.tenant_id);

-- Rollback: older servers read these rows as ordinary forms, so keep them.
