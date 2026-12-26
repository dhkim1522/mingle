import type { Meta, StoryObj } from '@storybook/react-vite'
import { MessageBubble } from '@mingle/ui/patterns/work'
import { Mention } from '@mingle/ui/patterns/work'
import { type MessageImage, MessageImages } from '@mingle/ui/patterns/images'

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
const pictured = (images: MessageImage[]) => ({
  mine: true,
  author: '윤하린',
  children: undefined,
  media: <MessageImages images={images} onOpen={() => {}} onRetry={() => {}} />,
})

const meta = {
  title: '업무 패턴/메시지 · MessageBubble',
  component: MessageBubble,
  tags: ['autodocs'],
  args: {
    author: '한서윤',
    time: '오전 9:12',
    children: '다음 주에 합류할 동료들을 위한 온보딩 자료예요.',
    mine: false,
    tone: 'mint',
  },
  argTypes: {
    children: { control: 'text' },
    tone: { options: ['mint', 'lilac', 'peach', 'blue', 'rose'], control: 'select' },
  },
  render: (args) => (
    <div className="ms-stack">
      <MessageBubble {...args} />
    </div>
  ),
} satisfies Meta<typeof MessageBubble>
export default meta
type Story = StoryObj<typeof meta>

export const Received: Story = { name: '받은 메시지' }
export const Mine: Story = {
  name: '보낸 메시지',
  args: { mine: true, author: '윤하린', children: '좋아요! 키트 구성도 같이 볼게요.' },
}
export const Mentioned: Story = {
  name: '동료 언급',
  render: (args) => (
    <MessageBubble {...args}>
      <Mention name="윤하린" /> 시안을 확인해 주세요.
    </MessageBubble>
  ),
}
export const Image: Story = { name: '이미지 한 장', args: pictured([home]) }
export const Album: Story = { name: '이미지 여러 장', args: pictured([mail, home, form]) }
export const ImageWaiting: Story = {
  name: '이미지 불러오는 중',
  args: pictured([{ id: 'wait', name: '첫 화면.png' }]),
}
export const ImageFailed: Story = {
  name: '이미지를 불러오지 못함',
  args: pictured([{ id: 'fail', name: '첫 화면.png', failed: true }]),
}
