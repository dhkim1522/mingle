import type { Meta, StoryObj } from '@storybook/react-vite'
import { TaskCard } from '@mingle/ui/patterns/work'
import { useState, type ComponentProps } from 'react'
import { taskLabels } from '@mingle/ui/patterns/work'

function EditableTask(props: ComponentProps<typeof TaskCard>) {
  const [status, change] = useState(props.status)
  return (
    <div className="ms-stack">
      <TaskCard {...props} status={status} onStatusChange={change} />
      <p className="ms-help" role="status">
        업무 상태 · {taskLabels[status]}
      </p>
    </div>
  )
}

const meta = {
  title: '업무 패턴/업무 카드 · TaskCard',
  component: TaskCard,
  tags: ['autodocs'],
  args: {
    title: '환영 키트 시안 정리',
    project: '새 멤버 온보딩',
    assignee: '윤하린',
    status: 'todo',
    dueDate: '2026-12-18',
    selected: false,
  },
  argTypes: { status: { control: 'select', options: ['todo', 'doing', 'done'] } },
  render: (args) => <EditableTask key={args.status} {...args} />,
} satisfies Meta<typeof TaskCard>
export default meta
type Story = StoryObj<typeof meta>

export const Assigned: Story = { name: '담당자와 마감일' }
export const NoDueDate: Story = { name: '날짜 미정', args: { dueDate: '', assignee: undefined } }
export const Complete: Story = { name: '완료', args: { status: 'done' } }
