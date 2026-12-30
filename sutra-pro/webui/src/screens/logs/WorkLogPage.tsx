import '../../styles/logs.css'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { readWholeLog } from '../../api/atomLog'
import type { AtomLogEntry } from '../../api/atomLog'
import { saveFile } from '../../lib/saveFile'
import { Button } from '../../components/ui/Button'
import { FindBox, Select } from '../../components/ui/controls'
import { Row, Table, Wf } from '../../components/ui/lists'
import type { Col } from '../../components/ui/lists'
import { Mark } from '../../components/ui/Mark'
import { Pager } from '../../components/ui/Pager'
import { Failed, Nothing, Waiting } from '../../components/ui/States'
import { useAtomLog } from '../../hooks/useLogs'
import { useOwnProjects } from '../../hooks/useOwnProjects'
import { SettingsFrame } from '../../components/ui/SettingsFrame'
import { StepPanel } from './StepPanel'
import { useLogPages } from './useLogPages'
import { byOf, checksOf, csvOf, EVERYTHING, forOf, isPicked, logWords, pickRows, RESULT, resultOf, RESULTS, stepWords, timeOf } from './workLog'
import type { LogPick, When } from './workLog'

/** One slow thing at a time, with what became of it. */
function useSaving(work: () => Promise<void>): { state: 'idle' | 'busy' | 'failed'; start: () => void } {
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const start = (): void => {
    setState('busy')
    work().then(
      () => setState('idle'),
      () => setState('failed'),
    )
  }
  return { state, start }
}

type Name = 'no' | 'when' | 'result' | 'what' | 'for' | 'by' | 'checks' | 'try'
/** Which of them a narrower table leaves out is in logs.css; the widths of the rest are there too. */
const COLS: ReadonlyArray<Col & { key: Name }> = [
  { key: 'no', name: 'No.', width: '48px' },
  { key: 'when', name: 'When', width: '88px' },
  { key: 'result', name: 'Result', width: '104px' },
  { key: 'what', name: 'What was to be done', width: 'var(--wl-what)' },
  { key: 'for', name: 'For', width: 'var(--wl-for)' },
  { key: 'by', name: 'By', width: '104px' },
  { key: 'checks', name: 'Checks', width: '60px', right: true },
  { key: 'try', name: 'Try', width: '24px', right: true },
]
const WHEN: ReadonlyArray<{ value: When; label: string }> = [
  { value: 'all', label: 'Every day' },
  { value: 'today', label: 'Today' },
  { value: 'week', label: '7 days' },
  { value: 'month', label: 'This month' },
  { value: 'between', label: 'From … to …' },
]
const MEANS = RESULTS.map((r) => `${RESULT[r].word}: ${RESULT[r].means}`).join('. ')

