import type { Schema } from '@mingle/contracts'
import { IconTile, Badge, Button, Checkbox, Input, Select } from '@mingle/ui'
import { CalendarDays, Clock3, ClipboardCheck, MapPin, Plus, type LucideIcon } from 'lucide-react'
import {
  emptyStage,
  minutes,
  modeLabels,
  type Person,
  Route,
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
type Props<T> = { rules: T; change: (rules: T) => void }
const locationLabels = { office: '사무실', remote: '재택', field: '외근' }
const days = ['월', '화', '수', '목', '금', '토', '일']
const grantLabels = { manual: '수동 부여', periodic: '정기 부여', none: '부여 안 함' }
const blankWindow = () => ({ start: '', end: '', endsNextDay: false })
const valid = (n: number | undefined, min = 0, max = 2147483647) =>
  n !== undefined && Number.isSafeInteger(n) && n >= min && n <= max
const keys = <T extends string>(values: Record<T, string>) => Object.keys(values) as T[]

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

export function validation(rules: Rules[keyof Rules], people: Person[]) {
  if ('schedules' in rules) {
    if (!rules.workdays.length || !rules.enabledLocations.length || !rules.schedules.length)
      return '근무 요일, 허용 장소와 근무 형태를 하나 이상 지정하세요.'
    if (!valid(rules.dailyMinutes, 1, 1440)) return '하루 기준 근무 시간을 1~1,440분으로 입력하세요.'
    for (const schedule of rules.schedules) {
      const value = duration(schedule)
      if (!value) return `${workLabels[schedule.mode]} 시간표와 휴게 시간이 겹치거나 범위를 벗어났어요.`
      if (schedule.window.endsNextDay && !rules.allowOvernight)
        return '다음 날 퇴근을 허용하거나 시간표를 수정하세요.'
      if (schedule.mode === 'fixed' && value !== rules.dailyMinutes)
        return '고정 근무의 휴게 제외 시간과 하루 기준 시간이 달라요.'
      if (
        schedule.mode === 'flexible' &&
        (!schedule.flexStartFrom || !schedule.flexStartTo || schedule.flexStartFrom > schedule.flexStartTo)
      )
        return '유연근무 출근 가능 구간을 확인하세요.'
    }
  } else if ('leaveTypes' in rules) {
    if (!rules.enabledUnits.length || !rules.leaveTypes.length)
      return '휴가 단위와 종류를 하나 이상 선택하세요.'
    if (new Set(rules.leaveTypes.map((t) => t.code)).size !== rules.leaveTypes.length)
      return '휴가 코드는 중복될 수 없어요.'
    for (const t of rules.leaveTypes) {
      if (!t.name.trim() || !/^[A-Za-z0-9_-]{1,128}$/.test(t.code))
        return '휴가 이름과 코드를 입력하세요. 코드에는 영문·숫자·밑줄·붙임표만 사용할 수 있어요.'
      if (
        t.periodBasis === 'fiscalYear' &&
        (!valid(t.fiscalStartMonth, 1, 12) ||
          !t.fiscalStartDay ||
          new Date(Date.UTC(2001, (t.fiscalStartMonth ?? 0) - 1, t.fiscalStartDay)).getUTCDate() !==
            t.fiscalStartDay)
      )
        return `${t.name}의 회계연도 시작일을 확인하세요.`
      if (t.grantMode === 'periodic' && !valid(t.periodGrantMinutes))
        return `${t.name}의 기간별 부여 시간을 입력하세요.`
      if (!valid(t.carryLimitMinutes) || (t.carryLimitMinutes > 0 && !valid(t.carryValidDays, 1)))
        return `${t.name}의 이월 상한과 사용 기한을 확인하세요.`
    }
  } else {
    if (!rules.enabledModes.some((mode) => mode === 'sequential' || mode === 'parallel'))
      return '순차 결재 또는 병렬 합의를 허용하세요.'
    if (rules.leaveDefaultStages) {
      const msg = stageProblem(rules.leaveDefaultStages, rules.enabledModes, people)
      if (msg) return '휴가 기본 결재선 · ' + msg
    }
    let boundary: number | null = 0
    for (const route of rules.amountRoutes) {
      if (
        route.minKrw !== boundary ||
        (route.maxExclusiveKrw !== null &&
          !valid(route.maxExclusiveKrw, route.minKrw + 1, Number.MAX_SAFE_INTEGER))
      )
        return '금액 구간의 상한은 하한보다 큰 원 단위 금액이어야 해요.'
      const message = stageProblem(route.stages, rules.enabledModes, people)
      if (message) return message
      boundary = route.maxExclusiveKrw
    }
  }
}

function Options<T extends string>({
  icon,
  title,
  labels,
  active,
  choose,
}: {
  title: string
  icon: LucideIcon
  labels: Record<T, string>
  active: T[]
  choose: (value: T) => void
}) {
  return (
    <fieldset className="biz-choices">
      <legend>
        <span className="ma-title">
          <IconTile icon={icon} size="section" tone="mint" />
          {title}
        </span>
      </legend>
      {keys(labels).map((mode) => (
        <Checkbox
          key={mode}
          label={labels[mode]}
          checked={active.includes(mode)}
          onChange={() => choose(mode)}
        />
      ))}
    </fieldset>
  )
}

function Amount({
  title,
  value,
  change,
  min = 0,
  max = 2147483647,
}: {
  title: string
  value?: number
  change: (amount: number) => void
  min?: number
  max?: number
}) {
  return (
    <label>
      {title}
      <Input
        aria-label={title}
        type="number"
        value={Number.isFinite(value) ? value : ''}
        required
        min={min}
        max={max}
        onChange={(e) => change(e.currentTarget.valueAsNumber)}
      />
    </label>
  )
}
function WindowFields({
  title,
  value,
  change,
}: {
  title: string
  value: Schedule['window']
  change: (item: Schedule['window']) => void
}) {
  return (
    <div className="biz-columns">
      <label>
        {title} 시작
        <Input
          type="time"
          aria-label={`${title} 시작`}
          required
          value={value.start}
          onChange={(e) => change({ ...value, start: e.target.value })}
        />
      </label>
      <label>
        {title} 종료
        <Input
          type="time"
          aria-label={`${title} 종료`}
          required
          value={value.end}
          onChange={(e) => change({ ...value, end: e.target.value })}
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
export function WorkFields({ rules, change }: Props<Work>) {
  function choose(mode: Schedule['mode']) {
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
            key={day}
            label={`${day}요일`}
            checked={rules.workdays.includes(i + 1)}
            onChange={() => change({ ...rules, workdays: toggle(rules.workdays, i + 1).sort() })}
          />
        ))}
      </fieldset>
      <div className="biz-columns">
        <Amount
          title="하루 기준 근무 시간 (분)"
          min={1}
          max={1440}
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
        choose={(mode) => change({ ...rules, enabledLocations: toggle(rules.enabledLocations, mode) })}
      />
      <Options
        icon={Clock3}
        title="근무 형태"
        labels={workLabels}
        active={rules.enabledModes}
        choose={choose}
      />
      {rules.schedules.map((schedule, i) => {
        const update = (patch: Partial<Schedule>) =>
          change({ ...rules, schedules: swap(rules.schedules, i, { ...schedule, ...patch }) })
        const amount = duration(schedule)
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
            <WindowFields title="근무" value={schedule.window} change={(window) => update({ window })} />
            {schedule.mode === 'flexible' && (
              <div className="biz-columns">
                <label>
                  가장 이른 출근
                  <Input
                    type="time"
                    value={schedule.flexStartFrom ?? ''}
                    required
                    onChange={(e) => update({ flexStartFrom: e.target.value })}
                  />
                </label>
                <label>
                  가장 늦은 출근
                  <Input
                    type="time"
                    value={schedule.flexStartTo ?? ''}
                    required
                    onChange={(e) => update({ flexStartTo: e.target.value })}
                  />
                </label>
              </div>
            )}
            {schedule.breaks.map((pause, index) => {
              const title = `휴게 ${index + 1}`
              return (
                <div className="biz-between" key={title}>
                  <WindowFields
                    title={title}
                    value={pause}
                    change={(value) => update({ breaks: swap(schedule.breaks, index, value) })}
                  />
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => update({ breaks: schedule.breaks.filter((p) => p !== pause) })}
                  >
                    {title} 삭제
                  </Button>
                </div>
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

function LeaveTypeFields({ type, update }: { type: LeaveType; update: (input: Partial<LeaveType>) => void }) {
  const fiscal = type.periodBasis === 'fiscalYear'
  return (
    <>
      <div className="biz-columns">
        <label>
          휴가 이름
          <Input required value={type.name} onChange={(e) => update({ name: e.target.value })} />
        </label>
        <label>
          휴가 코드
          <Input
            required
            pattern="[A-Za-z0-9_\-]+"
            maxLength={128}
            value={type.code}
            onChange={(e) => update({ code: e.target.value })}
          />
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
              min={1}
              max={12}
              value={type.fiscalStartMonth}
              change={(fiscalStartMonth) => update({ fiscalStartMonth })}
            />
            <Amount
              title="시작 일"
              min={1}
              max={31}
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
                value={type.periodGrantMinutes}
                change={(periodGrantMinutes) => update({ periodGrantMinutes })}
              />
            )}
          </div>
          <div className="biz-columns">
            <Amount
              title="이월 상한 (분)"
              value={type.carryLimitMinutes}
              change={(n) =>
                update({ carryLimitMinutes: n, carryValidDays: n > 0 ? type.carryValidDays : undefined })
              }
            />
            {type.carryLimitMinutes > 0 && (
              <Amount
                min={1}
                title="이월 사용 기한 (일)"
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

export function LeaveFields({ rules, change }: Props<Leave>) {
  return (
    <div className="biz-stack">
      <Options
        icon={CalendarDays}
        title="허용 단위"
        labels={unitLabels}
        active={rules.enabledUnits}
        choose={(unit) => change({ ...rules, enabledUnits: toggle(rules.enabledUnits, unit) })}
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
                onClick={() => change({ ...rules, leaveTypes: rules.leaveTypes.filter((t) => t !== type) })}
              >
                종류 삭제
              </Button>
            </div>
            <LeaveTypeFields
              type={type}
              update={(patch) =>
                change({ ...rules, leaveTypes: swap(rules.leaveTypes, i, { ...type, ...patch }) })
              }
            />
          </section>
        )
      })}
      <Button
        variant="secondary"
        onClick={() =>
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
        }
      >
        <Plus size={16} />
        휴가 종류 추가
      </Button>
    </div>
  )
}

export function ApprovalFields({ rules, people, change }: Props<Approval> & { people: Person[] }) {
  const { enabledModes, amountRoutes } = rules
  function choose(mode: Schema['ApprovalMode']) {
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
              onChange={(leaveDefaultStages) => change({ ...rules, leaveDefaultStages })}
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
                    min={1}
                    max={Number.MAX_SAFE_INTEGER}
                    value={route.maxExclusiveKrw}
                    change={(amount) =>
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
                    }
                  />
                ) : (
                  <small>상한 없음</small>
                )}
                <StageBuilder
                  people={people}
                  enabled={enabledModes}
                  stages={route.stages}
                  onChange={(stages) =>
                    change({ ...rules, amountRoutes: swap(amountRoutes, i, { ...route, stages }) })
                  }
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
