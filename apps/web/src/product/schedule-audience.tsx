import { Button, CheckList, type CheckListItem, FieldError, Notice } from '@mingle/ui'
import { Building2, ChevronDown, ChevronUp, UsersRound } from 'lucide-react'
import { type ReactNode, useId, useState } from 'react'
import type { Team } from './workspace-data'

class OrganizationTree {
  protected readonly byId = new Map<string, Team>()
  protected readonly children = new Map<string, Team[]>()
  protected readonly roots: Team[] = []

  constructor(teams: Team[]) {
    for (const team of teams) this.byId.set(team.id, team)
    for (const team of teams) {
      if (!team.parentId || !this.byId.has(team.parentId)) this.roots.push(team)
      else {
        const branch = this.children.get(team.parentId) ?? []
        branch.push(team)
        this.children.set(team.parentId, branch)
      }
    }
  }

  protected item(team: Team, children: CheckListItem[], checked: CheckListItem['checked']): CheckListItem {
    return {
      id: team.id,
      label: team.name,
      expandLabel: team.name + ' 하위 조직',
      icon: team.organizationType === 'division' ? Building2 : UsersRound,
      description: team.organizationType === 'division' ? '본부' : '팀',
      checked,
      children,
    }
  }
}

// Ancestors connect the visible branches. Only direct memberships can be sent to the calendar API.
export class CalendarTree extends OrganizationTree {
  private readonly memberships: Set<string>

  constructor(teams: Team[], mine: Team[]) {
    const byId = new Map(teams.map((team) => [team.id, team]))
    const visible = new Set<string>()
    for (const team of mine) {
      let node = byId.get(team.id)
      while (node && !visible.has(node.id)) {
        visible.add(node.id)
        node = node.parentId ? byId.get(node.parentId) : undefined
      }
    }
    super(teams.filter((team) => visible.has(team.id)))
    this.memberships = new Set(mine.map((team) => team.id).filter((id) => visible.has(id)))
  }

  eligible(ids: string[]) {
    return [...new Set(ids)].filter((id) => this.memberships.has(id))
  }

  items(ids: string[]) {
    const selected = new Set(ids)
    const visit = (team: Team): CheckListItem => {
      const children = (this.children.get(team.id) ?? []).map(visit)
      const own = this.memberships.has(team.id)
      const any = (own && selected.has(team.id)) || children.some((child) => child.checked)
      const all = (!own || selected.has(team.id)) && children.every((child) => child.checked === true)
      return this.item(team, children, all ? true : any ? 'mixed' : false)
    }
    return this.roots.map(visit)
  }

  toggle(ids: string[], id: string, checked: boolean) {
    const next = new Set(this.eligible(ids))
    const visit = (key: string) => {
      if (this.memberships.has(key)) {
        if (checked) next.add(key)
        else next.delete(key)
      }
      for (const child of this.children.get(key) ?? []) visit(child.id)
    }
    visit(id)
    return [...next]
  }
}

// Publishing stores explicit roots. Choosing every child separately never adds
// people who belong only to the parent or to teams created in the future.
export class AudienceTree extends OrganizationTree {
  describe(ids: string[]) {
    const selected = new Set(ids)
    const summary: string[] = []
    const visit = (team: Team, inherited: boolean): CheckListItem => {
      const checked = inherited || selected.has(team.id)
      const branch = this.children.get(team.id)
      if (!inherited && checked) summary.push(team.name + (branch ? ' 전체' : ''))
      const children = (branch ?? []).map((child) => visit(child, checked))
      return this.item(
        team,
        children,
        checked ? true : children.some((child) => child.checked) ? 'mixed' : false,
      )
    }
    const items = this.roots.map((team) => visit(team, false))
    return {
      items,
      summary,
      valid: ids.length > 0 && ids.length <= 500 && ids.every((id) => this.byId.has(id)),
    }
  }

  /** Whether someone in these teams sees what is shared with `ids`: a team reaches every team below it. */
  reaches(ids: string[], teamIds: string[]) {
    const shared = new Set(ids)
    return teamIds.some((id) => {
      for (let team = this.byId.get(id); team; team = this.byId.get(team.parentId ?? ''))
        if (shared.has(team.id)) return true
      return false
    })
  }

