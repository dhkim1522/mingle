import type { Schema } from '@mingle/contracts'
import { Badge, Button, IconButton, Input, Modal, Switch, toast } from '@mingle/ui'
import { ChevronLeft, ChevronRight, Ellipsis, Plus } from 'lucide-react'
import { useCallback, useRef, useState } from 'react'
import { ApiError, type Client } from './api'
import { useWrite } from './business-common'
import {
  alertFor,
  errorMessage,
  Loading,
  read,
  submitted,
  useAction,
  useDiscardGuard,
  useLoad,
  useReturnRefresh,
} from './controls'
import { useFieldErrors } from './field-errors'
import { endAfter } from './field-rules'
import { daysBetween } from './home-day'
import { dayAt } from './workspace-data'

type Year = Schema['HolidayYear']
type Closure = Schema['Closure']
const values = ({ name, startsOn, endsOn, yearly }: Closure): Schema['ClosureInput'] => ({
  name,
  startsOn,
  endsOn,
  yearly,
})
const monthDay = (date: string) => `${Number(date.slice(5, 7))}월 ${Number(date.slice(8))}일`
const weekday = (date: string) => '일월화수목금토'[new Date(date).getUTCDay()]

function ClosureEditor({
  client,
  years,
  closure,
  close,
  saved,
  stale,
}: {
  client: Client
  years: Year['years']
  closure?: Closure
  close: () => void
  saved: (date?: string) => void
  /** Someone else changed it first, so the list behind has to be read again. */
  stale: () => void
}) {
  const write = useWrite(client)
  const guard = useDiscardGuard()
  const action = useAction()
  const fields = useFieldErrors<'name' | 'start' | 'end'>('ma-closure')
  const [yearly, repeat] = useState(closure?.yearly ?? false)
  const last = useRef<HTMLInputElement>(null)
  const began = useRef(closure?.startsOn)
  const path = closure ? `/admin/closures/${closure.id}` : '/admin/closures'
  const inYears = `${years.first}년부터 ${years.last}년 사이로 선택해 주세요.`
  const run = (job: () => Promise<void>) =>
    void action.run(async () => {
      try {
        await job()
      } catch (e) {
        if (e instanceof ApiError && [404, 412].includes(e.status)) stale()
        if (!fields.fromApi(e, { CLOSURE_YEAR: ['start', inYears] })) throw e
      }
    })
  const submit = submitted((form) => {
    const next = {
      name: read(form, 'name'),
      startsOn: read(form, 'start'),
      endsOn: read(form, 'end'),
      yearly,
    }
    const year = Number(next.startsOn.slice(0, 4))
    if (
      !fields.check({
        name: !next.name && '이름을 입력해 주세요.',
        start: !next.startsOn
          ? '시작 날짜를 선택해 주세요.'
          : (year < years.first || year > years.last) && inYears,
        end: !next.endsOn
          ? '끝 날짜를 선택해 주세요.'
          : !!next.startsOn && next.endsOn >= dayAt(next.startsOn, 365) && '1년 안으로 선택해 주세요.',
      })
    )
      return
    run(async () => {
      await write<Closure>(path, next, closure?.etag, closure ? 'PUT' : 'POST')
      toast.success(`${next.name} 휴무일을 ${closure ? '바꿨어요' : '추가했어요'}.`)
      saved(next.startsOn)
    })
  })
  const remove = (old: Closure) =>
    run(async () => {
      await write(path, undefined, old.etag, 'DELETE')
      toast.success(`${old.name} 휴무일을 삭제했어요.`, {
        action: {
          label: '되돌리기',
          onClick: () =>
            void write('/admin/closures', values(old))
              .then(() => toast.success('되돌렸어요.'))
              .catch((e) => toast.error(errorMessage(e)))
              .finally(stale),
        },
      })
      saved()
    })
  return (
    <Modal
      open
      width="narrow"
      title={closure ? '휴무일 수정' : '휴무일 추가'}
      onOpenChange={(open) => {
        if (!open && !action.busy) guard.request(close)
      }}
    >
      {guard.dialog}
      <form className="biz-form" noValidate onChangeCapture={guard.markEdited} onSubmit={submit}>
        <label htmlFor="ma-closure-name">
          이름
          <Input
            id="ma-closure-name"
            name="name"
            autoComplete="off"
            placeholder="예) 창립기념일"
            defaultValue={closure?.name}
            {...fields.field('name', { limit: 50 })}
          />
          {fields.message('name')}
        </label>
        <div className="biz-pair">
          <label htmlFor="ma-closure-start">
            시작 날짜
            <Input
              id="ma-closure-start"
              name="start"
              type="date"
              min={`${years.first}-01-01`}
              max={`${years.last}-12-31`}
              defaultValue={closure?.startsOn}
              onChange={(e) => {
                // The end moves with the start and keeps the length, one day until another end is chosen.
                const { value } = e.currentTarget
                const end = last.current
                if (!value || !end) return
                const length = end.value && began.current ? daysBetween(began.current, end.value) : 0
                began.current = value
                if (length < 0) return
                end.value = dayAt(value, length)
                fields.clear('end')
              }}
              {...fields.field('start')}
            />
            {fields.message('start')}
          </label>
          <label htmlFor="ma-closure-end">
            끝 날짜
            <Input
              ref={last}
              id="ma-closure-end"
              name="end"
              type="date"
              defaultValue={closure?.endsOn}
              {...fields.field(
                'end',
                endAfter('start', '끝 날짜는 시작 날짜와 같거나 늦은 날짜로 선택해 주세요.', true),
              )}
            />
            {fields.message('end')}
          </label>
        </div>
        <div className="biz-between ma-closure-yearly">
          <strong>매년 반복</strong>
          <Switch
            label="매년 반복"
            checked={yearly}
            disabled={action.busy}
            onCheckedChange={(next) => {
              guard.markEdited()
              repeat(next)
            }}
          />
        </div>
        {closure && (
          <Button
            variant="ghost"
            className="biz-network-remove"
            disabled={action.busy}
            onClick={() => remove(closure)}
          >
            삭제
          </Button>
        )}
        {alertFor(action.error)}
        <div className="mx-actions">
          <Button variant="secondary" disabled={action.busy} onClick={() => guard.request(close)}>
            취소
          </Button>
          <Button type="submit" loading={action.busy}>
            {closure ? '저장' : '추가'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

/** Public holidays of one year, each of which can be worked, and the days the company itself closes. */
export function CompanyHolidays({ client }: { client: Client }) {
  const write = useWrite(client)
  const action = useAction()
  const [year, show] = useState<number>()
  const [editing, edit] = useState<Closure | 'new'>()
  // Keeps the heading in place while another year is read.
  const [kept, keep] = useState<Year>()
  // The switch answers at once. The next list read from the server replaces it.
  const [turned, turn] = useState<{ from: Year; date: string; off: boolean }>()
  const { data, error, reload } = useLoad(
    useCallback(
      (signal: AbortSignal) =>
        client.request<Year>('/admin/holidays' + (year ? `?year=${year}` : ''), { signal }),
      [client, year],
    ),
    { keepOnReload: true },
  )
  useReturnRefresh(reload, !editing && !action.busy)
  if (data && data !== kept) keep(data)
  const list = data ?? kept
  if (!list)
    return (
      <section className="ma-card ma-holidays">
        <Loading error={error} reload={reload} />
      </section>
    )
  const { years } = list
  const shown = year ?? list.year
  const set = (from: Year, date: string, off: boolean) =>
    void action.run(async () => {
      turn({ from, date, off })
      try {
        await write(`/admin/holidays/${date}`, { off }, undefined, 'PUT')
      } catch (e) {
        turn(undefined)
        throw e
      } finally {
        reload()
      }
    })
  const rows =
    data &&
    [
      ...data.holidays.map(({ date, name, off }) => ({
        key: date,
        date,
        name,
        until: undefined,
        end: (
          <Switch
            label={`${monthDay(date)} ${name} 휴일`}
            checked={turned?.from === data && turned.date === date ? turned.off : off}
            disabled={action.busy}
            onCheckedChange={(next) => set(data, date, next)}
          />
        ),
      })),
      ...data.closures.map(({ from, through, closure }) => ({
        key: closure.id + from,
        date: from,
        name: closure.name,
        until: through === from ? undefined : through,
        end: (
          <>
            <Badge tone="success">회사 휴무일</Badge>
            <IconButton label={`${closure.name} 수정`} onClick={() => edit(closure)}>
              <Ellipsis size={18} />
            </IconButton>
          </>
        ),
      })),
    ].sort((a, b) => a.date.localeCompare(b.date))
  return (
    <section className="ma-card ma-holidays" aria-label="휴일">
      <div className="ma-holiday-head">
        <IconButton label="이전 해" disabled={shown <= years.first} onClick={() => show(shown - 1)}>
          <ChevronLeft size={18} />
        </IconButton>
        <h2 aria-live="polite">{shown}년</h2>
        <IconButton label="다음 해" disabled={shown >= years.last} onClick={() => show(shown + 1)}>
          <ChevronRight size={18} />
        </IconButton>
        <Button onClick={() => edit('new')}>
          <Plus size={17} />
          휴무일 추가
        </Button>
      </div>
      {!editing && alertFor(action.error)}
      {rows ? (
        <ul>
          {rows.map(({ key, date, name, until, end }) => (
            <li key={key}>
              <strong>{monthDay(date)}</strong>
              <small>{weekday(date)}</small>
              <span>
                <strong>{name}</strong>
                {until && <small>{monthDay(until)}까지</small>}
              </span>
              {end}
            </li>
          ))}
        </ul>
      ) : (
        <Loading error={error} reload={reload} />
      )}
      {editing && (
        <ClosureEditor
          client={client}
          years={years}
          closure={editing === 'new' ? undefined : editing}
          close={() => edit(undefined)}
          stale={reload}
          saved={(date) => {
            edit(undefined)
            const next = date ? Number(date.slice(0, 4)) : shown
            // Shows the year it was added to. The same year is only read again.
            if (next !== shown && !(editing !== 'new' && editing.yearly)) show(next)
            else reload()
          }}
        />
      )}
    </section>
  )
}
