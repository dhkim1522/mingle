import type { Schema } from '@mingle/contracts'
import { Button, Modal, Notice, toast } from '@mingle/ui'
import { CompanyLogo } from '@mingle/ui/patterns/people'
import { ImageIcon, RotateCcw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ApiError, type Client } from './api'
import { EditButton, errorMessage } from './controls'
import { drawIcon, LogoCrop, openImage, type Placement, whole } from './logo-crop'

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
/** The company's icon. A company without a logo, or whose logo fails to load, shows the Mingle mark. */
export function ShellLogo({ client, logo, company }: { client: Client; logo?: Logo; company: string }) {
  const src = useLogo(client, logo)
  return <CompanyLogo src={logo ? src : null} company={company} />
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
  reload,
}: {
  client: Client
  company: string
  settings: Schema['Settings']
  onAsking: (open: boolean) => void
  onChange: (settings: Schema['Settings']) => void
  /** Reads the settings again, after someone else changed them first. */
  reload: () => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState<'upload' | 'remove'>()
  const [error, setError] = useState('')
  // 'edit' shows the icon in use. A picked file replaces it with the crop.
  const [confirm, show] = useState<HTMLImageElement | 'edit'>()
  // The Mingle mark is chosen but not saved.
  const [plain, usePlain] = useState(false)
  const actions = useRef<HTMLDivElement>(null)
  const [placement, place] = useState<Placement>(whole)
  const [checking, check] = useState(false)
  const { logo } = settings
  useAsking(!!confirm, onAsking)
  const close = () => {
    show(undefined)
    usePlain(false)
    setError('')
  }
  const send = async (kind: 'upload' | 'remove', image?: HTMLImageElement) => {
    setBusy(kind)
    setError('')
    try {
      let body: FormData | undefined
      if (image) {
        body = new FormData()
        body.append('file', await drawIcon(image, placement), 'logo.png')
      }
      const next = await client.request<Schema['Settings']>('/admin/settings/logo', {
        method: kind === 'upload' ? 'PUT' : 'DELETE',
        etag: settings.etag,
        body,
      })
      close()
      onChange(next)
      if (kind === 'upload') toast.success('회사 로고를 변경했어요.')
      else toast.success('기본 로고로 변경했어요.')
    } catch (e) {
      // The picture and its placement stay, so pressing again saves over the settings just read.
      if (e instanceof ApiError && e.status === 412) reload()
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
      const image = await openImage(file)
      if ([image.naturalWidth, image.naturalHeight].some((n) => n < 16 || n > 4096))
        return setError('가로와 세로가 각각 16~4096px인 이미지를 선택해 주세요.')
      place(whole)
      usePlain(false)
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
            <CompanyLogo src={null} company={company} />
            <small>
              1MB 이하
              <br />
              정사각 이미지 권장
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
        {logo ? (
          <EditButton label="로고 변경" disabled={locked} onClick={() => show('edit')} />
        ) : (
          <Button
            variant="ghost"
            aria-label="로고 등록"
            disabled={locked}
            onClick={() => input.current?.click()}
          >
            등록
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
        title={logo ? '회사 로고 변경' : '회사 로고 맞추기'}
        onOpenChange={(v) => {
          if (!v && !busy) close()
        }}
      >
        {confirm && (
          <div className="mx-form">
            {confirm === 'edit' ? (
              <>
                <div className="ma-logo-now">
                  {plain ? (
                    <CompanyLogo src={null} company={company} />
                  ) : (
                    <ShellLogo client={client} logo={logo} company={company} />
                  )}
                </div>
                <div className="ma-logo-choices">
                  <Button variant="secondary" disabled={locked} onClick={() => input.current?.click()}>
                    <ImageIcon size={16} />
                    이미지 선택
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={locked || plain}
                    onClick={() => {
                      usePlain(true)
                      setError('')
                      // This button turns off, so the focus goes on to what comes next.
                      actions.current?.querySelector<HTMLButtonElement>('button:last-child')?.focus()
                    }}
                  >
                    <RotateCcw size={16} />
                    기본 로고 사용
                  </Button>
                </div>
              </>
            ) : (
              <LogoCrop
                image={confirm}
                company={company}
                value={placement}
                onChange={place}
                disabled={!!busy}
              />
            )}
            {error && <Notice tone="danger">{error}</Notice>}
            <div className="mx-actions" ref={actions}>
              <Button variant="secondary" disabled={!!busy} onClick={close}>
                취소
              </Button>
              <Button
                loading={!!busy}
                disabled={checking}
                onClick={() => {
                  if (confirm !== 'edit') void send('upload', confirm)
                  else if (plain) void send('remove')
                  else close()
                }}
              >
                {logo ? '저장' : '등록'}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
