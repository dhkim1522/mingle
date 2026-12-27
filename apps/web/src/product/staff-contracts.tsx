import type { Schema } from '@mingle/contracts'
import { Badge, Button, EmptyState, IconTile, Input, Modal, Notice, toast } from '@mingle/ui'
import { Files as Copies, FileText, Plus } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useWrite } from './business-common'
import {
  EditButton,
  Loading,
  read,
  stamp,
  submitted,
  useAction,
  useDiscardGuard,
  useLoad,
  useReturnRefresh,
} from './controls'
import { useFieldErrors } from './field-errors'
import { endAfter } from './field-rules'
import { Files } from './files'
import { DateField, type MemberProps, problem, Reason, Submit } from './staff-common'
import { dayLabel, wallClock } from './workspace-data'

type Contract = Schema['Contract']
const states = {
  pendingFile: '파일 대기',
  scheduled: '적용 예정',
  active: '현재 적용',
  superseded: '대체됨',
  ended: '종료',
}
const tones = {
  pendingFile: 'warning',
  scheduled: 'accent',
  active: 'success',
  superseded: 'neutral',
  ended: 'neutral',
} as const
const endOrder = '종료일은 시작일과 같거나 이후로 선택해 주세요.'
// Server rejections that blame one field of the contract form.
const contractCodes = { INVALID_DATES: ['validTo', endOrder] } as const

function Editor({
  client,
  person,
  previous,
  first,
  close,
  saved,
}: MemberProps & {
  previous?: Contract
  first: boolean
  close: () => void
  saved: (corrected: boolean) => void
}) {
  // Until its file arrives a version is corrected in place. After that a change makes a new version.
  const correcting = previous?.status === 'pendingFile'
  const guard = useDiscardGuard()
  const action = useAction()
  const write = useWrite(client)
  const fields = useFieldErrors<'title' | 'validFrom' | 'validTo' | 'reason'>('staff-contract')
  const submit = submitted(
    (values) =>
      void action.run(async () => {
        const body: Schema['ContractInput'] = {
          title: read(values, 'title'),
          validFrom: read(values, 'validFrom'),
          validTo: read(values, 'validTo') || null,
          reason: read(values, 'reason'),
        }
        const valid = fields.check({
          title: !body.title && '계약 제목을 입력해 주세요.',
          validFrom: !body.validFrom && '시작일을 선택해 주세요.',
          reason: !body.reason && '등록 사유를 입력해 주세요.',
        })
        if (!valid) return
        try {
          await write<Contract>(
            previous
              ? '/hr/contracts/' + previous.id + (correcting ? '' : '/versions')
              : '/hr/records/' + person.id + '/contracts',
            body,
            previous?.etag,
            correcting ? 'PATCH' : 'POST',
          )
          saved(correcting)
        } catch (e) {
          if (!fields.fromApi(e, contractCodes)) action.setError(problem(e))
        }
      }),
  )
  return (
    <Modal
      open
      title={correcting ? '계약 수정' : previous ? '새 버전 등록' : '계약 등록'}
      onOpenChange={(v) => {
        if (!v && !action.busy) guard.request(close)
      }}
    >
      {guard.dialog}
      <form className="staff-form" noValidate onChangeCapture={guard.markEdited} onSubmit={submit}>
        <p>
          <strong>{person.name}</strong> · {person.record?.employeeNumber}
        </p>
        <label htmlFor="staff-title">
          계약 제목
          <Input
            id="staff-title"
            name="title"
            defaultValue={previous?.title}
            {...fields.field('title', { limit: 200 })}
          />
          {fields.message('title')}
        </label>
        <div className="staff-pair">
          <DateField
            label="시작일"
            name="validFrom"
            value={previous?.validFrom ?? (first ? person.record?.joinedOn : undefined)}
            field={fields.field('validFrom')}
            error={fields.message('validFrom')}
          />
          <DateField
            label="종료일 (선택)"
            name="validTo"
            value={previous?.validTo}
            field={fields.field('validTo', endAfter('validFrom', endOrder, true))}
            error={fields.message('validTo')}
          />
        </div>
        <Reason
          label="등록 사유"
          value={correcting ? previous.reason : undefined}
          field={fields.field('reason', { limit: 1000 })}
          error={fields.message('reason')}
        />
        <Submit
          label={correcting ? '저장' : '등록'}
          cancel={() => guard.request(close)}
          refresh={close}
          {...action}
        />
      </form>
    </Modal>
  )
}

type Registration = Pick<MemberProps, 'session' | 'actorName'>
function VersionInfo({ row, session, actorName }: Registration & { row: Contract }) {
  return (
    <div className="staff-stack staff-tight">
      <div className="staff-row">
        <div className="staff-inline">
          <IconTile icon={FileText} tone="blue" />
          <b>
            버전 {row.version} · {row.title}
          </b>
        </div>
        <Badge tone={tones[row.status]}>{states[row.status]}</Badge>
      </div>
      <small>
        {dayLabel(row.validFrom, true)} ~ {row.validTo ? dayLabel(row.validTo, true) : '종료일 미정'}
      </small>
      {row.createdAt && row.actorId && (
        <small>
          등록 · {actorName(row.actorId)} · {stamp(row.createdAt, session.timeZone)}
        </small>
      )}
      <p>{row.reason}</p>
    </div>
  )
}

