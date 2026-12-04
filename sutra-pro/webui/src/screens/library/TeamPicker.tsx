import type { ReactElement } from 'react'
import type { Team } from '../../api/library'

/** The team whose work the Catalog, Shared library and Rules are about. The library is one for the
 *  whole app (D26), but every engine route carries the asking team, and Rules are per-team — so one
 *  picker drives all three. */
export function TeamPicker({
  teams,
  value,
  onChange,
  label = 'Team',
}: {
  teams: Team[]
  value: string
  onChange: (deptId: string) => void
  label?: string
}): ReactElement {
  return (
    <label className="lp-team">
      <span className="lp-team-label">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} aria-label="Pick a team">
        {teams.length === 0 && <option value="">No teams yet</option>}
        {teams.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </select>
    </label>
  )
}
