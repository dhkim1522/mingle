import assert from 'node:assert/strict'
import test from 'node:test'
import { comparePolicy, policyItems, sameRules, won } from '../../apps/web/src/product/policy-changes.ts'

const window = (start, end, endsNextDay = false) => ({ start, end, endsNextDay })
const work = {
  enabledModes: ['fixed', 'flexible', 'shiftNight'],
  workdays: [1, 2, 3, 4, 5],
  dailyMinutes: 480,
  allowOvernight: true,
  enabledLocations: ['office', 'remote', 'field'],
  targetTeamIds: [],
  schedules: [
    { mode: 'fixed', window: window('09:00', '18:00'), breaks: [window('12:00', '13:00')] },
    {
      mode: 'flexible',
      window: window('09:00', '18:00'),
      breaks: [window('12:00', '13:00')],
      flexStartFrom: '08:00',
      flexStartTo: '10:00',
    },
    { mode: 'shiftNight', window: window('22:00', '06:00', true), breaks: [window('02:00', '03:00')] },
  ],
}
const annual = {
  code: 'annual',
  name: '연차',
  paid: true,
  usesBalance: true,
  grantMode: 'periodic',
  periodGrantMinutes: 7200,
  carryLimitMinutes: 480,
  carryValidDays: 90,
  periodBasis: 'fiscalYear',
  fiscalStartMonth: 1,
  fiscalStartDay: 1,
}
const personal = {
  code: 'personal',
  name: '개인 휴가',
  paid: false,
  usesBalance: false,
  grantMode: 'none',
  carryLimitMinutes: 0,
  periodBasis: 'hireDate',
}
const reward = {
  ...annual,
  code: 'reward',
  name: '보상 휴가',
  grantMode: 'manual',
  periodGrantMinutes: undefined,
}
const leave = {
  enabledUnits: ['day', 'halfDay', 'quarterDay', 'hour'],
  allowOverlap: false,
  leaveTypes: [annual, personal, reward],
  targetTeamIds: [],
}
const people = [
  { id: 'a', displayName: '김하늘' },
  { id: 'b', displayName: '박솔' },
]
const stage = (...approverIds) => ({ mode: 'sequential', approverIds })
const approval = {
  enabledModes: ['sequential', 'parallel', 'delegation', 'reference'],
  parallelRule: 'all',
  amountRoutes: [],
  leaveDefaultStages: [stage('a')],
}
// One string per line. A removed piece is wrapped in ~ so that a test reads like the screen.
const read = (lines) =>
  lines.map((line) => line.map(({ text, gone }) => (gone ? `~${text}~` : text)).join('')).join(' / ')
const compare = (before, after) => {
  const { changed, same } = comparePolicy(before, after, people)
  return {
    changed: changed.map((c) => [c.scope ? `${c.name} (${c.scope})` : c.name, read(c.before), read(c.after)]),
    same: same.map((item) => [item.name, read(item.lines)]),
  }
}

