import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactElement, ReactNode } from 'react'
import type { Finding, FindingKind, RunDiagnostic, Tone } from '../../../api/diagnostics'

/* ---------------------------------------------------------------- formatting: a missing value reads "—" (shown as "Not recorded" where it matters), never 0 */
export const fmtN = (n: number | null | undefined): string => (n == null ? '—' : Math.round(n).toLocaleString('en-US'))
export const fmtUsd = (n: number | null | undefined, digits = 2): string => (n == null ? '—' : '$' + n.toFixed(digits))
export const fmtM = (n: number | null | undefined): string =>
  n == null ? '—' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'k' : String(Math.round(n))
export function fmtDur(s: number | null | undefined): string {
  if (s == null) return '—'
  const t = Math.round(s)
  if (t < 60) return t + 's'
  if (t < 3600) return Math.floor(t / 60) + 'm ' + String(t % 60).padStart(2, '0') + 's'
  return Math.floor(t / 3600) + 'h ' + String(Math.floor((t % 3600) / 60)).padStart(2, '0') + 'm'
}
/** An ISO time or epoch seconds as `2026-12-08 11:39Z`. */
export function fmtDate(v: string | number | null | undefined): string {
  if (v == null || v === '') return '—'
  const iso = typeof v === 'number' ? new Date(v * 1000).toISOString() : v
  return iso.length >= 16 ? iso.slice(0, 10) + ' ' + iso.slice(11, 16) + 'Z' : iso
}
export const fmtTime = (iso: string | null | undefined): string => (iso && iso.length >= 19 ? iso.slice(11, 19) + 'Z' : '—')
export const cap = (s: string | null | undefined): string => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '—')

/* ---------------------------------------------------------------- status words */
const STATUS_WORDS: Record<string, [Tone, string]> = {
  done: ['ok', 'Completed'],
  done_with_open_items: ['warn', 'Completed with open items'],
  stopped: ['warn', 'Stopped before delivery'],
  crashed: ['bad', 'Ended unexpectedly'],
  cancelled: ['info', 'Cancelled'],
  running: ['info', 'Running'],
  starting: ['info', 'Starting'],
  waiting_user: ['warn', 'Waiting for you'],
  queued: ['info', 'Queued'],
  blocked: ['info', 'Waiting for another task'],
}
export const runStatus = (status: string): [Tone, string] => STATUS_WORDS[status] ?? ['info', status.replace(/_/g, ' ')]

export const findingTone = (kind: FindingKind): Tone => (kind === 'confirmed' ? 'bad' : kind === 'unknown' ? 'warn' : kind === 'recovered' ? 'ok' : 'info')
export const findingWord = (kind: FindingKind): string =>
  kind === 'confirmed' ? 'Confirmed' : kind === 'unknown' ? 'Unknown' : kind === 'recovered' ? 'Recovered' : 'Run event'
export const issueTone = (status: string): Tone => (status === 'Resolved' ? 'ok' : status === 'Run stopped' ? 'info' : 'warn')

export function Badge({ tone, children, title }: { tone: Tone | 'neutral' | 'violet'; children: ReactNode; title?: string }): ReactElement {
  return (
    <span className={`dg-badge dg-sb-${tone}`} title={title}>
      {children}
    </span>
  )
}

export function Section({
  title,
  sub,
  actions,
  children,
  className,
}: {
  title: string
  sub?: ReactNode
  actions?: ReactNode
  children: ReactNode
  className?: string
}): ReactElement {
  return (
    <section className={`dg-section${className ? ' ' + className : ''}`}>
      <div className="dg-section-head">
        <div>
          <h2>{title}</h2>
          {sub && <p className="dg-small">{sub}</p>}
        </div>
        {actions && <div className="dg-actions">{actions}</div>}
      </div>
      {children}
    </section>
  )
}

export function Card({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }): ReactElement {
  return (
    <div className="dg-card">
      <span className="dg-small dg-muted">{label}</span>
      <b className="dg-big">{value}</b>
      {sub && <span className="dg-small">{sub}</span>}
    </div>
  )
}

