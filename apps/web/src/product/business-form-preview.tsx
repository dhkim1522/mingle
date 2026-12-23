import { Button, Input, Modal, Notice, Tabs, Textarea } from '@mingle/ui'
import { Monitor, Smartphone } from 'lucide-react'
import { useState } from 'react'
import { itemName } from './business-form-canvas'
import { type FormDraft, normalize } from './business-form-draft'
import { FormInputs, invalidValues, missing, type Values, withAuthor } from './business-form-fields'
import type { FormDirectory } from './business-form-picker'
import { useFieldErrors } from './field-errors'

const widths = ['PC 폭', '휴대폰 폭'] as const
const widthIcons = { 'PC 폭': Monitor, '휴대폰 폭': Smartphone }

/** Lets an administrator fill in the form as a member would. Everything typed here is dropped on close. */
export function FormPreview({
  draft,
  directory,
  me,
  narrow,
  close,
}: {
  draft: FormDraft
  directory: FormDirectory
  /** The administrator, who stands in for the writer. */
  me: string
  narrow: boolean
  close: () => void
}) {
  const [width, setWidth] = useState<string>(widths[0])
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [values, setValues] = useState<Values>(() => withAuthor(normalize(draft).fields, {}, me))
  const [files, setFiles] = useState<File[]>([])
  const [complete, setComplete] = useState(false)
  const fields = useFieldErrors<string>('biz-preview')
  const clean = normalize(draft)
  const form = {
    ...clean,
    id: 'preview',
    version: 1,
    fields: clean.fields.map((f) => ({ ...f, label: itemName(f) })),
  }
  function check() {
    setComplete(
      fields.check({
        title: title.trim() ? undefined : '문서 제목을 입력해 주세요.',
        ...missing(form.fields, values, files.length, directory),
        ...invalidValues(form.fields, values, directory),
      }),
    )
  }
  return (
    <Modal open title={form.name || '이름 없는 양식'} onOpenChange={close}>
      <div className="biz-form bfe-preview" data-phone={width === widths[1] || undefined}>
        {!narrow && (
          <Tabs label="미리 보기 폭" items={widths} icons={widthIcons} active={width} onChange={setWidth} />
        )}
        <label htmlFor="biz-preview-title">
          <span>
            문서 제목
            <span className="biz-required" aria-hidden>
              *
            </span>
          </span>
          <Input
            id="biz-preview-title"
            value={title}
            maxLength={500}
            aria-required
            {...fields.field('title')}
            onChange={(e) => setTitle(e.target.value)}
          />
          {fields.message('title')}
        </label>
        <div className="biz-form-grid">
          <FormInputs
            form={form}
            values={values}
            set={(id, value) => {
              setValues((current) => ({ ...current, [id]: value }))
              fields.clear(id)
              setComplete(false)
            }}
            fields={fields}
            files={files}
            existingFiles={null}
            disabled={false}
            directory={{ data: directory }}
            addFiles={(picked) => {
              setFiles([...files, ...picked])
              for (const f of form.fields) if (f.kind === 'file') fields.clear(f.id)
            }}
            removeFile={(index) => setFiles(files.filter((_, i) => i !== index))}
          />
        </div>
        <label htmlFor="biz-preview-body">
          내용 (선택)
          <Textarea id="biz-preview-body" rows={4} value={body} onChange={(e) => setBody(e.target.value)} />
        </label>
        <Notice tone="neutral">미리 보기에서 입력한 내용은 저장되지 않아요.</Notice>
        {complete && <Notice tone="success">필수 항목을 모두 채웠어요.</Notice>}
        <div className="mx-actions">
          <Button variant="secondary" onClick={close}>
            닫기
          </Button>
          <Button onClick={check}>필수 항목 확인</Button>
        </div>
      </div>
    </Modal>
  )
}
