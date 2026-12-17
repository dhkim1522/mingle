-- Local first run only. Integration tests start with empty boards and rooms.
DO $seed$
DECLARE
  lead_id text := (SELECT id FROM members WHERE account_id='min' AND tenant_id='sand');
  product_id text := (SELECT id FROM members WHERE account_id='yun' AND tenant_id='sand');
  designer_id text := (SELECT id FROM members WHERE account_id='sol' AND tenant_id='sand');
  daily date := (now() AT TIME ZONE 'Asia/Seoul')::date;
BEGIN
  UPDATE members SET contact=jsonb_build_object('workEmail',account_id||'@sand.test','title',CASE WHEN account_id='min' THEN '제품팀장' WHEN account_id='yun' THEN '기획자' ELSE '디자이너' END)
  WHERE tenant_id='sand' AND account_id IN ('min','yun','sol');
  INSERT INTO rooms(tenant_id,id,kind,name,last_seq,version) VALUES ('sand','launch','group','신규 서비스 출시 준비',5,6);
  INSERT INTO room_members(tenant_id,room_id,member_id)
    SELECT 'sand','launch',id FROM members WHERE tenant_id='sand';
  INSERT INTO messages(tenant_id,id,room_id,seq,sender_id,client_message_id,body,created_at) VALUES
    ('sand','m1','launch',1,lead_id,'note-1','다음 주부터 새 홈페이지를 공개하려고 해요. 첫 방문에서 어떤 점이 헷갈렸는지 같이 정리해 볼까요?',now()-interval '28 minutes'),
    ('sand','m2','launch',2,product_id,'note-2','체험 신청한 분들이 확인 메일을 어디서 찾는지 많이 물어봤어요.',now()-interval '24 minutes'),
    ('sand','m3','launch',3,designer_id,'note-3','신청 완료 화면에 받은편지함을 확인해 달라는 문구를 넣어 볼게요.',now()-interval '18 minutes'),
    ('sand','m4','launch',4,lead_id,'note-4','좋아요. 제가 메일 제목도 서비스 이름으로 시작하게 바꿀게요.',now()-interval '11 minutes'),
    ('sand','m5','launch',5,product_id,'note-5','모바일에서 체험 신청부터 메일 확인까지 한 번 더 테스트해 볼까요?',now()-interval '3 minutes');
  INSERT INTO projects VALUES ('sand','web','product','홈페이지 개편',lead_id);
  INSERT INTO tasks(tenant_id,id,team_id,project_id,created_by,assignee_id,title,due_on,status,rank) VALUES
    ('sand','check','product','web',lead_id,product_id,'모바일 체험 신청 흐름 점검',daily+2,'todo',1),
    ('sand','questions','product','web',lead_id,lead_id,'자주 묻는 질문 업데이트',daily+3,'todo',2),
    ('sand','subject','product','web',lead_id,lead_id,'확인 메일 제목 수정',daily+1,'doing',1),
    ('sand','notes','product','web',product_id,product_id,'체험 고객 의견 정리',daily,'done',1);
  INSERT INTO task_sources VALUES ('sand','subject','m4');
  INSERT INTO member_groups(tenant_id,id,name,description,leader_id) VALUES
    ('sand','launch-tf','신제품 TF','신제품 출시 준비 · 2027년 3월까지',lead_id),('sand','club','사내 동호회',NULL,NULL);
  INSERT INTO group_members VALUES ('sand','launch-tf',lead_id),('sand','launch-tf',product_id),('sand','launch-tf',designer_id),
    ('sand','club',product_id),('sand','club',designer_id);
  INSERT INTO events(tenant_id,team_id,created_by,title,starts_at,ends_at,time_zone)
    VALUES ('sand','product',lead_id,'출시 전 최종 검토',
      (daily+3+time '14:00') AT TIME ZONE 'Asia/Seoul',(daily+3+time '14:30') AT TIME ZONE 'Asia/Seoul','Asia/Seoul');
END $seed$;
