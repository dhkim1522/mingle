import type { Schema } from '@mingle/contracts'
import { Badge, Button, EmptyState, IconTile, Input, Modal, Notice, Switch, toast } from '@mingle/ui'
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
} from './controls'
import { useFieldErrors } from './field-errors'

type State = Schema['AttendanceNetwork']
type Network = Schema['AttendanceNetworkInput']['networks'][number]
type Save = (from: State, next: { enabled: boolean; networks: Network[] }, message: string) => Promise<void>
const endpoint = '/admin/attendance-network'
const entries = (state: State): Network[] => state.networks.map(({ name, address }) => ({ name, address }))

// Server rejections that blame the address. The server alone decides what may be registered.
const addressCodes = {
  INVALID_NETWORK: ['address', '주소 형식을 확인해 주세요. 예) 203.0.113.10'],
  INTERNAL_NETWORK: [
    'address',
    '사무실 안에서만 쓰는 주소예요. 회사에서 접속해 자동으로 채워진 주소를 써 주세요.',
  ],
  WIDE_NETWORK: ['address', '범위가 너무 넓어 회사 밖도 포함될 수 있어요. /24부터 /32까지 입력해 주세요.'],
  DUPLICATE_NETWORK: ['address', '이미 등록한 주소예요.'],
} as const
// Devices on one IPv6 line each have their own address within the same /64.
const suggested = (address: string) => (address.includes(':') ? address + '/64' : address)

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
  const registered = state.networks.some((item) => item.current)
  const here = suggested(state.currentAddress)
  const [address, setAddress] = useState(editing?.address ?? (registered ? '' : here))
  const last = !!editing && state.enabled && state.networks.length === 1
  const run = (job: () => Promise<void>) =>
    void action.run(async () => {
      try {
        await job()
        close()
      } catch (e) {
        if (!fields.fromApi(e, addressCodes)) throw e
      }
    })
  const submit = submitted((values) => {
    const next = { name: read(values, 'name'), address: address.trim() }
    if (
      !fields.check({
        name: !next.name && '이름을 입력해 주세요.',
        address: !next.address && '주소를 입력해 주세요.',
      })
    )
      return
    const networks = entries(state)
    if (index === undefined) networks.push(next)
    else networks[index] = next
    run(() =>
      save(
        state,
        { enabled: state.enabled || turnOn, networks },
        turnOn
          ? `${next.name} 인터넷을 추가하고 켰어요.`
          : `${next.name} 인터넷을 ${editing ? '바꿨어요' : '추가했어요'}.`,
      ),
    )
  })
  return (
    <Modal
      open
      width="narrow"
      title={editing ? '회사 인터넷 수정' : '회사 인터넷 추가'}
      onOpenChange={(open) => {
        if (!open && !action.busy) guard.request(close)
      }}
    >
      {guard.dialog}
      <form className="biz-form" noValidate onChangeCapture={guard.markEdited} onSubmit={submit}>
        <label htmlFor="biz-network-name">
          이름
          <Input
            id="biz-network-name"
            name="name"
            maxLength={50}
            autoComplete="off"
            placeholder="예) 본사"
            defaultValue={editing?.name}
            {...fields.field('name')}
          />
          {fields.message('name')}
        </label>
        <label htmlFor="biz-network-address">
          인터넷 주소 (IP)
          <Input
            id="biz-network-address"
            maxLength={60}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="예) 203.0.113.10"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            {...fields.field('address')}
          />
          {fields.message('address')}
          {!fields.has('address') && (
            <small>
              {!editing && address === here
                ? '지금 접속한 주소예요. 회사 인터넷일 때만 등록해 주세요.'
                : '여러 주소는 203.0.113.0/24처럼 범위로 입력해요.'}
            </small>
          )}
        </label>
        {editing && !registered && address !== here && (
          <Button
            variant="secondary"
            onClick={() => {
              guard.markEdited()
              fields.clear('address')
              setAddress(here)
            }}
          >
            <Wifi size={17} />
            지금 접속한 주소로 채우기
          </Button>
        )}
        {editing && (
          <Button
            variant="ghost"
            className="biz-network-remove"
            disabled={action.busy}
            onClick={() =>
              run(() =>
                save(
                  state,
                  {
                    enabled: state.enabled && !last,
                    networks: entries(state).filter((_, position) => position !== index),
                  },
                  last ? '주소를 삭제하고 출근 확인을 껐어요.' : `${editing.name} 인터넷을 삭제했어요.`,
                ),
              )
            }
          >
            {last ? '삭제하고 출근 확인 끄기' : '삭제'}
          </Button>
        )}
        {alertFor(action.error)}
        <div className="mx-actions">
          <Button variant="secondary" disabled={action.busy} onClick={() => guard.request(close)}>
            취소
          </Button>
          <Button type="submit" loading={action.busy}>
            {editing ? '저장' : turnOn ? '추가하고 켜기' : '추가'}
          </Button>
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
  const here = state.networks.find((item) => item.current)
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
      save(state, { enabled, networks: entries(state) }, `출근 확인을 ${enabled ? '켰' : '껐'}어요.`),
    )
  return (
    <div className="ma-policy biz-networks">
      <section className="biz-card ma-policy-editor">
        <div className="biz-between biz-network-switch">
          <div className="biz-grow">
            <strong>회사 인터넷에서만 출근</strong>
            <small>근무 장소가 사무실일 때 확인해요.</small>
          </div>
          <Switch
            label="회사 인터넷에서만 출근"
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
        <div className="biz-between">
          <h2 className="biz-heading">
            회사 인터넷
            <Badge>{state.networks.length}개</Badge>
          </h2>
          <Button onClick={() => open({ from: state })}>
            <Plus size={17} />
            인터넷 추가
          </Button>
        </div>
        {state.networks.length ? (
          <div className="biz-list">
            {state.networks.map((item, index) => (
              <Button
                variant="ghost"
                className="biz-network-row"
                key={item.address}
                onClick={() => open({ from: state, index })}
              >
                <IconTile icon={Wifi} tone="mint" />
                <span className="biz-grow">
                  <strong className="biz-list-title">{item.name}</strong>
                  <small>{item.address}</small>
                </span>
                {here === item && <Badge tone="success">지금 접속 중</Badge>}
                <ChevronRight size={16} />
              </Button>
            ))}
          </div>
        ) : (
          <EmptyState icon={Wifi} title="등록한 회사 인터넷이 없어요" />
        )}
      </section>
      <section className="biz-card ma-scope">
        <h2 className="ma-title">
          <IconTile icon={Wifi} size="section" />
          지금 접속한 인터넷
        </h2>
        <dl className="mx-facts">
          <div>
            <dt>주소</dt>
            <dd>{state.currentAddress}</dd>
          </div>
          <div>
            <dt>등록</dt>
            <dd>{here?.name ?? '등록 안 됨'}</dd>
          </div>
        </dl>
        {state.enabled && !here && <Notice tone="warning">이 인터넷에서는 사무실 출근이 막혀요.</Notice>}
      </section>
      {dialog === 'confirm' ? (
        <Modal
          open
          width="narrow"
          title="회사 인터넷이 맞는지 확인해 주세요"
          onOpenChange={() => open(undefined)}
        >
          <div className="biz-form">
            <Notice tone="warning">
              지금 접속한 인터넷({state.currentAddress})은 등록돼 있지 않아요. 켜면 여기서는 사무실 출근이
              막혀요.
            </Notice>
            <div className="mx-actions">
              <Button variant="secondary" onClick={() => open(undefined)}>
                취소
              </Button>
              <Button
                onClick={() => {
                  open(undefined)
                  change(true)
                }}
              >
                켜기
              </Button>
            </div>
          </div>
        </Modal>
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