  toggle(ids: string[], id: string, checked: boolean) {
    const team = this.byId.get(id)
    if (!team) return ids
    const selected = new Set(ids)
    // When removing a child of a checked root, retain only its sibling branches.
    const path = [team]
    for (let parent = team.parentId; parent; ) {
      const ancestor = this.byId.get(parent)
      if (!ancestor) break
      path.unshift(ancestor)
      parent = ancestor.parentId
    }
    let inherited = false
    for (let i = 0; i < path.length - 1; i++) {
      const node = path[i]
      if (selected.delete(node.id)) inherited = true
      if (inherited) {
        for (const sibling of this.children.get(node.id) ?? []) {
          if (sibling.id !== path[i + 1].id) selected.add(sibling.id)
        }
      }
    }
    const clear = (node: Team) => {
      selected.delete(node.id)
      for (const child of this.children.get(node.id) ?? []) clear(child)
    }
    clear(team)
    if (checked) selected.add(team.id)
    return [...selected]
  }
}

export function AudienceSummary({ names, editable }: { names: string[]; editable: boolean }) {
  if (names.length > 2) return <ExpandableSummary names={names} />
  return (
    <strong aria-live="polite">
      {names.join(' · ') || (editable ? '공개할 조직을 선택해 주세요.' : '작성자만')}
    </strong>
  )
}

function ExpandableSummary({ names }: { names: string[] }) {
  const [open, setOpen] = useState(false)
  const listId = useId()
  const Chevron = open ? ChevronUp : ChevronDown
  return (
    <>
      <div className="msw-audience-count">
        <strong aria-live="polite">
          {open ? (
            '선택한 조직 ' + names.length + '개'
          ) : (
            <>
              <span>{names[0]}</span> 외 {names.length - 1}개
            </>
          )}
        </strong>
        <Button
          size="sm"
          variant="ghost"
          aria-controls={listId}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? '접기' : '전체 보기'}
          <Chevron size={14} aria-hidden />
        </Button>
      </div>
      <section
        id={listId}
        className="msw-audience-names"
        hidden={!open}
        aria-label="선택한 조직"
        tabIndex={open ? 0 : undefined}
      >
        {open && names.join(' · ')}
      </section>
    </>
  )
}

export function AudienceList({
  tree,
  selection,
  value,
  change,
  disabled,
  error,
  quick = [],
}: {
  tree: AudienceTree
  selection: ReturnType<AudienceTree['describe']>
  value: string[]
  change: (ids: string[]) => void
  disabled?: boolean
  /** The save check's reason. It takes the place of the prompt and warnings that say the same thing. */
  error?: { id: string; message?: ReactNode }
  /** Audiences to choose with one press. */
  quick?: { label: string; ids: string[] }[]
}) {
  const { items, summary, valid } = selection
  const reason = error?.message
  return (
    <div className="msw-audience">
      {quick.length > 0 && (
        <div className="msw-audience-quick">
          <small>빠른 선택</small>
          <div>
            {quick.map(({ label, ids }) => (
              <Button
                key={label}
                size="sm"
                variant="secondary"
                disabled={disabled}
                onClick={() => change(ids)}
              >
                {label}
              </Button>
            ))}
          </div>
        </div>
      )}
      <div className="msw-audience-tree">
        <CheckList
          items={items}
          disabled={disabled}
          errorId={reason ? error?.id : undefined}
          onChange={(id, checked) => change(tree.toggle(value, id, checked))}
        />
      </div>
      {!items.length && <Notice tone="warning">공개할 수 있는 조직이 없어요.</Notice>}
      {!reason && value.length > 0 && !valid && (
        <Notice tone="warning">
          {value.length > 500
            ? '조직은 500개까지 선택할 수 있어요.'
            : '조직이 변경됐어요. 공개 대상을 다시 선택해 주세요.'}
        </Notice>
      )}
      <div className="msw-audience-note">
        {reason && !summary.length ? null : <AudienceSummary names={summary} editable={!disabled} />}
        {reason && <FieldError id={error.id}>{reason}</FieldError>}
      </div>
    </div>
  )
}
