import { useState } from 'react'
import type { ReactElement } from 'react'
import type { RecipeCard } from '../../api/recipes'
import { Button } from '../../components/ui/Button'
import { Disclosure } from '../../components/ui/Disclosure'
import { Icon } from '../../components/ui/Icon'
import { GroupHead, ListRow } from '../../components/ui/lists'
import { usedWords } from './words'

/** Every recipe: yours, the ones that come with Sutra, and those you put away. */
export function RecipeList({ own, starters, away, on, onOpen, onBack }: { own: RecipeCard[]; starters: RecipeCard[]; away: RecipeCard[]; on: string; onOpen: (id: string) => void; onBack: (r: RecipeCard) => Promise<void> }): ReactElement {
  const [busy, setBusy] = useState('')
  const row = (r: RecipeCard): ReactElement => (
    <ListRow key={r.id} sign={<Icon name="recipe" size={16} />} head={r.title} sub={r.kind === 'starter' && r.used === 0 ? r.overview : usedWords(r)} title={r.overview || r.title} on={r.id === on} onOpen={() => onOpen(r.id)} />
  )
  return (
    <nav className="rc-list" aria-label="Recipes">
      <GroupHead n={own.length}>Yours</GroupHead>
      {own.map(row)}
      {own.length === 0 && <p className="k-t13 k-m rc-none">None yet. Write one, open a file, or save a run that went well as a recipe.</p>}
      {starters.length > 0 && (
        <div className="rc-group">
          <GroupHead n={starters.length}>To begin with</GroupHead>
          {starters.map(row)}
        </div>
      )}
      {away.length > 0 && (
        <Disclosure title="Put away" meta={away.length} className="rc-away" reveal={away.some((r) => r.id === on)}>
          {away.map((r) => (
            <div key={r.id} className="k-row k-t14">
              <button type="button" className="k-lk k-f2 k-gr k-ell" aria-pressed={r.id === on} onClick={() => onOpen(r.id)}>
                {r.title}
              </button>
              <Button
                look="ghost"
                small
                disabled={busy === r.id}
                aria-label={`Bring back ${r.title}`}
                onClick={() => {
                  setBusy(r.id)
                  void onBack(r).finally(() => setBusy(''))
                }}
              >
                Bring back
              </Button>
            </div>
          ))}
        </Disclosure>
      )}
    </nav>
  )
}
