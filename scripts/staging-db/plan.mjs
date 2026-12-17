// Shared by the release runner, the staging function and the disposable PostgreSQL test.
export const project = 'https://tthdmtkeorcrpvobmvhe.supabase.co'
export const endpoint = project + '/functions/v1/mingle-staging-release'
export const baseline = 23
const workflow = 'dhkim1522/mingle/.github/workflows/release.yml@refs/heads/main'

export async function digest(text) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, '0')).join('')
}

export function authorized(claims, sha) {
  return (
    /^[a-f0-9]{40}$/.test(sha) &&
    claims.sha === sha &&
    claims.repository_id === '1494723389' &&
    claims.repository_owner_id === '93244264' &&
    claims.actor_id === '93244264' &&
    claims.repository === 'dhkim1522/mingle' &&
    claims.ref === 'refs/heads/main' &&
    claims.event_name === 'push' &&
    claims.workflow_ref === workflow &&
    claims.workflow_sha === sha &&
    (!claims.job_workflow_ref || claims.job_workflow_ref === workflow)
  )
}

function checkPrefix(rows, files) {
  if (
    rows.length < baseline ||
    rows.length > files.length ||
    rows.some(({ name, checksum }, i) => files[i].name !== name || files[i].checksum !== checksum)
  )
    throw Error('ledger_mismatch')
}

// The caller owns one transaction. Re-read after taking the same lock as pilot.mjs.
export async function migrate(query, files) {
  if (
    !Array.isArray(files) ||
    files.length < baseline ||
    files.some(
      ({ name, checksum }, i) =>
        !/^\d{3}-[a-z0-9-]+\.sql$/.test(name) ||
        Number(name.slice(0, 3)) !== i + 1 ||
        !/^[a-f0-9]{64}$/.test(checksum),
    )
  )
    throw Error('invalid_manifest')
  await query("SET LOCAL lock_timeout = '5s'")
  await query("SET LOCAL statement_timeout = '45s'")
  await query('SELECT pg_advisory_xact_lock(92171)')
  const ledger = 'SELECT name,checksum FROM mingle_release.migrations ORDER BY name COLLATE "C"'
  const before = await query(ledger)
  checkPrefix(before, files)
  for (const { name, checksum, source } of files.slice(before.length)) {
    if (!source || (await digest(source)) !== checksum) throw Error('invalid_source')
    // Execute the entire file via SPI. Transaction control inside a file cannot
    // commit a partial batch. Both delimiters must be absent from the source.
    if (source.includes('$mingle_run$') || source.includes('$mingle_sql$')) throw Error('reserved_delimiter')
    await query('SET LOCAL search_path = mingle_release, pg_temp')
    await query('DO $mingle_run$ BEGIN EXECUTE $mingle_sql$' + source + '$mingle_sql$; END $mingle_run$')
    await query('INSERT INTO mingle_release.migrations(name,checksum) VALUES ($1,$2)', [name, checksum])
  }
  await query('SET CONSTRAINTS ALL IMMEDIATE')
  const after = await query(ledger)
  checkPrefix(after, files)
  if (after.length !== files.length) throw Error('incomplete')
  return {
    count: after.length,
    applied: after.length - before.length,
    receipt: after.length + ':' + (await digest(after.map((r) => r.name + ':' + r.checksum).join('\n'))),
  }
}
