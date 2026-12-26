import type { Meta, StoryObj } from '@storybook/react-vite'
import { Avatar } from '@mingle/ui'
import { mark } from '@mingle/assets'

const meta = {
  title: '기본 요소/프로필 사진 · Avatar',
  component: Avatar,
  tags: ['autodocs'],
  args: { name: '윤하린', size: 40, tone: 'lilac' },
  argTypes: {
    size: { control: { type: 'range', min: 24, max: 96, step: 4 } },
    tone: { control: 'select', options: ['lilac', 'mint', 'peach', 'blue', 'rose'] },
    src: { control: false },
  },
} satisfies Meta<typeof Avatar>
export default meta
type Story = StoryObj<typeof meta>

export const Initials: Story = { name: '이름 두 글자' }
export const Compact: Story = { name: '업무 담당자', args: { name: '이준호', tone: 'blue', size: 28 } }
export const OnDuty: Story = { name: '근무 중', args: { onDuty: true } }
export const Image: Story = { name: '팀 로고', args: { name: '밍글', src: mark, size: 56 } }
