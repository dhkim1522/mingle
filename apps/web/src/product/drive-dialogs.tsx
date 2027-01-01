import type { Schema } from '@mingle/contracts'
import { Button, IconTile, Input, Modal, toast } from '@mingle/ui'
import { Check, FolderClosed, HardDrive, type LucideIcon, UsersRound } from 'lucide-react'
import { useCallback, useState } from 'react'
import { ApiError, type Client } from './api'
import { alertFor, Loading, useAction, useCommand, useDiscardGuard, useLoad } from './controls'
import { type DriveItem, grantNames, itemLook } from './drive-data'
import { useFieldErrors } from './field-errors'
import type { Directory } from './workspace-data'

type Target = Schema['DriveTarget']
type DialogProps = { client: Client; close: () => void; done: () => void }

/** A new folder, or another name for `item`. */
export function NameDialog({
  client,
  item,
  folderId,
  close,
  done,
}: DialogProps & { item?: DriveItem; folderId?: string }) {
  const action = useAction()
  const command = useCommand()
  const fields = useFieldErrors<'name'>('drive')
  const [name, setName] = useState(item?.name ?? '')
  const label = item?.kind === 'file' ? '파일 이름' : '폴더 이름'
  const path = item ? '/drive/items/' + item.id : '/drive/folders'
  const guard = useDiscardGuard('draft', { unsaved: name !== (item?.name ?? '') })
  const leave = () => !action.busy && guard.request(close)
  return (
    <Modal title={item ? '이름 변경' : '새 폴더'} width="narrow" open onOpenChange={leave}>
      {guard.dialog}
      <form
        className="msw-form"
        onSubmit={(event) => {
          event.preventDefault()
          action.run(async () => {
            const text = name.trim()
            const wrong = /[\\/]/.test(text) && '이름에 / 와 \\ 는 쓸 수 없어요.'
            if (!fields.check({ name: !text ? `${label}을 입력해 주세요.` : wrong })) return
            if (text === item?.name) return close()
            const body = item ? { name: text } : { name: text, folderId }
            await fields.guard(
              () =>
                client.request<DriveItem>(path, {
                  method: item ? 'PATCH' : 'POST',
                  body,
                  etag: item?.etag,
                  key: command(path, body, item?.etag),
                }),
              {
                DRIVE_NAME: 'name',
                PROGRAM_FILE: ['name', '실행 파일의 확장자는 쓸 수 없어요.'],
                MACRO_FILE: ['name', '매크로 문서의 확장자는 쓸 수 없어요.'],
              },
            )
            toast.success(item ? '이름을 변경했어요.' : '폴더를 만들었어요.')
            done()
            close()
          })
        }}
      >
        <label htmlFor="drive-name">
          {label}
          <Input
            id="drive-name"
            value={name}
            autoComplete="off"
            // biome-ignore lint/a11y/noAutofocus: the only field of a window the person just asked for
            autoFocus
            onChange={(event) => setName(event.target.value)}
            {...fields.field('name', { limit: 180 })}
          />
          {fields.message('name')}
        </label>
        {alertFor(action.error)}
        <div className="mx-actions">
          <Button variant="secondary" disabled={action.busy} onClick={leave}>
            취소
          </Button>
          <Button type="submit" loading={action.busy}>
            {item ? '저장' : '만들기'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

type Line = {
  id: string | null
  name: string
  depth: number
  icon: LucideIcon
  /** The shared folder it is in. */
  top?: Target
}
const shares = 'shares'
/** The folders as lines in tree order, without `moving` and what is inside it. */
function lines(targets: Target[], moving: string): Line[] {
  const known = new Set(targets.map((one) => one.id))
  const below = new Map<string | null, Target[]>()
  for (const one of targets) {
    const parent = one.parentId && known.has(one.parentId) ? one.parentId : null
    below.set(parent, [...(below.get(parent) ?? []), one])
  }
  const walk = (folders: Target[] = [], depth = 1, top?: Target): Line[] =>
    folders
      .filter((one) => one.id !== moving)
      .flatMap((one) => {
        const share = top ?? (one.share ? one : undefined)
        return [
          { id: one.id, name: one.name, depth, icon: FolderClosed, top: share },
          ...walk(below.get(one.id), depth + 1, share),
        ]
      })
  const tops = below.get(null) ?? []
  const shared = walk(tops.filter((one) => one.share))
  return [
    { id: null, name: '내 드라이브', depth: 0, icon: HardDrive },
    ...walk(tops.filter((one) => !one.share)),
    // The heading of the shared folders. Nothing can be put there itself.
    ...(shared.length ? [{ id: shares, name: '공유 폴더', depth: 0, icon: UsersRound }, ...shared] : []),
  ]
}
export function MoveDialog({
  directory,
  item,
  close,
  done,
}: Omit<DialogProps, 'client'> & {
  directory: Directory
  item: DriveItem
}) {
  const { client } = directory
  const action = useAction()
  const command = useCommand()
  const targets = useLoad(
    useCallback((signal) => client.list<Target>('/drive/folders?limit=100', { signal }), [client]),
  )
  const [chosen, choose] = useState<string | null>(item.parentId)
  const path = `/drive/items/${item.id}/move`
  const folders = targets.data && lines(targets.data, item.id)
  const topOf = (id: string | null) => folders?.find((one) => one.id === id)?.top
  const top = topOf(chosen)
  // Said before moving, whenever other people will see it afterwards than now.
  const audience =
    chosen === item.parentId || top?.id === topOf(item.parentId)?.id
      ? ''
      : top?.share
        ? grantNames(
            directory,
            [
              { kind: 'member' as const, id: top.share.createdById, role: 'edit' as const },
              ...top.share.sharedWith,
            ].filter((grant) => grant.id !== directory.me),
          ) || '나'
        : '나'
  return (
    <Modal title="이동" open onOpenChange={() => !action.busy && close()}>
      <div className="msw-form">
        <p className="drive-moving">
          <IconTile {...itemLook(item)} size="section" />
          <b>{item.name}</b>
        </p>
        {!folders ? (
          <Loading error={targets.error} reload={targets.reload} />
        ) : (
          <ul className="drive-folders" aria-label="옮길 폴더">
            {folders.map(({ id, name, depth, icon: Icon }) => (
              <li key={id ?? 'top'}>
                {id === shares ? (
                  <strong className="drive-folders-title">
                    <Icon size={18} aria-hidden />
                    {name}
                  </strong>
                ) : (
                  <Button
                    variant="ghost"
                    aria-pressed={chosen === id}
                    style={{ paddingInlineStart: 12 + Math.min(depth, 6) * 26 }}
                    onClick={() => choose(id)}
                  >
                    <Icon size={18} aria-hidden />
                    <span>{name}</span>
                    {chosen === id && <Check size={17} aria-hidden />}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        <p role="status" className="drive-audience">
          {audience && `공개 대상: ${audience}`}
        </p>
        {alertFor(action.error)}
        <div className="mx-actions">
          <Button variant="secondary" disabled={action.busy} onClick={close}>
            취소
          </Button>
          <Button
            loading={action.busy}
            disabled={!folders || chosen === item.parentId}
            onClick={() =>
              action.run(async () => {
                const body: Schema['DriveMoveInput'] = { folderId: chosen, shareEtag: top?.share?.etag }
                try {
                  await client.request<DriveItem>(path, {
                    method: 'POST',
                    body,
                    etag: item.etag,
                    key: command(path, body, item.etag),
                  })
                } catch (error) {
                  if (error instanceof ApiError && error.code === 'DRIVE_SHARE_CHANGED') targets.reload()
                  throw error
                }
                toast.success('옮겼어요.')
                done()
                close()
              })
            }
          >
            이동
          </Button>
        </div>
      </div>
    </Modal>
  )
}

export function EmptyTrashDialog({ client, close, done }: DialogProps) {
  const action = useAction()
  const command = useCommand()
  return (
    <Modal title="휴지통을 비울까요?" width="narrow" open onOpenChange={() => !action.busy && close()}>
      <p>비운 파일은 되돌릴 수 없어요.</p>
      {alertFor(action.error)}
      <div className="mx-actions">
        <Button variant="secondary" disabled={action.busy} onClick={close}>
          취소
        </Button>
        <Button
          variant="danger"
          loading={action.busy}
          onClick={() =>
            action.run(async () => {
              await client.request('/drive/trash', { method: 'DELETE', key: command('/drive/trash', null) })
              toast.success('휴지통을 비웠어요.')
              done()
              close()
            })
          }
        >
          비우기
        </Button>
      </div>
    </Modal>
  )
}
