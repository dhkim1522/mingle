// Build a one-time migration locally. Keep verifiers, env material and the guide out of Git.
import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { resetOperator } from './operator-otp.mjs'

const root = fileURLToPath(new URL('../apps/server/', import.meta.url))
const target = resolve(root, '.local/pilot')
const read = (name) => readFileSync(resolve(target, name), 'utf8')
const write = (name, value) => writeFileSync(resolve(target, name), value, { mode: 0o600 })
const requireServer = createRequire(resolve(root, 'package.json'))

const { Client, escapeLiteral: q } = requireServer('pg')
const command = process.argv[2]
const token = () => randomBytes(32).toString('base64url')
process.umask(0o077)
mkdirSync(target, { recursive: true, mode: 0o700 })

function verifier(password) {
  const salt = randomBytes(16)
  const salted = pbkdf2Sync(password, salt, 4096, 32, 'sha256')
  const derive = (label) => createHmac('sha256', salted).update(label).digest()
  const stored = createHash('sha256').update(derive('Client Key')).digest('base64')
  return [
    'SCRAM-SHA-256',
    '4096:' + salt.toString('base64'),
    stored + ':' + derive('Server Key').toString('base64'),
  ].join('$')
}
async function prepare() {
  const { hashPassword } = requireServer('./dist/password.js')
  const [project, dbHost] = process.argv.slice(3)
  if (!/^[a-z]{20}$/.test(project) || !/^aws-\d+-[a-z\d-]+\.pooler\.supabase\.com$/.test(dbHost))
    throw Error('Check pilot project and session host')
  const marker = resolve(target, 'web.env')
  if (!existsSync(marker)) {
    const parts = { project, dbHost, password: token(), signing: token() }
    write('web.env', 'MINGLE_WEB=' + Buffer.from(JSON.stringify(parts)).toString('base64url'))
    write(
      'accounts.json',
      JSON.stringify(
        Object.fromEntries(
          ['min', 'yun', 'sol', 'jin', 'owner'].map((alias) => [alias, token().slice(0, 24)]),
        ),
      ),
    )
  }
  const cfg = load()
  if (project !== cfg.project || dbHost !== cfg.dbHost) throw Error('Project mismatch')
  const roles = [
    ['min', '김하늘', '모래상자 최고관리자 · 인사 담당 · 제품팀장'],
    ['yun', '이윤서', '모래상자 제품팀 구성원'],
    ['sol', '박솔', '모래상자 디자인팀 구성원'],
    ['jin', '최진', '달빛정원 최고관리자 · 제품팀장'],
    ['owner', '플랫폼 운영자', '운영자 전용'],
  ]
  const passwords = JSON.parse(read('accounts.json'))
  const lines = [
    '# 밍글 웹 시범판 테스트 계정',
    '',
    '[로그인](https://mingle-staging-probe.onrender.com/login) · [관리자 시스템](https://mingle-staging-probe.onrender.com/admin) · [플랫폼 운영](https://mingle-staging-probe.onrender.com/platform)',
    '',
    '김하늘로 모래상자에 로그인하고 다른 브라우저 프로필에서 이윤서로 로그인하면 두 사람의 결재와 대화를 확인할 수 있어요. 운영자 계정은 플랫폼 운영에서만 사용합니다. 시범 계정은 모두 아이디와 비밀번호로 로그인합니다.',
    '',
    '가상 자료 전용입니다. 접근 정보는 본인만 보관하세요. 비밀번호를 직접 변경하면 이 파일은 갱신되지 않아요.',
    '',
  ]
  const common = `SELECT pg_advisory_xact_lock(92171);
 SET LOCAL search_path=mingle_release,pg_temp;
 CREATE TABLE IF NOT EXISTS migrations(name text PRIMARY KEY,checksum text NOT NULL);`
  const sql = [
    `BEGIN;
 CREATE ROLE mingle_runtime LOGIN NOINHERIT NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD ${q(verifier(cfg.password))};
 CREATE SCHEMA mingle_release;
 REVOKE ALL ON SCHEMA mingle_release FROM PUBLIC;
 GRANT USAGE ON SCHEMA mingle_release TO mingle_runtime;
 ALTER ROLE mingle_runtime SET search_path=mingle_release,pg_temp;
 ALTER ROLE mingle_runtime SET statement_timeout='18s';
 ${common}`,
  ]
  const hashes = []
  for (const file of readdirSync(resolve(root, 'sql'))
    .filter((x) => /^\d+[-\w]+\.sql$/.test(x))
    .sort()) {
    const text = readFileSync(resolve(root, 'sql', file), 'utf8')
    const checksum = createHash('sha256').update(text).digest('hex')
    hashes.push([file, checksum])
    sql.push(
      text
        .replace('REVOKE CREATE ON SCHEMA public FROM PUBLIC;', '')
        .replace(
          'SET search_path = pg_catalog,public AS',
          'SET search_path = pg_catalog,mingle_release,pg_temp AS',
        ),
      `INSERT INTO migrations VALUES (${q(file)},${q(checksum)});`,
    )
  }
  sql.push(`INSERT INTO tenants(id,name,state,theme,time_zone,domain) VALUES
   ('sand','모래상자','active','lilac','Asia/Seoul','sand.mingle.test'),
   ('moon','달빛정원','active','forest','Asia/Seoul','moon.mingle.test');`)
  for (const [id, name, role] of roles) {
    const hash = await hashPassword(passwords[id])
    const tenant = id === 'owner' ? null : id === 'jin' ? 'moon' : 'sand'
    const email = id + '@' + (tenant ? tenant + '.' : '') + 'mingle.test'
    sql.push(
      `INSERT INTO accounts(id,email,display_name,password_hash,surface,company_id) VALUES (${q(id)},${q(email)},${q(name)},${q(hash)},${q(tenant ? 'app' : 'platform')},${tenant ? q(tenant) : 'NULL'});`,
    )
    lines.push(`## ${name} · ${role}`, '', `- ${email}`, `- ${passwords[id]}`, '')
  }
  sql.push(` INSERT INTO teams(tenant_id,id,name) SELECT t.id,d.id,d.name FROM tenants t CROSS JOIN (VALUES ('product','제품팀'),('design','디자인팀')) d(id,name);
 INSERT INTO members(tenant_id,account_id,display_name,status,is_owner,roles)
 SELECT d.org,d.who,a.display_name,'active',d.admin,jsonb_build_object('admin',d.admin,'hrAll',d.admin AND d.org='sand','hrTeamIds','[]'::jsonb,
    'leadTeamIds',CASE WHEN d.admin THEN '["product"]'::jsonb ELSE '[]'::jsonb END)
 FROM (VALUES ('sand','min',true),('sand','yun',false),('sand','sol',false),('moon','jin',true)) d(org,who,admin)
 JOIN accounts a ON a.id=d.who;
 INSERT INTO team_members SELECT m.tenant_id,t.id,m.id FROM members m JOIN teams t ON t.tenant_id=m.tenant_id
 WHERE m.roles->>'admin'='true' OR (t.id='design')=(m.account_id='sol');`)
  // Migrations ran before these companies existed, so fill their starter forms now.
  for (const name of ['030-default-forms', '039-transfer-form'])
    sql.push(readFileSync(resolve(root, `sql/${name}.sql`), 'utf8'))
  sql.push(readFileSync(resolve(root, 'sample.sql'), 'utf8'))
  sql.push(`REVOKE ALL ON ALL TABLES IN SCHEMA mingle_release FROM PUBLIC,anon,authenticated;
 REVOKE ALL ON ALL FUNCTIONS IN SCHEMA mingle_release FROM PUBLIC,anon,authenticated;
 REVOKE ALL ON SCHEMA mingle_release FROM anon,authenticated;
 COMMIT;
 SELECT count(*) AS installed_migrations FROM mingle_release.migrations;`)
  write('bootstrap.sql', sql.join('\n'))
  write('checksums.json', JSON.stringify(hashes))
  write('accounts.md', lines.join('\n'))
  console.log('Pilot setup generated locally. Keep the entire directory private.')
}
function load() {
  return JSON.parse(Buffer.from(read('web.env').slice('MINGLE_WEB='.length), 'base64url').toString())
}
async function connect() {
  const cfg = load()
  const client = new Client({
    user: 'mingle_runtime.' + cfg.project,
    host: cfg.dbHost,
    database: 'postgres',
    port: 5432,
    password: cfg.password,
    ssl: {
      ca: readFileSync(new URL('./probe/supabase-root-2021.crt', import.meta.url), 'utf8'),
      rejectUnauthorized: true,
    },
    connectionTimeoutMillis: 10000,
  })
  await client.connect()
  await client.query('SET search_path=mingle_release,pg_temp')
  return client
}
async function resetOtp() {
  const email = process.argv[3]
  if (!email) throw Error('Operator email required')
  const client = await connect()
  try {
    await resetOperator(client, email)
    console.log('Authenticator app removed and sessions ended. Register a new app at the next sign-in.')
  } finally {
    await client.end()
  }
}
async function inspect() {
  const client = await connect()
  try {
    const {
      rows: [row],
    } = await client.query(`SELECT current_user='mingle_runtime' AS restricted,
     (SELECT count(*)::int FROM tenants) AS tenants, (SELECT count(*)::int FROM members) AS unscoped,
     has_schema_privilege(current_user,'mingle_release','CREATE') AS can_create`)
    if (!row.restricted || row.unscoped !== 0 || row.can_create || row.tenants < 2)
      throw Error('Unexpected scope')
    console.log('Runtime verified. No unscoped membership rows or schema creation privileges.')
    const data = await client.query(`SELECT id,domain FROM tenants`)
    for (const { id } of data.rows) {
      await client.query('BEGIN READ ONLY')
      await client.query("SELECT set_config('mingle.tenant',$1,true)", [id])
      const {
        rows: [company],
      } = await client.query(
        `SELECT count(*) FILTER (WHERE is_owner AND status='active')=1 AS owned,
         bool_and(a.company_id=m.tenant_id AND NOT a.archived) AS bound
       FROM members m JOIN accounts a ON a.id=m.account_id WHERE m.tenant_id=$1`,
        [id],
      )
      await client.query('ROLLBACK')
      if (!company.owned || !company.bound) throw Error('Company account binding failed')
    }
    console.log('Single owner and matching account bindings verified for each company.')
    await client.query('SELECT work_mode FROM leave_requests LIMIT 0')
    await client.query('SELECT last_at FROM login_attempts LIMIT 0')
    const {
      rows: [status],
    } = await client.query(`SELECT
     (SELECT count(*)::int FROM realtime_events) AS unscoped,
     relrowsecurity AND relforcerowsecurity AS rls,
     has_table_privilege(current_user,oid,'UPDATE') AS rewritable
     FROM pg_class WHERE oid='realtime_events'::regclass`)
    if (!status.rls || status.rewritable || status.unscoped) throw Error('Unexpected realtime access')
    await client.query(
      'SELECT reply_seq FROM messages LIMIT 0; SELECT cancelled_at,cancelled_by FROM leave_requests LIMIT 0; SELECT leave_type_name,reversal_of FROM leave_entries LIMIT 0',
    )
    const {
      rows: [recovery],
    } = await client.query(`SELECT
     relrowsecurity AND relforcerowsecurity AS rls,
     (SELECT count(*)::int FROM approval_recoveries) AS unscoped,
     has_table_privilege('anon',oid,'SELECT') OR has_table_privilege('authenticated',oid,'SELECT') AS exposed
     FROM pg_class WHERE oid='approval_recoveries'::regclass`)
    if (!recovery.rls || recovery.exposed || recovery.unscoped) throw Error('Unexpected recovery access')
    console.log('PASS · 012 isolated outbox, replies, leave reversals and private recoveries')
    if (process.argv[3] === '012') return
    await client.query(
      'SELECT personal_email,link_nonce,link_expires,link_requested,mail_due FROM accounts LIMIT 0',
    )
    console.log('PASS · 013 account mail, isolated outbox, replies, leave reversals and private recoveries')
    if (process.argv[3] === '013') return
    await client.query('SELECT notice_id FROM push_deliveries LIMIT 0')
    console.log('PASS · 014 notification delivery')
    if (process.argv[3] === '014') return
    await client.query('SELECT message_edits FROM rooms LIMIT 0')
    const trigger = await client.query(`SELECT 1 FROM pg_trigger
     WHERE tgrelid='messages'::regclass AND tgname='room_message_edits' AND tgenabled IN ('O','A')`)
    if (!trigger.rowCount) throw Error('Missing message version trigger')
    console.log('PASS · 015 room message versions')
    if (['015', '022', '023'].includes(process.argv[3])) return
    await client.query('SELECT edited_at FROM messages LIMIT 0')
    const edits = await client.query(`SELECT 1 FROM pg_trigger
      WHERE tgrelid='messages'::regclass AND tgname='room_message_edits' AND tgenabled IN ('O','A')
        AND pg_get_triggerdef(oid) LIKE '%edited_at%'`)
    if (!edits.rowCount) throw Error('Missing message edit trigger')
    console.log('PASS · 024 message edits')
    if (['024', '025'].includes(process.argv[3])) return
    await client.query('SELECT joined_at,invited_by FROM room_members LIMIT 0; SELECT kind,invited_ids FROM messages LIMIT 0')
    console.log('PASS · 026 chat invitations')
    if (process.argv[3] === '026') return
    await client.query('SELECT forwarded FROM messages LIMIT 0')
    console.log('PASS · 027 message forwarding')
    if (process.argv[3] === '027') return
    await client.query(
      `SELECT name_version FROM rooms LIMIT 0; SELECT pinned_at,alerts,hidden_seq FROM room_members LIMIT 0;
       SELECT kind,mention_all FROM messages LIMIT 0; SELECT member_id FROM message_mentions LIMIT 0;
       SELECT mention FROM notices LIMIT 0`,
    )
    const queue = await client.query(
      "SELECT 1 FROM pg_proc WHERE proname='queue_notification' AND prosrc LIKE '%NEW.mention%'",
    )
    if (!queue.rowCount) throw Error('Missing mention-aware notification queue')
    console.log('PASS · 028 room preferences, leaving, renaming and mentions')
    if (process.argv[3] === '028') return
    await client.query('SELECT body,posted_by,edited_at,ended_at,version FROM room_notices LIMIT 0')
    const current = await client.query(
      "SELECT 1 FROM pg_indexes WHERE indexname='room_notices_current' AND indexdef LIKE '%WHERE (ended_at IS NULL)%'",
    )
    if (!current.rowCount) throw Error('Missing current room notice index')
    console.log('PASS · 029 room notices')
    if (['029', '030', '031'].includes(process.argv[3])) return
    await client.query('SELECT position FROM teams LIMIT 0')
    console.log('PASS · 032 organization order')
    if (process.argv[3] === '032') return
    await client.query('SELECT enabled,networks,version FROM attendance_networks LIMIT 0')
    await client.query('SELECT blocked_at,blocked_shift FROM staff_requests LIMIT 0')
    console.log('PASS · 033 attendance network')
    if (process.argv[3] === '033') return
    for (const table of ['tasks', 'events', 'company_events'])
      await client.query(`SELECT updated_by,updated_version FROM ${table} LIMIT 0`)
    console.log('PASS · 034 last editors')
    if (process.argv[3] === '034') return
    for (const table of ['tasks', 'events', 'company_events'])
      await client.query(`SELECT updated_at FROM ${table} LIMIT 0`)
    console.log('PASS · 035 last updates')
    if (process.argv[3] === '035') return
    await client.query('SELECT reason,scope_id,collection FROM global_activity LIMIT 0')
    const viewed = await client.query("SELECT 1 FROM pg_indexes WHERE indexname='global_activity_viewed'")
    if (!viewed.rowCount) throw Error('Missing operator activity index')
    console.log('PASS · 036 operator activity')
    if (process.argv[3] === '036') return
    const { rows: open } = await client.query(
      `SELECT indexname FROM pg_indexes WHERE schemaname=current_schema() AND indexname IN
        ('staff_open_shift','staff_open_shift_day','staff_one_unfinished','staff_one_unfinished_day') ORDER BY 1`,
    )
    if (open.map((row) => row.indexname).join() !== 'staff_one_unfinished_day,staff_open_shift_day')
      throw Error('Missing per-day open shift indexes')
    await client.query('SELECT submitted_at FROM approvals LIMIT 0')
    console.log('PASS · 037 home')
    if (process.argv[3] === '037') return
    await client.query('SELECT detail FROM audit LIMIT 0')
    const projects = await client.query("SELECT 1 FROM pg_indexes WHERE indexname='audit_projects'")
    if (!projects.rowCount) throw Error('Missing project history index')
    console.log('PASS · 038 work history')
  } finally {
    await client.end()
  }
}
function upgrade() {
  const upgrades = JSON.parse(readFileSync(new URL('./upgrades.json', import.meta.url), 'utf8'))
  const version = process.argv[3] ?? Object.keys(upgrades).sort().at(-1)
  const plan = upgrades[version]
  if (!Array.isArray(plan)) throw Error('Unknown migration')
  const previous = Number(plan[0].slice(0, 3)) - 1
  const changes = plan
    .map((name) => {
      const source = readFileSync(resolve(root, 'sql', name), 'utf8')
      const checksum = createHash('sha256').update(source).digest('hex')
      return source + '\nINSERT INTO migrations(name,checksum) VALUES (' + q(name) + ',' + q(checksum) + ');'
    })
    .join('\n')
  const prior = readdirSync(resolve(root, 'sql'))
    .filter((f) => /^\d{3}-.*[.]sql$/.test(f) && Number(f.slice(0, 3)) <= previous)
    .sort()
  if (prior.length !== previous) throw Error('Missing prerequisites')
  const expected = prior
    .map(
      (file) =>
        `(${q(file)},${q(
          createHash('sha256')
            .update(readFileSync(resolve(root, 'sql', file)))
            .digest('hex'),
        )})`,
    )
    .join(',\n')
  const migration = `BEGIN;
SET LOCAL search_path=mingle_release,pg_temp;
SET LOCAL lock_timeout='5s';
SELECT pg_advisory_xact_lock(92171);
DO $precheck$
BEGIN
 IF (SELECT count(*) FROM migrations)<>${previous} OR EXISTS (
    (VALUES ${expected}) EXCEPT SELECT name,checksum FROM migrations
 ) THEN RAISE EXCEPTION 'Expected migrations through ${String(previous).padStart(3, '0')}'; END IF;
END $precheck$;
${changes}
${version === '012' ? 'REVOKE ALL ON approval_recoveries FROM PUBLIC,anon,authenticated;' : ''}
${version === '014' ? 'REVOKE ALL ON notification_preferences,notification_devices,push_subscriptions,push_deliveries FROM PUBLIC,anon,authenticated;' : ''}
SET CONSTRAINTS ALL IMMEDIATE;
COMMIT;
SELECT count(*) AS applied, '${version}' AS release FROM mingle_release.migrations;`
  write('upgrade-' + version + '.sql', migration)
  console.log('Migration prepared locally for the existing pilot. Review and apply once as schema owner.')
}
try {
  if (command === 'prepare') await prepare()
  else if (command === 'upgrade') upgrade()
  else if (command === 'verify') await inspect()
  else if (command === 'reset-otp') await resetOtp()
  else throw Error('Unknown action')
} catch (error) {
  console.error('Pilot action failed', error.code ?? error.name)
  process.exitCode = 1
}
