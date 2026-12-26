import type { Meta, StoryObj } from '@storybook/react-vite'
import { Slider } from '@mingle/ui'
import { useState, type ComponentProps } from 'react'
import { expect } from 'storybook/test'

function Zoom(props: ComponentProps<typeof Slider>) {
  const [value, setValue] = useState(props.value)
  return <Slider {...props} value={value} onChange={(e) => setValue(e.currentTarget.valueAsNumber)} />
}

const meta = {
  title: '입력과 선택/확대 막대 · Slider',
  component: Slider,
  tags: ['autodocs'],
  args: { label: '확대', value: 0, disabled: false },
  render: (args) => <Zoom key={args.value} {...args} />,
} satisfies Meta<typeof Slider>
export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {
  name: '로고 확대',
  play: async ({ canvas, userEvent }) => {
    const control = canvas.getByRole('slider', { name: '확대' })
    await userEvent.tab()
    await expect(control).toHaveFocus()
  },
}
export const States: Story = {
  name: '중간 · 비활성',
  render: (args) => (
    <div className="ms-stack">
      <Zoom {...args} value={60} />
      <Zoom {...args} value={30} disabled />
    </div>
  ),
}
