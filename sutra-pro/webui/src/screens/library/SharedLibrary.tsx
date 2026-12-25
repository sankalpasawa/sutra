import type { ReactElement } from 'react'
import { useEffect, useRef, useState } from 'react'
import { checkShare, sendShare, sentLine, SHARE_KIND_WORDS, statusLine, syncDue } from '../../api/sharedLibrary'
import type { ShareRef, ShareResult, ShareSeen } from '../../api/sharedLibrary'
import { useSharedLibrary } from '../../hooks/useSharedLibrary'

/** The Shared library line (D501): synced-when + the counts, with a Sync button. Nothing shows when
 *  no shared library is set (`connected` false and no error) — exactly as the old page did. Opening the page syncs once by itself when
 *  the last sync failed or is over ten minutes old (D883): the app syncs at its start only, so its last word could be hours old. */
export function SharedLibraryBar({ dept }: { dept: string }): ReactElement | null {
  const shared = useSharedLibrary(dept)
  const { sync } = shared
  const due = shared.status === 'ready' && syncDue(shared.data, Date.now())
  const asked = useRef(false) // once per opening: a sync that fails again is not tried in a loop
  useEffect(() => {
    if (!due || asked.current) return
    asked.current = true
    void sync()
  }, [due, sync])
  if (shared.status === 'loading') {
    return (
      <div className="sl-bar" role="status">
        <span className="sl-name">Shared library</span>
        <span className="sl-words">checking…</span>
      </div>
    )
  }
  if (shared.status === 'error') return null
  const s = shared.data
  if (!s.connected && !s.error) return null // no shared library set: nothing shows

  const sent = sentLine(s)
  const last = s.sent[s.sent.length - 1]
  const pr = s.afterRun && last?.ok && last.pr ? safeGithub(last.pr) : ''
  return (
    <>
      <div className="sl-bar" role={s.error ? 'status' : undefined}>
        <span className="sl-name">Shared library</span>
        <span className="sl-words">{statusLine(s)}</span>
        {s.connected && (
          <button type="button" className="btn ghost sl-sync" onClick={() => void shared.sync()} disabled={shared.syncing}>
            {shared.syncing ? 'Syncing…' : 'Sync'}
          </button>
        )}
      </div>
      {sent && (
        <p className="sl-note sl-sent">
          {sent}
          {pr && (
            <>
              {' '}
              <a href={pr} target="_blank" rel="noreferrer">
                Open the pull request
              </a>
            </>
          )}
        </p>
      )}
    </>
  )
}

type Phase =
  | { kind: 'loading' }
  | { kind: 'seen'; seen: ShareSeen }
  | { kind: 'sending'; seen: ShareSeen }
  | { kind: 'done'; result: ShareResult }
  | { kind: 'failed'; words: string }

/** Share one library item to the shared repository (D501): first show what would be sent and the
 *  cleaning check's findings (POST /share/check — nothing leaves this computer), then, only when it
 *  passes, open a pull request with the owner's own GitHub login (POST /share with that digest).
 *  Nothing is merged from here. */
