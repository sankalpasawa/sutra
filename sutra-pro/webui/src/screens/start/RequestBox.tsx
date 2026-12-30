import { useEffect, useRef } from 'react'
import type { CSSProperties, ReactElement, ReactNode } from 'react'
import { IconButton } from '../../components/ui/Button'
import { Icon } from '../../components/ui/Icon'
import { notTaken, pastedFiles } from '../../api/attachments'
import { tooLong } from '../../api/newProject'
import { fileSize } from '../../lib/words'
import { FileList } from '../../components/chat/FileList'
import type { FileRow } from '../../components/chat/FileList'
import type { RequestFiles } from './useRequestFiles'

/** The one box a request is written in: on Start, in the New project form, and in a project where nothing runs. Its words, its files, and in
 *  `children` the choices of the page. Enter makes a new line; Ctrl Enter sends. Without `onSend` the page has a button of its own. */
export function RequestBox({
  text,
  onText,
  files,
  placeholder = 'Describe what you want: a website, a report, a small tool',
  rows = 3,
  focus,
  busy = false,
  held = false,
  error,
  onSend,
  onEnter,
  there = [],
  late = [],
  children,
}: {
  text: string
  onText: (text: string) => void
  files: RequestFiles
  placeholder?: string
  rows?: number
  /** Put the cursor after the last word when the box appears. */
  focus?: boolean
  busy?: boolean
  /** Something else is on its way that the request waits for: Send is off, the words are not. */
  held?: boolean
  error?: string
  onSend?: () => void
  /** What Ctrl Enter does when there is no Send button. */
  onEnter?: () => void
  /** Files that the project has already, by name and size: they stand here to be seen. */
  there?: ReadonlyArray<{ name: string; size: number }>
  /** Files of the box that did not arrive at the first try. */
  late?: readonly File[]
  children?: ReactNode
}): ReactElement {
  const area = useRef<HTMLTextAreaElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const el = area.current
    if (!focus || !el) return
    el.focus({ preventScroll: true })
    el.setSelectionRange(el.value.length, el.value.length)
  }, [focus])
  // Send was off while the request was on its way, so the cursor has nowhere to go back to when it stays here
  const was = useRef(busy)
  useEffect(() => {
    if (was.current && !busy && (document.activeElement === document.body || document.activeElement === null)) area.current?.focus({ preventScroll: true })
    was.current = busy
  }, [busy])
  const long = tooLong(text)
  const said = long || error || notTaken(files.list.filter((f) => f.problem).map((f) => f.file.name))
  const ready = text.trim() !== '' && !long && !busy && !held
  const kept = (f: { name: string; size: number }): ReactElement => (
    <li key={f.name} title={f.name}>
      <Icon name="file" size={12} />
      <span className="k-ell">{f.name}</span>
      <span className="k-m k-t12">{fileSize(f.size)}</span>
    </li>
  )
  const chosen = ({ file, problem }: RequestFiles['list'][number], i: number): FileRow => {
    const why = problem || (late.includes(file) ? 'not read' : '')
    return {
      size: file.size,
      bad: why !== '',
      row: (
        <li key={`${file.name}-${i}`} className={why ? 'bad' : undefined} title={file.name}>
          <Icon name="file" size={12} />
          <span className="k-ell">{file.name}</span>
          <span className="k-m k-t12">{why || fileSize(file.size)}</span>
          <IconButton icon="x" size={12} label={`Take ${file.name} out`} disabled={busy} onClick={() => files.remove(i)} />
        </li>
      ),
    }
  }
  const takeAllOut = (): void => {
    files.clear()
    area.current?.focus({ preventScroll: true }) // the button that was pressed goes away
  }

  return (
    <form
      className="rq"
      aria-busy={busy || undefined}
      onSubmit={(e) => {
        e.preventDefault()
        if (ready) onSend?.()
      }}
      onPaste={(e) => {
        const pasted = pastedFiles(e.clipboardData)
        if (pasted.length === 0) return
        e.preventDefault()
        files.add(pasted)
      }}
    >
      <textarea
        ref={area}
        className="k-ar"
        rows={rows}
        style={{ '--rows': rows } as CSSProperties}
        aria-label="What you want"
        placeholder={placeholder}
        value={text}
        readOnly={busy}
        onChange={(e) => onText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return
          e.preventDefault()
          if (onSend) ready && onSend()
          else onEnter?.()
        }}
      />
      <FileList className="rq-files" files={[...there.map((f) => ({ size: f.size, row: kept(f) })), ...files.list.map(chosen)]} busy={busy} onClear={files.list.length > 0 ? takeAllOut : undefined} />
      {said && (
        <p className="k-t13 k-bad" role="alert">
          {said}
        </p>
      )}
      <div className="rq-tools">
        <IconButton icon="clip" size={15} label="Add files" title="Add files, or drop them here" disabled={busy} onClick={() => picker.current?.click()} />
        <input
          ref={picker}
          type="file"
          multiple
          hidden
          aria-hidden="true"
          onChange={(e) => {
            files.add(Array.from(e.target.files ?? []))
            e.target.value = '' // the same file can be chosen again
          }}
        />
        {children}
        {onSend && (
          <button type="submit" className="btn primary rq-send" aria-label="Send to the team" title="Send to the team (Ctrl Enter)" disabled={!ready}>
            <Icon name="up" size={16} />
          </button>
        )}
      </div>
    </form>
  )
}
