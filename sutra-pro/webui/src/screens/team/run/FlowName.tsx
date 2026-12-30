import type { ReactElement } from 'react'
import { Wf } from '../../../components/ui/lists'
import { teamOf } from '../map/nest'
import type { NestNode } from '../map/nest'

/** A workflow in a sentence or a list: "W2 Fetch", and in a project of several teams "Look, W2 Fetch". */
export function FlowName({ n }: { n: NestNode }): ReactElement {
  const team = teamOf(n)
  return (
    <>
      {team && team !== n && `${team.name}, `}
      <Wf tag={n.tag} name={n.name} />
    </>
  )
}
