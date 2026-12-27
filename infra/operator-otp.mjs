/**
 * Takes the authenticator app and recovery codes away from an operator who lost both.
 * The next sign-in registers a new app, so whoever runs this confirms the person first.
 * Needs only the runtime role. `client` must not be in a transaction.
 */
export async function resetOperator(client, email) {
  await client.query('BEGIN')
  try {
    const { rows } = await client.query(
      "SELECT id FROM accounts WHERE surface='platform' AND lower(email)=lower($1) FOR UPDATE",
      [email],
    )
    if (rows.length !== 1) throw Error('Unknown operator')
    const [{ id }] = rows
    const { rowCount } = await client.query(
      `UPDATE operator_otp SET secret=NULL,confirmed_at=NULL,codes='{}',last_step=0,
         pending_secret=NULL,pending_codes='{}' WHERE account_id=$1`,
      [id],
    )
    if (!rowCount) throw Error('No app registered')
    await client.query('DELETE FROM sessions WHERE account_id=$1', [id])
    await client.query(
      "INSERT INTO global_activity(owner_id,action,result) VALUES($1,'otpReset','allowed')",
      [id],
    )
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  }
}
