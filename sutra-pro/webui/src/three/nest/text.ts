/** How wide words are, and how a name is set in a circle. */
let pen: CanvasRenderingContext2D | null | undefined
const known = new Map<string, number>()

function penOf(): CanvasRenderingContext2D | null {
  if (pen === undefined) {
    try {
      pen = document.createElement('canvas').getContext('2d')
    } catch {
      pen = null
    }
  }
  return pen
}
/** The font was still on its way: what was measured before is measured again. */
export function forgetWidths(): void {
  known.clear()
  set.clear()
}

/** The width of a text in pixels. Without a canvas to measure on it is about right. */
export function wide(text: string, size: number, weight: 400 | 500 | 600 = 600): number {
  const key = weight + text
  let w = known.get(key)
  if (w === undefined) {
    const p = penOf()
    if (p) p.font = `${weight} 100px ${getComputedStyle(document.documentElement).getPropertyValue('--font-body') || 'sans-serif'}`
    w = p ? p.measureText(text).width / 100 : text.length * 0.56
    known.set(key, w)
  }
  return w * size
}

/** `text`, cut with a dot-dot-dot where it is wider than `width`. */
export function cut(text: string, width: number, size: number, weight: 400 | 500 | 600 = 600): string {
  if (wide(text, size, weight) <= width) return text
  let n = text.length
  while (n > 1 && wide(`${text.slice(0, n).trimEnd()}…`, size, weight) > width) n--
  return `${text.slice(0, n).trimEnd()}…`
}

/** A mark on the edge of a circle, seen from its middle: no line of the name runs under it. */
export interface MarkAt {
  x: number
  y: number
  r: number
}
export interface SetName {
  size: number
  lines: string[]
  /** How far under the middle the lines stand, so that a mark above them has its room. */
  down: number
  /** It can be read: whole, or cut after a word with enough of it left. */
  reads: boolean
}
/** Names are never set smaller than this. */
const SMALLEST = 11
/** The height of a line of this size. */
export const lineOf = (size: number): number => size + (size < 12 ? 3 : 4)
/** What is left open between a name and a mark. */
const AIR = 2
/** A name that is cut still reads with so many letters. */
const ENOUGH = 10
/** So far a name may move down for a mark. */
const DOWN: readonly number[] = [0, 3, 6]

/** The parts a name may be broken into: at its spaces, and after a hyphen, an underscore or a slash inside a word, but not inside "W-24" or "e-mail". */
const partsOf = (name: string): string[] => name.split(/(?<=\s)|(?<=[^\s-][^\s-][-_/])(?=[^\s])/).filter((p) => p.trim())

/** How wide each of `n` lines may be in a circle of radius `F`: as wide as the circle is there, and only up to the mark. */
function chords(F: number, n: number, lh: number, mark: MarkAt | null, down: number): number[] {
  return Array.from({ length: n }, (_, i) => {
    const top = (i - n / 2) * lh + down, y = Math.max(Math.abs(top), Math.abs(top + lh))
    const width = 2 * Math.sqrt(Math.max(1, F * F - y * y)) - (F < 45 ? 6 : 8)
    if (!mark) return width
    // letters are lower than their line: 3 pixels stay free above and under them
    const past = Math.max(top + 3 - mark.y, mark.y - top - lh + 3, 0), room = mark.r + AIR
    return past >= room ? width : Math.min(width, 2 * (mark.x - Math.sqrt(room * room - past * past)))
  })
}
/** The parts on lines, each as full as it can be. More lines than `widths` has are as wide as the last one. */
function wrap(parts: readonly string[], widths: readonly number[], size: number): string[] {
  const out: string[] = []
  let line = ''
  for (const p of parts) {
    if (line && wide((line + p).trimEnd(), size) > widths[Math.min(out.length, widths.length - 1)]!) {
      out.push(line.trimEnd())
      line = p
    } else line += p
  }
  return line ? [...out, line.trimEnd()] : out
}
const fits = (lines: readonly string[], widths: readonly number[], size: number): boolean => lines.length <= widths.length && lines.every((l, i) => wide(l, size) <= widths[i]!)

