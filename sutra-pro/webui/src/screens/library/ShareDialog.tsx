import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { fileSize } from '../../api/newProject'
import { checkShare, safeGithub } from '../../api/sharedLibrary'
import type { ShareRef, ShareResult, ShareSeen } from '../../api/sharedLibrary'
import { Button } from '../../components/ui/Button'
import { Dialog } from '../../components/ui/Dialog'
import { Mark } from '../../components/ui/Mark'
import type { State } from '../../components/ui/Mark'
import { Waiting } from '../../components/ui/States'
import { comeBack, forget, leave, passOn, sendingKey, useSending } from '../../hooks/useSending'
import { several } from './words'

const Check = ({ state, head, text }: { state: State; head: string; text?: string }): ReactElement => (
  <li>
    <Mark state={state} size={15} />
    <span className="k-gr">
      <span className="k-wrap">{head}</span>
      {text && <span className="k-t13 k-m lb-line k-wrap">{text}</span>}
    </span>
  </li>
)

/** Pass something on to the library that everyone who uses Sutra shares. First it is checked here, and nothing leaves this computer; you read what would
 *  be sent, and only your press sends it, as a change that a person looks at before it is added. Once it is on its way this window can be closed: it goes
 *  on, and the shell says how it ended. */
export function ShareDialog({ name, item, dept, onClose }: { name: string; item: ShareRef; dept: string; onClose: () => void }): ReactElement {
  const key = sendingKey(item)
  const going = useSending(key)
  const [checked, setChecked] = useState<ShareSeen | 'failed' | null>(null)
  const [listed, setListed] = useState(true)
  const [tick, setTick] = useState(0)
  const waits = going === undefined
  useEffect(() => {
    comeBack(key)
    return () => leave(key)
  }, [key])
  useEffect(() => {
    if (!waits) return
    let alive = true
    setChecked(null)
    checkShare(dept, JSON.parse(key) as ShareRef).then(
      (seen) => alive && setChecked(seen),
      () => alive && setChecked('failed'),
    )
    return () => {
      alive = false
    }
  }, [dept, key, tick, waits])

  const end = going?.end ?? null
  const sending = going !== undefined && end === null
  const seen = sending ? going.seen : end?.kind === 'refused' ? end.seen : !going && checked !== 'failed' ? checked : null
  const again = (): void => {
    forget(key)
    setTick((n) => n + 1)
  }
  const trouble =
    end?.kind === 'lost'
      ? 'No answer came. It may have been sent. Look at your pull requests before you send it again.'
      : end?.kind === 'unsent' || (!going && checked === 'failed')
        ? `Sutra Pro did not ${going ? 'take it' : 'answer'}. Nothing was sent.`
        : ''
  return (
    <Dialog
      title={`Pass on “${name}”`}
      width={600}
      onClose={onClose}
      foot={
        <>
          {seen && seen.files.length > 0 && (
            <Button look="ghost" icon="eye" onClick={() => setListed((v) => !v)}>
              {listed ? 'Hide what is sent' : 'See what is sent'}
            </Button>
          )}
          <span className="k-gr" />
          {!sending && (
            <Button look="ghost" onClick={onClose}>
              {seen?.ok ? 'Cancel' : 'Close'}
            </Button>
          )}
          {(trouble || (seen && !seen.ok)) && (
            <Button icon="refresh" onClick={again}>
              Check again
            </Button>
          )}
          {seen?.ok && (
            <Button look="primary" disabled={sending} onClick={() => void passOn(dept, item, name, seen)}>
              {sending ? 'Sending' : 'Pass it on'}
            </Button>
          )}
        </>
      }
    >
      {end?.kind !== 'sent' && <p className="dlg-body">It goes to the library that everyone who uses Sutra can read. A person looks at it before it is added, and you get a link to follow it.</p>}
      {!going && checked === null && <Waiting rows={2} label="Checking it. Nothing leaves this computer" />}
      {trouble && (
        <p className="k-bad" role="alert">
          {trouble}
        </p>
      )}
      {end?.kind === 'sent' && <Sent result={end.result} />}
      {seen && <Found seen={seen} />}
      {seen && listed && seen.files.length > 0 && <Files files={seen.files} />}
    </Dialog>
  )
}

function Sent({ result }: { result: ShareResult }): ReactElement {
  const link = safeGithub(result.pr)
  return (
    <ul className="k-cd lb-list lb-checks" role="status">
      <Check state="done" head="It is sent, and waits for a person to look at it." text={link ? undefined : result.note || (result.branch ? `It is the branch ${result.branch}.` : '')} />
      {link && (
        <li>
          <span className="lb-gap" />
          <a className="k-lk blue k-wrap" href={link} target="_blank" rel="noopener noreferrer">
            {link}
          </a>
        </li>
      )}
    </ul>
  )
}

/** What the check looked for and found, and what only a person can see. */
const Found = ({ seen }: { seen: ShareSeen }): ReactElement => (
  <ul className="k-cd lb-list lb-checks" aria-label="What the check found">
    {seen.findings.map((f, i) => (
      <Check key={i} state="bad" head={f.words} text={[f.file, f.line === null ? '' : `line ${f.line}`].filter(Boolean).join(', ')} />
    ))}
    {seen.ok && (
      <>
        <Check state="off" head="No email address, phone number, key or home folder was found." text={`The check read ${several(seen.files.length, 'file')}.`} />
        <Check state="ask" head="Names of people, customers and projects are not found by the check. Read it before you pass it on." />
      </>
    )}
    {seen.leftOut.length > 0 && <Check state="off" head="Stays on this computer" text={seen.leftOut.join(', ')} />}
    {!seen.ok && <Check state="ask" head={(seen.findings.length === 0 && seen.refusal) || 'It cannot be passed on as it is.'} />}
  </ul>
)

const Files = ({ files }: { files: ShareSeen['files'] }): ReactElement => (
  <ul className="lb-files k-t13" aria-label="What is sent">
    {files.map((f) => (
      <li key={f.path}>
        <span className="k-row">
          <span className="k-b6 k-gr k-wrap">{f.path}</span>
          {f.bytes !== null && <span className="k-m">{fileSize(f.bytes)}</span>}
        </span>
        {f.text !== null && <pre className="lb-text">{f.text}</pre>}
      </li>
    ))}
  </ul>
)
