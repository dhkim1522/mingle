import type { Schema } from '@mingle/contracts'
import { Button, IconTile, Notice } from '@mingle/ui'
import { CompanyLogo } from '@mingle/ui/patterns/people'
import { Building2, ImageIcon, Upload } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Client } from './api'
import { errorMessage } from './controls'

type Logo = Schema['CompanyLogo']
export const logoTypes = ['image/png', 'image/jpeg', 'image/webp']
export const logoLimit = 1048576
const kinds: Record<Logo['mediaType'], string> = {
  'image/png': 'PNG',
  'image/jpeg': 'JPG',
  'image/webp': 'WEBP',
}

// The page's security policy allows data: images, not blob: ones. A logo ID
// never changes its bytes, so one read serves every shell in this tab.
const cache = new Map<string, Promise<string>>()
function read(client: Client, logo: Logo) {
  let url = cache.get(logo.id)
  if (!url) {
    url = client
      .request<Blob>('/company/logo/' + encodeURIComponent(logo.id))
      .then(
        (blob) =>
          new Promise<string>((resolve, reject) => {
            const reader = new FileReader()
            reader.onload = () => resolve(String(reader.result))
            reader.onerror = () => reject(reader.error)
            reader.readAsDataURL(new Blob([blob], { type: logo.mediaType }))
          }),
      )
      .catch((error) => {
        cache.delete(logo.id)
        throw error
      })
    cache.set(logo.id, url)
  }
  return url
}
export function useLogo(client: Client, logo?: Logo) {
  const [state, setState] = useState<{ id: string; url: string }>()
  useEffect(() => {
    if (!logo) return
    let live = true
    read(client, logo).then(
      (url) => live && setState({ id: logo.id, url }),
      () => undefined,
    )
    return () => {
      live = false
    }
  }, [client, logo])
  return state && state.id === logo?.id ? state.url : undefined
}
/** The company's logo for a shell, or nothing so the shell keeps its own mark. */
export function ShellLogo({ client, logo, company }: { client: Client; logo?: Logo; company: string }) {
  const src = useLogo(client, logo)
  return logo ? <CompanyLogo src={src} company={company} /> : null
}

export function LogoCard({
  client,
  company,
  settings,
  onChange,
}: {
  client: Client
  company: string
  settings: Schema['Settings']
  onChange: (settings: Schema['Settings']) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState<'upload' | 'remove'>()
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const { logo } = settings
  const src = useLogo(client, logo)
  const send = async (kind: 'upload' | 'remove', file?: File) => {
    setBusy(kind)
    setError('')
    setDone('')
    try {
      let body: FormData | undefined
      if (file) {
        body = new FormData()
        body.append('file', file)
      }
      const next = await client.request<Schema['Settings']>('/admin/settings/logo', {
        method: kind === 'upload' ? 'PUT' : 'DELETE',
        etag: settings.etag,
        body,
      })
      onChange(next)
      setDone(kind === 'upload' ? '회사 로고를 바꿨어요.' : '회사 로고를 삭제했어요. 기본 표시로 돌아가요.')
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(undefined)
    }
  }
  const pick = (file?: File) => {
    if (!file) return
    if (!logoTypes.includes(file.type)) return setError('PNG·JPG·WEBP 이미지만 올릴 수 있어요.')
    if (file.size > logoLimit) return setError('1MB 이하의 이미지를 선택해 주세요.')
    void send('upload', file)
  }
  return (
    <section className="ma-card ma-logo" aria-busy={busy ? true : undefined}>
      <h2>
        <IconTile icon={ImageIcon} tone="peach" size="section" />
        회사 로고
      </h2>
      <div className="ma-logo-current">
        <span className="ma-logo-preview">
          {logo ? src && <img src={src} alt={company + ' 로고'} /> : <Building2 size={26} aria-hidden />}
        </span>
        <div>
          <strong>{logo ? '등록된 로고' : '등록된 로고가 없어요'}</strong>
          <small>
            {logo
              ? `${kinds[logo.mediaType]} · ${logo.width}×${logo.height}px`
              : '정사각형 · 120×120px 이상 권장'}
          </small>
        </div>
      </div>
      <p className="ma-logo-guide">PNG·JPG·WEBP, 1MB 이하. 메뉴 왼쪽 위 회사 이름 옆에 보여요.</p>
      <input
        ref={input}
        type="file"
        hidden
        accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
        aria-label="회사 로고 파일"
        onChange={(e) => {
          pick(e.currentTarget.files?.[0])
          e.currentTarget.value = ''
        }}
      />
      <div className="mx-inline">
        <Button variant="secondary" disabled={!!busy} onClick={() => input.current?.click()}>
          <Upload size={16} />
          {busy === 'upload' ? '올리는 중…' : logo ? '로고 변경' : '로고 등록'}
        </Button>
        {logo && (
          <Button variant="ghost" disabled={!!busy} onClick={() => void send('remove')}>
            {busy === 'remove' ? '삭제하는 중…' : '삭제'}
          </Button>
        )}
      </div>
      {error && <Notice tone="danger">{error}</Notice>}
      {done && <Notice tone="success">{done}</Notice>}
    </section>
  )
}
