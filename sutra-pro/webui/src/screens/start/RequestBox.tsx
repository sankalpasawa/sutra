import { useEffect, useRef } from 'react'
import type { CSSProperties, ReactElement, ReactNode } from 'react'
import { IconButton } from '../../components/ui/Button'
import { Icon } from '../../components/ui/Icon'
import { BRIEF_CHARS, checkFileType, fileSize } from '../../api/newProject'
import type { RequestFiles } from './useRequestFiles'

const size = (bytes: number): string => fileSize(bytes).replace('.0 ', ' ')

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
  const refused = files.list.filter((f) => f.problem)
  const kinds = refused.some((f) => checkFileType(f.file.name)) ? ' The team can read images, PDFs, Word and text files.' : ''
  const said = error || (refused.length > 0 && `${refused.length === 1 ? 'The file in red is' : `The ${refused.length} files in red are`} not taken along.${kinds}`)
  const ready = text.trim() !== '' && !busy && !held

  return (
    <form
      className="rq"
      aria-busy={busy || undefined}
      onSubmit={(e) => {
        e.preventDefault()
        if (ready) onSend?.()
      }}
      onPaste={(e) => {
        const pasted = Array.from(e.clipboardData?.files ?? [])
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
        maxLength={BRIEF_CHARS}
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
      {files.list.length + there.length > 0 && (
        <ul className="rq-files" aria-label="Files that go with it">
          {there.map((f) => (
            <li key={f.name} title={f.name}>
              <Icon name="file" size={12} />
              <span className="k-ell">{f.name}</span>
              <span className="k-m k-t12">{size(f.size)}</span>
            </li>
          ))}
          {files.list.map(({ file, problem }, i) => {
            const why = problem || (late.includes(file) ? 'not read' : '')
            return (
              <li key={`${file.name}-${i}`} className={why ? 'bad' : undefined} title={file.name}>
                <Icon name="file" size={12} />
                <span className="k-ell">{file.name}</span>
                <span className="k-m k-t12">{why || size(file.size)}</span>
                <IconButton icon="x" size={12} label={`Take ${file.name} out`} disabled={busy} onClick={() => files.remove(i)} />
              </li>
            )
          })}
        </ul>
      )}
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
