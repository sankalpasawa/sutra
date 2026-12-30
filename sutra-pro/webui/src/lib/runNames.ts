import { day, when } from './when'

/** A run as any list or field knows it. */
export interface NamedRun {
  id: string
  /** The name the server gave it: a chosen one, or the first sixty letters of the request. */
  title: string
  /** What was asked for, in full; without it the title is all there is to go by. */
  request?: string | null
  /** When it began: Unix seconds or an ISO time. */
  at: string | number | null
}
export interface RunName {
  name: string
  /** The day; with the clock time when another run of that day has the same name. */
  when: string
}

const MOST = 140
const flat = (text: string): string => text.replace(/\s+/g, ' ').trim()
const cut = (text: string): string => (text.length > MOST ? `${text.slice(0, MOST + 1).replace(/\s+\S*$/, '').slice(0, MOST)}…` : text)

/** What a run is called: the name somebody chose, else the first sentence of the request, cut at a word and with dots when it is too long. */
export function runName(title: string, request?: string | null): string {
  const asked = flat(request ?? '')
  if (!asked || !asked.startsWith(flat(title))) return flat(title)
  const line = flat((request ?? '').trim().split('\n')[0]!.replace(/^[#>*\-\s]+/, '')) || asked
  // a full stop inside "e.g. this" ends no sentence: the next one begins with something else than a small letter
  const first = /^.*?[.?!](?=\s+\P{Ll}|$)/u.exec(line)?.[0] ?? line
  return cut(first.replace(/\.$/, ''))
}

/** The names of the runs of one list or field, by their id: two runs of one name and one day are told apart by the clock. */
export function runNames(runs: readonly NamedRun[], now: Date = new Date()): ReadonlyMap<string, RunName> {
  const named = runs.map((r) => ({ id: r.id, at: r.at, name: runName(r.title, r.request) }))
  const key = (r: { name: string; at: string | number | null }): string => `${day(r.at, now)}\n${r.name.toLowerCase()}`
  const had = new Map<string, number>()
  for (const r of named) had.set(key(r), (had.get(key(r)) ?? 0) + 1)
  return new Map(named.map((r) => [r.id, { name: r.name, when: had.get(key(r))! > 1 ? when(r.at, now) : day(r.at, now) }]))
}
