import assert from 'node:assert/strict'
import test from 'node:test'
import { halfHours, nearestHalfHour, notTime, readTime, wholeTime } from '../../packages/ui/src/time.ts'

test('숫자만 쳐도 시각으로 읽고 언제나 HH:mm으로 맞춘다', () => {
  const read = {
    9: '09:00',
    0: '00:00',
    23: '23:00',
    930: '09:30',
    '0930': '09:30',
    2010: '20:10',
    '9:30': '09:30',
    '09:30': '09:30',
    ' 9:05 ': '09:05',
    '0000': '00:00',
    2359: '23:59',
    123: '01:23',
    '': '',
    '  ': '',
  }
  for (const [typed, time] of Object.entries(read)) assert.equal(readTime(typed), time, typed)
})

test('시각이 아닌 값은 짐작해서 고치지 않는다', () => {
  for (const typed of [
    '2570',
    '24',
    '2400',
    '960',
    '1260',
    '9:3',
    '9:',
    ':30',
    '12345',
    '9:300',
    '오전 9',
    '-9',
    '9.5',
  ])
    assert.equal(readTime(typed), undefined, typed)
})

test('더 칠 수 있는 값과 다 친 값, 시각에 쓸 수 없는 글자를 구분한다', () => {
  for (const typed of ['0930', '9:30', '12:30']) assert.equal(wholeTime(typed), true, typed)
  for (const typed of ['', '9', '93', '930', '9:3']) assert.equal(wholeTime(typed), false, typed)
  for (const typed of ['오', '9a', '-9']) assert.equal(notTime(typed), true, typed)
  for (const typed of ['', '9', '9:3', '2570', ' 930']) assert.equal(notTime(typed), false, typed)
})

test('목록은 하루를 30분씩 나누고 가까운 줄을 찾는다', () => {
  assert.equal(halfHours.length, 48)
  assert.deepEqual([halfHours[0], halfHours[19], halfHours.at(-1)], ['00:00', '09:30', '23:30'])
  const near = { '20:10': '20:00', '20:20': '20:30', '00:00': '00:00', '23:59': '23:30' }
  for (const [time, row] of Object.entries(near)) assert.equal(halfHours[nearestHalfHour(time)], row, time)
})
