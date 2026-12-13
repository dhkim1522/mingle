import type { Meta, StoryObj } from '@storybook/react-vite'
import { Select } from '@mingle/ui'

const meta = {
  title: '입력과 선택/선택 목록 · Select',
  component: Select,
  tags: ['autodocs'],
  args: { defaultValue: 'todo', disabled: false },
  argTypes: { defaultValue: { control: 'select', options: ['todo', 'doing', 'done'] } },
  render: (args) => (
    <div className="ms-stack">
      <label className="ms-label">
        업무 상태
        <Select {...args} key={String(args.defaultValue)}>
          <option value="todo">할 일</option>
          <option value="doing">진행 중</option>
          <option value="done">완료</option>
        </Select>
      </label>
    </div>
  ),
} satisfies Meta<typeof Select>
export default meta
type Story = StoryObj<typeof meta>

export const State: Story = { name: '업무 상태 변경' }
export const Disabled: Story = { name: '변경 불가', args: { disabled: true, defaultValue: 'done' } }
