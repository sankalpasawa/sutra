import { useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { deptsOf, startProject } from '../../api/project'
import type { ProjectSnapshot } from '../../api/project'
import { Button, LinkButton } from '../../components/ui/Button'
import { Confirm, Dialog } from '../../components/ui/Dialog'
import { Field } from '../../components/ui/controls'
import { errorWords } from '../../hooks/useNeedsAnswers'
import { agentOrgRoute } from '../../lib/routes'
import { useGate } from '../start/useGate'

const newId = (): string => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('')

/** "Start over?" with the request in it, to be sent again as it is or changed. The company plans it as a new project, with the same budget; this one stays. */
export function ProjectOver({ snapshot: { project, request, nodes }, onClose }: { snapshot: ProjectSnapshot; onClose: () => void }): ReactElement {
  const [text, setText] = useState(request ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const depts = deptsOf(nodes)
  // the same press twice is one request
  const client = useRef(newId())
  const { pass, gate } = useGate()

  async function start(): Promise<void> {
    if (!text.trim()) return setError('Write what the teams should do.')
    setBusy(true)
    setError('')
    try {
      if (!(await pass())) return
      await startProject({ client_id: client.current, text: text.trim(), usd_budget: project.budget_usd ?? undefined, failure_policy: project.failure_policy, decide_for_me: project.decide_for_me, team_id: depts.length === 1 ? depts[0] : undefined })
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
      <Confirm
        title="Start over?"
        text="Your request is planned again from the beginning, as a new project. This one stays as it is, with everything that is built."
        yes="Start over"
        busy={busy}
        error={error}
        onYes={() => void start()}
        onClose={onClose}
      >
        <Field label="Your request">
          <textarea className="k-in" rows={3} aria-label="Your request" value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
      </Confirm>
      {gate}
    </>
  )
}
