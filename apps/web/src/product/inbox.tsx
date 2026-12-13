import type { Schema } from '@mingle/contracts'
import { Button, Badge } from '@mingle/ui'
import { Bell } from 'lucide-react'
import { useState } from 'react'
import type { Client } from './api'
import { stamp, Loading } from './controls'
import { useRows } from './workspace-data'

const label = {
  message: '새 메시지',
  approval: '결재 진행 상황',
  calendar: '팀 일정 변경',
  task: '팀 업무 변경',
  policy: '회사 정책 변경',
  correction: '근태 정정 처리',
}
type Item = Schema['Notification']
export function Inbox({ client, revision }: { client: Client; revision: number }) {
  const data = useRows<Item>(client, '/notifications', revision)
  const [active, choose] = useState('')
  const [error, report] = useState('')
  async function read(item: Item) {
    choose(item.id)
    report('')
    try {
      await client.request('/notifications/' + item.id + '/read', { method: 'PUT' })
    } catch (err) {
      report((err as Error).message)
    } finally {
      choose('')
      data.reload()
    }
  }
  if (!data.rows) return <Loading {...data} />
  return (
    <section className="mx-body">
      <div className="mx-row">
        <h1>알림</h1>
        <Button variant="secondary" onClick={data.reload}>
          새로고침
        </Button>
      </div>
      <p className="mx-muted">
        읽지 않은 알림 {data.rows.filter((r) => !r.read).length}건 · 대화방의 읽은 위치는 바뀌지 않아요.
      </p>
      {error && <p role="alert">{error}</p>}
      {!data.rows.length ? (
        <p className="mx-empty">새 알림이 없어요.</p>
      ) : (
        <div className="mx-list">
          {data.rows.map((item) => (
            <div key={item.id}>
              <Bell size={17} />
              <div className="mx-grow">
                <strong>{label[item.kind]}</strong>
                <small>{stamp(item.createdAt)}</small>
              </div>
              {item.read ? (
                <Badge>읽음</Badge>
              ) : (
                <Button
                  size="sm"
                  loading={active === item.id}
                  disabled={!!active}
                  onClick={() => void read(item)}
                >
                  읽음으로 표시
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
