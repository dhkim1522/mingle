import type { Meta, StoryObj } from '@storybook/react-vite'
import { Badge } from '@mingle/ui'

const meta = {
  title: '기본 요소/상태 표시 · Badge',
  component: Badge,
  tags: ['autodocs'],
  args: { children: '결재 중', tone: 'accent' },
  argTypes: {
    children: { control: 'text' },
    tone: {
      options: ['accent', 'neutral', 'success', 'warning', 'danger', 'blue', 'rose'],
      control: 'select',
    },
  },
} satisfies Meta<typeof Badge>
export default meta
type Story = StoryObj<typeof meta>

export const Active: Story = { name: '결재 중' }
export const Waiting: Story = { name: '순서 대기', args: { tone: 'neutral', children: '순서 대기' } }
export const Approved: Story = { name: '승인', args: { tone: 'success', children: '승인' } }
export const Review: Story = { name: '확인 필요', args: { tone: 'warning', children: '확인 필요' } }
export const Rejected: Story = { name: '반려', args: { tone: 'rose', children: '반려' } }

export const Progress: Story = { name: '진행 중', args: { tone: 'blue', children: '진행 중' } }
