import { execFileSync, spawnSync } from 'node:child_process'
import { createHash, generateKeyPairSync } from 'node:crypto'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { devNull, tmpdir } from 'node:os'
import { isAbsolute, resolve } from 'node:path'
import { Client } from 'pg'
import { generateVAPIDKeys } from 'web-push'
import { appSecrets, docker, local, pgConfig, pilot, port, root, test } from './config'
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
  // Migrations ran before these companies existed, so fill their starter forms now.
  for (const name of ['030-default-forms', '039-transfer-form'])
    await db.query(readFileSync(resolve(root, `sql/${name}.sql`), 'utf8'))
  if (!test) await db.query(readFileSync(resolve(root, 'sample.sql'), 'utf8'))
  writeFileSync(resolve(local, 'accounts.md'), lines.join('\n'), { mode: 0o600 })
}

async function migrate(admin: string) {
  const db = new Client({ ...pgConfig, user: 'postgres', password: admin })
  await db.connect()
  try {
    if (!docker) await assertLocalCluster(db, data)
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
function compose(action: string, admin: string) {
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
}

const data = resolve(local, 'postgres')

const ascii = (path: string) => Buffer.byteLength(path) === path.length

function windowsInitTemp() {
  const temp = tmpdir()
  if (ascii(temp)) return temp

  // The Windows profile and its temp folder can also contain non-ASCII characters.
  const result = spawnSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      '(New-Object -ComObject Scripting.FileSystemObject).GetFolder($env:MINGLE_INIT_TEMP).ShortPath',
    ],
    { encoding: 'utf8', windowsHide: true, env: { ...process.env, MINGLE_INIT_TEMP: temp } },
  )
  const short = result.stdout?.trim()
  if (result.status === 0 && short && ascii(short) && isAbsolute(short) && existsSync(short)) return short

  console.error('PostgreSQL을 처음 시작하려면 TEMP와 TMP를 영문 경로의 쓰기 가능한 임시 폴더로 지정하세요.')
  throw Error('ASCII temporary folder unavailable')
}

export function initializePostgres(initdb: string, share: string, args: string[], env: NodeJS.ProcessEnv) {
  const options = { stdio: 'ignore', windowsHide: true, env } as const
  if (process.platform !== 'win32' || ascii(share)) {
    execFileSync(initdb, args, options)
    return
  }

  // initdb embeds the path to share/sql_features.txt in UTF-8 bootstrap SQL.
  const staging = mkdtempSync(resolve(windowsInitTemp(), 'mingle-pg-init-'))
  try {
    cpSync(share, staging, { recursive: true })
    execFileSync(initdb, [...args, '-L', staging], options)
  } finally {
    rmSync(staging, { recursive: true, force: true, maxRetries: 3 })
  }
}

function running(ctl: string) {
  if (!existsSync(resolve(data, 'postmaster.pid'))) return false
  const result = spawnSync(ctl, ['-D', data, 'status'], { stdio: 'ignore' })
  if (result.status === 3) return false
  if (result.status !== 0) throw Error('PostgreSQL status failed')
  return true
}

function nativeDatabase(action: 'up' | 'down', admin = '') {
  // Resolve only for local runs. The production image doesn't ship this dependency.
  const { binPath, pgHome } = require('@serve-tools/postgres') as typeof import('@serve-tools/postgres')
  const ctl = binPath('pg_ctl')
  // Prevent machine-wide PostgreSQL defaults from overriding this private cluster.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^PG/i.test(key)))
  const options = { stdio: 'ignore', windowsHide: true, env } as const
  if (action === 'down') {
    if (running(ctl)) execFileSync(ctl, ['-D', data, '-w', '-m', 'fast', 'stop'], options)
    if (test) rmSync(local, { recursive: true, force: true, maxRetries: 3 })
    return
  }
  if (!existsSync(resolve(data, 'PG_VERSION'))) {
    const password = resolve(local, 'init-' + secret(12))
    writeFileSync(password, admin + '\n', { mode: 0o600, flag: 'wx' })
    try {
      initializePostgres(
        binPath('initdb'),
        resolve(pgHome(), 'share'),
        [
          '-D',
          data,
          '-U',
          'postgres',
          '--encoding=UTF8',
          '--no-locale',
          '--auth=scram-sha-256',
          '--pwfile=' + password,
        ],
        env,
      )
    } finally {
      rmSync(password)
    }
  }
  if (!running(ctl)) {
    const settings = '-h 127.0.0.1 -p ' + pgConfig.port + ' -c unix_socket_directories= -c timezone=UTC'
    execFileSync(ctl, ['-D', data, '-w', '-l', devNull, '-o', settings, 'start'], options)
  }
}

// PostgreSQL on Windows can return a non-UTF-8 data_directory. Exchange only ASCII
// and require a fresh marker so a copied or stale data directory cannot pass.
export async function assertLocalCluster(db: Client, directory: string) {
  const name = `mingle-check-${secret(12)}`
  const file = resolve(directory, name)
  const value = secret()
  writeFileSync(file, value, { mode: 0o600, flag: 'wx' })
  try {
    const { rows } = await db.query('SELECT pg_catalog.pg_read_file($1, 0, 64, true) AS marker', [name])
    if (rows[0]?.marker !== value) throw Error('Unexpected PostgreSQL cluster')
  } finally {
    rmSync(file, { force: true })
  }
}

async function ensureDatabase(admin: string) {
  const db = new Client({ ...pgConfig, database: 'postgres', user: 'postgres', password: admin })
  await db.connect()
  try {
    await assertLocalCluster(db, data)
    if (!(await db.query("SELECT 1 FROM pg_database WHERE datname='mingle'")).rowCount) {
      await db.query('CREATE DATABASE mingle')
    }
  } finally {
    await db.end()
  }
}

async function main() {
  const action = process.argv[2]
  if (pilot || !['up', 'down'].includes(action)) throw Error('Expected local up or down')
  process.umask(0o077)
  if (action === 'down' && !docker) return nativeDatabase('down')
  mkdirSync(local, { recursive: true, mode: 0o700 })
  const admin = fresh('admin.json', () => secret())
  fresh('vapid.json', () => ({ ...generateVAPIDKeys(), subject: 'mailto:dev@mingle.test' }))
  // Checks register phones like a server with a Firebase project. This account belongs to nobody.
  if (test)
    fresh('firebase.json', () => ({
      project_id: 'mingle-check',
      client_email: 'check@mingle.test',
      private_key: generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({
        type: 'pkcs8',
        format: 'pem',
      }),
    }))
  fresh('runtime.json', () => ({ password: secret(), signing: secret() }))
  if (docker) compose(action, admin)
  else {
    nativeDatabase('up', admin)
    await ensureDatabase(admin)
  }
  if (action === 'up') await migrate(admin)
}
if (require.main === module)
  main().catch((err) => {
    console.error('Local setup failed', err.code ?? err.name, err.position ?? '')
    if (!docker && !pilot) {
      console.error(
        '프로젝트 의존성 설치, 일반 사용자 실행 여부와 DB 포트 ' + pgConfig.port + '를 확인하세요.',
      )
    }
    process.exitCode = 1
  })
