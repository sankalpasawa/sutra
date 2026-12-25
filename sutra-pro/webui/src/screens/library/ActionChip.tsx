import type { ReactElement } from 'react'
import type { ShapeFit } from '../../api/templateDetail'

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

/** D819: who chose the template for a workflow. */
export function chosenWords(by: 'adaptation' | 'code'): string {
  return by === 'adaptation' ? 'Chosen by Adaptation' : 'Made new by code: the Library had no template of this business for this part'
}

/** D819: how each field a picked template requires fit: "Fits: items (asked for), whatsapp_url (the facts say whatsapp)". */
export function fitWords(fits: ShapeFit[]): string {
  const one = (f: ShapeFit): string =>
    f.by === 'declared output' ? `${f.field} (the workflow makes ${f.output})` : f.by === 'need field' ? `${f.field} (asked for)` : f.by === 'cited fact' ? `${f.field} (Adaptation cited: “${f.fact}”)` : `${f.field} (the facts say ${f.words.join(', ')})`
  return `Fits: ${fits.map(one).join(', ')}`
}

/** "The need had 2 facts; a sure match needs 3, so the template was chosen, not matched." (D784), or null. */
export function tooFewWords(f: { facts: number; least: number } | null): string | null {
  if (!f) return null
  return `The need had ${f.facts.toLocaleString()} ${f.facts === 1 ? 'fact' : 'facts'}; a sure match needs ${f.least.toLocaleString()}, so the template was chosen, not matched.`
}
