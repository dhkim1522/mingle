import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { api } from './access.mjs'
import { put } from './mail-box.mjs'
import { docker, fixture, localDirectory, testPort, testSite } from './managed-login.mjs'
import { registration } from './notifications.mjs'

const server = createRequire(new URL('../../apps/server/package.json', import.meta.url))
const { Client } = server('pg')
const origin = testSite
const transient = [
  'sessions',
  'push_subscriptions',
  'push_deliveries',
  'resets',
  'tickets',
  'commands',
  'pilot_mail',
  'login_attempts',
  'realtime_events',
  'approval_recoveries',
  'recovery_requests',
  'account_mails',
]
const digest = (data) => createHash('sha256').update(data).digest('hex')

// No cloud URL, user-supplied target, or Docker service name is accepted.
// The active connection and pg_dump must refer to the same disposable cluster.
function dockerRunner() {
  const container = execFileSync('docker', [
    'ps',
    '-q',
    '--filter',
    'label=com.docker.compose.project=mingle-app-test',
    '--filter',
    'label=com.docker.compose.service=postgres',
  ])
    .toString()
    .trim()
  assert.match(container, /^[0-9a-f]{12,64}$/)
  return (command, args, input) =>
    execFileSync('docker', ['exec', '-i', container, command, '-U', 'postgres', ...args], {
      input,
      maxBuffer: 32 * 1024 * 1024,
      timeout: 30000,
    })
}

function nativeRunner(password) {
  const { binPath } = server('@serve-tools/postgres')
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^PG/i.test(key)))
  return (command, args, input) =>
    execFileSync(
      binPath(command),
      ['-h', '127.0.0.1', '-p', String(testPort + 1), '-U', 'postgres', '-w', ...args],
      {
        env: { ...env, PGPASSWORD: password },
        input,
        maxBuffer: 32 * 1024 * 1024,
        timeout: 30000,
      },
    )
}

async function snapshot(db) {
  const run = docker ? dockerRunner() : nativeRunner(db.password)
  const identity = 'SELECT system_identifier::text AS id FROM pg_control_system()'
  assert.equal(
    run('psql', ['-XAt', '-d', 'mingle', '-c', identity]).toString().trim(),
    (await db.query(identity)).rows[0].id,
  )
  const image = run('pg_dump', [
    '-Fc',
    '-d',
    'mingle',
    ...transient.map((table) => '--exclude-table-data=public.' + table),
  ])
  return (database) => run('pg_restore', ['-d', database, '--single-transaction', '--exit-on-error'], image)
}

// Both the damaged service and the recovery source are disposable, isolated
// databases. No app server, mail sender or event consumer connects to either.
async function isolated(db, load, fn) {
  const database = 'rehearsal_' + randomBytes(12).toString('hex')
  await db.query('CREATE DATABASE ' + database)
  const copy = new Client({
    host: '127.0.0.1',
    port: testPort + 1,
    user: 'postgres',
    password: db.password,
    database,
  })
  try {
    load(database)
    await copy.connect()
    for (const name of transient) {
      assert.equal((await copy.query(`SELECT 1 FROM ${name} LIMIT 1`)).rowCount, 0, name)
    }
    return await fn(copy)
  } finally {
    await copy.end()
    await db.query('DROP DATABASE ' + database)
  }
}

// Keep the serialized rows in PostgreSQL's text form. JavaScript Date would
// truncate microseconds, and IEEE-754 numbers would lose numeric rank precision.
async function rows(db, table, tenant) {
  assert.match(table, /^[a-z][a-z0-9_]*$/)
  const column = table === 'tenants' ? 'id' : table === 'accounts' ? 'company_id' : 'tenant_id'
  const data = await db.query(
    `SELECT coalesce(json_agg(t ORDER BY row_to_json(t)::text COLLATE "C"),'[]')::text AS data
    FROM ${table} t WHERE ${column}=$1`,
    [tenant],
  )
  return data.rows[0].data
}
async function fingerprint(db, tables, tenant) {
  const result = {}
  for (const table of tables) result[table] = digest(await rows(db, table, tenant))
  return result
}

async function files(db, read) {
  // Mails that share a stored file name it once each.
  const { rows: items } =
    await db.query(`SELECT id,digest,bytes,contract_version,false AS mail FROM attachments
    WHERE tenant_id='sand' AND state='clean' AND draft_key IS NULL
    UNION ALL SELECT id,digest,bytes,NULL,false FROM drive_items WHERE tenant_id='sand' AND kind='file'
    UNION SELECT object_id,digest,bytes,NULL,true FROM mail_files WHERE tenant_id='sand' AND state='clean'`)
  assert.ok(items.some((item) => item.contract_version))
  assert.ok(items.some((item) => item.mail))
  const result = new Map()
  for (const { id, bytes, digest: hash } of items) {
    assert.match(id, /^[a-zA-Z0-9_-]+$/)
    const data = await read(id)
    assert.ok(data && data.length === bytes && digest(data) === hash, 'attachment digest mismatch')
    result.set(id, data)
  }
  return result
}

