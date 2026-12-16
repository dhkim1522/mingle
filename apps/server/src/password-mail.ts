import { readFileSync } from 'node:fs'
import { mkdir, writeFile, rename } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { Pool } from 'pg'
import { local, origin, pilot, passwordLinksEnabled } from './config'
import { fail, seal } from './core'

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
// The sandbox address is an allowlist check only, never a substitute recipient.
export function deliverySettings(recipient: string) {
  if (!pilot) return
  const key = process.env.RESEND_API_KEY?.trim()
  const from = process.env.MINGLE_MAIL_FROM?.trim() || 'Mingle <onboarding@resend.dev>'
  const address = (from.match(/<([^<>]+)>$/)?.[1] ?? from).toLowerCase()
  if (!key || !/^[^@\s<>]+@[^@\s<>]+[.][^@\s<>]+$/.test(address) || /[\r\n]/.test(from))
    fail(503, 'MAIL_UNAVAILABLE')
  const allowed = process.env.MINGLE_MAIL_TEST_TO?.trim().toLowerCase()
  if (allowed && recipient.toLowerCase() !== allowed) fail(503, 'MAIL_UNAVAILABLE')
  if (address.endsWith('@resend.dev') && (address !== 'onboarding@resend.dev' || !allowed))
    fail(503, 'MAIL_UNAVAILABLE')
  return { key, from }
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
const fact = (k: string, v: string, p: number) =>
  `<tr><td width="68" style="${base}color:#68718c;padding-top:${p}px">${k}</td><td style="${base}font-weight:700;text-align:right;padding-top:${p}px;word-break:break-all">${v}</td></tr>`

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
  const button = first ? '비밀번호 설정하기' : '비밀번호 재설정하기'
  const note = first
    ? '이 메일을 잘못 받으셨다면 링크를 열지 말고 삭제해 주세요.'
    : '직접 요청하지 않았다면 이 메일을 무시해 주세요. 기존 비밀번호는 그대로 유지돼요.'
  const text = [
    subject,
    copy,
    '아이디 ' + row.email,
    '유효 기간 · 발송 후 ' + duration,
    button,
    url,
    note,
  ].join('\n')
  const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{margin:0} @media(max-width:560px){.box{padding:28px 23px!important}.space{padding-top:14px!important}.title{font-size:19px!important;line-height:28px!important}.info{padding:14px!important}}</style></head><body style="margin:0">
<table ${table} bgcolor="#f7f8fc" style="table-layout:fixed"><tr><td align="center" style="padding:24px 16px">
<table ${table} bgcolor="#ffffff" style="table-layout:fixed;max-width:540px;border:1px solid #e3e6f1;border-radius:19px"><tr><td class="box" style="padding:34px 38px">
<table ${table} style="table-layout:fixed"><tr><td><img alt="Mingle" width="119" height="33" style="display:block;color:#6451ce;font:700 22px Arial" src="${logo}"></td></tr>
<tr><td class="title" role="heading" aria-level="1" style="${base}text-align:left;padding-top:24px;font-size:22px;line-height:32px;font-weight:700;letter-spacing:-.7px">${subject}</td></tr>
<tr><td class="space" style="${base}text-align:left;padding-top:17px">${escapeText(copy)}</td></tr>
<tr><td class="space" style="padding-top:17px"><table ${table} style="table-layout:fixed;border-radius:14px" bgcolor="#f7f8fc"><tr><td class="info" style="padding:17px"><table ${table} style="table-layout:fixed">${fact('아이디', escapeText(row.email), 0)}${fact('유효 기간', '발송 후 ' + duration, 14)}</table></td></tr></table></td></tr>
<tr><td class="space" style="padding-top:17px"><table ${table}><tr><td align="center" bgcolor="#6451ce" style="border-radius:12px"><a href="${url}" style="${base}display:block;text-align:center;color:white;text-decoration:none;line-height:24px;padding:12px 2px;font-size:16px;font-weight:700">${button}</a></td></tr></table></td></tr>
<tr><td style="padding-top:24px"><table ${table}><tr><td style="${base}text-align:left;border-top:1px solid #eceef5;padding-top:17px;color:#68718c;font-size:12px;line-height:18px">${note}</td></tr></table></td></tr>
</table></td></tr></table></td></tr></table>
</body></html>`
  return { to: [row.personal_email], subject, text, html }
}

async function deliver(row: Delivery) {
  const settings = deliverySettings(row.personal_email)
  const body = message(row)
  if (!settings) {
    // Private local mailbox. No network and no credential-bearing output.
    const dir = resolve(local, 'mail')
    await mkdir(dir, { mode: 0o700, recursive: true })
    const file = resolve(dir, row.link_nonce + '.tmp')
    await writeFile(file, body.html, { mode: 0o600 })
    await rename(file, resolve(dir, row.id + '.html'))
    return
  }
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
    headers: {
      Authorization: 'Bearer ' + settings.key,
      'Content-Type': 'application/json',
      'Idempotency-Key': row.link_nonce,
    },
    body: JSON.stringify({
      ...body,
      from: settings.from,
      attachments: [
        { filename: 'mingle.png', content: wordmark, content_id: contentId, content_type: 'image/png' },
      ],
    }),
  })
  if (!response.ok) {
    await response.body?.cancel()
    throw Error('Delivery failed')
  }
  const receipt = (await response.json()) as { id?: unknown }
  if (typeof receipt.id !== 'string' || !receipt.id) throw Error('Missing delivery receipt')
}

// Claim only committed work. A crash or failed delivery leaves a retry due.
// A replacement link has a new nonce, so an old worker cannot clear it.
let running = false
export async function drainMail(pool: Pool) {
  if (!passwordLinksEnabled || running) return
  running = true
  try {
    for (let i = 0; i < 40; i++) {
      const {
        rows: [row],
      } = await pool.query<Delivery>(`UPDATE accounts a SET mail_due=clock_timestamp()+interval '1 minute'
     FROM tenants t WHERE a.company_id=t.id AND t.state='active' AND a.id=(
      SELECT id FROM accounts WHERE mail_due<=clock_timestamp() AND link_expires>clock_timestamp()
       AND link_nonce IS NOT NULL AND NOT archived ORDER BY mail_due LIMIT 1 FOR UPDATE SKIP LOCKED)
     RETURNING a.id,a.company_id,a.email,a.personal_email,a.link_nonce,a.temporary_until IS NOT NULL AS first,a.display_name,t.name AS company`)
      if (!row) break
      try {
        await deliver(row)
        await pool.query('UPDATE accounts SET mail_due=NULL WHERE id=$1 AND link_nonce=$2', [
          row.id,
          row.link_nonce,
        ])
      } catch {
        console.error('Password mail delivery deferred')
      }
    }
  } catch {
    console.error('Password mail queue unavailable')
  } finally {
    running = false
  }
}
