// Hangul syllables to letters, following the sounds the Revised Romanization writes for most names.
const onsets = 'g kk n d tt r m b pp s ss  j jj ch k t p h'.split(' ')
const vowels = 'a ae ya yae eo e yeo ye o wa wae oe yo u wo we wi yu eu ui i'.split(' ')
const codas = ' k k k n n n t l k m l l l p l m p p t t ng t t k t p t'.split(' ')
// A final consonant read into the next syllable when that one starts with a vowel.
const linked: Record<number, string> = {
  1: 'g',
  2: 'kk',
  7: 'd',
  8: 'r',
  17: 'b',
  19: 's',
  20: 'ss',
  22: 'j',
  23: 'ch',
  27: '',
}
const silent = 11

function romanize(text: string) {
  const parts = Array.from(text, (letter) => {
    const index = letter.charCodeAt(0) - 0xac00
    return index >= 0 && index < 11172
      ? { onset: Math.floor(index / 588), vowel: Math.floor((index % 588) / 28), coda: index % 28 }
      : letter
  })
  return parts
    .map((part, i) => {
      if (typeof part === 'string') return part
      const before = parts[i - 1]
      const next = parts[i + 1]
      const doubled = typeof before === 'object' && codas[before.coda] === 'l' && onsets[part.onset] === 'r'
      const coda =
        typeof next === 'object' && next.onset === silent && part.coda in linked
          ? linked[part.coda]
          : codas[part.coda]
      return (doubled ? 'l' : onsets[part.onset]) + vowels[part.vowel] + coda
    })
    .join('')
}

const plain = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '')
// The server refuses these as company codes.
const reserved = ['app', 'admin', 'auth', 'api', 'www', 'help']

/** A code to start from, made from the company's name. Empty when the name gives nothing to go on. */
export function suggestedCode(name: string, used: string[]) {
  const short = name.replace(/주식회사|유한회사|컴퍼니|\(주\)|\(유\)|㈜/g, ' ')
  const english = plain(short)
  const found = [/[a-z]/.test(english) ? english : '', plain(romanize(short)), plain(romanize(name))].find(
    (code) => code.length >= 3,
  )
  if (!found) return ''
  const base = (/^[0-9]/.test(found) ? 'co' + found : found).slice(0, 32)
  const taken = new Set([...reserved, ...used])
  let code = base
  for (let n = 2; taken.has(code); n++) code = base.slice(0, 32 - String(n).length) + n
  return code
}
