import type { Schema } from '@mingle/contracts'
import { Badge, Button, IconTile, Notice, toast } from '@mingle/ui'
import { ChevronRight, Info, Plus } from 'lucide-react'
import { useCallback, useState } from 'react'
import type { Client } from './api'
import type { Person } from './business-common'
import { FormEditor } from './business-form-editor'
import { type ApprovalForm, formIcon, formTone } from './business-form-kinds'
import { routeLabel } from './business-form-settings'
import { Loading, useLoad } from './controls'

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
  const items = state.data
  const active = items?.filter((f) => f.active).length ?? 0
  return (
    <div className="ma-policy biz-forms">
      <section className="biz-card ma-policy-editor">
        <div className="biz-between">
          <h2 className="biz-heading">
            결재 양식
            <Badge>{items?.length ?? 0}개</Badge>
          </h2>
          <Button
            disabled={!items}
            onClick={() => {
              edit('new')
            }}
          >
            <Plus size={17} />새 양식
          </Button>
        </div>
        {!items ? (
          <Loading {...state} />
        ) : (
          <div className="biz-list">
            {items.map((form, index) => (
              <button
                type="button"
                key={form.id}
                onClick={() => {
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
          close={() => {
            edit(undefined)
            // Someone else may have saved this form meanwhile, so the next edit starts from the latest one.
            state.reload()
          }}
          saved={(message) => {
            edit(undefined)
            toast.success(message)
            state.reload()
          }}
        />
      )}
    </div>
  )
}
