import type { Schema } from '@mingle/contracts'
import {
  dayNames,
  grantLabels,
  locationLabels,
  minutes,
  modeLabels,
  nameOf,
  unitLabels,
  workLabels,
} from './business-labels.ts'

type Work = Schema['WorkRules']
type Schedule = Schema['Schedule']
type Leave = Schema['LeaveRules']
type LeaveType = Schema['LeaveType']
type Approval = Schema['ApprovalRules']
type Route = Schema['AmountRoute']
type Stage = Schema['StageInput']
type People = { id: string; displayName: string }[]
export type PolicyRules = Work | Leave | Approval

/** A piece of a line. `gone` marks what the new policy no longer has. */
export type Part = { text: string; gone?: boolean }
export type Line = Part[]
export type Change = { name: string; scope?: string; before: Line[]; after: Line[] }
export type Item = { name: string; lines: Line[] }
type Comparison = { changed: Change[]; same: Item[] }

const text = (...lines: string[]): Line[] => lines.map((line) => [{ text: line }])
const absent = text('없음')
const allowed = (value: boolean) => (value ? '허용' : '허용 안 함')
const keys = <T extends string>(labels: Record<T, string>) => Object.keys(labels) as T[]
/** The order the confirmed review lists approval modes in. */
const modeOrder = ['sequential', 'parallel', 'delegation', 'reference', 'amountRoute'] as const

// These are sets: the order boxes were ticked in means nothing.
const sets = new Set(['workdays', 'enabledModes', 'enabledLocations', 'enabledUnits'])
function canonical(value: unknown, key = ''): unknown {
  if (Array.isArray(value)) {
    const items = value.map((item) => canonical(item))
    if (sets.has(key)) return items.sort()
    return key === 'schedules'
      ? items.sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1))
      : items
  }
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([name, item]) => [name, canonical(item, name)]),
    )
  return value
}
/** Whether two policies say the same thing, so that anything different has a row to show. */
export const sameRules = (a: PolicyRules, b: PolicyRules) =>
  JSON.stringify(canonical(a)) === JSON.stringify(canonical(b))

function collector() {
  const result: Comparison = { changed: [], same: [] }
  return {
    result,
    /** Records an item under the group it belongs to. An undefined side means the item is not there. */
    add(
      name: string,
      before: string[] | undefined,
      after: string[] | undefined,
      scope?: string,
      sameName = name,
    ) {
      if (JSON.stringify(before) === JSON.stringify(after)) {
        result.same.push({ name: sameName, lines: after ? text(...after) : absent })
        return
      }
      // A shorter list lost the lines that are no longer in it. Otherwise a line was only changed.
      const lost = (before?.length ?? 0) > (after?.length ?? 0)
      const line = (value: string): Line => [{ text: value, gone: lost && !after?.includes(value) }]
      result.changed.push({
        name,
        scope,
        before: before?.map(line) ?? absent,
        after: after ? text(...after) : absent,
      })
    },
    /** Records a set of values, striking out the ones that were taken away. */
    choices<T>(
      name: string,
      before: T[],
      after: T[],
      order: T[],
      label: (value: T) => string,
      joint: string,
    ) {
      const line = (values: T[], other: T[]): Line[] => {
        const parts = order
          .filter((value) => values.includes(value))
          .map((value) => ({ text: label(value), gone: !other.includes(value) }))
        return parts.length ? [parts.flatMap((part, i) => (i ? [{ text: joint }, part] : [part]))] : absent
      }
      if (order.every((value) => before.includes(value) === after.includes(value)))
        result.same.push({ name, lines: line(after, after) })
      else result.changed.push({ name, before: line(before, after), after: line(after, after) })
    },
  }
}

const span = ({ start, end, endsNextDay }: Schedule['window']) =>
  `${start} ~ ${endsNextDay ? '다음 날 ' : ''}${end}`
