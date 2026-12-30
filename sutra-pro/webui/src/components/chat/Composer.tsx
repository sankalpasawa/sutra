import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent, ReactElement } from 'react'
import { ATTACHMENT_DEFAULTS, MAX_MESSAGE_CHARS, fileToContentB64, uploadAttachment } from '../../api/chat'
import type { AttachmentRef } from '../../api/chat'
import { IconButton } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { clearDraft, loadDraft, saveDraft } from './draft'

/** Words to start the message box with, from outside the chat ("Ask about it"). Make a NEW object for every ask: one object is applied once (a
 *  box that mounts again does not take it again), and the same words asked twice are two asks. Nothing is sent: the owner reads, finishes and
 *  sends. */
export interface DraftSeed {
  text: string
}
const applied = new WeakSet<DraftSeed>()

/** The longest note an agent's chat takes. */
const MAX_NOTE = 20000

/** The message box: it grows with the words, keeps them per chat until they are sent, takes files (up to the server's limits) and sends with
 *  Enter. While an answer is being written and the box is empty its button stops the answer. Where the words go is the chat's to say. */
export function Composer({
  sid,
  who,
  placeholder,
  seed,
  writable,
  note = false,
  replying,
  onSend,
  onStop,
}: {
  sid?: string
  who: string
  placeholder: string
  seed?: DraftSeed
  /** Undefined while it is not known: the box takes words and keeps them, and Send waits. */
  writable: boolean | undefined
  /** A note to an agent: words only. */
  note?: boolean
  replying: boolean
  onSend: (text: string, files: AttachmentRef[]) => void
  onStop: () => void
}): ReactElement {
  const [text, setText] = useState(() => (sid ? loadDraft(sid) : ''))
  const [files, setFiles] = useState<AttachmentRef[]>([])
  const [error, setError] = useState('')
  const [uploading, setUploading] = useState(false)
  const area = useRef<HTMLTextAreaElement>(null)
  const picker = useRef<HTMLInputElement>(null)

  const loaded = useRef(sid)
  useEffect(() => {
    if (loaded.current === sid) return
    loaded.current = sid
    setText(sid ? loadDraft(sid) : '')
    setFiles([])
    setError('')
  }, [sid])

  // words from outside replace what the box held (a kept draft included), and the cursor waits at the end of them
  const toEnd = useRef(false)
  useEffect(() => {
    if (!seed || applied.has(seed)) return
    applied.add(seed)
    toEnd.current = true
    setText(seed.text)
    if (sid) saveDraft(sid, seed.text)
  }, [seed, sid])

  useEffect(() => {
    const el = area.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = el.scrollHeight > 0 ? `${el.scrollHeight}px` : ''
    if (toEnd.current && seed && text === seed.text && el.value === text) {
      toEnd.current = false
      el.focus()
      el.setSelectionRange(text.length, text.length)
    }
  }, [text, seed, writable]) // the box may not exist yet when the words arrive (the chat is still loading): it takes focus when it does

  if (writable === false) return <p className="ch-read">This chat can be read, not written in.</p>

  const most = note ? MAX_NOTE : MAX_MESSAGE_CHARS
  const tooLong = text.length > most
  const ready = writable === true && text.trim() !== '' && !tooLong && !uploading
  const send = (): void => {
    if (!ready) return
    onSend(text.trim(), files)
    if (sid) clearDraft(sid)
    setText('')
    setFiles([])
  }

  async function add(e: ChangeEvent<HTMLInputElement>): Promise<void> {
    const chosen = Array.from(e.target.files ?? [])
    e.target.value = ''
    if (chosen.length === 0 || !sid) return
    setError('')
    if (files.length + chosen.length > ATTACHMENT_DEFAULTS.max_files) return setError(`Up to ${ATTACHMENT_DEFAULTS.max_files} files.`)
    setUploading(true)
    try {
      for (const file of chosen) {
        if (file.size > ATTACHMENT_DEFAULTS.max_bytes) {
          setError(`${file.name} is over ${ATTACHMENT_DEFAULTS.max_bytes / (1024 * 1024)} MB.`)
          continue
        }
        const ref = await uploadAttachment(sid, file.name, await fileToContentB64(file))
        setFiles((prev) => [...prev, ref])
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That file could not be added.')
    } finally {
      setUploading(false)
    }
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
          onChange={(e) => {
            setText(e.target.value)
            if (sid) saveDraft(sid, e.target.value)
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey) return
            e.preventDefault()
            send()
          }}
        />
        {!note && (
          <>
            <IconButton icon="clip" size={15} label="Add files" disabled={!sid || uploading} onClick={() => picker.current?.click()} />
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
      {(error || tooLong) && (
        <p className="k-t12 k-bad" role="alert">
          {error || `Up to ${most.toLocaleString('en-US')} characters. This one has ${text.length.toLocaleString('en-US')}.`}
        </p>
      )}
    </form>
  )
}
