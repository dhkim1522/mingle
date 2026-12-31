import { Button } from '@mingle/ui'
import { useEffect, useEffectEvent, useState } from 'react'
import './list-end.css'

/**
 * The end of a list that has more. Reaching it loads the next page: a new observer for each cursor
 * fires at once while the end is still in view, so a tall window fills up. After a failure it waits
 * for the retry button.
 */
export function ListEnd(props: { cursor: string; busy?: boolean; error?: boolean; load: () => void }) {
  const { cursor, busy = false, error = false } = props
  // The end is remounted when a window crosses the phone width.
  const [end, setEnd] = useState<HTMLDivElement | null>(null)
  const load = useEffectEvent(props.load)
  // biome-ignore lint/correctness/useExhaustiveDependencies: each cursor needs its own observer.
  useEffect(() => {
    if (!end || busy || error) return
    const watch = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) load()
    })
    watch.observe(end)
    return () => watch.disconnect()
  }, [end, cursor, busy, error])
  return (
    <div className="msw-list-end" ref={setEnd}>
      {error ? (
        <>
          <span role="alert">불러오지 못했어요.</span>
          <Button variant="secondary" size="sm" onClick={props.load}>
            다시 시도
          </Button>
        </>
      ) : (
        busy && (
          <span className="msw-list-loading" role="status">
            불러오는 중…
          </span>
        )
      )}
    </div>
  )
}
