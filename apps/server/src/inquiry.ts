import { fail, seal } from './core'
import { deliver, inquiryLetter, inquiryRecipient } from './password-mail'

export interface Inquiry {
  company: string
  name: string
  email: string
  phone: string
  people: string
  body: string
}
const sizes = ['20명 이하', '21~50명', '51~100명', '101명 이상']
const hour = 60 * 60 * 1000
// Password mails share the provider's daily allowance of 100, so inquiries may take only part of it.
const limits = { source: { count: 5, time: hour }, all: { count: 30, time: 24 * hour } }
let recent: Array<{ source: string; at: number }> = []

function line(value: unknown, longest: number, optional = false) {
  // A tab or line break pasted into a field is only a space.
  const text = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : ''
  if (text.length > longest || /\p{Cc}/u.test(text) || (!text && !optional)) fail(422, 'INVALID_INPUT')
  return text
}
function read(input: unknown): Inquiry {
  const given = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const body = typeof given.body === 'string' ? given.body.trim() : ''
  const email = line(given.email, 254)
  const people = line(given.people, 20)
  if (
    body.length > 20_000 ||
    !sizes.includes(people) ||
    !/^[\w.!#$%&'*+/=?^`{|}~-]+@[a-z\d-]+(?:\.[a-z\d-]+)+$/i.test(email)
  )
    fail(422, 'INVALID_INPUT')
  return {
    company: line(given.company, 200),
    name: line(given.name, 200),
    email,
    phone: line(given.phone, 200, true),
    people,
    body,
  }
}
/** Mails an inquiry from the landing page. It is not stored, so it succeeds only once the provider has it. */
export async function sendInquiry(input: unknown, source: string) {
  const inquiry = read(input)
  const recipient = inquiryRecipient()
  const now = Date.now()
  recent = recent.filter(({ at }) => now - at < limits.all.time)
  const mine = recent.filter((sent) => sent.source === source && now - sent.at < limits.source.time)
  if (recent.length >= limits.all.count || mine.length >= limits.source.count) fail(429, 'RATE_LIMITED')
  const attempt = { source, at: now }
  recent.push(attempt)
  // The same inquiry sent again, for example after a lost answer, is the same mail for the provider.
  const id = seal('inquiry-v1', inquiry)
  try {
    await deliver(id, recipient, 'inquiry-' + id, inquiryLetter(inquiry), inquiry.email)
  } catch (error) {
    // Nobody is told about a failure, so trying again must not use up the visitor's share.
    recent = recent.filter((sent) => sent !== attempt)
    throw error
  }
}
