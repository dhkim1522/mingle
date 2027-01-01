import assert from 'node:assert/strict'
import test from 'node:test'
import {
  activePlan,
  backFromLeave,
  opensTonight,
  shiftMarks,
  workedMinutes,
} from '../../apps/server/dist/overtime.js'
import { dayWorked } from '../../apps/web/src/product/home-day.ts'
import limits from '../../apps/server/dist/limits.js'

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
const marks = (one, { others = [], closed = [], leaves = [], requests = [] } = {}) => {
  const given = [one, [one, ...others], new Set(closed), leaves, requests]
  const all = shiftMarks(...given)
  // A list of everybody's records says the same in every case below, only without the overtime to ask for.
  const { overtimeOffer: _, ...listed } = all
  assert.deepEqual(shiftMarks(...given, false), listed)
  return all
}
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

test('예정보다 10분 넘게 늦게 출근하면 지각이고 오전 휴가와 휴무일은 아니다', () => {
  assert.deepEqual(marks(record('09:10', '18:00')), {})
  assert.deepEqual(marks(record('09:11', '18:00')), { late: true })
  assert.deepEqual(marks(record('09:24', null)), { late: true })
  assert.deepEqual(marks(record('09:24', '17:00')), { late: true, leftEarly: true })
  const morning = leave('halfDay', '09:00', '12:00')
  // The break right after the leave is not work either.
  assert.equal(marks(record('13:05', '18:00'), { leaves: [morning] }).late, undefined)
  assert.equal(marks(record('13:11', '18:00'), { leaves: [morning] }).late, true)
  assert.equal(marks(record('10:00', '14:00', { date: sat })).late, undefined)
  assert.equal(marks(record('09:30', '18:30', { schedule: flex })).late, undefined)
  const before = record('08:55', '10:00', { id: 'two' })
  assert.equal(marks(record('11:00', '18:00'), { others: [before] }).late, undefined)
})

