import type { Schema } from '@mingle/contracts'
import { IconTile, Badge, Button, Checkbox, Input, Select } from '@mingle/ui'
import { CalendarDays, Clock3, ClipboardCheck, MapPin, Plus, type LucideIcon } from 'lucide-react'
import { Fragment } from 'react'
import {
  emptyStage,
  type FieldErrors,
  type FieldMark,
  markOf,
  minutes,
  modeLabels,
  type Person,
  Route,
  type Stage,
  StageBuilder,
  stageProblem,
  swap,
  toggle,
  unitLabels,
  workLabels,
} from './business-common'

type Work = Schema['WorkRules']
type Schedule = Schema['Schedule']
type Leave = Schema['LeaveRules']
type LeaveType = Schema['LeaveType']
type Approval = Schema['ApprovalRules']
export type Rules = { work: Work; leave: Leave; approval: Approval }
type Props<T> = { rules: T; change: (rules: T) => void; fields: FieldErrors }
const locationLabels = { office: '사무실', remote: '재택', field: '외근' }
const days = ['월', '화', '수', '목', '금', '토', '일']
const grantLabels = { manual: '수동 부여', periodic: '정기 부여', none: '부여 안 함' }
const blankWindow = () => ({ start: '', end: '', endsNextDay: false })
const valid = (n: number | undefined, min = 0, max = 2147483647) =>
  n !== undefined && Number.isSafeInteger(n) && n >= min && n <= max
const keys = <T extends string>(values: Record<T, string>) => Object.keys(values) as T[]
// The mark each leave type property belongs to, for properties that share one.
const leaveParts: Record<string, string> = {
  fiscalStartMonth: 'fiscal',
  fiscalStartDay: 'fiscal',
  periodBasis: 'fiscal',
  periodGrantMinutes: 'grant',
  grantMode: 'grant',
  carryLimitMinutes: 'carry',
  carryValidDays: 'carryDays',
}

export const initial: Rules = {
  work: {
    workdays: [],
    enabledModes: [],
    enabledLocations: [],
    dailyMinutes: Number.NaN,
    allowOvernight: false,
    schedules: [],
    targetTeamIds: [],
  },
  leave: { enabledUnits: [], allowOverlap: false, leaveTypes: [], targetTeamIds: [] },
  approval: { enabledModes: [], parallelRule: 'all', amountRoutes: [] },
}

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