/** What a cut line costs, in letters: a whole short line reads better than two halves. */
const CUT = 5
/** A name that does not fit at the smallest size either: on as many lines as leave the most of it to read, cut after a word where that leaves enough. */
function shortened(parts: readonly string[], F: number, most: number, mark: MarkAt | null): SetName {
  let best: SetName = { size: SMALLEST, lines: [], down: 0, reads: false }, readable = -Infinity
  for (const down of mark ? DOWN : [0])
    for (let n = 1; n <= most; n++) {
      const widths = chords(F, n, lineOf(SMALLEST), mark, down)
      for (let k = parts.length - 1; k > 0; k--) {
        const lines = wrap([...parts.slice(0, k - 1), `${parts[k - 1]!.trimEnd().replace(/[,;:.]$/, '')}…`], widths, SMALLEST), shown = lines.join('').length - 1
        if (shown < ENOUGH) break
        if (!fits(lines, widths, SMALLEST)) continue
        if (!best.reads || shown > readable) [best, readable] = [{ size: SMALLEST, lines, down, reads: true }, shown]
        break
      }
      if (best.reads) continue
      const all = wrap(parts, widths, SMALLEST), whole = all.length > n ? [...all.slice(0, n - 1), all.slice(n - 1).join(' ')] : all
      const lines = whole.map((l, i) => cut(l, widths[i]!, SMALLEST)), shown = lines.join('').length - CUT * lines.filter((l, i) => l !== whole[i]).length
      if (shown > readable) [best, readable] = [{ size: SMALLEST, lines, down, reads: false }, shown]
    }
  return best
}

const set = new Map<string, SetName>()
/** A name on as few lines as the circle of radius `F` asks for, the lines as even as they can be: "Who may / do it", not "Who may do / it". Rather
 *  than cut a word it is set a little smaller; what still does not fit on `most` lines ends with a dot-dot-dot. No line runs under `mark`. */
export function setName(name: string, F: number, size: number, most: number, mark: MarkAt | null = null): SetName {
  const key = `${name}|${Math.round(F * 2)}|${size.toFixed(1)}|${most}|${mark ? mark.r.toFixed(1) : ''}`
  const had = set.get(key)
  if (had) return had
  const parts = partsOf(name)
  let best: SetName | null = null
  for (let s = size; s >= SMALLEST && !best; s = s > SMALLEST ? Math.max(SMALLEST, s - 1) : 0)
    for (const down of mark ? DOWN : [0])
      for (let n = 1; n <= most && !best; n++) {
        const widths = chords(F, n, lineOf(s), mark, down)
        let lines = wrap(parts, widths, s)
        if (!fits(lines, widths, s)) continue
        for (let part = 0.95; lines.length > 1 && part > 0.3; part -= 0.05) {
          const narrower = widths.map((w) => w * part), even = wrap(parts, narrower, s)
          if (even.length > lines.length || !fits(even, narrower, s)) break
          lines = even
        }
        best = { size: s, lines, down, reads: true }
      }
  best ??= shortened(parts, F, most, mark)
  if (set.size > 4000) set.clear()
  set.set(key, best)
  return best
}

/** The name of the whole on at most `most` lines of `width`, as even as they can be; the last one is cut when it must be. */
export function inLines(name: string, width: number, size: number, most: number): string[] {
  const parts = partsOf(name)
  let lines = wrap(parts, [width], size)
  if (lines.length > most) return [...lines.slice(0, most - 1), lines.slice(most - 1).join(' ')].map((l) => cut(l, width, size))
  for (let w = width - 4; lines.length > 1 && w > 20; w -= 4) {
    const even = wrap(parts, [w], size)
    if (even.length > lines.length || even.some((l) => wide(l, size) > w)) break
    lines = even
  }
  return lines.map((l) => cut(l, width, size))
}
