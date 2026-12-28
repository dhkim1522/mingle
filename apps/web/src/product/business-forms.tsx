import type { Schema } from '@mingle/contracts'
import { Badge, Button, IconTile, Notice, toast } from '@mingle/ui'
import { ChevronRight, Info, Plus } from 'lucide-react'
import { useCallback, useState } from 'react'
import type { Client } from './api'
import type { Person, PersonLabel } from './business-common'
import { draftOf } from './business-form-draft'
import { FormEditor, useNarrow } from './business-form-editor'
import { type ApprovalForm, formIcon, formTone } from './business-form-kinds'
import { FormOwner } from './business-form-owner'
import { FormPreview } from './business-form-preview'
import { routeLabel } from './business-form-settings'
import { Loading, useLoad } from './controls'

function summary(names: PersonLabel[], form: ApprovalForm) {
  const route = routeLabel(names, form.approverIds)
  return [
    `입력 항목 ${form.fields.length}개`,
    !form.active
      ? '새 기안에서 숨김'
      : form.leadRoute
        ? '조직장 자동 지정'
        : route
          ? `기본 결재선 ${route}`
          : '기본 결재선 없음',
  ].join(' · ')
}

export function ApprovalForms({
  client,
  session,
  people,
  names,
  teams,
}: {
  client: Client
  session: Schema['Session']
  people: Person[]
  names: PersonLabel[]
  teams: Schema['Team'][]
}) {
  const state = useLoad(
    useCallback(
      async (signal: AbortSignal) => {
        const [list, members] = await Promise.all([
          client.request<Schema['ApprovalFormList']>('/admin/approval-forms', { signal }),
          session.owner ? client.list<Schema['AdminMember']>('/admin/members', { signal }) : undefined,
        ])
        // The top administrator first, then the other administrators by name.
        const candidates = members
          ?.filter((m) => m.status === 'active' && m.roles.admin && !m.firstLogin)
          .sort((a, b) => Number(b.owner) - Number(a.owner))
        return { ...list, candidates }
      },
      [client, session.owner],
    ),
    { keepOnReload: true },
  )
  const narrow = useNarrow()
  const [editing, edit] = useState<ApprovalForm | 'new'>()
  const { items, owner, candidates } = state.data ?? {}
  // The server refuses everyone else as well, the top administrator included.
  const editable = owner?.membershipId === session.membership.membershipId
  const active = items?.filter((f) => f.active).length ?? 0
  return (
    <div className="ma-policy biz-forms">
      <section className="biz-card ma-policy-editor">
        {owner && !editable && (
          <Notice tone="warning">결재 양식은 담당자 {owner.displayName}님만 고칠 수 있어요.</Notice>
        )}
        <div className="biz-between">
          <h2 className="biz-heading">
            결재 양식
            <Badge>{items?.length ?? 0}개</Badge>
          </h2>
          {(!items || editable) && (
            <Button
              disabled={!items}
              onClick={() => {
                edit('new')
              }}
            >
              <Plus size={17} />새 양식
            </Button>
          )}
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
                  <small>{summary(names, form)}</small>
                </span>
                <Badge tone={form.active ? 'success' : 'neutral'}>
                  {form.active ? '사용 중' : '사용 안 함'}
                </Badge>
                {!editable && <Badge tone="neutral">보기만</Badge>}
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
        {owner && (
          <FormOwner
            client={client}
            owner={owner}
            directory={{ people, names, teams, session }}
            candidates={candidates}
            changed={state.reload}
          />
        )}
      </section>
      {editing && editing !== 'new' && !editable && (
        <FormPreview
          draft={draftOf(editing)}
          directory={{ people, names, teams, session }}
          me={session.membership.membershipId}
          narrow={narrow}
          close={() => edit(undefined)}
        />
      )}
      {editing && editable && (
        <FormEditor
          client={client}
          session={session}
          people={people}
          names={names}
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
