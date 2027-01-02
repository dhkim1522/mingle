import type { Schema } from '@mingle/contracts'
import {
  Badge,
  Button,
  Checkbox,
  EmptyState,
  IconTile,
  Modal,
  Notice,
  SearchField,
  Select,
  toast,
} from '@mingle/ui'
import { ChevronRight, ClipboardCheck, Plus, Search, UserRoundCheck, UserRoundPlus } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  type Approval,
  type BusinessProps,
  type Delegation,
  nameOf,
  period,
  problem,
  type Readers,
  RefreshNotice,
  scopeLabels,
  stateLabels,
  toggle,
  useBusinessData,
  useReaders,
  useWrite,
} from './business-common'
import { DocumentDialog, grantState, useGrantClock } from './business-document'
import { documentIcon } from './business-form-kinds'
import { useRecovery } from './business-recovery'
import { type Answerable, AnswerTogether, answerables, type Verdict } from './business-together'
import { alertFor, Loading, read, StatusBadge, submitted, useAction, useDiscardGuard } from './controls'
import { useFieldErrors } from './field-errors'
import { endAfter, type FieldRule } from './field-rules'
import { FilterChips, ListFilters, optionFilter } from './list-filters'
import { PeopleField } from './people-picker'
import { statusTile } from './status-tones'
import { WhenPair, whenRule } from './when-field'
import { dayLabel, instant, wallClock } from './workspace-data'

const boxes = {
  inbox: '결재 대기',
  sent: '내 기안',
  history: '처리 내역',
  reference: '참조',
}
type Box = keyof typeof boxes

// Which statuses a filter shows. Everything that ended without a decision counts as 취소.
const filters = {
  draft: '작성 중',
  pending: '결재 중',
  approved: '승인 완료',
  rejected: '반려',
  cancelled: '취소',
} as const
type Filter = keyof typeof filters

function filterOf({ state, leave }: Approval): Filter {
  return leave?.cancelledAt || state === 'withdrawn' || state === 'systemClosed' ? 'cancelled' : state
}

function documentStatus({ state, leave }: Approval) {
  if (leave?.cancelledAt) return leave.moved ? '날짜 변경' : '휴가 취소'
  return stateLabels[state]
}

