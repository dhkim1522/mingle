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

/** The new document window on one of its steps. Its title and the button for the next step stay the same. */
export const draftStep = (page, ...steps) =>
  page
    .getByRole('dialog', { name: '새 기안', exact: true })
    .filter({ has: page.locator('[aria-current=step]', { hasText: new RegExp(steps.join('|')) }) })

/** The chosen approval steps, one line each. */
export const routeSteps = (scope) => scope.locator('.mg-pick-lines > li')

/** One approver shows in the field itself. From two on, each has a line under it. */
export async function expectRoute(scope, ...names) {
  const shown = names.length > 1 ? '결재자 추가' : (names[0] ?? '결재자를 선택해 주세요')
  await expect(peopleField(scope, '결재자')).toContainText(shown)
  const lines = names.length > 1 ? names.map((name) => new RegExp(name)) : []
  await expect(routeSteps(scope)).toHaveText(lines)
}

/** Picks one name out of a short list, such as the type of leave. The list closes by itself. */
export async function chooseFrom(field, name) {
  await field.click()
  const list = field.page().locator('.mg-pick-box')
  await list.getByRole('radio', { name, exact: true }).click()
  await expect(list).toHaveCount(0)
}

/** The day and the time of one end of a period, each in its own field. */
export const whenField = (scope, title) => [
  scope.getByLabel(`${title} 날짜`, { exact: true }),
  scope.getByLabel(`${title} 시간`, { exact: true }),
]
/** Types "2026-12-29T09:00" into them. */
export async function fillWhen(scope, title, value) {
  const [date, time] = whenField(scope, title)
  await date.fill(value.slice(0, 10))
  await time.fill(value.slice(11, 16))
}

/** The parts of the leave request dialog. */
export const leaveForm = (panel) => ({
  type: panel.getByRole('button', { name: /^휴가 종류/ }),
  unit: (name) => panel.getByRole('group', { name: '신청 단위' }).getByRole('button', { name, exact: true }),
  units: panel.getByRole('group', { name: '신청 단위' }),
  time: (name) => panel.getByRole('group', { name: '시간', exact: true }).getByRole('button', { name }),
  request: panel.getByRole('button', { name: '결재 요청', exact: true }),
})