/** Same rule as the server: letters, digits, underscore and hyphen. */
const codePattern = /^[A-Za-z0-9_-]{1,128}$/
function scheduleIssue(schedule: Schedule, allowOvernight: boolean, dailyMinutes: number) {
  const label = workLabels[schedule.mode]
  if (!schedule.window.start || !schedule.window.end) return `${label} 시작·종료 시각을 입력해 주세요.`
  if (schedule.breaks.some((pause) => !pause.start || !pause.end))
    return '휴게 시작·종료 시각을 입력해 주세요.'
  const value = duration(schedule)
  if (!value) return '휴게 시간을 근무 시간 안에서 서로 겹치지 않게 입력해 주세요.'
  if (schedule.window.endsNextDay && !allowOvernight)
    return '다음 날 퇴근을 허용하거나 근무 종료를 당일로 바꿔 주세요.'
  // An invalid daily length is marked on its own field, so the two are compared only once it is valid.
  if (schedule.mode === 'fixed' && valid(dailyMinutes, 1, 1440) && value !== dailyMinutes)
    return `휴게 제외 ${minutes(value)}을 하루 기준 근무 시간과 같게 맞춰 주세요.`
}
/** Every problem in one policy, keyed by the field to mark. Keys start with the policy kind. */
export function validation(rules: Rules[keyof Rules], people: Person[]) {
  const found: Record<string, string> = {}
  if ('schedules' in rules) {
    if (!rules.workdays.length) found['work.workdays'] = '근무 요일을 하나 이상 선택해 주세요.'
    if (!valid(rules.dailyMinutes, 1, 1440))
      found['work.daily'] = '하루 기준 근무 시간을 1~1,440분 사이로 입력해 주세요. 예) 480'
    if (!rules.enabledLocations.length) found['work.locations'] = '허용 장소를 하나 이상 선택해 주세요.'
    if (!rules.schedules.length) found['work.modes'] = '근무 형태를 하나 이상 선택해 주세요.'
    for (const schedule of rules.schedules) {
      const issue = scheduleIssue(schedule, rules.allowOvernight, rules.dailyMinutes)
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
    rules.leaveTypes.forEach((t, i) => {
      if (!t.name.trim()) found[`leave.${i}.name`] = '휴가 이름을 입력해 주세요.'
      if (!t.code) found[`leave.${i}.code`] = '휴가 코드를 입력해 주세요.'
      else if (!codePattern.test(t.code))
        found[`leave.${i}.code`] = '영문·숫자·밑줄(_)·붙임표(-)로 입력해 주세요. 예) annual_leave'
      else if (rules.leaveTypes.findIndex((other) => other.code === t.code) < i)
        found[`leave.${i}.code`] = '다른 휴가 종류와 겹치지 않는 코드로 입력해 주세요.'
      if (t.periodBasis === 'fiscalYear' && t.fiscalStartMonth == null && t.fiscalStartDay == null)
        found[`leave.${i}.fiscal`] = '회계연도 시작 월·일을 입력해 주세요. 예) 1월 1일'
      else if (
        t.periodBasis === 'fiscalYear' &&
        (!valid(t.fiscalStartMonth, 1, 12) ||
          !t.fiscalStartDay ||
          new Date(Date.UTC(2001, (t.fiscalStartMonth ?? 0) - 1, t.fiscalStartDay)).getUTCDate() !==
            t.fiscalStartDay)
      )
        found[`leave.${i}.fiscal`] = '회계연도 시작일을 실제 있는 월·일로 입력해 주세요. 예) 1월 1일'
      if (t.grantMode === 'periodic' && !valid(t.periodGrantMinutes))
        found[`leave.${i}.grant`] = '기간별 부여 시간을 0 이상의 분 단위 숫자로 입력해 주세요.'
      if (!valid(t.carryLimitMinutes))
        found[`leave.${i}.carry`] = '이월 상한을 0 이상의 분 단위 숫자로 입력해 주세요.'
      else if (t.carryLimitMinutes > 0 && !valid(t.carryValidDays, 1))
        found[`leave.${i}.carryDays`] = '이월 사용 기한을 1일 이상으로 입력해 주세요.'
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
}: {
  title: string
  icon: LucideIcon
  labels: Record<T, string>
  active: T[]
  choose: (value: T) => void
  invalid?: FieldMark
}) {
  return (
    <fieldset className="biz-choices">
      <legend>
        <span className="ma-title">
          <IconTile icon={icon} size="section" tone="mint" />
          {title}
        </span>
      </legend>
      {keys(labels).map((mode, i) => (
        <Checkbox
          {...(i === 0 ? invalid?.field : undefined)}
          key={mode}
          label={labels[mode]}
          checked={active.includes(mode)}
          onChange={() => choose(mode)}
        />
      ))}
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
        <Input
          type="time"
          aria-label={`${title} 시작`}
          value={value.start}
          onChange={(e) => change({ ...value, start: e.target.value })}
          {...invalid?.start}
        />
      </label>
      <label>
        {title} 종료
        <Input
          type="time"
          aria-label={`${title} 종료`}
          value={value.end}
          onChange={(e) => change({ ...value, end: e.target.value })}
          {...invalid?.end}
        />
      </label>
      <Checkbox
        label="다음 날 종료"
        checked={value.endsNextDay}
        onChange={() => change({ ...value, endsNextDay: !value.endsNextDay })}
      />
    </div>
  )
}
export function WorkFields({ rules, change, fields }: Props<Work>) {
  function choose(mode: Schedule['mode']) {
    fields.clear('work.modes')
    const enabledModes = toggle(rules.enabledModes, mode)
    const schedules = enabledModes.includes(mode)
      ? [...rules.schedules, { mode, window: blankWindow(), breaks: [] }]
      : rules.schedules.filter((s) => s.mode !== mode)
    change({ ...rules, enabledModes, schedules })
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
        {days.map((day, i) => (
          <Checkbox
            {...(i === 0 ? fields.field('work.workdays') : undefined)}
            key={day}
            label={`${day}요일`}
            checked={rules.workdays.includes(i + 1)}
            onChange={() => {
              fields.clear('work.workdays')
              change({ ...rules, workdays: toggle(rules.workdays, i + 1).sort() })
            }}
          />
        ))}
        {fields.message('work.workdays')}
      </fieldset>
      <div className="biz-columns">
        <Amount
          title="하루 기준 근무 시간 (분)"
          invalid={markOf(fields, 'work.daily')}
          value={rules.dailyMinutes}
          change={(dailyMinutes) => change({ ...rules, dailyMinutes })}
        />
        <Checkbox
          label="다음 날 퇴근 허용"
          checked={rules.allowOvernight}
          onChange={() => change({ ...rules, allowOvernight: !rules.allowOvernight })}
        />
      </div>
      <Options
        icon={MapPin}
        title="허용 장소"
        labels={locationLabels}
        active={rules.enabledLocations}
        invalid={markOf(fields, 'work.locations')}
        choose={(mode) => {
          fields.clear('work.locations')
          change({ ...rules, enabledLocations: toggle(rules.enabledLocations, mode) })
        }}
      />
      <Options
        icon={Clock3}
        title="근무 형태"
        labels={workLabels}
        active={rules.enabledModes}
        invalid={markOf(fields, 'work.modes')}
        choose={choose}
      />
      {rules.schedules.map((schedule, i) => {
        const key = `work.schedule.${schedule.mode}`
        const flex = `work.flex.${schedule.mode}`
        const update = (patch: Partial<Schedule>) => {
          fields.clear('flexStartFrom' in patch || 'flexStartTo' in patch ? flex : key)
          change({ ...rules, schedules: swap(rules.schedules, i, { ...schedule, ...patch }) })
        }
        const amount = duration(schedule)
        // The schedule is checked as a whole. Mark the empty times the message asks for, otherwise the start.
        const mark = fields.field(key)
        const windowEmpty = !schedule.window.start || !schedule.window.end
        const breakEmpty = schedule.breaks.some((p) => !p.start || !p.end)
        // The reason sits under the row it marks: the first empty break when only breaks are empty.
        const reasonAt =
          !windowEmpty && breakEmpty ? schedule.breaks.findIndex((p) => !p.start || !p.end) : -1
        const at = (index: number) => {
          if (!fields.has(key)) return undefined
          const item = index < 0 ? schedule.window : schedule.breaks[index]
          const blame = index < 0 ? windowEmpty || !breakEmpty : !windowEmpty && breakEmpty
          if (!blame) return undefined
          if (index < 0 && !windowEmpty) return { start: mark }
          return { start: item.start ? undefined : mark, end: item.end ? undefined : mark }
        }
        return (
          <section className="biz-inset" key={schedule.mode}>
            <div className="biz-between">
              <h3>{workLabels[schedule.mode]}</h3>
              {amount ? (
                <Badge tone="neutral">휴게 제외 {minutes(amount)}</Badge>
              ) : (
                <Badge tone="warning">시간표 확인 필요</Badge>
              )}
            </div>
            <WindowFields
              title="근무"
              value={schedule.window}
              change={(window) => update({ window })}
              invalid={at(-1)}
            />
            {reasonAt < 0 && fields.message(key)}
            {schedule.mode === 'flexible' && (
              <div className="biz-columns">
                <label>
                  가장 이른 출근
                  <Input
                    type="time"
                    value={schedule.flexStartFrom ?? ''}
                    onChange={(e) => update({ flexStartFrom: e.target.value })}
                    {...fields.field(flex)}
                  />
                  {fields.message(flex)}
                </label>
                <label>
                  가장 늦은 출근
                  <Input
                    type="time"
                    value={schedule.flexStartTo ?? ''}
                    onChange={(e) => update({ flexStartTo: e.target.value })}
                  />
                </label>
              </div>
            )}
            {schedule.breaks.map((pause, index) => {
              const title = `휴게 ${index + 1}`
              return (
                <Fragment key={title}>
                  <div className="biz-between">
                    <WindowFields
                      title={title}
                      value={pause}
                      change={(value) => update({ breaks: swap(schedule.breaks, index, value) })}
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

function LeaveTypeFields({
  type,
  update,
  mark,
}: {
  type: LeaveType
  update: (input: Partial<LeaveType>) => void
  mark: (part: string) => FieldMark
}) {
  const fiscal = type.periodBasis === 'fiscalYear'
  const name = mark('name')
  const code = mark('code')
  return (
    <>
      <div className="biz-columns">
        <label>
          휴가 이름
          <Input value={type.name} onChange={(e) => update({ name: e.target.value })} {...name.field} />
          {name.message}
        </label>
        <label>
          휴가 코드
          <Input
            maxLength={128}
            value={type.code}
            onChange={(e) => update({ code: e.target.value })}
            {...code.field}
          />
          {code.message}
        </label>
      </div>
      <div className="biz-inline">
        <Checkbox label="유급 휴가" checked={type.paid} onChange={() => update({ paid: !type.paid })} />
        <Checkbox
          label="잔액 차감"
          checked={type.usesBalance}
          onChange={() =>
            update({
              usesBalance: !type.usesBalance,
              grantMode: type.usesBalance ? 'none' : 'manual',
              periodGrantMinutes: undefined,
              carryLimitMinutes: 0,
              carryValidDays: undefined,
            })
          }
        />
      </div>
      <div className="biz-columns">
        <label>
          사용 기간 기준
          <Select
            value={type.periodBasis}
            onChange={(e) =>
              update({
                periodBasis: e.target.value as LeaveType['periodBasis'],
                fiscalStartDay: undefined,
                fiscalStartMonth: undefined,
              })
            }
          >
            <option value="hireDate">입사일</option>
            <option value="fiscalYear">회계연도</option>
          </Select>
        </label>
        {fiscal && (
          <>
            <Amount
              title="시작 월"
              invalid={mark('fiscal')}
              value={type.fiscalStartMonth}
              change={(fiscalStartMonth) => update({ fiscalStartMonth })}
            />
            <Amount
              title="시작 일"
              value={type.fiscalStartDay}
              change={(fiscalStartDay) => update({ fiscalStartDay })}
            />
          </>
        )}
      </div>
      {type.usesBalance && (
        <>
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
                <option value="manual">수동 부여</option>
                <option value="periodic">정기 부여</option>
              </Select>
            </label>
            {type.grantMode === 'periodic' && (
              <Amount
                title="기간별 부여 (분)"
                invalid={mark('grant')}
                value={type.periodGrantMinutes}
                change={(periodGrantMinutes) => update({ periodGrantMinutes })}
              />
            )}
          </div>
          <div className="biz-columns">
            <Amount
              title="이월 상한 (분)"
              invalid={mark('carry')}
              value={type.carryLimitMinutes}
              change={(n) =>
                update({ carryLimitMinutes: n, carryValidDays: n > 0 ? type.carryValidDays : undefined })
              }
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
          <small>이월을 허용하지 않으려면 0분을 입력하세요.</small>
        </>
      )}
    </>
  )
}

export function LeaveFields({ rules, change, fields }: Props<Leave>) {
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
        label="같은 시간에 여러 휴가 신청 허용"
        checked={rules.allowOverlap}
        onChange={() => change({ ...rules, allowOverlap: !rules.allowOverlap })}
      />
      <p className="biz-muted">
        휴가 코드를 바꾸면 기존 잔액이 연결되지 않습니다. 사용 중인 코드는 유지하세요.
      </p>
      {rules.leaveTypes.map((type, i) => {
        const title = `휴가 종류 ${i + 1}`
        return (
          <section key={title} className="biz-inset">
            <div className="biz-between">
              <h3>{title}</h3>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  clearNumbered(fields, 'leave.')
                  change({ ...rules, leaveTypes: rules.leaveTypes.filter((t) => t !== type) })
                }}
              >
                종류 삭제
              </Button>
            </div>
            <LeaveTypeFields
              type={type}
              mark={(part) => markOf(fields, `leave.${i}.${part}`)}
              update={(patch) => {
                for (const part of Object.keys(patch)) fields.clear(`leave.${i}.${leaveParts[part] ?? part}`)
                change({ ...rules, leaveTypes: swap(rules.leaveTypes, i, { ...type, ...patch }) })
              }}
            />
          </section>
        )
      })}
      <Button
        variant="secondary"
        {...fields.field('leave.types')}
        onClick={() => {
          fields.clear('leave.types')
          change({
            ...rules,
            leaveTypes: [
              ...rules.leaveTypes,
              {
                name: '',
                code: '',
                periodBasis: 'fiscalYear',
                usesBalance: false,
                paid: false,
                grantMode: 'none',
                carryLimitMinutes: 0,
              },
            ],
          })
        }}
      >
        <Plus size={16} />
        휴가 종류 추가
      </Button>
      {fields.message('leave.types')}
    </div>
  )
}

export function ApprovalFields({ rules, people, change, fields }: Props<Approval> & { people: Person[] }) {
  const { enabledModes, amountRoutes } = rules
  // The stage builder points at the stage and control to fix, recomputed from the current rules.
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
          : [{ minKrw: 0, maxExclusiveKrw: null, stages: [emptyStage(modes)] }]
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
    routes.push({ minKrw: Number.NaN, maxExclusiveKrw: null, stages: [emptyStage(enabledModes)] })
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
      {enabledModes.includes('parallel') && (
        <small>병렬 합의는 결재자 2명 이상이 모두 승인해야 합니다. 한 명이라도 반려하면 종료됩니다.</small>
      )}
      <div className="biz-stack">
        <h3>휴가 기본 결재선</h3>
        <Checkbox
          label="회사 기본 결재선 지정"
          checked={!!rules.leaveDefaultStages}
          onChange={() => {
            fields.clear('approval.leaveDefault')
            const next = { ...rules }
            if (next.leaveDefaultStages) delete next.leaveDefaultStages
            else next.leaveDefaultStages = [emptyStage(enabledModes)]
            change(next)
          }}
        />
        {rules.leaveDefaultStages ? (
          <>
            <small>신청자가 상신 전에 변경할 수 있습니다. 본인이 포함된 경우 직접 선택합니다.</small>
            <StageBuilder
              stages={rules.leaveDefaultStages}
              enabled={enabledModes}
              people={people}
              invalid={stagesMark('approval.leaveDefault', rules.leaveDefaultStages)}
              onChange={(leaveDefaultStages) => {
                fields.clear('approval.leaveDefault')
                change({ ...rules, leaveDefaultStages })
              }}
            />
          </>
        ) : (
          <small>
            {enabledModes.includes('sequential')
              ? '소속 팀장, 휴가 담당자 순으로 한 명만 추천합니다. 후보가 여러 명이면 신청자가 직접 선택합니다.'
              : '신청자가 직접 결재자를 선택합니다.'}
          </small>
        )}
      </div>
      {enabledModes.includes('amountRoute') && (
        <>
          <small>
            0원부터 빈 구간 없이 설정하세요. 상한액은 다음 구간에 포함됩니다. 금액 없는 문서와 휴가는
            제외됩니다.
          </small>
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
                <StageBuilder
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

export function Summary({ rules, people }: { rules: Rules[keyof Rules] | null; people: Person[] }) {
  if (!rules) return <p>미설정</p>
  if ('schedules' in rules)
    return (
      <>
        <p>
          {rules.workdays.map((d) => days[d - 1]).join('·')} · {rules.dailyMinutes}분 ·{' '}
          {rules.allowOvernight ? '익일 퇴근 허용' : '당일 퇴근'}
        </p>
        <p>{rules.enabledLocations.map((mode) => locationLabels[mode]).join(' · ')}</p>
        {rules.schedules.map((s) => (
          <p key={s.mode}>
            {workLabels[s.mode]} · {s.window.start} – {s.window.endsNextDay ? '익일 ' : ''}
            {s.window.end}
            {s.mode === 'flexible' && ` · 출근 ${s.flexStartFrom} – ${s.flexStartTo}`}
            {s.breaks.map((b, i) => (
              <span key={b.start + (i + 1)}>
                {' '}
                · 휴게 {b.start} – {b.endsNextDay ? '익일 ' : ''}
                {b.end}
              </span>
            ))}
          </p>
        ))}
      </>
    )
  if ('leaveTypes' in rules)
    return (
      <>
        <p>
          {rules.enabledUnits.map((unit) => unitLabels[unit]).join(' · ')} ·{' '}
          {rules.allowOverlap ? '기간 중복 허용' : '중복 불가'}
        </p>
        {rules.leaveTypes.map((t) => (
          <p key={t.code}>
            <b>
              {t.name} ({t.code})
            </b>{' '}
            · {t.paid ? '유급' : '무급'} · {grantLabels[t.grantMode]}
            {t.grantMode === 'periodic' && ` ${t.periodGrantMinutes}분`} ·{' '}
            {t.periodBasis === 'hireDate'
              ? '입사일 기준'
              : `${t.fiscalStartMonth}월 ${t.fiscalStartDay}일 기준`}
            {t.usesBalance
              ? t.carryLimitMinutes
                ? ` · 이월 ${t.carryLimitMinutes}분, ${t.carryValidDays}일 이내`
                : ' · 이월 불가'
              : ' · 잔액 차감 없음'}
          </p>
        ))}
      </>
    )
  return (
    <>
      <p>{rules.enabledModes.map((mode) => modeLabels[mode]).join(' · ')}</p>
      {rules.leaveDefaultStages && (
        <div>
          <b>휴가 기본 결재선</b>
          <Route people={people} stages={rules.leaveDefaultStages} />
        </div>
      )}
      {rules.amountRoutes.map((route) => (
        <div key={route.minKrw}>
          <b>
            {route.minKrw.toLocaleString('ko-KR')}원 이상 ·{' '}
            {route.maxExclusiveKrw === null
              ? '상한 없음'
              : `${route.maxExclusiveKrw.toLocaleString('ko-KR')}원 미만`}
          </b>
          <Route people={people} stages={route.stages} />
        </div>
      ))}
    </>
  )
}
