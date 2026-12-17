import type { Meta, StoryObj } from '@storybook/react-vite'
import { OrgTree } from '@mingle/ui/patterns/people'
import { expect, fn } from 'storybook/test'

const meta = {
  title: '업무 패턴/조직도 · OrgTree',
  component: OrgTree,
  tags: ['autodocs'],
  args: {
    nodes: [
      {
        id: 'company',
        name: '스튜디오 봄',
        count: 40,
        children: [
          { id: 'product', name: '프로덕트팀', count: 8 },
          { id: 'design', name: '디자인팀', count: 6 },
          { id: 'operations', name: '운영팀', count: 5 },
        ],
      },
    ],
    onSelect: fn(),
  },
  render: (args) => (
    <div className="ms-stack">
      <OrgTree {...args} />
    </div>
  ),
} satisfies Meta<typeof OrgTree>
export default meta
type Story = StoryObj<typeof meta>

export const Teams: Story = {
  name: '팀 선택',
  play: async ({ canvas, userEvent }) => {
    const expand = canvas.getByRole('button', { name: '스튜디오 봄 접기' })
    await userEvent.click(expand)
    await expect(expand).toHaveAttribute('aria-expanded', 'false')
    await userEvent.keyboard('{Enter}')
    await expect(expand).toHaveAttribute('aria-expanded', 'true')
    const team = canvas.getByRole('button', { name: /프로덕트팀/ })
    await userEvent.click(team)
    await expect(team).toHaveAttribute('aria-pressed', 'true')
  },
}
export const OrganizationTypes: Story = {
  name: '유형과 하위 조직',
  args: {
    nodes: [
      { id: 'lab', name: '연구소', organizationType: 'division' },
      {
        id: 'service',
        name: '서비스팀',
        organizationType: 'team',
        children: [{ id: 'support', name: '지원팀', organizationType: 'team' }],
      },
    ],
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('button', { name: '연구소' })).toHaveAccessibleDescription('본부')
    await expect(canvas.getByRole('button', { name: '서비스팀' })).toHaveAccessibleDescription('팀')
    await expect(canvas.getByRole('button', { name: '서비스팀 접기' })).toBeVisible()
  },
}
export const Empty: Story = { name: '등록된 조직 없음', args: { nodes: [] } }