function Versions({
  client,
  contract,
  session,
  actorName,
}: Registration & Pick<MemberProps, 'client'> & { contract: Contract }) {
  const { data, error, reload } = useLoad(
    useCallback(
      (signal: AbortSignal) =>
        client.list<Contract>('/hr/contracts/' + contract.id + '/versions', { signal }),
      [client, contract.id],
    ),
  )
  if (!data) return <Loading error={error} reload={reload} />
  const previous = data.filter((row) => row.versionId !== contract.versionId)
  return previous.length ? (
    <div className="staff-list">
      {previous.map((row) => (
        <div className="staff-stack" key={row.versionId}>
          <VersionInfo row={row} session={session} actorName={actorName} />
          {row.attachmentId && <Files client={client} ids={[row.attachmentId]} />}
        </div>
      ))}
    </div>
  ) : (
    <EmptyState icon={Copies} title="이전 버전이 없어요" />
  )
}

export function Contracts(props: MemberProps) {
  const { person, client, session, actorName } = props
  const { data, error, reload } = useLoad(
    useCallback(
      (signal: AbortSignal) => client.list<Contract>('/hr/records/' + person.id + '/contracts', { signal }),
      [client, person.id],
    ),
    { keepOnReload: true },
  )
  useEffect(() => {
    const localDay = () => wallClock(new Date().toISOString(), session.timeZone).slice(0, 10)
    let date = localDay()
    const check = () => {
      if (document.hidden || date === localDay()) return
      date = localDay()
      reload()
    }
    const timer = window.setInterval(check, 30_000)
    document.addEventListener('visibilitychange', check)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [reload, session.timeZone])
  const [editor, edit] = useState<Contract | 'new'>()
  const [open, show] = useState<Record<string, boolean>>({})
  const [feedback, notify] = useState('')
  useReturnRefresh(reload, !editor)
  const refresh = () => {
    edit(undefined)
    show({})
    notify('')
    reload()
  }
  return (
    <section className="staff-stack">
      <div className="staff-row">
        <h3>계약 문서</h3>
        <div className="staff-inline">
          <Button variant="secondary" onClick={() => edit('new')}>
            <Plus size={18} />
            계약 등록
          </Button>
        </div>
      </div>
      <small className="mx-muted">열람과 내려받기는 기록돼요.</small>
      {feedback && <Notice tone="success">{feedback}</Notice>}
      {!data ? (
        <Loading error={error} reload={reload} />
      ) : !data.length ? (
        <EmptyState icon={Copies} title="계약이 없어요" />
      ) : (
        data.map((row) => (
          <article key={row.versionId} className="staff-stack staff-contract">
            <div className="staff-row">
              <small>최신 등록본</small>
              {row.status === 'pendingFile' && <EditButton label="계약 수정" onClick={() => edit(row)} />}
            </div>
            <VersionInfo row={row} session={session} actorName={actorName} />
            {row.status === 'pendingFile' && row.version > 1 && (
              <p className="staff-note">새 파일이 검사를 통과하면 계약 기간에 따라 적용돼요.</p>
            )}
            <Files
              client={client}
              ids={row.attachmentId ? [row.attachmentId] : []}
              upload={
                row.status === 'pendingFile'
                  ? { parentType: 'contractVersion', parentId: row.versionId }
                  : undefined
              }
              onUploaded={() => {
                refresh()
                toast.success('파일 검사를 마치고 새 계약서를 등록했어요.')
              }}
            />
            {row.status !== 'pendingFile' && (
              <div>
                <Button variant="secondary" size="sm" onClick={() => edit(row)}>
                  새 버전 등록
                </Button>
              </div>
            )}
            {row.version > 1 && (
              <>
                <div>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-expanded={open[row.id] ?? row.status === 'scheduled'}
                    onClick={() => show({ ...open, [row.id]: !(open[row.id] ?? row.status === 'scheduled') })}
                  >
                    <Copies size={16} />
                    {(open[row.id] ?? row.status === 'scheduled') ? '이전 버전 닫기' : '이전 버전 보기'}
                  </Button>
                </div>
                {(open[row.id] ?? row.status === 'scheduled') && (
                  <Versions contract={row} client={client} session={session} actorName={actorName} />
                )}
              </>
            )}
          </article>
        ))
      )}
      {editor && (
        <Editor
          {...props}
          previous={editor === 'new' ? undefined : editor}
          first={!data?.length}
          close={refresh}
          saved={(corrected) => {
            refresh()
            if (corrected) toast.success('계약 정보를 저장했어요.')
            else notify('계약 정보를 등록했어요. 원본 파일을 첨부해 주세요.')
          }}
        />
      )}
    </section>
  )
}
