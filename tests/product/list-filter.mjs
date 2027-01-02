import { expect } from '@playwright/test'

/** The field of one condition above a list on a wide screen. Its name ends with what is chosen. */
export const filterField = (page, label) => page.getByRole('button', { name: new RegExp(`^${label}, `) })
export const filterOption = (page, name) => page.getByRole('menuitemradio', { name, exact: true })
export async function pickFilter(page, label, name) {
  await filterField(page, label).click()
  await filterOption(page, name).click()
  await expect(filterField(page, label)).toHaveAccessibleName(`${label}, ${name}`)
}
