export type FailureReason = 'notFound' | 'externalOff' | 'undelivered'
export type OutsideMail = { messageId: string; address: string }
export type OutsideResult = { sent: true } | { sent: false; reason: FailureReason }

/**
 * The one place a mail may leave Mingle. No provider is connected yet, so every address outside the company
 * fails and the sender is told. A provider call must not run inside the delivery transaction: claim the
 * recipient first, and send with messageId and address as the provider's duplicate key.
 */
export function sendOutside(_mail: OutsideMail): OutsideResult {
  return { sent: false, reason: 'externalOff' }
}
