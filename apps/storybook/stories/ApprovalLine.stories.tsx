import type { Meta, StoryObj } from '@storybook/react-vite'
import { ApprovalLine } from '@mingle/ui/patterns/people'

const meta = {
  title: '업무 패턴/결재선 · ApprovalLine',
  component: ApprovalLine,
  tags: ['autodocs'],
  args: {
    steps: [
      { name: '윤하린', role: '기안자', status: 'submitted', time: '오전 9:12' },
      { name: '김하늘', role: '팀장', status: 'pending' },
      { name: '한서윤', role: '최종 결재자', status: 'waiting' },
    ],
  },
  render: (args) => (
    <div className="ms-stack" style={{ width: 'min(460px, calc(100vw - 7rem))' }}>
      <ApprovalLine {...args} />
    </div>
  ),
} satisfies Meta<typeof ApprovalLine>
export default meta
type Story = StoryObj<typeof meta>

export const Pending: Story = { name: '순차 결재 대기' }
export const Approved: Story = {
  name: '승인 완료',
  args: {
    steps: [
      { name: '김하늘', role: '팀장', status: 'approved', time: '오전 9:40' },
      { name: '한서윤', role: '최종 결재자', status: 'approved', time: '오전 10:20' },
    ],
  },
}
export const Rejected: Story = {
  name: '반려',
  args: { steps: [{ name: '김하늘', role: '팀장', status: 'rejected', time: '오전 9:45' }] },
}
export const Empty: Story = { name: '결재자 미지정', args: { steps: [] } }
