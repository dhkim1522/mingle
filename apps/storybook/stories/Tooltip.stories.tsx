import type { Meta, StoryObj } from '@storybook/react-vite'
import { Tooltip } from '@mingle/ui'

const meta = {
  title: '피드백/도움말 · Tooltip',
  component: Tooltip,
  tags: ['autodocs'],
  args: { label: '선택한 팀의 일정만 표시해요.', children: <button type="button">팀 일정 안내</button> },
  argTypes: { children: { control: false } },
} satisfies Meta<typeof Tooltip>
export default meta
type Story = StoryObj<typeof meta>

export const OnHover: Story = { name: '마우스와 키보드' }
export const OnFocus: Story = {
  name: '키보드로 확인',
  play: async ({ canvas }) => {
    canvas.getByRole('button').focus()
  },
}
