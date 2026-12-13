import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { coverage } from '@mingle/ui/coverage'
import { WorkPreview } from '../../web/src/previews/work'
import { PeoplePreview } from '../../web/src/previews/people'

const examples = coverage.filter((screen) => screen.status === 'preview')

function Example({ start }: { start: number }) {
  const [id, go] = useState(start)
  return (
    <div className="ms-screen">
      {id <= 4 ? <WorkPreview id={id} go={go} /> : <PeoplePreview id={id} go={go} />}
    </div>
  )
}

const meta = {
  title: '화면 예시/웹과 모바일',
  component: Example,
  parameters: { layout: 'fullscreen' },
  argTypes: {
    start: {
      name: '시작 화면',
      options: examples.map((item) => item.id),
      control: { type: 'select', labels: Object.fromEntries(examples.map((item) => [item.id, item.title])) },
    },
  },
  render: (args) => <Example key={args.start} {...args} />,
} satisfies Meta<typeof Example>
export default meta
type Story = StoryObj<typeof meta>

export const Team: Story = { name: '01 팀 대화', args: { start: 1 } }
export const NewTask: Story = { name: '02 대화에서 업무 만들기', args: { start: 2 } }
export const Board: Story = { name: '03 팀 보드', args: { start: 3 } }
export const Calendar: Story = { name: '04 팀 캘린더', args: { start: 4 } }
export const Approval: Story = { name: '07 결재자 시점', args: { start: 7 } }
export const Admin: Story = { name: '49 고객사 관리', args: { start: 49 } }
export const Platform: Story = { name: '55 플랫폼 운영', args: { start: 55 } }
export const Before: Story = { name: '91 외근 출근 전', args: { start: 91 } }
export const Working: Story = { name: '92 외근 근무 중', args: { start: 92 } }
export const Done: Story = { name: '93 외근 퇴근 완료', args: { start: 93 } }
export const Offline: Story = { name: '94 연결 끊김과 기록 확인', args: { start: 94 } }
