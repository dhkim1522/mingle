import type { Schema } from '@mingle/contracts'
import { activeMembers } from './business-policy'
import { type Access, fail } from './core'

type Form = Schema['ApprovalForm']
type Routing = Schema['FormRouting']
type Profile = {
  person: string
  team: string | null
  rank: string | null
  title: string | null
  userType: string
  leaders: string[][]
}

export async function validateRouting(ctx: Access, input: Schema['ApprovalFormInput']) {
  const r = input.routing
  if (!r) return
  if (r.everyone && (r.shared?.length || r.editShare)) fail(422, 'INVALID_ROUTE')
  const finalId = r.finalId
  if (
    finalId &&
    [input.approverIds, ...(r.rules ?? []).map((x) => x.ids)].some(
      (ids) => ids.length === 5 && !ids.includes(finalId),
    )
  )
    fail(422, 'INVALID_ROUTE')
  const ids = [...(r.finalId ? [r.finalId] : []), ...(r.receivers ?? []), ...(r.shared ?? [])]
  if (r.managers && input.approverIds.length) fail(422, 'INVALID_ROUTE')
  if (!r.managers && !r.editable && !input.approverIds.length) fail(422, 'INVALID_ROUTE')
  for (const rule of r.rules ?? []) {
    if (!rule.target.trim()) fail(422, 'INVALID_ROUTE')
    if (rule.by === 'person') ids.push(rule.target)
    if (
      rule.by === 'team' &&
      !(await ctx.db.query('SELECT 1 FROM teams WHERE tenant_id=$1 AND id=$2', [ctx.tenant, rule.target]))
        .rowCount
    )
      fail(422, 'INVALID_ROUTE')
    ids.push(...rule.ids)
  }
  if (!(await activeMembers(ctx, ids))) fail(409, 'APPROVER_UNAVAILABLE')
}

// Resolve the signed-in author, never the editable requester field. Read the hierarchy once per list.
async function profile(ctx: Access): Promise<Profile> {
  const { rows } = await ctx.db.query<Profile>(
    `WITH RECURSIVE own AS (
 SELECT team_id FROM team_members WHERE tenant_id=$1 AND member_id=$2 ORDER BY is_primary DESC,team_id LIMIT 1
 ), chain AS (
 SELECT t.id,t.parent_id,ARRAY[t.id] AS path FROM teams t JOIN own ON own.team_id=t.id WHERE t.tenant_id=$1
 UNION ALL SELECT t.id,t.parent_id,c.path||t.id FROM teams t JOIN chain c ON c.parent_id=t.id
 WHERE t.tenant_id=$1 AND NOT t.id=ANY(c.path)
 ), levels AS (
 SELECT cardinality(c.path) AS depth,array_agg(m.id ORDER BY m.id) AS ids FROM chain c
 JOIN members m ON m.tenant_id=$1 AND (m.roles->'leadTeamIds') ? c.id
 JOIN accounts a ON a.id=m.account_id AND a.company_id=m.tenant_id
 WHERE m.id<>$2 AND m.status='active' AND a.surface='app' AND NOT a.archived AND a.temporary_until IS NULL
 GROUP BY cardinality(c.path)
 )
 SELECT m.id AS person,(SELECT team_id FROM own) AS team,h.position AS rank,m.contact->>'title' AS title,m.user_type AS "userType",
 COALESCE((SELECT jsonb_agg(ids ORDER BY depth) FROM levels),'[]'::jsonb) AS leaders
 FROM members m LEFT JOIN hr_records h ON h.tenant_id=m.tenant_id AND h.member_id=m.id WHERE m.tenant_id=$1 AND m.id=$2`,
    [ctx.tenant, ctx.member],
  )
  return rows[0] ?? fail(403, 'FORBIDDEN')
}

export function resolveRoute(form: Pick<Form, 'routing' | 'approverIds'>, author: Profile) {
  const r = form.routing
  if (!r) return form.approverIds
  const rule = r.rules?.find((x) => author[x.by] === x.target)
  const ids = rule ? [...rule.ids] : r.managers ? [] : [...form.approverIds]
  if (!rule && r.managers) {
    for (const level of author.leaders) {
      const candidates = level.filter((id) => id !== author.person && !ids.includes(id))
      if (candidates.length > 1) return []
      if (candidates.length) ids.push(candidates[0])
      if (ids.length === 2) break
    }
  }
  if (ids.length >= 2 && r.finalId && r.finalId !== author.person) {
    const at = ids.indexOf(r.finalId)
    if (at >= 0) ids.splice(at, 1)
    ids.push(r.finalId)
  }
  return ids.includes(author.person) || ids.length > 5 ? [] : ids
}

export async function forAuthor(ctx: Access, forms: Form[]) {
  if (!forms.some((f) => f.routing)) return forms
  const who = await profile(ctx)
  return forms.map((form) => {
    const r = form.routing
    if (!r) return form
    const routing: Routing = {
      managers: r.managers,
      everyone: r.everyone,
      editable: r.editable,
      shared: r.shared,
      receivers: r.receivers,
      after: r.after,
      editShare: r.editShare,
    }
    return { ...form, approverIds: resolveRoute(form, who), routing }
  })
}
