import { createRemoteJWKSet, jwtVerify } from 'npm:jose@6.1.3'
import postgres from 'npm:postgres@3.4.7'
import { authorized, digest, endpoint, migrate, project } from './plan.mjs'

const issuer = 'https://token.actions.githubusercontent.com'
const keys = createRemoteJWKSet(new URL(issuer + '/.well-known/jwks'))
const fail = (status: number, error: string) => Response.json({ error }, { status })

Deno.serve(async (request) => {
  if (request.method !== 'POST') return fail(405, 'method')
  if (Deno.env.get('SUPABASE_URL')?.replace(/\/$/, '') !== project) return fail(403, 'project')
  const token = request.headers.get('authorization')?.match(/^Bearer ([\w.-]+)$/)?.[1]
  if (!token) return fail(401, 'missing_identity')
  if (Number(request.headers.get('content-length')) > 2000000) return fail(413, 'size')
  let files: unknown
  try {
    const body = await request.text()
    if (body.length > 2000000) return fail(413, 'size')
    // GitHub signs the exact release payload via the custom audience.
    const { payload } = await jwtVerify(token, keys, {
      issuer,
      audience: endpoint + ':' + (await digest(body)),
      algorithms: ['RS256'],
      requiredClaims: ['exp', 'iat', 'sha'],
      maxTokenAge: '5m',
      clockTolerance: 5,
    })
    const plan = JSON.parse(body)
    if (!authorized(payload, plan.sha)) return fail(403, 'release_only')
    files = plan.files
  } catch {
    return fail(401, 'invalid_identity')
  }
  const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, {
    max: 1,
    prepare: false,
    connect_timeout: 8,
    onnotice: () => {},
  })
  try {
    const result = await sql.begin(async (tx) =>
      migrate((text: string, params: string[] = []) => tx.unsafe(text, params), files),
    )
    return Response.json(result)
  } catch (e) {
    const code = e instanceof Error ? e.message : ''
    const known = [
      'ledger_mismatch',
      'invalid_manifest',
      'invalid_source',
      'reserved_delimiter',
      'incomplete',
    ]
    return fail(409, known.includes(code) ? code : 'transaction_failed')
  } finally {
    await sql.end({ timeout: 2 })
  }
})
