import type { Schema } from '@mingle/contracts'
import { File, FileImage, FileSpreadsheet, FileText, FolderClosed, type LucideIcon } from 'lucide-react'
import type { Directory } from './workspace-data'
import { findProgram, hasMacro } from '../../../server/src/executable'

export type DriveItem = Schema['DriveItem']

export type Grant = Schema['DriveGrant']
export const everyone = '전체 구성원'
/** Where an item is, for lists that mix several places. */
export const placeOf = (item: DriveItem) => item.parentName ?? (item.shared ? '공유 폴더' : '내 드라이브')
export function grantName({ teams, names }: Directory, { kind, id }: Grant) {
  if (kind === 'everyone') return everyone
  const name =
    kind === 'team'
      ? teams.find((team) => team.id === id)?.name
      : names.find((person) => person.id === id)?.displayName
  return name ?? '확인 불가'
}
export const grantNames = (directory: Directory, grants: Grant[] = []) =>
  grants.map((grant) => grantName(directory, grant)).join(', ')
/** The people a team stands for, those of the teams below it included. */
export function teamPeople({ teams, members }: Directory, id: string) {
  const ids = new Set([id])
  for (const known of ids) for (const team of teams) if (team.parentId === known) ids.add(team.id)
  return members.filter((person) => person.teamIds.some((team) => ids.has(team))).map((person) => person.id)
}
/** How many people use a shared folder now, the one who made it included. */
export function peopleCount(directory: Directory, folder: DriveItem) {
  const { members } = directory
  const ids = (folder.sharedWith ?? []).flatMap(({ kind, id }) =>
    kind === 'everyone'
      ? members.map((person) => person.id)
      : kind === 'team'
        ? teamPeople(directory, id ?? '')
        : [id],
  )
  const here = new Set([folder.createdById, ...ids])
  return members.filter((person) => here.has(person.id)).length
}

type Look = { icon: LucideIcon; tone: 'lilac' | 'blue' | 'mint' | 'rose' | 'gray' }
const looks: [RegExp, Look][] = [
  [/\.(?:png|jpe?g|webp|gif|bmp|svg|heic|tiff?)$/i, { icon: FileImage, tone: 'rose' }],
  [/\.(?:xlsx?|xlsb|csv|ods|cell)$/i, { icon: FileSpreadsheet, tone: 'mint' }],
  [/\.(?:pdf|docx?|hwpx?|txt|md|rtf|odt|pptx?)$/i, { icon: FileText, tone: 'blue' }],
]
export const lookOf = (name: string): Look =>
  looks.find(([names]) => names.test(name))?.[1] ?? { icon: File, tone: 'gray' }
export const itemLook = (item: Pick<DriveItem, 'kind' | 'name'>): Look =>
  item.kind === 'folder' ? { icon: FolderClosed, tone: 'lilac' } : lookOf(item.name)

/** 88KB, 3.4MB, 38GB. One decimal while it still tells sizes apart. */
export function sizeText(bytes: number) {
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1023.95 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  const shown = unit === 0 ? Math.ceil(value) : value < 10 ? Math.round(value * 10) / 10 : Math.round(value)
  return shown + units[unit]
}
/** 오늘, 어제, 12월 24일. Another year adds the year. */
export function dayText(iso: string, timeZone: string) {
  const key = (date: Date) => date.toLocaleDateString('en-CA', { timeZone })
  const at = new Date(iso)
  const now = new Date()
  const day = key(at)
  if (day === key(now)) return '오늘'
  const [year, month, date] = key(now).split('-').map(Number)
  if (day === new Date(Date.UTC(year, month - 1, date - 1)).toISOString().slice(0, 10)) return '어제'
  return at.toLocaleDateString('ko-KR', {
    timeZone,
    year: day.startsWith(key(now).slice(0, 4)) ? undefined : 'numeric',
    month: 'long',
    day: 'numeric',
  })
}

const limit = 20 * 1024 * 1024
/** Why a file can not go to the drive, when that is known before sending it. The server checks again. */
export async function uploadProblem(file: File) {
  if (!file.size) return '빈 파일은 올릴 수 없어요'
  if (file.size > limit) return '20MB까지 올릴 수 있어요'
  // Counted as the server stores it: macOS splits each Korean letter into its parts.
  if (file.name.normalize('NFC').trim().length > 180) return '이름이 180자를 넘어요'
  const read = async (start: number, end: number) =>
    new Uint8Array(await file.slice(start, end).arrayBuffer())
  try {
    const found = await findProgram(file.name, file.size, read)
    if (found) return found === 'zip' ? '압축 안에 실행 파일이 있어요' : '실행 파일은 올릴 수 없어요'
    if (await hasMacro(file.name, file.size, read)) return '매크로가 든 문서는 올릴 수 없어요'
  } catch {
    return '파일을 읽지 못했어요'
  }
  return ''
}
