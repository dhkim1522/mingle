import assert from 'node:assert/strict'
import test from 'node:test'
import { dayProgress, daysBetween, dayWorked } from '../../apps/web/src/product/home-day.ts'

const window = (start, end, endsNextDay = false) => ({ start, end, endsNextDay })
const fixed = { mode: 'fixed', window: window('09:00', '18:00'), breaks: [] }
const flexible = { ...fixed, mode: 'flexible', flexStartFrom: '08:00', flexStartTo: '10:00' }
const night = { mode: 'shiftNight', window: window('22:00', '07:00', true), breaks: [] }
const text = (schedule, now, workdays) => dayProgress({ schedule, now, workdays }).text
const nine = { from: '2026-12-15T09:00', to: '2026-12-15T18:00' }

test('출근 전에는 시작까지 남은 시간이나 지난 시간을 알린다', () => {
  assert.deepEqual(dayProgress({ schedule: fixed, now: '2026-12-15T08:52' }), {
    from: '09:00',
    to: '18:00',
    done: 0,
    text: '시작까지 8분',
  })
  assert.equal(text(fixed, '2026-12-15T09:00'), '시작까지 0분')
  assert.equal(text(fixed, '2026-12-15T10:20'), '시작 시각 1시간 20분 지남')
  assert.equal(text(fixed, '2026-12-15T18:00'), '근무 시간이 끝났어요')
  assert.equal(text(flexible, '2026-12-15T08:30'), '출근 08:00 ~ 10:00')
})

test('근무일이 아니면 늦은 것으로 알리지 않는다', () => {
  assert.equal(text(fixed, '2026-12-20T10:00', [1, 2, 3, 4, 5]), '근무일이 아니에요')
  // A night shift that started on Friday is still Friday's work after midnight.
  assert.equal(text(night, '2026-12-19T01:00', [1, 2, 3, 4, 5]), '시작 시각 3시간 지남')
})

test('하루 휴가인 날은 늦은 것 대신 휴가로 알린다', () => {
  const at = (now) => dayProgress({ schedule: fixed, now, onLeave: true }).text
  assert.equal(at('2026-12-15T10:20'), '오늘은 휴가예요')
  assert.equal(at('2026-12-15T19:00'), '오늘은 휴가예요')
  // Afternoon leave ends the hours early.
  assert.equal(
    dayProgress({ schedule: fixed, now: '2026-12-15T14:30', over: true }).text,
    '근무 시간이 끝났어요',
  )
})

test('휴일에는 근무 요일이어도 늦은 것으로 알리지 않는다', () => {
  const off = (schedule, now) =>
    dayProgress({ schedule, now, workdays: [1, 2, 3, 4, 5], daysOff: ['2026-12-25'] }).text
  assert.equal(off(fixed, '2026-12-25T10:00'), '근무일이 아니에요')
  assert.equal(off(fixed, '2026-12-24T10:00'), '시작 시각 1시간 지남')
  // The night shift that started before the holiday goes on into it, and the holiday's own night is off.
  assert.equal(off(night, '2026-12-25T01:00'), '시작 시각 3시간 지남')
  assert.equal(off(night, '2026-12-25T23:00'), '근무일이 아니에요')
  assert.equal(
    dayProgress({
      schedule: fixed,
      now: '2026-12-25T10:00',
      planned: { from: '2026-12-25T09:00', to: '2026-12-25T18:00' },
      daysOff: ['2026-12-25'],
    }).text,
    '퇴근까지 8시간',
  )
})

test('근무 중에는 서버가 준 예정 시각으로 퇴근까지 남은 시간을 알린다', () => {
  const at = (now, planned = nine, schedule = fixed) => dayProgress({ schedule, now, planned })
  const noon = at('2026-12-15T12:00')
  assert.equal(noon.text, '퇴근까지 6시간')
  assert.equal(Math.round(noon.done * 100), 33)
  const over = at('2026-12-15T18:20')
  assert.deepEqual([over.done, over.text], [1, '퇴근 시각 20분 지남'])
  assert.equal(at('2026-12-15T08:50').done, 0)
  const late = { from: '2026-12-15T22:00', to: '2026-12-16T07:00' }
  assert.equal(at('2026-12-16T05:00', late, night).text, '퇴근까지 2시간')
  // 11:00 after two hours of leave: seven hours are left, not the full nine.
  const flex = { from: '2026-12-15T11:00', to: '2026-12-15T18:00' }
  assert.deepEqual(at('2026-12-15T14:30', flex, flexible), {
    from: '11:00',
    to: '18:00',
    done: 0.5,
    text: '퇴근까지 3시간 30분',
  })
})

test('퇴근한 날은 휴게를 뺀 근무 시간을 알린다', () => {
  const lunch = { ...fixed, breaks: [window('12:00', '13:00')] }
  const worked = (schedule, since, until) => dayWorked({ schedule, since, until }).text
  assert.deepEqual(dayWorked({ schedule: lunch, since: '2026-12-15T08:58', until: '2026-12-15T18:05' }), {
    from: '08:58',
    to: '18:05',
    done: 1,
    text: '8시간 7분 근무',
  })
  assert.equal(worked(lunch, '2026-12-15T09:00', '2026-12-15T12:20'), '3시간 근무')
  assert.equal(worked(lunch, '2026-12-15T13:00', '2026-12-15T18:00'), '5시간 근무')
  const late = { ...night, breaks: [window('02:00', '03:00'), window('23:30', '00:30', true)] }
  assert.equal(worked(late, '2026-12-15T22:00', '2026-12-16T07:00'), '7시간 근무')
  assert.equal(worked(late, '2026-12-16T00:00', '2026-12-16T07:00'), '5시간 30분 근무')
  assert.equal(worked(undefined, '2026-12-15T09:00', '2026-12-15T18:00'), '')
})

test('날짜 사이의 날 수를 센다', () => {
  assert.equal(daysBetween('2026-12-12', '2026-12-15'), 3)
  assert.equal(daysBetween('2026-12-31T23:59', '2027-01-01'), 1)
})
