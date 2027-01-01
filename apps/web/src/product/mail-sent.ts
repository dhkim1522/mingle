import type { Schema } from '@mingle/contracts'
import { toast } from '@mingle/ui'
import { useEffect, useEffectEvent, useRef } from 'react'
import { ApiError, type Client } from './api'

/** Mails sent from this tab, until their delivery is known. A failure is told wherever the sender is by then. */
export function useDeliveries(client: Client, revision: number, open: (id: string) => void) {
  const waiting = useRef(new Set<string>())
  const look = useEffectEvent(async (id: string) => {
    try {
      const mail = await client.request<Schema['Mail']>('/mail/' + id)
      if (mail.delivering || !waiting.current.delete(id) || !mail.failures?.length) return
      const [{ address }, ...others] = mail.failures
      toast.error(`${address}${others.length ? ` 외 ${others.length}곳` : ''}에 메일을 전달하지 못했어요.`, {
        action: { label: '확인', onClick: () => open(id) },
      })
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) waiting.current.delete(id)
    }
  })
  // biome-ignore lint/correctness/useExhaustiveDependencies: a delivery announces itself as a change.
  useEffect(() => {
    for (const id of waiting.current) void look(id)
  }, [revision])
  return {
    wait: (id: string) => void waiting.current.add(id),
    forget: (id: string) => void waiting.current.delete(id),
  }
}
