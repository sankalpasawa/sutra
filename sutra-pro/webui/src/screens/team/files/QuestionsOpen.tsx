import type { ReactElement } from 'react'
import type { BoardQuestion } from '../../../api/teamRun'
import { Mark } from '../../../components/ui/Mark'
import type { State } from '../../../components/ui/Mark'
import { JOB, isJob } from '../../../lib/faces'
import { sentence, several } from '../../../lib/words'
import { useRun } from '../RunContext'
import type { Nest } from '../map/nest'
import { Viewer } from './FileOpen'

const YOU = ['requester', 'user', 'you']

/** Who asked or was asked: a job by its name, a workflow by its number and name, or you. */
export function whoOn(id: string, nest: Nest | null): string {
  const key = id.replace(/^@/, '')
  const low = key.toLowerCase()
  if (YOU.includes(low)) return 'you'
  if (isJob(low)) return `the ${JOB[low]}`
  const flow = nest?.byId.get(key)
  return flow ? `${flow.tag} ${flow.name}` : key || 'nobody'
}

/** What came back: the answer, else where the question stands. */
export function answerWords(q: BoardQuestion, nest: Nest | null): string {
  return q.answer ? `${sentence(q.answer)}${q.answeredBy && q.answeredBy !== q.to ? ` From ${whoOn(q.answeredBy, nest)}.` : ''}` : unanswered(q.status)
}

/** Where a question stands that has no answer. */
export function unanswered(status: string): string {
  if (/^routed to/i.test(status)) return 'It went to the Chief of Staff, who answers it or asks you.'
  if (status === 'refused') return 'It was turned down.'
  if (status === 'unanswered') return 'Nobody could answer it.'
  return 'No answer yet.'
}

const markOf = (q: BoardQuestion): State => (q.status === 'answered' || q.answer ? 'done' : q.status === 'refused' || q.status === 'unanswered' ? 'off' : 'wait')

/** What the workflows and the jobs asked each other while they worked, each with its answer. */
export function QuestionsOpen({ questions }: { questions: readonly BoardQuestion[] }): ReactElement {
  const { nest } = useRun()
  return (
    <Viewer name="Asked in the team" by={several(questions.length, 'question')}>
      <ul className="rf-asked">
        {questions.map((q) => (
          <li key={q.id}>
            <Mark state={markOf(q)} size={16} />
            <div>
              <p className="k-t13 k-m">{`${whoOn(q.askedBy, nest)} asked ${whoOn(q.to, nest)}`}</p>
              <p className="k-b5">{q.question}</p>
              <p>{answerWords(q, nest)}</p>
            </div>
          </li>
        ))}
      </ul>
    </Viewer>
  )
}
