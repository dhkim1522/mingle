import { expect } from '@playwright/test'

/** The list people are chosen from. `name` is what is being chosen, such as '결재자'. */
export const peopleList = (scope, name) => scope.getByRole('group', { name, exact: true })

/** The folded field above that list. Its name holds the label, how many are chosen and who. */
export const peopleField = (scope, name) =>
  scope.getByRole('button', { name: new RegExp(`^${name}(?: \\(선택\\)| 필수| \\*)?(?: · \\d+명)? `) })

/** Finds people by name, since the team they are in may be folded, and checks each one. */
export async function choosePeople(list, ...names) {
  const search = list.getByRole('searchbox', { name: '이름·팀 검색' })
  for (const name of names) {
    await search.fill(name)
    const found = list.getByRole('list', { name: '검색 결과' }).getByRole('listitem')
    await found.filter({ hasText: name }).getByRole('checkbox').check()
  }
  await search.fill('')
}

/** Opens a one-person field and chooses. The list closes by itself. */
export async function chooseOne(scope, name, person) {
  const field = peopleField(scope, name)
  await field.click()
  const list = peopleList(scope, name)
  await list.getByRole('searchbox', { name: '이름·팀 검색' }).fill(person)
  // The row goes away with the list, so its state cannot be read afterwards.
  await list.getByRole('radio', { name: new RegExp(`^${person}`) }).click()
  await expect(list).toHaveCount(0)
  await expect(field).toBeFocused()
}

/** The chosen approval steps, one line each. */
export const routeSteps = (scope) => scope.locator('.mg-pick-lines > li')
