const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

/** What the charter holds, in the order a person reads it: the engine's key, and its heading. */
const PARTS: ReadonlyArray<readonly [string, string]> = [
  ['statement', 'What it is for'],
  ['problem', 'The problem'],
  ['audience', 'Who it is for'],
  ['users', 'Who uses it'],
  ['features', 'What it does'],
  ['done_when', 'Done when'],
  ['success_measures', 'How you see that it works'],
  ['constraints', 'Limits'],
  ['rules', 'Rules'],
  ['never_do', 'Never'],
  ['facts', 'Facts'],
  ['may_touch', 'What the team may change'],
  ['to_be_confirmed', 'Still to be confirmed'],
  ['dropped_from_brief', 'Left out of what you asked for'],
]

/** The charter (`goal.json`) as a page to read; '' when the text is no charter. */
export function charterText(json: string): string {
  let g: unknown
  try {
    g = JSON.parse(json)
  } catch {
    return ''
  }
  if (!isObj(g)) return ''
  const goal = g
  const parts = PARTS.flatMap(([key, head]) => {
    const v = goal[key]
    const items = Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '') : []
    const body = typeof v === 'string' ? v.trim() : items.map((x) => `- ${x.trim()}`).join('\n')
    return body ? [`## ${head}\n\n${body}`] : []
  })
  return parts.join('\n\n')
}
