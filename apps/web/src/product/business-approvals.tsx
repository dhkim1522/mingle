import type { Schema } from '@mingle/contracts'
import { Badge, Button, EmptyState, IconButton, Input, Modal, Notice, SearchField, Select } from '@mingle/ui'
import { ChevronRight, ClipboardCheck, FilePenLine, RefreshCw, Search, UserRoundPlus } from 'lucide-react'
import { useCallback, useState } from 'react'
import {
  type Approval,
  type BusinessProps,
  type Delegation,
  kindLabels,
  nameOf,
  period,
  personLabel,
  problem,
  type Readers,
  RefreshNotice,
  State,
  useBusinessData,
  useReaders,
  useWrite,
} from './business-common'
import { DocumentDrawer, grantState, useGrantClock } from './business-document'
import { useRecovery } from './business-recovery'
import { alertFor, Header, Loading, read, submitted, useAction, useDiscardGuard } from './controls'
import { instant } from './workspace-data'

const boxes = {
  inbox: '결재 대기',
  sent: '내 기안',
  drafts: '임시 저장',
  history: '처리 내역',
  reference: '참조·열람',
  delegations: '위임 관리',
}
type Box = keyof typeof boxes
export function Approvals(props: BusinessProps & { initialApprovalId?: string }) {
  const { client, session } = props
  const readers = useReaders(client)
  const [box, switchBox] = useState<Box>('inbox')
  const [query, search] = useState('')
  const [id, open] = useState(props.initialApprovalId ?? '')
  const [notice, notify] = useState('')
  const newCopy = useRecovery(client, !id ? 'new' : undefined)
  const documents = useBusinessData(
    useCallback(
      (signal: AbortSignal) =>
        box === 'delegations'
          ? Promise.resolve([])
          : client.list<Approval>(`/approvals?box=${box}`, { signal }),
      [box, client],
    ),
  )
  const update = useCallback(() => {
    documents.reload()
    readers.reload()
  }, [documents.reload, readers.reload])
  useGrantClock(readers.data?.delegations ?? [], update)
  const select = (next: Box) => {
    switchBox(next)
    search('')
    notify('')
  }
  const list = readers.data
    ? documents.data?.filter((row) =>
        [row.title, nameOf(readers.data?.people ?? [], row.authorId)]
          .join(' ')
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
      )
    : undefined
  return (
    <div className="biz-root">
      <Header title="전자결재">
        <IconButton label="결재함 새로고침" onClick={update}>
          <RefreshCw size={18} />
        </IconButton>
        <Button
          onClick={() => {
            open('new')
            notify('')
          }}
          disabled={!readers.data}
        >
          <FilePenLine size={18} />새 기안
        </Button>
      </Header>
      <div className="biz-body">
        <fieldset className="mg-tabs biz-tabs" aria-label="결재함">
          {(Object.keys(boxes) as Box[]).map((key) => (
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
        {notice && <Notice tone="success">{notice}</Notice>}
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
                  notify('')
                }}
              >
                이어 쓰기
              </Button>
            </div>
          </Notice>
        )}
        <RefreshNotice retry={readers.retryRefresh} />
        {!readers.data ? (
          <Loading {...readers} />
        ) : box === 'delegations' ? (
          <Delegations {...props} readers={readers.data} reload={update} />
        ) : (
          <section className="biz-card">
            <div className="biz-between biz-search">
              <h2 className={list?.length ? undefined : 'msw-sr'}>
                <span className="msw-sr">{boxes[box]} </span>
                {!!list?.length && <small>문서 {list.length}건</small>}
              </h2>
              <SearchField
                label="제목 또는 기안자 검색"
                placeholder="제목·기안자 검색"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
            </div>
            {!list ? (
              <Loading {...documents} />
            ) : list.length === 0 ? (
              <EmptyState
                icon={query.trim() ? Search : ClipboardCheck}
                title={query.trim() ? '검색 결과가 없습니다' : '문서가 없습니다'}
              >
                {query.trim() && (
                  <Button size="sm" variant="secondary" onClick={() => search('')}>
                    검색 지우기
                  </Button>
                )}
              </EmptyState>
            ) : (
              <div className="biz-list">
                {list.map((item) => (
                  <button
                    type="button"
                    key={item.id}
                    onClick={() => {
                      open(item.id)
                      notify('')
                    }}
                  >
                    {item.leave?.cancelledAt ? (
                      <Badge tone="neutral">휴가 취소</Badge>
                    ) : (
                      <State state={item.state} />
                    )}
                    <span className="biz-grow">
                      <strong className="biz-list-title">{item.title}</strong>
                      <small>
                        {kindLabels[item.kind]} · {nameOf(readers.data?.people ?? [], item.authorId)}
                        {item.amountKrw !== undefined && ` · ${item.amountKrw.toLocaleString('ko-KR')}원`}
                        {item.leave &&
                          ` · ${period(item.leave.period.startsAt, item.leave.period.endsAt, session.timeZone)}`}
                      </small>
                    </span>
                    <ChevronRight size={18} />
                  </button>
                ))}
              </div>
            )}
          </section>
        )}
        {id && readers.data && (
          <DocumentDrawer
            key={id}
            {...props}
            readers={readers.data}
            id={id}
            openLeaveDraft={(id) => {
              select('drafts')
              open(id)
              update()
            }}
            close={() => open('')}
            saved={(item) => {
              const own = item.authorId === session.membership.membershipId
              if (own) select(item.state === 'draft' ? 'drafts' : 'sent')
              if (item.state === 'draft') open(item.id)
              else {
                open('')
                notify(
                  own
                    ? item.state === 'withdrawn'
                      ? '문서를 회수했습니다.'
                      : '문서를 상신했습니다.'
                    : '결재를 처리했습니다.',
                )
              }
              update()
            }}
          />
        )}
      </div>
    </div>
  )
}