/** Logs, Work log: every step that ended, the newest first, and whether its check passed. */
export function WorkLogPage(): ReactElement {
  const log = useAtomLog('')
  const { teams, nameOf: fullName } = useOwnProjects()
  const [pick, setPick] = useState<LogPick>(EVERYTHING)
  const [open, setOpen] = useState<number | null>(null)
  const top = useRef<HTMLDivElement>(null)
  const rows = useMemo(() => pickRows(log.rows, pick), [log.rows, pick])
  const picked = isPicked(pick)
  const { list, offset, busy } = useLogPages(log, rows.length, picked, [pick])
  const names = useMemo(() => new Map(teams.map((t) => [t.id, fullName(t)])), [teams, fullName])
  const nameOf = (id: string | null): string => (id === null ? '' : (names.get(id) ?? id))
  // what is picked may be older than everything that is read
  useEffect(() => {
    if (log.status === 'ready' && rows.length === 0 && log.canLoadOlder && !log.loadingOlder && !log.error) log.loadOlder()
  }, [log, rows.length])
  const saving = useSaving(async () => {
    const all = log.canLoadOlder ? pickRows(await readWholeLog(), pick) : rows
    saveFile(new Blob(['\ufeff', csvOf(all, nameOf)], { type: 'text/csv' }), 'work-log.csv')
  })
  const step = open === null ? undefined : log.rows.find((r) => r.seq === open)
  const change = (part: Partial<LogPick>): void => {
    setPick((p) => ({ ...p, ...part }))
    setOpen(null)
  }
  /** The cross and Escape close the step, and the focus goes back to its line. */
  const close = (): void => {
    const line = top.current?.querySelector<HTMLElement>('.k-tr.on button')
    setOpen(null)
    line?.focus()
  }
  const closing = useRef(close)
  closing.current = close
  useEffect(() => {
    if (open === null) return
    const keys = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('[role="dialog"], [role="menu"]')) return
      if (e.target instanceof HTMLInputElement && e.target.value !== '') return
      closing.current()
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  }, [open])
  // every project, also one whose steps are all older than what is read; one whose team is gone keeps its steps, so it stays too
  const projects = [...new Set([...teams.map((t) => t.id), ...log.rows.flatMap((r) => r.departmentId ?? [])])].sort((a, b) => nameOf(a).localeCompare(nameOf(b)))

  const page = rows.slice(offset, offset + list.size)
  /** All of one project: "For" names only the workflow, and the sentence gets the room. */
  const one = page.every((r) => r.departmentId === page[0]?.departmentId)
  const cells = (r: AtomLogEntry): Record<Name, ReactElement | string | number> => {
    const place = forOf(r, nameOf(r.departmentId))
    const checks = checksOf(r.checks)
    const result = resultOf(r.status)
    return {
      no: <span className="k-num k-m">{r.seq}</span>,
      when: <span className="k-num k-m k-t13">{timeOf(r)}</span>,
      result: (
        <span className="wl-result" title={result.means}>
          <Mark state={result.mark} size={14} />
          <span className={`k-t13 ${result.mark === 'bad' ? 'k-bad' : 'k-m'}`}>{result.word}</span>
        </span>
      ),
      what: (
        <span className="wl-what" title={r.goal}>
          {stepWords(r.goal) || 'no words'}
        </span>
      ),
      for: (
        <span className="k-ell wl-cell" title={place.whole}>
          {one && !place.tag ? '' : <Wf tag={place.tag} name={place.name} />}
        </span>
      ),
      by: <span className="k-t13">{byOf(r.nodeId, place.tag ?? null)}</span>,
      checks: (
        <span className={`k-t13 ${checks?.bad ? 'k-bad' : 'k-m'}`} title={checks?.hint}>
          {checks?.text ?? (r.check ? '' : 'none ran')}
        </span>
      ),
      try: (r.attempt ?? 0) > 1 ? String(r.attempt) : '',
    }
  }
  const body = (): ReactElement => {
    if (log.status === 'loading') return <Waiting rows={8} label="Reading the work log" />
    if (log.status === 'error') return <Failed left title="The work log could not be read." error={log.error} onRetry={log.reload} />
    if (log.rows.length === 0) return <Nothing left title="No step has ended yet" text="Start a run. Each small piece of its work gets a line here, with the result of its check." />
    if (rows.length === 0 && log.canLoadOlder && !log.error) return <Waiting rows={8} label="Looking further back" />
    if (rows.length === 0)
      return (
        <Nothing left title="No step fits" text={log.canLoadOlder ? `Only the newest ${log.rows.length.toLocaleString('en-US')} steps were looked at.` : 'Try other words, or take a filter away.'}>
          <Button look="ghost" onClick={() => change(EVERYTHING)}>
            Show every step
          </Button>
        </Nothing>
      )
    return (
      <>
        <div className={`st-table wl-table${one ? ' one' : ''}`} ref={top} tabIndex={-1}>
          <Table label="Steps, the newest first" cols={COLS}>
            {page.map((r) => {
              const c = cells(r)
              return <Row key={r.seq} on={r.seq === open} onOpen={() => setOpen(r.seq === open ? null : r.seq)} cells={COLS.map((x) => c[x.key])} />
            })}
          </Table>
        </div>
        <Pager list={list} label="Steps" busy={busy} headingRef={top} />
        {picked && log.canLoadOlder && <p className="k-t13 k-m">The newest {log.rows.length.toLocaleString('en-US')} steps were looked at. Next looks further back.</p>}
      </>
    )
  }
  return (
    <SettingsFrame
      on="Work log"
      size="table"
      h1="Every step, and whether it passed."
      sub={log.status === 'ready' ? logWords(log.rows, log.total, log.canLoadOlder) : undefined}
      actions={
        !step &&
        rows.length > 0 && (
          <Button look="ghost" icon="download" title="Every step that fits" disabled={saving.state === 'busy'} onClick={saving.start}>
            {saving.state === 'busy' ? 'Saving' : 'Save as a file'}
          </Button>
        )
      }
      tools={
        <>
          <Select small width={step ? 130 : 158} label="Project" options={[{ value: '', label: 'Every project' }, ...projects.map((id) => ({ value: id, label: nameOf(id) }))]} value={pick.project} onChange={(project) => change({ project })} />
          <Select small width={step ? 120 : 136} label="Result" title={MEANS} options={[{ value: '', label: 'Every result' }, ...RESULTS.map((r) => ({ value: r as string, label: RESULT[r].word }))]} value={pick.result} onChange={(result) => change({ result })} />
          <Select<When> small width={step ? 108 : 128} label="When" options={WHEN} value={pick.when} onChange={(when) => change({ when })} />
          {pick.when === 'between' && (
            <>
              <input className="k-in wl-day" type="date" aria-label="From" max={pick.to || undefined} value={pick.from} onChange={(e) => change({ from: e.target.value })} />
              <input className="k-in wl-day" type="date" aria-label="To" min={pick.from || undefined} value={pick.to} onChange={(e) => change({ to: e.target.value })} />
            </>
          )}
          <span className="k-gr" />
          <FindBox label="Find a step" width={step ? 150 : 200} value={pick.find} onChange={(find) => change({ find })} />
        </>
      }
      right={step && <StepPanel key={step.seq} row={step} project={nameOf(step.departmentId)} onClose={close} />}
    >
      {log.status === 'ready' && log.error !== null && (
        <p className="k-t14 k-bad" role="alert">
          The newest or older steps could not be read. What you see is from before.{' '}
          <button type="button" className="k-lk blue" onClick={log.reload}>
            Try again
          </button>
        </p>
      )}
      {saving.state === 'failed' && (
        <p className="k-t14 k-bad" role="alert">
          The file was not made, because older steps could not be read. Try again.
        </p>
      )}
      {body()}
    </SettingsFrame>
  )
}
