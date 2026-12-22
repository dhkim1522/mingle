import {
  createDelegation,
  delegations,
  getApproval,
  getDelegation,
  listApprovals,
  ownerApprovals,
  revokeDelegation,
} from './business-documents'
import { decide, draft, submit, withdraw } from './business-flow'
import { approvalForms, replayForms } from './business-forms'
import { cancelLeave, scheduledLeaves, replayCancel } from './business-cancel'
import { leaveRows, ownLeave, previewLeave, requestLeave } from './business-leave'
import { addEntry, balances, entries, entryValue, listEntries, replayEntry } from './business-ledger'
import { effectivePolicies, getPolicy, policyRows, publish, replayPolicy } from './business-policy'
import { recovery } from './business-recovery'
import { type Access, empty, fail, ok, page, type Reply, tag } from './core'

export { approvalFile, canSeeBusinessNotice } from './business-documents'
export { suspended } from './business-flow'
export { absences } from './business-leave'
export { policyVersions, validateMembership, workRules } from './business-policy'

export async function business(ctx: Access): Promise<Reply> {
  switch (ctx.op) {
    case 'getWorkPolicy':
    case 'getLeavePolicy':
    case 'getApprovalPolicy':
      return ok(await getPolicy(ctx))
    case 'replaceWorkPolicy':
    case 'replaceLeavePolicy':
    case 'replaceApprovalPolicy':
    case 'publishPolicies':
    case 'modifyTenantData':
      return publish(ctx)
    case 'listEffectivePolicies':
      return ok(await effectivePolicies(ctx))
    case 'getBalances':
    case 'getManagedBalances':
      return balances(ctx)
    case 'listManagedLeaveEntries':
      return listEntries(ctx)
    case 'addLeaveEntry':
      return addEntry(ctx)
    case 'previewLeave':
      return previewLeave(ctx)
    case 'listManagedLeaves':
      return scheduledLeaves(ctx)
    case 'cancelLeave':
    case 'cancelManagedLeave':
      return cancelLeave(ctx)
    case 'listLeaves':
      return ok(
        page(
          ctx,
          (await leaveRows(ctx, ctx.member)).map((row) => row.value),
        ),
      )
    case 'getLeave':
      return ok(await ownLeave(ctx, ctx.params.id))
    case 'requestLeave':
      return requestLeave(ctx)
    case 'getDraftRecovery':
    case 'saveDraftRecovery':
    case 'discardDraftRecovery':
      return recovery(ctx)
    case 'listApprovalForms':
    case 'listManagedApprovalForms':
    case 'createApprovalForm':
    case 'addDefaultApprovalForms':
    case 'replaceApprovalForm':
    case 'changeApprovalFormOwner':
      return approvalForms(ctx)
    case 'listApprovals':
      return listApprovals(ctx)
    case 'createDraft':
    case 'editDraft':
      return draft(ctx)
    case 'getApproval':
      return ok(await getApproval(ctx))
    case 'previewApprovalRoute':
    case 'submitApproval':
      return submit(ctx)
    case 'withdrawApproval':
      return withdraw(ctx)
    case 'decideApproval':
      return decide(ctx)
    case 'listDelegations':
      return ok(page(ctx, await delegations(ctx)))
    case 'createDelegation':
      return createDelegation(ctx)
    case 'revokeDelegation':
      return revokeDelegation(ctx)
    default:
      return fail(404, 'NOT_FOUND')
  }
}

export async function replayBusiness(ctx: Access, id: string): Promise<Reply> {
  switch (ctx.op) {
    case 'publishPolicies':
    case 'replaceWorkPolicy':
    case 'replaceLeavePolicy':
    case 'replaceApprovalPolicy':
      return replayPolicy(ctx, id)
    case 'requestLeave':
      return ok(await ownLeave(ctx, id), 201)
    case 'cancelLeave':
    case 'cancelManagedLeave':
      return replayCancel(ctx, id)
    case 'addLeaveEntry':
      return replayEntry(ctx, id)
    case 'createDelegation':
    case 'revokeDelegation':
      return ok(await getDelegation(ctx, id), ctx.op === 'createDelegation' ? 201 : 200)
    case 'saveDraftRecovery':
      return recovery(ctx, id)
    case 'createApprovalForm':
    case 'replaceApprovalForm':
    case 'addDefaultApprovalForms':
    case 'changeApprovalFormOwner':
      return replayForms(ctx, id)
    case 'discardDraftRecovery':
      return empty
    case 'createDraft':
    case 'editDraft':
    case 'submitApproval':
    case 'withdrawApproval':
    case 'decideApproval':
      return ok(await getApproval(ctx, id), ctx.op === 'createDraft' ? 201 : 200)
    case 'previewLeave':
    case 'previewApprovalRoute':
      return business(ctx)
    case 'modifyTenantData':
      return ok({
        collection: ctx.params.collection,
        ...((await businessRows(ctx, ctx.params.collection, id))[0] ?? fail(404, 'NOT_FOUND')),
      })
    default:
      return fail(404, 'NOT_FOUND')
  }
}

export async function businessRows(
  ctx: Access,
  collection: string,
  id?: string,
): Promise<{ id: string; etag: string; value: unknown }[]> {
  switch (collection) {
    case 'approvals':
      return ownerApprovals(ctx, id)
    case 'delegations':
      return (await delegations(ctx, id, true)).map((value) => ({ id: value.id, etag: value.etag, value }))
    case 'leaves':
      return (await leaveRows(ctx, ctx.query.memberId, id)).map(({ value, version }) => ({
        id: value.id,
        etag: tag(version),
        value,
      }))
    case 'leaveEntries':
      return (await entries(ctx, ctx.query.memberId, id)).map((row) => ({
        id: row.id,
        etag: tag(1),
        value: entryValue(row),
      }))
    case 'workPolicies':
    case 'leavePolicies':
    case 'approvalPolicies':
      return policyRows(ctx, collection, id)
    default:
      return fail(404, 'NOT_FOUND')
  }
}
