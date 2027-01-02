import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { checkDatabaseReceipt } from '../../scripts/db-release.mjs'
import { digest, migrate } from '../../scripts/staging-db/plan.mjs'
import { fixture } from './managed-login.mjs'

// Recreate the old two-company pilot in a transactional schema. The fixture
// connection can only point at the disposable PostgreSQL instance.
export async function migrateLegacy(origin) {
  await fixture(origin, async (db) => {
    // Use the existing disposable DB to check the operator query against real file hashes.
    const query = readFileSync('scripts/db-receipt.sql', 'utf8').replace(
      'mingle_release.migrations',
      'public.migrations',
    )
    const {
      rows: [ledger],
    } = await db.query(query)
    checkDatabaseReceipt(ledger.receipt)
    await db.query('BEGIN')
    try {
      await rehearseStaging(db)
      await db.query('CREATE SCHEMA rehearsal; SET LOCAL search_path = rehearsal, pg_temp')
      const folder = 'apps/server/sql/'
      for (const file of readdirSync(folder)
        .filter((f) => /^00[1-7]-/.test(f))
        .sort()) {
        await db.query(
          readFileSync(folder + file, 'utf8').replace(
            'pg_catalog,public AS',
            'pg_catalog,rehearsal,pg_temp AS',
          ),
        )
      }
      await db.query(`INSERT INTO tenants VALUES ('sand','모래상자','active','lilac','Asia/Seoul',1),('moon','달빛정원','active','forest','Asia/Seoul',1);
        INSERT INTO accounts(id,email,display_name,password_hash,surface) VALUES
          ('p','min@mingle.test','김하늘','!first','app'),('q','jin@mingle.test','최진','!second','app'),
          ('orphan','min@sand.mingle.test','미소속','!unused','app');
        INSERT INTO members(tenant_id,id,account_id,display_name,status,roles) VALUES
          ('sand','staff1','p','김하늘','active','{"admin":true}'),
          ('moon','staff2','p','김하늘','active','{"admin":false}'),
          ('moon','staff3','q','최진','active','{"admin":true}');
        INSERT INTO teams(tenant_id,id,name) VALUES('moon','app','개발');
        INSERT INTO tasks(tenant_id,team_id,created_by,title,rank) VALUES('moon','app','staff2','기존 업무',1);
        INSERT INTO sessions(digest,surface,account_id,expires_at,idle_until) VALUES('legacy','app','p',now(),now());
        INSERT INTO invitations(tenant_id,digest,email,team_ids,roles,first_admin,expires_at)
          VALUES('sand','legacy','unused@mingle.test','{}','{}',true,now());`)
      await db.query(readFileSync(folder + '008-managed.sql', 'utf8'))
      await db.query('SET CONSTRAINTS ALL IMMEDIATE')
      const {
        rows: [result],
      } = await db.query(`SELECT
       (SELECT count(*) FROM accounts WHERE archived)::int AS archived,
       (SELECT count(*) FROM sessions)::int AS sessions,
       (SELECT count(*) FROM invitations WHERE status='revoked')::int AS revoked,
       (SELECT count(*) FROM members WHERE is_owner)::int AS owners,
       (SELECT count(DISTINCT account_id) FROM members)::int AS staff,
       (SELECT email FROM accounts WHERE id='p') AS login,
       (SELECT a.email FROM tasks t JOIN members m ON (m.tenant_id,m.id)=(t.tenant_id,t.created_by)
         JOIN accounts a ON a.id=m.account_id WHERE a.password_hash<>'!first' AND a.temporary_until<=now()) AS author`)
      assert.deepEqual(result, {
        archived: 1,
        sessions: 0,
        revoked: 1,
        owners: 2,
        staff: 3,
        login: 'min@sand.mingle.test',
        author: 'min@moon.mingle.test',
      })
      // Replay the same upgrade batches on populated data. A failed batch must be retryable.
      const upgrades = JSON.parse(readFileSync('infra/upgrades.json', 'utf8'))
      for (const version of Object.keys(upgrades)
        .sort()
        .filter((v) => v > '008')) {
        if (version === '015') {
          // The same room ID in two companies must keep independent histories.
          await db.query(`INSERT INTO rooms(tenant_id,id,kind,name,last_seq) VALUES
            ('moon','shared','group','기존 대화',1),('sand','shared','group','기존 대화',1);
            INSERT INTO messages(tenant_id,room_id,seq,sender_id,client_message_id,body) VALUES
            ('moon','shared',1,'staff3','first','기존 글'),('sand','shared',1,'staff1','first','기존 글')`)
        }
        if (version === '055') {
          await db.query(`INSERT INTO notification_preferences SELECT tenant_id,id,'{}' FROM members
              WHERE id IN ('staff1','staff3');
            INSERT INTO notification_devices(tenant_id,member_id,device_id,options,enabled_types) VALUES
              ('sand','staff1','default','{}','{attendance,direct,assigned,approvalRequest}'),
              ('sand','staff1','more','{}','{direct,group,assigned,approvalRequest,attendance}'),
              ('sand','staff1','none','{}','{}'),
              ('moon','staff3','default','{}','{direct,assigned,approvalRequest,attendance}');
            CREATE ROLE rehearsal_owner NOSUPERUSER NOBYPASSRLS;
            GRANT USAGE,CREATE ON SCHEMA rehearsal TO rehearsal_owner;
            ALTER TABLE notices OWNER TO rehearsal_owner;
            ALTER TABLE notification_devices OWNER TO rehearsal_owner`)
        }
        const apply = async () => {
          // An owner that row level security holds back must change the same rows as a superuser.
          const owned = ['055', '058', '060', '061'].includes(version)
          if (owned) await db.query('SET LOCAL ROLE rehearsal_owner')
          for (const name of upgrades[version]) await db.query(readFileSync(folder + name, 'utf8'))
          if (owned) await db.query('RESET ROLE')
          await db.query('SET CONSTRAINTS ALL IMMEDIATE')
        }
        if (version === '023') {
          // A same-id parent in another company must not reclassify the original team.
          await db.query(`INSERT INTO teams(tenant_id,id,name,parent_id) VALUES
            ('sand','app','연구소',NULL),('sand','lab','연구팀','app'),('moon','hq','영업본부',NULL)`)
        }
        if (version === '025') {
          await db.query(`INSERT INTO approvals(tenant_id,id,author_id,kind,title,body) VALUES
            ('moon','existing','staff3','general','기존 결재','달빛정원'),
            ('sand','existing','staff1','general','기존 결재','모래상자')`)
        }
        if (version === '026') {
          await db.query(`INSERT INTO room_members(tenant_id,room_id,member_id) VALUES
            ('moon','shared','staff3'),('sand','shared','staff1')`)
        }
        if (version === '030') {
          // A company that already manages its forms, even a retired one, is left alone.
          await db.query(`INSERT INTO approval_forms(tenant_id,id,name,fields,active,created_by)
            VALUES ('moon','own','우리 양식','[{"id":"a","label":"내용","kind":"text","required":true}]',false,'staff2')`)
        }
        if (version === '033') {
          // One waiting correction of a recorded shift in each company.
          await db.query(`INSERT INTO staff_shifts(tenant_id,id,member_id,mode,location,work_policy_version,policy,
              time_zone,work_date,started_at,ended_at,effective_start,effective_end)
            SELECT t,'before',m,'fixed','office',1,'{}','Asia/Seoul','2026-12-14',s,e,s,e
            FROM (VALUES ('moon','staff3'),('sand','staff1')) p(t,m),
              (VALUES ('2026-12-14T00:00Z'::timestamptz,'2026-12-14T09:00Z'::timestamptz)) w(s,e);
            INSERT INTO staff_requests(tenant_id,id,member_id,shift_id,shift_version,original_start,original_end,
              requested_start,requested_end,reason)
            SELECT tenant_id,'before',member_id,id,1,started_at,ended_at,started_at,ended_at,'기존 요청' FROM staff_shifts`)
        }
        if (version === '034') {
          // Both companies already hold edited schedules, so the upgrade meets versions above 1.
          await db.query(`INSERT INTO events(tenant_id,id,team_id,created_by,title,starts_at,ends_at,time_zone,version)
              VALUES ('moon','existing','app','staff2','기존 일정',now(),now()+interval '1 hour','Asia/Seoul',3),
                ('sand','existing','app','staff1','기존 일정',now(),now()+interval '1 hour','Asia/Seoul',3);
            INSERT INTO company_events(tenant_id,id,kind,title,created_by,starts_at,ends_at,time_zone,version)
              VALUES ('moon','existing','meeting','기존 미팅','staff2',now(),now()+interval '1 hour','Asia/Seoul',3),
                ('sand','existing','meeting','기존 미팅','staff1',now(),now()+interval '1 hour','Asia/Seoul',3)`)
        }
        if (version === '037') {
          // Each company has an unended shift and a document waiting for a decision.
          await db.query(`INSERT INTO staff_shifts(tenant_id,id,member_id,mode,location,work_policy_version,policy,
              time_zone,work_date,started_at,effective_start)
            SELECT t,'open',m,'fixed','office',1,'{}','Asia/Seoul','2026-12-15',s,s
            FROM (VALUES ('moon','staff3'),('sand','staff1')) p(t,m),(VALUES ('2026-12-15T00:00Z'::timestamptz)) w(s);
            INSERT INTO approvals(tenant_id,id,author_id,kind,title,body,state,policy_version) VALUES
              ('moon','waiting','staff2','general','기다리는 결재','본문','pending',1),
              ('moon','decided','staff2','general','끝난 결재','본문','approved',1),
              ('sand','waiting','staff1','general','기다리는 결재','본문','pending',1);
            INSERT INTO audit(tenant_id,actor_type,actor_id,action,target_type,target_id,result,request_id,at) VALUES
              ('moon','member','staff2','submitted','approvals','waiting','allowed','r','2026-12-14T01:00Z'),
              ('moon','member','staff2','submitted','approvals','decided','allowed','r','2026-12-14T02:00Z'),
              ('sand','member','staff1','submitted','approvals','waiting','allowed','r','2026-12-14T03:00Z')`)
        }
        if (version === '042') {
          // An approved leave, and a document that an earlier version closed, in each company.
          await db.query(`INSERT INTO approvals(tenant_id,id,author_id,kind,title,body,state,policy_version) VALUES
              ('moon','leave','staff3','leave','연차 신청',NULL,'approved',1),
              ('sand','leave','staff1','leave','연차 신청',NULL,'approved',1),
              ('moon','closed','staff3','general','끝난 문서','본문','systemClosed',1);
            INSERT INTO leave_requests(tenant_id,id,approval_id,member_id,leave_type,unit,starts_at,ends_at,
                work_version,leave_version,minutes,portions,allow_overlap)
              SELECT tenant_id,'booked-'||tenant_id,id,author_id,'annual','day','2027-03-02T00:00Z','2027-03-02T09:00Z',1,1,0,'[]',false
                FROM approvals WHERE id='leave'`)
        }
        if (version === '038') {
          await db.query(`INSERT INTO audit(tenant_id,actor_type,actor_id,action,target_type,target_id,result,request_id)
            VALUES ('moon','member','staff2','archiveProject','project','old','allowed','r'),
              ('sand','member','staff1','archiveProject','project','old','allowed','r')`)
        }
        if (version === '058') {
          // Accounts that wait for a password: one never used, one whose member wrote a message. moon's staff2 did
          // something in the audit, and staff3 has a password of their own.
          await db.query(`SET CONSTRAINTS ALL DEFERRED;
            INSERT INTO accounts(id,email,display_name,password_hash,surface,company_id,temporary_until)
              VALUES ('unused','new@moon.mingle.test','새 사람','!pending','app','moon',now()),
                ('wrote','wrote@moon.mingle.test','쓴 사람','!pending','app','moon',now()+interval '1 day');
            INSERT INTO members(tenant_id,id,account_id,display_name,status,roles) VALUES
              ('moon','unused','unused','새 사람','active','{"admin":false}'),
              ('moon','wrote','wrote','쓴 사람','active','{"admin":false}');
            INSERT INTO messages(tenant_id,room_id,seq,sender_id,client_message_id,body)
              VALUES ('moon','shared',99,'wrote','wrote','기존 글');
            SET CONSTRAINTS ALL IMMEDIATE;
            ALTER TABLE accounts OWNER TO rehearsal_owner; ALTER TABLE members OWNER TO rehearsal_owner;
            ALTER TABLE messages OWNER TO rehearsal_owner; ALTER TABLE audit OWNER TO rehearsal_owner`)
        }
        if (version === '059') {
          // A leave that was approved, one that was cancelled and an automatic grant, in each company.
          await db.query(`INSERT INTO leave_entries(tenant_id,id,member_id,leave_type,from_date,until_date,kind,minutes,actor_id,request_id,periodic)
              SELECT tenant_id,'debit',member_id,'annual','2027-01-01'::date,'2028-01-01'::date,'debit',-480,member_id,id,false FROM leave_requests
              UNION ALL SELECT tenant_id,'grant',member_id,'annual','2027-01-01','2028-01-01','grant',4800,'system',NULL,true FROM leave_requests;
            INSERT INTO leave_entries(tenant_id,id,member_id,leave_type,from_date,until_date,kind,minutes,actor_id,reversal_of)
              SELECT tenant_id,'refund',member_id,'annual','2027-01-01','2028-01-01','adjustment',480,member_id,'debit'
                FROM leave_requests WHERE tenant_id='sand'`)
        }
        if (version === '060') {
          await db.query(`UPDATE accounts SET personal_email=id||'@example.com',personal_email_self=false
              WHERE surface='app' AND NOT archived;
            UPDATE accounts SET personal_email_self=true WHERE id='wrote';
            UPDATE members SET roles='{"hrTeamIds":["app"]}' WHERE id='unused';
            UPDATE members SET roles='{"admin":true}' WHERE id='wrote'`)
        }
        if (version === '061') {
          // Finished and edited, finished and never edited, and still open with an old edit.
          await db.query(`ALTER TABLE tasks OWNER TO rehearsal_owner;
            INSERT INTO tasks(tenant_id,id,team_id,created_by,title,status,rank,updated_version,updated_at)
              SELECT t.tenant_id,v.id,t.team_id,t.created_by,v.id,v.status,v.rank,v.version,v.at::timestamptz
              FROM (SELECT DISTINCT ON (tenant_id) * FROM tasks ORDER BY tenant_id,id) t,
                (VALUES ('edited','done',101,2,'2026-11-02T00:00:00Z'),('untouched','done',102,NULL,NULL),
                  ('open','todo',103,2,'2026-11-02T00:00:00Z')) v(id,status,rank,version,at)`)
        }
        const snapshot = async () =>
          (await db.query('SELECT md5(jsonb_agg(a ORDER BY id)::text) AS digest FROM accounts a')).rows[0]
            .digest
        const before = version === '013' ? await snapshot() : null
        await db.query('SAVEPOINT batch')
        await apply()
        await assert.rejects(db.query('SELECT 1/0'), { code: '22012' })
        await db.query('ROLLBACK TO SAVEPOINT batch')
        if (before) assert.ok((await snapshot()) === before)
        if (version === '025') {
          const { rows } = await db.query("SELECT to_regclass('rehearsal.approval_forms') AS forms")
          assert.equal(rows[0].forms, null)
        }
        await apply()
        await db.query('RELEASE SAVEPOINT batch')
        if (version === '023') {
          const rows = await db.query(
            'SELECT tenant_id,id,organization_type FROM teams ORDER BY tenant_id,id',
          )
          assert.deepEqual(rows.rows, [
            { tenant_id: 'moon', id: 'app', organization_type: 'team' },
            { tenant_id: 'moon', id: 'hq', organization_type: 'division' },
            { tenant_id: 'sand', id: 'app', organization_type: 'division' },
            { tenant_id: 'sand', id: 'lab', organization_type: 'team' },
          ])
          for (const [value, code] of [
            ['other', '23514'],
            [null, '23502'],
          ]) {
            await db.query('SAVEPOINT invalid_type')
            await assert.rejects(db.query('UPDATE teams SET organization_type=$1', [value]), { code })
            await db.query('ROLLBACK TO SAVEPOINT invalid_type')
          }
        }
        if (before) {
          // Compare the full original rows without exposing credentials on failure.
          const {
            rows: [state],
          } = await db.query(`
            SELECT md5(jsonb_agg(to_jsonb(a) - ARRAY['personal_email','link_nonce','link_expires','link_requested','mail_due'] ORDER BY id)::text) AS digest,
              bool_and(personal_email IS NULL AND link_nonce IS NULL AND link_expires IS NULL
                AND link_requested IS NULL AND mail_due IS NULL) AS idle FROM accounts a`)
          assert.ok(state.digest === before && state.idle)
          await db.query('SAVEPOINT credentials')
          await db.query("UPDATE accounts SET personal_email='test@example.com' WHERE id IN ('p','q')")
          await db.query(`UPDATE accounts SET link_nonce=gen_random_uuid(),link_requested=now(),
            link_expires=now()+interval '30 minutes',mail_due=now() WHERE id IN ('p','q')`)
          await db.query("UPDATE accounts SET password_hash='!changed' WHERE id='p'")
          const result = await db.query(`SELECT id,link_nonce IS NULL AS revoked,mail_due IS NULL AS idle
            FROM accounts WHERE id IN ('p','q') ORDER BY id`)
          assert.deepEqual(result.rows, [
            { id: 'p', revoked: true, idle: true },
            { id: 'q', revoked: false, idle: false },
          ])
          await db.query('ROLLBACK TO SAVEPOINT credentials')
          await db.query('RELEASE SAVEPOINT credentials')
        }
        if (version === '015') {
          const histories = async () =>
            (
              await db.query(`SELECT r.tenant_id, last_seq, seq, body, message_edits
            FROM rooms r JOIN messages m ON (m.tenant_id,m.room_id)=(r.tenant_id,r.id)
            WHERE r.id='shared' ORDER BY r.tenant_id`)
            ).rows
          const initial = ['moon', 'sand'].map((tenant_id) => ({
            tenant_id,
            last_seq: 1,
            seq: 1,
            body: '기존 글',
            message_edits: 0,
          }))
          assert.deepEqual(await histories(), initial)
          await db.query(`UPDATE messages SET file_ids=file_ids WHERE room_id='shared';
            UPDATE messages SET body=NULL,deleted_at=now() WHERE tenant_id='sand' AND room_id='shared'`)
          assert.deepEqual(await histories(), [initial[0], { ...initial[1], body: null, message_edits: 1 }])
        }
        if (version === '024') {
          // Existing messages stay unedited. An edit bumps only its own company's room history.
          const edits = async () =>
            (
              await db.query(`SELECT r.tenant_id, body, edited_at IS NOT NULL AS edited, message_edits
            FROM rooms r JOIN messages m ON (m.tenant_id,m.room_id)=(r.tenant_id,r.id)
            WHERE r.id='shared' ORDER BY r.tenant_id`)
            ).rows
          assert.deepEqual(await edits(), [
            { tenant_id: 'moon', body: '기존 글', edited: false, message_edits: 0 },
            { tenant_id: 'sand', body: null, edited: false, message_edits: 1 },
          ])
          await db.query(
            `UPDATE messages SET body='고친 글',edited_at=now() WHERE tenant_id='moon' AND room_id='shared'`,
          )
          assert.deepEqual(await edits(), [
            { tenant_id: 'moon', body: '고친 글', edited: true, message_edits: 1 },
            { tenant_id: 'sand', body: null, edited: false, message_edits: 1 },
          ])
        }
        if (version === '025') {
          const { rows } = await db.query(`SELECT tenant_id,body,form_id,form,form_values
            FROM approvals WHERE id='existing' ORDER BY tenant_id`)
          assert.deepEqual(rows, [
            { tenant_id: 'moon', body: '달빛정원', form_id: null, form: null, form_values: null },
            { tenant_id: 'sand', body: '모래상자', form_id: null, form: null, form_values: null },
          ])
        }
        if (version === '026') {
          // Existing participants keep the whole history and existing messages stay ordinary.
          const { rows } = await db.query(`SELECT m.tenant_id,kind,invited_ids,joined_at,invited_by
            FROM messages m JOIN room_members r ON (r.tenant_id,r.room_id)=(m.tenant_id,m.room_id)
            WHERE m.room_id='shared' ORDER BY m.tenant_id`)
          assert.deepEqual(
            rows,
            ['moon', 'sand'].map((tenant_id) => ({
              tenant_id,
              kind: 'text',
              invited_ids: null,
              joined_at: null,
              invited_by: null,
            })),
          )
        }
        if (version === '027') {
          // Existing rows are not forwarded copies, and only text can be forwarded.
          const { rows } = await db.query(`SELECT tenant_id,forwarded FROM messages
            WHERE room_id='shared' ORDER BY tenant_id`)
          assert.deepEqual(rows, [
            { tenant_id: 'moon', forwarded: false },
            { tenant_id: 'sand', forwarded: false },
          ])
          await db.query('SAVEPOINT invalid_forward')
          await assert.rejects(
            db.query(`UPDATE messages SET forwarded=true,kind='invite',invited_ids=ARRAY['staff1']
              WHERE tenant_id='sand' AND room_id='shared'`),
            { code: '23514' },
          )
          await db.query('ROLLBACK TO SAVEPOINT invalid_forward')
        }
        if (version === '029') {
          // Existing rooms start without a notice. Each company's room keeps one current notice.
          assert.equal((await db.query('SELECT count(*)::int AS n FROM room_notices')).rows[0].n, 0)
          const post = (tenant, body) =>
            db.query(
              `INSERT INTO room_notices(tenant_id,room_id,body,posted_by)
               SELECT tenant_id,room_id,$2,sender_id FROM messages WHERE tenant_id=$1 AND room_id='shared'`,
              [tenant, body],
            )
          await post('moon', '달빛정원 공지')
          await post('sand', '모래상자 공지')
          for (const [name, body, code] of [
            ['second_notice', '두 번째 현재 공지', '23505'],
            ['long_notice', '가'.repeat(1001), '23514'],
          ]) {
            await db.query(`SAVEPOINT ${name}`)
            await assert.rejects(post('sand', body), { code })
            await db.query(`ROLLBACK TO SAVEPOINT ${name}`)
          }
          await db.query(`UPDATE room_notices SET ended_at=now(),ended_by=posted_by WHERE tenant_id='sand'`)
          await post('sand', '새 공지')
          const { rows } = await db.query(`SELECT tenant_id,body,ended_at IS NULL AS current FROM room_notices
            ORDER BY tenant_id,posted_at`)
          assert.deepEqual(rows, [
            { tenant_id: 'moon', body: '달빛정원 공지', current: true },
            { tenant_id: 'sand', body: '모래상자 공지', current: false },
            { tenant_id: 'sand', body: '새 공지', current: true },
          ])
          // Notice lines join the system kinds from 026 and 028.
          await db.query(`UPDATE messages SET kind='notice' WHERE tenant_id='moon' AND room_id='shared'`)
        }
        if (version === '030') {
          const forms = async () =>
            (
              await db.query(`SELECT tenant_id,name,active,version,created_by FROM approval_forms
                ORDER BY tenant_id,name COLLATE "C"`)
            ).rows
          const expected = [
            { tenant_id: 'moon', name: '우리 양식', active: false, version: 1, created_by: 'staff2' },
            ...['지출결의서', '출장 신청서', '품의서'].map((name) => ({
              tenant_id: 'sand',
              name,
              active: true,
              version: 1,
              created_by: 'staff1',
            })),
          ]
          assert.deepEqual(await forms(), expected)
          await apply()
          assert.deepEqual(await forms(), expected)
        }
        if (version === '031') {
          // Nobody is appointed at first. Losing the role ends an appointment in that company only.
          const owners = async () =>
            (await db.query('SELECT tenant_id,member_id FROM approval_form_owners ORDER BY tenant_id')).rows
          assert.deepEqual(await owners(), [])
          const people = (
            await db.query(`SELECT DISTINCT ON (tenant_id) tenant_id,id AS member_id FROM members
              WHERE tenant_id IN ('moon','sand') AND NOT is_owner ORDER BY tenant_id,id`)
          ).rows
          assert.ok(people.length)
          await db.query('SAVEPOINT owners')
          for (const p of people) {
            await db.query(
              `UPDATE members SET status='active',roles=jsonb_set(roles,'{admin}','true') WHERE tenant_id=$1 AND id=$2`,
              [p.tenant_id, p.member_id],
            )
            await db.query('INSERT INTO approval_form_owners(tenant_id,member_id) VALUES($1,$2)', [
              p.tenant_id,
              p.member_id,
            ])
          }
          assert.deepEqual(await owners(), people)
          await db.query(
            `UPDATE members SET roles=jsonb_set(roles,'{admin}','false') WHERE tenant_id=$1 AND id=$2`,
            [people[0].tenant_id, people[0].member_id],
          )
          assert.deepEqual(await owners(), people.slice(1))
          await db.query('SAVEPOINT foreign_owner')
          await assert.rejects(
            db.query(`INSERT INTO approval_form_owners(tenant_id,member_id)
              SELECT 'sand',id FROM members WHERE tenant_id='moon' LIMIT 1`),
            (e) => ['23503', '23505'].includes(e.code),
          )
          await db.query('ROLLBACK TO SAVEPOINT owners')
        }
        if (version === '032') {
          // Nothing is rewritten: every organization starts without a position, which reads as name order.
          const { rows } = await db.query(
            'SELECT count(*)::int AS n,count(position)::int AS placed,max(version)::int AS version FROM teams',
          )
          assert.deepEqual(rows, [{ n: 4, placed: 0, version: 1 }])
          await db.query('SAVEPOINT invalid_position')
          await assert.rejects(db.query('UPDATE teams SET position=0'), { code: '23514' })
          await db.query('ROLLBACK TO SAVEPOINT invalid_position')
        }
        if (version === '033') {
          const { rows } =
            await db.query(`SELECT tenant_id,shift_id,requested_end IS NOT NULL AS ended,blocked_at
            FROM staff_requests ORDER BY tenant_id`)
          assert.deepEqual(
            rows,
            ['moon', 'sand'].map((tenant_id) => ({
              tenant_id,
              shift_id: 'before',
              ended: true,
              blocked_at: null,
            })),
          )
          assert.equal((await db.query('SELECT 1 FROM attendance_networks')).rowCount, 0)
          // Relaxed columns stay required for corrections, and a limit without an address cannot be on.
          for (const text of [
            "UPDATE staff_requests SET shift_id=NULL WHERE tenant_id='sand'",
            "UPDATE staff_requests SET requested_end=NULL WHERE tenant_id='sand'",
            "UPDATE staff_requests SET blocked_at=now() WHERE tenant_id='sand'",
            "INSERT INTO attendance_networks(tenant_id,enabled) VALUES('sand',true)",
          ]) {
            await db.query('SAVEPOINT refused')
            await assert.rejects(db.query(text), { code: '23514' }, text)
            await db.query('ROLLBACK TO SAVEPOINT refused')
          }
        }
        if (version === '034') {
          // Nobody knows who saved the existing rows, so they stay untouched without an editor.
          const editors = async () =>
            (
              await db.query(`SELECT 'tasks' AS source,tenant_id,version,updated_by,updated_version FROM tasks
                UNION ALL SELECT 'events',tenant_id,version,updated_by,updated_version FROM events
                UNION ALL SELECT 'company_events',tenant_id,version,updated_by,updated_version FROM company_events
                ORDER BY source,tenant_id`)
            ).rows
          const row = (source, tenant_id, version) => ({
            source,
            tenant_id,
            version,
            updated_by: null,
            updated_version: null,
          })
          const expected = [
            row('company_events', 'moon', 3),
            row('company_events', 'sand', 3),
            row('events', 'moon', 3),
            row('events', 'sand', 3),
            row('tasks', 'moon', 1),
          ]
          assert.deepEqual(await editors(), expected)
          for (const table of ['tasks', 'events', 'company_events']) {
            for (const [change, code] of [
              // staff1 belongs to the other company.
              ["updated_by='staff1',updated_version=version", '23503'],
              ["updated_by='staff2'", '23514'],
            ]) {
              await db.query('SAVEPOINT invalid_editor')
              await assert.rejects(db.query(`UPDATE ${table} SET ${change} WHERE tenant_id='moon'`), { code })
              await db.query('ROLLBACK TO SAVEPOINT invalid_editor')
            }
            await db.query(
              `UPDATE ${table} SET version=version+1,updated_version=version+1,updated_by='staff2' WHERE tenant_id='moon'`,
            )
          }
          // A second run keeps the recorded editors.
          const recorded = await editors()
          assert.equal(recorded.filter((item) => item.updated_by === 'staff2').length, 3)
          await apply()
          assert.deepEqual(await editors(), recorded)
        }
        if (version === '035') {
          // The editors recorded by 034 stay without a time, and a time needs a recorded save.
          for (const table of ['tasks', 'events', 'company_events']) {
            const saved = async () =>
              (await db.query(`SELECT tenant_id,updated_by,updated_at FROM ${table} ORDER BY tenant_id`)).rows
            assert.deepEqual(
              (await saved()).filter((item) => item.tenant_id === 'moon'),
              [{ tenant_id: 'moon', updated_by: 'staff2', updated_at: null }],
            )
            assert.ok((await saved()).every((item) => item.updated_at === null))
            await db.query('SAVEPOINT invalid_time')
            await assert.rejects(
              db.query(`UPDATE ${table} SET updated_version=NULL,updated_by=NULL,updated_at=now()`),
              {
                code: '23514',
              },
            )
            await db.query('ROLLBACK TO SAVEPOINT invalid_time')
            await db.query(`UPDATE ${table} SET updated_at=now() WHERE tenant_id='moon'`)
            const recorded = await saved()
            await apply()
            assert.deepEqual(await saved(), recorded)
          }
          // What the operator had recorded before 036.
          await db.query(
            "INSERT INTO accounts(id,email,display_name,password_hash,surface) VALUES('owner','owner@mingle.test','운영자','!owner','platform')",
          )
          await db.query(
            "INSERT INTO global_activity(owner_id,action,result,tenant_id) VALUES('owner','login','allowed',NULL),('owner','tenantCreated','allowed','moon'),('owner','tenantCreated','allowed','sand')",
          )
        }
        if (version === '036') {
          const activity = async () =>
            (
              await db.query(
                'SELECT action,result,tenant_id,reason,scope_id,collection FROM global_activity ORDER BY action,tenant_id,scope_id,collection',
              )
            ).rows
          const row = (action, tenant_id, more) => ({
            action,
            result: 'allowed',
            tenant_id,
            reason: null,
            scope_id: null,
            collection: null,
            ...more,
          })
          const before = [row('login', null), row('tenantCreated', 'moon'), row('tenantCreated', 'sand')]
          assert.deepEqual(await activity(), before)
          // One access remembers a kind of data once; other actions may repeat.
          const view = (scope) =>
            db.query(
              "INSERT INTO global_activity(owner_id,action,result,tenant_id,scope_id,collection) VALUES('owner','viewed','allowed','moon',$1,'tasks') ON CONFLICT DO NOTHING",
              [scope],
            )
          for (const scope of ['one', 'one', 'two']) await view(scope)
          const recorded = await activity()
          assert.equal(recorded.length, before.length + 2)
          await apply()
          assert.deepEqual(await activity(), recorded)
        }
        if (version === '037') {
          // The same document ID in two companies keeps its own time; finished documents stay empty.
          const submitted = async () =>
            (
              await db.query(`SELECT tenant_id,id,submitted_at FROM approvals
                WHERE state<>'draft' ORDER BY tenant_id,id`)
            ).rows
          const row = (tenant_id, id, at) => ({ tenant_id, id, submitted_at: at && new Date(at) })
          const expected = [
            row('moon', 'decided', null),
            row('moon', 'waiting', '2026-12-14T01:00Z'),
            row('sand', 'waiting', '2026-12-14T03:00Z'),
          ]
          assert.deepEqual(await submitted(), expected)
          const open = () =>
            db.query('SELECT tenant_id,id FROM staff_shifts WHERE effective_end IS NULL ORDER BY 1,2')
          assert.deepEqual((await open()).rows, [
            { tenant_id: 'moon', id: 'open' },
            { tenant_id: 'sand', id: 'open' },
          ])
          // One unended shift for each work day.
          const add = (id, day) =>
            db.query(
              `INSERT INTO staff_shifts(tenant_id,id,member_id,mode,location,work_policy_version,policy,
                time_zone,work_date,started_at,effective_start)
              SELECT tenant_id,$1,member_id,mode,location,work_policy_version,policy,time_zone,$2,
                started_at,effective_start FROM staff_shifts WHERE tenant_id='sand' AND id='open'`,
              [id, day],
            )
          await db.query('SAVEPOINT same_day')
          await assert.rejects(add('again', '2026-12-15'), { code: '23505' })
          await db.query('ROLLBACK TO SAVEPOINT same_day')
          await add('next', '2026-12-16')
          await apply()
          assert.equal((await open()).rowCount, 3)
          assert.deepEqual(await submitted(), expected)
        }
        if (version === '038') {
          // Earlier rows keep an empty detail, since what they changed was never stored.
          const old = () =>
            db.query(
              "SELECT tenant_id,detail FROM audit WHERE target_type='project' AND target_id='old' ORDER BY 1",
            )
          const expected = [
            { tenant_id: 'moon', detail: null },
            { tenant_id: 'sand', detail: null },
          ]
          assert.deepEqual((await old()).rows, expected)
          await apply()
          assert.deepEqual((await old()).rows, expected)
        }
        if (version === '039') {
          // The transfer form arrives switched off. Existing forms and a company's own form of that name stay.
          const forms = async () =>
            (
              await db.query(`SELECT tenant_id,name,active,version,created_by FROM approval_forms
                ORDER BY tenant_id,name COLLATE "C"`)
            ).rows
          const added = (tenant_id, created_by) => ({
            tenant_id,
            name: '이체(지급) 신청서',
            active: false,
            version: 1,
            created_by,
          })
          const before = (await forms()).filter((f) => f.name !== '이체(지급) 신청서')
          const all = await forms()
          assert.equal(all.length, before.length + 2)
          assert.deepEqual(
            all.filter((f) => f.name === '이체(지급) 신청서'),
            [added('moon', 'staff3'), added('sand', 'staff1')],
          )
          assert.deepEqual(
            before.map((f) => [f.tenant_id, f.name, f.active]),
            [
              ['moon', '우리 양식', false],
              ['sand', '지출결의서', true],
              ['sand', '출장 신청서', true],
              ['sand', '품의서', true],
            ],
          )
          await apply()
          assert.deepEqual(await forms(), all)
          await db.query('SAVEPOINT transfer_form')
          await db.query(
            `UPDATE approval_forms SET name=' 이체(지급) 신청서 ',active=true WHERE name='이체(지급) 신청서'`,
          )
          const renamed = await forms()
          await apply()
          assert.deepEqual(await forms(), renamed)
          await db.query('ROLLBACK TO SAVEPOINT transfer_form')
          // A company at the 100-form limit keeps exactly what it has.
          await db.query(`DELETE FROM approval_forms WHERE name='이체(지급) 신청서'`)
          await db.query(`INSERT INTO approval_forms(tenant_id,name,fields,created_by)
            SELECT 'sand','양식 '||n,'[{}]','staff1' FROM generate_series(1,97) n`)
          await apply()
          assert.deepEqual(
            (await forms()).filter((f) => f.name === '이체(지급) 신청서'),
            [added('moon', 'staff3')],
          )
          await db.query('ROLLBACK TO SAVEPOINT transfer_form')
        }
        if (version === '040') {
          // Nobody has a photo yet, and the version that sign-ins depend on stays as it was.
          const { rows } = await db.query(
            `SELECT count(*) FILTER (WHERE contact_version<>0)::int AS changed,
              (SELECT count(*)::int FROM member_photos) AS photos FROM members`,
          )
          assert.deepEqual(rows, [{ changed: 0, photos: 0 }])
        }
        if (version === '041') {
          const add = (bytes) =>
            db.query(
              `INSERT INTO attachments(tenant_id,uploaded_by,filename,bytes,digest,state,approval_id)
                VALUES('sand','staff1','크기.bin',$1,'digest','clean','existing')`,
              [bytes],
            )
          await apply()
          await db.query('SAVEPOINT file_size')
          await add(20971520)
          for (const bytes of [0, 20971521]) {
            await db.query('SAVEPOINT refused')
            await assert.rejects(add(bytes), { code: '23514', constraint: 'attachments_bytes_check' })
            await db.query('ROLLBACK TO SAVEPOINT refused')
          }
          await db.query('ROLLBACK TO SAVEPOINT file_size')
        }
        if (version === '049') {
          // Every company starts empty, with the same limit.
          const { rows } = await db.query(
            `SELECT DISTINCT drive_limit::float8 AS "limit",(SELECT count(*)::int FROM drive_items) AS items FROM tenants`,
          )
          assert.deepEqual(rows, [{ limit: 107374182400, items: 0 }])
        }
        if (version === '050') {
          const { rows } = await db.query('SELECT count(*)::int AS shares FROM drive_shares')
          assert.deepEqual(rows, [{ shares: 0 }])
        }
        if (version === '044') {
          const { rows } = await db.query(
            `SELECT count(*)::int AS changed FROM hr_contract_versions WHERE edits<>0`,
          )
          assert.deepEqual(rows, [{ changed: 0 }])
          const allowed = await db.query(
            `SELECT DISTINCT column_name AS name FROM information_schema.column_privileges
             WHERE table_name='hr_contract_versions' AND grantee='mingle_runtime' AND privilege_type='UPDATE' ORDER BY 1`,
          )
          assert.deepEqual(
            allowed.rows.map((row) => row.name),
            ['attachment_id', 'edits', 'reason', 'status', 'title', 'valid_from', 'valid_to'],
          )
        }
        if (version === '042') {
          const { rows } = await db.query(
            `SELECT (SELECT count(*)::int FROM leave_requests WHERE replaces_id IS NULL AND cancelled_at IS NULL) AS leaves,
              (SELECT count(*)::int FROM approvals WHERE closed_reason IS NOT NULL) AS reasons`,
          )
          assert.deepEqual(rows, [{ leaves: 2, reasons: 0 }])
          // A change can only point at another leave of the same company.
          for (const [target, code] of [
            ['booked-sand', '23503'],
            ['booked-moon', '23514'],
          ]) {
            await db.query('SAVEPOINT refused')
            await assert.rejects(
              db.query(`UPDATE leave_requests SET replaces_id=$1 WHERE tenant_id='moon'`, [target]),
              { code },
            )
            await db.query('ROLLBACK TO SAVEPOINT refused')
          }
        }
        if (version === '043') {
          // Only a request for a shift in progress may leave the clock-out open, and the other rules stay.
          const start = (
            original,
            target = "'open'",
          ) => `INSERT INTO staff_requests(tenant_id,member_id,shift_id,
              shift_version,original_start,original_end,requested_start,reason)
            VALUES ('sand','staff1',${target},1,'2026-12-15T00:00Z',${original},'2026-12-14T23:50Z','출근 시각')`
          const checks = await db.query(
            "SELECT 1 FROM pg_constraint WHERE conrelid='staff_requests'::regclass AND contype='c'",
          )
          assert.equal(checks.rowCount, 12)
          await db.query('SAVEPOINT start_only')
          await db.query(start('NULL'))
          for (const text of [
            start("'2026-12-15T09:00Z'"),
            start('NULL', 'NULL'),
            "UPDATE staff_requests SET requested_end=NULL WHERE tenant_id='sand' AND id='before'",
          ]) {
            await db.query('SAVEPOINT refused')
            await assert.rejects(db.query(text), { code: '23514' }, text)
            await db.query('ROLLBACK TO SAVEPOINT refused')
          }
          await db.query('ROLLBACK TO SAVEPOINT start_only')
        }
        if (upgrades[version].some((name) => name.endsWith('-mail.sql'))) {
          // The new mail tables start empty, and a mail can only name people of its own company.
          const write = (sender) =>
            db.query(
              `INSERT INTO mail_messages(tenant_id,sender_id,from_name,from_address,state)
               VALUES('sand',$1,'김하늘','min@sand.mingle.test','sent')`,
              [sender],
            )
          assert.equal((await db.query('SELECT 1 FROM mail_messages')).rowCount, 0)
          await db.query('SAVEPOINT mail')
          await write('staff1')
          await assert.rejects(write('staff3'), { code: '23503' })
          await db.query('ROLLBACK TO SAVEPOINT mail')
        }
        if (version === '052') {
          // No existing form lets the leads approve, and drafts written with it stay valid.
          const { rows } = await db.query(
            `SELECT tenant_id,bool_or(lead_route) AS on,max(version) AS version FROM approval_forms
              GROUP BY tenant_id ORDER BY tenant_id`,
          )
          assert.deepEqual(rows, [
            { tenant_id: 'moon', on: false, version: 1 },
            { tenant_id: 'sand', on: false, version: 1 },
          ])
        }
        if (version === '053') {
          // Requests from before are corrections, and one that was approved keeps its history.
          const { rows } = await db.query(
            "SELECT tenant_id,kind FROM staff_requests WHERE id='before' ORDER BY tenant_id",
          )
          assert.deepEqual(rows, [
            { tenant_id: 'moon', kind: 'correction' },
            { tenant_id: 'sand', kind: 'correction' },
          ])
          await db.query('SAVEPOINT overtime')
          await db.query(`INSERT INTO staff_shifts(tenant_id,id,member_id,mode,location,work_policy_version,policy,
              time_zone,work_date,started_at,ended_at,effective_start,effective_end)
            SELECT 'sand','late','staff1','fixed','office',1,'{}','Asia/Seoul','2026-12-16',s,e,s,e
            FROM (VALUES ('2026-12-16T00:00:20Z'::timestamptz,'2026-12-16T11:10:40Z'::timestamptz)) w(s,e)`)
          const overtime = (
            from,
            until,
            tenant = 'sand',
          ) => `INSERT INTO staff_requests(tenant_id,id,member_id,kind,
              shift_id,shift_version,original_start,original_end,requested_start,requested_end,reason)
            VALUES('${tenant}','late','staff1','overtime','late',1,'2026-12-16T00:00:20Z','2026-12-16T11:10:40Z',
              '2026-12-16T${from}Z','2026-12-16T${until}Z','업무 마감')`
          // An older server that takes it for a correction would overwrite the record with it.
          const correction = (
            id,
          ) => `INSERT INTO staff_corrections(tenant_id,shift_id,request_id,actor_id,reason,
              previous_start,previous_end,started_at,ended_at,decided_at)
            SELECT tenant_id,shift_id,id,member_id,reason,original_start,original_end,requested_start,requested_end,now()
            FROM staff_requests WHERE tenant_id='sand' AND id='${id}'`
          const refused = async (text, code) => {
            await db.query('SAVEPOINT refused')
            await assert.rejects(
              db.query(text).then(() => db.query('SET CONSTRAINTS ALL IMMEDIATE')),
              { code },
              text,
            )
            await db.query('ROLLBACK TO SAVEPOINT refused')
          }
          await refused(overtime('09:00', '11:11'), '23514')
          await refused(overtime('09:00', '11:10', 'moon'), '23503')
          // A day off counts from the first minute, which had begun already.
          await db.query(overtime('00:00', '11:10'))
          await refused(correction('late'), '23503')
          await refused(overtime('09:00', '11:10').replace("'late'", "'second'"), '23505')
          await db.query(correction('before'))
          await db.query('ROLLBACK TO SAVEPOINT overtime')
        }
        if (version === '055') {
          // Mail joins the old defaults only; a selection someone made stays as it was.
          const { rows } = await db.query(
            `SELECT tenant_id,device_id,'mail'=ANY(enabled_types) AS mail FROM notification_devices ORDER BY 1,2`,
          )
          assert.deepEqual(
            rows.map((row) => [row.tenant_id, row.device_id, row.mail]),
            [
              ['moon', 'default', true],
              ['sand', 'default', true],
              ['sand', 'more', false],
              ['sand', 'none', false],
            ],
          )
          const forced = await db.query(
            "SELECT relforcerowsecurity AS forced FROM pg_class WHERE oid='notification_devices'::regclass",
          )
          assert.equal(forced.rows[0].forced, true)
        }
        if (version === '056') {
          // Nobody starts with an order, and one cannot be kept under another company.
          const order = (tenant) =>
            `INSERT INTO member_menus(tenant_id,member_id,pc) VALUES('${tenant}','staff1','{chat}')`
          await db.query('SAVEPOINT menus')
          assert.equal((await db.query('SELECT 1 FROM member_menus')).rowCount, 0)
          await db.query(order('sand'))
          await assert.rejects(db.query(order('moon')), { code: '23503' })
          await db.query('ROLLBACK TO SAVEPOINT menus')
        }
        if (version === '058') {
          const used = async () =>
            Object.fromEntries(
              (
                await db.query(`SELECT coalesce(m.id,a.surface) AS id,a.signed_in AS used FROM accounts a
                  LEFT JOIN members m ON m.account_id=a.id WHERE NOT a.archived`)
              ).rows.map((row) => [row.id, row.used]),
            )
          const expected = {
            platform: true,
            staff1: true,
            staff2: true,
            staff3: true,
            unused: false,
            wrote: true,
          }
          assert.deepEqual(await used(), expected)
          const { rows: forced } = await db.query(
            `SELECT count(*)::int AS n FROM pg_class WHERE relforcerowsecurity
              AND oid IN ('members'::regclass,'messages'::regclass,'audit'::regclass)`,
          )
          assert.equal(forced[0].n, 3)
          // What the server from 057 does beside the new one: issue again, issue for somebody new, first sign-in.
          await db.query(
            "UPDATE accounts SET temporary_until=now()+interval '3 days' WHERE id IN ('q','unused')",
          )
          assert.deepEqual(await used(), expected)
          await db.query("UPDATE accounts SET temporary_until=NULL WHERE id='unused'")
          assert.deepEqual(await used(), { ...expected, unused: true })
        }
        if (version === '060') {
          // Only an address its member registered stays with administrator or HR rights.
          const { rows } = await db.query(`SELECT m.id,a.personal_email IS NOT NULL AS kept,
              a.personal_email_self OR NOT (coalesce((m.roles->>'admin')::boolean,false) OR coalesce((m.roles->>'hrAll')::boolean,false)
                OR coalesce(jsonb_array_length(m.roles->'hrTeamIds'),0)>0) AS expected
            FROM accounts a JOIN members m ON m.account_id=a.id WHERE NOT a.archived`)
          assert.ok(rows.every(({ kept, expected }) => kept === expected))
          const kept = Object.fromEntries(rows.map((row) => [row.id, row.kept]))
          assert.deepEqual([kept.unused, kept.staff3, kept.wrote, kept.staff2], [false, false, true, true])
          const { rows: forced } = await db.query(
            "SELECT relforcerowsecurity AS forced FROM pg_class WHERE oid='members'::regclass",
          )
          assert.ok(forced[0].forced)
        }
        if (version === '061') {
          const found = async () =>
            (
              await db.query(`SELECT id,done_at='2026-11-02T00:00:00Z' AS kept,done_at=now() AS today FROM tasks
                WHERE id IN ('edited','untouched','open') ORDER BY id,tenant_id`)
            ).rows
          const done = await found()
          assert.ok(done.length >= 3)
          for (const { id, kept, today } of done)
            assert.deepEqual(
              [kept, today],
              { edited: [true, false], untouched: [false, true], open: [null, null] }[id],
            )
          // What the server from 060 does beside the new one: finish a task, and take one up again.
          await db.query(
            `UPDATE tasks SET status='done' WHERE id='open'; UPDATE tasks SET status='doing' WHERE id='edited'`,
          )
          for (const { id, today } of await found()) assert.equal(today, id === 'edited' ? null : true)
          const { rows: forced } = await db.query(
            "SELECT relforcerowsecurity AS forced FROM pg_class WHERE oid='tasks'::regclass",
          )
          assert.ok(forced[0].forced)
          await db.query("DELETE FROM tasks WHERE id IN ('edited','untouched','open')")
        }
        if (version === '062') {
          // Nothing recorded before is mailed. The server may clear what is due, but not rewrite the history.
          const { rows } = await db.query(
            'SELECT count(*)::int AS entries,count(mail_due)::int AS due FROM global_activity',
          )
          assert.ok(rows[0].entries > 0)
          assert.equal(rows[0].due, 0)
          const { rows: allowed } =
            await db.query(`SELECT column_name FROM information_schema.column_privileges
            WHERE table_schema='rehearsal' AND table_name='global_activity' AND grantee='mingle_runtime'
              AND privilege_type='UPDATE'`)
          assert.deepEqual(allowed, [{ column_name: 'mail_due' }])
        }
        if (version === '059') {
          const { rows } = await db.query(
            'SELECT count(*)::int AS entries,sum(minutes)::int AS minutes,count(moved_from)::int AS moved FROM leave_entries',
          )
          assert.deepEqual(rows, [{ entries: 5, minutes: 9120, moved: 0 }])
          const post = (values) =>
            `INSERT INTO leave_entries(tenant_id,member_id,leave_type,until_date,actor_id,from_date,kind,minutes,periodic,
              request_id,reversal_of,moved_from) SELECT 'moon',member_id,'annual','2028-01-01','system',${values}
              FROM leave_requests WHERE tenant_id='moon'`
          const grant = (from, moved = 'NULL') => post(`'${from}','grant',4800,true,NULL,NULL,${moved}`)
          for (const [text, code] of [
            // Nothing is granted or taken twice, as before.
            [grant('2027-01-01'), '23505'],
            [post("'2027-01-01','debit',-480,false,id,NULL,NULL"), '23505'],
            [grant('2027-01-04', "'refund'"), '23503'],
            [post("'2027-01-01','grant',480,false,NULL,'grant',NULL"), '23514'],
          ]) {
            await db.query('SAVEPOINT refused')
            await assert.rejects(db.query(text), { code }, text)
            await db.query('ROLLBACK TO SAVEPOINT refused')
          }
          // A grant is taken back and given again in the same period only by naming the first one.
          await db.query('SAVEPOINT moved')
          await db.query(post("'2027-01-01','adjustment',-4800,false,NULL,'grant',NULL"))
          await db.query(grant('2027-01-01', "'grant'"))
          await assert.rejects(db.query(grant('2027-01-01', "'grant'")), { code: '23505' })
          await db.query('ROLLBACK TO SAVEPOINT moved')
        }
        const counts = await db.query(
          'SELECT (SELECT count(*)::int FROM tenants) companies, (SELECT count(*)::int FROM tasks) tasks',
        )
        assert.deepEqual(counts.rows[0], { companies: 2, tasks: 1 })
      }
    } finally {
      await db.query('ROLLBACK')
    }
  })
}

