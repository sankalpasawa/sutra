import type { ReactElement } from 'react'

/** A line with the words that were looked for marked in it. */
export function Marked({ text, words }: { text: string; words: readonly string[] }): ReactElement {
  const said = words.filter(Boolean)
  if (said.length === 0) return <>{text}</>
  const at = new RegExp(`(${said.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi')
  return <>{text.split(at).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part))}</>
}
