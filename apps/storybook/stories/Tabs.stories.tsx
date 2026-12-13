import type { Meta, StoryObj } from '@storybook/react-vite'
import { Tabs } from '@mingle/ui'
import { useState, type ComponentProps } from 'react'
import { fn } from 'storybook/test'

function ViewTabs(props: ComponentProps<typeof Tabs>) {
  const [active, select] = useState(props.active)
  return (
    <Tabs
      {...props}
      active={active}
      onChange={(item) => {
        select(item)
        props.onChange(item)
      }}
    />
  )
}

const meta = {
  title: '탐색과 목록/탭 · Tabs',
  component: Tabs,
  tags: ['autodocs'],
  args: { label: '업무 보기', items: ['보드', '캘린더'], active: '보드', onChange: fn() },
  argTypes: { active: { control: 'inline-radio', options: ['보드', '캘린더'] } },
  render: (args) => <ViewTabs key={args.active} {...args} />,
} satisfies Meta<typeof Tabs>
export default meta
type Story = StoryObj<typeof meta>

export const Board: Story = { name: '보드와 캘린더' }
export const Calendar: Story = { name: '캘린더가 열린 상태', args: { active: '캘린더' } }
