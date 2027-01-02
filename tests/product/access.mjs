import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { isDeepStrictEqual } from 'node:util'
import { addedForms, starterForms, transferForm, writerItems } from './approval-forms.mjs'
import { address, fixture, localDirectory, operatorLogin, testPort } from './managed-login.mjs'
import { readFileSync } from 'node:fs'

const server = createRequire(new URL('../../apps/server/package.json', import.meta.url))
export async function isolation() {
  const { Client } = server('pg')
  const { password } = JSON.parse(readFileSync(localDirectory('test') + '/runtime.json'))
  const db = new Client({
    host: '127.0.0.1',
    database: 'mingle',
    port: testPort + 1,
    user: 'mingle_runtime',
    password,
  })
  await db.connect()
  try {
    const count = async (text) => (await db.query(text)).rowCount
    assert.equal(
      await count('SELECT 1 FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls)'),
      0,
    )
    assert.equal(await count('SELECT * FROM teams'), 0)
    assert.equal(
      await count(`SELECT 1 FROM pg_class c JOIN pg_namespace n ON c.relnamespace=n.oid
    WHERE n.nspname='public' AND c.relrowsecurity AND c.relforcerowsecurity`),
      await count(
        `SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND column_name='tenant_id' AND table_name NOT IN ('global_activity','sessions')`,
      ),
    )
    for (const company of ['sand', 'moon']) {
      await db.query('BEGIN')
      await db.query("SELECT set_config('mingle.tenant',$1,true)", [company])
      const { rows } = await db.query("SELECT tenant_id FROM teams WHERE id='product'")
      assert.deepEqual(rows, [{ tenant_id: company }])
      assert.equal(
        await count(`UPDATE teams SET name='차단' WHERE tenant_id<>current_setting('mingle.tenant')`),
        0,
      )
      await assert.rejects(
        db.query("INSERT INTO teams (tenant_id,name) VALUES ($1,'차단')", [
          company === 'sand' ? 'moon' : 'sand',
        ]),
        { code: '42501' },
      )
      await db.query('ROLLBACK')
      assert.equal(await count('SELECT * FROM teams'), 0)
    }
    await assert.rejects(db.query('DELETE FROM audit'), { code: '42501' })
    await assert.rejects(db.query("SELECT secure_table('accounts')"), { code: '42501' })
  } finally {
    await db.end()
  }
}

