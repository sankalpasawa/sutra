import { useEffect, useRef } from 'react'
import type { ReactElement } from 'react'
import { notTaken, pastedFiles, uploadAttachment } from '../../api/attachments'
import type { AttachmentRef } from '../../api/attachments'
import { MAX_MESSAGE_CHARS } from '../../api/chat'
import { MAX_REQUEST_FILES, checkFiles } from '../../api/newProject'
import { emptyBox, useKept } from '../../lib/keptRequest'
import { Button, IconButton } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { FileList } from './FileList'
import type { FileRow } from './FileList'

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
const NONE: readonly never[] = []
/** A file that does not go along: why, in a few words, and the server's sentence when it was the server that refused it. */
interface Refused {
  name: string
  size: number
  why: string
  says?: string
}
/** The box is as high as its words, also the grey ones, by its style (chat.css). A browser that cannot do this gets its height from here. */
const GROWS = typeof CSS !== 'undefined' && CSS.supports?.('field-sizing', 'content')

/** The message box: it grows with the words, keeps them and their files per chat until they are sent, takes files (chosen or pasted) and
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
  const [files, setFiles] = useKept<readonly AttachmentRef[]>(sid, 'refs', NONE)
  /** On their way to the server. One that is taken out meanwhile is not put in when it is stored. */
  const [coming, setComing] = useKept<readonly { file: File; out: boolean }[]>(sid, 'coming', NONE)
  const [refused, setRefused] = useKept<readonly Refused[]>(sid, 'refused', NONE)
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

  const uploading = coming.length > 0
  const most = note ? MAX_NOTE : MAX_MESSAGE_CHARS
  const tooLong = text.length > most
  const ready = known && text.trim() !== '' && !tooLong && !uploading
  const said = refused.flatMap((f) => f.says ?? []).join(' ') || notTaken(refused.map((f) => f.name))
  const send = (to = onSend): void => {
    if (!ready) return
    to(text.trim(), files)
    emptyBox(sid)
  }

  /** Those that can go are stored at once, the others stay in the list in red with the reason. */
  async function add(chosen: File[]): Promise<void> {
    if (chosen.length === 0) return
    const problems = checkFiles([...files, ...coming.map((c) => c.file), ...chosen], MAX_REQUEST_FILES).slice(files.length + coming.length)
    const good = chosen.filter((_, i) => !problems[i]).map((file) => ({ file, out: false }))
    setRefused((now) => [...now, ...chosen.flatMap((f, i) => (problems[i] ? [{ name: f.name, size: f.size, why: problems[i] }] : []))])
    setComing((now) => [...now, ...good])
    for (const one of good) {
      const { file } = one
      if (one.out) continue
      try {
        const ref = await uploadAttachment(`/api/chats/${encodeURIComponent(sid)}/attachments`, file)
        if (!one.out) setFiles((now) => (now.some((f) => f.id === ref.id) ? now : [...now, ref])) // the same file chosen twice goes once
      } catch (err) {
        if (!one.out) setRefused((now) => [...now, { name: file.name, size: file.size, why: 'not stored', says: err instanceof Error ? err.message : undefined }])
      }
      setComing((now) => now.filter((c) => c !== one))
    }
  }

  const stored = (f: AttachmentRef): FileRow => ({
    size: f.size,
    row: (
      <li key={f.id} title={f.name}>
        <Icon name="file" size={13} />
        <span className="k-ell">{f.name}</span>
        <IconButton icon="x" small size={12} label={`Remove ${f.name}`} onClick={() => setFiles((prev) => prev.filter((x) => x.id !== f.id))} />
      </li>
    ),
  })
  const not = (f: Refused, i: number): FileRow => ({
    size: f.size,
    bad: true,
    row: (
      <li key={`${f.name}-${i}`} className="bad" title={f.name}>
        <Icon name="file" size={13} />
        <span className="k-ell">{f.name}</span>
        <span className="k-m">{f.why}</span>
        <IconButton icon="x" small size={12} label={`Remove ${f.name}`} onClick={() => setRefused((prev) => prev.filter((x) => x !== f))} />
      </li>
    ),
  })
  const takeAllOut = (): void => {
    coming.forEach((c) => (c.out = true))
    setComing(NONE)
    setFiles(NONE)
    setRefused(NONE)
    area.current?.focus() // the button that was pressed goes away
  }

  return (
    <form
      className="ch-box"
      onSubmit={(e) => {
        e.preventDefault()
        send()
      }}
      onPaste={(e) => {
        const pasted = note ? [] : pastedFiles(e.clipboardData)
        if (pasted.length === 0) return
        e.preventDefault()
        void add(pasted)
      }}
    >
      <FileList className="ch-files" files={[...files.map(stored), ...refused.map(not)]} onClear={takeAllOut} />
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
            <input
              ref={picker}
              type="file"
              multiple
              hidden
              aria-hidden="true"
              onChange={(e) => {
                void add(Array.from(e.target.files ?? []))
                e.target.value = '' // the same file can be chosen again
              }}
            />
          </>
        )}
        {replying && text.trim() === '' ? (
          <button type="button" className="iconbtn ch-send ch-stop" aria-label="Stop the answer" title="Stop the answer" onClick={onStop}>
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
      {(said || tooLong) && (
        <p className="k-t12 k-bad" role="alert">
          {said || `Up to ${most.toLocaleString('en-US')} characters. This one has ${text.length.toLocaleString('en-US')}.`}
        </p>
      )}
    </form>
  )
}
