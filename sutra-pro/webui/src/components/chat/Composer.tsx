import { useEffect, useRef } from 'react'
import type { ChangeEvent, ReactElement } from 'react'
import { ATTACHMENT_DEFAULTS, MAX_MESSAGE_CHARS, fileToContentB64, uploadAttachment } from '../../api/chat'
import type { AttachmentRef } from '../../api/chat'
import { emptyBox, useKept } from '../../lib/keptRequest'
import { Button, IconButton } from '../ui/Button'
import { Icon } from '../ui/Icon'

/** Words to start the message box with, from outside the chat ("Ask about it"). Make a NEW object for every ask: one object is applied once (a
 *  box that mounts again does not take it again), and the same words asked twice are two asks. Nothing is sent: the owner reads, finishes and
 *  sends. */
export interface DraftSeed {
  text: string
}
const applied = new WeakSet<DraftSeed>()
/** No box has taken these words yet. */
export const isNew = (seed: DraftSeed): boolean => !applied.has(seed)

/** The longest note an agent's chat takes (agent_sessions.py NOTE_CHARS). */
const MAX_NOTE = 2000
const NONE: readonly AttachmentRef[] = []
/** The box is as high as its words, also the grey ones, by its style (chat.css). A browser that cannot do this gets its height from here. */
const GROWS = typeof CSS !== 'undefined' && CSS.supports?.('field-sizing', 'content')

/** The message box: it grows with the words, keeps them and their files per chat until they are sent, takes files (up to the server's limits) and
 *  sends with Enter. While an answer is being written and the box is empty its button stops the answer. Where the words go is the chat's to say. */
export function Composer({
  sid,
  who,
  placeholder,
  seed,
  known,
  note = false,
  replying,
  onSend,
  onTeam,
  onStop,
  onWriting,
}: {
  sid: string
  who: string
  placeholder: string
  seed?: DraftSeed
  /** False while the chat is being read, or could not be: the box takes words and keeps them, and Send waits. */
  known: boolean
  /** A note to an agent: words only. */
  note?: boolean
  replying: boolean
  onSend: (text: string, files: readonly AttachmentRef[]) => void
  /** Give the words to the team instead, which starts to work with them: a button of its own, so that no question costs a run. */
  onTeam?: (text: string, files: readonly AttachmentRef[]) => void
  onStop: () => void
  /** The cursor came into the box, or left it. */
  onWriting?: (on: boolean) => void
}): ReactElement {
  const [text, setText] = useKept(sid, 'text', '')
  const [files, setFiles] = useKept(sid, 'refs', NONE)
  const [error, setError] = useKept(sid, 'error', '')
  const [uploading, setUploading] = useKept(sid, 'uploading', false)
  const area = useRef<HTMLTextAreaElement>(null)
  const picker = useRef<HTMLInputElement>(null)

  // words from outside replace what the box held (a kept draft included), and the cursor waits at the end of them
  const toEnd = useRef(false)
  useEffect(() => {
    if (!seed || applied.has(seed)) return
    applied.add(seed)
    toEnd.current = true
    setText(seed.text)
  }, [seed, setText])

  useEffect(() => {
    const el = area.current
    if (!el) return
    if (!GROWS) {
      el.style.height = 'auto'
      el.style.height = el.scrollHeight > 0 ? `${el.scrollHeight}px` : ''
    }
    if (toEnd.current && seed && text === seed.text && el.value === text) {
      toEnd.current = false
      el.focus()
      el.setSelectionRange(text.length, text.length)
    }
  }, [text, seed, placeholder])

  const most = note ? MAX_NOTE : MAX_MESSAGE_CHARS
  const tooLong = text.length > most
  const ready = known && text.trim() !== '' && !tooLong && !uploading
  const send = (to = onSend): void => {
    if (!ready) return
    to(text.trim(), files)
    emptyBox(sid)
  }

  async function add(e: ChangeEvent<HTMLInputElement>): Promise<void> {
    const chosen = Array.from(e.target.files ?? [])
    e.target.value = ''
    if (chosen.length === 0) return
    setError('')
    if (files.length + chosen.length > ATTACHMENT_DEFAULTS.max_files) return setError(`Up to ${ATTACHMENT_DEFAULTS.max_files} files.`)
    setUploading(true)
    const refused: string[] = []
    for (const file of chosen) {
      try {
        if (file.size > ATTACHMENT_DEFAULTS.max_bytes) throw new Error(`${file.name} is over ${ATTACHMENT_DEFAULTS.max_bytes / (1024 * 1024)} MB.`)
        const ref = await uploadAttachment(sid, file.name, await fileToContentB64(file))
        setFiles((now) => [...now, ref])
      } catch (err) {
        refused.push(err instanceof Error ? err.message : `${file.name} could not be added.`)
      }
    }
    setError(refused.join(' '))
    setUploading(false)
  }

  return (
    <form
      className="ch-box"
      onSubmit={(e) => {
        e.preventDefault()
        send()
      }}
    >
      {files.length > 0 && (
        <ul className="ch-files" aria-label="Files that go with it">
          {files.map((f) => (
            <li key={f.id} title={f.name}>
              <Icon name="file" size={13} />
              <span className="k-ell">{f.name}</span>
              <IconButton icon="x" small size={12} label={`Remove ${f.name}`} onClick={() => setFiles((prev) => prev.filter((x) => x.id !== f.id))} />
            </li>
          ))}
        </ul>
      )}
      <div className="ch-write">
        <textarea
          ref={area}
          rows={1}
          value={text}
          placeholder={placeholder}
          aria-label={`Message ${who}`}
          onChange={(e) => setText(e.target.value)}
          onFocus={() => onWriting?.(true)}
          // a window that goes to the back leaves the cursor where it is
          onBlur={(e) => document.activeElement !== e.target && onWriting?.(false)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey) return
            e.preventDefault()
            send()
          }}
        />
        {!note && (
          <>
            <IconButton icon="clip" size={15} label="Add files" disabled={uploading} onClick={() => picker.current?.click()} />
            <input ref={picker} type="file" multiple hidden aria-hidden="true" onChange={(e) => void add(e)} />
          </>
        )}
        {replying && text.trim() === '' ? (
          <button type="button" className="iconbtn ch-send" aria-label="Stop the answer" title="Stop the answer" onClick={onStop}>
            <Icon name="stop" size={14} />
          </button>
        ) : (
          <button type="submit" className="iconbtn ch-send" aria-label="Send" title="Send" disabled={!ready}>
            <Icon name="up" size={15} />
          </button>
        )}
      </div>
      {onTeam && text.trim() !== '' && (
        <div className="ch-team">
          <span className="k-gr k-t12 k-m">Send, and this chat answers itself.</span>
          <Button small title="They start a new run with it, up to your usual budget" disabled={!ready} onClick={() => send(onTeam)}>
            Let the team do it
          </Button>
        </div>
      )}
      {(error || tooLong) && (
        <p className="k-t12 k-bad" role="alert">
          {error || `Up to ${most.toLocaleString('en-US')} characters. This one has ${text.length.toLocaleString('en-US')}.`}
        </p>
      )}
    </form>
  )
}
