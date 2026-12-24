import type { Schema } from '@mingle/contracts'
import { Button, toast } from '@mingle/ui'
import { DropdownMenu } from 'radix-ui'
import type { Client } from './api'
import { problem, useWrite } from './business-common'
import { useAction } from './controls'

type FormOwnerInfo = Schema['ApprovalFormOwner']

/** Who may edit the company's approval forms. Only the top administrator gets the people to choose from. */
export function FormOwner({
  client,
  owner,
  candidates,
  changed,
}: {
  client: Client
  owner: FormOwnerInfo
  candidates?: Schema['AdminMember'][]
  changed: () => void
}) {
  const action = useAction()
  const write = useWrite(client)
  const choose = (membershipId: string) =>
    void action.run(async () => {
      try {
        const next = await write<FormOwnerInfo>(
          '/admin/approval-form-owner',
          { membershipId },
          undefined,
          'PUT',
        )
        toast.success(`양식 담당자를 ${next.displayName}님으로 바꿨어요.`)
      } catch (e) {
        toast.error(problem(e))
      }
      changed()
    })
  return (
    <div className="biz-form-owner">
      <div>
        <span>
          <strong>양식 담당자</strong> · {owner.displayName}
          {owner.owner && ' (최고관리자)'}
        </span>
        {candidates && (
          <DropdownMenu.Root modal={false}>
            <DropdownMenu.Trigger asChild>
              <Button size="sm" variant="secondary" loading={action.busy} aria-label="양식 담당자 바꾸기">
                바꾸기
              </Button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content
                className="biz-owner-menu"
                align="end"
                sideOffset={6}
                collisionPadding={12}
              >
                <DropdownMenu.RadioGroup
                  value={owner.membershipId}
                  onValueChange={(id) => id !== owner.membershipId && choose(id)}
                >
                  {candidates.map((person) => (
                    <DropdownMenu.RadioItem key={person.id} value={person.id}>
                      <span>{person.displayName}</span>
                      <small>
                        {person.id === owner.membershipId
                          ? '지금 담당자'
                          : person.owner
                            ? '최고관리자'
                            : '관리자'}
                      </small>
                    </DropdownMenu.RadioItem>
                  ))}
                </DropdownMenu.RadioGroup>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        )}
      </div>
      <small>담당자만 양식을 만들고 고칠 수 있어요.</small>
    </div>
  )
}
