/** Composer.tsx — the growing message box: per-chat draft persistence, a Tell-the-team / Ask-the-model
 *  toggle (with Ask vs Do), attachments (up to the server's limit, uploaded to the store), and a Send /
 *  Stop control. Migration of chat_composer.js + chat_draft.js + the attachment parts of chat_search.js.
 */
import type { ChangeEvent, KeyboardEvent, ReactElement } from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../ui/Icon'
import { ATTACHMENT_DEFAULTS, MAX_MESSAGE_CHARS, fileToContentB64, uploadAttachment } from '../../api/chat'
import type { AttachmentRef } from '../../api/chat'
import { clearDraft, loadDraft, loadMode, saveDraft, saveMode } from './draft'
import type { ComposerMode } from './draft'

const MAX_PX = 200

function grow(el: HTMLTextAreaElement | null): void {
  if (!el) return
  el.style.height = 'auto'
  const want = Math.min(el.scrollHeight, MAX_PX)
  el.style.height = want > 0 ? `${want}px` : ''
  el.style.overflowY = el.scrollHeight > MAX_PX ? 'auto' : 'hidden'
}

/** Words to start the message box with, from outside the chat (the team page's "Ask for a change"). Make a NEW object for every ask: one
 *  object is applied once (a box that mounts again does not take it again), and the same words asked twice are two asks. Nothing is sent:
 *  the owner reads, finishes and sends. */
export interface DraftSeed {
  text: string
}
const applied = new WeakSet<DraftSeed>()

export interface ComposerProps {
  sid?: string
  seed?: DraftSeed
  who: string
  canSend: boolean
  canAskModel: boolean
  /** which side of the mode bar a chat with no stored choice opens on. The org chat passes 'team'
   *  ("Tell the team"), as the old Home composer did (home.js:557 `mode: "team"`); left out, a chat
   *  that can ask the model opens on 'direct' as before. */
  defaultMode?: ComposerMode
  /** the box's hint, when the caller's is better than the one the mode gives (the team page's follows the run). */
  placeholder?: string
  isAgentChat: boolean
  /** D698: the team's run is working: the message goes to the team's run (POST /messages), where Asha (Identity) answers it at once and every agent reads it from its next step. No mode choice. */
  teamWorking?: boolean
  replying: boolean
  onSendTeam: (text: string) => void
  onAskModel: (text: string, opts: { ask: boolean; attachments: string[]; names: string[] }) => void
  onSteer: (text: string) => void
  onStop: () => void
}

