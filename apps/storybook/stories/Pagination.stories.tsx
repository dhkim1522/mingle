import type { Meta, StoryObj } from '@storybook/react-vite'
import { Pagination } from '@mingle/ui'
import { useState, type ComponentProps } from 'react'
import { fn } from 'storybook/test'

function Pages(props: ComponentProps<typeof Pagination>) {
  const [page, select] = useState(Math.min(props.page, props.total))
  return (
    <Pagination
      {...props}
      page={page}
      onChange={(n) => {
        select(n)
        props.onChange(n)
      }}
    />
  )
}

const meta = {
  title: '탐색과 목록/페이지 이동 · Pagination',
  component: Pagination,
  tags: ['autodocs'],
  args: { page: 1, total: 4, onChange: fn() },
  argTypes: { page: { control: { type: 'number', min: 1 } }, total: { control: { type: 'number', min: 1 } } },
  render: (args) => <Pages key={args.page + '/' + args.total} {...args} />,
} satisfies Meta<typeof Pagination>
export default meta
type Story = StoryObj<typeof meta>

export const First: Story = { name: '첫 페이지' }
export const Last: Story = { name: '마지막 페이지', args: { page: 4 } }
export const Single: Story = { name: '한 페이지만 있는 경우', args: { total: 1 } }
