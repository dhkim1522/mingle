import type { Schema } from '@mingle/contracts'
import {
  dayNames,
  evidenceLabels,
  grantLabels,
  leaveAmount,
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
const sets = new Set(['workdays', 'enabledModes', 'enabledUnits'])
// Hidden and unused without a balance, so what is left in them is not a change.
const leaveYear = new Set(['periodBasis', 'fiscalStartMonth', 'fiscalStartDay'])
function canonical(value: unknown, key = ''): unknown {
  if (Array.isArray(value)) {
    const items = value.map((item) => canonical(item))
    if (sets.has(key)) return items.sort()
    return key === 'schedules'
      ? items.sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1))
      : items
  }
  if (value && typeof value === 'object') {
    const unused = 'usesBalance' in value && !value.usesBalance
    return Object.fromEntries(
      Object.entries(value)
        .filter(([name]) => name !== 'enabledLocations' && (!unused || !leaveYear.has(name)))
        // A policy published before files were asked for asks for none.
        .filter(([name, item]) => name !== 'evidence' || item !== 'none')
        // The button records the clock-out unless the policy says otherwise.
        .filter(([name, item]) => name !== 'autoClockOut' || item === true)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([name, item]) => [name, canonical(item, name)]),
    )
  }
  return value
}
/** Whether two policies say the same thing, so that anything different has a row to show. */
export const sameRules = (a: PolicyRules, b: PolicyRules) =>
  JSON.stringify(canonical(a)) === JSON.stringify(canonical(b))

