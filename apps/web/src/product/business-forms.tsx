import type { Schema } from '@mingle/contracts'
import { Badge, Button, EmptyState, IconTile, Notice } from '@mingle/ui'
import { ChevronRight, FileText, Import, Info, Plus } from 'lucide-react'
import { useCallback, useState } from 'react'
import { ApiError, type Client } from './api'
import { type Person, problem, useWrite } from './business-common'
import { FormEditor } from './business-form-editor'
import { type ApprovalForm, formIcon, formTone } from './business-form-kinds'
import { routeLabel } from './business-form-settings'
import { alertFor, Loading, useAction, useLoad } from './controls'

function summary(people: Person[], form: ApprovalForm) {
  const route = routeLabel(people, form.approverIds)
  return [
    `입력 항목 ${form.fields.length}개`,
    !form.active ? '새 기안에서 숨김' : route ? `기본 결재선 ${route}` : '기본 결재선 없음',
  ].join(' · ')
}

export function ApprovalForms({
  client,
  session,
  people,
  teams,
}: {
  client: Client
  session: Schema['Session']
  people: Person[]
  teams: Schema['Team'][]
}) {
  const state = useLoad(
    useCallback(
      async (signal: AbortSignal) =>
        (await client.request<Schema['ApprovalFormList']>('/admin/approval-forms', { signal })).items,
      [client],
    ),
    { keepOnReload: true },
  )
  const [editing, edit] = useState<ApprovalForm | 'new'>()
  const [notice, notify] = useState('')
  const starter = useAction()
  const write = useWrite(client)
  const items = state.data
  const active = items?.filter((f) => f.active).length ?? 0
  function addDefaults() {
    void starter.run(async () => {
      try {
        await write('/admin/approval-forms/defaults')
        notify('기본 양식 3개를 추가했어요.')
        state.reload()
      } catch (e) {
        starter.setError(problem(e))
        if (e instanceof ApiError && e.status === 409) state.reload()
      }
    })
  }
  return (
    <div className="ma-policy biz-forms">
      <section className="biz-card ma-policy-editor">
        <div className="biz-between">
          <h2 className="biz-heading">
            결재 양식
            <Badge>{items?.length ?? 0}개</Badge>
          </h2>
          {!!items?.length && (
            <Button
              onClick={() => {
                notify('')
                edit('new')
              }}
            >
              <Plus size={17} />
              양식 만들기
            </Button>
          )}
        </div>
        {notice && <Notice tone="success">{notice}</Notice>}
        {alertFor(starter.error)}
        {!items ? (
          <Loading {...state} />
        ) : !items.length ? (
          <EmptyState
            icon={FileText}
            title="아직 만든 양식이 없어요"
            description="양식이 없으면 구성원은 제목과 내용만 쓰는 일반 기안을 사용해요."
          >
            <div className="mx-inline">
              <Button variant="secondary" loading={starter.busy} onClick={addDefaults}>
                <Import size={16} />
                기본 양식 불러오기
              </Button>
              <Button disabled={starter.busy} onClick={() => edit('new')}>
                <Plus size={16} />
                양식 만들기
              </Button>
            </div>
          </EmptyState>
        ) : (
          <div className="biz-list">
            {items.map((form, index) => (
              <button
                type="button"
                key={form.id}
                onClick={() => {
                  notify('')
                  edit(form)
                }}
              >
                <IconTile icon={formIcon(form)} tone={form.active ? formTone(index) : 'gray'} />
                <span className="biz-grow">
                  <strong className="biz-list-title">{form.name}</strong>
                  <small>{summary(people, form)}</small>
                </span>
                <Badge tone={form.active ? 'success' : 'neutral'}>
                  {form.active ? '사용 중' : '사용 안 함'}
                </Badge>
                <ChevronRight size={16} />
              </button>
            ))}
          </div>
        )}
      </section>
      <section className="biz-card ma-scope">
        <h2 className="ma-title">
          <IconTile icon={Info} size="section" />
          양식 안내
        </h2>
        <dl className="mx-facts">
          <div>
            <dt>사용 중</dt>
            <dd>{active}개</dd>
          </div>
          <div>
            <dt>사용 안 함</dt>
            <dd>{(items?.length ?? 0) - active}개</dd>
          </div>
        </dl>
        <Notice>양식을 고쳐도 이미 올린 기안은 올릴 때의 양식 그대로 남아요.</Notice>
      </section>
      {editing && (
        <FormEditor
          client={client}
          session={session}
          people={people}
          teams={teams}
          form={editing === 'new' ? undefined : editing}
          close={() => edit(undefined)}
          saved={(message) => {
            edit(undefined)
            notify(message)
            state.reload()
          }}
        />
      )}
    </div>
  )
}
