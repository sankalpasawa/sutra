import type { ReactElement } from 'react'
import { Button, IconButton } from '../../components/ui/Button'

interface Zooms {
  zoom: (f: number) => void
  whole: () => void
}
const STEP = 1.6

/** Plus, minus and Home; false for any other key. */
export function zoomKey(stage: Zooms, key: string): boolean {
  if (key === '+' || key === '=') stage.zoom(STEP)
  else if (key === '-') stage.zoom(1 / STEP)
  else if (key === 'Home') stage.whole()
  else return false
  return true
}

/** The same three for the pointer, in the corner of the picture. */
export const ZoomButtons = ({ stage }: { stage: Zooms }): ReactElement => (
  <div className="nest-zoom">
    <IconButton icon="minus" label="Zoom out" className="framed" onClick={() => stage.zoom(1 / STEP)} />
    <IconButton icon="plus" label="Zoom in" className="framed" onClick={() => stage.zoom(STEP)} />
    <Button icon="fit" onClick={stage.whole}>
      Whole
    </Button>
  </div>
)
