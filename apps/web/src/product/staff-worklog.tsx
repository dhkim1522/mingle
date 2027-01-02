import type { Schema } from '@mingle/contracts'
import { Badge, Button, EmptyState, Input, SearchField, Select, Tabs } from '@mingle/ui'
import { ArrowDown, ArrowUp, Clock3, Search, UsersRound } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { minutes as duration, leaveAmount } from './business-labels'
import { alertFor, Loading, StatusBadge, useLoad, useNarrow, useReturnRefresh } from './controls'
import { ListEnd } from './list-end'
import { FilterChips, ListFilters, optionFilter } from './list-filters'
import { MemberAvatar } from './photos'
import type { StaffProps } from './staff-common'
import type { StatusName } from './status-tones'
import { dayAt, dayLabel, monthAt, todayIn, wallClock } from './workspace-data'
import './staff-worklog.css'

type Totals = Schema['WorkLogTotals']
type Day = Schema['WorkLogDay']
const states: [Schema['WorkLogState'], StatusName][] = [
  ['late', '지각'],
  ['leftEarly', '조퇴'],
  ['absent', '결근'],
  ['overtime', '연장근무'],
  ['leave', '휴가'],
]
const periods = ['이번 달', '지난달', '이번 주', '지난주', '직접 선택'] as const
type Period = (typeof periods)[number]
/** As many days as the server looks at once. */
const longest = 92

/** The first and the last day of a period. Weeks run from Monday to Sunday. */
function rangeOf(period: Exclude<Period, '직접 선택'>, today: string) {
  if (period === '이번 달' || period === '지난달') {
    const from = monthAt(today, period === '이번 달' ? 0 : -1)
    return { from, until: dayAt(monthAt(from, 1), -1) }
  }
  const monday = dayAt(today, -((new Date(today).getUTCDay() + 6) % 7))
  const from = period === '이번 주' ? monday : dayAt(monday, -7)
  return { from, until: dayAt(from, 6) }
}
function wrong({ from, until }: { from: string; until: string }) {
  if (!from || !until) return '시작일과 종료일을 모두 선택해 주세요.'
  if (until < from) return '종료일은 시작일과 같거나 이후로 선택해 주세요.'
  return dayAt(from, longest - 1) < until ? '기간을 3개월 이내로 선택해 주세요.' : ''
}
const count = (value: number, unit = '회') => (value ? value + unit : '-')

