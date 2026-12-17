import { baseline, endpoint } from './staging-db/plan.mjs'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const hash = (input) => createHash('sha256').update(input).digest('hex')

// Match scripts/db-receipt.sql. Compare the live database receipt with the checkout.
// No database credentials or dependency installation on GitHub runners.
export function checkDatabaseReceipt(receipt, dir = 'apps/server/sql') {
  const files = readdirSync(dir)
    .filter((name) => name.endsWith('.sql'))
    .sort()
  if (
    !files.length ||
    !files.every((name, i) => /^\d{3}-[a-z0-9-]+\.sql$/.test(name) && Number(name.slice(0, 3)) === i + 1)
  )
    throw Error('SQL 번호 또는 파일 이름을 확인하세요.')
  const rows = files.map((name) => name + ':' + hash(readFileSync(join(dir, name))))
  if (!/^\d+:[a-f0-9]{64}$/.test(receipt ?? '')) throw Error('DB 적용 기록이 없거나 형식이 잘못됐습니다.')
  if (receipt !== files.length + ':' + hash(rows.join('\n')))
    throw Error(
      'SQL 이력 불일치 · DB 확인 기록 ' +
        receipt.split(':')[0] +
        '건, 코드 ' +
        files.length +
        '건. DB 원장과 체크섬을 대조하세요.',
    )
  return files.length
}

// The ephemeral identity is bound to this exact JSON. Do not send the repo
// token, DB credentials, or SQL predating the staging baseline.
export async function deployStagingDatabase(sha, env = process.env, send = fetch) {
  const dir = 'apps/server/sql'
  const files = readdirSync(dir)
    .filter((n) => n.endsWith('.sql'))
    .sort()
    .map((name, i) => {
      const source = readFileSync(join(dir, name), 'utf8')
      return { name, checksum: hash(source), source: i >= baseline ? source : undefined }
    })
  const body = JSON.stringify({ sha, files })
  const url = new URL(env.ACTIONS_ID_TOKEN_REQUEST_URL)
  url.searchParams.set('audience', endpoint + ':' + hash(body))
  const identity = await send(url, {
    headers: { authorization: 'Bearer ' + env.ACTIONS_ID_TOKEN_REQUEST_TOKEN },
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  })
  if (!identity.ok) throw Error('GitHub OIDC 인증 요청 실패')
  const { value } = await identity.json()
  if (!value) throw Error('GitHub OIDC 토큰 누락')
  const response = await send(endpoint, {
    method: 'POST',
    body,
    headers: { authorization: 'Bearer ' + value, 'content-type': 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(90000),
  })
  const result = await response.json()
  if (!response.ok)
    throw Error(
      '시범 DB 적용 중단 · ' +
        response.status +
        ' · ' +
        String(result.error ?? 'failed')
          .replace(/[^a-z_]/g, '')
          .slice(0, 40),
    )
  const count = checkDatabaseReceipt(result.receipt)
  console.log('PASS 시범 DB 원장 대조', count, '건 · 이번 적용', result.applied, '건')
}
