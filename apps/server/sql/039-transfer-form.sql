-- Companies created before this release get the transfer request form switched off, so their form list
-- does not change until the form owner turns it on. New companies get it switched on from the server
-- (apps/server/src/business-forms.ts). A company that already has a form with this name, or the most
-- forms allowed (100), keeps exactly what it has. Safe to run again.
INSERT INTO approval_forms(tenant_id,name,description,fields,active,created_by)
SELECT author.tenant_id,f.name,f.description,f.fields::jsonb,false,author.id
FROM (
  SELECT DISTINCT ON (tenant_id) tenant_id,id FROM members
  ORDER BY tenant_id,is_owner DESC,(roles->>'admin')::boolean DESC NULLS LAST,status='active' DESC,id
) author CROSS JOIN (VALUES
  ('이체(지급) 신청서','거래처에 보낼 돈을 요청해요.','[
    {"id":"requester","label":"신청자","kind":"member","required":true},
    {"id":"team","label":"부서","kind":"department","required":true},
    {"id":"payInfo","label":"지급 정보","kind":"divider","required":false},
    {"id":"payee","label":"받는 곳","kind":"text","required":true},
    {"id":"due","label":"지급 희망일","kind":"date","required":true},
    {"id":"amount","label":"금액(VAT 포함)","kind":"amount","required":true},
    {"id":"accountInfo","label":"받는 계좌","kind":"divider","required":false},
    {"id":"bank","label":"은행","kind":"text","required":true},
    {"id":"account","label":"계좌번호","kind":"text","required":true},
    {"id":"holder","label":"예금주","kind":"text","required":true},
    {"id":"proofInfo","label":"증빙","kind":"divider","required":false},
    {"id":"proof","label":"증빙 종류","kind":"choice","required":true,"options":["세금계산서","계산서","현금영수증","그 외","나중에 제출"]},
    {"id":"receipt","label":"증빙 파일","kind":"file","required":false}]')
) f(name,description,fields)
WHERE NOT EXISTS (
  SELECT 1 FROM approval_forms a WHERE a.tenant_id=author.tenant_id AND lower(btrim(a.name))=lower(f.name)
) AND (SELECT count(*) FROM approval_forms a WHERE a.tenant_id=author.tenant_id)<100;

-- Rollback: older servers read these rows as ordinary forms, so keep them.
