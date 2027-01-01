import type { Meta, StoryObj } from '@storybook/react-vite'
import { SearchField, Toast, Toaster, toast } from '@mingle/ui'
import { Composer } from '@mingle/ui/patterns/work'
import { useState, type ComponentProps } from 'react'
import { fn } from 'storybook/test'
import { Button } from '@mingle/ui'

function Confirmation(props: ComponentProps<typeof Toast>) {
  const [visible, show] = useState(true)
  return visible ? (
    <Toast
      {...props}
      onClose={() => {
        show(false)
        props.onClose()
      }}
    />
  ) : (
    <Button variant="secondary" onClick={() => show(true)}>
      다시 보기
    </Button>
  )
}

const meta = {
  title: '피드백/완료 알림 · Toast',
  component: Toast,
  tags: ['autodocs'],
  args: { children: '팀 보드에 업무를 등록했어요.', onClose: fn() },
  argTypes: { children: { control: 'text' } },
  render: (args) => <Confirmation {...args} />,
} satisfies Meta<typeof Toast>
export default meta
type Story = StoryObj<typeof meta>

export const Dismissible: Story = { name: '닫고 다시 보기' }
export const Undo: Story = {
  name: '되돌리기',
  args: { children: '대화를 숨겼어요.', action: { label: '되돌리기', onClick: fn() } },
}
export const Info: Story = {
  name: '안내',
  args: { tone: 'info', children: '참여 이전 메시지라 이동할 수 없어요.' },
}
export const Warning: Story = {
  name: '경고',
  args: { tone: 'warning', children: '저장했지만 알림은 보내지 못했어요.' },
}
export const Failure: Story = {
  name: '실패와 다시 시도',
  args: {
    tone: 'danger',
    children: '공지로 등록하지 못했어요.',
    action: { label: '다시 시도', onClick: fn() },
  },
}
/** The shared region that every screen uses, with its own timing and limit. */
export const Region: Story = {
  name: '화면에 띄우기',
  render: () => (
    <>
      <Button onClick={() => toast.success('저장했어요')}>완료</Button>
      <Button onClick={() => toast.warning('일부를 저장하지 못했어요.')}>경고</Button>
      <Button onClick={() => toast.error('첫 번째 실패')}>실패 1</Button>
      <Button onClick={() => toast.error('두 번째 실패')}>실패 2</Button>
      <Button onClick={() => toast.error('세 번째 실패')}>실패 3</Button>
      <Button
        onClick={() =>
          toast.info('새 버전이 있어요.', { keep: true, action: { label: '업데이트', onClick: fn() } })
        }
      >
        새 버전
      </Button>
      <Toaster />
    </>
  ),
}
/** Fixed controls keep their place while a toast sits just above them. */
export const AboveComposer: Story = {
  name: '작성창 위에 띄우기',
  parameters: { layout: 'fullscreen' },
  render: () => (
    <main style={{ minHeight: '100vh' }}>
      <SearchField label="대화 검색" />
      <Button onClick={() => toast.error('저장하지 못했어요.')}>실패</Button>
      <footer style={{ position: 'fixed', insetInline: 0, bottom: 0 }}>
        <Composer placeholder="메시지 보내기" onSend={() => {}} />
      </footer>
      <Toaster above="footer" />
    </main>
  ),
}
