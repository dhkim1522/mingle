import type { Schema } from '@mingle/contracts'
import type { Access, Context } from './core'

// Who saved the current version of a task, team event or company event (031-last-editor.sql).
// Raise the version only through `save`, so that the editor always changes with it.
export const LastEditor = {
  // SET fragment. Bind LastEditor.id(ctx) to the given parameter.
  save: (param: `$${number}`) => `version=version+1,updated_version=version+1,updated_by=${param}` as const,

  // Null stands for the platform operator, whose account stays in the audit log only.
  id: (ctx: Context) => ((ctx as Access).surface === 'platform' ? null : ctx.member),

  // Reads the name with the row, so it shares the row's visibility rule and version.
  // People who left keep their name, as authors do.
  projection: (row: 't' | 'e') => `CASE
    WHEN ${row}.updated_version IS DISTINCT FROM ${row}.version THEN NULL
    WHEN ${row}.updated_by IS NULL THEN jsonb_build_object('kind','owner','displayName','플랫폼 운영자')
    ELSE (SELECT jsonb_build_object('kind','member','membershipId',editor.id,'displayName',editor.display_name)
            FROM members editor WHERE editor.tenant_id=${row}.tenant_id AND editor.id=${row}.updated_by)
  END AS "updatedBy"`,

  // Leave the field out when the row was never edited or its editor is unknown.
  field: (updatedBy: Schema['ChangeActor'] | null) => (updatedBy ? { updatedBy } : {}),
}
