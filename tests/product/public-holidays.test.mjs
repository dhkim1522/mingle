import assert from 'node:assert/strict'
import test from 'node:test'
import { daysOff } from '../../apps/server/dist/holidays.js'
import { holidayYears, publicHolidays } from '../../apps/server/dist/public-holidays.js'

// 표를 옮길 때 생기는 실수를 잡는다. 음력 날짜는 ICU 달력으로, 대체공휴일은 관공서의 공휴일에 관한 규정으로 다시 계산한다.
const dayMs = 86_400_000
const iso = (time) => new Date(time).toISOString().slice(0, 10)
const after = (date, days) => iso(Date.parse(date) + days * dayMs)
const weekday = (date) => new Date(date).getUTCDay()
const lunar = new Intl.DateTimeFormat('en-u-ca-dangi', { timeZone: 'UTC', month: 'numeric', day: 'numeric' })
const lunarDay = (year, monthDay) => {
  for (let time = Date.UTC(year, 0, 1); time < Date.UTC(year + 1, 0, 1); time += dayMs)
    if (lunar.format(time) === monthDay) return iso(time)
}

// 그해에만 있는 공휴일. 선거일과 임시공휴일은 계산할 수 없어 출처를 보고 적는다.
const once = { 2026: [['2026-06-03', '전국동시지방선거']] }

function expected(year) {
  const weekend = [0, 6]
  const festival = (name, monthDay) => {
    const day = lunarDay(year, monthDay)
    return [-1, 0, 1].map((offset) => [after(day, offset), offset ? `${name} 연휴` : name, [0]])
  }
  const days = [
    [`${year}-01-01`, '신정', []],
    ...festival('설날', '1/1'),
    [`${year}-03-01`, '삼일절', weekend],
    [`${year}-05-01`, '노동절', weekend],
    [`${year}-05-05`, '어린이날', weekend],
    [lunarDay(year, '4/8'), '부처님오신날', weekend],
    [`${year}-06-06`, '현충일', []],
    [`${year}-07-17`, '제헌절', weekend],
    [`${year}-08-15`, '광복절', weekend],
    ...festival('추석', '8/15'),
    [`${year}-10-03`, '개천절', weekend],
    [`${year}-10-09`, '한글날', weekend],
    [`${year}-12-25`, '성탄절', weekend],
    ...(once[year] ?? []).map(([date, name]) => [date, name, []]),
  ]
  const taken = new Set(days.map(([date]) => date))
  const found = days.map(([date, name]) => ({ date, name }))
  for (const [date, , replaced] of days) {
    if (!replaced.includes(weekday(date))) continue
    let day = after(date, 1)
    while (taken.has(day) || weekend.includes(weekday(day))) day = after(day, 1)
    taken.add(day)
    found.push({ date: day, name: '대체공휴일' })
  }
  return found.sort((a, b) => a.date.localeCompare(b.date))
}

test('연도별 공휴일이 음력 날짜와 대체공휴일 규칙에 맞는다', () => {
  assert.ok(holidayYears.first <= 2026 && holidayYears.last >= 2027)
  for (let year = holidayYears.first; year <= holidayYears.last; year++)
    assert.deepEqual(publicHolidays(`${year}-01-01`, `${year}-12-31`), expected(year), String(year))
})

test('공표한 관공서 공휴일 수와 같다', () => {
  // 월력요항은 일요일을 포함해 2026년 70일(뒤에 지정된 노동절·제헌절을 더해 72일), 2027년 72일로 발표했다.
  for (const [year, total] of [
    [2026, 72],
    [2027, 72],
  ]) {
    const red = new Set(publicHolidays(`${year}-01-01`, `${year}-12-31`).map(({ date }) => date))
    for (let time = Date.UTC(year, 0, 1); time < Date.UTC(year + 1, 0, 1); time += dayMs)
      if (new Date(time).getUTCDay() === 0) red.add(iso(time))
    assert.equal(red.size, total, String(year))
  }
})

test('기간의 첫날과 마지막 날을 포함한다', () => {
  assert.deepEqual(
    publicHolidays('2026-12-25', '2027-01-01').map(({ date }) => date),
    ['2026-12-25', '2027-01-01'],
  )
  assert.deepEqual(publicHolidays('2026-12-26', '2026-12-31'), [])
})

test('a yearly closure stops at the last day a date can hold', async () => {
  const closure = {
    id: 'a',
    version: 1,
    name: '연말',
    startsOn: '2026-12-28',
    endsOn: '2026-12-31',
    yearly: true,
  }
  const db = { query: async (sql) => ({ rows: sql.includes('company_closures') ? [closure] : [] }) }
  const days = await daysOff({ tenant: 'sand', db }, '9999-12-30', '9999-12-31')
  assert.deepEqual(
    days.map(({ date }) => date),
    ['9999-12-30', '9999-12-31'],
  )
})
