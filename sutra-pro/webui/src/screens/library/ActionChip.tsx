import type { ReactElement } from 'react'

/** What a run did with a library template, in the word a chip shows (D805). The word carries the meaning; the tone only repeats it. */
export const ACTION_CHIP: Record<string, { word: string; tone: string }> = {
  created: { word: 'Made new', tone: 'pill-blue' },
  reused: { word: 'Reused', tone: 'pill-done' },
  extended: { word: 'Extended', tone: 'pill-amber' },
  generic: { word: 'Generic', tone: 'pill-neutral' },
  'not recorded': { word: 'Not recorded', tone: 'pill-neutral' },
}

/** The chip for a recorded action; an action this screen does not know is shown in its own words, neutral. */
export function ActionChip({ action }: { action: string }): ReactElement {
  const c = ACTION_CHIP[action] ?? { word: action || 'Not recorded', tone: 'pill-neutral' }
  return <span className={`pill ${c.tone}`}>{c.word}</span>
}

/** "The need had 2 facts; a sure match needs 3, so the template was chosen, not matched." (D784), or null. */
export function tooFewWords(f: { facts: number; least: number } | null): string | null {
  if (!f) return null
  return `The need had ${f.facts.toLocaleString()} ${f.facts === 1 ? 'fact' : 'facts'}; a sure match needs ${f.least.toLocaleString()}, so the template was chosen, not matched.`
}
