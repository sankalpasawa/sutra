import { useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import type { StudioPart, TeamState } from '../../api/teamRun'
import { TeamAvatar } from './TeamAvatar'
import { PERSONAS } from './persona'
import { finishedLine, freshlyDone, isRunning, talk, workedWords } from './phase'

const SHOWN = 6
const MOST = 40
const TOAST_MS = 6000

/** "Worked for 12m · 8 steps": the team's own lines, the newest first, six at a time. Above it a polite line says who just finished a
 *  part ("Mira finished hero copy"). */
export function ActivityLog({ state }: { state: TeamState }): ReactElement | null {
  const lines = talk(state)
  const running = isRunning(state)
  const [all, setAll] = useState(false)
  const [toast, setToast] = useState('')
  const seen = useRef<Set<string> | null>(null)

  useEffect(() => {
    const fresh: StudioPart[] = freshlyDone(seen.current, state.parts)
    seen.current = new Set(state.parts.filter((p) => p.st === 'done').map((p) => p.sec))
    if (!fresh.length || !running) return
    setToast(finishedLine(fresh))
    const t = setTimeout(() => setToast(''), TOAST_MS)
    return () => clearTimeout(t)
  }, [state.parts, running])

  const more = lines.length > SHOWN + 1
  const showing = all || !more ? lines.slice(-MOST) : lines.slice(-SHOWN)
  return (
    <section className="team-log" aria-label="What the team did">
      <p className="team-toast" role="status" aria-live="polite">
        {toast}
      </p>
      {lines.length > 0 && (
        <>
          <h3 className="team-log-head">
            <span className={`team-log-ic${running ? ' on' : ''}`} aria-hidden="true">
              {running ? '' : '✓'}
            </span>
            <b>{workedWords(lines, running)}</b>
            <span className="team-count">{`· ${lines.length} step${lines.length === 1 ? '' : 's'}`}</span>
          </h3>
          <ul className="team-talk">
            {[...showing].reverse().map((t, i) => {
              const at = lines.indexOf(t)
              const next = /^(finished|fixed) /.test(t.text) && t.who !== 'asha' ? lines.slice(at + 1).find((y) => y.who && y.who !== 'asha') : undefined
              const to = next && next.who !== t.who ? next.who : ''
              const now = running && i === 0
              return (
                <li key={`${t.id}-${at}`} className={now ? 'now' : ''}>
                  <span className="team-log-ic" aria-hidden="true">
                    {now ? '' : '✓'}
                  </span>
                  {t.who && <TeamAvatar who={t.who} size={22} />}
                  <span className="team-talk-text">
                    <b>{t.by}</b> {to ? t.text.replace(/\.$/, '') : t.text}
                    {to && (
                      <span className="team-hand">
                        {' → '}
                        {PERSONAS[to].name}
                      </span>
                    )}
                  </span>
                  <small className="team-time">{t.t}</small>
                </li>
              )
            })}
          </ul>
          {more && (
            <button type="button" className="team-link" aria-expanded={all} onClick={() => setAll((v) => !v)}>
              {all ? 'Show fewer' : `Show ${Math.min(lines.length, MOST) - SHOWN} earlier steps`}
            </button>
          )}
        </>
      )}
    </section>
  )
}
