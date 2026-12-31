type Known = { code?: unknown; table?: unknown; constraint?: unknown; statusCode?: unknown }
// The engine's own sentences about our code. Others of the same kind quote values, such as a header or address.
const mistakes = [
  /^Cannot (?:read|set) properties of (?:undefined|null) \((?:reading|setting) '[\w$.]{1,40}'\)$/,
  /^[\w$.]{1,80} is not (?:a function|a constructor|defined|iterable)$/,
  /^Cannot access '[\w$]{1,40}' before initialization$/,
]
function kind(error: Error) {
  const { code, table, constraint, statusCode } = error as Known
  const names = [code, table, constraint].filter(
    (part) => typeof part === 'string' && /^[\w.:-]{1,80}$/.test(part),
  )
  // What another service answered with.
  const status = Number.isInteger(statusCode) ? [`HTTP ${statusCode}`] : []
  const own = mistakes.some((sentence) => sentence.test(error.message)) ? [error.message] : []
  return [error.name, ...names, ...status, ...own].join(' · ')
}
/**
 * What went wrong and where, on one line for the log. Messages are left out: the database and parsers quote
 * what people wrote, and others quote keys. Names of tables and constraints are ours.
 */
export function reason(error: unknown) {
  if (!(error instanceof Error)) return 'UNKNOWN'
  // Libraries wrap what happened: a refused connection, or an error of the database.
  const causes: string[] = []
  let { cause } = error
  while (cause instanceof Error && causes.length < 3) {
    causes.push('cause ' + kind(cause))
    cause = cause.cause
  }
  // A stack starts with the message, so only what follows it is taken.
  const places = (error.stack ?? '')
    .replace(error.message, '')
    .split('\n')
    .filter((line) => /^\s+at .*:\d+:\d+\)?$/.test(line) && !/node:|node_modules/.test(line))
    .slice(0, 3)
    .map((line) => line.trim().replace(/\(?(?:file:\/\/)?\/\S*\/([^/\s]+:\d+):\d+\)?$/, '$1'))
  return [kind(error), ...causes, ...places].join(' · ').replace(/\s+/g, ' ')
}
