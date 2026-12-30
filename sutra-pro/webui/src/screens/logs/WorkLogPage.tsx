import '../../styles/logs.css'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { saveBlob } from '../../api/logs'
import type { AtomLogEntry } from '../../api/logs'
import { Button } from '../../components/ui/Button'
import { FindBox, Select } from '../../components/ui/controls'
import { Row, Table, Wf } from '../../components/ui/lists'
import type { Col } from '../../components/ui/lists'
import { Mark } from '../../components/ui/Mark'
import { Pagination } from '../../components/ui/Pagination'
import { Failed, Nothing, Waiting } from '../../components/ui/States'
import { useAtomLog } from '../../hooks/useLogs'
import { useTeamList } from '../../hooks/useTeamList'
import { SettingsFrame } from '../settings/SettingsFrame'
import { StepPanel } from './StepPanel'
import { useLogPages } from './useLogPages'
import { byOf, checkWords, csvOf, EVERYTHING, isPicked, logWords, pickRows, placeOf, RESULT, resultOf, RESULTS, timeOf } from './workLog'
import type { LogPick, When } from './workLog'

type Name = 'no' | 'when' | 'result' | 'what' | 'for' | 'by' | 'check' | 'try'
const COLS: ReadonlyArray<Col & { key: Name }> = [
  { key: 'no', name: 'No.', width: '56px' },
  { key: 'when', name: 'When', width: '92px' },
  { key: 'result', name: 'Result', width: '116px' },
  { key: 'what', name: 'What was to be done', width: 'minmax(0,1.6fr)' },
  { key: 'for', name: 'For', width: 'minmax(0,1fr)' },
  { key: 'by', name: 'By', width: '112px' },
  { key: 'check', name: 'Check', width: '92px' },
  { key: 'try', name: 'Try', width: '32px', right: true },
]
/** What is left of the table while a step stands open beside it. */
const FEW = new Set<Name>(['no', 'result', 'what', 'check'])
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
  const { teams } = useTeamList()
  const [pick, setPick] = useState<LogPick>(EVERYTHING)
  const [open, setOpen] = useState<number | null>(null)
  const top = useRef<HTMLDivElement>(null)
  const rows = useMemo(() => pickRows(log.rows, pick), [log.rows, pick])
  const picked = isPicked(pick)
  const { list, offset, busy } = useLogPages(log, rows.length, picked, [pick])
  const names = useMemo(() => new Map(teams.map((t) => [t.id, t.name])), [teams])
  const nameOf = (id: string | null): string => (id === null ? '' : (names.get(id) ?? id))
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
  // a project whose team is gone keeps its steps, so it stays in the list
  const projects = [...new Set([...teams.map((t) => t.id), ...log.rows.flatMap((r) => r.departmentId ?? [])])].filter((id) => log.rows.some((r) => r.departmentId === id)).sort((a, b) => nameOf(a).localeCompare(nameOf(b)))

  const cells = (r: AtomLogEntry): Record<Name, ReactElement | string | number> => {
    const { workflow } = placeOf(r.atomId)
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
        <span className="k-ell wl-cell" title={r.goal}>
          {r.goal || 'no words'}
        </span>
      ),
      for: (
        <span className="k-ell wl-cell">
          <Wf tag={workflow ?? undefined} name={nameOf(r.departmentId)} />
        </span>
      ),
      by: <span className="k-t13">{byOf(r.nodeId, workflow)}</span>,
      check: <span className="k-t13 k-m k-ell wl-cell">{checkWords(r.check) || 'none ran'}</span>,
      try: <span className={(r.attempt ?? 0) > 1 ? undefined : 'k-m'}>{r.attempt || ''}</span>,
    }
  }
  const cols = step ? COLS.filter((c) => FEW.has(c.key)) : COLS
  const body = (): ReactElement => {
    if (log.status === 'loading') return <Waiting rows={8} label="Reading the work log" />
    if (log.status === 'error') return <Failed left title="The work log could not be read." text="Check that Sutra Pro is still running, then try again." onRetry={log.reload} />
    if (log.rows.length === 0) return <Nothing left title="No step has ended yet" text="Start a run. Each small piece of its work gets a line here, with the result of its check." />
    if (rows.length === 0)
      return (
        <Nothing left title="No step fits" text={log.canLoadOlder ? `Only the newest ${log.rows.length.toLocaleString('en-US')} steps were looked at.` : 'Try other words, or take a filter away.'}>
          {log.canLoadOlder && (
            <Button disabled={log.loadingOlder} onClick={log.loadOlder}>
              {log.loadingOlder ? 'Looking' : 'Look further back'}
            </Button>
          )}
          <Button look="ghost" onClick={() => change(EVERYTHING)}>
            Show every step
          </Button>
        </Nothing>
      )
    return (
      <>
        <div className="st-table wl-table" ref={top} tabIndex={-1}>
          <Table label="Steps, the newest first" cols={cols}>
            {rows.slice(offset, offset + list.size).map((r) => {
              const c = cells(r)
              return <Row key={r.seq} on={r.seq === open} onOpen={() => setOpen(r.seq === open ? null : r.seq)} cells={cols.map((x) => c[x.key])} />
            })}
          </Table>
        </div>
        <Pagination list={list} label="Steps" busy={busy} headingRef={top} />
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
          <Button look="ghost" icon="download" title={log.canLoadOlder ? 'The steps that are read and fit' : undefined} onClick={() => saveBlob(new Blob(['﻿', csvOf(rows, nameOf)], { type: 'text/csv' }), 'work-log.csv')}>
            Save as a file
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
          <FindBox label="Find a step" width={step ? 160 : 200} value={pick.find} onChange={(find) => change({ find })} />
        </>
      }
      right={step && <StepPanel key={step.seq} row={step} project={nameOf(step.departmentId)} onClose={close} />}
    >
      {log.status === 'ready' && log.error && (
        <p className="k-t14 k-bad" role="alert">
          The newest or older steps could not be read. What you see is from before.{' '}
          <button type="button" className="k-lk blue" onClick={log.reload}>
            Try again
          </button>
        </p>
      )}
      {body()}
    </SettingsFrame>
  )
}
