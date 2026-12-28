import type { Meta, StoryObj } from '@storybook/react-vite'
import { Button, FieldError, Input, Modal, readTime, TimeInput, timeIssue } from '@mingle/ui'
import { useId, useRef, useState, type ComponentProps } from 'react'
import { expect } from 'storybook/test'

function EmailField(props: ComponentProps<typeof Input>) {
  const errorId = useId()
  const invalid = props['aria-invalid'] === true
  return (
    <div className="ms-stack">
      <label className="ms-label">
        업무 이메일
        <Input {...props} aria-describedby={invalid ? errorId : undefined} />
        <FieldError id={errorId}>
          {invalid && '이메일 주소 형식으로 입력해 주세요. 예) name@example.com'}
        </FieldError>
      </label>
    </div>
  )
}

function Field({ label, ...props }: { label: string } & ComponentProps<typeof Input>) {
  return (
    <label className="ms-label">
      {label}
      <Input {...props} />
    </label>
  )
}

function DateFields() {
  const [end, setEnd] = useState('')
  const [sent, setSent] = useState('')
  const start = useRef<HTMLInputElement>(null)
  return (
    <form
      className="ms-stack"
      onSubmit={(event) => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        setSent([data.get('start'), data.get('end'), data.get('at')].join('/'))
      }}
    >
      <Field label="시작일" name="start" type="date" ref={start} />
      <Field label="마감일" name="end" type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
      <Field label="위임 시작" name="at" type="datetime-local" />
      <Field label="입사일" name="joined" type="date" defaultValue="2026-12-14" />
      <Field label="읽기 전용" type="date" readOnly value="" />
      <Field label="입력 잠금" type="date" disabled />
      <Field label="오류" type="date" aria-invalid />
      <label className="ms-label">
        근무 시작
        <TimeInput />
      </label>
      <Button variant="secondary" onClick={() => setEnd('2026-12-24')}>
        마감일 채우기
      </Button>
      <Button variant="secondary" onClick={() => setEnd('')}>
        마감일 비우기
      </Button>
      <Button variant="secondary" onClick={() => start.current?.focus()}>
        시작일로 이동
      </Button>
      <Button type="reset" variant="ghost">
        초기화
      </Button>
      <Button type="submit">저장</Button>
      <output>{sent}</output>
    </form>
  )
}

function TimeFields() {
  const [end, setEnd] = useState('20:10')
  const [sent, setSent] = useState('')
  const [open, setOpen] = useState(false)
  return (
    <form
      className="ms-stack"
      onSubmit={(event) => {
        event.preventDefault()
        setSent([new FormData(event.currentTarget).get('start'), end].join('/'))
      }}
    >
      <label className="ms-label">
        시작
        <TimeInput name="start" defaultValue="18:00" />
      </label>
      <label className="ms-label">
        종료
        <TimeInput value={end} onChange={setEnd} />
      </label>
      <label className="ms-label">
        빈 칸
        <TimeInput />
      </label>
      <label className="ms-label">
        읽기 전용
        <TimeInput readOnly value="09:00" />
      </label>
      <label className="ms-label">
        입력 잠금
        <TimeInput disabled defaultValue="09:00" />
      </label>
      <label className="ms-label">
        오류
        <TimeInput defaultValue="2570" aria-invalid aria-describedby="ms-time-error" />
        <FieldError id="ms-time-error">{timeIssue}</FieldError>
      </label>
      <Button variant="secondary" onClick={() => setEnd('21:00')}>
        종료 채우기
      </Button>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        창에서 열기
      </Button>
      <Button type="submit">저장</Button>
      <output>{sent}</output>
      <Modal open={open} onOpenChange={setOpen} title="시각 변경">
        <label className="ms-label">
          창 안의 시각
          <TimeInput defaultValue={readTime('930')} />
        </label>
      </Modal>
    </form>
  )
}

const meta = {
  title: '입력과 선택/한 줄 입력 · Input',
  component: Input,
  tags: ['autodocs'],
  args: { type: 'email', placeholder: 'name@example.com', disabled: false, required: true },
  render: (args) => <EmailField {...args} />,
} satisfies Meta<typeof Input>
export default meta
type Story = StoryObj<typeof meta>

export const Empty: Story = { name: '업무 이메일' }
export const Focus: Story = {
  name: '입력 초점',
  play: async ({ canvas }) => {
    const field = canvas.getByRole('textbox')
    field.focus()
    await expect(field).toHaveFocus()
  },
}
export const Invalid: Story = { name: '형식 오류', args: { defaultValue: 'mingle@', 'aria-invalid': true } }
export const Disabled: Story = {
  name: '입력 잠금',
  args: { defaultValue: 'team@example.com', disabled: true },
}
export const Dates: Story = { name: '빈 날짜 칸', render: () => <DateFields /> }
export const Times: Story = { name: '시각 입력', render: () => <TimeFields /> }
