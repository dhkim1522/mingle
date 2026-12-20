import type { Meta, StoryObj } from '@storybook/react-vite'
import { FieldError, Input } from '@mingle/ui'
import { useId, type ComponentProps } from 'react'
import { expect } from 'storybook/test'

function EmailField(props: ComponentProps<typeof Input>) {
  const errorId = useId()
  const invalid = props['aria-invalid'] === true
  return (
    <div className="ms-stack">
      <label className="ms-label">
        업무 이메일
        <Input {...props} aria-describedby={invalid ? errorId : undefined} />
        <FieldError id={errorId}>
          {invalid && '이메일 주소 형식으로 입력해 주세요. 예) name@example.com'}
        </FieldError>
      </label>
    </div>
  )
}

const meta = {
  title: '입력과 선택/한 줄 입력 · Input',
  component: Input,
  tags: ['autodocs'],
  args: { type: 'email', placeholder: 'name@example.com', disabled: false, required: true },
  render: (args) => <EmailField {...args} />,
} satisfies Meta<typeof Input>
export default meta
type Story = StoryObj<typeof meta>

export const Empty: Story = { name: '업무 이메일' }
export const Focus: Story = {
  name: '입력 초점',
  play: async ({ canvas }) => {
    const field = canvas.getByRole('textbox')
    field.focus()
    await expect(field).toHaveFocus()
  },
}
export const Invalid: Story = { name: '형식 오류', args: { defaultValue: 'mingle@', 'aria-invalid': true } }
export const Disabled: Story = {
  name: '입력 잠금',
  args: { defaultValue: 'team@example.com', disabled: true },
}
