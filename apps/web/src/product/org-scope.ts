import type { OrgNode } from '@mingle/ui/patterns/people'

type Team = { id: string; name: string; parentId: string | null; organizationType?: 'division' | 'team' }
type Person = { teamIds: string[] }

/**
 * Who belongs to a team, counted the same way in the address book and the admin
 * system. A team includes every team below it. Only the main team (the first
 * one) counts, so one person is never counted twice; people who also work in
 * the team come after its own members.
 */
export function orgScope<P extends Person>(teams: readonly Team[], people: readonly P[]) {
  const children = new Map<string | null, Team[]>()
  for (const team of teams) children.set(team.parentId, [...(children.get(team.parentId) ?? []), team])
  const within = (id: string): string[] => [
    id,
    ...(children.get(id) ?? []).flatMap((team) => within(team.id)),
  ]
  function members(id: string) {
    const scope = new Set(within(id))
    const main = people.filter((person) => scope.has(person.teamIds[0]))
    const extra = people.filter(
      (person) => !scope.has(person.teamIds[0]) && person.teamIds.some((team) => scope.has(team)),
    )
    return { main, extra }
  }
  const nodes = (parent: string | null): OrgNode[] =>
    (children.get(parent) ?? []).map((team) => ({
      id: team.id,
      name: team.name,
      organizationType: team.organizationType,
      count: members(team.id).main.length,
      children: nodes(team.id),
    }))
  return { members, nodes }
}
