import { type Access, fail, tag, type Reply } from './core'
import { gapOperations, gaps, replayGaps } from './shift-gaps'
import { corrections, hours, replayHours, requests, shiftList } from './staff-hours'
import { worklog, worklogOperations } from './staff-worklog'
import { history, personnel, records, replayPersonnel, versions } from './staff-records'
export { contractFile } from './staff-records'

const hourOperations = new Set([
  'listShifts',
  'getCurrentShift',
  'getShift',
  'clockIn',
  'clockOut',
  'requestCorrection',
  'requestOvertime',
  'requestDayOvertime',
  'requestBlockedShift',
  'endBlockedShift',
  'listMyCorrections',
  'listCorrections',
  'decideCorrection',
  'getShiftReview',
  'decideShiftReview',
  'listMissingDays',
  'requestMissingDay',
])

export async function staff(ctx: Access): Promise<Reply> {
  if (gapOperations.has(ctx.op)) return gaps(ctx)
  if (worklogOperations.has(ctx.op)) return worklog(ctx)
  return hourOperations.has(ctx.op) ? hours(ctx) : personnel(ctx)
}
export async function replayStaff(ctx: Access, id: string): Promise<Reply> {
  if (gapOperations.has(ctx.op)) return replayGaps(ctx, id)
  return hourOperations.has(ctx.op) ? replayHours(ctx, id) : replayPersonnel(ctx, id)
}

type Row = { id: string; etag: string; value: unknown }
function wrap(value: { id: string; etag?: string }): Row {
  return { id: value.id, etag: value.etag ?? tag(1), value }
}

export async function staffRows(ctx: Access, collection: string, id?: string): Promise<Row[]> {
  if (ctx.surface !== 'platform' || !ctx.scope) fail(403, 'FORBIDDEN')
  const { memberId, teamId } = ctx.query
  switch (collection) {
    case 'shifts':
      return (await shiftList(ctx, memberId, id)).map(({ plannedStart, plannedEnd, ...shift }) => wrap(shift))
    case 'corrections':
      return (await corrections(ctx, memberId, id)).map(wrap)
    case 'correctionRequests':
      return (await requests(ctx, memberId, id)).map(wrap)
    case 'records':
      return (await records(ctx, memberId, id, teamId)).map(wrap)
    case 'history':
      return (await history(ctx, memberId, id)).map(wrap)
    case 'contracts': {
      const all = await versions(ctx, memberId)
      const seen = new Set<string>()
      return all
        .map((value) => {
          const key = seen.has(value.id) ? value.versionId : value.id
          seen.add(value.id)
          return { id: key, etag: value.etag, value }
        })
        .filter((row) => !id || row.id === id)
    }
    default:
      return fail(404, 'NOT_FOUND')
  }
}
