import type { ReactElement } from 'react'
import { Wf } from '../../../components/ui/lists'
import { teamOf } from '../map/nest'
import type { NestNode } from '../map/nest'

/** A workflow in a sentence or a list: "W2 Fetch", and in a project of several teams "Look, W2 Fetch". Where a line has too little room the team is cut and the workflow stays. */
export function FlowName({ n }: { n: NestNode }): ReactElement {
  const team = teamOf(n)
  if (!team || team === n) return <Wf tag={n.tag} name={n.name} />
  return (
    <>
      <span className="run-of" title={team.name}>{`${team.name}, `}</span>
      <span>
        <Wf tag={n.tag} name={n.name} />
      </span>
    </>
  )
}
