import { fmtUsd } from '../../api/engineSettings'
import { LIMITS, toLines } from '../../api/recipes'
import type { RecipeBody, RecipeForm } from '../../api/recipes'
import { day, howLong } from '../../lib/when'

/** How often a recipe was started: "used 2 times, last today", "used once, 3 May", "not used yet". */
export const usedWords = (r: { used: number; lastUsed: string | null }): string => (r.used === 0 ? 'not used yet' : r.used === 1 ? `used once, ${day(r.lastUsed)}` : `used ${r.used} times, last ${day(r.lastUsed)}`)

/** What the last finished start came to: "$6 and 30 min the last time". '' when none has finished. */
export function lastTimeWords(t: { usd: number | null; seconds: number } | null): string {
  if (!t) return ''
  const usd = t.usd === null ? '' : t.usd < 1 ? 'less than $1' : fmtUsd(Math.round(t.usd))
  return `${[usd, howLong(t.seconds)].filter(Boolean).join(' and ')} the last time`
}

export const sentence = (s: string): string => (s ? `${s[0].toUpperCase()}${s.slice(1)}.` : '')

/** "Never do this" is told to the team as words, and nothing here holds them. */
export const LOCK = 'What it can do is set by the folders and accounts you allow.'
export const NEVER = `The team is told this. ${LOCK}`

const SMALL = /^(Which|What|Who|Whose|When|Where|How|The|A|An|Your|Our)\b/
/** The label of a blank at its place in a line: inside a sentence it begins with a small letter. A name keeps its own. */
export const inSentence = (label: string, before: string): string => (/[^\s.!?:]\s*$/.test(before) ? label.replace(SMALL, (w) => w.toLowerCase()) : label)

export type FormProblems = Partial<Record<keyof RecipeForm, string>>

/** What must be put right before a recipe can be saved, at the field it is about. The server checks all of it again. */
export function formProblems(f: RecipeForm): FormProblems {
  const out: FormProblems = {}
  if (!f.title.trim()) out.title = 'Give it a name.'
  if (toLines(f.procedure).length === 0) out.procedure = 'Write at least one step.'
  for (const part of ['procedure', 'specifications', 'advice', 'forbidden'] as const) {
    const lines = toLines(f[part])
    const long = lines.findIndex((l) => l.length > LIMITS.line)
    if (lines.length > LIMITS[part]) out[part] = `At most ${LIMITS[part]} lines, and these are ${lines.length}.`
    else if (long >= 0) out[part] = `Line ${long + 1} is too long: at most ${LIMITS.line} characters.`
  }
  const needs = toLines(f.needs)
  if (needs.length > LIMITS.needs) out.needs = `A recipe can ask for at most ${LIMITS.needs} things.`
  else if (needs.some((l) => l.length > LIMITS.needLabel)) out.needs = `At most ${LIMITS.needLabel} characters on a line.`
  return out
}

/** Is it about a folder of yours ("List the main parts of the folder")? Then the window that starts it says which one is read. */
export const readsFolder = (b: Pick<RecipeBody, 'overview' | 'procedure'>): boolean => [b.overview, ...b.procedure].some((l) => /\b(?:your|the|this) folder\b/i.test(l))

/** Does this blank ask for a file? Then one can be chosen, and it goes along. */
export const asksForFile = (label: string): boolean => /\bfiles?\b/i.test(label)
