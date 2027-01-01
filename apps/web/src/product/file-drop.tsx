import { toast } from '@mingle/ui'
import { Paperclip } from 'lucide-react'
import { type ClipboardEvent, type DragEvent, useEffect, useEffectEvent, useState } from 'react'

const holdsFiles = (data: DataTransfer) => data.types.includes('Files')
/** Pictures copied from a screen all arrive as image.png. */
const named = (file: File) => {
  const kind = /^image\.(\w+)$/i.exec(file.name)
  return kind ? new File([file], `붙여넣은 이미지.${kind[1]}`, { type: file.type }) : file
}
/** Copied cells and paragraphs bring a picture of themselves along. The text is what was meant. */
const pasted = (data: DataTransfer | null) =>
  !data || data.types.includes('text/plain') ? [] : Array.from(data.files, named)

/**
 * Files dropped anywhere on a screen, or pasted into it, go where its attach button would put them.
 * Without `take` the screen can not use files now and a drop is refused.
 */
export function useFileDrop(
  take: ((files: File[]) => void) | undefined,
  /** The screen has no field of its own to paste into, so a paste outside any field counts. */
  { pasteAnywhere = false } = {},
) {
  const [over, setOver] = useState(false)
  // Windows opened from the screen are its children in React, but not on the page.
  const inside = (event: DragEvent | ClipboardEvent) =>
    event.target instanceof Node && event.currentTarget.contains(event.target)
  const paste = useEffectEvent((event: globalThis.ClipboardEvent) => {
    const at = event.target instanceof Element ? event.target : document.body
    if (!take || at.closest('input,textarea,[contenteditable]') || document.querySelector('[role="dialog"]'))
      return
    const files = pasted(event.clipboardData)
    if (!files.length) return
    event.preventDefault()
    take(files)
  })
  useEffect(() => {
    if (!pasteAnywhere) return
    const listen = (event: globalThis.ClipboardEvent) => paste(event)
    document.addEventListener('paste', listen)
    return () => document.removeEventListener('paste', listen)
  }, [pasteAnywhere])
  return {
    /** Files are over the screen and can be dropped. */
    over: over && !!take,
    area: {
      onDragOver(event: DragEvent) {
        if (!holdsFiles(event.dataTransfer) || !inside(event)) return
        event.preventDefault()
        event.dataTransfer.dropEffect = take ? 'copy' : 'none'
        if (take) setOver(true)
      },
      onDragLeave(event: DragEvent) {
        const { relatedTarget: to, currentTarget: area } = event
        if (!(to instanceof Node && area.contains(to))) setOver(false)
      },
      onDrop(event: DragEvent) {
        if (!holdsFiles(event.dataTransfer) || !inside(event)) return
        event.preventDefault()
        setOver(false)
        if (!take) return
        const items = Array.from(event.dataTransfer.items).filter((item) => item.kind === 'file')
        const folder = items.some((item) => item.webkitGetAsEntry()?.isDirectory)
        const files = items.flatMap((item) => {
          const file = item.webkitGetAsEntry()?.isDirectory ? null : item.getAsFile()
          return file ? [file] : []
        })
        if (folder) toast.error('폴더는 올릴 수 없어요. 파일을 선택해 주세요.')
        if (files.length) take(files)
      },
      onPaste(event: ClipboardEvent) {
        if (pasteAnywhere || !take || !inside(event)) return
        const files = pasted(event.clipboardData)
        if (!files.length) return
        event.preventDefault()
        take(files)
      },
    },
    /** Goes last inside the area, which must be positioned. */
    cover: over && take && (
      <div className="mf-drop" aria-hidden>
        <Paperclip size={20} />
        여기에 파일을 놓아 주세요.
      </div>
    ),
  }
}
