import type { ReactElement } from 'react'
import { useRun } from '../RunContext'

/** The Map tab: the run as circles in circles (nest.ts), with its files as diamonds. */
export function MapView(): ReactElement {
  const { nest } = useRun()
  return <p className="k-empty">{nest?.root.total ?? 0}</p>
}
