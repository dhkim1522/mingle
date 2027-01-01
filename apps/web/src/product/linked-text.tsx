import { Fragment } from 'react'
import { splitAddresses } from './web-address'

/** Text people wrote, with its web addresses opening in a new window. `dir` keeps the letters around an
 * address from changing the order it is read in. */
export function LinkedText({ text }: { text: string }) {
  return splitAddresses(text).map((part, index) =>
    index % 2 ? (
      <a key={index} className="msw-link" dir="ltr" href={part} target="_blank" rel="noopener noreferrer">
        {part}
      </a>
    ) : (
      <Fragment key={index}>{part}</Fragment>
    ),
  )
}
