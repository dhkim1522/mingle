/** Screens of the management app that the workspace links to. */
export const adminSections = ['home', 'attendance', 'approval'] as const
export type AdminSection = (typeof adminSections)[number]
export const adminPath = (section: AdminSection) =>
  '/admin' + (section === 'home' ? '' : '#section=' + section)

/** A missing policy opens the management app on its settings. */
export function linkedSection() {
  if (location.pathname !== '/admin') return
  return adminSections.find((section) => location.hash === '#section=' + section)
}