export function api(origin, surface = 'app') {
  let cookie = ''
  let member
  let csrf
  let issued = ''
  const request = async (method, path, body, expected = 200, extra = {}) => {
    const headers = {
      Origin: origin,
      ...(cookie ? { Cookie: cookie } : {}),
      ...(member ? { 'X-Membership-Id': member } : {}),
    }
    if (method !== 'GET') {
      if (!csrf) await request('GET', '/auth/csrf?surface=' + surface)
      Object.assign(headers, { Cookie: cookie, 'X-CSRF-Token': csrf, 'Idempotency-Key': randomUUID() })
      if (body !== undefined && !(body instanceof FormData)) headers['Content-Type'] = 'application/json'
    }
    Object.assign(headers, extra)
    const res = await fetch(origin + '/v1' + path, {
      method,
      headers,
      body: body instanceof FormData ? body : JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(
        path === '/admin/accounts' || (path === '/auth/login' && process.env.MINGLE_CAPACITY === '1')
          ? 60000
          : origin.startsWith('https:')
            ? 30000
            : 10000,
      ),
    }).catch((error) => {
      // On its own it says only `fetch failed`, not which request or why.
      throw Error(`${method} ${path} 답을 받지 못함: ${error.cause?.code ?? error.message}`, { cause: error })
    })
    assert.ok(
      [expected].flat().includes(res.status),
      `${method} ${path.split('?')[0]} expected ${expected}, got ${res.status}`,
    )
    assert.equal(res.headers.get('Cache-Control'), 'no-store')
    const next = res.headers.get('set-cookie')
    if (next) {
      assert.ok(/; Secure/i.test(next))
      assert.ok(/; HttpOnly/i.test(next))
      assert.ok(/; SameSite=Lax/i.test(next))
      assert.ok(!/Domain=/i.test(next))
      issued = next
      cookie = next.split(';')[0]
      csrf = null
    }
    if (res.status === 204) return
    if (res.headers.get('content-type') === 'application/octet-stream')
      return Buffer.from(await res.arrayBuffer())
    const result = await res.json()
    if (res.status >= 400) {
      assert.deepEqual(Object.keys(result).sort(), ['code', 'requestId'])
      return result.code
    }
    if (path.startsWith('/auth/csrf')) csrf = result.token
    if (path === '/auth/sessions') member = result.membership.membershipId
    return result
  }
  const get = (path, status = 200, headers) => request('GET', path, undefined, status, headers)
  const post = (path, body, status = 201, headers) => request('POST', path, body, status, headers)
  const patch = (path, body, etag, status = 200, headers) =>
    request('PATCH', path, body, status, { 'If-Match': etag, ...headers })
  async function login(alias, password, company) {
    const email = address(alias)
    if (surface === 'platform')
      return operatorLogin(origin, { email, password }, (body, status) =>
        post('/platform/sessions', body, status),
      )
    await post('/auth/login', { email, password }, 200)
    const { items } = await get('/auth/memberships')
    assert.equal(items.length, 1)
    if (company) {
      assert.equal(items[0].tenantId, company)
      await post('/auth/sessions', { membershipId: items[0].membershipId })
    }
    return items
  }
  return { get, post, patch, request, login, sessionCookie: () => cookie, issuedCookie: () => issued }
}

async function sharedLogin(origin, keys) {
  const browser = api(origin)
  await browser.get('/auth/session', 204)
  const operatorPassword = { email: 'owner', password: keys.owner }
  await operatorLogin(origin, operatorPassword, (body, status) => browser.post('/auth/login', body, status))
  const operator = await browser.get('/auth/session')
  assert.equal(operator.surface, 'platform')
  assert.equal(operator.membershipId, undefined)
  await browser.get('/platform/tenants')
  await browser.get('/auth/memberships', 401)
  const previous = browser.sessionCookie()
  const [membership] = await browser.login('yun', keys.yun, 'sand')
  assert.notEqual(browser.sessionCookie(), previous)
  const identity = await browser.get('/auth/session')
  assert.equal(identity.surface, 'app')
  assert.equal(identity.membershipId, membership.membershipId)
  await browser.get('/platform/tenants', 401)
  await browser.get('/platform/tenants', 401, { Cookie: previous })
  await browser.get('/admin/overview', 403)
  await browser.request('DELETE', '/auth/sessions/current', undefined, 204)
  await browser.get('/auth/session', 204)
}

