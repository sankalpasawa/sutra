/** The parts of a question on its card. */
export interface QuestionParts {
  /** The question itself, large. */
  q: string
  /** The rest of the text, under it. */
  why: string
  /** Several questions in one: each whole, without its number. */
  parts: string[]
}

const SHORT = 110
const LARGE = 170
const SENTENCE = /(?<=[.!?])\s+|\n+/
/** Several questions without choices are one numbered list at the end, under this line of the engine (`_ask_user`). A list without it belongs to one question. */
const LIST = /(?:^|\n)Please send these:\n(?=1\. )/
const ITEM = /(?:^|\n)\d+\. /

/** A team writes its question as one text. The card shows the question itself large and the rest under it: the last sentence that asks, or the
 *  first sentence when none does. Several questions stay a list, and the large line is what the team says before it. A short text is the
 *  question as it stands. Pure. */
export function splitQuestion(text: string): QuestionParts {
  const body = text.trim()
  const at = LIST.exec(body)
  if (at) {
    const parts = body.slice(at.index + at[0].length).split(ITEM).map((s) => s.trim()).filter(Boolean)
    const before = body.slice(0, at.index).trim()
    const q = before.split(SENTENCE)[0] ?? ''
    const own = q !== '' && q.length <= LARGE
    return { q: own ? q : `The team has ${parts.length} questions.`, why: own ? before.slice(q.length).trim() : before, parts }
  }
  if (body.length <= SHORT && !body.includes('\n')) return { q: body || 'The team needs your input.', why: '', parts: [] }
  const said = body.split(SENTENCE).filter((s) => s.trim() !== '')
  const asks = said.filter((s) => s.trim().endsWith('?') && s.length <= LARGE)
  const q = asks.length ? asks[asks.length - 1] : said[0]
  if (q.length > LARGE) return { q: 'The team needs your input.', why: body, parts: [] }
  const from = body.lastIndexOf(q)
  return { q: q.trim(), why: `${body.slice(0, from).trimEnd()}${from > 0 ? '\n' : ''}${body.slice(from + q.length).trimStart()}`.trim(), parts: [] }
}
