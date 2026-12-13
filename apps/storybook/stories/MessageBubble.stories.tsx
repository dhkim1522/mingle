import type { Meta, StoryObj } from '@storybook/react-vite'
import { MessageBubble } from '@mingle/ui/patterns/work'
import { Mention } from '@mingle/ui/patterns/work'

const meta = {
  title: '업무 패턴/메시지 · MessageBubble',
  component: MessageBubble,
  tags: ['autodocs'],
  args: {
    author: '한서윤',
    time: '오전 9:12',
    children: '다음 주에 합류할 동료들을 위한 온보딩 자료예요.',
    mine: false,
    tone: 'mint',
  },
  argTypes: {
    children: { control: 'text' },
    tone: { options: ['mint', 'lilac', 'peach', 'blue', 'rose'], control: 'select' },
  },
  render: (args) => (
    <div className="ms-stack">
      <MessageBubble {...args} />
    </div>
  ),
} satisfies Meta<typeof MessageBubble>
export default meta
type Story = StoryObj<typeof meta>

export const Received: Story = { name: '받은 메시지' }
export const Mine: Story = {
  name: '보낸 메시지',
  args: { mine: true, author: '윤하린', children: '좋아요! 키트 구성도 같이 볼게요.' },
}
export const Mentioned: Story = {
  name: '동료 언급',
  render: (args) => (
    <MessageBubble {...args}>
      <Mention name="윤하린" /> 시안을 확인해 주세요.
    </MessageBubble>
  ),
}