export async function access(origin, keys) {
  await sharedLogin(origin, keys)
  // Direct entry does not allow the browser to choose a realm or a membership.
  const direct = api(origin)
  const input = { email: address('yun'), password: keys.yun, startSession: true }
  await direct.post('/auth/login', { ...input, membershipId: 'other' }, 422)
  const guest = direct.sessionCookie()
  const session = await direct.post('/auth/login', input, 200)
  assert.equal(session.membership.tenantId, 'sand')
  assert.ok(Date.parse(session.expiresAt) > Date.now() + 11 * 3600_000)
  assert.ok(direct.sessionCookie() !== guest)
  await direct.get('/auth/session', 204, { Cookie: guest })
  const scoped = { 'X-Membership-Id': session.membership.membershipId }
  assert.deepEqual(await direct.get('/me', 200, scoped), session)
  await direct.get('/admin/overview', 403, scoped)
  const admin = api(origin),
    staff = api(origin),
    owner = api(origin, 'platform')
  const ids = await admin.login('min', keys.min, 'sand')
  const sand = ids.find((r) => r.tenantId === 'sand').membershipId
  const second = api(origin)
  const [{ membershipId: moon }] = await second.login('jin', keys.jin, 'moon')
  assert.equal(
    ids.some((m) => m.tenantId === 'moon'),
    false,
  )
  assert.ok((await admin.get('/me')).owner)
  assert.ok((await second.get('/me')).owner)
  await direct.get('/rooms', 409, { 'X-Membership-Id': moon })
  await direct.request('DELETE', '/auth/sessions/current', undefined, 204)
  await direct.get('/me', 401, scoped)
  await staff.login('yun', keys.yun, 'sand')
  await staff.get('/admin/members', 403)
  await staff.get('/platform/tenants', 401)
  await staff.post('/teams/product/projects', { name: '차단' }, 403)
  await admin.get('/me', 409, { 'X-Membership-Id': moon })
  await admin.post('/admin/teams', { name: '차단' }, 403, { 'X-CSRF-Token': 'invalid' })
  await admin.post('/admin/teams', { name: '차단' }, 403, { Origin: 'https://example.invalid' })
  await admin.post('/admin/teams', { name: '차단', tenantId: 'moon' }, 422)
  const { items } = await staff.get('/members')
  assert.equal(
    items.some((m) => m.email || m.roles || m.status),
    false,
  )
  const roles = { admin: false, hrAll: false, leadTeamIds: [], hrTeamIds: [] }
  const self = await admin.get('/admin/members/' + sand)
  await admin.patch('/admin/members/' + sand, { roles }, self.etag, [403, 409])
  const key = { 'Idempotency-Key': randomUUID() }
  const name = '자료팀 ' + randomUUID().slice(0, 6)
  const team = await admin.post('/admin/teams', { name }, 201, key)
  assert.equal(team.organizationType, 'team')
  assert.equal((await admin.post('/admin/teams', { name }, 201, key)).id, team.id)
  await admin.post('/admin/teams', { name: '변경' }, 409, key)
  await admin.patch('/admin/teams/' + team.id, { parentId: team.id }, team.etag, 422)
  const path = '/admin/teams/' + team.id
  const division = { organizationType: 'division' }
  await staff.patch(path, division, team.etag, 403)
  await second.patch(path, division, team.etag, 404)
  for (const organizationType of ['unknown', null]) {
    await admin.patch(path, { organizationType }, team.etag, 422)
    await admin.post('/admin/teams', { name, organizationType }, 422)
  }
  const updateKey = { 'Idempotency-Key': randomUUID() }
  const updated = await admin.patch(path, division, team.etag, 200, updateKey)
  assert.equal(updated.organizationType, 'division')
  assert.equal(updated.version, team.version + 1)
  assert.deepEqual(await admin.patch(path, division, team.etag, 200, updateKey), updated)
  await admin.patch(path, { organizationType: 'team' }, team.etag, 409, updateKey)
  const moved = await admin.patch(path, { name: name + ' 수정', parentId: 'product' }, updated.etag)
  assert.equal(moved.organizationType, 'division')
  assert.equal(moved.parentId, 'product')
  assert.equal((await staff.get('/teams')).items.find((t) => t.id === team.id).organizationType, 'division')
  const parentTeam = (await admin.get('/admin/teams')).items.find((t) => t.id === 'product')
  assert.equal(parentTeam.organizationType, 'team')
  const other = await second.post('/admin/teams', { name, ...division })
  assert.equal(other.organizationType, 'division')
  await admin.patch(path, { parentId: other.id }, moved.etag, 422)
  await admin.patch('/admin/teams/' + team.id, { name }, team.etag, 412)
  const { nextCursor } = await admin.get('/teams?limit=1')
  assert.ok(nextCursor)
  await staff.get('/teams?limit=1&cursor=' + nextCursor, 400)
  await admin.get('/teams?limit=1&cursor=' + nextCursor)
  // The author may share a task with a team whose members cannot read the original conversation.
  const sol = items.find((m) => m.displayName === '박솔')
  const privateRoom = await admin.post('/rooms', { kind: 'direct', otherMemberIds: [sol.id] })
  const roomPath = '/rooms/' + privateRoom.id + '/messages'
  const source = await admin.post(roomPath, {
    clientMessageId: randomUUID(),
    body: '대화 참여자에게만 보이는 내용',
  })
  await staff.get(roomPath, 404)
  // Search is limited to the same membership and visibility as message history.
  const token = 'QA_%' + randomUUID()
  const parent = await admin.post(roomPath, { clientMessageId: randomUUID(), body: token + ' 원문' })
  const reply = { clientMessageId: randomUUID(), body: token + ' 답장', replyToSeq: parent.seq }
  const replyKey = { 'Idempotency-Key': randomUUID() }
  const sent = await admin.post(roomPath, reply, 201, replyKey)
  assert.deepEqual(sent.replyTo, { seq: parent.seq, senderId: sand, excerpt: parent.body })
  assert.deepEqual(await admin.post(roomPath, reply), sent)
  await admin.post(roomPath, { ...reply, replyToSeq: source.seq }, 409)
  await staff.post(roomPath, { ...reply, clientMessageId: randomUUID() }, 404)
  const summary = async (client) => (await client.get('/rooms')).items.find((r) => r.id === privateRoom.id)
  assert.equal((await summary(admin)).preview.excerpt, reply.body)
  for (const denied of [staff, second]) assert.equal(await summary(denied), undefined)
  const search = '/messages/search?limit=1'
  const term = { keyword: token.toLowerCase() }
  for (const denied of [staff, second]) {
    assert.deepEqual(await denied.post(search, term, 200), { items: [], nextCursor: null })
  }
  await admin.post(search, { keyword: '   ' }, 422)
  const first = await admin.post(search, term, 200)
  assert.equal(first.items[0].seq, sent.seq)
  assert.equal(first.items[0].excerpt, reply.body)
  assert.ok(first.nextCursor)
  const next = search + '&cursor=' + encodeURIComponent(first.nextCursor)
  await staff.post(next, term, 400)
  await admin.post(next, { keyword: token + '!' }, 400)
  assert.equal((await admin.post(next, term, 200)).items[0].seq, parent.seq)
  // One conversation: other rooms stay out, and naming a room grants nothing.
  const inRoom = { ...term, roomId: privateRoom.id }
  const stray = token + ' 다른 방'
  await fixture(origin, async (db) => {
    await db.query(
      "INSERT INTO rooms(tenant_id,id,kind,name,last_seq,version) VALUES ('sand','elsewhere','group','다른 방',1,1)",
    )
    await db.query("INSERT INTO room_members(tenant_id,room_id,member_id) VALUES ('sand','elsewhere',$1)", [
      sand,
    ])
    await db.query(
      `INSERT INTO messages(tenant_id,id,room_id,seq,sender_id,client_message_id,body)
       VALUES ('sand','stray','elsewhere',1,$1,'stray',$2)`,
      [sand, stray],
    )
  })
  assert.equal((await admin.post(search, term, 200)).items[0].excerpt, stray)
  const oneRoom = await admin.post(search, inRoom, 200)
  assert.equal(oneRoom.items[0].seq, sent.seq)
  const strayOnly = await admin.post(search, { ...term, roomId: 'elsewhere' }, 200)
  assert.equal(strayOnly.items[0].excerpt, stray)
  assert.equal(strayOnly.nextCursor, null)
  // One line per conversation: how many match and the newest of them, only for its participants.
  const byRoom = '/messages/search/rooms'
  const lines = (await admin.post(byRoom, term, 200)).items
  assert.deepEqual(
    lines.map(({ roomId, count, seq }) => ({ roomId, count, seq })),
    [
      { roomId: 'elsewhere', count: 1, seq: 1 },
      { roomId: privateRoom.id, count: 2, seq: sent.seq },
    ],
  )
  assert.equal(lines[1].excerpt, reply.body)
  assert.equal(lines[1].senderId, sand)
  assert.equal((await admin.post(byRoom, { keyword: '답장' }, 200)).items[0].excerpt.indexOf('답장'), 9)
  for (const denied of [staff, second]) {
    assert.deepEqual(await denied.post(byRoom, term, 200), { items: [] })
  }
  await admin.post(byRoom, { keyword: '   ' }, 422)
  await fixture(origin, async (db) => {
    for (const [table, key] of [
      ['messages', 'room_id'],
      ['room_members', 'room_id'],
      ['rooms', 'id'],
    ])
      await db.query(`DELETE FROM ${table} WHERE tenant_id='sand' AND ${key}='elsewhere'`)
  })
  for (const denied of [staff, second]) {
    assert.deepEqual(await denied.post(search, inRoom, 200), { items: [], nextCursor: null })
  }
  const roomNext = search + '&cursor=' + encodeURIComponent(oneRoom.nextCursor)
  assert.equal((await admin.post(roomNext, inRoom, 200)).items[0].seq, parent.seq)
  await admin.post(roomNext, term, 400)
  await admin.post(next, inRoom, 400)
  const history = async () => (await admin.get(roomPath)).items.find((item) => item.seq === sent.seq)
  // Simulate a later membership start. An old position stays closed. A reply
  // posted after the start keeps its quote preview, never the original itself.
  const visibleFrom = (seq) =>
    fixture(origin, (db) =>
      db.query(
        "UPDATE room_members SET first_seq=$1 WHERE tenant_id='sand' AND room_id=$2 AND member_id=$3",
        [seq, privateRoom.id, sand],
      ),
    )
  await visibleFrom(sent.seq + 1)
  try {
    assert.equal((await summary(admin)).preview, null)
    await visibleFrom(sent.seq)
    assert.deepEqual((await history()).replyTo, sent.replyTo)
    assert.equal((await history()).replyBeforeJoin, true)
    assert.ok(!(await admin.get(roomPath)).items.some((item) => item.seq === parent.seq))
    assert.equal((await admin.post(search, term, 200)).nextCursor, null)
    assert.equal((await admin.post(search, inRoom, 200)).nextCursor, null)
    assert.deepEqual((await admin.post(roomPath, reply, 201, replyKey)).replyTo, sent.replyTo)
    await admin.post(roomPath, { ...reply, clientMessageId: randomUUID() }, 404)
  } finally {
    await visibleFrom(1)
  }
  assert.deepEqual((await history()).replyTo, sent.replyTo)
  await admin.request('DELETE', roomPath + '/' + parent.id, undefined, 204)
  assert.equal((await history()).replyTo, null)
  assert.equal((await admin.post(roomPath, reply, 201, replyKey)).replyTo, null)
  assert.equal((await admin.post(search, term, 200)).nextCursor, null)
  await admin.post(roomPath, { ...reply, clientMessageId: randomUUID() }, 404)
  const last = await admin.post(roomPath, { clientMessageId: randomUUID(), body: '가'.repeat(101) })
  assert.equal((await summary(admin)).preview.excerpt, '가'.repeat(100))
  await admin.request('DELETE', roomPath + '/' + last.id, undefined, 204)
  assert.deepEqual((await summary(admin)).preview, { deleted: true })
  const task = await admin.post('/teams/product/tasks', {
    title: name,
    sourceMessageId: source.id,
    confirmedTeamId: 'product',
  })
  const shared = await staff.get('/tasks/' + task.id)
  assert.equal(shared.title, name)
  assert.ok(!('sourceMessageId' in shared))
  await staff.get('/tasks/' + task.id + '/source', 404)
  assert.equal((await admin.get('/tasks/' + task.id + '/source')).id, source.id)
  await admin.post('/auth/sessions', { membershipId: moon }, 404)
  await second.get('/tasks/' + task.id, 404)
  await second.get('/me', 409, { 'X-Membership-Id': sand })
  assert.ok(!(await second.get('/teams')).items.some((t) => t.id === team.id))
  assert.equal((await admin.get('/me')).membership.membershipId, sand)
  await owner.login('owner', keys.owner)
  const password = keys.owner,
    reason = '업무 접근 범위 검증'
  const { scopeId } = await owner.post('/platform/tenant-sessions', { tenantId: 'sand', password, reason })
  const headers = { 'X-Tenant-Session': scopeId }
  await owner.get('/platform/data/teams', 403)
  await owner.get('/platform/data/tasks/' + task.id, 200, headers)
  const read = await owner.get('/platform/data/tasks/' + task.id, 200, headers)
  assert.equal(read.names[read.value.teamId], '제품팀')
  const audit = await owner.get('/platform/data/audit', 200, headers)
  // One page at a time from the database. Looking adds a row at the top, so each page begins one row back.
  const auditPage = (rest) => owner.get('/platform/data/audit?limit=2' + rest, 200, headers)
  const newest = await auditPage('')
  const older = await auditPage('&cursor=' + encodeURIComponent(newest.nextCursor))
  assert.deepEqual([newest.items.length, older.items.length], [2, 2])
  assert.equal(older.items[0].id, newest.items[1].id)
  assert.ok(
    audit.items.some(
      ({ value }) => value.scopeId === scopeId && value.result === 'denied' && value.targetType === 'teams',
    ),
  )
  assert.ok(
    audit.items.some(
      ({ value }) => value.scopeId === scopeId && value.action === 'viewed' && value.targetId === task.id,
    ),
  )
  // Access to one company confirms nothing for another, and a wrong password changes nothing.
  const suspend = { state: 'suspended', reason }
  await owner.patch('/platform/tenants/moon', suspend, '"v1"', 403, headers)
  await owner.patch('/platform/tenants/moon', { ...suspend, password: randomUUID() }, '"v1"', 401)
  await owner.patch('/platform/tenants/moon', { ...suspend, password }, '"v999"', 412)
  await owner.patch('/platform/tenants/none', { ...suspend, password }, '"v1"', 404)
  await admin.request('PATCH', '/platform/tenants/moon', { ...suspend, password }, 401, {
    'If-Match': '"v1"',
  })
  await owner.request('DELETE', '/platform/tenant-sessions/current', undefined, 204, headers)
  await owner.get('/platform/data/teams', 403, headers)
  const bootstrap = {
    slug: 'org-' + randomUUID().slice(0, 8),
    username: 'min',
    displayName: '첫 관리자',
    name: '가상 세 번째 회사',
    theme: 'forest',
    timeZone: 'Asia/Seoul',
    password,
    reason,
  }
  for (const slug of ['app', 'admin', 'www', 'auth', 'api', 'help']) {
    assert.equal(await owner.post('/platform/tenants', { ...bootstrap, slug }, 422), 'RESERVED_SLUG')
  }
  const company = await owner.post('/platform/tenants', bootstrap)
  await owner.post('/platform/tenants', bootstrap, 409)
  assert.equal(company.state, 'active')
  assert.equal(company.domain, bootstrap.slug + '.mingle.test')
  const [issued] = company.issued.accounts
  assert.equal(issued.email, 'min@' + company.domain)
  const lead = api(origin)
  const credentials = { email: issued.email, password: issued.temporaryPassword }
  assert.equal((await lead.post('/auth/login', { ...credentials, startSession: true }, 202)).step, 'change')
  await lead.get('/auth/memberships', 401)
  await lead.post('/auth/login', { ...credentials, newPassword: randomUUID() }, 200)
  const {
    items: [initial],
  } = await lead.get('/auth/memberships')
  assert.equal(initial.tenantId, company.id)
  assert.ok((await lead.post('/auth/sessions', { membershipId: initial.membershipId })).owner)
  assert.equal((await lead.get('/admin/overview')).domain, company.domain)
  await lead.get('/admin/members/' + sand, 404)
  // Knowing the id and version of someone in another company changes nothing there.
  const outside = await admin.get('/admin/members/' + sand)
  await lead.patch('/admin/members/' + sand, { status: 'suspended' }, outside.etag, 404)
  await lead.patch(
    '/hr/records/' + sand,
    { position: '사원', effectiveFrom: '2025-01-01', reason: '다른 회사' },
    outside.etag,
    [403, 404],
  )
  assert.equal((await admin.get('/admin/members/' + sand)).etag, outside.etag)
  // A new company starts with the current forms, all switched off. Companies created earlier keep what 030 and
  // 039 gave them: the older expense form and the transfer form, switched off.
  const definitions = async (tenant) =>
    fixture(
      origin,
      async (db) =>
        (
          await db.query(
            `SELECT name,description,fields,approver_ids,reference_ids,active,version FROM approval_forms
             WHERE tenant_id=$1 AND name=ANY($2) ORDER BY name COLLATE "C"`,
            [tenant, [...starterForms, ...addedForms.map((f) => f.name)]],
          )
        ).rows,
    )
  const starter = await definitions(company.id)
  const earlier = await definitions('moon')
  assert.deepEqual(
    earlier.map((f) => [f.name, f.active]),
    starterForms.map((name) => [name, name !== transferForm]),
  )
  const stored = ({ approverIds: approver_ids, referenceIds: reference_ids, ...form }) => ({
    ...form,
    approver_ids,
    reference_ids,
    version: 1,
  })
  // The proposal and the business trip gain only the writer and their department.
  const revised = earlier
    .filter((f) => ['출장 신청서', '품의서'].includes(f.name))
    .map((f) => ({ ...f, fields: [...writerItems, ...f.fields], active: false }))
  const byName = (list) => Object.fromEntries(list.map((f) => [f.name, f]))
  assert.deepEqual(byName(starter), byName([...addedForms.map(stored), ...revised]))
  assert.equal((await lead.get('/admin/approval-forms')).items.length, 7)
  assert.deepEqual((await lead.get('/approval-forms')).items, [])
  const active = (await owner.get('/platform/tenants')).items.find((t) => t.id === company.id)
  assert.ok(!active.issued)
  assert.equal(active.state, 'active')
  const scope = await owner.post('/platform/tenant-sessions', { tenantId: company.id, password, reason })
  const currentScope = { 'X-Tenant-Session': scope.scopeId }
  await owner.get('/platform/data/tasks/' + task.id, 404, currentScope)
  const companyPath = '/platform/tenants/' + company.id
  const edited = await owner.patch(
    companyPath + '/settings',
    {
      name: '가상 세 번째 상점',
      timeZone: 'America/New_York',
      theme: 'ocean',
      reason: '이름 변경',
      password,
    },
    active.etag,
  )
  assert.deepEqual(
    [edited.name, edited.timeZone, edited.theme],
    ['가상 세 번째 상점', 'America/New_York', 'ocean'],
  )
  assert.equal((await lead.get('/me')).membership.tenantName, edited.name)
  const unnamed = { timeZone: 'Asia/Seoul', theme: 'forest', reason, password }
  await owner.patch(companyPath + '/settings', { ...unnamed, name: '덮어쓰기' }, active.etag, 412)
  await owner.patch(
    companyPath + '/settings',
    { ...unnamed, name: '없는 시간대', timeZone: 'Moon/Base' },
    edited.etag,
    422,
  )
  const paused = await owner.patch(companyPath, { ...suspend, password }, edited.etag)
  await lead.get('/me', 401)
  // An access that was already open shows nothing of a suspended company.
  await owner.get('/platform/data/teams', 403, currentScope)
  // Details opened before the suspension are out of date first, so the screen reads the company again.
  await owner.patch(companyPath + '/settings', { ...unnamed, name: '정지 중 수정' }, edited.etag, 412)
  await owner.patch(companyPath + '/settings', { ...unnamed, name: '정지 중 수정' }, paused.etag, 409)
  await owner.post(companyPath + '/recover', { reason, password }, 409, { 'If-Match': paused.etag })
  // A screen opened before the deployment confirms with its own access instead of a password.
  await owner.patch(companyPath, { state: 'active', reason }, paused.etag, 403)
  await owner.patch(companyPath, { state: 'active', reason }, paused.etag, 200, currentScope)
  await lead.get('/me', 401)
  const current = (await owner.get('/platform/tenants')).items.find((t) => t.id === company.id)
  await owner.post(companyPath + '/recover', { reason }, 403, { 'If-Match': current.etag })
  await owner.request('DELETE', '/platform/tenant-sessions/current', undefined, 204, currentScope)
  await owner.post(companyPath + '/recover', { reason, password: randomUUID() }, 401, {
    'If-Match': current.etag,
  })
  const recovery = await owner.post(companyPath + '/recover', { reason: '비밀번호 분실', password }, 201, {
    'If-Match': current.etag,
  })
  assert.equal(recovery.accounts[0].email, issued.email)
  assert.ok(recovery.accounts[0].temporaryPassword !== issued.temporaryPassword)
  const reset = api(origin)
  const fresh = { email: issued.email, password: recovery.accounts[0].temporaryPassword }
  assert.equal((await reset.post('/auth/login', fresh, 202)).step, 'change')
  await reset.get('/auth/memberships', 401)
  await reset.post('/auth/login', { ...fresh, newPassword: randomUUID() }, 200)
  assert.ok((await reset.post('/auth/sessions', { membershipId: initial.membershipId })).owner)
  // The operator's own history keeps every action with its reason, and only what they did.
  const day = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10)
  const operations = `/platform/audit?from=${day(-1)}&to=${day(2)}&limit=100`
  const actions = (await owner.get(operations)).items
  // A screen opened before the deployment still sends the access it closed.
  assert.equal((await owner.get(`${operations}&scopeId=${randomUUID()}`)).items.length, actions.length)
  const seen = (tenantId) =>
    actions
      .filter((item) => item.tenantId === tenantId)
      .map((item) => [item.action, item.result, item.reason])
  const own = seen(company.id)
  for (const entry of [
    ['tenantRecovered', 'allowed', '비밀번호 분실'],
    ['tenantRecovered', 'denied', reason],
    ['tenantResumed', 'allowed', reason],
    ['tenantResumed', 'denied', reason],
    ['tenantSuspended', 'allowed', reason],
    ['tenantEdited', 'allowed', '이름 변경'],
    ['accessStarted', 'allowed', reason],
    ['tenantCreated', 'allowed', reason],
  ])
    assert.ok(
      own.some((item) => isDeepStrictEqual(item, entry)),
      'Missing in the history: ' + entry,
    )
  assert.ok(seen('moon').length && seen('moon').every(([, result]) => result === 'denied'))
  const opened = actions.find((item) => item.tenantId === 'sand' && item.action === 'accessStarted')
  assert.deepEqual([opened.reason, opened.collections], [reason, ['tasks', 'audit']])
  assert.ok(actions.every((item) => item.action !== 'viewed' && item.ownerId === opened.ownerId))
  // The company keeps the same reason in its own audit.
  const kept = await fixture(
    origin,
    async (db) =>
      (
        await db.query(
          "SELECT action,reason FROM audit WHERE tenant_id=$1 AND action IN ('tenantSuspended','recoverTenant') AND result='allowed' ORDER BY action",
          [company.id],
        )
      ).rows,
  )
  assert.deepEqual(kept, [
    { action: 'recoverTenant', reason: '비밀번호 분실' },
    { action: 'tenantSuspended', reason },
  ])
}
