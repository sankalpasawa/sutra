import type { DocRow } from '../../../api/teamResult'

/** One copy of a document that the run kept. */
export interface Copy {
  /** "Version 3", and "Now" for the document when none of the kept copies is it. */
  label: string
  file: string
}

/** The copies of a document, the newest first. One copy alone is no history, so the list is then empty. */
export function copiesOf(doc: DocRow | undefined): Copy[] {
  if (!doc?.docFile) return []
  const kept = doc.copies
    .flatMap((c) => {
      const no = Number(/^v(\d+)$/.exec(c.label)?.[1] ?? NaN)
      return Number.isNaN(no) ? [] : [{ no, label: `Version ${no}`, file: c.file }]
    })
    .sort((a, b) => b.no - a.no)
  const all: Copy[] = kept.map(({ label, file }) => ({ label, file }))
  if (!doc.latestIsCurrent) all.unshift({ label: 'Now', file: doc.docFile })
  else if (all[0]) all[0] = { label: `${all[0].label}, now`, file: doc.docFile }
  return all.length > 1 ? all : []
}
