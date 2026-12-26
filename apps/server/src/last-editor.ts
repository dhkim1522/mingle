import type { Schema } from '@mingle/contracts'
import type { Access, Context } from './core'

// Who last changed a task, team event or company event, and when
// (034-last-editor.sql, 035-last-update.sql).
// Raise the version only through `save` or `keep`, so that the editor always moves with it.
export type EditorRow = { updatedBy: Schema['ChangeActor'] | null; updatedAt: Date | null }

export const LastEditor = {
  // SET fragment. Bind LastEditor.id(ctx) to the given parameter.
  save: (param: `$${number}`) =>
    `version=version+1,updated_version=version+1,updated_by=${param},updated_at=clock_timestamp()` as const,

  // SET fragment for a change that is not an edit, such as reordering a board. The recorded editor stays.
  keep: 'version=version+1,updated_version=CASE WHEN updated_version=version THEN version+1 ELSE updated_version END',

  // Null stands for the platform operator, whose account stays in the audit log only.
  id: (ctx: Context) => ((ctx as Access).surface === 'platform' ? null : ctx.member),

  // Reads the name with the row, so it shares the row's visibility rule and version.
  // People who left keep their name, as authors do.
  projection: (row: 't' | 'e') => `CASE
    WHEN ${row}.updated_version IS DISTINCT FROM ${row}.version THEN NULL
    WHEN ${row}.updated_by IS NULL THEN jsonb_build_object('kind','owner','displayName','플랫폼 운영자')
    ELSE (SELECT jsonb_build_object('kind','member','membershipId',editor.id,'displayName',editor.display_name)
            FROM members editor WHERE editor.tenant_id=${row}.tenant_id AND editor.id=${row}.updated_by)
  END AS "updatedBy",
  CASE WHEN ${row}.updated_version=${row}.version THEN ${row}.updated_at END AS "updatedAt"`,

  // Leave the fields out when the row was never edited or its editor is unknown.
  // Rows saved before 035 have an editor without a time.
  fields: ({ updatedBy, updatedAt }: EditorRow) => ({
    ...(updatedBy ? { updatedBy } : {}),
    ...(updatedBy && updatedAt ? { updatedAt: updatedAt.toISOString() } : {}),
  }),
}