const hours = (s: Schedule) => [span(s.window), ...s.breaks.map((pause) => `휴게 ${span(pause)}`)]
const arrival = (s: Schedule) => `${s.flexStartFrom} ~ ${s.flexStartTo}`
function compareWork(before: Work, after: Work) {
  const { result, add, choices } = collector()
  const weekdays = dayNames.map((_, i) => i + 1)
  choices('근무 요일', before.workdays, after.workdays, weekdays, (day) => dayNames[day - 1], '·')
  add('하루 기준 근무 시간', [minutes(before.dailyMinutes)], [minutes(after.dailyMinutes)])
  add('다음 날 퇴근', [allowed(before.allowOvernight)], [allowed(after.allowOvernight)])
  choices(
    '허용 장소',
    before.enabledLocations,
    after.enabledLocations,
    keys(locationLabels),
    (place) => locationLabels[place],
    ' · ',
  )
  for (const mode of keys(workLabels)) {
    const label = workLabels[mode]
    const [old, next] = [before, after].map((rules) => rules.schedules.find((s) => s.mode === mode))
    const whole = (s?: Schedule) => {
      if (!s) return
      const [work, ...breaks] = hours(s)
      return mode === 'flexible' ? [work, `출근 ${arrival(s)}`, ...breaks] : [work, ...breaks]
    }
    // A flexible schedule has two things to change, so only the changed one is listed.
    if (mode === 'flexible' && old && next && String(whole(old)) !== String(whole(next))) {
      add('출근 가능 시간', [arrival(old)], [arrival(next)], label, `${label} 출근 가능 시간`)
      add('근무 시간', hours(old), hours(next), label, `${label} 근무 시간`)
    } else add(label, whole(old), whole(next))
  }
  return result
}

const paid = (t: LeaveType) => (t.paid ? '유급' : '무급')
const grant = (t: LeaveType) =>
  grantLabels[t.grantMode] + (t.grantMode === 'periodic' ? ` ${minutes(t.periodGrantMinutes ?? 0)}` : '')
const basis = (t: LeaveType) =>
  t.periodBasis === 'hireDate' ? '입사일 기준' : `${t.fiscalStartMonth}월 ${t.fiscalStartDay}일 기준`
const balance = (t: LeaveType) => (t.usesBalance ? '잔액 차감' : '잔액 차감 없음')
const carry = (t: LeaveType) => (t.carryLimitMinutes ? minutes(t.carryLimitMinutes) : '이월 불가')
const carryDays = (t: LeaveType) => (t.carryValidDays ? [`${t.carryValidDays}일`] : undefined)
function wholeLeave(t: LeaveType) {
  const kept = !t.usesBalance
    ? balance(t)
    : t.carryLimitMinutes
      ? `이월 ${carry(t)}, ${t.carryValidDays}일 이내`
      : carry(t)
  return [[paid(t), grant(t), kept].join(' · '), basis(t)]
}
/** Pairs leave types by code, then by name, so that a changed code reads as a change and not as a new type. */
function pairLeaves(before: LeaveType[], after: LeaveType[]) {
  const pairs = new Map<LeaveType, LeaveType>()
  for (const key of ['code', 'name'] as const)
    for (const next of after) {
      if (pairs.has(next)) continue
      const used = [...pairs.values()]
      const old = before.find((t) => t[key] === next[key] && !used.includes(t))
      if (old) pairs.set(next, old)
    }
  return pairs
}
function compareLeave(before: Leave, after: Leave) {
  const { result, add, choices } = collector()
  choices(
    '허용 단위',
    before.enabledUnits,
    after.enabledUnits,
    keys(unitLabels),
    (unit) => unitLabels[unit],
    ' · ',
  )
  add('휴가 중복 신청', [allowed(before.allowOverlap)], [allowed(after.allowOverlap)])
  const pairs = pairLeaves(before.leaveTypes, after.leaveTypes)
  for (const next of after.leaveTypes) {
    const old = pairs.get(next)
    if (!old) {
      add(next.name, undefined, wholeLeave(next), '휴가 종류')
      continue
    }
    if (sameLeave(old, next)) {
      add(next.name, wholeLeave(old), wholeLeave(next))
      continue
    }
    if (old.name !== next.name) add('휴가 이름', [old.name], [next.name])
    if (old.code !== next.code) add('휴가 코드', [old.code], [next.code], next.name)
    // What stays the same reads as one item, as in the summary of an untouched type.
    const facts: [string, (t: LeaveType) => string][] = [
      ['유급 여부', paid],
      ['부여 방식', grant],
      ['잔액 차감', balance],
      ['사용 기간 기준', basis],
    ]
    const kept: string[] = []
    for (const [name, read] of facts) {
      if (read(old) !== read(next)) add(name, [read(old)], [read(next)], next.name)
      else if (read !== basis && !(read === balance && next.usesBalance)) kept.push(read(next))
    }
    const rest = [kept.join(' · '), basis(old) === basis(next) ? basis(next) : ''].filter(Boolean)
    if (rest.length) add(`${next.name} 부여`, rest, rest)
    if (!old.usesBalance && !next.usesBalance) continue
    add('이월 상한', [carry(old)], [carry(next)], next.name, `${next.name} 이월 상한`)
    if (old.carryLimitMinutes || next.carryLimitMinutes)
      add('이월 사용 기한', carryDays(old), carryDays(next), next.name, `${next.name} 이월 사용 기한`)
  }
  const matched = [...pairs.values()]
  for (const old of before.leaveTypes)
    if (!matched.includes(old)) add(old.name, wholeLeave(old), undefined, '휴가 종류')
  const order = (types: LeaveType[]) => [types.map((t) => t.name).join(' · ')]
  const remaining = before.leaveTypes.filter((t) => matched.includes(t))
  if (remaining.some((t, i) => t !== matched[i]))
    add('휴가 종류 순서', order(remaining), order(after.leaveTypes.filter((t) => pairs.has(t))))
  return result
}
const sameLeave = (a: LeaveType, b: LeaveType) =>
  JSON.stringify(canonical(a)) === JSON.stringify(canonical(b))

