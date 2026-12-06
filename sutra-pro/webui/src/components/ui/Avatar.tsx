import type { ReactElement } from 'react'
import type { AgentKey } from '../../api/types'

/** The function agents' avatar colors (deck screens 00/11). */
export const AGENT_COLOR: Record<AgentKey, string> = {
  identity: '#B3412E',
  adaptation: '#93500E',
  priority: '#3D5A80',
  coordination: '#2B4566',
  audit: '#2C6B45',
}

/** A small letter avatar. `color` is any CSS color (agent/department hue). */
export function Avatar({
  initials,
  color,
  size = 22,
}: {
  initials: string
  color: string
  size?: number
}): ReactElement {
  return (
    <span
      className="avatar bric"
      style={{
        background: color,
        width: size,
        height: size,
        fontSize: Math.max(11, Math.round(size * 0.42)),
        borderRadius: Math.max(5, Math.round(size * 0.28)),
      }}
      aria-hidden="true"
    >
      {initials}
    </span>
  )
}
