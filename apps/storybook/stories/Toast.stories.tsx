import type { Meta, StoryObj } from '@storybook/react-vite'
import { Toast } from '@mingle/ui'
import { useState, type ComponentProps } from 'react'
import { fn } from 'storybook/test'
import { Button } from '@mingle/ui'

function Confirmation(props: ComponentProps<typeof Toast>) {
  const [visible, show] = useState(true)
  return visible ? (
    <Toast
      {...props}
      onClose={() => {
        show(false)
        props.onClose()
      }}
    />
  ) : (
    <Button variant="secondary" onClick={() => show(true)}>
      다시 보기
    </Button>
  )
}

const meta = {
  title: '피드백/완료 알림 · Toast',
  component: Toast,
  tags: ['autodocs'],
  args: { children: '팀 보드에 업무를 등록했어요.', onClose: fn() },
  argTypes: { children: { control: 'text' } },
  render: (args) => <Confirmation {...args} />,
} satisfies Meta<typeof Toast>
export default meta
type Story = StoryObj<typeof meta>

export const Dismissible: Story = { name: '닫고 다시 보기' }
