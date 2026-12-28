import assert from 'node:assert/strict'
import test from 'node:test'
import { shiftMarks } from '../../apps/server/dist/overtime.js'

const at = (date, time) => Date.parse(`${date}T${time}+09:00`)
const next = (date, days = 1) => new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10)
// 2026-12-14 is a Monday.
const mon = '2026-12-14'
const sat = '2026-12-12'
const day = {
  mode: 'fixed',
  window: { start: '09:00', end: '18:00', endsNextDay: false },
  breaks: [{ start: '12:00', end: '13:00' }],
}
const night = {
  mode: 'shiftNight',
  window: { start: '22:00', end: '07:00', endsNextDay: true },
  breaks: [],
}
const flex = { ...day, mode: 'flexible', flexStartFrom: '08:00', flexStartTo: '10:00' }
const planned = (date, { window }) => ({
  date,
  startsAt: at(date, window.start),
  endsAt: at(window.endsNextDay ? next(date) : date, window.end),
})
/** Times are 'HH:mm', or a full instant for another day. */
const record = (from, to, { date = mon, schedule = day, id = 'one' } = {}) => ({
  id,
  date,
  start: typeof from === 'number' ? from : at(date, from),
  end: to === null || typeof to === 'number' ? to : at(date, to),
  workdays: [1, 2, 3, 4, 5],
  schedule,
  own: planned(date, schedule),
  before: planned(next(date, -1), schedule),
})
const marks = (one, { others = [], closed = [], leaves = [], requests = [] } = {}) =>
  shiftMarks(one, [one, ...others], new Set(closed), leaves, requests)
const clock = (value) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', timeStyle: 'short' }).format(new Date(value))
const offered = (value) =>
  value.overtimeOffer && [clock(value.overtimeOffer.startsAt), clock(value.overtimeOffer.endsAt)]
const leave = (unit, from, to, name = '연차') => ({
  unit,
  name,
  startsAt: at(mon, from),
  endsAt: at(mon, to),
  dates: [mon],
})
const asked = (from, to, rest = {}) => ({
  shiftId: 'one',
  kind: 'overtime',
  status: 'approved',
  start: at(mon, from),
  end: at(mon, to),
  originalStart: at(mon, '09:00'),
  originalEnd: at(mon, to),
  ...rest,
})

test('10분 넘게 일찍 퇴근하면 조퇴, 30분 넘게 늦으면 연장근무를 신청할 수 있다', () => {
  assert.deepEqual(marks(record('09:00', '17:49')), { leftEarly: true })
  assert.deepEqual(marks(record('09:00', '17:50')), {})
  assert.deepEqual(marks(record('09:00', '18:30')), {})
  // Seconds do not decide: the screen shows and asks for whole minutes.
  assert.deepEqual(marks(record('09:00', '18:30:59')), {})
  assert.deepEqual(offered(marks(record('09:00:20', '18:31:40'))), ['18:00', '18:31'])
  const { overtimeOffer } = marks(record('08:58', '20:10'))
  assert.deepEqual([clock(overtimeOffer.plannedStart), clock(overtimeOffer.plannedEnd)], ['09:00', '18:00'])
  assert.deepEqual(marks(record('09:00', null)), {}, 'nothing is judged before the clock-out')
})

test('승인된 휴가가 설명하는 이른 퇴근은 조퇴가 아니다', () => {
  const half = leave('halfDay', '14:00', '18:00')
  assert.deepEqual(marks(record('09:03', '14:00'), { leaves: [half] }), {
    leave: { unit: 'halfDay', leaveTypeName: '연차' },
  })
  assert.deepEqual(marks(record('09:03', '13:40'), { leaves: [half] }), { leftEarly: true })
  // The break right before the leave is not work either.
  const afternoon = leave('halfDay', '13:00', '18:00')
  assert.equal(marks(record('09:00', '12:00'), { leaves: [afternoon] }).leftEarly, undefined)
  // Leave that ends earlier in the day says nothing about the evening.
  const morning = leave('halfDay', '09:00', '13:00')
  assert.deepEqual(marks(record('13:00', '17:00'), { leaves: [morning] }), { leftEarly: true })
  const hours = [leave('hour', '17:00', '18:00'), leave('hour', '16:00', '17:00')]
  assert.equal(marks(record('09:00', '16:00'), { leaves: hours }).leave.unit, 'hour')
  assert.equal(
    marks(record('09:00', '11:00'), { leaves: [leave('day', '09:00', '18:00')] }).leftEarly,
    undefined,
  )
})

