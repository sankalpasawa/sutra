import type { ReactElement } from 'react'
import { Icon } from './ui/Icon'

/** The banner a deleted (hidden, D426) or merged-away project shows: its page and runs stay readable, but every write is
 *  refused (`archived_note` in sutra_app/ui/routes.py, the old team page's boot; UI-D10). The server puts `archived` and the banner's `note`
 *  into the page's boot block; `useArchivedBanner` reads them. A project that is not archived shows nothing. */
export function ArchivedBanner({ archived, note }: { archived: boolean; note: string }): ReactElement | null {
  if (!archived) return null
  return (
    <div className="archived-banner" role="status">
      <Icon name="file" size={16} />
      <span>{note || 'This project was deleted. Its runs and files stay readable, but it cannot be changed.'}</span>
    </div>
  )
}
