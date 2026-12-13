import type { Meta, StoryObj } from '@storybook/react-vite'
import { Textarea } from '@mingle/ui'

const meta = {
  title: '입력과 선택/여러 줄 입력 · Textarea',
  component: Textarea,
  tags: ['autodocs'],
  args: { rows: 4, maxLength: 200, placeholder: '기안자에게 전달할 사유를 입력하세요.', disabled: false },
  render: (args) => (
    <div className="ms-stack">
      <label className="ms-label">
        반려 사유
        <Textarea {...args} />
      </label>
    </div>
  ),
} satisfies Meta<typeof Textarea>
export default meta
type Story = StoryObj<typeof meta>

export const Reason: Story = { name: '반려 사유 작성' }
export const ReadOnly: Story = {
  name: '제출된 사유',
  args: { readOnly: true, defaultValue: '이미 확정된 팀 일정과 겹쳐요.\n날짜를 다시 확인해 주세요.' },
}