const tables = [
  'tasks',
  'task_sources',
  'leave_entries',
  'messages',
  'hr_contract_versions',
  'staff_corrections',
  'drive_items',
  'drive_previews',
  'drive_shares',
]
async function simulate(target) {
  // A later suspension and an update belonging to another company must survive.
  // Give the other company a task with exactly the same id as a damaged task.
  const sentinel = await target.query(`INSERT INTO tasks(tenant_id,id,team_id,created_by,title,rank)
    SELECT 'moon',t.id,'product',m.id,'보존할 타사 업무',999999
    FROM tasks t JOIN members m ON m.tenant_id='moon' AND m.is_owner
    WHERE t.tenant_id='sand' LIMIT 1`)
  assert.equal(sentinel.rowCount, 1)
  assert.equal(
    (
      await target.query(`UPDATE members SET status='suspended',version=version+1
    WHERE tenant_id='sand' AND account_id='yun' AND NOT is_owner`)
    ).rowCount,
    1,
  )
  const names =
    await target.query(`SELECT table_name FROM information_schema.columns WHERE table_schema='public'
    AND column_name='tenant_id' AND table_name NOT IN ('sessions','realtime_events') ORDER BY table_name`)
  const scoped = ['tenants', 'accounts', ...names.rows.map((r) => r.table_name)]
  const retained = scoped.filter((name) => !tables.includes(name))
  const moon = await fingerprint(target, scoped, 'moon')
  const sand = await fingerprint(target, retained, 'sand')
  // Representative damage in collaboration, leave, HR and attendance.
  for (const query of [
    "DELETE FROM task_sources WHERE tenant_id='sand'",
    "DELETE FROM tasks WHERE tenant_id='sand'",
    "DELETE FROM leave_entries WHERE tenant_id='sand'",
    "DELETE FROM drive_previews WHERE tenant_id='sand'",
    "DELETE FROM drive_shares WHERE tenant_id='sand'",
    "DELETE FROM drive_items WHERE tenant_id='sand'",
    "UPDATE messages SET body='손상' WHERE tenant_id='sand' AND body IS NOT NULL",
    "UPDATE staff_corrections SET reason='손상' WHERE tenant_id='sand'",
    "UPDATE hr_contract_versions SET title='손상' WHERE tenant_id='sand'",
  ]) {
    assert.ok((await target.query(query)).rowCount > 0, query)
  }
  return async () => {
    assert.deepEqual(await fingerprint(target, scoped, 'moon'), moon)
    assert.deepEqual(await fingerprint(target, retained, 'sand'), sand)
  }
}

// Apply the damaged subset only. Keep current permissions, accounts, policy,
// room membership, audit history, and all rows outside this customer untouched.
async function recover(target, backup, objects, dir, verify) {
  const expected = await fingerprint(backup, tables, 'sand')
  const restored = await files(backup, (id) => objects.get(id))
  for (const [id, data] of restored) await writeFile(join(dir, id), data, { mode: 0o600, flag: 'wx' })
  await target.query('BEGIN')
  try {
    for (const name of [
      'tasks',
      'task_sources',
      'leave_entries',
      'drive_items',
      'drive_previews',
      'drive_shares',
    ]) {
      const data = await rows(backup, name, 'sand')
      await target.query(
        `INSERT INTO ${name} SELECT * FROM json_populate_recordset(NULL::${name},$1)
        WHERE tenant_id='sand'`,
        [data],
      )
    }
    for (const [name, column, id] of [
      ['messages', 'body', 'id'],
      ['hr_contract_versions', 'title', 'version_id'],
      ['staff_corrections', 'reason', 'id'],
    ]) {
      const data = await rows(backup, name, 'sand')
      await target.query(
        `UPDATE ${name} t SET ${column}=b.${column} FROM json_populate_recordset(NULL::${name},$1) b
        WHERE t.tenant_id=b.tenant_id AND t.tenant_id='sand' AND t.${id}=b.${id}`,
        [data],
      )
    }
    await target.query('SET CONSTRAINTS ALL IMMEDIATE')
    assert.deepEqual(await fingerprint(target, tables, 'sand'), expected)
    const {
      rows: [integrity],
    } = await target.query(`SELECT
      (SELECT count(*)::int FROM leave_entries WHERE tenant_id='sand' AND kind='debit') AS debits,
      (SELECT count(*)::int FROM hr_contract_versions c JOIN attachments a
        ON a.tenant_id=c.tenant_id AND a.contract_version=c.version_id AND a.id=c.attachment_id
        WHERE c.tenant_id='sand' AND c.status='active' AND a.state='clean') AS contracts`)
    assert.ok(integrity.debits > 0 && integrity.contracts > 0)
    await files(target, (id) => readFile(join(dir, id)))
    await verify()
    // Recheck the restored tables with actual runtime RLS grants.
    await target.query("SET LOCAL ROLE mingle_runtime; SET LOCAL mingle.tenant='sand'")
    for (const name of tables) {
      const scope = await target.query(`SELECT DISTINCT tenant_id FROM ${name}`)
      assert.deepEqual(scope.rows, [{ tenant_id: 'sand' }])
    }
    await target.query('COMMIT')
    return restored.size
  } catch (error) {
    await target.query('ROLLBACK')
    throw error
  }
}

