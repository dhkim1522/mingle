import type { Meta, StoryObj } from '@storybook/react-vite'
import { Modal } from '@mingle/ui'
import { useState, type ComponentProps } from 'react'
import { expect, fn, waitFor, within } from 'storybook/test'
import { Button, Notice } from '@mingle/ui'

function Withdrawal(props: ComponentProps<typeof Modal>) {
  const [open, show] = useState(props.open)
  const [withdrawn, setWithdrawn] = useState(false)
  function change(next: boolean) {
    props.onOpenChange(next)
    show(next)
  }
  return (
    <div className="ms-row">
      {withdrawn && <Notice tone="success">회수했어요.</Notice>}
      <Button onClick={() => (withdrawn ? setWithdrawn(false) : change(true))}>
        {withdrawn ? '초기화' : '회수 검토'}
      </Button>
      <Modal {...props} open={open} onOpenChange={change}>
        <div className="ms-actions">
          <Button variant="secondary" onClick={() => change(false)}>
            취소
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              setWithdrawn(true)
              change(false)
            }}
          >
            회수
          </Button>
        </div>
      </Modal>
    </div>
  )
}

const meta = {
  title: '피드백/확인 대화상자 · Modal',
  component: Modal,
  tags: ['autodocs'],
  args: {
    title: '기안 문서를 회수할까요?',
    description: '회수하면 결재가 중단돼요. 다시 올리려면 새로 작성해야 해요.',
    open: false,
    onOpenChange: fn(),
    children: null,
  },
  argTypes: { children: { control: false } },
  render: (args) => <Withdrawal key={String(args.open)} {...args} />,
} satisfies Meta<typeof Modal>
export default meta
type Story = StoryObj<typeof meta>

export const Confirm: Story = { name: '회수 확인' }
export const ReturnFocus: Story = {
  name: 'Esc로 닫고 초점 복원',
  play: async ({ canvas, canvasElement, userEvent }) => {
    const button = canvas.getByRole('button', { name: '회수 검토' })
    await userEvent.click(button)
    const page = within(canvasElement.ownerDocument.body)
    await expect(await page.findByRole('dialog')).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(button).toHaveFocus())
  },
}
