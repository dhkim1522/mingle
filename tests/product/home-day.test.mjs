import assert from 'node:assert/strict'
import test from 'node:test'
import { dayProgress, daysBetween } from '../../apps/web/src/product/home-day.ts'

const window = (start, end, endsNextDay = false) => ({ start, end, endsNextDay })
const fixed = { mode: 'fixed', window: window('09:00', '18:00'), breaks: [] }
const flexible = { ...fixed, mode: 'flexible', flexStartFrom: '08:00', flexStartTo: '10:00' }
const night = { mode: 'shiftNight', window: window('22:00', '07:00', true), breaks: [] }
const week = { workdays: [1, 2, 3, 4, 5], daysOff: ['2026-12-25'] }
const bar = (schedule, now, active) => {
  const { from, to, done } = dayProgress({ schedule, now, active, ...week })
  return [from, to, Math.round(done * 100)]
}
const nine = (date, since = '09:02') => ({
  since: `${date}T${since}`,
  from: `${date}T09:00`,
  to: `${date}T18:00`,
})

test('정해진 근무 시각이 있는 날에만 시작과 끝을 보인다', () => {
  assert.deepEqual(bar(fixed, '2026-12-15T08:52'), ['09:00', '18:00', 0])
  assert.deepEqual(bar(night, '2026-12-15T21:00'), ['22:00', '07:00', 0])
  assert.deepEqual(bar(flexible, '2026-12-15T08:30'), ['', '', 0])
  // A day off by the weekday, and a holiday on a weekday.
  assert.deepEqual(bar(fixed, '2026-12-20T10:00'), ['', '', 0])
  assert.deepEqual(bar(fixed, '2026-12-25T10:00'), ['', '', 0])
  // A night shift that started on Friday is still Friday's work, and the holiday's own night is off.
  assert.deepEqual(bar(night, '2026-12-19T01:00'), ['22:00', '07:00', 0])
  assert.deepEqual(bar(night, '2026-12-25T23:00'), ['', '', 0])
})

test('근무 중에는 서버가 준 예정 시각으로 막대를 채운다', () => {
  assert.deepEqual(bar(fixed, '2026-12-15T12:00', nine('2026-12-15')), ['09:00', '18:00', 33])
  assert.deepEqual(bar(fixed, '2026-12-15T18:20', nine('2026-12-15')), ['09:00', '18:00', 100])
  assert.deepEqual(bar(fixed, '2026-12-15T08:50', nine('2026-12-15', '08:45')), ['09:00', '18:00', 0])
  const late = { since: '2026-12-15T21:58', from: '2026-12-15T22:00', to: '2026-12-16T07:00' }
  assert.deepEqual(bar(night, '2026-12-16T05:00', late), ['22:00', '07:00', 78])
})

test('유연근무와 쉬는 날에는 출근한 시각만 보인다', () => {
  // 11:00 after two hours of leave: the day is seven hours long, not the full nine.
  const flex = { since: '2026-12-15T11:00', from: '2026-12-15T11:00', to: '2026-12-15T18:00' }
  assert.deepEqual(bar(flexible, '2026-12-15T14:30', flex), ['11:00', '', 50])
  // The usual hours of a weekday say nothing about a day off.
  assert.deepEqual(bar(fixed, '2026-12-20T19:52', nine('2026-12-20', '19:52')), ['19:52', '', 0])
  assert.deepEqual(bar(fixed, '2026-12-25T14:30', nine('2026-12-25', '10:00')), ['10:00', '', 50])
})

test('날짜 사이의 날 수를 센다', () => {
  assert.equal(daysBetween('2026-12-12', '2026-12-15'), 3)
  assert.equal(daysBetween('2026-12-31T23:59', '2027-01-01'), 1)
})
