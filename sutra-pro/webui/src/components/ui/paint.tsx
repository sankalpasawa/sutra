import type { ReactNode } from 'react'
import { extOf } from '../../lib/files'

/** Longer code than this stays in one ink: a span for each word of it would make the page slow. */
const MOST = 200_000

const WORDS = 'const|let|var|return|if|elif|else|export|default|function|import|from|for|of|in|while|async|await|def|class|with|as|try|except|catch|finally|raise|throw|new|not|and|or|is|pass|yield|lambda|interface|type|extends|true|false|null|undefined|None|True|False|self|this'
const STRING = String.raw`"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'`
const SLASH = String.raw`\/\/.*|\/\*[\s\S]*?\*\/`
const HASH = String.raw`(?<![^\s])#.*`
const REMARK: Readonly<Record<string, string>> = { py: HASH, rb: HASH, sh: HASH, yaml: HASH, yml: HASH, toml: HASH, ini: HASH, sql: String.raw`--.*`, css: String.raw`\/\*[\s\S]*?\*\/` }

/** Code in three inks: the words of the language, text, and remarks. The text itself is unchanged. */
export function paint(text: string, file: string): ReactNode {
  if (text.length > MOST) return text
  const ink = new RegExp(`(${REMARK[extOf(file)] ?? SLASH})|(${STRING}|\`[^\`]*\`)|\\b(${WORDS})\\b`, 'g')
  const out: ReactNode[] = []
  let from = 0
  for (const m of text.matchAll(ink)) {
    if (m.index > from) out.push(text.slice(from, m.index))
    out.push(
      <span key={m.index} className={m[1] ? 'fb-remark' : m[2] ? 'fb-string' : 'fb-word'}>
        {m[0]}
      </span>,
    )
    from = m.index + m[0].length
  }
  out.push(text.slice(from))
  return out
}
