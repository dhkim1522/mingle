import { randomUUID } from 'node:crypto'
import { api } from './access.mjs'
import { activateIssuedAccount } from './password-links.mjs'

async function activate(origin, account, displayName) {
  const client = api(origin)
  const password = randomUUID()
  await activateIssuedAccount(origin, client, account, password)
  await client.post('/auth/sessions', { membershipId: account.id })
  const actor = { kind: 'member', membershipId: account.id, displayName }
  return Object.assign(client, { id: account.id, email: account.email, password, actor })
}

/** Somebody new in the company of `admin`, signed in. */
export async function addColleague(origin, admin, username, name, teamIds, roles = {}) {
  const { accounts } = await admin.post('/admin/accounts', {
    accounts: [
      {
        username,
        personalEmail: username + '@example.com',
        displayName: name,
        teamIds,
        roles: { admin: false, hrAll: false, hrTeamIds: [], leadTeamIds: [], ...roles },
      },
    ],
  })
  return activate(origin, accounts[0], name)
}

// A company of its own keeps a test away from the shared fixtures. Returns its first admin.
export async function freshCompany(origin, operator, password, label) {
  const displayName = label + ' 관리자'
  const { id: tenantId, issued } = await operator.post('/platform/tenants', {
    slug: 'qa-' + randomUUID().slice(0, 8),
    username: 'leader',
    displayName,
    name: label + ' ' + randomUUID().slice(0, 8),
    theme: 'lilac',
    timeZone: 'Asia/Seoul',
    password,
    reason: label + ' 시험',
  })
  const admin = await activate(origin, issued.accounts[0], displayName)
  const colleague = (...person) => addColleague(origin, admin, ...person)
  return Object.assign(admin, { tenantId, colleague })
}
