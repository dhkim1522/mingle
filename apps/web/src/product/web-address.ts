// Only plain http and https addresses, and only the letters every address is written with. A name with other
// letters may look like one it is not, and a sign-in part before "@" hides where the address really goes.
// A server name is at most 253 letters and is taken whole or not at all.
// Korean is taken in after a separator, as in /w/한글, but not right after a word: there it is a particle.
const address =
  /https?:\/\/[a-z\d](?:[a-z\d.-]{0,251}[a-z\d])?(?![.-]*\w)(?::\d{1,5})?(?![^\s/?#]*@|[a-z\d.-]*(?![가-힣])[^\P{L}a-z])(?:[/?#](?:[/=_+\-#][가-힣]+|[\w\-.~:/?#[\]@!$&'()*+,;=%])*)?/giu

/** Punctuation after an address belongs to the sentence, and so does a bracket opened before the address. */
function withoutEnding(found: string) {
  const extra = { ')': 0, ']': 0 }
  for (const letter of found) {
    if (letter === '(') extra[')']--
    else if (letter === '[') extra[']']--
    else if (letter === ')' || letter === ']') extra[letter]++
  }
  let end = found.length
  for (; end; end--) {
    const last = found[end - 1]!
    if ((last === ')' || last === ']') && extra[last] > 0) extra[last]--
    else if (!".,!?:;'*".includes(last)) break
  }
  return found.slice(0, end)
}

/** The text in pieces, every other one an address. What is shown is exactly what is opened. */
export function splitAddresses(text: string) {
  const parts: string[] = []
  let from = 0
  for (const { 0: found, index } of text.matchAll(address)) {
    const link = withoutEnding(found)
    if (!URL.canParse(link)) continue
    parts.push(text.slice(from, index), link)
    from = index + link.length
  }
  return [...parts, text.slice(from)]
}