test('기록 밖에서 승인된 연장근무는 더하고 기록 안으로 자르지 않는다', () => {
  const beside = (from, to) => asked(from, to, { originalEnd: at(mon, '18:00') })
  const both = marks(record('09:00', '18:00'), {
    requests: [beside('18:00', '20:00'), beside('22:00', '23:00')],
  })
  assert.equal(both.overtime.minutes, 180)
  assert.deepEqual([clock(both.overtime.startsAt), clock(both.overtime.endsAt)], ['18:00', '23:00'])
  const waiting = { ...beside('21:00', '22:00'), status: 'pending' }
  const one = marks(record('09:00', '18:00'), { requests: [waiting, beside('18:00', '20:00')] })
  assert.deepEqual([one.overtime.status, one.overtime.minutes], ['pending', 60])
  // A record corrected to hold that time does not offer it again.
  const longer = marks(record('09:00', '20:10'), { requests: [beside('18:00', '20:00')] })
  assert.deepEqual([longer.overtime.minutes, longer.overtimeOffer], [120, undefined])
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
  assert.deepEqual(marks(late), { late: true })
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

// Published 09:00 ~ 18:00 with lunch from 12:00. The arrival window is wide so that every case can be compared.
const wide = { ...flex, flexStartTo: '14:00' }
const hour = (from, to) => leave('hour', from, to)
const quarter = leave('quarterDay', '09:00', '11:00')
const half = leave('halfDay', '09:00', '14:00')
// 이름, 승인된 휴가, 출근, 예정 퇴근
const flexible = [
  ['휴가 없음', [], '10:00', '19:00'],
  ['시간 휴가 뒤 바로 출근', [hour('09:00', '10:00')], '10:00', '18:00'],
  ['반반차 뒤 바로 출근', [quarter], '11:00', '18:00'],
  ['오전 반차 뒤 바로 출근', [half], '14:00', '18:00'],
  ['휴가 뒤 30분 있다가 출근', [hour('09:00', '10:00')], '10:30', '18:30'],
  ['휴가가 끝나기 전에 출근', [quarter], '10:30', '18:00'],
  ['휴게 직전까지 휴가, 휴게 뒤 출근', [hour('09:00', '12:00')], '13:00', '18:00'],
  ['휴게 직전까지 휴가, 휴게 시작에 출근', [hour('09:00', '12:00')], '12:00', '18:00'],
  ['이어지는 두 휴가', [hour('09:00', '10:00'), hour('10:00', '11:00')], '11:00', '18:00'],
  ['겹치는 두 휴가', [quarter, hour('10:00', '11:00')], '11:00', '18:00'],
  ['하루 중간 휴가', [hour('14:00', '16:00')], '10:00', '19:00'],
  ['휴게에 걸친 중간 휴가', [hour('11:00', '14:00')], '10:00', '19:00'],
  ['휴가보다 먼저 출근', [hour('09:00', '10:00')], '08:00', '17:00'],
]
const at30 = (time, minutes) => at(mon, time) + minutes * 60_000
/** Early below the limit, nothing at the planned end, and overtime counted from it. */
function plannedEnd(name, from, until, schedule, leaves) {
  // Whether the start was late is another question.
  const left = (minutes) => {
    const { late, ...rest } = marks(record(from, at30(until, minutes), { schedule }), { leaves })
    return rest
  }
  assert.equal(left(-11).leftEarly, true, name)
  assert.deepEqual(left(-10), {}, name)
  assert.deepEqual(left(0), {}, name)
  assert.equal(clock(left(31).overtimeOffer.startsAt), until, name)
}

test('유연근무는 출근 전에 쓴 휴가만큼 예정 퇴근이 앞당겨진다', () => {
  for (const [name, leaves, from, until] of flexible) plannedEnd(name, from, until, wide, leaves)
  // The three records of the review.
  const options = { schedule: flex }
  assert.deepEqual(marks(record('10:00', '18:00', options), { leaves: [hour('09:00', '10:00')] }), {})
  assert.deepEqual(marks(record('11:00', '18:00', options), { leaves: [quarter] }), {})
  assert.deepEqual(offered(marks(record('11:00', '20:00', options), { leaves: [quarter] })), [
    '18:00',
    '20:00',
  ])
})

test('퇴근 쪽 휴가는 조퇴만 설명하고, 양쪽 휴가는 함께 반영한다', () => {
  const evening = hour('17:00', '18:00')
  const end = (from, until, leaves) => marks(record(from, until, { schedule: wide }), { leaves })
  // 이름, 승인된 휴가, 출근, 조퇴가 아닌 가장 이른 퇴근, 연장근무를 세는 시각
  for (const [name, leaves, from, until, planned] of [
    ['퇴근 쪽 시간 휴가', [evening], '09:00', '17:00', '18:00'],
    ['퇴근 쪽 반차', [leave('halfDay', '14:00', '18:00')], '10:00', '14:00', '19:00'],
    ['양쪽 시간 휴가', [hour('09:00', '10:00'), evening], '10:00', '17:00', '18:00'],
    ['양쪽 반반차', [quarter, leave('quarterDay', '16:00', '18:00')], '11:00', '16:00', '18:00'],
  ]) {
    assert.ok(end(from, until, leaves).leave, name)
    assert.equal(end(from, at30(until, -11), leaves).leftEarly, true, name)
    assert.equal(clock(end(from, at30(planned, 31), leaves).overtimeOffer.startsAt), planned, name)
  }
})

test('고정과 교대·야간 근무는 출근 쪽 휴가로 예정 퇴근이 바뀌지 않는다', () => {
  for (const [name, leaves, from] of flexible)
    if (name !== '휴가 없음') plannedEnd(name, from, '18:00', day, leaves)
  const late = {
    ...day,
    mode: 'shiftNight',
    window: { start: '13:00', end: '22:00', endsNextDay: false },
    breaks: [],
  }
  plannedEnd('교대', '15:00', '22:00', late, [hour('13:00', '15:00')])
  const tue = next(mon)
  const evening = { ...hour('22:00', '23:00'), endsAt: at(tue, '00:00') }
  const nightly = (end) =>
    marks(record(at(tue, '00:00'), at(tue, end), { schedule: night }), { leaves: [evening] })
  assert.equal(nightly('06:49').leftEarly, true)
  assert.deepEqual(nightly('07:00'), {})
  assert.deepEqual(offered(nightly('08:00')), ['07:00', '08:00'])
})

test('다음 날의 다른 근무는 전날의 조퇴를 지우지 않는다', () => {
  const tue = next(mon)
  const early = record('09:00', '15:00')
  const extra = record('06:00', '08:50', { date: tue, id: 'two' })
  assert.deepEqual(marks(early, { others: [extra] }), { leftEarly: true })
  assert.deepEqual(offered(marks(extra, { others: [early] })), ['06:00', '08:50'])
  // A night worker back after midnight is still on the same night. One back in the morning is not.
  const options = { date: tue, schedule: night, id: 'two' }
  const first = record('22:00', at(tue, '02:00'), { schedule: night })
  assert.deepEqual(marks(first, { others: [record('03:00', '07:00', options)] }), {})
  assert.deepEqual(marks(first, { others: [record('08:00', '12:00', options)] }), { leftEarly: true })
})

test('근무 중에도 판정과 같은 예정 시각을 준다', () => {
  const plan = (one, others = [], leaves = []) => {
    const { startsAt, endsAt } = activePlan(one, [one, ...others], leaves)
    return [clock(startsAt), clock(endsAt)]
  }
  for (const [name, leaves, from, until] of flexible)
    assert.deepEqual(plan(record(from, null, { schedule: wide }), [], leaves), [from, until], name)
  assert.deepEqual(plan(record('09:40', null)), ['09:00', '18:00'])
  // A second shift of the day still counts from the first clock-in.
  const morning = record('09:00', '11:00', { schedule: wide, id: 'two' })
  assert.deepEqual(plan(record('13:00', null, { schedule: wide }), [morning]), ['09:00', '18:00'])
  // After midnight a night worker is still on the hours that began the evening before.
  const late = activePlan(record('00:30', null, { schedule: night }), [], [])
  assert.deepEqual([late.startsAt, late.endsAt], [at(next(mon, -1), '22:00'), at(mon, '07:00')])
  assert.equal(activePlan({ ...record('09:00', null), schedule: null }, [], []), null)
})

const flexNight = {
  ...night,
  mode: 'flexible',
  flexStartFrom: '21:00',
  flexStartTo: '23:00',
}
const tue = next(mon)
const evening = { ...leave('hour', '22:00', '23:00'), endsAt: at(tue, '02:00') }

test('자정을 넘는 유연근무는 자정 뒤 첫 출근부터 전날 근무로 센다', () => {
  const shift = (from, to) => record(from, to, { date: tue, schedule: flexNight })
  const plan = (from, leaves) => {
    const { startsAt, endsAt } = activePlan(shift(from, null), [shift(from, null)], leaves)
    return [clock(startsAt), clock(endsAt)]
  }
  assert.deepEqual(plan('02:00', [evening]), ['02:00', '07:00'])
  // Coming later than the leave ended moves the planned end, for home and for early leaves alike.
  assert.deepEqual(plan('03:00', [evening]), ['03:00', '08:00'])
  assert.equal(marks(shift('03:00', '07:30'), { leaves: [evening] }).leftEarly, true)
  assert.equal(marks(shift('03:00', '08:00'), { leaves: [evening] }).leftEarly, undefined)
})

test('출근 가능 시간의 끝에 걸친 휴가가 끝나면 출근할 수 있다', () => {
  const may = (schedule, date, time, leaves) =>
    backFromLeave(
      { own: planned(date, schedule), before: planned(next(date, -1), schedule) },
      schedule,
      at(date, time),
      leaves,
    )
  const noon = { ...flex, flexStartTo: '12:00' }
  // 이름, 근무표, 출근한 날과 시각, 휴가, 결과
  for (const [name, schedule, date, time, leaves, expected] of [
    ['휴가 없음', flex, mon, '11:00', [], false],
    ['휴가가 끝난 순간', flex, mon, '11:00', [quarter], true],
    ['휴가가 끝나기 전', flex, mon, '10:59', [quarter], false],
    ['출근 가능 시간의 끝과 함께 끝난 휴가', flex, mon, '10:30', [hour('09:00', '10:00')], false],
    ['출근 가능 시간 뒤에 시작한 휴가', flex, mon, '15:00', [hour('11:00', '12:00')], false],
    ['끝과 함께 끝나고 휴게가 이어진 휴가', noon, mon, '13:00', [hour('09:00', '12:00')], true],
    ['끝부터 휴게이고 이어서 휴가', noon, mon, '15:00', [hour('13:00', '15:00')], true],
    ['휴게와 떨어진 휴가', noon, mon, '13:00', [hour('09:00', '11:00')], false],
    ['전날 휴가', flex, tue, '11:00', [quarter], false],
    [
      '근무 시작 전에 닫히는 출근 가능 시간',
      { ...flex, flexStartTo: '08:30' },
      mon,
      '11:00',
      [quarter],
      true,
    ],
    ['자정을 넘긴 휴가', flexNight, tue, '02:00', [evening], true],
    [
      '자정 전에 끝난 휴가 뒤 자정을 넘겨 출근',
      flexNight,
      tue,
      '00:30',
      [{ ...evening, endsAt: at(mon, '23:30') }],
      true,
    ],
    ['자정을 넘긴 휴가가 끝나기 전', flexNight, tue, '01:59', [evening], false],
    ['자정 뒤 휴가 없음', flexNight, tue, '02:00', [], false],
    ['근무가 끝난 뒤에는 새 근무일', flexNight, tue, '07:00', [evening], false],
  ])
    assert.equal(may(schedule, date, time, leaves), expected, name)
})

test('0시 무렵 시작하는 근무는 시작 2시간 전 출근부터 그날 근무다', () => {
  assert.deepEqual(
    [
      ['21:59', '00:00'],
      ['22:00', '00:00'],
      ['23:59', '00:00'],
      ['22:29', '00:30'],
      ['22:30', '00:30'],
      ['23:59', '02:00'],
      ['23:59', '09:00'],
    ].map(([time, start]) => opensTonight(time, start)),
    [false, true, true, false, true, false, false],
  )
})

test('휴게를 뺀 근무 시간은 홈에서 본인에게 보이는 시간과 같다', () => {
  const late = {
    ...night,
    breaks: [
      { start: '23:30', end: '00:30', endsNextDay: true },
      { start: '02:00', end: '03:00' },
    ],
  }
  const wall = (value) => new Date(value + 9 * 3_600_000).toISOString().slice(0, 16)
  const shown = (minutes) =>
    [minutes >= 60 && `${Math.floor(minutes / 60)}시간`, (minutes % 60 || !minutes) && `${minutes % 60}분`]
      .filter(Boolean)
      .join(' ') + ' 근무'
  assert.equal(workedMinutes(record('08:58', '18:05')), 487)
  assert.equal(workedMinutes(record('22:00', at(next(mon), '07:00'), { schedule: late })), 420)
  assert.equal(workedMinutes(record('09:00', null)), undefined)
  for (const schedule of [day, flex, night, late])
    for (let start = 0; start < 48; start++)
      for (const length of [1, 75, 240, 605, 1440]) {
        const from = at(mon, '00:00') + start * 1_800_000 + 40_000
        const until = from + length * 60_000
        const date = wall(from).slice(0, 10)
        const times = { schedule, since: wall(from), until: wall(until) }
        const minutes = workedMinutes(record(from, until, { date, schedule }))
        assert.equal(shown(minutes), dayWorked(times).text, JSON.stringify(times))
      }
})

test('비어 있는 시각이 있는 근무표는 자정으로 계산하지 않는다', () => {
  const schedule = (start, end, from = '12:00', to = '13:00') =>
    limits.scheduleMinutes({
      window: { start, end, endsNextDay: false },
      breaks: [{ start: from, end: to, endsNextDay: false }],
    })
  assert.equal(schedule('09:00', '18:00').duration, 480)
  assert.equal(schedule('00:00', '18:00').duration, 1020)
  for (const times of [
    ['', '18:00'],
    ['09:00', ''],
    ['09:00', '18:00', '', '13:00'],
    ['09:00', '18:00', '12:00', ''],
  ])
    assert.equal(schedule(...times), undefined, times.join(' '))
})
