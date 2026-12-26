import { expect } from '@playwright/test'

/** The open list. It floats over the page, outside the window its field is in. */
export const peopleList = (scope, name) => (scope.page?.() ?? scope).getByRole('group', { name, exact: true })

/** The field that opens the list. Its name holds the label, how many are chosen and who. */
export const peopleField = (scope, name) =>
  scope.getByRole('button', { name: new RegExp(`^${name}(?: \\(선택\\)| 필수| \\*)?(?: \\d+명)? `) })

/** Opens a field, finds people by name and checks each one, then closes the list. */
export async function choosePeople(field, ...names) {
  if ((await field.getAttribute('aria-expanded')) !== 'true') await field.click()
  const list = field.page().locator('.mg-pick-box')
  const search = list.getByRole('searchbox', { name: '이름 검색' })
  for (const name of names) {
    await search.fill(name)
    await list.getByRole('checkbox', { name: new RegExp(`^${name}`) }).check()
  }
  await search.press('Escape')
  await expect(list).toHaveCount(0)
}

/** Opens a one-person field and chooses. The list closes by itself. */
export async function chooseOne(scope, name, person) {
  const field = peopleField(scope, name)
  await field.click()
  const list = peopleList(scope, name)
  await list.getByRole('searchbox', { name: '이름 검색' }).fill(person)
  // The row goes away with the list, so its state cannot be read afterwards.
  await list.getByRole('radio', { name: new RegExp(`^${person}`) }).click()
  await expect(list).toHaveCount(0)
  await expect(field).toBeFocused()
}

/** The chosen approval steps, one line each. */
export const routeSteps = (scope) => scope.locator('.mg-pick-lines > li')
