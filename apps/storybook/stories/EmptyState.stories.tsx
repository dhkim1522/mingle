import type { Meta, StoryObj } from '@storybook/react-vite'
import { EmptyState } from '@mingle/ui'

const meta = {
  title: '피드백/빈 화면 · EmptyState',
  component: EmptyState,
  tags: ['autodocs'],
  args: { title: '아직 업무가 없어요', description: '첫 업무를 만들면 이곳에 표시돼요.' },
} satisfies Meta<typeof EmptyState>
export default meta
type Story = StoryObj<typeof meta>

export const Board: Story = { name: '빈 보드' }
export const Filter: Story = {
  name: '검색 결과 없음',
  args: { title: '검색 결과가 없어요', description: '담당자나 프로젝트를 바꿔 보세요.' },
}
export const Access: Story = {
  name: '접근 제한',
  args: { title: '이 항목을 열 수 없습니다', description: '현재 회사와 접근 권한을 확인해 주세요.' },
}
