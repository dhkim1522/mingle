import type { Schema } from '@mingle/contracts'
import { themes } from '@mingle/themes'
import { Button, IconTile, Input, Select, ThemePicker, toast } from '@mingle/ui'
import { Palette } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ApiError, type Client } from './api'
import { useAsking } from './company-logo'
import { alertFor, EditButton, submitted, useAction } from './controls'
import { useFieldErrors } from './field-errors'

type Settings = Schema['Settings']
type Props = {
  client: Client
  settings: Settings
  onAsking: (open: boolean) => void
  onChange: (settings: Settings) => void
  /** Reads the settings again, after someone else changed them first. */
  reload: () => void
}

/** Saves only what changed, so a value someone else set meanwhile is not put back. */
function useSave({ client, settings, onChange, reload }: Props) {
  const action = useAction()
  const save = (body: Partial<Pick<Settings, 'theme' | 'timeZone'>> & { name?: string }, done: () => void) =>
    void action.run(async () => {
      try {
        const next = await client.request<Settings>('/admin/settings', {
          method: 'PATCH',
          etag: settings.etag,
          body,
        })
        done()
        onChange(next)
        toast.success('회사 설정을 변경했어요.')
      } catch (e) {
        if (e instanceof ApiError && e.status === 412) reload()
        throw e
      }
    })
  return { ...action, save }
}

function Actions({ busy, cancel }: { busy: boolean; cancel: () => void }) {
  return (
    <div className="ma-inline-actions">
      <Button size="sm" variant="secondary" disabled={busy} onClick={cancel}>
        취소
      </Button>
      <Button size="sm" type="submit" loading={busy}>
        저장
      </Button>
    </div>
  )
}

/** The company's name, edited on its own line. Only the top administrator can change it. */
export function NameRow({ company, owner, ...props }: Props & { company: string; owner: boolean }) {
  const [draft, setDraft] = useState<string>()
  const { save, busy, error, setError } = useSave(props)
  const fields = useFieldErrors<'name'>('ma-company-name')
  const row = useRef<HTMLDivElement>(null)
  const editing = draft !== undefined
  const wasEditing = useRef(false)
  useAsking(editing && draft !== company, props.onAsking)
  useEffect(() => {
    // The pencil and the field replace each other, so the focus moves to the one that is left.
    if (editing) row.current?.querySelector('input')?.select()
    else if (wasEditing.current) row.current?.querySelector('button')?.focus()
    wasEditing.current = editing
  }, [editing])
  const close = () => {
    fields.clear()
    setError('')
    setDraft(undefined)
  }
  return (
    <div ref={row}>
      <dt>이름</dt>
      {editing ? (
        <dd className="ma-row-edit">
          <form
            noValidate
            onSubmit={submitted(() => {
              const name = draft.trim()
              if (!fields.check({ name: !name && '회사 이름을 입력해 주세요.' })) return
              if (name === company) close()
              else save({ name }, close)
            })}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && !e.nativeEvent.isComposing && !busy) close()
            }}
          >
            <Input
              name="name"
              aria-label="회사 이름"
              autoComplete="off"
              value={draft}
              disabled={busy}
              onChange={(e) => setDraft(e.target.value)}
              {...fields.field('name', { limit: 100 })}
            />
            {fields.message('name')}
            {alertFor(error)}
            <Actions busy={busy} cancel={close} />
          </form>
        </dd>
      ) : (
        <>
          <dd>{company}</dd>
          {owner && (
            <dd className="ma-row-actions">
              <EditButton label="회사 이름 변경" onClick={() => setDraft(company)} />
            </dd>
          )}
        </>
      )}
    </div>
  )
}

const zones = Intl.supportedValuesOf('timeZone')
// The browser has no Korean city names, so other zones keep their standard name.
const zoneName = (zone: string) => (zone === 'Asia/Seoul' ? '서울 (한국 표준시)' : zone)

/** Theme and time zone, chosen in place. They reach the whole company, so they wait for 저장. */
export function ThemeCard(props: Props) {
  const { settings } = props
  const [chosen, choose] = useState<Partial<Pick<Settings, 'theme' | 'timeZone'>>>({})
  const { save, busy, error, setError } = useSave(props)
  const theme = chosen.theme ?? settings.theme
  const timeZone = chosen.timeZone ?? settings.timeZone
  const changes = {
    ...(theme !== settings.theme && { theme }),
    ...(timeZone !== settings.timeZone && { timeZone }),
  }
  const changed = Object.keys(changes).length > 0
  useAsking(changed, props.onAsking)
  const form = useRef<HTMLFormElement>(null)
  const wasChanged = useRef(false)
  useEffect(() => {
    if (busy) return
    // 취소 and 저장 leave with the change, so a focus that was on them returns to the theme in use.
    if (wasChanged.current && !changed && document.activeElement === document.body)
      form.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus()
    wasChanged.current = changed
  }, [changed, busy])
  const pick = (value: typeof chosen) => {
    setError('')
    choose({ ...chosen, ...value })
  }
  const clear = () => {
    choose({})
    setError('')
  }
  return (
    <section className="ma-card">
      <h2>
        <IconTile icon={Palette} size="section" />
        테마·시간대
      </h2>
      <form ref={form} className="mx-form" onSubmit={submitted(() => changed && save(changes, clear))}>
        <div className="ma-settings">
          <fieldset className="mx-options" disabled={busy}>
            <legend>테마 색상</legend>
            <ThemePicker value={theme} onChange={(theme) => pick({ theme })} />
            <div data-theme={theme} className="mx-preview">
              {themes[theme].name}
            </div>
          </fieldset>
        </div>
        <label htmlFor="ma-zone">
          시간대
          <Select
            id="ma-zone"
            value={timeZone}
            disabled={busy}
            onChange={(e) => pick({ timeZone: e.target.value })}
          >
            {/* A zone saved under an older name is missing from the browser's list. */}
            {!zones.includes(settings.timeZone) && <option>{settings.timeZone}</option>}
            {zones.map((zone) => (
              <option key={zone} value={zone}>
                {zoneName(zone)}
              </option>
            ))}
          </Select>
        </label>
        {changed && alertFor(error)}
        {changed && <Actions busy={busy} cancel={clear} />}
      </form>
    </section>
  )
}
