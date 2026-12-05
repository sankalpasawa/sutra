import type { ReactElement } from 'react'

/** The team whose work the Catalog and Rules are about (`?team=` in the address). The library is one for the whole app (D26), but every
 *  engine route carries the asking team, and Rules are per-team: one picker drives both. A team the address names that the list does not
 *  hold (yet) is still shown, under its own id, so the picker never says a different team than the page. */
export function TeamPicker({
  teams,
  value,
  onChange,
  label = 'Team',
}: {
  teams: ReadonlyArray<{ id: string; name: string }>
  value: string
  onChange: (deptId: string) => void
  label?: string
}): ReactElement {
  const listed = teams.some((t) => t.id === value)
  return (
    <label className="lp-team">
      <span className="lp-team-label">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} aria-label="Pick a team">
        {teams.length === 0 && !value && <option value="">No teams yet</option>}
        {value && !listed && <option value={value}>{value}</option>}
        {teams.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </select>
    </label>
  )
}