export function Composer(props: ComposerProps): ReactElement {
  const { sid, seed, who, canSend, canAskModel, defaultMode, placeholder: given, isAgentChat, teamWorking = false, replying, onSendTeam, onAskModel, onSteer, onStop } = props
  const opening = defaultMode ?? (canAskModel ? 'direct' : 'team')
  const [text, setText] = useState<string>(() => (sid ? loadDraft(sid) : ''))
  const [mode, setMode] = useState<ComposerMode>(() => {
    if (isAgentChat) return 'team'
    const saved = sid ? loadMode(sid) : ''
    return saved || opening
  })
  const [ask, setAsk] = useState(false)
  const [files, setFiles] = useState<AttachmentRef[]>([])
  const [fileError, setFileError] = useState<string | undefined>(undefined)
  const [uploading, setUploading] = useState(false)
  const areaRef = useRef<HTMLTextAreaElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  // load the draft when the chat changes (not when only the default mode does: that must not wipe words already in the box)
  useEffect(() => {
    setText(sid ? loadDraft(sid) : '')
    setFiles([])
    setFileError(undefined)
  }, [sid, isAgentChat])
  // load the mode when the chat changes, or when the chat's default mode does (the model's answer on whether it can be asked arrives late)
  useEffect(() => {
    if (!isAgentChat) {
      const saved = sid ? loadMode(sid) : ''
      setMode(saved || opening)
    }
  }, [sid, isAgentChat, opening])

  // a seed from outside: its words replace the box's (a draft kept for the chat included), and the cursor waits at the end of them
  const focusEnd = useRef(false)
  useEffect(() => {
    if (!seed || applied.has(seed)) return
    applied.add(seed)
    focusEnd.current = true
    setText(seed.text)
    if (sid) saveDraft(sid, seed.text)
  }, [seed, sid])

  useEffect(() => {
    grow(areaRef.current)
    const el = areaRef.current
    if (focusEnd.current && el && seed && text === seed.text && el.value === text) {
      focusEnd.current = false
      el.focus()
      el.setSelectionRange(text.length, text.length)
    }
  }, [text, seed, canSend, isAgentChat]) // the box may not exist yet when the words arrive (the chat is still loading): it takes focus when it does

  const maxChars = isAgentChat ? 20000 : MAX_MESSAGE_CHARS
  const tooLong = text.length > maxChars
  const canSubmit = text.trim().length > 0 && !tooLong && (isAgentChat || canSend) && !uploading

  const effectiveMode: ComposerMode | 'steer' = isAgentChat ? 'steer' : teamWorking ? 'team' : mode
  const placeholder = useMemo(() => {
    if (given) return given
    if (isAgentChat) return `Note to ${who}…`
    if (effectiveMode === 'direct') return ask ? `Ask ${who} a question…` : `Ask ${who} to do something…`
    return `Tell the team…`
  }, [given, isAgentChat, effectiveMode, ask, who])

  function submit(): void {
    const body = text.trim()
    if (!body || !canSubmit) return
    if (isAgentChat) {
      onSteer(body)
    } else if (effectiveMode === 'direct') {
      onAskModel(body, { ask, attachments: files.map((f) => f.id), names: files.map((f) => f.name) })
    } else {
      onSendTeam(body)
    }
    if (sid) clearDraft(sid)
    setText('')
    setFiles([])
  }

  function onKey(e: KeyboardEvent<HTMLTextAreaElement>): void {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      submit()
    }
  }

  function onText(e: ChangeEvent<HTMLTextAreaElement>): void {
    const v = e.target.value
    setText(v)
    if (sid) saveDraft(sid, v)
  }

  function pickMode(next: ComposerMode): void {
    setMode(next)
    if (sid) saveMode(sid, next)
  }

  async function onFiles(e: ChangeEvent<HTMLInputElement>): Promise<void> {
    const chosen = Array.from(e.target.files ?? [])
    e.target.value = ''
    if (chosen.length === 0 || !sid) return
    setFileError(undefined)
    if (files.length + chosen.length > ATTACHMENT_DEFAULTS.max_files) {
      setFileError(`Up to ${ATTACHMENT_DEFAULTS.max_files} files.`)
      return
    }
    setUploading(true)
    try {
      for (const file of chosen) {
        if (file.size > ATTACHMENT_DEFAULTS.max_bytes) {
          setFileError(`${file.name} is over ${ATTACHMENT_DEFAULTS.max_bytes / (1024 * 1024)} MB.`)
          continue
        }
        const b64 = await fileToContentB64(file)
        const ref = await uploadAttachment(sid, file.name, b64)
        setFiles((prev) => (prev.length < ATTACHMENT_DEFAULTS.max_files ? [...prev, ref] : prev))
      }
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'That file could not be attached.')
    } finally {
      setUploading(false)
    }
  }

  if (!isAgentChat && !canSend) {
    return (
      <div className="lc-readonly" role="note">
        This chat is read-only.
      </div>
    )
  }

  return (
    <form
      className="lc-composer"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      {!isAgentChat && canAskModel && !teamWorking && (
        <div className="lc-modebar" role="group" aria-label="Where this message goes">
          <button type="button" className={`lc-seg${mode === 'direct' ? ' on' : ''}`} aria-pressed={mode === 'direct'} onClick={() => pickMode('direct')}>
            Ask the model
          </button>
          <button type="button" className={`lc-seg${mode === 'team' ? ' on' : ''}`} aria-pressed={mode === 'team'} onClick={() => pickMode('team')}>
            Tell the team
          </button>
          {mode === 'direct' && (
            <label className="lc-askdo" title="Ask: answer only. Do: it may act.">
              <input type="checkbox" checked={ask} onChange={(e) => setAsk(e.target.checked)} />
              Ask only
            </label>
          )}
        </div>
      )}

      {files.length > 0 && (
        <ul className="lc-chips" aria-label="Attachments">
          {files.map((f) => (
            <li key={f.id} className="lc-chip">
              <Icon name="file" size={13} />
              <span className="lc-chip-name">{f.name}</span>
              <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles((prev) => prev.filter((x) => x.id !== f.id))}>
                <Icon name="close" size={12} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {fileError && (
        <div className="lc-filenote" role="alert">
          {fileError}
        </div>
      )}

      <div className="lc-inputrow">
        {!isAgentChat && effectiveMode === 'direct' && (
          <>
            <button type="button" className="iconbtn lc-attach" aria-label="Attach files" disabled={!sid || uploading} onClick={() => fileRef.current?.click()}>
              <Icon name="attach" size={16} />
            </button>
            <input ref={fileRef} type="file" multiple hidden onChange={(e) => void onFiles(e)} aria-hidden="true" />
          </>
        )}
        <textarea
          ref={areaRef}
          className="lc-area"
          rows={1}
          value={text}
          onChange={onText}
          onKeyDown={onKey}
          placeholder={placeholder}
          aria-label={isAgentChat ? `Note to ${who}` : `Message ${who}`}
        />
        {replying && effectiveMode === 'direct' ? (
          <button type="button" className="lc-stop" aria-label="Stop the reply" onClick={onStop}>
            <span className="lc-stopdot" aria-hidden="true" />
          </button>
        ) : (
          <button type="submit" className="lc-send" aria-label="Send" disabled={!canSubmit}>
            <Icon name="send" size={16} />
          </button>
        )}
      </div>
      {tooLong && (
        <div className="lc-filenote" role="alert">
          Up to {maxChars} characters; this one has {text.length}.
        </div>
      )}
    </form>
  )
}
