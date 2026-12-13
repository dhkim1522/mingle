import type { Schema } from '@mingle/contracts'
import { Badge, Button, EmptyState, IconButton, Input, Modal, Notice } from '@mingle/ui'
import { Files as Copies, FileText, Plus, RefreshCw } from 'lucide-react'
import { useCallback, useState } from 'react'
import { Loading, read, stamp, submitted, useAction, useDiscardGuard, useLoad } from './controls'
import { Files } from './files'
import { useWrite } from './business-common'
import { DateField, type MemberProps, problem, Reason, Submit } from './staff-common'

type Contract = Schema['Contract']
const states = { pendingFile: '파일 대기', active: '유효본', superseded: '대체됨', ended: '종료' }
const tones = { pendingFile: 'warning', active: 'success', superseded: 'neutral', ended: 'neutral' } as const

function Editor({
  client,
  person,
  previous,
  close,
  saved,
}: MemberProps & { previous?: Contract; close: () => void; saved: () => void }) {
  const guard = useDiscardGuard()
  const action = useAction()
  const write = useWrite(client)
  const submit = submitted(
    (values) =>
      void action.run(async () => {
        const body: Schema['ContractInput'] = {
          title: read(values, 'title'),
          validFrom: read(values, 'validFrom'),
          validTo: read(values, 'validTo') || null,
          reason: read(values, 'reason'),
        }
        if (body.validTo && body.validFrom > body.validTo) {
          action.setError('종료일은 시작일과 같거나 이후여야 해요.')
          return
        }
        if (!body.title || !body.reason) {
          action.setError('계약 제목과 등록 사유를 모두 입력하세요.')
          return
        }
        try {
          await write<Contract>(
            previous
              ? '/hr/contracts/' + previous.id + '/versions'
              : '/hr/records/' + person.id + '/contracts',
            body,
            previous?.etag,
          )
          saved()
        } catch (e) {
          action.setError(problem(e))
        }
      }),
  )
  return (
    <Modal
      open
      title={previous ? '새 계약 버전 등록' : '계약 등록'}
      onOpenChange={(v) => {
        if (!v && !action.busy) guard.request(close)
      }}
    >
      {guard.dialog}
      <form className="staff-form" onChangeCapture={guard.markEdited} onSubmit={submit}>
        <p>
          <strong>{person.name}</strong> · {person.record?.employeeNumber}
        </p>
        <label htmlFor="staff-title">
          계약 제목
          <Input id="staff-title" name="title" maxLength={200} defaultValue={previous?.title} required />
        </label>
        <div className="staff-pair">
          <DateField label="시작일" name="validFrom" value={previous?.validFrom} />
          <DateField label="종료일 (선택)" name="validTo" value={previous?.validTo} required={false} />
        </div>
        <Reason label="등록 사유" />
        <Notice>
          등록 후 파일을 첨부해 주세요. 새 파일이 검사를 통과해야 유효본이 바뀝니다. 등록은 계약 서명을
          대신하지 않아요.
        </Notice>
        <Submit label={previous ? '새 버전 등록' : '계약 등록'} refresh={close} {...action} />
      </form>
    </Modal>
  )
}

type Registration = Pick<MemberProps, 'session' | 'actorName'>
function VersionInfo({ row, session, actorName }: Registration & { row: Contract }) {
  return (
    <div className="staff-stack staff-tight">
      <div className="staff-row">
        <b>
          버전 {row.version} · {row.title}
        </b>
        <Badge tone={tones[row.status]}>{states[row.status]}</Badge>
      </div>
      <small>
        {row.validFrom} – {row.validTo ?? '종료일 미정'}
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
    <p className="staff-muted">이전 버전이 없어요.</p>
  )
}

export function Contracts(props: MemberProps) {
  const { person, client, session, actorName } = props
  const { data, error, reload } = useLoad(
    useCallback(
      (signal: AbortSignal) => client.list<Contract>('/hr/records/' + person.id + '/contracts', { signal }),
      [client, person.id],
    ),
  )
  const [editor, edit] = useState<Contract | 'new'>()
  const [open, show] = useState('')
  const [feedback, notify] = useState('')
  const refresh = () => {
    edit(undefined)
    show('')
    notify('')
    reload()
  }
  return (
    <section className="staff-stack">
      <div className="staff-row">
        <h3>계약 문서</h3>
        <div className="staff-inline">
          <IconButton label="계약 새로고침" onClick={refresh}>
            <RefreshCw size={17} />
          </IconButton>
          <Button onClick={() => edit('new')}>
            <Plus size={17} />
            계약 등록
          </Button>
        </div>
      </div>
      {feedback && <Notice tone="success">{feedback}</Notice>}
      {!data ? (
        <Loading error={error} reload={reload} />
      ) : !data.length ? (
        <EmptyState
          title="등록된 계약이 없어요"
          description="계약 정보를 등록한 후 원본 파일을 첨부하세요."
        />
      ) : (
        data.map((row) => (
          <article key={row.versionId} className="staff-panel">
            <div className="staff-row">
              <div className="staff-inline">
                <span className="staff-symbol">
                  <FileText size={19} />
                </span>
                <b>계약 문서</b>
              </div>
              {row.status !== 'pendingFile' && (
                <Button variant="secondary" size="sm" onClick={() => edit(row)}>
                  새 버전 등록
                </Button>
              )}
            </div>
            <VersionInfo row={row} session={session} actorName={actorName} />
            {row.status === 'pendingFile' && (
              <p className="staff-note">
                검사를 통과한 파일만 등록됩니다.{' '}
                {row.version > 1 ? '파일 검사가 끝날 때까지 이전 계약서가 유효합니다.' : ''}
              </p>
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
                notify('파일 검사를 마치고 새 계약서를 등록했습니다.')
              }}
            />
            {row.version > 1 && (
              <>
                <div>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-expanded={open === row.id}
                    onClick={() => show(open === row.id ? '' : row.id)}
                  >
                    <Copies size={16} />
                    {open === row.id ? '이전 버전 닫기' : '이전 버전 보기'}
                  </Button>
                </div>
                {open === row.id && (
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
          close={refresh}
          saved={() => {
            refresh()
            notify('등록한 버전에 파일을 첨부해 주세요.')
          }}
        />
      )}
    </section>
  )
}
