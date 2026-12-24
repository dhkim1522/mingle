import type { Schema } from '@mingle/contracts'

export type Versioned = { version: number; etag: string; updatedBy?: Schema['ChangeActor'] }
/** One control of a form. Without `differs`, `id` names the value the control shows. */
export type EditField<T> = {
  id: string
  label: string
  text: (shown: T, other: T) => string
  differs?: (mine: T, latest: T) => boolean
}
/** Values saved together. An edit to any key counts as an edit to all of them. */
export type EditPart<T> = {
  keys: (keyof T)[]
  /** Sent along with `keys` because they only make sense together, but never compared. */
  carries?: (keyof T)[]
  fields: EditField<T>[]
  /** Someone else's change needs a look before saving, even when I did not touch this part. */
  confirm?: boolean
}
export type EditMark = { id: string; label: string; text: string; previous: boolean }

export function part<T>(key: keyof T & string, label: string, text: EditField<T>['text']): EditPart<T> {
  return { keys: [key], fields: [{ id: key, label, text }] }
}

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

/**
 * Three-way comparison. `values` is the latest version with my edits on top; `marks` lists the controls
 * the user has to look at first, and is empty when both edits fit together. When the item can no longer
 * be saved (`locked`), every edit of mine that did not make it is marked. With `every`, so is each part
 * someone else changed, whether or not I touched it.
 */
export function merge<T extends object>(
  parts: EditPart<T>[],
  {
    base,
    mine,
    latest,
    locked = false,
    every = false,
  }: { base: T; mine: T; latest: T; locked?: boolean; every?: boolean },
) {
  const marks: EditMark[] = []
  for (const p of parts) {
    const theirs = !equal(p, base, latest)
    const edited = !equal(p, base, mine)
    const overlap = edited && !equal(p, mine, latest)
    if (overlap ? !theirs && !locked : !theirs || locked || !(every || (p.confirm && !edited))) continue
    // The control holds my value next to theirs, or theirs next to the one it replaced.
    const [shown, other] = overlap ? [mine, latest] : [latest, base]
    const fields = p.fields.filter(
      ({ id, differs }) => differs?.(shown, other) ?? !same(shown[id as keyof T], other[id as keyof T]),
    )
    // Never drop a change just because no single control shows it.
    for (const { id, label, text } of fields.length ? fields : p.fields.slice(-1))
      marks.push({ id, label, text: text(other, shown), previous: !overlap })
  }
  return { values: { ...latest, ...changes(parts, base, mine) } as T, marks }
}

/**
 * The server names only the last save. When more than one happened since the version I last `seen`, that
 * name could be put on someone else's edit, so drop it here and every message says "다른 사람".
 */
export function credited<T extends Versioned>(seen: Versioned, latest: T): T {
  return latest.version - seen.version === 1 ? latest : { ...latest, updatedBy: undefined }
}

/** "이윤서님이", or "다른 사람이" when it is not known whose edit this is. */
export function editorOf({ updatedBy }: Versioned) {
  if (!updatedBy) return '다른 사람이'
  return updatedBy.kind === 'owner' ? `${updatedBy.displayName}가` : `${updatedBy.displayName}님이`
}
function object(word: string) {
  const code = word.charCodeAt(word.length - 1) - 0xac00
  return word + (code >= 0 && code < 11172 && code % 28 ? '을' : '를')
}
export function conflictMessage(marks: EditMark[], latest: Versioned) {
  const [first, ...rest] = marks
  if (!first) return ''
  const who = editorOf(latest)
  if (first.previous && !rest.length)
    return `${who} ${object(first.label)} 수정했어요. 확인한 뒤 다시 저장해 주세요.`
  const target = rest.length ? `표시한 칸 ${marks.length}개를` : object(first.label)
  return `${who} 먼저 수정했어요. ${target} 확인해 주세요.`
}
export function markText({ previous, text }: EditMark, latest: Versioned) {
  if (previous) return `바꾸기 전 값 · ${text}`
  return `${latest.updatedBy ? editorOf(latest) + ' 저장한 값' : '먼저 저장된 값'} · ${text}`
}
export const mergedMessage = (latest: Versioned) => `${editorOf(latest)} 바꾼 내용과 합쳐 저장했어요.`
