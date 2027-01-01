// Only plain http and https addresses, and only the letters every address is written with. A name with other
// letters may look like one it is not, and a sign-in part before "@" hides where the address really goes.
// Korean is taken in after a separator, as in /w/한글, but not right after a word: there it is a particle.
const address =
  /https?:\/\/[a-z\d](?:[a-z\d.-]*[a-z\d])?(?::\d{1,5})?(?![^\s/?#]*@|[a-z\d.-]*(?![가-힣])[^\P{L}a-z])(?:[/?#](?:[/=_+\-#][가-힣]+|[\w\-.~:/?#[\]@!$&'()*+,;=%])*)?/giu

/** The text in pieces, every other one an address. What is shown is exactly what is opened. */
export function splitAddresses(text: string) {
  const parts: string[] = []
  let from = 0
  for (const { 0: found, index } of text.matchAll(address)) {
    let link = found.replace(/[.,!?:;'*]+$/, '')
    // A bracket that closes one opened before the address is not part of it.
    while (/[)\]]$/.test(link)) {
      const [open, close] = link.endsWith(')') ? ['(', ')'] : ['[', ']']
      if (link.split(open).length >= link.split(close).length) break
      link = link.slice(0, -1).replace(/[.,!?:;'*]+$/, '')
    }
    if (!URL.canParse(link)) continue
    parts.push(text.slice(from, index), link)
    from = index + link.length
  }
  return [...parts, text.slice(from)]
}
