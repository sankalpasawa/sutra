/** The questions of a chat with what became of them. A stored question ends with its choices, one a line ("Option 2: Not now"); the answer that follows
 *  is the number of one, its words, or the owner's own. */
import { questionBody, questionOptions } from '../../api/attention'
import type { FullMessage } from '../../hooks/useLiveChat'
import { decisionOption } from '../../screens/project/decisionOptions'
import type { DecisionOption } from '../../screens/project/decisionOptions'

export interface Asked {
  /** The question without its choices. */
  body: string
  options: DecisionOption[]
  /** Which one was taken; -1 while it is open, and for an answer in other words. */
  taken: number
}

const NUMBER = /^\s*Option\s+(\d+)\s*\.?\s*$/i
const plain = (s: string): string => s.trim().replace(/[.!]$/, '').toLowerCase()

export interface Answers {
  questions: ReadonlyMap<string, Asked>
  /** What an answer that is only a number stands for, by its message. */
  words: ReadonlyMap<string, string>
}

export function answersIn(messages: readonly Pick<FullMessage, 'id' | 'role' | 'kind' | 'text'>[]): Answers {
  const questions = new Map<string, Asked>()
  const words = new Map<string, string>()
  let open: Asked | null = null
  for (const m of messages) {
    if (m.role !== 'user') {
      const options = m.kind === 'question' ? questionOptions(m.text).map(decisionOption) : []
      if (m.kind === 'question') open = null
      if (options.length > 0) questions.set(m.id, (open = { body: questionBody(m.text), options, taken: -1 }))
      continue
    }
    if (!open) continue
    const no = NUMBER.exec(m.text)
    const at: number = no ? Number(no[1]) - 1 : open.options.findIndex((o) => plain(o.label) === plain(m.text))
    const label: string | undefined = open.options[at]?.label
    if (label === undefined) continue
    open.taken = at
    if (no) words.set(m.id, label)
    open = null
  }
  return { questions, words }
}
