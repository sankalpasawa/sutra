import type { ReactElement, ReactNode } from 'react'
import type { SystemPermissionCardWire } from '../../api/project'
import type { Sending } from '../../components/ask/Question'
import { Button } from '../../components/ui/Button'
import { Mark } from '../../components/ui/Mark'
import { clean } from '../../lib/projectText'
import { capital, sentence } from '../../lib/words'
import '../../styles/ask.css'

/** Something that only you can allow, in the settings of this computer: what it is, what to do there, and the two ways on. */
export function SystemCard({ card, from, sending = { status: 'idle' }, onCheck, onSkip, onLater, children }: {
  card: SystemPermissionCardWire
  from: ReactNode
  sending?: Sending
  onCheck: () => void
  onSkip: () => void
  onLater: () => void
  children?: ReactNode
}): ReactElement {
  const where = card.platform === 'windows' ? 'Windows' : card.platform === 'macos' ? 'macOS' : 'the settings of this computer'
  const affects = (card.affects ?? []).map(clean).filter(Boolean), off = sending.status === 'pending'
  const title = `Only you can allow this, in ${where}.`
  return (
    <article className="ask" data-ask-card="" aria-label={title} tabIndex={-1}>
      <header>
        <Mark state="ask" size={15} />
        <span className="k-gr k-wrap k-b5">{from}</span>
        <Button look="ghost" small onClick={onLater}>
          Later
        </Button>
      </header>
      <h2>{title}</h2>
      <p className="ask-why">
        {card.label && `${sentence(capital(card.label))} `}
        {affects.length > 0 && `Waiting for it: ${affects.join(', ')}.`}
      </p>
      <ol className="pj-steps">
        {card.steps.map((s, i) => (
          <li key={i}>{s}</li>
        ))}
      </ol>
      {children}
      {sending.status === 'failed' && (
        <p className="k-bad k-t13" role="alert">
          {sending.error}
        </p>
      )}
      <footer>
        <span className="k-gr" />
        <Button look="ghost" disabled={off} onClick={onSkip} title="Only what needs this permission is left out">
          Go on without it
        </Button>
        <Button look="primary" icon="refresh" disabled={off} onClick={onCheck}>
          {off ? 'Looking…' : 'Check again'}
        </Button>
      </footer>
    </article>
  )
}
