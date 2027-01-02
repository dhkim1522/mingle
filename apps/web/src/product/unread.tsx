import { countText } from '@mingle/ui'

/** The round number on a menu or a conversation. Its control says the same in its description. */
export function UnreadCount({ count, quiet }: { count: number; quiet?: boolean }) {
  return count > 0 ? (
    <span className="msw-count" aria-hidden="true" data-quiet={quiet} data-count={countText(count)} />
  ) : null
}
