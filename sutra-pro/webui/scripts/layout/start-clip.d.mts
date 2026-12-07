// Types for the part of start-clip.mjs that src/__tests__/start-clip.test.ts imports under `tsc --noEmit`.

export interface StartMeasure {
  found: boolean
  scrollerTop?: number
  scrollTop?: number
  h1Top?: number
  h1Text?: string
  highestChildTop?: number | null
  scrollHeight?: number
  clientHeight?: number
}

export const START_VIEWPORTS: Array<[number, number]>
export const TOLERANCE: number
export const MEASURE_START: string
export function judgeStartClip(m: StartMeasure | null | undefined, viewport: [number, number]): string[]
export function overflowed(m: StartMeasure | null | undefined): boolean
