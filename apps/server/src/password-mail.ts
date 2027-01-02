import { readFileSync } from 'node:fs'
import { mkdir, writeFile, rename } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { Pool } from 'pg'
import { local, origin, pilot, passwordLinksEnabled } from './config'
import { type Access, ApiFailure, fail, seal } from './core'
import { reason } from './failure'
import type { Inquiry } from './inquiry'

export interface LinkRow {
  id: string
  company_id: string
  email: string
  personal_email: string
  link_nonce: string
  first: boolean
}
type Delivery = LinkRow & { display_name: string; company: string }
export function signature(row: LinkRow) {
  return seal('password-link-v1', row.company_id, row.id, row.personal_email, row.first, row.link_nonce)
}
/** Shown to the account's own user or administrator, never to someone who is signed out. */
export function mask(address: string) {
  const [name, domain] = address.split('@')
  return name.slice(0, Math.min(2, name.length - 1)) + '******@' + domain
}
/** The 6 digits of one mail. Derived when needed and never stored. */
export function recoveryCode(mail: string, account: string, address: string) {
  const digest = Buffer.from(seal('recovery-code-v1', mail, account, address), 'base64url')
  return String(digest.readUIntBE(0, 6) % 1_000_000).padStart(6, '0')
}
type SignInChange = 'otpRegistered' | 'recoveryCodeUsed' | 'passwordChanged'
/** Records a change to how the operator signs in. The mail about it leaves once the change is committed. */
export async function recordSignInChange(ctx: Access, operator: string, action: SignInChange) {
  await ctx.db.query(
    "INSERT INTO global_activity(owner_id,action,result,mail_due) VALUES($1,$2,'allowed',clock_timestamp())",
    [operator, action],
  )
  ctx.mail = true
}
type Notice = 'recoveryChanged' | 'passwordChanged'
/** Tells the account's owner about a change. An address that cannot be reached never blocks the change. */
export async function queueNotice(ctx: Access, account: string, kind: Notice, recipient: string | null) {
  if (!passwordLinksEnabled || !recipient) return
  try {
    deliverySettings(recipient)
  } catch (error) {
    if (error instanceof ApiFailure) return
    throw error
  }
  await ctx.db.query(
    `INSERT INTO account_mails(company_id,account_id,kind,recipient,expires_at)
     VALUES($1,$2,$3,$4,clock_timestamp()+interval '1 day')`,
    [ctx.tenant, account, kind, recipient],
  )
  ctx.mail = true
}
// The sandbox address is an allowlist check only, never a substitute recipient.
// Without a recipient only the server's own settings are checked.
export function deliverySettings(recipient?: string) {
  if (!pilot) return
  const key = process.env.RESEND_API_KEY?.trim()
  const from = process.env.MINGLE_MAIL_FROM?.trim() || 'Mingle <onboarding@resend.dev>'
  const address = (from.match(/<([^<>]+)>$/)?.[1] ?? from).toLowerCase()
  if (!key || !/^[^@\s<>]+@[^@\s<>]+[.][^@\s<>]+$/.test(address) || /[\r\n]/.test(from))
    fail(503, 'MAIL_UNAVAILABLE')
  const allowed = process.env.MINGLE_MAIL_TEST_TO?.trim().toLowerCase()
  if (allowed && recipient && recipient.toLowerCase() !== allowed) fail(503, 'MAIL_UNAVAILABLE')
  if (address.endsWith('@resend.dev') && (address !== 'onboarding@resend.dev' || !allowed))
    fail(503, 'MAIL_UNAVAILABLE')
  return { key, from }
}
/** Where inquiries from the landing page and notices to the operator go. A server setting, never part of a page. */
export function inquiryRecipient() {
  if (!pilot) return 'inquiry@mingle.test'
  const address = process.env.MINGLE_INQUIRY_TO?.trim() || process.env.MINGLE_MAIL_TEST_TO?.trim()
  return address || fail(503, 'MAIL_UNAVAILABLE')
}
function escapeText(s: string) {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}
// Keep essential styles inline when webmail drops the head or rewrites semantic elements.
const wordmark = readFileSync(resolve(__dirname, 'wordmark-mail.png'), 'base64')
const contentId = 'mingle-wordmark'
const logo = pilot ? 'cid:' + contentId : 'data:image/png;base64,' + wordmark
const base =
  'font-family:Apple SD Gothic Neo,Malgun Gothic,Arial,sans-serif;font-size:14px;line-height:22px;color:#222540;letter-spacing:-.35px;word-break:keep-all;overflow-wrap:anywhere;'
