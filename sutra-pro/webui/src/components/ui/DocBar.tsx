import type { ReactElement, ReactNode } from 'react'
import { Pill } from './Pill'
import type { PillTone } from './Pill'
import '../../styles/doc-bar.css'

export interface DocChip {
  tone: 'ok' | 'bad' | 'none'
  label: string
}

const TONE: Record<DocChip['tone'], PillTone> = { ok: 'passed', bad: 'amber', none: 'neutral' }

export interface DocVersion {
  /** What the option says: `v3`, `v8 (current)`. */
  label: string
  /** What the switch holds for it (the file's path). */
  value: string
}

/** The bar over every opened file (deck 00 / 01): a badge for its kind, its name, where it came from, whether its checks passed, the version
 *  switch when the run kept earlier versions, and its actions; under it, one line of meta ("Version 8 · 30 Nov 2026, 19:01 · Mira wrote
 *  it, Nora checked it"). Every part is optional: the caller passes only what the run recorded, and nothing is drawn for the rest.
 *  Plain React; the row wraps at a narrow width and the name truncates, so nothing runs out of the bar. */
export function DocBar({
  badge,
  name,
  nameTitle,
  provenance,
  chip,
  versions,
  version,
  onVersion,
  before,
  actions,
  meta,
}: {
  badge: string
  name: string
  nameTitle?: string
  /** Where it came from: the steps that made it ("W-3"). */
  provenance?: string
  chip?: DocChip | null
  versions?: readonly DocVersion[]
  /** The value of the version shown. */
  version?: string
  onVersion?: (value: string) => void
  /** Before the name (a back link). */
  before?: ReactNode
  actions?: ReactNode
  meta?: string
}): ReactElement {
  return (
    <div className="doc-head">
      <div className="doc-bar">
        {before}
        <span className="doc-badge" aria-hidden="true">
          {badge}
        </span>
        <b className="doc-name trunc" title={nameTitle ?? name}>
          {name}
        </b>
        {provenance && <span className="doc-prov trunc">{provenance}</span>}
        <span className="doc-gap" />
        {chip && (
          <span className="doc-chip" data-tone={chip.tone}>
            <Pill tone={TONE[chip.tone]}>{chip.label}</Pill>
          </span>
        )}
        {versions && versions.length >= 2 && onVersion && (
          <label className="doc-ver">
            <span>Version</span>
            <select value={version} onChange={(e) => onVersion(e.target.value)}>
              {versions.map((v) => (
                <option key={v.value} value={v.value}>
                  {v.label}
                </option>
              ))}
            </select>
          </label>
        )}
        {actions}
      </div>
      {meta && <p className="doc-meta">{meta}</p>}
    </div>
  )
}
