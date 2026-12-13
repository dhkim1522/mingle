import type { Meta, StoryObj } from '@storybook/react-vite'
import { DataTable } from '@mingle/ui'

const meta = {
  title: '탐색과 목록/데이터 표 · DataTable',
  component: DataTable,
  tags: ['autodocs'],
  args: {
    caption: '구성원 현황',
    columns: ['이름', '소속', '상태'],
    rows: [
      ['윤하린', '프로덕트팀', '활성'],
      ['김하늘', '프로덕트팀', '활성'],
      ['이준호', '디자인팀', '초대 대기'],
    ],
  },
  render: (args) => (
    <div className="ms-stack" style={{ width: 'min(520px, calc(100vw - 7rem))' }}>
      <DataTable {...args} />
    </div>
  ),
} satisfies Meta<typeof DataTable>
export default meta
type Story = StoryObj<typeof meta>

export const Members: Story = { name: '구성원 현황' }
export const Changes: Story = {
  name: '고객사 설정 변경 이력',
  args: {
    caption: '변경 이력',
    columns: ['처리 시각', '작업자', '항목', '버전'],
    rows: [
      ['12월 14일 09:10', '윤하린', '근무 정책', '4'],
      ['12월 14일 09:10', '윤하린', '휴가 정책', '2'],
    ],
  },
}
