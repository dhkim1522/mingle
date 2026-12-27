import type { Schema } from '@mingle/contracts'
import { toast } from '@mingle/ui'
import type { Client } from './api'
import { problem, useWrite } from './business-common'
import { useAction } from './controls'
import { asPerson, type PeopleDirectory, PeopleField } from './people-picker'

type FormOwnerInfo = Schema['ApprovalFormOwner']

/** Who may edit the company's approval forms. Only the top administrator gets the people to choose from. */
export function FormOwner({
  client,
  owner,
  directory,
  candidates,
  changed,
}: {
  client: Client
  owner: FormOwnerInfo
  directory: PeopleDirectory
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
  const shown = owner.displayName + (owner.owner ? ' (최고관리자)' : '')
  return (
    <div className="biz-form-owner">
      {candidates ? (
        <PeopleField
          label="양식 담당자"
          name="양식 담당자"
          directory={directory}
          candidates={candidates.map(asPerson)}
          value={[owner.membershipId]}
          display={shown}
          disabled={action.busy}
          onChange={([id]) => id && id !== owner.membershipId && choose(id)}
        />
      ) : (
        <span>
          <strong>양식 담당자</strong> · {shown}
        </span>
      )}
      <small>담당자만 양식을 만들고 고칠 수 있어요.</small>
    </div>
  )
}
