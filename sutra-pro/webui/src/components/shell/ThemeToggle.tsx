import type { ReactElement } from 'react'
import { Icon } from '../ui/Icon'
import { toggleTheme, useTheme } from '../../lib/theme'

/** The one light/dark switch. It reads the shared theme store (lib/theme.ts), so it always agrees with
 *  Settings > Appearance and with a change made in another window or by the OS in System mode. */
export function ThemeToggle(): ReactElement {
  const { effective } = useTheme()
  const label = effective === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'
  return (
    <button type="button" className="iconbtn" aria-label={label} title={label} onClick={() => toggleTheme()}>
      <Icon name={effective === 'dark' ? 'sun' : 'moon'} />
    </button>
  )
}