const table = 'role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"'
const fact = (k: string, v: string, p: number, width: number) =>
  `<tr><td width="${width}" style="${base}color:#68718c;padding-top:${p}px">${k}</td><td style="${base}font-weight:700;text-align:right;padding-top:${p}px;word-break:break-all">${v}</td></tr>`

const digitsRow = (digits: string) =>
  `<tr><td class="space" style="${base}text-align:center;padding-top:17px;font-size:30px;line-height:40px;font-weight:700;letter-spacing:6px">${digits}</td></tr>\n`

interface Letter {
  subject: string
  copy?: string
  facts?: [string, string][]
  digits?: string
  link?: { url: string; label: string }
  /** What somebody wrote, with its line breaks. */
  words?: string
  note?: string
}
function letter({ subject, copy, facts = [], digits, link, words, note }: Letter) {
  const width = facts.some(([name]) => name.length > 5) ? 104 : 68
  const text = [
    subject,
    ...(copy ? [copy] : []),
    ...(digits ? [digits] : []),
    ...facts.map(([name, value]) => name + (name === '유효 기간' ? ' · ' : ' ') + value),
    ...(link ? [link.label, link.url] : []),
    ...(words ? [words] : []),
    ...(note ? [note] : []),
  ].join('\n')
  const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{margin:0} @media(max-width:560px){.box{padding:28px 23px!important}.space{padding-top:14px!important}.title{font-size:19px!important;line-height:28px!important}.info{padding:14px!important}}</style></head><body style="margin:0">
<table ${table} bgcolor="#f7f8fc" style="table-layout:fixed"><tr><td align="center" style="padding:24px 16px">
<table ${table} bgcolor="#ffffff" style="table-layout:fixed;max-width:540px;border:1px solid #e3e6f1;border-radius:19px"><tr><td class="box" style="padding:34px 38px">
<table ${table} style="table-layout:fixed"><tr><td><img alt="Mingle" width="119" height="33" style="display:block;color:#6451ce;font:700 22px Arial" src="${logo}"></td></tr>
<tr><td class="title" role="heading" aria-level="1" style="${base}text-align:left;padding-top:24px;font-size:22px;line-height:32px;font-weight:700;letter-spacing:-.7px">${escapeText(subject)}</td></tr>
${copy ? `<tr><td class="space" style="${base}text-align:left;padding-top:17px">${escapeText(copy)}</td></tr>` : ''}
${digits ? digitsRow(digits) : ''}${facts.length ? `<tr><td class="space" style="padding-top:17px"><table ${table} style="table-layout:fixed;border-radius:14px" bgcolor="#f7f8fc"><tr><td class="info" style="padding:17px"><table ${table} style="table-layout:fixed">${facts.map(([name, value], at) => fact(name, escapeText(value), at ? 14 : 0, width)).join('')}</table></td></tr></table></td></tr>` : ''}
${link ? `<tr><td class="space" style="padding-top:17px"><table ${table}><tr><td align="center" bgcolor="#6451ce" style="border-radius:12px"><a href="${link.url}" style="${base}display:block;text-align:center;color:white;text-decoration:none;line-height:24px;padding:12px 2px;font-size:16px;font-weight:700">${link.label}</a></td></tr></table></td></tr>` : ''}
${words ? `<tr><td class="space" style="${base}text-align:left;padding-top:17px">${escapeText(words).replace(/\r?\n/g, '<br>')}</td></tr>` : ''}
${note ? `<tr><td style="padding-top:24px"><table ${table}><tr><td style="${base}text-align:left;border-top:1px solid #eceef5;padding-top:17px;color:#68718c;font-size:12px;line-height:18px">${note}</td></tr></table></td></tr>` : ''}
</table></td></tr></table></td></tr></table>
</body></html>`
  return { subject, text, html }
}
function message(row: Delivery) {
  const first = row.first
  const url = origin + '/login#' + (first ? 'setup' : 'reset') + '=' + row.link_nonce + '.' + signature(row)
  const subject = first ? '계정 생성이 완료되었어요.' : '비밀번호 재설정 안내'
  const copy =
    row.display_name +
    '님, ' +
    (first
      ? row.company + '에서 사용할 비밀번호를 설정해 주세요.'
      : '아래 버튼을 눌러 새 비밀번호를 설정해 주세요.')
  const duration = first ? '72시간' : '30분'
  const button = first ? '비밀번호 설정' : '비밀번호 재설정'
  const note = first
    ? '이 메일을 잘못 받으셨다면 링크를 열지 말고 삭제해 주세요.'
    : '직접 요청하지 않았다면 이 메일을 무시해 주세요. 기존 비밀번호는 그대로 유지돼요.'
  return letter({
    subject,
    copy,
    facts: [
      ['아이디', row.email],
      ['유효 기간', '발송 후 ' + duration],
    ],
    link: { url, label: button },
    note,
  })
}

type AccountMail = {
  id: string
  account_id: string
  kind: 'recoveryCode' | Notice
  recipient: string
  email: string
  display_name: string
}
const askAdmin = '직접 바꾸지 않았다면 관리자에게 바로 알려 주세요.'
function accountMessage(row: AccountMail) {
  // The address is not confirmed yet and may be someone else's, so this mail names no person or company.
  if (row.kind === 'recoveryCode')
    return letter({
      subject: '복구 이메일 확인',
      copy: '아래 6자리 숫자를 복구 이메일 창에 입력해 주세요.',
      digits: recoveryCode(row.id, row.account_id, row.recipient),
      facts: [['유효 기간', '요청 후 10분']],
      note: '직접 요청하지 않았다면 이 메일을 무시해 주세요.',
    })
  return letter({
    ...(row.kind === 'recoveryChanged'
      ? {
          subject: '복구 이메일이 변경됐어요.',
          copy: row.display_name + '님, 앞으로 비밀번호 재설정 메일은 새 주소로 보내요.',
        }
      : {
          subject: '비밀번호가 변경됐어요.',
          copy: row.display_name + '님, 모든 기기에서 로그아웃됐어요. 새 비밀번호로 다시 로그인해 주세요.',
        }),
    facts: [['아이디', row.email]],
    note: askAdmin,
  })
}

type OperatorNotice = { id: string; action: SignInChange; at: Date; email: string }
const clock = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})
/** 2027. 1. 2. 15:20. Put together here, because the separators differ between versions of Node.js. */
function minute(at: Date) {
  const part = Object.fromEntries(clock.formatToParts(at).map(({ type, value }) => [type, value]))
  return `${part.year}. ${part.month}. ${part.day}. ${part.hour}:${part.minute}`
}
const askServer = '않았다면 서버 관리자에게 바로 알려 주세요.'
function operatorMessage({ action, at, email }: OperatorNotice) {
  const facts = (name: string): [string, string][] => [
    ['아이디', email],
    [name, minute(at)],
  ]
  if (action === 'otpRegistered')
    return letter({
      subject: '인증 앱이 등록됐어요.',
      copy: '앞으로 새 인증 앱의 숫자로 로그인해 주세요.',
      facts: facts('등록 시각'),
      note: '직접 등록하지 ' + askServer,
    })
  if (action === 'recoveryCodeUsed')
    return letter({
      subject: '복구 코드를 사용했어요.',
      copy: '사용한 복구 코드는 다시 쓸 수 없어요.',
      facts: facts('사용 시각'),
      note: '직접 사용하지 ' + askServer,
    })
  return letter({
    subject: '비밀번호가 변경됐어요.',
    copy: '모든 기기에서 로그아웃됐어요. 새 비밀번호로 다시 로그인해 주세요.',
    facts: facts('변경 시각'),
    note: '직접 바꾸지 ' + askServer,
  })
}

export const inquiryLetter = ({ company, name, email, phone, people, body }: Inquiry) =>
  letter({
    subject: company + '에서 도입 문의가 왔어요',
    facts: [
      ['이름', name],
      ['이메일', email],
      ...(phone ? ([['연락처', phone]] as [string, string][]) : []),
      ['예상 사용 인원', people],
    ],
    words: body,
  })

/** `id` makes a retry the same mail for the provider; `file` names it in the local mailbox. */
export async function deliver(
  id: string,
  recipient: string,
  file: string,
  body: ReturnType<typeof letter>,
  replyTo?: string,
) {
  const settings = deliverySettings(recipient)
  if (!settings) {
    // Private local mailbox. No network and no credential-bearing output.
    const dir = resolve(local, 'mail')
    await mkdir(dir, { mode: 0o700, recursive: true })
    const draft = resolve(dir, id + '.tmp')
    await writeFile(draft, body.html, { mode: 0o600 })
    await rename(draft, resolve(dir, file + '.html'))
    return
  }
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
    headers: {
      Authorization: 'Bearer ' + settings.key,
      'Content-Type': 'application/json',
      'Idempotency-Key': id,
    },
    body: JSON.stringify({
      ...body,
      to: [recipient],
      from: settings.from,
      ...(replyTo ? { reply_to: replyTo } : {}),
      attachments: [
        { filename: 'mingle.png', content: wordmark, content_id: contentId, content_type: 'image/png' },
      ],
    }),
  })
  if (!response.ok) {
    await response.body?.cancel()
    throw Object.assign(Error('Delivery failed'), { statusCode: response.status })
  }
  const receipt = (await response.json()) as { id?: unknown }
  if (typeof receipt.id !== 'string' || !receipt.id) throw Error('Missing delivery receipt')
}

// Claim only committed work. A crash or failed delivery leaves a retry due.
// A replacement link has a new nonce, so an old worker cannot clear it.
async function sendLinks(pool: Pool) {
  for (let i = 0; i < 40; i++) {
    const {
      rows: [row],
    } = await pool.query<Delivery>(`UPDATE accounts a SET mail_due=clock_timestamp()+interval '1 minute'
     FROM tenants t WHERE a.company_id=t.id AND t.state='active' AND a.id=(
      SELECT id FROM accounts WHERE mail_due<=clock_timestamp() AND link_expires>clock_timestamp()
       AND link_nonce IS NOT NULL AND NOT archived ORDER BY mail_due LIMIT 1 FOR UPDATE SKIP LOCKED)
     RETURNING a.id,a.company_id,a.email,a.personal_email,a.link_nonce,a.temporary_until IS NOT NULL AS first,a.display_name,t.name AS company`)
    if (!row) return
    try {
      await deliver(row.link_nonce, row.personal_email, row.id, message(row))
      await pool.query('UPDATE accounts SET mail_due=NULL WHERE id=$1 AND link_nonce=$2', [
        row.id,
        row.link_nonce,
      ])
    } catch (error) {
      console.error('Password mail delivery deferred', reason(error))
    }
  }
}
async function sendAccountMails(pool: Pool) {
  for (let i = 0; i < 40; i++) {
    const {
      rows: [row],
    } = await pool.query<AccountMail>(`UPDATE account_mails q SET due=clock_timestamp()+interval '1 minute'
     FROM accounts a WHERE a.company_id=q.company_id AND a.id=q.account_id AND q.id=(
      SELECT id FROM account_mails WHERE due<=clock_timestamp() AND expires_at>clock_timestamp()
       ORDER BY due LIMIT 1 FOR UPDATE SKIP LOCKED)
     RETURNING q.id,q.account_id,q.kind,q.recipient,a.email,a.display_name`)
    if (!row) return
    try {
      await deliver(row.id, row.recipient, row.account_id + '-' + row.kind, accountMessage(row))
      await pool.query('DELETE FROM account_mails WHERE id=$1', [row.id])
    } catch (error) {
      console.error('Account mail delivery deferred', reason(error))
    }
  }
}
/** Needs no password links: the operator's mail goes to an address from the server's settings. */
async function sendOperatorNotices(pool: Pool) {
  let recipient: string
  try {
    recipient = inquiryRecipient()
    deliverySettings(recipient)
  } catch (error) {
    // Mail is not set up here. The entry stays in the operator's history.
    if (error instanceof ApiFailure) return
    throw error
  }
  for (let i = 0; i < 40; i++) {
    const {
      rows: [row],
    } =
      await pool.query<OperatorNotice>(`UPDATE global_activity g SET mail_due=clock_timestamp()+interval '1 minute'
     FROM accounts a WHERE a.id=g.owner_id AND g.id=(
      SELECT id FROM global_activity WHERE mail_due<=clock_timestamp() AND at>clock_timestamp()-interval '1 day'
       ORDER BY mail_due LIMIT 1 FOR UPDATE SKIP LOCKED)
     RETURNING g.id,g.action,g.at,a.email`)
    if (!row) return
    try {
      await deliver(row.id, recipient, 'operator-' + row.action, operatorMessage(row))
      await pool.query('UPDATE global_activity SET mail_due=NULL WHERE id=$1', [row.id])
    } catch (error) {
      console.error('Operator mail delivery deferred', reason(error))
    }
  }
}
let running = false
let again = false
export async function drainMail(pool: Pool) {
  // Someone may be waiting for digits, so mail queued during a run does not wait for the next timer.
  again = true
  if (running) return
  running = true
  try {
    while (again) {
      again = false
      await sendOperatorNotices(pool)
      if (!passwordLinksEnabled) continue
      await sendLinks(pool)
      await sendAccountMails(pool)
    }
  } catch (error) {
    console.error('Password mail queue unavailable', reason(error))
  } finally {
    running = false
  }
}
