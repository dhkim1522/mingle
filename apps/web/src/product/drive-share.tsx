import type { Schema } from '@mingle/contracts'
import { Button, IconTile, Input, Modal, toast } from '@mingle/ui'
import { Check, ChevronDown, UsersRound } from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import { useState } from 'react'
import { alertFor, useAction, useCommand, useDiscardGuard } from './controls'
import { type DriveItem, everyone, type Grant, grantName, teamPeople } from './drive-data'
import { useFieldErrors } from './field-errors'
import { PeopleField } from './people-picker'
import { MemberAvatar } from './photos'
import { type Directory, groupsOf } from './workspace-data'

const roles = { edit: '편집', view: '보기' }
const all = 'everyone'
const same = (a: Grant[], b: Grant[]) =>
  a.length === b.length &&
  a.every((grant) =>
    b.some((one) => one.kind === grant.kind && one.id === grant.id && one.role === grant.role),
  )

/** Makes a shared folder, shares a `folder` of my drive, or changes who uses a shared one. Those who do not
 * manage it only see the list. */
export function ShareDialog({
  directory,
  folder,
  close,
  done,
}: {
  directory: Directory
  folder?: DriveItem
  close: () => void
  done: (folder: DriveItem) => void
}) {
  const { client, me, teams, members } = directory
  const action = useAction()
  const command = useCommand()
  const fields = useFieldErrors<'name'>('share')
  const [name, setName] = useState('')
  const [grants, setGrants] = useState<Grant[]>(folder?.sharedWith ?? [])
  // A folder of my drive becomes a shared folder of its own, looked after by the one who shares it.
  const fresh = !!folder && !folder.sharedWith
  const manage = !folder || fresh || folder.access === 'manage'
  const maker = folder && !fresh ? folder.createdById : me
  const path = fresh ? `/drive/items/${folder.id}/share` : '/drive/shares' + (folder ? '/' + folder.id : '')
  const guard = useDiscardGuard('draft', { unsaved: !!name || !same(grants, folder?.sharedWith ?? []) })
  const leave = () => !action.busy && guard.request(close)
  const chosen = (kind: Grant['kind']) =>
    grants.flatMap((grant) => (grant.kind === kind ? [grant.id ?? all] : []))
  /** Keeps the role of those who stay. Someone new may only look until told otherwise. */
  function choose(kind: Grant['kind'], ids: string[]) {
    const added = ids.filter((id) => !chosen(kind).includes(id))
    setGrants((now) => [
      ...now.filter((grant) => grant.kind !== kind || ids.includes(grant.id ?? all)),
      ...added.map((id): Grant => ({ kind, id: kind === 'everyone' ? null : id, role: 'view' })),
    ])
  }
  const about = (id: string) => {
    const person = members.find((one) => one.id === id)
    return person && [groupsOf(directory, person), person.title].filter(Boolean).join(' · ')
  }
  const makerName = directory.names.find((person) => person.id === maker)?.displayName ?? '확인 불가'
  return (
    <Modal title={folder ? folder.name + ' 공유' : '공유 폴더 만들기'} open onOpenChange={leave}>
      {guard.dialog}
      <form
        className="msw-form"
        onSubmit={(event) => {
          event.preventDefault()
          action.run(async () => {
            const text = name.trim()
            if (!folder) {
              const wrong = /[\\/]/.test(text) && '이름에 / 와 \\ 는 쓸 수 없어요.'
              if (!fields.check({ name: !text ? '폴더 이름을 입력해 주세요.' : wrong })) return
            } else if (!fresh && same(grants, folder.sharedWith ?? [])) return close()
            const body: Schema['DriveShareUpdate'] | Schema['DriveShareInput'] = folder
              ? { sharedWith: grants }
              : { name: text, sharedWith: grants }
            const saved = await client.request<DriveItem>(path, {
              method: folder && !fresh ? 'PUT' : 'POST',
              body,
              etag: folder?.etag,
              key: command(path, body, folder?.etag),
            })
            toast.success(
              fresh
                ? '폴더를 공유했어요.'
                : folder
                  ? '함께 쓰는 사람을 변경했어요.'
                  : '공유 폴더를 만들었어요.',
            )
            close()
            done(saved)
          })
        }}
      >
        {!folder && (
          <label htmlFor="share-name">
            폴더 이름
            <Input
              id="share-name"
              value={name}
              autoComplete="off"
              // biome-ignore lint/a11y/noAutofocus: the first field of a window the person just asked for
              autoFocus
              onChange={(event) => setName(event.target.value)}
              {...fields.field('name', { limit: 180 })}
            />
            {fields.message('name')}
          </label>
        )}
        <div className="drive-sharing">
          <strong>만든 사람</strong>
          <div className="drive-people">
            <div>
              <MemberAvatar memberId={maker} name={makerName} size={36} />
              <span>
                <b>{makerName}</b>
                <small>{about(maker)}</small>
              </span>
            </div>
          </div>
        </div>
        <div className="drive-sharing">
          {manage ? (
            <PeopleField
              label="함께 쓰는 사람"
              name="함께 쓰는 사람"
              placeholder="이름 또는 팀 추가"
              display=""
              multiple
              directory={{ ...directory, people: members }}
              candidates={members.filter((person) => person.id !== maker)}
              value={chosen('member')}
              onChange={(ids) => choose('member', ids)}
              rooms={{
                tag: '팀',
                rooms: [{ id: all, name: everyone, tag: '' }, ...teams],
                value: [...chosen('everyone'), ...chosen('team')],
                max: 200,
                onChange: (ids) => {
                  choose(
                    'everyone',
                    ids.filter((id) => id === all),
                  )
                  choose(
                    'team',
                    ids.filter((id) => id !== all),
                  )
                },
              }}
            />
          ) : (
            <strong>함께 쓰는 사람</strong>
          )}
          <ul className="drive-people">
            {grants.map((grant) => {
              const title = grantName(directory, grant)
              const id = grant.id ?? all
              const change = (role?: Grant['role']) =>
                setGrants((now) =>
                  now.flatMap((one) =>
                    one.kind === grant.kind && one.id === grant.id ? (role ? [{ ...one, role }] : []) : [one],
                  ),
                )
              return (
                <li key={grant.kind + id}>
                  {grant.kind === 'member' ? (
                    <MemberAvatar memberId={id} name={title} size={36} />
                  ) : (
                    <IconTile icon={UsersRound} tone="mint" />
                  )}
                  <span>
                    <b>{title}</b>
                    <small>
                      {grant.kind === 'member'
                        ? about(id)
                        : `${grant.kind === 'team' ? teamPeople(directory, id).length : members.length}명`}
                    </small>
                  </span>
                  {manage ? (
                    <RoleMenu name={title} role={grant.role} change={change} />
                  ) : (
                    <small>{roles[grant.role]}</small>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
        {alertFor(action.error)}
        {manage && (
          <div className="mx-actions">
            <Button variant="secondary" disabled={action.busy} onClick={leave}>
              취소
            </Button>
            <Button type="submit" loading={action.busy} disabled={fresh && !grants.length}>
              {fresh ? '공유' : folder ? '저장' : '만들기'}
            </Button>
          </div>
        )}
      </form>
    </Modal>
  )
}

function RoleMenu({
  name,
  role,
  change,
}: {
  name: string
  role: Grant['role']
  /** Without a role, the folder is no longer shared with them. */
  change: (role?: Grant['role']) => void
}) {
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <Button variant="ghost" size="sm" aria-label={`${name} 권한 ${roles[role]}`}>
          {roles[role]}
          <ChevronDown size={16} aria-hidden />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className="msw-message-menu drive-menu drive-roles"
          align="end"
          sideOffset={4}
          collisionPadding={8}
        >
          <DropdownMenu.RadioGroup value={role}>
            {(['edit', 'view'] as const).map((one) => (
              <DropdownMenu.RadioItem key={one} value={one} onSelect={() => change(one)}>
                {roles[one]}
                {role === one && <Check size={17} aria-hidden />}
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
          <DropdownMenu.Item className="msw-menu-danger" onSelect={() => change()}>
            공유 해제
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}
