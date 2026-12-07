import { useRef } from 'react'
import type { ReactElement } from 'react'
import type { AuditScores, JudgedFile, StepScore } from '../../api/auditScores'
import { Disclosure } from '../../components/ui/Disclosure'
import { Pagination } from '../../components/ui/Pagination'
import { pageSlice, usePagedList } from '../../hooks/usePagedList'
import './audit-scores.css'

/** Workflows to a page. */
export const SCORES_PAGE = 12

/** A score as the engine wrote it: two decimals ("0.62", "0.95", "1.00"). The engine rounds its scores to two decimals, so this shows the number it wrote. */
export const scoreText = (n: number): string => n.toFixed(2)

/** A verdict word as Audit wrote it, in lower case with spaces and a capital first letter: `NEEDS_REVISION` reads "Needs revision". The letters are Audit's; nothing is translated. */
export function verdictWord(verdict: string): string {
  const spaced = verdict.replace(/_/g, ' ').trim().toLowerCase()
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

export type Tone = 'ok' | 'warn' | 'bad' | 'none'

/** How a verdict is coloured: by Audit's own pass flag (a failing row is red, a pass green, a pass with a warning amber), never by guessing from the word. A row with no flag is neutral. */
export function toneOf(verdict: string, passed: boolean | null): Tone {
  if (passed === false) return 'bad'
  if (passed === true) return verdict === 'PASS_WITH_WARNING' ? 'warn' : 'ok'
  return 'none'
}

const itemsText = (items: readonly number[]): string => (items.length === 0 ? '' : `${items.length === 1 ? 'Item' : 'Items'} ${items.join(', ')}`)

/** The chip with the verdict word, as Audit wrote it. Its title says which items it is of. */
export function VerdictChip({ verdict, passed, items = [], what = 'Audit' }: { verdict: string; passed: boolean | null; items?: readonly number[]; what?: string }): ReactElement {
  const of = itemsText(items)
  return (
    <span className="aud-chip" data-tone={toneOf(verdict, passed)} data-verdict={verdict} title={`${what}: ${verdict}${of ? ` (${of.toLowerCase()})` : ''}`}>
      {verdictWord(verdict)}
    </span>
  )
}

/** The score as a meter: its exact number, a bar filled to it, and the gate marked on the bar. Only a real score is drawn here; a missing one is "Not scored", never a bar at 0. */
export function ScoreMeter({ score, gate, label, size = 'md' }: { score: number; gate: number | null; label: string; size?: 'md' | 'sm' }): ReactElement {
  const below = gate !== null && score < gate
  const said = `${scoreText(score)}${gate === null ? '' : below ? `, below the gate of ${scoreText(gate)}` : `, at or above the gate of ${scoreText(gate)}`}`
  return (
    <span className={`aud-meter aud-${size}`} data-state={gate === null ? 'none' : below ? 'below' : 'above'}>
      <b className="aud-num">{scoreText(score)}</b>
      <span className="aud-bar" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={1} aria-valuenow={score} aria-valuetext={said}>
        <i className="aud-fill" style={{ width: `${Math.round(score * 100)}%` }} />
        {gate !== null && <i className="aud-gate" style={{ left: `${Math.round(gate * 100)}%` }} title={`Gate ${scoreText(gate)}`} />}
      </span>
    </span>
  )
}

function StepRow({ step, gate }: { step: StepScore; gate: number | null }): ReactElement {
  const items = step.items.map((i) => i.item)
  return (
    <li className="aud-row">
      <span className="aud-ref">{step.ref}</span>
      <span className="aud-name">
        <b className="trunc" title={step.name}>
          {step.name || step.ref}
        </b>
        {items.length > 0 && <small className="trunc">{itemsText(items)}</small>}
      </span>
      {step.score === null ? <span className="aud-none">Not scored</span> : <ScoreMeter score={step.score} gate={gate} label={`${step.ref} score`} size="sm" />}
      <span className="aud-slot">{step.verdict !== null && <VerdictChip verdict={step.verdict} passed={step.verdictPassed} items={items} />}</span>
    </li>
  )
}

/** The workflows the run registered, each with its own score and the verdict of the items it covers; 12 to a page. */
function StepRows({ steps, gate }: { steps: readonly StepScore[]; gate: number | null }): ReactElement {
  const pager = usePagedList({ total: steps.length, defaultSize: SCORES_PAGE })
  const heading = useRef<HTMLDivElement>(null)
  return (
    <>
      <div ref={heading} data-paged-heading tabIndex={-1} className="aud-top">
        <ul className="aud-rows" aria-label="Workflow scores">
          {pageSlice(steps, pager).map((s) => (
            <StepRow key={s.ref} step={s} gate={gate} />
          ))}
        </ul>
      </div>
      <Pagination list={pager} label="Workflow scores" headingRef={heading} />
    </>
  )
}

/** What a step's run was scored: the plan's score as a meter with its number and the gate marked ("Not scored" when the judge wrote none), then, in a
 *  disclosure that starts closed, each workflow of the run with its own score and the verdict of the items it covers. Nothing is drawn that the server did not send. */
export function StepScores({ scores }: { scores: AuditScores }): ReactElement {
  const { workflow, steps } = scores
  return (
    <div className="aud">
      {workflow.score === null ? (
        <p className="ss-note">Not scored: the judge wrote no score for this step.</p>
      ) : (
        <div className="aud-run">
          <ScoreMeter score={workflow.score} gate={workflow.gate} label="Plan score" />
          <span className="aud-gate-note">{workflow.gate === null ? '' : workflow.passed === false ? `Below the pass line of ${scoreText(workflow.gate)}` : `Pass is ${scoreText(workflow.gate)}`}</span>
        </div>
      )}
      {steps.length > 0 && (
        <Disclosure title="Each workflow" meta={String(steps.length)} className="aud-steps">
          <StepRows steps={steps} gate={workflow.gate} />
        </Disclosure>
      )}
    </div>
  )
}

/** The result chip of one made file, or nothing when Audit judged none of the items its makers cover. */
export function FileChip({ result }: { result: JudgedFile | null }): ReactElement | null {
  if (!result) return null
  return <VerdictChip verdict={result.result} passed={result.passed} items={result.items} />
}
