/** The questions of a chat with what became of them. A stored question ends with its choices, one a line ("Option 2: Not now"); the answer that follows
 *  is the number of one, its words, or the owner's own. */
import { questionBody, questionOptions } from '../../api/attention'
import type { ChatRow } from '../../api/teamRun'
import type { FullMessage } from '../../hooks/useLiveChat'
import { decisionOption } from '../../lib/decisionOptions'
import type { DecisionOption } from '../../lib/decisionOptions'

export interface Asked {
  /** The question without its choices. */
  body: string
  options: DecisionOption[]
  /** Which one was taken; -1 while it is open, and for an answer in other words. */
  taken: number
  /** The answer in your own words, when only the run's record has it. */
  said?: string
}

/** What you answered to a question, as the record of the run has it. */
export interface Recorded {
  question: string
  answer: string
}
/** An answer that did not go through the chat stands in the record of the run only. */
export const recorded = (chat: readonly Pick<ChatRow, 'who' | 'text' | 'pause'>[]): Recorded[] =>
  chat.flatMap((m, i) => {
    if (!m.pause) return []
    const rest = chat.slice(i + 1), until = rest.findIndex((x) => x.pause), answer = rest.slice(0, until < 0 ? undefined : until).find((x) => x.who === 'user')
    return answer ? [{ question: questionBody(m.text), answer: answer.text }] : []
  })

const NUMBER = /^\s*Option\s+(\d+)\s*\.?\s*$/i
const plain = (s: string): string => s.trim().replace(/[.!]$/, '').toLowerCase()

/** Which of the choices these words are, by its number or its own words. */
const taken = ({ options }: Asked, text: string): number => {
  const no = NUMBER.exec(text)
  return no ? Number(no[1]) - 1 : options.findIndex((o) => plain(o.label) === plain(text))
}

export interface Answers {
  questions: ReadonlyMap<string, Asked>
  /** What an answer that is only a number stands for, by its message. */
  words: ReadonlyMap<string, string>
}

export function answersIn(messages: readonly Pick<FullMessage, 'id' | 'role' | 'kind' | 'text' | 'said'>[], record: readonly Recorded[] = []): Answers {
  const questions = new Map<string, Asked>()
  const words = new Map<string, string>()
  const silent = new Map<string, Asked & { inRecord?: string }>() // no line of yours follows them
  let open: Asked | null = null, latest = ''
  for (const m of messages) {
    if (m.role !== 'user') {
      if (m.kind !== 'question') continue
      const asked: Asked = { body: questionBody(m.text), options: questionOptions(m.text).map(decisionOption), taken: -1 }
      silent.set((latest = m.id), m.said === undefined ? asked : { ...asked, inRecord: m.said })
      open = asked.options.length > 0 ? asked : null
      if (open) questions.set(m.id, open)
      continue
    }
    silent.delete(latest)
    latest = ''
    if (!open) continue
    const at = taken(open, m.text), label = open.options[at]?.label
    if (label === undefined) continue
    open.taken = at
    if (NUMBER.test(m.text)) words.set(m.id, label)
    open = null
  }
  for (const [id, { inRecord, ...asked }] of silent) {
    // the server has it from the record of the run that asked; the page's own record is that of the newest run, and it is ahead of the server while that run goes on
    const answer = inRecord ?? record.find((r) => r.question === asked.body)?.answer
    if (answer === undefined) continue
    asked.taken = taken(asked, answer)
    if (!asked.options[asked.taken]) asked.said = answer
    questions.set(id, asked)
  }
  return { questions, words }
}
