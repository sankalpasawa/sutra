import { useCallback, useState } from 'react'
import { answerQuestion, decide, optionText } from '../api/attention'
import type { NeedsYouItem } from '../api/attention'

/** How far an answer is: on its way, sent, or refused with the words to show. */
export interface Answer {
  status: 'pending' | 'done' | 'failed'
  error?: string
}
export const errorWords = (err: unknown): string => (err instanceof Error && err.message ? err.message : 'That did not go through')

/** What a question card needs besides the item itself. */
export interface CardHandlers {
  answer?: Answer
  onOption: (index: number) => void
  onSend: (text: string) => void
  onDecide: (option: string) => void
}

/** The answering of what waits for the owner: how far each answer is, and the writes behind a card's three ways to answer. The chat of a project and
 *  Attention both use it, so a question is answered the same way on both. `done` hears of every answer that was taken, to read the list again. An
 *  answer lets a run go on, so it is sent by the owner's press and by nothing else. */
export function useNeedsAnswers(done: (item: NeedsYouItem) => void): { cardProps: (item: NeedsYouItem) => CardHandlers } {
  const [answers, setAnswers] = useState<Record<number, Answer>>({})

  const run = useCallback(
    async (item: NeedsYouItem, send: () => Promise<void>): Promise<void> => {
      const say = (answer: Answer): void => setAnswers((a) => ({ ...a, [item.messageId]: answer }))
      say({ status: 'pending' })
      try {
        await send()
        say({ status: 'done' })
        done(item)
      } catch (err) {
        say({ status: 'failed', error: errorWords(err) })
      }
    },
    [done],
  )

  const cardProps = (item: NeedsYouItem): CardHandlers => ({
    answer: answers[item.messageId],
    onOption: (i) => void run(item, () => answerQuestion(item.sessionId, optionText(i))),
    onSend: (text) => void run(item, () => answerQuestion(item.sessionId, text)),
    onDecide: (option) => void run(item, () => decide(item, option)),
  })

  return { cardProps }
}
