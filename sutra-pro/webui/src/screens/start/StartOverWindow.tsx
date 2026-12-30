import type { ReactElement, ReactNode } from 'react'
import { IconButton } from '../../components/ui/Button'
import { Confirm } from '../../components/ui/Dialog'
import { Icon } from '../../components/ui/Icon'
import { Field } from '../../components/ui/controls'
import { listed } from '../project/projectText'
import '../../styles/chat.css'

interface Carried {
  id: string
  name: string
}
/** "Start over?" with the request in it, to be sent again as it is or changed, the files that go along, and those that cannot (`lost`). What else is to be
 *  known stands in `children`; what is sent, and where, is the page's. */
export function StartOverWindow({ says, yes = 'Start over', text, onText, files, onRemove, lost, busy, error, onYes, onClose, children }: {
  says: string
  yes?: string
  text: string
  onText: (text: string) => void
  files: readonly Carried[]
  onRemove: (id: string) => void
  lost: readonly string[]
  busy: boolean
  error: string
  onYes: () => void
  onClose: () => void
  children?: ReactNode
}): ReactElement {
  return (
    <Confirm title="Start over?" text={says} yes={yes} busy={busy} error={error} onYes={onYes} onClose={onClose}>
      <Field label="Your request">
        <textarea className="k-in" rows={3} aria-label="Your request" value={text} onChange={(e) => onText(e.target.value)} />
      </Field>
      {files.length > 0 && (
        <ul className="ch-files" aria-label="Files that go with it">
          {files.map((f) => (
            <li key={f.id}>
              <Icon name="file" size={13} />
              <span className="k-ell" title={f.name}>{f.name}</span>
              <IconButton icon="x" small size={12} label={`Remove ${f.name}`} onClick={() => onRemove(f.id)} />
            </li>
          ))}
        </ul>
      )}
      {children}
      {lost.length > 0 && <p className="k-t13 k-m">{`${listed(lost)} came with it too, but ${lost.length === 1 ? 'is not kept any more and does' : 'are not kept any more and do'} not go along.`}</p>}
    </Confirm>
  )
}
