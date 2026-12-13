import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn } from 'storybook/test'
import { Button } from '@mingle/ui'

const meta = {
  title: '기본 요소/버튼 · Button',
  component: Button,
  tags: ['autodocs'],
  args: {
    children: '팀에 공유하고 만들기',
    variant: 'primary',
    size: 'md',
    disabled: false,
    loading: false,
    onClick: fn(),
  },
  argTypes: {
    variant: { control: 'select', options: ['primary', 'secondary', 'ghost', 'danger'] },
    size: { control: 'inline-radio', options: ['sm', 'md', 'lg'] },
    children: { control: 'text' },
  },
} satisfies Meta<typeof Button>
export default meta
type Story = StoryObj<typeof meta>

export const Primary: Story = {
  name: '기본 동작',
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button'))
    await expect(args.onClick).toHaveBeenCalledOnce()
  },
}
export const Focused: Story = {
  name: '키보드 초점',
  play: async ({ canvas, userEvent }) => {
    await userEvent.tab()
    await expect(canvas.getByRole('button')).toHaveFocus()
  },
}
export const Disabled: Story = { name: '권한 없음', args: { disabled: true, children: '변경사항 저장' } }
export const Loading: Story = { name: '저장 중', args: { loading: true, children: '저장 중' } }
export const Destructive: Story = {
  name: '주의가 필요한 작업',
  args: { variant: 'danger', children: '계정 정지' },
}
