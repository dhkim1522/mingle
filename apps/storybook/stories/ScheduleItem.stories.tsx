import type { Meta, StoryObj } from '@storybook/react-vite'
import { ScheduleItem } from '@mingle/ui/patterns/work'

const meta = {
  title: '업무 패턴/달력 항목 · ScheduleItem',
  component: ScheduleItem,
  tags: ['autodocs'],
  args: { title: '환영 키트 시안 정리', kind: 'task', done: false },
  argTypes: { kind: { options: ['task', 'event', 'absence'], control: 'inline-radio' } },
  render: (args) => (
    <div className="ms-stack">
      <ScheduleItem {...args} />
    </div>
  ),
} satisfies Meta<typeof ScheduleItem>
export default meta
type Story = StoryObj<typeof meta>

export const Deadline: Story = { name: '업무 마감일' }
export const Meeting: Story = { name: '별도 일정', args: { kind: 'event', title: '14:00 키트 회의' } }
export const Absence: Story = {
  name: '팀에 공개되는 부재',
  args: { kind: 'absence', title: '윤하린 · 부재' },
}
