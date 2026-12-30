export interface DiffLine {
  how: 'same' | 'add' | 'del'
  text: string
  /** Its number in the newer text; null for a line that is gone. */
  no: number | null
}

/** Two texts that differ in more than this are not told apart line by line. */
const MOST = 4_000_000

const linesOf = (text: string): string[] => {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  if (lines.at(-1) === '') lines.pop()
  return lines
}

/** What changed from `before` to `after`, line by line; null when too much differs to say. */
export function diffLines(before: string, after: string): DiffLine[] | null {
  const a = linesOf(before), b = linesOf(after)
  let head = 0, tail = 0
  while (head < a.length && head < b.length && a[head] === b[head]) head += 1
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail += 1
  const x = a.slice(head, a.length - tail), y = b.slice(head, b.length - tail)
  if (x.length * y.length > MOST) return null

  // the longest run of lines that both have, counted from the end
  const w = y.length + 1
  const long = new Uint32Array((x.length + 1) * w)
  for (let i = x.length - 1; i >= 0; i -= 1) for (let j = y.length - 1; j >= 0; j -= 1) long[i * w + j] = x[i] === y[j] ? long[(i + 1) * w + j + 1]! + 1 : Math.max(long[(i + 1) * w + j]!, long[i * w + j + 1]!)

  const out: DiffLine[] = a.slice(0, head).map((text, i) => ({ how: 'same', text, no: i + 1 }))
  let i = 0, j = 0
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) {
      out.push({ how: 'same', text: y[j]!, no: head + j + 1 })
      i += 1
      j += 1
    } else if (j >= y.length || (i < x.length && long[(i + 1) * w + j]! >= long[i * w + j + 1]!)) {
      out.push({ how: 'del', text: x[i]!, no: null })
      i += 1
    } else {
      out.push({ how: 'add', text: y[j]!, no: head + j + 1 })
      j += 1
    }
  }
  return out.concat(b.slice(b.length - tail).map((text, k) => ({ how: 'same', text, no: b.length - tail + k + 1 })))
}

/** Only the changed lines, each with a few unchanged ones around it; null stands for lines that were left out. */
export function around(lines: readonly DiffLine[], keep = 3): Array<DiffLine | null> {
  const near = lines.map((_, i) => lines.slice(Math.max(0, i - keep), i + keep + 1).some((l) => l.how !== 'same'))
  return lines.flatMap((l, i): Array<DiffLine | null> => (near[i] ? [l] : i === 0 || near[i - 1] ? [null] : []))
}
