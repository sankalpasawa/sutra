import { useCallback, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  answerQuestion,
  decideCard,
  decideSession,
  filesFailedWords,
  nameAndApprove,
  optionText,
} from '../api/attention'
import type { NamedProjectExtras, NeedsYouItem } from '../api/attention'
import { routeOfRef } from '../lib/routes'

/** How far an answer is: on its way, sent, or refused with the words to show. */
export interface Answer {
  status: 'pending' | 'done' | 'failed'
  error?: string
  /** D427, D451: the project a yes made when one of its files could not be added. The project stands, so the card still offers to open it. */
  projectId?: string
}
export const errorWords = (err: unknown): string => (err instanceof Error && err.message ? err.message : 'That did not go through')

/** What a <NeedsCard> needs besides the item itself and the elapsed time. */
export interface CardHandlers {
  answer?: Answer
  draft: string
  onDraft: (v: string) => void
  onOption: (index: number) => void
  onSend: (text: string) => void
  onDecide: (label: string) => void
  onNamed: (changeId: string, ref: string, name: string, extras: NamedProjectExtras) => void
  onOpenProject: (projectId: string | null) => void
}

export interface NeedsAnswers {
  /** The props of one needs-you card: its progress, its draft and the five ways to answer it. */
  cardProps: (item: NeedsYouItem) => CardHandlers
  /** The progress of every answer sent, by key (`m<messageId>` for a card, `t<taskId>` for a heads-up row). */
  answers: Record<string, Answer>
  /** Send one answer under `key`: pending, then done (and the open list re-read) or failed with the words. */
  run: (key: string, fn: () => Promise<void>) => Promise<void>
  /** Where a project id opens: a plan id is a plan page, any other id a team (routes.ts). */
  openProject: (projectId: string | null) => void
}

/** The answering of needs-you cards, in place: the progress of each answer (pending, done, failed), the text each box holds, and the
 *  writes (the card's own POSTs: a team question, a card's choice, a named project). Attention and the Start page's tray both use it, so
 *  a question is answered the same way on both. `reload` re-reads the open list after an answer. These POSTs resume a run, so they are
 *  reached only by a real click in the served app; tests drive them with a stubbed fetch. */
export function useNeedsAnswers(reload: () => void): NeedsAnswers {
  const navigate = useNavigate()
  const [answers, setAnswers] = useState<Record<string, Answer>>({})
  const [drafts, setDrafts] = useState<Record<number, string>>({})

  const run = useCallback(
    async (key: string, fn: () => Promise<void>): Promise<void> => {
      setAnswers((a) => ({ ...a, [key]: { status: 'pending' } }))
      try {
        await fn()
        setAnswers((a) => ({ ...a, [key]: { status: 'done' } }))
        reload()
      } catch (err) {
        setAnswers((a) => ({ ...a, [key]: { status: 'failed', error: errorWords(err) } }))
      }
    },
    [reload],
  )

  const openProject = useCallback(
    (projectId: string | null): void => {
      if (projectId) navigate(routeOfRef({ projectId, deptId: projectId }))
    },
    [navigate],
  )

  /** D427 — "Name it…": the yes, the name, the folder and the files go in one go, and then the new
   *  project's PAGE opens, the way the old box finished (create_project.js:177-181, :221-227). The
   *  feeds are re-read first, so the card that asked is gone when the owner comes back. A file that
   *  could not be added does not undo the project: the card says which, and offers to open it. */
  const nameProject = useCallback(
    (messageId: number, changeId: string, ref: string, name: string, extras: NamedProjectExtras): void => {
      const key = `m${messageId}`
      setAnswers((a) => ({ ...a, [key]: { status: 'pending' } }))
      void (async () => {
        try {
          const made = await nameAndApprove(changeId, ref, name, extras)
          if (made.failed.length > 0) {
            setAnswers((a) => ({
              ...a,
              [key]: { status: 'failed', error: filesFailedWords(made.failed), projectId: made.projectId },
            }))
            reload()
            return
          }
          setAnswers((a) => ({ ...a, [key]: { status: 'done' } }))
          reload()
          if (made.projectId) navigate(routeOfRef({ projectId: made.projectId, deptId: made.projectId }))
        } catch (err) {
          setAnswers((a) => ({ ...a, [key]: { status: 'failed', error: errorWords(err) } }))
        }
      })()
    },
    [navigate, reload],
  )

  const cardProps = (item: NeedsYouItem): CardHandlers => {
    const key = `m${item.messageId}`
    return {
      answer: answers[key],
      draft: drafts[item.messageId] ?? '',
      onDraft: (v) => setDrafts((d) => ({ ...d, [item.messageId]: v })),
      onOption: (i) => void run(key, () => answerQuestion(item.sessionId, optionText(i))),
      onSend: (text) => void run(key, () => answerQuestion(item.sessionId, text)),
      onDecide: (label) => void run(key, () => decideCard(decideSession(item), item.messageId, label)),
      onNamed: (changeId, ref, name, extras) => nameProject(item.messageId, changeId, ref, name, extras),
      onOpenProject: openProject,
    }
  }

  return { cardProps, openProject, answers, run }
}
