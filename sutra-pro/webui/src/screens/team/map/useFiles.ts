import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { NestCircle } from '../../../three/nest/circle'
import { place } from '../../../three/nest/pack'
import { layOpen } from './files'
import type { Laid } from './files'
import type { Frame } from './frame'
import type { NestNode, Through } from './nest'

interface Step {
  id: string
  path: string
}
export interface FilesState {
  /** The files of the circle, laid open; null while they are closed. */
  laid: Laid | null
  far: boolean
  picked: string
  /** The circle whose files were open before, when you came along a line. */
  before: Step | null
  setFar: (far: boolean) => void
  setHot: (key: string) => void
  pick: (path: string) => void
  walk: (to: NestNode, path: string) => void
  back: () => void
}

/** What is looked at while the files of a circle lie open: near or on the whole map, the file that was pressed, and the way back. The address
 *  only says which circle it is and that its files are open. */
export function useFiles(on: boolean, node: NestNode, through: Through, tree: NestCircle, frame: Frame, charter: string, onlyFar: boolean, go: (to: { at: string; through: true }) => void): FilesState {
  const [far, setFar] = useState(false)
  const [picked, pick] = useState('')
  const [hot, setHot] = useState('')
  const [path, setPath] = useState<Step[]>([])
  // the file to look at in the circle that is walked to: the circle is another one only when the address has changed
  const next = useRef<string | null>(null)
  useEffect(() => {
    if (next.current === null) setPath([])
    pick(next.current ?? '')
    next.current = null
    setHot('')
  }, [node.id, on])
  useEffect(() => {
    if (!on) setFar(false)
  }, [on])

  const places = useMemo(() => (on ? place(tree) : null), [on, tree])
  const near = frame.files
  const laid = useMemo(
    () => (on ? layOpen({ node, through, yOf: (id) => places?.byId.get(id)?.Y ?? 0, charter, far: far || onlyFar, hot, picked, at: near }) : null),
    [on, node, through, places, charter, far, onlyFar, hot, picked, near],
  )
  const walk = useCallback(
    (to: NestNode, file: string) => {
      next.current = file
      setPath((p) => [...p, { id: node.id, path: picked }].slice(-12))
      go({ at: to.id, through: true })
    },
    [node.id, picked, go],
  )
  const back = useCallback(() => {
    const last = path[path.length - 1]
    if (!last) return
    next.current = last.path
    setPath((p) => p.slice(0, -1))
    go({ at: last.id, through: true })
  }, [path, go])
  return { laid, far: far || onlyFar, picked, before: path[path.length - 1] ?? null, setFar, setHot, pick, walk, back }
}
