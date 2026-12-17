import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const hash = (input) => createHash('sha256').update(input).digest('hex')

// Match scripts/db-receipt.sql. The operator records only the DB-derived value.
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
  if (!/^\d+:[a-f0-9]{64}$/.test(receipt ?? ''))
    throw Error('DB 적용 기록이 없거나 형식이 잘못됐습니다. docs/quality.md의 DB 배포 확인 절차를 따르세요.')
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
