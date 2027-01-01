import type { Schema } from '@mingle/contracts'
import { quoteOf } from './mail-html'

export type Recipient = { address: string; name: string; memberId?: string }
export type Content = {
  to: Recipient[]
  cc: Recipient[]
  bcc: Recipient[]
  subject: string
  body: string
}
/** What a new mail begins with, before anything is saved. */
export type Start = {
  content: Content
  /** The HTML original that follows the text. */
  quote?: string
  /** Files that come along from another of my mails. */
  files?: Schema['MailFile'][]
  filesFrom?: string
}
export type Way = 'reply' | 'replyAll' | 'forward' | 'resend'
export const blank: Content = { to: [], cc: [], bcc: [], subject: '', body: '' }
export const bodyLimit = 30000
const subjectLimit = 200
const quoteLimit = 500000

// Checked again by the server when the mail is sent.
export const isAddress = (text: string) => /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>.]+$/.test(text)
export const labelOf = ({ name, address }: Recipient) => (name === address ? address : `${name} (${address})`)

function titled(prefix: string, subject: string) {
  const known = prefix === 'Re: ' ? /^\s*re\s*:/i : /^\s*(?:fwd?|fw)\s*:/i
  return (known.test(subject) ? subject : prefix + subject).slice(0, subjectLimit)
}
function unique(people: Recipient[], without: Recipient[] = []) {
  const seen = new Set(without.map((p) => p.address))
  return people.filter((p) => !seen.has(p.address) && seen.add(p.address))
}
/** The HTML original, or nothing when it is plain text, cannot be shown or is too large to pass on; then its text is used. */
function originalOf(mail: Schema['Mail']) {
  if (mail.html === undefined && mail.quote === undefined) return
  const quote = quoteOf(mail)
  return quote === undefined || new Blob([quote]).size > quoteLimit ? undefined : quote
}
/** The text under the new one. An HTML original follows as itself, so here only its heading is written. */
function under(heading: string, mail: Schema['Mail'], quote?: string) {
  if (quote !== undefined) return `\n\n${heading}`
  const room = bodyLimit - heading.length - 2000
  const text =
    mail.body.length > room ? mail.body.slice(0, room) + '\n(길어서 뒷부분은 생략했어요)' : mail.body
  return `\n\n${heading}\n${text}`
}

/** Blind copies are never carried over: not as recipients, and not in the heading above the original. */
export function startFrom(mail: Schema['Mail'], way: Way, me: string, zone: string): Start {
  const { from, to, cc, bcc = [], subject } = mail
  if (way === 'resend') {
    const failed = new Set(mail.failures?.map((f) => f.address))
    const missed = (people: Recipient[]) => people.filter((p) => failed.has(p.address))
    return {
      content: { to: missed(to), cc: missed(cc), bcc: missed(bcc), subject, body: mail.body },
      quote: mail.quote,
      files: mail.files,
      filesFrom: mail.files.length ? mail.id : undefined,
    }
  }
  const at = new Date(mail.at).toLocaleString('ko-KR', {
    dateStyle: 'long',
    timeStyle: 'short',
    hourCycle: 'h23',
    timeZone: zone,
  })
  const quote = originalOf(mail)
  if (way === 'forward') {
    const lines = [
      '--- 전달한 메일 ---',
      `보낸 사람: ${labelOf(from)}`,
      `보낸 날짜: ${at}`,
      `제목: ${subject}`,
      `받는 사람: ${to.map(labelOf).join(', ')}`,
      ...(cc.length ? [`참조: ${cc.map(labelOf).join(', ')}`] : []),
      '',
    ]
    return {
      content: { ...blank, subject: titled('Fwd: ', subject), body: under(lines.join('\n'), mail, quote) },
      quote,
      files: mail.files,
      filesFrom: mail.files.length ? mail.id : undefined,
    }
  }
  // Answering my own sent mail writes to the same people again.
  const others = (people: Recipient[]) => people.filter((p) => mail.sent || p.memberId !== me)
  const first = mail.sent ? to : [from]
  const all = way === 'replyAll' ? unique([...first, ...others(to)]) : first
  return {
    content: {
      to: all,
      cc: way === 'replyAll' ? unique(others(cc), all) : [],
      bcc: [],
      subject: titled('Re: ', subject),
      body: under(`--- ${at}, ${labelOf(from)}님이 쓴 메일 ---`, mail, quote),
    },
    quote,
  }
}
/** Whether answering everyone would reach anyone besides a plain answer. */
export function hasOthers(mail: Schema['Mail'], me: string) {
  const answer = (way: Way) => {
    const { to, cc } = startFrom({ ...mail, html: undefined, quote: undefined }, way, me, 'UTC').content
    return to.length + cc.length
  }
  return answer('replyAll') > answer('reply')
}
