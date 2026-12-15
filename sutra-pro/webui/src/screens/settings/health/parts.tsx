import type { ReactElement, ReactNode } from 'react'
import { useState } from 'react'
import type { FindingKind, Life, Tone, Verify } from '../../../api/diagnostics'

/** Small pieces shared by System overview and Agent diagnostics (D683). Nothing here reads or writes anything. */

export const NOT_RECORDED = 'Not recorded'

/** `2026-12-08 12:34Z` — the form the prototype and the run records use; a missing time says so. */
export function fmtDate(iso: string | null): string {
  if (!iso) return NOT_RECORDED
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(iso)
  return m ? `${m[1]} ${m[2]}Z` : iso
}

export function fmtTime(iso: string | null): string {
  if (!iso) return '—'
  const m = /T(\d{2}:\d{2}:\d{2})/.exec(iso)
  return m ? m[1] : iso
}

export function fmtDur(s: number | null): string {
  if (s == null) return '—'
  const t = Math.round(s)
  if (t < 60) return `${t}s`
  const h = Math.floor(t / 3600)
  const m = Math.floor((t % 3600) / 60)
  return h ? `${h}h ${m}m` : `${m}m ${t % 60}s`
}

export const fmtN = (n: number | null): string => (n == null ? '—' : Math.round(n).toLocaleString('en-US'))
export const fmtK = (n: number | null): string =>
  n == null ? '—' : n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(Math.round(n))
export const fmtUsd = (n: number | null, digits = 2): string => (n == null ? '—' : `$${n.toFixed(digits)}`)

export function Badge({ tone, children, title }: { tone: Tone | 'violet'; children: ReactNode; title?: string }): ReactElement {
  return (
    <span className={`status-badge sb-${tone}`} title={title}>
      {children}
    </span>
  )
}

const KIND: Record<FindingKind, [Tone, string]> = { confirmed: ['bad', 'Confirmed'], recovered: ['ok', 'Recovered'], unknown: ['warn', 'Unknown'] }

/** Confirmed (the record shows it), Recovered (it went wrong and was put right) or Unknown (the record cannot settle it). */
export function KindBadge({ kind }: { kind: FindingKind }): ReactElement {
  return <Badge tone={KIND[kind][0]}>{KIND[kind][1]}</Badge>
}

/** The plain status of an issue in System overview, toned by what kind of finding it is. */
export function IssueBadge({ kind, label }: { kind: FindingKind; label: string }): ReactElement {
  const tone: Tone = label === 'Run stopped' ? 'info' : kind === 'recovered' ? 'ok' : 'warn'
  return <Badge tone={tone}>{label || KIND[kind][1]}</Badge>
}

export const VERIFY: Record<Verify, [Tone, string]> = {
  verified: ['ok', 'Verified'],
  deviation: ['bad', 'Deviation'],
  evidence: ['warn', 'Could not confirm'],
  na: ['neutral', 'Not applicable'],
  notreached: ['neutral', 'Not reached'],
}

export function VerifyBadge({ v }: { v: Verify }): ReactElement {
  return <Badge tone={VERIFY[v][0]}>{VERIFY[v][1]}</Badge>
}

export const LIFE_MARK: Record<Life, string> = { ok: '✓', warn: '~', bad: '✗', miss: '?', na: '—' }
export const LIFE_WORD: Record<Life, string> = { ok: 'recorded', warn: 'partly', bad: 'no', miss: 'no record either way', na: 'not applicable' }

export function LifeCell({ v, what }: { v: Life; what: string }): ReactElement {
  return (
    <span className={`cover cover-${v}`} title={`${what}: ${LIFE_WORD[v]}`} aria-label={`${what}: ${LIFE_WORD[v]}`}>
      {LIFE_MARK[v]}
    </span>
  )
}

/** A folded section that draws its body only once it has been opened (a run can hold thousands of rows). */
export function Dive({ title, description, children }: { title: string; description: string; children: () => ReactNode }): ReactElement {
  const [opened, setOpened] = useState(false)
  return (
    <details className="agent-dive" onToggle={(e) => e.currentTarget.open && setOpened(true)}>
      <summary>
        <span>
          <b>{title}</b>
          <small>{description}</small>
        </span>
        <span className="agent-dive-open">Open details</span>
      </summary>
      {opened && <div className="agent-dive-body">{children()}</div>}
    </details>
  )
}

export function Table({ head, children, wide, empty, cols }: { head: ReactNode; children: ReactNode[]; wide?: boolean; empty: string; cols: number }): ReactElement {
  return (
    <div className="tablewrap">
      <table className={`t${wide ? ' wide' : ''}`}>
        <thead>{head}</thead>
        <tbody>
          {children.length ? (
            children
          ) : (
            <tr>
              <td colSpan={cols}>
                <div className="empty">{empty}</div>
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}

export const orNot = (s: string | null | undefined): string => (s && s.trim() ? s : NOT_RECORDED)
export const list = (xs: (string | number)[], none = NOT_RECORDED): string => (xs.length ? xs.join(', ') : none)
