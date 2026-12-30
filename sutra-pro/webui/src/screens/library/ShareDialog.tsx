import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { checkShare, sendShare } from '../../api/sharedLibrary'
import type { ShareRef, ShareResult, ShareSeen } from '../../api/sharedLibrary'
import { Button } from '../../components/ui/Button'
import { Dialog } from '../../components/ui/Dialog'
import { Mark } from '../../components/ui/Mark'
import type { State } from '../../components/ui/Mark'
import { Waiting } from '../../components/ui/States'
import { fileSize } from '../../api/newProject'
import { safeGithub } from './SharedPanel'
import { several } from './words'

type Phase = { kind: 'checking' } | { kind: 'seen'; seen: ShareSeen } | { kind: 'sending'; seen: ShareSeen } | { kind: 'done'; result: ShareResult } | { kind: 'failed' }

const Check = ({ state, head, text }: { state: State; head: string; text?: string }): ReactElement => (
  <li>
    <Mark state={state} size={15} />
    <span className="k-gr">
      <span className="k-wrap">{head}</span>
      {text && <span className="k-t13 k-m lb-line k-wrap">{text}</span>}
    </span>
  </li>
)

/** Pass something on to the library that everyone who uses Sutra shares. First it is checked here, and nothing leaves this computer; you see what would
 *  be sent, and only your press sends it, as a change that a person looks at before it is added. */
export function ShareDialog({ name, item, dept, onClose }: { name: string; item: ShareRef; dept: string; onClose: () => void }): ReactElement {
  const [phase, setPhase] = useState<Phase>({ kind: 'checking' })
  const [listed, setListed] = useState(false)
  const [tick, setTick] = useState(0)
  const key = JSON.stringify(item)
  useEffect(() => {
    let alive = true
    setPhase({ kind: 'checking' })
    checkShare(dept, JSON.parse(key) as ShareRef).then(
      (seen) => alive && setPhase({ kind: 'seen', seen }),
      () => alive && setPhase({ kind: 'failed' }),
    )
    return () => {
      alive = false
    }
  }, [dept, key, tick])

  const send = async (seen: ShareSeen): Promise<void> => {
    setPhase({ kind: 'sending', seen })
    try {
      const got = await sendShare(dept, item, seen.digest)
      setPhase(got.ok ? { kind: 'done', result: got } : { kind: 'seen', seen: { ...(got.seen.name ? got.seen : seen), ok: false, refusal: got.refusal || got.seen.refusal } })
    } catch {
      setPhase({ kind: 'failed' })
    }
  }

  const seen = phase.kind === 'seen' || phase.kind === 'sending' ? phase.seen : null
  const link = phase.kind === 'done' ? safeGithub(phase.result.pr) : ''
  return (
    <Dialog
      title={`Pass on “${name}”`}
      width={540}
      onClose={onClose}
      foot={
        seen ? (
          <>
            <Button look="ghost" icon="eye" aria-expanded={listed} disabled={seen.files.length === 0} onClick={() => setListed((v) => !v)}>
              See what is sent
            </Button>
            <span className="k-gr" />
            <Button look="ghost" onClick={onClose}>
              {seen.ok ? 'Cancel' : 'Close'}
            </Button>
            {seen.ok && (
              <Button look="primary" disabled={phase.kind === 'sending'} onClick={() => void send(seen)}>
                {phase.kind === 'sending' ? 'Sending' : 'Pass it on'}
              </Button>
            )}
          </>
        ) : (
          <>
            <Button look="ghost" onClick={onClose}>
              Close
            </Button>
            {phase.kind === 'failed' && (
              <Button icon="refresh" onClick={() => setTick((n) => n + 1)}>
                Try again
              </Button>
            )}
          </>
        )
      }
    >
      {phase.kind !== 'done' && <p className="dlg-body">It goes to the library that everyone who uses Sutra can read. A person looks at it before it is added, and you get a link to follow it.</p>}
      {phase.kind === 'checking' && <Waiting rows={2} label="Checking it. Nothing leaves this computer" />}
      {phase.kind === 'failed' && (
        <p className="k-bad" role="alert">
          Sutra Pro did not answer. Nothing was sent.
        </p>
      )}
      {phase.kind === 'done' && (
        <ul className="k-cd lb-list lb-checks" role="status">
          <Check state="done" head="It is sent, and waits for a person to look at it." text={link ? undefined : phase.result.note || (phase.result.branch ? `It is the branch ${phase.result.branch}.` : '')} />
          {link && (
            <li>
              <span className="lb-gap" />
              <a className="k-lk blue k-wrap" href={link} target="_blank" rel="noopener noreferrer">
                {link}
              </a>
            </li>
          )}
        </ul>
      )}
      {seen && (
        <ul className="k-cd lb-list lb-checks" aria-label="What the check found">
          {seen.findings.map((f, i) => (
            <Check key={i} state="bad" head={f.words} text={[f.file, f.line === null ? '' : `line ${f.line}`].filter(Boolean).join(', ')} />
          ))}
          {seen.ok && <Check state="done" head="No names, email addresses, phone numbers, keys or home folders were found" text={`searched ${several(seen.files.length, 'file')}`} />}
          {seen.leftOut.length > 0 && <Check state="done" head="Stays on this computer" text={seen.leftOut.join(', ')} />}
          {!seen.ok && <Check state="ask" head={seen.refusal || 'It cannot be passed on as it is.'} />}
        </ul>
      )}
      {seen && listed && (
        <ul className="lb-files k-t13" aria-label="What is sent">
          {seen.files.map((f) => (
            <li key={f.path}>
              <span className="k-gr k-wrap">{f.path}</span>
              {f.bytes !== null && <span className="k-m">{fileSize(f.bytes)}</span>}
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  )
}
