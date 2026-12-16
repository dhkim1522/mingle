import { IconButton, Notice } from '@mingle/ui'
import { Building2, ChevronDown, ChevronRight, UsersRound } from 'lucide-react'
import { useState } from 'react'
import type { Team } from './workspace-data'

// Persist explicit roots only. Checking every child separately must never
// silently include employees attached directly to the parent organization.
export class AudienceTree {
  private readonly byId = new Map<string, Team>()
  private readonly children = new Map<string, Team[]>()
  private readonly roots: Team[] = []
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

  describe(ids: string[]) {
    const selected = new Set(ids)
    const rows: { team: Team; depth: number; branch: boolean; checked: boolean; partial: boolean }[] = []
    const summary: string[] = []
    const visit = (team: Team, depth: number, inherited: boolean): boolean => {
      const checked = inherited || selected.has(team.id)
      const children = this.children.get(team.id)
      const row = { team, depth, branch: !!children, checked, partial: false }
      rows.push(row)
      if (!inherited && checked) summary.push(team.name + (children ? ' 전체' : ''))
      for (const child of children ?? []) {
        const included = visit(child, depth + 1, checked)
        if (!checked && included) row.partial = true
      }
      return checked || row.partial
    }
    for (const root of this.roots) visit(root, 0, false)
    return {
      rows,
      summary: summary.join(' · '),
      valid: ids.length > 0 && ids.length <= 500 && ids.every((id) => this.byId.has(id)),
    }
  }

  toggle(ids: string[], team: Team, checked: boolean) {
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

export function AudienceList({
  tree,
  value,
  change,
  disabled,
}: {
  tree: AudienceTree
  value: string[]
  change: (ids: string[]) => void
  disabled?: boolean
}) {
  const [collapsed, setCollapsed] = useState(new Set<string>())
  const { rows, summary, valid } = tree.describe(value)
  let hiddenAt = Infinity
  return (
    <div className="msw-audience">
      <div className="msw-audience-tree">
        {rows.map(({ team, depth, branch, checked, partial }) => {
          if (depth > hiddenAt) return null
          const folded = collapsed.has(team.id)
          hiddenAt = folded ? depth : Infinity
          const OrgIcon = branch || !depth ? Building2 : UsersRound
          return (
            <div className="msw-audience-row" key={team.id} style={{ paddingLeft: Math.min(depth, 3) * 22 }}>
              {branch ? (
                <IconButton
                  label={team.name + ' 하위 조직'}
                  aria-expanded={!folded}
                  onClick={() => {
                    const next = new Set(collapsed)
                    if (folded) next.delete(team.id)
                    else next.add(team.id)
                    setCollapsed(next)
                  }}
                >
                  {folded ? <ChevronRight size={17} /> : <ChevronDown size={17} />}
                </IconButton>
              ) : (
                <span />
              )}
              <label className="mg-check">
                <OrgIcon size={17} aria-hidden />
                <span>{team.name}</span>
                <input
                  type="checkbox"
                  ref={(node) => {
                    if (node) node.indeterminate = partial
                  }}
                  checked={checked}
                  disabled={disabled}
                  onChange={(e) => change(tree.toggle(value, team, e.target.checked))}
                />
              </label>
            </div>
          )
        })}
      </div>
      {!rows.length && <Notice tone="warning">공개할 수 있는 조직이 없어요.</Notice>}
      {value.length > 0 && !valid && (
        <Notice tone="warning">
          {value.length > 500
            ? '조직은 500개까지 선택할 수 있어요.'
            : '조직이 변경됐어요. 공개 대상을 다시 선택해 주세요.'}
        </Notice>
      )}
      <div className="msw-audience-note">
        <strong aria-live="polite">
          {summary || (disabled ? '작성자만' : '공개할 조직을 선택해 주세요.')}
        </strong>
        <small>본부를 선택하면 하위 팀도 포함돼요.</small>
      </div>
    </div>
  )
}
