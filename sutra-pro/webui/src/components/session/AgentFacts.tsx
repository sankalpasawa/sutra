import type { ReactElement } from 'react'
import '../../styles/agent-facts.css'

/** Facts as key/value rows ("Charter items 12"): the label on the left, the figure on the right. Nothing is drawn for no facts. The figures are the run's
 *  own counts (`counterFacts`) or an agent row's (`agentFacts`); this component only sets them down. */
export function AgentFacts({ facts, className }: { facts: ReadonlyArray<readonly [string, string]>; className?: string }): ReactElement | null {
  if (facts.length === 0) return null
  return (
    <dl className={['agf', className].filter(Boolean).join(' ')}>
      {facts.map(([label, value]) => (
        <div key={label} className="agf-row">
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}
