import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { freshCompany } from './fresh-company.mjs'
import { publish, workRules } from './home.mjs'
import { fixture, loginPage } from './managed-login.mjs'

const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date())
const seoul = (date, time) => new Date(`${date}T${time}:00+09:00`).toISOString()
// The arrival window closes with the first minute of the day, so the check gives the same answer at any hour.
const closed = {
  mode: 'flexible',
  window: { start: '00:00', end: '23:00', endsNextDay: false },
  breaks: [],
  flexStartFrom: '00:00',
  flexStartTo: '00:00',
}
const usual = {
  mode: 'flexible',
  window: { start: '09:00', end: '18:00', endsNextDay: false },
  breaks: [{ start: '12:00', end: '13:00', endsNextDay: false }],
  flexStartFrom: '08:00',
  flexStartTo: '11:00',
}

/** 유연근무: 휴가로 출근 가능 시간을 넘긴 날의 출근과, 휴가를 반영한 홈의 퇴근 예정. */
export async function flexClockTest(origin, keys, browser) {
  const operator = api(origin, 'platform')
  await operator.login('owner', keys.owner)
  const admin = await freshCompany(origin, operator, keys.owner, '유연')
  await publish(admin, 'work', {
    ...workRules,
    dailyMinutes: 1380,
    enabledModes: ['flexible'],
    schedules: [closed],
  })
  const team = await admin.post('/admin/teams', { name: '제품팀' })
  const member = await admin.colleague('yun', '이윤서', [team.id])
  const peer = await admin.colleague('peer', '한가람', [team.id])
  const date = today()
  const leave = (user, startsAt, endsAt, state = 'approved') =>
    fixture(origin, async (db) => {
      const {
        rows: [{ id }],
      } = await db.query(
        `INSERT INTO approvals(tenant_id,author_id,kind,title,state,policy_version)
          VALUES($1,$2,'leave','휴가',$3,1) RETURNING id`,
        [admin.tenantId, user.id, state],
      )
      await db.query(
        `INSERT INTO leave_requests(tenant_id,approval_id,member_id,leave_type,unit,starts_at,ends_at,work_version,
          leave_version,minutes,portions,allow_overlap) VALUES($1,$2,$3,'annual','hour',$4,$5,1,1,0,$6,false)`,
        [admin.tenantId, id, user.id, startsAt, endsAt, JSON.stringify([{ days: [{ date, minutes: 60 }] }])],
      )
      return id
    })
  const change = (id, set) =>
    fixture(origin, (db) => db.query(`UPDATE leave_requests SET ${set} WHERE approval_id=$1`, [id]))
  const clock = { mode: 'flexible', location: 'office', workPolicyVersion: 1 }
  const refused = async (why) => assert.equal(await member.post('/me/shifts', clock, 422), 'FLEX_WINDOW', why)
  const midnight = seoul(date, '00:00')

  await refused('no leave')
  await leave(peer, midnight, seoul(date, '05:00'))
  await refused("a colleague's leave")
  await leave(member, midnight, seoul(date, '05:00'), 'pending')
  await refused('leave that waits for approval')
  const cancelled = await leave(member, midnight, seoul(date, '05:00'))
  await change(cancelled, "cancelled_at=starts_at-interval '1 hour',cancelled_by=member_id")
  await refused('cancelled leave')
  await leave(member, new Date(Date.parse(midnight) - 3_600_000).toISOString(), midnight)
  await refused('leave that was over by the last arrival time')
  await leave(member, seoul(date, '00:30'), seoul(date, '05:00'))
  await refused('leave that began after it')
  await leave(member, midnight, seoul(date, '00:30'))
  const shift = await member.post('/me/shifts', clock)

  // Home counts to the same planned end as overtime: 11:00 after two hours of leave still ends at 18:00.
  await fixture(origin, async (db) => {
    await db.query('DELETE FROM leave_requests WHERE tenant_id=$1 AND member_id=$2', [
      admin.tenantId,
      member.id,
    ])
    await db.query(
      "UPDATE business_policies SET rules=jsonb_set(rules,'{schedules,0}',$2::jsonb) WHERE tenant_id=$1 AND kind='work'",
      [admin.tenantId, JSON.stringify(usual)],
    )
    await db.query(
      `UPDATE staff_shifts SET started_at=$2,effective_start=$2,
        policy=jsonb_set(policy,'{rules,schedules,0}',$3::jsonb) WHERE id=$1`,
      [shift.id, seoul(date, '11:00'), JSON.stringify(usual)],
    )
  })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  try {
    page.setDefaultTimeout(8000)
    await loginPage(page, origin, { [member.email]: member.password }, member.email)
    const meter = page.locator('.home-meter small')
    await expect(meter).toHaveText(['11:00', '20:00'])
    const taken = await leave(member, seoul(date, '09:00'), seoul(date, '11:00'))
    await page.reload()
    await expect(meter).toHaveText(['11:00', '18:00'])
    assert.deepEqual((await member.get('/me/shifts/current')).activeHours, {
      startsAt: seoul(date, '11:00'),
      endsAt: seoul(date, '18:00'),
    })
    await change(taken, "cancelled_at=starts_at-interval '1 hour',cancelled_by=member_id")
    await page.reload()
    await expect(meter).toHaveText(['11:00', '20:00'])
  } finally {
    await page.close()
  }
}
