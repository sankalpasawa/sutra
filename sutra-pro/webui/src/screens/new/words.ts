/** What says nothing about the work, wherever it stands: a link, a path, the marks of a heading or a list. */
const NOISE: ReadonlyArray<readonly [RegExp, string]> = [
  [/\b(?:https?:\/\/|www\.)\S+/gi, ' '],
  [/(^|\s)(?:[a-z]:\\|(?:~|\.{1,2})?\/)\S+/gi, '$1 '],
  [/[*`]+/g, ''],
  [/(?<=^\s*1[.)]\s[\s\S]*\s)\d{1,2}[.)](?=\s)/g, '\n'], // the later numbers of a list that began with "1."
  [/^[ \t]*(?:[#>•–—-]+|\d{1,2}[.)])(?=\s|$)/gm, ''],
]
const HELLO = /^\s*(?:dear\b[^,.!:;\n]*|(?:hi|hello|hey|good (?:morning|afternoon|evening))(?:\s+(?:there|team|all|everyone))?(?=[\s,.!:;]|$))[\s,.!:;]*/i
const LEAD =
  /^(?:(?:please|can you|could you|would you|i (?:want|need|would like)(?: you to)?|i'd like(?: you to)?|we (?:need|want)(?: you to)?|let's|help(?: me| us)?(?: with| to)?|look at|make|build|create|write|design|develop|give|and|then|also|to|me|us|a|an|the)(?:\s+|$))+/i
const LOOSE_END = /\s+(?:for|of|with|and|or|the|a|an|to|in|on|from|by|that|which|at|as)$/i
const MOST_WORDS = 6
const MOST_CHARS = 48

/** A project's name out of its first request: what it is about, in a few words ("Make me a booking app for dance studios: classes…" is
 *  "Booking app for dance studios"). It is the first sentence that says something; one word alone takes the next words along. A name that is `taken`
 *  gets a number. The owner can rename it at any time. */
export function nameFromRequest(text: string, taken: readonly string[] = []): string {
  const plain = NOISE.reduce((t, [what, by]) => t.replace(what, by), text).replace(HELLO, '')
  const words: string[] = []
  for (const part of plain.split(/[\n:;!?,(]|\.(?=\s|$)/)) {
    if (words.length > 1) break
    words.push(...part.trim().replace(LEAD, '').split(/\s+/).filter(Boolean))
  }
  let name = words.slice(0, MOST_WORDS).join(' ')
  while (name.length > MOST_CHARS && name.includes(' ')) name = name.slice(0, name.lastIndexOf(' '))
  name = name.slice(0, MOST_CHARS)
  while (LOOSE_END.test(name)) name = name.replace(LOOSE_END, '')
  name = name ? name[0].toUpperCase() + name.slice(1) : 'New project'
  const used = new Set(taken.map((t) => t.toLowerCase()))
  if (!used.has(name.toLowerCase())) return name
  for (let n = 2; ; n += 1) if (!used.has(`${name} ${n}`.toLowerCase())) return `${name} ${n}`
}
