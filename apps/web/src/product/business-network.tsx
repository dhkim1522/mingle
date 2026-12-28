import type { Schema } from '@mingle/contracts'
import { Badge, Button, IconTile, Input, Modal, Notice, Switch, toast } from '@mingle/ui'
import { ChevronRight, Plus, Wifi } from 'lucide-react'
import { useCallback, useState } from 'react'
import { ApiError, type Client } from './api'
import { useWrite } from './business-common'
import {
  alertFor,
  errorMessage,
  Loading,
  read,
  submitted,
  useAction,
  useDiscardGuard,
  useLoad,
  useReturnRefresh,
  StatusBadge,
} from './controls'
import { useFieldErrors } from './field-errors'
import { covers } from './network-address'

type State = Schema['AttendanceNetwork']
type Network = Schema['AttendanceNetworkInput']['networks'][number]
type Save = (from: State, next: { enabled: boolean; networks: Network[] }, message: string) => Promise<void>
const endpoint = '/admin/attendance-network'
const entries = (state: State): Network[] => state.networks.map(({ name, address }) => ({ name, address }))

// Server rejections that blame the address. The server alone decides what may be registered.
const addressCodes = {
  INVALID_NETWORK: ['address', 'IP 형식을 확인해 주세요. 예) 203.0.113.10'],
  INTERNAL_NETWORK: ['address', '사내망에서만 쓰는 IP예요. 회사에서 접속해 ‘현재 IP 설정’을 눌러 주세요.'],
  WIDE_NETWORK: ['address', '범위가 너무 넓어 회사 밖도 포함될 수 있어요. /24부터 /32까지 입력해 주세요.'],
  DUPLICATE_NETWORK: ['address', '이미 등록한 IP예요.'],
} as const
// Devices on one IPv6 line each have their own address within the same /64.
const suggested = (address: string) => (address.includes(':') ? address + '/64' : address)

// Asks before a save that leaves this connection outside the allowed addresses.
function OutsideConfirm({
  address,
  action,
  close,
  confirm,
}: {
  address: string
  action: '켜기' | '저장' | '삭제'
  close: () => void
  confirm: () => void
}) {
  return (
    <Modal open width="narrow" title="허용 IP를 확인해 주세요" onOpenChange={close}>
      <div className="biz-form">
        {action === '켜기' ? (
          <Notice tone="warning">
            현재 IP({address})는 허용 IP가 아니에요. 켜면 여기서는 출퇴근할 수 없어요.
          </Notice>
        ) : (
          <Notice tone="warning">현재 IP({address})는 허용 IP가 아니에요.</Notice>
        )}
        <div className="mx-actions">
          <Button variant="secondary" onClick={close}>
            취소
          </Button>
          <Button
            onClick={() => {
              close()
              confirm()
            }}
          >
            {action}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

// Works on the list as it was when the window opened. After someone else's change every save is refused
// until it is reopened, so an entry is never mistaken for the one that took its place.
function NetworkEditor({
  state,
  index,
  turnOn,
  save,
  close,
}: {
  state: State
  index?: number
  turnOn: boolean
  save: Save
  close: () => void
}) {
  const guard = useDiscardGuard()
  const action = useAction()
  const fields = useFieldErrors<'name' | 'address'>('biz-network')
  const editing = index === undefined ? undefined : state.networks[index]
  const [address, setAddress] = useState(editing?.address ?? '')
  const last = !!editing && state.enabled && state.networks.length === 1
  const [asking, ask] = useState<{ action: '켜기' | '저장' | '삭제'; confirm: () => void }>()
  const run = (job: () => Promise<void>) =>
    void action.run(async () => {
      try {
        await job()
        close()
      } catch (e) {
        if (!fields.fromApi(e, addressCodes)) throw e
      }
    })
  // Someone already outside loses nothing by a later edit. An address that cannot be read goes to the
  // server, which says what is wrong with it.
  const store = (action: '켜기' | '저장' | '삭제', networks: Network[], message: string) => {
    const enabled = turnOn || (state.enabled && !!networks.length)
    const confirm = () => run(() => save(state, { enabled, networks }, message))
    const inside = networks.map((item) => covers(item.address, state.currentAddress))
    const leaves = turnOn || state.networks.some((item) => item.current)
    if (enabled && leaves && inside.every((found) => found === false)) ask({ action, confirm })
    else confirm()
  }
  const submit = submitted((values) => {
    const next = { name: read(values, 'name'), address: address.trim() }
    if (
      !fields.check({
        name: !next.name && '이름을 입력해 주세요.',
        address: !next.address && 'IP 주소를 입력해 주세요.',
      })
    )
      return
    const networks = entries(state)
    if (index === undefined) networks.push(next)
    else networks[index] = next
    store(
      turnOn ? '켜기' : '저장',
      networks,
      turnOn
        ? `${next.name} IP를 추가하고 켰어요.`
        : `${next.name} IP를 ${editing ? '바꿨어요' : '추가했어요'}.`,
    )
  })
  return (
    <Modal
      open
      width="narrow"
      title={editing ? 'IP 수정' : 'IP 추가'}
      onOpenChange={(open) => {
        if (!open && !action.busy) guard.request(close)
      }}
    >
      {guard.dialog}
      {asking && <OutsideConfirm address={state.currentAddress} {...asking} close={() => ask(undefined)} />}
      <form className="biz-form" noValidate onChangeCapture={guard.markEdited} onSubmit={submit}>
        <label htmlFor="biz-network-name">
          이름
          <Input
            id="biz-network-name"
            name="name"
            autoComplete="off"
            placeholder="예) 본사"
            defaultValue={editing?.name}
            {...fields.field('name', { limit: 50 })}
          />
          {fields.message('name')}
        </label>
        <div className="biz-network-address">
          <label htmlFor="biz-network-address">IP 주소</label>
          <div>
            <Input
              id="biz-network-address"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="예) 203.0.113.10"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              {...fields.field('address', { limit: 60 })}
            />
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                guard.markEdited()
                fields.clear('address')
                setAddress(suggested(state.currentAddress))
              }}
            >
              현재 IP 설정
            </Button>
          </div>
          {fields.message('address')}
        </div>
        {alertFor(action.error)}
        {/* Deleting sits in the same row, so the whole group stays at the bottom edge of the dialog. */}
        <div className="mx-actions biz-network-actions">
          <Button variant="secondary" disabled={action.busy} onClick={() => guard.request(close)}>
            취소
          </Button>
          <Button type="submit" loading={action.busy}>
            {editing ? '저장' : turnOn ? '추가하고 켜기' : '추가'}
          </Button>
          {editing && (
            <Button
              variant="ghost"
              className="biz-type-remove"
              disabled={action.busy}
              onClick={() =>
                store(
                  '삭제',
                  entries(state).filter((_, position) => position !== index),
                  last ? 'IP를 삭제하고 출퇴근 제한을 껐어요.' : `${editing.name} IP를 삭제했어요.`,
                )
              }
            >
              {last ? '삭제하고 출퇴근 제한 끄기' : '삭제'}
            </Button>
          )}
        </div>
      </form>
    </Modal>
  )
}

