import type { Meta, StoryObj } from '@storybook/react-vite'
import { UpdateInfo } from '@mingle/ui'

const meta = {
  title: '업무 패턴/업데이트 정보 · UpdateInfo',
  component: UpdateInfo,
  tags: ['autodocs'],
  args: {
    creator: '김하늘',
    updated: { by: '이윤서', at: '2026-12-24T06:20:00Z' },
    timeZone: 'Asia/Seoul',
  },
} satisfies Meta<typeof UpdateInfo>
export default meta
type Story = StoryObj<typeof meta>

export const Updated: Story = { name: '고친 적 있음' }
export const Created: Story = { name: '고친 적 없음', args: { updated: undefined } }
