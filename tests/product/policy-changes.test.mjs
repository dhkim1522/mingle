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
  { id: 'c', displayName: '이윤서' },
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
  const { changed, same } = comparePolicy(before, after, people, work.dailyMinutes)
  return {
    changed: changed.map((c) => [c.scope ? `${c.name} (${c.scope})` : c.name, read(c.before), read(c.after)]),
    same: same.map((item) => [item.name, read(item.lines)]),
  }
}

test('바뀐 근무 항목만 나눈다', () => {
  const schedules = work.schedules.map((s) => (s.mode === 'flexible' ? { ...s, flexStartFrom: '07:00' } : s))
  assert.deepEqual(compare(work, { ...work, schedules }), {
    changed: [['출근 가능 시간 (시차·유연근무)', '08:00 ~ 10:00', '07:00 ~ 10:00']],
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
test('퇴근 기록은 바꿨을 때만 보여 주고, 값이 없는 이전 정책은 버튼으로 본다', () => {
  const recorded = (autoClockOut) => ({
    ...work,
    schedules: work.schedules.map((s) => (s.mode === 'fixed' ? { ...s, autoClockOut } : s)),
  })
  assert.deepEqual(compare(work, recorded(true)).changed, [
    ['퇴근 기록 (고정 출퇴근)', '버튼으로 기록', '근무 종료 시각에 자동 기록'],
  ])
  assert.equal(sameRules(work, recorded(false)), true)
  assert.equal(sameRules(work, recorded(true)), false)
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
test('휴게를 지우면서 시간도 바꾸면 없어진 휴게만 지운 것으로 표시한다', () => {
  const [lunch, rest] = [window('12:00', '13:00'), window('15:00', '15:30')]
  const moved = window('10:00', '19:00')
  const cases = [
    [[lunch], moved, [], '09:00 ~ 18:00 / ~휴게 12:00 ~ 13:00~'],
    [[lunch, rest], moved, [lunch], '09:00 ~ 18:00 / 휴게 12:00 ~ 13:00 / ~휴게 15:00 ~ 15:30~'],
    // 남은 휴게의 시간까지 바뀌면 시작이 가장 가까운 휴게가 바뀐 것으로 본다.
    [
      [lunch, rest],
      moved,
      [window('13:00', '14:00')],
      '09:00 ~ 18:00 / 휴게 12:00 ~ 13:00 / ~휴게 15:00 ~ 15:30~',
    ],
    [
      [lunch, rest],
      moved,
      [window('14:30', '15:00')],
      '09:00 ~ 18:00 / ~휴게 12:00 ~ 13:00~ / 휴게 15:00 ~ 15:30',
    ],
    // 지운 휴게가 없으면 아무것도 지우지 않는다.
    [[lunch], moved, [rest], '09:00 ~ 18:00 / 휴게 12:00 ~ 13:00'],
    [[lunch], moved, [lunch, rest], '09:00 ~ 18:00 / 휴게 12:00 ~ 13:00'],
  ]
  for (const [index, name] of [
    [0, '고정 출퇴근'],
    [1, '근무 시간 (시차·유연근무)'],
    [2, '교대·야간'],
  ])
    for (const [breaks, hours, left, shown] of cases) {
      const rules = (edit) => ({
        ...work,
        schedules: work.schedules.map((s, i) => (i === index ? { ...s, ...edit } : s)),
      })
      const before = rules({ window: window('09:00', '18:00'), breaks })
      const { changed } = compare(before, rules({ window: hours, breaks: left }))
      assert.deepEqual([changed.length, ...changed[0].slice(0, 2)], [1, name, shown])
      assert.ok(!changed[0][2].includes('~휴게'))
    }
  // 자정을 넘기는 휴게도 가까운 시각끼리 짝짓는다.
  const night = (...breaks) => ({ ...work, schedules: [{ ...work.schedules[2], breaks }] })
  assert.equal(
    compare(night(window('20:00', '20:30'), window('23:50', '00:20', true)), night(window('00:10', '00:40')))
      .changed[0][1],
    '22:00 ~ 다음 날 06:00 / ~휴게 20:00 ~ 20:30~ / 휴게 23:50 ~ 다음 날 00:20',
  )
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
      ['이월 상한 (연차)', '1일', '5일'],
    ],
    same: [
      ['허용 단위', '하루 · 반차 · 반반차 · 시간 단위'],
      ['연차 부여', '유급 · 정기 부여 15일 / 1월 1일 기준'],
      ['연차 이월 사용 기한', '90일'],
      ['개인 휴가', '무급 · 부여 안 함 · 차감 없음'],
      ['보상 휴가', '유급 · 직접 부여 · 이월 1일, 90일 이내 / 1월 1일 기준'],
    ],
  })
})
test('증빙 파일은 받는 종류에서만 보여 주고 값이 없는 이전 정책은 받지 않음으로 본다', () => {
  const types = (evidence) => ({ ...leave, leaveTypes: [annual, { ...personal, evidence }] })
  assert.ok(sameRules(types(undefined), types('none')))
  assert.ok(!sameRules(types(undefined), types('required')))
  assert.ok(!JSON.stringify(compare(types('none'), types('none'))).includes('증빙'))
  assert.deepEqual(compare(types(undefined), types('required')).changed, [
    ['증빙 파일 (개인 휴가)', '받지 않음', '필수'],
  ])
  assert.deepEqual(compare(types('optional'), types('optional')).same.at(-1), [
    '개인 휴가',
    '무급 · 부여 안 함 · 차감 없음 / 증빙 파일 선택',
  ])
  // 하루 기준 근무 시간을 모르면 시간으로 적는다.
  assert.ok(
    JSON.stringify(policyItems({ ...leave, leaveTypes: [annual] }, people)).includes('정기 부여 120시간'),
  )
})
test('휴가 코드 대신 새 종류로 바뀐 것만 알린다', () => {
  const types = (...leaveTypes) => ({ ...leave, leaveTypes })
  assert.deepEqual(compare(types(annual), types({ ...annual, code: 'annual_leave' })).changed, [
    ['휴가 종류 (연차)', '기존 종류', '새 종류 · 남은 휴가 새로 시작'],
  ])
  assert.deepEqual(compare(types(annual), types({ ...annual, name: '연차 휴가' })).changed, [
    ['휴가 이름', '연차', '연차 휴가'],
  ])
  assert.ok(!JSON.stringify(policyItems(leave, people)).includes('annual'))
  // 새 종류가 잔액을 차감하지 않으면 새로 시작할 잔액도 없다.
  const free = { ...personal, code: 'annual_free', name: '연차' }
  assert.deepEqual(compare(types(annual), types(free)).changed[0], [
    '휴가 종류 (연차)',
    '기존 종류',
    '새 종류',
  ])
})
test('휴가 종류의 추가·삭제·순서와 부여 기준 변경을 빠뜨리지 않는다', () => {
  const types = (...leaveTypes) => ({ ...leave, leaveTypes })
  assert.deepEqual(compare(types(annual, personal), types(reward, annual)).changed, [
    ['보상 휴가 (휴가 종류)', '없음', '유급 · 직접 부여 · 이월 1일, 90일 이내 / 1월 1일 기준'],
    ['개인 휴가 (휴가 종류)', '~무급 · 부여 안 함 · 차감 없음~', '없음'],
  ])
  assert.deepEqual(compare(types(annual, personal), types(personal, annual)).changed, [
    ['휴가 종류 순서', '연차 · 개인 휴가', '개인 휴가 · 연차'],
  ])
  // 코드를 바꿔 이름으로 짝지은 종류가 있어도 순서는 목록에 놓인 대로 견준다.
  const recoded = compare(types(annual, personal), types({ ...annual, code: 'annual_leave' }, personal))
  assert.deepEqual(recoded.changed, [['휴가 종류 (연차)', '기존 종류', '새 종류 · 남은 휴가 새로 시작']])
  assert.ok(!JSON.stringify(recoded.same).includes('휴가 종류 순서'))
  assert.deepEqual(
    compare(types(annual, personal), types({ ...personal, code: 'personal_leave' }, annual)).changed,
    [
      ['휴가 종류 (개인 휴가)', '기존 종류', '새 종류'],
      ['휴가 종류 순서', '연차 · 개인 휴가', '개인 휴가 · 연차'],
    ],
  )
  const free = { ...personal, code: 'annual', name: '연차', paid: true }
  assert.deepEqual(compare(types(annual), types(free)), {
    changed: [
      ['부여 방식 (연차)', '정기 부여 15일', '부여 안 함'],
      ['차감 여부 (연차)', '남은 휴가에서 차감', '차감 없음'],
      ['사용 기간 기준 (연차)', '~1월 1일 기준~', '없음'],
      ['이월 상한 (연차)', '1일', '이월 불가'],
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
    ['휴가 기본 결재선', '~1. 김하늘~ / ~2. 박솔~', '없음'],
  ])
})
test('병렬 합의와 떠난 결재자를 구분한다', () => {
  const both = { ...approval, leaveDefaultStages: [{ mode: 'parallel', approverIds: ['a', 'gone'] }] }
  assert.deepEqual(compare(both, approval).changed, [
    ['휴가 기본 결재선', '1. 김하늘, ~이전 구성원~ (병렬 합의)', '1. 김하늘'],
  ])
})
test('결재선은 단계별로 견줘 없어진 단계와 빠진 사람을 나눠 표시한다', () => {
  const all = (...approverIds) => ({ mode: 'parallel', approverIds })
  const cases = [
    // 앞 단계를 지우면 똑같이 남은 뒤 단계가 번호만 당겨진다.
    [[all('a', 'b', 'c'), stage('a')], [stage('a')], '~1. 김하늘, 박솔, 이윤서 (병렬 합의)~ / 2. 김하늘'],
    [[stage('a'), all('a', 'b')], [stage('a')], '1. 김하늘 / ~2. 김하늘, 박솔 (병렬 합의)~'],
    [[stage('a'), stage('b'), stage('c')], [stage('a'), stage('c')], '1. 김하늘 / ~2. 박솔~ / 3. 이윤서'],
    // 같은 사람이 두 번 나와도 순서를 지켜 짝짓는다.
    [[stage('a'), stage('b'), stage('a')], [stage('b'), stage('a')], '~1. 김하늘~ / 2. 박솔 / 3. 김하늘'],
    [[stage('a'), stage('a')], [stage('a')], '1. 김하늘 / ~2. 김하늘~'],
    [[all('a', 'b', 'c')], [all('a', 'c')], '1. 김하늘, ~박솔~, 이윤서 (병렬 합의)'],
    [[stage('a'), stage('c')], [all('a', 'b'), stage('c')], '1. 김하늘 / 2. 이윤서'],
    [[stage('a'), stage('b')], [stage('b'), stage('a')], '1. 김하늘 / 2. 박솔'],
    [[stage('a')], [stage('b')], '~1. 김하늘~'],
  ]
  for (const [before, after, shown] of cases) {
    const rules = (leaveDefaultStages) => ({ ...approval, leaveDefaultStages })
    const { changed } = compare(rules(before), rules(after))
    assert.deepEqual([changed.length, changed[0][1]], [1, shown])
    assert.ok(!changed[0][2].includes('~'))
  }
})
test('금액 구간 수가 같으면 바뀐 금액과 결재자만 보여 준다', () => {
  // routes(100, [stage], 500, [stage], [stage]): 만 원 단위 상한과 그 아래 결재선을 차례로 적는다.
  const routes = (...parts) => {
    const amountRoutes = []
    let minKrw = 0
    for (let i = 0; i < parts.length; i += 2) {
      const last = i === parts.length - 1
      const maxExclusiveKrw = last ? null : parts[i] * 10_000
      amountRoutes.push({ minKrw, maxExclusiveKrw, stages: last ? parts[i] : parts[i + 1] })
      minKrw = maxExclusiveKrw
    }
    return { ...approval, enabledModes: [...approval.enabledModes, 'amountRoute'], amountRoutes }
  }
  const [one, two] = [[stage('a')], [stage('a'), stage('b')]]
  const moved = compare(routes(100, one, two), routes(200, one, two))
  assert.deepEqual(moved.changed, [['금액 기준 (금액별 결재선)', '100만 원', '200만 원']])
  assert.deepEqual(moved.same.slice(-2), [
    ['금액별 결재선 200만 원 미만', '1. 김하늘'],
    ['금액별 결재선 200만 원 이상', '1. 김하늘 / 2. 박솔'],
  ])
  // 금액과 결재자가 함께 바뀌면 구간 이름은 새 금액으로, 예전 금액은 옆에 적는다.
  assert.deepEqual(compare(routes(100, one, two), routes(200, one, [stage('a'), stage('c')])).changed, [
    ['금액 기준 (금액별 결재선)', '100만 원', '200만 원'],
    ['200만 원 이상 (금액별 결재선 · 기존 100만 원 이상)', '1. 김하늘 / ~2. 박솔~', '1. 김하늘 / 2. 이윤서'],
  ])
  assert.deepEqual(compare(routes(100, one, two), routes(100, two, two)).changed, [
    ['100만 원 미만 (금액별 결재선)', '1. 김하늘', '1. 김하늘 / 2. 박솔'],
  ])
  // 기준이 여럿이면 편집 화면의 '금액 구간 N' 번호를 붙인다.
  const three = routes(100, one, 500, two, two)
  assert.deepEqual(compare(three, routes(100, one, 1000, two, two)).changed, [
    ['금액 기준 2 (금액별 결재선)', '500만 원', '1,000만 원'],
  ])
  assert.deepEqual(compare(three, routes(200, one, 1000, two, two)).changed, [
    ['금액 기준 1 (금액별 결재선)', '100만 원', '200만 원'],
    ['금액 기준 2 (금액별 결재선)', '500만 원', '1,000만 원'],
  ])
  // 구간 수가 달라지면 없어진 구간과 생긴 구간을 그대로 보여 준다.
  assert.deepEqual(compare(routes(100, one, two), three).changed, [
    ['100만 원 이상 500만 원 미만 (금액별 결재선)', '없음', '1. 김하늘 / 2. 박솔'],
    ['100만 원 이상 (금액별 결재선)', '~1. 김하늘~ / ~2. 박솔~', '없음'],
    ['500만 원 이상 (금액별 결재선)', '없음', '1. 김하늘 / 2. 박솔'],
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
    ['근무 요일', '하루 기준 근무 시간', '다음 날 퇴근', '고정 출퇴근', '시차·유연근무', '교대·야간'],
  )
})
test('다시 고른 순서는 변경이 아니고, 줄로 보이는 차이는 모두 변경이다', () => {
  // 근무 장소는 화면에 없어 달라도 변경으로 보지 않는다.
  assert.ok(sameRules(work, { ...work, enabledLocations: ['office'] }))
  assert.ok(sameRules(work, { ...work, schedules: work.schedules.toReversed() }))
  const { leaveDefaultStages, ...rest } = approval
  assert.ok(sameRules({ leaveDefaultStages, ...rest }, { ...rest, leaveDefaultStages }))
  assert.ok(!sameRules(leave, { ...leave, leaveTypes: leave.leaveTypes.toReversed() }))
  // 잔액 차감을 켰다 끄면 보이지 않는 기간 기준만 남는다.
  const year = { periodBasis: 'fiscalYear', fiscalStartMonth: 1, fiscalStartDay: 1 }
  const toggled = { ...leave, leaveTypes: [annual, { ...personal, ...year }, reward] }
  assert.ok(sameRules(leave, toggled))
  assert.deepEqual(comparePolicy(leave, toggled, people).changed, [])
  // Every single edit the form can make must reach the review as at least one row.
  const type = (patch) => ({ leaveTypes: [{ ...annual, ...patch }, personal, reward] })
  const [fixed, flexible, night] = work.schedules
  const edits = [
    [work, { workdays: [1, 2, 3, 4] }],
    [work, { dailyMinutes: 420 }],
    [work, { allowOvernight: false }],
    [work, { schedules: [{ ...fixed, window: window('09:00', '18:00', true) }, flexible, night] }],
    [work, { schedules: [fixed, { ...flexible, flexStartTo: '11:00' }, night] }],
    [work, { schedules: [fixed, { ...flexible, breaks: [] }, night] }],
    [leave, { enabledUnits: ['day'] }],
    [leave, { allowOverlap: true }],
    [leave, type({ paid: false })],
    [leave, type({ evidence: 'optional' })],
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
