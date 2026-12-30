import { useCallback, useRef, useState } from 'react'
import { answerQuestion, decide, optionText } from '../api/attention'
import type { NeedsYouItem } from '../api/attention'
import { ApiError } from '../api/client'
import { emptyBox, questionBox } from '../lib/keptRequest'

/** How far an answer is: on its way, sent, or refused with the words to show. */
export interface Answer {
  status: 'pending' | 'done' | 'failed'
  error?: string
}
export const errorWords = (err: unknown): string => (err instanceof Error && err.message ? err.message : 'That did not go through')

/** The server took no answer to this question because it is not open any more. */
export const cameLate = (err: unknown): boolean => err instanceof ApiError && err.status === 409

/** So long after an answer no other question is answered: the second half of a double press was meant for the one that is gone, not for the one in its
 *  place. */
const DOUBLE_PRESS_MS = 600
/** Which question was answered last, and when. */
export interface Last {
  key: string | number
  at: number
}
export const NO_LAST: Last = { key: '', at: -Infinity }
export const isDoublePress = (last: Last, key: string | number): boolean => last.key !== key && performance.now() - last.at < DOUBLE_PRESS_MS

/** What a question card needs besides the item itself. */
export interface CardHandlers {
  answer?: Answer
  onOption: (index: number) => void
  onSend: (text: string) => void
  onDecide: (option: string) => void
}

/** The answering of what waits for the owner: how far each answer is, and the writes behind a card's three ways to answer. The chat of a project and
 *  Attention both use it, so a question is answered the same way on both. `done` hears of every answer that was taken, to read the list again, and
 *  how the project stands after it (`decide`); `refused` of every other one, because a question that takes no answer may be settled by now. `missed` is the
 *  question whose answer came too late, until `forget`, or until another answer is taken. An answer lets a run go on, so it is sent by the owner's press and
 *  by nothing else. */
export function useNeedsAnswers(done: (item: NeedsYouItem, after: string) => void, refused: () => void): { cardProps: (item: NeedsYouItem) => CardHandlers; missed: NeedsYouItem | null; forget: () => void } {
  const [answers, setAnswers] = useState<Record<number, Answer>>({})
  const [missed, setMissed] = useState<NeedsYouItem | null>(null)
  const forget = useCallback(() => setMissed(null), [])
  const last = useRef(NO_LAST)

  const run = useCallback(
    async (item: NeedsYouItem, send: () => Promise<string | void>): Promise<void> => {
      if (isDoublePress(last.current, item.messageId)) return
      const say = (answer: Answer): void => setAnswers((a) => ({ ...a, [item.messageId]: answer }))
      say({ status: 'pending' })
      try {
        const after = await send()
        last.current = { key: item.messageId, at: performance.now() }
        say({ status: 'done' })
        emptyBox(questionBox(item.messageId))
        setMissed(null)
        done(item, after || '')
      } catch (err) {
        say({ status: 'failed', error: errorWords(err) })
        if (cameLate(err)) setMissed(item)
        refused()
      }
    },
    [done, refused],
  )

  const cardProps = (item: NeedsYouItem): CardHandlers => ({
    answer: answers[item.messageId],
    onOption: (i) => void run(item, () => answerQuestion(item, optionText(i))),
    onSend: (text) => void run(item, () => answerQuestion(item, text)),
    onDecide: (option) => void run(item, () => decide(item, option)),
  })

  return { cardProps, missed, forget }
}
