import { answeredBy, working } from './api'
import { hasUnsaved } from './device'

// A new version takes over while nobody is looking and nothing is being written. The server names its version
// in every page and every answer, so a page finds out by itself that it is old.
const own = document.documentElement.dataset.release
const triedKey = 'mingle.update'
const areaKey = 'mingle.update.area'

/** The version a reload would open now, or nothing when there is no newer page to open. */
async function newer() {
  if (!own) return
  try {
    const page = await fetch('/app', { cache: 'no-store', credentials: 'omit' })
    const next = page.ok ? /<html [^>]*?data-release="([\w-]+)"/.exec(await page.text())?.[1] : undefined
    return next === own ? undefined : next
  } catch {
    return
  }
}

/** Each version is tried once in a tab, so a server that answers with two versions cannot cause a loop. */
function firstTry(release: string) {
  try {
    const tried = (sessionStorage.getItem(triedKey) ?? '').split(' ')
    if (tried.includes(release)) return false
    sessionStorage.setItem(triedKey, [...tried, release].join(' ').trim())
    return true
  } catch {
    // Without a record the next page could not know that it was tried.
    return false
  }
}

const text = 'textarea, input:not([type="checkbox"], [type="radio"]), [contenteditable]'
const typed = new Set<HTMLElement>()
document.addEventListener(
  'input',
  ({ target }) => {
    if (target instanceof HTMLElement && target.matches(text)) typed.add(target)
  },
  true,
)
function writing() {
  for (const field of typed) {
    if (!field.isConnected) typed.delete(field)
    else if ('value' in field ? field.value : field.textContent) return true
  }
  return false
}

const holds = new Set<() => boolean>()
/** Keeps this page until the returned function is called, for what only this page knows. `when` is asked each time. */
export function holdPage(when = () => true) {
  const hold = () => when()
  holds.add(hold)
  return () => void holds.delete(hold)
}

const idle = () =>
  document.hidden &&
  ![...holds].some((held) => held()) &&
  !working() &&
  !writing() &&
  // An open window may hold a choice, and a message an action such as taking back a mail.
  !document.querySelector('[role="dialog"],[role="alertdialog"],.mg-toast') &&
  !hasUnsaved()

/** Looks once a minute, and only after the page has been out of sight that long. */
export function watchForUpdate() {
  let timer: number | undefined
  const look = async () => {
    const latest = answeredBy()
    if (!own || !latest || latest === own || !idle()) return
    const release = await newer()
    // Something may have started, or the person may be back, while that was on its way.
    if (!release || !idle() || !firstTry(release)) return
    const area: unknown = history.state?.area
    if (typeof area === 'string') sessionStorage.setItem(areaKey, area)
    location.reload()
  }
  const start = () => {
    window.clearInterval(timer)
    timer = document.hidden ? window.setInterval(look, 60_000) : undefined
  }
  start()
  document.addEventListener('visibilitychange', start)
  return () => {
    window.clearInterval(timer)
    document.removeEventListener('visibilitychange', start)
  }
}

/** The menu that was open before the page replaced itself. */
export const areaBefore = () => sessionStorage.getItem(areaKey)
export const forgetArea = () => sessionStorage.removeItem(areaKey)

/** Loads a part of the app. An old page asks for files that are gone, so it opens the new version instead. */
export async function part<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load()
  } catch (error) {
    const release = await newer()
    if (!release || !firstTry(release)) throw error
    location.reload()
    return new Promise<never>(() => {})
  }
}
