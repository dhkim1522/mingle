import type { Meta, StoryObj } from '@storybook/react-vite'
import { SearchField } from '@mingle/ui'
import { useState, type ComponentProps } from 'react'
import { Avatar } from '@mingle/ui'

function Directory(props: ComponentProps<typeof SearchField>) {
  const [query, setQuery] = useState(String(props.defaultValue ?? ''))
  const results = ['한서윤', '윤하린', '김하늘'].filter((name) => name.includes(query.trim()))
  return (
    <div className="ms-stack">
      <SearchField {...props} onChange={(event) => setQuery(event.target.value)} />
      <p className="ms-help" role="status">
        {results.length ? results.length + '명' : '일치하는 동료가 없어요.'}
      </p>
      {results.map((name) => (
        <div className="ms-row" key={name}>
          <Avatar name={name} />
          {name}
        </div>
      ))}
    </div>
  )
}

const meta = {
  title: '입력과 선택/검색 · SearchField',
  component: SearchField,
  tags: ['autodocs'],
  args: { label: '동료 찾기', disabled: false },
  render: (args) => <Directory key={String(args.defaultValue)} {...args} />,
} satisfies Meta<typeof SearchField>
export default meta
type Story = StoryObj<typeof meta>

export const DirectorySearch: Story = { name: '이름으로 동료 찾기' }
export const NoMatch: Story = { name: '검색 결과 없음', args: { defaultValue: '미등록' } }
