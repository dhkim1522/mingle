import type { Schema } from '@mingle/contracts'
import {
  IconTile,
  Badge,
  Button,
  Checkbox,
  ChoiceTabs,
  Input,
  Modal,
  Radio,
  Select,
  TimeInput,
} from '@mingle/ui'
import {
  CalendarCheck,
  CalendarDays,
  ChevronRight,
  Clock3,
  ClipboardCheck,
  Plus,
  type LucideIcon,
} from 'lucide-react'
import { Fragment, useRef, useState } from 'react'
import {
  type FieldErrors,
  type FieldMark,
  leaveAmount,
  markOf,
  minutes,
  modeLabels,
  type Person,
  type Stage,
  swap,
  toggle,
  unitLabels,
  workLabels,
} from './business-common'
import { dayNames, evidenceLabels } from './business-labels'
import { StatusBadge, submitted, useDiscardGuard } from './controls'
import { lengthRule, MinutesInput } from './duration-input'
import { useFieldErrors } from './field-errors'
import type { FieldRule } from './field-rules'
import { type PeopleDirectory, RouteEditor, stageProblem } from './people-picker'

type Work = Schema['WorkRules']
type Schedule = Schema['Schedule']
type Leave = Schema['LeaveRules']
type LeaveType = Schema['LeaveType']
type Approval = Schema['ApprovalRules']
export type Rules = { work: Work; leave: Leave; approval: Approval }
type Props<T> = { rules: T; change: (rules: T) => void; fields: FieldErrors }
const blankWindow = () => ({ start: '', end: '', endsNextDay: false })
/** An end before the start is on the next day. Equal times stay on the same day, so no 24-hour shift is saved by mistake. */
const spanned = (start: string, end: string) => ({ start, end, endsNextDay: !!start && !!end && end < start })
const valid = (n: number | undefined, min = 0, max = 2147483647) =>
  n !== undefined && Number.isSafeInteger(n) && n >= min && n <= max
const keys = <T extends string>(values: Record<T, string>) => Object.keys(values) as T[]
// The mark each leave type property belongs to, for properties that share one.
const leaveParts: Record<string, string> = {
  fiscalStartMonth: 'fiscal',
  fiscalStartDay: 'fiscal',
  periodBasis: 'fiscal',
  // The two typed lengths clear their own mark, or the reason shown while typing would vanish at once.
  grantMode: 'grant',
  usesBalance: 'carry',
  carryValidDays: 'carryDays',
}

/** What a company starts from before its first policy: the usual choices, to be adjusted. Amounts of leave are not. */
export const initial: Rules = {
  work: {
    workdays: [1, 2, 3, 4, 5],
    enabledModes: ['fixed'],
    enabledLocations: ['office'],
    dailyMinutes: Number.NaN,
    allowOvernight: false,
    schedules: [
      {
        mode: 'fixed',
        window: { start: '09:00', end: '18:00', endsNextDay: false },
        breaks: [{ start: '12:00', end: '13:00', endsNextDay: false }],
      },
    ],
    targetTeamIds: [],
  },
  leave: {
    enabledUnits: ['day'],
    allowOverlap: false,
    leaveTypes: [
      {
        name: '연차',
        code: crypto.randomUUID(),
        periodBasis: 'fiscalYear',
        fiscalStartMonth: 1,
        fiscalStartDay: 1,
        usesBalance: true,
        paid: true,
        grantMode: 'manual',
        carryLimitMinutes: 0,
      },
    ],
    targetTeamIds: [],
  },
  approval: { enabledModes: ['sequential'], parallelRule: 'all', amountRoutes: [] },
}

/** The same field without its error, for the times beside the one to correct. */
const unmarked = (mark: ReturnType<FieldErrors['field']>) => ({
  ...mark,
  'aria-invalid': undefined,
  'aria-describedby': undefined,
})

function duration(schedule: Schedule) {
  const time = (value: string) => {
    const [hour, min] = value.split(':').map(Number)
    return hour * 60 + min
  }
  const window = schedule.window
  const start = time(window.start)
  const end = time(window.end) + (window.endsNextDay ? 1440 : 0)
  let amount = end - start
  if (!valid(amount, 1, 1440)) return
  let last = start
  const pauses = schedule.breaks
    .map((p) => {
      const offset = time(p.start) < start ? 1440 : 0
      return { start: time(p.start) + offset, end: time(p.end) + offset + (p.endsNextDay ? 1440 : 0) }
    })
    .sort((a, b) => a.start - b.start)
  for (const pause of pauses) {
    if (pause.start < last || pause.end > end || pause.start >= pause.end) return
    amount -= pause.end - pause.start
    last = pause.end
  }
  if (valid(amount, 1, 1440)) return amount
}

