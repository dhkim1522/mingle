import type { Meta, StoryObj } from '@storybook/react-vite'
import { Skeleton } from '@mingle/ui'

const meta = {
  title: '피드백/불러오는 중 · Skeleton',
  component: Skeleton,
  tags: ['autodocs'],
  args: { width: '100%', height: 16 },
  argTypes: { height: { control: { type: 'range', min: 8, max: 80 } } },
  render: (args) => (
    <div className="ms-stack">
      <Skeleton {...args} />
    </div>
  ),
} satisfies Meta<typeof Skeleton>
export default meta
type Story = StoryObj<typeof meta>

export const Line: Story = { name: '한 줄' }
export const Loading: Story = {
  name: '업무 카드 불러오기',
  render: () => (
    <div className="ms-stack">
      <Skeleton width="35%" height={13} />
      <Skeleton height={24} />
      <Skeleton width="65%" />
    </div>
  ),
}