test('바뀐 근무 항목만 나누고 빠진 장소를 표시한다', () => {
  const schedules = work.schedules.map((s) => (s.mode === 'flexible' ? { ...s, flexStartFrom: '07:00' } : s))
  assert.deepEqual(compare(work, { ...work, enabledLocations: ['remote', 'office'], schedules }), {
    changed: [
      ['허용 장소', '사무실 · 재택 · ~외근~', '사무실 · 재택'],
      ['출근 가능 시간 (시차·유연근무)', '08:00 ~ 10:00', '07:00 ~ 10:00'],
    ],
    same: [
      ['근무 요일', '월·화·수·목·금'],
      ['하루 기준 근무 시간', '8시간'],
      ['다음 날 퇴근', '허용'],
      ['고정 출퇴근', '09:00 ~ 18:00 / 휴게 12:00 ~ 13:00'],
      ['시차·유연근무 근무 시간', '09:00 ~ 18:00 / 휴게 12:00 ~ 13:00'],
      ['교대·야간', '22:00 ~ 다음 날 06:00 / 휴게 02:00 ~ 03:00'],
    ],
  })
})
test('근무 형태를 빼거나 더하면 없음과 비교하고, 뺀 휴게만 지운다', () => {
  const [fixed, flexible, night] = work.schedules
  const only = (...schedules) => ({ ...work, schedules, enabledModes: schedules.map((s) => s.mode) })
  assert.deepEqual(compare(only(fixed, night), only({ ...fixed, breaks: [] }, flexible)).changed, [
    ['고정 출퇴근', '09:00 ~ 18:00 / ~휴게 12:00 ~ 13:00~', '09:00 ~ 18:00'],
    ['시차·유연근무', '없음', '09:00 ~ 18:00 / 출근 08:00 ~ 10:00 / 휴게 12:00 ~ 13:00'],
    ['교대·야간', '~22:00 ~ 다음 날 06:00~ / ~휴게 02:00 ~ 03:00~', '없음'],
  ])
})
test('휴가 종류의 바뀐 값만 보여 주고 나머지는 한 항목으로 묶는다', () => {
  const next = {
    ...leave,
    allowOverlap: true,
    leaveTypes: [{ ...annual, carryLimitMinutes: 2400 }, personal, reward],
  }
  assert.deepEqual(compare(leave, next), {
    changed: [
      ['휴가 중복 신청', '허용 안 함', '허용'],
      ['이월 상한 (연차)', '8시간', '40시간'],
    ],
    same: [
      ['허용 단위', '하루 · 반차 · 반반차 · 시간 단위'],
      ['연차 부여', '유급 · 정기 부여 120시간 / 1월 1일 기준'],
      ['연차 이월 사용 기한', '90일'],
      ['개인 휴가', '무급 · 부여 안 함 · 잔액 차감 없음 / 입사일 기준'],
      ['보상 휴가', '유급 · 수동 부여 · 이월 8시간, 90일 이내 / 1월 1일 기준'],
    ],
  })
})
test('휴가 코드는 바뀌었을 때만 보여 준다', () => {
  const types = (...leaveTypes) => ({ ...leave, leaveTypes })
  assert.deepEqual(compare(types(annual), types({ ...annual, code: 'annual_leave' })).changed, [
    ['휴가 코드 (연차)', 'annual', 'annual_leave'],
  ])
  assert.deepEqual(compare(types(annual), types({ ...annual, name: '연차 휴가' })).changed, [
    ['휴가 이름', '연차', '연차 휴가'],
  ])
  assert.ok(!JSON.stringify(policyItems(leave, people)).includes('annual'))
})
test('휴가 종류의 추가·삭제·순서와 부여 기준 변경을 빠뜨리지 않는다', () => {
  const types = (...leaveTypes) => ({ ...leave, leaveTypes })
  assert.deepEqual(compare(types(annual, personal), types(reward, annual)).changed, [
    ['보상 휴가 (휴가 종류)', '없음', '유급 · 수동 부여 · 이월 8시간, 90일 이내 / 1월 1일 기준'],
    ['개인 휴가 (휴가 종류)', '~무급 · 부여 안 함 · 잔액 차감 없음~ / ~입사일 기준~', '없음'],
  ])
  assert.deepEqual(compare(types(annual, personal), types(personal, annual)).changed, [
    ['휴가 종류 순서', '연차 · 개인 휴가', '개인 휴가 · 연차'],
  ])
  const free = { ...personal, code: 'annual', name: '연차', paid: true }
  assert.deepEqual(compare(types(annual), types(free)), {
    changed: [
      ['부여 방식 (연차)', '정기 부여 120시간', '부여 안 함'],
      ['잔액 차감 (연차)', '잔액 차감', '잔액 차감 없음'],
      ['사용 기간 기준 (연차)', '1월 1일 기준', '입사일 기준'],
      ['이월 상한 (연차)', '8시간', '이월 불가'],
      ['이월 사용 기한 (연차)', '~90일~', '없음'],
    ],
    same: [
      ['허용 단위', '하루 · 반차 · 반반차 · 시간 단위'],
      ['휴가 중복 신청', '허용 안 함'],
      ['연차 부여', '유급'],
    ],
  })
})
test('결재 방식과 결재선을 줄로 나누고 금액 구간에 이름을 붙인다', () => {
  const next = {
    ...approval,
    enabledModes: [...approval.enabledModes, 'amountRoute'],
    leaveDefaultStages: [stage('a'), stage('b')],
    amountRoutes: [
      { minKrw: 0, maxExclusiveKrw: 1_000_000, stages: [stage('a')] },
      { minKrw: 1_000_000, maxExclusiveKrw: null, stages: [stage('a'), stage('b')] },
    ],
  }
  const up = compare(approval, next)
  assert.deepEqual(up.changed, [
    ['결재 방식', '금액별 결재선 사용 안 함', '금액별 결재선 사용'],
    ['휴가 기본 결재선', '1. 김하늘', '1. 김하늘 / 2. 박솔'],
    ['100만 원 미만 (금액별 결재선)', '없음', '1. 김하늘'],
    ['100만 원 이상 (금액별 결재선)', '없음', '1. 김하늘 / 2. 박솔'],
  ])
  assert.deepEqual(
    up.same,
    ['순차 결재', '병렬 합의', '대결·위임', '참조·열람'].map((name) => [name, '사용']),
  )
  assert.deepEqual(compare(next, { ...next, leaveDefaultStages: undefined }).changed, [
    ['휴가 기본 결재선', '~1. ~~김하늘~ / ~2. ~~박솔~', '없음'],
  ])
})
test('병렬 합의와 떠난 결재자를 구분한다', () => {
  const both = { ...approval, leaveDefaultStages: [{ mode: 'parallel', approverIds: ['a', 'gone'] }] }
  assert.deepEqual(compare(both, approval).changed, [
    ['휴가 기본 결재선', '1. 김하늘, ~이전 구성원~ (병렬 합의)', '1. 김하늘'],
  ])
})
test('금액을 읽기 쉬운 단위로 적는다', () => {
  assert.deepEqual([1_000_000, 150_000_000, 100_000_000, 1_234_567].map(won), [
    '100만 원',
    '1억 5,000만 원',
    '1억 원',
    '1,234,567원',
  ])
  const route = (minKrw, maxExclusiveKrw) => ({ minKrw, maxExclusiveKrw, stages: [stage('a')] })
  const names = (...amountRoutes) =>
    policyItems({ ...approval, enabledModes: ['sequential', 'amountRoute'], amountRoutes }, people)
      .map((item) => item.name)
      .filter((name) => name.startsWith('금액별 결재선 '))
  assert.deepEqual(names(route(0, 1_000_000), route(1_000_000, 5_000_000), route(5_000_000, null)), [
    '금액별 결재선 100만 원 미만',
    '금액별 결재선 100만 원 이상 500만 원 미만',
    '금액별 결재선 500만 원 이상',
  ])
  assert.deepEqual(names(route(0, null)), ['금액별 결재선 모든 금액'])
})
test('첫 발행은 모든 항목을 보여 준다', () => {
  assert.deepEqual(
    policyItems(work, people).map((item) => item.name),
    [
      '근무 요일',
      '하루 기준 근무 시간',
      '다음 날 퇴근',
      '허용 장소',
      '고정 출퇴근',
      '시차·유연근무',
      '교대·야간',
    ],
  )
})
test('다시 고른 순서는 변경이 아니고, 줄로 보이는 차이는 모두 변경이다', () => {
  assert.ok(sameRules(work, { ...work, enabledLocations: ['field', 'office', 'remote'] }))
  assert.ok(sameRules(work, { ...work, schedules: work.schedules.toReversed() }))
  const { leaveDefaultStages, ...rest } = approval
  assert.ok(sameRules({ leaveDefaultStages, ...rest }, { ...rest, leaveDefaultStages }))
  assert.ok(!sameRules(leave, { ...leave, leaveTypes: leave.leaveTypes.toReversed() }))
  // Every single edit the form can make must reach the review as at least one row.
  const type = (patch) => ({ leaveTypes: [{ ...annual, ...patch }, personal, reward] })
  const [fixed, flexible, night] = work.schedules
  const edits = [
    [work, { workdays: [1, 2, 3, 4] }],
    [work, { dailyMinutes: 420 }],
    [work, { allowOvernight: false }],
    [work, { enabledLocations: ['office'] }],
    [work, { schedules: [{ ...fixed, window: window('09:00', '18:00', true) }, flexible, night] }],
    [work, { schedules: [fixed, { ...flexible, flexStartTo: '11:00' }, night] }],
    [work, { schedules: [fixed, { ...flexible, breaks: [] }, night] }],
    [leave, { enabledUnits: ['day'] }],
    [leave, { allowOverlap: true }],
    [leave, type({ paid: false })],
    [leave, type({ periodGrantMinutes: 60 })],
    [leave, type({ carryValidDays: 30 })],
    [leave, type({ fiscalStartDay: 2 })],
    [leave, { leaveTypes: [annual, personal] }],
    [approval, { enabledModes: ['sequential'] }],
    [approval, { leaveDefaultStages: undefined }],
    [approval, { leaveDefaultStages: [{ mode: 'parallel', approverIds: ['a', 'b'] }] }],
    [approval, { leaveDefaultStages: [stage('b')] }],
  ]
  for (const [rules, edit] of edits) {
    assert.ok(!sameRules(rules, { ...rules, ...edit }), JSON.stringify(edit))
    assert.equal(comparePolicy(rules, { ...rules, ...edit }, people).changed.length, 1, JSON.stringify(edit))
  }
})