test('유연근무는 실제 출근부터 정해진 시간을 센다', () => {
  const options = { schedule: flex }
  assert.deepEqual(marks(record('10:00', '18:30', options)), { leftEarly: true })
  assert.deepEqual(marks(record('10:00', '19:00', options)), {})
  assert.deepEqual(offered(marks(record('08:00', '18:00', options))), ['17:00', '18:00'])
})

test('자정을 넘긴 근무와 야간 근무는 시작한 근무일의 예정으로 판단한다', () => {
  const tue = next(mon)
  assert.deepEqual(offered(marks(record('09:00', at(tue, '00:40')))), ['18:00', '00:40'])
  const options = { schedule: night }
  assert.deepEqual(marks(record('22:00', at(tue, '07:20'), options)), {})
  assert.deepEqual(marks(record('22:00', at(tue, '06:00'), options)), { leftEarly: true })
  assert.deepEqual(offered(marks(record('22:00', at(tue, '08:00'), options))), ['07:00', '08:00'])
  // Clocked in after midnight: still the night that began on Monday.
  const late = record('00:30', '07:00', { date: tue, schedule: night })
  assert.deepEqual(marks(late), {})
  // Extra work past midnight is not an early leave of the new day.
  assert.deepEqual(offered(marks(record('00:10', '01:00', { date: tue }))), ['00:10', '01:00'])
})

test('하루에 여러 번 근무하면 마지막 근무만 조퇴로 본다', () => {
  const morning = record('09:00', '12:00')
  const afternoon = record('13:00', '18:00', { id: 'two' })
  assert.deepEqual(marks(morning, { others: [afternoon] }), {})
  assert.deepEqual(marks(afternoon, { others: [morning] }), {})
  const evening = record('20:00', '21:00', { id: 'two' })
  assert.deepEqual(offered(marks(evening, { others: [morning] })), ['20:00', '21:00'])
})

test('휴무일과 공휴일은 근무 전체를 신청하고 조퇴로 보지 않는다', () => {
  const weekend = marks(record('10:00', '12:00', { date: sat }))
  assert.deepEqual(offered(weekend), ['10:00', '12:00'])
  assert.equal(weekend.overtimeOffer.plannedStart, undefined)
  assert.deepEqual(offered(marks(record('10:00', '15:00'), { closed: [mon] })), ['10:00', '15:00'])
  assert.deepEqual(marks(record('10:00', '10:30', { date: sat })), {})
})

test('신청과 승인 뒤에는 남은 시간만 다시 신청할 수 있다', () => {
  const one = record('09:00', '20:10')
  const waiting = marks(one, { requests: [asked('18:00', '20:10', { status: 'pending' })] })
  assert.deepEqual([waiting.overtime.status, waiting.overtime.minutes], ['pending', 130])
  assert.equal(waiting.overtimeOffer, undefined)
  // A correction that waits holds the record, too.
  const correction = asked('09:00', '19:00', { kind: 'correction', status: 'pending' })
  assert.deepEqual(marks(one, { requests: [correction] }), {})
  const approved = asked('18:00', '19:00', { originalEnd: at(mon, '20:10') })
  assert.deepEqual(marks(one, { requests: [approved] }).overtimeOffer, undefined)
  // Corrected afterwards: shorter counts only what is left, longer may be asked for again.
  const longer = asked('18:00', '20:10')
  assert.equal(marks(record('09:00', '19:00'), { requests: [longer] }).overtime.minutes, 60)
  assert.equal(marks(record('09:00', '17:55'), { requests: [longer] }).overtime, undefined)
  const extended = marks(record('09:00', '21:00'), { requests: [longer] })
  assert.deepEqual([extended.overtime.minutes, offered(extended)], [130, ['18:00', '21:00']])
})
