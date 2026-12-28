import type { Schema } from '@mingle/contracts'
import { Avatar, Button, Input, Modal, Notice, toast } from '@mingle/ui'
import { Camera, ImageIcon, LockKeyhole, LogOut, RotateCcw } from 'lucide-react'
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from 'react'
import type { Client } from './api'
import { logoTypes } from './company-logo'
import { alertFor, EditButton, submitted, useAction } from './controls'
import { useFieldErrors } from './field-errors'
import { openImage, type Placement } from './logo-crop'
import { drawPhoto, PhotoCrop } from './photo-crop'
import { usePhoto } from './photos'
import { PresenceText } from './presence'
import { avatarTone, type Member } from './workspace-data'

const photoLimit = 10 * 1048576
const centred: Placement = { x: 0.5, y: 0.5, zoom: 0 }

/** Who I am to colleagues. Only the photo, the status and the phone number change here. */
export function MyProfile({
  client,
  timeZone,
  person,
  revision,
  listed,
  belongs,
  close,
  leave,
  onAfterClose,
  onStatus,
  onAccount,
  onLogout,
  onSaved,
}: {
  client: Client
  timeZone: string
  person?: Member
  /** The newest read of the member list that was asked for. */
  revision: number
  /** The read `person` came from. Absent when the last one failed. */
  listed?: number
  belongs: string
  close: () => void
  /** Closes this window first, then opens what comes next. */
  leave: (next: () => void) => void
  onAfterClose: () => void
  onStatus: () => void
  onAccount: () => void
  onLogout: () => void
  onSaved: () => void
}) {
  // What was just saved stands in for the member list until a read that started after the save arrives.
  // A read already under way still holds the old values, and a read that fails brings nothing.
  const [saved, keep] = useState<{ after: number; me: Member }>()
  const outdated = !!saved && listed !== undefined && listed > saved.after
  if (outdated) keep(undefined)
  // A removed photo or number is absent from the answer, so both are taken from it even when empty.
  const me =
    saved && !outdated
      ? { ...(person ?? saved.me), photoId: saved.me.photoId, workPhone: saved.me.workPhone }
      : person
  // 'edit' shows the photo in use. A picked file replaces it with the crop.
  const [step, show] = useState<HTMLImageElement | 'edit'>()
  const [plain, usePlain] = useState(false)
  const [placement, place] = useState(centred)
  const [checking, check] = useState(false)
  const { run, busy, error, setError } = useAction()
  const input = useRef<HTMLInputElement>(null)
  const photo = useRef<HTMLButtonElement>(null)
  const actions = useRef<HTMLDivElement>(null)
  const src = usePhoto(client, me?.photoId)
  const has = !!me?.photoId
  const locked = busy || checking
  const latest = useRef(revision)
  useEffect(() => {
    latest.current = revision
  }, [revision])
  const accept = (next: Member) => {
    keep({ after: latest.current, me: next })
    onSaved()
  }
  const back = () => {
    show(undefined)
    usePlain(false)
    setError('')
    // The step's own buttons are gone, so the focus returns to where it began.
    requestAnimationFrame(() => photo.current?.focus())
  }
  const pick = async (file?: File) => {
    setError('')
    if (!file) return
    if (!logoTypes.includes(file.type)) return setError('PNG·JPG·WEBP 이미지만 올릴 수 있어요.')
    if (file.size > photoLimit) return setError('10MB 이하의 이미지를 선택해 주세요.')
    check(true)
    try {
      const image = await openImage(file)
      if (Math.min(image.naturalWidth, image.naturalHeight) < 16)
        return setError('가로와 세로가 각각 16px 이상인 이미지를 선택해 주세요.')
      place(centred)
      usePlain(false)
      show(image)
    } catch {
      setError('이미지를 열 수 없어요. 다른 파일을 선택해 주세요.')
    } finally {
      check(false)
    }
  }
  const save = () => {
    if (step === 'edit' && !plain) return back()
    void run(async () => {
      let body: FormData | undefined
      if (step && step !== 'edit') {
        body = new FormData()
        body.append('file', await drawPhoto(step, placement), 'photo.jpg')
      }
      accept(await client.request<Member>('/me/photo', { method: body ? 'PUT' : 'DELETE', body }))
      back()
      toast.success(body ? '프로필 사진을 변경했어요.' : '기본 이미지로 변경했어요.')
    })
  }
  return (
    <Modal
      open
      width="narrow"
      title={!step ? '내 프로필' : has ? '사진 변경' : '사진 등록'}
      onOpenChange={(open) => {
        if (open || busy) return
        if (step) back()
        else close()
      }}
      onAfterClose={onAfterClose}
    >
      <input
        ref={input}
        type="file"
        hidden
        accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
        aria-label="프로필 사진 파일"
        onChange={(e) => {
          void pick(e.currentTarget.files?.[0])
          e.currentTarget.value = ''
        }}
      />
      {step && me ? (
        <div className="msw-form">
          {step === 'edit' ? (
            <>
              <div className="msw-photo-now">
                <Avatar
                  name={me.displayName}
                  tone={avatarTone(me.id)}
                  size={96}
                  src={plain ? undefined : src}
                />
              </div>
              <div className="msw-pair">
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
                  기본 이미지 사용
                </Button>
              </div>
            </>
          ) : (
            <PhotoCrop image={step} value={placement} onChange={place} disabled={busy} />
          )}
          {error && <Notice tone="danger">{error}</Notice>}
          <div className="mx-actions" ref={actions}>
            <Button variant="secondary" disabled={busy} onClick={back}>
              취소
            </Button>
            <Button loading={busy} disabled={checking} onClick={save}>
              저장
            </Button>
          </div>
        </div>
      ) : (
        <div className="msw-form">
          {me && (
            <>
              <div className="msw-profile">
                <Button
                  ref={photo}
                  variant="ghost"
                  className="msw-photo"
                  // The initials are visible text, so the name has to contain them.
                  aria-label={`프로필 사진 ${has ? '변경' : '등록'} · ${Array.from(me.displayName).slice(-2).join('')}`}
                  aria-busy={checking || undefined}
                  disabled={checking}
                  onClick={() => {
                    setError('')
                    if (has) show('edit')
                    else input.current?.click()
                  }}
                >
                  <Avatar name={me.displayName} tone={avatarTone(me.id)} size={75} src={src} />
                  <span aria-hidden>
                    <Camera size={15} />
                  </span>
                </Button>
                <h2>{me.displayName}</h2>
                {me.title && <p>{me.title}</p>}
              </div>
              {error && <Notice tone="danger">{error}</Notice>}
              <div className="msw-profile-data msw-my-data">
                <Line
                  label="상태"
                  value={
                    (me.presence?.state || me.presence?.message) && (
                      <PresenceText presence={me.presence} timeZone={timeZone} until />
                    )
                  }
                  edit={{
                    label: me.presence?.state || me.presence?.message ? '내 상태 변경' : '내 상태 설정',
                    empty: '설정',
                    onClick: () => leave(onStatus),
                  }}
                />
                <Line label="소속" value={<b>{belongs}</b>} />
                {me.workEmail && <Line label="이메일" value={<b>{me.workEmail}</b>} />}
                <Phone client={client} value={me.workPhone ?? ''} onSaved={accept} />
              </div>
            </>
          )}
          <div className="msw-pair">
            <Button variant="secondary" onClick={() => leave(onAccount)}>
              <LockKeyhole size={18} />
              계정 보안
            </Button>
            <Button variant="secondary" onClick={() => leave(onLogout)}>
              <LogOut size={18} />
              로그아웃
            </Button>
          </div>
        </div>
      )}
    </Modal>
  )
}

