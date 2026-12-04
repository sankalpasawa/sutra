/** A small, safe subset of the old chat_markdown.js (sutra_app/ui/static/js/chat_markdown.js)
 *  for an agent's reply in the chat column. Strings in, data out: the component renders the
 *  returned spans as React text nodes (React escapes them), so no HTML is ever produced and
 *  the "no links, no HTML" rule holds — the page makes no external URL from a reply.
 *
 *  Covered: fenced code blocks (``` / ~~~), paragraphs (blank-line separated, inner newlines
 *  kept), and inline `code` and **bold**. Not covered (left as plain text — see summary gaps):
 *  italics, lists, tables, headings, quotes, rules. Bounded: each line is scanned a fixed
 *  number of times and no regex backtracks along a line. */

export type Span = { t: 'text' | 'code' | 'strong'; v: string }
export type Block = { type: 'code'; text: string } | { type: 'para'; spans: Span[] }

const FENCE = /^[ \t]*(`{3,}|~{3,})(.*)$/
const FENCE_CLOSE = /^[ \t]*(`{3,}|~{3,})[ \t]*$/

function closes(line: string, marker: string): boolean {
  const m = FENCE_CLOSE.exec(line)
  return m !== null && m[1][0] === marker[0] && m[1].length >= marker.length
}

/** The inline spans of one paragraph: `code` and **bold**, everything else plain text. */
export function parseInline(text: string): Span[] {
  const spans: Span[] = []
  let buf = ''
  let i = 0
  const flush = (): void => {
    if (buf) {
      spans.push({ t: 'text', v: buf })
      buf = ''
    }
  }
  while (i < text.length) {
    if (text[i] === '`') {
      const end = text.indexOf('`', i + 1)
      if (end > i) {
        flush()
        spans.push({ t: 'code', v: text.slice(i + 1, end) })
        i = end + 1
        continue
      }
    }
    if (text[i] === '*' && text[i + 1] === '*') {
      const end = text.indexOf('**', i + 2)
      if (end > i + 1) {
        flush()
        spans.push({ t: 'strong', v: text.slice(i + 2, end) })
        i = end + 2
        continue
      }
    }
    buf += text[i]
    i += 1
  }
  flush()
  return spans
}

/** Block structure of a reply: fenced code, else blank-line-separated paragraphs. */
export function parseChatText(src: string): Block[] {
  const lines = src.replace(/\r\n?/g, '\n').split('\n')
  const blocks: Block[] = []
  let para: string[] = []

  const flushPara = (): void => {
    const text = para.join('\n').trim()
    if (text) blocks.push({ type: 'para', spans: parseInline(text) })
    para = []
  }

  let i = 0
  while (i < lines.length) {
    const fence = FENCE.exec(lines[i])
    // a ` fence's info string may not contain a backtick (CommonMark)
    if (fence && !(fence[1][0] === '`' && fence[2].includes('`'))) {
      flushPara()
      const marker = fence[1]
      const body: string[] = []
      i += 1
      while (i < lines.length && !closes(lines[i], marker)) {
        body.push(lines[i])
        i += 1
      }
      i += 1 // consume the closing fence (or run off the end for an unclosed fence)
      blocks.push({ type: 'code', text: body.join('\n') })
      continue
    }
    if (lines[i].trim() === '') {
      flushPara()
      i += 1
      continue
    }
    para.push(lines[i])
    i += 1
  }
  flushPara()
  return blocks
}
