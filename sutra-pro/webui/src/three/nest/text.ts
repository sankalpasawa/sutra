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
export const forgetWidths = (): void => known.clear()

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

function wrap(words: readonly string[], width: number, size: number): string[] {
  const out: string[] = []
  let line = ''
  for (const w of words) {
    const t = line ? `${line} ${w}` : w
    if (line && wide(t, size) > width) {
      out.push(line)
      line = w
    } else line = t
  }
  return line ? [...out, line] : out
}

const set = new Map<string, string[]>()
/** A name on as few lines as the circle of radius `F` asks for, the lines as even as they can be: "Who may / do it", not "Who may do / it".
 *  What does not fit on `most` lines ends with a dot-dot-dot. */
export function linesIn(name: string, F: number, size: number, lh: number, most: number): string[] {
  const key = `${name}|${Math.round(F * 2)}|${size.toFixed(1)}|${most}`
  const had = set.get(key)
  if (had) return had
  const words = name.split(/\s+/).filter(Boolean)
  const room = (n: number): number => 2 * Math.sqrt(Math.max(1, F * F - ((n * lh) / 2) ** 2)) - 8
  const fits = (lines: readonly string[], width: number): boolean => lines.every((l) => wide(l, size) <= width)
  let best: string[] | null = null
  for (let n = 1; n <= most && !best; n++) {
    const lines = wrap(words, room(n), size)
    if (lines.length > n || !fits(lines, room(n))) continue
    best = lines
    for (let w = room(n) - 4; lines.length > 1 && w > 20; w -= 4) {
      const even = wrap(words, w, size)
      if (even.length > lines.length || !fits(even, w)) break
      best = even
    }
  }
  if (!best) {
    const all = wrap(words, room(most), size), kept = all.slice(0, most)
    if (all.length > most) kept[most - 1] = `${kept[most - 1]} ${all.slice(most).join(' ')}`
    best = kept.map((l) => cut(l, room(most), size))
  }
  if (set.size > 4000) set.clear()
  set.set(key, best)
  return best
}
