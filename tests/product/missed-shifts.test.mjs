import assert from 'node:assert/strict'
import test from 'node:test'
import {
  attendanceStaff,
  reviewers,
  teamName,
  visibleCorrections,
} from '../../apps/server/dist/review-line.js'
import { clockMoved, workTimes } from '../../apps/web/src/product/shift-times.ts'

const person = (id, teams, roles = {}, rest = {}) => ({
  id,
  name: id,
  owner: false,
  active: true,
  teams,
  roles: { leadTeamIds: [], hrTeamIds: [], hrAll: false, ...roles },
  ...rest,
})
const line = (people, teams = { division: null, team: 'division', other: null }) => ({
  people: new Map(people.map((one) => [one.id, one])),
  teams: new Map(Object.entries(teams).map(([id, parentId]) => [id, { name: id, parentId }])),
})
const chosen = ({ role, people }) => [role, ...people.map(({ id }) => id)]
const owner = person('owner', ['other'], {}, { owner: true })

test('정정 승인자는 조직장, 상위 조직장, 인사 담당자, 최고관리자 순이다', () => {
  const member = person('member', ['team'])
  const lead = person('lead', ['team'], { leadTeamIds: ['team'] })
  const boss = person('boss', ['division'], { leadTeamIds: ['division'] })
  const hr = person('hr', ['other'], { hrAll: true })
  assert.deepEqual(chosen(reviewers(line([member, lead, boss, hr, owner]), 'member')), ['lead', 'lead'])
  assert.deepEqual(chosen(reviewers(line([member, lead, boss, hr, owner]), 'lead')), ['lead', 'boss'])
  assert.deepEqual(chosen(reviewers(line([member, boss, hr, owner]), 'member')), ['lead', 'boss'])
  assert.deepEqual(chosen(reviewers(line([member, lead, boss, hr, owner]), 'boss')), ['hr', 'hr'])
  assert.deepEqual(chosen(reviewers(line([member, hr, owner]), 'member')), ['hr', 'hr'])
  assert.deepEqual(chosen(reviewers(line([member, hr, owner]), 'hr')), ['owner', 'owner'])
  assert.deepEqual(chosen(reviewers(line([owner]), 'owner')), ['owner'], 'nobody decides on their own')
})

test('일할 수 없는 조직장은 건너뛰고 겸임이면 모든 소속의 조직장이 받는다', () => {
  const both = person('member', ['team', 'other'])
  const away = person('away', ['team'], { leadTeamIds: ['team'] }, { active: false })
  const boss = person('boss', ['division'], { leadTeamIds: ['division'] })
  const side = person('side', ['other'], { leadTeamIds: ['other'] })
  assert.deepEqual(chosen(reviewers(line([both, away, boss]), 'member')), ['lead', 'boss'])
  assert.deepEqual(chosen(reviewers(line([both, away, boss, side]), 'member')), ['lead', 'side'])
  const two = person('two', ['team'], { leadTeamIds: ['team'] })
  assert.deepEqual(chosen(reviewers(line([both, two, side]), 'member')), ['lead', 'two', 'side'])
  assert.equal(teamName(line([both]), 'member'), 'team')
})

test('조직이 잘못 이어져도 승인자 찾기가 끝난다', () => {
  const member = person('member', ['a'])
  assert.deepEqual(chosen(reviewers(line([member, owner], { a: 'b', b: 'a' }), 'member')), ['owner', 'owner'])
})

test('근태 권한과 담당 조직이 있는 인사 담당자만 처리한다', () => {
  const member = person('member', ['team'])
  const records = person('records', [], { hrAll: true, hrPermissions: ['records'] })
  const scoped = person('scoped', [], { hrTeamIds: ['team'], hrPermissions: ['attendance'] })
  const elsewhere = person('elsewhere', [], { hrTeamIds: ['other'] })
  assert.deepEqual(chosen(attendanceStaff(line([member, records, scoped, elsewhere, owner]), 'member')), [
    'hr',
    'scoped',
  ])
  assert.deepEqual(chosen(attendanceStaff(line([member, records, elsewhere, owner]), 'member')), [
    'owner',
    'owner',
  ])
})

const times = (day, start, end, known) => {
  const wall = workTimes(day, start, end, known)
  return [wall.start, wall.end]
}
const hours = (date, from = '09:00', to = '18:00', last = date) => ({
  start: `${date}T${from}`,
  end: `${last}T${to}`,
})

test('퇴근이 출근보다 이르면 다음 날이고 연말도 넘는다', () => {
  assert.deepEqual(times('2026-12-14', '09:00', '18:00'), ['2026-12-14T09:00', '2026-12-14T18:00'])
  assert.deepEqual(times('2026-12-31', '22:00', '07:00'), ['2026-12-31T22:00', '2027-01-01T07:00'])
  // The same minute stays on the day, so it is refused instead of becoming a whole day.
  assert.deepEqual(times('2026-12-14', '09:00', '09:00'), ['2026-12-14T09:00', '2026-12-14T09:00'])
  assert.deepEqual(times('2026-12-14', '09:00', ''), ['2026-12-14T09:00', ''])
  assert.deepEqual(times('2026-12-14', '', ''), ['', ''])
})

test('출근 누락한 야간 근무는 자정 뒤에 시작해도 그날의 근무다', () => {
  const planned = hours('2026-12-31', '22:00', '07:00', '2027-01-01')
  const night = (start, end) => times('2026-12-31', start, end, { planned })
  assert.deepEqual(night('00:30', '07:00'), ['2027-01-01T00:30', '2027-01-01T07:00'])
  assert.deepEqual(night('22:00', '07:00'), ['2026-12-31T22:00', '2027-01-01T07:00'])
  // After the planned end it is no longer that night, so the day is not moved for it.
  assert.deepEqual(night('08:00', '12:00'), ['2026-12-31T08:00', '2026-12-31T12:00'])
})

