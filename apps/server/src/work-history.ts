// What a save changed, kept with its audit row (038-work-history.sql).
// Settings are kept before and after. Text people wrote is named in `rewritten` but never copied.
const fields = {
  task: {
    settings: ['status', 'assigneeId', 'startOn', 'dueOn', 'projectId'],
    text: ['title', 'description'],
  },
  event: { settings: ['startsAt', 'endsAt', 'timeZone'], text: ['title'] },
  meeting: {
    settings: ['startsAt', 'endsAt', 'allDay', 'timeZone', 'attendeeIds', 'audienceTeamIds'],
    text: ['title', 'location'],
  },
} as const
type Kind = keyof typeof fields
type Row<K extends Kind> = { [F in (typeof fields)[K]['settings' | 'text'][number]]?: unknown }
type Settings = Record<string, unknown>
export type WorkDetail = { before?: Settings; after?: Settings; rewritten?: string[] }

const pick = (row: Settings, keys: readonly string[]): Settings =>
  Object.fromEntries(keys.map((key) => [key, row[key] ?? null]))
// People and teams are sets, so their order is not a change.
const same = (a: unknown, b: unknown) =>
  Array.isArray(a) && Array.isArray(b)
    ? JSON.stringify([...a].sort()) === JSON.stringify([...b].sort())
    : (a ?? null) === (b ?? null)

export const workCreated = <K extends Kind>(kind: K, row: Row<K>): WorkDetail => ({
  after: pick(row, fields[kind].settings),
})

/** Nothing when the save left every field as it was, such as a card moved within its column. */
export function workModified<K extends Kind>(kind: K, before: Row<K>, after: Row<K>): WorkDetail | undefined {
  const [old, now]: Settings[] = [before, after]
  const changed = (keys: readonly string[]) => keys.filter((key) => !same(old[key], now[key]))
  const settings = changed(fields[kind].settings)
  const rewritten = changed(fields[kind].text)
  if (!settings.length && !rewritten.length) return
  return {
    ...(settings.length ? { before: pick(old, settings), after: pick(now, settings) } : {}),
    ...(rewritten.length ? { rewritten } : {}),
  }
}
