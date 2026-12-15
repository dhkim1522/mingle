import type { Meta, StoryObj } from '@storybook/react-vite'
import { Checkbox } from '@mingle/ui'
import { expect } from 'storybook/test'

const meta = {
  title: '입력과 선택/체크박스 · Checkbox',
  component: Checkbox,
  tags: ['autodocs'],
  args: { label: '담당한 업무만 보기', defaultChecked: false, disabled: false },
  render: (args) => <Checkbox key={String(args.defaultChecked)} {...args} />,
} satisfies Meta<typeof Checkbox>
export default meta
type Story = StoryObj<typeof meta>

export const Filter: Story = {
  name: '담당자 필터',
  play: async ({ canvas, userEvent }) => {
    const field = canvas.getByRole('checkbox')
    await userEvent.click(field)
    await expect(field).toBeChecked()
  },
}
export const Locked: Story = { name: '선택됨 · 변경 불가', args: { disabled: true, defaultChecked: true } }

export const States: Story = {
  name: '기본 · 선택 · 비활성 · 오류',
  render: () => (
    <div className="ms-stack">
      <Checkbox label="제품팀" />
      <Checkbox label="디자인팀" defaultChecked />
      <Checkbox label="운영팀" disabled />
      <Checkbox label="대표 팀을 선택해 주세요" aria-invalid="true" />
    </div>
  ),
  play: async ({ canvas, userEvent }) => {
    const item = canvas.getByRole('checkbox', { name: '제품팀' })
    item.focus()
    await userEvent.keyboard(' ')
    await expect(item).toBeChecked()
    await expect(canvas.getByRole('checkbox', { name: '운영팀' })).toBeDisabled()
  },
}
