// A shift from an earlier work day that nobody clocked out of. It no longer counts as work in
// progress: the member asks HR to correct it, and it never blocks today's clock-in. The hours keep
// a night shift that runs past midnight open, so it can still be ended normally.
const past = (start: string, workDate: string, zone: string) =>
  `(${start}<=now()-interval '18 hours' AND ${workDate}<(now() AT TIME ZONE ${zone})::date)`

export const missedShift = (row = 'staff_shifts') =>
  `(${row}.effective_end IS NULL AND ${row}.auto_end IS NULL AND ${past(`${row}.effective_start`, `${row}.work_date`, `${row}.time_zone`)})`

// The same rule for a blocked clock-in that is still waiting for HR without a clock-out.
export const missedRequest = `(status='pending' AND blocked_shift IS NOT NULL AND requested_end IS NULL AND ${past(
  'requested_start',
  "(blocked_shift->>'workDate')::date",
  "(blocked_shift->>'timeZone')",
)})`
