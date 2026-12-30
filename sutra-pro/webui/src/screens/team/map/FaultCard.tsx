import type { ReactElement } from 'react'
import { fetchFlow } from '../../../api/runPanels'
import { Button } from '../../../components/ui/Button'
import { Face } from '../../../components/ui/Face'
import { Mark } from '../../../components/ui/Mark'
import { Wf } from '../../../components/ui/lists'
import { useRun } from '../RunContext'
import { useRead } from '../../../hooks/useRead'
import { stampOf } from '../side/words'
import { several } from '../../../lib/words'
import type { NestNode } from './nest'
import { Card } from './RunCard'
import { fullName } from './words'

/** Faults that stand here by name; the panel has them all, with what was found. */
const NAMED = 4

/** The workflow that a builder is fixing: which of its checks failed. Give it the workflow's id as its React `key`. */
export function FaultCard({ node, folded }: { node: NestNode; folded: boolean }): ReactElement {
  const { deptId, state, hands, go } = useRun()
  const { passed, run } = node.flow!.checks, no = hands.get(node.id)?.builder
  const { read } = useRead(() => fetchFlow(deptId, node.id), stampOf(state))
  const wrong = read.status === 'ready' ? (read.data?.checks ?? []).filter((c) => c.met === false) : []
  const more = wrong.length - NAMED
  return (
    <Card label={fullName(node)} folded={folded} sign={<Face kind="builder" size={28} no={no} state="work" />} title={<Wf tag={node.tag} name={node.name} />} sub={`${no ? `Builder ${no}` : 'A builder'} is fixing it.`}>
      <ul className="rm-list">
        {wrong.slice(0, NAMED).map((c) => (
          <li key={c.text}>
            <Mark state="bad" size={15} />
            <span className="two" title={c.text}>
              {c.text}
            </span>
          </li>
        ))}
        {(wrong.length === 0 || more > 0) && (
          <li>
            <Mark state="bad" size={15} />
            {wrong.length === 0 ? `${several(run - passed, 'check')} failed` : `and ${more} more`}
          </li>
        )}
        {passed > 0 && (
          <li className="k-m">
            <Mark state="done" size={15} />
            {`${several(passed, 'other check')} passed`}
          </li>
        )}
      </ul>
      <Button small onClick={() => go({ side: 'workflow', of: node.id })}>
        What went wrong
      </Button>
    </Card>
  )
}
