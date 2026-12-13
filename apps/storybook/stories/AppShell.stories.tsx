import type { Meta, StoryObj } from '@storybook/react-vite'
import { AppShell } from '@mingle/ui'
import { useState } from 'react'
import { Button, EmptyState } from '@mingle/ui'

function Workspace() {
  const [menu, select] = useState('대화')
  const [team, switchTeam] = useState('프로덕트팀')
  return (
    <div className="ms-screen">
      <AppShell
        nav={
          <div className="ms-nav">
            {['대화', '업무', '결재'].map((name) => (
              <Button key={name} variant={name === menu ? 'primary' : 'ghost'} onClick={() => select(name)}>
                {name}
              </Button>
            ))}
          </div>
        }
        sidebar={
          <div className="ms-nav">
            {['프로덕트팀', '디자인팀'].map((name) => (
              <Button
                key={name}
                variant={name === team ? 'secondary' : 'ghost'}
                onClick={() => switchTeam(name)}
              >
                {name}
              </Button>
            ))}
          </div>
        }
      >
        <div className="ms-screen-inner">
          <h2>
            {team} · {menu}
          </h2>
          <EmptyState title={menu + ' 내역이 없습니다'} />
        </div>
      </AppShell>
    </div>
  )
}

const meta = {
  title: '탐색과 목록/업무 공간 · AppShell',
  component: AppShell,
  tags: ['autodocs'],
  args: { nav: null, children: null },
  parameters: { layout: 'fullscreen', controls: { disable: true } },
  render: () => <Workspace />,
} satisfies Meta<typeof AppShell>
export default meta
type Story = StoryObj<typeof meta>

export const WorkspaceView: Story = { name: '목록과 본문' }
