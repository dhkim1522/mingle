import type { Meta, StoryObj } from '@storybook/react-vite'
import { IconButton } from '@mingle/ui'
import { useState, type ComponentProps } from 'react'
import { Star } from 'lucide-react'
import { expect } from 'storybook/test'

function Favorite(props: ComponentProps<typeof IconButton>) {
  const [saved, setSaved] = useState(false)
  return (
    <IconButton {...props} aria-pressed={saved} onClick={() => setSaved(!saved)}>
      <Star size={19} aria-hidden fill={saved ? 'currentColor' : 'none'} />
    </IconButton>
  )
}

const meta = {
  title: '기본 요소/아이콘 버튼 · IconButton',
  component: IconButton,
  tags: ['autodocs'],
  args: { label: '즐겨찾기', disabled: false },
  render: (args) => <Favorite {...args} />,
} satisfies Meta<typeof IconButton>
export default meta
type Story = StoryObj<typeof meta>

export const FavoriteToggle: Story = {
  name: '즐겨찾기 전환',
  play: async ({ canvas, userEvent }) => {
    const button = canvas.getByRole('button')
    await userEvent.click(button)
    await expect(button).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(button)
    await expect(button).toHaveAttribute('aria-pressed', 'false')
  },
}
export const Disabled: Story = { name: '사용 불가', args: { disabled: true } }
