import { useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { fetchChatTail } from '../../../api/chat'
import type { ChatMessageFull } from '../../../api/chat'
import { tooLong } from '../../../api/newProject'
import { actionRefusal, endWaiting, resetTeam } from '../../../api/teamActions'
import { StartOverWindow } from '../../start/StartOverWindow'
import { useGate } from '../../../hooks/useGate'
import { emptyBox, keepRequest } from '../../../lib/keptRequest'
import { moneyLimit } from '../../../lib/money'
import { sendRequest } from '../../../lib/sendRequest'
import { useRun } from '../RunContext'
import { NotRead } from './parts'
import { useRead } from '../../../hooks/useRead'
import { sentence } from '../../../lib/words'

interface Came {
  id: string
  name: string
  kept: boolean
}
/** The files that came with a request: they stand at the owner's line in the chat of the project, which may add their names to the words. */
async function filesOf(session: string, request: string): Promise<Came[]> {
  const { messages } = await fetchChatTail(session)
  const line = (messages as ChatMessageFull[]).filter((m) => m.role === 'user' && (m.text === request || m.text.startsWith(`${request}\n(attached: `))).pop()
  return (line?.attachments ?? []).flatMap((a) => (typeof a.id === 'string' && typeof a.name === 'string' ? [{ id: a.id, name: a.name, kept: a.kept !== false }] : []))
}

/** "Start over?" with the request and its files in it, to be sent again as it is or changed. The run of now moves to the earlier runs; then the request goes to the
 *  team. When it does not arrive, this says why and sends it again on the next press; closed, the project's empty page still holds it. */
export function StartOver({ onClose }: { onClose: () => void }): ReactElement {
  const { deptId, name, dept, chat, state, reload, expect } = useRun()
  const [request] = useState(() => chat.find((m) => m.who === 'user')?.text ?? '')
  const [text, setText] = useState(request)
  const session = dept.session_id
  const coming = useRef<Promise<Came[]>>(Promise.resolve([]))
  const { read, again } = useRead(() => (coming.current = session && request ? filesOf(session, request) : Promise.resolve([])), session ?? '')
  const [out, setOut] = useState<ReadonlySet<string>>(new Set())
  const came = read.status === 'ready' ? read.data : [], going = (all: readonly Came[]): Came[] => all.filter((f) => f.kept && !out.has(f.id)), files = going(came), lost = came.filter((f) => !f.kept).map((f) => f.name)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { pass, gate } = useGate()
  const words = text.trim()
  // what is left of a budget has more places than the server takes, and it can be less than the least that it takes
  const [usd] = useState(() => (state.usd?.limit == null ? null : Math.max(1, Math.round(state.usd.limit * 100) / 100)))
  const gone = useRef(false)
  const close = (): void => {
    onClose()
    if (gone.current) reload()
  }

  async function start(): Promise<void> {
    const no = words ? tooLong(words) : 'Write what the team should do.'
    if (no) return setError(no)
    setBusy(true)
    setError('')
    try {
      if (!(await pass())) return
      // pressed before the files were read: they come first, and when they cannot be read the window says so
      const all = read.status === 'loading' ? await coming.current.catch(() => null) : came
      if (!all) return
      try {
        if (!gone.current) {
          await endWaiting(deptId)
          await resetTeam(deptId)
        }
      } catch (err) {
        return setError(actionRefusal('reset', err))
      }
      gone.current = true
      keepRequest(deptId, words, usd)
      try {
        await sendRequest({ id: deptId, name }, words, going(all), usd)
      } catch (err) {
        return setError(`Your request was not sent. ${err instanceof Error ? sentence(err.message) : ''} The run before is kept under “Earlier versions and runs”.`.replace(/\s+/g, ' '))
      }
      emptyBox(deptId)
      expect('', true)
      close()
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <StartOverWindow
        says={`The team plans your request again and builds it from the beginning. What is built now moves to the earlier runs.${usd === null ? '' : ` It may cost up to ${moneyLimit(usd)}.`}`}
        yes={gone.current ? 'Send it again' : 'Start over'}
        text={text}
        onText={setText}
        files={files}
        onRemove={(id) => setOut((was) => new Set(was).add(id))}
        lost={lost}
        busy={busy}
        error={error}
        onYes={() => void start()}
        onClose={close}
      >
        {read.status === 'failed' && <NotRead what="The files that came with it" more="Without them the team begins with the words alone." onRetry={again} />}
      </StartOverWindow>
      {gate}
    </>
  )
}
