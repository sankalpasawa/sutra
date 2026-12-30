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

export interface SetName {
  size: number
  lines: string[]
}
/** Names are never set smaller than this. */
const SMALLEST = 11
/** The height of a line of this size. */
export const lineOf = (size: number): number => size + (size < 12 ? 3 : 4)

/** The parts a name may be broken into: at its spaces, and after a hyphen, an underscore or a slash inside a word, but not inside "W-24" or "e-mail". */
const partsOf = (name: string): string[] => name.split(/(?<=\s)|(?<=[^\s-][^\s-][-_/])(?=[^\s])/).filter((p) => p.trim())

/** How wide each of `n` lines may be in a circle of radius `F`. */
function chords(F: number, n: number, lh: number): number[] {
  return Array.from({ length: n }, (_, i) => {
    const y = Math.max(Math.abs(i - n / 2), Math.abs(i + 1 - n / 2)) * lh
    return 2 * Math.sqrt(Math.max(1, F * F - y * y)) - (F < 45 ? 6 : 8)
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

/** What a cut line costs, in letters: a whole short line reads better than two halves. */
const CUT = 5
/** A name that does not fit at the smallest size either: on as many lines as leave the most of it to read. */
function shortened(parts: readonly string[], F: number, most: number): SetName {
  let best: string[] = [], readable = -Infinity
  for (let n = 1; n <= most; n++) {
    const widths = chords(F, n, lineOf(SMALLEST)), all = wrap(parts, widths, SMALLEST)
    const whole = all.length > n ? [...all.slice(0, n - 1), all.slice(n - 1).join(' ')] : all
    const lines = whole.map((l, i) => cut(l, widths[i]!, SMALLEST))
    const shown = lines.join('').length - CUT * lines.filter((l, i) => l !== whole[i]).length
    if (shown > readable) [best, readable] = [lines, shown]
  }
  return { size: SMALLEST, lines: best }
}

const set = new Map<string, SetName>()
/** A name on as few lines as the circle of radius `F` asks for, the lines as even as they can be: "Who may / do it", not "Who may do / it". Rather
 *  than cut a word it is set a little smaller; what still does not fit on `most` lines ends with a dot-dot-dot. */
export function setName(name: string, F: number, size: number, most: number): SetName {
  const key = `${name}|${Math.round(F * 2)}|${size.toFixed(1)}|${most}`
  const had = set.get(key)
  if (had) return had
  const parts = partsOf(name)
  const fits = (lines: readonly string[], widths: readonly number[], s: number): boolean => lines.length <= widths.length && lines.every((l, i) => wide(l, s) <= widths[i]!)
  let best: SetName | null = null
  for (let s = size; s >= SMALLEST && !best; s = s > SMALLEST ? Math.max(SMALLEST, s - 1) : 0)
    for (let n = 1; n <= most && !best; n++) {
      const widths = chords(F, n, lineOf(s))
      let lines = wrap(parts, widths, s)
      if (!fits(lines, widths, s)) continue
      for (let part = 0.95; lines.length > 1 && part > 0.3; part -= 0.05) {
        const narrower = widths.map((w) => w * part), even = wrap(parts, narrower, s)
        if (even.length > lines.length || !fits(even, narrower, s)) break
        lines = even
      }
      best = { size: s, lines }
    }
  best ??= shortened(parts, F, most)
  if (set.size > 4000) set.clear()
  set.set(key, best)
  return best
}
