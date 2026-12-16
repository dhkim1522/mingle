import { readFileSync, readdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { fixture } from './managed-login.mjs'

// Recreate the old two-company pilot in a transactional schema. The fixture
// connection can only point at the disposable PostgreSQL instance.
export async function migrateLegacy(origin) {
  await fixture(origin, async (db) => {
    await db.query('BEGIN')
    try {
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
        const apply = async () => {
          for (const name of upgrades[version]) await db.query(readFileSync(folder + name, 'utf8'))
          await db.query('SET CONSTRAINTS ALL IMMEDIATE')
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
        await apply()
        await db.query('RELEASE SAVEPOINT batch')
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
