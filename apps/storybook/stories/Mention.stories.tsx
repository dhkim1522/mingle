import type { Meta, StoryObj } from '@storybook/react-vite'
import { Mention } from '@mingle/ui/patterns/work'

const meta = {
  title: '업무 패턴/동료 언급 · Mention',
  component: Mention,
  tags: ['autodocs'],
  args: { name: '윤하린' },
  render: (args) => (
    <p>
      <Mention {...args} /> 이번 주 금요일에 만나요.
    </p>
  ),
} satisfies Meta<typeof Mention>
export default meta
type Story = StoryObj<typeof meta>

export const Name: Story = { name: '본문 속 이름' }
