import type { ReactElement } from 'react'
import type { RecipeDetail } from '../../api/recipes'
import { Button } from '../../components/ui/Button'
import { Dialog } from '../../components/ui/Dialog'
import { ListRow } from '../../components/ui/lists'
import { when } from '../../lib/when'

/** Every version of a recipe, the newest first: read one, or go back to it. Going back makes a new version with the old words, so nothing is lost. */
export function RecipeVersions({ recipe, busy, onRead, onBack, onClose }: { recipe: RecipeDetail; busy: boolean; onRead: (version: number) => void; onBack: (version: number) => void; onClose: () => void }): ReactElement {
  return (
    <Dialog title={`The versions of “${recipe.title}”`} width={520} onClose={onClose}>
      <p className="dlg-body">Going back to a version makes a new one with its words. The others stay.</p>
      <div className="rc-versions">
        {recipe.versions.map((v) => (
          <ListRow
            key={v.version}
            head={`Version ${v.version}${v.inUse ? ', in use' : ''}`}
            sub={[v.note, when(v.createdAt)].filter(Boolean).join(', ')}
            title={v.note}
            end={
              <span className="k-row">
                <Button look="ghost" small aria-label={`Read version ${v.version}`} onClick={() => onRead(v.version)}>
                  Read
                </Button>
                {!v.inUse && (
                  <Button small disabled={busy} aria-label={`Go back to version ${v.version}`} onClick={() => onBack(v.version)}>
                    Go back
                  </Button>
                )}
              </span>
            }
          />
        ))}
      </div>
    </Dialog>
  )
}