// Reuse the same disposable DB. Never point this rehearsal at a remote database.
async function rehearseStaging(db) {
  const query = async (text, params) => (await db.query(text, params)).rows
  await db.query('SAVEPOINT staging')
  await db.query(
    'CREATE SCHEMA mingle_release; CREATE TABLE mingle_release.migrations AS TABLE public.migrations',
  )
  const files = await query('SELECT name,checksum FROM mingle_release.migrations ORDER BY name')
  const next = async (offset, source) => ({
    name: String(files.length + offset).padStart(3, '0') + '-test.sql',
    source,
    checksum: await digest(source),
  })
  const add = await next(1, 'CREATE TABLE probe(i int); INSERT INTO probe VALUES (42);')
  const remove = await next(2, 'UPDATE probe SET i=7; DELETE FROM probe; DROP TABLE probe;')
  const broken = await next(2, 'SELECT 1/0;')
  assert.equal((await migrate(query, files)).applied, 0)
  await assert.rejects(migrate(query, [...files, { ...add, source: 'SELECT 1;' }]), /invalid_source/)
  await assert.rejects(
    migrate(query, [{ ...files[0], checksum: '0'.repeat(64) }, ...files.slice(1)]),
    /ledger_mismatch/,
  )
  await db.query('SAVEPOINT pending')
  await assert.rejects(migrate(query, [...files, add, broken]), (e) => e.code === '22012')
  await db.query('ROLLBACK TO SAVEPOINT pending')
  assert.equal((await query("SELECT to_regclass('mingle_release.probe') AS t"))[0].t, null)
  assert.equal((await migrate(query, [...files, add, remove])).applied, 2)
  assert.equal((await migrate(query, [...files, add, remove])).applied, 0)
  await assert.rejects(migrate(query, files), /ledger_mismatch/)
  await db.query('ROLLBACK TO SAVEPOINT staging')
  await db.query('RELEASE SAVEPOINT staging')
}
