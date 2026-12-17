import { AttachmentRow, FilePicker } from '@mingle/ui'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect } from 'storybook/test'

const meta = {
  title: '입력과 선택/파일 첨부 · FilePicker',
  component: FilePicker,
  tags: ['autodocs'],
  args: {
    accept: '.pdf,.jpg,.jpeg,.png,.txt',
    hint: 'PDF · JPG · PNG · TXT · 파일당 최대 5MB',
    multiple: true,
  },
} satisfies Meta<typeof FilePicker>
export default meta
type Story = StoryObj<typeof meta>

function FilesExample(args: Parameters<typeof FilePicker>[0]) {
  const [files, setFiles] = useState<File[]>([])
  return (
    <div className="mg-attachment-list">
      <FilePicker {...args} onFiles={(picked) => setFiles((current) => [...current, ...picked])} />
      {files.map((file, index) => (
        <AttachmentRow
          key={file.name + index}
          name={file.name}
          sizeBytes={file.size}
          onRemove={() => setFiles((current) => current.filter((_, item) => item !== index))}
        />
      ))}
    </div>
  )
}

export const MultipleFiles: Story = {
  name: '파일 추가와 제거',
  args: { onFiles() {} },
  render: (args) => <FilesExample {...args} />,
  play: async ({ canvas, canvasElement, userEvent }) => {
    const picker = canvasElement.querySelector<HTMLInputElement>('input[type="file"]')
    if (!picker) throw Error('공통 파일 선택 입력을 찾을 수 없습니다.')
    await userEvent.upload(picker, new File(['가상 자료'], '영수증.txt', { type: 'text/plain' }))
    await userEvent.upload(picker, new File(['가상 자료'], '거래명세서.txt', { type: 'text/plain' }))
    await expect(canvas.getByText('영수증.txt')).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: '거래명세서.txt 제거' }))
    await expect(canvas.queryByText('거래명세서.txt')).not.toBeInTheDocument()
    await expect(canvas.getByText('영수증.txt')).toBeVisible()
  },
}
