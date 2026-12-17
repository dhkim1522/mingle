import type { Meta, StoryObj } from '@storybook/react-vite'
import { Composer } from '@mingle/ui/patterns/work'
import { useState, type ComponentProps } from 'react'
import { expect, fn } from 'storybook/test'
import { MessageBubble } from '@mingle/ui/patterns/work'

function Write(props: ComponentProps<typeof Composer>) {
  const [last, send] = useState('')
  return (
    <div className="ms-stack" style={{ width: 'min(460px, calc(100vw - 7rem))' }}>
      {last && (
        <MessageBubble author="윤하린" mine time="방금">
          {last}
        </MessageBubble>
      )}
      <Composer
        {...props}
        onSend={(message) => {
          send(message)
          props.onSend(message)
        }}
      />
      <p className="ms-help">Enter로 보내고 Shift + Enter로 줄을 바꿔요.</p>
    </div>
  )
}

const meta = {
  title: '업무 패턴/메시지 작성 · Composer',
  component: Composer,
  tags: ['autodocs'],
  args: { placeholder: '프로덕트팀에 메시지 보내기', disabled: false, onSend: fn() },
  render: (args) => <Write {...args} />,
} satisfies Meta<typeof Composer>
export default meta
type Story = StoryObj<typeof meta>

export const Compose: Story = { name: '메시지 입력과 이모지' }
export const Offline: Story = {
  name: '전송할 수 없음',
  args: { disabled: true, placeholder: '연결을 확인하고 있어요.' },
}
export const Keyboard: Story = {
  name: '줄바꿈과 전송',
  play: async ({ canvas, userEvent, args }) => {
    const input = canvas.getByRole('textbox')
    await userEvent.type(input, '회의 자료{Shift>}{Enter}{/Shift}확인해 주세요')
    await expect(input).toHaveValue('회의 자료\n확인해 주세요')
    await userEvent.keyboard('{Enter}')
    await expect(args.onSend).toHaveBeenCalledWith('회의 자료\n확인해 주세요')
    await expect(input).toHaveValue('')
  },
}
export const Edit: Story = {
  name: '보낸 메시지 수정',
  args: { placeholder: '수정할 내용', submitLabel: '저장', onCancel: fn() },
  play: async ({ canvas, userEvent, args }) => {
    const input = canvas.getByRole('textbox')
    await userEvent.type(input, '오후에 공유할게요')
    await userEvent.keyboard('{Escape}')
    await expect(args.onCancel).toHaveBeenCalled()
    await userEvent.click(canvas.getByRole('button', { name: '저장' }))
    await expect(args.onSend).toHaveBeenCalledWith('오후에 공유할게요')
  },
}