// Make the no-replay checks meaningful even when earlier tests signed out.
async function snapshotWithPush(db, keys) {
  const recipient = api(origin)
  const sender = api(origin)
  const [{ membershipId }] = await recipient.login('min', keys.min, 'sand')
  await sender.login('yun', keys.yun, 'sand')
  try {
    const id = randomUUID()
    const device = '/notifications/devices/' + id
    const { options } = await recipient.get(device)
    await recipient.request('PUT', device, { options, subscription: registration() })
    const room = await sender.post('/rooms', { kind: 'direct', otherMemberIds: [membershipId] }, [200, 201])
    await sender.post('/rooms/' + room.id + '/messages', {
      clientMessageId: randomUUID(),
      body: '복구 후 다시 보내지 않을 알림',
    })
    const queued = await db.query(
      `SELECT 1 FROM push_subscriptions JOIN push_deliveries USING (tenant_id,member_id,device_id)
        WHERE tenant_id='sand' AND device_id=$1 AND next_at IS NOT NULL`,
      [id],
    )
    assert.equal(queued.rowCount, 1)
    return await snapshot(db)
  } finally {
    for (const client of [recipient, sender])
      await client.request('DELETE', '/auth/sessions/current', undefined, 204)
  }
}
export async function restore(keys) {
  await fixture(origin, async (db) => {
    const organizations = await fingerprint(db, ['teams'], 'sand')
    await put(db, 'min', {
      from: '오세진',
      address: 'sejin@hanbit.example',
      subject: '복원할 메일',
      files: [['시안.txt', '복원할 첨부']],
    })
    const started = performance.now()
    assert.ok((await db.query('SELECT 1 FROM sessions LIMIT 1')).rowCount)
    assert.ok((await db.query('SELECT 1 FROM realtime_events LIMIT 1')).rowCount)
    const load = await snapshotWithPush(db, keys)
    const retained = [...tables, 'notification_preferences', 'notification_devices', 'notices']
    const expected = await fingerprint(db, retained, 'sand')
    const objects = await files(db, (id) => readFile(join(localDirectory('test'), 'assets/sand', id)))
    const dir = await mkdtemp(join(tmpdir(), 'mingle-drill-'))
    try {
      await isolated(db, load, async (target) => {
        const verify = await simulate(target)
        const incident = performance.now()
        await isolated(db, load, async (backup) => {
          assert.deepEqual(await fingerprint(backup, retained, 'sand'), expected)
          // Compare hashes of dormant registration data without opening any legacy keys.
          const dormant = async (client) =>
            digest(
              (
                await client.query(
                  'SELECT id,surface,totp_secret,totp_last FROM accounts WHERE totp_secret IS NOT NULL ORDER BY id',
                )
              ).rows
                .map((row) => JSON.stringify(row))
                .join('\n'),
            )
          assert.deepEqual(await fingerprint(backup, ['teams'], 'sand'), organizations)
          const registrations = await dormant(db)
          assert.equal(await dormant(backup), registrations)
          const [id] = objects.keys()
          const invalid = new Map(objects).set(id, Buffer.from('손상'))
          await assert.rejects(recover(target, backup, invalid, dir, verify), /attachment digest mismatch/)
          assert.equal((await target.query("SELECT 1 FROM tasks WHERE tenant_id='sand'")).rowCount, 0)
          const count = await recover(target, backup, objects, dir, verify)
          assert.deepEqual(await fingerprint(target, ['teams'], 'sand'), organizations)
          assert.equal(await dormant(target), registrations)
          const now = performance.now()
          console.log(
            `PASS · isolated tenant recovery, ${count} files, unchanged legacy registrations, permissions and RLS, no replay, unchanged peer. Snapshot age ${Math.ceil(incident - started)} ms, recovery ${Math.ceil(now - incident)} ms, 0 lost fixture rows`,
          )
        })
      })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
}
