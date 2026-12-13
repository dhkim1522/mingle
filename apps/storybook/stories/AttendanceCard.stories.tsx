import type { Meta, StoryObj } from '@storybook/react-vite'
import { AttendanceCard } from '@mingle/ui/patterns/people'

const meta = {
  title: '업무 패턴/근태 카드 · AttendanceCard',
  component: AttendanceCard,
  tags: ['autodocs'],
  args: { state: 'before', date: '12월 14일 월요일', time: '08:58', location: '고정 · 외근' },
  argTypes: { state: { options: ['before', 'working', 'done', 'checking'], control: 'select' } },
  render: (args) => (
    <div className="ms-stack">
      <AttendanceCard {...args} />
    </div>
  ),
} satisfies Meta<typeof AttendanceCard>
export default meta
type Story = StoryObj<typeof meta>

export const Before: Story = { name: '출근 전' }
export const Working: Story = { name: '근무 중', args: { state: 'working', time: '14:12', start: '08:58' } }
export const Done: Story = {
  name: '퇴근 완료',
  args: { state: 'done', time: '18:10', start: '08:58', end: '18:08' },
}
export const Checking: Story = { name: '연결 끊김', args: { state: 'checking', time: '08:59' } }