export function Approvals(props: BusinessProps & { initialApprovalId?: string }) {
  const { client, session } = props
  const readers = useReaders(client)
  const [opened, switchBox] = useState<Box>()
  const [query, search] = useState('')
  const [filter, show] = useState<Filter>()
  const [id, open] = useState(props.initialApprovalId ?? '')
  const newCopy = useRecovery(client, !id ? 'new' : undefined)
  const [delegating, showDelegations] = useState(false)
  // Checkboxes appear only while several documents are being answered together.
  const [picking, showPicks] = useState(false)
  const [picked, pick] = useState<string[]>([])
  const [asked, ask] = useState<{ verdict: Verdict; documents: Answerable[] }>()
  // Someone nobody ever asked for an approval has nothing to wait for, so they see their own documents only.
  const role = useBusinessData(
    useCallback(
      (signal: AbortSignal) =>
        client.request<Schema['ApprovalPage']>('/approvals?box=inbox&limit=1', { signal }),
      [client],
    ),
    { keepEditor: true },
  )
  const approver = role.data?.approver
  const shown = (Object.keys(boxes) as Box[]).filter(
    (key) => approver || key === 'sent' || key === 'reference',
  )
  const box = opened && shown.includes(opened) ? opened : shown[0]
  const known = approver !== undefined
  // Stay in the first box shown. The first request adds 결재 대기 in front without moving anyone.
  if (known && !opened) switchBox(box)
  const documents = useBusinessData(
    useCallback(
      async (signal: AbortSignal) => {
        if (!known) return
        const list = (name: string) => client.list<Approval>(`/approvals?box=${name}`, { signal })
        // Unfinished documents come first, so a person finds what they still have to send.
        if (box === 'sent') return (await Promise.all([list('drafts'), list('sent')])).flat()
        return list(box)
      },
      [box, client, known],
    ),
  )
  const update = useCallback(() => {
    documents.reload()
    readers.reload()
    role.reload()
  }, [documents.reload, readers.reload, role.reload])
  const now = useGrantClock(readers.data?.delegations ?? [], update)
  const endPicking = () => {
    showPicks(false)
    pick([])
  }
  const select = (next: Box) => {
    switchBox(next)
    search('')
    show(undefined)
    endPicking()
  }
  const list = readers.data
    ? documents.data
        ?.filter((row) =>
          [row.title, box === 'sent' ? '' : nameOf(readers.data?.names ?? [], row.authorId)]
            .join(' ')
            .toLowerCase()
            .includes(query.trim().toLowerCase()),
        )
        .filter((row) => !filter || filterOf(row) === filter)
    : undefined
  const field = box === 'sent' ? '제목 검색' : '제목 또는 작성자 검색'
  const narrowed = !!query.trim() || !!filter
  const statusFilters =
    box === 'inbox'
      ? []
      : [
          optionFilter<Filter | ''>({
            label: '결재 상태',
            value: filter ?? '',
            options: [
              { value: '', name: '모든 상태' },
              ...(Object.keys(filters) as Filter[])
                .filter((key) => key !== 'draft' || box === 'sent')
                .map((key) => ({ value: key, name: filters[key], status: filters[key] })),
            ],
            onChange: (value) => show(value || undefined),
          }),
        ]
  const waiting =
    box === 'inbox' && documents.data && readers.data
      ? answerables(documents.data, session.membership.membershipId, readers.data.delegations, now)
      : []
  // Only what the list shows can be answered together, so a search or a refresh narrows it too.
  const ready = waiting.filter(({ item }) => list?.includes(item))
  const chosen = ready.filter(({ item }) => picked.includes(item.id))
  const choosing = picking && !!waiting.length
  // Once nothing is waiting, the next document must not arrive with checkboxes nobody asked for.
  const cleared = picking && !!documents.data && !!readers.data && !waiting.length
  useEffect(() => {
    if (!cleared) return
    showPicks(false)
    pick([])
  }, [cleared])
  // An answered document leaves the list and takes the focus with it, so the next one gets it.
  const card = useRef<HTMLElement>(null)
  const answered = useRef<{ index: number; before?: Approval[] }>(undefined)
  const leaveRow = (...ids: string[]) => {
    const index = list?.findIndex((item) => ids.includes(item.id)) ?? 0
    answered.current = { index: Math.max(0, index), before: documents.data }
  }
  useEffect(() => {
    const { current } = answered
    if (!current || id || asked || !documents.data || documents.data === current.before) return
    answered.current = undefined
    if (document.activeElement !== document.body) return
    const rows = card.current?.querySelectorAll<HTMLElement>('.biz-list > button, .biz-tick > button') ?? []
    const next = rows[Math.min(current.index, rows.length - 1)]
    ;(next ?? card.current?.querySelector<HTMLElement>('.biz-heading'))?.focus()
  }, [documents.data, id, asked])
  return (
    <section className="msw-page biz-body biz-approvals">
      <header className="msw-top">
        <h1>결재</h1>
        <div className="mx-inline">
          <Button variant="secondary" onClick={() => showDelegations(true)} disabled={!readers.data}>
            <UserRoundCheck size={17} />
            위임 관리
          </Button>
          <Button
            onClick={() => {
              open('new')
            }}
            disabled={!readers.data}
          >
            <Plus size={17} />새 기안
          </Button>
        </div>
      </header>
      <fieldset className="mg-tabs biz-tabs" aria-label="결재함">
        {(known ? shown : []).map((key) => (
          <button
            type="button"
            aria-pressed={box === key}
            key={key}
            onClick={() => {
              if (box !== key) select(key)
            }}
          >
            {boxes[key]}
          </button>
        ))}
      </fieldset>
      {newCopy.data?.draft && (
        <Notice>
          <div className="biz-between">
            <span>자동 저장된 기안</span>
            <Button
              size="sm"
              variant="secondary"
              disabled={!readers.data}
              onClick={() => {
                open('new')
              }}
            >
              이어 쓰기
            </Button>
          </div>
        </Notice>
      )}
      <RefreshNotice retry={readers.retryRefresh} />
      {!readers.data || !known ? (
        <Loading {...(readers.data ? role : readers)} />
      ) : (
        <section className="biz-card" ref={card}>
          <div className="biz-between biz-search" data-picking={choosing || undefined}>
            {choosing ? (
              <h2 className="biz-heading" aria-live="polite">
                <Checkbox
                  label={chosen.length ? `${chosen.length}건 선택` : '전체 선택'}
                  aria-label={chosen.length ? `${chosen.length}건 선택, 전체 선택` : '전체 선택'}
                  checked={!!ready.length && chosen.length === ready.length}
                  disabled={!ready.length}
                  ref={(node) => {
                    if (node) node.indeterminate = !!chosen.length && chosen.length < ready.length
                  }}
                  onChange={() =>
                    pick(chosen.length === ready.length ? [] : ready.map(({ item }) => item.id))
                  }
                />
              </h2>
            ) : (
              <h2 className="biz-heading" tabIndex={-1}>
                {boxes[box]}
                {!!list?.length && <Badge>{list.length}건</Badge>}
              </h2>
            )}
            {choosing && !!chosen.length && (
              <div className="biz-verdicts">
                <Button variant="secondary" onClick={() => ask({ verdict: 'reject', documents: chosen })}>
                  반려
                </Button>
                <Button onClick={() => ask({ verdict: 'approve', documents: chosen })}>승인</Button>
              </div>
            )}
            <SearchField
              label={field}
              placeholder={field}
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            {!!statusFilters.length && <ListFilters filters={statusFilters} />}
            {(choosing || waiting.length > 1) && (
              <Button
                variant="secondary"
                className="biz-together-switch"
                onClick={() => (choosing ? endPicking() : showPicks(true))}
              >
                {choosing ? '취소' : '일괄 처리'}
              </Button>
            )}
          </div>
          <FilterChips filters={statusFilters} />
          {!list ? (
            <Loading {...documents} />
          ) : list.length === 0 ? (
            <EmptyState
              icon={narrowed ? Search : ClipboardCheck}
              title={narrowed ? '검색 결과가 없어요' : '문서가 없어요'}
            >
              {query.trim() && (
                <Button size="sm" variant="secondary" onClick={() => search('')}>
                  검색 지우기
                </Button>
              )}
            </EmptyState>
          ) : (
            <div className="biz-list">
              {list.map((item) => {
                const status = documentStatus(item)
                // Everything in 결재 대기 has one status, so the rows leave it out.
                const tone = box === 'inbox' ? 'peach' : statusTile(status)
                const about = [
                  box !== 'sent' && nameOf(readers.data?.names ?? [], item.authorId),
                  item.submittedAt && dayLabel(wallClock(item.submittedAt, session.timeZone)),
                ].filter(Boolean)
                const row = (
                  <button
                    type="button"
                    key={item.id}
                    onClick={() => {
                      open(item.id)
                    }}
                  >
                    <IconTile icon={documentIcon(item)} tone={tone} />
                    <span className="biz-grow">
                      <strong className="biz-list-title">{item.title}</strong>
                      {!!about.length && <small>{about.join(' · ')}</small>}
                    </span>
                    {box !== 'inbox' && <StatusBadge name={status} />}
                    <ChevronRight size={16} />
                  </button>
                )
                if (!choosing) return row
                return (
                  <div key={item.id} className="biz-tick">
                    <Checkbox
                      label=""
                      aria-label={`${item.title} 선택`}
                      checked={chosen.some((entry) => entry.item.id === item.id)}
                      disabled={!ready.some((entry) => entry.item.id === item.id)}
                      onChange={() => pick(toggle(picked, item.id))}
                    />
                    {row}
                  </div>
                )
              })}
            </div>
          )}
        </section>
      )}
      {asked && readers.data && (
        <AnswerTogether
          {...props}
          {...asked}
          names={readers.data.names}
          close={() => ask(undefined)}
          settled={() => {
            leaveRow(...asked.documents.map((entry) => entry.item.id))
            endPicking()
            update()
          }}
        />
      )}
      {delegating && readers.data && (
        <Delegations {...props} readers={readers.data} reload={update} close={() => showDelegations(false)} />
      )}
      {id && readers.data && (
        <DocumentDialog
          key={id}
          {...props}
          readers={readers.data}
          id={id}
          close={() => open('')}
          saved={(item, closeAfterSave) => {
            const own = item.authorId === session.membership.membershipId
            if (item.state !== 'draft') leaveRow(item.id)
            if (own) select('sent')
            if (item.state === 'draft') {
              open(closeAfterSave ? '' : item.id)
              if (closeAfterSave) toast.success('기안을 임시 저장했어요.')
            } else {
              open('')
              toast.success(
                own
                  ? item.state === 'withdrawn'
                    ? '문서를 회수했어요.'
                    : '결재를 요청했어요.'
                  : '결재를 처리했어요.',
              )
            }
            update()
          }}
        />
      )}
    </section>
  )
}

