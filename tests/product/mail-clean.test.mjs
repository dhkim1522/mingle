import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cleanOriginal } from '../../apps/server/dist/mail-clean.js'

const picture = 'data:image/png;base64,iVBORw0KGgo='

test('an original keeps how it looks', () => {
  for (const html of [
    '<style>p{color:green}</style><blockquote style="margin:0;padding-left:14px">원문 &amp; 답장</blockquote>',
    '<table width="600" cellpadding="0"><tbody><tr><td bgcolor="#eee" colspan="2">표</td></tr></tbody></table>',
    '<a href="https://example.com/?a=1&amp;b=2" target="_blank" rel="noopener noreferrer">주소</a>',
    '<a href="mailto:a@example.com">메일</a>',
    `<img src="${picture}" alt="그림" />`,
    `<div style="background:url(${picture})">배경</div>`,
  ])
    assert.equal(cleanOriginal(html), html)
})

test('nothing in an original can run, load or send', () => {
  for (const html of [
    '<script>run()</script>',
    '<p onclick="run()">글</p>',
    '<img src="https://out.example/a.png">',
    '<img src="data:image/svg+xml,<svg onload=run()>">',
    '<a href="javascript:run()">글</a>',
    '<a href=" java\nscript:run()">글</a>',
    '<a href="//out.example">글</a>',
    '<svg><script>run()</script></svg>',
    '<math><style><img src=x onerror=run()></style></math>',
    '<iframe srcdoc="<script>run()</script>"></iframe>',
    '<form action="https://out.example"><input name="run()"></form>',
    '<style>@import "https://out.example/a.css"; p{background:url(https://out.example)}</style>',
    '<style>p{background:u\\72l(https://out.example)}</style>',
    '<p style="background:URL( \'https://out.example/a\')">글</p>',
    '<p style="background:image-set(\'https://out.example/a\' 1x)">글</p>',
    '<style></style><script>run()</script>',
    '<noscript><p title="</noscript><img src=x onerror=run()>"></noscript>',
    '<link rel="stylesheet" href="https://out.example"><base href="https://out.example">',
    '<meta http-equiv="refresh" content="0;url=https://out.example">',
  ]) {
    const left = cleanOriginal(html)
    assert.doesNotMatch(
      left,
      /run\(\)[^<]*>|<script|\son\w+=|javascript:|<(?:svg|math|iframe|form|input|link|base|meta)/i,
      html,
    )
    assert.doesNotMatch(left, /(?:url|image-set|src)\s*[(=]\s*["']?\s*(?:https?:)?\/\/|@import/i, html)
    assert.equal(cleanOriginal(left), left, html)
  }
})

test('a long original does not hold the server up', () => {
  for (const part of ['<p style="color:red">글</p>', '<', '<a ', '<style>', '<div>', 'url(', '<img src="']) {
    const html = part.repeat(Math.floor(500_000 / part.length))
    const started = performance.now()
    cleanOriginal(html)
    const took = performance.now() - started
    assert.ok(took < 2000, `${part} ${Math.round(took)}ms`)
  }
})