const fixedOf = (rules: Work) => rules.schedules.find((schedule) => schedule.mode === 'fixed')
/** Fills in what the schedules already say, so nobody has to enter it twice. */
export function completed(rules: Work): Work {
  const fixed = fixedOf(rules)
  return {
    ...rules,
    allowOvernight: rules.allowOvernight || rules.schedules.some((s) => s.window.endsNextDay),
    dailyMinutes: (fixed && duration(fixed)) ?? rules.dailyMinutes,
  }
}

/**
 * A type added to a team's policy continues the company's type of the same name, so what a person has left
 * stays with them when they move between teams. A type the team already had keeps its code.
 */
export function continued(rules: Leave, saved?: Leave | null, company?: Leave | null): Leave {
  const taken = new Set(rules.leaveTypes.map((type) => type.code))
  return {
    ...rules,
    leaveTypes: rules.leaveTypes.map((type) => {
      if (saved?.leaveTypes.some((old) => old.code === type.code)) return type
      const same = company?.leaveTypes.find(
        (old) => old.name.trim() === type.name.trim() && !taken.has(old.code),
      )
      if (!same) return type
      taken.add(same.code)
      return { ...type, code: same.code }
    }),
  }
}

function scheduleIssue(schedule: Schedule) {
  const label = workLabels[schedule.mode]
  if (!schedule.window.start || !schedule.window.end) return `${label} 시작·종료 시간을 입력해 주세요.`
  if (schedule.breaks.some((pause) => !pause.start || !pause.end))
    return '휴게 시작·종료 시간을 입력해 주세요.'
  if (schedule.window.start === schedule.window.end && !schedule.window.endsNextDay)
    return `${label} 시작과 종료를 서로 다른 시간으로 입력해 주세요.`
  if (!duration(schedule)) return '휴게 시간을 근무 시간 안에서 서로 겹치지 않게 입력해 주세요.'
}
/** Whether the leave year starts on a month and day that exist. */
const datedYear = ({ fiscalStartMonth: month, fiscalStartDay: day }: LeaveType) =>
  valid(month, 1, 12) && !!day && new Date(Date.UTC(2001, (month ?? 0) - 1, day)).getUTCDate() === day
/** What is wrong with one leave type, keyed by the field to mark. */
function typeIssues(t: LeaveType) {
  const found: Record<string, string> = {}
  if (!t.name.trim()) found.name = '휴가 이름을 입력해 주세요.'
  if (t.periodBasis === 'fiscalYear' && !datedYear(t))
    found.fiscal = '회계연도가 시작하는 월과 일을 선택해 주세요.'
  if (t.grantMode === 'periodic' && !valid(t.periodGrantMinutes))
    found.grant = '기간마다 부여할 시간을 숫자로 입력해 주세요. 예) 15'
  if (!valid(t.carryLimitMinutes)) found.carry = '이월 상한을 숫자로 입력해 주세요. 예) 5'
  else if (t.carryLimitMinutes > 0 && !valid(t.carryValidDays, 1))
    found.carryDays = '이월 사용 기한을 1일 이상으로 입력해 주세요.'
  return found
}
/** Every problem in one policy, keyed by the field to mark. Keys start with the policy kind. */
export function validation(rules: Rules[keyof Rules], people: Person[]) {
  const found: Record<string, string> = {}
  if ('schedules' in rules) {
    if (!rules.workdays.length) found['work.workdays'] = '근무 요일을 하나 이상 선택해 주세요.'
    if (rules.schedules.length && !fixedOf(rules) && !valid(rules.dailyMinutes, 1, 1440))
      found['work.daily'] = '하루 기준 근무 시간을 1~1,440분 사이로 입력해 주세요. 예) 480'
    for (const schedule of rules.schedules) {
      const issue = scheduleIssue(schedule)
      if (issue) found[`work.schedule.${schedule.mode}`] = issue
      if (schedule.mode === 'flexible') {
        if (!schedule.flexStartFrom || !schedule.flexStartTo)
          found[`work.flex.${schedule.mode}`] = '가장 이른 출근과 가장 늦은 출근 시각을 입력해 주세요.'
        else if (schedule.flexStartFrom > schedule.flexStartTo)
          found[`work.flex.${schedule.mode}`] = '가장 늦은 출근을 가장 이른 출근과 같거나 늦게 입력해 주세요.'
      }
    }
  } else if ('leaveTypes' in rules) {
    if (!rules.enabledUnits.length) found['leave.units'] = '허용 단위를 하나 이상 선택해 주세요.'
    if (!rules.leaveTypes.length) found['leave.types'] = '휴가 종류를 하나 이상 추가해 주세요.'
    rules.leaveTypes.forEach((type, i) => {
      // Each type is edited in its own dialog, so the list only points at the one to open.
      const [issue] = Object.values(typeIssues(type))
      if (issue) found[`leave.type.${i}`] = issue
    })
  } else {
    if (!rules.enabledModes.some((mode) => mode === 'sequential' || mode === 'parallel'))
      found['approval.modes'] = '순차 결재나 병렬 합의 중 하나 이상을 선택해 주세요.'
    if (rules.leaveDefaultStages) {
      const issue = stageProblem(rules.leaveDefaultStages, rules.enabledModes, people)
      if (issue) found['approval.leaveDefault'] = issue.message
    }
    rules.amountRoutes.forEach((route, i) => {
      // An empty earlier limit is already marked on that route, so this one only checks its own.
      if (
        route.maxExclusiveKrw !== null &&
        (!valid(route.minKrw, 0, Number.MAX_SAFE_INTEGER) ||
          !valid(route.maxExclusiveKrw, route.minKrw + 1, Number.MAX_SAFE_INTEGER))
      )
        found[`approval.route.${i}.max`] = valid(route.minKrw, 0, Number.MAX_SAFE_INTEGER)
          ? `${(route.minKrw + 1).toLocaleString('ko-KR')}원 이상의 원 단위 금액으로 입력해 주세요.`
          : '이전 구간의 상한을 먼저 입력해 주세요.'
      const issue = stageProblem(route.stages, rules.enabledModes, people)
      if (issue) found[`approval.route.${i}.stages`] = issue.message
    })
  }
  return found
}
/** Clears the marks of numbered items once the list itself changes, as their numbers no longer match. */
function clearNumbered(fields: FieldErrors, prefix: string) {
  for (const key of Object.keys(fields.errors)) if (key.startsWith(prefix)) fields.clear(key)
}

