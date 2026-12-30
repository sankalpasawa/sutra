import type { ReactElement } from 'react'
import { Select } from '../../components/ui/controls'
import { useProject } from './ProjectContext'

/** Which team a panel or a view is about; nothing when there is no choice. */
export function TeamSelect({ value, onChange, of, label = 'Which team', width }: { value: string; onChange: (step: string) => void; of: readonly string[]; label?: string; width?: number }): ReactElement | null {
  const { names } = useProject()
  if (of.length < 2) return null
  return <Select small label={label} width={width} value={value} onChange={onChange} options={of.map((step) => ({ value: step, label: names.get(step) ?? step }))} />
}