function Delegations({
  client,
  session,
  readers: { delegations, policies, people, retryRefresh },
  reload,
}: BusinessProps & { readers: Readers; reload: () => void }) {
  const me = session.membership.membershipId
  const allowed = policies.approval?.enabledModes.includes('delegation')
  const [current, show] = useState<Delegation | 'new'>()
  const [notice, notify] = useState('')
  const action = useAction()
  const guard = useDiscardGuard()
  const now = useGrantClock(delegations, reload)
  const send = useWrite(client)
  function open(value: Delegation | 'new') {
    guard.reset()
    action.setError('')
    notify('')
    show(value)
  }
  function save(values: FormData) {
    if (!current) return
    void action.run(async () => {
      try {
        if (current === 'new') {
          const fromTime = instant(read(values, 'from'), session.timeZone)
          const toTime = instant(read(values, 'to'), session.timeZone)
          if (!fromTime || !toTime || fromTime >= toTime || Date.parse(toTime) <= Date.now()) {
            action.setError('종료 시각은 시작 시각보다 늦고 현재 시각 이후여야 합니다.')
            return
          }
          const body: Schema['DelegationInput'] = {
            delegateId: read(values, 'delegate'),
            scope: read(values, 'scope') as Delegation['scope'],
            fromTime,
            toTime,
          }
          await send('/me/delegations', body)
          notify('결재를 위임했습니다.')
        } else {
          await send(`/me/delegations/${current.id}/revoke`, undefined, current.etag)
          notify('위임을 철회했습니다.')
        }
        show(undefined)
        reload()
      } catch (e) {
        action.setError(problem(e))
      }
    })
  }
  return (
    <section className="biz-card">
      <div className="biz-between">
        <h2>결재 위임</h2>
        {allowed && (
          <Button size="sm" onClick={() => open('new')}>
            <UserRoundPlus size={16} />
            위임 등록
          </Button>
        )}
      </div>
      {!allowed && <Notice tone="warning">회사 정책에 따라 결재를 위임할 수 없습니다.</Notice>}
      {notice && <Notice tone="success">{notice}</Notice>}
      {!delegations.length ? (
        <EmptyState icon={UserRoundPlus} title="위임 내역이 없습니다" />
      ) : (
        <div className="biz-list">
          {delegations.map((d) => {
            const own = d.grantorId === me
            const state = grantState(d, now)
            return (
              <div key={d.id}>
                <Badge tone={state === '위임 중' ? 'success' : 'neutral'}>{state}</Badge>
                <div className="biz-grow">
                  <b>
                    {own ? '내가 지정한 대결자' : '내게 위임한 결재자'} ·{' '}
                    {nameOf(people, own ? d.delegateId : d.grantorId)}
                  </b>
                  <small>
                    {kindLabels[d.scope]} · {period(d.fromTime, d.toTime, session.timeZone)} ·{' '}
                    {session.timeZone}
                  </small>
                </div>
                {own && (state === '예정' || state === '위임 중') && (
                  <Button size="sm" variant="secondary" onClick={() => open(d)}>
                    철회
                  </Button>
                )}
              </div>
            )
          })}
        </div>
      )}
      {current && (
        <Modal
          open
          title={current === 'new' ? '결재 위임 등록' : '위임을 철회할까요?'}
          onOpenChange={() => {
            if (!action.busy) guard.request(() => show(undefined))
          }}
        >
          {guard.dialog}
          <RefreshNotice retry={retryRefresh} />
          <form className="biz-form" onChangeCapture={guard.markEdited} onSubmit={submitted(save)}>
            {current === 'new' ? (
              <>
                <label htmlFor="biz-delegate">
                  대결자
                  <Select required id="biz-delegate" name="delegate" defaultValue="">
                    <option value="">선택</option>
                    {people
                      .filter((person) => person.id !== me)
                      .map((person) => (
                        <option value={person.id} key={person.id}>
                          {personLabel(person)}
                        </option>
                      ))}
                  </Select>
                </label>
                <label htmlFor="biz-scope">
                  위임 범위
                  <Select id="biz-scope" name="scope">
                    {Object.entries(kindLabels).map(([id, label]) => (
                      <option value={id} key={id}>
                        {label}
                      </option>
                    ))}
                  </Select>
                </label>
                <label htmlFor="biz-from">
                  위임 시작
                  <Input type="datetime-local" id="biz-from" name="from" required />
                </label>
                <label htmlFor="biz-to">
                  위임 종료
                  <Input type="datetime-local" id="biz-to" name="to" required />
                </label>
                <small>{session.timeZone} 기준 · 종료 시각 제외</small>
                <small>위임 중에도 본인이 결재할 수 있어요.</small>
              </>
            ) : (
              <p>
                {nameOf(people, current.delegateId)}님의 {kindLabels[current.scope]} 대결 권한이 즉시
                종료돼요. 이미 처리한 결재는 유지돼요.
              </p>
            )}
            {alertFor(action.error)}
            <Button loading={action.busy} variant={current === 'new' ? 'primary' : 'danger'} type="submit">
              {current === 'new' ? '위임 저장' : '철회 확정'}
            </Button>
          </form>
        </Modal>
      )}
    </section>
  )
}