// Lines that cannot be edited leave the pencil's place empty, so every value ends at the same point.
function Line({
  label,
  value,
  edit,
}: {
  label: string
  value?: ReactNode
  edit?: { label: string; empty: string; onClick: () => void }
}) {
  return (
    <p>
      <span>{label}</span>
      <span className="msw-line">
        {value}
        {!edit ? (
          <i aria-hidden />
        ) : value ? (
          <EditButton label={edit.label} onClick={edit.onClick} />
        ) : (
          <Button variant="ghost" size="sm" aria-label={edit.label} onClick={edit.onClick}>
            {edit.empty}
          </Button>
        )}
      </span>
    </p>
  )
}

function Phone({ client, value, onSaved }: { client: Client; value: string; onSaved: (me: Member) => void }) {
  const [draft, setDraft] = useState<string>()
  const { run, busy, error, setError } = useAction()
  const fields = useFieldErrors<'workPhone'>('msw-my-phone')
  const row = useRef<HTMLDivElement>(null)
  const editing = draft !== undefined
  const wasEditing = useRef(false)
  useEffect(() => {
    // The pencil and the field replace each other, so the focus moves to the one that is left.
    if (editing) row.current?.querySelector('input')?.select()
    else if (wasEditing.current) row.current?.querySelector('button')?.focus()
    wasEditing.current = editing
  }, [editing])
  const close = () => {
    fields.clear()
    setError('')
    setDraft(undefined)
  }
  const cancelOnEscape = useEffectEvent((e: KeyboardEvent) => {
    if (e.key !== 'Escape' || e.isComposing || !row.current?.contains(e.target as Node)) return
    e.preventDefault()
    e.stopPropagation()
    if (!busy) close()
  })
  useEffect(() => {
    if (!editing) return
    // The window listens on the document. Caught before that, Escape leaves the field and not the window.
    const listen = (e: KeyboardEvent) => cancelOnEscape(e)
    window.addEventListener('keydown', listen, true)
    return () => window.removeEventListener('keydown', listen, true)
  }, [editing])
  return (
    <div ref={row}>
      {editing ? (
        <form
          noValidate
          onSubmit={submitted(() => {
            const next = draft.trim()
            if (next === value) return close()
            void run(async () => {
              const body: Schema['PhoneInput'] = { workPhone: next || null }
              onSaved(await client.request<Member>('/me/phone', { method: 'PUT', body }))
              close()
              toast.success(next ? '연락처를 변경했어요.' : '연락처를 지웠어요.')
            })
          })}
        >
          <label htmlFor="msw-my-phone">연락처</label>
          <Input
            id="msw-my-phone"
            type="tel"
            autoComplete="tel"
            value={draft}
            disabled={busy}
            onChange={(e) => setDraft(e.target.value)}
            {...fields.field('workPhone', { limit: 40 })}
          />
          {fields.message('workPhone')}
          {alertFor(error)}
          <div>
            <Button size="sm" variant="secondary" disabled={busy} onClick={close}>
              취소
            </Button>
            <Button size="sm" type="submit" loading={busy}>
              저장
            </Button>
          </div>
        </form>
      ) : (
        <Line
          label="연락처"
          value={value && <b>{value}</b>}
          edit={{
            label: value ? '연락처 변경' : '연락처 등록',
            empty: '등록',
            onClick: () => setDraft(value),
          }}
        />
      )}
    </div>
  )
}
