import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { freshCompany } from './fresh-company.mjs'
import { publish, workRules } from './home.mjs'
import { fixture, loginPage } from './managed-login.mjs'

const hourMs = 3_600_000
const flexible = {
  mode: 'flexible',
  window: { start: '09:00', end: '18:00', endsNextDay: false },
  breaks: [{ start: '12:00', end: '13:00', endsNextDay: false }],
  flexStartFrom: '08:00',
  flexStartTo: '11:00',
}
const night = {
  mode: 'flexible',
  window: { start: '22:00', end: '07:00', endsNextDay: true },
  breaks: [],
  flexStartFrom: '21:00',
  flexStartTo: '23:00',
}

/** 유연근무: 휴가로 출근 가능 시간을 넘긴 날의 출근과, 휴가를 반영한 홈의 퇴근 예정. */
export async function flexClockTest(origin, keys, browser) {
  const operator = api(origin, 'platform')
  await operator.login('owner', keys.owner)
  const admin = await freshCompany(origin, operator, keys.owner, '유연')
  await publish(admin, 'work', {
    ...workRules,
    dailyMinutes: 480,
    enabledModes: ['flexible'],
    schedules: [flexible],
  })
  // Nobody has to keep to the hours on a public holiday, and this may run on one.
  await fixture(origin, (db) =>
    db.query(
      `INSERT INTO holiday_workdays(tenant_id,day) SELECT $1,d::date
        FROM generate_series(current_date-3,current_date+3,interval '1 day') d`,
      [admin.tenantId],
    ),
  )
  const team = await admin.post('/admin/teams', { name: '제품팀' })
  const member = await admin.colleague('yun', '이윤서', [team.id])
  const peer = await admin.colleague('peer', '한가람', [team.id])
  // The server's clock cannot be moved, so the company moves to a time zone where it is that hour now.
  let date, at
  const moveTo = async (hour) => {
    const offset = ((hour - new Date().getUTCHours() + 36) % 24) - 12
    date = new Date(Date.now() + offset * hourMs).toISOString().slice(0, 10)
    at = (time, days = 0) =>
      new Date(Date.parse(`${date}T${time}:00Z`) + (days * 24 - offset) * hourMs).toISOString()
    await fixture(origin, async (db) => {
      await db.query('UPDATE tenants SET time_zone=$2 WHERE id=$1', [
        admin.tenantId,
        `Etc/GMT${offset > 0 ? '-' : '+'}${Math.abs(offset)}`,
      ])
      await db.query("UPDATE business_policies SET effective_from='2026-01-01' WHERE tenant_id=$1", [
        admin.tenantId,
      ])
    })
  }
  const work = (schedule) =>
    fixture(origin, (db) =>
      db.query(
        "UPDATE business_policies SET rules=jsonb_set(rules,'{schedules,0}',$2::jsonb) WHERE tenant_id=$1 AND kind='work'",
        [admin.tenantId, JSON.stringify(schedule)],
      ),
    )
  await moveTo(13)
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
  const refused = async (user, why) =>
    assert.equal(await user.post('/me/shifts', clock, 422), 'FLEX_WINDOW', why)
  const cancel = (id) => change(id, "cancelled_at=starts_at-interval '1 hour',cancelled_by=member_id")
  const forget = (user) =>
    fixture(origin, (db) =>
      db.query('DELETE FROM leave_requests WHERE tenant_id=$1 AND member_id=$2', [admin.tenantId, user.id]),
    )

  await refused(member, 'no leave')
  await leave(peer, at('09:00'), at('13:00'))
  await refused(member, "a colleague's leave")
  await leave(member, at('09:00'), at('13:00'), 'pending')
  await refused(member, 'leave that waits for approval')
  await cancel(await leave(member, at('09:00'), at('13:00')))
  await refused(member, 'cancelled leave')
  await leave(member, at('09:00'), at('11:00'))
  await refused(member, 'leave that was over by the last arrival time')
  await leave(member, at('11:30'), at('13:00'))
  await refused(member, 'leave that began after it')
  await leave(member, at('09:00'), at('17:00'))
  await refused(member, 'leave that is not over yet')
  await forget(member)
  await leave(member, at('09:00'), at('13:00'))
  const shift = await member.post('/me/shifts', clock)

  // The break right after the leave is over as well, even when the leave ends with the arrival time.
  await forget(peer)
  await work({ ...flexible, flexStartTo: '12:00' })
  await leave(peer, at('09:00'), at('12:00'))
  await peer.post('/me/shifts', clock)
  await work(flexible)

  // Home counts to the same planned end as overtime: 11:00 after two hours of leave still ends at 18:00.
  await forget(member)
  await fixture(origin, (db) =>
    db.query('UPDATE staff_shifts SET started_at=$2,effective_start=$2 WHERE id=$1', [shift.id, at('11:00')]),
  )
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  try {
    page.setDefaultTimeout(8000)
    await loginPage(page, origin, { [member.email]: member.password }, member.email)
    const meter = page.locator('.home-meter')
    const filled = () => meter.locator('i > i').evaluate((bar) => Number.parseFloat(bar.style.width))
    // Only the clock-in shows, as the end moves with it.
    await expect(meter).toHaveText('11:00')
    const whole = await filled()
    const taken = await leave(member, at('09:00'), at('11:00'))
    await page.reload()
    await expect(meter).toHaveText('11:00')
    await expect.poll(filled).toBeGreaterThan(whole)
    assert.deepEqual((await member.get('/me/shifts/current')).activeHours, {
      startsAt: at('11:00'),
      endsAt: at('18:00'),
    })
    await cancel(taken)
    await page.reload()
    await expect(meter).toHaveText('11:00')
  } finally {
    await page.close()
  }

  // Hours that began yesterday evening: the leave is yesterday's, and so are the planned hours.
  await moveTo(2)
  await work(night)
  const late = await admin.colleague('late', '박솔', [team.id])
  await refused(late, 'after midnight without leave')
  await leave(late, at('22:00', -1), at('23:00', -1))
  await refused(late, 'leave that was over by the last arrival time of the evening')
  await leave(late, at('22:00', -1), at('02:00'))
  const { startedAt } = await late.post('/me/shifts', clock)
  const from = Math.floor(Date.parse(startedAt) / 60_000) * 60_000
  // Nine hours without the four on leave.
  assert.deepEqual((await late.get('/me/shifts/current')).activeHours, {
    startsAt: new Date(from).toISOString(),
    endsAt: new Date(from + 5 * hourMs).toISOString(),
  })
}
