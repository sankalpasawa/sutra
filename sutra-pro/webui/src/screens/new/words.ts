const LEAD = /^(?:(?:please|can you|could you|i want|i need|we need|we want|i would like|i'd like|let's|make|build|create|write|design|develop|give|to|me|us|a|an|the)\s+)+/i
const LOOSE_END = /\s+(?:for|of|with|and|or|the|a|an|to|in|on|from|by|that|which|at|as)$/i
const MOST_WORDS = 6
const MOST_CHARS = 48

/** A project's name out of its first request: what it is about, in a few words ("Make me a booking app for dance studios: classes…" is
 *  "Booking app for dance studios"). A name that is `taken` gets a number. The owner can rename it at any time. */
export function nameFromRequest(text: string, taken: readonly string[] = []): string {
  const first = text.trim().split(/[\n.:;!?,(]/)[0].replace(/\s+/g, ' ').trim()
  let name = first.replace(LEAD, '').split(' ').slice(0, MOST_WORDS).join(' ')
  while (name.length > MOST_CHARS && name.includes(' ')) name = name.slice(0, name.lastIndexOf(' '))
  name = name.slice(0, MOST_CHARS)
  while (LOOSE_END.test(name)) name = name.replace(LOOSE_END, '')
  name = name ? name[0].toUpperCase() + name.slice(1) : 'New project'
  const used = new Set(taken.map((t) => t.toLowerCase()))
  if (!used.has(name.toLowerCase())) return name
  for (let n = 2; ; n += 1) if (!used.has(`${name} ${n}`.toLowerCase())) return `${name} ${n}`
}
