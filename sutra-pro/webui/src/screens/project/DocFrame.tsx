import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { effectiveTheme } from '../../lib/theme'

export type DocKind = 'markdown' | 'html' | 'image' | 'text'

/** The viewer's own colours per theme — the frame is an opaque origin (sandbox=""), so it cannot
 *  read the page's CSS variables; the theme is baked in and the frame re-rendered when it changes
 *  (doc_frame.js's theme sync, done without a message channel because the frame runs no scripts). */
const PALETTE = {
  light: { bg: '#ffffff', fg: '#20241f', muted: '#5a5e58', line: '#e2ded5', code: '#f8f6f2' },
  dark: { bg: '#1d1b16', fg: '#e9e6df', muted: '#a7a298', line: '#312e27', code: '#211f19' },
}

const esc = (s: string): string =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string)

/** A tiny, safe Markdown subset → HTML (headings, bold, inline + fenced code, bullet lists,
 *  paragraphs). Everything is escaped first, so no markup from the content can reach the DOM. */
function markdownToHtml(src: string): string {
  const lines = src.replace(/\r\n?/g, '\n').split('\n')
  const out: string[] = []
  let inCode = false
  let inList = false
  let para: string[] = []
  const flushPara = (): void => {
    if (para.length) {
      out.push('<p>' + inline(para.join(' ')) + '</p>')
      para = []
    }
  }
  const flushList = (): void => {
    if (inList) {
      out.push('</ul>')
      inList = false
    }
  }
  const inline = (t: string): string =>
    esc(t)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  for (const raw of lines) {
    if (/^```/.test(raw)) {
      flushPara()
      flushList()
      if (!inCode) {
        out.push('<pre><code>')
        inCode = true
      } else {
        out.push('</code></pre>')
        inCode = false
      }
      continue
    }
    if (inCode) {
      out.push(esc(raw) + '\n')
      continue
    }
    const h = /^(#{1,3})\s+(.*)$/.exec(raw)
    if (h) {
      flushPara()
      flushList()
      out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`)
      continue
    }
    const li = /^\s*[-*]\s+(.*)$/.exec(raw)
    if (li) {
      flushPara()
      if (!inList) {
        out.push('<ul>')
        inList = true
      }
      out.push('<li>' + inline(li[1]) + '</li>')
      continue
    }
    if (raw.trim() === '') {
      flushPara()
      flushList()
      continue
    }
    para.push(raw)
  }
  flushPara()
  flushList()
  if (inCode) out.push('</code></pre>')
  return out.join('\n')
}

function documentFor(kind: DocKind, content: string, theme: 'light' | 'dark'): string {
  const p = PALETTE[theme]
  const body =
    kind === 'markdown'
      ? markdownToHtml(content)
      : kind === 'text'
        ? `<pre>${esc(content)}</pre>`
        : content /* html: trusted-to-be-sandboxed; no scripts run in the opaque frame */
  const css = `
    :root{color-scheme:${theme}}
    html,body{margin:0}
    body{background:${p.bg};color:${p.fg};font:15px/1.6 -apple-system,BlinkMacSystemFont,'Segoe UI',system-ui,sans-serif;padding:18px 20px}
    h1,h2,h3{line-height:1.25;margin:1.2em 0 .5em}
    h1{font-size:1.5em}h2{font-size:1.25em}h3{font-size:1.08em}
    p{margin:.6em 0}ul{margin:.6em 0;padding-left:1.3em}
    code{background:${p.code};border:1px solid ${p.line};border-radius:4px;padding:.05em .35em;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:.92em}
    pre{background:${p.code};border:1px solid ${p.line};border-radius:8px;padding:12px;overflow:auto}
    pre code{background:none;border:none;padding:0}
    img{max-width:100%;height:auto}
    a{color:inherit}`
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style></head><body>${body}</body></html>`
}

function useEffectiveTheme(): 'light' | 'dark' {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return effectiveTheme()
    } catch {
      return 'light'
    }
  })
  useEffect(() => {
    const read = (): void => {
      try {
        setTheme(effectiveTheme())
      } catch {
        setTheme('light')
      }
    }
    const mo = new MutationObserver(read)
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)')
    mq?.addEventListener?.('change', read)
    return () => {
      mo.disconnect()
      mq?.removeEventListener?.('change', read)
    }
  }, [])
  return theme
}

/** A file shown in a sandboxed, theme-synced frame (doc_frame.js / result_view.js frame viewers).
 *  `sandbox=""` gives it an opaque origin that runs no scripts and cannot read the page — so a
 *  Markdown, HTML or image file is shown without letting it reach the app. For an image, pass
 *  `src`; for text/markdown/html, pass `content`. */
export function DocFrame({
  kind,
  content = '',
  src,
  title,
  className,
}: {
  kind: DocKind
  content?: string
  src?: string
  title: string
  className?: string
}): ReactElement {
  const theme = useEffectiveTheme()
  if (kind === 'image' && src) {
    const doc = documentFor('html', `<img alt="${esc(title)}" src="${esc(src)}">`, theme)
    return <iframe className={className ?? 'pw-frame'} title={title} sandbox="" srcDoc={doc} />
  }
  const doc = documentFor(kind, content, theme)
  return <iframe className={className ?? 'pw-frame'} title={title} sandbox="" srcDoc={doc} />
}
