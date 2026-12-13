import type { Meta, StoryObj } from '@storybook/react-vite'
import { Drawer } from '@mingle/ui'
import { useState, type ComponentProps } from 'react'
import { fn } from 'storybook/test'
import { Button, Input, Notice } from '@mingle/ui'

function TaskEditor(props: ComponentProps<typeof Drawer>) {
  const [open, show] = useState(props.open)
  const [title, edit] = useState('')
  const [saved, save] = useState('')
  function change(next: boolean) {
    props.onOpenChange(next)
    if (!next) edit('')
    show(next)
  }
  return (
    <div className="ms-row">
      <Button onClick={() => change(true)}>업무 만들기</Button>
      {saved && <Notice tone="success">{saved} 업무를 등록했어요.</Notice>}
      <Drawer {...props} open={open} onOpenChange={change}>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            save(title.trim())
            change(false)
          }}
        >
          <label className="ms-label">
            제목
            <Input required value={title} onChange={(e) => edit(e.target.value)} />
          </label>
          <div className="ms-actions">
            <Button variant="secondary" onClick={() => change(false)}>
              취소
            </Button>
            <Button type="submit" disabled={!title.trim()}>
              등록
            </Button>
          </div>
        </form>
      </Drawer>
    </div>
  )
}

const meta = {
  title: '피드백/작성 패널 · Drawer',
  component: Drawer,
  tags: ['autodocs'],
  args: {
    title: '업무 만들기',
    description: '작성한 제목만 프로덕트팀에 공유해요.',
    open: false,
    onOpenChange: fn(),
    children: null,
  },
  argTypes: { children: { control: false } },
  render: (args) => <TaskEditor key={String(args.open)} {...args} />,
} satisfies Meta<typeof Drawer>
export default meta
type Story = StoryObj<typeof meta>

export const Create: Story = { name: '대화에서 업무 작성' }
