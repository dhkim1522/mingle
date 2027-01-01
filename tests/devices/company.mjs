import { api } from '../product/access.mjs'
import { freshCompany } from '../product/fresh-company.mjs'
import { seoulDay, workRules } from '../product/home.mjs'
import { fixture } from '../product/managed-login.mjs'

export const leaveDay = 540
const match = (row) => ({ 'If-Match': row.etag })

/** The company the devices work in: two teams, one person for each device, and a stranger from another company. */
export async function cast(origin, keys) {
  const operator = api(origin, 'platform')
  await operator.login('owner', keys.owner)
  const admin = await freshCompany(origin, operator, keys.owner, '기기 시험')
  const stranger = await freshCompany(origin, operator, keys.owner, '다른 회사')
  const dev = await admin.post('/admin/teams', { name: '개발팀' })
  const design = await admin.post('/admin/teams', { name: '디자인팀' })
  await admin.patch('/admin/catalog', { ranks: ['사원'] }, (await admin.get('/catalog')).etag)
  const publish = async (kind, rules) =>
    admin.request(
      'PUT',
      '/admin/policies/' + kind,
      { rules, reason: '기기 시험', effectiveFrom: seoulDay() },
      200,
      match(await admin.get('/admin/policies/' + kind)),
    )
  await publish('approval', {
    enabledModes: ['sequential', 'parallel', 'reference', 'delegation'],
    parallelRule: 'all',
    amountRoutes: [],
  })
  await publish('work', workRules)
  await publish('leave', {
    enabledUnits: ['day'],
    allowOverlap: false,
    targetTeamIds: [],
    leaveTypes: [
      {
        code: 'annual',
        name: '연차',
        paid: true,
        usesBalance: true,
        grantMode: 'periodic',
        periodGrantMinutes: 10 * leaveDay,
        carryLimitMinutes: 0,
        carryValidDays: 366,
        periodBasis: 'hireDate',
      },
    ],
  })
  // Every day is a work day, so the run does not depend on the date.
  await fixture(origin, (db) =>
    db.query(
      `INSERT INTO holiday_workdays(tenant_id,day) SELECT $1,d::date
        FROM generate_series($2::date-400,$2::date+400,'1 day') d ON CONFLICT DO NOTHING`,
      [admin.tenantId, seoulDay()],
    ),
  )
  const hr = await admin.colleague('hr', '다온', [design.id], { hrAll: true })
  const lead = await admin.colleague('ra', '라온', [dev.id], { leadTeamIds: [dev.id] })
  const member = await admin.colleague('ga', '가람', [dev.id])
  const designer = await admin.colleague('na', '나래', [design.id])
  await hr.post('/hr/records', {
    memberId: member.id,
    position: '사원',
    department: '개발',
    joinedOn: seoulDay(-100),
    endedOn: null,
    reason: '등록',
  })
  const people = { admin, lead, member, designer }
  const names = { admin: admin.actor.displayName, lead: '라온', member: '가람', designer: '나래' }
  for (const [role, name] of Object.entries(names)) people[role].name = name
  const both = await admin.colleague('do', '도윤', [dev.id, design.id])
  const teamless = await admin.colleague('un', '은호', [])
  both.name = '도윤'
  teamless.name = '은호'
  // A company whose rules a check may change without disturbing the others.
  const another = (label) => freshCompany(origin, operator, keys.owner, label)
  const owner = { client: operator, password: keys.owner }
  const db = (work) => fixture(origin, work)
  // A login that nobody uses ends, the operator's after ten minutes. A run on a phone takes longer.
  let awake = Date.now()
  const keepAwake = async () => {
    if (Date.now() - awake < 60_000) return
    awake = Date.now()
    const everyone = [...Object.values(people), hr, both, teamless, stranger].map((one) =>
      one.get('/me/policies'),
    )
    // Somebody whom a check signed out is its own matter.
    await Promise.allSettled([operator.get('/platform/tenants'), ...everyone])
  }
  return { ...people, hr, both, teamless, stranger, dev, design, another, owner, db, keepAwake }
}
