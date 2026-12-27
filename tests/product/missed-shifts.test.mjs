import assert from 'node:assert/strict'
import test from 'node:test'
import { attendanceStaff, reviewers, teamName } from '../../apps/server/dist/review-line.js'
import { workTimes } from '../../apps/web/src/product/shift-times.ts'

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

test('퇴근이 출근보다 이르면 다음 날이고 연말도 넘는다', () => {
  const times = (...input) => {
    const { start, end, nextDay } = workTimes(...input)
    return [start, end, nextDay]
  }
  assert.deepEqual(times('2026-12-14', '09:00', '18:00'), ['2026-12-14T09:00', '2026-12-14T18:00', false])
  assert.deepEqual(times('2026-12-31', '22:00', '07:00'), ['2026-12-31T22:00', '2027-01-01T07:00', true])
  // The same minute stays on the day, so it is refused instead of becoming a whole day.
  assert.deepEqual(times('2026-12-14', '09:00', '09:00'), ['2026-12-14T09:00', '2026-12-14T09:00', false])
  // Night work may start after midnight. The day's own evening start stays on the day.
  assert.deepEqual(times('2026-12-31', '00:30', '07:00', '07:00'), [
    '2027-01-01T00:30',
    '2027-01-01T07:00',
    true,
  ])
  assert.deepEqual(times('2026-12-31', '22:00', '07:00', '07:00'), [
    '2026-12-31T22:00',
    '2027-01-01T07:00',
    true,
  ])
  assert.deepEqual(times('2026-12-14', '09:00', ''), ['2026-12-14T09:00', '', false])
})