function Options<T extends string>({
  icon,
  title,
  labels,
  active,
  choose,
  invalid,
  one,
}: {
  title: string
  icon: LucideIcon
  labels: Record<T, string>
  active: T[]
  choose: (value: T) => void
  invalid?: FieldMark
  one?: string
}) {
  return (
    <fieldset className="biz-choices">
      <legend>
        <span className="ma-title">
          <IconTile icon={icon} size="section" tone="mint" />
          {title}
        </span>
      </legend>
      {keys(labels).map((mode, i) =>
        one ? (
          <Radio
            key={mode}
            name={one}
            label={labels[mode]}
            checked={active.includes(mode)}
            onChange={() => choose(mode)}
          />
        ) : (
          <Checkbox
            {...(i === 0 ? invalid?.field : undefined)}
            key={mode}
            label={labels[mode]}
            checked={active.includes(mode)}
            onChange={() => choose(mode)}
          />
        ),
      )}
      {invalid?.message}
    </fieldset>
  )
}

function Amount({
  title,
  value,
  change,
  invalid,
}: {
  title: string
  value?: number
  change: (amount: number) => void
  invalid?: FieldMark
}) {
  return (
    <label>
      {title}
      <Input
        aria-label={title}
        type="number"
        inputMode="numeric"
        value={Number.isFinite(value) ? value : ''}
        onChange={(e) => change(e.currentTarget.valueAsNumber)}
        {...invalid?.field}
      />
      {invalid?.message}
    </label>
  )
}
function WindowFields({
  title,
  value,
  change,
  invalid,
}: {
  title: string
  value: Schedule['window']
  change: (item: Schedule['window']) => void
  invalid?: { start?: FieldMark['field']; end?: FieldMark['field'] }
}) {
  return (
    <div className="biz-columns">
      <label>
        {title} 시작
        <TimeInput
          aria-label={`${title} 시작`}
          value={value.start}
          onChange={(start) => change(spanned(start, value.end))}
          {...invalid?.start}
        />
      </label>
      <label>
        {title} 종료
        <TimeInput
          aria-label={`${title} 종료`}
          value={value.end}
          onChange={(end) => change(spanned(value.start, end))}
          {...invalid?.end}
        />
        {value.endsNextDay && <small>다음 날 {value.end}에 끝나요.</small>}
      </label>
    </div>
  )
}
export function WorkFields({ rules, change, fields }: Props<Work>) {
  const mode = rules.enabledModes[0]
  // Hours typed for another work type come back when it is chosen again.
  const kept = useRef(rules.schedules)
  const schedules = rules.schedules.filter((s) => s.mode === mode)
  // A break keeps its row while it is edited, so removing another one never leaves its text behind.
  const rows = useRef({ ids: new WeakMap<object, number>(), next: 0 }).current
  const rowOf = (pause: object) => {
    if (!rows.ids.has(pause)) rows.ids.set(pause, rows.next++)
    return rows.ids.get(pause) as number
  }
  /** Any edit leaves one work type, also in a policy that was published with several. */
  function edit(patch: Partial<Work>, next = schedules) {
    const enabledModes = next.map((s) => s.mode)
    change({ ...rules, ...patch, enabledModes, enabledLocations: ['office'], schedules: next })
  }
  function choose(next: Schedule['mode']) {
    kept.current = [...kept.current.filter((s) => s.mode !== mode), ...schedules]
    const found = kept.current.find((s) => s.mode === next)
    edit({}, [found ?? { mode: next, window: blankWindow(), breaks: [] }])
  }
  return (
    <div className="biz-stack">
      <fieldset className="biz-choices">
        <legend>
          <span className="ma-title">
            <IconTile icon={CalendarDays} size="section" />
            근무 요일
          </span>
        </legend>
        {dayNames.map((day, i) => (
          <Checkbox
            {...(i === 0 ? fields.field('work.workdays') : undefined)}
            key={day}
            label={`${day}요일`}
            checked={rules.workdays.includes(i + 1)}
            onChange={() => {
              fields.clear('work.workdays')
              edit({ workdays: toggle(rules.workdays, i + 1).sort() })
            }}
          />
        ))}
        {fields.message('work.workdays')}
      </fieldset>
      <Options
        icon={Clock3}
        title="근무 형태"
        labels={workLabels}
        active={[mode]}
        choose={choose}
        one="biz-work-mode"
      />
      {mode !== 'fixed' && (
        <Amount
          title="하루 기준 근무 시간 (분)"
          invalid={markOf(fields, 'work.daily')}
          value={rules.dailyMinutes}
          change={(dailyMinutes) => edit({ dailyMinutes })}
        />
      )}
      {schedules.map((schedule) => {
        const key = `work.schedule.${schedule.mode}`
        const flex = `work.flex.${schedule.mode}`
        const update = (patch: Partial<Schedule>) => {
          fields.clear('flexStartFrom' in patch || 'flexStartTo' in patch ? flex : key)
          edit({}, [{ ...schedule, ...patch }])
        }
        const amount = duration(schedule)
        // The schedule is checked as a whole. Mark the empty times the message asks for, otherwise the start.
        const mark = fields.field(key, { parts: true })
        const flexMark = fields.field(flex, { parts: true })
        // Mark the latest clock-in when only that one is missing or wrong.
        const flexWrong = fields.misread(flex)
        const lastEmpty = flexWrong.length
          ? !flexWrong.includes(0)
          : !!schedule.flexStartFrom && !schedule.flexStartTo
        const windowEmpty = !schedule.window.start || !schedule.window.end
        const breakEmpty = schedule.breaks.some((p) => !p.start || !p.end)
        // The reason sits under the row it marks: the first empty break when only breaks are empty.
        // Two times to a row, starting with the hours themselves. A time that cannot be read comes first.
        const wrong = fields.misread(key)
        const reasonAt = wrong.length
          ? Math.floor(wrong[0] / 2) - 1
          : !windowEmpty && breakEmpty
            ? schedule.breaks.findIndex((p) => !p.start || !p.end)
            : -1
        const at = (index: number) => {
          const item = index < 0 ? schedule.window : schedule.breaks[index]
          const blame = index < 0 ? windowEmpty || !breakEmpty : !windowEmpty && breakEmpty
          const plain = unmarked(mark)
          const place = (index + 1) * 2
          if (wrong.length)
            return {
              start: wrong.includes(place) ? mark : plain,
              end: wrong.includes(place + 1) ? mark : plain,
            }
          if (!blame) return { start: plain, end: plain }
          if (index < 0 && !windowEmpty) return { start: mark, end: plain }
          return { start: item.start ? plain : mark, end: item.end ? plain : mark }
        }
        return (
          <section className="biz-inset" key={schedule.mode}>
            <div className="biz-between">
              <h3>{workLabels[schedule.mode]}</h3>
              {amount ? (
                <Badge tone="neutral">하루 {minutes(amount)}</Badge>
              ) : (
                <StatusBadge name="확인 필요">시간표 확인 필요</StatusBadge>
              )}
            </div>
            <WindowFields
              title="근무"
              value={schedule.window}
              change={(window) =>
                update({ window, ...(window.endsNextDay ? { autoClockOut: undefined } : {}) })
              }
              invalid={at(-1)}
            />
            {reasonAt < 0 && fields.message(key)}
            {schedule.mode === 'fixed' && !schedule.window.endsNextDay && (
              <ChoiceTabs
                long
                label="퇴근 기록"
                items={[
                  ['button', '버튼으로 기록'],
                  ['auto', schedule.window.end ? `${schedule.window.end}에 자동 기록` : '자동 기록'],
                ]}
                value={schedule.autoClockOut ? 'auto' : 'button'}
                onChange={(value) => update({ autoClockOut: value === 'auto' || undefined })}
              />
            )}
            {schedule.mode === 'flexible' && (
              <div className="biz-columns">
                <label>
                  가장 이른 출근
                  <TimeInput
                    value={schedule.flexStartFrom ?? ''}
                    onChange={(flexStartFrom) => update({ flexStartFrom })}
                    {...(lastEmpty ? unmarked(flexMark) : flexMark)}
                  />
                  {!lastEmpty && fields.message(flex)}
                </label>
                <label>
                  가장 늦은 출근
                  <TimeInput
                    value={schedule.flexStartTo ?? ''}
                    onChange={(flexStartTo) => update({ flexStartTo })}
                    {...(lastEmpty || flexWrong.includes(1) ? flexMark : unmarked(flexMark))}
                  />
                  {lastEmpty && fields.message(flex)}
                </label>
              </div>
            )}
            {schedule.breaks.map((pause, index) => {
              const title = `휴게 ${index + 1}`
              return (
                <Fragment key={rowOf(pause)}>
                  <div className="biz-break">
                    <WindowFields
                      title={title}
                      value={pause}
                      change={(value) => {
                        rows.ids.set(value, rowOf(pause))
                        update({ breaks: swap(schedule.breaks, index, value) })
                      }}
                      invalid={at(index)}
                    />
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => update({ breaks: schedule.breaks.filter((p) => p !== pause) })}
                    >
                      {title} 삭제
                    </Button>
                  </div>
                  {reasonAt === index && fields.message(key)}
                </Fragment>
              )
            })}
            <div>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => update({ breaks: [...schedule.breaks, blankWindow()] })}
              >
                <Plus size={16} />
                휴게 추가
              </Button>
            </div>
          </section>
        )
      })}
    </div>
  )
}