test('자정을 걸친 기록은 근무표와 기록에 가까운 날짜로 정정한다', () => {
  const night = (date, last) => hours(date, '22:00', '07:00', last)
  // Clocked in late at 00:30, so the record says the 22nd, but the shift began on the 21st.
  const late = { recorded: '2026-12-22T00:30', planned: night('2026-12-22', '2026-12-23') }
  assert.deepEqual(times('2026-12-22', '22:00', '07:00', late), ['2026-12-21T22:00', '2026-12-22T07:00'])
  assert.deepEqual(times('2026-12-22', '23:50', '07:00', late), ['2026-12-21T23:50', '2026-12-22T07:00'])
  assert.deepEqual(times('2026-12-22', '00:10', '07:00', late), ['2026-12-22T00:10', '2026-12-22T07:00'])
  // Even when the button was pressed just before leaving.
  const end = { ...late, recorded: '2026-12-22T06:50' }
  assert.deepEqual(times('2026-12-22', '22:00', '07:00', end), ['2026-12-21T22:00', '2026-12-22T07:00'])
  // The other way: recorded in the evening, begun after midnight. The year may turn in between.
  const early = { recorded: '2026-12-21T22:00', planned: night('2026-12-21', '2026-12-22') }
  assert.deepEqual(times('2026-12-21', '00:30', '07:00', early), ['2026-12-22T00:30', '2026-12-22T07:00'])
  assert.deepEqual(times('2026-12-21', '21:30', '07:00', early), ['2026-12-21T21:30', '2026-12-22T07:00'])
  const year = { recorded: '2027-01-01T00:30', planned: night('2027-01-01', '2027-01-02') }
  assert.deepEqual(times('2027-01-01', '22:00', '07:00', year), ['2026-12-31T22:00', '2027-01-01T07:00'])
  // Tonight's own shift is not taken for last night's.
  const tonight = { recorded: '2026-12-22T21:55', planned: night('2026-12-22', '2026-12-23') }
  assert.deepEqual(times('2026-12-22', '22:00', '07:00', tonight), ['2026-12-22T22:00', '2026-12-23T07:00'])
})

test('주간 근무의 정정은 다른 날짜로 옮기지 않는다', () => {
  const day = (recorded) => ({ recorded: `2026-12-22T${recorded}`, planned: hours('2026-12-22') })
  for (const recorded of ['08:57', '13:00', '18:30', '23:30'])
    for (const start of ['05:00', '08:00', '09:00', '14:00', '22:00'])
      assert.equal(
        times('2026-12-22', start, '', day(recorded))[0],
        `2026-12-22T${start}`,
        `${recorded} → ${start}`,
      )
  // Pressed at 23:30, half past midnight is an hour later, not 23 hours earlier.
  assert.equal(times('2026-12-22', '00:30', '', day('23:30'))[0], '2026-12-23T00:30')
})

test('근무표가 없으면 기록에서 여섯 시간 안일 때만 자정을 넘긴다', () => {
  const at = (recorded, start) => times('2026-12-22', start, '', { recorded: `2026-12-22T${recorded}` })[0]
  assert.equal(at('00:30', '22:00'), '2026-12-21T22:00')
  assert.equal(at('22:00', '00:30'), '2026-12-23T00:30')
  assert.equal(at('18:30', '06:00'), '2026-12-22T06:00')
  assert.equal(at('09:00', '22:00'), '2026-12-22T22:00')
  assert.equal(times('2026-12-22', '22:00', '')[0], '2026-12-22T22:00')
})

test('근태 알림이 많아도 승인 순서는 한 번만 읽고 없으면 조회하지 않는다', async () => {
  const queries = []
  const people = [person('member', ['team']), person('lead', ['team'], { leadTeamIds: ['team'] })]
  const ctx = {
    tenant: 'tenant',
    member: 'lead',
    roles: people[1].roles,
    db: {
      query: async (sql, values) => {
        queries.push(sql)
        return /json_agg/.test(sql)
          ? { rows: [{ people, teams: [{ id: 'team', name: 'team', parentId: null }] }] }
          : { rows: values[1].map((id) => ({ id, memberId: 'member' })) }
      },
    },
  }
  const targets = Array.from({ length: 30 }, (_, at) => `request${at}`)
  assert.equal((await visibleCorrections(ctx, targets)).size, 30)
  assert.equal(queries.length, 2)
  queries.length = 0
  assert.deepEqual(await visibleCorrections(ctx, []), new Set())
  assert.equal(queries.length, 0)
})

test('켜 둔 화면은 날짜가 바뀌거나 다음 날 근무의 출근이 열릴 때 다시 읽는다', () => {
  const moved = (from, to, start) => clockMoved(`2026-12-31T${from}`, to, start)
  assert.equal(moved('23:59', '2027-01-01T00:00'), true)
  assert.equal(moved('14:00', '2026-12-31T21:59', '00:00'), false)
  assert.equal(moved('14:00', '2026-12-31T22:00', '00:00'), true)
  assert.equal(moved('22:00', '2026-12-31T23:00', '00:00'), false)
  assert.equal(moved('14:00', '2026-12-31T22:30', '00:30'), true)
  assert.equal(moved('14:00', '2026-12-31T23:59', '09:00'), false)
})
