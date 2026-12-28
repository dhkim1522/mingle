import { useEffect, useMemo, useRef, useState } from 'react'

// Only what shows a letter. Everything that could run, load or move the frame is taken out here, and the
// frame's sandbox and policy refuse the same things again if something is missed.
const removed =
  'script,style[src],link,meta,base,title,iframe,frame,frameset,object,embed,applet,portal,form,input,button,select,textarea,audio,video,source,track,template,noscript,svg,math'
const policy = "default-src 'none'; img-src data:; style-src 'unsafe-inline'"
const opens = /^(?:https?|mailto):/i

/** A page of its own that holds the letter. Parsing here never runs or loads anything. */
export function letterPage(html: string) {
  const page = new DOMParser().parseFromString(html, 'text/html')
  for (const node of page.querySelectorAll(removed)) node.remove()
  for (const node of page.querySelectorAll('*'))
    for (const { name, value } of [...node.attributes]) {
      const address = value.trim()
      if (name === 'href' && node.localName === 'a' && opens.test(address)) continue
      // Pictures from outside would tell the sender that the mail was opened.
      if (name === 'src' && node.localName === 'img' && /^data:image\/(?!svg)/i.test(address)) continue
      if (
        name.startsWith('on') ||
        ['href', 'src', 'srcset', 'background', 'poster', 'ping', 'target', 'autofocus'].includes(name)
      )
        node.removeAttribute(name)
    }
  for (const link of page.querySelectorAll('a[href]')) {
    link.setAttribute('target', '_blank')
    link.setAttribute('rel', 'noopener noreferrer')
  }
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="viewport" content="width=device-width"><style>html{color-scheme:light}body{margin:0;overflow-wrap:anywhere;font:15px/1.8 "Noto Sans KR Variable","Malgun Gothic",sans-serif}img,table{max-width:100%}img{height:auto}</style>${page.head.innerHTML}<style>html,body{height:auto!important;min-height:0!important}</style></head>${page.body.outerHTML}</html>`
}

export function MailHtml({ html }: { html: string }) {
  const page = useMemo(() => letterPage(html), [html])
  const frame = useRef<HTMLIFrameElement>(null)
  const [height, setHeight] = useState(120)
  const watch = useRef<ResizeObserver>(undefined)
  useEffect(() => () => watch.current?.disconnect(), [])
  function measure() {
    const body = frame.current?.contentDocument?.body
    if (!body) return
    watch.current?.disconnect()
    // A wide table scrolls sideways inside the frame, so leave room for its scroll bar.
    // A letter sized by the window would grow with the frame without end, so it is followed only a few times.
    let left = 20
    const fit = () => {
      if (left-- > 0) setHeight(Math.ceil(body.getBoundingClientRect().height) + 18)
    }
    watch.current = new ResizeObserver(fit)
    watch.current.observe(body)
    fit()
  }
  return (
    // allow-same-origin only lets this screen measure the letter. Without allow-scripts nothing in it can run.
    <iframe
      ref={frame}
      className="msw-mail-html"
      title="메일 본문"
      sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      referrerPolicy="no-referrer"
      srcDoc={page}
      style={{ height }}
      onLoad={measure}
    />
  )
}
