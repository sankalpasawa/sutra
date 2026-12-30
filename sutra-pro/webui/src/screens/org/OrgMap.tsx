import { useMemo, useRef } from 'react'
import type { ReactElement } from 'react'
import { useBox } from '../../hooks/useBox'
import { NestScene } from '../../three/nest/NestScene'
import type { NestControls } from '../../three/nest/NestScene'
import { COMPANY, companyCircles, manyTeams } from './circles'
import { OrgCard } from './OrgCard'
import type { OrgFind } from './useOrgFind'
import type { OrgGroup } from './teams'

/** The card needs this much of the page beside the circles; below it the List does its work. */
const CARD = 320, NARROW = 900

export interface OrgMapProps {
  groups: readonly OrgGroup[]
  find: OrgFind
  /** The circle you stand in, and the team that lies open at the right. */
  at: string
  picked: string
  onStep: (id: string) => void
  onOpen: (id: string) => void
}

/** The company as circles in circles, with a card at the right that names every team. */
export function OrgMap({ groups, find, at, picked, onStep, onOpen }: OrgMapProps): ReactElement {
  const [box, size] = useBox<HTMLDivElement>(), controls = useRef<NestControls>(null)
  const tree = useMemo(() => companyCircles(groups), [groups])
  const w = size?.w ?? 0, h = size?.h ?? 0, card = !picked && w >= NARROW
  // the circles keep their size when a panel opens beside them: they only move over
  const inset = useMemo(() => ({ left: 12, right: card ? CARD + 44 : Math.min(184, Math.max(12, w - h)), top: 18, bottom: 36 }), [card, w, h])
  return (
    <div className="org-map" ref={box}>
      {size && size.w > 0 && (
        <NestScene
          tree={tree}
          at={at || COMPANY}
          picked={picked}
          label={`${tree.name} as circles: ${manyTeams(tree.total)}`}
          width={size.w}
          height={size.h}
          inset={inset}
          count={manyTeams(tree.total)}
          onStep={(id) => onStep(id === COMPANY ? '' : id)}
          onOpen={onOpen}
          controls={controls}
        />
      )}
      {card && <OrgCard groups={groups} find={find} onOpen={onOpen} onLight={(id) => controls.current?.light(id)} />}
      <p className="org-key">
        <svg width={16} height={16} viewBox="0 0 16 16" aria-hidden="true">
          <circle cx={8} cy={8} r={7} />
          <path d="M8 1a7 7 0 0 1 0 14" />
        </svg>
        The strong edge is the part that is built
      </p>
    </div>
  )
}
