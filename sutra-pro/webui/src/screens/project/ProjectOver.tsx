import { useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { fmtUsd } from '../../api/engineSettings'
import { deptsOf, ownBudget, startProject } from '../../api/project'
import type { ProjectSnapshot } from '../../api/project'
import { Button, IconButton, LinkButton } from '../../components/ui/Button'
import { Confirm, Dialog } from '../../components/ui/Dialog'
import { Field } from '../../components/ui/controls'
import { Icon } from '../../components/ui/Icon'
import { errorWords } from '../../hooks/useNeedsAnswers'
import { agentOrgRoute } from '../../lib/routes'
import { useGate } from '../start/useGate'
import { listed } from './projectText'
import '../../styles/chat.css'

const newId = (): string => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('')

/** "Start over?" with the request and its files in it, to be sent again as they are or changed. The company plans it as a new project, with the same budget; this one stays. */
export function ProjectOver({ snapshot: { project, request, request_files: came = [], nodes }, onClose }: { snapshot: ProjectSnapshot; onClose: () => void }): ReactElement {
  const [text, setText] = useState(request ?? '')
  const [files, setFiles] = useState(came.filter((f) => f.kept))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const depts = deptsOf(nodes), budget = ownBudget(project), gone = came.filter((f) => !f.kept).map((f) => f.name)
  // the same press twice is one request
  const client = useRef(newId())
  const { pass, gate } = useGate()

  async function start(): Promise<void> {
    if (!text.trim()) return setError('Write what the teams should do.')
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
        {files.length > 0 && (
          <ul className="ch-files" aria-label="Files that go with it">
            {files.map((f) => (
              <li key={f.id}>
                <Icon name="file" size={13} />
                <span className="k-ell" title={f.name}>{f.name}</span>
                <IconButton icon="x" small size={12} label={`Remove ${f.name}`} onClick={() => setFiles((all) => all.filter((x) => x !== f))} />
              </li>
            ))}
          </ul>
        )}
        <p className="k-t13 k-m">{budget === null ? 'It has no budget of its own, as before.' : `Your budget of ${fmtUsd(budget)} goes with it.`}</p>
        {gone.length > 0 && <p className="k-t13 k-m">{`${listed(gone)} came with it too, but ${gone.length === 1 ? 'is not kept any more and does' : 'are not kept any more and do'} not go along.`}</p>}
      </Confirm>
      {gate}
    </>
  )
}
