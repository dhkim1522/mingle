import type { Meta, StoryObj } from '@storybook/react-vite'
import { ThemePicker } from '@mingle/ui'
import { useState, type ComponentProps } from 'react'
import { fn } from 'storybook/test'
import { themeKeys, themes } from '@mingle/themes'
import { Badge } from '@mingle/ui'

function Palette({ value, onChange }: ComponentProps<typeof ThemePicker>) {
  const [selected, choose] = useState(value)
  return (
    <div className="ms-stack" data-theme={selected}>
      <div className="ms-row">
        <strong>회사 테마</strong>
        <Badge>{themes[selected].name}</Badge>
      </div>
      <ThemePicker
        value={selected}
        onChange={(next) => {
          choose(next)
          onChange(next)
        }}
      />
      <p className="ms-help">여기서 고른 색은 이 미리보기에만 적용돼요.</p>
    </div>
  )
}

const meta = {
  title: '기본 요소/회사 테마 · ThemePicker',
  component: ThemePicker,
  tags: ['autodocs'],
  args: { value: 'lilac', onChange: fn() },
  argTypes: { value: { control: 'select', options: themeKeys } },
  render: (args) => <Palette key={args.value} {...args} />,
} satisfies Meta<typeof ThemePicker>
export default meta
type Story = StoryObj<typeof meta>

export const Preview: Story = { name: '관리자 전용 미리보기' }
export const Ocean: Story = { name: '오션을 선택한 상태', args: { value: 'ocean' } }