/** Days of a month in a year without February 29, as a leave year has to start every year. */
const daysIn = (month = 1) => new Date(Date.UTC(2001, month, 0)).getUTCDate()

function LeaveTypeFields({
  type,
  dailyMinutes,
  update,
  mark,
}: {
  type: LeaveType
  dailyMinutes?: number
  update: (input: Partial<LeaveType>) => void
  mark: (part: string, rule?: FieldRule) => FieldMark
}) {
  const grant = mark('grant', lengthRule)
  const carry = mark('carry', lengthRule)
  const year = mark('fiscal')
  const fiscal = type.periodBasis === 'fiscalYear'
  const name = mark('name')
  return (
    <>
      <label>
        휴가 이름
        <Input value={type.name} onChange={(e) => update({ name: e.target.value })} {...name.field} />
        {name.message}
      </label>
      <ChoiceTabs
        label="증빙 파일"
        items={keys(evidenceLabels).map((key) => [key, evidenceLabels[key]] as const)}
        value={type.evidence ?? 'none'}
        onChange={(evidence) => update({ evidence })}
      />
      <div className="biz-inline">
        <Checkbox label="유급 휴가" checked={type.paid} onChange={() => update({ paid: !type.paid })} />
        <Checkbox
          label="남은 휴가에서 차감"
          checked={type.usesBalance}
          onChange={() =>
            update({
              usesBalance: !type.usesBalance,
              grantMode: type.usesBalance ? 'none' : 'manual',
              periodGrantMinutes: undefined,
              carryLimitMinutes: 0,
              carryValidDays: undefined,
              // The leave year is hidden without a balance, so it cannot stay half filled in.
              ...(fiscal && !datedYear(type) && { fiscalStartMonth: 1, fiscalStartDay: 1 }),
            })
          }
        />
      </div>
      {type.usesBalance && (
        <>
          <div className="biz-columns">
            <label>
              사용 기간 기준
              <Select
                value={type.periodBasis}
                onChange={(e) => {
                  const periodBasis = e.target.value as LeaveType['periodBasis']
                  const start = periodBasis === 'fiscalYear' ? 1 : undefined
                  update({ periodBasis, fiscalStartMonth: start, fiscalStartDay: start })
                }}
              >
                <option value="hireDate">입사일</option>
                <option value="fiscalYear">회계연도</option>
              </Select>
            </label>
            {fiscal && (
              <>
                <label>
                  시작 월
                  <Select
                    value={type.fiscalStartMonth ?? ''}
                    onChange={(e) => {
                      const month = Number(e.target.value)
                      const day = type.fiscalStartDay && Math.min(type.fiscalStartDay, daysIn(month))
                      update({ fiscalStartMonth: month, fiscalStartDay: day })
                    }}
                  >
                    {Array.from({ length: 12 }, (_, i) => i + 1).map((month) => (
                      <option key={month} value={month}>
                        {month}월
                      </option>
                    ))}
                  </Select>
                </label>
                <label>
                  시작 일
                  <Select
                    value={type.fiscalStartDay ?? ''}
                    onChange={(e) => update({ fiscalStartDay: Number(e.target.value) })}
                    {...year.field}
                  >
                    {Array.from({ length: daysIn(type.fiscalStartMonth) }, (_, i) => i + 1).map((day) => (
                      <option key={day} value={day}>
                        {day}일
                      </option>
                    ))}
                  </Select>
                  {year.message}
                </label>
              </>
            )}
          </div>
          <div className="biz-columns">
            <label>
              부여 방식
              <Select
                value={type.grantMode}
                onChange={(e) =>
                  update({
                    grantMode: e.target.value as LeaveType['grantMode'],
                    periodGrantMinutes: undefined,
                  })
                }
              >
                <option value="manual">직접 부여</option>
                <option value="periodic">정기 부여</option>
              </Select>
            </label>
            {type.grantMode === 'periodic' && (
              <MinutesInput
                id={`biz-grant-${type.code}`}
                label="기간별 부여"
                dailyMinutes={dailyMinutes}
                minutes={type.periodGrantMinutes}
                change={(periodGrantMinutes) => update({ periodGrantMinutes })}
                field={grant.field}
                error={grant.message}
              />
            )}
          </div>
          <div className="biz-columns">
            <MinutesInput
              id={`biz-carry-${type.code}`}
              label="이월 상한"
              blank={0}
              dailyMinutes={dailyMinutes}
              minutes={type.carryLimitMinutes}
              change={(n) =>
                update({ carryLimitMinutes: n, carryValidDays: n > 0 ? type.carryValidDays : undefined })
              }
              field={carry.field}
              error={carry.message}
            />
            {type.carryLimitMinutes > 0 && (
              <Amount
                title="이월 사용 기한 (일)"
                invalid={mark('carryDays')}
                value={type.carryValidDays}
                change={(carryValidDays) => update({ carryValidDays })}
              />
            )}
          </div>
        </>
      )}
    </>
  )
}

