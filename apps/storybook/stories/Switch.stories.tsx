import type { Meta, StoryObj } from '@storybook/react-vite'
import { Switch } from '@mingle/ui'
import { useState, type ComponentProps } from 'react'
import { expect, fn } from 'storybook/test'

function Policy(props: ComponentProps<typeof Switch>) {
  const [enabled, setEnabled] = useState(props.checked)
  return (
    <div className="ms-row">
      <strong>{props.label}</strong>
      <Switch
        {...props}
        checked={enabled}
        onCheckedChange={(next) => {
          setEnabled(next)
          props.onCheckedChange(next)
        }}
      />
      <span aria-live="polite">{enabled ? '사용' : '미사용'}</span>
    </div>
  )
}

const meta = {
  title: '입력과 선택/정책 스위치 · Switch',
  component: Switch,
  tags: ['autodocs'],
  args: { label: '교대·야간', checked: false, disabled: false, onCheckedChange: fn() },
  render: (args) => <Policy key={String(args.checked)} {...args} />,
} satisfies Meta<typeof Switch>
export default meta
type Story = StoryObj<typeof meta>

export const PolicyToggle: Story = {
  name: '근무 정책',
  play: async ({ canvas, userEvent }) => {
    const control = canvas.getByRole('switch')
    await userEvent.click(control)
    await expect(control).toBeChecked()
    await expect(canvas.getByText('사용')).toBeVisible()
  },
}
export const Locked: Story = {
  name: '정책 변경 권한 없음',
  args: { label: '고정 출퇴근', checked: true, disabled: true },
}

export const States: Story = {
  name: '꺼짐 · 켜짐 · 비활성',
  render: (args) => (
    <div className="ms-stack">
      <Policy {...args} label="업무 카드 간격 좁게" checked={false} />
      <Policy {...args} label="메시지 알림" checked />
      <Policy {...args} label="결재 알림" checked={false} disabled />
    </div>
  ),
}
