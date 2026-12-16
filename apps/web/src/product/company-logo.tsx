import type { Schema } from '@mingle/contracts'
import { Button, IconTile, Modal, Notice } from '@mingle/ui'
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
const sessions = new WeakMap<Client, Map<string, Promise<string>>>()
function read(client: Client, logo: Logo) {
  const cache = sessions.get(client) ?? new Map<string, Promise<string>>()
  sessions.set(client, cache)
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
    cache.clear()
    cache.set(logo.id, url)
  }
  return url
}
export function useLogo(client: Client, logo?: Logo) {
  const [state, setState] = useState<{ client: Client; id: string; url?: string }>()
  useEffect(() => {
    if (!logo) return
    let live = true
    read(client, logo).then(
      (url) => live && setState({ client, id: logo.id, url }),
      () => live && setState({ client, id: logo.id }),
    )
    return () => {
      live = false
    }
  }, [client, logo])
  return state?.client === client && state.id === logo?.id ? (state.url ?? null) : undefined
}
/** The company's logo for a shell, or nothing so the shell keeps its own mark. */
export function ShellLogo({ client, logo, company }: { client: Client; logo?: Logo; company: string }) {
  const src = useLogo(client, logo)
  return logo ? (
    src === null ? (
      <Building2 size={20} aria-hidden />
    ) : (
      <CompanyLogo src={src} company={company} />
    )
  ) : null
}

type Preview = { file: File; src: string; width: number; height: number; format: string }
async function preview(file: File): Promise<Preview> {
  const src = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
  const image = new Image()
  image.src = src
  await image.decode()
  return {
    file,
    src,
    width: image.naturalWidth,
    height: image.naturalHeight,
    format: file.type === 'image/jpeg' ? 'JPG' : file.type.slice(6).toUpperCase(),
  }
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
  const [confirm, show] = useState<Preview | 'remove'>()
  const [checking, check] = useState(false)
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
      show(undefined)
      onChange(next)
      setDone(kind === 'upload' ? '회사 로고를 바꿨어요.' : '회사 로고를 삭제했어요. 기본 표시로 돌아가요.')
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(undefined)
    }
  }
  const pick = async (file?: File) => {
    setDone('')
    setError('')
    if (!file) return
    if (!logoTypes.includes(file.type)) return setError('PNG·JPG·WEBP 이미지만 올릴 수 있어요.')
    if (file.size > logoLimit) return setError('1MB 이하의 이미지를 선택해 주세요.')
    check(true)
    try {
      const image = await preview(file)
      if ([image.width, image.height].some((n) => n < 16 || n > 4096))
        return setError('가로와 세로가 각각 16~4096px인 이미지를 선택해 주세요.')
      show(image)
    } catch {
      setError('이미지를 열 수 없어요. 다른 파일을 선택해 주세요.')
    } finally {
      check(false)
    }
  }
  return (
    <section className="ma-card ma-logo" aria-busy={busy ? true : undefined}>
      <h2>
        <IconTile icon={ImageIcon} tone="peach" size="section" />
        회사 로고
      </h2>
      <div className="ma-logo-current">
        <span className="ma-logo-preview">
          {src ? <img src={src} alt={company + ' 로고'} /> : <Building2 size={26} aria-hidden />}
        </span>
        <div>
          <strong>{logo ? company + ' 로고' : '등록된 로고가 없어요'}</strong>
          <small>
            {logo
              ? `${kinds[logo.mediaType]} · ${logo.width}×${logo.height}px`
              : '정사각형 · 120×120px 이상 권장'}
          </small>
        </div>
      </div>
      <p className="ma-logo-guide">PNG, JPG, WEBP · 1MB 이하</p>
      <input
        ref={input}
        type="file"
        hidden
        accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
        aria-label="회사 로고 파일"
        onChange={(e) => {
          void pick(e.currentTarget.files?.[0])
          e.currentTarget.value = ''
        }}
      />
      <div className="mx-inline">
        <Button disabled={!!busy || checking} onClick={() => input.current?.click()}>
          <Upload size={16} />
          {busy === 'upload' ? '올리는 중…' : logo ? '로고 변경' : '로고 등록'}
        </Button>
        {logo && (
          <Button
            variant="ghost"
            disabled={!!busy || checking}
            onClick={() => {
              setError('')
              setDone('')
              show('remove')
            }}
          >
            {busy === 'remove' ? '삭제하는 중…' : '삭제'}
          </Button>
        )}
      </div>
      {error && !confirm && <Notice tone="danger">{error}</Notice>}
      <Modal
        open={!!confirm}
        width="narrow"
        title={confirm === 'remove' ? '회사 로고를 삭제할까요?' : '회사 로고 확인'}
        onOpenChange={(v) => {
          if (!v && !busy) {
            show(undefined)
            setError('')
          }
        }}
      >
        {confirm && (
          <div className="mx-form">
            <div className="ma-logo-current ma-profile">
              <span className="ma-logo-preview">
                {confirm === 'remove' ? (
                  <Building2 size={26} aria-hidden />
                ) : (
                  <img src={confirm.src} alt={company + ' 로고 미리보기'} />
                )}
              </span>
              <div>
                <strong>{company}</strong>
                <small>
                  {confirm === 'remove'
                    ? '기본 회사 아이콘'
                    : `${confirm.format} · ${confirm.width} × ${confirm.height}px`}
                </small>
              </div>
            </div>
            <p className="mx-muted">
              {confirm === 'remove'
                ? '관리 메뉴와 그룹웨어에 기본 아이콘이 표시돼요. 다시 사용하려면 로고를 새로 등록해 주세요.'
                : '관리 메뉴와 그룹웨어에 표시돼요. 로그인 화면에는 표시되지 않아요.'}
            </p>
            {error && <Notice tone="danger">{error}</Notice>}
            <div className="mx-actions">
              <Button
                variant="secondary"
                disabled={!!busy}
                onClick={() => {
                  show(undefined)
                  setError('')
                }}
              >
                취소
              </Button>
              {confirm === 'remove' ? (
                <Button variant="danger" loading={!!busy} onClick={() => void send('remove')}>
                  삭제
                </Button>
              ) : (
                <Button loading={!!busy} onClick={() => void send('upload', confirm.file)}>
                  로고 등록
                </Button>
              )}
            </div>
          </div>
        )}
      </Modal>
      {done && <Notice tone="success">{done}</Notice>}
    </section>
  )
}
