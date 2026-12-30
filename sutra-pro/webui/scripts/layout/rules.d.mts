// Types for rules.mjs so src/__tests__/layout-rules.test.ts can import the pure rules under `tsc --noEmit`.

export interface Box {
  left: number
  right: number
  top: number
  bottom: number
}

/** What page-audit.mjs collects from one loaded page. */
export interface PageRecords {
  viewport: { width: number; height: number }
  docScrollWidth: number
  clip: { sel: string; overflowX: string; textOverflow: string; scrollWidth: number; clientWidth: number }[]
  boxes: { sel: string; right: number; position: string; inHScroller: boolean }[]
  labels: { sel: string; text: string; chars: number; words: number; lines: number; width: number; fontSize: number; control: boolean; cell?: boolean }[]
  iconRows: { sel: string; svgCentre: number; textCentre: number; singleLine: boolean }[]
  rails: {
    sel: string
    box: Box
    children: { sel: string; centreX: number }[]
    glyphs: { sel: string; centreX: number }[]
    badges: { sel: string; box: Box; glyph: Box | null }[]
  }[]
  toolbars: { sel: string; kind: 'declared' | 'generic'; heights: number[]; sorts?: number[] }[]
  stages: { sel: string; height: number }[]
  cardGrids: {
    card: string
    rows: { cards: { sel: string; top: number; height: number; slots: Record<string, number | null> }[] }[]
  }[]
  bubbles: { sel: string; text: string; hasMedia: boolean; paints: boolean }[]
  messages: { sel: string; hasHead: boolean; rest: string; hasMedia: boolean }[]
  smallText: { sel: string; text: string; fontSize: number }[]
  longText: { sel: string; lines: number; maxLines: number; dataClamped: string | null; expanded: boolean }[]
  textNodes: { sel: string; text: string }[]
  hscrollers: { sel: string; scrollWidth: number; clientWidth: number; allowedBy: string | null }[]
  clippedTop: { sel: string; top: number; containerTop: number; container: string }[]
  fieldBoxes: { sel: string; edge: string; edgeWidth: number; edgeStyle: string; fill: string | null; behind: string | null }[]
}

export interface Finding {
  rule: string
  selector: string
  detail: string
  severity: 'error' | 'warning'
  route?: string
}

export interface LayoutConfig {
  thresholds: {
    pageScrollTolerance: number
    clipTolerance: number
    viewportTolerance: number
    label: { maxChars: number; maxWords: number; maxLines: number }
    narrow: { minLines: number; minEm: number }
    iconCentre: number
    railCentre: number
    toolbarHeight: number
    minStageHeight: number
    minViewportHeight: number
    cardHeight: number
    cardSlotTop: number
    minFontPx: number
    hscrollTolerance: number
    clipTopTolerance: number
    fieldEdgeContrast: number
  }
  [key: string]: unknown
}

export interface BaselineEntry {
  route: string
  rule: string
  selector: string
  reason: string
  task: string
}

export const RULE_IDS: string[]
export function parseColour(text: string): { r: number; g: number; b: number; a: number } | null
export function contrastRatio(a: string, b: string): number | null
export function junkOf(text: string): string | null
export function rawMarkdownOf(text: string): string | null
export function judge(records: PageRecords, cfg?: LayoutConfig): Finding[]
export function applyBaseline(
  findings: Finding[],
  baseline: BaselineEntry[],
  auditedRoutes: string[],
): { fresh: Finding[]; accepted: Finding[]; stale: BaselineEntry[] }
