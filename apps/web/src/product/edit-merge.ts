export type Versioned = { version: number; etag: string }
/** Values saved together. An edit to any key counts as an edit to all of them. */
export type EditPart<T> = {
  keys: (keyof T)[]
  /** Sent along with `keys` because they only make sense together, but never compared. */
  carries?: (keyof T)[]
}

/** One part per key, for values that make sense on their own. */
export const each = <T>(...keys: (keyof T)[]): EditPart<T>[] => keys.map((key) => ({ keys: [key] }))

const plain = (value: unknown) => (value === undefined || value === '' ? null : value)
function same(a: unknown, b: unknown) {
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((id) => b.includes(id))
  return plain(a) === plain(b)
}
const equal = <T>({ keys }: EditPart<T>, a: T, b: T) => keys.every((key) => same(a[key], b[key]))
function take<T>({ keys, carries = [] }: EditPart<T>, from: T) {
  return Object.fromEntries([...keys, ...carries].map((key) => [key, from[key]])) as Partial<T>
}

/** Only the parts I changed since `base`, each sent whole. */
export function changes<T>(parts: EditPart<T>[], base: T, mine: T): Partial<T> {
  return Object.assign({}, ...parts.filter((p) => !equal(p, base, mine)).map((p) => take(p, mine)))
}

/** The latest version with my edits on top. Where both changed the same part, mine is the last save. */
export function merge<T extends object>(
  parts: EditPart<T>[],
  { base, mine, latest }: { base: T; mine: T; latest: T },
): T {
  return { ...latest, ...changes(parts, base, mine) }
}
