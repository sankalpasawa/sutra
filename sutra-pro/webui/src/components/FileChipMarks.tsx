import type { ReactElement } from 'react'
import { KIND_TILE, fileKind, fileSize } from '../api/newProject'

/** The two marks the old chip drew beside a file's name (attach_bar.js:59-61): what the file weighs, and a tile for what it is. The
 *  one component both composers mount (Start's chips and the New project box's), so a chip says the same thing on both. The tile is
 *  decoration: the name already says it. The look is in styles/start-extras.css (.fc-size, .fc-tile). */
export function FileChipMarks({ name, size }: { name: string; size: number }): ReactElement {
  return (
    <>
      <small className="fc-size">{`(${fileSize(size)})`}</small>
      <span className="fc-tile" aria-hidden="true">
        {KIND_TILE[fileKind(name)]}
      </span>
    </>
  )
}
