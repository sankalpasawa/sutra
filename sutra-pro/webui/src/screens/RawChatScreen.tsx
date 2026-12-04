import '../styles/rawchat.css'
import type { ReactElement, ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Icon } from '../components/ui/Icon'
import { useRawChat } from '../hooks/useRawChat'
import type { RawChat } from '../hooks/useRawChat'
import {
  countMatches,
  faceInitials,
  fmtChars,
  markParts,
  metaBits,
} from '../api/rawchat'
import type { LiveAgent, Person, RawCall, RawCallFull } from '../api/rawchat'

/** Raw AI chat (route /raw) — the debugger for a team's run: every AI call as a row (who, step,
 *  model, cost), and the one you pick rendered as a chat (SYSTEM folded, PROMPT, RAW REPLY, each
 *  copyable), with a run picker and the live tail of the agents writing right now. Reads the
 *  engine's own routes (GET /api/calls, /api/call, /api/agent-live, /api/runlist); in the served
 *  app it never shows sample data. */
export function RawChatScreen(): ReactElement {
  const rc = useRawChat()
  const [draft, setDraft] = useState(rc.q)

  // debounce the search box into the hook (server-side filtering), like the old debugger
  useEffect(() => {
    const id = setTimeout(() => rc.setQuery(draft.trim()), 250)
    return () => clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft])

  const picked = rc.selection !== null

  return (
    <div className="rc">
      <div className="topbar rc-top">
        <div>
          <h1 className="bric">Raw AI chat</h1>
          <div className="sub">
            Every call your agents made to the model, exactly as it was sent and answered — the debugger for one run.
          </div>
        </div>
        <div className="rc-controls">
          <label className="rc-field">
            <span className="rc-field-label">Team</span>
            <select value={rc.dept} onChange={(e) => rc.setDept(e.target.value)} aria-label="Team" disabled={rc.depts.length === 0}>
              {rc.depts.length === 0 && <option value="">No team</option>}
              {rc.depts.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </label>
          <label className="rc-field">
            <span className="rc-field-label">Run</span>
            <select value={rc.run} onChange={(e) => rc.setRun(e.target.value)} aria-label="Run" disabled={!rc.dept}>
              <option value="">Current run</option>
              {rc.runs.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.title}
                  {r.status === 'running' ? ' (running)' : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="rc-field rc-search">
            <span className="rc-field-label">Search</span>
            <span className="rc-search-wrap">
              <Icon name="search" size={15} />
              <input
                type="search"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Search prompts and replies"
                aria-label="Search prompts and replies"
              />
            </span>
          </label>
          {rc.live && (
            <span className="rc-livetag" role="status">
              <span className="rc-livedot" aria-hidden="true" />
              live
            </span>
          )}
        </div>
      </div>

      {rc.deptsError && (
        <div className="rc-alert" role="alert">
          {rc.deptsError}
        </div>
      )}

      {!rc.dept && rc.depts.length === 0 && !rc.deptsError ? (
        <EmptyAll />
      ) : (
        <div className={`rc-body${picked ? ' rc-picked' : ''}`}>
          <CallListPane rc={rc} />
          <TranscriptPane rc={rc} />
        </div>
      )}
    </div>
  )
}

function EmptyAll(): ReactElement {
  return (
    <div className="rc-state">
      <h2 className="bric">No team yet</h2>
      <p>Once a team has run, every AI call it made shows up here to inspect.</p>
    </div>
  )
}

// ---------------------------------------------------------------- faces and bits

function Face({ person }: { person: Person }): ReactElement {
  return (
    <span className="rc-face" style={{ ['--rc-c' as string]: `var(${person.color})` }} aria-hidden="true">
      {faceInitials(person.name)}
    </span>
  )
}

function Marked({ text, needle }: { text: string; needle: string }): ReactElement {
  return (
    <>
      {markParts(text, needle).map((p, i) => (p.mark ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>))}
    </>
  )
}

// ---------------------------------------------------------------- the call list

function CallListPane({ rc }: { rc: RawChat }): ReactElement {
  const countText = rc.q ? `${rc.matched} of ${rc.total} calls` : `${rc.total} call${rc.total === 1 ? '' : 's'}`
  return (
    <nav className="rc-list" aria-label="AI calls">
      <div className="rc-list-head">
        <span className="rc-count" aria-live="polite">
          {rc.listStatus === 'ready' ? countText : ''}
        </span>
      </div>

      {rc.listStatus === 'ready' && rc.listError && (
        <div className="rc-alert" role="alert">
          <span>{rc.listError}</span>
          <button type="button" className="btn ghost" onClick={rc.reload}>
            Reload
          </button>
        </div>
      )}

      {rc.listStatus === 'loading' ? (
        <div className="rc-skel" role="status" aria-busy="true" aria-label="Loading the calls">
          {Array.from({ length: 6 }, (_, i) => (
            <div className="rc-skel-row" key={i} />
          ))}
        </div>
      ) : rc.listStatus === 'error' ? (
        <div className="rc-state" role="alert">
          <p>{rc.listError}</p>
          <button type="button" className="btn" onClick={rc.reload}>
            Try again
          </button>
        </div>
      ) : (
        <div className="rc-rows">
          {rc.agents.map((a) => (
            <LiveRow key={`live:${a.name}`} agent={a} selected={rc.selection === `live:${a.name}`} onPick={() => rc.selectLive(a.name)} />
          ))}
          {rc.calls.map((c) => (
            <CallRow key={c.idText} call={c} selected={rc.selection === c.id} onPick={() => c.id !== null && rc.selectCall(c.id)} />
          ))}
          {rc.calls.length === 0 && rc.agents.length === 0 && (
            <p className="rc-empty">{rc.q ? 'No call holds that text.' : 'No AI calls in this run yet.'}</p>
          )}
          {rc.canLoadMore && (
            <button type="button" className="btn ghost rc-more" onClick={rc.loadMore} disabled={rc.loadingMore}>
              {rc.loadingMore ? 'Loading…' : `Show more (${rc.matched - rc.calls.length} left)`}
            </button>
          )}
        </div>
      )}
    </nav>
  )
}

function CallRow({ call, selected, onPick }: { call: RawCall; selected: boolean; onPick: () => void }): ReactElement {
  return (
    <button type="button" className={`rc-row${selected ? ' on' : ''}`} aria-pressed={selected} onClick={onPick}>
      <Face person={call.person} />
      <span className="rc-rowmain">
        <span className="rc-rowtop">
          <b>{call.person.name}</b>
          {call.person.role && call.person.role !== call.person.name && <i>{call.person.role}</i>}
          <span className="rc-num">#{call.idText}</span>
          {call.t && <time>{call.t}</time>}
        </span>
        <span className="rc-rowmeta">{metaBits(call).join(' · ')}</span>
        <span className="rc-prev">{call.promptPreview || call.replyPreview || ''}</span>
      </span>
    </button>
  )
}

function LiveRow({ agent, selected, onPick }: { agent: LiveAgent; selected: boolean; onPick: () => void }): ReactElement {
  const meta = [agent.tool ? `tool ${agent.tool}` : '', fmtChars(agent.text.length)].filter(Boolean).join(' · ')
  return (
    <button type="button" className={`rc-row rc-liverow${selected ? ' on' : ''}`} aria-pressed={selected} onClick={onPick}>
      <Face person={agent.person} />
      <span className="rc-rowmain">
        <span className="rc-rowtop">
          <b>{agent.person.name}</b>
          <span className="rc-livechip">writing now</span>
        </span>
        <span className="rc-rowmeta">{meta}</span>
        <span className="rc-prev">{agent.text.slice(-140)}</span>
      </span>
    </button>
  )
}

// ---------------------------------------------------------------- the transcript

function TranscriptPane({ rc }: { rc: RawChat }): ReactElement {
  const liveName = typeof rc.selection === 'string' && rc.selection.startsWith('live:') ? rc.selection.slice(5) : ''
  const liveAgent = liveName ? rc.agents.find((a) => a.name === liveName) ?? null : null

  let body: ReactNode
  if (rc.selection === null) {
    body = <p className="rc-empty rc-hint">Pick a call on the left to see the exact text the AI was sent and what it answered.</p>
  } else if (liveName) {
    body = liveAgent ? (
      <LiveTranscript agent={liveAgent} needle={rc.q} />
    ) : (
      <p className="rc-empty">That agent has finished. Pick a call to read what it wrote.</p>
    )
  } else if (rc.recStatus === 'loading') {
    body = (
      <div className="rc-skel" role="status" aria-busy="true" aria-label="Loading the call">
        {Array.from({ length: 4 }, (_, i) => (
          <div className="rc-skel-block" key={i} />
        ))}
      </div>
    )
  } else if (rc.recStatus === 'error') {
    body = <p className="rc-empty" role="alert">{rc.recError}</p>
  } else if (rc.rec) {
    body = <Transcript rec={rc.rec} needle={rc.q} />
  } else {
    body = <p className="rc-empty">Nothing to show.</p>
  }

  return (
    <article className="rc-chat" tabIndex={-1} aria-label="The picked call">
      <button type="button" className="btn ghost rc-back" onClick={rc.clearSelection}>
        ← All calls
      </button>
      {body}
    </article>
  )
}

function CopyButton({ label, value }: { label: string; value: string }): ReactElement {
  const [said, setSaid] = useState<'' | 'ok' | 'fail'>('')
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  const copy = (): void => {
    const done = (ok: boolean): void => {
      setSaid(ok ? 'ok' : 'fail')
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => setSaid(''), 1400)
    }
    try {
      navigator.clipboard.writeText(value).then(() => done(true), () => done(false))
    } catch {
      done(false)
    }
  }
  return (
    <button type="button" className="rc-copy" onClick={copy} aria-label={`Copy the ${label.toLowerCase()}`}>
      {said === 'ok' ? 'Copied' : said === 'fail' ? 'Copy failed' : 'Copy'}
    </button>
  )
}

function Turn({
  kind,
  label,
  text,
  needle,
  collapsible,
  open,
}: {
  kind: string
  label: string
  text: string
  needle: string
  collapsible?: boolean
  open?: boolean
}): ReactElement {
  const head = (
    <>
      <span className="rc-label">{label}</span>
      <span className="rc-size">{fmtChars(text.length)}</span>
      <CopyButton label={label} value={text} />
    </>
  )
  const pre = (
    <pre className="rc-pre">
      <Marked text={text} needle={needle} />
    </pre>
  )
  if (collapsible) {
    return (
      <details className={`rc-turn rc-${kind}`} open={open}>
        <summary>{head}</summary>
        {pre}
      </details>
    )
  }
  return (
    <section className={`rc-turn rc-${kind}`}>
      <header>{head}</header>
      {pre}
    </section>
  )
}

function Transcript({ rec, needle }: { rec: RawCallFull; needle: string }): ReactElement {
  const bits = [...metaBits(rec)]
  if (rec.provider) bits.push(rec.provider)
  if (rec.seconds !== null) bits.push(`${rec.seconds} s`)
  if (rec.t) bits.push(rec.t)
  if (rec.atom) bits.push(`part ${rec.atom}`)
  const hits = countMatches(rec.system, needle) + countMatches(rec.prompt, needle) + countMatches(rec.raw, needle)
  return (
    <>
      <header className="rc-head">
        <Face person={rec.person} />
        <span className="rc-headmain">
          <b>{rec.person.name}</b>
          <span className="rc-headsub">
            call #{rec.idText}
            {rec.person.role && rec.person.role !== rec.person.name ? ` · ${rec.person.role}` : ''}
          </span>
          <span className="rc-headmeta">{bits.join(' · ')}</span>
        </span>
        {needle.trim() && (
          <span className="rc-hits" role="status">
            {hits} match{hits === 1 ? '' : 'es'}
          </span>
        )}
      </header>
      <Turn kind="system" label="SYSTEM PROMPT" text={rec.system} needle={needle} collapsible open={countMatches(rec.system, needle) > 0} />
      <Turn kind="prompt" label="PROMPT" text={rec.prompt} needle={needle} />
      <Turn kind="raw" label="RAW REPLY" text={rec.raw} needle={needle} />
      {rec.parsed && (
        <details className="rc-turn rc-system">
          <summary>
            <span className="rc-label">PARSED REPLY</span>
          </summary>
          <pre className="rc-pre">{rec.parsed}</pre>
        </details>
      )}
      {rec.reason && (
        <p className="rc-reason">
          <span className="rc-label">REASON</span> {rec.reason}
        </p>
      )}
    </>
  )
}

function LiveTranscript({ agent, needle }: { agent: LiveAgent; needle: string }): ReactElement {
  const sub = [agent.call ? `call ${agent.call}` : '', agent.tool ? `tool ${agent.tool}` : ''].filter(Boolean).join(' · ')
  return (
    <>
      <header className="rc-head">
        <Face person={agent.person} />
        <span className="rc-headmain">
          <b>{agent.person.name}</b>
          <span className="rc-headsub">writing now{sub ? ` · ${sub}` : ''}</span>
        </span>
        <span className="rc-livetag">
          <span className="rc-livedot" aria-hidden="true" />
          live
        </span>
      </header>
      <Turn kind="raw" label="REPLY SO FAR" text={agent.text} needle={needle} />
    </>
  )
}
