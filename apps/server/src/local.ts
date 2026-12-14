import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Client } from 'pg'
import { appSecrets, local, pgConfig, port, root, test } from './config'
import { hashPassword, secret } from './password'

const people = [
  ['min', '김하늘', '모래상자 최고관리자 · 인사 담당 · 제품팀장'],
  ['yun', '이윤서', '모래상자 제품팀 구성원'],
  ['sol', '박솔', '모래상자 디자인팀 구성원'],
  ['jin', '최진', '달빛정원 최고관리자 · 제품팀장'],
  ['owner', '플랫폼 운영자', '플랫폼 전용'],
]
const company = (name: string) => (name === 'owner' ? null : name === 'jin' ? 'moon' : 'sand')
const email = (name: string) => name + '@' + (company(name) ? company(name) + '.' : '') + 'mingle.test'
function fresh<T>(filename: string, init: () => T): T {
  const file = resolve(local, filename)
  if (!existsSync(file)) writeFileSync(file, JSON.stringify(init()), { mode: 0o600, flag: 'wx' })
  return JSON.parse(readFileSync(file, 'utf8'))
}
async function seed(db: Client) {
  const keys = fresh<Record<string, string>>('accounts.json', () =>
    Object.fromEntries(people.map(([name]) => [name, secret(18)])),
  )
  const lines = [
    '# 밍글 로컬 테스트 계정',
    '',
    '이 컴퓨터에서만 사용해 주세요. 직접 변경한 비밀번호는 이 목록에 반영되지 않아요.',
    '',
  ]
  await db.query(
    "INSERT INTO tenants(id,name,state,theme,time_zone,domain) VALUES ('sand','모래상자','active','lilac','Asia/Seoul','sand.mingle.test'),('moon','달빛정원','active','forest','Asia/Seoul','moon.mingle.test')",
  )
  for (const [name, display, role] of people) {
    await db.query(
      'INSERT INTO accounts (id,email,display_name,password_hash,surface,company_id) VALUES ($1,$2,$3,$4,$5,$6)',
      [
        name,
        email(name),
        display,
        await hashPassword(keys[name]),
        name === 'owner' ? 'platform' : 'app',
        company(name),
      ],
    )
    lines.push(`## ${display} · ${role}`, '', `- ${email(name)}`, `- ${keys[name]}`, '')
  }
  for (const [org, admin, accounts] of [
    ['sand', 'min', ['min', 'yun', 'sol']],
    ['moon', 'jin', ['jin']],
  ] as const) {
    await db.query(
      "INSERT INTO teams (tenant_id,id,name) VALUES ($1,'product','제품팀'),($1,'design','디자인팀')",
      [org],
    )
    for (const who of accounts) {
      const roles = {
        admin: who === admin,
        hrAll: who === 'min' && org === 'sand',
        leadTeamIds: who === admin ? ['product'] : [],
        hrTeamIds: [],
      }
      const {
        rows: [{ id }],
      } = await db.query(
        // The visual fixtures use stable member IDs because avatar colours depend on them.
        `INSERT INTO members(tenant_id,account_id,display_name,roles,status,is_owner,id)
       SELECT $1,id,display_name,$3,'active',$4,
       CASE WHEN $5 THEN md5('visual-' || id)::uuid ELSE gen_random_uuid() END::text
       FROM accounts WHERE id=$2 RETURNING id`,
        [org, who, roles, who === admin, test && process.env.MINGLE_VISUAL === '1'],
      )
      for (const team of who === admin ? ['product', 'design'] : [who === 'sol' ? 'design' : 'product']) {
        await db.query('INSERT INTO team_members VALUES ($1,$2,$3)', [org, team, id])
      }
    }
  }
  if (!test) await db.query(readFileSync(resolve(root, 'sample.sql'), 'utf8'))
  writeFileSync(resolve(local, 'accounts.md'), lines.join('\n'), { mode: 0o600 })
}

async function migrate(admin: string) {
  const db = new Client({ ...pgConfig, user: 'postgres', password: admin })
  await db.connect()
  try {
    await db.query('BEGIN')
    await db.query('SELECT pg_advisory_xact_lock(92171)')
    await db.query('CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY, checksum text NOT NULL)')
    const role = await db.query("SELECT 1 FROM pg_roles WHERE rolname='mingle_runtime'")
    if (!role.rowCount) {
      const password = appSecrets().password
      if (!/^[\w-]{43}$/.test(password)) throw Error('invalid key')
      await db.query(
        `CREATE ROLE mingle_runtime LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD '${password}'`,
      )
    }
    const dir = resolve(root, 'sql')
    for (const file of readdirSync(dir)
      .filter((name) => name.endsWith('.sql'))
      .sort()) {
      const sql = readFileSync(resolve(dir, file), 'utf8')
      const checksum = createHash('sha256').update(sql).digest('hex')
      const existing = await db.query('SELECT checksum FROM migrations WHERE name=$1', [file])
      if (existing.rowCount) {
        if (existing.rows[0].checksum !== checksum) throw Error('Migration changed. Create a new migration.')
        continue
      }
      await db.query(sql)
      await db.query('INSERT INTO migrations VALUES($1,$2)', [file, checksum])
    }
    if (!(await db.query('SELECT 1 FROM accounts LIMIT 1')).rowCount) await seed(db)
    await db.query('COMMIT')
  } finally {
    await db.end()
  }
}
async function main() {
  process.umask(0o077)
  mkdirSync(local, { recursive: true, mode: 0o700 })
  const admin = fresh('admin.json', () => secret())
  fresh('runtime.json', () => ({ password: secret(), signing: secret() }))
  const action = process.argv[2]
  if (!['up', 'down'].includes(action)) throw Error('Expected up or down')
  const command = action === 'up' ? ['up', '-d', '--wait'] : test ? ['down', '--volumes'] : ['down']
  execFileSync('docker', ['compose', '-p', test ? 'mingle-app-test' : 'mingle-app', ...command], {
    cwd: root,
    stdio: 'inherit',
    env: {
      ...process.env,
      MINGLE_LOCAL_ADMIN: admin,
      MINGLE_DB_PORT: String(port + 1),
      MINGLE_MAIL_PORT: String(port + 2),
    },
  })
  if (action === 'up') await migrate(admin)
}
main().catch((err) => {
  console.error('Local setup failed', err.code ?? err.name, err.position ?? '')
  process.exitCode = 1
})
