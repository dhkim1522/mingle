import type { Schema } from '@mingle/contracts'
import { type Access, fail, one } from './core'

export type Kind = 'titles' | 'ranks' | 'userTypes'
const invalid: Record<Kind, string> = {
  titles: 'INVALID_TITLE',
  ranks: 'INVALID_RANK',
  userTypes: 'INVALID_USER_TYPE',
}

type Choices = Pick<Schema['Catalog'], Kind | 'version'>

// Scope the snapshot to one command. Checking a batch must never load usage counts,
// and a subsequent command must observe catalog edits, including a newly empty list.
export class CompanyCatalog {
  private snapshot?: Promise<Choices>

  constructor(private readonly ctx: Access) {}

  choices() {
    this.snapshot ??= one<Choices>(
      this.ctx.db,
      'SELECT titles,ranks,user_types AS "userTypes",catalog_version AS version FROM tenants WHERE id=$1',
      [this.ctx.tenant],
    )
    return this.snapshot
  }

  async requireChoice(kind: Kind, value?: string, previous?: string) {
    if (value === undefined || value === previous || (kind === 'userTypes' && value === '')) return
    if (!(await this.choices())[kind].includes(value)) fail(422, invalid[kind])
  }
}