export function AttendanceNetworks({ client }: { client: Client }) {
  const write = useWrite(client)
  const action = useAction()
  const [dialog, open] = useState<{ from: State; index?: number; turnOn?: boolean } | 'confirm'>()
  const { data, error, reload } = useLoad(
    useCallback((signal: AbortSignal) => client.request<State>(endpoint, { signal }), [client]),
    { keepOnReload: true },
  )
  useReturnRefresh(reload, !dialog && !action.busy)
  if (!data)
    return (
      <section className="biz-card">
        <Loading error={error} reload={reload} />
      </section>
    )
  const state = data
  const here = state.networks.some((item) => item.current)
  const save: Save = async (from, next, message) => {
    const before = { enabled: from.enabled, networks: entries(from) }
    try {
      const saved = await write<State>(endpoint, next, from.etag, 'PUT')
      toast.success(message, {
        action: {
          label: '되돌리기',
          onClick: () =>
            void write(endpoint, { ...before, undo: true }, saved.etag, 'PUT')
              .then(() => toast.success('되돌렸어요.'))
              .catch((e) => toast.error(errorMessage(e)))
              .finally(reload),
        },
      })
    } catch (e) {
      if (e instanceof ApiError && e.status === 412) reload()
      throw e
    }
    reload()
  }
  const change = (enabled: boolean) =>
    void action.run(() =>
      save(state, { enabled, networks: entries(state) }, `출퇴근 제한을 ${enabled ? '켰' : '껐'}어요.`),
    )
  return (
    <div className="ma-policy biz-networks">
      <section className="biz-card ma-policy-editor">
        <div className="biz-between biz-network-switch">
          <strong>IP 출퇴근 제한</strong>
          <Switch
            label="IP 출퇴근 제한"
            checked={state.enabled}
            disabled={action.busy}
            onCheckedChange={(next) => {
              if (next && !state.networks.length) open({ from: state, turnOn: true })
              else if (next && !here) open('confirm')
              else change(next)
            }}
          />
        </div>
        {!dialog && alertFor(action.error)}
        {state.enabled && (
          <div className="biz-network-list">
            <div className="biz-between">
              <h2 className="biz-heading">
                허용 IP 대역
                <Badge>{state.networks.length}개</Badge>
              </h2>
              <Button variant="ghost" onClick={() => open({ from: state })}>
                <Plus size={17} />
                IP 추가
              </Button>
            </div>
            <div className="biz-list">
              {state.networks.map((item, index) => (
                <Button
                  variant="ghost"
                  className="biz-setting-row"
                  key={item.address}
                  onClick={() => open({ from: state, index })}
                >
                  <IconTile icon={Wifi} tone="mint" />
                  <span className="biz-grow">
                    <strong className="biz-list-title">{item.name}</strong>
                    <small>{item.address}</small>
                  </span>
                  <ChevronRight size={16} />
                </Button>
              ))}
            </div>
          </div>
        )}
        <div className="biz-between biz-network-switch" data-off>
          <span className="biz-heading">
            <strong>GPS 출퇴근 제한</strong>
            <StatusBadge name="준비 중" />
          </span>
          <Switch label="GPS 출퇴근 제한" checked={false} disabled onCheckedChange={() => {}} />
        </div>
      </section>
      {dialog === 'confirm' ? (
        <OutsideConfirm
          address={state.currentAddress}
          action="켜기"
          close={() => open(undefined)}
          confirm={() => change(true)}
        />
      ) : (
        dialog && (
          <NetworkEditor
            state={dialog.from}
            index={dialog.index}
            turnOn={!!dialog.turnOn}
            save={save}
            close={() => open(undefined)}
          />
        )
      )}
    </div>
  )
}