/** 1000000 reads "100만 원"; an amount that is not a round ten thousand keeps every digit. */
export function won(amount: number) {
  if (!amount || amount % 10_000) return `${amount.toLocaleString('ko-KR')}원`
  const large = Math.floor(amount / 100_000_000)
  const rest = (amount % 100_000_000) / 10_000
  return `${[large && `${large.toLocaleString('ko-KR')}억`, rest && `${rest.toLocaleString('ko-KR')}만`]
    .filter(Boolean)
    .join(' ')} 원`
}
function range({ minKrw, maxExclusiveKrw }: Route) {
  if (maxExclusiveKrw === null) return minKrw ? `${won(minKrw)} 이상` : '모든 금액'
  return `${minKrw ? `${won(minKrw)} 이상 ` : ''}${won(maxExclusiveKrw)} 미만`
}
function compareApproval(before: Approval, after: Approval, people: People) {
  const { result } = collector()
  const flipped = modeOrder.filter(
    (mode) => before.enabledModes.includes(mode) !== after.enabledModes.includes(mode),
  )
  const usage = (rules: Approval, mode: (typeof modeOrder)[number]) =>
    rules.enabledModes.includes(mode) ? '사용' : '사용 안 함'
  if (flipped.length) {
    const lines = (rules: Approval) =>
      text(...flipped.map((mode) => `${modeLabels[mode]} ${usage(rules, mode)}`))
    result.changed.push({ name: '결재 방식', before: lines(before), after: lines(after) })
  }
  for (const mode of modeOrder)
    if (!flipped.includes(mode)) result.same.push({ name: modeLabels[mode], lines: text(usage(after, mode)) })

  const route = (stages: Stage[] | undefined, other: Stage[] | undefined): Line[] => {
    if (!stages) return absent
    const kept = other?.flatMap((stage) => stage.approverIds) ?? []
    return stages.map((stage, i) => {
      const gone = !stage.approverIds.some((id) => kept.includes(id))
      const names = stage.approverIds.flatMap((id, j) => [
        ...(j ? [{ text: ', ', gone }] : []),
        { text: nameOf(people, id), gone: !kept.includes(id) },
      ])
      const mode = stage.mode === 'parallel' ? [{ text: ` (${modeLabels.parallel})`, gone }] : []
      return [{ text: `${i + 1}. `, gone }, ...names, ...mode]
    })
  }
  const addRoute = (name: string, old?: Stage[], next?: Stage[], scope?: string) => {
    if (JSON.stringify(canonical(old)) === JSON.stringify(canonical(next)))
      result.same.push({ name: scope ? `${scope} ${name}` : name, lines: route(next, next) })
    else result.changed.push({ name, scope, before: route(old, next), after: route(next, next) })
  }
  addRoute('휴가 기본 결재선', before.leaveDefaultStages, after.leaveDefaultStages)
  const ranges = new Map([...before.amountRoutes, ...after.amountRoutes].map((r) => [range(r), r]))
  const find = (rules: Approval, name: string) => rules.amountRoutes.find((r) => range(r) === name)?.stages
  const ordered = [...ranges].sort(
    ([, a], [, b]) =>
      a.minKrw - b.minKrw || (a.maxExclusiveKrw ?? Infinity) - (b.maxExclusiveKrw ?? Infinity),
  )
  for (const [name] of ordered) addRoute(name, find(before, name), find(after, name), modeLabels.amountRoute)
  return result
}

/** Splits a policy into the items that change and the ones that stay, in the words the review shows. */
export function comparePolicy(before: PolicyRules, after: PolicyRules, people: People): Comparison {
  if ('schedules' in before && 'schedules' in after) return compareWork(before, after)
  if ('leaveTypes' in before && 'leaveTypes' in after) return compareLeave(before, after)
  if ('amountRoutes' in before && 'amountRoutes' in after) return compareApproval(before, after, people)
  throw new Error('Cannot compare two kinds of policy')
}
/** Every item of a policy, for the first time it is published. */
export const policyItems = (rules: PolicyRules, people: People) => comparePolicy(rules, rules, people).same
