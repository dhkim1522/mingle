/**
 * What went wrong and where, on one line for the log. The message is left out: the database and parsers quote
 * what people wrote. Names of tables and constraints are ours, and so are the properties a TypeError names.
 */
export function reason(error: unknown) {
  if (!(error instanceof Error)) return 'UNKNOWN'
  const { code, table, constraint } = error as { code?: unknown; table?: unknown; constraint?: unknown }
  const known = [code, table, constraint].filter(
    (part) => typeof part === 'string' && /^[\w.:-]+$/.test(part),
  )
  const own =
    error instanceof TypeError || error instanceof ReferenceError ? [error.message.slice(0, 200)] : []
  // A stack starts with the message, so only what follows it is taken.
  const places = (error.stack ?? '')
    .replace(error.message, '')
    .split('\n')
    .filter((line) => /^\s+at .*:\d+:\d+\)?$/.test(line) && !/node:|node_modules/.test(line))
    .slice(0, 3)
    .map((line) => line.trim().replace(/\(?(?:file:\/\/)?\/\S*\/([^/\s]+:\d+):\d+\)?$/, '$1'))
  return [error.name, ...known, ...own, ...places].join(' · ').replace(/\s+/g, ' ')
}