/** The line under a leave type in the list: what a member gets, and whether a file is asked for. */
function typeSummary(type: LeaveType, dailyMinutes?: number) {
  const evidence = type.evidence ?? 'none'
  const grant =
    type.grantMode === 'periodic'
      ? `매년 ${leaveAmount(type.periodGrantMinutes ?? 0, dailyMinutes)}`
      : type.usesBalance && '직접 부여'
  return [type.paid ? '유급' : '무급', grant, evidence !== 'none' && `증빙 파일 ${evidenceLabels[evidence]}`]
    .filter(Boolean)
    .join(' · ')
}

/** Edits a copy, so the policy only changes once the type is complete. */
function LeaveTypeDialog({
  saved,
  dailyMinutes,
  apply,
  remove,
  close,
}: {
  saved?: LeaveType
  dailyMinutes?: number
  apply: (type: LeaveType) => void
  remove: () => void
  close: () => void
}) {
  const [type, setType] = useState<LeaveType>(
    () =>
      saved ?? {
        name: '',
        // Balances are tied to this code. It is never shown and stays the same when the name changes.
        code: crypto.randomUUID(),
        periodBasis: 'fiscalYear',
        fiscalStartMonth: 1,
        fiscalStartDay: 1,
        usesBalance: false,
        paid: false,
        grantMode: 'none',
        carryLimitMinutes: 0,
      },
  )
  const fields = useFieldErrors<string>('biz-leave-type')
  const guard = useDiscardGuard()
  return (
    <Modal
      open
      title={saved ? '휴가 종류 변경' : '휴가 종류 추가'}
      onOpenChange={(open) => {
        if (!open) guard.request(close)
      }}
    >
      {guard.dialog}
      <form
        className="biz-form"
        noValidate
        onSubmit={submitted(() => {
          if (fields.check(typeIssues(type))) apply(type)
        })}
      >
        <LeaveTypeFields
          type={type}
          dailyMinutes={dailyMinutes}
          mark={(part, rule) => markOf(fields, part, rule)}
          update={(patch) => {
            guard.markEdited()
            for (const part of Object.keys(patch)) fields.clear(leaveParts[part] ?? part)
            setType({ ...type, ...patch })
          }}
        />
        {saved && (
          <Button variant="ghost" className="biz-type-remove" onClick={remove}>
            종류 삭제
          </Button>
        )}
        <div className="mx-actions">
          <Button variant="secondary" onClick={() => guard.request(close)}>
            취소
          </Button>
          <Button type="submit">적용</Button>
        </div>
      </form>
    </Modal>
  )
}

