/** A team writes its question as one text. The card shows the question itself large and the rest under it: the last sentence that asks, or the
 *  first sentence when none does. A short text is the question as it stands. Pure. */
const SHORT = 110
const LARGE = 170

export function splitQuestion(text: string): { q: string; why: string } {
  const body = text.trim()
  if (body.length <= SHORT && !body.includes('\n')) return { q: body || 'The team needs your input.', why: '' }
  const parts = body.split(/(?<=[.!?])\s+|\n+/).filter((s) => s.trim() !== '')
  const asks = parts.filter((s) => s.trim().endsWith('?') && s.length <= LARGE)
  const q = asks.length ? asks[asks.length - 1] : parts[0]
  if (q.length > LARGE) return { q: 'The team needs your input.', why: body }
  const at = body.lastIndexOf(q)
  return { q: q.trim(), why: `${body.slice(0, at).trimEnd()}${at > 0 ? '\n' : ''}${body.slice(at + q.length).trimStart()}`.trim() }
}
