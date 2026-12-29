import type { ReactElement } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { Mark } from '../../components/ui/Mark'
import type { State } from '../../components/ui/Mark'
import { Page } from '../../components/ui/Page'
import { ACCESS_SAYS, fileSize } from '../../api/newProject'
import type { MadeProject } from '../../hooks/useNewProject'
import { teamRoute } from '../../lib/routes'
import { keepRequest } from '../start/keptRequest'
import '../../styles/start-page.css'

const count = (n: number): string => (n === 1 ? 'One file is' : `${n} files are`)

/** The project is made and its first request waits: a file did not arrive, or the request itself was refused. The owner tries the file again, goes on
 *  without it, or opens the project with the request still in its box. */
export function Held({ made, busy, onRetry, onStart }: { made: MadeProject; busy: boolean; onRetry: (name: string) => void; onStart: () => void }): ReactElement {
  const navigate = useNavigate()
  const missing = made.files.filter((f) => f.problem)
  const there = made.files.filter((f) => !f.problem)
  const refused = made.start === 'failed'
  const open = (): void => {
    keepRequest(made.id, { text: made.brief, files: missing.map((f) => f.file), folder: `${made.folder}. ${ACCESS_SAYS[made.access]}.` })
    navigate(teamRoute(made.id))
  }
  const row = (state: State, head: string, text: string, again?: () => void): ReactElement => (
    <li key={head}>
      <Mark state={state} />
      <div className="k-gr">
        <div className="k-wrap">{head}</div>
        <div className="k-t13 k-m k-wrap">{text}</div>
      </div>
      {again && (
        <Button icon="refresh" disabled={busy} onClick={again}>
          Try again
        </Button>
      )}
    </li>
  )
  return (
    <Page label="The project is made" title="New project">
      <div className="nw held">
        <h1 className="st-h1">The project is made. {refused ? 'Your request did not reach the team.' : `${count(missing.length)} missing.`}</h1>
        <p className="k-t14 k-m">
          {refused
            ? 'Your request is kept. Send it again, or open the project.'
            : made.brief
              ? 'Your request waits until you say what to do. When every file arrives, you never see this page: the team starts at once.'
              : 'Try it again, or open the project without it.'}
        </p>
        <ul className="k-cd nw-list" aria-live="polite">
          {row('done', `Folder ${made.folder}`, ACCESS_SAYS[made.access])}
          {there.length > 0 && row('done', there.map((f) => f.file.name).join(', ').replace(/, ([^,]*)$/, ' and $1'), fileSize(there.reduce((n, f) => n + f.file.size, 0)).replace('.0 ', ' '))}
          {missing.map((f) => row('bad', f.file.name, f.problem, () => onRetry(f.file.name)))}
          {refused && row('bad', 'Your request', made.startError)}
        </ul>
        <div className="nw-foot">
          <Button look={made.brief ? 'ghost' : 'primary'} onClick={open}>
            Open the project
          </Button>
          {made.brief && (
            <Button look="primary" disabled={busy} onClick={onStart}>
              {refused ? 'Send it again' : missing.length === 1 ? 'Start without this file' : 'Start without these files'}
            </Button>
          )}
        </div>
      </div>
    </Page>
  )
}
