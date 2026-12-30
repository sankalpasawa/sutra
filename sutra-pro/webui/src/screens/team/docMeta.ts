/** What a file's viewer bar and header say about it: its version, who wrote it, who checked it, whether its checks passed, which versions the
 *  run kept, the tests that ran and what was fixed. A pure function of rows the engine already wrote (the file's own row, the Documents
 *  row of `/api/artifacts/groups`, `/api/record`, `receipts.jsonl`); a part the run did not record is left out, never filled in. */
import type { DocRow, RunFile } from '../../api/teamResult'
import { fixesOf, testsOf, workflowOf } from '../../api/teamDocs'
import type { DocRecord, Fix, Receipt, TestRun } from '../../api/teamDocs'
import { PERSONAS } from './persona'
import type { PersonKey } from '../../api/teamRun'
import { fileKind } from '../../lib/files'
import { when } from './result'

/** One earlier or current copy of a document: what the version switch offers. */
export interface Copy {
  /** `v3`, or `current` for the document when no kept copy is byte for byte it. */
  label: string
  /** What the version switch says: `v3`, `v8 (current)`, `Current`. */
  text: string
  /** The number the label carries; null for `current`. */
  n: number | null
  file: string
  /** The document as it is now. */
  current: boolean
}

export interface Chip {
  /** ok: every check passed; bad: a check failed; none: nothing checked it. */
  tone: 'ok' | 'bad' | 'none'
  label: string
}

export interface DocMeta {
  version: number | null
  /** "30 Nov 2026, 19:01" of the time the version was written, '' when the engine did not say. */
  time: string
  /** The people who made its parts, in the order of the plan. */
  wrote: PersonKey[]
  /** Nora, when the audit judged items of this deliverable. */
  checked: PersonKey | null
  chip: Chip | null
  /** The workflows that made it, with their names when the engine gave them. */
  steps: Array<{ id: string; name: string }>
  tests: TestRun | null
  fixes: Fix[]
  /** The copies the run kept, newest first; empty when it kept none (the switch is then not drawn). */
  copies: Copy[]
}

const NUMBERED = /^v(\d+)$/

/** The copies of a document, newest first: each kept copy, and the current document when no kept copy is it. Fewer than two copies is no
 *  history, so the list is then empty. */
export function copiesOf(doc: DocRow | null): Copy[] {
  if (!doc || !doc.docFile) return []
  const kept = doc.copies
    .flatMap((c): Copy[] => {
      const m = NUMBERED.exec(c.label)
      return m ? [{ label: c.label, text: c.label, n: +m[1], file: c.file, current: false }] : []
    })
    .sort((a, b) => (a.n ?? 0) - (b.n ?? 0))
  if (doc.latestIsCurrent && kept.length) kept[kept.length - 1] = { ...kept[kept.length - 1], text: `${kept[kept.length - 1].label} (current)`, file: doc.docFile, current: true }
  const all = doc.latestIsCurrent ? kept : [...kept, { label: 'current', text: 'Current', n: null, file: doc.docFile, current: true }]
  return all.length >= 2 ? all.reverse() : []
}

/** "Mira wrote it", "Mira and Kabir wrote it", "Mira, Kabir and Dev wrote it". */
export function wroteLine(who: readonly PersonKey[]): string {
  const names = who.map((k) => PERSONAS[k].name)
  if (!names.length) return ''
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
  return `${list} wrote it`
}

/** The header line under a document's title: "Version 8 · 30 Nov 2026, 19:01 · Mira wrote it, Nora checked it". Empty parts are left out. */
export function metaLine(m: Pick<DocMeta, 'version' | 'time' | 'wrote' | 'checked'>, shownVersion: number | null = m.version): string {
  const who = [wroteLine(m.wrote), m.checked ? `${PERSONAS[m.checked].name} checked it` : ''].filter(Boolean).join(', ')
  return [shownVersion !== null ? `Version ${shownVersion}` : '', m.time, who].filter(Boolean).join(' · ')
}

/** The workflows that made a file: its own row's, else its Documents row's, else (a folder's file) the ones whose checks named it. */
export function makersOf(row: RunFile | null, doc: DocRow | null): Array<{ id: string; name: string }> {
  const named = new Map<string, string>()
  for (const f of doc?.files ?? []) if (f.file === row?.file) for (const m of f.madeBy) named.set(m.id, m.name)
  const ids = row?.workflows?.length ? row.workflows : doc?.files.find((f) => f.file === row?.file)?.madeBy.map((m) => m.id) ?? doc?.madeIn ?? []
  return ids.map((id) => ({ id, name: named.get(id) ?? '' }))
}

/** The chip from the final attempt of each check the file's workflows ran. null when the file names no workflow (nothing can be said). */
export function chipOf(receipts: readonly Receipt[] | null, workflows: readonly string[]): Chip | null {
  if (receipts === null || !workflows.length) return null
  const last = new Map<string, Receipt>()
  for (const r of receipts) {
    if (!workflows.includes(workflowOf(r.atom))) continue
    const k = `${r.atom}|${r.type}|${r.check}|${r.target}`
    const prev = last.get(k)
    if (!prev || r.attempt >= prev.attempt) last.set(k, r)
  }
  const all = [...last.values()]
  const bad = all.filter((r) => r.pass === false).length
  const ok = all.filter((r) => r.pass === true).length
  const noun = (n: number): string => `${n.toLocaleString('en-US')} ${n === 1 ? 'check' : 'checks'}`
  if (bad > 0) return { tone: 'bad', label: `Flagged · ${bad} of ${noun(all.length)} failed` }
  if (ok > 0) return { tone: 'ok', label: `Passed · ${ok === all.length ? `all ${noun(ok)}` : `${ok} of ${noun(all.length)}`}` }
  return { tone: 'none', label: 'Not checked' }
}

/** Everything the bar and header say about one file. `receipts` is null until they are read (or when they could not be). */
export function docMeta(row: RunFile | null, doc: DocRow | null, record: DocRecord | null, receipts: readonly Receipt[] | null): DocMeta {
  const steps = makersOf(row, doc)
  const ids = steps.map((s) => s.id)
  const wrote = [...new Set((record?.method ?? []).map((p) => p.person))]
  const code = row !== null && fileKind(row.file) === 'code'
  return {
    version: row?.version ?? record?.version ?? null,
    time: row?.time ? when(row.time) : '',
    wrote,
    checked: record && record.items > 0 ? 'nora' : null,
    chip: chipOf(receipts, ids),
    steps,
    // code is tested as the folder it sits in, so every test run of the run speaks for it; any other file only for its own makers' tests
    tests: receipts ? testsOf(receipts, code ? undefined : ids) : null,
    fixes: receipts ? fixesOf(receipts, ids) : [],
    copies: copiesOf(doc),
  }
}
