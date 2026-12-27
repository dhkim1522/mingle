import type { Schema } from '@mingle/contracts'
import { Button, Input, Select, Switch } from '@mingle/ui'
import type { FormDraft } from './business-form-draft'
import { type PeopleDirectory, PeopleField } from './people-picker'

type Routing = Schema['FormRouting']
type Rule = NonNullable<Routing['rules']>[number]
const labels = { team: '부서', person: '사원', rank: '직급', title: '직책', userType: '사용자 유형' }

export function RoutingSettings({
  draft,
  change,
  directory,
}: {
  draft: FormDraft
  change: (patch: Partial<FormDraft>) => void
  directory: PeopleDirectory
}) {
  const { people, teams } = directory
  const r = draft.routing ?? { managers: false, editable: true }
  const rules = r.rules ?? []
  const set = (patch: Partial<Routing>) => change({ routing: { ...r, ...patch } })
  const update = (i: number, patch: Partial<Rule>) =>
    set({ rules: rules.map((rule, n) => (n === i ? { ...rule, ...patch } : rule)) })
  function move(i: number, offset: number) {
    const copy = [...rules]
    copy.splice(i + offset, 0, ...copy.splice(i, 1))
    set({ rules: copy })
  }
  function toggle(label: string, checked: boolean, action: (on: boolean) => void) {
    return (
      <div className="biz-switch-row">
        <strong>{label}</strong>
        <Switch label={label} checked={checked} onCheckedChange={action} />
      </div>
    )
  }
  const picker = (
    label: string,
    value: string[],
    onChange: (ids: string[]) => void,
    max = 10,
    ordered = false,
  ) => (
    <PeopleField
      label={label}
      name={label}
      multiple
      ordered={ordered}
      directory={directory}
      candidates={people}
      value={value}
      max={max}
      onChange={onChange}
    />
  )
  return (
    <>
      <strong>결재선 설정</strong>
      {toggle('상위 부서장 자동 지정', r.managers, (managers) =>
        change({ approverIds: [], routing: { ...r, managers, editable: !managers } }),
      )}
      {r.managers ? (
        <small>
          주 소속 부서부터 상위 부서까지 부서장 두 명이 순서대로 승인해요. 한 명이면 한 번만 승인해요. 본인과
          중복된 사람은 제외해요.
        </small>
      ) : (
        <PeopleField
          label="기본 결재자 (선택)"
          name="기본 결재자"
          multiple
          ordered
          directory={directory}
          candidates={people.filter((p) => !draft.referenceIds.includes(p.id))}
          value={draft.approverIds}
          max={5}
          onChange={(approverIds) => change({ approverIds })}
        />
      )}
      {toggle('신청자의 결재선 변경 허용', r.editable, (editable) => set({ editable }))}
      <small>결재자는 한 명 이상 필요해요. 회사의 금액별 결재선이 있으면 먼저 적용해요.</small>
      {picker(
        '2차 승인 후 최종 승인자 (대표 등)',
        r.finalId ? [r.finalId] : [],
        (ids) => set({ finalId: ids[0] }),
        1,
      )}
      <details>
        <summary>조건별 결재선 · {rules.length}개</summary>
        <div className="biz-form">
          <small>신청자와 일치하는 첫 번째 조건을 사용해요. 해당 조건이 없으면 기본 결재선을 따라요.</small>
          {rules.map((rule, i) => (
            <div className="biz-inset" key={i}>
              <strong>{i + 1}순위</strong>
              <Select
                aria-label={i + 1 + '순위 조건'}
                value={rule.by}
                onChange={(e) => update(i, { by: e.target.value as Rule['by'], target: '' })}
              >
                {Object.entries(labels).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
              {rule.by === 'person' ? (
                picker(
                  '신청자',
                  rule.target ? [rule.target] : [],
                  (ids) => update(i, { target: ids[0] ?? '' }),
                  1,
                )
              ) : rule.by === 'team' ? (
                <Select
                  aria-label="신청자 부서"
                  value={rule.target}
                  onChange={(e) => update(i, { target: e.target.value })}
                >
                  <option value="">부서 선택</option>
                  {teams.map((t) => (
                    <option value={t.id} key={t.id}>
                      {t.name}
                    </option>
                  ))}
                </Select>
              ) : (
                <Input
                  aria-label={labels[rule.by]}
                  placeholder={labels[rule.by] + ' 이름 입력'}
                  value={rule.target}
                  onChange={(e) => update(i, { target: e.target.value })}
                />
              )}
              {picker('승인 순서', rule.ids, (ids) => update(i, { ids }), 5, true)}
              <div className="bfe-moves">
                <Button variant="secondary" disabled={!i} onClick={() => move(i, -1)}>
                  위로
                </Button>
                <Button variant="secondary" disabled={i === rules.length - 1} onClick={() => move(i, 1)}>
                  아래로
                </Button>
                <Button variant="secondary" onClick={() => set({ rules: rules.filter((_, n) => i !== n) })}>
                  조건 삭제
                </Button>
              </div>
            </div>
          ))}
          <Button
            variant="secondary"
            disabled={rules.length >= 10}
            onClick={() => set({ rules: [...rules, { by: 'team', target: '', ids: [] }] })}
          >
            조건 추가
          </Button>
        </div>
      </details>
      <details>
        <summary>수신·공유 설정</summary>
        <div className="biz-form">
          <small>회사 결재 정책에서 참조를 허용해야 해요. 비워 두면 추가로 전달하지 않아요.</small>
          {picker('최종 승인 후 수신자', r.receivers ?? [], (receivers) => set({ receivers }))}
          {toggle('회사 전체 공유', !!r.everyone, (everyone) =>
            set({ everyone, shared: [], editShare: false }),
          )}
          {r.everyone ? (
            <strong>이 양식으로 상신하는 문서와 첨부 파일을 회사의 모든 활성 구성원이 볼 수 있어요.</strong>
          ) : (
            picker('공유 대상', r.shared ?? [], (shared) => set({ shared }))
          )}
          <Select
            aria-label="공유 시점"
            value={r.after ? 'after' : 'submit'}
            onChange={(e) => set({ after: e.target.value === 'after' })}
          >
            <option value="submit">상신할 때 공유</option>
            <option value="after">최종 승인 후 공유</option>
          </Select>
          {!r.everyone &&
            toggle('신청자의 공유 대상 변경 허용', !!r.editShare, (editShare) => set({ editShare }))}
        </div>
      </details>
    </>
  )
}