// An overlapping grant is blamed on its period, the part people change most often.
const delegationCodes = {
  DELEGATION_OVERLAP: ['from', '이미 같은 기간에 적용되는 위임이 있어요. 범위나 날짜를 변경해 주세요.'],
} as const

function Delegations({
  client,
  session,
  readers: { delegations, policies, people, names, teams, retryRefresh },
  reload,
  close,
}: BusinessProps & { readers: Readers; reload: () => void; close: () => void }) {
  const me = session.membership.membershipId
  const allowed = policies.approval?.enabledModes.includes('delegation')
  // Nothing to look at yet: start with the form instead of an empty list.
  const [current, show] = useState<Delegation | 'new' | undefined>(() =>
    allowed && !delegations.length ? 'new' : undefined,
  )
  const action = useAction()
  const guard = useDiscardGuard()
  const now = useGrantClock(delegations, reload)
  const send = useWrite(client)
  const fields = useFieldErrors<'delegate' | 'from' | 'to'>('biz-delegation')
  const [opened, setOpened] = useState(() => wallClock(new Date().toISOString(), session.timeZone))
  const [delegateId, setDelegate] = useState('')
  const back = () => (delegations.length ? show(undefined) : close())
  function open(value: Delegation | 'new') {
    guard.reset()
    action.setError('')
    fields.clear()
    setOpened(wallClock(new Date().toISOString(), session.timeZone))
    setDelegate('')
    show(value)
  }
  const order = endAfter('from', '위임 종료를 시작보다 늦은 시각으로 입력해 주세요.')
  const ending: FieldRule<'from'> = {
    ...order,
    late: (value, other) =>
      order.late?.(value, other) ||
      (Date.parse(instant(value, session.timeZone) ?? '') <= Date.now() &&
        '위임 종료를 현재 시각 이후로 입력해 주세요.'),
  }
  function save(values: FormData) {
    if (!current) return
    const fromTime = instant(read(values, 'from'), session.timeZone)
    const toTime = instant(read(values, 'to'), session.timeZone)
    if (
      current === 'new' &&
      !fields.check({
        delegate: !delegateId && '대결자를 선택해 주세요.',
        from:
          !fromTime &&
          (read(values, 'fromDate') ? '위임 시작 시간을 입력해 주세요.' : '위임 시작 날짜를 선택해 주세요.'),
        to:
          !toTime &&
          (read(values, 'toDate') ? '위임 종료 시간을 입력해 주세요.' : '위임 종료 날짜를 선택해 주세요.'),
      })
    )
      return
    void action.run(async () => {
      try {
        if (current === 'new') {
          const body: Schema['DelegationInput'] = {
            delegateId,
            scope: read(values, 'scope') as Delegation['scope'],
            fromTime: fromTime ?? '',
            toTime: toTime ?? '',
          }
          await send('/me/delegations', body)
          toast.success('결재를 위임했어요.')
        } else {
          await send(`/me/delegations/${current.id}/revoke`, undefined, current.etag)
          toast.success('위임을 철회했어요.')
        }
        show(undefined)
        reload()
      } catch (e) {
        if (!fields.fromApi(e, delegationCodes)) action.setError(problem(e))
      }
    })
  }
  return (
    <Modal
      open
      title={current === 'new' ? '위임 등록' : current ? '위임을 철회할까요?' : '위임 관리'}
      onOpenChange={() => {
        if (action.busy) return
        if (current) guard.request(back)
        else close()
      }}
    >
      {guard.dialog}
      <RefreshNotice retry={retryRefresh} />
      {!current ? (
        <div className="biz-form">
          {!allowed && <Notice tone="warning">회사 정책에 따라 결재를 위임할 수 없어요.</Notice>}
          {!delegations.length ? (
            <EmptyState icon={UserRoundPlus} title="위임 내역이 없어요" />
          ) : (
            <div className="biz-list">
              {delegations.map((d) => {
                const own = d.grantorId === me
                const state = grantState(d, now)
                return (
                  <div key={d.id}>
                    <IconTile icon={UserRoundCheck} tone={statusTile(state)} />
                    <div className="biz-grow">
                      <span className="biz-named">
                        <b>{nameOf(names, own ? d.delegateId : d.grantorId)}</b>
                        <StatusBadge name={state} />
                      </span>
                      <small>
                        {own ? '내가 지정한 대결자' : '내게 위임한 결재자'} · {scopeLabels[d.scope]}
                      </small>
                      <small>{period(d.fromTime, d.toTime, session.timeZone)}</small>
                    </div>
                    {own && (state === '위임 예정' || state === '위임 중') && (
                      <Button size="sm" variant="secondary" onClick={() => open(d)}>
                        철회
                      </Button>
                    )}
                  </div>
                )
              })}
            </div>
          )}
          <div className="mx-actions">
            <Button variant="secondary" onClick={close}>
              닫기
            </Button>
            {allowed && (
              <Button onClick={() => open('new')}>
                <UserRoundPlus size={16} />
                위임 등록
              </Button>
            )}
          </div>
        </div>
      ) : (
        <form className="biz-form" onChangeCapture={guard.markEdited} onSubmit={submitted(save)} noValidate>
          {current === 'new' ? (
            <>
              <div>
                <PeopleField
                  label="대결자"
                  name="대결자"
                  directory={{ people, names, teams, session }}
                  candidates={people.filter((person) => person.id !== me)}
                  value={delegateId ? [delegateId] : []}
                  placeholder="대결자를 선택해 주세요"
                  onChange={([id = '']) => {
                    guard.markEdited()
                    fields.clear('delegate')
                    setDelegate(id)
                  }}
                  mark={fields.field('delegate')}
                />
                {fields.message('delegate')}
              </div>
              <label htmlFor="biz-scope">
                위임 범위
                <Select id="biz-scope" name="scope">
                  {Object.entries(scopeLabels).map(([id, label]) => (
                    <option value={id} key={id}>
                      {label}
                    </option>
                  ))}
                </Select>
              </label>
              <WhenPair
                from={{
                  label: '위임 시작',
                  title: '위임 시작',
                  name: 'from',
                  value: opened,
                  mark: fields.field('from', whenRule()),
                  misread: fields.misread('from'),
                  message: fields.message('from'),
                }}
                to={{
                  label: '위임 종료',
                  title: '위임 종료',
                  name: 'to',
                  mark: fields.field('to', whenRule(ending)),
                  misread: fields.misread('to'),
                  message: fields.message('to'),
                }}
              />
              <small>종료 시각 제외</small>
            </>
          ) : (
            <p>
              {nameOf(names, current.delegateId)}님의 {scopeLabels[current.scope]} 대결 권한이 즉시 종료돼요.
              이미 처리한 결재는 유지돼요.
            </p>
          )}
          {alertFor(action.error)}
          <div className="mx-actions">
            <Button variant="secondary" disabled={action.busy} onClick={() => guard.request(back)}>
              취소
            </Button>
            <Button loading={action.busy} variant={current === 'new' ? 'primary' : 'danger'} type="submit">
              {current === 'new' ? '등록' : '철회 확정'}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  )
}
