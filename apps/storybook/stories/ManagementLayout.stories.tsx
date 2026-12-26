import type { Meta, StoryObj } from '@storybook/react-vite'
import { ManagementLayout } from '@mingle/ui/patterns/people'
import { useState, type ComponentProps } from 'react'
import { fn } from 'storybook/test'
import { Button, EmptyState } from '@mingle/ui'

function Management(props: ComponentProps<typeof ManagementLayout>) {
  const [active, set] = useState(props.activeId)
  const [closed, end] = useState(false)
  return (
    <div className="ms-screen">
      {closed ? (
        <EmptyState title="관리 화면을 닫았어요">
          <Button onClick={() => end(false)}>다시 열기</Button>
        </EmptyState>
      ) : (
        <ManagementLayout
          {...props}
          activeId={active}
          onSelect={(id) => {
            set(id)
            props.onSelect(id)
          }}
          onExit={() => {
            end(true)
            props.onExit()
          }}
        >
          <div className="ms-screen-inner">
            <h2>{props.items.find((item) => item.id === active)?.label}</h2>
            <p>{props.scope}</p>
          </div>
        </ManagementLayout>
      )}
    </div>
  )
}

const meta = {
  title: '탐색과 목록/관리 영역 · ManagementLayout',
  component: ManagementLayout,
  tags: ['autodocs'],
  args: {
    variant: 'admin',
    scope: '스튜디오 봄',
    profile: '김하늘',
    items: [
      { id: 'home', label: '관리 홈' },
      { id: 'members', label: '조직·계정' },
    ],
    activeId: 'home',
    children: null,
    onSelect: fn(),
    onExit: fn(),
  },
  parameters: { layout: 'fullscreen' },
  argTypes: { variant: { control: 'radio', options: ['admin', 'platform'] }, children: { control: false } },
  render: (props) => <Management key={props.variant + props.activeId} {...props} />,
} satisfies Meta<typeof ManagementLayout>
export default meta
type Story = StoryObj<typeof meta>

export const Company: Story = { name: '관리자 시스템 · 최고관리자' }
export const Owner: Story = {
  name: '관리자 시스템 · 플랫폼 운영자',
  args: {
    variant: 'platform',
    scope: '플랫폼 운영',
    profile: '운영자',
    activeId: 'list',
    items: [
      { id: 'list', label: '고객사 목록' },
      { id: 'audit', label: '운영 기록' },
    ],
  },
}
