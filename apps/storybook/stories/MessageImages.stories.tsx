import type { Meta, StoryObj } from '@storybook/react-vite'
import { MessageImages } from '@mingle/ui/patterns/images'
import { MessageBubble } from '@mingle/ui/patterns/work'

const picture = (width: number, height: number, color: string) => ({
  width,
  height,
  src: `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="${color}"/><circle cx="50%" cy="50%" r="90" fill="white"/></svg>`,
  )}`,
})
const home = { id: 'home', name: '첫 화면.png', ...picture(1200, 750, '#a45214') }
const form = { id: 'form', name: '신청 완료 화면.png', ...picture(600, 900, '#08745f') }
const mail = { id: 'mail', name: '확인 메일.png', ...picture(1000, 700, '#255fbc') }

const meta = {
  title: '업무 패턴/대화 속 이미지 · MessageImages',
  component: MessageImages,
  tags: ['autodocs'],
  args: { images: [home], onOpen: () => {}, onRetry: () => {} },
  render: (args) => (
    <div className="ms-stack">
      <MessageBubble mine author="윤하린" time="오전 9:12" media={<MessageImages {...args} />} />
    </div>
  ),
} satisfies Meta<typeof MessageImages>
export default meta
type Story = StoryObj<typeof meta>

export const One: Story = { name: '한 장' }
export const Album: Story = { name: '여러 장', args: { images: [mail, home, form] } }
export const Waiting: Story = { name: '불러오는 중', args: { images: [{ id: 'wait', name: '첫 화면.png' }] } }
export const Failed: Story = {
  name: '불러오지 못함',
  args: { images: [{ id: 'fail', name: '첫 화면.png', failed: true }] },
}