function collector() {
  const result: Comparison = { changed: [], same: [] }
  return {
    result,
    /**
     * Records an item under the group it belongs to. An undefined side means the item is not there.
     * `gone` lists the old lines without a successor. A line that only reads differently is not one of them.
     */
    add(
      name: string,
      before: string[] | undefined,
      after: string[] | undefined,
      scope?: string,
      sameName = name,
      gone = after ? [] : before,
    ) {
      if (JSON.stringify(before) === JSON.stringify(after)) {
        result.same.push({ name: sameName, lines: after ? text(...after) : absent })
        return
      }
      const line = (value: string): Line => [{ text: value, gone: gone?.includes(value) }]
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
const breakLine = (pause: Schedule['window']) => `휴게 ${span(pause)}`
const hours = (s: Schedule) => [span(s.window), ...s.breaks.map(breakLine)]
const minuteOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))
/** How far apart two breaks start, around the clock because a night shift passes midnight. */
function apart(a: Schedule['window'], b: Schedule['window']) {
  const gap = Math.abs(minuteOf(a.start) - minuteOf(b.start))
  return Math.min(gap, 1440 - gap)
}
/** The breaks that were taken away. One that moved is the old break that started closest to the new one. */
function lostBreaks(old: Schedule, next: Schedule) {
  const missing = (from: Schedule, other: Schedule) =>
    from.breaks.filter((pause) => !other.breaks.some((b) => span(b) === span(pause)))
  let left = missing(old, next)
  for (const moved of missing(next, old)) {
    const [closest] = [...left].sort((a, b) => apart(a, moved) - apart(b, moved))
    left = left.filter((pause) => pause !== closest)
  }
  return left.map(breakLine)
}
const arrival = (s: Schedule) => `${s.flexStartFrom} ~ ${s.flexStartTo}`
const clockOut = (s: Schedule) => (s.autoClockOut ? '근무 종료 시각에 자동 기록' : '버튼으로 기록')
function compareWork(before: Work, after: Work) {
  const { result, add, choices } = collector()
  const weekdays = dayNames.map((_, i) => i + 1)
  choices('근무 요일', before.workdays, after.workdays, weekdays, (day) => dayNames[day - 1], '·')
  add('하루 기준 근무 시간', [minutes(before.dailyMinutes)], [minutes(after.dailyMinutes)])
  add('다음 날 퇴근', [allowed(before.allowOvernight)], [allowed(after.allowOvernight)])
  for (const mode of keys(workLabels)) {
    const label = workLabels[mode]
    const [old, next] = [before, after].map((rules) => rules.schedules.find((s) => s.mode === mode))
    const whole = (s?: Schedule) => {
      if (!s) return
      const [work, ...breaks] = hours(s)
      return mode === 'flexible' ? [work, `출근 ${arrival(s)}`, ...breaks] : [work, ...breaks]
    }
    const gone = old && next && lostBreaks(old, next)
    // A flexible schedule has two things to change, so only the changed one is listed.
    if (mode === 'flexible' && old && next && String(whole(old)) !== String(whole(next))) {
      add('출근 가능 시간', [arrival(old)], [arrival(next)], label, `${label} 출근 가능 시간`)
      add('근무 시간', hours(old), hours(next), label, `${label} 근무 시간`, gone)
    } else add(label, whole(old), whole(next), undefined, label, gone)
    if (mode === 'fixed' && (old?.autoClockOut || next?.autoClockOut))
      add('퇴근 기록', old && [clockOut(old)], next && [clockOut(next)], label, `${label} 퇴근 기록`)
  }
  return result
}

const paid = (t: LeaveType) => (t.paid ? '유급' : '무급')
const grant = (t: LeaveType, daily?: number) =>
  grantLabels[t.grantMode] +
  (t.grantMode === 'periodic' ? ` ${leaveAmount(t.periodGrantMinutes ?? 0, daily)}` : '')
/** Only a balance has a leave year. */
const basis = (t: LeaveType) => {
  if (!t.usesBalance) return []
  return [t.periodBasis === 'hireDate' ? '입사일 기준' : `${t.fiscalStartMonth}월 ${t.fiscalStartDay}일 기준`]
}
const balance = (t: LeaveType) => (t.usesBalance ? '남은 휴가에서 차감' : '차감 없음')
const carry = (t: LeaveType, daily?: number) =>
  t.carryLimitMinutes ? leaveAmount(t.carryLimitMinutes, daily) : '이월 불가'
const evidence = (t: LeaveType) => evidenceLabels[t.evidence ?? 'none']
const asksFiles = (t: LeaveType) => (t.evidence ?? 'none') !== 'none'
const carryDays = (t: LeaveType) => (t.carryValidDays ? [`${t.carryValidDays}일`] : undefined)
function wholeLeave(t: LeaveType, daily?: number) {
  const kept = !t.usesBalance
    ? balance(t)
    : t.carryLimitMinutes
      ? `이월 ${carry(t, daily)}, ${t.carryValidDays}일 이내`
      : carry(t)
  return [
    [paid(t), grant(t, daily), kept].join(' · '),
    ...basis(t),
    ...(asksFiles(t) ? [`증빙 파일 ${evidence(t)}`] : []),
  ]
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
function compareLeave(before: Leave, after: Leave, daily?: number) {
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
      add(next.name, undefined, wholeLeave(next, daily), '휴가 종류')
      continue
    }
    if (sameLeave(old, next)) {
      add(next.name, wholeLeave(old, daily), wholeLeave(next, daily))
      continue
    }
    if (old.name !== next.name) add('휴가 이름', [old.name], [next.name])
    // The code never shows. A type removed and added again under one name starts over, balances included.
    if (old.code !== next.code)
      add(
        '휴가 종류',
        ['기존 종류'],
        [old.usesBalance && next.usesBalance ? '새 종류 · 남은 휴가 새로 시작' : '새 종류'],
        next.name,
      )
    // What stays the same reads as one item, as in the summary of an untouched type.
    const facts: [string, (t: LeaveType) => string][] = [
      ['유급 여부', paid],
      ['부여 방식', (t) => grant(t, daily)],
      ['차감 여부', balance],
    ]
    const kept: string[] = []
    for (const [name, read] of facts) {
      if (read(old) !== read(next)) add(name, [read(old)], [read(next)], next.name)
      else if (!(read === balance && next.usesBalance)) kept.push(read(next))
    }
    const [period, nextPeriod] = [basis(old), basis(next)]
    const samePeriod = String(period) === String(nextPeriod)
    if (!samePeriod)
      add(
        '사용 기간 기준',
        period.length ? period : undefined,
        nextPeriod.length ? nextPeriod : undefined,
        next.name,
      )
    const rest = [kept.join(' · '), ...(samePeriod ? nextPeriod : [])].filter(Boolean)
    if (rest.length) add(`${next.name} 부여`, rest, rest)
    if (asksFiles(old) || asksFiles(next))
      add('증빙 파일', [evidence(old)], [evidence(next)], next.name, `${next.name} 증빙 파일`)
    if (!old.usesBalance && !next.usesBalance) continue
    add('이월 상한', [carry(old, daily)], [carry(next, daily)], next.name, `${next.name} 이월 상한`)
    if (old.carryLimitMinutes || next.carryLimitMinutes)
      add('이월 사용 기한', carryDays(old), carryDays(next), next.name, `${next.name} 이월 사용 기한`)
  }
  // In the order of the new list. The pairs themselves are in the order they were found.
  const matched = after.leaveTypes.flatMap((t) => pairs.get(t) ?? [])
  for (const old of before.leaveTypes)
    if (!matched.includes(old)) add(old.name, wholeLeave(old, daily), undefined, '휴가 종류')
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
const sameStages = (a?: Stage[], b?: Stage[]) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b))
/** How much two stages have in common: 0 without a shared approver, and an equal stage above any other. */
function likeness(a: Stage, b: Stage) {
  const shared = a.approverIds.filter((id) => b.approverIds.includes(id)).length
  const most = Math.max(a.approverIds.length, b.approverIds.length)
  return shared === most && a.mode === b.mode ? 100 : shared / most
}
/** Finds the stage each old one became. One approver may sit in several stages, so names alone cannot tell. */
function pairStages(before: Stage[], after: Stage[]) {
  type Match = { score: number; pairs: [Stage, Stage][] }
  // The closest match that keeps the order: a deleted stage only moves the later ones up.
  const best = (i: number, j: number): Match => table[i]?.[j] ?? { score: 0, pairs: [] }
  const table: Match[][] = before.map(() => [])
  for (let i = before.length - 1; i >= 0; i--)
    for (let j = after.length - 1; j >= 0; j--) {
      const [down, right, both] = [best(i + 1, j), best(i, j + 1), best(i + 1, j + 1)]
      const skip = down.score > right.score ? down : right
      const alike = likeness(before[i], after[j])
      const score = alike + both.score
      table[i][j] =
        alike && score >= skip.score ? { score, pairs: [[before[i], after[j]], ...both.pairs] } : skip
    }
  const pairs = new Map(best(0, 0).pairs)
  // What is left may have changed places with another stage.
  for (const old of before) {
    if (pairs.has(old)) continue
    const used = [...pairs.values()]
    const next = after.find((stage) => !used.includes(stage) && likeness(old, stage))
    if (next) pairs.set(old, next)
  }
  return pairs
}
/** One line per stage. Given what each stage became, a stage without a successor is gone as a whole. */
function stageLines(people: People, stages?: Stage[], kept?: Map<Stage, Stage>): Line[] {
  if (!stages) return absent
  return stages.map((stage, i) => {
    const next = kept ? kept.get(stage) : stage
    const names = stage.approverIds.map((id) => nameOf(people, id))
    const mode = stage.mode === 'parallel' ? ` (${modeLabels.parallel})` : ''
    if (!next) return [{ text: `${i + 1}. ${names.join(', ')}${mode}`, gone: true }]
    const parts = stage.approverIds.flatMap((id, j) => [
      { text: j ? ', ' : `${i + 1}. ` },
      { text: names[j], gone: !next.approverIds.includes(id) },
    ])
    return mode ? [...parts, { text: mode }] : parts
  })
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

  const addRoute = (name: string, old?: Stage[], next?: Stage[], scope?: string) => {
    if (sameStages(old, next))
      result.same.push({ name: scope ? `${scope} ${name}` : name, lines: stageLines(people, next) })
    else {
      const kept = pairStages(old ?? [], next ?? [])
      const before = stageLines(people, old, kept)
      result.changed.push({ name, scope, before, after: stageLines(people, next) })
    }
  }
  addRoute('휴가 기본 결재선', before.leaveDefaultStages, after.leaveDefaultStages)
  const label = modeLabels.amountRoute
  // Ranges run without a gap from 0, so as many ranges as before means the same ranges with moved limits.
  if (before.amountRoutes.length === after.amountRoutes.length) {
    const pairs = after.amountRoutes.map((next, i) => [before.amountRoutes[i], next])
    pairs.forEach(([{ maxExclusiveKrw: old }, { maxExclusiveKrw: next }], i) => {
      if (old === next || old === null || next === null) return
      // With several limits the number is that of the range in the form, whose upper limit this is.
      const name = pairs.length > 2 ? `금액 기준 ${i + 1}` : '금액 기준'
      result.changed.push({ name, scope: label, before: text(won(old)), after: text(won(next)) })
    })
    for (const [old, next] of pairs) {
      const moved = range(old) !== range(next) && !sameStages(old.stages, next.stages)
      addRoute(range(next), old.stages, next.stages, moved ? `${label} · 기존 ${range(old)}` : label)
    }
    return result
  }
  const ranges = new Map([...before.amountRoutes, ...after.amountRoutes].map((r) => [range(r), r]))
  const find = (rules: Approval, name: string) => rules.amountRoutes.find((r) => range(r) === name)?.stages
  const ordered = [...ranges].sort(
    ([, a], [, b]) =>
      a.minKrw - b.minKrw || (a.maxExclusiveKrw ?? Infinity) - (b.maxExclusiveKrw ?? Infinity),
  )
  for (const [name] of ordered) addRoute(name, find(before, name), find(after, name), label)
  return result
}

/**
 * Splits a policy into the items that change and the ones that stay, in the words the review shows.
 * With the length of a working day, amounts of leave read in days.
 */
export function comparePolicy(
  before: PolicyRules,
  after: PolicyRules,
  people: People,
  dailyMinutes?: number,
): Comparison {
  if ('schedules' in before && 'schedules' in after) return compareWork(before, after)
  if ('leaveTypes' in before && 'leaveTypes' in after) return compareLeave(before, after, dailyMinutes)
  if ('amountRoutes' in before && 'amountRoutes' in after) return compareApproval(before, after, people)
  throw new Error('Cannot compare two kinds of policy')
}
/** Every item of a policy, for the first time it is published. */
export const policyItems = (rules: PolicyRules, people: People, dailyMinutes?: number) =>
  comparePolicy(rules, rules, people, dailyMinutes).same
