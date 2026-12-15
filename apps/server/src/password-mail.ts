import { mkdir, writeFile, rename } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { Pool } from 'pg'
import { local, origin, pilot } from './config'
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
function message(row: Delivery) {
  const first = row.first
  const url = origin + '/login#' + (first ? 'setup' : 'reset') + '=' + row.link_nonce + '.' + signature(row)
  const subject = first ? '밍글 계정이 만들어졌어요' : '비밀번호 재설정 안내'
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
  const html = `<!doctype html><html lang="ko"><meta charset="utf-8"><body style="background:#f7f8fc;padding:16px;font:14px/1.55 sans-serif;color:#222540">
 <main style="background:white;max-width:464px;margin:auto;padding:28px 23px;border:1px solid #e3e6f1;border-radius:19px">
 <b style="font-size:22px;color:#6451ce">Mingle</b>
 <h2>${subject}</h2><p>${escapeText(copy)}</p>
 <div style="border-radius:14px;background:#f7f8fc;padding:17px;overflow-wrap:anywhere">아이디 &nbsp; <b>${escapeText(row.email)}</b><br>유효 기간 &nbsp; <b>발송 후 ${duration}</b></div>
 <a style="display:block;background:#6451ce;border-radius:12px;color:white;text-decoration:none;text-align:center;font-weight:bold;padding:13px;margin:17px 0" href="${url}">${button}</a>
 <small style="color:#68718c">${note}</small></main></body></html>`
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
    body: JSON.stringify({ ...body, from: settings.from }),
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
  if (running) return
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
