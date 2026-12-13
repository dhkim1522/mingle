import type { Meta, StoryObj } from '@storybook/react-vite'
import { Notice } from '@mingle/ui'

const meta = {
  title: '피드백/안내문 · Notice',
  component: Notice,
  tags: ['autodocs'],
  args: { tone: 'accent', children: '직접 입력한 내용만 프로덕트팀에 공개돼요.' },
  argTypes: {
    children: { control: 'text' },
    tone: { control: 'select', options: ['accent', 'neutral', 'success', 'warning', 'danger'] },
  },
  render: (args) => (
    <div className="ms-stack">
      <Notice {...args} />
    </div>
  ),
} satisfies Meta<typeof Notice>
export default meta
type Story = StoryObj<typeof meta>

export const Info: Story = { name: '공개 범위' }
export const Saved: Story = {
  name: '저장 완료',
  args: { tone: 'success', children: '변경한 마감일을 저장했어요.' },
}
export const Offline: Story = {
  name: '기록 확인 중',
  args: { tone: 'warning', children: '연결이 끊겼어요. 기록을 확인할 때까지 기다려 주세요.' },
}
export const AttachmentError: Story = {
  name: '첨부 오류',
  args: { tone: 'danger', children: '이 파일은 보낼 수 없어요. 다른 파일을 선택해 주세요.' },
}