export function LeaveFields({
  rules,
  dailyMinutes,
  change,
  fields,
}: Props<Leave> & {
  /** Length of a working day in the work policy beside this one. */
  dailyMinutes?: number
}) {
  // The place in the list being edited; one past the end adds a type.
  const [editing, edit] = useState<number>()
  const types = rules.leaveTypes
  const daily = valid(dailyMinutes, 1) ? dailyMinutes : undefined
  function put(leaveTypes: LeaveType[]) {
    clearNumbered(fields, 'leave.type')
    change({ ...rules, leaveTypes })
    edit(undefined)
  }
  return (
    <div className="biz-stack">
      <Options
        icon={CalendarDays}
        title="허용 단위"
        labels={unitLabels}
        active={rules.enabledUnits}
        invalid={markOf(fields, 'leave.units')}
        choose={(unit) => {
          fields.clear('leave.units')
          change({ ...rules, enabledUnits: toggle(rules.enabledUnits, unit) })
        }}
      />
      <Checkbox
        label="휴가 중복 신청 허용"
        checked={rules.allowOverlap}
        onChange={() => change({ ...rules, allowOverlap: !rules.allowOverlap })}
      />
      <div className="biz-between">
        <h3 className="ma-title">
          <IconTile icon={CalendarDays} size="section" tone="mint" />
          휴가 종류
        </h3>
        <Button variant="secondary" {...fields.field('leave.types')} onClick={() => edit(types.length)}>
          <Plus size={16} />
          종류 추가
        </Button>
      </div>
      {fields.message('leave.types')}
      {types.length > 0 && (
        <div className="biz-list">
          {types.map((type, i) => (
            <Button
              key={type.code}
              variant="ghost"
              className="biz-setting-row"
              {...fields.field(`leave.type.${i}`)}
              onClick={() => edit(i)}
            >
              <IconTile
                icon={type.usesBalance ? CalendarCheck : CalendarDays}
                tone={type.usesBalance ? 'mint' : 'gray'}
              />
              <span className="biz-grow">
                <strong className="biz-list-title">{type.name}</strong>
                <small>{typeSummary(type, daily)}</small>
                {fields.message(`leave.type.${i}`)}
              </span>
              <ChevronRight size={16} />
            </Button>
          ))}
        </div>
      )}
      {editing !== undefined && (
        <LeaveTypeDialog
          saved={types[editing]}
          dailyMinutes={daily}
          apply={(type) => put(types[editing] ? swap(types, editing, type) : [...types, type])}
          remove={() => put(types.filter((_, i) => i !== editing))}
          close={() => edit(undefined)}
        />
      )}
    </div>
  )
}

