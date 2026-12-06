import type { ReactElement } from 'react'
import { ClampText } from '../../components/ui/ClampText'
import { Disclosure } from '../../components/ui/Disclosure'
import { Pill } from '../../components/ui/Pill'
import type { PillTone } from '../../components/ui/Pill'
import type { RunDigest } from '../../api/teamDocs'
import { plural } from './result'
import '../../styles/doc-bar.css'
import '../../styles/team-result.css'

const STATUS: Record<string, { word: string; tone: PillTone }> = {
  done: { word: 'Done', tone: 'passed' },
  done_with_open_items: { word: 'Done, with open items', tone: 'amber' },
  stopped: { word: 'Stopped', tone: 'amber' },
  crashed: { word: 'Stopped by an error', tone: 'amber' },
}

/** The Digest tab: how the run ended, in the run's own words and counts (`summary.json`, written by code when a run ends). Nothing here is
 *  worded by a model after the fact: the outcome is the run's closing sentence and every number is a count from the file. */
export function DigestTab({ digest }: { digest: RunDigest }): ReactElement {
  const st = STATUS[digest.status]
  const checks = digest.checks
  const conds = digest.conditions
  const last = digest.audits[digest.audits.length - 1]
  return (
    <div className="tr-digest">
      <section className="tr-card">
        <p className="tr-kick">How the run ended</p>
        {st && <Pill tone={st.tone}>{st.word}</Pill>}
        <p className="tr-note">{digest.outcome}</p>
      </section>
      <ul className="tr-facts" aria-label="The run in numbers">
        {checks && checks.run > 0 && (
          <li>
            <b>{checks.run.toLocaleString('en-US')}</b>
            <span>{checks.run === 1 ? 'check run by code' : 'checks run by code'}</span>
            <small>{[`${checks.passed} passed`, checks.failed ? `${checks.failed} failed` : '', checks.couldNotRun ? `${checks.couldNotRun} could not run` : ''].filter(Boolean).join(', ')}</small>
          </li>
        )}
        {conds && conds.total > 0 && (
          <li>
            <b>
              {conds.met} of {conds.total}
            </b>
            <span>necessary conditions met</span>
            {conds.warnings > 0 && <small>{plural(conds.warnings, 'warning')}</small>}
          </li>
        )}
        {digest.audits.length > 0 && (
          <li>
            <b>{digest.audits.length}</b>
            <span>{digest.audits.length === 1 ? 'audit round' : 'audit rounds'}</span>
            {last && <small>{last.allPass ? 'The last one passed every item.' : 'The last one sent something back.'}</small>}
          </li>
        )}
        {digest.versions > 0 && (
          <li>
            <b>{digest.versions}</b>
            <span>{digest.versions === 1 ? 'version kept' : 'versions kept'}</span>
          </li>
        )}
      </ul>
      {digest.audits.length > 0 && (
        <Disclosure title="Audit rounds" meta={String(digest.audits.length)}>
          <ul className="tr-paths">
            {digest.audits.map((a, i) => (
              <li key={i}>
                {[a.cycle !== null ? `Round ${a.cycle}` : `Round ${i + 1}`, a.version !== null ? `read version ${a.version}` : '', plural(a.items, 'item'), a.allPass ? 'all passed' : 'something was sent back']
                  .filter(Boolean)
                  .join(' · ')}
              </li>
            ))}
          </ul>
        </Disclosure>
      )}
      {digest.brief && (
        <Disclosure title="What you asked for">
          <ClampText text={digest.brief} lines={8} />
        </Disclosure>
      )}
    </div>
  )
}
