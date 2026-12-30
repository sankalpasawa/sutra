import type { ReactElement, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { humanBytes, modelName } from '../../api/welcome'
import type { WelcomeFacts } from '../../api/welcome'
import { useWelcome } from '../../hooks/useWelcome'
import { Button } from '../../components/ui/Button'
import { Dialog } from '../../components/ui/Dialog'
import { Icon } from '../../components/ui/Icon'
import { Mark } from '../../components/ui/Mark'
import '../../styles/start-page.css'

const list = (names: string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`)

function Fact({ sign, head, to, children }: { sign: ReactNode; head: string; to?: string; children: ReactNode }): ReactElement {
  return (
    <li>
      {sign}
      <div className="k-gr">
        <div className="k-b5">{head}</div>
        <div className="k-t13 k-m k-wrap">{children}</div>
      </div>
      {to && (
        <Link className="k-lk blue" to={to}>
          Change
        </Link>
      )}
    </li>
  )
}

function Facts({ facts }: { facts: WelcomeFacts }): ReactElement {
  const ready = facts.models.filter((m) => m.state === 'ready').map((m) => modelName(m.name))
  const first = facts.models[0]
  const { dir, free_bytes: free } = facts.data
  const update = facts.egress?.auto_update
  return (
    <ul className="gt-steps">
      <Fact sign={<Mark state={ready.length ? 'done' : 'ask'} />} head={ready.length ? `${list(ready)} ${ready.length > 1 ? 'answer' : 'answers'}` : first?.state === 'stub' ? 'No model answers' : `${first ? modelName(first.name) : 'Claude'} cannot answer yet`} to="/settings?group=models">
        {ready.length ? 'Installed and signed in with your plan.' : first?.why || 'You can set it up when you send your first request.'}
      </Fact>
      <Fact sign={<Mark state="done" />} head="Your files stay on this computer" to="/settings?group=workdir">
        {dir ? `In ${dir}. ` : ''}
        {Number.isFinite(free) ? `${humanBytes(free).replace('.0 ', ' ')} are free.` : ''}
      </Fact>
      <Fact sign={<Icon name="up" size={16} />} head="What leaves it">
        What you type, and the files a step reads, go to the model you chose. Keys and passwords are taken out of a message before it goes. A builder can open pages of the web.
        {update?.on && update.desktop && ' The app looks where new versions of it are published, and fetches them.'} Nothing about how you use it is sent to Sutra.
      </Fact>
      <Fact sign={<Mark state="ask" />} head="What it asks you first">
        {facts.autonomy.send_mode === 'live' ? 'To spend more than the budget, and to use a folder of yours. Emails go out without a question: that is how the engine is set.' : 'To spend more than the budget, to send anything, and to use a folder of yours.'}
      </Fact>
    </ul>
  )
}

/** What is good to know before the first request, read from this computer (GET /api/ops/welcome). "Start" keeps it away for good; the other button
 *  shows it again at the next launch. */
export function Welcome(): ReactElement | null {
  const { facts, gotIt, notNow } = useWelcome()
  if (!facts) return null
  return (
    <Dialog
      title="Welcome to Sutra Pro"
      width={560}
      onClose={notNow}
      foot={
        <>
          <Button look="ghost" onClick={notNow}>
            Show this again next time
          </Button>
          <Button look="primary" onClick={gotIt}>
            Start
          </Button>
        </>
      }
    >
      <p>You say what you want. A team of agents plans it, builds it and checks it.</p>
      <Facts facts={facts} />
    </Dialog>
  )
}