/** A table that scrolls sideways inside its own box. */
export function Table({ head, children, wide, className }: { head: ReactNode; children: ReactNode; wide?: boolean; className?: string }): ReactElement {
  return (
    <div className="dg-tablewrap">
      <table className={`dg-t${wide ? ' dg-wide' : ''}${className ? ' ' + className : ''}`}>
        <thead>{head}</thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}

/** A fold whose body is built only once it is opened (the raw record and long tables stay cheap until asked for). */
export function Fold({ summary, className, children }: { summary: ReactNode; className?: string; children: () => ReactNode }): ReactElement {
  const [open, setOpen] = useState(false)
  return (
    <details className={className} open={open} onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
      <summary>{summary}</summary>
      {open && children()}
    </details>
  )
}

/* ---------------------------------------------------------------- loading a read */
export type Load<T> = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; data: T }

/** Read once per `key`, again on `reload()`. A failed read says so (never sample data); an answer to an older key is dropped. */
export function useLoad<T>(key: string | null, read: (key: string) => Promise<T>): { state: Load<T>; reload: () => void } {
  const [state, setState] = useState<Load<T>>({ status: 'loading' })
  const [tick, setTick] = useState(0)
  const readRef = useRef(read)
  readRef.current = read
  useEffect(() => {
    if (key == null) return
    let live = true
    setState({ status: 'loading' })
    readRef.current(key).then(
      (data) => live && setState({ status: 'ready', data }),
      (err: unknown) =>
        live &&
        setState({
          status: 'error',
          message: err instanceof Error ? err.message : String(err),
        }),
    )
    return () => {
      live = false
    }
  }, [key, tick])
  const reload = useCallback(() => setTick((t) => t + 1), [])
  return { state, reload }
}

export function LoadLine({ state, what, onRetry }: { state: Load<unknown>; what: string; onRetry: () => void }): ReactElement | null {
  if (state.status === 'loading') {
    return (
      <div className="dg-empty" role="status">
        Reading {what}…
      </div>
    )
  }
  if (state.status === 'error') {
    return (
      <div className="dg-empty dg-failed" role="alert">
        {what.charAt(0).toUpperCase() + what.slice(1)} could not be read right now ({state.message}).{' '}
        <button type="button" className="dg-link" onClick={onRetry}>
          Try again
        </button>
      </div>
    )
  }
  return null
}

/* ---------------------------------------------------------------- GitHub issue draft (a download for the owner to review; nothing is sent) */
export function githubDraft(f: Finding, d: RunDiagnostic): string {
  const list = (xs: (string | number)[], none: string): string => (xs.length ? xs.join(', ') : none)
  return [
    `## Summary`,
    `${f.title}.`,
    ``,
    `## Expected behavior`,
    f.expected,
    ``,
    `## Actual behavior`,
    f.actual,
    ``,
    `## Impact`,
    f.impact,
    ``,
    `## Run details`,
    `- Project: ${d.run.team}`,
    `- Run: ${d.run.run_id ?? 'not recorded'} (task ${d.run.task_id})`,
    `- Run status: ${d.run.status}`,
    `- Stage: ${f.stage}`,
    `- Work item: ${f.workflow}`,
    `- Related model calls: ${list(f.calls, 'Not recorded')}`,
    `- Related files: ${list(f.files, 'Not identified')}`,
    `- Evidence: ${f.evidence.length ? f.evidence.join('; ') : 'Not recorded'}`,
    `- Finding fingerprint: ${f.fingerprint}`,
    ``,
    `## Reproduction / investigation`,
    `Review the linked run records and repeat the same request to check whether this behavior occurs again.`,
    ``,
    `## Duplicate tracking`,
    `Search GitHub for fingerprint \`${f.fingerprint}\` before opening a new issue. Attach later matching run IDs to the existing issue.`,
    ``,
  ].join('\n')
}

export const jsonBlob = (value: unknown): Blob => new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' })
export const textBlob = (text: string): Blob => new Blob([text], { type: 'text/markdown' })
