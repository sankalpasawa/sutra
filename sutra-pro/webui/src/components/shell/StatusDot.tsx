import type { ReactElement } from 'react'
import type { ProjectStatus } from '../../api/types'

const CLASS: Record<ProjectStatus, string> = {
  running: 'ok',
  attention: 'warn',
  idle: 'idle',
}
const LABEL: Record<ProjectStatus, string> = {
  running: 'Running',
  attention: 'Needs you',
  idle: 'Idle',
}

export function StatusDot({ status }: { status: ProjectStatus }): ReactElement {
  return <span className={`dot ${CLASS[status]}`} role="img" aria-label={LABEL[status]} title={LABEL[status]} />
}
