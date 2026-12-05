/** Parse an Obsidian-style note body into tokens: plain text, `[[wikilinks]]`
 *  (with optional `|alias`), and `#tags`. Pure logic so it is unit-tested; the
 *  renderer (NoteReader) turns tokens into React. */
export type NoteToken =
  | { type: 'text'; value: string }
  | { type: 'wikilink'; target: string; alias: string }
  | { type: 'tag'; value: string }

const PATTERN = /\[\[([^\]|]+?)(?:\|([^\]]+?))?\]\]|(#[A-Za-z0-9][\w-]*)/g

export function parseNote(body: string): NoteToken[] {
  const tokens: NoteToken[] = []
  let last = 0
  for (let m = PATTERN.exec(body); m !== null; m = PATTERN.exec(body)) {
    if (m.index > last) tokens.push({ type: 'text', value: body.slice(last, m.index) })
    if (m[3]) {
      tokens.push({ type: 'tag', value: m[3] })
    } else {
      const target = m[1].trim()
      tokens.push({ type: 'wikilink', target, alias: (m[2] ?? m[1]).trim() })
    }
    last = m.index + m[0].length
  }
  if (last < body.length) tokens.push({ type: 'text', value: body.slice(last) })
  return tokens
}

/** The id a `[[wikilink]]` target resolves to (slug): lowercased, spaces→dashes. */
export function slugifyTarget(target: string): string {
  return target.toLowerCase().trim().replace(/\s+/g, '-')
}