export function ApprovalFields({
  rules,
  directory,
  change,
  fields,
}: Props<Approval> & { directory: PeopleDirectory }) {
  const { people } = directory
  const { enabledModes, amountRoutes } = rules
  // The route editor points at the step to fix, recomputed from the current rules.
  const stagesMark = (key: string, stages: Stage[]) =>
    fields.has(key)
      ? { ...markOf(fields, key), issue: stageProblem(stages, enabledModes, people) }
      : undefined
  function choose(mode: Schema['ApprovalMode']) {
    fields.clear('approval.modes')
    if (mode === 'amountRoute') clearNumbered(fields, 'approval.route.')
    const modes = toggle(enabledModes, mode)
    const routes =
      mode !== 'amountRoute'
        ? amountRoutes
        : enabledModes.includes(mode)
          ? []
          : [{ minKrw: 0, maxExclusiveKrw: null, stages: [] }]
    change({ ...rules, enabledModes: modes, amountRoutes: routes })
  }
  function remove(index: number) {
    clearNumbered(fields, 'approval.route.')
    const routes = amountRoutes.filter((_, i) => i !== index)
    const last = routes.length - 1
    change({
      ...rules,
      amountRoutes: routes.map((route, i) => ({
        ...route,
        minKrw: i === 0 ? 0 : (routes[i - 1].maxExclusiveKrw ?? 0),
        maxExclusiveKrw: i === last ? null : route.maxExclusiveKrw,
      })),
    })
  }
  function add() {
    clearNumbered(fields, 'approval.route.')
    const routes = amountRoutes.map((route) =>
      route.maxExclusiveKrw === null ? { ...route, maxExclusiveKrw: Number.NaN } : route,
    )
    routes.push({ minKrw: Number.NaN, maxExclusiveKrw: null, stages: [] })
    change({ ...rules, amountRoutes: routes })
  }
  return (
    <div className="biz-stack">
      <Options
        icon={ClipboardCheck}
        title="허용할 결재 방식"
        labels={modeLabels}
        active={enabledModes}
        invalid={markOf(fields, 'approval.modes')}
        choose={choose}
      />
      <div className="biz-stack">
        <h3>휴가 기본 결재선</h3>
        <Checkbox
          label="회사 기본 결재선 지정"
          checked={!!rules.leaveDefaultStages}
          onChange={() => {
            fields.clear('approval.leaveDefault')
            const next = { ...rules }
            if (next.leaveDefaultStages) delete next.leaveDefaultStages
            else next.leaveDefaultStages = []
            change(next)
          }}
        />
        {rules.leaveDefaultStages ? (
          <RouteEditor
            stages={rules.leaveDefaultStages}
            enabled={enabledModes}
            directory={directory}
            people={people}
            invalid={stagesMark('approval.leaveDefault', rules.leaveDefaultStages)}
            onChange={(leaveDefaultStages) => {
              fields.clear('approval.leaveDefault')
              change({ ...rules, leaveDefaultStages })
            }}
          />
        ) : (
          <small>
            {enabledModes.includes('sequential')
              ? '소속 조직장, 휴가 담당자 순으로 추천해요.'
              : '신청자가 직접 결재자를 선택해요.'}
          </small>
        )}
      </div>
      {enabledModes.includes('amountRoute') && (
        <>
          <small>금액 없는 문서와 휴가에는 적용되지 않아요.</small>
          {amountRoutes.map((route, i) => {
            const label = `금액 구간 ${i + 1}`
            return (
              <section key={label} className="biz-inset">
                <div className="biz-between">
                  <h3>
                    {label} ·{' '}
                    {valid(route.minKrw, 0, Number.MAX_SAFE_INTEGER)
                      ? `${route.minKrw.toLocaleString('ko-KR')}원 이상`
                      : '이전 상한 입력 필요'}
                  </h3>
                  {amountRoutes.length > 1 && (
                    <Button size="sm" variant="ghost" onClick={() => remove(i)}>
                      구간 삭제
                    </Button>
                  )}
                </div>
                {route.maxExclusiveKrw !== null ? (
                  <Amount
                    title="상한 미만 (원)"
                    invalid={markOf(fields, `approval.route.${i}.max`)}
                    value={route.maxExclusiveKrw}
                    change={(amount) => {
                      fields.clear(`approval.route.${i}.max`)
                      fields.clear(`approval.route.${i + 1}.max`)
                      change({
                        ...rules,
                        amountRoutes: amountRoutes.map((row, j) =>
                          j === i
                            ? { ...row, maxExclusiveKrw: amount }
                            : j === i + 1
                              ? { ...row, minKrw: amount }
                              : row,
                        ),
                      })
                    }}
                  />
                ) : (
                  <small>상한 없음</small>
                )}
                <RouteEditor
                  directory={directory}
                  people={people}
                  enabled={enabledModes}
                  stages={route.stages}
                  invalid={stagesMark(`approval.route.${i}.stages`, route.stages)}
                  onChange={(stages) => {
                    fields.clear(`approval.route.${i}.stages`)
                    change({ ...rules, amountRoutes: swap(amountRoutes, i, { ...route, stages }) })
                  }}
                />
              </section>
            )
          })}
          <Button variant="secondary" onClick={add}>
            <Plus size={16} />
            금액 구간 추가
          </Button>
        </>
      )}
    </div>
  )
}
