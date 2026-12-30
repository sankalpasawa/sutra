export const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)

/** A number with its noun: "1 file", "1,200 files". */
export const several = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`

/** "a", "a and b", "a, b and c". */
export const listed = (items: readonly string[]): string => (items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`)

/** With a full stop at its end, when it has none. */
export const sentence = (text: string): string => (text === '' || /[.!?…]$/.test(text) ? text : `${text}.`)

/** The size of a file: "812 bytes", "8 KB", "1.4 MB", "214 GB"; "unknown" when nobody knows it. */
export function fileSize(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes) || bytes < 0) return 'unknown'
  const units = ['KB', 'MB', 'GB', 'TB']
  let n = bytes
  let unit = -1
  // what would be rounded up to 1024 is one of the next unit
  while (Math.round(n) >= 1024 && unit < units.length - 1) {
    n /= 1024
    unit += 1
  }
  if (unit < 0) return several(Math.round(n), 'byte')
  return `${Number(n.toFixed(unit > 0 && n < 100 ? 1 : 0))} ${units[unit]}`
}
