import { useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { errorWords } from '../../api/client'
import { tooLong } from '../../api/newProject'
import { deptsOf, ownBudget, startProject } from '../../api/project'
import type { ProjectSnapshot } from '../../api/project'
import { Button, LinkButton } from '../../components/ui/Button'
import { Dialog } from '../../components/ui/Dialog'
import { moneyLimit } from '../../lib/money'
import { agentOrgRoute } from '../../lib/routes'
import { StartOverWindow } from '../start/StartOverWindow'
import { useGate } from '../../hooks/useGate'

const newId = (): string => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('')

/** "Start over?" with the request and its files in it, to be sent again as they are or changed. The company plans it as a new project, with the same budget; this one stays. */
export function ProjectOver({ snapshot: { project, request, request_files: came = [], nodes }, onClose }: { snapshot: ProjectSnapshot; onClose: () => void }): ReactElement {
  const [text, setText] = useState(request ?? '')
  const [files, setFiles] = useState(came.filter((f) => f.kept))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const depts = deptsOf(nodes), budget = ownBudget(project)
  // the same press twice is one request
  const client = useRef(newId())
  const { pass, gate } = useGate()

  async function start(): Promise<void> {
    const no = text.trim() ? tooLong(text) : 'Write what the teams should do.'
    if (no) return setError(no)
    setBusy(true)
    setError('')
    try {
      if (!(await pass())) return
      await startProject({ client_id: client.current, text: text.trim(), usd_budget: budget ?? undefined, failure_policy: project.failure_policy, decide_for_me: project.decide_for_me, team_id: depts.length === 1 ? depts[0] : undefined, files: files.length ? files.map(({ id, name }) => ({ id, name })) : undefined })
      setSent(true)
    } catch (err) {
      setError(errorWords(err))
    } finally {
      setBusy(false)
    }
  }

  if (sent)
    return (
      <Dialog title="It is being planned" onClose={onClose} foot={<><Button look="ghost" onClick={onClose}>Stay here</Button><LinkButton to={agentOrgRoute()}>Open the company</LinkButton></>}>
        <p className="dlg-body">The Chief of Staff has your request. The new project stands in the sidebar as soon as its plan is made.</p>
      </Dialog>
    )
  return (
    <>
      <StartOverWindow
        says="Your request is planned again from the beginning, as a new project. This one stays as it is, with everything that is built."
        text={text}
        onText={setText}
        files={files}
        onRemove={(id) => setFiles((all) => all.filter((x) => x.id !== id))}
        lost={came.filter((f) => !f.kept).map((f) => f.name)}
        busy={busy}
        error={error}
        onYes={() => void start()}
        onClose={onClose}
      >
        <p className="k-t13 k-m">{budget === null ? 'It has no budget of its own, as before.' : `Your budget of ${moneyLimit(budget)} goes with it.`}</p>
      </StartOverWindow>
      {gate}
    </>
  )
}
