import type { ReactElement } from 'react'
import { safeGithub } from '../../api/sharedLibrary'
import { forget, useAway } from '../../hooks/useSending'
import type { Sending } from '../../hooks/useSending'
import { Button } from '../ui/Button'
import { Toast } from '../ui/Toast'

function words({ name, end }: Sending): string {
  if (!end) return `“${name}” is still being sent.`
  if (end.kind === 'sent') return `“${name}” is sent, and waits for a person to look at it.`
  if (end.kind === 'refused') return `“${name}” was not sent. ${end.seen.refusal}`
  if (end.kind === 'unsent') return `“${name}” was not sent. Sutra Pro did not take it.`
  return `“${name}” may have been sent. Look at your pull requests before you send it again.`
}

/** What is passed on from the Library goes on when its window is closed: how it goes, and how it ended, on whichever page the owner is by then. The end
 *  stays until it is closed. */
export function SendingToast(): ReactElement | null {
  const it = useAway()
  if (!it) return null
  const link = it.end?.kind === 'sent' ? safeGithub(it.end.result.pr) : ''
  return (
    <Toast text={words(it)}>
      {link && (
        <a className="btn" href={link} target="_blank" rel="noopener noreferrer">
          Follow it
        </a>
      )}
      {it.end && (
        <Button look="ghost" onClick={() => forget(it.key)}>
          Close
        </Button>
      )}
    </Toast>
  )
}
