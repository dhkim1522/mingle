import type { Schema } from '@mingle/contracts'
import { Button, Modal, Notice, toast } from '@mingle/ui'
import { CompanyLogo } from '@mingle/ui/patterns/people'
import { Building2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Client } from './api'
import { errorMessage } from './controls'

type Logo = Schema['CompanyLogo']
export const logoTypes = ['image/png', 'image/jpeg', 'image/webp']
export const logoLimit = 1048576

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
      <CompanyLogo src={src} company={company} width={logo.width} height={logo.height} />
    )
  ) : null
}

type Preview = { file: File; src: string; width: number; height: number }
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
  return { file, src, width: image.naturalWidth, height: image.naturalHeight }
}

/** Tells the page a dialog is open, so a background read that fails cannot take it away. */
export function useAsking(open: boolean, onAsking: (open: boolean) => void) {
  useEffect(() => {
    if (!open) return
    onAsking(true)
    return () => onAsking(false)
  }, [open, onAsking])
}

/** The logo line of the company facts, with the dialogs that change it. */
export function LogoRow({
  client,
  company,
  settings,
  onAsking,
  onChange,
}: {
  client: Client
  company: string
  settings: Schema['Settings']
  onAsking: (open: boolean) => void
  onChange: (settings: Schema['Settings']) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState<'upload' | 'remove'>()
  const [error, setError] = useState('')
  const [confirm, show] = useState<Preview | 'remove'>()
  const [checking, check] = useState(false)
  const { logo } = settings
  useAsking(!!confirm, onAsking)
  const send = async (kind: 'upload' | 'remove', file?: File) => {
    setBusy(kind)
    setError('')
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
      if (kind === 'upload') toast.success('회사 로고를 변경했어요.')
      else toast.success('회사 로고를 삭제했어요.', { description: '기본 표시로 돌아가요.' })
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(undefined)
    }
  }
  const pick = async (file?: File) => {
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
  const locked = !!busy || checking
  return (
    <div aria-busy={busy ? true : undefined}>
      <dt>로고</dt>
      <dd>
        {logo ? (
          <ShellLogo client={client} logo={logo} company={company} />
        ) : (
          <span className="ma-logo-empty">
            <span className="ma-logo-mark">
              <Building2 size={24} aria-hidden />
            </span>
            <small>
              1MB 이하
              <br />
              높이 120px 이상 권장
            </small>
          </span>
        )}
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
      </dd>
      <dd className="ma-row-actions">
        <Button
          variant="ghost"
          aria-label={logo ? '로고 변경' : '로고 등록'}
          disabled={locked}
          onClick={() => input.current?.click()}
        >
          {logo ? '변경' : '등록'}
        </Button>
        {logo && (
          <Button
            variant="ghost"
            aria-label="로고 삭제"
            disabled={locked}
            onClick={() => {
              setError('')
              show('remove')
            }}
          >
            삭제
          </Button>
        )}
      </dd>
      {error && !confirm && (
        <dd className="ma-row-note">
          <Notice tone="danger">{error}</Notice>
        </dd>
      )}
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
            {confirm === 'remove' ? (
              <>
                <div className="ma-logo-empty ma-profile">
                  <span className="ma-logo-mark">
                    <Building2 size={24} aria-hidden />
                  </span>
                  <div>
                    <strong>{company}</strong>
                    <small>기본 회사 아이콘</small>
                  </div>
                </div>
                <p className="mx-muted">
                  관리 메뉴와 그룹웨어에 기본 아이콘이 표시돼요. 다시 사용하려면 로고를 새로 등록해 주세요.
                </p>
              </>
            ) : (
              <div className="ma-logo-shells">
                {(['PC', '모바일'] as const).map((device) => (
                  <figure key={device} data-device={device === 'PC' ? 'pc' : 'mobile'}>
                    <figcaption>{device}</figcaption>
                    <div>
                      <CompanyLogo
                        src={confirm.src}
                        company={company}
                        width={confirm.width}
                        height={confirm.height}
                      />
                      <b>{company}</b>
                    </div>
                  </figure>
                ))}
              </div>
            )}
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
                  등록
                </Button>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