type Teams = { id: string; name: string }[]
export function WorkLog({ client, session, teams }: StaffProps & { teams: Teams }) {
  const zone = session.timeZone
  const [view, setView] = useState('사람별')
  const [period, pickPeriod] = useState<Period>('이번 달')
  const [chosen, choose] = useState({ from: '', until: '' })
  const [typed, type] = useState('')
  const [query, search] = useState('')
  // Someone opened from the list, so that others with the same name stay out.
  const [person, open] = useState('')
  const [team, pickTeam] = useState('')
  const [state, pickState] = useState('')
  const [order, sort] = useState<Order>(byName)
  const panel = useRef<HTMLElement>(null)
  useEffect(() => {
    const timer = window.setTimeout(() => search(typed.trim().slice(0, 100)), 260)
    return () => window.clearTimeout(timer)
  }, [typed])
  const range = period === '직접 선택' ? chosen : rangeOf(period, todayIn(zone))
  const problem = wrong(range)
  const params = new URLSearchParams(
    Object.entries({
      from: range.from,
      to: problem ? '' : dayAt(range.until, 1),
      teamId: team,
      state,
      ...(person ? { memberId: person } : { q: query }),
    }).filter(([, value]) => value),
  ).toString()
  const filtered = !!(team || state || person || query)
  const narrow = useNarrow()
  const filters = [
    optionFilter({
      label: '조직',
      value: team,
      options: [{ value: '', name: '모든 조직' }, ...teams.map(({ id, name }) => ({ value: id, name }))],
      onChange: pickTeam,
    }),
    optionFilter({
      label: '상태',
      value: state,
      options: [
        { value: '', name: '모든 상태' },
        ...states.map(([value, name]) => ({ value, name, status: name })),
      ],
      onChange: pickState,
    }),
  ]
  return (
    <section className="staff-panel worklog" aria-label="근무 조회" ref={panel} tabIndex={-1}>
      <div className="worklog-find">
        <Tabs label="보기" items={['사람별', '날짜별']} active={view} onChange={setView} />
        <Select
          compact
          aria-label="기간"
          value={period}
          onChange={(e) => {
            if (e.target.value === '직접 선택') choose(range)
            pickPeriod(e.target.value as Period)
          }}
        >
          {periods.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </Select>
        {period === '직접 선택' && (
          <div className="worklog-range">
            <Input
              type="date"
              aria-label="시작일"
              value={chosen.from}
              onChange={(e) => choose({ ...chosen, from: e.target.value })}
            />
            ~
            <Input
              type="date"
              aria-label="종료일"
              value={chosen.until}
              onChange={(e) => choose({ ...chosen, until: e.target.value })}
            />
          </div>
        )}
        {!narrow && <ListFilters filters={filters} />}
        <SearchField
          label="구성원 검색"
          placeholder="이름 검색"
          value={typed}
          onChange={(e) => {
            type(e.target.value)
            open('')
          }}
        />
        {narrow && <ListFilters filters={filters} />}
      </div>
      <FilterChips filters={filters} />
      {problem ? (
        alertFor(problem)
      ) : view === '사람별' ? (
        <People
          client={client}
          params={params}
          filtered={filtered}
          order={order}
          sort={sort}
          open={({ memberId, displayName }) => {
            type(displayName)
            open(memberId)
            setView('날짜별')
            panel.current?.focus({ preventScroll: true })
          }}
        />
      ) : (
        <Days client={client} params={params} filtered={filtered} zone={zone} />
      )}
    </section>
  )
}

type Row = Schema['WorkLogPerson']
const columns: { name: string; of?: (row: Row) => number }[] = [
  { name: '이름' },
  { name: '근무 시간', of: (row) => row.workedMinutes },
  { name: '연장근무', of: (row) => row.overtimeMinutes },
  { name: '지각', of: (row) => row.late },
  { name: '조퇴', of: (row) => row.leftEarly },
  { name: '결근', of: (row) => row.absent },
  { name: '휴가', of: (row) => row.leaveMinutes },
]
type Order = { column: string; down: boolean }
/** The order the server sends. People who are equal in another column stay in it. */
const byName: Order = { column: '이름', down: false }
function sorted(people: Row[], { column, down }: Order) {
  const of = columns.find(({ name }) => name === column)?.of
  if (!of) return down ? people.toReversed() : people
  return people.toSorted((a, b) => (down ? of(b) - of(a) : of(a) - of(b)))
}

type ListProps = { client: StaffProps['client']; params: string; filtered: boolean }
const cells = (s: Totals) => (
  <>
    <td data-label="근무 시간">{duration(s.workedMinutes)}</td>
    <td data-label="연장근무" className={s.overtimeMinutes ? undefined : 'worklog-none'}>
      {s.overtimeMinutes ? duration(s.overtimeMinutes) : '-'}
    </td>
    <td data-label="지각" className={s.late ? undefined : 'worklog-none'}>
      {count(s.late)}
    </td>
    <td data-label="조퇴" className={s.leftEarly ? undefined : 'worklog-none'}>
      {count(s.leftEarly)}
    </td>
    <td data-label="결근" className={s.absent ? undefined : 'worklog-none'}>
      {count(s.absent)}
    </td>
    <td data-label="휴가" className={s.leaveMinutes ? undefined : 'worklog-none'}>
      {s.leaveMinutes ? leaveAmount(s.leaveMinutes, s.dailyMinutes) : '-'}
    </td>
  </>
)

function People({
  client,
  params,
  filtered,
  order,
  sort,
  open,
}: ListProps & { order: Order; sort: (order: Order) => void; open: (row: Row) => void }) {
  const narrow = useNarrow()
  const { data, error, reload } = useLoad(
    useCallback(
      (signal: AbortSignal) => client.request<Schema['WorkLog']>(`/hr/attendance?${params}`, { signal }),
      [client, params],
    ),
    { keepOnReload: true, keepOnError: true },
  )
  useReturnRefresh(reload)
  if (!data) return <Loading error={error} reload={reload} />
  if (!data.people.length)
    return (
      <EmptyState
        icon={filtered ? Search : UsersRound}
        title={filtered ? '검색 결과가 없어요' : '담당 구성원이 없어요'}
      />
    )
  return (
    <table>
      <thead>
        <tr>
          {columns.map(({ name, of }) => {
            const { down } = order
            const chosen = !narrow && order.column === name && (down || name !== byName.column)
            return (
              <th key={name} scope="col" aria-sort={chosen ? (down ? 'descending' : 'ascending') : undefined}>
                {narrow ? (
                  name
                ) : (
                  // Numbers start from the largest: who worked most, who was late most often.
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => sort({ column: name, down: order.column === name ? !down : !!of })}
                  >
                    {name}
                    {chosen &&
                      (down ? <ArrowDown size={14} aria-hidden /> : <ArrowUp size={14} aria-hidden />)}
                  </Button>
                )}
              </th>
            )
          })}
        </tr>
      </thead>
      <tbody>
        <tr className="worklog-total">
          <th scope="row">
            합계 <Badge>{data.people.length}명</Badge>
          </th>
          {cells(data.total)}
        </tr>
        {(narrow ? data.people : sorted(data.people, order)).map((row) => (
          <tr key={row.memberId}>
            <th scope="row">
              <Button variant="ghost" onClick={() => open(row)}>
                <MemberAvatar memberId={row.memberId} name={row.displayName} />
                <span>
                  <strong>{row.displayName}</strong>
                  <small>{row.teamName}</small>
                </span>
              </Button>
            </th>
            {cells(row)}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

type Page = Schema['WorkLogDays']
function Days({ client, params, filtered, zone }: ListProps & { zone: string }) {
  const path = `/hr/attendance/days?${params}&limit=100`
  const { data, error, reload } = useLoad(
    useCallback((signal: AbortSignal) => client.request<Page>(path, { signal }), [client, path]),
    { keepOnReload: true, keepOnError: true },
  )
  // The pages after the first belong to the first page they were asked for with.
  const [later, add] = useState<{
    of: Page
    items: Day[]
    cursor: string | null
    busy?: boolean
    error?: boolean
  }>()
  useReturnRefresh(reload)
  if (!data) return <Loading error={error} reload={reload} />
  if (!data.items.length)
    return (
      <EmptyState
        icon={filtered ? Search : Clock3}
        title={filtered ? '검색 결과가 없어요' : '근무 기록이 없어요'}
      />
    )
  const rest = later?.of === data ? later : { of: data, items: [], cursor: data.nextCursor }
  const { cursor } = rest
  async function more() {
    if (!data || !cursor) return
    const set = (next: typeof rest) => add((now) => (now?.of === data ? next : now))
    add({ ...rest, busy: true, error: false })
    try {
      const page = await client.request<Page>(`${path}&cursor=${encodeURIComponent(cursor)}`)
      set({ of: data, items: [...rest.items, ...page.items], cursor: page.nextCursor })
    } catch {
      set({ ...rest, busy: false, error: true })
    }
  }
  const { total } = data
  const seen = new Map<string, number>()
  return (
    <>
      <table className="worklog-days">
        <thead>
          <tr>
            {['날짜', '이름', '출근', '퇴근', '근무 시간', '연장근무', '상태'].map((name) => (
              <th key={name} scope="col">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr className="worklog-total">
            <th scope="row">합계</th>
            <td />
            <td />
            <td />
            <td data-label="근무 시간">{duration(total.workedMinutes)}</td>
            <td data-label="연장근무">{total.overtimeMinutes ? duration(total.overtimeMinutes) : '-'}</td>
            <td />
          </tr>
          {[...data.items, ...rest.items].map((row) => {
            const day = `${row.memberId} ${row.date}`
            const nth = (seen.get(day) ?? 0) + 1
            seen.set(day, nth)
            return <DayRow key={`${day} ${nth}`} row={row} zone={zone} />
          })}
        </tbody>
      </table>
      {cursor && <ListEnd cursor={cursor} busy={rest.busy} error={rest.error} load={() => void more()} />}
    </>
  )
}

function DayRow({ row, zone }: { row: Day; zone: string }) {
  const end = row.endedAt && wallClock(row.endedAt, zone)
  const value = (label: string, text?: string) => (
    <td data-label={label} className={text ? undefined : 'worklog-none'}>
      {text || '-'}
    </td>
  )
  return (
    <tr>
      <th scope="row">{dayLabel(row.date)}</th>
      <td>{row.displayName}</td>
      {value('출근', row.startedAt && wallClock(row.startedAt, zone).slice(11))}
      {value('퇴근', end && (end.slice(0, 10) === row.date ? '' : dayLabel(end) + ' ') + end.slice(11))}
      {value('근무 시간', row.workedMinutes === undefined ? '' : duration(row.workedMinutes))}
      {value('연장근무', row.overtimeMinutes ? duration(row.overtimeMinutes) : '')}
      <td>
        {row.late && <StatusBadge name="지각" />}
        {row.leftEarly && <StatusBadge name="조퇴" />}
        {row.absent && <StatusBadge name="결근" />}
        {row.leave && <StatusBadge name="휴가" />}
      </td>
    </tr>
  )
}
