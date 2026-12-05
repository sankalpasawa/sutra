/** noteBody.ts — split a Vault note into its lede and its body, so the reader prints each once. Pure.
 *
 *  The lede is the first non-empty line that is not a heading. The body is the content without that line (dropped
 *  ONCE: a later repeat stays) and without a leading `# Title` that only repeats the note's own title (the reader
 *  draws the title as its H1). A different leading heading is kept. */

const norm = (s: string): string => s.replace(/\s+/g, ' ').trim().toLowerCase()
const H1 = /^#[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/

export function prepareNoteBody(content: string, title: string): { lede: string; body: string } {
  const lines = String(content ?? '').replace(/\r\n?/g, '\n').split('\n')
  const ledeAt = lines.findIndex((l) => l.trim() !== '' && !l.trim().startsWith('#'))
  const lede = ledeAt >= 0 ? lines[ledeAt].trim() : ''
  const rest = lines.slice()
  if (ledeAt >= 0) {
    rest.splice(ledeAt, 1)
    // removing the line must not leave two blank lines where there was one paragraph break
    const blank = (i: number): boolean => i < 0 || (i < rest.length && rest[i].trim() === '')
    if (blank(ledeAt - 1) && ledeAt < rest.length && rest[ledeAt].trim() === '') rest.splice(ledeAt, 1)
  }
  const first = rest.findIndex((l) => l.trim() !== '')
  if (first >= 0) {
    const m = H1.exec(rest[first].trim())
    if (m && norm(m[1]) === norm(title)) rest.splice(first, 1)
  }
  return { lede, body: rest.join('\n').replace(/^\s*\n/, '').replace(/\s+$/, '') }
}