export function ShareBox({ dept, refItem, onClose }: { dept: string; refItem: ShareRef; onClose: () => void }): ReactElement {
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' })

  // the check (nothing leaves this computer) runs once when the box opens
  useEffect(() => {
    let alive = true
    setPhase({ kind: 'loading' })
    checkShare(dept, refItem)
      .then((seen) => {
        if (alive) setPhase({ kind: 'seen', seen })
      })
      .catch(() => {
        if (alive) setPhase({ kind: 'failed', words: 'The app is not responding.' })
      })
    return () => {
      alive = false
    }
    // refItem is a fresh object each render; key the box by its identity in the caller instead
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dept])

  const send = (seen: ShareSeen): void => {
    setPhase({ kind: 'sending', seen })
    sendShare(dept, refItem, seen.digest)
      .then((got) => {
        if (got.ok) setPhase({ kind: 'done', result: got })
        else setPhase({ kind: 'seen', seen: got.seen.name ? got.seen : { ...seen, ok: false, refusal: got.refusal } })
      })
      .catch(() => setPhase({ kind: 'failed', words: 'The app is not responding.' }))
  }

  return (
    <div className="sharebox" role="group" aria-label="Share">
      {phase.kind === 'loading' && <p className="sl-note" role="status">Checking what would be shared…</p>}
      {phase.kind === 'failed' && (
        <>
          <p className="sl-note" role="alert">{phase.words}</p>
          <button type="button" className="btn ghost" onClick={onClose}>Close</button>
        </>
      )}
      {phase.kind === 'done' && (
        <>
          <div className="share-what">
            {phase.result.pr ? (
              <p>
                The pull request is open:{' '}
                <a href={safeGithub(phase.result.pr)} target="_blank" rel="noopener noreferrer">
                  {phase.result.pr}
                </a>
              </p>
            ) : (
              <p>{phase.result.note || 'The branch was pushed.'}</p>
            )}
            <p>Nothing is added to the shared library until the pull request is reviewed and merged.</p>
          </div>
          <button type="button" className="btn ghost" onClick={onClose}>Close</button>
        </>
      )}
      {(phase.kind === 'seen' || phase.kind === 'sending') && <Seen seen={phase.seen} sending={phase.kind === 'sending'} onSend={send} onClose={onClose} />}
    </div>
  )
}

function Seen({
  seen,
  sending,
  onSend,
  onClose,
}: {
  seen: ShareSeen
  sending: boolean
  onSend: (seen: ShareSeen) => void
  onClose: () => void
}): ReactElement {
  return (
    <>
      <div className="share-what">
        {seen.name && (
          <p>
            <b>{seen.name}</b>
            {seen.version != null && ` v${seen.version}`}
            {SHARE_KIND_WORDS[seen.kind] && <span className="sl-kind"> {SHARE_KIND_WORDS[seen.kind]}</span>}
          </p>
        )}
        {seen.files.length > 0 && (
          <>
            <h5>Files</h5>
            <ul>
              {seen.files.map((f) => (
                <li key={f.path}>
                  <span className="mono">{f.path}</span>
                  {f.bytes != null && <span className="sl-dim"> {f.bytes} bytes</span>}
                </li>
              ))}
            </ul>
          </>
        )}
        {seen.leftOut.length > 0 && (
          <>
            <h5>Left on this computer</h5>
            <ul>
              {seen.leftOut.map((x) => (
                <li key={x}>
                  <span className="mono">{x}</span>
                </li>
              ))}
            </ul>
          </>
        )}
        {seen.findings.length > 0 && (
          <>
            <h5>The cleaning check found</h5>
            <ul>
              {seen.findings.map((f, i) => (
                <li key={i}>
                  {f.file ? <span className="mono">{f.file}</span> : 'the item'}
                  {f.line != null && `, line ${f.line}`}: {f.words}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      {seen.ok ? (
        <p>Nothing is added to the shared library until the pull request is reviewed and merged.</p>
      ) : (
        seen.findings.length === 0 && seen.refusal && (
          <p className="sl-note" role="alert">{seen.refusal}</p>
        )
      )}
      <div className="share-acts">
        {seen.ok && (
          <button type="button" className="btn primary" onClick={() => onSend(seen)} disabled={sending}>
            {sending ? 'Sending…' : 'Open a pull request'}
          </button>
        )}
        <button type="button" className="btn ghost" onClick={onClose}>
          {seen.ok ? 'Cancel' : 'Close'}
        </button>
      </div>
    </>
  )
}

/** A link is only followed when it is a plain github.com URL (shared_library.js `safeUrl`). */
function safeGithub(url: string): string {
  return /^https:\/\/github\.com\/[A-Za-z0-9_./-]+$/.test(url) ? url : ''
}
